// A tube time trial as the flight shows it: the race (tuberace.js) on a tube track (tubetrack.js) over a world's ground, the speed effects (speedfx.js), and everything the renderer and the HUD are
// handed each frame: the camera, the models (the craft, the tube's chunks by distance, the ring gates, the power-ups), the streaks in the air and the HUD's numbers. It stands where RaceSession
// (racesession.js) stands for the ground tracks: the pilot (src/ui/pilot-race.js) and the developer page run one the same way (step, view, race, speeder, out, ...).
//
// THE CAMERA is locked to the racer: it takes the craft's own up (the surface normal it rides), so the wall or ceiling under the craft reads as the floor and the world turns
// round it. The right stick's look-around and the camera lag are kept; the up is eased on top (a time constant and a cap on how far it may trail), so a corkscrew rolls the world
// round the craft rather than throwing the picture about.
// The track's geometry is in the local flat frame (x east, y north, z up; meters) over the site, as the speeder's; the frame maps it onto the world (racetrack.js makeFrame): points by
// frame.point, directions by the frame's east, north and up at that place.
import { v3 } from './world3d.js';
import { toWorld, dirToWorld } from './craft.js';
import { newTubeRace, stepTubeRace, respawnTube, tubeDriver, gateS } from './tuberace.js';
import { poseOf, POWER, TUBEP, putOn } from './tubephys.js';
import { wallAt, sectionOf } from './tubetrack.js';
import { meshesOf, chunkMesh, gateMesh, crystalMesh, lavaStrips, LODS } from './tubemesh.js';
import { nextGate, lapOf, gateOf, splitTo, bestOf, fmtTime } from './race.js';
import { newFx, stepFx } from './speedfx.js';
import { newLag, stepLag } from './camlag.js';
import { newLook, stepLook, offAxis } from './racelook.js';
import { chooseMapView, newCam3, stepCam3 } from './racemap3d.js';
import { hash } from '../render/gfx.js';
import { craftSpec, isVehicle, chaseHint, stepSwivel, screenLength, pickLod } from '../vehicles/model.js';
import { newSkids, stepSkids, skidDrop } from '../vehicles/skids.js';
import { VIEWS } from './racesession.js';
import { airOf } from './racesession.js';

const D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const FAR = 1400, FXFLECK = 150;
/** The most polygons of the tube's chunks drawn in a frame (inside and outside): past it the farthest are taken to a lighter level, then left out. A coiled track (the Lava Noodle's loops and tower) has more than a hundred chunks in view at once. */
export const POLY_BUDGET = 9000;
/** The camera's up: how long (s) it takes to settle onto the craft's, and the most it may trail it (rad). */
export const CAMUP = { tau: 0.2, cap: (32 * Math.PI) / 180 };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const nrm = (v) => v3.norm(v);

export class TubeSession {
  /** o: { scene, body, track, name, seed, level (SPEED EFFECTS 0..2), camLag (0..2), motionBlur, view, profile, mission, fee, craft, raceMap, auto }. */
  constructor(o) {
    this.scene = o.scene; this.body = o.body; this.track = o.track; this.frame = o.track.frame; this.tube = o.track.tube;
    this.fr = { kind: 'spin', id: o.body.id };
    this.level = o.level ?? 1; this.camLag = o.camLag ?? 1; this.motionBlur = o.motionBlur ?? 0;
    this.viewName = o.view || 'chase';
    this.profile = o.profile || null; this.mission = o.mission || null; this.fee = o.fee || 0;
    this.craft = isVehicle(o.craft) ? o.craft : 'placeholder';
    this.race = newTubeRace(o.track, { name: o.name || 'You', craft: this.craft, seed: o.seed ?? 0, env: { g: o.body.g || 3.7 } });
    this.swivel = new Map(); this.lods = new Map();
    this.skids = new Map(); this.skidsOfC = new WeakMap(); // (each Blender-made racer's skids: src/vehicles/skids.js; by the craft too, for its drawn height)
    this.stepSkids(0);
    this.fx = newFx(); this.lag = newLag(); this.look = newLook(); this.camUp = null;
    this.mapMode = o.mapMode || 'auto'; this.mapSetting = o.raceMap || 'auto'; this.cam3 = newCam3(); this.auto = !!o.auto; this.t = 0; this.cam = null;
    this.msgs = []; this.best = bestOf(this.profile, o.track.id);
    this.split = null; this.splitT = -9; this.travel = 0; this.hint = 0; this.tube3 = true;
    this.input = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false };
    this.events = []; this.out = null; this.lastDt = 0.016; this.polys = 0; this.nChunks = 0; this.powerMsg = null;
    this.nextK = 0; this.startLit = 0;
  }
  get player() { return this.race.player; }
  get speeder() { return this.race.player.c; }
  get isTube() { return true; }

  /** One frame: the race a step on the player's input, the effects. Returns the race's events. */
  step(dt, input, lookIn = null) {
    dt = clamp(dt, 0, 0.1);
    this.t += dt; this.lastDt = dt;
    stepLook(this.look, dt, lookIn ? { x: lookIn.x, y: lookIn.y } : { x: 0, y: 0 }, !!(lookIn && lookIn.behind), this.viewName);
    this.input = input || this.input;
    const race = this.race, c = this.speeder;
    const inp = this.auto ? { ...tubeDriver(race), boost: tubeDriver(race).boost || this.input.boost } : this.input;
    const ev = stepTubeRace(race, dt, inp);
    this.stepSkids(dt);
    this.events = ev.slice();
    this.hint = Math.round(c.s / 20) % this.track.pts.length;
    this.out = stepFx(this.fx, c, dt, { level: this.level, view: this.viewName, motionBlur: this.motionBlur, lookYaw: this.look.yaw, lookOff: offAxis(this.look), over: c.ov > 0 });
    this.travel += c.speed * dt;
    stepCam3(this.cam3, dt, { psi: c.psi, climb: 0 }, this.track, true);
    for (const r of race.racers) if (isVehicle(r.craft)) { let a = this.swivel.get(r.id); if (!a) this.swivel.set(r.id, (a = {})); stepSwivel(r.craft, a, c.crash > 0 ? 0 : c.steer, dt); }
    for (const e of ev) {
      if (e.type === 'gate') { this.split = splitTo(this.best, this.player); this.splitT = this.t; }
      else if (e.type === 'lap') this.msgs.push({ t: this.t, text: `LAP ${e.lap} ${fmtTime(e.time)}` });
      else if (e.type === 'respawn') this.msgs.push({ t: this.t, text: e.hold ? `BACK AT THE LAST RING: HELD ${e.hold} S` : 'BACK ON THE LINE', bad: !!e.hold });
      else if (e.type === 'fell') this.msgs.push({ t: this.t, text: e.kind === 'ground' ? 'OFF THE TUBE: +3 S' : 'OFF THE EDGE: +3 S', bad: true });
      else if (e.type === 'power') { const name = POWER.kinds[e.kind].name; this.msgs.push({ t: this.t, text: e.kind === 'over' ? `${name}: ${POWER.over.time.toFixed(0)} S OF SPEED` : `${name}: BOOST FULL` }); }
      else if (e.type === 'land' && e.air > 0.35) this.msgs.push({ t: this.t, text: `AIR ${e.air.toFixed(1)} S` });
    }
    if (this.msgs.length > 6) this.msgs.splice(0, this.msgs.length - 6);
    return this.events;
  }
  /** Each Blender-made racer's skids a step on, as RaceSession's: down on the grid (it sits on them), lifted and retracted at GO, lowered again after the finish (src/vehicles/skids.js); the knock radius without the skids' boxes while they are stowed. */
  stepSkids(dt) {
    const go = this.race.phase !== 'grid';
    for (const r of this.race.racers) {
      if (!isVehicle(r.craft)) continue;
      let k = this.skids.get(r.id);
      if (!k) { k = newSkids(r.craft); this.skids.set(r.id, k); this.skidsOfC.set(r.c, k); }
      stepSkids(k, dt, { go, finished: r.finished != null, speed: r.c.speed });
      const sp = craftSpec(r.craft);
      r.c.radius = k.t >= 0.5 ? sp.radiusStowed : sp.radius;
    }
  }
  /** The RACE MAP key: the setting round auto, 2D, 3D. Returns the new one. */
  cycleMap() { const L = ['auto', '2d', '3d']; this.mapSetting = L[(L.indexOf(this.mapSetting) + 1) % 3]; return this.mapSetting; }
  cycleView() { this.viewName = VIEWS[(VIEWS.indexOf(this.viewName) + 1) % VIEWS.length]; return this.viewName; }
  setLevel(l) { this.level = l; }
  /** The R key: back to the last ring. */
  respawnPlayer() { if (this.race.phase === 'run' && this.player.finished == null) { respawnTube(this.race, {}); this.lag.q = null; this.camUp = null; } }
  /** For the developer page and the pictures: the craft put on the line at s (m), theta (rad), going `speed` m/s; the camera snaps. */
  put(s, th = 0, speed = 0, o = {}) {
    const c = this.speeder; putOn(c, this.tube, s, th); c.v = speed; c.sTotal = s + (this.player.last.k >= 0 ? 0 : 0);
    const r = this.player; r.hold = 0; r.graceT = 3; this.lag.q = null; this.camUp = null;
    if (o.view) this.viewName = o.view;
    if (o.boost != null) c.boost = o.boost;
    if (o.ov != null) { c.ov = o.ov; c.ovTotal = o.ov; }
    this.showAt = o.showAt || null;
    return { s: c.s, th: c.th };
  }

  // ───────── places and poses in the world ─────────
  /** The body-fixed (km) point of a local (x, y, z m). */
  point(p) { return this.frame.point(p[0], p[1], p[2]); }
  /** The body-fixed axes of the local frame at (x, y): { e, n, u } (east, north, up). */
  axes(x, y) { const F = this.frame, up = F.dir(x, y), e = v3.norm(v3.sub(F.e1, v3.mul(up, v3.dot(F.e1, up)))); return { e, n: v3.cross(up, e), u: up }; }
  /** A local direction vector as a body-fixed one, at (x, y). */
  dir(v, A) { return v3.add(v3.add(v3.mul(A.e, v[0]), v3.mul(A.n, v[1])), v3.mul(A.u, v[2])); }
  /** A pose { p (local m), f, r, u (local unit vectors) } as the renderer's: body-fixed, then the world's. */
  worldPose(P) {
    const A = this.axes(P.p[0], P.p[1]), sc = this.scene, fr = this.fr;
    return { p: toWorld(sc, fr, this.point(P.p)), f: dirToWorld(sc, fr, this.dir(P.f, A)), r: dirToWorld(sc, fr, this.dir(P.r, A)), u: dirToWorld(sc, fr, this.dir(P.u, A)) };
  }
  /** The craft's pose for drawing: a Blender-made craft pivots about its center of gravity, its origin the skids' (as RaceSession.modelPose). */
  modelPose(c, craft) {
    const sp = craftSpec(craft), P = poseOf(c);
    if (!sp) return P;
    const lvl = poseOf({ ...c, bank: 0 }), [cx, cy, cz] = sp.cog, at = (A) => v3.add(v3.add(v3.mul(A.f, cx), v3.mul(A.r, cy)), v3.mul(A.u, cz));
    const k = this.skidsOfC.get(c), drop = k ? skidDrop(k, sp.hover) : 0; // (resting on its skids on the grid: the whole clearance lower, along the surface's normal)
    return { ...P, p: v3.add(P.p, v3.sub(v3.sub(at(lvl), at(P)), v3.mul(lvl.u, drop))) };
  }

  // ───────── what the renderer is handed ─────────
  view() {
    const c = this.speeder, fx = this.out || stepFx(this.fx, c, 0.016, { level: this.level }), sc = this.scene, fr = this.fr;
    const P = poseOf(c), lagLevel = this.camLag === 0 ? 0 : Math.max(1, Math.min(2, this.camLag + (this.level >= 2 ? 1 : 0)));
    const lagged = stepLag(this.lag, { f: P.f, r: P.r, u: P.u }, this.lastDt ?? 0.016, 'chase', lagLevel, this.viewName);
    // the up the camera keeps: the craft's, eased on, never more than CAMUP.cap behind it
    const target = lagged.u;
    if (!this.camUp || this.viewName === 'show') this.camUp = target.slice();
    else {
      const k = 1 - Math.exp(-this.lastDt / (CAMUP.tau * (lagLevel ? 0.6 + 0.4 * lagLevel : 0.01)));
      let a = this.camUp; const ang = Math.acos(clamp(dot(a, target), -1, 1));
      if (ang > 1e-6) {
        const axis = nrm(v3.cross(a, target)), turn = Math.min(ang, Math.max(ang * k, ang - CAMUP.cap));
        a = rot(a, axis, turn);
      }
      this.camUp = nrm(a);
    }
    const hood = this.viewName === 'hood', show = this.viewName === 'show';
    const ly = this.look.yaw, lp = this.look.pitch, dirH = v3.add(v3.mul(lagged.f, Math.cos(ly)), v3.mul(lagged.r, Math.sin(ly)));
    // (the camera's own up, made square to the way the craft heads)
    const cu = nrm(v3.sub(this.camUp, v3.mul(lagged.f, dot(this.camUp, lagged.f))));
    let eye, look;
    if (show) {
      const [a, b, cc] = this.showAt || [6.2, 5.6, 2.3], sp = craftSpec(this.craft), MP = sp ? this.modelPose(c, this.craft) : P, k = sp ? 2.1 : 1, hz = sp ? sp.cog[2] : 0;
      eye = v3.add(MP.p, v3.add(v3.mul(MP.f, a * k), v3.add(v3.mul(MP.r, b * k), v3.mul(MP.u, cc * k + hz))));
      look = v3.add(MP.p, v3.add(v3.mul(MP.f, -0.5), v3.mul(MP.u, hz)));
    } else if (hood) {
      const sp = craftSpec(this.craft), MP = this.modelPose(c, this.craft);
      eye = sp ? v3.add(MP.p, v3.add(v3.add(v3.mul(MP.f, sp.seat[0]), v3.mul(MP.r, sp.seat[1])), v3.mul(MP.u, sp.seat[2]))) : v3.add(P.p, v3.add(v3.mul(P.f, 1.1), v3.mul(P.u, 0.85)));
      look = v3.add(eye, v3.mul(v3.add(v3.add(v3.mul(dirH, Math.cos(lp)), v3.mul(cu, Math.sin(lp))), v3.mul(cu, 0.02)), 50));
    } else {
      const ch = chaseHint(this.craft), back = fx.back * ch.back, up = fx.up + ch.up, rad = Math.hypot(back, up), el = Math.atan2(up, back) + lp;
      eye = v3.add(P.p, v3.add(v3.mul(dirH, -rad * Math.cos(el)), v3.mul(cu, rad * Math.sin(el))));
      look = v3.add(P.p, v3.add(v3.mul(dirH, fx.ahead), v3.mul(cu, 1.1)));
      eye = this.inside(eye, c.s - 8);
    }
    eye = v3.add(eye, v3.add(v3.mul(lagged.r, fx.shake[0]), v3.add(v3.mul(cu, fx.shake[1]), v3.mul(lagged.f, fx.shake[2] / 3))));
    const f = nrm(v3.sub(look, eye)), up0 = nrm(v3.sub(cu, v3.mul(f, dot(cu, f)))), rr = nrm(v3.cross(f, up0));
    const roll = fx.rot, upv = v3.add(v3.mul(up0, Math.cos(roll)), v3.mul(rr, Math.sin(roll))), r2 = nrm(v3.cross(f, upv));
    const A = this.axes(eye[0], eye[1]);
    const cam = { p: toWorld(sc, fr, this.point(eye)), f: dirToWorld(sc, fr, this.dir(f, A)), r: dirToWorld(sc, fr, this.dir(r2, A)), u: dirToWorld(sc, fr, this.dir(upv, A)) };
    this.cam = cam; this.fovRad = fx.fov * D2R; this.eyeLocal = eye; this.camF = f;
    const sp = this.worldPose(P);
    const craft = { kind: 'speeder', fr, p: sp.p, v: v3.mul(v3.add(v3.mul(A.e, c.vx), v3.add(v3.mul(A.n, c.vy), v3.mul(A.u, c.vz))), 0.001), f: sp.f, r: sp.r, u: sp.u, spec: { clear: 0 }, mode: 'ground', throttle: c.thr, hull: c.hull, speedRover: 0 };
    const models = this.models(hood);
    return { cam, fov: fx.fov * D2R, models, rocks: null, lamps: [], speedCues: this.cues(cam, c, fx), craft, post: { blur: fx.blur, caK: fx.caK, vig: fx.vig, flash: fx.flash }, fx, hud: this.hudData() };
  }
  /** A point pulled in to inside the tube if it is outside the wall at line position s (a camera in a bend, a pinch). */
  inside(p, s) {
    const q = this.tube.tubeAt(s), so = sectionOf(q, p), lim = 1 - 1.0 / Math.min(q.hw, q.hh);
    if (so.k <= lim || so.k < 1e-6) return p;
    if (Math.abs(so.theta) > q.span.half) return p; // (an opening: out in the air is where it may be)
    const k = lim / so.k, X = so.X * k, Y = so.Y * k;
    return [q.center[0] + q.tangent[0] * so.axial + q.binormal[0] * X + q.normal[0] * Y, q.center[1] + q.tangent[1] * so.axial + q.binormal[1] * X + q.normal[1] * Y, q.center[2] + q.tangent[2] * so.axial + q.binormal[2] * X + q.normal[2] * Y];
  }

  models(hideOwn) {
    const out = [], race = this.race, tr = this.track, c = this.speeder, M = meshesOf(tr), eye = this.eyeLocal || [c.x, c.y, c.z], dir = this.camF || c.fv, tube = this.tube;
    race.racers.forEach((r, i) => {
      if (r.player && hideOwn) return;
      const veh = isVehicle(r.craft), P = this.worldPose(veh ? this.modelPose(r.c, r.craft) : poseOf(r.c));
      const m = { id: `race:${r.id}`, mesh: 'speeder', tint: 0, ...P, fr: this.fr, burn: true, burnK: clamp(0.1 + 0.6 * c.thr + 0.5 * (c.boosting ? 1 : 0) + (c.ov > 0 ? 0.4 : 0), 0, 1.4), thrust: veh ? clamp(c.thr + 0.3 * (c.boosting ? 1 : 0), 0, 1.3) : c.thr, flash: r.graceT > 0 ? 0.3 : 0, noShadow: true };
      if (veh) {
        m.craft = r.craft;
        const sk = this.skids.get(r.id); m.skid = sk ? sk.t : 0; // (the skids: 0 down .. 1 stowed)
        const px = this.cam && this.fovRad ? screenLength(craftSpec(r.craft).length, v3.len(v3.sub(P.p, this.cam.p)) * 1000, this.fovRad) : 999;
        const lod = pickLod(px, this.lods.get(r.id) ?? 1, r.player);
        this.lods.set(r.id, lod); m.lod = lod; m.px = px; m.swivel = this.swivel.get(r.id) || null;
      }
      out.push(m);
    });
    // the tube's chunks in front of the camera, by distance
    const tanH = Math.tan(Math.min(1.5, (this.fovRad || 1.4) * 0.5 * 1.3)) + 0.15;
    let polys = 0, n = 0;
    const inClosed = !c.air && c.section === 'tube' && this.viewName !== 'show';
    // (the chunks in front of the camera, each at the level its distance asks; where the line folds on itself (a loop, a tower, a track that coils) a great many are in view at once, so over a
    // budget of polygons the farthest are taken down a level, and then left out, until it fits)
    const vis = [];
    for (const ch of M.chunks) {
      const cc = ch.anchor.c, dx = cc[0] - eye[0], dy = cc[1] - eye[1], dz = cc[2] - eye[2], d = Math.hypot(dx, dy, dz);
      if (d - ch.rad > FAR) continue;
      const fwd = dx * dir[0] + dy * dir[1] + dz * dir[2];
      if (fwd < -ch.rad - 30 || Math.sqrt(Math.max(0, d * d - fwd * fwd)) - ch.rad > Math.max(0, fwd + ch.rad) * tanH + 30) continue;
      const dd = Math.max(0, d - ch.rad * 0.55), lod = dd < LODS[0].to ? 0 : dd < LODS[1].to ? 1 : 2;
      vis.push({ ch, dd, lod, M3: chunkMesh(tr, ch.k, lod) });
    }
    const cost = (v) => v.M3.inner.length + (inClosed ? 0 : v.M3.outer.length);
    let total = 0; for (const v of vis) total += cost(v);
    if (total > POLY_BUDGET) {
      const far = vis.slice().sort((a, b) => b.dd - a.dd);
      for (const v of far) {
        if (total <= POLY_BUDGET) break;
        if (v.lod < 2) { total -= cost(v); v.lod = 2; v.M3 = chunkMesh(tr, v.ch.k, 2); total += cost(v); }
      }
      for (const v of far) { if (total <= POLY_BUDGET) break; total -= cost(v); v.M3 = null; }
    }
    for (const { ch, M3 } of vis) {
      if (!M3) continue;
      const cc = ch.anchor.c, P = this.worldPose({ p: cc, f: ch.anchor.T, r: ch.anchor.R, u: ch.anchor.U });
      out.push({ id: `race:${M3.name}`, mesh: 'built', poly: M3.inner, ...P, fr: this.fr, burn: false, noShadow: true, sun: 1, amb: 0.58 });
      polys += M3.inner.length; n++;
      // (the outside only where it can be seen: not while the player is in a closed tube)
      if (M3.outer.length && !inClosed) { out.push({ id: `race:${M3.name}_out`, mesh: 'built', poly: M3.outer, ...P, fr: this.fr, burn: false, noShadow: true, sun: 1, amb: 0.58 }); polys += M3.outer.length; }
    }
    // the lava under it, on a volcanic or hot world: glowing channels on the ground where the line runs high
    if (tr.hazardKind === 'lava') {
      for (const lv of lavaStrips(tr)) {
        const a = lv.anchor, d = Math.hypot(a[0] - eye[0], a[1] - eye[1], a[2] - eye[2]);
        if (d - lv.rad > FAR + 300) continue;
        const P = this.worldPose({ p: a, f: [1, 0, 0], r: [0, -1, 0], u: [0, 0, 1] });
        out.push({ id: `race:${lv.id}`, mesh: 'built', poly: lv.poly, ...P, fr: this.fr, burn: false, noShadow: true, sun: 1, amb: 0.9 });
      }
    }
    this.polys = polys; this.nChunks = n;
    // the ring gates, the next one lit
    const next = nextGate(race, this.player), nk = next ? next.k : -1, lit = race.phase === 'grid' ? (race.t > -1 ? 4 : Math.max(0, Math.min(3, Math.floor(3 - (-race.t - 1) * 1)))) : 0;
    this.nextK = nk; this.startLit = lit;
    for (const g of tr.gates) {
      const dx = g.x - eye[0], dy = g.y - eye[1], dz = g.z - eye[2], dg = Math.hypot(dx, dy, dz);
      if (dg > FAR + 400) continue;
      const done = this.player.gatesDone > 0 && nk >= 0 && g.k < nk && race.laps === 1, state = race.phase === 'grid' && g.k === 0 ? 'start' : g.k === nk ? 'next' : done ? 'done' : 'far', q = tube.tubeAt(g.s);
      const P = this.worldPose({ p: q.center, f: q.tangent, r: q.binormal, u: q.normal });
      out.push({ id: `race:gate${g.k}`, mesh: 'built', poly: gateMesh(tr, g.k, state, state === 'start' ? lit : 0), ...P, fr: this.fr, burn: false, noShadow: true, sun: 1, amb: 0.7 });
    }
    // the power-ups: a spinning crystal floating on the line, bobbing a little
    race.power.forEach((p, i) => {
      if (p.back > 0) return;
      const dx = p.p[0] - eye[0], dy = p.p[1] - eye[1], dz = p.p[2] - eye[2], d = Math.hypot(dx, dy, dz);
      if (d > 1100 || (dx * dir[0] + dy * dir[1] + dz * dir[2]) < -40) return;
      const q = tube.tubeAt(p.s), u = p.up, f = nrm(v3.sub(q.tangent, v3.mul(u, dot(q.tangent, u)))), r = v3.cross(f, u), bob = 0.45 * Math.sin(this.t * 2.2 + i * 1.7);
      const P = this.worldPose({ p: [p.p[0] + u[0] * bob, p.p[1] + u[1] * bob, p.p[2] + u[2] * bob], f, r, u });
      out.push({ id: `race:${p.id}`, mesh: 'built', poly: crystalMesh(p.kind), ...P, fr: this.fr, burn: false, noShadow: true, sun: 1, amb: 1 });
    });
    return out;
  }

  /** The streaks in the air: specks fixed inside the tube along the line ahead and about the craft, streaked along it (more and longer with the speed, the boost, the overcharge). */
  cues(cam, c, fx) {
    if (this.viewName === 'hood' && fx.streaks <= 0) return null;
    const lines = [], tube = this.tube, boost = fx.boostK, over = fx.overK || 0, vlen = Math.max(c.speed, 1), len = 0.026 * vlen * (1 + 0.55 * boost + 0.5 * over);
    const nStreak = Math.round(110 * fx.streaks * (1 + 0.5 * boost)), step = 4, k0 = Math.floor((c.s - 40) / step);
    const col = over > 0.3 ? [214, 160, 255] : boost > 0.3 ? [170, 210, 255] : [205, 218, 238];
    for (let n = 0, k = k0; n < nStreak && k < k0 + 60; k++) {
      const kk = ((k % 2000) + 2000) % 2000, s = k * step + hash(kk, 1, 51) * step;
      for (let j = 0; j < 2 && n < nStreak; j++, n++) {
        const q = tube.tubeAt(s), th = (hash(kk, j + 2, 52) - 0.5) * 2 * Math.min(Math.PI, q.span.half), rr = 0.15 + 0.78 * hash(kk, j + 5, 53), e = wallAt(q, th).off;
        const a = [q.center[0] + e[0] * rr, q.center[1] + e[1] * rr, q.center[2] + e[2] * rr], b = [a[0] - q.tangent[0] * len, a[1] - q.tangent[1] * len, a[2] - q.tangent[2] * len];
        lines.push({ a: toWorld(this.scene, this.fr, this.point(a)), b: toWorld(this.scene, this.fr, this.point(b)), c: col, w: (0.26 + 0.2 * boost + 0.2 * over) * (0.6 + 0.4 * hash(kk, j, 54)) });
      }
    }
    void FXFLECK;
    return { lines, puffs: [] };
  }

  // ───────── the HUD's numbers ─────────
  hudData() {
    const race = this.race, p = race.player, s = p.c, g = nextGate(race, p), L = lapOf(race, p), G = gateOf(race, p), tr = this.track;
    const out = { phase: race.phase, t: race.t, speed: s.speed, boost: s.boost, boosting: s.boosting, drifting: s.drifting, hull: s.hull, place: 1, of: 1, lap: L.lap, laps: L.laps, gate: G.k + 1, gates: G.of, practice: true, name: tr.name, kind: 'circuit', finished: p.finished, crash: s.crash, bestLap: p.bestLap, split: this.t - this.splitT < 3.5 ? this.split : null, splitAge: this.t - this.splitT, best: this.best, driftT: s.driftT, miniT: s.miniT, record: !!this.recordNew, msg: this.msgs.length ? this.msgs[this.msgs.length - 1] : null, go: race.phase === 'run' && race.t < 1.4, count: race.phase === 'grid' ? Math.ceil(-race.t) : null, result: race.result, now: this.t, hold: p.hold, tube: true, slope: s.slope, top: s.P.top, over: s.ov, overMax: s.ovTotal || POWER.over.time, section: s.section, air: s.air };
    if (g) { out.gateDist = Math.max(0, gateS(race, p.gatesDone) - s.sTotal); out.gateBearing = 0; }
    out.total = race.total; out.done = p.gatesDone;
    out.map = { track: tr, me: { x: s.x, y: s.y, z: s.z, g: tr.ground(s.x, s.y), psi: s.psi }, rivals: [], next: g ? g.k : -1, done: p.gatesDone, at: this.hint, mode: this.mapMode, view: chooseMapView(this.mapSetting, tr), cam3: this.cam3 };
    out.rivals = []; out.board = []; out.ahead = null;
    return out;
  }
}
/** v turned about the unit axis k by a (Rodrigues). */
function rot(v, k, a) { const c = Math.cos(a), s = Math.sin(a), d = dot(k, v) * (1 - c), x = v3.cross(k, v); return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d]; }
export { airOf, TUBEP };
