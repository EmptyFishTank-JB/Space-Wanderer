// The near ground's parity shots (dev/gpu-parity.html, tools/gpu-parity.mjs ground; tests/gpu-ground.test.mjs): the scenes where the processor draws the ground (render.js ground() and
// detail()), each a frame of the flight renderer drawn twice from the same scene, camera and time: RENDERER on SOFTWARE (the processor's ground) and on GPU with the near ground asked for
// (`?gpuground=1`: gpu-ground.js), at render scales 1 and 2.
//   groundRace      the built raceway on Mars by day: the deck on its pylons, a gate, the rivals, over the ground (the rocks along it)
//   groundSunset    Mars with the star 4 degrees over the horizon, looking toward it: the terminator (sunSoft's feathered end of the light) over the slopes, the long dark sides
//   groundPlants    Earth's high dry plateau, by day: the tufts, the shrubs and the trees over the ground, the herds (the processor's, laid in by depth)
//   groundDomes     Jezero Settlement's domes and pads on Mars by day, the ground leveled round them
//   groundRover     the rover among boulders and stones on Mars, the camera behind it
//   groundNight     the built raceway at night: the racers' lamps' pools on the ground, the lit gate, the stars' light on the slopes
//   groundHandoff   Mars 255 km up (under the 271 km where the ground's own world hands over to the world as a sphere): the coarse rings out to the horizon, the ball past them
//   groundCoast     Earth at a coast (a ring with sea in it: the card hands it back, the picture the processor's own): the fallback
// A shot: { name, kind, why, t, scene, sky, opts(gpu) -> frame options without post }.
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { systemScene, advance, v3, fromBody, atLatLon, relief, wetAt } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';
import { skyFor } from '../src/render/sky.js';
import { groundGrids, groundMemo } from '../src/flight/ground.js';
import { raceShots } from './gpu-races-shots.js';

const D2R = Math.PI / 180;

/** The point a body's ground is at (lat, lon radians), alt m over it: { up (world), nb (body-fixed), p, sun (the star's height over the horizon there, degrees) }. */
export function groundPoint(b, lat, lon, alt) {
  const nb = atLatLon(b, lat, lon), up = fromBody(b, nb), Ld = v3.norm(v3.mul(b.c, -1));
  return { up, nb, p: v3.add(b.c, v3.mul(up, b.R + relief(b, nb) + alt / 1000)), sun: Math.asin(Math.max(-1, Math.min(1, v3.dot(up, Ld)))) / D2R };
}
/** A camera at a ground point looking az degrees round from the star's side and pitch up. */
export function lookFrom(b, pt, az, pitch) {
  const Ld = v3.norm(v3.mul(b.c, -1)), h0 = v3.sub(Ld, v3.mul(pt.up, v3.dot(Ld, pt.up))), h = v3.norm(v3.len(h0) > 1e-6 ? h0 : [1, 0, 0]), east = v3.cross(pt.up, h);
  const hz = v3.add(v3.mul(h, Math.cos(az * D2R)), v3.mul(east, Math.sin(az * D2R))), f = v3.norm(v3.add(v3.mul(hz, Math.cos(pitch * D2R)), v3.mul(pt.up, Math.sin(pitch * D2R))));
  return { p: pt.p, ...ortho(f, pt.up) };
}
/** The first point on a lat/lon walk where the star stands `sun` degrees up (within a degree), with good ground (the check): a ground point alt m up. */
export function findSun(b, sun, alt, check = () => true, lat0 = 0.1) {
  for (let la = 0; la < 24; la++) {
    const lat = lat0 + (((la % 2) ? -1 : 1) * Math.ceil(la / 2) * 0.05);
    for (let k = 0; k < 144; k++) {
      const pt = groundPoint(b, lat, (k / 144) * Math.PI * 2, alt);
      if (Math.abs(pt.sun - sun) < 1 && check(pt)) return pt;
    }
  }
  return null;
}
/** The first high, dry ground (no sea and no river in any ring to the horizon: a plateau well over the rivers' height) on a living world with the star between lo and hi degrees up, alt m over it. */
export function findDry(b, lo, hi, alt, minRelief = 1.8) {
  for (let la = -60; la <= 60; la += 4) for (let ln = 0; ln < 360; ln += 4) {
    const pt = groundPoint(b, la * D2R, ln * D2R, alt);
    if (pt.sun < lo || pt.sun > hi || relief(b, pt.nb) < minRelief) continue;
    if (!wetAround(b, pt, alt / 1000)) return pt;
  }
  return null;
}
/** Whether any ring of the ground round a point holds water (a coast, a river): the card leaves such ground to the processor. */
export function wetAround(b, pt, alt = 0.02) {
  const grids = groundGrids(b, pt.nb, Math.max(0.0005, alt));
  return grids.some((g) => { const M = groundMemo(b, g, alt); return M.sea.some((x) => x) || M.river.some((x) => x); });
}

/** The shots, built (the heavy setup once). */
export async function groundShots(data) {
  const out = [];
  const sol = getSystem(MW1_SEED, 'real:sol', data.space), sc = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt);
  advance(sc, sol.startMt);
  const sky = skyFor(MW1_SEED, sc.sys, data.space), mars = sc.byId.mars, earth = sc.byId.earth;
  const still = (name, kind, why, scene, skyOf, cam, models = [], t = 12.5) => {
    const s = { name, kind, why, t, scene, sky: skyOf, opts: () => ({ scene, sky: skyOf, cam, t, orbits: false, models, rocks: [], lamps: [], figures: false }) };
    out.push(s); return s;
  };
  // the race shots: the built raceway on Mars by day and at night (their sessions, as the races' parity builds them; the track is the processor's in both frames: the ground alone differs)
  for (const r of await raceShots(data)) {
    if (r.name === 'builtRaceway') out.push({ ...r, name: 'groundRace', kind: 'race', why: 'the built raceway on Mars by day, the camera behind the rider: the deck on its pylons, the gate, the rivals, the ground and its rocks under and beside it', opts: () => r.opts(false) });
  }
  // sunset: the star 4 degrees up on Mars, looking toward it from 2 m up
  const dusk = findSun(mars, 4, 2);
  if (dusk) still('groundSunset', 'sunset', 'Mars, the star 4 degrees over the horizon, looking toward it from 2 m up: the terminator over the slopes (sunSoft\'s feathered end of the light), the long dark sides, the haze toward the star', sc, sky, lookFrom(mars, dusk, 12, 4));
  // night: Mars with the star 25 degrees under the horizon, a racer's lamps (its headlamp's cone ahead, the underglow's pool) the only light but the stars': the lamps' pools on the ground, the slopes' starlight floor
  const dark = findSun(mars, -25, 1.8, () => true, 0.2);
  if (dark) {
    const cam = lookFrom(mars, dark, 100, -5), lamp = (p, d, range, k) => ({ p, d, range, k });
    const lamps = [lamp(v3.add(cam.p, v3.mul(dark.up, -0.0004)), v3.norm(v3.add(cam.f, v3.mul(dark.up, -0.12))), 70, 1.1), lamp(v3.add(cam.p, v3.add(v3.mul(cam.f, 0.002), v3.mul(dark.up, -0.0012))), v3.mul(dark.up, -1), 10, 0.7)];
    const s = still('groundNight', 'night', 'Mars with the star 25 degrees under the horizon, 1.8 m up: a racer\'s headlamp (its cone ahead) and underglow (the pool under it) the only light but the stars\': the lamps\' pools on the ground by cone and range, the starlight floor on the slopes', sc, sky, cam);
    const base0 = s.opts; s.opts = () => ({ ...base0(), lamps });
  }
  // the vegetated world: Earth well inland, the star 45 degrees up (the plants, shrubs and trees; no water in any ring: the card draws it all)
  const inland = findDry(earth, 40, 65, 3);
  if (inland) still('groundPlants', 'living', 'Earth on a high dry plateau, the star well up, 3 m over the ground: the tufts, shrubs and trees (instances), the boulders and stones, the herds grazing (the processor\'s, laid into the frame by depth), the haze', sc, sky, lookFrom(earth, inland, 60, 6));
  // Jezero Settlement: the domes and pads, the camera 50 m south of the base looking at it, by day
  const base = sc.bases.find((b) => b.bodyId === 'mars');
  if (base) {
    const body = sc.byId[base.bodyId], P0 = v3.add(body.c, v3.mul(fromBody(body, base.nb), body.R + base.h)), f = fromBody(body, base.f), r = fromBody(body, base.r), u = fromBody(body, base.u);
    const pt = (q) => v3.add(P0, v3.mul(v3.add(v3.add(v3.mul(f, q[0]), v3.mul(r, q[1])), v3.mul(u, q[2])), 0.001));
    const P = pt([-190, 20, 12]), d = v3.norm(v3.sub(pt([0, 0, 6]), P));
    // (by day: the star above the base's horizon; the base's own time of day is the scene's)
    const day = v3.dot(fromBody(body, base.nb), v3.norm(v3.mul(body.c, -1))) > 0.2;
    still('groundDomes', 'base', `Jezero Settlement on Mars${day ? ' by day' : ''} from 190 m south and 12 m up: the domes and pads (the models' pass), the ground leveled round them and its rocks`, sc, sky, { p: P, ...ortho(d, u) }, [{ mesh: 'base', lod: 0, p: P0, f, r, u, pad: null }]);
  }
  // the rover among boulders: a point on Mars whose cells hold boulders, the rover (its model) 5 m ahead, the camera 6 m behind it and 2.5 m up
  const rv = findSun(mars, 35, 0.4, () => true, 0.3);
  if (rv) {
    const cam = lookFrom(mars, { ...rv, p: v3.add(rv.p, v3.mul(rv.up, 0.0022)) }, 90, -8);
    const rover = { mesh: 'rover', p: v3.add(cam.p, v3.add(v3.mul(cam.f, 0.0065), v3.mul(rv.up, -0.0021))), f: v3.norm(v3.sub(cam.f, v3.mul(rv.up, v3.dot(cam.f, rv.up)))), u: rv.up, roverUtility: null, roverKit: null };
    rover.r = v3.cross(rover.u, rover.f);
    still('groundRover', 'rover', 'the rover among the boulders and stones of Mars (the facets the wheels stand on, rocks.js), the camera behind it: the rocks lit facet by facet, tinted, grained', sc, sky, cam, [rover]);
  }
  // the handover: Mars 270 km up (the ground's own world hands over to the world as a sphere at 271 km, 8% of the radius), looking 22 degrees below the horizon
  const high = findSun(mars, 50, 255000, () => true, 0.2);
  if (high) {
    const hs = still('groundHandoff', 'high', 'Mars 255 km up, 22 degrees below the horizon (the ground\'s own world hands over to the world as a sphere at 271 km): the coarse rings out to the horizon, the ball past them, the haze', sc, sky, lookFrom(mars, high, 80, -22));
    // (the same eye at another height over the sphere, km: the handover check's two frames)
    hs.camAt = (altKm) => lookFrom(mars, { ...high, p: v3.add(mars.c, v3.mul(high.up, mars.R + altKm)) }, 80, -22);
    hs.limit = Math.min(300, mars.R * 0.08);
  }
  // an Earth coast: a point a few km inland of the sea, the star well up (a ring holds water: the card hands it back)
  let coast = null;
  for (let k = 0; k < 360 && !coast; k++) {
    const lon = (k / 360) * Math.PI * 2, pt = groundPoint(earth, 0.7, lon, 5);
    if (pt.sun > 20 && !wetAt(earth, pt.nb) && wetAround(earth, pt, 0.005)) coast = pt;
  }
  if (coast) still('groundCoast', 'coast', 'Earth at a coast, the star well up: a ring holds sea (and shore): the card hands it back to the processor, the picture the processor\'s own', sc, sky, lookFrom(earth, coast, 40, 3));
  return out;
}
