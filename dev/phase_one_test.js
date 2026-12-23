const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load({ expansion = true, storage = new Map() } = {}) {
  const context = vm.createContext({
    window: {}, console,
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    document: { documentElement: { lang: 'ja' }, createElement: () => ({
      getContext: () => ({ measureText: text => ({ width: String(text).length * 20 }) }),
    }) },
  });
  const src = path.join(__dirname, '../src');
  for (const name of fs.readdirSync(src).filter(n => n.endsWith('.js') && n < '12').sort()) {
    if (!expansion && name.startsWith('11p_x2_')) continue;
    vm.runInContext(fs.readFileSync(path.join(src, name), 'utf8'), context, { filename: name });
  }
  return context.window.J;
}

const J = load();
const plain = value => JSON.parse(JSON.stringify(value));
const counts = { layout: 180, enter: 126, hold: 50, exit: 112, decor: 130, treat: 60, bg: 64, cam: 35, fx: 69, trans: 29 };

test('855 parts preserve existing IDs and are opt-in for random draws', () => {
  const previous = load({ expansion: false });
  const project = J.defaultProject();
  for (const [group, count] of Object.entries(counts)) {
    const existing = previous.order(group);
    const added = J.order(group).filter(id => J.registry(group)[id].x2);
    assert.equal(added.length, count, group);
    assert.deepEqual(plain(J.order(group).filter(id => !added.includes(id))), plain(existing));
    for (const id of added) {
      assert.equal(J.randomOk(project, group, id), false, id);
      assert.equal(J.randomOk({ ...project, extra2: true, horror: true }, group, id), true, id);
    }
  }
  for (const seed of [1, 9, 42, 20260922]) {
    assert.deepEqual(
      plain(J.plan({ ...project, seed }).cuts),
      plain(previous.plan({ ...previous.defaultProject(), seed }).cuts),
    );
  }
});

test('blacklist is shared across projects, validated and snapshotted for a new draw', () => {
  const storage = new Map();
  const first = load({ storage });
  const part = first.order('layout').find(id => first.blacklistEligible('layout', id) && first.randomOk(first.defaultProject(), 'layout', id));
  assert.ok(first.writeBlacklist([['layout', part]]));
  const reopened = load({ storage });
  assert.deepEqual(plain(reopened.parseBlacklist(plain(first.blacklistFile([['layout', part]])))), [['layout', part]]);
  assert.throws(() => reopened.parseBlacklist({ format: 'jizura-technique-blacklist', version: 1, entries: [['layout', 'missing']] }));
  const project = reopened.defaultProject();
  assert.equal(reopened.randomOk(project, 'layout', part), true);
  const snapshot = reopened.withTechniqueBlacklist(project);
  assert.equal(reopened.randomOk(snapshot, 'layout', part), false);
  assert.ok(reopened.writeBlacklist([]));
  assert.equal(reopened.randomOk(snapshot, 'layout', part), false);
  assert.equal(reopened.randomOk(reopened.withTechniqueBlacklist(project), 'layout', part), true);
});

test('global and subtitle pitch survive JSON without moving any cut or cue', () => {
  const project = J.defaultProject();
  project.subtitleCues = [
    { id: 'a', text: '朝が来る', start: 0.5, end: 2 },
    { id: 'b', text: '空の向こう', start: 2.25, end: 4 },
  ];
  const original = J.plan(project);
  project.motionPitch = 0.5;
  project.overrides[1] = { motionPitch: 1.2 };
  const restored = plain(project);
  J.normalizePhaseOne(restored);
  const plan = J.plan(restored);
  const timings = cuts => cuts.map(c => [c.line, c.start, c.end]);
  assert.equal(plan.duration, original.duration);
  assert.deepEqual(timings(plan.cuts), timings(original.cuts));
  assert.ok(plan.cuts.some(c => c.line === 0));
  assert.ok(plan.cuts.some(c => c.line === 1));
  for (const cut of plan.cuts.filter(c => c.line >= 0)) {
    assert.equal(cut.motionPitch, cut.line === 1 ? 1.2 : 0.5);
  }
  assert.equal(J.normalizeMotionPitch('0.5'), 1);
});

test('single-cue reroll uses the current blacklist even without a cue look', () => {
  const api = load();
  const project = api.defaultProject();
  project.unify = true;
  const plan = api.plan(project);
  const line = plan.lines[0];
  const available = api.order('layout').filter(id => api.blacklistEligible('layout', id));
  assert.ok(api.writeBlacklist(available.map(id => ['layout', id])));
  const rerolled = api.prepareCueReroll(project, plan, line.index, null, 'global');
  const cuts = api.plan(rerolled).cuts.filter(cut => cut.line === line.index);
  assert.ok(cuts.length);
  assert.ok(cuts.every(cut => !available.includes(cut.layout)));
});

test('LRC removes embedded word timestamps and applies a valid offset', () => {
  const parse = text => J.studioParseLRC(text)[0];
  const cue = parse('[offset:-250]\n[00:01.50]<00:01.50>First <00:01.75>line');
  assert.equal(cue.text, 'First line');
  assert.equal(cue.start, 1.25);
  assert.equal(parse('[offset:invalid]\n[00:01.50]Line').start, 1.5);
});
