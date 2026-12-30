// The submersible racer under the water (src/flight/subdive.js, divesession.js, divehud.js, divedev.js, the speeder side's wiring in src/ui/pilot-race.js and controls.js):
// buoyancy by displaced volume (it floats at its draft, hangs neutral with the trim pump, sinks flooded), the water's quadratic drag (terminal speeds along and up and down, far over the
// air's), the hull's pressure rating (the warnings, its wear past the rating, crushed at the crush depth), surfacing, the breach and the splash, the seabed (kept out of it, a knock), the
// waves' push near the surface fading with depth, and the dive HUD's numbers on Damian 1020 (pressure, heading, the sonar, the mark) and its layout.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, advance } from '../src/flight/world3d.js';
import { SUB, newSub, subStep, floatZ, neutralBallast, terminalSpeed, pressureAt, warnOf, massOf, volumeAt, RHO_W, RHO_A, P_ATM } from '../src/flight/subdive.js';
import { DiveSession, MARKS } from '../src/flight/divesession.js';
import { diveSite, DAMIAN_SYSTEM, SITE_DIST } from '../src/flight/divedev.js';
import { diveLayout, drawDiveHud } from '../src/flight/divehud.js';
import { styleOf, drawHudAny } from '../src/flight/hudstyles/index.js';
import { ACTIONS, AXES, KEY_ACTIONS, KEY_DEFAULTS } from '../src/ui/controls.js';

const flat = (o = {}) => ({ g: 9.81, sea: () => ({ h: 0, gx: 0, gy: 0 }), seaMax: 0.5, floor: () => -5000, ...o });
/** Runs a sub for secs at a step dt on an input (taps only on the first step), returning the events (each with its time). */
function run(s, secs, inp = {}, env = flat(), dt = 0.05) {
  const ev = [];
  let first = true;
  for (let t = 0; t < secs - 1e-9; t += dt) {
    const i = first ? inp : { ...inp, ballastUp: false, ballastDown: false };
    first = false;
    for (const e of subStep(s, dt, i, env)) ev.push({ ...e, t: s.t });
  }
  return ev;
}
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b} (within ${tol})`);

test('buoyancy: blown, it floats at the draft its weight displaces, still, and no dive or surfacing is called', () => {
  const s = newSub(0, 0, 0, { z: 0.6 }); // (dropped in a little high)
  const ev = run(s, 40);
  const wetWant = SUB.dry / (RHO_W * SUB.vol);
  near(s.wet, wetWant, 0.01, 'the share under the water is its weight over the water its volume would weigh');
  near(s.z, floatZ(SUB), 0.03, 'its middle at the floating height');
  near(s.vz, 0, 0.01, 'and still');
  assert.ok(1 - wetWant > 0.2, `over a fifth of its volume out of the water: lift to spare (${(1 - wetWant).toFixed(2)})`);
  assert.ok(!ev.some((e) => e.type === 'dive' || e.type === 'surfaced'), 'bobbing afloat is not diving');
});

test('ballast: NEUTRAL hangs it where it is (the trim pump on the hull\'s squeeze), DIVE sinks it, SURFACE brings it up', () => {
  // neutral at 120 m: the pump finds the ballast whose weight is the lift there
  const s = newSub(0, 0, 0, { z: -120, mode: 'neutral', ballast: neutralBallast(SUB, 120) });
  run(s, 60);
  near(s.vz, 0, 0.05, 'neutral: it hangs');
  near(s.depth, 120, 2.5, 'where it was');
  near(s.ballast, neutralBallast(SUB, s.depth), 0.01, 'the pump\'s ballast');
  assert.ok(neutralBallast(SUB, 300) < neutralBallast(SUB, 0), 'deeper the hull squeezes and loses lift: the pump holds less water');
  near(massOf({ spec: SUB, ballast: neutralBallast(SUB, 120) }), RHO_W * volumeAt(SUB, 120), 1, 'neutral: the weight is the lift');
  // dive: flooded it sinks; surface: blown it rises and floats again
  const d = newSub(0, 0, 0, { z: -10, mode: 'dive', ballast: 1 });
  run(d, 30);
  assert.ok(d.vz < -0.4 && d.depth > 20, `flooded it sinks (${d.vz.toFixed(2)} m/s at ${d.depth.toFixed(0)} m)`);
  const ev = run(d, 5, { ballastDown: true });
  assert.deepEqual(ev.filter((e) => e.type === 'ballast').map((e) => e.mode), ['neutral'], 'a tap lighter: neutral');
  run(d, 1, { ballastDown: true });
  assert.equal(d.mode, 'surface');
  run(d, 200);
  assert.ok(!d.under && d.depth < 1, `blown, it comes up and floats (${d.depth.toFixed(1)} m)`);
  // the emergency blow empties the tanks fast
  const e = newSub(0, 0, 0, { z: -50, mode: 'dive', ballast: 1 });
  const ee = run(e, 1.0, { emergency: true });
  assert.ok(ee.some((x) => x.type === 'ballast' && x.emergency) && e.ballast < 0.05, `emergency blow: the tanks empty in a second (${e.ballast.toFixed(2)})`);
});

test('drag: quadratic and heavy in water: the jets\' top speed, the boost\'s, the slow sink, and the air\'s drag a tiny share of it', () => {
  const s = newSub(0, 0, 0, { z: -60, mode: 'neutral', ballast: neutralBallast(SUB, 60) });
  run(s, 90, { throttle: 1 });
  const top = terminalSpeed(SUB, 0, SUB.thrust);
  near(s.speed, top, top * 0.03, 'full throttle: the terminal speed along it');
  assert.ok(top > 10 && top < 14, `a low top speed (${top.toFixed(1)} m/s, ${(top * 1.94).toFixed(0)} knots)`);
  run(s, 3, { throttle: 1, boost: true });
  assert.ok(s.speed > top * 1.2 && s.boost < 0.05, `the jet burst: faster (${s.speed.toFixed(1)} m/s) and its meter spent`);
  // quadratic: twice the force, sqrt 2 the speed
  near(terminalSpeed(SUB, 0, 2 * SUB.thrust) / top, Math.SQRT2, 1e-9, 'quadratic drag');
  // the sink, flooded: its net weight against the broad drag up and down
  const d = newSub(0, 0, 0, { z: -20, mode: 'dive', ballast: 1 });
  run(d, 60);
  const net = (massOf(d) - RHO_W * volumeAt(SUB, d.depth)) * 9.81;
  near(-d.vz, terminalSpeed(SUB, 2, net), 0.04, 'the sinking speed is its terminal speed up and down');
  assert.ok(-d.vz < 1, `and slow (${(-d.vz).toFixed(2)} m/s)`);
  assert.ok(RHO_W / RHO_A > 800, 'water drags 850 times the air');
});

test('pressure: a bar each 10 m, CAUTION at 80% of the rating, HULL STRESS past it (the hull wears), crushed at the crush depth', () => {
  near(pressureAt(0), P_ATM, 1e-9, 'the air\'s at the surface');
  near(pressureAt(100) - pressureAt(0), (RHO_W * 9.81 * 100) / 1e5, 1e-9, 'rho g h');
  assert.deepEqual([0, 199, 200, 249, 250, 314, 315, 349].map((d) => warnOf(SUB, d)), [0, 0, 1, 1, 2, 2, 3, 3]);
  // straight down, heavy, nose down with the jets: the warnings in order, the hull worn past the rating, crushed
  const s = newSub(0, 0, 0, { z: -150, mode: 'dive', ballast: 1 });
  s.pitch = -1;
  const ev = run(s, 120, { throttle: 1, pitch: -1 });
  const warns = ev.filter((e) => e.type === 'warn').map((e) => e.level);
  assert.deepEqual(warns, [1, 2, 3], 'CAUTION, HULL STRESS, CRUSH DEPTH');
  const w1 = ev.find((e) => e.type === 'warn' && e.level === 1), w2 = ev.find((e) => e.type === 'warn' && e.level === 2), cr = ev.find((e) => e.type === 'crushed');
  near(w1.depth, SUB.RATED * 0.8, 3, 'CAUTION at 80%'); near(w2.depth, SUB.RATED, 3, 'stress at the rating');
  assert.ok(cr && Math.abs(cr.depth - SUB.CRUSH) < 4 && s.hull === 0 && s.crushed, `crushed at ${cr && cr.depth.toFixed(0)} m`);
  // past the rating it wears; above it it doesn't
  const h = newSub(0, 0, 0, { z: -290, mode: 'neutral', ballast: neutralBallast(SUB, 290) });
  run(h, 20);
  assert.ok(h.hull < 1 && h.hull > 0.5, `40 m past its rating for 20 s: worn (${h.hull.toFixed(3)})`);
  const k = newSub(0, 0, 0, { z: -200, mode: 'neutral', ballast: neutralBallast(SUB, 200) });
  run(k, 20);
  assert.equal(k.hull, 1, 'within the rating: whole');
});

test('surfacing: up from 40 m with the tanks blown, nose up and the jets: surfaced, the breach (out of the water, rising), the splash back down, afloat after', () => {
  const s = newSub(0, 0, 0, { z: -40, mode: 'neutral', ballast: neutralBallast(SUB, 40) });
  s.vx = 10; s.under = true;
  run(s, 0.05, { emergency: true });
  let peak = -1e9, ev = [];
  for (let t = 0; t < 20 && !ev.some((e) => e.type === 'splash'); t += 0.05) { ev.push(...run(s, 0.05, { throttle: 1, pitch: 1, boost: true })); peak = Math.max(peak, s.z); }
  const types = ev.map((e) => e.type).filter((x) => ['surfaced', 'breach', 'splash'].includes(x));
  assert.deepEqual(types.slice(0, 3), ['surfaced', 'breach', 'splash'], `in order (${types.join(' ')})`);
  const br = ev.find((e) => e.type === 'breach'), sp = ev.find((e) => e.type === 'splash');
  assert.ok(br.vz > 3, `the breach rising fast (${br.vz.toFixed(1)} m/s)`);
  assert.ok(peak > 1.2, `its middle well clear of the water (${peak.toFixed(1)} m)`);
  assert.ok(sp.vz < -3 && sp.t > br.t, `the splash coming down (${sp.vz.toFixed(1)} m/s)`);
  run(s, 40);
  assert.ok(!s.under && Math.abs(s.z - floatZ(SUB)) < 0.15, 'afloat again, tanks blown');
});

test('the seabed: it settles on the floor without going into it, a hard nose-down hit is a knock, the floor\'s slope is felt, and the altimeter reads the gap', () => {
  const env = flat({ floor: () => -30 });
  const s = newSub(0, 0, 0, { z: -20, mode: 'dive', ballast: 1 });
  run(s, 60, {}, env);
  assert.ok(s.alt >= 0 && s.alt < 0.3, `resting on the floor (${s.alt.toFixed(2)} m)`);
  assert.ok(s.z - SUB.H / 2 >= -30.05, 'not in it');
  near(s.vz, 0, 0.05, 'still on it');
  // driven nose first into it
  const k = newSub(0, 0, 0, { z: -20, mode: 'dive', ballast: 1 });
  k.pitch = -0.9;
  const ev = run(k, 8, { throttle: 1, pitch: -1 }, env);
  const kn = ev.find((e) => e.type === 'knock');
  assert.ok(kn && kn.impact > 2, `a knock (${kn && kn.impact.toFixed(1)} m/s)`);
  assert.ok(k.z - SUB.H > -31 - SUB.L * 0.5, 'kept out of the floor');
  // a slope: the floor rising ahead is read by the sonar's look ahead
  const slope = flat({ floor: (x) => -60 + 0.2 * x });
  const a = newSub(0, 0, 0, { z: -40, mode: 'neutral', ballast: neutralBallast(SUB, 40) });
  run(a, 0.1, {}, slope);
  near(a.alt, a.z - SUB.H / 2 - -60, 0.1, 'the altimeter: the gap under the hull');
  assert.ok(a.ahead > a.floor + 4, 'the floor ahead higher than under it');
});

test('the waves: afloat, it rides a swell up and down with it; under the water their push fades with depth', () => {
  let T = 0;
  const A = 1.2, w = (2 * Math.PI) / 8, wave = flat({ seaMax: A + 0.5, sea: () => ({ h: A * Math.sin(w * T), gx: 0.08 * Math.cos(w * T), gy: 0 }) });
  const s = newSub();
  let lo = 1e9, hi = -1e9;
  for (let t = 0; t < 40; t += 0.05) { T = t; subStep(s, 0.05, {}, wave); if (t > 16) { lo = Math.min(lo, s.z); hi = Math.max(hi, s.z); } }
  assert.ok(hi - lo > A * 1.2, `it heaves with the swell (${(hi - lo).toFixed(2)} m for a ${2 * A} m swell)`);
  // the horizontal push at 2 m and at 60 m under a steady slope: the deep one hardly moves
  const push = (z) => { const k = newSub(0, 0, Math.PI / 2, { z, mode: 'neutral', ballast: neutralBallast(SUB, -z) }); run(k, 10, {}, flat({ seaMax: 3, sea: () => ({ h: 0, gx: 0.05, gy: 0 }) })); return Math.abs(k.x); };
  const shallow = push(-3), deep = push(-60);
  assert.ok(shallow > 0.3 && deep < shallow * 0.05, `the push fades with depth (${shallow.toFixed(2)} m at 3 m, ${deep.toFixed(3)} m at 60 m)`);
});

test('the dive site on Damian 1020: the shelf 255 m deep, the marks up the slope, a powered dive passes 20, 80 and 200 m, and the HUD\'s numbers are the physics\'', () => {
  const at = mavisAt(MW1_SEED, data.space);
  assert.equal(at.systemId, DAMIAN_SYSTEM, 'the dev entry\'s system is Damian\'s');
  const sc = systemScene(MW1_SEED, at.systemId, data.space, 0);
  advance(sc, 7200);
  const body = sc.bodies.find((b) => b.b && b.b.authored === 'damian');
  const site = diveSite(body);
  assert.ok(site.floor < -230 && site.floor > -290, `the start over ${(-site.floor).toFixed(0)} m of water (${SITE_DIST} m out)`);
  const ds = new DiveSession({ scene: sc, body, site });
  assert.equal(ds.marks.length, MARKS.length);
  for (let i = 1; i < ds.marks.length; i++) assert.ok(ds.marks[i].floor > ds.marks[i - 1].floor, 'each mark shallower than the last: up the slope');
  // dive: flooded, nose down, the jets
  const seen = [];
  ds.step(0.05, { ballastUp: true }); ds.step(0.05, { ballastUp: true });
  assert.equal(ds.sub.mode, 'dive');
  for (let t = 0; t < 60 && ds.sub.depth < 200; t += 0.05) { sc.mt += 0.05; ds.step(0.05, { throttle: 1, pitch: -0.8 }); for (const d of [20, 80, 200]) if (ds.sub.depth >= d && !seen.includes(d)) seen.push(d); }
  assert.deepEqual(seen, [20, 80, 200]);
  const v = ds.view(), h = v.hud.dive, s = ds.sub;
  near(h.bar, P_ATM + (RHO_W * ds.g * s.depth) / 1e5, 1e-9, 'pressure: the depth\'s');
  near(h.ratedBar, pressureAt(SUB.RATED, ds.g), 1e-9, 'against the rating');
  assert.equal(h.warn, warnOf(SUB, s.depth)); assert.equal(h.warnName, 'CAUTION');
  near(h.heading, (((90 - (s.psi * 180) / Math.PI) % 360) + 360) % 360, 1e-9, 'the compass heading');
  assert.ok(Math.abs(h.heading - 270) < 25, `heading west, back up the slope (${h.heading.toFixed(0)})`);
  near(h.alt, s.z - SUB.H / 2 - ds.floorM(s.x, s.y), 0.01, 'the sonar: the floor under the hull');
  near(h.speed, s.speed, 1e-9, 'speed'); near(h.vs, s.vz, 1e-9, 'vertical speed');
  assert.ok(h.deep && h.surf && h.surf.y > 0.3, 'deep: the surface arrow, up in the view');
  assert.equal(h.mode, 'dive'); near(h.ballast, s.ballast, 1e-9, 'the tanks');
  assert.equal(h.mark.name, 'WRECK');
  near(h.mark.dist, Math.hypot(ds.marks[0].x - s.x, ds.marks[0].y - s.y), 1e-6, 'the mark\'s distance');
  // the view: the racer, the marks, rocks, the headlights; the eye under the water and over the floor
  assert.ok(v.models.some((m) => m.craft === SUB.craft), 'the Pill');
  assert.ok(v.models.some((m) => m.id === 'dive:wreck') && v.models.some((m) => m.id.startsWith('dive:buoy')), 'the wreck and the buoys');
  assert.ok(v.rocks && v.rocks.length > 0 && v.lamps.length === 3);
  assert.equal(ds.nextMark(), 'VENTS');
});

test('the dive HUD: its parts apart on the layer, drawn in every state without error, given by the HUD dispatch for a dive; the dive\'s buttons bound without a clash', () => {
  for (const [W, H] of [[320, 180], [457, 257], [640, 360]]) {
    const L = diveLayout(W, H), keys = ['depth', 'tape', 'mark', 'vs', 'ballast', 'sonar', 'speed'];
    for (const k of keys) { const r = L[k]; assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= W && r.y + r.h <= H, `${k} on the layer at ${W}x${H}`); }
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
      const a = L[keys[i]], b = L[keys[j]];
      assert.ok(!(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h), `${keys[i]} and ${keys[j]} overlap at ${W}x${H}`);
    }
  }
  const ctx = () => { const calls = []; return { calls, fillStyle: '', globalAlpha: 1, fillRect(x, y, w, h) { calls.push([x, y, w, h]); }, save() {}, restore() {}, translate() {}, scale() {}, rotate() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {} }; };
  const d = { depth: 213, bar: 22.4, ratedBar: 26.1, crushBar: 36.2, rated: 250, crush: 350, warn: 1, warnName: 'CAUTION', heading: 271, speed: 11.6, knots: 22.5, vs: -2.1, alt: 14.2, ahead: 3, ping: 0.4, ballast: 0.82, mode: 'neutral', emergency: false, trim: 30, hull: 0.9, boost: 0.7, boosting: false, pitch: -0.2, under: true, air: false, deep: true, surf: { x: 0.1, y: 0.9, z: 0.4 }, mark: { name: 'WRECK', i: 0, n: 4, dist: 140, bearing: 0.2, depth: 240, dz: -10 }, msg: { t: 0, text: 'CAUTION: 200 M', bad: true }, crushed: false, now: 1 };
  for (const o of [{}, { warn: 3, warnName: 'CRUSH DEPTH', hull: 0.2 }, { under: false, deep: false, depth: 0.3, mode: 'surface' }, { air: true, under: false, deep: false }, { emergency: true }, { alt: null }, { crushed: true }, { surf: { x: 0, y: -1, z: 0 } }, { msg: null, mark: null }]) {
    const c = ctx();
    drawDiveHud(c, { ...d, ...o }, 320, 180);
    assert.ok(c.calls.length > 10);
  }
  drawDiveHud(ctx(), null);
  const craft = { kind: 'speeder' };
  assert.equal(styleOf({ craft }, 'classic'), 'speeder');
  assert.equal(drawHudAny(ctx(), { craft, race: { dive: d, phase: 'run' } }), 'dive', 'a dive\'s own HUD');
  // the bindings: the left stick's Y the dive planes, the bumpers the ballast, Q E F G on the keys; no other speeder function on them
  assert.equal(AXES.find((a) => a.id === 'speeder.pitch').def, 'LY');
  assert.ok(!AXES.some((a) => a.place === 'speeder' && a.id !== 'speeder.pitch' && a.def === 'LY'));
  const bu = ACTIONS.find((a) => a.id === 'speeder.ballastUp'), bd = ACTIONS.find((a) => a.id === 'speeder.ballastDown');
  assert.ok(bu && bd && bd.hold, 'ballast heavier, and lighter (held: the emergency blow)');
  assert.deepEqual([KEY_DEFAULTS['speeder.ballastUp'][0], KEY_DEFAULTS['speeder.ballastDown'][0]], ['f', 'g']);
  assert.deepEqual(['speeder.kPitchUp', 'speeder.kPitchDown'].map((id) => KEY_ACTIONS.find((a) => a.id === id).keys[0]), ['e', 'q']);
  const keys = Object.entries(KEY_DEFAULTS).filter(([id]) => id.startsWith('speeder.')).flatMap(([, v]) => v).concat(KEY_ACTIONS.filter((a) => a.place === 'speeder').flatMap((a) => a.keys));
  for (const k of ['q', 'e', 'f', 'g']) assert.equal(keys.filter((x) => x === k).length, 1, `${k} is one speeder function's`);
});
