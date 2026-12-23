/* Controls for the extension catalogue, exclusions and the choreography clock. */
(() => {
'use strict';
const tr = J.layerText;
const el = (tag, text='') => {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
};
const button = (text, action) => {
  const node = el('button',text);
  node.type = 'button';
  node.addEventListener('click',action);
  return node;
};
const labels = {
  layout:['レイアウト','Layout'], enter:['登場','Entrance'], hold:['保持','Hold'], exit:['退場','Exit'],
  decor:['装飾','Decoration'], treat:['文字加工','Text treatment'], bg:['背景','Background'],
  cam:['カメラ','Camera'], fx:['画面効果','Screen effect'], trans:['カット間のつなぎ','Transition'],
};

function boot() {
  const host = document.getElementById('workspaceStyles');
  const preview = document.getElementById('workspacePreviewHeader');
  const api = J.uiApi;
  const dlg = el('dialog');
  dlg.id = 'phaseOneTools';
  dlg.className = 'terms';
  const title = el('h2',tr('演出部品とピッチ','Technique parts & motion pitch'));
  title.id = 'phaseOneTitle';
  dlg.setAttribute('aria-labelledby',title.id);
  const openFrom = event => {
    opener = event.currentTarget;
    sync();
    dlg.showModal();
  };
  let opener;
  const caption = tr('演出部品とピッチ…','Technique parts & pitch…');
  host.append(button(caption,openFrom));
  preview.append(button(caption,openFrom));
  const expansion = el('input');
  expansion.type = 'checkbox';
  expansion.id = 'phaseExtraParts';
  const expansionLabel = el('label',tr('追加分2を自動抽選に含める','Include Expansion 2 in random draws'));
  expansionLabel.prepend(expansion);
  const status = el('p');
  status.setAttribute('role','status');
  const target = el('p');
  const input = el('input');
  input.id = 'phasePitch';
  input.type = 'number';
  input.min = '.3'; input.max = '1.2'; input.step = '.1';
  const pitchLabel = el('label',tr('演出ピッチ（倍率）','Motion pitch (multiplier)'));
  pitchLabel.append(input);
  const focusLine = () => {
    const p=J.ui.project, view=api.cueSelectionSnapshot();
    const index=p.subtitleCues?.findIndex(c=>c.id===view?.editCueId);
    return (index >= 0 ? J.ui.plan.lines.find(l=>l.index===index) : null) || J.cueAtTime(J.ui.plan,J.ui.t);
  };
  function editProject(change) {
    if (J.ui.exporting || J.ui.tap || !api.cueSelectionSnapshot()) return;
    api.pushEdit();
    change(J.ui.project);
    api.replan();
    api.flushSave();
  }
  function pitch(useCue, reset=false) {
    const line = focusLine(), value=input.valueAsNumber;
    if (useCue && (!line || J.ui.project.overrides?.[line.index]?.lock)) {
      status.textContent=tr('編集できる字幕を選んでください。','Select an unlocked subtitle.');
      return;
    }
    if (!reset && (!Number.isFinite(value) || !input.validity.valid)) {
      status.textContent=tr('0.3〜1.2を入力してください。','Enter a value from 0.3 to 1.2.');
      return;
    }
    editProject(p=>{
      if (!useCue) {
        for (const item of Object.values(p.overrides || {})) {
          if (item?.lock && item.motionPitch == null) item.motionPitch=J.normalizeMotionPitch(p.motionPitch);
        }
        p.motionPitch=J.normalizeMotionPitch(value);
        return;
      }
      if (reset) { if (p.overrides?.[line.index]) delete p.overrides[line.index].motionPitch; return; }
      p.overrides ||= {};
      (p.overrides[line.index] ||= {}).motionPitch=J.normalizeMotionPitch(value);
    });
    sync();
  }
  expansion.addEventListener('change',()=>editProject(p=>{p.extra2=expansion.checked;}));
  const group = el('select');
  group.setAttribute('aria-label',tr('演出グループ','Technique group'));
  for (const key of J.GROUP_KEYS) {
    const option=el('option',tr(...labels[key]));
    option.value=key;
    group.append(option);
  }
  const part = el('select');
  part.setAttribute('aria-label',tr('演出部品','Technique part'));
  function populateParts() {
    const key=group.value;
    part.replaceChildren(...J.order(key).filter(id=>J.blacklistEligible(key,id)).map(id=>{
      const option=el('option',J.registry(key)[id].name);
      option.value=id;
      return option;
    }));
  }
  group.addEventListener('change',populateParts);
  const list = el('ul');
  const file = el('input');
  file.type='file'; file.accept='.json,application/json'; file.hidden=true;
  let importGeneration=0;
  function updateList() {
    list.replaceChildren(...J.readBlacklist().map(([key,id])=>{
      const item=el('li',tr(...labels[key])+' · '+J.registry(key)[id].name+' ');
      item.append(button(tr('解除','Allow again'),()=>store(J.readBlacklist().filter(([g,k])=>g!==key||k!==id))));
      return item;
    }));
  }
  function store(entries) {
    status.textContent=J.writeBlacklist(entries) ? tr('ブラックリストを保存しました。','Blacklist saved.')
      : tr('ブラウザに保存できませんでした。','The browser could not save the blacklist.');
    updateList();
  }
  file.addEventListener('change',async()=>{
    const f=file.files[0], generation=++importGeneration;
    if (!f) return;
    try {
      if (f.size > 1024*1024) throw new Error(tr('JSONは1MB以下にしてください。','Use a JSON file under 1 MB.'));
      const entries=J.parseBlacklist(JSON.parse(await f.text()));
      if (generation===importGeneration && dlg.open) store(entries);
    } catch (error) {
      if (generation===importGeneration && dlg.open) status.textContent=error.message;
    } finally { if (generation===importGeneration) file.value=''; }
  });
  const rowA=el('p');
  rowA.className='row';
  rowA.append(pitchLabel,button(tr('全体に適用','Apply globally'),()=>pitch(false)),
    button(tr('この字幕に適用','Apply to this subtitle'),()=>pitch(true)),
    button(tr('この字幕を全体値に戻す','Use global pitch for this subtitle'),()=>pitch(true,true)));
  const rowB=el('p');
  rowB.className='row';
  rowB.append(group,part,button(tr('除外に追加','Exclude part'),()=>{
    if (part.value) store([...J.readBlacklist(),[group.value,part.value]]);
  }));
  const rowC=el('p');
  rowC.className='row';
  rowC.append(button(tr('JSONを保存','Export JSON'),async()=>{
    try { await J.saveFile('synthia-technique-blacklist.json',JSON.stringify(J.blacklistFile(J.readBlacklist()),null,2)); }
    catch (error) { status.textContent=error.message; }
  }),button(tr('JSONを読み込む','Import JSON'),()=>file.click()));
  dlg.append(title,expansionLabel,target,rowA,el('h3',tr('ブラックリスト','Technique blacklist')),
    el('p',tr('次のおまかせ・シャッフル・再抽選に適用します。既存カットと手動指定は保持されます。','Applies to future auto, shuffle and reroll selections. Existing cuts and manual choices are kept.')),
    rowB,list,rowC,file,status,button(tr('閉じる','Close'),()=>dlg.close()));
  function sync() {
    const p=J.ui.project, line=focusLine();
    expansion.checked=J.setOn(p,'extra2');
    input.value=String(J.normalizeMotionPitch(p.motionPitch));
    target.textContent=tr('全体','Global')+' ×'+input.value+(line ? ' · '+tr('字幕','Cue')+' '+(line.index+1)+' ×'+J.cueMotionPitch(p,line.index) : '');
    populateParts();
    updateList();
  }
  dlg.addEventListener('close',()=>{importGeneration++;file.value='';opener?.focus({preventScroll:true});});
  document.body.append(dlg);
}
if (document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot);
else boot();
})();
