// The coasts' parity shots (dev/gpu-parity.html, tools/gpu-parity.mjs coast; tests/gpu-coast.test.mjs): GPU stage 3b, job 1, the water the ground's mesh and the near sea share: a river's
// lowland, a beach at sunset, Damian 1020's reef and surf, and the ocean station (unchanged: the sea's open water). Each a frame of the flight renderer drawn twice from the same scene, camera and time:
// RENDERER on SOFTWARE (render.js ground(), SeaPass) and on GPU with the ground and the sea asked for (`?gpuground=1&gpusea=1`).
//   coastRivers    Earth's lowland by day, 3 m up: rivers winding through the low land (a ring's river vertices: the processor's flat blue, the card's water)
//   coastBeach     Earth at a shore with the star 5 degrees over the horizon, 2 m up, looking along the sand to the star: the sunk water side, the sea's shallows by depth, the wash's lace, the wet sand
//   coastReef      Damian 1020's surveyed coast, 30 m up over the reef's water: the swell turned and broken over the bed, the surf
//   coastStation   the ocean station's pads from the sea 34 m up: open deep water (unchanged by stage 3b)
//   coastCorner    (stage 3b, job 2) Earth's open sea 20 m over a cube's corner, where three patches' seas meet (the star well up: found by a search over the corners and the day)
//   stormAir       (stage 3b, job 3) Blackwater from 900 m up, 21 km south of its middle by day: the storm's towers on the horizon, the rain's curtains under its base, the big swell and the wind-torn sea
//   stormSea       (stage 3b, job 3) Blackwater's southern edge from 5 m over the water by day: a tower's dark wall over the sea, the spume, the rain's veil
//   stormNight     (stage 3b, job 3) the same shore at night with a stroke falling in front of the eye: the bolt, the towers lit from inside, the sea flashing
//   coastSeam      (stage 3b, job 2) Earth's shallows off a beach inside a seam's blend band (two or more patches' seas), seen from the water with the star low: the depth read across the patches' seam
// A shot: { name, kind, why, opts(gpu) -> frame options without post }.
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { systemScene, advance, v3, fromBody, rotate, wetAt, atLatLon } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';
import { mavisAt } from '../src/space/authored.js';
import { anchorsAt, seaMaskOf, wetFrac, texelOf } from '../src/flight/sea.js';
import { coastFrame, coastToBody, BLACKWATER } from '../src/flight/coast.js';
import { lightningAt } from '../src/flight/gpu-storm.js';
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
  // a cube's corner on the open sea (stage 3b, job 2): the eight corners of the sea field's cube in the body-fixed frame; one that is open water all round, the star 30 to 65 degrees up at some hour of the day
  {
    const sc2 = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt), e2 = sc2.byId.earth, M = seaMaskOf(e2), l3 = Math.sqrt(3);
    let found = null;
    for (let mt = sol.startMt; mt < sol.startMt + 86400 && !found; mt += 1800) {
      advance(sc2, mt);
      for (let c = 0; c < 8 && !found; c++) {
        const nb = [(c & 1 ? 1 : -1) / l3, (c & 2 ? 1 : -1) / l3, (c & 4 ? 1 : -1) / l3], [fu, fv] = texelOf(e2, nb), up = fromBody(e2, nb), Ld = v3.norm(v3.mul(e2.c, -1));
        const sunH = Math.asin(Math.max(-1, Math.min(1, v3.dot(up, Ld)))) / D2R;
        let wet = wetFrac(e2, fu, fv, M) >= 1;
        for (let dv = -2; dv <= 2 && wet; dv++) for (let du = -2; du <= 2 && wet; du++) wet = wetFrac(e2, fu + du, fv + dv, M) >= 1;
        if (wet && sunH > 30 && sunH < 65 && anchorsAt(e2, nb, []).length >= 3) found = { nb, up, sun: sunH, mt, n: anchorsAt(e2, nb, []).length };
      }
    }
    if (found) {
      const scC = systemScene(MW1_SEED, 'real:sol', data.space, found.mt), eC = scC.byId.earth, sky2 = skyFor(MW1_SEED, scC.sys, data.space);
      advance(scC, found.mt);
      // (3 km off the corner, toward the side where all three patches weigh most: at the exact point the weights jump, the face a tie falls on decides, in sea.js anchorsAt as on the card; round it the weights are smooth over a grid's span)
      const t1 = v3.norm(v3.cross(found.nb, [0.3, 0.2, 0.93])), t2 = v3.cross(found.nb, t1);
      let bestW = -1;
      for (let a = 0; a < 360; a += 15) {
        const tg = v3.add(v3.mul(t1, Math.cos(a * D2R)), v3.mul(t2, Math.sin(a * D2R))), nb2 = v3.norm(v3.add(found.nb, v3.mul(tg, 3 / eC.R))), an = anchorsAt(eC, nb2, []);
        if (an.length >= 3 && an[2].w > bestW) { bestW = an[2].w; found.nb = nb2; }
      }
      found.up = fromBody(eC, found.nb);
      const pt = { up: found.up, nb: found.nb, p: v3.add(eC.c, v3.mul(found.up, eC.R + 0.020)), sun: found.sun };
      still('coastCorner', 'corner', `Earth's open sea 20 m over a cube's corner, where ${found.n} patches' seas meet, the star ${found.sun.toFixed(0)} degrees up, looking across the swell: the three patches' trains and wind grids summed on the card by the sea field's own weights`, scC, sky2, lookFrom(eC, pt, 40, -3));
    }
  }
  // a beach inside a seam's band (stage 3b, job 2): two or more patches' seas meet at the shore, the shallows' depth read across them. The patches' cells are body-fixed, so the shore is found first (any hour),
  // then the hour of the day when the star is 8 to 18 degrees up there
  {
    let seam = null, seamW = null, seamVal = -1, seamN = 0;
    for (let la = -60; la <= 70; la += 2.5) for (let ln = 0; ln < 360; ln += 0.5) {
      const nb = atLatLon(earth, la * D2R, ln * D2R), an = anchorsAt(earth, nb, []), n = an.length;
      if (n < 2 || an[1].w < 0.2 || wetAt(earth, nb)) continue; // (a real blend: the second patch's weight at least 0.2 of the pair's unit)
      const pt = groundPoint(earth, la * D2R, ln * D2R, 6), w = waterAround(earth, pt, 0.006);
      const val = w.best.sea ? 1e6 + w.nearSea : -1;
      if (w.best.sea && w.nearSea > 0 && w.best.sea.d > 0.06 && w.best.sea.d < 1.2 && val > seamVal) { seam = { la, ln }; seamW = w; seamVal = val; seamN = n; }
    }
    if (seam) {
      let at = null;
      for (let mt = sol.startMt; mt < sol.startMt + 86400 && !at; mt += 900) {
        const scT = systemScene(MW1_SEED, 'real:sol', data.space, mt);
        advance(scT, mt);
        const pt = groundPoint(scT.byId.earth, seam.la * D2R, seam.ln * D2R, 6);
        if (pt.sun >= 8 && pt.sun <= 18) at = { scT, pt, mt };
      }
      if (at) {
        const eT = at.scT.byId.earth, w2 = waterAround(eT, at.pt, 0.006).best.sea.w;
        // the eye 200 m out over the water from the nearest sea vertex, 25 m up, looking out to sea, away from the land (a cliff or a tree line stands on the land side: the shallows are what is in view)
        const dir = v3.norm(v3.sub(w2, at.pt.p)), q = v3.add(w2, v3.mul(dir, 0.2)), nbq = rotate(v3.norm(v3.sub(q, eT.c)), eT.axis, -eT.spin), upq = fromBody(eT, nbq);
        const pt = { up: upq, nb: nbq, p: v3.add(eT.c, v3.mul(upq, eT.R + 0.025)), sun: at.pt.sun }, skyT = skyFor(MW1_SEED, at.scT.sys, data.space);
        still('coastSeam', 'seam', `Earth's shallows off a shore inside a seam's blend band (${seamN} patches' seas there), the star ${at.pt.sun.toFixed(0)} degrees up, 25 m over the water, 200 m past the shore's nearest sea vertex, looking out to sea across the shallows: the shallows' depth, colors and wash read across the patches' seam`, at.scT, skyT, lookFrom(eT, pt, azToward(eT, pt, v3.add(w2, v3.mul(dir, 2))), -9));
      }
    }
  }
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
  // Blackwater (stage 3b, job 3): Damian's squall 42 km north of the coast, from the air, from the water and at night
  try {
    const at = mavisAt(MW1_SEED, data.space), msc = systemScene(MW1_SEED, at.systemId, data.space, 0);
    msc.wlead = 0;
    const damianAt = (mt) => { advance(msc, mt); return msc.bodies.find((x) => x.b && x.b.authored === 'damian'); };
    const upOf = (d, x, y) => v3.norm(rotate(coastToBody(d, x, y), d.axis, d.spin));
    const posOf = (d, x, y, h) => v3.add(d.c, v3.mul(upOf(d, x, y), d.R + h / 1000));
    const sunAt = (d, x, y) => Math.asin(Math.max(-1, Math.min(1, v3.dot(upOf(d, x, y), v3.norm(v3.mul(d.c, -1)))))) / D2R;
    const camTo = (d, x, y, h, tx, ty, th) => { const P = posOf(d, x, y, h), T = posOf(d, tx, ty, th); return { p: P, ...ortho(v3.norm(v3.sub(T, P)), upOf(d, x, y)) }; };
    const skyD = skyFor(MW1_SEED, msc.sys, data.space);
    // a mission time with the star up (or down) at the place, then one without a stroke (day) or with one falling ahead of the eye (night)
    const when = (x, y, test) => { for (let mt = 0; mt < 1500000; mt += 1500) { const d = damianAt(mt); if (d && test(sunAt(d, x, y))) return mt; } return null; };
    const quiet = (mt, eye) => { for (let j = 0; j < 400; j++) if (lightningAt(mt + j * 0.1, eye).k === 0) return mt + j * 0.1; return mt; };
    const strike = (mt, eye, az) => {
      for (let j = 0; j < 12000; j++) {
        const t = mt + j * 0.05, L = lightningAt(t, eye);
        if (L.k < 0.9) continue;
        const b = Math.atan2(L.y - eye[1], L.x - eye[0]), dd = Math.abs(((b - az + 3 * Math.PI) % (2 * Math.PI)) - Math.PI), r = Math.hypot(L.x - eye[0], L.y - eye[1]);
        if (dd < 0.35 && r > 1200 && r < 7000) return t;
      }
      return null;
    };
    const bw = (name, kind, why, mt, cam, opts = {}) => {
      const d = damianAt(mt);
      out.push({ name, kind, why, t: 0, scene: msc, sky: skyD, mtAt: mt, opts: () => { advance(msc, mt); return { scene: msc, sky: skyD, cam: camFor(d, cam), t: 0, orbits: false, models: [], rocks: [], lamps: [], figures: false, ...opts }; } });
    };
    // (the camera is placed at the time of the frame: the world turns under the star)
    const camFor = (d, c) => camTo(damianAt(msc.mt ?? 0) || d, c.x, c.y, c.h, c.tx, c.ty, c.th);
    const E1 = { x: -4000, y: 21000, h: 900, tx: -4000, ty: 40000, th: 3000 }, E2 = { x: -5000, y: 25500, h: 6, tx: -4000, ty: 36000, th: 2500 }, E3 = { x: -5000, y: 25500, h: 12, tx: -4500, ty: 36000, th: 2000 };
    const mtDay = when(-4000, 30000, (sun) => sun > 28), mtNight = when(-4000, 30000, (sun) => sun < -14);
    if (mtDay != null) {
      const t1 = quiet(mtDay, [E1.x, E1.y]), t2 = quiet(mtDay + 1000, [E2.x, E2.y]);
      bw('stormAir', 'storm', 'Blackwater from 900 m up, 21 km south of its middle, by day, looking north: the storm\'s towers on the horizon, the rain\'s curtains under its base, the wind-torn sea and its big swell (the processor draws the towers and the cloud, not the sea\'s own storm, the rain or the lightning)', t1, E1);
      bw('stormSea', 'storm', 'Blackwater\'s southern edge from 6 m over the water by day, looking into the squall: a tower\'s dark wall over the sea, the swell\'s big faces, the spume torn off the crests, the rain\'s veil', t2, E2);
    }
    if (mtNight != null) {
      const az = Math.atan2(E3.ty - E3.y, E3.tx - E3.x), tS = strike(mtNight, [E3.x, E3.y], az);
      if (tS != null) bw('stormNight', 'storm', 'the same shore from 12 m at night with a stroke falling ahead of the eye: the bolt, the cloud lit from inside, the sea flashing', tS + 0.03, E3);
    }
  } catch (err) { console.warn('the storm shots:', err); }
  // the ocean station: the sea's own shot
  for (const s of await seaShots(data)) {
    if (s.name === 'seaStation') out.push({ ...s, name: 'coastStation', kind: 'station', why: 'the ocean station\'s pads from the sea 34 m up: open deep water, unchanged by the coast\'s work' });
  }
  return out;
}
