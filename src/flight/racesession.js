// A race as the flight shows it: the race itself (src/flight/race.js) on a track over a world's ground, the speed effects
// (src/flight/speedfx.js), and everything the renderer and the HUD are handed each frame: the camera (low and close behind,
// its field of view and shake and roll), the models (the speeders, the gates, the pylons and the markers along the line),
// the rocks, the ground lights, the streaks and dust, and the HUD's numbers. The pilot (src/ui/pilot-race.js) and the
// developer page both run one of these, so what's tested here is what's flown. Pure but for the clock it is given: no DOM.
import { v3, rotate } from './world3d.js';
import { fovOffset } from '../render/fov.js';
import { toWorld, dirToWorld } from './craft.js';
import { RACE, gridLead, newRace, stepRace, rank, nextGate, lapOf, gateOf, splitTo, bestOf, envOf, fmtTime, afterOn } from './race.js';
import { pylonsNear, markersNear, obstaclesNear, nearestPoint, TRACK } from './racetrack.js';
import { builtSource } from './gpu-track-src.js';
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
import { cardPlan } from '../vehicles/lod-plan.js';
import { renderScale } from '../render/ui.js';
import { newSkids, stepSkids, skidDrop } from '../vehicles/skids.js';
import { hasCockpit, markersOf, EYE_PITCH } from '../vehicles/cockpit.js';
import { boardOnModel } from '../vehicles/boarding.js';
import { feltFrame } from '../vehicles/floats.js';
import { newOccupants, occupantModels, controlsOf, interiorRacers } from './occupants.js';
import * as WM from './watermesh.js';
import { SMOKE, newSmoke, smokeRecord } from './race-smoke.js';
import { roguesNear, crestLine, rogueHeight } from './watersurface.js';
import { Kit, startLights } from './trackside.js';
import { waterFilePlacings } from './watertrack.js';

/** The trackside kit's pieces for a course file: one kit a course, its files fetched (lazily: only when a card frame first wants them) the first time a race on it draws. */
const kits = new Map();
const kitOf = (id, P) => { if (!kits.has(id)) kits.set(id, new Kit(P.ids, (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); }))); return kits.get(id); };

const D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** The views the camera button goes round: the cockpit (the camera at the eye of the Blender-made cockpit, src/vehicles/cockpit.js) is next to the chase, for the craft that has one. */
export const VIEWS = ['chase', 'cockpit', 'close', 'hood'];
/** The views a craft has: all of them, the cockpit only where the craft has one. */
export const viewsOf = (craft) => (hasCockpit(craft) ? VIEWS : VIEWS.filter((v) => v !== 'cockpit'));
const ROCK_TINT = { rocky: [150, 138, 124], icy: [200, 208, 222], metal_rich: [140, 142, 152], high_metal: [150, 146, 140], earth_like: [128, 120, 100], ammonia: [180, 176, 168] };
const DUST_TINT = { rocky: [176, 150, 122], icy: [220, 226, 236], metal_rich: [150, 146, 140], high_metal: [160, 150, 140], earth_like: [150, 135, 105], ammonia: [200, 196, 184] };

/** Beyond this far (m) a water course's gate, post or grid is drawn as its light model (a few polygons); a buoy at 0.63 of it. */
const LOD_M = 420;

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
    this.lead = o.lead ?? gridLead(); // (s the grid is held parked first, then boards: o.lead 0 for none)
    this.race = newRace(o.track, { name: o.name || 'You', practice: o.practice, rivals: o.rivals, fee: o.fee || undefined, venue: o.venue, laps: o.laps, difficulty: o.difficulty, seed: o.seed ?? 0, craft: this.craft, env: { g: o.body.g || 3.7, air: airOf(o.body) } });
    this.gpuTrack = false; this.gpuTune = undefined; this.trackHand = null; // (the track drawn by the card: the pilot sets gpuTrack each frame; src/flight/gpu-track.js)
    this.occ = newOccupants(o.seed ?? 0, o.pilot || (o.profile && o.profile.racePilot) || null); // (each racer's pilot, the cockpit's screens)
    this.race.auto = !!o.auto; // (a driver standing in for the player all along: the post-race autopilot then never gives control back)
    this.swivel = new Map(); this.lods = new Map(); // (each racer's thruster angles, rad by pivot; the level of detail it is drawn at, 0 full, 1 light)
    this.skids = new Map(); this.skidsOfC = new WeakMap(); // (each racer's skids: src/vehicles/skids.js; by the speeder too, for its drawn height)
    this.stepSkids(0);
    this.fx = newFx(); this.lag = newLag(); this.look = newLook();
    this.mapMode = o.mapMode || 'auto'; this.mapSetting = o.raceMap || 'auto'; this.cam3 = newCam3(); this.auto = !!o.auto; this.puffs = []; this.puffAcc = 0; this.t = 0; this.cam = null;
    this.msgs = []; this.best = bestOf(this.profile, o.track.id);
    this.split = null; this.splitT = -9; this.flash = null; this.travel = 0; this.hint = 0;
    this.input = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false };
    this.rockTint = ROCK_TINT[o.body.type] || [150, 140, 128]; this.dustTint = DUST_TINT[o.body.type] || [170, 150, 125];
    this.events = [];
    this.out = null;
    if (o.track.water) { this.sea = o.track.water; this.race.env.t0 = o.scene.mt ?? this.sea.t0; this.sea.t0 = this.race.env.t0; this.sea.now = this.race.env.t0; this.wakes = new Map(); this.rogueSeen = new Set(); this.spray = []; this.sprayAcc = 0; this.rockTint = [118, 120, 122]; this.dustTint = [226, 236, 244]; this.lastSplash = new Map(); }
  }
  get player() { return this.race.player; }
  get speeder() { return this.race.player.c; }

  /** One frame: the race a step on the player's input, the effects, the dust. Returns the race's events. */
  /** The parked grid before the count (RACE.park, then the boarding up to the lights, gridLead s in all): the race's own clock waits, nobody moves. True while it holds. */
  holdGrid(dt) {
    if (this.lead == null) this.lead = gridLead();
    if (this.lead <= 0 || this.race.phase !== 'grid') return false;
    this.lead -= dt;
    return true;
  }
  step(dt, input, lookIn = null) {
    dt = clamp(dt, 0, 0.1);
    this.t += dt;
    // the look-around (the right stick, R3, the right mouse button): lookIn { x, y (through stickLook), behind }
    stepLook(this.look, dt, lookIn ? { x: lookIn.x, y: lookIn.y } : { x: 0, y: 0 }, !!(lookIn && lookIn.behind), this.viewName);
    this.input = input || this.input;
    if (this.sea) this.waterClock();
    const ev = this.holdGrid(dt) ? [] : stepRace(this.race, dt, this.input);
    this.events = ev.slice();
    const s = this.speeder;
    this.hint = nearestPoint(this.track, s.x, s.y, this.hint, 30).i;
    this.out = stepFx(this.fx, s, dt, { level: this.level, view: this.viewName, motionBlur: this.motionBlur, lookYaw: this.look.yaw, lookOff: offAxis(this.look) });
    this.travel += s.speed * dt; this.lastDt = dt;
    this.stepMap3(s, dt);
    for (const r of this.race.racers) if (isVehicle(r.craft)) { let a = this.swivel.get(r.id); if (!a) this.swivel.set(r.id, (a = {})); stepSwivel(r.craft, a, r.c.crash > 0 ? 0 : r.c.steer, dt); }
    this.stepSkids(dt);
    for (const e of ev) {
      if (e.type === 'gate') { this.split = splitTo(this.best, this.player); this.splitT = this.t; }
      if (e.type === 'lap') this.msgs.push({ t: this.t, text: `LAP ${e.lap} ${fmtTime(e.time)}` });
      if (e.type === 'missed') this.msgs.push({ t: this.t, text: 'MISSED THE GATE: TURN BACK', bad: true });
      if (e.type === 'respawn') this.msgs.push({ t: this.t, text: e.hold ? `BACK AT THE LAST GATE: HELD ${e.hold} S` : 'BACK ON THE LINE', bad: !!e.hold });
      if (e.type === 'fell') this.msgs.push({ t: this.t, text: e.kind === 'lava' ? 'LAVA: +4 S' : e.kind === 'chasm' ? 'INTO THE CHASM: +4 S' : 'OFF THE DECK: +4 S', bad: true });
      if (e.type === 'fork') this.msgs.push({ t: this.t, text: e.branch ? 'GROUND ROUTE' : 'DECK ROUTE' });
      if (e.type === 'knock' && e.impact > 25) this.msgs.push({ t: this.t, text: e.kind === 'rock' ? 'ROCK' : 'KNOCKED', bad: true });
      if (e.type === 'autopilot') this.msgs.push({ t: this.t, text: 'AUTOPILOT: STEER OR THROTTLE TO TAKE OVER' });
      if (e.type === 'takeback') this.msgs.push({ t: this.t, text: 'YOU HAVE CONTROL' });
    }
    if (this.msgs.length > 6) this.msgs.splice(0, this.msgs.length - 6);
    if (s.landing && s.landing.t !== this.lastLand) { this.lastLand = s.landing.t; if (s.landing.air > 0.35) this.msgs.push({ t: this.t, text: `AIR ${s.landing.air.toFixed(1)} S` }); }
    this.passes(s);
    if (this.sea) { this.sea.now = this.race.env.t0 + s.t; this.sprayStep(dt); this.rogueWarn(s); } else this.dust(dt);
    this.smokeEmit(dt);
    return this.events;
  }
  /** Each Blender-made racer's skids a step on: down on the grid, up from the lights, down again after the finish (src/vehicles/skids.js); the knock radius without the skids' boxes while they are stowed. */
  stepSkids(dt) {
    const go = this.race.phase !== 'grid';
    for (const r of this.race.racers) {
      if (!isVehicle(r.craft)) continue;
      let k = this.skids.get(r.id);
      if (!k) { k = newSkids(r.craft); this.skids.set(r.id, k); this.skidsOfC.set(r.c, k); }
      stepSkids(k, dt, { go, untilGo: this.race.phase === 'grid' ? Math.max(0, this.lead || 0) - this.race.t : null, finished: r.finished != null && !(r.after && afterOn(this.race)), speed: r.c.speed, steer: r.c.steer, crash: r.c.crash > 0 }); // (a player handed to the autopilot after the line keeps flying)
      const sp = craftSpec(r.craft);
      r.c.radius = k.t >= 0.5 ? sp.radiusStowed : sp.radius;
    }
  }
  /** The sea's clock for this frame: the mission's time at the speeders' own clock (a water track: watertrack.js), so the swell under them is the swell the picture draws. */
  waterClock() {
    const s = this.speeder, mt = this.scene.mt;
    if (mt != null) this.race.env.t0 = mt - s.t;
    this.sea.t0 = this.race.env.t0; this.sea.now = this.race.env.t0 + s.t;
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
  cycleView() { const V = viewsOf(this.craft); this.viewName = V[(V.indexOf(this.viewName) + 1) % V.length]; return this.viewName; }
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
    const k = this.skidsOfC.get(c), drop = k ? skidDrop(k, sp.hover) : 0; // (resting on its skids on the grid: the whole clearance lower)
    return { ...P, p: v3.add(P.p, v3.mul(v3.sub(v3.sub(at(A0), at(P)), v3.mul(A0.u, drop)), 0.001)) };
  }
  /**
   * What the cabin feels, for the things that float in it (src/vehicles/floats.js): gravity's up in the craft's own axes, the craft's acceleration (from its velocity a step to the next, smoothed) in them, and g.
   * (The vertical is the local one, the velocity the ground's own: the body-fixed frame the physics runs in.)
   */
  cabinOf(c) {
    const F = this.frame, A = F.attitude(c.x, c.y, c.psi, c.bank, c.pitch), up = F.dir(c.x, c.y);
    const vel = v3.add(v3.add(v3.mul(F.e1, c.vx), v3.mul(F.e2, c.vy)), v3.mul(up, c.vz || 0));
    return feltFrame(this.felt || (this.felt = {}), { up, vel, f: A.f, r: A.r, u: A.u, dt: this.lastDt ?? 0.016, t: this.t, g: this.race.env.g });
  }
  /** Body-fixed to the world: a model's p, f, r, u. */
  world(P) { const sc = this.scene, fr = this.fr; return { p: toWorld(sc, fr, P.p), f: dirToWorld(sc, fr, P.f), r: dirToWorld(sc, fr, P.r), u: dirToWorld(sc, fr, P.u) }; }

  // ───────── the dust it kicks up ─────────
  dust(dt) {
    const s = this.speeder, o = this.out, F = this.frame;
    // old ones age
    this.smokeAge(dt);
    for (let i = this.puffs.length - 1; i >= 0; i--) if (this.puffs[i].age > this.puffs[i].sLife) this.puffs.splice(i, 1);
    // new ones at the thrusters, as many as the ground, the speed and the slide ask
    const rate = 70 * o.dust * (s.crash > 0 ? 0 : 1);
    this.puffAcc += rate * dt;
    const cf = Math.cos(s.psi), sf = Math.sin(s.psi);
    while (this.puffAcc >= 1 && this.puffs.length < SMOKE.simCap) {
      this.puffAcc -= 1;
      const side = (Math.random() < 0.5 ? -1 : 1) * 1.25, g = this.track.ground(s.x - cf * 4, s.y - sf * 4);
      const x = s.x - cf * 4.2 - sf * side * -1, y = s.y - sf * 4.2 + cf * side * -1;
      void side;
      const spread = 4 + 6 * Math.min(1, s.speed / 120) + (s.drifting ? 5 : 0);
      this.puffs.push({ x, y, z: g + 0.6 + Math.random() * 0.8, vx: s.vx * 0.55 + (Math.random() - 0.5) * spread, vy: s.vy * 0.55 + (Math.random() - 0.5) * spread, vz: 1 + Math.random() * 3, age: 0, life: 0.7 + Math.random() * 0.9, r0: 0.7 + Math.random() * 0.7, a0: (s.drifting ? 0.5 : 0.34) * (0.6 + Math.random() * 0.4), up: 0.8, ...this.smokeOf('dust', s.drifting ? 1.2 : 1) });
    }
    void F;
  }
  /** What a puff keeps for the card's smoke (race-smoke.js): its kind, its longer life, its own radius and density, a seed for its noise. */
  smokeOf(kind, dens = 1, r = 1) { return newSmoke(kind, dens, r); }
  /** The puffs age: the sim's own motion (the old drag and rise) and, on top, the smoke's wind and extra slowing; the card's puff keeps on past the old one's life. */
  smokeAge(dt) {
    const w = this.wind || (this.wind = (() => { const a = hash(7, 13, 5) * Math.PI * 2; return [Math.cos(a), Math.sin(a)]; })());
    for (const q of this.puffs) {
      q.age += dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      const d = Math.exp(-(q.spray ? 0.9 : 1.6) * dt - SMOKE.drag[q.kind || 'dust'] * dt * (q.spray ? 0 : 1));
      q.vx = q.vx * d + w[0] * SMOKE.drift * dt; q.vy = q.vy * d + w[1] * SMOKE.drift * dt;
      if (q.spray) q.vz -= 11 * dt; else q.vz += (q.up || 1.2) * dt * (q.kind === 'exhaust' ? 0.8 : 1);
      if (q.age > q.life) q.vz *= Math.exp(-1.2 * dt); // (past the old puff's life it only billows and drifts)
    }
  }
  /** The engines' exhaust and the rivals' dust (the player's own dust is dust()): near craft only, fewer for the far ones. Both worlds. */
  smokeEmit(dt) {
    const me = this.speeder, P = this.puffs, rnd = Math.random, S = this.sea;
    this.race.racers.forEach((r) => {
      const c = r.c, d = Math.hypot(c.x - me.x, c.y - me.y);
      if (d > 180 && !r.player) return;
      const thin = r.player ? 1 : d > 90 ? 0.35 : 0.6, speedK = Math.min(1.2, c.speed / 110), cf = Math.cos(c.psi), sf = Math.sin(c.psi);
      const rate = (c.crash > 0 ? 0 : 1) * ((r.player ? 0 : (S ? 0 : 26 * speedK)) + 20 * thin * (0.4 + speedK) + (c.boosting ? 40 * thin : 0));
      r.smokeAcc = (r.smokeAcc || 0) + rate * dt;
      while (r.smokeAcc >= 1 && P.length < SMOKE.simCap) {
        r.smokeAcc -= 1;
        const lat = (rnd() < 0.5 ? -1 : 1) * 0.5, ex = c.x - cf * 3.4 - sf * lat, ey = c.y - sf * 3.4 + cf * lat;
        const dust = !r.player && !S && rnd() < 0.55, kind = dust ? 'dust' : 'exhaust';
        const z = (c.z ?? (S ? S.h(ex, ey, S.now) + 0.8 : this.track.ground(ex, ey) + 0.8)) + (dust ? 0.2 : 0.35);
        P.push({ x: ex, y: ey, z: dust ? this.track.ground(ex, ey) + 0.7 : z, vx: c.vx * 0.6 - cf * (1 + rnd() * 3) + (rnd() - 0.5) * 2, vy: c.vy * 0.6 - sf * (1 + rnd() * 3) + (rnd() - 0.5) * 2, vz: 0.5 + rnd() * 1.5, age: 0, life: 0.01, r0: 0.3, a0: 0, up: 0.6, ...this.smokeOf(kind, (r.player ? 1 : 0.8) * thin ** 0.3, dust ? 1 : 1), smokeOnly: true });
      }
    });
  }

  // ───────── the sea: spray, wakes, splashes, rogue swells ─────────
  /**
   * The water's particles: a rooster tail of spray off each of the player's thrusters (and a thinner one off the rivals near), thrown up and back and falling
   * to the sea; a splash where a craft comes down; the wake's points left on the water (drawn by cues() as the V of a wake and the white of the wash).
   */
  sprayStep(dt) {
    const P = this.puffs, S = this.sea, t = S.now, rnd = Math.random;
    this.smokeAge(dt);
    for (let i = P.length - 1; i >= 0; i--) { const q = P[i]; if (q.age > q.sLife || (q.spray && q.z < S.h(q.x, q.y, t) - 0.3) || (!q.spray && q.z < S.h(q.x, q.y, t) - 0.3)) P.splice(i, 1); }
    const me = this.speeder, storm = S.storm ? 1.5 : 1;
    this.race.racers.forEach((r, ri) => {
      const c = r.c, d = Math.hypot(c.x - me.x, c.y - me.y);
      if (d > 220 && !r.player) return;
      const cf = Math.cos(c.psi), sf = Math.sin(c.psi), speedK = Math.min(1.2, c.speed / 110), thin = r.player ? 1 : 0.28;
      // (the wake: a point every 3 m of travel, kept for 3.2 s)
      let W = this.wakes.get(r.id);
      if (!W) this.wakes.set(r.id, (W = []));
      const last = W[W.length - 1];
      if (!last || Math.hypot(last.x - c.x, last.y - c.y) > 3) W.push({ x: c.x - cf * 3.5, y: c.y - sf * 3.5, nx: -sf, ny: cf, t: S.now, k: Math.min(1, c.speed / 90) });
      while (W.length && S.now - W[0].t > 3.2) W.shift();
      // (the spray)
      const lowIn = c.wAir ? 0.2 : 1, rate = 95 * speedK * thin * lowIn * (c.crash > 0 ? 0 : 1) * (0.7 + 0.3 * storm) + (c.boosting ? 60 * thin : 0) + (c.drifting ? 50 * thin : 0);
      r.sprayAcc = (r.sprayAcc || 0) + rate * dt;
      while (r.sprayAcc >= 1 && P.length < 260) {
        r.sprayAcc -= 1;
        const side = rnd() < 0.5 ? -1 : 1, lat = side * (1.4 + rnd() * 0.8), back = 3.2 + rnd() * 1.5, x = c.x - cf * back - sf * lat, y = c.y - sf * back + cf * lat, spread = 2.5 + 3 * speedK;
        P.push({ x, y, z: S.h(x, y, t) + 0.5 + rnd() * 0.7, vx: c.vx * 0.5 - cf * (3 + rnd() * 5) + (rnd() - 0.5) * spread - sf * side * 1.6, vy: c.vy * 0.5 - sf * (3 + rnd() * 5) + (rnd() - 0.5) * spread + cf * side * 1.6, vz: 4 + rnd() * (5 + 5 * speedK), age: 0, life: 0.45 + rnd() * 0.7, r0: 0.28 + rnd() * 0.4, a0: 0.4 + rnd() * 0.3, spray: true, ...this.smokeOf('spray') });
      }
      // (a splash where it came down)
      if (c.landing && c.landing.t !== this.lastSplash.get(r.id) && c.landing.air > 0.18) {
        this.lastSplash.set(r.id, c.landing.t);
        const n = Math.min(70, Math.round(18 + Math.abs(c.landing.vn) * 3));
        for (let k = 0; k < n && P.length < 300; k++) { const a = rnd() * Math.PI * 2, v = 2 + rnd() * 6; P.push({ x: c.x, y: c.y, z: S.h(c.x, c.y, t) + 0.4, vx: c.vx * 0.5 + Math.cos(a) * v, vy: c.vy * 0.5 + Math.sin(a) * v, vz: 3 + rnd() * (3 + Math.abs(c.landing.vn) * 0.5), age: 0, life: 0.5 + rnd() * 0.8, r0: 0.45 + rnd() * 0.6, a0: 0.55, spray: true, ...this.smokeOf('spray', 1.1, 1.4) }); }
      }
      void ri;
    });
  }
  /** A rogue swell about to come through you: said once (the crest within 90 m ahead, across the course where you are). */
  rogueWarn(s) {
    const S = this.sea;
    if (!S.rogue) return;
    for (const q of roguesNear(S.rogue, s.x, s.y, S.now, 140)) {
      const v = -s.x * S.rogue.dir[1] + s.y * S.rogue.dir[0], key = `${q.k}`;
      void v;
      if (this.rogueSeen.has(key) || q.u < -30 || q.u > 130) continue;
      this.rogueSeen.add(key); if (this.rogueSeen.size > 40) this.rogueSeen.delete(this.rogueSeen.values().next().value);
      this.msgs.push({ t: this.t, text: 'ROGUE SWELL', bad: true });
    }
  }
  /** The sea's models: the buoys and light posts near, the grid's raft, the rogue swells' crests; each at the height of the water under it. */
  waterModels(out) {
    const tr = this.track, S = this.sea, s = this.speeder, t = S.now, night = this.nightNow(), F = this.frame;
    this.night = night;
    const at = (x, y, psi, extra = 0) => this.world({ ...this.attAt(x, y, psi), p: F.point(x, y, S.h(x, y, t) + extra) });
    const buoys = tr.buoys;
    for (let i = 0; i < buoys.length; i++) {
      const b = buoys[i], dx = b.x - s.x, dy = b.y - s.y;
      if (dx * dx + dy * dy > 1000 * 1000) continue;
      // (a far one is the light model; at night every mark glows, by day only the next gate's checkpoint towers)
      out.push({ id: `race:buoy${i}`, mesh: 'built', poly: WM.buoyMesh(b.style, dx * dx + dy * dy > LOD_M * LOD_M * 0.4 ? 1 : 0, b.style === 'check' ? night || b.gate === this.nextK : night, b.side), ...at(b.x, b.y, 0, 0.1 * Math.sin(t * 0.9 + i)), fr: this.fr, burn: false, noShadow: true, sun: 1 });
    }
    for (let i = 0; i < tr.posts.length; i++) {
      const b = tr.posts[i], dx = b.x - s.x, dy = b.y - s.y;
      if (dx * dx + dy * dy > 1150 * 1150) continue;
      out.push({ id: `race:post${i}`, mesh: 'built', poly: WM.postMesh(dx * dx + dy * dy > LOD_M * LOD_M ? 1 : 0), ...at(b.x, b.y, 0), fr: this.fr, burn: false, noShadow: true, sun: 1, ...(night ? {} : { amb: 0.9 }) });
    }
    const G = tr.grid;
    if (G && !(tr.file && this.gpuTrack) && Math.hypot(G.x - s.x, G.y - s.y) < 700) out.push({ id: 'race:grid', mesh: 'built', poly: WM.gridMesh(G.len, G.wid, Math.hypot(G.x - s.x, G.y - s.y) > 300 ? 1 : 0, this.startLit || 0), ...at(G.x, G.y, G.hd), fr: this.fr, burn: false, noShadow: true, sun: 1 });
    if (S.rogue) {
      const R = S.rogue, psi = Math.atan2(R.dir[1], R.dir[0]), v0 = Math.round((-s.x * R.dir[1] + s.y * R.dir[0]) / 90) * 90;
      for (const q of roguesNear(R, s.x, s.y, t, 700)) {
        if (q.u < -R.sigma * 4.5 || q.u > R.sigma * 1.8) { if (Math.abs(q.u) > 600) continue; }
        const c = crestLine(R, q.k, t, 0, 0), x = c.x + c.along[0] * v0, y = c.y + c.along[1] * v0, amb = S.h(x, y, t) - rogueHeight(R, x, y, t);
        out.push({ id: `race:rogue${q.k}`, mesh: 'built', poly: WM.crestMesh(R), ...this.world({ ...this.attAt(x, y, psi), p: F.point(x, y, amb) }), fr: this.fr, burn: false, noShadow: true, sun: 1 });
      }
    }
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
    const cockpit = this.viewName === 'cockpit' && hasCockpit(this.craft), lagView = cockpit ? 'cockpit' : 'chase'; // (the cockpit view: the eye in the craft, a head's little lag; a craft without one: the hood)
    const lagged = stepLag(this.lag, { f: P.f, r: P.r, u: P.u }, this.lastDt ?? 0.016, lagView, lagLevel, this.viewName);
    const hood = this.viewName === 'hood' || this.viewName === 'cockpit', show = this.viewName === 'show';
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
      // (showCam: { eye, look } in the craft's own frame (m: x fore, y starboard, z up from its origin), for the pictures of the cockpit and its pilot from beside them)
      if (this.showCam) { const at = (q) => v3.add(MP.p, v3.mul(v3.add(v3.add(v3.mul(MP.f, q[0]), v3.mul(MP.r, q[1])), v3.mul(MP.u, q[2])), 0.001)); eye = at(this.showCam.eye); look = at(this.showCam.look); }
    } else if (hood) {
      const sp = craftSpec(this.craft), MP = this.modelPose(s, this.craft);
      // (a Blender-made craft: the eye at its seat landmark, its origin's place and the craft's own axes; the slab's a hood's)
      const at = cockpit ? markersOf(this.craft).eye : sp && sp.seat; // (the cockpit's eye marker: the same point as the racer's seat landmark)
      const camAt = (q) => v3.add(MP.p, v3.mul(v3.add(v3.add(v3.mul(MP.f, q[0]), v3.mul(MP.r, q[1])), v3.mul(MP.u, q[2])), 0.001));
      eye = sp ? v3.add(MP.p, v3.mul(v3.add(v3.add(v3.mul(MP.f, at[0]), v3.mul(MP.r, at[1])), v3.mul(MP.u, at[2])), 0.001)) : v3.add(P.p, v3.add(v3.mul(P.f, 0.0011), v3.mul(P.u, 0.00085)));
      const lpe = lp + (cockpit ? EYE_PITCH : 0);
      look = v3.add(eye, v3.mul(v3.add(v3.add(v3.mul(dirH, Math.cos(lpe)), v3.mul(lagged.u, Math.sin(lpe))), v3.mul(lagged.u, cockpit ? 0 : 0.02)), 0.05)); // (the head turns: within its range; the cockpit view rests tipped down a little)
      if (cockpit && this.showCam) { eye = camAt(this.showCam.eye); look = camAt(this.showCam.look); } // (for the pictures: a camera of its own in the cockpit view, in the craft's frame)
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
    { // the camera in the track's own frame (x east, y north, z up over the sea's sphere), for the trackside pieces the card draws (propsHand)
      const eL = F.local(eye), upL = F.dir(eL[0], eL[1]), L = (v) => [v3.dot(v, F.e1), v3.dot(v, F.e2), v3.dot(v, upL)];
      this.camLocal = { eye: [eL[0], eL[1], (v3.len(eye) - R) * 1000], f: L(f), r: L(r2), u: L(upv), up: upL };
    }
    const sc = this.scene, fr = this.fr;
    const cam = { p: toWorld(sc, fr, eye), f: dirToWorld(sc, fr, f), r: dirToWorld(sc, fr, r2), u: dirToWorld(sc, fr, upv) };
    const sp = this.pose(s);
    const craft = { kind: 'speeder', fr, p: sp.p, v: v3.mul(v3.add(v3.mul(F.e1, s.vx), v3.mul(F.e2, s.vy)), 0.001), f: sp.f, r: sp.r, u: sp.u, spec: { clear: 0 }, mode: 'ground', throttle: s.thr, hull: s.hull, speedRover: 0 };
    this.cam = cam; this.fovRad = Math.min(2.5, fx.fov * D2R + fovOffset()); // (the race's own widening, on top of the FIELD OF VIEW setting's difference from the default: 0 at the default)
    this.eyeLocal = F.local(eye);
    const hud = this.hudData(), models = this.models(hood && !cockpit, cockpit, hud), rocks = this.rocks(), lamps = this.lamps();
    return { cam, fov: this.fovRad, models, track: this.trackHand || undefined, props: this.propsHand(cam), rocks, lamps, speedCues: this.cues(cam, s, fx), craft, post: { blur: fx.blur, caK: fx.caK, vig: fx.vig, flash: fx.flash }, fx, hud };
  }
  /**
   * What the card draws of a course made from a file (trackside.js): the placings, the camera and the sun in the track's frame, the swell, the start's lights. Null until the kit's files are in
   * (they are fetched the first card frame that wants them), on a course without a file, or where the card does not draw the track (the processor draws the gates as it always did).
   */
  propsHand(cam) {
    const tr = this.track, S = this.sea, L = this.camLocal;
    if (!tr.file || !this.gpuTrack || !L) return null;
    const P = waterFilePlacings(tr.file);
    if (!P) return null;
    const kit = this.kit || (this.kit = kitOf(tr.file, P));
    if (typeof fetch === 'function') kit.start();
    if (!kit.ready()) return null;
    const F = this.frame, night = this.nightNow(), d = v3.norm(v3.mul(cam.p, -1)), W3 = (v) => dirToWorld(this.scene, this.fr, v), sun = [v3.dot(d, W3(F.e1)), v3.dot(d, W3(F.e2)), v3.dot(d, W3(L.up))];
    return { id: tr.file, P, kit, eye: L.eye, f: L.f, r: L.r, u: L.u, sun, sunK: night ? 0.12 : 1, amb: night ? 0.3 : 0.42, lit: startLights(this.race.phase, this.race.t, RACE.countdown), arm: 0, sea: (x, y) => S.h(x, y, S.now) };
  }
  models(hideOwn, cockpitView = false, hud = null) {
    const out = [], tr = this.track, race = this.race;
    // (the track's small pieces (gates, buoys, pylons, chevrons) go to the card as models whose meshes the card keeps for the race; a built raceway's deck chunks are handed over by builtModels)
    this.trackHand = this.gpuTrack ? { key: tr, kind: tr.built ? 'built' : tr.water ? 'water' : 'ground', chunks: [], cpu: () => [] } : null;
    const occ = []; // (the hulls first: the inside goes to the nearest few rivals only, which the pictures' lengths say)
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
        // (the card's own: three levels by how far each strays from the full model against half a pixel of the real picture, crossfaded by a dither; lod-plan.js. m.lod stays the processor's)
        m.lodPlan = this.cam && this.fovRad ? cardPlan(r.craft, v3.len(v3.sub(P.p, this.cam.p)) * 1000, (160 / Math.tan(this.fovRad / 2)) * renderScale()) : null;
        m.swivel = this.swivel.get(r.id) || null;
        const sk = this.skids.get(r.id); m.skid = sk ? sk.t : 0; // (the skids: 0 down .. 1 stowed)
        boardOnModel(m, sk); // (the orb's doors, wing tips, chair and side jets: src/vehicles/boarding.js)
      }
      out.push(m);
      if (veh) occ.push({ r, c, m });
    });
    const inner = interiorRacers(occ.map(({ r, m }) => ({ id: r.id, px: m.px, player: r.player, craft: r.craft })));
    // the cockpit and the pilot seated in it (src/flight/occupants.js): from outside the light level, in the cockpit view the full one with live screens
    for (const { r, c, m } of occ) out.push(...occupantModels({ O: this.occ, r, ctl: controlsOf(c, r.player ? this.input : null, m.skid), look: this.look, cockpit: cockpitView, cabin: r.player && cockpitView ? this.cabinOf(c) : null, close: this.viewName === 'show' && !!(this.showCam && this.showCam.close), hud: r.player && (cockpitView || this.viewName === 'show' && !!(this.showCam && this.showCam.close)) ? { ...hud, top: hud.top ?? c.P.top } : null, t: this.t, px: m.px, interior: inner.has(r.id) }, m));
    // the gates ahead (and the one behind), the next lit
    const next = nextGate(race, this.player), nk = next ? next.k : -1, lit = race.phase === 'grid' ? (race.t > -1 ? 4 : Math.max(0, Math.min(3, Math.floor(3 - (-race.t - 1) * 1)))) : 0;
    this.nextK = nk; this.startLit = lit; // (the water course's marks: the next gate's checkpoint towers glow, the grid's start lights)
    const near = (g) => Math.hypot(g.x - this.speeder.x, g.y - this.speeder.y) < 3200;
    for (const g0 of tr.gates) {
      if (tr.file && this.gpuTrack) break; // (a course from a file: its gates are the kit's pieces, drawn by the card: trackside.js)
      for (const alt of g0.alt ? [false, true] : [false]) {
        const g = alt ? { ...g0.alt, k: g0.k } : g0;
        if (!near(g)) continue;
        const done = this.player.gatesDone > 0 && nk >= 0 && g.k < nk;
        const state = race.phase === 'grid' && g.k === 0 ? 'start' : g.k === nk ? 'next' : done ? 'done' : 'far';
        const P = this.world({ ...this.attAt(g.x, g.y, g.hd), p: this.frame.point(g.x, g.y, tr.water ? this.sea.h(g.x, g.y, this.sea.now) : g.g) });
        const built = tr.built && g.style && g.style !== 'ground', gl = Math.hypot(g.x - this.speeder.x, g.y - this.speeder.y) > LOD_M ? 1 : 0, wpoly = tr.water ? (g.style === 'ring' ? WM.ringGateMesh(state, state === 'start' ? lit : 0, gl) : WM.archGateMesh(state, state === 'start' ? lit : 0, gl, g.role || 'check')) : null;
        out.push({ id: `race:gate${g.k}${alt ? 'b' : ''}`, mesh: built || wpoly ? 'built' : 'gate', ...(built ? { poly: builtGateMesh(tr, g0, state, state === 'start' ? lit : 0, alt) } : wpoly ? { poly: wpoly } : {}), state, lit: state === 'start' ? lit : 0, ...P, fr: this.fr, burn: false, noShadow: true, sun: 1 });
      }
    }
    if (tr.built) { this.builtModels(out); return out; }
    if (tr.water) { this.waterModels(out); return out; }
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
    // (the processor's deck chunks, by distance and frustum; drawn here as ever, and where the card was handed the track (gpuTrack) only if the card cannot draw it: src/flight/gpu-track.js)
    const deckModels = (into) => {
      let n = 0;
      for (const c of M.chunks) {
        const d = seen(c.ax, c.ay, c.rad);
        if (d < 0) continue;
        const near = Math.hypot(c.ax - s.x, c.ay - s.y) - c.rad < 420, poly = near ? (night ? c.nearNight : c.near) : night ? c.farNight : c.far;
        const P = this.world({ ...this.attAt(c.ax, c.ay, c.hd), p: this.frame.point(c.ax, c.ay, c.az) });
        into.push({ id: `race:deck${c.id}`, mesh: 'built', poly, ...P, fr: this.fr, burn: false, noShadow: true, sun: 1 });
        n++;
      }
      return n;
    };
    if (this.gpuTrack) this.trackHand = { key: tr, kind: 'built', chunks: builtSource(tr).chunks, eye: [eye[0], eye[1], s.z], fwd: null, pose: (ch) => this.world({ ...this.attAt(ch.pose.ax, ch.pose.ay, ch.pose.hd), p: this.frame.point(ch.pose.ax, ch.pose.ay, ch.pose.az) }), fr: this.fr, night, tune: this.gpuTune, slot: out.length, cpu: () => { const o = []; deckModels(o); return o; } };
    else nChunks = deckModels(out);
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
      if (o.kind === 'dome' || o.kind === 'leg' || o.box) continue; // (the settlement draws itself; so does a rig's column)
      const g = tr.water ? 0 : (o.g ?? tr.ground(o.x, o.y)), rad = o.r * 1.15;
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
      lines.push({ a: W3(x, y, g), b: W3(x - dirx * flen * (big ? 1.4 : 1), y - diry * flen * (big ? 1.4 : 1), g + 0.02), c: this.sea ? (big ? [255, 255, 255] : [208, 226, 240]) : big ? [255, 235, 200] : [225, 205, 175], w: big ? 0.62 : 0.4 });
      nfl++;
    }
    // the wakes (the sea): the V of each craft's wash and the white of its path, fading into the water over three seconds
    if (this.sea) {
      const S = this.sea, sea = [24, 62, 108];
      for (const [id, Wk] of this.wakes) {
        const r = this.race.racers.find((q) => q.id === id), close = r && (r.player || Math.hypot(r.c.x - s.x, r.c.y - s.y) < 200);
        if (!close || Wk.length < 2) continue;
        for (let i = 1; i < Wk.length; i++) {
          const a = Wk[i - 1], b = Wk[i], age = S.now - b.t, f = Math.max(0, 1 - age / 3.2), mixc = (c0) => c0.map((v, k) => Math.round(sea[k] + (v - sea[k]) * f)), ha = S.h(a.x, a.y, S.now) + 0.12, hb = S.h(b.x, b.y, S.now) + 0.12;
          lines.push({ a: W3(a.x, a.y, ha), b: W3(b.x, b.y, hb), c: mixc([236, 244, 250]), w: 0.5 * b.k + 0.15 });
          for (const sd of [-1, 1]) { const da = (1.5 + (S.now - a.t) * 2.2) * sd, db = (1.5 + age * 2.2) * sd; lines.push({ a: W3(a.x + a.nx * da, a.y + a.ny * da, ha), b: W3(b.x + b.nx * db, b.y + b.ny * db, hb), c: mixc([200, 222, 238]), w: 0.4 * b.k + 0.1 }); }
        }
      }
    }
    // the dust: soft puffs behind, swelling as they fade
    const dc = this.dustTint;
    // (the card's smoke: each puff's state from race-smoke.js, lit by the star; the processor draws the puffs as before, those still inside their old life)
    const p0 = W3(s.x, s.y, s.z ?? 0), bc = this.body.c || [0, 0, 0], up = v3.norm(v3.sub(p0, bc)), L = v3.norm(v3.mul(p0, -1));
    const sun = { dir: L, k: Math.min(1, Math.max(0.05, v3.dot(L, up) * 3 + 0.25)) };
    for (const q of this.puffs) {
      const k = q.age / q.life, rec = smokeRecord(q, dc), p = W3(q.x, q.y, q.z), sm = rec && { p, ...rec };
      if (q.smokeOnly || k >= 1) { if (sm) puffs.push({ p, r: 0, c: dc, a: 0, sm }); continue; } // (an exhaust puff or a puff past its old life: the card's only)
      puffs.push({ p, r: q.r0 + q.age * (q.spray ? 0.8 : 2.4), c: dc, a: q.a0 * Math.pow(1 - k, q.spray ? 0.8 : 1.3), sm });
    }
    return { lines, puffs, sun };
  }

  // ───────── the HUD's numbers ─────────
  hudData() {
    const race = this.race, p = race.player, s = p.c, g = nextGate(race, p), L = lapOf(race, p), G = gateOf(race, p);
    // the arrow to the next gate: its bearing off the nose, and how far
    const out = { phase: race.phase, t: race.t, speed: s.speed, boost: s.boost, boosting: s.boosting, drifting: s.drifting, hull: s.hull, place: p.place, of: race.racers.length, lap: L.lap, laps: L.laps, gate: G.k + 1, gates: G.of, practice: race.practice, name: this.track.name, kind: this.track.kind, finished: p.finished, crash: s.crash, bestLap: p.bestLap, split: this.t - this.splitT < 3.5 ? this.split : null, splitAge: this.t - this.splitT, best: this.best, miniT: s.miniT, driftT: s.driftT, record: !!this.recordNew, count: race.phase === 'grid' && !(this.lead > 0) ? Math.ceil(-race.t) : null, go: race.phase === 'run' && race.t < 1.4, msg: this.msgs.length ? this.msgs[this.msgs.length - 1] : null, result: race.result, now: this.t };
    if (g) {
      const alt = g.alt && Math.hypot(g.alt.x - s.x, g.alt.y - s.y) < Math.hypot(g.x - s.x, g.y - s.y) ? g.alt : g; // (a fork's gate: the branch you are nearer)
      const dx = alt.x - s.x, dy = alt.y - s.y, bearing = Math.atan2(dy, dx) - s.psi;
      out.gateDist = Math.hypot(dx, dy); out.gateBearing = Math.atan2(Math.sin(bearing), Math.cos(bearing));
      out.gateRel = { x: dx, y: dy, z: alt.g + 9 - s.z };
    }
    out.total = race.total; out.done = p.gatesDone;
    out.auto = p.after ? p.after.mode : null; // (after the line: 'ai' while the autopilot drives the player's speeder, 'player' once he has taken it back)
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
