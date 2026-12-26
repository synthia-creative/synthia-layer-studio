(() => {
'use strict';
const $ = id => document.getElementById(id);
const tr = (ja, en) => J.layerText(ja, en);
const names = {
  editor: ['エディター', 'Editor'],
  templates: ['テンプレート', 'Templates'],
  projects: ['プロジェクト', 'Projects'],
  export: ['書き出し', 'Export'],
};

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}
function element(tag, text = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
function button(text, run) {
  const node = element('button', text);
  node.type = 'button';
  node.addEventListener('click', run);
  return node;
}
function jump(target, focus = target) {
  if (!target) return;
  target.scrollIntoView({block: 'start'});
  focus?.focus({preventScroll: true});
}
function showExtension(name) {
  const section = $('studio-' + name);
  const enabled = section && !section.hidden;
  const details = enabled ? section : $('studioFlags');
  if (!details) return;
  details.open = true;
  jump(details, enabled ? details.querySelector('summary') : $('studioFlag-' + name));
}
function bootWorkspace() {
  const app = $('app'), nav = $('workspaceNav');
  const library = $('workspaceLibraryHeader'), stage = $('workspacePreviewHeader'), inspector = $('workspacePropertiesHeader');
  const projects = $('workspaceProjects'), templates = $('workspaceStyles'), output = $('workspaceExport');
  const editing = $('workspaceCueEditing'), playback = $('workspaceCuePlayback');
  const heading = (tag, title) => {
    const node = element(tag, title);
    node.tabIndex = -1;
    return node;
  };
  const launch = (id, text) => button(text, () => $(id)?.click());
  const launchDialog = (id, dialogId, text) => {
    const control = button(text, () => {
      $(id)?.click();
      const dialog = $(dialogId);
      if (dialog?.open) dialog.addEventListener('close', () => control.focus({preventScroll:true}), {once:true});
    });
    return control;
  };
  const previewTitle = heading('h1', tr('プレビュー', 'Preview'));
  const propertyTitle = heading('h2', tr('プロパティ', 'Properties'));
  const libraryTitle = heading('h2', tr('素材・歌詞', 'Assets & lyrics'));
  const tab = key => document.querySelector('.tabs button[data-tab="' + key + '"]');
  const navigation = new Map();
  let editorTab = 'style';

  function openView(view, focus = false) {
    if (!Object.hasOwn(names, view)) return false;
    const previous = app.dataset.workspace;
    const focusTarget = view === 'editor' ? previewTitle : propertyTitle;
    if (view === previous) {
      if (focus) jump(focusTarget);
      return true;
    }
    if (previous === 'editor') editorTab = document.querySelector('.tabs button[aria-selected="true"]')?.dataset.tab || 'style';
    app.dataset.workspace = view;
    projects.hidden = view !== 'projects';
    templates.hidden = view !== 'templates';
    output.hidden = view !== 'export';
    const feedback = $('layerOutputFeedback');
    if (feedback) (view === 'export' ? output : $('layerOutputHome')).append(feedback);
    if (previous === 'templates') {
      search.value = '';
      filterStyles();
    }
    for (const [key, control] of navigation) {
      if (key === view) control.setAttribute('aria-current', 'page');
      else control.removeAttribute('aria-current');
    }
    setText(propertyTitle, view === 'editor' ? tr('プロパティ', 'Properties') : tr(...names[view]));
    setText(libraryTitle, view === 'export' ? tr('出力と素材', 'Output & assets') : tr('素材・歌詞', 'Assets & lyrics'));
    if (view !== 'projects') tab(view === 'templates' ? 'style' : view === 'export' ? 'out' : editorTab)?.click();
    if (focus) jump(focusTarget);
    return true;
  }
  J.openWorkspace = openView;
  nav.setAttribute('aria-label', tr('制作画面', 'Workspace'));
  for (const [index, [key, copy]] of Object.entries(names).entries()) {
    const control = button('', () => openView(key, true));
    const icon = element('span', ['◫', '▦', '▤', '⇧'][index]);
    icon.setAttribute('aria-hidden', 'true');
    control.append(icon, element('span', tr(...copy)));
    if (key === 'editor') control.setAttribute('aria-current', 'page');
    navigation.set(key, control);
    nav.append(control);
  }
  const about = launchDialog('btnTerms', 'termsDlg', tr('権利案内', 'About & rights'));
  about.className = 'workspace-about';
  const rightsIcon = element('span', 'ⓘ');
  rightsIcon.setAttribute('aria-hidden', 'true');
  about.prepend(rightsIcon);
  nav.append(about);

  library.append(libraryTitle, launch('layerSrt', tr('SRTを開く', 'Open SRT')),
    launch('audioFile', tr('音源を開く', 'Open audio')),
    launch('layerFile-background', tr('背景を開く', 'Open background')));
  const toProperties = button(tr('プロパティへ', 'Go to properties'), () => jump(propertyTitle));
  const toPreview = button(tr('プレビューへ', 'Go to preview'), () => jump(previewTitle));
  toProperties.className = toPreview.className = 'workspace-panel-jump';
  stage.append(previewTitle, toProperties);
  inspector.append(propertyTitle, toPreview);
  setText($('workspaceTimelineHint'), tr('横スクロールで全体を表示し、タップで再生位置を移動します。字幕の時刻はプロパティで変更できます。', 'Scroll sideways to see the full timeline. Tap to seek and edit subtitle times in Properties.'));
  setText($('workspaceCueEffectsSummary'), tr('字幕の演出メニュー', 'Subtitle effects'));
  if (globalThis.matchMedia?.('(max-width: 760px)').matches) $('workspaceCueEffects').open = false;
  const scroll = $('workspaceTimelineScroll');
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', tr('タイムライン', 'Timeline'));
  setText($('workspaceRedo'), tr('やり直す', 'Redo'));

  const status = element('p');
  status.setAttribute('role', 'status');
  const saveHeader = element('span');
  saveHeader.className = 'workspace-save';
  const conflictNotice = element('div');
  conflictNotice.className = 'workspace-conflict';
  const conflictMessage = element('p');
  conflictMessage.setAttribute('role', 'status');
  const backup = launch('btnSave', tr('このタブの編集をJSONに退避', 'Back up this tab as JSON'));
  conflictNotice.append(conflictMessage, backup);
  document.querySelector('#app .brand').after(saveHeader, conflictNotice);
  const saveLabels = {
    unavailable: ['自動保存の準備中', 'Preparing autosave'],
    held: ['自動保存保留・未保存', 'Autosave on hold · Unsaved'],
    pending: ['自動保存待ち・未保存', 'Autosave pending · Unsaved'],
    failed: ['自動保存失敗・未保存', 'Autosave failed · Unsaved'],
    conflict: ['別タブと保存競合・未保存', 'Another tab saved · Unsaved'],
    saved: ['編集内容をローカル保存済み', 'Saved to local storage'],
  };
  J.refreshWorkspaceSave = () => {
    const current = J.projectPersistence.status();
    const draft = J.workspaceCueDraftState?.();
    const message = current.local === 'conflict' ? tr(...saveLabels.conflict) : draft === 'invalid'
      ? tr('字幕入力にエラー・未確定', 'Subtitle input error · Uncommitted')
      : draft === 'pending'
        ? tr('字幕入力中・未確定', 'Subtitle edit · Uncommitted')
        : tr(...(saveLabels[current.local] || saveLabels.unavailable));
    setText(status, message);
    setText(saveHeader, message);
    saveHeader.dataset.state = current.local === 'conflict' || draft === 'invalid' ? 'failed' : draft || current.local;
    conflictNotice.hidden = current.local !== 'conflict';
    setText(conflictMessage, conflictNotice.hidden ? '' : draft
      ? tr('字幕の入力を確定してから、このタブの編集を退避してください。再読み込みすると共有の保存内容を確認できます。', 'Commit the subtitle input, then back up this tab. Reload to view the shared saved project.')
      : tr('別のタブの保存を保持しています。必要な編集はJSONに退避してから再読み込みしてください。', 'The other tab’s save was kept. Back up this tab as JSON before reloading to view the saved project.'));
    backup.disabled = !!draft;
  };
  projects.append(
    status,
    launch('fileProject', tr('プロジェクトJSONを開く', 'Open project JSON')),
    launch('btnSave', tr('プロジェクトJSONを保存', 'Save project JSON')),
    launch('btnReset', tr('新規プロジェクト（初期化）', 'New project (reset)')),
    button(tr('今すぐブラウザに保存', 'Save to browser now'), () => J.uiApi.flushSave()),
    button(tr('復元・自動保存の設定', 'Recovery & autosave settings'), () => showExtension('autosave')),
    element('p', tr('復元拡張を有効にすると、次回起動時に復元を選べます。音源や画像・動画は再読み込みしてください。', 'With the recovery extension enabled, you can restore on your next startup. Load audio, images and videos again.'))
  );
  J.refreshWorkspaceSave();

  const search = element('input');
  search.type = 'search';
  search.placeholder = tr('スタイルを検索', 'Search styles');
  search.setAttribute('aria-label', search.placeholder);
  const styleCount = element('span');
  styleCount.setAttribute('role', 'status');
  function filterStyles() {
    const query = search.value.trim().toLocaleLowerCase();
    let count = 0;
    for (const card of $('styleGrid').children) {
      card.hidden = !`${card.textContent} ${card.title} ${card.dataset.k}`.toLocaleLowerCase().includes(query);
      if (!card.hidden) count++;
    }
    setText(styleCount, tr(`${count} 件`, `${count} styles`));
  }
  search.addEventListener('input', filterStyles);
  const chooseTheme = button(tr('おまかせのテーマへ', 'Go to auto-compose theme'), () => {
    const mode = app.classList.contains('is-easy') || app.classList.contains('is-mobile');
    const selector = $(mode ? 'omakaseThemeEasy' : 'omakaseTheme');
    jump(selector);
  });
  templates.append(search, styleCount, chooseTheme,
    launchDialog('manageThemes-omakaseTheme', 'userThemeDialog', tr('ユーザーテーマ…', 'User themes…')),
    launchDialog('btnMotionLibrary', 'motionLibraryDialog', tr('モーションライブラリ…', 'Motion library…')));
  navigation.get('templates').addEventListener('click', filterStyles);
  const exportAction = (id, title, reason) => button(title, () => {
    const control = $(id);
    if (!control) return;
    if (control.disabled) {
      const status = $(reason);
      if (status) status.tabIndex = -1;
      jump(status || control, status);
      return;
    }
    control.click();
  });
  output.append(
    exportAction('simpleExport', tr('完成MP4', 'Completed MP4'), 'simpleExportInfo'),
    exportAction('layerExport', tr('フロント＋マット MP4', 'Front + matte MP4'), 'layerStatus'),
    exportAction('layerExportFront', tr('フロントのみ MP4', 'Front-only MP4'), 'layerStatus'),
    button(tr('透過PNG連番（ZIP）', 'Transparent PNG sequence (ZIP)'), () => J.exportLayerPNG())
  );
  output.append(launchDialog('simpleSettingsOpen', 'simpleSettingsDlg', tr('MP4・PNGの長さ設定', 'MP4 / PNG duration settings')));

  const editAtPlayhead = button(tr('再生位置の字幕を編集', 'Edit subtitle at playhead'), () => {
    const view = J.uiApi.cueSelectionSnapshot();
    const cues = J.ui.project.subtitleCues;
    if (!view?.playbackCueId || !cues) return;
    const index = cues.findIndex(cue => cue.id === view.playbackCueId);
    if (index >= 0) J.editLayerCueText(index);
  });
  stage.append(editAtPlayhead);
  let lastSelected = null, lastPlan = null;
  J.refreshWorkspaceCues = () => {
    const view = J.uiApi.cueSelectionSnapshot();
    J.refreshBatchCueScope?.(view);
    editAtPlayhead.disabled = !view?.playbackCueId;
    const editId = view?.editCueId;
    if (lastSelected !== editId || lastPlan !== view?.planRevision) {
      lastSelected = editId;
      lastPlan = view?.planRevision;
      const cue = editId == null ? null : J.ui.project.subtitleCues?.find(item => item.id === editId);
      setText(editing, cue
        ? tr('編集中 · ' + cue.text, 'Editing · ' + cue.text)
        : tr('字幕欄にフォーカスして編集対象を選択', 'Focus a cue field to select it for editing'));
      for (const row of $('layerCues')?.querySelectorAll('[data-workspace-cue]') || []) {
        row.classList.toggle('workspace-cue-selected', editId != null && row.dataset.workspaceCue === editId);
      }
    }
    const line = view?.playbackLineIndex;
    setText(playback, line == null ? tr('再生位置 · 字幕なし', 'Playhead · No subtitle')
      : tr(`再生位置 · 字幕 ${line + 1}`, `Playhead · Cue ${line + 1}`));
  };
  J.refreshWorkspaceCues();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootWorkspace);
else bootWorkspace();
})();
