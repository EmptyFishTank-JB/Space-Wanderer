// The Milky Way's map, version 2 (docs/galmap-mw/README.md): a barred spiral with four arms wound all the way round, not v1's arms all on
// one side of the core (the "shell" the owner saw); its disk thin and falling off outward, no hollow middle; v1's map kept to the byte
// round Sol (the same stars there in both) and kept whole for careers begun before v2; and the card's field stars that fill the map
// between its drawn systems and its glow.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW, MW2, MW_MODELS, MW_MODEL_DEFAULT, galaxyMap, galaxyModel, setGalaxyModel, armsAt, densityAt, fromPolar, starsInCube, armMarks, BAR_PHI } from '../src/space/milkyway.js';
import { MW1_SEED, GALAXY_KEY, careerGalaxy, worldStore, savesFitV2 } from '../src/space/world.js';
import { clearCareer } from '../src/ui/mainmenu.js';
import { buildGameExport, readGameExport, applyGameExport } from '../src/flight/gameexport.js';
import { fieldGain, fieldCells } from '../src/render/gpu/galdisk-gl.js';
import { FIELD_VS, FIELD_FS, FIELD_K } from '../src/render/gpu/galdisk-glsl.js';

const V1 = 'milky-way-v1', V2 = 'milky-way-v2';
const store = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
/** Run f with a version of the map in use, putting back the one before. */
const using = (model, f) => { const was = galaxyModel(); setGalaxyModel(model); try { return f(); } finally { setGalaxyModel(was); } };
/** The map's arm channel (G, 0..1) at a galactocentric radius (ly) and azimuth (deg). */
const armAt = (model, R, beta) => { const p = fromPolar(R, beta); return galaxyMap(model).sample(p[0], p[1]).g; };

test('the versions: v2 is the newest and a new career\'s; an unknown one is refused', () => {
  assert.deepEqual(MW_MODELS, [V1, V2]);
  assert.equal(MW_MODEL_DEFAULT, V2);
  const was = galaxyModel();
  assert.equal(setGalaxyModel('milky-way-v9'), was, 'an unknown version leaves the one in use');
  assert.equal(galaxyMap(V2).model, V2);
  assert.equal(galaxyMap(V1).model, V1);
});

test('no shell: v2 has arms on every side of the core, v1 (kept as it was) leaves most of the outer disk without one', () => {
  // the outer disk, 0.45 to 0.85 of the way to the rim, in 12 sectors of azimuth: the strongest arm in each
  const sectors = (model) => Array.from({ length: 12 }, (_, k) => {
    let best = 0;
    for (let b = k * 30; b < k * 30 + 30; b += 3) for (let f = 0.45; f <= 0.85; f += 0.02) best = Math.max(best, armAt(model, f * MW.radius, b));
    return best;
  });
  const s2 = sectors(V2), s1 = sectors(V1);
  assert.ok(s2.every((v) => v > 0.45), `v2: an arm in every sector (${s2.map((v) => v.toFixed(2)).join(' ')})`);
  assert.ok(s1.filter((v) => v < 0.2).length >= 3, `v1: sectors with no arm, its one-sided shell (${s1.map((v) => v.toFixed(2)).join(' ')})`);
});

test('the two major arms are a pair: v2\'s arms seen half a turn round look alike (its two-fold symmetry), v1\'s do not', () => {
  const corr = (model) => {
    let sa = 0, sb = 0, sab = 0, saa = 0, sbb = 0, n = 0;
    for (let f = 0.3; f <= 0.85; f += 0.025) for (let b = 0; b < 360; b += 4) {
      const a = armAt(model, f * MW.radius, b), c = armAt(model, f * MW.radius, b + 180);
      sa += a; sb += c; sab += a * c; saa += a * a; sbb += c * c; n++;
    }
    return (sab / n - (sa / n) * (sb / n)) / Math.sqrt((saa / n - (sa / n) ** 2) * (sbb / n - (sb / n) ** 2));
  };
  const c2 = corr(V2), c1 = corr(V1);
  assert.ok(c2 > 0.3, `v2 correlates with itself turned 180 degrees: ${c2.toFixed(2)}`);
  assert.ok(c1 < c2 - 0.2, `v1 less so: ${c1.toFixed(2)} (v2 ${c2.toFixed(2)})`);
});

test('arm contrast: round the disk the arms stand out of the gaps between them', () => {
  for (const f of [0.35, 0.5, 0.65, 0.8]) {
    const ring = Array.from({ length: 360 }, (_, b) => armsAt(...fromPolar(f * MW.radius, b), V2).arm).sort((a, b) => a - b);
    const hi = ring[Math.floor(ring.length * 0.9)], lo = ring[Math.floor(ring.length * 0.25)];
    assert.ok(hi > 0.5 && hi > 4 * lo + 0.05, `at ${f} of the radius: the arms ${hi.toFixed(2)}, the gaps ${lo.toFixed(2)}`);
  }
});

test('the four arms wind from near the bar out to the rim, each more than a turn, and the map names them all round', () => {
  const names = new Set();
  for (let b = 0; b < 360; b += 2) for (let f = 0.15; f < 0.95; f += 0.01) { const a = armsAt(...fromPolar(f * MW.radius, b), V2); if (a.name) names.add(a.name); }
  for (const n of ['Scutum-Centaurus', 'Perseus', 'Sagittarius-Carina', 'Norma-Outer', 'Local Arm (Orion Spur)']) assert.ok(names.has(n), n);
  const marks = using(V2, () => armMarks()), quads = new Set(marks.map((m) => Math.floor((((m.beta % 360) + 360) % 360) / 90)));
  assert.equal(quads.size, 4, 'arm names in all four quadrants');
  // near Sol the arms are where Reid's masers put them: Sagittarius-Carina inside Sol's orbit, Perseus outside, the Orion Spur through Sol
  for (const m of [V1, V2]) {
    assert.equal(armsAt(-1500, 0, m).name, 'Local Arm (Orion Spur)', `${m}: the spur just outside Sol`);
    assert.equal(armsAt(4000, 0, m).name, 'Sagittarius-Carina', `${m}: inside, toward the core`);
    assert.equal(armsAt(-6000, 0, m).name, 'Perseus', `${m}: outside`);
  }
});

test('a barred core, no hollow: the bar outshines its sides, and the density falls outward ring by ring from the core', () => {
  const M = galaxyMap(V2);
  // (fromPolar's frame: azimuth BAR_PHI from the core toward Sol; the bar's axis and the line across it, 8,000 ly from the core)
  const along = fromPolar(8000, BAR_PHI), across = fromPolar(8000, BAR_PHI + 90);
  const ra = M.sample(along[0], along[1]).r, rc = M.sample(across[0], across[1]).r;
  assert.ok(ra > 1.4 * rc, `along the bar ${ra.toFixed(3)}, across it ${rc.toFixed(3)}`);
  // the density averaged round rings (the arms smoothed by the average): falling from the core to the rim, the middle full
  const ring = (R) => { let s = 0; for (let b = 0; b < 360; b += 3) s += densityAt([...fromPolar(R, b), 0], true).density; return s / 120; };
  const prof = [500, 3000, 6000, 10000, 16000, 24000, 32000, 40000, 47000].map(ring);
  // (an arm's ring can hold a neighbor's level, a few percent either way; two rings out it is always lower)
  for (let i = 1; i < prof.length; i++) assert.ok(prof[i] < prof[i - 1] * 1.1 && (i < 2 || prof[i] < prof[i - 2]), `falling outward: ${prof.map((v) => v.toFixed(2)).join(' ')}`);
  assert.ok(prof[0] > 5 * ring(26000), 'the core well above Sol\'s ring');
});

test('a thin disk: the density halves within a few hundred light-years of the plane in the arms, and the bulge is thicker', () => {
  using(V2, () => {
    const at = (x, y, z) => densityAt([x, y, z], true).density;
    // Sol's neighborhood: the thin disk's scale is 550 ly (MW.thinHalfH), a little thick disk under it
    const r0 = at(0, 0, 0), r550 = at(0, 0, 550), r3000 = at(0, 0, 3000);
    assert.ok(r550 / r0 > 0.35 && r550 / r0 < 0.5, `at 550 ly up: ${(r550 / r0).toFixed(2)} of the plane's`);
    assert.ok(r3000 / r0 < 0.06, `at 3,000 ly up: ${(r3000 / r0).toFixed(3)}`);
    // the bulge's height scale is MW.bulgeHalfH (5,000 ly): 2,000 ly over the core keeps several times the share it does over Sol
    const c0 = at(MW.core[0], 0, 0), c2 = at(MW.core[0], 0, 2000), s2 = at(0, 0, 2000) / r0;
    assert.ok(c2 / c0 > 3 * s2, `over the core at 2,000 ly: ${(c2 / c0).toFixed(2)} of the plane's; over Sol ${s2.toFixed(2)}`);
  });
});

test('round Sol the two versions are one map: v1\'s texels within MW2.keepLy, so the same stars in the same cubes', () => {
  const a = galaxyMap(V1).data, b = galaxyMap(V2).data, N = MW.mapPx;
  let n = 0, diff = 0, far = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = MW.core[0] + ((i + 0.5) / N - 0.5) * MW.mapSize, y = MW.core[1] + ((j + 0.5) / N - 0.5) * MW.mapSize, o = (j * N + i) * 4, d = Math.hypot(x, y);
    const same = a[o] === b[o] && a[o + 1] === b[o + 1] && a[o + 2] === b[o + 2];
    if (d < MW2.keepLy) { n++; if (!same) diff++; } else if (d > MW2.keepLy + MW2.blendLy && !same) far++;
  }
  assert.ok(n > 4000 && diff === 0, `${n} texels round Sol, ${diff} differ`);
  assert.ok(far > 50000, `and far out they differ (${far})`);
  // the stars: Sol's cube, the Thal 9258 one (an outpost the shots use), a cube 5,000 ly out; then one across the galaxy
  const cube = (model, c) => using(model, () => starsInCube(MW1_SEED, ...c, data.space).map((s) => `${s.id}@${s.pos.map((v) => v.toFixed(3))}:${s.cls}`).join());
  for (const c of [[0, 0, 0], [-4, 14, 3], [250, -40, 0], [-180, 120, -2]]) assert.equal(cube(V2, c), cube(V1, c), `cube ${c}`);
  // (the anticenter's outer disk, 20,000 ly beyond Sol: v1 has no arm there, v2 has the Perseus and Outer arms' turns; a few cubes, so at least one differs)
  const farCubes = [[-1000, 0, 0], [-1000, 30, 0], [-1000, -30, 0], [-1100, 0, 0], [-900, 50, 0], [-950, -80, 0]];
  assert.ok(farCubes.some((c) => cube(V2, c) !== cube(V1, c)), 'far from Sol the stars follow the new map');
});

test('a career keeps its galaxy: a new one is v2; one under way before v2 moves to it only if every star it names is shared, else stays on v1; a sandbox writes nothing; a new career resets it', () => {
  const was = galaxyModel();
  try {
    const fresh = store();
    assert.equal(careerGalaxy(fresh), V2);
    assert.equal(fresh.getItem('terrarium.mw1.galaxy'), V2, 'kept under the career\'s own keys');
    assert.equal(galaxyModel(), V2, 'and put in use');
    // a career saved before v2 that has been out past the shared region (a star 20,000 ly out in its record): its stars are v1's
    const far = '{"v":1,"visited":["real:sol","mw1:-1000.3.0.4"]}', near = '{"v":1,"visited":["real:sol","real:sirius","mw1:-4.14.3.2","mw1:250.-40.0.1"]}';
    const old = store({ 'terrarium.mw1.pilot': far });
    assert.equal(careerGalaxy(old), V1, 'a career that has been far: v1');
    assert.equal(old.getItem('terrarium.mw1.galaxy'), V1);
    assert.equal(galaxyModel(), V1);
    assert.equal(careerGalaxy(store({ 'terrarium.mw1.flight': '{"systemId":"real:sagittarius-a"}' })), V1, 'a flight alone counts (at Sagittarius A*: far)');
    // one whose every star is in the region the two share (all the settled space round Sol): the same stars in v2, so v2
    assert.equal(careerGalaxy(store({ 'terrarium.mw1.pilot': near, 'terrarium.mw1.flight': '{"systemId":"mw1:-4.14.3.2"}' })), V2, 'a career near Sol: v2');
    assert.equal(careerGalaxy(store({ 'terrarium.mw1.pilot': near, 'terrarium.mw1.galaxy': V1 })), V1, 'what it keeps wins');
    assert.equal(careerGalaxy(store({ 'terrarium.mw1.pilot': far, 'terrarium.mw1.galaxy': V2 })), V2);
    const sandbox = store({ 'terrarium.mw1.pilot': far });
    assert.equal(careerGalaxy(sandbox, false), V1);
    assert.equal(sandbox.getItem('terrarium.mw1.galaxy'), null, 'a sandbox reads only');
    // NEW CAREER clears it with the career, so the next one is v2
    clearCareer(worldStore(old));
    assert.equal(old.getItem('terrarium.mw1.galaxy'), null);
    assert.equal(careerGalaxy(old), V2);
    assert.equal(GALAXY_KEY, 'terrarium.galaxy');
  } finally { setGalaxyModel(was); }
});

test('the shared region holds the settled space: every star the settled regions and the catalog\'s near ones name is the same in both', () => {
  assert.ok(savesFitV2(['real:sol real:alpha-centauri real:deneb real:betelgeuse mw1:0.0.0.0 mw1:-300.200.10.3']));
  assert.equal(savesFitV2(['real:sagittarius-a']), false);
  assert.equal(savesFitV2(['mw1:-420.0.0.0']), false, '8,400 ly out: past the shared region');
});

test('the game\'s export carries the galaxy; one made before it was kept brings the career in on v1', () => {
  const a = store({ 'terrarium.mw1.pilot': JSON.stringify({ v: 1, credits: 5 }), 'terrarium.mw1.galaxy': V2 });
  const text = buildGameExport(worldStore(a)), r = readGameExport(text);
  assert.equal(r.ok, true); assert.equal(r.galaxy, V2);
  const b = store();
  applyGameExport(r, worldStore(b));
  assert.equal(b.getItem('terrarium.mw1.galaxy'), V2);
  const legacy = JSON.parse(text); delete legacy.galaxy;
  const r1 = readGameExport(JSON.stringify(legacy));
  assert.equal(r1.galaxy, V1);
  const c = store(); applyGameExport(r1, worldStore(c));
  assert.equal(c.getItem('terrarium.mw1.galaxy'), V1);
});

test('the field stars: only between the drawn systems and the whole galaxy, their cells a power of two that follows the zoom smoothly', () => {
  assert.equal(fieldGain(60), 0, 'close in: the drawn systems alone');
  assert.equal(fieldGain(140), 0);
  assert.ok(fieldGain(1200) > 0.9 && fieldGain(3000) > 0.9 && fieldGain(12000) > 0.9, 'the middle zooms: full');
  assert.equal(fieldGain(100000), 0, 'the whole galaxy: its glow and points alone');
  let prev = null;
  for (let d = 200; d < 80000; d *= 1.01) {
    const c = fieldCells(d);
    assert.ok(Number.isInteger(Math.log2(c.cell)) && c.mix >= 0 && c.mix < 1);
    // (continuous: what's drawn is the finer level at 1 - mix and the coarser at mix; across a level change the coarser becomes the finer)
    if (prev) { const w = (x) => ({ [x.cell]: 1 - x.mix, [2 * x.cell]: x.mix }); const a = w(prev), b = w(c); for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) assert.ok(Math.abs((a[k] || 0) - (b[k] || 0)) < 0.03, `at ${d.toFixed(0)} ly`); }
    prev = c;
  }
  // made on the card from the vertex's number alone: no attribute, no buffer; one vertex a star, two levels of the grid
  assert.ok(!/\bin\s+vec/.test(FIELD_VS), 'no attributes');
  assert.match(FIELD_VS, /gl_VertexID/);
  assert.match(FIELD_VS, /gl_PointSize/);
  assert.match(FIELD_FS, /gl_PointCoord/);
  assert.equal(FIELD_K, 128);
});
