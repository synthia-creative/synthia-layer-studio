/* Editing-only media references never enter the serialized project. */
(() => {
'use strict';
const $ = id => document.getElementById(id), tr = J.layerText;
const session = { background: null, front: null, matte: null, busy: false, generation: {}, preview: 'composite' };
J.layerSession = session;
J.pausePreviewMedia = () => { for (const m of [session.background, session.front, session.matte]) if (m?.video) m.el.pause(); };
let renderer = null, spectrumPreview = null;
const dirty = () => { if (J.ui) J.ui.need = true; };
function syncMedia(m, t, playing) {
  if (!m?.video) return;
  const v = m.el, target = Math.max(0, Math.min(t, m.duration - 0.001));
  const rate = J.ui.previewRate || 1;
  if (v.playbackRate !== rate) v.playbackRate = rate;
  if (!v.seeking && Math.abs(v.currentTime - target) > (playing ? 0.15 : 0.0005)) v.currentTime = target;
  if (playing && t < m.duration) { if (v.paused) v.play().catch(() => {}); } else v.pause();
}
function fit(ctx, m, w, h) {
  const ratio = Math.min(w / m.width, h / m.height), dw = m.width * ratio, dh = m.height * ratio;
  ctx.drawImage(m.el, (w - dw) / 2, (h - dh) / 2, dw, dh);
}
J.drawLayerPreview = (ctx, plan, t, opt) => {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  const display = opt?.simpleSettingsPreview ? 'composite' : session.preview;
  const mode = J.normalizeLayerMode(J.ui.project.layerMode);
  const opacity = J.normalizeBackgroundOpacity(J.ui.project.layerBackgroundOpacity);
  if (!renderer || renderer.w !== w || renderer.h !== h || renderer.mode !== mode) { renderer = new J.LayerRenderer(w, h, mode, opacity); spectrumPreview = null; }
  renderer.backgroundOpacity = opacity;
  renderer.hideDecorativeText = J.ui.project.hideDecorativeText === true;
  let pixels = renderer.draw(plan, t, opt.fast);
  const playing = J.previewRunning();
  syncMedia(session.background, t, playing);
  for (const m of [session.front, session.matte]) {
    if (J.ui.project.spectrumMode === 'external') syncMedia(m, t, playing);
    else if (m?.video && !m.el.paused) m.el.pause();
  }
  if (J.ui.project.spectrumMode === 'generated') {
    const native = J.drawNativeSpectrumPixels(w, h, t);
    if (native) pixels = J.composeLayerPixels(native, pixels, mode);
  } else if (J.ui.project.spectrumMode !== 'none' && session.front && t < J.spectrumDuration(session.front, session.matte)) {
    if (!spectrumPreview || spectrumPreview.front !== session.front || spectrumPreview.matte !== session.matte)
      spectrumPreview = new J.SpectrumReader(session.front, session.matte, w, h);
    if (session.front.el.readyState >= 2 && (!session.matte || session.matte.el.readyState >= 2)) {
      pixels = J.composeLayerPixels(spectrumPreview.framePixels(J.ui.project.spectrumLayout), pixels, mode);
    }
  }
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
  if (display === 'matte') ctx.drawImage(renderer.pair(pixels).matte, 0, 0);
  else if (display === 'front') ctx.drawImage(renderer.pair(pixels).front, 0, 0);
  else {
    if (session.background) fit(ctx, session.background, w, h);
    let title = null;
    try {
      const s = J.ui.project.simpleExport;
      const span = J.simpleExportSpan(s.duration, plan.fps, J.uiApi.exportRange());
      title = J.simpleTitleFrame(ctx, s.title, t, span);
    } catch (_) { /* An invalid duration is reported beside simple export. */ }
    J.drawSimpleTitle(ctx, title, 'backing');
    renderer.layer.getContext('2d').putImageData(new ImageData(pixels, w, h), 0, 0);
    if (J.composeInstrumentalStudio) J.composeInstrumentalStudio(ctx, J.ui.project, t, renderer.layer, undefined, true);
    else if (J.studioOn(J.ui.project, 'timeline')) J.composeStudioLayers(ctx, J.ui.project, t, renderer.layer);
    else ctx.drawImage(renderer.layer, 0, 0);
    J.drawSimpleTitle(ctx, title, 'text');
  }
  ctx.restore();
};
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
function button(id, text, fn) { const b = el('button', text); b.type = 'button'; b.id = id; b.addEventListener('click', fn); return b; }
function fileInput(id, text, accept, fn) {
  const label = el('label', text, 'file'), input = el('input'); input.type = 'file'; input.id = id; input.accept = accept;
  let request = 0;
  input.addEventListener('change', async () => {
    const f = input.files?.[0];
    if (!f) return;
    const id = ++request, ticket = J.uiApi.captureAsyncProject();
    const current = () => id === request && J.uiApi.canApplyAsyncProject(ticket);
    try { await fn(f, Array.from(input.files), current); }
    catch (e) { if (id === request && J.uiApi.canApplyAsyncProject(ticket)) status(e.message, true); }
    finally { if (id === request) input.value = ''; }
  });
  label.append(input); return label;
}
const cueDrafts = new Map();
let showingCueError = false;
function status(text, error = false) {
  const draftError = [...cueDrafts.values()].find(d => d.error)?.error;
  const s = $('layerStatus'); s.textContent = draftError || text; s.classList.toggle('error', !!draftError || error);
}
function syncCueErrors() {
  const error = [...cueDrafts.values()].find(d => d.error)?.error;
  J.layerCueEditsInvalid = !!error;
  J.refreshWorkspaceSave?.();
  if (error) status(error, true); else if (showingCueError) status('');
  showingCueError = !!error;
  for (const id of ['layerExport', 'layerExportFront']) if ($(id)) $(id).disabled = session.busy || !!error || !!J.nativeSpectrumBlocked?.();
  document.querySelectorAll('.cue-actions button[id^="cue-add-"]').forEach(b => {
    b.disabled = session.busy || !!error || b.dataset.duplicateCue === 'true';
  });
  if ($('layerAddCue')) {
    const atZero = J.ui.project.subtitleCues?.some(c => c.start === 0);
    $('layerAddCue').disabled = session.busy || !!error || !!atZero;
    $('layerAddCue').title = atZero ? tr('先頭の字幕が0秒から始まるため追加できません。', 'The first cue starts at zero; there is no room before it.') : tr('0秒から最初の字幕までの範囲に、最長3秒で追加します。', 'Add up to 3 seconds from zero, ending before the first cue.');
  }
  for (const id of ['layerShiftBack', 'layerShiftForward']) if ($(id)) $(id).disabled = session.busy || !J.ui.project.subtitleCues?.length;
  J.syncFillerUI?.();
  syncSimpleExportUI();
  J.refreshBatchCueScope?.(J.uiApi.cueSelectionSnapshot());
}
function changed() { const a = J.uiApi; a.pause(); a.syncUI(); a.replan(); a.flushSave(); }
async function loadMedia(key, file, videoOnly) {
  const ticket = J.uiApi.captureAsyncProject();
  const n = session.generation[key] = (session.generation[key] || 0) + 1;
  if (key === 'background') J.videoAnalysisMediaChanged?.(true);
  status(tr('読み込み中…', 'Loading…'));
  const m = await J.loadLayerMedia(file, videoOnly);
  if (key === 'background' && m.video) {
    try { m.videoDuration = await J.probeBackgroundVideo(m); }
    catch (e) { m.simpleError = tr('背景動画を簡易出力できません: ', 'Cannot export this video background: ') + e.message; }
  }
  if (session.generation[key] !== n || !J.uiApi.canApplyAsyncProject(ticket)) { m.dispose(); return; }
  if ((key === 'matte' || key === 'front' && !session.front) && session[key === 'front' ? 'matte' : 'front']) {
    try { J.validateSpectrum(key === 'front' ? m : session.front, key === 'matte' ? m : session.matte, J.ui.project.fps); }
    catch (e) { m.dispose(); throw e; }
  }
  if (key === 'front' && session.front) clearMedia('matte');
  session[key]?.dispose(); session[key] = m;
  if (key === 'background') J.videoAnalysisMediaChanged?.();
  if (key === 'front') J.ui.project.spectrumMode = 'external';
  if (m.video) { m.el.addEventListener('seeked', dirty); m.el.addEventListener('loadeddata', dirty); }
  $('layerName-' + key).textContent = file.name;
  if (key !== 'background') J.uiApi.replan();
  status(tr('読み込みました。素材はこの作業中だけ保持します。', 'Loaded. Media is kept for this editing session only.'));
  J.syncLayerUI(); dirty();
}

async function loadSpectrumPair(frontFile, matteFile) {
  const ticket = J.uiApi.captureAsyncProject();
  const ftoken = session.generation.front = (session.generation.front || 0) + 1;
  const mtoken = session.generation.matte = (session.generation.matte || 0) + 1;
  status(tr('スペアナのペアを読み込み中…', 'Loading spectrum pair…'));
  const loaded = await Promise.allSettled([J.loadLayerMedia(frontFile, true), J.loadLayerMedia(matteFile, true)]);
  const dispose = () => loaded.forEach(r => { if (r.status === 'fulfilled') r.value.dispose(); });
  if (ftoken !== session.generation.front || mtoken !== session.generation.matte || !J.uiApi.canApplyAsyncProject(ticket)) { dispose(); return; }
  const failed = loaded.find(r => r.status === 'rejected');
  if (failed) { dispose(); throw failed.reason; }
  const [front, matte] = loaded.map(r => r.value);
  try { J.validateSpectrum(front, matte, J.ui.project.fps); } catch (e) { dispose(); throw e; }
  for (const [key, media] of [['front', front], ['matte', matte]]) {
    session[key]?.dispose(); session[key] = media;
    media.el.addEventListener('seeked', dirty); media.el.addEventListener('loadeddata', dirty);
    $('layerName-' + key).textContent = media.name;
  }
  J.ui.project.spectrumMode = 'external';
  J.uiApi.replan(); J.syncLayerUI(); dirty();
  status(tr('対応マットを自動読込: ', 'Matching matte loaded: ') + matteFile.name);
}
async function selectSpectrumFront(file, selected) {
  const epoch = J.projectSessionEpoch;
  const fronts = selected.filter(f => !/_matte_dark\.[^.]+$/i.test(f.name));
  if (fronts.length !== 1) throw new Error(tr('フロント1本を選んでください。対応マットは任意です。', 'Select one front video, optionally with its matching matte.'));
  const front = fronts[0], matte = J.findSpectrumMatte(selected, front);
  if (matte) return loadSpectrumPair(front, matte);
  if (selected.length > 1) throw new Error(tr('同名_matte_darkの組み合わせが見つかりません。', 'No matching _matte_dark pair was found.'));
  await loadMedia('front', front, true);
  if (epoch !== J.projectSessionEpoch) return;
  status(session.matte ? tr('フロントとマットで合成します。', 'Compositing with front and matte.') : tr('フロントを読み込みました。マットなし：RGB 000000だけを透明にして合成します。', 'Front loaded. No matte: only RGB 000000 is transparent.'));
}
function spectrumControls(panel) {
  panel.append(el('p', tr('フロントと同名_matte_darkを2本まとめて選ぶと、自動でペアを読み込みます。', 'Select both the front and its _matte_dark file to load the pair automatically.'), 'note spectrum-external'));
  const placement = el('div', null, 'spectrum-placement');
  const grid = el('div', null, 'spectrum-position');
  for (const [key, ja, en, min, max] of [
    ['left', '左から（画面幅%）', 'Left (% of frame width)', -100, 100],
    ['bottom', '下から（画面高%）', 'Bottom (% of frame height)', -100, 100],
    ['scaleX', '横倍率（%）', 'Horizontal scale (%)', 1, 400],
    ['scaleY', '縦倍率（%）', 'Vertical scale (%)', 1, 400],
  ]) {
    const label = el('label', tr(ja, en)), input = el('input');
    input.type = 'number'; input.min = min; input.max = max; input.step = '0.5'; input.id = 'spectrum-' + key;
    input.setAttribute('aria-label', tr(ja, en));
    input.addEventListener('input', () => {
      if (!Number.isFinite(input.valueAsNumber)) return;
      J.ui.project.spectrumLayout = J.normalizeSpectrumLayout({ ...J.ui.project.spectrumLayout, [key]: input.valueAsNumber });
      J.uiApi.flushSave(); dirty();
    });
    input.addEventListener('change', () => J.syncLayerUI());
    label.append(input); grid.append(label);
  }
  placement.append(el('h3', tr('スペアナの位置・倍率', 'Spectrum position and scale')), grid,
    button('spectrumReset', tr('基本位置に戻す', 'Reset position'), () => {
      J.ui.project.spectrumLayout = J.defaultSpectrumLayout(); J.uiApi.flushSave(); J.syncLayerUI(); dirty();
    }));
  panel.append(placement);
}


function clearMedia(key) {
  session.generation[key] = (session.generation[key] || 0) + 1;
  session[key]?.dispose(); session[key] = null; $('layerName-' + key).textContent = tr('未選択', 'None');
  if (key === 'background') J.videoAnalysisMediaChanged?.();
  if (key !== 'background') {
    J.uiApi.replan();
    if (key === 'matte' && session.front) status(tr('マットを解除しました。RGB 000000だけを透明にします。', 'Matte removed. Only RGB 000000 is transparent.'));
  }
  J.syncLayerUI(); dirty();
}
let downloadUrls = [];
function clearDownloads() {
  $('layerDownloads')?.replaceChildren();
  downloadUrls.forEach(url => URL.revokeObjectURL(url)); downloadUrls = [];
}
// Called by the single project-reset transaction, including confirm() fallback.
// Release project assets before replanning so old durations cannot leak back in.
J.resetLayerProjectSession = () => {
  for (const key of ['background', 'front', 'matte']) {
    session.generation[key] = (session.generation[key] || 0) + 1;
    session[key]?.dispose(); session[key] = null;
    $('layerName-' + key).textContent = tr('未選択', 'None');
    $('layerFile-' + key).value = '';
  }
  spectrumPreview = null; renderer = null;
  session.preview = 'composite'; $('layerPreview').value = 'composite';
  cueDrafts.clear(); cueSignature = ''; showingCueError = false; J.layerCueEditsInvalid = false;
  simpleProject = null; simpleMaterials = null; simpleInvalidDraft = false;
  clearDownloads(); status(''); $('layerProgress').value = 0;
};
function offerDownloads(files, title, project) {
  clearDownloads();
  const prefix = (title || 'project').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
  const links = files.map(file => {
    const a = el('a', file.filename ? tr('透過PNG ZIPを保存', 'Save transparent PNG ZIP') : file.name === 'simple_video.mp4' ? tr('完成MP4を保存', 'Save completed MP4') : file.name.includes('_matte_dark') ? tr('マットMP4を保存', 'Save matte MP4') : tr('フロントMP4を保存', 'Save front MP4'));
    a.href = URL.createObjectURL(file.blob); downloadUrls.push(a.href);
    a.download = file.filename || (J.studioOn(project, 'export') && project.studio.output.filename ? J.studioOutputName(project) + (file.name === 'simple_video.mp4' ? '.mp4' : '_' + file.name) : prefix + '_' + file.name); a.title = a.download;
    $('layerDownloads').append(a);
    return a;
  });
  // Keep these links alive so each file can also be saved by an explicit user click.
  links.forEach(a => a.click());
}
window.addEventListener('pagehide', e => { if (!e.persisted) clearDownloads(); });
async function exportPair() {
  return exportVideo(false);
}
async function runExport(prepare, render, readyMessage) {
  if (J.ui.exporting || session.busy) return;
  // Commit the focused editor before capturing the plan; never export stale valid data.
  document.activeElement?.blur();
  syncCueErrors();
  if (J.layerCueEditsInvalid) return;
  try {
    if (!prepare()) return;
    J.videoAnalysisBeforeExport?.();
    J.uiApi.pause();
    const ac = new AbortController(); J.ui.exporting = ac; session.busy = true;
    for (const m of [session.background, session.front, session.matte]) if (m?.video) m.el.pause();
    // Disable mutation while a fixed project/plan is encoded.
    const controls = [...document.querySelectorAll('#app button, #app input, #app select, #app textarea')];
    const disabled = controls.map(e => e.disabled);
    controls.forEach(e => { e.disabled = true; }); $('layerCancel').disabled = false;
    $('layerCancel').hidden = false; $('layerProgress').hidden = false; $('layerProgress').value = 0;
    clearDownloads();
    status(tr('フォントを準備中…', 'Preparing fonts…'));
    try {
      const project = structuredClone(J.ui.project), plan = J.ui.plan, range = J.uiApi.exportRange();
      await J.saveStudioSnapshot?.();
      const files = await render({ plan, project, range, signal: ac.signal,
        onProgress(p, m) { $('layerProgress').value = p; status(m); } });
      if (ac.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      offerDownloads(files, project.title, project);
      status(readyMessage);
    } finally {
      controls.forEach((e, i) => { e.disabled = disabled[i]; });
      J.ui.exporting = null; session.busy = false; $('layerCancel').hidden = true; $('layerProgress').hidden = true; dirty(); J.syncLayerUI();
    }
  } catch (e) { status(e.name === 'AbortError' ? tr('出力を中止しました。', 'Export cancelled.') : e.message, e.name !== 'AbortError'); }
}
function exportVideo(simple, frontOnly = false) {
  let spectrum;
  return runExport(() => {
    if (simple && $('simpleExport').disabled) return false;
    spectrum = J.getSpectrumForExport();
    return true;
  }, async ({ onProgress, ...args }) => {
    const fonts = J.fontsOfPlan(args.plan);
    await J.ensureFonts(args.project.lyrics, fonts);
    const missing = J.missingUserFonts(fonts);
    if (missing.length) throw new Error(tr('旧フォントファイルの指定を、PCにインストール済みの書体または標準書体に変更してください: ', 'Replace legacy file-font selections with installed PC fonts or built-in fonts: ') + missing.join(', '));
    const label = simple ? tr('完成MP4を生成中', 'Encoding completed MP4') : frontOnly ? tr('フロントMP4を生成中', 'Encoding front MP4') : tr('ペア動画を生成中', 'Encoding pair');
    const options = { ...args, spectrum, onProgress: (p, m) => onProgress(p, label + ' ' + m) };
    const result = simple ? await J.exportSimpleVideo({ ...options, background: session.background, audio: J.ui.audio }) : frontOnly ? await J.exportLayerFront(options) : await J.exportLayerPair(options);
    return result.files;
  }, tr('MP4を生成しました。保存先に見当たらない場合は、下の保存リンクをタップしてください。', 'MP4 is ready. If it did not download, tap a save link below.'));
}
J.exportLayerPNG = () => runExport(() => {
  if (simpleInvalidDraft) throw new Error(invalidExportDuration());
  return true;
}, async ({ onProgress, ...args }) => {
  const blob = await J.exportStudioPNG({ ...args, onProgress: (p, m) => onProgress(p, tr('透過PNGを生成中 ', 'Rendering transparent PNG ') + m) });
  return [{ filename: J.studioOutputName(args.project) + '_lyrics_png.zip', blob }];
}, tr('透過PNG ZIPを生成しました。保存先に見当たらない場合は、下の保存リンクをタップしてください。', 'Transparent PNG ZIP is ready. If it did not download, tap the save link below.'));
let simpleProject = null, simpleInvalidDraft = false, simpleMaterials = null;
const invalidExportDuration = () => tr('出力時間を正しく入力してください。', 'Enter a valid duration.');
function syncSimpleExportUI() {
  if (!$('simpleExport') || session.busy) return;
  const project = J.ui.project, input = $('simpleDuration');
  const projectChanged = simpleProject !== project;
  if (projectChanged) { simpleProject = project; simpleInvalidDraft = false; }
  const materials = [session.background, session.front, session.matte, J.ui.audio?.buffer, project.spectrumMode,
    JSON.stringify((J.ui.plan?.lines || []).map(c => [c.start, c.end]))];
  const materialsChanged = !projectChanged && simpleMaterials && materials.some((v, i) => v !== simpleMaterials[i]);
  simpleMaterials = materials;
  const settings = project.simpleExport = J.normalizeSimpleExport(project.simpleExport);
  const recalculate = settings.duration == null || materialsChanged;
  if (recalculate) {
    settings.duration = J.simpleMaterialDuration(J.ui.plan, J.ui.audio, project.spectrumMode === 'external' ? session.front : null, project.spectrumMode === 'external' ? session.matte : null, session.background);
    simpleInvalidDraft = false;
    if (materialsChanged) J.uiApi.flushSave();
  }
  if (projectChanged || recalculate || (!simpleInvalidDraft && document.activeElement !== input)) input.value = settings.duration;
  $('simpleNoAudio').checked = !settings.includeAudio;
  J.syncSimpleTitleUI?.(projectChanged);
  let span, reason = '';
  try {
    if (simpleInvalidDraft) throw new Error(invalidExportDuration());
    span = J.simpleExportSpan(settings.duration, project.fps, J.uiApi.exportRange());
    const titleError = J.simpleTitleDraftError?.() || J.simpleTitleError(settings.title);
    if (titleError) throw new Error(titleError);
  } catch (e) { reason = e.message; }
  if (session.background?.simpleError) reason = session.background.simpleError;
  if (J.layerCueEditsInvalid) reason = tr('字幕の時刻エラーを修正してください。', 'Correct the subtitle timing error.');
  if (J.nativeSpectrumBlocked?.()) reason = tr('音源を読み込み、スペアナ解析の完了を待ってください。', 'Load audio and wait for spectrum analysis to finish.');
  $('simpleExport').disabled = !!reason;
  input.setAttribute('aria-invalid', String(simpleInvalidDraft));
  const help = $('simpleExportInfo'); help.classList.toggle('error', !!reason);
  help.textContent = reason || tr(`実際の映像：${span.duration.toFixed(3)}秒・${span.frames}フレーム（${project.fps}fps）。`, `Video: ${span.duration.toFixed(3)}s · ${span.frames} frames (${project.fps}fps).`)
    + (span.t0 ? tr(` 開始：${span.t0.toFixed(3)}秒。`, ` Starts at ${span.t0.toFixed(3)}s.`) : '')
    + (settings.includeAudio && J.ui.audio?.buffer ? tr(' 音源あり。', ' Audio included.') : tr(' 音声なし。', ' No audio.'))
    + (!settings.title.enabled ? tr(' タイトルなし。', ' No title.') : settings.title.all ? tr(' タイトル：全編。', ' Title: whole video.') : tr(` タイトル：${settings.title.start}〜${settings.title.end}秒。`, ` Title: ${settings.title.start}–${settings.title.end}s.`))
    + (settings.title.enabled && !J.simpleTitleWindow(settings.title, span) ? tr(' タイトル区間は出力範囲外です。', ' Title is outside the export range.') : '');
  if ($('simpleSettingsInfo')) { $('simpleSettingsInfo').textContent = help.textContent; $('simpleSettingsInfo').classList.toggle('error', !!reason); }
}
J.syncSimpleExportUI = syncSimpleExportUI;
function simpleExportControls(panel) {
  panel.append(button('simpleExport', tr('簡易動画MP4を出力', 'Export simple video MP4'), () => exportVideo(true)));
  const controls = el('div', null, 'simple-export-controls');
  const label = el('label', tr('出力時間（秒）', 'Duration (seconds)')), input = el('input');
  input.id = 'simpleDuration'; input.type = 'number'; input.min = '0.001'; input.max = '86400'; input.step = 'any'; input.required = true;
  input.setAttribute('aria-label', tr('完成MP4・透過PNGの出力時間（秒）', 'Completed MP4 and transparent PNG duration (seconds)'));
  input.addEventListener('input', () => {
    const value = input.valueAsNumber;
    simpleInvalidDraft = !Number.isFinite(value) || value <= 0 || value > 86400;
    if (!simpleInvalidDraft) { J.ui.project.simpleExport.duration = value; J.uiApi.flushSave(); }
    syncSimpleExportUI();
  });
  label.append(input);
  const audio = el('label', null, 'simple-audio'), check = el('input'); check.type = 'checkbox'; check.id = 'simpleNoAudio';
  check.addEventListener('change', () => { J.ui.project.simpleExport.includeAudio = !check.checked; J.uiApi.flushSave(); syncSimpleExportUI(); });
  audio.append(check, document.createTextNode(tr('音源を含めない', 'Exclude audio')));
  controls.append(label, audio); J.mountSimpleSettings(panel, controls);
  const help = el('p', null, 'note'); help.id = 'simpleExportInfo'; help.setAttribute('role', 'status'); panel.append(help);
  panel.append(el('p', tr('画像・動画背景＋スペアナ＋字幕を1本のMP4にします。背景動画は0秒から再生し、終了後は最終フレームを保持。背景の音声は使わず、読み込んだ音源だけを使用します。',
    'Exports an image/video background, spectrum and subtitles as one MP4. Background video starts at zero and holds its final frame. Only separately loaded audio is used, not the background soundtrack.'), 'note'));
}
const batchSelection = new Set();
let batchSession, batchControls, batchState;
function clearBatchSelection() {
  batchSelection.clear();
  batchState = null;
}
function syncBatchSelection(view) {
  if (view && batchSession !== view.sessionToken) {
    batchSession = view.sessionToken;
    clearBatchSelection();
    $('layerCues')?.querySelectorAll('.cue-batch-check:checked').forEach(box => { box.checked = false; });
  }
}
J.refreshBatchCueScope = view => {
  syncBatchSelection(view);
  if (!batchControls) return;
  const { scope, action, count, run, summary } = batchControls;
  const anchor = scope.value === 'part' ? view?.playbackLineIndex : null;
  const available = !!view && !J.ui.exporting && !J.ui.tap && !session.busy && !J.workspaceCueDraftState();
  const unchanged = batchState && batchState.plan === J.ui.plan && batchState.anchor === anchor &&
    batchState.scope === scope.value && batchState.action === action.value && batchState.available === available;
  if (unchanged) return;
  batchState = { plan:J.ui.plan, anchor, scope:scope.value, action:action.value, available };
  count.hidden = action.value !== 'cuts';
  if (!available) {
    run.disabled = true;
    summary.textContent = tr('入力や処理の完了後に一括編集できます。', 'Batch editing is available after the current edit or operation.');
    return;
  }
  const { targets, skipped, part } = J.batchCueTargets(J.ui.project,J.ui.plan,scope.value,batchSelection,anchor,action.value);
  run.disabled = !targets.length;
  const total = targets.length, excluded = skipped.locked + skipped.unavailable + skipped.unchanged;
  const counts = tr(`${total}件が対象 · ${excluded}件は対象外（ロック・変更不要・対象外の字幕）`,
    `${total} eligible · ${excluded} excluded (locked, unchanged or unsupported)`);
  summary.textContent = scope.value !== 'part' ? counts : part == null
    ? tr('再生位置を対象パートの字幕内に合わせてください。', 'Move the playhead into a subtitle in the target part.')
    : tr(`パート ${part + 1} · `,`Part ${part + 1} · `) + counts;
};

function mountCueBatch(root) {
  const panel = el('details', null, 'cue-batch');
  panel.id = 'cueBatch';
  panel.append(el('summary',tr('字幕一括編集','Batch subtitle editing')));
  const controls = el('div',null,'cue-toolbar');
  const select = (id, label, options) => {
    const field = el('select'); field.id = id; field.setAttribute('aria-label',label);
    for (const [value, ja, en] of options) {
      const item = el('option',tr(ja,en)); item.value = value; field.append(item);
    }
    controls.append(field);
    return field;
  };
  const scope = select('cueBatchScope',tr('一括編集の対象','Batch edit scope'),[
    ['selected','選択した字幕','Selected subtitles'], ['part','現在のパート（再生位置）','Current part (playhead)'],
  ]);
  const action = select('cueBatchAction',tr('一括編集の操作','Batch edit action'),[
    ['cuts','カット数を変更','Change cut count'], ['reroll','再抽選（微調整）','Reroll (fine-tune)'],
    ['lock','ロック','Lock'], ['unlock','ロック解除','Unlock'],
  ]);
  const count = select('cueBatchCuts',tr('カット数','Cut count'),
    Array.from({length:12}, (_, index) => [String(index+1),String(index+1),String(index+1)]));
  const summary = el('p',null,'note'); summary.id = 'cueBatchTargets'; summary.setAttribute('role','status');
  const result = el('p',null,'note'); result.id = 'cueBatchResult'; result.setAttribute('role','status');
  const refresh = () => { batchState = null; J.refreshBatchCueScope(J.uiApi.cueSelectionSnapshot()); };
  const run = button('cueBatchApply',tr('一括で適用','Apply batch edit'),() => {
    try {
      const { changed, unsupported, skipped } = J.uiApi.applyBatchCueEdit({
        scope:scope.value, action:action.value, count:Number(count.value), selected:batchSelection,
      });
      const excluded = unsupported + skipped.unavailable + skipped.locked + skipped.unchanged;
      result.textContent = changed
        ? tr(`${changed}件を変更、${excluded}件は変更なし。Undoで一括操作を取り消せます。`,
          `Changed ${changed}, left ${excluded} unchanged. Undo restores the batch.`)
        : tr('変更なし。対象・ロック状態・指定カット数を確認してください。','No changes. Check the selection, locks and cut count.');
    } catch (error) { result.textContent = error.message; }
    refresh();
  });
  controls.append(run,button('cueBatchClear',tr('字幕選択をクリア','Clear checked subtitles'),() => {
    clearBatchSelection();
    root.querySelectorAll('.cue-batch-check').forEach(box => { box.checked = false; });
    refresh();
  }));
  for (const field of [scope,action]) field.addEventListener('change',refresh);
  panel.append(el('p',tr('通常字幕が対象です。チェック欄は本文の編集対象とは別です。',
    'Applies to regular subtitles. Checkboxes are separate from the text editing selection.'),'note'),controls,summary,result);
  root.append(panel);
  batchControls = { panel, scope, action, count, run, summary };
  refresh();
}

function cueTable() {
  const root = $('layerCues'), cues = J.ui.project.subtitleCues;
  cueRowUpdates = [];
  root.replaceChildren(); root.hidden = !Array.isArray(cues);
  if (!cues) { batchControls = null; return; }
  const title = el('summary', tr('SRTの本文・開始・終了を編集', 'Edit SRT text, start and end'));
  root.append(title);
  const addCue = afterIndex => {
    if (J.layerCueEditsInvalid) return;
    if (J.ui.project.subtitleCues.length >= 20000) { status(tr('字幕は20,000件まで追加できます。', 'The limit is 20,000 cues.'), true); return; }
    J.uiApi.pushEdit(); const index = J.addLayerCue(J.ui.project, afterIndex);
    changed(); J.editLayerCueText(index);
    J.uiApi.toast(tr('通常字幕を追加しました。本文と時刻を編集できます（Ctrl+Zで戻す）。', 'Normal cue added. Edit its text and times (Ctrl+Z to undo).'));
  };
  const add = button('layerAddCue', tr('先頭に字幕を追加', 'Add subtitle at start'), () => addCue(null));
  const toolbar = el('div', null, 'cue-toolbar'); toolbar.append(add);
  for (const [id, delta] of [['layerShiftBack', -0.1], ['layerShiftForward', 0.1]]) {
    const label = (delta > 0 ? '+' : '-') + '0.1' + tr('秒', 's');
    const shift = button(id, label, () => {
      document.activeElement?.blur(); syncCueErrors();
      if (J.layerCueEditsInvalid) return;
      try {
        const next = J.prepareLayerCueShift(J.ui.project.subtitleCues, delta);
        J.uiApi.pushEdit(); J.ui.project.subtitleCues = next;
        J.ui.project.timing.lineTimes = {}; J.ui.project.exportRange = null;
        changed(); status('');
        J.uiApi.toast(tr('全字幕を' + label + '移動しました（Ctrl+Zで戻せます）。', 'All cues shifted ' + label + ' (Ctrl+Z to undo).'));
      } catch (e) { status(e.message, true); showingCueError = true; }
    });
    shift.title = tr('全字幕の開始・終了を移動。0秒より前の開始は0秒に固定し、長さが0以下になる場合は変更しません。', 'Shift all starts and ends. Starts clamp at zero; no changes if any duration would be zero or negative.');
    shift.setAttribute('aria-label', tr('全字幕を' + label + '移動', 'Shift all subtitles ' + label));
    shift.addEventListener('pointerdown', e => e.preventDefault());
    toolbar.append(shift);
  }
  root.append(toolbar, el('p', tr('テキストを空欄にすると描画しません。追加では3秒の字幕を追加し、他の字幕の時刻は動かしません。重なる場合は時刻を調整してください。',
    'Empty text draws nothing. Adding inserts a 3-second cue without moving other cues. Adjust times if they overlap.'), 'note'));
  const idCounts = new Map();
  syncBatchSelection(J.uiApi.cueSelectionSnapshot());
  const liveIds = new Set(cues.map(cue => cue.id));
  for (const id of batchSelection) if (!liveIds.has(id)) batchSelection.delete(id);
  if (batchControls) root.append(batchControls.panel);
  else mountCueBatch(root);
  for (const cue of cues) idCounts.set(cue.id, (idCounts.get(cue.id) || 0) + 1);
  cues.forEach((initialCue, i) => {
    let cue = initialCue;
    const row = el('div', null, 'layer-cue'), label = el('strong', String(i + 1));
    row.dataset.workspaceCue = cue.id;
    const duplicate = idCounts.get(cue.id) > 1;
    const currentIndex = () => {
      const all = J.ui.project.subtitleCues;
      if (duplicate || !Array.isArray(all)) return -1;
      return all.indexOf(cue);
    };
    row.addEventListener('focusin', event => {
      if (event.target.classList.contains('cue-batch-check')) return;
      const view = J.uiApi.cueSelectionSnapshot();
      if (view && currentIndex() >= 0) J.uiApi.selectEditCue(view.sessionToken, view.planRevision, cue.id);
      J.refreshWorkspaceCues?.();
    });
    row.classList.toggle('is-filler', !!cue.filler);
    if (cue.filler) row.append(el('span', tr('フィラー', 'Filler'), 'filler-badge'));
    const start = el('input'), end = el('input'), text = el('textarea');
    [start, end].forEach(e => { e.type = 'number'; e.step = '0.001'; e.min = '0'; });
    start.value = cue.start; end.value = cue.end; text.value = cue.text; text.rows = Math.min(4, cue.text.split('\n').length + 1);
    const draft = cueDrafts.get(cue.id);
    if (draft) { start.value = draft.start; end.value = draft.end; text.value = draft.text; }
    start.setAttribute('aria-label', tr('字幕', 'Cue ') + (i + 1) + tr(' 開始秒', ' start seconds'));
    end.setAttribute('aria-label', tr('字幕', 'Cue ') + (i + 1) + tr(' 終了秒', ' end seconds'));
    text.setAttribute('aria-label', tr('字幕', 'Cue ') + (i + 1) + tr(' 本文', ' text'));
    const feedback = el('span', null, 'cue-error'); feedback.id = 'cue-error-' + i; feedback.setAttribute('role', 'status');
    cueRowUpdates.push(next => {
      cue = next;
      if (cueDrafts.has(cue.id)) return;
      start.value = cue.start;
      end.value = cue.end;
      if (text.value !== cue.text) text.value = cue.text;
      text.rows = Math.min(4, cue.text.split('\n').length + 1);
    });
    if (duplicate) {
      feedback.textContent = tr('字幕IDが重複しているため、この行は編集できません。', 'This row cannot be edited because its subtitle ID is duplicated.');
      for (const control of [start, end, text]) {
        control.readOnly = true;
        control.setAttribute('aria-describedby', feedback.id);
      }
    }
    const readDraft = event => {
      const d = { base: JSON.stringify(cue), start: start.value, end: end.value, text: text.value, error: '' };
      try {
        if (d.start === '' || d.end === '') throw new Error(tr('開始・終了時刻を入力してください。', 'Enter both start and end times.'));
        if (event.target === start && Number.isFinite(+d.start)) { d.end = String(+d.start + (cue.end - cue.start)); end.value = d.end; }
        if (!Number.isFinite(+d.start) || !Number.isFinite(+d.end) || +d.start < 0 || +d.end <= +d.start)
          throw new Error(tr('開始は0秒以上、終了は開始より後にしてください。', 'Start must be at least zero; end must be after start.'));
        d.next = { start: +d.start, end: +d.end, text: d.text };
      } catch (e) { d.error = tr('字幕 ' + (i + 1) + '：', 'Cue ' + (i + 1) + ': ') + e.message; }
      cueDrafts.set(cue.id, d); feedback.textContent = d.error;
      for (const input of [start, end]) { input.setAttribute('aria-invalid', String(!!d.error)); input.setAttribute('aria-describedby', feedback.id); }
      syncCueErrors(); return d;
    };
    const save = event => {
      const index = currentIndex();
      if (index < 0 || !J.uiApi.cueSelectionSnapshot()) return;
      const d = readDraft(event); if (d.error) return;
      const modified = d.next.start !== cue.start || d.next.end !== cue.end || d.next.text !== cue.text;
      if (modified) {
        J.uiApi.pushEdit(); J.editLayerCue(J.ui.project, index, d.next);
      }
      cueDrafts.delete(cue.id); syncCueErrors();
      if (modified) {
        const next = J.ui.project.subtitleCues;
        // 同じ並びを保つ単独編集では、入力欄やTabの移動先を作り直さない。
        keepCueRows = next.length === cueRows.length && next.every((item, i) => item.id === cueRows[i].id);
        try { changed(); } finally { keepCueRows = false; }
      }
    };
    [start, end, text].forEach(e => {
      e.addEventListener('input', event => { if (currentIndex() >= 0) readDraft(event); });
      e.addEventListener('change', save);
    });
    if (draft) { feedback.textContent = draft.error; for (const input of [start, end]) input.setAttribute('aria-invalid', String(!!draft.error)); }
    const actions = el('div', null, 'cue-actions');
    const checkbox = el('input',null,'cue-batch-check'); checkbox.type = 'checkbox';
    checkbox.checked = batchSelection.has(cue.id); checkbox.disabled = duplicate || !!cue.filler;
    checkbox.setAttribute('aria-label',tr(`字幕 ${i + 1} を一括編集に選択`,`Select subtitle ${i + 1} for batch editing`));
    const checkLabel = el('label',tr('一括選択','Batch select'),'cue-batch-check-label');
    checkLabel.prepend(checkbox);
    checkbox.addEventListener('change',() => {
      if (currentIndex() < 0) { checkbox.checked = false; return; }
      if (checkbox.checked) batchSelection.add(cue.id); else batchSelection.delete(cue.id);
      batchState = null;
      J.refreshBatchCueScope(J.uiApi.cueSelectionSnapshot());
    });
    const insert = button('cue-add-' + i, tr('この後に追加', 'Add after'), () => {
      const index = currentIndex(); if (index >= 0) addCue(index);
    });
    const remove = button('cue-delete-' + i, tr('削除', 'Delete'), () => {
      const index = currentIndex(); if (index < 0) return;
      J.uiApi.pushEdit(); J.deleteLayerCue(J.ui.project, index); cueDrafts.delete(cue.id); syncCueErrors(); changed();
      J.uiApi.toast(tr('字幕を削除しました（Ctrl+Zで戻せます）。', 'Subtitle deleted (Ctrl+Z to undo).'));
    });
    if (duplicate) {
      insert.dataset.duplicateCue = 'true';
      insert.disabled = remove.disabled = true;
    }
    insert.setAttribute('aria-label', tr('字幕' + (i + 1) + 'の後に追加', 'Add after cue ' + (i + 1)));
    remove.setAttribute('aria-label', tr('字幕' + (i + 1) + 'を削除', 'Delete cue ' + (i + 1)));
    actions.append(checkLabel, insert, remove);
    row.append(label, start, el('span', '→'), end, text, feedback, actions); root.append(row);
  });
}
J.workspaceCueDraftState = () => J.layerCueEditsInvalid ? 'invalid' : cueDrafts.size ? 'pending' : null;
J.editLayerCueText = index => {
  J.openWorkspace?.('editor');
  const root = $('layerCues'); root.open = true;
  const text = root.querySelectorAll('textarea')[index];
  text?.scrollIntoView({ block: 'center' }); text?.focus();
};
let cueSignature = '';
let cueRows = [];
let cueRowUpdates = [];
let keepCueRows = false;
function mountPartEditor() {
  const input = $('lyrics'), originalLabel = input.getAttribute('aria-label');
  const controls = el('div', null, 'cue-toolbar'); controls.id = 'partControls';
  const help = el('p', tr('本文は変更できません。Enterで区切りを追加（行頭なら上、それ以外は下）し、空行をBackspace／Deleteで削除します。↵は字幕本文内の改行です。',
    'Text is protected. Enter adds a break above the cue at its start, otherwise below; Backspace/Delete removes a blank separator. ↵ marks a line break within the cue.'), 'note');
  help.id = 'partHelp';
  const srt = () => Array.isArray(J.ui.project.subtitleCues);
  const target = action => J.partEditTarget(J.ui.project.subtitleCues, input.selectionStart, input.selectionEnd, action);
  const update = J.syncPartEditor = () => {
    controls.hidden = help.hidden = !srt();
    input.readOnly = false;
    input.setAttribute('aria-label', srt() ? tr('字幕のパート区切り編集（本文は変更できません）', 'Subtitle part breaks (text protected)') : originalLabel);
    if (srt()) input.setAttribute('aria-describedby', help.id); else input.removeAttribute('aria-describedby');
    add.disabled = !srt() || session.busy || J.layerCueEditsInvalid || target('add') < 0;
    remove.disabled = !srt() || session.busy || J.layerCueEditsInvalid || (target('backward') < 0 && target('forward') < 0);
  };
  const edit = action => {
    if (!srt() || session.busy || J.ui.exporting || J.layerCueEditsInvalid) return;
    const i = target(action); if (i < 0) return;
    const beforeText = action === 'add' && input.selectionStart === J.subtitlePartRows(J.ui.project.subtitleCues)[i].start;
    const scroll = input.scrollTop;
    J.uiApi.pushEdit(); J.ui.project.subtitleCues[i].partBefore = action === 'add';
    changed();
    const row = J.subtitlePartRows(J.ui.project.subtitleCues)[i];
    // Inserting above a cue keeps the caret with its text, as in a text editor.
    const caret = action === 'add' && !beforeText ? row.start - 1 : row.start;
    input.focus(); input.setSelectionRange(caret, caret); input.scrollTop = scroll; update();
  };
  const add = button('partAdd', tr('区切り追加', 'Add part break'), () => edit('add'));
  const remove = button('partRemove', tr('区切り削除', 'Remove part break'), () => edit(target('backward') >= 0 ? 'backward' : 'forward'));
  for (const b of [add, remove]) b.addEventListener('pointerdown', e => e.preventDefault());
  controls.append(add, remove); input.after(controls, help);
  input.addEventListener('keydown', e => {
    if (!srt() || e.isComposing) return;
    if ((e.ctrlKey || e.metaKey) && ['z', 'y'].includes(e.key.toLowerCase())) {
      e.preventDefault(); e.stopPropagation();
      if (!session.busy && !J.ui.exporting) J.uiApi.edGo(e.key.toLowerCase() === 'y' || e.shiftKey ? 1 : -1);
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && ['Enter', 'Backspace', 'Delete'].includes(e.key)) {
      e.preventDefault(); edit(e.key === 'Enter' ? 'add' : e.key === 'Backspace' ? 'backward' : 'forward');
    }
  });
  input.addEventListener('beforeinput', e => {
    if (!srt()) return;
    e.preventDefault();
    if (['insertLineBreak', 'insertParagraph'].includes(e.inputType)) edit('add');
    else if (e.inputType === 'deleteContentBackward') edit('backward');
    else if (e.inputType === 'deleteContentForward' || e.inputType === 'deleteByCut') edit('forward');
    else if (['historyUndo', 'historyRedo'].includes(e.inputType) && !session.busy && !J.ui.exporting) J.uiApi.edGo(e.inputType === 'historyUndo' ? -1 : 1);
  });
  // Some IME, paste and browser editing paths emit non-cancelable input events.
  input.addEventListener('input', () => {
    if (!srt()) return;
    const caret = input.selectionStart; input.value = J.subtitlePartText(J.ui.project.subtitleCues);
    input.setSelectionRange(Math.min(caret, input.value.length), Math.min(caret, input.value.length)); update();
  });
  input.addEventListener('drop', e => { if (srt()) e.preventDefault(); });
  for (const event of ['click', 'keyup', 'select', 'focus']) input.addEventListener(event, update);
  document.addEventListener('selectionchange', () => { if (document.activeElement === input) update(); });
  update();
}
J.syncLayerUI = () => {
  if (!$('layerPanel') || session.busy) return;
  $('layerMode').value = J.normalizeLayerMode(J.ui.project.layerMode);
  const alpha = $('layerMode').value === 'alpha';
  const opacity = J.normalizeBackgroundOpacity(J.ui.project.layerBackgroundOpacity);
  $('layerBackgroundOpacity').value = opacity;
  $('layerBackgroundOpacity').disabled = !alpha;
  $('layerBackgroundOpacityValue').value = opacity + '%';
  $('hideDecorativeText').checked = J.ui.project.hideDecorativeText === true;
  $('layerPreview').querySelector('[value="matte"]').textContent = alpha ? tr('グレーマット', 'Grayscale matte') : tr('白黒マット', 'Binary matte');
  $('layerModeHelp').textContent = alpha
    ? tr('半透明を保持します。背景にグレーマットを「乗算」、フロントを「加算」で合成します。フロントは透明度を掛けた色です。アルファとして使う場合も二重に掛けないでください。', 'Preserves opacity. Multiply the background by the grayscale matte, then add the front. Front RGB is premultiplied; do not multiply it by alpha again.')
    : tr('従来の二値マットです。半透明は黒背景上の色に焼き込みます。', 'Legacy binary matte. Partial opacity is baked into color against black.');
  J.syncNativeSpectrumUI?.();
  J.syncFillerUI?.();
  const cues = J.ui.project.subtitleCues, srt = Array.isArray(cues);
  for (const [id, draft] of cueDrafts) if (JSON.stringify(cues?.find(c => c.id === id)) !== draft.base) cueDrafts.delete(id);
  syncCueErrors();
  document.documentElement.classList.toggle('srt-active', srt);
  if (srt) J.ui.project.lyrics = J.subtitlePartText(cues);
  if ($('lyrics').value !== J.ui.project.lyrics) $('lyrics').value = J.ui.project.lyrics;
  J.syncPartEditor?.();
  $('layerSrtInfo').textContent = srt ? cues.length + tr('件の字幕（本文・時刻を編集できます）', ' cues (text and timing are editable)') : tr('SRTを読み込むか、字幕を入力してください。', 'Import SRT or type subtitles.');
  const signature = JSON.stringify(cues);
  if (signature !== cueSignature || cues?.some((cue, index) => cue !== cueRows[index])) {
    cueSignature = signature;
    cueRows = cues ? cues.slice() : [];
    if (keepCueRows && cues.length === cueRowUpdates.length) {
      cues.forEach((cue, i) => cueRowUpdates[i](cue));
    } else {
      cueTable();
    }
    syncCueErrors();
  }
  J.ui.project.spectrumLayout = J.normalizeSpectrumLayout(J.ui.project.spectrumLayout);
  for (const [key, value] of Object.entries(J.ui.project.spectrumLayout)) {
    const input = $('spectrum-' + key); if (input) input.value = value;
  }
  const ready = !!session.front;
  $('layerName-matte').textContent = session.matte ? session.matte.name : (ready ? tr('未指定：RGB 000000を透明化', 'None: RGB 000000 is transparent') : tr('未選択（任意）', 'None (optional)'));
};
function boot() {
  document.documentElement.classList.add('layer-app');
  const guide = $('guideDlg');
  document.querySelectorAll('.guide-open').forEach(b => b.addEventListener('click', () => {
    J.uiApi.pause();
    if ($('termsDlg').open) $('termsDlg').close();
    guide.showModal();
    guide.scrollTop = 0;
    $('guideTitle').focus({ preventScroll: true });
  }));
  $('songTitle').placeholder = tr('プロジェクト名', 'Project name');
  $('songTitle').title = tr('出力ファイル名に使用', 'Used for export filenames');
  for (const id of ['outKey', 'eKey', 'outAudio']) $(id)?.closest('label')?.classList.add('layer-removed');
  $('colorOn').closest('label').previousElementSibling.textContent = tr('文字色', 'Text colors');
  $('colorOn').closest('label').querySelector('span').textContent = tr('文字色を指定する', 'Override text colors');
  document.querySelector('.col-left h2').textContent = tr('字幕', 'Subtitles');
  mountPartEditor();
  const panel = el('section', null, 'layer-panel'); panel.id = 'layerPanel';
  const inputs = el('div', null, 'layer-controls');
  inputs.append(fileInput('layerSrt', tr('SRTを読み込む', 'Import SRT'), '.srt', async (file, files, current) => {
    const bytes = await file.arrayBuffer();
    if (!current()) return;
    const cues = J.parseSRT(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    clearBatchSelection();
    cueDrafts.clear(); syncCueErrors();
    J.uiApi.pushEdit(); Object.assign(J.ui.project, { subtitleCues: cues, lyrics: cues.map(c => c.text).join('\n\n'), overrides: {}, localLooks: null, exportRange: null });
    J.ui.project.simpleExport.duration = null;
    J.ui.project.timing.lineTimes = {}; changed(); J.uiApi.seek(0);
    status(tr('SRTを読み込みました。終了時刻・改行・空白区間を保持します。', 'SRT imported. End times, line breaks and gaps are preserved.'));
  }));
  const info = el('p', '', 'note'); info.id = 'layerSrtInfo';
  const cues = el('details'); cues.id = 'layerCues'; cues.open = true;
  panel.append(inputs, info);
  $('workspaceCueEditor').append(cues);
  J.mountFillerUI(inputs);
  const spectrumHeading = el('h3', tr('スペアナ（字幕が手前・0秒で同期）', 'Spectrum (subtitles in front, aligned at 0s)'));
  const mergeHelp = el('p', tr('スペアナ等の動画をアルファ合成できます。マット動画は任意で、未指定ならRGB 000000を透明化します。マットを指定する場合はフロントとサイズ・長さを揃えてください。', 'Composite spectrum or other videos using alpha. The matte is optional; without it, RGB 000000 is transparent. If supplied, match the front size and duration.'), 'note');
  mergeHelp.classList.add('spectrum-external');
  for (const [key, ja, en, accept, only] of [
    ['background', '作業用背景（画像・動画）', 'Preview background (image/video)', 'image/*,video/*', false],
    ['front', 'スペアナのフロント動画', 'Spectrum front video', 'video/*', true],
    ['matte', 'スペアナのマット動画（任意）', 'Spectrum matte video (optional)', 'video/*', true],
  ]) {
    const row = el('div', null, 'layer-media');
    if (key !== 'background') row.classList.add('spectrum-external');
    row.append(fileInput('layerFile-' + key, tr(ja, en), accept, (f, files) => key === 'front' ? selectSpectrumFront(f, files) : loadMedia(key, f, only)));
    if (key === 'front') row.querySelector('input').multiple = true;
    const name = el('span', tr('未選択', 'None'), 'muted'); name.id = 'layerName-' + key;
    row.append(name, button('layerClear-' + key, tr('解除', 'Clear'), () => clearMedia(key)));
    if (key === 'background') panel.append(el('hr', null, 'layer-divider'));
    if (key === 'front') { panel.append(spectrumHeading); J.mountNativeSpectrumUI(panel); panel.append(mergeHelp); }
    panel.append(row);
    if (key === 'background') {
      // Move the existing section intact so audio/timing handlers and mobile folding stay attached.
      const audio = $('audioFile').closest('.sec');
      audio.id = 'layerAudioSection'; audio.classList.add('layer-audio-section');
      panel.append(el('hr', null, 'layer-divider'), audio, el('hr', null, 'layer-divider'));
    }
  }
  spectrumControls(panel);
  const select = el('select'); select.id = 'layerPreview'; select.setAttribute('aria-label', tr('プレビュー表示', 'Preview display'));
  [['composite','作業用背景＋字幕で表示','Preview background + subtitles'],['front','黒背景フロント','Front on black'],['matte','白黒マット','Binary matte']].forEach(([value, ja, en]) => { const o = el('option', tr(ja, en)); o.value = value; select.append(o); });
  select.addEventListener('change', () => { session.preview = select.value; dirty(); });
  panel.append(el('hr', null, 'layer-divider'));
  panel.append(el('h2', tr('字幕レイヤー', 'Subtitle layers')));
  panel.append(el('p', tr('フロントとマットの2本を作成します。ペア出力には音声・作業用背景は含みません。透明度モードはプレビュー・全出力で共通です。', 'Creates front and matte videos without audio or preview backgrounds. Opacity mode applies to the preview and all exports.'), 'note'));
  const modeLabel = el('label', tr('透明度モード', 'Opacity mode')), mode = el('select'); mode.id = 'layerMode';
  mode.setAttribute('aria-label', tr('透明度モード', 'Opacity mode'));
  for (const [value, ja, en] of [['binary', '二値（従来）', 'Binary (legacy)'], ['alpha', '半透明（グレーマット）', 'Alpha (grayscale matte)']]) {
    const option = el('option', tr(ja, en)); option.value = value; mode.append(option);
  }
  mode.addEventListener('change', () => { J.ui.project.layerMode = J.normalizeLayerMode(mode.value); J.uiApi.flushSave(); J.syncLayerUI(); dirty(); });
  modeLabel.append(mode); const help = el('p', '', 'note'); help.id = 'layerModeHelp'; panel.append(modeLabel, help);
  const opacityLabel = el('label', null, 'layer-background-opacity'); opacityLabel.htmlFor = 'layerBackgroundOpacity';
  const opacityTitle = el('span', tr('背景色の不透明度', 'Background color opacity'));
  const opacityValue = el('output'); opacityValue.id = 'layerBackgroundOpacityValue'; opacityValue.htmlFor = 'layerBackgroundOpacity';
  const opacity = el('input'); opacity.id = 'layerBackgroundOpacity'; opacity.type = 'range'; opacity.min = '0'; opacity.max = '100'; opacity.step = '1';
  opacity.setAttribute('aria-describedby', 'layerBackgroundOpacityHelp');
  opacity.addEventListener('input', () => {
    J.ui.project.layerBackgroundOpacity = J.normalizeBackgroundOpacity(Number(opacity.value));
    opacityValue.value = J.ui.project.layerBackgroundOpacity + '%'; dirty();
  });
  opacity.addEventListener('change', () => J.uiApi.flushSave());
  opacityLabel.append(opacityTitle, opacityValue, opacity);
  const opacityHelp = el('p', tr('半透明モードのみ。初期値40%。上げるほど背景色を使う塗りが濃くなります。混色・フェード・重なりで実際の濃さは変わります。', 'Alpha mode only. Default: 40%. Higher values make fills using the background color more opaque. Mixtures, fades and overlaps affect the final opacity.'), 'note'); opacityHelp.id = 'layerBackgroundOpacityHelp';
  panel.append(opacityLabel, opacityHelp);
  const hideLabel = el('label', null, 'layer-hide-decorative'), hide = el('input'); hide.id = 'hideDecorativeText'; hide.type = 'checkbox';
  hide.addEventListener('change', () => { J.ui.project.hideDecorativeText = hide.checked; J.uiApi.flushSave(); dirty(); });
  hideLabel.append(hide, el('span', tr('飾りの数字・時刻を隠す', 'Hide decorative numbers and times')));
  panel.append(hideLabel, el('p', tr('No.01やタイムコードなどを非表示にします。字幕本文の数字・[timestamp]は残します。枠やRECなど、数字以外の装飾は対象外です。', 'Hides labels such as No.01 and timecodes. Numbers and [timestamp] in subtitles remain. Frames and nonnumeric ornaments such as REC are unaffected.'), 'note'));
  panel.append(select, button('layerExport', tr('マット＋フロント MP4を出力', 'Export matte + front MP4'), exportPair));
  panel.append(button('layerExportFront', tr('フロントだけ MP4を出力', 'Export front MP4 only'), () => exportVideo(false, true)));
  panel.append(el('p', tr('フロントのみはマット生成を省略します。音声・作業用背景は含みません。', 'Front-only export skips matte generation. Audio and preview backgrounds are excluded.'), 'note'));
  const progress = el('progress'); progress.id = 'layerProgress'; progress.max = 1; progress.value = 0; progress.hidden = true;
  const cancel = button('layerCancel', tr('出力を中止', 'Cancel export'), () => J.ui.exporting?.abort()); cancel.hidden = true;
  const output = el('p', tr('フロントとマットを、2本のMP4として直接保存します。', 'Downloads front and matte directly as two MP4 files.'), 'note'); output.id = 'layerStatus'; output.setAttribute('role', 'status');
  const downloads = el('div'); downloads.id = 'layerDownloads';
  const outputHome = el('div'); outputHome.id = 'layerOutputHome';
  const feedback = el('div'); feedback.id = 'layerOutputFeedback';
  feedback.append(progress, cancel, output, downloads); outputHome.append(feedback);
  panel.append(outputHome);
  simpleExportControls(panel);
  const left = document.querySelector('.col-left');
  left.prepend(panel);
  $('lineList').closest('.sec').classList.add('layer-cut-list');
  J.syncLayerUI(); dirty();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
