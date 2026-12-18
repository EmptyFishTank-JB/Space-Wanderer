// The coasts' parity shots (dev/gpu-parity.html, tools/gpu-parity.mjs coast; tests/gpu-coast.test.mjs): GPU stage 3b, job 1, the water the ground's mesh and the near sea share: a river's
// lowland, a beach at sunset, Damian 1020's reef and surf, and the ocean station (unchanged: the sea's open water). Each a frame of the flight renderer drawn twice from the same scene, camera and time:
// RENDERER on SOFTWARE (render.js ground(), SeaPass) and on GPU with the ground and the sea asked for (`?gpuground=1&gpusea=1`).
//   coastRivers    Earth's lowland by day, 3 m up: rivers winding through the low land (a ring's river vertices: the processor's flat blue, the card's water)
//   coastBeach     Earth at a shore with the star 5 degrees over the horizon, 2 m up, looking along the sand to the star: the sunk water side, the sea's shallows by depth, the wash's lace, the wet sand
//   coastReef      Damian 1020's surveyed coast, 30 m up over the reef's water: the swell turned and broken over the bed, the surf
//   coastStation   the ocean station's pads from the sea 34 m up: open deep water (unchanged by stage 3b)
// A shot: { name, kind, why, opts(gpu) -> frame options without post }.
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { systemScene, advance, v3, fromBody, rotate, wetAt } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';
import { mavisAt } from '../src/space/authored.js';
import { coastFrame } from '../src/flight/coast.js';
import { skyFor } from '../src/render/sky.js';
import { groundGrids, groundMemo } from '../src/flight/ground.js';
import { groundPoint, lookFrom } from './gpu-ground-shots.js';
import { seaShots } from './gpu-sea-shots.js';

const D2R = Math.PI / 180;

/** The water in the rings round a ground point (alt km up): the sea and river vertices, how many river vertices lie within 1.2 km, and the nearest of each (world position, km). */
export function waterAround(b, pt, alt = 0.003) {
  let sea = 0, river = 0, near = 0, nearSea = 0;
  const best = { sea: null, river: null };
  const eye = fromBody(b, pt.nb);
  for (const g of groundGrids(b, pt.nb, Math.max(0.0005, alt))) {
    const M = groundMemo(b, g, alt);
    for (let i = 0; i < M.sea.length; i++) {
      if (!M.sea[i] && !M.river[i]) continue;
      sea += M.sea[i]; river += M.river[i];
      const w = v3.add(b.c, fromBody(b, [g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]])), d = v3.len(v3.sub(w, pt.p)), k = M.sea[i] ? 'sea' : 'river';
      if (k === 'river' && d < 1.2) near++;
      if (k === 'sea' && d < 1.2) nearSea++;
      if (!best[k] || d < best[k].d) best[k] = { d, w };
    }
  }
  void eye;
  return { sea, river, near, nearSea, best };
}
/** The azimuth (degrees round from the star's side: lookFrom's) of a world point seen from a ground point. */
export function azToward(b, pt, w) {
  const Ld = v3.norm(v3.mul(b.c, -1)), h = v3.norm(v3.sub(Ld, v3.mul(pt.up, v3.dot(Ld, pt.up)))), east = v3.cross(pt.up, h), d = v3.sub(w, pt.p), hz = v3.sub(d, v3.mul(pt.up, v3.dot(d, pt.up)));
  return Math.atan2(v3.dot(hz, east), v3.dot(hz, h)) / D2R;
}

export async function coastShots(data) {
  const out = [];
  const sol = getSystem(MW1_SEED, 'real:sol', data.space), sc = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt);
  advance(sc, sol.startMt);
  const sky = skyFor(MW1_SEED, sc.sys, data.space), earth = sc.byId.earth;
  const still = (name, kind, why, scene, skyOf, cam, t = 12.5) => {
    out.push({ name, kind, why, t, scene, sky: skyOf, opts: () => ({ scene, sky: skyOf, cam, t, orbits: false, models: [], rocks: [], lamps: [], figures: false }) });
  };
  // the river lowland: by day (the star well up), the most river vertices within 1.2 km and no sea, the camera toward the nearest
  let low = null, lowScore = 0, lowW = null;
  for (let la = 8; la < 70; la += 3) for (let ln = 0; ln < 360; ln += 2) {
    const pt = groundPoint(earth, la * D2R, ln * D2R, 6);
    if (pt.sun < 30 || pt.sun > 70) continue;
    const w = waterAround(earth, pt, 0.006);
    if (w.sea === 0 && w.near > lowScore) { low = pt; lowScore = w.near; lowW = w; }
  }
  if (low) still('coastRivers', 'rivers', `Earth's lowland by day, 6 m up, looking at the nearest river (${lowScore} river vertices within 1.2 km): rivers winding through the low land (the ring's river vertices: the processor's flat blue triangles, the card's water: Fresnel sky, the star's glint, a lighter bank, a lace at its edge)`, sc, sky, lookFrom(earth, low, azToward(earth, low, lowW.best.river.w), -4));
  // the beach: the star 6 to 14 degrees up, the sea close by and the camera toward it
  let beach = null, beachW = null, beachD = 1e9, beachScore = 0, beachVal = -1;
  for (let la = -60; la <= 70; la += 2.5) for (let ln = 0; ln < 360; ln += 0.5) {
    const pt = groundPoint(earth, la * D2R, ln * D2R, 6);
    if (pt.sun < 5 || pt.sun > 16 || wetAt(earth, pt.nb)) continue;
    const w = waterAround(earth, pt, 0.006);
    const val = w.best.sea ? (w.nearSea > 0 ? 1e6 + w.nearSea : 1e5 - w.best.sea.d * 1000) : -1;
    if (w.best.sea && w.best.sea.d > 0.06 && val > beachVal) { beach = pt; beachW = w; beachD = w.best.sea.d; beachScore = w.nearSea; beachVal = val; }
  }
  if (beach) still('coastBeach', 'beach', `Earth at a shore with the star ${beach.sun.toFixed(0)} degrees up, 6 m over the sand, looking at the water (${(beachD * 1000).toFixed(0)} m off, ${beachScore} sea vertices within 1.2 km): the shore's sunk water side, the sea's water by depth (turquoise shallows to the deep), the wash's lace, the wet sand`, sc, sky, lookFrom(earth, beach, azToward(earth, beach, beachW.best.sea.w), -3));
  // Damian's reef by day: the coast's islet and its surf, from 160 m off, 12 m up (a mission time with the star well up there)
  try {
    const at = mavisAt(MW1_SEED, data.space), msc = systemScene(MW1_SEED, at.systemId, data.space, 0);
    msc.wlead = 0;
    let damian = null, sun = 0;
    for (let mt = 0; mt < 200000 && sun < 28; mt += 1500) {
      advance(msc, mt);
      damian = msc.bodies.find((x) => x.b && x.b.authored === 'damian');
      if (!damian) break;
      const F = coastFrame(damian), up = v3.norm(rotate(F.n0, damian.axis, damian.spin)), Ld = v3.norm(v3.mul(damian.c, -1));
      sun = Math.asin(Math.max(-1, Math.min(1, v3.dot(up, Ld)))) / D2R;
    }
    if (damian) {
      const F = coastFrame(damian), up = v3.norm(rotate(F.n0, damian.axis, damian.spin)), e = v3.norm(rotate(F.e, damian.axis, damian.spin)), n = v3.norm(rotate(F.n, damian.axis, damian.spin));
      const at2 = (x, y, h) => v3.add(damian.c, v3.add(v3.mul(up, damian.R + h / 1000), v3.add(v3.mul(e, x / 1000), v3.mul(n, y / 1000))));
      const P = at2(-30, -90, 12), T = at2(100, 70, 0), d = v3.norm(v3.sub(T, P)), cam = { p: P, ...ortho(d, up) };
      const skyD = skyFor(MW1_SEED, msc.sys, data.space);
      still('coastReef', 'reef', `Damian 1020's surveyed coast with the star ${sun.toFixed(0)} degrees up, 12 m over the water 160 m from the reef's islet: the swell turned and broken over the bed (the reef's own table on the card), the surf, the shallows' colors`, msc, skyD, cam, 0);
    }
  } catch (err) { console.warn('the reef shot:', err); }
  // the ocean station: the sea's own shot
  for (const s of await seaShots(data)) {
    if (s.name === 'seaStation') out.push({ ...s, name: 'coastStation', kind: 'station', why: 'the ocean station\'s pads from the sea 34 m up: open deep water, unchanged by the coast\'s work' });
  }
  return out;
}
