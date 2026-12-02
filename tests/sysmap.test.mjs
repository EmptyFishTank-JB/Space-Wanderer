// The system map as a chart: the star first, then the worlds in the order of
// their orbits, each with what hangs off it nearest first (its settlements,
// its station, its moons, a moon's own ports beside it); the marks for
// landfall and for people; the pick stepping along the row and down a stem;
// and a world's facts for the panel beside it when it's in focus.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, solid } from '../src/flight/world3d.js';
import { neighbors } from '../src/space/galaxy.js';
import { stationIn, baseIn } from '../src/space/ports.js';
import { systemTree, stepSel, bodyFacts, mapRadius, shortName } from '../src/flight/sysmap.js';

const s = fresh('sysmap'), seed = s.space.galaxySeed;
// a system with a station and a settlement, and moons
const rich = neighbors(seed, s.space.pos, 90, data.space).find((c) => stationIn(seed, c.id, data.space) && baseIn(seed, c.id, data.space) && systemScene(seed, c.id, data.space, 0).bodies.some((b) => b.kind === 'moon'));
const scene = systemScene(seed, rich.id, data.space, 0);

test('the star, then the worlds out from it in order, each world before what hangs off it', () => {
  const { cols, items } = systemTree(scene);
  assert.equal(items[0].id, 'star');
  const worlds = cols.filter((c) => c.kind === 'world');
  for (let i = 1; i < worlds.length; i++) assert.ok(worlds[i].item.b.b.a > worlds[i - 1].item.b.b.a, 'out from the star');
  for (const c of worlds) {
    for (const k of c.kids) {
      assert.equal(k.col, c.item.col);
      assert.ok(items.indexOf(k) > items.indexOf(c.item), 'after its world');
      if (k.kind === 'moon') assert.equal(k.b.b.parent, c.item.id);
    }
  }
  // every world and moon of the scene is on it, and every port
  for (const b of scene.bodies) if (b.kind !== 'star') assert.ok(items.some((it) => it.id === b.id), b.name);
  assert.ok(items.some((it) => it.id === 'station' && it.kind === 'station'), 'the station');
  for (const base of scene.bases) assert.ok(!items.some((it) => it.id === base.id) && items.some((it) => it.id === base.bodyId && it.populated), base.name); // (a settlement: no stem, its world's people's dots)
});

test('a port hangs off its world (beside a moon when it is the moon\'s), and that world has people', () => {
  const { items } = systemTree(scene);
  for (const it of items.filter((x) => x.port)) {
    const host = it.host;
    assert.ok(host && host.b, `${it.name} hangs off a world`);
    if (it.kind === 'settlement') assert.ok(host.populated, `${host.name} has people`); // (a station alone over a world: no people on it)
    assert.equal(it.side, host.kind === 'moon' ? 1 : 0);
    if (it.kind === 'station') assert.equal(host.id, it.st.host); // (each station on its own world: a busy system has more than one)
    else assert.equal(host.id, it.site.bodyId);
  }
  // landfall: worlds with ground
  for (const it of items.filter((x) => x.b && x.kind !== 'star')) assert.equal(it.landable, solid(it.b));
});

test('the pick: left and right along the worlds, up and down a stem', () => {
  const { items } = systemTree(scene);
  let sel = 0;
  sel = stepSel(items, sel, 'ArrowRight');
  assert.equal(items[sel].kind, 'planet');
  assert.equal(items[sel].col, 1);
  assert.equal(stepSel(items, sel, 'ArrowLeft'), 0, 'back to the star');
  // down the first stem that has anything on it, and back up
  const w = items.findIndex((it) => it.kind === 'planet' && items.some((k) => k.col === it.col && k.row > 0));
  const down = stepSel(items, w, 'ArrowDown');
  assert.equal(items[down].col, items[w].col);
  assert.ok(items[down].row > 0);
  assert.equal(stepSel(items, down, 'ArrowUp'), w);
  assert.equal(stepSel(items, 0, 'ArrowUp'), 0, 'nothing above the star');
});

test('a world\'s facts, and its size on the chart', () => {
  const w = scene.bodies.find((b) => b.kind === 'planet');
  const f = bodyFacts(scene, w);
  assert.ok(f.kind && f.about);
  const row = (k) => (f.rows.find((r) => r[0] === k) || [])[1];
  assert.equal(row('LANDFALL'), solid(w) ? 'YES' : 'NO');
  assert.match(row('RADIUS'), /KM$/);
  assert.equal(row('SIGNALS'), 'UNSCANNED', 'not until the scanner resolves it');
  assert.notEqual(bodyFacts(scene, w, 1).rows.find((r) => r[0] === 'SIGNALS')[1], 'UNSCANNED');
  assert.ok(mapRadius(70000) > mapRadius(3000));
  assert.ok(mapRadius(500, true) >= 1 && mapRadius(500, true) <= 4);
  assert.equal(shortName(scene.sys.name, `${scene.sys.name} c 2`), 'c 2');
});

test('each station type has its own icon, and a settlement its own, all even rows', async () => {
  const { PORT_ICONS } = await import('../src/flight/sysmap.js');
  const { STATION_TYPES } = await import('../src/flight/stationtypes.js');
  for (const t of Object.keys(STATION_TYPES)) assert.ok(PORT_ICONS[t], `an icon for the ${t}`);
  assert.ok(PORT_ICONS.settlement);
  const seen = new Set();
  for (const [k, rows] of Object.entries(PORT_ICONS)) {
    assert.ok(rows.every((r) => r.length === rows[0].length && /^[.#+-]+$/.test(r)), k);
    assert.ok(!seen.has(rows.join('/')), `${k} unlike the rest`); seen.add(rows.join('/'));
  }
});

test('the map as a tree: on a world\'s stem its stations come before its moons; a moon\'s own station beside it', () => {
  const { cols } = systemTree(scene);
  for (const c of cols.filter((x) => x.kind === 'world')) {
    const down = c.kids.filter((k) => k.side === 0);
    const firstMoon = down.findIndex((k) => k.kind === 'moon'), lastStation = down.map((k) => k.kind).lastIndexOf('station');
    if (firstMoon >= 0 && lastStation >= 0) assert.ok(lastStation < firstMoon, `${c.item.name}: stations first`);
    for (const k of c.kids.filter((x) => x.side === 1)) assert.equal(k.host.kind, 'moon', 'what\'s beside is a moon\'s');
  }
});

test('a world with only a station round it (a gas giant\'s, say) has no people\'s dots; one with a settlement has', () => {
  const { items } = systemTree(scene);
  for (const it of items.filter((x) => x.b && x.own)) assert.equal(it.populated, it.own.some((p) => p.kind === 'settlement'), it.name);
});

test('a moon with one station has it on a stub beside it; with several, each on its own row down a branch, the moons after them below', () => {
  const sc = systemScene(seed, rich.id, data.space, 0);
  const moons = sc.bodies.filter((b) => b.kind === 'moon' && b.b.parent !== 'star');
  assert.ok(moons.length, 'a moon');
  const m = moons[0], other = moons.find((x) => x !== m && x.b.parent === m.b.parent);
  const at = (host, k) => ({ ...sc.stations[0], id: `stn:test:${host.id}:${k}`, name: `Test${k} Port`, host: host.id, off: [host.R * 1.5 + 900 * k, 0, 0] });
  sc.stations = [...sc.stations.filter((st) => st.host !== m.id && (!other || st.host !== other.id)), at(m, 3), at(m, 1), at(m, 2), ...(other ? [at(other, 1)] : [])];
  const { items } = systemTree(sc);
  const mi = items.find((it) => it.id === m.id), br = items.filter((it) => it.kind === 'station' && it.host === mi);
  assert.equal(br.length, 3);
  assert.deepEqual(br.map((it) => it.side), [2, 2, 2], 'down a branch');
  assert.deepEqual(br.map((it) => it.row), [mi.row + 1, mi.row + 2, mi.row + 3], 'a row each, under the moon');
  assert.deepEqual(br.map((it) => it.name), ['Test1 Port', 'Test2 Port', 'Test3 Port'], 'nearest first');
  for (const it of items) if (it !== mi && it.col === mi.col && !br.includes(it) && it.row > mi.row) assert.ok(it.row > mi.row + 3, `${it.name} below the branch`);
  if (other) { const oi = items.find((it) => it.id === other.id), one = items.filter((it) => it.kind === 'station' && it.host === oi); assert.equal(one.length, 1); assert.equal(one[0].side, 1); assert.equal(one[0].row, oi.row, 'beside it'); }
  // the pick steps down through the branch and on
  const i = items.indexOf(mi);
  assert.equal(stepSel(items, i, 'ArrowDown'), items.indexOf(br[0]));
  assert.equal(stepSel(items, items.indexOf(br[2]), 'ArrowUp'), items.indexOf(br[1]));
});
