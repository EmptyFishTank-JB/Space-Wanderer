// Terrain version 3's rivers and canyons (docs/terrain/stage5): the knobs (wet, dry, none), the level 0 network running downhill to the sea and summing its flow, the finer streams' beds never under
// what they run into, valleys cut where rivers run and wider for more flow, Valles Marineris at its true place and depth, a generated world's rifts, deltas and alluvial fans, the marks, the card's
// twin and the patch lists, determinism, and that versions 1 and 2 are as they were.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, advance, relief } from '../src/flight/world3d.js';
import { getSystem } from '../src/space/system.js';
import { mavisAt } from '../src/space/authored.js';
import { heightSmooth3, riversOf, riverFlags } from '../src/flight/terrain3.js';
import { dirAtBody } from '../src/flight/dry-regions.js';
import { nodeOf, riversAt, riverList, packRivers, channelOf, RIVK, MAX_RIV, RIV_TEXELS, BAND_LO } from '../src/flight/rivers.js';
import { riverKnobs } from '../src/flight/river-sites.js';
import { geologyOf } from '../src/flight/geology.js';
import { terrainParams, patchOffsets, edgeM, N } from '../src/flight/gpu-terrain.js';
import { terrainAtRef3 } from '../src/flight/gpu-terrain-ref.js';
import { patchRho } from '../src/flight/gpu-terrain-draw.js';
import { dirToFace, cellsNear } from '../src/flight/cubesphere.js';
import { setDefaultVersion } from '../src/flight/terrain-version.js';
import { RIV_LIB } from '../src/flight/gpu-terrain-river-glsl.js';

const sol = getSystem(MW1_SEED, 'real:sol', data.space), mavis = mavisAt(MW1_SEED, data.space).systemId;
function scene(sid, version = 3) {
  setDefaultVersion(version);
  const t = sid === 'real:sol' ? sol.startMt : 0, sc = systemScene(MW1_SEED, sid, data.space, t);
  setDefaultVersion(null);
  advance(sc, t);
  return sc;
}
const SC = scene('real:sol'), earth = SC.byId.earth, mars = SC.byId.mars, luna = SC.byId.luna, titan = SC.byId.titan;
const D = Math.PI / 180;
const hM = (body, n, sp = 2) => heightSmooth3(body, n, sp)[0] * 1000;
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; };
/** A level 0 node of a world's network by its index in the routing. */
function node0(rv, i) { const K = rv.net0.K, f = Math.floor(i / (K * K)), y = Math.floor((i - f * K * K) / K); return nodeOf(rv, 0, f, i - f * K * K - y * K, y); }
function net(body) { const rv = riversOf(body); nodeOf(rv, 0, 0, 0, 0); return rv; }
/** The land cells of level 0 that drain somewhere, biggest flow first. */
function byFlow(rv) { const T = rv.net0, out = []; for (let i = 0; i < T.N; i++) if (!T.wet[i] && T.down[i] >= 0) out.push(i); return out.sort((a, b) => T.A[b] - T.A[a]); }
const onRec = (R, t) => norm([0, 1, 2].map((k) => R.a[k] + (R.b[k] - R.a[k]) * t));

test('a world\'s kind of rivers: wet on Earth and Titan, dry channels on Mars, none on the airless Moon or the hand-made worlds; the knob turns them off', () => {
  assert.equal(riverKnobs(earth, geologyOf(earth)).kind, 'wet');
  assert.equal(riverKnobs(titan, geologyOf(titan)).kind, 'wet');
  assert.equal(riverKnobs(mars, geologyOf(mars)).kind, 'dry');
  assert.equal(riversOf(luna), null, 'the Moon: none');
  const M = scene(mavis), kel = M.bodies.find((b) => b.b && b.b.authored === 'kelvaris'), nyx = M.bodies.find((b) => b.b && b.b.authored === 'nyxar');
  for (const b of [kel, nyx].filter(Boolean)) assert.equal(riversOf(b), null, `${b.b.authored}: none by default`);
  const off = scene('real:sol').byId.earth;
  off.b = { ...off.b, landforms: { ...(off.b.landforms || {}), rivers: 0, canyons: 0 } };
  assert.equal(riversOf(off), null, 'rivers: 0, canyons: 0 turns them off');
});

test('level 0 runs downhill to the sea: every bed at or over the one it runs into, the flow summed downstream, every land cell reaching the sea', () => {
  const rv = net(earth), T = rv.net0;
  let land = 0, up = 0, toSea = 0;
  for (let i = 0; i < T.N; i++) {
    if (T.wet[i]) continue;
    land++;
    const q = T.down[i];
    assert.ok(q >= 0, 'a land cell of a world with seas drains somewhere');
    if (T.bed[i] < T.bed[q] - 1e-6) up++;
    assert.ok(T.A[q] >= T.A[i] || T.wet[q], 'the flow grows downstream');
    let j = i, steps = 0;
    while (T.down[j] >= 0 && !T.wet[j] && steps < T.N) { j = T.down[j]; steps++; }
    if (T.wet[j]) toSea++;
  }
  assert.equal(up, 0, 'no bed runs uphill');
  assert.equal(toSea, land, 'every land cell reaches the sea');
  const big = T.A[byFlow(rv)[0]];
  assert.ok(big > 1e6 && big < 3e7, `the biggest basin ${big.toFixed(0)} km² (the Amazon's 7 million)`);
});

test('finer streams run into coarser rivers or down their own level, their beds never under what they run into', () => {
  const rv = net(earth), idx = byFlow(rv).filter((_, j) => j % 97 === 0).slice(0, 8);
  let seen = 0, junctions = 0, held = 0;
  for (const i of idx) for (let k = 1; k < rv.levels.length; k++) {
    cellsNear(rv.net0.dirs[i], rv.Rm, rv.levels[k].K, 2 * rv.levels[k].cell, (f, x, y) => {
      const Nd = nodeOf(rv, k, f, x, y);
      if (!Nd.tgt) return;
      seen++;
      if (Nd.tgt.junction) junctions++;
      assert.ok(Nd.bed >= Nd.tgt.z - 1e-6, `level ${k}: bed ${Nd.bed.toFixed(1)} under its target's ${Nd.tgt.z.toFixed(1)}`);
      if (Nd.bed > Nd.h) held++; // (a bed held up by what it runs into, over a hollow: the sample then cuts the channel into the ground itself, rivers.js applyRivers)
    });
  }
  assert.ok(seen > 100 && junctions > seen * 0.2, `${seen} streams, ${junctions} joining a coarser river`);
  assert.ok(held < 0.1 * seen, `${held} of ${seen} beds over their ground`);
});

test('rivers cut valleys, deeper and wider for more flow; water lies in the channel', () => {
  const rv = net(earth), idx = byFlow(rv);
  const cuts = [];
  for (const i of [idx[0], idx[10], idx[60], idx[400], idx[2000]]) {
    const Nd = node0(rv, i), R = Nd.recs.find((q) => q.kind === RIVK.seg);
    if (!R) continue;
    let best = { cut: 0, wet: 0 };
    for (const t of [0.2, 0.35, 0.5, 0.65]) { const F = riverFlags(earth, onRec(R, t), 4); if (F.cutM > best.cut) best = { cut: F.cutM, wet: F.wet }; }
    cuts.push({ A: Nd.A, cw: R.cw, cut: best.cut, wet: best.wet });
  }
  assert.ok(cuts.length >= 4);
  assert.ok(cuts.every((c) => c.cut > 1), `every big river cuts its ground: ${cuts.map((c) => c.cut.toFixed(1))} m`);
  for (let i = 1; i < cuts.length; i++) assert.ok(cuts[i].cw <= cuts[i - 1].cw, 'a channel narrows with its flow');
  assert.ok(cuts[0].cw > 1000 && cuts[0].cw < 6000, `the biggest river ${(2 * cuts[0].cw / 1000).toFixed(1)} km wide`);
  const [w1, d1] = channelOf(100), [w2, d2] = channelOf(1e6);
  assert.ok(w2 > 50 * w1 && d2 > 10 * d1, 'width and depth grow with the area drained');
  assert.ok(cuts.some((c) => c.wet > 0.5), 'water in a channel');
});

test('Valles Marineris at its true place: kilometers deep under its rims, Coprates and Melas the deepest; the outflow channels shallow', () => {
  const rv = riversOf(mars);
  assert.ok(rv && rv.canyons.length > 20, 'Mars has its own canyons');
  const depth = (la, lo, across = 2.2) => {
    const n = dirAtBody(mars, la * D, lo * D), floor = hM(mars, n, 200);
    const rim = Math.max(hM(mars, dirAtBody(mars, (la + across) * D, lo * D), 200), hM(mars, dirAtBody(mars, (la - across) * D, lo * D), 200));
    return rim - floor;
  };
  const cop = depth(-13.4, 297), mel = depth(-10.4, 287.5, 3), kas = depth(17, 285, 3.4);
  assert.ok(cop > 4000, `Coprates Chasma ${(cop / 1000).toFixed(1)} km deep`);
  assert.ok(mel > 4000, `Melas Chasma ${(mel / 1000).toFixed(1)} km deep`);
  assert.ok(kas > 500 && kas < cop, `Kasei Valles ${(kas / 1000).toFixed(1)} km deep, shallower`);
  const F = riverFlags(mars, dirAtBody(mars, -13.4 * D, 297 * D), 200);
  assert.ok(F.cutM > 3000 && F.wet === 0, 'cut by its own record, dry');
  assert.ok(riverFlags(mars, dirAtBody(mars, 30 * D, 120 * D), 200).list.every((R) => !R.name || !/Chasma/.test(R.name)), 'nothing of it far away');
});

test('a generated dry world grows rifts out from its volcanic rise, and dry channels', () => {
  const p = scene('mw1:0.0.0.11').byId.p5m2, rv = riversOf(p);
  assert.ok(rv && rv.kind === 'dry');
  const rifts = rv.canyons.filter((R) => /^rift/.test(R.name));
  assert.ok(rifts.length >= 5, `${rifts.length} rift pieces`);
  const R = rifts[1], n = onRec(R, 0.5), e = [0, 1, 2].map((k) => R.b[k] - R.a[k]), sd = norm([n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]]);
  const out = norm([0, 1, 2].map((k) => n[k] * rv.Rm + sd[k] * (R.reach + 5000)));
  assert.ok(R.hmax > 1500 && R.ws >= 0.6, 'deep, steep walls');
  assert.ok(hM(p, out, 100) - hM(p, n, 100) > 1000, `a rift's floor kilometers under the ground beside it (${((hM(p, out, 100) - hM(p, n, 100)) / 1000).toFixed(1)} km)`);
  nodeOf(rv, 0, 0, 0, 0);
  const ch = node0(rv, byFlow(rv)[0]).recs.find((q) => q.kind === RIVK.seg);
  assert.ok(ch && ch.wet < 0, 'its channels are dry beds');
});

test('deltas where big rivers meet the sea; alluvial fans where steep streams leave their mountains', () => {
  const rv = net(earth), idx = byFlow(rv);
  const deltas = idx.slice(0, 600).map((i) => node0(rv, i).recs.find((q) => q.kind === RIVK.fan && !q.build)).filter(Boolean);
  assert.ok(deltas.length >= 3, `${deltas.length} deltas`);
  const Dl = deltas[0], n = norm([0, 1, 2].map((k) => Dl.a[k] + Dl.b[k] * Dl.R * 0.5)), h = hM(earth, n, 20);
  assert.ok(h < Dl.za + 60, `a delta lies low: ${h.toFixed(0)} m`);
  const tam = scene(mavis).byId.pw, rt = net(tam), it = byFlow(rt);
  let fan = null;
  for (const i of it.slice(0, 300)) { cellsNear(rt.net0.dirs[i], rt.Rm, rt.levels[2].K, 40000, (f, x, y) => { if (!fan) fan = nodeOf(rt, 2, f, x, y).recs.find((q) => q.kind === RIVK.fan && q.build) || null; }); if (fan) break; }
  assert.ok(fan, 'an alluvial fan on Tamsin');
  const top = norm(fan.a.map((v, k) => v + fan.b[k] * fan.R * 0.2)), keep = tam._riv;
  const after = hM(tam, top, 20);
  tam._riv = null; tam._v3 = null;
  const before = hM(tam, top, 20);
  tam._riv = keep; tam._v3 = null;
  assert.ok(after >= before - 30, `the fan builds over its ground (${before.toFixed(0)} -> ${after.toFixed(0)} m)`);
});

test('the card\'s JS twin agrees with heightSmooth3 on rivers, canyons and fans, at fine and coarse spacings', () => {
  const sets = [[earth, net(earth)], [mars, riversOf(mars)]];
  for (const [body, rv] of sets) {
    const P = terrainParams(body), dirs = [];
    if (rv.levels.length) for (const i of byFlow(rv).slice(0, 40).filter((_, j) => j % 8 === 0)) for (const R of node0(rv, i).recs) dirs.push(R.kind === RIVK.fan ? norm(R.a.map((v, k) => v + R.b[k] * R.R * 0.3)) : onRec(R, 0.37));
    for (const R of rv.canyons.slice(0, 8)) dirs.push(onRec(R, 0.5));
    let worst = 0;
    for (const d of dirs) for (const sM of [1.5, 30, 500, 4000]) {
      const a = heightSmooth3(body, d, sM), b = terrainAtRef3(P, d, sM);
      worst = Math.max(worst, Math.abs(a[0] - b.hKm), Math.abs(a[1] - b.parKm));
    }
    assert.ok(worst < 1e-9, `${body.b.id}: twin off by ${worst} km`);
  }
});

test('a patch\'s list holds every record its samples see, in their order, within the card\'s table', () => {
  const rv = net(earth), Rm = rv.Rm, i = byFlow(rv)[5], { f, u, v } = dirToFace(rv.net0.dirs[i]);
  for (const L of [17, 13, 9, 6]) {
    const n = 2 ** L, ix = Math.floor(((u + 1) / 2) * n), iy = Math.floor(((v + 1) / 2) * n), off = patchOffsets(Rm, f, L, ix, iy), sM = edgeM(Rm, L) / N;
    const list = riverList(rv, off.c, patchRho(off), sM, []);
    assert.ok(list.length <= MAX_RIV);
    assert.equal(new Set(list.map((R) => R.id)).size, list.length, 'no river twice in a list');
    const pos = new Map(list.map((R, k) => [R, k]));
    for (let s = 0; s < off.data.length; s += 4 * 37) {
      const p = [off.c[0] + off.data[s], off.c[1] + off.data[s + 1], off.c[2] + off.data[s + 2]], at = riversAt(rv, norm(p), sM, []);
      let last = -1;
      for (const R of at) { assert.ok(pos.has(R), `level ${L}: a record a sample sees is in its patch's list`); assert.ok(pos.get(R) > last, 'in the same order'); last = pos.get(R); }
    }
    const buf = new Float32Array(MAX_RIV * RIV_TEXELS * 4);
    assert.equal(packRivers(list, off.c, buf, 0), list.length);
    if (list.length) assert.equal(buf[3], list[0].kind);
  }
  assert.ok(RIV_LIB.includes('rivApply') && RIV_LIB.includes(`${BAND_LO}.0 * s`), 'the GLSL twin carries the same band');
});

test('the same world twice: the same network, the same heights', () => {
  const a = scene('real:sol').byId.earth, b = scene('real:sol').byId.earth, ra = net(a), rb = net(b);
  const ia = byFlow(ra).slice(0, 30), ib = byFlow(rb).slice(0, 30);
  assert.deepEqual(ia, ib);
  const n = ra.net0.dirs[ia[3]];
  assert.equal(hM(a, n, 3), hM(b, n, 3));
  assert.deepEqual(riversAt(ra, n, 3).map((R) => R.id), riversAt(rb, n, 3).map((R) => R.id));
});

test('versions 1 and 2 keep their ground: no rivers there', () => {
  const one = scene('real:sol', 1).byId.earth, two = scene('real:sol', 2).byId.earth, n = dirAtBody(one, -3 * D, 300 * D);
  relief(one, n); relief(two, n);
  assert.equal(one._riv, undefined, 'version 1 never asks for them');
  assert.equal(two._riv, undefined, 'version 2 never asks for them');
});
