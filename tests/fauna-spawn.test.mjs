// Mavis 1102's roaming fauna (fauna.js faunaPop, faunaStep): a few live groups kept round the ship, each kind only
// near its own depth, made out of sight upstream of you and coming into it as they drift and as you fly, dropped once
// well behind; fading in out of the air with distance, never popping; the aerostats' own near enough to find.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3, latLon, atLatLon } from '../src/flight/world3d.js';
import { aerostatsOf } from '../src/flight/aerostat.js';
import { sampleAir, weatherOf, PA_PER_BAR } from '../src/flight/atmosphere.js';
import { SPECIES, ROAM, SPAWN, faunaPop, faunaStep, faunaRng, faunaFade, faunaNear, faunaGroupsNear, groupAt, hiddenKm, altForBar, vesperPodsNear } from '../src/flight/fauna.js';

const setup = () => { const s = fresh('fauna-spawn'), seed = s.space.galaxySeed, at = mavisAt(seed, data.space); const sc = systemScene(seed, at.systemId, data.space, 0); return { sc, mavis: aerostatsOf(sc)[0].body }; };
const barAt = (body, n, alt) => { const { lat, lon } = latLon(body, n); return sampleAir(weatherOf(body), body.g || 24, lat, lon, alt, 0).pressurePa / PA_PER_BAR; };
const reach = (g) => (g.adult ? SPECIES.glintAdult.drawKm : Math.max(SPECIES[g.sp].drawKm, SPECIES[g.sp].glowKm || 0)); // (edited: a Knockbell's first seen by its glow, from farther than its body)
const mid = (m, g, t) => { const G = groupAt(m, g, t); return v3.mul(G.n, m.R + G.altKm); };
/** A place at a pressure (bar), and a straight run east from it at v km/s: where you are at t. */
const run = (m, lat, lon, bar, v = 0) => { const n0 = atLatLon(m, lat, lon), east = v3.norm(v3.cross(m.axis || [0, 0, 1], n0)), alt = altForBar(m, bar, lat, lon); return (t) => v3.mul(v3.norm(v3.add(v3.mul(n0, m.R), v3.mul(east, v * t))), m.R + alt); };
/** Step a population along a run for T s, every half second: what was made (where, how far), what dropped (how far), when each came into sight. */
function fly(sc, m, pop, at, T, keep = []) {
  const made = [], dropped = [], seen = new Map(), live = new Map();
  for (let t = 0; t <= T; t += 0.5) {
    const P = at(t);
    faunaStep(pop, sc, m, P, t, 0, keep);
    const ids = new Set(pop.groups.map((g) => g.id));
    for (const [id, g] of live) if (!ids.has(id)) { dropped.push({ g, d: v3.len(v3.sub(mid(m, g, t), P)) }); live.delete(id); }
    for (const g of pop.groups) {
      const d = v3.len(v3.sub(mid(m, g, t), P));
      if (!live.has(g.id)) { live.set(g.id, g); made.push({ g, d, t }); }
      if (d < reach(g) && !seen.has(g.id)) seen.set(g.id, t);
    }
  }
  return { made, dropped, seen };
}
const where = {
  high: (m) => [0.42, 2.37, 0.3], // (the Aero-glints' air, over Sagan Spire)
  deck: (m) => [0.42, 2.37, 0.67], // (the cloud deck, 11.5 km, under it: the Vesper Rays')
  deep: (m) => [-0.3, 2, 12], // (down in the gloom: the Knockbells')
  storm: (m) => { const St = weatherOf(m).storm; return [St.latitude, St.longitude, 4.5]; }, // (in the storm: the Keelhooks')
};

test('each kind is made only in its own band, and only when you are in it or near it', () => {
  const { sc, mavis } = setup();
  const kinds = { high: ['glint', 'vesper'], deck: ['vesper', 'glint'], deep: ['knockbell'], storm: ['keelhook', 'knockbell'] }; // (owner 2026-12-28: wider SPAWN.margin, so over Sagan Spire at 0.3 bar the Vesper Rays below are met too, and in the storm the Knockbells under it)
  for (const [k, want] of Object.entries(kinds)) {
    const [la, lo, bar] = where[k](mavis), pop = faunaPop(faunaRng(11)), { made } = fly(sc, mavis, pop, run(mavis, la, lo, bar, 0.15), 300);
    const got = new Set(made.map((q) => q.g.sp));
    assert.deepEqual([...got].sort(), [...want].sort(), `${k}: ${[...got]}`);
    for (const { g, t } of made) for (const dt of [0, 60, 240]) {
      const G = groupAt(mavis, g, t + dt), b = barAt(mavis, G.n, G.altKm);
      assert.ok(b >= SPECIES[g.sp].bar[0] && b <= SPECIES[g.sp].bar[1], `${g.id} at ${b.toFixed(2)} bar`);
    }
  }
});

test('each is made out of sight and off the contacts, and dropped only out of sight', () => {
  const { sc, mavis } = setup();
  for (const k of Object.keys(where)) for (const v of [0, 0.15]) {
    const [la, lo, bar] = where[k](mavis), { made, dropped } = fly(sc, mavis, faunaPop(faunaRng(3)), run(mavis, la, lo, bar, v), 400);
    assert.ok(made.length > 0, k);
    for (const { g, d } of made) assert.ok(d > reach(g) + 0.1 && d > SPAWN.listKm, `${g.id} made at ${d.toFixed(2)} km`);
    for (const { g, d } of dropped) assert.ok(d >= hiddenKm(g), `${g.id} dropped at ${d.toFixed(2)} km`);
    if (v) assert.ok(dropped.length > 0, `${k}: some left behind and dropped`);
  }
});

test('flying through a band you meet its life within a minute or two; hovering, it comes to you in time', () => {
  const { sc, mavis } = setup();
  const kinds = { deck: 'vesper', high: 'glint', deep: 'knockbell', storm: 'keelhook' };
  for (const [k, sp] of Object.entries(kinds)) {
    const firsts = [];
    for (let s = 1; s <= 9; s++) {
      const [la, lo, bar] = where[k](mavis), { made, seen } = fly(sc, mavis, faunaPop(faunaRng(s)), run(mavis, la, lo, bar, 0.15), 240);
      const t = Math.min(...made.filter((q) => q.g.sp === sp && seen.has(q.g.id)).map((q) => seen.get(q.g.id)));
      firsts.push(t);
    }
    firsts.sort((a, b) => a - b);
    assert.ok(firsts[4] <= 120, `${sp}: the median first sight at ${firsts[4]} s`);
  }
  // hovering in the deck, not moving at all: the pods cruise in out of the haze
  const [la, lo, bar] = where.deck(mavis), { seen, made } = fly(sc, mavis, faunaPop(faunaRng(4)), run(mavis, la, lo, bar, 0), 1800);
  const pods = made.filter((q) => q.g.sp === 'vesper' && seen.has(q.g.id));
  assert.ok(pods.length > 0, 'a pod drifted into sight');
  for (const q of pods) assert.ok(seen.get(q.g.id) > q.t, 'made out of sight, seen later');
});

test('the Knockbells less often than the Vesper Rays; the Keelhooks only in the storm', () => {
  const { sc, mavis } = setup(), count = (k, sp) => { const [la, lo, bar] = where[k](mavis); return fly(sc, mavis, faunaPop(faunaRng(8)), run(mavis, la, lo, bar, 0.15), 900).seen.size; };
  assert.ok(count('deep', 'knockbell') < count('deck', 'vesper'));
  const St = weatherOf(mavis).storm, out = run(mavis, St.latitude - St.width * 3, St.longitude, 4.5, 0.15);
  assert.ok(fly(sc, mavis, faunaPop(faunaRng(8)), out, 600).made.every((q) => q.g.sp !== 'keelhook'), 'none out of the storm, at their depth');
  assert.ok(fly(sc, mavis, faunaPop(faunaRng(8)), run(mavis, St.latitude, St.longitude, 4.5, 0.15), 600).made.some((q) => q.g.sp === 'keelhook'));
});

test('they move: the pods cruise, the Knockbells rise and sink, the Aero-glints and Keelhooks go with the wind', () => {
  const { sc, mavis } = setup();
  for (const k of Object.keys(where)) {
    const [la, lo, bar] = where[k](mavis), pop = faunaPop(faunaRng(2)), P = run(mavis, la, lo, bar)(0);
    faunaStep(pop, sc, mavis, P, 0, 0);
    for (const g of pop.groups) {
      const v = v3.len(v3.sub(mid(mavis, g, 61), mid(mavis, g, 1))) / 60 * 1000;
      assert.ok(v > 0.5 && v < 120, `${g.id} at ${v.toFixed(1)} m/s`);
      if (g.sp === 'knockbell') { const h = [0, 150, 300, 450, 600, 750, 900].map((t) => groupAt(mavis, g, t).altKm); assert.ok(Math.max(...h) - Math.min(...h) > 0.1, 'rising and sinking'); }
    }
  }
});

test('the one targeted, and one with Keelhooks on the hull, are never dropped', () => {
  const { sc, mavis } = setup(), [la, lo, bar] = where.storm(mavis), at = run(mavis, la, lo, bar, 0.15), pop = faunaPop(faunaRng(6));
  faunaStep(pop, sc, mavis, at(0), 0, 0);
  const [a, b] = pop.groups.filter((g) => g.sp === 'keelhook');
  assert.ok(a && b);
  const keep = [`${a.id}:2`, b.id]; // (a member on the hull; a group targeted)
  fly(sc, mavis, pop, (t) => at(t + 0.5), 600, keep); // (90 km on)
  for (const g of [a, b]) assert.ok(pop.groups.includes(g), g.id);
  assert.ok(v3.len(v3.sub(mid(mavis, a, 600), at(600))) > 50);
  faunaStep(pop, sc, mavis, at(601), 601, 0, []);
  assert.ok(!pop.groups.includes(a) && !pop.groups.includes(b), 'let go, they drop');
});

test('the fade: all of a creature near, none at its reach, ramping smoothly between (no step)', () => {
  for (const sp of ['glint', 'glintAdult', 'vesper', 'keelhook', 'knockbell']) {
    const R = SPECIES[sp].drawKm;
    assert.equal(faunaFade(sp, 0), 1);
    assert.equal(faunaFade(sp, R * 0.5), 1);
    assert.equal(faunaFade(sp, R), 0);
    let last = 1, steepest = 0;
    for (let d = 0; d <= R * 1.1; d += R / 400) { const a = faunaFade(sp, d); assert.ok(a <= last + 1e-12, 'never brighter farther'); steepest = Math.max(steepest, last - a); last = a; }
    assert.ok(steepest < 0.01, `${sp}: no step (${steepest})`);
  }
  // and what's drawn takes it: a pod coming in out of the haze is listed (for the fade) before it's anywhere near
  const { sc, mavis } = setup(), [la, lo, bar] = where.deck(mavis), at = run(mavis, la, lo, bar), pop = faunaPop(faunaRng(4));
  for (let t = 0; t < 1800; t += 0.5) {
    faunaStep(pop, sc, mavis, at(t), t, 0);
    const near = faunaNear(sc, mavis, at(t), t, 0, 0, pop).filter((r) => r.sp === 'vesper' && r.group.includes(':r'));
    if (near.length) { assert.ok(Math.min(...near.map((r) => v3.len(v3.sub(r.fixed, at(t))))) > SPECIES.vesper.drawKm * 0.9, 'first listed far out, unseen'); return; }
  }
  assert.fail('no pod came');
});

test('the pod under each aerostat: within 1.5 km of the point under it, at the band\'s top', () => {
  const { sc, mavis } = setup();
  for (const sp of aerostatsOf(sc)) {
    const pod = vesperPodsNear(sc, mavis, sp.P).find((q) => q.id === `vesper:${sp.id}`), up = v3.norm(sp.P);
    const off = v3.sub(v3.mul(pod.n, mavis.R), v3.mul(up, mavis.R)), b = barAt(mavis, pod.n, pod.altKm);
    assert.ok(v3.len(off) <= 1.5, `${sp.id}: ${v3.len(off).toFixed(2)} km off`);
    assert.ok(b >= SPECIES.vesper.bar[0] && b < 0.75, `${b.toFixed(2)} bar`);
    assert.ok(faunaGroupsNear(sc, mavis, sp.P, 0, 0, faunaPop()).some((g) => g.id === pod.id), 'still there, with the roaming ones');
  }
});

test('the same seed, the same groups; another seed, others', () => {
  const { sc, mavis } = setup(), [la, lo, bar] = where.deck(mavis), at = run(mavis, la, lo, bar, 0.15);
  const once = (s) => { const pop = faunaPop(faunaRng(s)); fly(sc, mavis, pop, at, 120); return pop.groups.map((g) => `${g.id}@${g.n.map((x) => x.toFixed(9))}:${g.altKm.toFixed(6)}`).join(' '); };
  assert.equal(once(21), once(21));
  assert.notEqual(once(21), once(22));
  assert.ok(Object.keys(ROAM).every((sp) => SPECIES[sp].bar));
});
