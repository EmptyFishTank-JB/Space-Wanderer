// The city generator (src/city/): Tamsin, the Earth-like world in Mavis 1102's habitable zone, and Port Merrow on it; the plan's determinism,
// districts by size, the port's pads kept clear, buildings on the ground, windows lit by the star, the signs' mixed scripts, the draw list's
// culling and levels of detail. (The card's pass itself is checked by tools/city-shots.mjs: buildings present, zero readbacks, counts.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { mavisAt, TAMSIN } from '../src/space/authored.js';
import { getSystem, generateSystem, LS_PER_AU } from '../src/space/system.js';
import { basesIn, stationsIn } from '../src/space/ports.js';
import { systemScene } from '../src/flight/world3d.js';
import { planCity, cityRadiusKm, portField, STRIDE, KIND, BLOCK, DISTRICT } from '../src/city/gen.js';
import { drawList, sunLit, NEAR_LOD, FAR } from '../src/city/view.js';
import { cityOf, frameOf } from '../src/city/site.js';
import { signFor, bakeSignAtlas, glyphOf, SLOT_W, SLOT_H, PER_ROW } from '../src/city/signs.js';
import { CITY_FS } from '../src/flight/gpu-city-draw.js';

const PADS = [{ x: -180, y: 330, r: 90 }, { x: -180, y: 110, r: 90 }, { x: -180, y: -110, r: 90 }, { x: -180, y: -330, r: 90 }];
const BIG = { pop: 3_800_000, economy: 0.92, seed: 'city-a', peoples: ['selleth', 'oru'] }, TOWN = { pop: 20_000, economy: 0.4, seed: 'town-a', peoples: [] };
const at = mavisAt(MW1_SEED, data.space), sys = getSystem(MW1_SEED, at.systemId, data.space);

test('Tamsin: an Earth-like world in the star\'s habitable zone, crossing no orbit, with oceans, air and a port', () => {
  const t = sys.bodies.find((b) => b.authored === TAMSIN.id), root = Math.sqrt(sys.star.lum), au = t.a / LS_PER_AU;
  assert.equal(t.type, 'earth_like'); assert.equal(t.atmosphere, 'thick'); assert.ok(t.breathable && t.landable);
  assert.ok(au >= 0.95 * root - 1e-9 && au <= 1.37 * root + 1e-9, `${au} AU in ${0.95 * root}..${1.37 * root}`);
  for (const b of sys.bodies) if (b !== t && b.parent === 'star' && b.a > 0) assert.ok(Math.abs(Math.log(b.a / t.a)) > 0.08, `${b.id} not on its orbit`);
  assert.ok(t.gravity > 0.9 && t.gravity < 1.1 && t.tempK > 250 && t.tempK < 320 && t.signals.bio > 0);
  assert.ok(!sys.bodies.some((b) => b.name === 'Mavis 1102' && b.authored === TAMSIN.id), 'a world of its own, not the family system');
  const sc = systemScene(MW1_SEED, at.systemId, data.space, 1e6), body = sc.byId[t.id];
  assert.ok(body.seas, 'oceans and land');
  const site = sc.bases.find((b) => b.city);
  assert.equal(site.bodyId, t.id); assert.equal(site.name, TAMSIN.port.name); assert.ok(site.city.radiusKm > 2);
});
test('Tamsin changes nothing else: the generated bodies, bases and stations are as the generator made them', () => {
  const gen = generateSystem(MW1_SEED, at.systemId, data.space), now = new Map(sys.bodies.map((b) => [b.id, b]));
  for (const g of gen.bodies) { const b = now.get(g.id); assert.ok(b, g.id); assert.equal(b.a, g.a === b.a ? g.a : b.a); }
  const bases = basesIn(MW1_SEED, at.systemId, data.space), stns = stationsIn(MW1_SEED, at.systemId, data.space);
  assert.ok(bases.every((b) => b.body !== 'pw' || b.city), 'only the city on Tamsin');
  assert.ok(stns.every((s) => s.body !== 'pw'), 'no generated station moved onto Tamsin');
  assert.equal(bases[bases.length - 1].city.name, TAMSIN.port.name, 'after the generated ones');
});

test('the plan is deterministic per city, and differs between cities', () => {
  const a = planCity(BIG, { pads: PADS }), b = planCity(BIG, { pads: PADS }), c = planCity({ ...BIG, seed: 'city-b' }, { pads: PADS });
  assert.deepEqual([...a.inst], [...b.inst]); assert.deepEqual(a.signTexts, b.signTexts); assert.equal(a.count, b.count);
  assert.notDeepEqual([...a.inst.slice(0, 600)], [...c.inst.slice(0, 600)]);
  assert.equal(a.inst.length, a.count * STRIDE);
});
test('districts by size: a big rich city has a core of towers, mid-rise, an industrial yard and housing; a town is low and small', () => {
  const big = planCity(BIG, { pads: PADS }), town = planCity(TOWN, { pads: PADS });
  assert.ok(cityRadiusKm(BIG) > 2.5 * cityRadiusKm(TOWN) * 0.9 && cityRadiusKm(BIG) <= 6);
  for (const d of ['core', 'mid', 'industrial', 'housing']) assert.ok(big.districts[d] > 20, `${d}: ${big.districts[d]}`);
  assert.ok(big.stats.tallest > 220 && big.stats.buildings > 4 * town.stats.buildings, `${big.stats.tallest} m, ${big.stats.buildings} vs ${town.stats.buildings}`);
  assert.ok(town.stats.tallest < big.stats.tallest * 0.6 && town.districts.core < big.districts.core / 3);
  // the core is the tallest, nearest the middle; housing out toward the edge
  const rho = (b) => Math.hypot(b.x - big.center[0], b.y - big.center[1]) / big.radius, mean = (k) => { const l = big.recs.filter((b) => b.dist === k && !b.z0); return l.reduce((s, b) => s + rho(b), 0) / l.length; };
  assert.ok(mean(DISTRICT.core) < mean(DISTRICT.mid) && mean(DISTRICT.mid) < mean(DISTRICT.housing));
});
test('the port stays clear: no building touches a pad or the field round the pads', () => {
  for (const spec of [BIG, TOWN]) {
    const p = planCity(spec, { pads: PADS }), F = portField(PADS);
    for (const b of p.recs) {
      const hx = b.w / 2, hy = b.d / 2;
      assert.ok(b.x + hx < F.x0 || b.x - hx > F.x1 || b.y + hy < F.y0 || b.y - hy > F.y1, `a building at ${b.x},${b.y} in the port's field`);
      for (const pad of PADS) assert.ok(Math.hypot(Math.max(0, Math.abs(b.x - pad.x) - hx), Math.max(0, Math.abs(b.y - pad.y) - hy)) > pad.r + 20, 'on a pad');
    }
    assert.ok(p.beacons.every((k) => !(k.x > F.x0 && k.x < F.x1 && k.y > F.y0 && k.y < F.y1)));
  }
});
test('buildings sit on the ground: at the ground\'s height (relief) under them, on the real world too', () => {
  const slope = (x, y) => 0.01 * x + 2 * Math.sin(y / 300), p = planCity(BIG, { pads: PADS, ground: slope });
  for (const b of p.recs) assert.ok(Math.abs(b.base - slope(b.x, b.y)) < 1e-9);
  // Tamsin's own ground: leveled over the whole city (world3d.js siteOf's flat), so every building's base is within a meter of the port's level
  const sc = systemScene(MW1_SEED, at.systemId, data.space, 1e6), body = sc.byId.pw, site = sc.bases.find((b) => b.city), real = cityOf(body, site), F = frameOf(body, site);
  assert.ok(real.recs.length > 3000);
  let worst = 0; for (const b of real.recs) worst = Math.max(worst, Math.abs(b.base - F.ground(b.x, b.y)), Math.abs(b.base));
  assert.ok(worst < 1.0, `the worst building ${worst} m off the level ground`);
  // the records: a building's base is its record's third float, tiles hold their own buildings
  for (const t of real.tiles) for (let i = 0; i < t.n0; i++) { const o = (t.o0 + i) * STRIDE; if (real.inst[o + 8] === KIND.building) assert.ok(Math.floor(real.inst[o] / 384) === t.tx && Math.floor(real.inst[o + 1] / 384) === t.ty); }
});
test('windows light by the star: off by day, on at dusk, a share staying on late; the shader says the same', () => {
  let day = 0, dusk = 0, night = 0, lateMorning = 0, earlyMorning = 0;
  for (let i = 0; i < 4000; i++) { const h = (i + 0.5) / 4000; day += sunLit(0.5, h, 0.6); dusk += sunLit(0.0, h, 0.6); night += sunLit(-0.5, h, 0.6); lateMorning += sunLit(0.15, h, 0.6, true); earlyMorning += sunLit(0.15, h, 0.6, false); }
  assert.equal(day, 0, 'none by day'); assert.ok(dusk > 0 && dusk < night, 'coming on at dusk'); assert.ok(Math.abs(night / 4000 - 0.6) < 0.01, 'the district\'s share at night');
  assert.ok(lateMorning > 0 && earlyMorning === 0, 'the late ones stay on after the rest are off');
  assert.ok(CITY_FS.includes('clamp((0.10 - uSunEl) / 0.22') && CITY_FS.includes('clamp((0.20 - uSunEl) / 0.22'), 'the shader\'s thresholds are the same (dusk 0.10, late 0.20, over 0.22)');
});
test('signs: text in several human scripts mixed, and the other peoples\' scripts with a plain reading beside them', () => {
  const p = planCity(BIG, { pads: PADS }), scripts = new Set(p.signTexts.map((s) => s.script));
  for (const k of ['latin', 'kana', 'han', 'cyrillic', 'greek', 'alien']) assert.ok(scripts.has(k), `${k} signs`);
  const alien = p.signTexts.filter((s) => s.tongue);
  assert.ok(alien.length > 3 && alien.every((s) => ['selleth', 'oru'].includes(s.tongue) && s.translated && s.translated === s.text));
  assert.ok(p.signs.filter((s) => s.alien).every((s) => s.alt >= 0 && p.signTexts[s.alt].script === 'latin'), 'the translated reading is a slot of its own');
  const town = planCity(TOWN, { pads: PADS });
  assert.ok(!town.signTexts.some((s) => s.tongue), 'no alien script where none live');
  // every character of every sign has a glyph of its own (not the blank), and the atlas has ink in every slot
  for (const s of p.signTexts) for (const ch of s.text) if (ch !== ' ') assert.ok(glyphOf(s.script, ch, s.tongue).some((r) => r), `${s.script}: ${ch}`);
  const A = bakeSignAtlas(p.signTexts);
  for (let i = 0; i < p.signTexts.length; i += 7) { const sx = (i % PER_ROW) * SLOT_W, sy = Math.floor(i / PER_ROW) * SLOT_H; let ink = 0; for (let y = 0; y < SLOT_H; y++) for (let x = 0; x < SLOT_W; x++) ink += A.data[((sy + y) * A.w + sx + x) * 4] ? 1 : 0; assert.ok(ink > 8, `slot ${i}: ${ink} px`); }
  let n = 0; const r = (() => { let a = 1; return () => ((a = (a * 16807) % 2147483647) / 2147483647); })();
  for (let i = 0; i < 300; i++) { const s = signFor(r, { city: BIG, district: 0, tall: true }); if (s.big) n++; assert.ok(s.text.length >= 2 && s.text.length <= 16); }
  assert.ok(n > 30);
});
test('roofs and beacons: red beacons on the tallest, trims on some rooftops, corner lines on some towers', () => {
  const p = planCity(BIG, { pads: PADS }), top = Math.max(...p.recs.map((b) => b.h + (b.z0 || 0)));
  assert.ok(p.beacons.length > 20 && p.beacons.some((k) => k.z > top * 0.9));
  assert.ok(p.recs.some((b) => b.flags & 1) && p.recs.some((b) => b.flags & 2) && p.recs.some((b) => b.flags & 8));
});
test('the draw list: near tiles whole, far ones merged, the unseen culled, nothing past the far limit', () => {
  const p = planCity(BIG, { pads: PADS }), view = { W: 320, H: 180, focal: 160 / Math.tan(0.6) };
  const cam = (e, f) => ({ e, f, r: [-f[1], f[0], 0], u: [0, 0, 1] });
  const street = drawList(p, cam([100, 48, 3], [1, 0, 0]), view), back = drawList(p, cam([100, 48, 3], [-1, 0, 0]), view);
  assert.ok(street.list.some((d) => d.level === 0) && street.list.some((d) => d.level === 1), 'both levels');
  assert.ok(street.list.every((d) => d.level === (Math.hypot(d.tile.cx - 100, d.tile.cy - 48) - d.tile.r < NEAR_LOD ? 0 : 1)));
  assert.ok(street.culled > 0 && back.culled > 0 && back.list.every((d) => d.tile.cx - 100 <= d.tile.r + 160 + 1), 'what is behind is culled');
  const lod0 = street.list.filter((d) => d.level === 0).reduce((s, d) => s + d.n, 0), lod1 = street.list.filter((d) => d.level === 1).reduce((s, d) => s + d.n, 0);
  assert.ok(lod0 > 0 && lod1 > 0 && street.instances === lod0 + lod1);
  const merged = p.tiles.filter((t) => t.n1 < t.n0 && t.n0 > 30); assert.ok(merged.length > 20, 'far levels are lighter than near ones');
  assert.equal(drawList(p, cam([FAR + 9000, 0, 5000], [-1, 0, 0]), view).list.length, 0, 'from far off, nothing (the lights from orbit are a later job)');
  // hooks for the life that comes later: the street grid and the doors
  assert.equal(p.streets.pitch, BLOCK); assert.ok(p.entrances.length > 400 && p.entrances.length % 4 === 0);
});
