// Mavis 1102's other fauna (fauna.js): Aero-glint, Keelhook, Knockbell, each in its pressure band; the Keelhooks only
// in the storm and moving with it; Aero-glint swarming round Sagan Spire; the Keelhook's grip on a hull.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3, latLon, atLatLon } from '../src/flight/world3d.js';
import { aerostatsOf } from '../src/flight/aerostat.js';
import { sampleAir, weatherOf, PA_PER_BAR } from '../src/flight/atmosphere.js';
import { SPECIES, faunaGroupsNear, faunaNear, membersOf, keelhookMesh, gripStep, HOOK, FLAP_FRAMES, faunaPop, faunaStep, faunaRng, KNOCKBELL } from '../src/flight/fauna.js'; // (edited: the roaming spawns' population; and KNOCKBELL, the archive's switch)
import { knockbellMesh, knockbellOpen } from '../src/flight/fauna/archive/knockbell-procedural.js'; // (edited: the procedural Knockbell is archived; these tests keep checking it there)
// (edited for the roaming spawns: a population stepped once where you are, seeded, as a session's would be)
const popAt = (sc, mavis, P, mt = 0, pop = faunaPop(faunaRng(5))) => { faunaStep(pop, sc, mavis, P, mt, mt); return pop; };

const setup = () => { const s = fresh('fauna-kinds'), seed = s.space.galaxySeed, at = mavisAt(seed, data.space); const sc = systemScene(seed, at.systemId, data.space, 0); return { sc, mavis: aerostatsOf(sc)[0].body }; };
const barAt = (body, n, alt) => { const { lat, lon } = latLon(body, n); return sampleAir(weatherOf(body), body.g || 24, lat, lon, alt, 0).pressurePa / PA_PER_BAR; };

test('each kind keeps to its band (the swarms round an aerostat at its edge)', () => {
  const { sc, mavis } = setup(), St = weatherOf(mavis).storm, seen = new Set();
  const spots = [...aerostatsOf(sc).map((sp) => sp.P), v3.mul(atLatLon(mavis, St.latitude, St.longitude), mavis.R - 50), v3.mul(atLatLon(mavis, -0.3, 2), mavis.R), v3.mul(atLatLon(mavis, -0.3, 2), mavis.R - 100)]; // (edited: and one down among the Knockbells, who no longer sit in cells to be found from anywhere)
  for (const P of spots) for (const g of faunaGroupsNear(sc, mavis, P, 3, 0, popAt(sc, mavis, P))) { // (edited: with the groups roaming round you there)
    const S = SPECIES[g.sp], b = barAt(mavis, g.n, g.altKm), edge = g.id.startsWith('glint:sagan') || g.id.startsWith('glint:huygens') ? 1.12 : 1.01;
    assert.ok(b >= S.bar[0] * 0.99 && b <= S.bar[1] * edge, `${g.id}: ${b.toFixed(2)} bar`);
    seen.add(g.sp);
  }
  for (const sp of ['glint', 'vesper', 'keelhook', 'knockbell']) assert.ok(seen.has(sp), sp);
});

test('Aero-glint swarms round Sagan Spire, near enough to see from its pads', () => {
  const { sc, mavis } = setup(), sp = aerostatsOf(sc).find((q) => q.id === 'sagan');
  const near = faunaNear(sc, mavis, sp.P, 30, 3, 0).filter((m) => m.sp === 'glint');
  assert.ok(near.length > 40, `${near.length}`);
  assert.ok(near.some((m) => m.glint > 0) || faunaNear(sc, mavis, sp.P, 31.3, 3, 0).some((m) => m.glint > 0), 'some catch the light');
});

test('the Keelhooks keep to the storm: riding its wind, found wherever it is now', () => { // (edited: they ride the storm now)
  const { sc, mavis } = setup(), St = weatherOf(mavis).storm, alt = mavis.R - 50;
  const at = (mt, dLon = 0) => v3.mul(atLatLon(mavis, St.latitude, St.longitude + St.driftRadS * mt + dLon), alt);
  const hooks = (P, mt, pop) => faunaGroupsNear(sc, mavis, P, 3, mt, popAt(sc, mavis, P, mt, pop)).filter((g) => g.sp === 'keelhook'); // (edited: the groups roaming round you there)
  const pop = faunaPop(faunaRng(5)), now = hooks(at(0), 0, pop).map((g) => ({ ...g })); // (edited: one population, stepped on below)
  assert.ok(now.length > 0, 'in the storm now');
  // (edited: the same group a moment later has ridden on with the storm's wind, slowly, where before it held still)
  const again = hooks(at(0), 30, pop);
  for (const g of now) { const h = again.find((q) => q.id === g.id); if (h) assert.ok(v3.len(v3.sub(g.n, h.n)) * mavis.R < 30 * 0.03); }
  // the storm moved on a long way: where it was, none; where it's gone, some
  const later = 1e6;
  assert.equal(hooks(at(0), later).length, 0, 'none where the storm has left');
  assert.ok(hooks(at(later), later).length > 0, 'some where it is now');
  const ms = membersOf(mavis, now[0], 10), ms2 = membersOf(mavis, now[0], 11);
  assert.ok(v3.len(v3.sub(v3.sub(ms2[0].p, ms[0].p), now[0].roam.v)) * 1000 < 10, 'hanging in the eddies, not racing'); // (edited: through the air, which carries them on)
  const away = hooks(v3.mul(atLatLon(mavis, -0.6, St.longitude + 2), alt), 0); // (edited: with the groups roaming round you there)
  assert.equal(away.length, 0);
});

test('a Knockbell calls with a double knock on its own beat', () => {
  KNOCKBELL.procedural = true; // (edited: the archived procedural Knockbell is the one with this call; the Blender one's knock is tests/knockbell-model.test.mjs)
  try {
    const { mavis } = setup(), g = { id: 'knockbell:t', sp: 'knockbell', n: [1, 0, 0], altKm: -100, size: 3, seed: 99 };
    const calls = new Set();
    for (let t = 0; t < 40; t += 0.25) for (const m of membersOf(mavis, g, t)) if (m.calling) calls.add(`${m.id}:${m.callAt}`);
    assert.ok(calls.size >= 3 * 3, `${calls.size}`);
  } finally { KNOCKBELL.procedural = false; }
});

test('their shapes: a Keelhook some 3 m long, its claws opening; a Knockbell 4 m long, a pinecone shut, caps open', () => {
  const ext = (M, i) => { const v = M.flatMap((p) => p.pts.map((q) => q[i])); return Math.max(...v) - Math.min(...v); };
  assert.ok(Math.abs(ext(keelhookMesh(0), 0) - 3.3) < 0.55);
  const open = keelhookMesh(Math.round(FLAP_FRAMES * 0.75)), shut = keelhookMesh(Math.round(FLAP_FRAMES * 0.25));
  assert.ok(ext(open, 1) > ext(shut, 1), 'the claws open and close');
  const bellShut = knockbellMesh(0), bellOpen = knockbellMesh(FLAP_FRAMES - 1);
  for (const M of [bellShut, bellOpen]) assert.ok(Math.abs(ext(M, 2) - 4) <= 0.4, `${ext(M, 2)} m long`);
  assert.ok(ext(bellOpen, 1) > 2 * ext(bellShut, 1), 'its vanes spread wide open, folded tight shut');
});

test('a Knockbell snaps shut twice for its double knock, then opens slowly to feed', async () => {
  // (edited: knockbellOpen is imported from the archive, above)
  assert.equal(knockbellOpen(0), 1);
  assert.ok(knockbellOpen(0.12) < 0.02 && knockbellOpen(0.26) > 0.3 && knockbellOpen(0.38) < 0.02, 'shut, a crack, shut');
  assert.ok(knockbellOpen(1.5) > 0.1 && knockbellOpen(1.5) < 0.8, 'opening');
  assert.ok(knockbellOpen(5) > 0.85, 'open');
});

test('the grip: slow and near they take hold; a boost shakes them off; thin air, they let go', () => {
  const pick = () => ({ at: [1, 0, 0], n: [0, 0, 1] }), wild = [{ id: 'a', d: 10 }, { id: 'b', d: 12 }, { id: 'far', d: 300 }];
  let r = gripStep([], wild, { airMS: 40, bar: 5, boost: false }, 0, 1, pick, () => 0);
  assert.deepEqual(r.latched, ['a', 'b']);
  assert.equal(gripStep([], wild, { airMS: 200, bar: 5 }, 0, 1, pick, () => 0).latched.length, 0, 'too fast to catch');
  r = gripStep(r.hooks, wild, { airMS: 40, bar: 5, boost: true }, 1, 0.1, pick, () => 0);
  assert.equal(r.hooks.length, 0); assert.equal(r.why, 'boost');
  r = gripStep([{ id: 'a' }, { id: 'b' }], [], { airMS: 40, bar: HOOK.letGoBar - 0.5 }, 0, 0.1, pick, () => 0);
  assert.equal(r.hooks.length, 0); assert.equal(r.why, 'thin');
  r = gripStep([{ id: 'a' }, { id: 'b' }], [], { airMS: HOOK.tearMS + 20, bar: 5 }, 0, 0.5, pick, () => 0.1);
  assert.equal(r.hooks.length, 1); assert.equal(r.why, 'speed');
  const many = Array.from({ length: 12 }, (_, i) => ({ id: `k${i}`, d: 5 }));
  assert.equal(gripStep([], many, { airMS: 10, bar: 5 }, 0, 1, pick, () => 0).hooks.length, HOOK.max);
});

test('a group is in the same place whoever looks, from wherever', () => {
  const { sc, mavis } = setup(), St = weatherOf(mavis).storm;
  for (const [la, lo, alt] of [[St.latitude, St.longitude, -50], [0.5, 1.2, -100], [-0.2, 2.5, 25]]) {
    const A = v3.mul(atLatLon(mavis, la, lo), mavis.R + alt), B = v3.mul(atLatLon(mavis, la + 0.00012, lo - 0.00015), mavis.R + alt);
    const ga = faunaGroupsNear(sc, mavis, A, 11, 0), gb = faunaGroupsNear(sc, mavis, B, 11, 0);
    for (const g of ga) { const h = gb.find((q) => q.id === g.id); if (h) assert.ok(v3.len(v3.sub(g.n, h.n)) < 1e-12 && g.altKm === h.altKm, g.id); }
  }
});

test('Aero-glint adults: 56 m bells, seen from far, their spawn in clouds round them, thinner the farther they drift', async () => {
  const { sc, mavis } = setup(), { glintAdultMesh } = await import('../src/flight/fauna.js'), sp = aerostatsOf(sc).find((q) => q.id === 'sagan');
  const near = faunaNear(sc, mavis, sp.P, 50, 3, 0);
  const adults = near.filter((m) => m.sp === 'glintAdult');
  assert.ok(adults.length >= 1, 'an adult within sight of the spire');
  const M = glintAdultMesh(0), xs = M.flatMap((p) => p.pts.map((q) => q[0])), zs = M.flatMap((p) => p.pts.map((q) => q[2]));
  assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - 56) < 4, 'about 56 m across');
  assert.ok(Math.min(...zs) < -100, 'its filaments trailing far below');
  // (its spawn: the clouds nearest it the thickest)
  const g = faunaGroupsNear(sc, mavis, sp.P, 3, 0).find((q) => q.adult);
  const ms = membersOf(mavis, g, 50), A = ms.find((m) => m.sp === 'glintAdult'), clouds = {};
  for (const m of ms.filter((q) => q.swarm)) (clouds[m.swarm] = clouds[m.swarm] || []).push(m);
  const rows = Object.values(clouds).map((c) => [v3.len(v3.sub(c[0].p, A.p)), c.length]).sort((a, b) => a[0] - b[0]);
  assert.ok(rows.reduce((s, r) => s + r[1], 0) >= 150, 'hundreds of spawn');
  assert.ok(rows[0][1] >= rows[rows.length - 1][1], 'the nearest cloud the thickest');
});

test('the shapes made before the sheets were found are kept, whole, for more fauna', async () => {
  const F = await import('../src/flight/fauna.js');
  for (const [name, size, axis] of [['mantaMesh', 9, 1], ['hookbeetleMesh', 3.3, 0], ['driftbellMesh', 4, 1], ['veilbellMesh', 56, 0]]) {
    for (const fr of [0, 12]) {
      const M = F[name](fr), v = M.flatMap((p) => p.pts.map((q) => q[axis]));
      assert.ok(M.length > 20 && M.every((p) => p.pts.every((q) => q.every(Number.isFinite))), name);
      assert.ok(Math.abs(Math.max(...v) - Math.min(...v) - size) < size * 0.2, `${name}: ${Math.max(...v) - Math.min(...v)}`);
    }
  }
});
