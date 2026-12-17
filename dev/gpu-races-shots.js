// The races' parity shots (dev/gpu-parity.html, tools/gpu-parity.mjs races; tests/gpu-track.test.mjs): the race kinds' scenes, each a real session of the game
// (TubeSession, RaceSession on a generated tube, a built raceway, a water course round an ocean station, a ground circuit) put at a place on its track, and `opts(gpu, tune)` the
// flight renderer's frame options for it: with gpu false the session's own models (the processor's levels and budgets), with gpu true the track handed over for the card
// (session.gpuTrack: gpu-track.js; `tune` the card's reach and budgets, EQUAL_TUNE to make the same choices as the processor's). Nothing here is 320 x 180.
// A shot: { name, kind, why, t, scene, sky, session, opts(gpu, tune) -> frame options without post (the page adds the graphics settings) }.
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { systemScene } from '../src/flight/world3d.js';
import { skyFor } from '../src/render/sky.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { TubeSession } from '../src/flight/tubesession.js';
import { RaceSession } from '../src/flight/racesession.js';
import { neighbors } from '../src/space/galaxy.js';
import { basesIn } from '../src/space/ports.js';

export const IDLE = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false };

/** A session's frame options for a shot (the view, once: the camera and the clocks held, so the two ways see the same picture). */
export function framed(shot, S, gpu, tune) {
  S.gpuTrack = !!gpu; S.gpuTune = gpu ? tune : undefined; S.lastDt = 0;
  const v = S.view();
  return { scene: shot.scene, sky: shot.sky, cam: v.cam, fov: v.fov, t: shot.t, wt: 0, craft: null, models: v.models, track: v.track, rocks: v.rocks, lamps: v.lamps || [], orbits: false, figures: false, ...(shot.cues ? { speedCues: v.speedCues, vel: [0, 0, 0] } : {}) }; // (cues: the speeder's dust, sprays and streaks too, for the effects' scenes: dev/gpu-fx-shots.js)
}

/** Put a ground or built or water racer on a point of its line, facing along it, riding the deck, the ground or the sea. */
export function place(rs, pt, lat = 0) {
  const s = rs.speeder, tr = rs.track, hd = pt.hd;
  s.x = pt.x - Math.sin(hd) * lat; s.y = pt.y + Math.cos(hd) * lat; s.psi = hd;
  s.z = tr.water ? tr.water.h(s.x, s.y, 3e6) + (s.hover || 1.6) : (tr.surface ? tr.surface(s.x, s.y, pt.z + 3) : tr.ground(s.x, s.y)) + (s.hover || 1.6);
  s.vx = Math.cos(hd) * 60; s.vy = Math.sin(hd) * 60; s.vz = 0; s.air = false; s.deckZ = pt.deck ? pt.z : null;
  rs.player.hold = 0; rs.player.graceT = 3; if (rs.lag) rs.lag.q = null;
}

let OCEAN_AT = null; // (the system found, kept: only the scene is made again for another moment)
/** The ocean station's scene at mission time mt, found as the water tests find it: the first nearby system with one. */
export async function oceanScene(data, mt = 3e6) {
  if (!OCEAN_AT) {
    const { createInitialState } = await import('../src/sim/index.js');
    const st = createInitialState(data, { seed: 'ocean-station-tests' });
    for (const c of neighbors(st.space.galaxySeed, st.space.pos, 400, data.space)) {
      if (basesIn(st.space.galaxySeed, c.id, data.space).some((x) => x.ocean)) { OCEAN_AT = { seed: st.space.galaxySeed, id: c.id }; break; }
    }
  }
  if (!OCEAN_AT) return null;
  const scene = systemScene(OCEAN_AT.seed, OCEAN_AT.id, data.space, mt), base = scene.bases.find((b) => b.ocean);
  return { scene, base, body: scene.byId[base.bodyId], sky: skyFor(OCEAN_AT.seed, scene.sys, data.space) };
}

/** The shots, built (the heavy setup once). */
export async function raceShots(data) {
  const sys = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt), sky = skyFor(MW1_SEED, scene.sys, data.space);
  const base = scene.bases[0], body = scene.byId[base.bodyId], out = [];
  const mk = (kind, name, why, sc, sk, session) => { const o = { name, kind, why, t: 20, scene: sc, sky: sk, session }; o.opts = (gpu, tune) => framed(o, session, gpu, tune); out.push(o); return o; };

  // a generated tube: the floor of a closed glass-and-paneled straight, and a corkscrew (the frame rolls about the line)
  let tube = null, T = null;
  for (let k = 1; k < 24 && !T; k++) {
    const t = trackFromSpec(scene, { kind: 'tube', seed: `t${k}`, baseId: base.id });
    if (t && t.tube.pieces.some((q) => q.type === 'corkscrew') && t.tube.pieces.some((q) => q.type === 'straight' && !q.role && q.s1 - q.s0 > 100 && !q.open)) { T = t; tube = k; }
  }
  const mkTube = (name, why, s0, th, view = 'chase') => {
    const S = new TubeSession({ lead: 0, scene, body, track: T, craft: 'hover-racer', level: 1, camLag: 0, rivals: 2 });
    S.put(s0(S), th, 150, { view });
    for (let i = 0; i < 20; i++) S.step(1 / 60, IDLE);
    S.put(s0(S), th, 150, { view });
    S.step(1 / 60, IDLE);
    return mk('tube', name, why, scene, sky, S);
  };
  if (T) {
    const straight = T.tube.pieces.find((q) => q.type === 'straight' && !q.role && q.s1 - q.s0 > 100 && !q.open), ck = T.tube.pieces.find((q) => q.type === 'corkscrew');
    mkTube('tubeFloor', `a closed straight of the generated tube (seed t${tube}): the paneled walls, the light strips, the ring frames and the chevrons, the ring gate ahead, rivals on the line`, () => (straight.s0 + straight.s1) / 2 - 60, 0);
    mkTube('tubeCorkscrew', `the corkscrew of the same tube: the craft's up rolls about the line, the chunks' own frames turn with it; the outside parts left out inside the closed tube`, () => ck.s0 + (ck.s1 - ck.s0) * 0.42, 0);
  }

  // a settlement where it is day (the star well up): the built raceway and the circuit are better seen in daylight
  const dayBase = (kind, seed) => {
    for (const b of scene.bases) {
      const bd = scene.byId[b.bodyId], tr = trackFromSpec(scene, { kind, seed, baseId: b.id });
      if (!tr) continue;
      const S = new RaceSession({ lead: 0, scene, body: bd, track: tr, name: 'You', rivals: 3, seed: 'v', craft: 'hover-racer', camLag: 0 });
      if (!S.nightNow()) return { b, bd, tr };
    }
    return { b: base, bd: body, tr: trackFromSpec(scene, { kind, seed, baseId: base.id }) };
  };

  // a built raceway: the raised deck on its pylons, the lamps' posts, rails, a gate over it
  {
    const { bd, tr } = dayBase('built', 't1');
    const S = new RaceSession({ lead: 0, scene, body: bd, track: tr, name: 'You', rivals: 3, seed: 'v', craft: 'hover-racer', camLag: 0 });
    S.forceNight = false; place(S, tr.pts[10]); S.step(0.016, IDLE); place(S, tr.pts[10]);
    mk('built', 'builtRaceway', 'a built raceway: the 54 m deck with its markings, rails, light posts and pylons in 120 m chunks (near and far levels), the arch gate, the rivals on the deck', scene, sky, S);
    const N = new RaceSession({ lead: 0, scene, body: bd, track: tr, name: 'You', rivals: 3, seed: 'v', craft: 'hover-racer', camLag: 0 });
    N.forceNight = true; place(N, tr.pts[10]); N.step(0.016, IDLE); place(N, tr.pts[10]);
    mk('built', 'builtNight', 'the same raceway at night: the lamps\' light pools laid on the deck (the night chunks), the lit gate', scene, sky, N);
  }

  // a ground circuit: gates, the pylons and the chevrons along the line, rocks
  {
    const { bd, tr } = dayBase('circuit', 'g1');
    const S = new RaceSession({ lead: 0, scene, body: bd, track: tr, name: 'You', rivals: 3, seed: 'v', craft: 'hover-racer', camLag: 0 });
    place(S, tr.pts[Math.floor(tr.pts.length * 0.04)]); S.step(0.016, IDLE); place(S, tr.pts[Math.floor(tr.pts.length * 0.04)]);
    mk('ground', 'groundCircuit', 'a ground circuit: the gates, the pylons and chevrons along the line, the rocks (the ground itself is the processor\'s)', scene, sky, S);
  }

  // a water race: the course round an ocean station: buoys, the gates (ring and arch), the grid's raft, light posts
  {
    const O = await oceanScene(data);
    if (O) {
      const tr = trackFromSpec(O.scene, { kind: 'water', shape: 'circuit', seed: 'a', baseId: O.base.id });
      const S = new RaceSession({ lead: 0, scene: O.scene, body: O.body, track: tr, name: 'You', rivals: 3, seed: 'v', craft: 'hover-racer', camLag: 0 });
      S.forceNight = false;
      const at = tr.pts[Math.floor(tr.pts.length * 0.06)];
      place(S, at); S.step(0.016, IDLE); place(S, at);
      mk('water', 'waterRace', 'a water race round an ocean station: the lit buoys on their sides, the ring and arch gates, light posts, the grid\'s raft (the sea itself is the processor\'s)', O.scene, O.sky, S);
    }
  }
  return out;
}
