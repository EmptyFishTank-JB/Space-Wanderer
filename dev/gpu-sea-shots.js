// The near sea's parity shots (dev/gpu-parity.html, tools/gpu-parity.mjs sea; tests/gpu-sea.test.mjs): the scenes where the processor draws the near sea (sea-draw.js SeaPass), each a
// frame of the flight renderer from a camera over the water, drawn twice from the same scene, camera and time: RENDERER on SOFTWARE (SeaPass) and on GPU (gpu-sea.js, `?gpusea=1`).
//   seaDay        Earth, 28 m over open water by day, the sun high, looking across the swell: the sea's texture, the sky's clouds in it, the horizon, the clouds' underside
//   seaHandoff    Earth 299 km up (and, in the parity page's handoff check, 301 km): where the near sea hands over to the far ocean
//   seaClouds     Earth under a cover of clouds: their underside over the sky, their shadows on the water and their reflection in it
//   seaGlint      the same low, the sun 5 degrees over the horizon ahead: the terminator's glint (the sun's column in the water, sunSoft's soft ending of the light)
//   seaStation   the ocean station's pads from the sea 34 m up, its hull, pads, tower and rig standing in the water
//   seaRace     a water race: the buoys on their sides, the gates, a rival, the speeder's wake and spray
//   seaNight    the same race at night: the racers' lamps' pools on the water, the lit buoys
//   seaCoast   Damian 1020's surveyed coast (the processor's own: the card must hand it back): the fallback
// A shot: { name, kind, why, t, scene, sky, opts(gpu) -> frame options without post }.
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { systemScene, advance, v3, rotate, fromBody } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';
import { skyFor } from '../src/render/sky.js';
import { seaMaskOf, wetFrac, texelOf, anchorsAt } from '../src/flight/sea.js';
import { bodyTexture, TEX_W } from '../src/render/celestial.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { RaceSession } from '../src/flight/racesession.js';
import { mavisAt } from '../src/space/authored.js';
import { coastFrame } from '../src/flight/coast.js';
import { oceanScene, place, IDLE } from './gpu-races-shots.js';

const D2R = Math.PI / 180;

/** A point alt km over a world where the star stands `sun` degrees over the horizon, the first open-water one on the circle round the star's axis (phi from phi0 by 7 degrees); null if none. */
function seaPoint(b, sun, alt, phi0 = 100, cloudy = false) {
  const Ld = v3.norm(v3.mul(b.c, -1)), side = v3.norm(v3.cross(Ld, [0, 0, 1])), third = v3.cross(Ld, side), e = sun * D2R, M = seaMaskOf(b), [e1, e2, ax] = b.basis;
  for (let k = 0; k < 52; k++) {
    const phi = (phi0 + k * 7) * D2R, dir = v3.add(v3.mul(side, Math.cos(phi)), v3.mul(third, Math.sin(phi)));
    const up = v3.norm(v3.add(v3.mul(Ld, Math.sin(e)), v3.mul(dir, Math.cos(e))));
    // (the point's own texel, and a ring of points 40 km round it: all open water)
    const at = (u) => { const nb = rotate(u, b.axis, -b.spin), [fu, fv] = texelOf(b, nb); void e1; void e2; void ax; return wetFrac(b, fu, fv, M); };
    const east = v3.norm(v3.cross(up, [0, 0, 1])), north = v3.cross(east, up), d = 40 / b.R;
    let wet = at(up) >= 1 && anchorsAt(b, rotate(up, b.axis, -b.spin), []).length === 1; // (one patch's sea: the card draws no band where two meet)
    for (let q = 0; q < 8 && wet; q++) { const a = (q / 8) * Math.PI * 2; wet = at(v3.norm(v3.add(up, v3.add(v3.mul(east, Math.cos(a) * d), v3.mul(north, Math.sin(a) * d))))) >= 1; }
    if (wet && cloudy) {
      // (under a good cover of the map's clouds: the sheet over the sky and the water's shadows)
      const tex = bodyTexture(b.b, b.texSeed), [fu, fv] = texelOf(b, rotate(up, b.axis, -b.spin));
      wet = !!tex.clouds && tex.clouds[Math.round(fv) * TEX_W + Math.round(fu)] > 170;
    }
    if (wet) return { up, phi: phi / D2R, p: v3.add(b.c, v3.mul(up, b.R + alt)) };
  }
  return null;
}
/** A camera at a point over the sea looking az degrees round from the star's side and pitch up. */
function lookFrom(b, pt, az, pitch) {
  const Ld = v3.norm(v3.mul(b.c, -1)), h = v3.norm(v3.sub(Ld, v3.mul(pt.up, v3.dot(Ld, pt.up)))), east = v3.cross(pt.up, h);
  const hz = v3.add(v3.mul(h, Math.cos(az * D2R)), v3.mul(east, Math.sin(az * D2R))), f = v3.norm(v3.add(v3.mul(hz, Math.cos(pitch * D2R)), v3.mul(pt.up, Math.sin(pitch * D2R))));
  return { p: pt.p, ...ortho(f, pt.up) };
}

/** The shots, built (the heavy setup once). */
export async function seaShots(data) {
  const out = [];
  const sol = getSystem(MW1_SEED, 'real:sol', data.space), sc = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt);
  advance(sc, sol.startMt);
  const sky = skyFor(MW1_SEED, sc.sys, data.space), earth = sc.byId.earth;
  const still = (name, kind, why, scene, skyOf, cam, t = 12.5) => {
    const s = { name, kind, why, t, scene, sky: skyOf, opts: () => ({ scene, sky: skyOf, cam, t, orbits: false, models: [], rocks: [], lamps: [], figures: false }) };
    out.push(s); return s;
  };
  // (a day point: the star 50 degrees up; a sunset one: 5 degrees, the camera looking toward it, over open water)
  const day = seaPoint(earth, 50, 0.028, 100), dusk = seaPoint(earth, 5, 0.028, 100), cloudy = seaPoint(earth, 35, 0.028, 100, true);
  if (day) still('seaDay', 'open', 'Earth, 28 m over open water by day (the star 50 degrees up), looking across the wind: the swell and the wind sea, the clouds mirrored in it, the horizon haze, the clouds\' underside over the sky', sc, sky, lookFrom(earth, day, 80, 3));
  // the handoff: the same eye over open water 299 km up (under the ground's own world's altitude: its mesh and the near sea's pass) and 301 km up (the far ocean's pass), looking 18 degrees down toward the horizon
  const high = seaPoint(earth, 40, 299, 100);
  if (high) {
    const at = (alt) => lookFrom(earth, { up: high.up, p: v3.add(earth.c, v3.mul(high.up, earth.R + alt)) }, 70, -18);
    const s = { name: 'seaHandoff', kind: 'high', why: 'Earth 299 km up over open water, looking 18 degrees below the horizon: just under the altitude (300 km) where the ground\'s own world hands over to the far ocean: the near sea\'s pass with the clouds\' sheet under the eye, the haze, the limb and the air\'s rim', t: 12.5, scene: sc, sky };
    s.opts = (gpu, alt = 299) => ({ scene: sc, sky, cam: at(alt), t: 12.5, orbits: false, models: [], rocks: [], lamps: [], figures: false });
    out.push(s);
  }
  if (cloudy) still('seaClouds', 'open', 'Earth, 28 m over open water under a good cover of its clouds (the star 35 degrees up): the clouds\' underside over the sky (the sheet 2 km up, lit by the sky and the sun, through the haze), their shadows on the water and their reflection in it', sc, sky, lookFrom(earth, cloudy, 60, 14));
  if (dusk) still('seaGlint', 'open', 'Earth, 28 m over open water at sunset (the star 5 degrees over the horizon), looking toward it: the glint\'s column on the water, the soft end of the sun\'s light (sunSoft), the terminator', sc, sky, lookFrom(earth, dusk, 8, 2));

  // the water race, and the ocean station: the course round the station, the camera over the sea
  const O = await oceanScene(data);
  if (O) {
    const tr = trackFromSpec(O.scene, { kind: 'water', shape: 'circuit', seed: 'a', baseId: O.base.id });
    const mkRace = (night, OO = O, trk = tr) => {
      const S = new RaceSession({ lead: 0, scene: OO.scene, body: OO.body, track: trk, name: 'You', rivals: 3, seed: 'v', craft: 'hover-racer', camLag: 0 });
      S.forceNight = night; // (null: by the star's height at the speeder)
      const at = trk.pts[Math.floor(trk.pts.length * 0.06)];
      place(S, at); S.step(0.016, IDLE); place(S, at);
      // (under way for a second and a half: the wake's points on the water, the spray's puffs, the lamps)
      for (let i = 0; i < 90; i++) S.step(1 / 60, { steer: 0, throttle: 1, brake: 0, boost: false, drift: false });
      S.lastDt = 0;
      return S;
    };
    const framed = (shot, S, gpu) => {
      S.gpuTrack = !!gpu; S.lastDt = 0;
      const v = S.view();
      return { scene: shot.scene, sky: shot.sky, cam: shot.cam ? shot.cam() : v.cam, fov: v.fov, t: shot.t, wt: 0, craft: null, models: [...(shot.extra ? shot.extra() : []), ...v.models], track: v.track, rocks: v.rocks, lamps: v.lamps || [], speedCues: v.speedCues, orbits: false, figures: false };
    };
    const mk = (name, kind, why, S, cam = null, extra = null, OO = O) => { const s = { name, kind, why, t: 20, scene: OO.scene, sky: OO.sky, session: S, cam, extra }; s.opts = (gpu) => framed(s, S, gpu); out.push(s); return s; };
    // the station: its model as the game lays it (the base's point, its own axes), the camera in its frame (m north, west, up)
    const b = O.base, body = O.body, P0 = v3.add(body.c, v3.mul(fromBody(body, b.nb), body.R + b.h)), f = fromBody(body, b.f), r = fromBody(body, b.r), u = fromBody(body, b.u);
    const pt = (q) => v3.add(P0, v3.mul(v3.add(v3.add(v3.mul(f, q[0]), v3.mul(r, q[1])), v3.mul(u, q[2])), 0.001));
    const stationModel = () => [{ mesh: 'oceanbase', lod: 0, p: P0, f, r, u, pad: null }];
    const camAt = (at, to) => { const P = pt(at), T = pt(to), d = v3.norm(v3.sub(T, P)); return { p: P, ...ortho(d, u) }; };
    const day1 = mkRace(false);
    mk('seaStation', 'station', 'the ocean station\'s pads from the sea 34 m up (the pad 2 approach): the hull, the pads and their paint and lights, the tower and the rig standing in the water, the swell round the skirt', day1, () => camAt([-60, 232, 34], [-161.2, 161.2, 6]), stationModel);
    mk('seaRace', 'race', 'a water race round the station, the speeder under way: the buoys on their sides, the ring and arch gates, the rivals, the wake\'s V and the spray over the water', day1);
    // (night: the scene at a mission time when the star is down at the station)
    let N = null;
    for (let k = 0; k < 80 && !N; k++) {
      const OO = await oceanScene(data, 3e6 + k * 2500), trk = trackFromSpec(OO.scene, { kind: 'water', shape: 'circuit', seed: 'a', baseId: OO.base.id });
      const S = mkRace(null, OO, trk);
      if (S.nightNow()) N = { OO, trk, S };
    }
    if (N) mk('seaNight', 'race', 'the same race at night (the star down at the station): the racers\' lamps\' pools on the water (the underglow and the headlamp), the lit buoys and gates, the swell in the starlight', mkRace(true, N.OO, N.trk), null, null, N.OO);
  }

  // Damian 1020's coast: a surveyed coast, which the card hands back to the processor (the shot is the fallback's)
  try {
    const at = mavisAt(MW1_SEED, data.space), msc = systemScene(MW1_SEED, at.systemId, data.space, 0);
    msc.wlead = 0; advance(msc, 0);
    const damian = msc.bodies.find((x) => x.b && x.b.authored === 'damian');
    if (damian) {
      const F = coastFrame(damian), up = v3.norm(rotate(F.n0, damian.axis, damian.spin)), pt = { up, p: v3.add(damian.c, v3.mul(up, damian.R + 0.03)) };
      still('seaCoast', 'coast', 'Damian 1020\'s surveyed coast, 30 m up over the reef\'s water: the swell shoaling and breaking over the bed, the surf (the processor\'s, which the card hands back)', msc, skyFor(MW1_SEED, msc.sys, data.space), lookFrom(damian, pt, 60, 2), 0);
    }
  } catch (e) { void e; }
  return out;
}
