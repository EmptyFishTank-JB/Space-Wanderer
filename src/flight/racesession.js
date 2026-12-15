// A race as the flight shows it: the race itself (src/flight/race.js) on a track over a world's ground, the speed effects
// (src/flight/speedfx.js), and everything the renderer and the HUD are handed each frame: the camera (low and close behind,
// its field of view and shake and roll), the models (the speeders, the gates, the pylons and the markers along the line),
// the rocks, the ground lights, the streaks and dust, and the HUD's numbers. The pilot (src/ui/pilot-race.js) and the
// developer page both run one of these, so what's tested here is what's flown. Pure but for the clock it is given: no DOM.
import { v3, rotate } from './world3d.js';
import { toWorld, dirToWorld } from './craft.js';
import { newRace, stepRace, rank, nextGate, lapOf, gateOf, splitTo, bestOf, envOf, fmtTime } from './race.js';
import { pylonsNear, markersNear, obstaclesNear, nearestPoint, TRACK } from './racetrack.js';
import { meshesOf, builtGateMesh } from './builtmesh.js';
import { BUILT } from './builttrack.js';
import { SPEEDER } from './speeder.js';
import { newFx, stepFx } from './speedfx.js';
import { TINTS } from './speedermesh.js';
import { newLag, stepLag } from './camlag.js';
import { newLook, stepLook, offAxis } from './racelook.js';
import { chooseMapView, newCam3, stepCam3, heightOf } from './racemap3d.js';
import { hash } from '../render/gfx.js';
import { craftSpec, isVehicle, chaseHint, stepSwivel, screenLength, pickLod } from '../vehicles/model.js';

const D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** The views the camera button goes round. */
export const VIEWS = ['chase', 'close', 'hood'];
const ROCK_TINT = { rocky: [150, 138, 124], icy: [200, 208, 222], metal_rich: [140, 142, 152], high_metal: [150, 146, 140], earth_like: [128, 120, 100], ammonia: [180, 176, 168] };
const DUST_TINT = { rocky: [176, 150, 122], icy: [220, 226, 236], metal_rich: [150, 146, 140], high_metal: [160, 150, 140], earth_like: [150, 135, 105], ammonia: [200, 196, 184] };

export class RaceSession {
  /**
   * o: { scene, body (the scene's body), track, name (the player's), practice, rivals, seed, level (SPEED EFFECTS 0..2), camLag (0..2), motionBlur (0..2), view,
   * profile (for the best times), fee, mission, craft (the player's: a vehicles/model.js id; 'placeholder' or none, the slab) }. The speeders are on the grid, the lights not yet on.
   */
  constructor(o) {
    this.scene = o.scene; this.body = o.body; this.track = o.track; this.frame = o.track.frame;
    this.fr = { kind: 'spin', id: o.body.id };
    this.level = o.level ?? 1; this.camLag = o.camLag ?? 1; this.motionBlur = o.motionBlur ?? 0;
    this.viewName = o.view || 'chase';
    this.profile = o.profile || null; this.mission = o.mission || null; this.fee = o.fee || 0;
    this.craft = isVehicle(o.craft) ? o.craft : 'placeholder';
    this.race = newRace(o.track, { name: o.name || 'You', practice: o.practice, rivals: o.rivals, fee: o.fee || undefined, venue: o.venue, difficulty: o.difficulty, seed: o.seed ?? 0, craft: this.craft, env: { g: o.body.g || 3.7, air: airOf(o.body) } });
    this.swivel = new Map(); this.lods = new Map(); // (each racer's thruster angles, rad by pivot; the level of detail it is drawn at, 0 full, 1 light)
    this.fx = newFx(); this.lag = newLag(); this.look = newLook();
    this.mapMode = o.mapMode || 'auto'; this.mapSetting = o.raceMap || 'auto'; this.cam3 = newCam3(); this.auto = !!o.auto; this.puffs = []; this.puffAcc = 0; this.t = 0; this.cam = null;
    this.msgs = []; this.best = bestOf(this.profile, o.track.id);
    this.split = null; this.splitT = -9; this.flash = null; this.travel = 0; this.hint = 0;
    this.input = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false };
    this.rockTint = ROCK_TINT[o.body.type] || [150, 140, 128]; this.dustTint = DUST_TINT[o.body.type] || [170, 150, 125];
    this.events = [];
    this.out = null;
  }
  get player() { return this.race.player; }
  get speeder() { return this.race.player.c; }

  /** One frame: the race a step on the player's input, the effects, the dust. Returns the race's events. */
  step(dt, input, lookIn = null) {
    dt = clamp(dt, 0, 0.1);
    this.t += dt;
    // the look-around (the right stick, R3, the right mouse button): lookIn { x, y (through stickLook), behind }
    stepLook(this.look, dt, lookIn ? { x: lookIn.x, y: lookIn.y } : { x: 0, y: 0 }, !!(lookIn && lookIn.behind), this.viewName);
    this.input = input || this.input;
    const ev = stepRace(this.race, dt, this.input);
    this.events = ev.slice();
    const s = this.speeder;
    this.hint = nearestPoint(this.track, s.x, s.y, this.hint, 30).i;
    this.out = stepFx(this.fx, s, dt, { level: this.level, view: this.viewName, motionBlur: this.motionBlur, lookYaw: this.look.yaw, lookOff: offAxis(this.look) });
    this.travel += s.speed * dt; this.lastDt = dt;
    this.stepMap3(s, dt);
    for (const r of this.race.racers) if (isVehicle(r.craft)) { let a = this.swivel.get(r.id); if (!a) this.swivel.set(r.id, (a = {})); stepSwivel(r.craft, a, r.c.crash > 0 ? 0 : r.c.steer, dt); }
    for (const e of ev) {
      if (e.type === 'gate') { this.split = splitTo(this.best, this.player); this.splitT = this.t; }
      if (e.type === 'lap') this.msgs.push({ t: this.t, text: `LAP ${e.lap} ${fmtTime(e.time)}` });
      if (e.type === 'missed') this.msgs.push({ t: this.t, text: 'MISSED THE GATE: TURN BACK', bad: true });
      if (e.type === 'respawn') this.msgs.push({ t: this.t, text: e.hold ? `BACK AT THE LAST GATE: HELD ${e.hold} S` : 'BACK ON THE LINE', bad: !!e.hold });
      if (e.type === 'fell') this.msgs.push({ t: this.t, text: e.kind === 'lava' ? 'LAVA: +4 S' : e.kind === 'chasm' ? 'INTO THE CHASM: +4 S' : 'OFF THE DECK: +4 S', bad: true });
      if (e.type === 'fork') this.msgs.push({ t: this.t, text: e.branch ? 'GROUND ROUTE' : 'DECK ROUTE' });
      if (e.type === 'knock' && e.impact > 25) this.msgs.push({ t: this.t, text: e.kind === 'rock' ? 'ROCK' : 'KNOCKED', bad: true });
    }
    if (this.msgs.length > 6) this.msgs.splice(0, this.msgs.length - 6);
    if (s.landing && s.landing.t !== this.lastLand) { this.lastLand = s.landing.t; if (s.landing.air > 0.35) this.msgs.push({ t: this.t, text: `AIR ${s.landing.air.toFixed(1)} S` }); }
    this.passes(s);
    this.dust(dt);
    return this.events;
  }
  /** Pylons and gates going by close, for the sound: an event for each that crossed the speeder's side this step (Doppler-style whooshes, panned to its side). */
  passes(s) {
    const seen = this.passSeen || (this.passSeen = new Map()), cf = Math.cos(s.psi), sf = Math.sin(s.psi), now = new Set();
    const near = this.track.built ? this.track.posts.filter((q) => Math.abs(q.x - s.x) < 90 && Math.abs(q.y - s.y) < 90).map((q) => ({ k: `${q.route}:${q.i}`, x: q.x, y: q.y, side: q.side })) : pylonsNear(this.track, this.hint, 70, 70);
    for (const q of near) {
      const key = `${q.k}:${q.side}`, dx = q.x - s.x, dy = q.y - s.y, along = dx * cf + dy * sf, lat = dx * sf - dy * cf; // (lat > 0: to starboard)
      now.add(key);
      const was = seen.get(key);
      seen.set(key, along);
      if (was != null && was > 0 && along <= 0 && Math.abs(lat) < 42 && s.speed > 30) this.events.push({ type: 'pass', side: Math.sign(lat) || 1, dist: Math.abs(lat), speed: s.speed });
    }
    for (const k of seen.keys()) if (!now.has(k)) seen.delete(k);
  }
  /** The 3D map's camera: eased to your heading, tilted by the track's height and the climb just ahead (racemap3d.js). */
  stepMap3(s, dt) {
    const tr = this.track, pts = tr.pts, n = pts.length, a = pts[this.hint % n], b = pts[(this.hint + 12) % n], fit = tr.kind === 'circuit' || heightOf(tr).extent <= 2600;
    stepCam3(this.cam3, dt, { psi: s.psi, climb: ((b.z ?? b.g ?? 0) - (a.z ?? a.g ?? 0)) }, tr, fit);
  }
  /** The RACE MAP key: the setting round auto, 2D, 3D. Returns the new one. */
  cycleMap() { const L = ['auto', '2d', '3d']; this.mapSetting = L[(L.indexOf(this.mapSetting) + 1) % 3]; return this.mapSetting; }
  cycleView() { this.viewName = VIEWS[(VIEWS.indexOf(this.viewName) + 1) % VIEWS.length]; return this.viewName; }
  setLevel(l) { this.level = l; }

  // ───────── the world's pose of a speeder ─────────
  /** A racer's body-fixed pose: p (km), the frame f, r, u, and the world's too. */
  pose(c, extra = 0) {
    const F = this.frame, A = F.attitude(c.x, c.y, c.psi, c.bank, c.pitch), p = F.point(c.x, c.y, c.z + extra);
    return { p, f: A.f, r: A.r, u: A.u };
  }
  /**
   * A craft's pose for drawing: the placeholder's is the speeder's own (its origin the middle of the hull); a Blender-made craft's origin is on
   * the ground under its skids, which it hovers its clearance over (the speeder's height), and it banks and pitches about its center of gravity.
   */
  modelPose(c, craft) {
    const sp = craftSpec(craft), P = this.pose(c);
    if (!sp) return P;
    const F = this.frame, A0 = F.attitude(c.x, c.y, c.psi, 0, 0), [cx, cy, cz] = sp.cog;
    const at = (A) => v3.add(v3.add(v3.mul(A.f, cx), v3.mul(A.r, cy)), v3.mul(A.u, cz));
    return { ...P, p: v3.add(P.p, v3.mul(v3.sub(at(A0), at(P)), 0.001)) };
  }
  /** Body-fixed to the world: a model's p, f, r, u. */
  world(P) { const sc = this.scene, fr = this.fr; return { p: toWorld(sc, fr, P.p), f: dirToWorld(sc, fr, P.f), r: dirToWorld(sc, fr, P.r), u: dirToWorld(sc, fr, P.u) }; }

  // ───────── the dust it kicks up ─────────
  dust(dt) {
    const s = this.speeder, o = this.out, F = this.frame;
    // old ones age
    for (const q of this.puffs) { q.age += dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.vx *= Math.exp(-1.6 * dt); q.vy *= Math.exp(-1.6 * dt); q.vz += (q.up || 1.2) * dt; }
    while (this.puffs.length && this.puffs[0].age > this.puffs[0].life) this.puffs.shift();
    // new ones at the thrusters, as many as the ground, the speed and the slide ask
    const rate = 70 * o.dust * (s.crash > 0 ? 0 : 1);
    this.puffAcc += rate * dt;
    const cf = Math.cos(s.psi), sf = Math.sin(s.psi);
    while (this.puffAcc >= 1 && this.puffs.length < 160) {
      this.puffAcc -= 1;
      const side = (Math.random() < 0.5 ? -1 : 1) * 1.25, g = this.track.ground(s.x - cf * 4, s.y - sf * 4);
      const x = s.x - cf * 4.2 - sf * side * -1, y = s.y - sf * 4.2 + cf * side * -1;
      void side;
      const spread = 4 + 6 * Math.min(1, s.speed / 120) + (s.drifting ? 5 : 0);
      this.puffs.push({ x, y, z: g + 0.6 + Math.random() * 0.8, vx: s.vx * 0.55 + (Math.random() - 0.5) * spread, vy: s.vy * 0.55 + (Math.random() - 0.5) * spread, vz: 1 + Math.random() * 3, age: 0, life: 0.7 + Math.random() * 0.9, r0: 0.7 + Math.random() * 0.7, a0: (s.drifting ? 0.5 : 0.34) * (0.6 + Math.random() * 0.4), up: 0.8 });
    }
    void F;
  }

  // ───────── what the renderer is handed ─────────
  /**
   * The frame's view: { cam (world km, f, r, u), fov (rad), models, rocks, lamps, speedCues, craft (for the renderer), post: the lens
   * effects (blur, caK, vig, flash), fx (the numbers), hud }.
   */
  view() {
    const s = this.speeder, F = this.frame, fx = this.out || stepFx(this.fx, s, 0.016, { level: this.level }), R = this.body.R;
    // the camera, in the body-fixed frame, from the speeder's lagged axes
    const P = this.pose(s), lagLevel = this.camLag === 0 ? 0 : Math.max(1, Math.min(2, this.camLag + (this.level >= 2 ? 1 : 0)));
    const lagged = stepLag(this.lag, { f: P.f, r: P.r, u: P.u }, this.lastDt ?? 0.016, 'chase', lagLevel, this.viewName);
    const hood = this.viewName === 'hood', show = this.viewName === 'show';
    const up0 = F.dir(s.x, s.y);
    let eye, look;
    // the look-around, on top of everything else: the way the camera looks round the speeder (lagged axes turned by the yaw), the pitch up or down
    const ly = this.look.yaw, lp = this.look.pitch, dirH = v3.add(v3.mul(lagged.f, Math.cos(ly)), v3.mul(lagged.r, Math.sin(ly)));
    if (show) {
      // (a three-quarter view from the front and starboard, for pictures of the model: not on the camera button's round)
      // (a Blender-made craft is half again the slab's size and its origin is on the ground: the view stands further off, about its center of gravity)
      const [a, b, c] = this.showAt || [6.2, 5.6, 2.3], sp = craftSpec(this.craft), MP = sp ? this.modelPose(s, this.craft) : P, k = sp ? 2.1 : 1, hz = sp ? sp.cog[2] : 0;
      eye = v3.add(MP.p, v3.add(v3.mul(MP.f, (a * k) / 1000), v3.add(v3.mul(MP.r, (b * k) / 1000), v3.mul(MP.u, (c * k + hz) / 1000))));
      look = v3.add(MP.p, v3.add(v3.mul(MP.f, -0.0005), v3.mul(MP.u, hz / 1000)));
    } else if (hood) {
      const sp = craftSpec(this.craft), MP = this.modelPose(s, this.craft);
      // (a Blender-made craft: the eye at its seat landmark, its origin's place and the craft's own axes; the slab's a hood's)
      eye = sp ? v3.add(MP.p, v3.mul(v3.add(v3.add(v3.mul(MP.f, sp.seat[0]), v3.mul(MP.r, sp.seat[1])), v3.mul(MP.u, sp.seat[2])), 0.001)) : v3.add(P.p, v3.add(v3.mul(P.f, 0.0011), v3.mul(P.u, 0.00085)));
      look = v3.add(eye, v3.mul(v3.add(v3.add(v3.mul(dirH, Math.cos(lp)), v3.mul(lagged.u, Math.sin(lp))), v3.mul(lagged.u, 0.02)), 0.05)); // (the head turns: within its range)
    } else {
      // (a Blender-made craft's chase landmark is a hint: half way from the slab's anchor, the speed-feel camera's pull-back and lowering on top)
      const ch = chaseHint(this.craft), back = (fx.back * ch.back) / 1000, up = (fx.up + ch.up) / 1000;
      // (an orbit about the speeder: the camera's distance and height as the effects have them, its elevation moved by the pitch, its bearing by the yaw)
      const rad = Math.hypot(back, up), el = Math.atan2(up, back) + lp;
      eye = v3.add(P.p, v3.add(v3.mul(dirH, -rad * Math.cos(el)), v3.mul(lagged.u, rad * Math.sin(el))));
      look = v3.add(P.p, v3.add(v3.mul(dirH, fx.ahead / 1000), v3.mul(lagged.u, 0.0011)));
    }
    // (never under the ground: the eye held over it)
    { const q = F.local(eye), g = (this.track.baseGround || this.track.ground)(q[0], q[1]), rr = v3.len(eye), want = R + (g + 1.3) / 1000; if (rr < want) eye = v3.mul(eye, want / rr); }
    eye = v3.add(eye, v3.add(v3.mul(lagged.r, fx.shake[0] / 1000), v3.add(v3.mul(lagged.u, fx.shake[1] / 1000), v3.mul(lagged.f, fx.shake[2] / 3000))));
    const f = v3.norm(v3.sub(look, eye));
    this.camDir = [v3.dot(f, F.e1), v3.dot(f, F.e2)];
    let upv = v3.norm(v3.sub(up0, v3.mul(f, v3.dot(up0, f))));
    const rr = v3.norm(v3.cross(f, upv));
    // the roll: the horizon leans with the bank (the camera's up turned about the way it looks)
    const roll = fx.roll + fx.rot;
    upv = v3.add(v3.mul(upv, Math.cos(roll)), v3.mul(rr, Math.sin(roll)));
    const r2 = v3.norm(v3.cross(f, upv));
    const sc = this.scene, fr = this.fr;
    const cam = { p: toWorld(sc, fr, eye), f: dirToWorld(sc, fr, f), r: dirToWorld(sc, fr, r2), u: dirToWorld(sc, fr, upv) };
    const sp = this.pose(s);
    const craft = { kind: 'speeder', fr, p: sp.p, v: v3.mul(v3.add(v3.mul(F.e1, s.vx), v3.mul(F.e2, s.vy)), 0.001), f: sp.f, r: sp.r, u: sp.u, spec: { clear: 0 }, mode: 'ground', throttle: s.thr, hull: s.hull, speedRover: 0 };
    this.cam = cam; this.fovRad = fx.fov * D2R;
    this.eyeLocal = F.local(eye);
    const models = this.models(hood), rocks = this.rocks(), lamps = this.lamps();
    return { cam, fov: fx.fov * D2R, models, rocks, lamps, speedCues: this.cues(cam, s, fx), craft, post: { blur: fx.blur, caK: fx.caK, vig: fx.vig, flash: fx.flash }, fx, hud: this.hudData() };
  }
  models(hideOwn) {
    const out = [], tr = this.track, race = this.race;
    race.racers.forEach((r, i) => {
      if (r.player && hideOwn) return;
      const c = r.c, veh = isVehicle(r.craft), P = this.world(veh ? this.modelPose(c, r.craft) : this.pose(c));
      const m = { id: `race:${r.id}`, mesh: 'speeder', tint: r.player ? 0 : 1 + ((i - 1) % (TINTS.length - 1)), ...P, fr: this.fr, burn: true, burnK: clamp(0.1 + 0.6 * c.thr + 0.5 * (c.boosting ? 1 : 0), 0, 1.3), thrust: veh ? clamp(c.thr + 0.3 * (c.boosting ? 1 : 0), 0, 1.3) : c.thr, flash: r.graceT > 0 ? 0.3 : 0, noShadow: false };
      if (veh) {
        // the craft, its level of detail by how long it is on the screen (a hysteresis: no flicker between), its thrusters as they swivel
        m.craft = r.craft;
        const px = this.cam && this.fovRad ? screenLength(craftSpec(r.craft).length, v3.len(v3.sub(P.p, this.cam.p)) * 1000, this.fovRad) : 999;
        const lod = pickLod(px, this.lods.get(r.id) ?? 1, r.player);
        this.lods.set(r.id, lod); m.lod = lod; m.px = px;
        m.swivel = this.swivel.get(r.id) || null;
      }
      out.push(m);
    });
    // the gates ahead (and the one behind), the next lit
    const next = nextGate(race, this.player), nk = next ? next.k : -1, lit = race.phase === 'grid' ? (race.t > -1 ? 4 : Math.max(0, Math.min(3, Math.floor(3 - (-race.t - 1) * 1)))) : 0;
    const near = (g) => Math.hypot(g.x - this.speeder.x, g.y - this.speeder.y) < 3200;
    for (const g0 of tr.gates) {
      for (const alt of g0.alt ? [false, true] : [false]) {
        const g = alt ? { ...g0.alt, k: g0.k } : g0;
        if (!near(g)) continue;
        const done = this.player.gatesDone > 0 && nk >= 0 && g.k < nk;
        const state = race.phase === 'grid' && g.k === 0 ? 'start' : g.k === nk ? 'next' : done ? 'done' : 'far';
        const P = this.world({ ...this.attAt(g.x, g.y, g.hd), p: this.frame.point(g.x, g.y, g.g) });
        const built = tr.built && g.style && g.style !== 'ground';
        out.push({ id: `race:gate${g.k}${alt ? 'b' : ''}`, mesh: built ? 'built' : 'gate', ...(built ? { poly: builtGateMesh(tr, g0, state, state === 'start' ? lit : 0, alt) } : {}), state, lit: state === 'start' ? lit : 0, ...P, fr: this.fr, burn: false, noShadow: true, sun: 1 });
      }
    }
    if (tr.built) { this.builtModels(out); return out; }
    // the pylons and the chevrons along the line
    for (const q of pylonsNear(tr, this.hint, 760, 90)) {
      const P = this.world({ ...this.attAt(q.x, q.y, q.hd), p: this.frame.point(q.x, q.y, q.g) });
      out.push({ id: `race:py${q.k}:${q.side}`, mesh: 'pylon', side: q.side, ...P, fr: this.fr, burn: false, noShadow: true });
    }
    for (const q of markersNear(tr, this.hint, 640, 40)) {
      const P = this.world({ ...this.attAt(q.x, q.y, q.hd), p: this.frame.point(q.x, q.y, q.g + 0.1) });
      out.push({ id: `race:ch${q.k}`, mesh: 'chevron', ...P, fr: this.fr, burn: false, noShadow: true });
    }
    return out;
  }
  attAt(x, y, psi) { return this.frame.attitude(x, y, psi); }

  /** Whether it is night at the track (the star low or down), from the sun's height at the speeder: the lamps' light pools are laid on the deck then. */
  nightNow() {
    if (this.forceNight != null) return !!this.forceNight;
    const P = this.world(this.pose(this.speeder)), d = v3.norm(v3.mul(P.p, -1));
    return v3.dot(P.u, d) < 0.1;
  }
  /**
   * A built track's models (src/flight/builtmesh.js): the deck's chunks by distance (the near level of detail close, the far one past 420 m), the hazards' strips, the ground's
   * chevrons; each chunk or strip only where it can be seen (in front of the camera, within 1.7 km): the deck, its pylons, rails and light posts are a few dozen models.
   */
  builtModels(out) {
    const tr = this.track, M = meshesOf(tr), s = this.speeder, eye = this.eyeLocal || [s.x, s.y], dir = (this.camDir || [Math.cos(s.psi), Math.sin(s.psi)]).slice(), night = this.nightNow();
    this.night = night;
    const tanH = Math.tan(Math.min(1.5, (this.fovRad || 1.4) * 0.5 * 1.25)) + 0.1, FAR = this.viewName === 'show' ? 7000 : 1700, dl = Math.hypot(dir[0], dir[1]), above = dl < 0.45; // (looking steeply down: no side to cull by)
    if (dl > 1e-6) { dir[0] /= dl; dir[1] /= dl; }
    const seen = (ax, ay, rad) => {
      const rx = ax - eye[0], ry = ay - eye[1], d = Math.hypot(rx, ry);
      if (d - rad > FAR) return -1;
      const fwd = rx * dir[0] + ry * dir[1], lat = Math.abs(-rx * dir[1] + ry * dir[0]);
      if (!above && (fwd < -rad - 25 || lat - rad > (fwd + rad) * tanH + 30)) return -1;
      return d;
    };
    let nChunks = 0;
    for (const c of M.chunks) {
      const d = seen(c.ax, c.ay, c.rad);
      if (d < 0) continue;
      const near = Math.hypot(c.ax - s.x, c.ay - s.y) - c.rad < 420, poly = near ? (night ? c.nearNight : c.near) : night ? c.farNight : c.far;
      const P = this.world({ ...this.attAt(c.ax, c.ay, c.hd), p: this.frame.point(c.ax, c.ay, c.az) });
      out.push({ id: `race:deck${c.id}`, mesh: 'built', poly, ...P, fr: this.fr, burn: false, noShadow: true, sun: 1 });
      nChunks++;
    }
    for (const h of M.hazards) {
      if (seen(h.ax, h.ay, h.rad) < 0) continue;
      const P = this.world({ ...this.attAt(h.ax, h.ay, h.hd), p: this.frame.point(h.ax, h.ay, h.az) });
      out.push({ id: `race:${h.id}`, mesh: 'built', poly: h.mesh, ...P, fr: this.fr, burn: false, noShadow: true, sun: 1 });
    }
    this.nChunks = nChunks;
    // the ground stretches' markers (a chevron every 100 m where the line is on the ground, as on the other tracks)
    for (const q of markersNear(tr, this.hint, 640, 40)) {
      const p = tr.pts[q.k];
      if (p.deck || p.gap) continue;
      const P = this.world({ ...this.attAt(q.x, q.y, q.hd), p: this.frame.point(q.x, q.y, q.g + 0.1) });
      out.push({ id: `race:ch${q.k}`, mesh: 'chevron', ...P, fr: this.fr, burn: false, noShadow: true });
    }
    for (const b of tr.branches || []) {
      for (let j = 2; j < b.pts.length - 2; j += 5) {
        const p = b.pts[j];
        if (p.deck || Math.hypot(p.x - s.x, p.y - s.y) > 640) continue;
        const P = this.world({ ...this.attAt(p.x, p.y, p.hd), p: this.frame.point(p.x, p.y, p.g + 0.1) });
        out.push({ id: `race:bch${j}`, mesh: 'chevron', ...P, fr: this.fr, burn: false, noShadow: true });
      }
    }
  }

  /** The rocks near the player: as the renderer's rock list (world km), standing on the ground. */
  rocks() {
    const s = this.speeder, tr = this.track, out = [];
    for (const o of obstaclesNear(tr, s.x, s.y, 900)) {
      if (o.kind === 'dome') continue; // (the settlement draws itself)
      const g = o.g ?? tr.ground(o.x, o.y), rad = o.r * 1.15;
      out.push({ p: toWorld(this.scene, this.fr, this.frame.point(o.x, o.y, g + rad * 0.4)), r: rad / 1000, seed: o.seed || 1, tint: this.rockTint });
      if (out.length >= 48) break;
    }
    return out.length ? out : null;
  }
  /** The lights thrown on the ground: the hover glow under each speeder close by (flickering), and the player's headlight. */
  lamps() {
    const out = [], t = this.t, down = (c) => { const P = this.world(this.pose(c)); return { P, d: v3.mul(P.u, -1) }; };
    const flick = (k) => 0.82 + 0.18 * Math.sin(t * 61 + k * 7) * Math.sin(t * 37 + k * 3) + 0.08 * hash(Math.floor(t * 30), k, 5);
    this.race.racers.forEach((r, i) => {
      const c = r.c; if (Math.hypot(c.x - this.speeder.x, c.y - this.speeder.y) > 420) return;
      const { P, d } = down(c);
      out.push({ p: v3.add(P.p, v3.mul(P.u, 0.0001)), d, range: 7 + 3 * clamp(c.speed / 150, 0, 1), k: 1.5 * flick(i) * (c.crash > 0 ? 0.2 : 1) });
    });
    const P = this.world(this.pose(this.speeder));
    out.push({ p: v3.add(P.p, v3.add(v3.mul(P.f, 0.0036), v3.mul(P.u, 0.0003))), d: v3.norm(v3.add(P.f, v3.mul(P.u, -0.2))), range: 150, k: 0.85 });
    return out;
  }

  /** The streaks in the air, the specks of ground going by and the dust, as plain data in the world (src/flight/speedcues.js). */
  cues(cam, s, fx) {
    const F = this.frame, lines = [], puffs = [], tr = this.track;
    if (this.viewName === 'hood' && fx.streaks <= 0) return null;
    const W3 = (x, y, z) => toWorld(this.scene, this.fr, F.point(x, y, z));
    const vlen = Math.max(s.speed, 1), dirx = s.vx / vlen, diry = s.vy / vlen, boost = fx.boostK;
    // the air: specks fixed in the world about the camera, streaked along the way it's going (more and longer with the speed and the boost)
    const camL = this.eyeLocal || [s.x, s.y];
    const nStreak = Math.round(90 * fx.streaks * (1 + 0.5 * boost)), S = 120;
    const cz = s.z + 3, len = 0.026 * vlen * (1 + 0.55 * boost);
    for (let i = 0; i < nStreak; i++) {
      const dx = ((hash(i, 1, 41) * S - camL[0]) % S + S) % S - S / 2, dy = ((hash(i, 2, 41) * S - camL[1]) % S + S) % S - S / 2, dz = (hash(i, 3, 41) - 0.38) * 26;
      const d2 = dx * dx + dy * dy;
      if (d2 < 36 || d2 > 3600) continue;
      const x = camL[0] + dx, y = camL[1] + dy, z = cz + dz;
      lines.push({ a: W3(x, y, z), b: W3(x - dirx * len, y - diry * len, z), c: boost > 0.3 ? [170, 210, 255] : [205, 218, 238], w: (0.26 + 0.2 * boost) * (1 - d2 / 4200) });
    }
    // the ground: specks on a lattice, streaked along the way too, ahead of the speeder and to either side
    const nf = Math.round(FXFLECK * fx.flecks), cell = 7, cx0 = Math.floor(s.x / cell), cy0 = Math.floor(s.y / cell), R = 14;
    let nfl = 0;
    const flen = 0.03 * vlen;
    for (let j = -R; j <= R && nfl < nf; j++) for (let i = -R; i <= R && nfl < nf; i++) {
      const gi = cx0 + i, gj = cy0 + j;
      if (hash(gi, gj, 77) > 0.5) continue;
      const x = (gi + hash(gi, gj, 78)) * cell, y = (gj + hash(gi, gj, 79)) * cell;
      const rx = x - s.x, ry = y - s.y, ahead = rx * dirx + ry * diry;
      if (ahead < -20 || ahead > 100 || Math.abs(-rx * diry + ry * dirx) > 46) continue;
      const g = tr.ground(x, y) + 0.08, big = hash(gi, gj, 80) > 0.82;
      lines.push({ a: W3(x, y, g), b: W3(x - dirx * flen * (big ? 1.4 : 1), y - diry * flen * (big ? 1.4 : 1), g + 0.02), c: big ? [255, 235, 200] : [225, 205, 175], w: big ? 0.62 : 0.4 });
      nfl++;
    }
    // the dust: soft puffs behind, swelling as they fade
    const dc = this.dustTint;
    for (const q of this.puffs) {
      const k = q.age / q.life;
      puffs.push({ p: W3(q.x, q.y, q.z), r: q.r0 + q.age * 2.4, c: dc, a: q.a0 * Math.pow(1 - k, 1.3) });
    }
    return { lines, puffs };
  }

  // ───────── the HUD's numbers ─────────
  hudData() {
    const race = this.race, p = race.player, s = p.c, g = nextGate(race, p), L = lapOf(race, p), G = gateOf(race, p);
    // the arrow to the next gate: its bearing off the nose, and how far
    const out = { phase: race.phase, t: race.t, speed: s.speed, boost: s.boost, boosting: s.boosting, drifting: s.drifting, hull: s.hull, place: p.place, of: race.racers.length, lap: L.lap, laps: L.laps, gate: G.k + 1, gates: G.of, practice: race.practice, name: this.track.name, kind: this.track.kind, finished: p.finished, crash: s.crash, bestLap: p.bestLap, split: this.t - this.splitT < 3.5 ? this.split : null, splitAge: this.t - this.splitT, best: this.best, miniT: s.miniT, driftT: s.driftT, record: !!this.recordNew, count: race.phase === 'grid' ? Math.ceil(-race.t) : null, go: race.phase === 'run' && race.t < 1.4, msg: this.msgs.length ? this.msgs[this.msgs.length - 1] : null, result: race.result, now: this.t };
    if (g) {
      const alt = g.alt && Math.hypot(g.alt.x - s.x, g.alt.y - s.y) < Math.hypot(g.x - s.x, g.y - s.y) ? g.alt : g; // (a fork's gate: the branch you are nearer)
      const dx = alt.x - s.x, dy = alt.y - s.y, bearing = Math.atan2(dy, dx) - s.psi;
      out.gateDist = Math.hypot(dx, dy); out.gateBearing = Math.atan2(Math.sin(bearing), Math.cos(bearing));
      out.gateRel = { x: dx, y: dy, z: alt.g + 9 - s.z };
    }
    out.total = race.total; out.done = p.gatesDone;
    // the minimap's data: the track (its line is flattened once, racemap.js), you, the rivals in their model's colors, the next gate, where on the line you are
    out.map = { track: this.track, me: { x: s.x, y: s.y, psi: s.psi }, rivals: race.racers.map((r, i) => (r.player ? null : { x: r.c.x, y: r.c.y, c: TINTS[1 + ((i - 1) % (TINTS.length - 1))] })).filter(Boolean), next: g ? g.k : -1, done: p.gatesDone, at: this.hint, mode: this.mapMode, view: chooseMapView(this.mapSetting, this.track), cam3: this.cam3 };
    out.map.me.z = s.z; out.map.me.g = s.ground; out.map.rivals.forEach((q, i) => { const rr = race.racers.filter((x) => !x.player)[i]; if (rr) q.z = rr.c.z; });
    out.rivals = race.racers.filter((r) => !r.player).map((r) => ({ name: r.name, place: r.place, gap: (r.c.speed >= 0 ? this.gapTo(r) : 0), finished: r.finished }));
    // the standings in order, for the little leaderboard
    out.board = race.racers.slice().sort((a, b) => a.place - b.place).map((r) => ({ name: r.player ? 'YOU' : r.name.split(' ')[0].toUpperCase(), place: r.place, you: r.player }));
    out.ahead = (() => { const a = race.racers.find((r) => r.place === p.place - 1); return a ? { name: a.name, gap: this.gapTo(a) } : null; })();
    return out;
  }
  /** How far behind (m, + ahead of the player) a racer is along the track, roughly. */
  gapTo(r) { const spacing = this.track.length / this.track.gates.length; return (this.progressOf(r) - this.progressOf(this.player)) * spacing; }
  progressOf(r) { const g = nextGate(this.race, r); if (!g) return this.race.total; const prev = this.track.gates[(g.k + this.track.gates.length - 1) % this.track.gates.length], d = Math.hypot(g.x - r.c.x, g.y - r.c.y), dp = Math.hypot(g.x - prev.x, g.y - prev.y); return r.gatesDone + 1 - clamp(d / Math.max(60, dp), 0, 1); }
}
const FXFLECK = 150;
export { TRACK, SPEEDER, envOf, rank };

/** How thick a body's air is (0..1) for the handling's drag and the wind, from the world's own record. */
export function airOf(body) {
  const a = body.atmosphere;
  if (!a) return 0;
  if (typeof a === 'number') return clamp(a, 0, 1);
  const p = a.pressure ?? a.density ?? a.bar ?? 0.3;
  return clamp(p / 2, 0, 1);
}
