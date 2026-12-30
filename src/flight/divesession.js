// A dive as the flight shows it: the submersible racer (src/flight/subdive.js) at a dive site on a world's sea, and everything the renderer and the HUD are handed each frame: the camera
// (behind it, or at its nose), the racer's model, the site's marks (buoys on the surface with their down-lines, a wreck, a vent field, rocks, lit beacons on the floor), its headlights,
// the bubbles and the spray, and the dive HUD's numbers (src/flight/divehud.js). The pilot's speeder side (src/ui/pilot-race.js) runs one of these as it runs a race: same buttons, same
// view and HUD hooks, so what is tested here is what is driven.
//   THE WORLD it feels is the one the picture draws: the sea's height and slope from sea.js seaSample at the mission's time (the waves the floating ships ride), the seabed from world3d.js
//   floorAt (the floor the near ground's mesh draws under the water), the surface drift from float.js driftOf.
// Pure but for the clock it is given: no DOM.
import { v3 } from './world3d.js';
import { floorAt } from './world3d.js';
import { seaSample, seaMaxM, anchorsAt } from './sea.js';
import { driftOf } from './float.js';
import { makeFrame } from './racetrack.js';
import { toWorld, dirToWorld } from './craft.js';
import { fovOffset } from '../render/fov.js';
import { craftSpec, isVehicle, screenLength, pickLod } from '../vehicles/model.js';
import { cardPlan } from '../vehicles/lod-plan.js';
import { renderScale } from '../render/ui.js';
import { newLook, stepLook } from './racelook.js';
import { hash } from '../render/gfx.js';
import * as WM from './watermesh.js';
import { wreckMesh, ventMesh, beaconMesh, lineMesh } from './divemesh.js';
import { SUB, newSub, subStep, axesOf, pressureAt, warnOf, WARN_NAMES, massOf, volumeAt, RHO_W } from './subdive.js';
import { newHullVoice, hullVoiceStep } from '../audio/hull-voice.js';

const D2R = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** The camera's views round the craft (the button's round). */
export const DIVE_VIEWS = ['chase', 'close', 'nose'];
/** The marks a site has, laid ahead of the start up the seabed's slope: [name, kind, m ahead, m to the right]. */
export const MARKS = [
  ['WRECK', 'wreck', 340, -30],
  ['VENTS', 'vent', 720, 120],
  ['ROCKS', 'rocks', 1080, -60],
  ['BEACON', 'beacon', 1450, 20],
];

/**
 * The site's marks for a frame and a floor function (m): each { name, kind, x, y, floor (m), hd (rad: the way it faces) } with a surface buoy over it, plus the beacons that light each
 * mark on the floor. ahead: the way up the slope (unit [x, y]).
 */
export function siteMarks(floor, ahead) {
  const [ax, ay] = ahead, rx = ay, ry = -ax;
  return MARKS.map(([name, kind, d, side], i) => {
    const x = ax * d + rx * side, y = ay * d + ry * side;
    return { i, name, kind, x, y, floor: floor(x, y), hd: Math.atan2(ay, ax) + (i % 2 ? 0.7 : -0.4) };
  });
}

export class DiveSession {
  /**
   * o: { scene, body, site: { nb (the body-fixed direction of the start), ahead (unit [x, y] of the frame: up the slope, the way the marks lie) }, craft, view, level, camLag, seed }.
   * The racer afloat at the start, its tanks blown, facing the first mark.
   */
  constructor(o) {
    this.scene = o.scene; this.body = o.body; this.fr = { kind: 'spin', id: o.body.id };
    this.frame = makeFrame(o.body, o.site.nb);
    this.craft = isVehicle(o.craft) ? o.craft : SUB.craft;
    this.viewName = DIVE_VIEWS.includes(o.view) ? o.view : 'chase';
    this.level = o.level ?? 1; this.camLag = o.camLag ?? 1; this.motionBlur = o.motionBlur ?? 0; this.mapSetting = 'auto';
    this.isTube = false; this.isDive = true; this.auto = false;
    this.g = o.body.g || 9.81;
    this.ahead = o.site.ahead || [1, 0];
    this.psi0 = Math.atan2(this.ahead[1], this.ahead[0]);
    this.marks = siteMarks((x, y) => this.floorM(x, y), this.ahead);
    this.target = 0;
    this.sub = newSub(0, 0, this.psi0);
    this.look = newLook();
    this.t = 0; this.lastDt = 0.016; this.msgs = []; this.events = []; this.bubbles = []; this.bubbleAcc = 0; this.crushT = null;
    this.camF = null; this.camU = null; this.cam = null;
    // the race face the speeder side asks of it: always running, a time trial alone, never finished
    const self = this;
    this.race = { phase: 'run', t: 0, practice: true, laps: 1, auto: false, get player() { return { c: self.speeder, finished: null, gatesDone: 0 }; }, get racers() { return [{ player: true, c: self.speeder, craft: self.craft, id: 'you' }]; } };
    this.speeder = { kind: 'sub', speed: 0, thr: 0, boosting: false, boost: 1, crash: 0, air: false, hull: 1, P: { top: 16, crashSpeed: 6 } };
    this.out = { blur: 0, caK: 0, vig: 0, flash: 0, boostK: 0, engine: 0, speed: 0, wind: 0 };
    this.input = {};
    this.envCache = { at: -1 };
    this.step(0, {});
  }

  // ───────── the world it feels ─────────
  /** The seabed's height (m over the sea's mean level, below zero under it) at the frame's (x, y): the floor the picture draws. */
  floorM(x, y) { return floorAt(this.body, this.frame.dir(x, y)) * 1000; }
  /** The world for a step: the sea at the mission's time (its height and slope turned into the frame's axes), the floor, the drift, gravity. */
  env() {
    const body = this.body, F = this.frame, s = this.sub, mt = this.scene.mt ?? this.t;
    const C = this.envCache;
    if (Math.abs(C.x - s.x) > 50 || Math.abs(C.y - s.y) > 50 || C.at < 0) {
      // (the slope's axes, the tallest wave and the drift: the same over tens of meters, found again as the craft moves on)
      const n = F.dir(s.x, s.y), A = anchorsAt(body, n, [])[0];
      C.x = s.x; C.y = s.y; C.at = 1;
      C.ae = A ? [v3.dot(A.A.e, F.e1), v3.dot(A.A.e, F.e2)] : [1, 0];
      C.an = A ? [v3.dot(A.A.n, F.e1), v3.dot(A.A.n, F.e2)] : [0, 1];
      C.seaMax = seaMaxM(body, n);
      const d = driftOf(body, n); C.current = [v3.dot(d.current, F.e1), v3.dot(d.current, F.e2)];
    }
    const Q = {};
    return {
      g: this.g, seaMax: C.seaMax, current: C.current,
      sea: (x, y) => { const q = seaSample(body, F.dir(x, y), mt, Q); return { h: q.h, gx: q.he * C.ae[0] + q.hn * C.an[0], gy: q.he * C.ae[1] + q.hn * C.an[1] }; },
      floor: (x, y) => this.floorM(x, y),
    };
  }

  // ───────── a step ─────────
  /** One frame: the racer a step on the input (the speeder side's { steer, throttle, brake, boost, drift } and the dive's { pitch, ballastUp, ballastDown, emergency }). Returns the events. */
  step(dt, input, lookIn = null) {
    if (this.fixedDt != null && dt > 0) dt = this.fixedDt; // (the test drive's: a fixed step each frame, so a run goes the same way however slow the card)
    dt = clamp(dt, 0, 0.1);
    this.t += dt; this.lastDt = dt || this.lastDt; this.race.t = this.t;
    stepLook(this.look, dt, lookIn ? { x: lookIn.x, y: lookIn.y } : { x: 0, y: 0 }, !!(lookIn && lookIn.behind), this.viewName === 'nose' ? 'hood' : 'chase');
    const inp = { ...(input || {}) };
    if (inp.drift && !(inp.brake > 0)) inp.brake = 0.7; // (B: the jets reversed, as the speeder's air brake)
    this.input = inp;
    const s = this.sub;
    let ev = [];
    if (this.crushT != null) {
      // (crushed: the screen holds a moment, then a fresh racer at the start)
      if (this.t - this.crushT > 2.5) { this.respawnPlayer(); ev.push({ type: 'respawn' }); }
    } else if (dt > 0) ev = subStep(s, dt, inp, this.env());
    else { const e = this.env(); s.eta = e.sea(s.x, s.y).h; s.floor = e.floor(s.x, s.y); s.alt = s.z - SUB.H / 2 - s.floor; s.depth = Math.max(0, s.eta - s.z); }
    // the hull's voice under the water's pressure (src/audio/hull-voice.js), the pressure over the surface's against the rating's: { type: 'hull', name, k, pitch, rumble }
    if (this.crushT == null && dt > 0) {
      const p0 = pressureAt(0, this.g), sp = s.spec || SUB;
      this.hullV = this.hullV || newHullVoice(0x51b);
      for (const h of hullVoiceStep(this.hullV, { t: this.t, bar: pressureAt(s.depth, this.g) - p0, rated: pressureAt(sp.RATED, this.g) - p0 })) ev.push({ type: 'hull', ...h });
    } else if (this.hullV) this.hullV.t = null;
    for (const e of ev) {
      if (e.type === 'dive') this.msg('UNDER THE SURFACE');
      else if (e.type === 'surfaced') this.msg('SURFACED');
      else if (e.type === 'breach') { this.msg(`BREACH ${e.vz.toFixed(1)} M/S`); this.spray(14, e.vz); }
      else if (e.type === 'splash') { this.msg('SPLASHDOWN'); this.spray(22, -e.vz); }
      else if (e.type === 'warn') this.msg(`${WARN_NAMES[e.level]}: ${Math.round(e.depth)} M`, true);
      else if (e.type === 'ballast') this.msg(e.emergency ? 'EMERGENCY BLOW' : `BALLAST: ${e.mode.toUpperCase()}`, !!e.emergency);
      else if (e.type === 'knock') this.msg('SEABED', true);
      else if (e.type === 'crushed') { this.msg('HULL CRUSHED', true); this.crushT = this.t; }
    }
    this.events = ev;
    // the speeder side's view of it (the haptics, the sound, the respawn)
    const c = this.speeder;
    c.speed = s.speed; c.thr = s.thr; c.boosting = s.boosting; c.boost = s.boost; c.crash = this.crushT != null ? 1 : s.crash; c.air = s.wet <= 0.001; c.hull = s.hull;
    this.out = { blur: 0, caK: 0, vig: clamp(s.depth / 400, 0, 0.35), flash: this.crushT != null ? clamp(1 - (this.t - this.crushT), 0, 1) : 0, boostK: s.boosting ? 1 : 0, engine: 0.3 + 0.7 * s.thr, speed: s.speed, wind: 0 };
    this.stepBubbles(dt);
    if (this.msgs.length > 6) this.msgs.splice(0, this.msgs.length - 6);
    return ev;
  }
  msg(text, bad = false) { this.msgs.push({ t: this.t, text, bad }); }
  /** Back to the start: afloat, tanks blown, the hull whole. */
  respawnPlayer() { this.sub = newSub(0, 0, this.psi0); this.crushT = null; this.camF = null; this.msg('BACK AT THE START'); }
  /** The NEXT MARK button: the mark the HUD points to, round the site's. Returns its name. */
  nextMark() { this.target = (this.target + 1) % this.marks.length; return this.marks[this.target].name; }
  cycleView() { this.viewName = DIVE_VIEWS[(DIVE_VIEWS.indexOf(this.viewName) + 1) % DIVE_VIEWS.length]; this.camF = null; return this.viewName; }
  cycleMap() { return this.mapSetting; }

  // ───────── the bubbles and the spray ─────────
  spray(n, k) {
    n *= 2;
    const s = this.sub, rnd = (i) => hash(Math.floor(this.t * 60), i, 91);
    for (let i = 0; i < n; i++) this.bubbles.push({ x: s.x + (rnd(i) - 0.5) * 6, y: s.y + (rnd(i + 50) - 0.5) * 6, z: Math.max(s.z, s.eta) + 0.3, vx: s.vx * 0.3 + (rnd(i + 9) - 0.5) * 4, vy: s.vy * 0.3 + (rnd(i + 19) - 0.5) * 4, vz: 1 + rnd(i + 29) * k * 0.6, age: 0, life: 1.2 + rnd(i + 39), r: 0.22, spray: true });
  }
  stepBubbles(dt) {
    const s = this.sub, B = this.bubbles;
    // the jets' wash under the water (more on boost), and each vent's plume within 300 m
    if (s.depth > 1.5 && s.thr > 0.05 && dt > 0) {
      this.bubbleAcc += dt * (8 + 26 * s.thr + (s.boosting ? 40 : 0));
      const { f } = axesOf(s);
      while (this.bubbleAcc >= 1) { this.bubbleAcc -= 1; const k = B.length; B.push({ x: s.x - f[0] * 4.4 + (hash(k, 1, 7) - 0.5), y: s.y - f[1] * 4.4 + (hash(k, 2, 7) - 0.5), z: s.z - f[2] * 4.4, vx: -f[0] * 2, vy: -f[1] * 2, vz: 0.6, age: 0, life: 2.5, r: 0.12 }); }
    }
    for (const m of this.marks) if (m.kind === 'vent' && Math.hypot(m.x - s.x, m.y - s.y) < 300 && dt > 0) {
      m.acc = (m.acc || 0) + dt * 10;
      while (m.acc >= 1) { m.acc -= 1; const k = B.length + Math.floor(this.t * 7); B.push({ x: m.x + (hash(k, 3, 7) - 0.5) * 2, y: m.y + (hash(k, 4, 7) - 0.5) * 2, z: m.floor + 9, vx: 0, vy: 0, vz: 1.2 + hash(k, 5, 7), age: 0, life: 9, r: 0.25 }); }
    }
    for (const b of B) { b.age += dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; if (b.spray) b.vz -= 9.8 * dt; else { b.vx *= 0.97; b.vy *= 0.97; } }
    this.bubbles = B.filter((b) => b.age < b.life && (b.spray || b.z < 0.2)).slice(-260);
  }

  // ───────── the world's pose ─────────
  /** The racer's body-fixed pose: p (km: the hull's middle) and its axes. */
  pose() {
    const F = this.frame, s = this.sub, A = axesOf(s), up = F.dir(s.x, s.y);
    const L = (v) => v3.norm(v3.add(v3.add(v3.mul(F.e1, v[0]), v3.mul(F.e2, v[1])), v3.mul(up, v[2])));
    return { p: F.point(s.x, s.y, s.z), f: L(A.f), r: L(A.r), u: L(A.u) };
  }
  world(P) { const sc = this.scene, fr = this.fr; return { p: toWorld(sc, fr, P.p), f: dirToWorld(sc, fr, P.f), r: dirToWorld(sc, fr, P.r), u: dirToWorld(sc, fr, P.u) }; }
  /** A point of the frame (m) in the world. */
  W3(x, y, z) { return toWorld(this.scene, this.fr, this.frame.point(x, y, z)); }

  // ───────── what the renderer is handed ─────────
  view() {
    const s = this.sub, F = this.frame, P = this.pose(), dt = this.lastDt;
    // the camera's axes lag the hull's a little (a chase camera on a spring); the look-around turns them
    const k = this.camLag === 0 ? 1 : Math.min(1, dt / (this.viewName === 'nose' ? 0.08 : 0.32));
    const up0 = F.dir(s.x, s.y);
    // (the chase camera takes a share of the hull's pitch: a third of it deep, none near the surface, so a craft climbing out of the water is seen from over it, the breach and the splash with it)
    let fW = P.f;
    if (this.viewName !== 'nose') { const share = 0.35 * clamp((s.depth - 3) / 9, 0, 1), vert = v3.dot(P.f, up0), hz = v3.sub(P.f, v3.mul(up0, vert)), hl = v3.len(hz); if (hl > 1e-3) fW = v3.norm(v3.add(v3.mul(hz, 1 / hl), v3.mul(up0, Math.tan(Math.asin(clamp(vert, -1, 1)) * share)))); }
    this.camF = this.camF ? v3.norm(v3.add(this.camF, v3.mul(v3.sub(fW, this.camF), k))) : fW;
    this.camU = this.camU ? v3.norm(v3.add(this.camU, v3.mul(v3.sub(up0, this.camU), k))) : up0;
    const cr = v3.norm(v3.cross(this.camF, this.camU)), cu = v3.norm(v3.cross(cr, this.camF));
    const ly = this.look.yaw, lp = this.look.pitch;
    const dirH = v3.norm(v3.add(v3.mul(this.camF, Math.cos(ly)), v3.mul(cr, Math.sin(ly))));
    let eye, look;
    if (this.viewName === 'nose') {
      // (at the glass nose, looking ahead)
      eye = v3.add(P.p, v3.add(v3.mul(P.f, 0.0042), v3.mul(P.u, 0.0004)));
      look = v3.add(eye, v3.mul(v3.add(v3.mul(dirH, Math.cos(lp)), v3.mul(cu, Math.sin(lp))), 0.05));
    } else {
      const back = (this.viewName === 'close' ? 8.5 : 13.5) * (1 + 0.15 * clamp(s.speed / 12, 0, 1)), high = this.viewName === 'close' ? 2.4 : 3.6;
      const rad = Math.hypot(back, high) / 1000, el = Math.atan2(high, back) + lp;
      eye = v3.add(P.p, v3.add(v3.mul(dirH, -rad * Math.cos(el)), v3.mul(cu, rad * Math.sin(el))));
      look = v3.add(P.p, v3.add(v3.mul(dirH, 0.006), v3.mul(cu, 0.0008)));
    }
    // (never under the seabed: the eye held a little over it; the sea's surface it may cross)
    { const q = F.local(eye), fl = this.floorM(q[0], q[1]), R = this.body.R, rr = v3.len(eye), want = R + (fl + 1.2) / 1000; if (rr < want) eye = v3.mul(eye, want / rr); }
    const f = v3.norm(v3.sub(look, eye));
    let upv = v3.norm(v3.sub(up0, v3.mul(f, v3.dot(up0, f))));
    const r2 = v3.norm(v3.cross(f, upv));
    upv = v3.norm(v3.cross(r2, f));
    const sc = this.scene, fr = this.fr;
    const cam = { p: toWorld(sc, fr, eye), f: dirToWorld(sc, fr, f), r: dirToWorld(sc, fr, r2), u: dirToWorld(sc, fr, upv) };
    this.cam = cam; this.camBody = { eye, f, r: r2, u: upv };
    this.fovRad = Math.min(2.5, (this.viewName === 'nose' ? 74 : 66) * D2R + fovOffset());
    const craft = { kind: 'speeder', fr, p: P.p, v: v3.mul(v3.add(v3.add(v3.mul(F.e1, s.vx), v3.mul(F.e2, s.vy)), v3.mul(up0, s.vz)), 0.001), f: P.f, r: P.r, u: P.u, spec: { clear: 0 }, mode: 'ground', throttle: s.thr, hull: s.hull, speedRover: 0 };
    const hud = this.hudData();
    return { cam, fov: this.fovRad, models: this.models(this.viewName === 'nose'), rocks: this.rocks(), lamps: this.lamps(), speedCues: this.cues(), craft, post: { blur: 0, caK: 0, vig: this.out.vig, flash: this.out.flash }, fx: this.out, hud };
  }

  /** The racer's model, the marks: buoys on the surface over each with its down-line, the wreck, the vents, the beacons. */
  models(hideOwn = false) {
    const out = [], s = this.sub, F = this.frame, mt = this.scene.mt ?? this.t;
    if (!hideOwn && this.crushT == null) {
      const sp = craftSpec(this.craft), P = this.pose();
      // (the model's origin is on the ground under its skids: its center of gravity laid on the hull's middle)
      const o = sp ? v3.add(P.p, v3.mul(v3.add(v3.add(v3.mul(P.f, -sp.cog[0]), v3.mul(P.r, -sp.cog[1])), v3.mul(P.u, -sp.cog[2])), 0.001)) : P.p;
      const W = this.world({ ...P, p: o });
      const m = { id: 'dive:you', mesh: 'speeder', tint: 0, ...W, fr: this.fr, burn: true, burnK: clamp(0.1 + 0.6 * s.thr + 0.5 * (s.boosting ? 1 : 0), 0, 1.3), thrust: clamp(s.thr + 0.3 * (s.boosting ? 1 : 0), 0, 1.3), flash: 0, noShadow: false };
      if (sp) {
        m.craft = this.craft;
        const dist = this.cam ? v3.len(v3.sub(W.p, this.cam.p)) * 1000 : 10;
        const px = this.fovRad ? screenLength(sp.length, dist, this.fovRad) : 999;
        m.lod = this.lod = pickLod(px, this.lod ?? 1, true); m.px = px;
        m.lodPlan = this.fovRad ? cardPlan(this.craft, dist, (160 / Math.tan(this.fovRad / 2)) * renderScale()) : null;
        m.swivel = null; m.skid = 1; // (the skids stowed: it swims)
      }
      out.push(m);
    }
    const near = (x, y, r) => Math.hypot(x - s.x, y - s.y) < r;
    const at = (x, y, z, hd) => this.world({ ...F.attitude(x, y, hd), p: F.point(x, y, z) });
    for (const mk of this.marks) {
      const lit = mk.i === this.target;
      if (near(mk.x, mk.y, 1600)) {
        const h = seaSample(this.body, F.dir(mk.x, mk.y), mt, {}).h;
        out.push({ id: `dive:buoy${mk.i}`, mesh: 'built', poly: WM.buoyMesh(lit ? 'check' : 'spar', near(mk.x, mk.y, 300) ? 0 : 1, lit, 0), ...at(mk.x, mk.y, h, 0), fr: this.fr, burn: false, noShadow: true, sun: 1 });
        out.push({ id: `dive:line${mk.i}`, mesh: 'built', poly: lineMesh(h - mk.floor), ...at(mk.x, mk.y, h, 0), fr: this.fr, burn: false, noShadow: true, sun: 1 });
      }
      if (!near(mk.x, mk.y, 900)) continue;
      const lod = near(mk.x, mk.y, 220) ? 0 : 1;
      if (mk.kind === 'wreck') out.push({ id: 'dive:wreck', mesh: 'built', poly: wreckMesh(lod), ...at(mk.x, mk.y, mk.floor, mk.hd), fr: this.fr, burn: false, noShadow: true });
      else if (mk.kind === 'vent') for (const [dx, dy, j] of [[0, 0, 0], [22, -14, 1], [-18, 19, 2]]) out.push({ id: `dive:vent${j}`, mesh: 'built', poly: ventMesh(lod), ...at(mk.x + dx, mk.y + dy, this.floorM(mk.x + dx, mk.y + dy), mk.hd + j), fr: this.fr, burn: false, noShadow: true });
      // (each mark's own beacon on the floor beside it: what is lit to steer to in the dark)
      const bx = mk.x + 14 * Math.cos(mk.hd + 1.6), by = mk.y + 14 * Math.sin(mk.hd + 1.6);
      out.push({ id: `dive:beacon${mk.i}`, mesh: 'built', poly: beaconMesh(lod, lit ? [90, 235, 255] : [255, 185, 80]), ...at(bx, by, this.floorM(bx, by), 0), fr: this.fr, burn: false, noShadow: true, sun: 1 });
    }
    return out;
  }
  /** The rocks on the floor: the rock garden's boulders, a few round the vents and the wreck (the renderer's rocks: world points, radius km). */
  rocks() {
    const s = this.sub, out = [];
    for (const mk of this.marks) {
      if (Math.hypot(mk.x - s.x, mk.y - s.y) > 900) continue;
      const n = mk.kind === 'rocks' ? 26 : 6, spread = mk.kind === 'rocks' ? 70 : 40;
      for (let i = 0; i < n; i++) {
        const a = hash(mk.i, i, 31) * Math.PI * 2, d = 6 + Math.sqrt(hash(mk.i, i, 32)) * spread, x = mk.x + Math.cos(a) * d, y = mk.y + Math.sin(a) * d;
        const r = (mk.kind === 'rocks' ? 1.5 + hash(mk.i, i, 33) ** 2 * 7 : 0.8 + hash(mk.i, i, 33) * 2);
        out.push({ p: this.W3(x, y, this.floorM(x, y) + r * 0.35), r: r / 1000, seed: 1 + mk.i * 97 + i, tint: [92, 88, 80] });
      }
    }
    return out.length ? out : null;
  }
  /** The racer's headlights (two forward beams) and a down light under it. */
  lamps() {
    if (this.crushT != null) return [];
    const P = this.world(this.pose());
    const out = [];
    for (const side of [-1, 1]) out.push({ p: v3.add(P.p, v3.add(v3.mul(P.f, 0.0042), v3.mul(P.r, side * 0.0009))), d: v3.norm(v3.add(P.f, v3.mul(P.u, -0.12))), range: 70, k: 1.1 });
    out.push({ p: v3.add(P.p, v3.mul(P.u, -0.0012)), d: v3.mul(P.u, -1), range: 26, k: 0.8 });
    return out;
  }
  /** The bubbles (the jets' wash, the vents' plumes) and the spray of a breach and a splashdown, as soft puffs. */
  cues() {
    const puffs = [];
    for (const b of this.bubbles) {
      const k = b.age / b.life;
      puffs.push({ p: this.W3(b.x, b.y, b.z), r: b.r * (b.spray ? 1 + k * 1.5 : 1 + k * 0.6), c: b.spray ? [236, 244, 250] : [200, 228, 236], a: (b.spray ? 0.7 : 0.45) * (1 - k) });
    }
    const L = v3.norm(v3.mul(this.W3(this.sub.x, this.sub.y, 0), -1));
    return { lines: [], puffs, sun: { dir: L, k: 1 } };
  }

  // ───────── the HUD's numbers ─────────
  hudData() {
    const s = this.sub, S = s.spec, mk = this.marks[this.target];
    const dx = mk.x - s.x, dy = mk.y - s.y, br = Math.atan2(dy, dx) - s.psi;
    // the surface's way in the camera's view (up the frame's vertical, turned into the camera's right and up): where the arrow points when it is deep
    let surf = null;
    if (this.camBody) { const up = this.frame.dir(s.x, s.y), C = this.camBody; surf = { x: v3.dot(up, C.r), y: v3.dot(up, C.u), z: v3.dot(up, C.f) }; }
    const heading = (((90 - s.psi / D2R) % 360) + 360) % 360; // (a compass's: 0 north, 90 east)
    return {
      dive: {
        depth: s.depth, eta: s.eta, z: s.z, bar: pressureAt(s.depth, this.g), ratedBar: pressureAt(S.RATED, this.g), crushBar: pressureAt(S.CRUSH, this.g), rated: S.RATED, crush: S.CRUSH,
        warn: warnOf(S, s.depth), warnName: WARN_NAMES[warnOf(S, s.depth)], heading, speed: s.speed, knots: s.speed * 1.943844, vs: s.vz, u: s.u,
        alt: s.alt, floor: s.floor, ahead: s.ahead != null && s.floor != null ? s.ahead - s.floor : null, ping: (this.t % 1.6) / 1.6,
        ballast: s.ballast, mode: s.mode, emergency: s.emergency, trim: (RHO_W * volumeAt(S, s.depth) * s.wet - massOf(s)) * this.g, // (N: the lift past the weight, + rises)
        hull: s.hull, boost: s.boost, boosting: s.boosting, thr: s.thr, pitch: s.pitch, bank: s.bank, wet: s.wet, under: s.under, air: s.wet <= 0.001,
        surf, deep: s.depth > 12,
        mark: { name: mk.name, i: this.target, n: this.marks.length, dist: Math.hypot(dx, dy), bearing: Math.atan2(Math.sin(br), Math.cos(br)), depth: Math.max(0, -mk.floor), dz: mk.floor - s.z },
        msg: this.msgs.length && this.t - this.msgs[this.msgs.length - 1].t < 3 ? this.msgs[this.msgs.length - 1] : null, crushed: this.crushT != null, now: this.t, view: this.viewName,
      },
      phase: 'run', practice: true, now: this.t,
    };
  }
}
