/* Opt-in FX editor. Existing chronological undo and both autosave paths are reused. */
(() => {
'use strict';
function boot(){
  const F=J.InstrumentalFX,E=J.InstrumentalEasy,R=J.AudioReactive,el=J.studioElement,tr=J.layerText,root=J.studioSection('instrumentalFx','間奏演出','Instrumental FX'),fields={},regionFields={},settings={},paramFields={},reactiveFields={};
  let selectedRegion='',selectedEffect='',selectionActive=false,pending=null,proposalKey='',job=null,drag=null,previewDrag=null,direct=false;
  const state=()=>J.ui.project.studio.instrumentalFx,all=()=>[...state().autoEffects,...state().manualEffects],current=()=>all().find(e=>e.id===selectedEffect),region=()=>state().regions.find(r=>r.id===selectedRegion);
  const busy=()=>!!J.ui.exporting||J.layerSession.busy||!!job;
  const mutate=fn=>{if(busy())return;J.uiApi.pushEdit();fn();J.studioChanged();};
  const status=el('p',null,'ifxStatus');status.setAttribute('role','status');status.setAttribute('aria-live','polite');let notice='';
  const actions=el('div');actions.className='ifx-actions';
  const button=(id,ja,en,fn,parent=root)=>{const b=J.studioButton('ifx'+id,ja,en,fn);parent.append(b);return b;};
  const grid=parent=>{const g=el('div');g.className='ifx-fields';parent.append(g);return g;};
  function input(parent,id,ja,en,type='number',options=null){
    const label=el('label',tr(ja,en)),i=el(options?'select':'input',null,'ifx'+id);if(options){for(const value of options){const o=el('option',value);o.value=value;i.append(o);}}else{i.type=type;if(type==='number'){i.min='0';i.max='86400';i.step='.01';}}
    i.setAttribute('aria-label',tr(ja,en));label.append(i);parent.append(label);return i;
  }
  function check(parent,id,ja,en,key){const i=input(parent,id,ja,en,'checkbox');settings[key]=i;i.addEventListener('change',()=>{if(key==='enabled'&&job){job.ac.abort();J.uiApi.pushEdit();state()[key]=i.checked;J.studioChanged();}else mutate(()=>{state()[key]=i.checked;});});return i;}
  let mode='easy';
  const modeBar=el('div');modeBar.className='ifx-mode';root.append(modeBar);
  const easyMode=button('EasyMode','かんたん','Easy',()=>setMode('easy'),modeBar),advancedMode=button('AdvancedMode','詳細設定を開く','Open advanced settings',()=>setMode('advanced'),modeBar);
  const mainSwitch=grid(root);mainSwitch.className='ifx-main-switch';check(mainSwitch,'enabled','間奏エフェクト ON / OFF','Instrumental effects ON / OFF','enabled');
  const easy=el('div',null,'ifxEasy'),advanced=el('div',null,'ifxAdvanced');root.append(status,easy,advanced);
  function setMode(next){mode=next;easy.hidden=mode!=='easy';advanced.hidden=mode!=='advanced';easyMode.setAttribute('aria-pressed',String(mode==='easy'));advancedMode.setAttribute('aria-pressed',String(mode==='advanced'));advancedMode.textContent=mode==='advanced'?tr('詳細モード','Advanced mode'):tr('詳細設定を開く','Open advanced settings');sync();}
  const switches=grid(advanced);
  for(const [key,ja,en] of [['auto','自動エフェクト ON / OFF','Auto FX'],['manual','手動エフェクト ON / OFF','Manual FX'],['preview','プレビュー表示','Show in preview']])check(switches,key,ja,en,key);
  advanced.append(el('p',tr('歌詞タイミングの空白を検出します。歌声の有無は判定しません。OFFでも編集データを保持します。','Detect gaps in lyric timings; this does not identify vocal absence. OFF retains all editing data.')));
  const controls=el('fieldset',null,'ifxControls');advanced.append(controls);const config=grid(controls);
  for(const [key,ja,en] of [['strength','自動生成強度（%）','Generation strength (%)'],['minGap','最小区間（秒）','Minimum gap (s)'],['boundary','字幕境界の余白（秒）','Lyric boundary padding (s)'],['seed','生成シード','Generation seed']]){
    const i=input(config,key,ja,en);settings[key]=i;i.max=key==='strength'?'100':key==='seed'?'4294967295':key==='boundary'?'1':'120';i.min=key==='minGap'?'.1':'0';i.step=key==='seed'?'1':'.1';i.addEventListener('change',()=>{if(!i.checkValidity()||!Number.isFinite(i.valueAsNumber)){sync();return;}mutate(()=>state()[key]=i.valueAsNumber);});
  }
  for(const [key,ja,en,options] of [['style','スタイル','Style',F.styles],['pattern','生成パターン','Pattern',F.patterns],['quality','描画品質','Render quality',['low','standard','high']]]){const i=input(config,key,ja,en,'text',options);settings[key]=i;i.addEventListener('change',()=>mutate(()=>state()[key]=i.value));}
  for(const [key,ja,en] of [['beat','自動ビート連動','Auto beat response'],['avoidPeople','人物・顔を避ける（解析済み時のみ）','Avoid faces / people (matching analysis only)'],['safeFlash','発光・フラッシュ制限','Limit flashes'],['snap','FXクリップをビートにスナップ','Snap FX clips to beats']])check(config,key,ja,en,key);
  const sectionPanel=el('details');sectionPanel.open=true;sectionPanel.append(el('summary',tr('前奏・間奏・アウトロの区間','Intro / interlude / outro sections')));controls.append(sectionPanel);
  const duration=input(sectionPanel,'Duration','検出用の楽曲全長（秒、無音源時は手入力）','Detection duration (s; enter manually without audio)');duration.value='30';duration.min='.01';
  const length=()=>J.ui.audio?.duration||state().duration;
  const detect=()=>{const s=state(),cues=F.timelineInput(J.ui.project,J.ui.plan);pending=F.detect(cues,length(),s.minGap,s.boundary);proposalKey=F.detectionKey(cues,length(),s.minGap,s.boundary);syncProposal();};
  const proposal=el('div',null,'ifxDetectionProposal');proposal.setAttribute('aria-live','polite');
  function syncProposal(){proposal.replaceChildren();if(!pending)return;const merged=F.reconcile(state().regions,pending);proposal.append(el('p',tr('再検出候補：','Detected candidates: ')+pending.length+tr('件。手動調整と重なる候補：','; overlapping manual adjustments: ')+merged.conflicts.length));for(const r of pending)proposal.append(el('p',`${r.type}: ${r.start.toFixed(3)} – ${r.end.toFixed(3)} s`));}
  button('Detect','区間を検出・確認','Detect / review sections',detect,sectionPanel);
  button('AcceptDetection','候補を採用（手動調整を保持）','Accept (retain adjusted sections)',()=>{if(!pending)return;mutate(()=>{state().regions=F.reconcile(state().regions,pending).regions;state().detectionKey=proposalKey;pending=null;});syncProposal();},sectionPanel);
  button('ReplaceDetection','全区間を候補へ置換','Replace all sections with candidates',()=>{if(!pending||!confirm(tr('手動調整した区間も置換します。FXと字幕時刻は保持します。','Replace adjusted sections too? FX and lyric timings are retained.')))return;mutate(()=>{state().regions=pending;state().detectionKey=proposalKey;pending=null;});syncProposal();},sectionPanel);
  button('DiscardDetection','候補を閉じる','Dismiss candidates',()=>{pending=null;syncProposal();},sectionPanel);sectionPanel.append(proposal);
  const regionList=input(sectionPanel,'Region','対象区間','Target section','text',[]);regionList.addEventListener('change',()=>{selectedRegion=regionList.value;sync();});
  const rg=grid(sectionPanel);
  for(const [key,ja,en,type,options] of [['name','区間名','Section name','text'],['start','開始（秒）','Start (s)','number'],['end','終了（秒）','End (s)','number'],['type','区間種別','Section type','text',['Intro','Interlude','Outro','Custom']],['auto','自動生成対象','Generate Auto FX','checkbox']]){
    const i=input(rg,'Region-'+key,ja,en,type,options);regionFields[key]=i;i.addEventListener('change',()=>{const r=region();if(!r)return;const next={...r,[key]:type==='checkbox'?i.checked:type==='number'?i.valueAsNumber:i.value,edited:true};if(!Number.isFinite(next.start)||!Number.isFinite(next.end)||next.start<0||next.end<=next.start||next.end>86400){notice=tr('終了は開始より後、0〜86400秒で入力してください。','Enter valid times: end after start, within 0–86400 s.');sync();return;}mutate(()=>state().regions=F.regions(state().regions.map(x=>x.id===r.id?next:x)));});
  }
  button('AddRegion','区間を追加','Add section',()=>mutate(()=>{const start=Math.min(86397,J.ui.t),r={id:F.id(),name:'Custom',type:'Custom',start,end:start+3,auto:true,edited:true};state().regions.push(r);selectedRegion=r.id;}),sectionPanel);
  button('DeleteRegion','区間を削除','Delete section',()=>mutate(()=>{state().regions=state().regions.filter(r=>r.id!==selectedRegion);selectedRegion='';}),sectionPanel);
  button('SplitRegion','再生位置で分割','Split at playhead',()=>{const r=region();if(!r)return;const t=J.ui.t;if(t<=r.start||t>=r.end)throw new Error(tr('区間内にシークしてから分割してください。','Seek inside the section before splitting.'));mutate(()=>{state().regions=state().regions.flatMap(x=>x.id===r.id?[{...x,end:t,edited:true},{...x,id:F.id(),start:t,name:x.name+' 2',edited:true}]:[x]);});},sectionPanel);
  button('MergeRegion','次の区間と結合','Merge with next section',()=>{const rows=[...state().regions].sort((a,b)=>a.start-b.start),i=rows.findIndex(r=>r.id===selectedRegion);if(i<0||!rows[i+1])return;mutate(()=>{const a=rows[i],b=rows[i+1];state().regions=state().regions.filter(r=>r.id!==b.id).map(r=>r.id===a.id?{...r,end:Math.max(a.end,b.end),type:'Custom',edited:true}:r);});},sectionPanel);
  button('SeekRegion','区間へシーク','Seek to section',()=>{if(region())J.uiApi.seek(region().start);},sectionPanel);
  controls.append(actions);
  async function generate(scope){
    if(busy())return;
    const ticket=J.uiApi.captureAsyncProject();
    const reactive=scope==='reactive',quick=scope==='easy'||reactive,project=J.ui.project,epoch=J.projectSessionEpoch,audio=J.ui.audio,key=F.audioKey(audio),before=JSON.stringify(state()),cues=F.timelineInput(project,J.ui.plan),cueKey=F.detectionKey(cues,length(),state().minGap,state().boundary);
    let prepared;
    if(quick){try{prepared=E.prepare(state(),project.subtitleCues,audio);}catch(e){notice=e.message;sync();return;}}
    if(state().autoEffects.some(e=>!e.locked&&(quick||scope==='all'||scope==='region'&&e.regionId===selectedRegion||scope==='effect'&&e.id===selectedEffect))&&!confirm(tr('既存の自動エフェクトを再生成しますか？ロックしたエフェクト・手動エフェクト・保存済み区間は保持します。','Regenerate existing Auto effects? Locked effects, Manual effects and saved sections are retained.')))return;
    const ac=new AbortController();job={ac,project,epoch,key,startedEnabled:state().enabled};notice=tr('解析・生成中…','Analyzing / generating…');sync();
    try{
      if(scope==='effect'&&(!current()||current().source!=='auto'||current().locked))throw new Error(tr('ロックされていない自動FXを選択してください。','Select an unlocked Auto FX.'));
      const snapshot=F.normalize(copyState()),target=current()&&{...current()};
      const analysis=audio?.buffer?(snapshot.analysis?.key===key?snapshot.analysis:await F.compactAnalysis(audio,ac.signal)):snapshot.analysis;
      const features=reactive?await R.prepare(audio,snapshot.reactive.features,ac.signal):snapshot.reactive.features;
      const regions=quick?prepared.regions:snapshot.regions.length?snapshot.regions:F.detect(cues,length(),snapshot.minGap,snapshot.boundary);
      const subset=quick||scope==='all'?regions:scope==='region'?regions.filter(r=>r.id===selectedRegion):[{id:target.regionId||target.id,start:target.start,end:target.end,auto:true}];
      if(!subset.length)throw new Error(tr('対象区間がありません。区間を追加・選択してください。','No target section. Add or select a section.'));
      let result=reactive?R.generate(snapshot,subset):await F.generate(snapshot,subset,analysis,project,J.videoAnalysisUI,ac.signal);
      if(ac.signal.aborted||!J.uiApi.canApplyAsyncProject(ticket)||project!==J.ui.project||epoch!==J.projectSessionEpoch||key!==F.audioKey(J.ui.audio)||before!==JSON.stringify(state())||cueKey!==F.detectionKey(F.timelineInput(project,J.ui.plan),length(),state().minGap,state().boundary))return;
      const s=state();let next;
      if(scope==='effect'){if(result[0])result=[F.effect({...result[0],id:target.id,start:target.start,end:target.end,regionId:target.regionId},'auto')];next=s.autoEffects.flatMap(e=>e.id===target.id?result.slice(0,1):[e]);}
      else{const ids=new Set(subset.map(r=>r.id)),lockedIds=new Set(s.autoEffects.filter(e=>e.locked).map(e=>e.id));next=[...s.autoEffects.filter(e=>e.locked||scope==='region'&&!ids.has(e.regionId)),...result.filter(e=>!lockedIds.has(e.id))];}
      if(next.length>512)throw new Error(tr('保持するFXを含めて512件を超えます。区間を短くしてください。','The result plus retained FX exceeds 512. Use shorter sections.'));
      J.uiApi.pushEdit();s.beforeGeneration=s.autoEffects.map(e=>({...e,params:{...e.params}}));s.reactive.beforeFeatureKey=s.reactive.features?.key||'';s.reactive.beforeFeatures=s.reactive.features?.key===features?.key?null:s.reactive.features;s.reactive.features=features;s.analysis=analysis;s.regions=regions;s.autoEffects=next;
      if(quick){s.enabled=true;s.auto=true;s.preview=true;s.duration=audio.duration;s.detectionKey=prepared.detectionKey;pending=null;syncProposal();}
      notice=tr('生成完了：','Generated: ')+result.length+(quick?tr('件。プレビューに反映しました。',' effects. Ready in preview.'):tr('件。AutoをONにして確認してください。',' FX. Enable Auto to review.'));J.studioChanged();
      if(quick&&result.length){const interlude=result.filter(e=>regions.find(r=>r.id===e.regionId)?.type==='Interlude'),preferred=[...interlude.filter(e=>!['Light Flash','Transition Accent'].includes(e.type)),...interlude,...result],fx=preferred.find(e=>E.reviewTime(s,e)!==null)||result[0];selectedEffect=fx.id;selectionActive=true;J.uiApi.pause();J.uiApi.seek(E.reviewTime(s,fx)??fx.start+Math.min(.5,(fx.end-fx.start)/2));}
    }catch(e){notice=e.name==='AbortError'?tr('中止しました。編集結果は保持しています。','Cancelled; edits retained.'):e.message;}finally{if(job?.ac===ac)job=null;sync();}
  }
  const copyState=()=>JSON.parse(JSON.stringify(state()));
  document.getElementById('audioFile').addEventListener('change',()=>job?.ac.abort(),true);
  const loadAudio=J.uiApi.loadAudioFile;J.uiApi.loadAudioFile=(...args)=>{job?.ac.abort();return loadAudio(...args);};
  button('Generate','全区間を生成','Generate all sections',()=>generate('all'),actions);
  button('RegenerateRegion','選択区間を再生成','Regenerate selected section',()=>generate('region'),actions);
  button('RegenerateEffect','選択FXを再生成','Regenerate selected FX',()=>generate('effect'),actions);
  const cancel=button('Cancel','解析・生成を中止','Cancel analysis / generation',()=>{job?.ac.abort();},actions);
  button('ResetAuto','自動演出をリセット','Reset Auto FX',()=>mutate(()=>{state().beforeGeneration=state().autoEffects;state().reactive.beforeFeatureKey=state().reactive.features?.key||'';state().reactive.beforeFeatures=null;state().autoEffects=state().autoEffects.filter(e=>e.locked);}),actions);
  button('RestoreGeneration','生成前へ戻す','Restore before generation',()=>{if(state().beforeGeneration)mutate(()=>{const r=state().reactive;state().autoEffects=state().beforeGeneration;state().beforeGeneration=null;if(r.beforeFeatureKey!==r.features?.key)r.features=r.beforeFeatures;r.beforeFeatures=null;r.beforeFeatureKey='';});},actions);
  const editor=el('details');editor.open=true;editor.append(el('summary',tr('エフェクト追加・個別編集','Add / edit individual FX')));controls.append(editor);
  const kind=input(editor,'Type','追加するエフェクト','Effect to add','text',F.types);
  function selectEffect(id){selectedEffect=id;selectionActive=true;characterMode.value='instrumental';characterMode.dispatchEvent(new Event('change'));sync();J.deletionUI?.sync();J.ui.need=true;}
  function addManual(type){if(busy())return;try{if(R.types.includes(type)&&!R.featuresFor(J.ui.project))throw new Error(tr('音源を読み込み「音声特徴量を解析」、または「自動作成」を先に押してください。','Load audio and use Analyze audio features or Create automatically first.'));if(state().manualEffects.length>=512)throw new Error(tr('手動エフェクトは512件までです。','Manual effect limit: 512.'));const {effect:e,outside}=E.manual(state(),type,J.ui.t,length());mutate(()=>{const s=state();s.manualEffects.push(e);s.enabled=true;s.manual=true;s.preview=true;selectedEffect=e.id;selectionActive=true;notice=outside?tr('現在位置は間奏区間外です。この位置に追加しました。再生位置を変えて追加できます。','The playhead is outside an instrumental section. Added at this exact position; seek elsewhere to add another.'):tr('追加しました。プレビューでドラッグして移動できます。','Added. Drag in the preview to move it.');});J.uiApi.pause();selectEffect(e.id);}catch(e){notice=e.message;sync();}}
  button('AddEffect','手動エフェクト追加','Add Manual FX',()=>addManual(kind.value),editor);
  const effectList=input(editor,'Effect','対象エフェクト','Target FX','text',[]);effectList.addEventListener('change',()=>{selectedEffect=effectList.value;selectionActive=true;characterMode.value='instrumental';characterMode.dispatchEvent(new Event('change'));sync();J.deletionUI?.sync();J.ui.need=true;});
  const eg=grid(editor);
  const common=[['name','名前','Name','text'],['type','エフェクトを差し替え','Replace effect type','text',F.types],['start','開始（秒）','Start (s)','number'],['end','終了（秒）','End (s)','number'],['duration','表示時間（秒）','Duration (s)','number'],['x','X（%）','X (%)','number'],['y','Y（%）','Y (%)','number'],['scale','拡大率（%）','Scale (%)','number'],['rotation','回転（°）','Rotation (°)','number'],['opacity','不透明度（%）','Opacity (%)','number'],['color','カラー','Color','color'],['blend','ブレンド','Blend','text',J.STUDIO_BLENDS],['speed','演出速度','Speed','number'],['intensity','演出強度（%）','Intensity (%)','number'],['beat','ビート連動','Beat response','checkbox'],['plane','歌詞との重なり','Relative to lyrics','text',['back','front']],['visible','個別表示','Visible','checkbox'],['locked','個別ロック','Locked','checkbox']];
  const percents=['x','y','scale','opacity','intensity'];
  for(const [key,ja,en,type,options] of common){const i=input(eg,'Effect-'+key,ja,en,type,options);fields[key]=i;if(['x','y','rotation'].includes(key))i.min=key==='rotation'?'-360':'-200';if(key==='scale'){i.min='5';i.max='1000';}if(['opacity','intensity'].includes(key))i.max='100';
    i.addEventListener('change',()=>{const e=current();if(!e)return;let value=type==='checkbox'?i.checked:type==='number'?i.valueAsNumber:i.value;if(type==='number'&&(!Number.isFinite(value)||!i.checkValidity())){sync();return;}if(percents.includes(key))value/=100;const patch=key==='duration'?{end:e.start+value}:{[key]:value};const next={...e,...patch};if(next.end<=next.start||next.end>86400){notice=tr('終了は開始より後にしてください。','End must follow start.');sync();return;}mutate(()=>F.updateEffect(state(),e.id,patch));});}
  const specific=el('details');specific.append(el('summary',tr('エフェクト固有の設定','Type-specific settings')));editor.append(specific);const pg=grid(specific);
  const paramLabels={count:['粒子・図形・軌跡の数','Count'],velocity:['速度','Velocity'],size:['サイズ（画面短辺比）','Size (fraction of short edge)'],lifetime:['粒子の寿命（秒）','Particle lifetime (s)'],direction:['移動・拡散方向（°）','Direction (degrees)'],spread:['拡散角度（°）','Spread (degrees)'],beatResponse:['ビート反応強度','Beat response'],brightness:['明るさ','Brightness'],duration:['発光・アクセント時間（秒）','Flash / accent duration (s)'],fade:['フェード（秒）','Fade (s)'],range:['演出範囲（短辺比）','Range (short edge fraction)'],sensitivity:['音量反応感度','Audio sensitivity'],lineWidth:['線幅（短辺比）','Line width'],rotationSpeed:['回転速度（°/秒）','Rotation speed (degrees/s)'],travel:['移動量','Travel'],zoom:['拡大縮小・脈動倍率','Zoom / pulse scale'],pulse:['パルス強度','Pulse strength'],length:['軌跡の長さ','Trail length'],glow:['発光強度','Glow'],shape:['図形タイプ','Shape'],accent:['アクセント種類','Accent type']};
  const typeParams={ 'Particle Burst':['count','velocity','size','lifetime','direction','spread','beatResponse'], 'Light Flash':['brightness','duration','fade','range','sensitivity'], 'Geometry Motion':['shape','count','size','lineWidth','rotationSpeed','direction','travel','zoom'], 'Audio Pulse':['pulse','zoom','sensitivity','fade','range'], 'Light Trails':['length','count','velocity','direction','glow','fade'], 'Transition Accent':['accent','duration','range','count','fade'] };
  Object.assign(typeParams,{'Audio Spectrum':['range','lineWidth'],'Audio Waveform':['range','lineWidth'],'Audio Reactive Transform':['shape','range','lineWidth']});
  for(const [key,[ja,en]] of Object.entries(paramLabels)){const options=key==='shape'?['circle','square','triangle','line']:key==='accent'?['flash','converge','gather','diffuse']:null,i=input(pg,'Param-'+key,ja,en,'number',options);paramFields[key]=i;if(F.paramSpecs[key]){const [,lo,hi]=F.paramSpecs[key];i.min=String(lo);i.max=String(hi);i.step=key==='count'?'1':'.001';}i.addEventListener('change',()=>{const e=current();if(!e)return;const value=options?i.value:i.valueAsNumber;if(!options&&(!Number.isFinite(value)||!i.checkValidity())){sync();return;}mutate(()=>F.updateEffect(state(),e.id,{params:{[key]:value}}));});}
  const reactivePanel=el('details',null,'ifxReactiveEditor');reactivePanel.open=true;reactivePanel.append(el('summary',tr('音楽連動・EQ・波形の詳細','Audio reaction / EQ / waveform details')));editor.append(reactivePanel);const reactionGrid=grid(reactivePanel);
  const reactionLabels={layout:['表示形式','Layout'],band:['反応する音域','Frequency band'],bars:['バー数','Bar count'],sensitivity:['感度','Sensitivity'],bassGain:['低音の感度','Bass sensitivity'],midGain:['中音の感度','Mid sensitivity'],trebleGain:['高音の感度','Treble sensitivity'],attackMs:['立ち上がり（ms）','Attack (ms)'],releaseMs:['戻り（ms）','Release (ms)'],smoothing:['滑らかさ','Smoothing'],peakHoldMs:['ピーク保持（ms）','Peak hold (ms)'],glow:['発光','Glow'],height:['波形・バーの高さ','Wave / bar height'],jitter:['音に合わせた揺れ','Audio-driven jitter'],scaleAmount:['音量による拡大','Audio scale'],rotationAmount:['ビート回転（度）','Beat rotation (degrees)'],moveAmount:['ビート移動量','Beat movement'],opacityAmount:['音量による透明度変化','Audio opacity'],trigger:['反応のきっかけ','Reaction source'],targetId:['反応させる図形・画像','Target shape / image']};
  const options={layout:['bars','mirror','circle','line'],band:['all','low','mid','high'],trigger:['rms','peak','onset','beat','low','mid','high'],targetId:[]},bounds={bars:[8,64,1],sensitivity:[0,4,.01],bassGain:[0,4,.01],midGain:[0,4,.01],trebleGain:[0,4,.01],attackMs:[5,500,1],releaseMs:[20,2000,1],smoothing:[0,.95,.01],peakHoldMs:[0,2000,1],glow:[0,1,.01],height:[.01,.8,.01],jitter:[0,.5,.01],scaleAmount:[0,2,.01],rotationAmount:[-90,90,1],moveAmount:[-.5,.5,.001],opacityAmount:[0,1,.01]};
  for(const [key,[ja,en]] of Object.entries(reactionLabels)){const i=input(reactionGrid,'Reactive-'+key,ja,en,options[key]?'text':'number',options[key]);reactiveFields[key]=i;if(bounds[key]){const [min,max,step]=bounds[key];Object.assign(i,{min:String(min),max:String(max),step:String(step)});}i.addEventListener('change',()=>{const e=current();if(!e||!R.types.includes(e.type))return;const value=options[key]?i.value:i.valueAsNumber;if(!options[key]&&(!Number.isFinite(value)||!i.checkValidity())){sync();return;}mutate(()=>F.updateEffect(state(),e.id,{reactive:{...e.reactive,[key]:value}}));});}
  reactivePanel.append(el('p',tr('画像は追加トラックをONにして素材を読み込んでください。対象がない場合は別の対象へ変更せず反応を停止します。音源の変更後は解析を更新してください。','For images, enable extra tracks and load the image. Missing targets suspend the reaction without retargeting. Refresh analysis after changing audio.')));
  async function analyzeReactive(){
    if(busy())return;
    const project=J.ui.project,epoch=J.projectSessionEpoch,audio=J.ui.audio,key=F.audioKey(audio),ac=new AbortController();
    const ticket=J.uiApi.captureAsyncProject();
    const current=()=>J.uiApi.canApplyAsyncProject(ticket)&&epoch===J.projectSessionEpoch&&audio===J.ui.audio;
    job={project,epoch,key,ac,startedEnabled:state().enabled};
    notice=tr('音声特徴量を解析中…','Analyzing audio features…');sync();
    try{
      const features=await R.prepare(audio,state().reactive.features,ac.signal);
      if(ac.signal.aborted||!current())return;
      J.uiApi.pushEdit();state().reactive.features=features;
      notice=tr('音楽連動の解析を更新しました。','Audio reaction features updated.');J.studioChanged();
    }catch(e){
      if(current())notice=e.name==='AbortError'?tr('解析を中止しました。','Analysis cancelled.'):e.message;
    }finally{
      if(job?.ac===ac)job=null;sync();
    }
  }
  const analyzeButton=button('AnalyzeReactive','音声特徴量を解析','Analyze audio features',analyzeReactive,advanced),featureStatus=el('p',null,'ifxFeatureStatus');advanced.append(featureStatus);
  function deleteEffect(){const e=current();if(!e||e.locked)return;mutate(()=>{const key=e.source==='auto'?'autoEffects':'manualEffects';state()[key]=state()[key].filter(x=>x.id!==e.id);selectedEffect='';selectionActive=false;});}
  function duplicateEffect(){const e=current();if(!e||busy())return;mutate(()=>{if(state().manualEffects.length>=512)throw new Error('Manual FX limit: 512');const next=F.effect({...e,id:F.id(),locked:false});state().manualEffects.push(next);state().enabled=true;state().manual=true;state().preview=true;selectedEffect=next.id;selectionActive=true;});selectEffect(selectedEffect);}
  button('Duplicate','選択FXを複製','Duplicate selected FX',duplicateEffect,editor);
  button('Delete','選択FXを削除','Delete selected FX',deleteEffect,editor);
  for(const [suffix,ja,en,delta] of [['Down','描画順を下へ','Lower in track',-1],['Up','描画順を上へ','Raise in track',1]])button(suffix,ja,en,()=>{const e=current();if(!e||e.locked)return;const key=e.source==='auto'?'autoEffects':'manualEffects',rows=state()[key],i=rows.findIndex(x=>x.id===e.id),next=i+delta;if(next<0||next>=rows.length)return;mutate(()=>[rows[i],rows[next]]=[rows[next],rows[i]]);},editor);
  button('Convert','選択Auto FXを手動へ変換','Convert selected Auto FX to Manual',()=>{const e=current();if(!e||e.source!=='auto'||e.locked)return;mutate(()=>{if(state().manualEffects.length>=512)throw new Error('Manual FX limit: 512');const next=F.effect({...e,id:F.id()});state().manualEffects.push(next);state().autoEffects=state().autoEffects.filter(x=>x.id!==e.id);selectedEffect=next.id;});},editor);
  button('SeekEffect','選択FXへシーク','Seek to selected FX',()=>{if(current())J.uiApi.seek(current().start+Math.min(.5,(current().end-current().start)/2));},editor);
  const directInput=input(editor,'Direct','プレビューでFXを直接編集','Edit FX directly in preview','checkbox');
  const characterMode=document.getElementById('studioCharacterMode'),fxOption=el('option','Instrumental FX');fxOption.value='instrumental';characterMode.append(fxOption);
  directInput.addEventListener('change',()=>{direct=directInput.checked;if(direct){characterMode.value='instrumental';characterMode.dispatchEvent(new Event('change'));}drawOverlay();});
  characterMode.addEventListener('change',()=>{direct=characterMode.value==='instrumental';directInput.checked=direct;drawOverlay();});
  editor.append(el('p',tr('直接編集時はFX中心をクリックして移動。四隅で拡大、上の丸で回転。個別選択・ロック・Undoに対応します。','Direct editing: click an FX center and drag to move; corners scale, top circle rotates. Selection, locks and Undo are per object.')));
  easy.append(el('p',tr('SRTと音源を読み込んだら、ボタン1つで間奏を演出できます。OFFでも追加した演出は残ります。','Load SRT and audio, then add instrumental effects with one click. Turning OFF keeps your effects.')));
  const easyGrid=grid(easy),method=input(easyGrid,'Method','追加方法','Add effects','text',[]);
  for(const [value,ja,en] of [['auto','おまかせ','Automatic'],['manual','手動で追加','Add manually']]){const o=el('option',tr(ja,en));o.value=value;method.append(o);}
  const easyStyle=input(easyGrid,'EasyStyle','演出スタイル','Effect style','text',[]),easyStrength=input(easyGrid,'EasyStrength','演出の強さ','Effect strength','text',[]);
  for(const [value,ja,en] of [['Auto','おまかせ','Automatic'],['Cyber','サイバー','Cyber'],['Pop','ポップ','Pop'],['Minimal','シンプル','Simple']]){const o=el('option',tr(ja,en));o.value=value;easyStyle.append(o);}
  for(const [value,ja,en] of [[25,'ひかえめ','Subtle'],[50,'ふつう','Normal'],[85,'派手','Bold']]){const o=el('option',tr(ja,en));o.value=String(value);easyStrength.append(o);}
  easyStyle.addEventListener('change',()=>{if(E.styles.includes(easyStyle.value))mutate(()=>state().style=easyStyle.value);});
  easyStrength.addEventListener('change',()=>{if(E.strengths.includes(Number(easyStrength.value)))mutate(()=>state().strength=Number(easyStrength.value));});
  const autoPanel=el('div',null,'ifxEasyAuto'),manualPanel=el('div',null,'ifxEasyManual');easy.append(autoPanel,manualPanel);
  const autoAdd=button('AutoAdd','✨ 間奏エフェクトを自動で追加','✨ Add instrumental effects automatically',()=>generate('easy'),autoPanel);autoAdd.className='ifx-primary';
  const easyCancel=button('EasyCancel','追加を中止','Cancel adding',()=>job?.ac.abort(),autoPanel);
  const typeLabels=[['✦ 粒子の広がり','✦ Particle burst'],['☀ 光のアクセント','☀ Light flash'],['◇ 動く図形','◇ Moving shapes'],['◎ 音に合わせた波紋','◎ Audio pulse'],['〰 光の軌跡','〰 Light trails'],['↗ 切り替えアクセント','↗ Transition accent'],['▥ 音のスペクトラム','▥ Audio spectrum'],['∿ 音の波形','∿ Audio waveform'],['◇ 音に反応する変形','◇ Audio reactive transform'],['▧ RGBグリッチ','▧ RGB glitch'],['☀ 発光','☀ Glow'],['↗ 動きのブラー','↗ Motion blur'],['◎ 放射状ブラー','◎ Radial blur'],['✧ 光の筋','✧ Light rays'],['↔ ズーム反応','↔ Zoom pulse'],['◧ ミラー','◧ Mirror'],['❖ 万華鏡','❖ Kaleidoscope'],['▦ フィルムノイズ','▦ Film grain']];
  const easyKind=input(manualPanel,'EasyType','エフェクトの種類','Effect type','text',[]);
  F.types.forEach((value,i)=>{const o=el('option',tr(...typeLabels[i]));o.value=value;easyKind.append(o);});
  const playhead=el('p',null,'ifxPlayhead');manualPanel.append(playhead);
  const manualAdd=button('ManualAdd','＋ この再生位置に追加','＋ Add at this playhead',()=>addManual(easyKind.value),manualPanel);manualAdd.className='ifx-primary';
  method.addEventListener('change',()=>{autoPanel.hidden=method.value!=='auto';manualPanel.hidden=method.value!=='manual';easyStyle.parentElement.hidden=easyStrength.parentElement.hidden=method.value!=='auto';});
  autoPanel.hidden=false;manualPanel.hidden=true;
  const easyList=input(easy,'EasyEffect','追加済みエフェクト','Added effects','text',[]);easyList.size=4;
  easyList.addEventListener('change',()=>{selectEffect(easyList.value);const e=current();if(e){J.uiApi.pause();J.uiApi.seek(E.reviewTime(state(),e)??e.start+Math.min(.5,(e.end-e.start)/2));}});
  const emptyList=el('p',tr('まだ演出はありません。おまかせ、または手動で追加してください。','No effects yet. Add automatically or manually.'));easy.append(emptyList);
  const easyEditor=el('div',null,'ifxEasyEditor'),basic=grid(easyEditor),basicFields={};easy.append(easyEditor);
  for(const [key,ja,en,type] of [['intensity','強さ（%）','Strength (%)','number'],['color','色','Color','color'],['duration','表示時間（秒）','Duration (s)','number']]){
    const i=input(basic,'Easy-'+key,ja,en,type);basicFields[key]=i;i.min=key==='duration'?'.01':'0';i.max=key==='intensity'?'100':'86400';if(key==='duration')i.step='.001';
    i.addEventListener('change',()=>{const e=current();if(!e||e.locked||busy())return;const value=type==='number'?i.valueAsNumber:i.value;
      if(type==='number'&&(!Number.isFinite(value)||!i.checkValidity())){sync();return;}
      const patch=key==='duration'?{end:e.start+value}:key==='intensity'?{intensity:value/100}:{color:value};
      if(key==='duration'&&patch.end>length()){notice=tr('表示時間は曲末までにしてください。','Set duration within the song end.');sync();return;}mutate(()=>F.updateEffect(state(),e.id,patch));
    });
  }
  const easyDuplicate=button('EasyDuplicate','複製','Duplicate',duplicateEffect,easyEditor),easyDelete=button('EasyDelete','削除','Delete',deleteEffect,easyEditor);
  button('DetailedEdit','詳細編集','Detailed editing',()=>{setMode('advanced');editor.open=true;editor.scrollIntoView({block:'nearest'});},easyEditor);
  easyEditor.append(el('p',tr('位置はプレビューでドラッグ。表示時間は下のタイムラインでも変更できます。','Drag in the preview to move. You can also resize the duration in the timeline below.')));
  const presetPanel=el('details');presetPanel.append(el('summary',tr('FXプリセット','FX presets')));controls.append(presetPanel);
  const presetName=input(presetPanel,'PresetName','プリセット名','Preset name','text'),presetList=input(presetPanel,'Preset','プリセット','Preset','text',[]);let selectedPreset='';presetList.addEventListener('change',()=>{selectedPreset=presetList.value;presetName.value=state().presets.find(p=>p.id===selectedPreset)?.name||'';});
  button('SavePreset','選択FXをプリセット保存','Save selected FX as preset',()=>{if(!current())return;mutate(()=>{if(state().presets.length>=100)throw new Error('Preset limit: 100');const p={id:F.id(),name:presetName.value||current().name,effect:F.effect(current())};state().presets.push(p);selectedPreset=p.id;});},presetPanel);
  button('ApplyPreset','プリセット適用','Apply preset',()=>{const e=current(),p=state().presets.find(p=>p.id===selectedPreset);if(!e||!p)return;mutate(()=>{const {id,source,start,end,regionId,locked,seed,...style}=p.effect;F.updateEffect(state(),e.id,{...style,presetId:p.id});});},presetPanel);
  button('RenamePreset','プリセット名変更','Rename preset',()=>mutate(()=>{const p=state().presets.find(p=>p.id===selectedPreset);if(p)p.name=(presetName.value||p.name).slice(0,100);}),presetPanel);
  button('DeletePreset','プリセット削除','Delete preset',()=>mutate(()=>state().presets=state().presets.filter(p=>p.id!==selectedPreset)),presetPanel);
  button('DuplicatePreset','プリセット複製','Duplicate preset',()=>mutate(()=>{const p=state().presets.find(p=>p.id===selectedPreset);if(p&&state().presets.length<100){const q=JSON.parse(JSON.stringify(p));q.id=F.id();q.name+=' copy';state().presets.push(q);selectedPreset=q.id;}}),presetPanel);
  const track=el('canvas',null,'ifxTracks');track.width=720;track.height=90;track.style.width='100%';track.style.touchAction='none';track.setAttribute('aria-label',tr('間奏FXタイムライン（数値入力でも編集可能）','Instrumental FX timeline (numeric editing also available)'));
  const trackPanel=el('div',null,'ifxTrackPanel');trackPanel.append(el('h3','Instrumental Auto FX / Manual FX'),track,el('p',tr('クリップをドラッグで移動、左右端で長さ変更。SRTの時刻は変更しません。','Drag a clip to move; drag either edge to resize. SRT timings stay unchanged.')));document.getElementById('studio-timeline').append(trackPanel);
  const span=()=>Math.max(1,length(),...all().map(e=>e.end)),point=e=>{const r=track.getBoundingClientRect();return{x:(e.clientX-r.left)*720/r.width,y:(e.clientY-r.top)*90/r.height};};
  function drawTracks(){playhead.textContent=tr('現在の再生位置：','Current playhead: ')+J.ui.t.toFixed(2)+tr('秒（最長3秒で追加）',' s (adds up to 3 seconds)');trackPanel.hidden=!state().enabled;trackPanel.querySelector('h3').textContent=mode==='easy'?tr('演出のタイムライン','Effect timeline'):'Instrumental Auto FX / Manual FX';const ctx=track.getContext('2d'),dur=span();ctx.clearRect(0,0,720,90);ctx.font='14px sans-serif';for(const [row,key,label,col] of [[0,'autoEffects',mode==='easy'?tr('自動','Auto'):'Auto FX','#547fb8'],[1,'manualEffects',mode==='easy'?tr('手動','Manual'):'Manual FX','#98754e']]){ctx.fillStyle='#242936';ctx.fillRect(105,12+row*34,610,28);ctx.fillStyle='#ddd';ctx.fillText(label,4,32+row*34);for(const e of state()[key]){const x=105+e.start/dur*610,w=Math.max(4,(e.end-e.start)/dur*610);ctx.globalAlpha=e.visible?1:.4;ctx.fillStyle=e.id===selectedEffect?'#79d9ae':col;ctx.fillRect(x,14+row*34,w,24);ctx.globalAlpha=1;ctx.save();ctx.beginPath();ctx.rect(x,14+row*34,w,24);ctx.clip();ctx.fillStyle='#fff';ctx.fillText((e.locked?'🔒 ':'')+(mode==='easy'?tr(...typeLabels[F.types.indexOf(e.type)]):e.name),x+3,31+row*34);ctx.restore();}}ctx.fillStyle='#e4bb72';ctx.fillRect(105+J.ui.t/dur*610,10,1,65);}
  track.addEventListener('pointerdown',e=>{if(e.button!==0||busy()||!state().enabled)return;const p=point(e),dur=span(),row=p.y>=46?1:0,time=(p.x-105)/610*dur,tolerance=9/610*dur,list=state()[row?'manualEffects':'autoEffects'],hits=list.filter(x=>time>=x.start-tolerance&&time<=x.end+tolerance),fx=hits.find(x=>x.id===selectedEffect)||hits.at(-1);if(!fx){J.uiApi.seek(Math.max(0,time));return;}selectedEffect=fx.id;selectionActive=true;characterMode.value='instrumental';characterMode.dispatchEvent(new Event('change'));sync();J.deletionUI?.sync();if(fx.locked)return;J.uiApi.pause();drag={effect:{...fx},point:p,time,dur,mode:Math.abs(p.x-(105+fx.start/dur*610))<9?'start':Math.abs(p.x-(105+fx.end/dur*610))<9?'end':'move',changed:false};track.setPointerCapture(e.pointerId);e.preventDefault();});
  track.addEventListener('pointermove',e=>{if(!drag||busy())return;const delta=(point(e).x-drag.point.x)/610*drag.dur,fx=drag.effect;let start=fx.start,end=fx.end;if(drag.mode==='move'){start=F.snapTime(Math.max(0,fx.start+delta),state().analysis,state().snap);end=start+fx.end-fx.start;}else if(drag.mode==='start')start=Math.min(end-.01,F.snapTime(Math.max(0,fx.start+delta),state().analysis,state().snap));else end=Math.max(start+.01,F.snapTime(fx.end+delta,state().analysis,state().snap));if(end>86400)return;if(!drag.changed){J.uiApi.pushEdit();drag.changed=true;}F.updateEffect(state(),fx.id,{start,end});J.ui.need=true;drawTracks();updateEffectFields();});
  const endDrag=()=>{if(drag?.changed)J.studioChanged();drag=null;};for(const event of ['pointerup','pointercancel','lostpointercapture'])track.addEventListener(event,endDrag);
  const view=document.getElementById('view'),overlay=el('canvas',null,'ifxOverlay');overlay.className='ifx-overlay';document.getElementById('viewport').append(overlay);let handles=[];
  function drawOverlay(){const e=current();overlay.hidden=!direct||!selectionActive||!state().enabled||!state().preview||J.ui.playing||J.ui.exporting||!e||!F.active(state(),J.ui.t,e.plane,true).some(x=>x.id===e.id);if(overlay.hidden){handles=[];return;}
    const r=view.getBoundingClientRect(),vp=document.getElementById('viewport').getBoundingClientRect();overlay.width=view.width;overlay.height=view.height;Object.assign(overlay.style,{left:r.left-vp.left+'px',top:r.top-vp.top+'px',width:r.width+'px',height:r.height+'px'});const c=overlay.getContext('2d'),k=view.width/r.width,x=e.x*view.width,y=e.y*view.height,rad=Math.max(20*k,Math.min(view.width,view.height)*e.params.range*e.scale),left=x-rad,top=y-rad;c.strokeStyle=e.locked?'#aeb7c7':'#79d9ae';c.fillStyle='#151b24';c.lineWidth=1.5*k;c.strokeRect(left,top,rad*2,rad*2);handles=[[left,top],[left+rad*2,top],[left+rad*2,top+rad*2],[left,top+rad*2]].map(([x,y])=>({x,y,mode:'scale'}));handles.push({x,y:top-24*k,mode:'rotate'});for(const h of handles){c.beginPath();c.arc(h.x,h.y,5*k,0,J.TAU);c.fill();c.stroke();}}
  const vpoint=e=>{const r=view.getBoundingClientRect();return{x:(e.clientX-r.left)*view.width/r.width,y:(e.clientY-r.top)*view.height/r.height};};
  view.addEventListener('pointerdown',e=>{if(!direct||e.button!==0||busy()||!state().enabled||J.ui.playing||J.ui.tap)return;const p=vpoint(e),r=view.getBoundingClientRect(),radius=12*view.width/r.width,handle=handles.find(h=>Math.hypot(h.x-p.x,h.y-p.y)<=radius);if(!handle){const hits=all().filter(x=>F.active(state(),J.ui.t,x.plane,true).some(a=>a.id===x.id)&&Math.hypot(x.x*view.width-p.x,x.y*view.height-p.y)<Math.max(25*view.width/r.width,Math.min(view.width,view.height)*x.params.range*x.scale));if(!hits.length){selectionActive=false;J.deletionUI?.sync();drawOverlay();return;}selectedEffect=(hits.find(x=>x.id===selectedEffect)||hits.at(-1)).id;sync();}const fx=current();if(!fx)return;selectionActive=true;view.focus({preventScroll:true});J.deletionUI?.sync();e.preventDefault();e.stopImmediatePropagation();if(fx.locked)return;previewDrag={effect:{...fx},point:p,mode:handle?.mode||'move',changed:false};view.setPointerCapture(e.pointerId);},true);
  view.addEventListener('pointermove',e=>{if(!previewDrag||busy())return;e.preventDefault();e.stopImmediatePropagation();const d=previewDrag,p=vpoint(e),fx=d.effect,dx=p.x-d.point.x,dy=p.y-d.point.y;if(!d.changed&&Math.hypot(dx,dy)<1)return;if(!d.changed){J.uiApi.pushEdit();d.changed=true;}const patch={};if(d.mode==='move'){patch.x=fx.x+dx/view.width;patch.y=fx.y+dy/view.height;}else{const x=fx.x*view.width,y=fx.y*view.height;if(d.mode==='scale')patch.scale=fx.scale*Math.hypot(p.x-x,p.y-y)/Math.max(1,Math.hypot(d.point.x-x,d.point.y-y));else patch.rotation=fx.rotation+(Math.atan2(p.y-y,p.x-x)-Math.atan2(d.point.y-y,d.point.x-x))/J.DEG;}F.updateEffect(state(),fx.id,patch);J.ui.need=true;updateEffectFields();drawOverlay();},true);
  for(const event of ['pointerup','pointercancel','lostpointercapture'])view.addEventListener(event,()=>{if(previewDrag?.changed)J.studioChanged();previewDrag=null;});
  const preview=J.drawLayerPreview;J.drawLayerPreview=(ctx,plan,t,opt)=>{const r=preview(ctx,plan,t,opt);if(ctx.canvas.id==='view'){drawOverlay();drawTracks();}return r;};
  function updateEffectFields(){const e=current();for(const [key,i] of Object.entries(fields)){i.disabled=!e||e.locked&&key!=='locked'||busy();if(!e)continue;if(i.type==='checkbox')i.checked=e[key];else i.value=String(key==='duration'?e.end-e.start:percents.includes(key)?Math.round(e[key]*10000)/100:e[key]);}for(const [key,i] of Object.entries(paramFields)){i.parentElement.hidden=!e||!(typeParams[e.type]||[]).includes(key);i.disabled=!e||e.locked||busy();if(e)i.value=String(e.params[key]);}updateReactiveFields();}
  function updateReactiveFields(){const e=current(),reactive=e&&R.types.includes(e.type);reactivePanel.hidden=!reactive;if(!reactive)return;const target=reactiveFields.targetId,choices=[['',tr('この図形を反応させる','React this shape')],...all().filter(x=>x.id!==e.id&&x.type!=='Audio Reactive Transform'&&!R.videoTypes.includes(x.type)).map(x=>['fx:'+x.id,x.name]),...J.ui.project.studio.layers.filter(x=>x.type!=='Lyrics').map(x=>['layer:'+x.id,x.name])];if(e.reactive.targetId&&!choices.some(([id])=>id===e.reactive.targetId))choices.push([e.reactive.targetId,tr('対象なし（反応を停止）','Missing target (reaction suspended)')]);target.replaceChildren(...choices.map(([value,name])=>{const o=el('option',name);o.value=value;return o;}));for(const [key,i] of Object.entries(reactiveFields)){i.disabled=e.locked||busy();i.value=String(e.reactive[key]);i.parentElement.hidden=key==='bars'&&e.type!=='Audio Spectrum'||key==='jitter'&&e.type!=='Audio Waveform'||key==='targetId'&&e.type!=='Audio Reactive Transform';}}
  let lastProject=null,lastCueKey='';
  function sync(){const s=state();if(!s)return;
    if(job&&(job.project!==J.ui.project||job.epoch!==J.projectSessionEpoch||job.key!==F.audioKey(J.ui.audio)||job.startedEnabled&&!s.enabled)){job.ac.abort();}
    if(lastProject!==J.ui.project){lastProject=J.ui.project;selectionActive=false;pending=null;selectedEffect='';selectedRegion='';notice='';lastCueKey='';proposalKey='';syncProposal();}
    const key=F.detectionKey(F.timelineInput(J.ui.project,J.ui.plan),length(),s.minGap,s.boundary);
    if(lastCueKey&&key!==lastCueKey&&s.regions.length){detect();notice=tr('歌詞・全長が変わりました。再検出候補を確認してください。編集区間は保持しています。','Lyrics / duration changed. Review new candidates; edited sections are retained.');}lastCueKey=key;
    for(const [key,i] of Object.entries(settings)){if(i.type==='checkbox')i.checked=s[key];else i.value=String(s[key]);i.disabled=busy()&&key!=='enabled';}controls.disabled=!s.enabled||!!J.ui.exporting||J.layerSession.busy;
    cancel.disabled=!job;for(const b of actions.querySelectorAll('button'))if(b!==cancel)b.disabled=!!job;
    duration.value=String(length());duration.disabled=!!J.ui.audio;
    if(!s.regions.some(r=>r.id===selectedRegion))selectedRegion=s.regions[0]?.id||'';regionList.replaceChildren(...s.regions.map(r=>{const o=el('option',`${r.name}: ${r.start.toFixed(2)} – ${r.end.toFixed(2)} s`);o.value=r.id;return o;}));regionList.value=selectedRegion;
    for(const [key,i] of Object.entries(regionFields)){const r=region();i.disabled=!r||busy();if(r){if(i.type==='checkbox')i.checked=r[key];else i.value=String(r[key]);}}
    if(!all().some(e=>e.id===selectedEffect)){selectedEffect=all()[0]?.id||'';selectionActive=false;}effectList.replaceChildren(...all().map(e=>{const o=el('option',`${e.source==='auto'?'Auto':'Manual'}: ${e.name}${e.locked?' 🔒':''}`);o.value=e.id;return o;}));effectList.value=selectedEffect;
    presetList.replaceChildren(...s.presets.map(p=>{const o=el('option',p.name);o.value=p.id;return o;}));if(!s.presets.some(p=>p.id===selectedPreset))selectedPreset=s.presets[0]?.id||'';presetList.value=selectedPreset;
    const valid=!!J.videoAnalysisUI?.valid&&!!J.ui.project.videoAnalysis?.result;
    status.textContent=(s.enabled?tr('間奏演出ON','Instrumental FX ON'):tr('間奏演出OFF（データ保持）','Instrumental FX OFF (data retained)'))+' · '+tr('自動 ','Auto ')+s.autoEffects.length+(s.auto?' ON':' OFF')+' / '+tr('手動 ','Manual ')+s.manualEffects.length+(s.manual?' ON':' OFF')+'\n'+(mode==='advanced'&&s.avoidPeople?(valid?tr('一致する映像解析結果で配置候補を評価します。回避は推定です。','Matching video results are used for placement; avoidance is heuristic.'):tr('有効な映像解析なし：通常配置。人物回避は未適用。','No valid matching video analysis: normal placement; people avoidance unavailable.')):'')+'\n'+notice;
    for(const [i,value,values] of [[easyStyle,s.style,E.styles],[easyStrength,String(s.strength),E.strengths.map(String)]]){
      i.querySelector('[data-custom]')?.remove();if(!values.includes(value)){const o=el('option',tr('詳細設定の値を使用','Using advanced value'));o.value=value;o.dataset.custom='true';i.append(o);}i.value=value;i.disabled=busy();
    }
    autoAdd.disabled=manualAdd.disabled=easyKind.disabled=method.disabled=busy();easyCancel.hidden=!job;easyCancel.disabled=!job;
    mood.value=s.reactive.preset;reactiveStrength.querySelector('[data-custom]')?.remove();if(!E.strengths.includes(s.strength)){const o=el('option',tr('詳細設定の値を使用','Using advanced value'));o.value=String(s.strength);o.dataset.custom='true';reactiveStrength.append(o);}reactiveStrength.value=String(s.strength);mood.disabled=reactiveStrength.disabled=createReactive.disabled=analyzeButton.disabled=busy();cancelReactive.hidden=!job;cancelReactive.disabled=!job;
    for(const [key,i] of Object.entries(reactiveSwitches)){i.checked=s.reactive[key];i.disabled=busy();}
    const features=s.reactive.features;featureStatus.textContent=features?tr('保存済み音声特徴量：','Saved audio features: ')+features.rate.toFixed(1)+' Hz / '+features.duration.toFixed(2)+tr('秒。',' s. ')+(R.featuresFor(J.ui.project)?tr('同じ解析をプレビューとMP4に使用します。','Preview and MP4 use the same analysis.'):tr('音源が異なります。解析を更新してください。','Audio differs; refresh analysis.')):tr('音声特徴量は未解析です。音源を読み込み解析してください。','Audio features are not analyzed. Load audio and analyze it.');
    if(features&&!R.featuresFor(J.ui.project))status.textContent+='\n'+tr('音源が変わりました。「自動作成」で解析を更新してください。','Audio changed. Use Create automatically to refresh analysis.');
    playhead.textContent=tr('現在の再生位置：','Current playhead: ')+J.ui.t.toFixed(2)+tr('秒（最長3秒で追加）',' s (adds up to 3 seconds)');
    easyList.replaceChildren(...all().map(e=>{const index=F.types.indexOf(e.type),o=el('option',`${e.source==='auto'?tr('自動','Auto'):tr('手動','Manual')} · ${tr(...typeLabels[index])} · ${e.start.toFixed(2)}–${e.end.toFixed(2)}s${e.locked?' 🔒':''}`);o.value=e.id;return o;}));easyList.value=selectedEffect;easyList.disabled=busy()||!all().length;emptyList.hidden=!!all().length;
    const effect=current();easyEditor.hidden=!effect;for(const [key,i] of Object.entries(basicFields)){i.disabled=!effect||effect.locked||busy();if(effect)i.value=String(key==='duration'?Math.round((effect.end-effect.start)*1000)/1000:key==='intensity'?Math.round(effect.intensity*10000)/100:effect.color);}
    easyDelete.disabled=!effect||effect.locked||busy();easyDuplicate.disabled=!effect||busy();
    exportNote.textContent=mode==='easy'?tr('完成MP4にも演出が反映されます。','Your effects also appear in completed MP4.'):tr('完成MP4・簡易動画に間奏FXを含みます。字幕フロント／マット・PNG連番は歌詞専用で、間奏FXを含みません。','Completed / simple MP4 includes Instrumental FX. Subtitle front / matte and PNG sequences remain lyric-only and exclude FX.');
    updateEffectFields();drawTracks();drawOverlay();
    // FX tracks remain accessible when the additional-layer extension is OFF.
    if(!J.studioOn(J.ui.project,'timeline'))controls.append(trackPanel);else document.getElementById('studio-timeline').append(trackPanel);
  }
  duration.addEventListener('change',()=>{if(!duration.checkValidity()||!Number.isFinite(duration.valueAsNumber)){sync();return;}mutate(()=>state().duration=duration.valueAsNumber);detect();sync();});
  const guide=el('a',tr('間奏演出の操作ガイド','Instrumental FX guide')),exportNote=el('p');guide.href=document.documentElement.lang==='en'?'../docs/INSTRUMENTAL_FX.en.html':'docs/INSTRUMENTAL_FX.html';guide.target='_blank';guide.rel='noopener';root.append(guide,exportNote);
  // Keep the complete v1.1 simple editor available inside Advanced mode.
  const legacyPanel=el('details',null,'ifxLegacySimple');legacyPanel.append(el('summary',tr('従来のかんたん個別操作（v1.1）','Legacy simple editing (v1.1)')));while(easy.firstChild)legacyPanel.append(easy.firstChild);advanced.append(legacyPanel);
  easy.append(el('p',tr('SRTと音源を読み込み、曲の雰囲気を選んで「自動作成」。音の変化に合わせて演出します。','Import SRT and audio, choose the mood, then Create automatically. Effects follow the actual audio.')));
  const simpleGrid=grid(easy),mood=input(simpleGrid,'Mood','曲の雰囲気','Song mood','text',[]),reactiveStrength=input(simpleGrid,'ReactiveStrength','演出の強さ','Effect strength','text',[]),reactiveSwitches={};
  for(const [value,ja,en] of [['Ballad','バラード','Ballad'],['Rock','ロック','Rock'],['EDM','EDM','EDM'],['Pop','ポップ','Pop'],['Cinematic','シネマティック','Cinematic'],['Lo-Fi','Lo-Fi','Lo-Fi']]){const o=el('option',tr(ja,en));o.value=value;mood.append(o);}mood.addEventListener('change',()=>mutate(()=>state().reactive.preset=mood.value));
  for(const [value,ja,en] of [[25,'ひかえめ','Subtle'],[50,'ふつう','Normal'],[85,'派手','Bold']]){const o=el('option',tr(ja,en));o.value=String(value);reactiveStrength.append(o);}reactiveStrength.addEventListener('change',()=>{if(E.strengths.includes(Number(reactiveStrength.value)))mutate(()=>state().strength=Number(reactiveStrength.value));});
  for(const [key,id,ja,en] of [['spectrum','EQ','EQを表示','Show EQ'],['waveform','Wave','波形を表示','Show waveform'],['video','Video','映像エフェクト','Video effects']]){const i=input(simpleGrid,id,ja,en,'checkbox');reactiveSwitches[key]=i;i.addEventListener('change',()=>mutate(()=>state().reactive[key]=i.checked));}
  const createReactive=button('CreateReactive','✨ 音楽連動エフェクトを自動作成','✨ Create audio-reactive effects automatically',()=>generate('reactive'),easy);createReactive.className='ifx-primary';
  const cancelReactive=button('CancelReactive','作成を中止','Cancel creation',()=>job?.ac.abort(),easy);
  J.instrumentalFXUI={target:()=>selectionActive?current():null,busy,clear:()=>{selectionActive=false;previewDrag=null;drag=null;drawOverlay();}};
  const old=J.syncLayerUI;J.syncLayerUI=()=>{old();sync();};setMode('easy');J.syncLayerUI();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
})();
