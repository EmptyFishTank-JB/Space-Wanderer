// Stages L1 and L2 of docs/worlds/kelvaris-nyxar-plan.md: the two worlds' landforms on terrain version 3 (?terrain=unified&terrainv=3), data on their records (src/space/authored.js) over stage 1's
// geology and stage 3's regions (src/flight/world-fields.js). The pictures: docs/worlds/kelvaris-nyxar/landforms/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED as SEED } from '../src/space/world.js';
import { systemScene, relief, v3 } from '../src/flight/world3d.js';
import { setDefaultVersion } from '../src/flight/terrain-version.js';
import { geologyOf } from '../src/flight/geology.js';
import { heightSmooth3, dryOf, dryFlags, drySort } from '../src/flight/terrain3.js';
import { DRY_KIND, DUNE, MAX_DRY } from '../src/flight/drylands.js';
import { dirAtBody, latOfBody, eastNorth } from '../src/flight/dry-regions.js';
import { dryColors } from '../src/flight/gpu-terrain-dry-look.js';
import { regionsOf, dirOf, edgeM, cracksAt, planeOf } from '../src/flight/lakes.js';
import { terrainParams } from '../src/flight/gpu-terrain.js';
import { terrainAtRef3 } from '../src/flight/gpu-terrain-ref.js';
import { SPECIES_HERD, herdAt, canStand, slopeAt, placeOf, wander } from '../src/flight/herds.js';

const sp = data.space, GAUSS = 'mw1:-1.0.0.11';
function scene(version = 3) {
  setDefaultVersion(version);
  const sc = systemScene(SEED, GAUSS, sp, 1e6);
  setDefaultVersion(null);
  return sc;
}
const SC = scene(), K = SC.byId.p4k, N = SC.byId.pnm;
const deg = (r) => (r * 180) / Math.PI;
const of = (body, kind) => dryOf(body).list.filter((g) => g.name.startsWith(kind));
/** The direction x m along a region's wind and y m across it from its middle. */
const at = (body, g, x, y = 0) => { const R = body.R * 1000, s = v3.cross(g.n, g.d); return v3.norm([0, 1, 2].map((k) => g.n[k] * R + g.d[k] * x + s[k] * y)); };
const spread = (i, n) => { const z = 1 - (2 * (i + 0.5)) / n, a = i * 2.399963229728653, r = Math.sqrt(1 - z * z); return [r * Math.cos(a), r * Math.sin(a), z]; };

test('the knobs follow the plan: Kelvaris ice plains, low ranges, rifts and pressure ridges; Nyxar hills, fog canyons, dunes, yardangs, badlands', () => {
  const GK = geologyOf(K), GN = geologyOf(N);
  assert.deepEqual([K.terrainVersion, N.terrainVersion], [3, 3]);
  assert.ok(GK.rangeM === 1500 && GK.detailM === 55 && GK.beltWidth === 0.11, 'Kelvaris: smooth sheet, low narrow ranges (nunataks)');
  assert.ok(GN.rangeM === 2600 && GN.scarpM === 600, 'Nyxar: water-ice hills and fault scarps');
  assert.equal(drySort(K), 'arid');
  assert.equal(drySort(N), 'methane');
  const count = (b) => { const c = {}; for (const g of dryOf(b).list) { const k = g.name.split(' ')[0]; c[k] = (c[k] || 0) + 1; } return c; };
  const k = count(K), n = count(N);
  assert.deepEqual(Object.keys(k).sort(), ['canyon', 'ridges']);
  assert.ok(k.canyon >= 24 && k.ridges >= 40 && dryOf(K).count <= MAX_DRY, JSON.stringify(k));
  assert.ok(n.canyon === 18 && n.erg >= 45 && n.yardang >= 6 && n.badlands >= 6 && n.playa >= 2 && dryOf(N).count <= MAX_DRY, JSON.stringify(n));
  // dunes: linear, dark, round the equator, running east and west along the wind; none on the highland left as bedrock
  for (const g of of(N, 'erg')) {
    assert.equal(g.kind, DRY_KIND.erg);
    assert.equal(g.sub, DUNE.linear);
    assert.ok(Math.abs(deg(latOfBody(N, g.n))) <= 24.5, `${g.name} equatorial`);
    const [e] = eastNorth(N, g.n);
    assert.ok(v3.dot(g.d, e) > Math.cos((9 * Math.PI) / 180), `${g.name} along the wind`);
  }
  for (const g of [...of(N, 'yardang'), ...of(N, 'badlands'), ...of(N, 'canyon')]) assert.ok(Math.abs(deg(latOfBody(N, g.n))) >= 22, `${g.name} poleward of the sand`);
  let sand = 0;
  for (let i = 0; i < 1500; i++) sand += dryFlags(N, spread(i, 1500), 500).sand > 0.5 ? 1 : 0;
  assert.ok(sand / 1500 > 0.1 && sand / 1500 < 0.3, `dune sand over ${((100 * sand) / 1500).toFixed(1)}% of Nyxar (Titan's own: about 17%)`);
  assert.ok(dryColors(K).strata[2] > dryColors(K).strata[0], 'Kelvaris\'s walls are blue ice, not tan rock');
});

test('the fog canyons and rifts are floors between two walls', () => {
  for (const [body, least] of [[N, 450], [K, 160]]) {
    const east = of(body, 'canyon').filter((g) => g.name.endsWith('east')), west = of(body, 'canyon').filter((g) => g.name.endsWith('west'));
    assert.equal(east.length, west.length);
    let good = 0;
    for (const g of east) {
      const o = west.find((w) => w.name === g.name.replace('east', 'west')), mid = v3.norm(v3.add(g.n, o.n)), c = { n: mid, d: g.d };
      const rise = (x) => dryFlags(body, at(body, c, x), 8).addM;
      // (the floor wanders: the lowest of the middle kilometer, against the walls 3.4 km out each way)
      const floor = Math.min(...[-500, 0, 500].map((x) => rise(x))), walls = Math.min(rise(3600), rise(-3600));
      if (walls > 0.6 * least && floor < 0.5 * walls) good++;
    }
    assert.ok(good >= 0.8 * east.length, `${body.name}: ${good} of ${east.length}`);
  }
});

test('deterministic: a second scene lists the same regions and the same ground', () => {
  const again = scene();
  for (const b of [K, N]) {
    const c = again.byId[b.id];
    assert.deepEqual(dryOf(c).data, dryOf(b).data);
    for (let i = 0; i < 40; i++) assert.equal(heightSmooth3(c, spread(i, 40), 8)[0], heightSmooth3(b, spread(i, 40), 8)[0]);
  }
});

test('the card\'s twin stands where the processor does, on and off the regions', () => {
  for (const b of [K, N]) {
    const P = terrainParams(b), list = dryOf(b).list, dirs = [];
    for (let i = 0; i < 60; i++) dirs.push(spread(i, 60));
    for (let i = 0; i < list.length; i += 3) dirs.push(at(b, list[i], ((i * 733) % 5000) - 2500, ((i * 271) % 5000) - 2500));
    let worst = 0;
    for (const n of dirs) worst = Math.max(worst, Math.abs(terrainAtRef3(P, n, 4).hKm - heightSmooth3(b, n, 4)[0]));
    assert.ok(worst < 1e-9, `${b.name}: ${worst} km`);
  }
});

test('no region\'s landform lies on a lake, a sea-ice field or a lead', () => {
  for (const b of [K, N]) {
    let looked = 0;
    for (const L of regionsOf(b)) {
      for (let i = 0; i < 400; i++) {
        const r = L.reach * Math.sqrt((i + 0.5) / 400), a = i * 2.399963, x = r * Math.cos(a), y = r * Math.sin(a);
        if (edgeM(L, x, y) >= 0) continue;
        const f = dryFlags(b, dirOf(b, L, x, y), 8);
        looked++;
        assert.ok(f.addM === 0 && f.arid === 0 && f.sand === 0, `${b.name} ${L.kind} ${L.i}: ${JSON.stringify(f)}`);
      }
      // (and along every lead's own line)
      for (const lead of L.leads) for (let s = -1; s <= 1; s += 0.1) {
        const x = lead.px + lead.ux * s * lead.half, y = lead.py + lead.uy * s * lead.half;
        if (cracksAt(L, x, y).crack < 300) assert.equal(dryFlags(b, dirOf(b, L, x, y), 8).addM, 0);
      }
    }
    assert.ok(looked > 2000);
  }
  // (the ridges do lie beside the ice: within 25 km of a field's edge)
  for (const g of of(K, 'ridges')) assert.ok(Math.min(...regionsOf(K).map((L) => edgeM(L, ...planeOf(K, L, g.n)) / 1000 + (v3.dot(g.n, L.c) > 0 ? 0 : 1e6))) < 25, g.name);
});

test('herds keep to their slope beside the ranges and rifts', () => {
  const sp0 = SPECIES_HERD.frosthorn, R = K.R;
  // places where the ground is high and broken (the ranges, the rifts' walls)
  const sites = of(K, 'canyon').filter((g) => g.name.endsWith('east')).slice(0, 4).map((g) => g.n);
  for (let i = 0; i < 4000 && sites.length < 8; i++) { const n = spread(i, 4000); if (slopeAt(K, n, 40) > 0.25) sites.push(n); }
  let herds = 0, looked = 0, steep = 0;
  for (const n of sites) {
    const lat = latOfBody(K, n), dth = sp0.cellM / 1000 / R, i0 = Math.floor(lat / dth);
    const lon = Math.atan2(v3.dot(n, K.basis[1]), v3.dot(n, K.basis[0]));
    const j0 = Math.floor((lon < 0 ? lon + 2 * Math.PI : lon) / (dth / Math.max(0.15, Math.cos((i0 + 0.5) * dth))));
    for (let i = i0 - 4; i <= i0 + 4; i++) for (let j = j0 - 4; j <= j0 + 4; j++) {
      const h = herdAt(K, sp0, i, j);
      if (!h) continue;
      herds++;
      assert.ok(canStand(K, sp0, h.n), `${h.id}: its ground`);
      for (const m of h.members.slice(0, 3)) for (let t = 0; t < 120; t += 40) {
        const w = wander(K, h, m, t);
        looked++;
        steep += deg(slopeAt(K, placeOf(K, h, w.x, w.y))) > sp0.slopeMax ? 1 : 0;
      }
    }
  }
  assert.ok(herds > 10 && looked > 100, `${herds} herds`);
  // (herds.js checks a herd's ground and each waypoint, not the steps between: a few of those may cross a steeper patch)
  assert.ok(steep < 0.01 * looked, `${steep} of ${looked} over ${sp0.slopeMax} degrees`);
});

test('the default ground is as it was: versions 1 and 2 read none of it', () => {
  for (const version of [1, 2]) {
    const s = scene(version);
    for (const id of ['p4k', 'pnm']) {
      const b = s.byId[id], bare = { ...b, b: { ...b.b, geology: undefined, landforms: undefined } };
      for (let i = 0; i < 200; i++) assert.equal(relief(b, spread(i, 200)), relief(bare, spread(i, 200)));
    }
  }
});
