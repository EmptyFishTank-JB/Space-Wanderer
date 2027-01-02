// The gravity drive's engage and drop, seen from outside (src/flight/gc-fx.js; render.js plumes() gcNozzles, gpu-models.js texel 12, gpu-models-glsl.js vGc, flightsound.js gcNow):
// the charge spools the engines and builds the field, the engage flashes and cuts them (plumes out in under 0.6 s, nozzles cooling white-blue to red over a few seconds, the field flaring
// then steady), the drop ripples the field away and relights the engines in stutters; NPC traffic the same; the processor's picture untouched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GcFx, GCS, GC_FX, lookAt, heatColor, heatGlow, relightAt, gcsOfMode, gcsOfTraffic, gcBurn, gcThrust } from '../src/flight/gc-fx.js';
import { boostOf } from '../src/flight/engine-trail.js';
import { IT, packInstance, instAt } from '../src/flight/gpu-models.js';
import { MODELS_VS, MODELS_FS } from '../src/flight/gpu-models-glsl.js';

/** The pilot's ship through a charge (4 s), cruise from t = 4, a drop at t = 20, sampled at fps. Returns the looks by time. */
function run(fps = 60, tDrop = 20, dark = false) {
  const fx = new GcFx(), out = [];
  for (let i = 0; i <= (tDrop + 3) * fps; i++) {
    const t = i / fps, m = { id: 'ship', gcs: t < 1 ? GCS.off : t < 5 ? (t - 1) / 4 : t < tDrop ? GCS.on : dark ? GCS.dark : GCS.off, gcLen: 138 };
    fx.dress([m], t, 2);
    out.push({ t, g: m.gc || null });
  }
  return out;
}
const at = (r, t) => r.reduce((b, x) => (Math.abs(x.t - t) < Math.abs(b.t - t) ? x : b));

test('the charge spools the engines up: the plume lengthens, the trail takes the glow, the field builds, the nozzles go white-hot', () => {
  const r = run();
  assert.equal(at(r, 0.5).g, null, 'in normal space before the charge: no look (the craft as ever)');
  const a = at(r, 1.2).g, b = at(r, 3).g, c = at(r, 4.95).g;
  assert.ok(a.plume < b.plume && b.plume < c.plume && c.plume > 1.1, 'the plume grows to past full');
  assert.ok(a.boost < 0.05 && c.boost > 0.95, 'the trail takes the boost\'s glow late in the charge');
  assert.ok(a.field < b.field && b.field < c.field && c.field <= GC_FX.field.charge1 + 1e-9, 'the field shell builds');
  assert.ok(c.thrust > 0.95 && gcBurn(c, 0) === c.plume, 'nozzles hot; the plumes drawn at the spool whatever the burn');
});

test('the engage: a flash, the plumes out within 0.6 s, the nozzles cooling over seconds, the field flaring then steady', () => {
  const r = run(), tE = 5;
  const f0 = at(r, tE).g, f1 = at(r, tE + 0.2).g, out = at(r, tE + 0.6).g;
  assert.ok(f0.flash > 0.95 && f1.flash < f0.flash && at(r, tE + 0.6).g.flash === 0, 'a bright flash, gone in half a second');
  assert.ok(gcBurn(f1, 1) > 0.03 && gcBurn(out, 1) === 0, 'the plumes gutter out: nothing by 0.6 s, whatever the craft\'s own burn (the engines cut)');
  assert.ok(f0.field > 1 && out.field < f0.field && at(r, tE + 3).g.field === GC_FX.field.steady + GC_FX.field.flare * Math.exp(-3 / GC_FX.field.flareTau), 'the field flares and settles');
  assert.ok(Math.abs(at(r, tE + 10).g.field - GC_FX.field.steady) < 1e-3, 'a faint steady shimmer in cruise');
  const h = [0.5, 1.5, 3, 5, 8].map((d) => at(r, tE + d).g.heat);
  for (let i = 1; i < h.length; i++) assert.ok(h[i] <= h[i - 1], 'the nozzles only cool');
  assert.ok(h[0] > 0.9 && h[2] < 0.35 && h[4] === 0, 'white-hot at the cut, red in a few seconds, dark by eight');
  assert.equal(gcThrust(at(r, tE + 2).g, 1), 0, 'the model\'s nozzle glow off in cruise (the heat takes over)');
  assert.equal(boostOf({ gc: f1, boost: false }, 0.5), Math.min(1, f1.boost), 'the last burst lays the trail\'s glow; then the trail is not fed and is left behind');
});

test('the nozzle color cools white-blue, white, orange, red; its glow dims faster than it reddens', () => {
  const hot = heatColor(1), mid = heatColor(0.5), cold = heatColor(0.1);
  assert.ok(hot[2] >= hot[0], 'white-blue at full heat');
  assert.ok(mid[0] > mid[1] && mid[1] > mid[2], 'orange at half');
  assert.ok(cold[0] > 3 * cold[1] && cold[0] < 200, 'a dull red near the end');
  assert.ok(heatGlow(0.5) < 0.5 && heatGlow(1) === 1 && heatGlow(0) === 0);
});

test('the drop: a ripple down the hull, the field gone, then the engines relight in stutters and hold', () => {
  const r = run(60, 20), tD = 20;
  const rp = [0.1, 0.4, 0.7].map((d) => at(r, tD + d).g.ripple);
  assert.ok(rp[0] > 0 && rp[0] < rp[1] && rp[1] < rp[2] && rp[2] <= 1, 'the band runs nose to tail');
  assert.ok(at(r, tD + 0.05).g.field > at(r, tD + 0.7).g.field, 'the field collapses');
  // the relight: out, a catch, out, a catch... then steady
  const seq = [];
  for (let d = 0; d < 1; d += 1 / 60) { const g = at(r, tD + d).g; seq.push(g ? gcBurn(g, 0.3) > 0.03 : true); }
  let flips = 0; for (let i = 1; i < seq.length; i++) if (seq[i] !== seq[i - 1]) flips++;
  assert.equal(seq[0], false, 'the engines out at the drop');
  assert.ok(flips >= 5, `it stutters (${flips} changes) before it holds`);
  assert.equal(seq[seq.length - 1], true, 'then a steady burn');
  assert.equal(at(r, tD + 2.5).g, null, 'and the look is done: the craft as ever');
  const rl = relightAt(0.13, 0);
  assert.ok(rl.on && rl.min > 0 && rl.flash > 0, 'each catch flashes at the nozzles');
});

test('into the glide: the field collapses but the engines stay off', () => {
  const r = run(60, 20, true);
  for (const d of [0.15, 0.4, 1, 2]) assert.equal(gcBurn(at(r, 20 + d).g, 1), 0, `no relight at +${d} s`);
  assert.ok(at(r, 20.2).g.ripple > 0);
});

test('into cruise any other way (out of hyperspace, a first sight): no flash; a cancelled charge dies away; the clock going back starts afresh', () => {
  const fx = new GcFx();
  const m = { id: 'x', gcs: GCS.on };
  fx.dress([m], 100, 2);
  assert.equal(m.gc.flash, 0); assert.equal(m.gc.heat, 0); assert.equal(m.gc.field, GC_FX.field.steady);
  const fx2 = new GcFx(), looks = [];
  for (let t = 0; t < 4; t += 0.05) { const n = { id: 'y', gcs: t < 2 ? t / 4 : GCS.off }; fx2.dress([n], t, 2); looks.push([t, n.gc]); }
  const after = looks.filter(([t]) => t > 2.05 && t < 3).map(([, g]) => g.plume);
  for (let i = 1; i < after.length; i++) assert.ok(after[i] < after[i - 1], 'the spooled plume dies away');
  assert.equal(looks[looks.length - 1][1], undefined, 'then nothing: the craft as ever');
  fx2.dress([{ id: 'y', gcs: 0.5 }], 1, 2);
  assert.equal(fx2.recs.get('y').tE, -1e9, 'a load (the clock back): a fresh record');
  const gone = { id: 'z', gcs: null }; fx2.dress([gone], 2, 2);
  assert.equal(gone.gc, undefined, 'no drive state (hyperspace, docked): nothing');
});

test('the preset\'s tier: LOW keeps the engines\' part, not the field shell', () => {
  const fx = new GcFx(), m = { id: 's', gcs: 0.9 };
  fx.dress([m], 0, 0);
  assert.ok(m.gc.plume > 0 && m.gc.field === 0 && m.gc.ripple === 0);
});

test('the drive states: the pilot\'s modes and the traffic\'s phases', () => {
  assert.equal(gcsOfMode('charging', 0.25), 0.25); assert.equal(gcsOfMode('gravity'), GCS.on); assert.equal(gcsOfMode('normal'), GCS.off);
  assert.equal(gcsOfMode('glide'), GCS.dark); assert.equal(gcsOfMode('hyper'), null);
  assert.equal(gcsOfTraffic({ phase: 'charging', charge: 0.6 }), 0.6); assert.equal(gcsOfTraffic({ phase: 'away' }), GCS.on);
  assert.equal(gcsOfTraffic({ phase: 'in' }), GCS.on); assert.equal(gcsOfTraffic({ phase: 'approach' }), GCS.off);
  // a station ship: charging at its drop point, then away, engaging with the flash and the cut
  const fx = new GcFx(), n = { id: 'npc:1', cls: { len: 60 } };
  for (const [t, ph, ch] of [[0, 'charging', 0.2], [1, 'charging', 0.99], [1.02, 'away']]) { Object.assign(n, { gcs: gcsOfTraffic({ phase: ph, charge: ch }) }); delete n.gc; fx.dress([n], t, 2); }
  assert.ok(n.gc.flash > 0.8 && n.gc.len === 60, 'its flash, and its own length for the ripple');
  assert.ok(gcThrust(n.gc, 1) > 0.9, 'its nozzles hot at the flash');
  delete n.gc; fx.dress([n], 3, 2);
  assert.equal(gcThrust(n.gc, 1), 0, 'and cut in cruise, though its away phase says thrust 1');
});

test('the card: the instance carries the look in its thirteenth texel; the shader adds it, on the hull\'s edges and at the nozzles', () => {
  assert.equal(IT, 13);
  const I = { q: [0, 0, 0], sc: 1, rows: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], mode: 0, L: [0, 0, 1], U: [0, 0, 1], sun: 1, top: 0, amb: 0.1, env: 1, thrust: 0, charge: 0, dm: 1, fineAt: 1, gear: 1, dark: 0, pad: -1, lights: 1, excl: 0, inside: 0, front: 0, tint: [0, 0, 0], gcF: 0.4, gcR: 0.3, gcH: 0.7, gcL: 138 };
  const out = new Float32Array(IT * 4 * 2);
  packInstance(I, out, instAt(1));
  const o = instAt(1) + 12 * 4;
  assert.deepEqual([...out.slice(o, o + 4)].map((x) => Math.round(x * 100) / 100), [0.4, 0.3, 0.7, 138]);
  const plain = new Float32Array(IT * 4); packInstance({ ...I, gcF: undefined, gcR: undefined, gcH: undefined, gcL: undefined }, plain, 0);
  assert.deepEqual([...plain.slice(48, 52)], [0, 0, 0, 0], 'a model with no look packs zeros (the shader skips it)');
  assert.match(MODELS_VS, /vec4 i12 = I\(inst, 12\)/); assert.match(MODELS_VS, /vGc = gcA/); assert.match(MODELS_VS, /vec3 gcHeat\(float h\)/);
  assert.match(MODELS_FS, /c \+= vGc \* uEm\.x/);
  // the shader's heat ramp is heatColor's (the same knots)
  for (const k of ['110.0, 18.0, 6.0', '255.0, 120.0, 35.0', '200.0, 220.0, 255.0']) assert.ok(MODELS_VS.includes(k), k);
});
