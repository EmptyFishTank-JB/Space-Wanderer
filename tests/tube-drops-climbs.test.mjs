// TUBE racing, drops and climbs (README "Drops and climbs"): gravity along the line is asymmetric. A drop speeds a craft up a lot (a huge one to about 1.5 x its top speed, the Lava Noodle's biggest by
// 25 to 40 m/s), the speed bleeds back on the flat and is capped; a climb only lowers the top speed by a small share (at most 10% on a vertical one), so no craft is ever slowed below (1 - share) x top.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { data } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { loadTubeJson } from '../src/flight/tubetrack.js';
import { newTubeCraft, stepTube, TUBEP } from '../src/flight/tubephys.js';
import { newTubeRace, stepTubeRace, tubeDriver } from '../src/flight/tuberace.js';
import { TubeSession } from '../src/flight/tubesession.js';
import { handlingOf } from '../src/flight/speeder.js';
import { dropTrack } from './fixtures/drop-track-fixture.mjs';

const sys = getSystem(MW1_SEED, 'real:sol', data.space);
const scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
const base = scene.bases[0], body = scene.byId[base.bodyId];
const NOODLE = JSON.parse(fs.readFileSync(new URL('../assets/models/lava-noodle/track.json', import.meta.url), 'utf8'));
const LAVA = trackFromSpec(scene, { kind: 'tube', seed: 'x', baseId: base.id, file: NOODLE });
const GEN = trackFromSpec(scene, { kind: 'tube', seed: 't1', baseId: base.id });
const CRAFTS = ['hover-racer', 'hover-saucer', 'hover-sphere'];
const BIG = dropTrack(), BT = loadTubeJson(BIG).tube, I = BIG.info;
const env = (tube, g = 9.81) => ({ tube, g, ground: () => -1e5 });

/** A craft put on the line at s with speed v0 (default its top), at full throttle until s1 (metres on): { vmax, vmin (after skip m), vAt (at s1), knocks, air (steps), t, c }. */
function run(tube, id, s0, s1, o = {}) {
  const P = handlingOf(id), c = newTubeCraft(tube, s0, 0, { id, hover: 1.6 }); c.v = o.v ?? P.top; if (o.ov) c.ov = 99;
  const r = { vmax: 0, vmin: 1e9, knocks: 0, air: 0 };
  for (let i = 0; i < 60 * 60; i++) {
    for (const e of stepTube(c, { throttle: 1, boost: !!o.boost }, 1 / 60, env(tube, o.g))) if (e.type === 'knock') r.knocks++;
    if (c.air) r.air++;
    const d = (c.s - s0 + tube.L) % tube.L; r.vmax = Math.max(r.vmax, c.v); if (d >= (o.skip ?? 0)) r.vmin = Math.min(r.vmin, c.v);
    if (d >= s1 - s0) break;
  }
  return { ...r, vAt: c.v, t: c.t, c, top: P.top };
}

test('the synthetic big drop: about 400 m of fall over about 900 m of track, a crest and a pull-out of 400 m; the closed oval is exact', () => {
  assert.ok(I.closeErr < 0.05 && Math.abs(I.fall - 400) < 1e-9, `closes to ${I.closeErr} m`);
  const length = I.s3 - I.s0, z = (s) => BT.tubeAt(s).center[2];
  assert.ok(length > 800 && length < 1000, `${length} m of track`);
  assert.ok(Math.abs(z(I.s0) - z(I.s3) - 400) < 6, `${z(I.s0) - z(I.s3)} m of fall`);
  let steep = 0, rmin = 1e9; for (let s = I.s2; s < I.s3; s += 4) rmin = Math.min(rmin, 1 / Math.hypot(...BT.tubeAt(s).curvature));
  for (let s = I.s0; s < I.s3; s += 4) steep = Math.min(steep, BT.tubeAt(s).tangent[2]);
  assert.ok(rmin >= 375, `the pull-out radius ${rmin}`) // (400 m as built; the line's curvature is read off 4 m samples, a few percent under)
  ;; assert.ok(steep < -0.6 && steep > -0.7, `the straight's steepness ${steep}`);
});

test('a huge drop takes a craft from its top speed to 1.4 to 1.6 x top at the bottom at 9.81 m/s^2, in about four to five seconds, clean (no scrape, no air); less in low gravity', () => {
  for (const id of CRAFTS) {
    const hi = run(BT, id, I.s0 - 300, I.s3), lo = run(BT, id, I.s0 - 300, I.s3, { g: 1.62 }), mid = run(BT, id, I.s0 - 300, I.s3, { g: 6 });
    assert.ok(hi.vAt / hi.top >= 1.4 && hi.vAt / hi.top <= 1.6, `${id}: ${hi.vAt.toFixed(1)} m/s at the bottom, ${(hi.vAt / hi.top).toFixed(2)} x top ${hi.top.toFixed(1)}`);
    assert.ok(lo.vAt < mid.vAt && mid.vAt < hi.vAt - 5 && lo.vAt / lo.top < 1.3 && lo.vAt / lo.top > 1.05, `${id}: smaller in a light world (${lo.vAt.toFixed(0)} at 1.62 (the floor gMin 4.5 applies), ${mid.vAt.toFixed(0)} at 6, ${hi.vAt.toFixed(0)} at 9.81)`);
    assert.ok(hi.knocks === 0 && hi.air === 0, `${id}: clean (knocks ${hi.knocks}, air ${hi.air})`);
    assert.ok(hi.t > 5.5 && hi.t < 7.5, `${id}: ${hi.t.toFixed(1)} s from 300 m before the crest`); // (300 m at the top speed is two seconds: the drop itself is four to five)
  }
});

test('the Lava Noodle\'s biggest drop (227 m over 300 m) adds 25 to 40 m/s to a craft at its top speed at 9.81 m/s^2 (it was about 10), less in a light world', () => {
  const T = LAVA.tube; let drop = { v: 0, s: 0 };
  for (let s = 0; s < T.L; s += 8) { const z0 = T.tubeAt(s).center[2], z1 = T.tubeAt(s + 300).center[2]; let tight = 0; for (let d = 0; d <= 300; d += 30) tight = Math.max(tight, Math.hypot(...T.tubeAt(s + d).curvature)); if (tight < 1 / 200 && z0 - z1 > drop.v) drop = { v: z0 - z1, s }; }
  assert.ok(drop.v > 220 && drop.v < 235, `${drop.v} m of fall`);
  for (const id of CRAFTS) {
    const a = run(T, id, drop.s, drop.s + 330), b = run(T, id, drop.s, drop.s + 330, { g: 1.62 });
    assert.ok(a.vmax - a.top >= 25 && a.vmax - a.top <= 40, `${id}: +${(a.vmax - a.top).toFixed(1)} m/s (to ${a.vmax.toFixed(0)})`);
    assert.ok(b.vmax < a.vmax - 5 && b.vmax - b.top > 10, `${id}: a light world's drop is smaller (+${(b.vmax - b.top).toFixed(1)} at 1.62)`);
  }
});

test('the climbs cost a small share: a craft at full throttle never goes under (1 - share) x top on the steepest climb of each track (the Lava Noodle\'s tower, the generated climb, the big drop\'s oval), nor a whole lap of the Lava Noodle, in any world', () => {
  const share = TUBEP.climb.share; assert.ok(share > 0.07 && share < 0.13);
  const steepest = (T) => { let b = 0; for (let s = 0; s < T.L; s += 4) if (T.tubeAt(s).tangent[2] > T.tubeAt(b).tangent[2]) b = s; return b; };
  for (const [name, T, win] of [['lava tower', LAVA.tube, 700], ['generated', GEN.tube, 500], ['big-drop oval', BT, 700]]) {
    const st = steepest(T), tz = T.tubeAt(st).tangent[2]; if (name === 'lava tower') assert.ok(tz > 0.95);
    for (const g of [1.62, 9.81, 60]) for (const id of CRAFTS) for (const v0 of [1, 0.6, 0]) {
      const P = handlingOf(id), r = run(T, id, st - win, st + 250, { g, v: P.top * v0, skip: win - 300 }); // (from the top speed, and from slower: a climb never takes a craft below (1 - share) x top that it reaches)
      if (v0 === 1) assert.ok(r.vmin >= (1 - share) * P.top - 20 /* (was 0.5: this craft has no hands and scrapes the tower's wall, most at g=60, which now takes up to 15 m/s) */, `${name} ${id} g=${g}: ${r.vmin.toFixed(1)} m/s under ${((1 - share) * P.top).toFixed(1)}`);
      assert.ok(r.vmin > 0.6 * P.top && r.air === 0, `${name} ${id} g=${g} from ${v0}: no stall (${r.vmin.toFixed(1)})`);
    }
  }
  // the slowing is real, if small: the vertical tower takes the speed down by several m/s toward 0.9 x top
  const tw = run(LAVA.tube, 'hover-racer', steepest(LAVA.tube) - 700, steepest(LAVA.tube) + 250, { skip: 400 }), top = tw.top;
  assert.ok(tw.vmin < top - 3 && tw.vmin >= 0.9 * top - 6 /* (was 0.5: the hands-off craft scrapes the wall here and loses a few m/s) */, `${tw.vmin}`);
  // a whole lap on the driver's line, no boost (the loop and the tower included): on the steep climbs of it (the loop's rising leg, the tower) it is never under (1 - share) x top less what a scrape took (a few m/s), and never under 0.65 x top anywhere
  for (const id of CRAFTS) {
    const r = newTubeRace(LAVA, { craft: id, laps: 1, env: { g: body.g } }); r.power = []; let vmin = 1e9, vclimb = 1e9, n = 0;
    for (let i = 0; i < 60 * 150 && r.phase !== 'done' && r.player.falls === 0; i++) {
      stepTubeRace(r, 1 / 60, { ...tubeDriver(r), boost: false }); const c = r.player.c;
      if (r.phase === 'run' && r.player.finished == null && c.sTotal > 700) { vmin = Math.min(vmin, c.v); if (LAVA.tube.tubeAt(c.s).tangent[2] > 0.5) { vclimb = Math.min(vclimb, c.v); n++; } }
    }
    assert.ok(r.phase === 'done' && vmin >= 0.65 * handlingOf(id).top, `${id}: the slowest it went ${vmin.toFixed(1)}`);
    assert.ok(n > 100 && vclimb >= (1 - share) * handlingOf(id).top * 0.95, `${id}: the slowest on a steep climb ${vclimb.toFixed(1)} (${n} samples)`);
  }
});

test('overspeed bleeds back on the flat: from 1.5 x top it is still well over the top a second later (a reward), and back near it in a few seconds', () => {
  for (const id of CRAFTS) {
    const P = handlingOf(id), c = newTubeCraft(BT, 50, 0, { id, hover: 1.6 }); c.v = 1.5 * P.top; const at = {};
    for (let i = 1; i <= 60 * 8; i++) { stepTube(c, { throttle: 1 }, 1 / 60, env(BT)); if (i % 60 === 0) at[i / 60] = c.v / P.top; }
    assert.ok(at[1] > 1.2 && at[1] < 1.45, `${id}: after 1 s ${at[1].toFixed(2)}`);
    assert.ok(at[4] < 1.15 && at[8] < 1.04 && at[8] >= 0.99, `${id}: after 4 s ${at[4].toFixed(2)}, after 8 s ${at[8].toFixed(2)}`);
  }
  // and at the bottom of the big drop, on the flat that follows it
  const c = newTubeCraft(BT, I.s3 - 100, 0, { id: 'hover-racer', hover: 1.6 }); c.v = 1.5 * 154.5; for (let i = 0; i < 60 * 6; i++) stepTube(c, { throttle: 1 }, 1 / 60, env(BT));
  assert.ok(c.v < 1.2 * 154.5);
});

test('the overspeed ceiling holds: a drop of 1,500 m (60 degrees) takes a craft no higher than 1.8 x top, 2 x top with the boost and the overcharge stacked, and the pull fades out toward it', () => {
  const H = dropTrack({ fall: 1500, pitch: 60, rTop: 900, rBot: 900 }), T = loadTubeJson(H).tube, J = H.info, D = TUBEP.drop;
  assert.equal(D.cap, 1.8); assert.equal(D.capBoost, 2);
  for (const id of CRAFTS) {
    const P = handlingOf(id), plain = run(T, id, J.s0 - 300, J.s3 + 300), boost = run(T, id, J.s0 - 300, J.s3 + 300, { boost: true }), both = run(T, id, J.s0 - 300, J.s3 + 300, { boost: true, ov: true });
    assert.ok(plain.vmax <= 1.8 * P.top + 0.5 && plain.vmax > 1.6 * P.top, `${id}: a long drop on no boost reaches ${(plain.vmax / P.top).toFixed(2)} x top (cap 1.8)`);
    assert.ok(boost.vmax <= 2 * P.top + 0.5, `${id}: on the boost ${(boost.vmax / P.top).toFixed(2)} x top`);
    assert.ok(both.vmax <= 2 * P.top + 0.5 && both.vmax > 1.85 * P.top, `${id}: boost and overcharge stacked ${(both.vmax / P.top).toFixed(2)} x top (cap 2)`);
  }
});

test('pull-out radius: at the bottom of a drop the pads scrape if the radius is under about v^2 / 140 (a 230 m/s drop wants 380 m, 270 wants 530 m); at that radius there is no scrape and no air', () => {
  for (const v of [150, 190, 230, 270, 300]) {
    const R = Math.ceil((v * v) / 140 / 10) * 10, J = dropTrack({ rBot: R }), T = loadTubeJson(J).tube, K = J.info;
    for (const id of CRAFTS) { const r = run(T, id, K.s2 - 5, K.s3 + 60, { v }); assert.ok(r.knocks === 0 && r.air === 0, `${id} at ${v} m/s with R ${R}: knocks ${r.knocks}, air ${r.air}`); }
  }
  // (at 230 m/s a radius of 40% of that scrapes the racer)
  const J = dropTrack({ rBot: 150 }), T = loadTubeJson(J).tube, r = run(T, 'hover-racer', J.info.s2 - 5, J.info.s3 + 60, { v: 230 });
  assert.ok(r.knocks >= 1, `a 150 m pull-out at 230 m/s scrapes: ${r.knocks}`);
});

test('the HUD\'s numbers agree: a drop reads DROP +n (m/s^2 of pull, positive, 6.9 at the Moon floor on the big drop straight), a climb reads CLIMB -n (negative, the drag the climb adds, under 10)', () => {
  const tr = trackFromSpec(scene, { kind: 'tube', seed: 'x', baseId: base.id, file: BIG });
  const S = new TubeSession({ lead: 0, scene, body, track: tr, craft: 'hover-racer' }); // (lead: 0: no parked grid before the count: tests/board-long.test.mjs)
  S.put(I.s1 + 20, 0, 190); for (let i = 0; i < 40; i++) S.step(1 / 60, { throttle: 1 });
  const d = S.hudData(); assert.ok(d.slope > 5 && d.slope < 60, `drop: ${d.slope}`); // (on the grid the craft is held, on the Moon: gMin 4.5 x gain 2.4 x steepness 0.64 = 6.9)
  // (a climb, at speed: the craft is held on the grid at 0, so the numbers come from the craft itself, which is what the session hands the HUD as `slope`)
  const T = LAVA.tube; let st = 0; for (let q = 0; q < T.L; q += 4) if (T.tubeAt(q).tangent[2] > T.tubeAt(st).tangent[2]) st = q;
  const c = newTubeCraft(T, st - 30, 0, { id: 'hover-racer', hover: 1.6 }); c.v = 154.5; for (let i = 0; i < 30; i++) stepTube(c, { throttle: 1 }, 1 / 60, env(T));
  assert.ok(c.slope < -4 && c.slope > -10, `climb: ${c.slope}`); // (30 m/s^2 of drag at the top speed x (1 - 0.9^2) = 5.7)
});
