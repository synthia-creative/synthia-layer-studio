/* Phase 1 preferences. Authored timings are independent of the effect clock. */
(() => {
'use strict';
const storageKey = 'jizura.layers.blacklist.v1';
const format = 'jizura-technique-blacklist';
const basic = {layout:'center', enter:'cut', hold:'still', exit:'cut', treat:'none', bg:'none', cam:'push'};
const exclusions = new WeakMap();
let memory = [];
J.blacklistEligible = (group, id) => J.GROUP_KEYS.includes(group) &&
  typeof id === 'string' && Object.hasOwn(J.registry(group), id) && J.order(group).includes(id) && id !== basic[group];
function invalidList() {
  return new Error(J.layerText('ブラックリストJSONの形式または演出IDが無効です。','Invalid blacklist JSON or technique ID.'));
}
function normalize(entries, strict = false) {
  if (!Array.isArray(entries) || entries.length > 10000) {
    if (strict) throw invalidList();
    return [];
  }
  const unique = new Map();
  for (const pair of entries) {
    if (Array.isArray(pair) && pair.length === 2 && J.blacklistEligible(...pair)) unique.set(pair.join(':'), [...pair]);
    else if (strict) throw invalidList();
  }
  return [...unique.values()];
}
J.blacklistFile = (list) => ({format, version:1, entries:normalize(list,true)});
J.parseBlacklist = file => {
  if (file?.format !== format || file.version !== 1) throw invalidList();
  return normalize(file.entries,true);
};
J.readBlacklist = () => {
  try {
    const raw = localStorage.getItem(storageKey);
    return raw ? J.parseBlacklist(JSON.parse(raw)) : [];
  } catch { return normalize(memory); }
};
J.writeBlacklist = list => {
  const file = J.blacklistFile(list);
  try { localStorage.setItem(storageKey, JSON.stringify(file)); memory = file.entries; return true; }
  catch { return false; }
};
J.techniqueExcluded = (project, group, id) => {
  const list = project?.techniqueExclusions;
  if (!Array.isArray(list) || !list.length) return false;
  if (!exclusions.has(list)) exclusions.set(list, new Set(normalize(list).map(pair=>pair.join(':'))));
  return exclusions.get(list).has(group + ':' + id);
};
// Snapshot only on a new draw. Opening, previewing or exporting an old project
// must not depend on the preferences currently stored in this browser.
J.snapshotTechniqueBlacklist = project => {
  const entries = J.readBlacklist();
  if (entries.length) project.techniqueExclusions = entries;
  else delete project.techniqueExclusions;
  return project;
};
J.withTechniqueBlacklist = project => J.snapshotTechniqueBlacklist({...project});
J.normalizeMotionPitch = value => typeof value === 'number' && Number.isFinite(value)
  ? Math.round(J.clamp(value, .3, 1.2)*10)/10 : 1;
J.cueMotionPitch = (project,index) => J.normalizeMotionPitch(project.overrides?.[index]?.motionPitch ?? project.motionPitch);
J.normalizePhaseOne = project => {
  project.extra2 = project.extra2 === true;
  project.motionPitch = J.normalizeMotionPitch(project.motionPitch);
  project.techniqueExclusions = normalize(project.techniqueExclusions);
  for (const item of Object.values(project.overrides || {}))
    if (item && typeof item === 'object' && Object.hasOwn(item,'motionPitch')) item.motionPitch = J.normalizeMotionPitch(item.motionPitch);
};
const plan = J.plan;
J.plan = (project,audio) => {
  const result = plan(project,audio);
  for (const cut of result.cuts) {
    const pitch = J.cueMotionPitch(project,cut.line);
    if (cut.line >= 0 && pitch !== 1) cut.motionPitch = pitch;
  }
  // Layer rendering can use subplan copies instead of the merged cut list.
  for (const {plan:group,indices} of result.layerGroups || []) {
    for (const cut of group.cuts) {
      const pitch = J.cueMotionPitch(project,indices[cut.line] ?? cut.line);
      if (cut.line >= 0 && pitch !== 1) cut.motionPitch = pitch;
    }
  }
  return result;
};
})();
