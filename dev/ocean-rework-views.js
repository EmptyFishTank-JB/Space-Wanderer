// The oceans rework's views (docs/oceans/rework/, tools/ocean-pack-shots.mjs rework): the open sea by weather and time of day, the storm, under the water, Damian 1020 with Mavis 1102's rings,
// the coast and a ship floating. Each view: { name, why, wx (the weather forced, window.__wx, or null for the world's own), opts() -> frame options without post }.
//   calmDay      Earth, 6 m over open water, the star 40 degrees up, clear weather, looking across the swell
//   windDay      Earth's sea day as the world has it (wind, its clouds and its rain), 28 m up
//   sunset       Earth, 8 m up at sunset (the star 4 degrees up), looking toward it: the glitter's path
//   moonNight    Earth at night (the star well down) with the Moon up, looking toward it: the Moon's glitter
//   storm        Blackwater's edge from 6 m (the coast's stormSea), and from 900 m (stormAir)
//   underwater   the calm day's water, the eye 4 m under the surface, looking a little up
//   damianRings  Damian 1020's open sea by day, 10 m up, looking toward Mavis 1102 and its rings
//   damianNight  the same sea at night, Mavis 1102 lit by the star over it
//   coastReef, coastBeach   the coasts' shots (gpu-coast-shots.js)
import { v3, rotate, wetAt, advance, systemScene, bedDepthM } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';
import { anchorsAt, seaSample } from '../src/flight/sea.js';
import { skyFor } from '../src/render/sky.js';
import { mavisAt } from '../src/space/authored.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';

const D2R = Math.PI / 180;
const CLEAR = { rain: 0, snow: 0, fall: 0, wet: 0, puddle: 0, snowCover: 0, snowCm: 0, overcast: 0 };

/** Every point of a sphere's grid (unit, world frame), coarse first. */
function* sphereDirs(n = 90) {
  for (let i = 0; i < n; i++) for (let j = 0; j < 2 * n; j++) {
    const lat = (i / (n - 1) - 0.5) * Math.PI * 0.85, lon = (j / (2 * n)) * 2 * Math.PI;
    yield [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
  }
}
/** Whether a world-frame up is open water of one patch on body b. */
function openSea(b, up) {
  const nb = rotate(up, b.axis, -b.spin);
  if (!wetAt(b, nb)) return false;
  const east = v3.norm(v3.cross(up, Math.abs(up[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), north = v3.cross(east, up), d = 30 / b.R;
  for (let q = 0; q < 6; q++) { const a = (q / 6) * Math.PI * 2; if (!wetAt(b, rotate(v3.norm(v3.add(up, v3.add(v3.mul(east, Math.cos(a) * d), v3.mul(north, Math.sin(a) * d)))), b.axis, -b.spin))) return false; }
  return anchorsAt(b, nb, []).length === 1;
}
/** The elevation (deg) of a world point seen from an up at body b's surface. */
const elev = (b, up, w) => Math.asin(Math.max(-1, Math.min(1, v3.dot(v3.norm(v3.sub(w, v3.add(b.c, v3.mul(up, b.R)))), up)))) / D2R;
/** A camera alt m over a body's surface at up, looking toward a world point (its azimuth) pitched `pitch` degrees, or along azimuth `az` from the star's side. */
function camAt(b, up, alt, toward, pitch) {
  const P = v3.add(b.c, v3.mul(up, b.R + alt / 1000));
  const d = v3.sub(toward, P), h = v3.norm(v3.sub(d, v3.mul(up, v3.dot(d, up))));
  const f = v3.norm(v3.add(v3.mul(h, Math.cos(pitch * D2R)), v3.mul(up, Math.sin(pitch * D2R))));
  return { p: P, ...ortho(f, up) };
}

/** The views, from the pack page's shots (list: gpu-sea-shots.js and gpu-coast-shots.js's) and its data. */
export function reworkViews(list, data) {
  const byName = (n) => list.find((s) => s.name === n);
  const views = [];
  const day = byName('seaDay'), sc = day.scene, earth = sc.bodies.find((b) => b.id === 'earth'), luna = sc.bodies.find((b) => b.id === 'luna');
  const star = [0, 0, 0];
  const base = (scene, sky, cam, t = 12.5, extra = {}) => ({ scene, sky, cam, t, orbits: false, models: [], rocks: [], lamps: [], figures: false, ...extra });
  const find = (b, test) => { for (const up of sphereDirs()) if (test(up) && openSea(b, up)) return up; return null; };
  // Earth: a calm day, a sunset, a night with the Moon (each a point the scene's moment already has)
  const upDay = find(earth, (up) => Math.abs(elev(earth, up, star) - 40) < 4);
  if (upDay) {
    const toward = (az) => { const Ld = v3.norm(v3.sub(star, earth.c)), h = v3.norm(v3.sub(Ld, v3.mul(upDay, v3.dot(Ld, upDay)))), e = v3.cross(upDay, h); return v3.add(v3.add(earth.c, v3.mul(upDay, earth.R)), v3.mul(v3.add(v3.mul(h, Math.cos(az * D2R)), v3.mul(e, Math.sin(az * D2R))), 10)); };
    views.push({ name: 'calmDay', why: 'Earth, 6 m over open water, the star 40 degrees up, clear weather, looking across the swell (90 degrees from the star)', wx: CLEAR, opts: () => base(sc, day.sky, camAt(earth, upDay, 6, toward(90), -4)) });
    views.push({ name: 'calmHigh', why: 'the same sea from 120 m, looking 20 degrees down across it: the wave trains over a wide stretch', wx: CLEAR, opts: () => base(sc, day.sky, camAt(earth, upDay, 120, toward(60), -20)) });
    views.push({ name: 'underwater', why: 'the calm day\'s water, the eye 4 m under its surface, looking 35 degrees up: the surface from below (Snell\'s window), the light shafts, the water\'s color by depth', wx: CLEAR, opts: () => { const s = seaSample(earth, rotate(upDay, earth.axis, -earth.spin), sc.mt ?? 0); return base(sc, day.sky, camAt(earth, upDay, s.h - 4, toward(30), 35)); } });
  }
  views.push({ name: 'windDay', why: 'Earth\'s sea day as the world has it (its wind, clouds and rain), 28 m up', wx: null, opts: () => day.opts(true) });
  const upSet = find(earth, (up) => Math.abs(elev(earth, up, star) - 4) < 1.5);
  if (upSet) views.push({ name: 'sunset', why: 'Earth, 8 m over open water at sunset (the star about 4 degrees up), looking toward it: the glitter\'s path broken up by the waves', wx: CLEAR, opts: () => base(sc, day.sky, camAt(earth, upSet, 8, star, 2)) });
  // (night: Sol's own scene at a moment near the full Moon, two weeks or so on)
  try {
    const sol = getSystem(MW1_SEED, 'real:sol', data.space);
    for (let k = 0; k < 64; k++) {
      const mt = (sc.mt ?? 0) + k * 43200, nsc = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt);
      advance(nsc, mt);
      const E = nsc.bodies.find((b) => b.id === 'earth'), M = nsc.bodies.find((b) => b.id === 'luna');
      if (!E || !M || v3.dot(v3.norm(v3.mul(E.c, -1)), v3.norm(v3.sub(M.c, E.c))) > -0.94) continue;
      const upNight = find(E, (up) => elev(E, up, star) < -18 && elev(E, up, M.c) > 12 && elev(E, up, M.c) < 35);
      if (upNight) views.push({ name: 'moonNight', why: 'Earth at night near the full Moon (the star 18 degrees or more down, the Moon 12 to 35 degrees up), 8 m over open water, looking toward it: the Moon\'s glitter', wx: CLEAR, opts: () => { advance(nsc, mt); return base(nsc, day.sky, camAt(E, upNight, 8, M.c, 3)); } });
      break;
    }
  } catch (e) { console.warn('the night view:', e); }
  for (const [n, file] of [['stormSea', 'stormSea'], ['stormAir', 'stormAir'], ['coastReef', 'coastReef'], ['coastBeach', 'coastBeach']]) {
    const s = byName(n);
    if (s) views.push({ name: file, why: s.why, wx: null, opts: () => s.opts(true) });
  }
  // Damian 1020 with Mavis 1102 hanging in its sky: a point where Mavis stands 20 to 35 degrees up, by day and by night
  try {
    const at = mavisAt(MW1_SEED, data.space), msc = systemScene(MW1_SEED, at.systemId, data.space, 0);
    msc.wlead = 0;
    const skyD = skyFor(MW1_SEED, msc.sys, data.space);
    const dam = () => msc.bodies.find((x) => x.b && x.b.authored === 'damian'), mav = () => msc.bodies.find((x) => x.b && x.b.authored === 'mavis');
    const pick = (wantDay) => {
      for (let mt = 0; mt < 900000; mt += 20000) {
        advance(msc, mt);
        const d = dam(), m = mav();
        if (!d || !m) return null;
        for (const up of sphereDirs(40)) {
          const em = elev(d, up, m.c), es = elev(d, up, star);
          if (em < 18 || em > 32 || (wantDay ? es < 25 : es > -15)) continue;
          // (Blackwater's ellipse away: the open sea)
          if (wetAt(d, rotate(up, d.axis, -d.spin))) return { mt, nb: rotate(up, d.axis, -d.spin) };
        }
      }
      return null;
    };
    for (const [name, wantDay] of [['damianRings', true], ['damianNight', false]]) {
      const P = pick(wantDay);
      if (!P) continue;
      views.push({ name, why: wantDay ? 'Damian 1020\'s open sea by day, 10 m up, looking toward Mavis 1102 (20 to 32 degrees up) and its rings' : 'Damian 1020\'s sea at night, Mavis 1102 over it lit by the star: its light on the water', wx: CLEAR,
        opts: () => { advance(msc, P.mt); const d = dam(), up = rotate(P.nb, d.axis, d.spin); const em = elev(d, up, mav().c); return base(msc, skyD, camAt(d, up, 10, mav().c, Math.max(2, em - 15)), 0); } });
    }
  } catch (e) { console.warn('the Damian views:', e); }
  // ── under the water (step 3): 2 and 20 m over Damian's reef, 80 and 200 m in Earth's open ocean (a ship ahead, two headlamps), and the surface crossed (a strip) ──
  const reef = byName('coastReef');
  if (reef) {
    const R0 = reef.opts(true), msc2 = R0.scene, d = msc2.bodies.find((x) => x.b && x.b.authored === 'damian');
    const up0 = v3.norm(v3.sub(R0.cam.p, d.c)), fh = v3.norm(v3.sub(R0.cam.f, v3.mul(up0, v3.dot(R0.cam.f, up0))));
    // (along the camera's way from its place: the first point where the floor is deep enough for the depth and 4 m more)
    const spot = (D) => {
      for (let m = 0; m < 3000; m += 10) {
        const up = v3.norm(v3.add(up0, v3.mul(fh, m / 1000 / d.R))), nb = rotate(up, d.axis, -d.spin), fl = bedDepthM(d, nb);
        if (fl != null && fl > D + 4) return { up, nb, fl };
      }
      return null;
    };
    for (const D of [2, 20]) {
      const S = spot(D);
      if (!S) continue;
      views.push({ name: `under${D}`, why: `Damian 1020's reef water ${D} m under the waves (the floor ${S.fl.toFixed(0)} m down), looking ${D === 2 ? 'along it, 8 degrees up' : 'out and 10 degrees down'}: the light by depth, the floor, the shafts, the particles`, wx: CLEAR,
        opts: () => { const s = seaSample(d, S.nb, msc2.mt ?? 0); const P = v3.add(d.c, v3.mul(S.up, d.R + (s.h - D) / 1000)), to = v3.add(P, v3.mul(fh, 1)); return base(msc2, R0.sky, camAt(d, S.up, s.h - D, v3.add(to, v3.mul(S.up, 0)), D === 2 ? 8 : -10), R0.t); } });
    }
  }
  if (upDay) {
    const nb = rotate(upDay, earth.axis, -earth.spin), Ld = v3.norm(v3.sub(star, earth.c)), h = v3.norm(v3.sub(Ld, v3.mul(upDay, v3.dot(Ld, upDay)))), toward = v3.add(v3.add(earth.c, v3.mul(upDay, earth.R)), v3.mul(h, 10));
    for (const D of [80, 200]) {
      views.push({ name: `under${D}`, why: `Earth's open ocean ${D} m under the waves by day, a Courser 16 m ahead and 3 m down, two headlamps from the eye: what is left of the daylight, the lamps' beams and their light on the hull, the particles`, wx: CLEAR,
        opts: () => {
          const s = seaSample(earth, nb, sc.mt ?? 0), cam = camAt(earth, upDay, s.h - D, toward, -6);
          const P = v3.add(cam.p, v3.add(v3.mul(cam.f, 0.016), v3.mul(cam.u, -0.003))), fw = v3.norm(v3.cross(cam.u, cam.f));
          const ship = { mesh: 'courser', p: P, f: fw, r: v3.cross(fw, upDay), u: upDay, thrust: 0, gearDown: true, amb: 0.35, sun: 1 };
          const lamps = [-1, 1].map((k) => ({ p: v3.add(v3.mul(cam.r, k * 0.0015), v3.mul(cam.u, -0.0008)), d: v3.norm(v3.add(cam.f, v3.mul(cam.u, -0.05))), range: 70, cone: 0.42, k: 1.6 }));
          return base(sc, day.sky, cam, 12.5, { models: [ship], underLamps: lamps });
        } });
    }
    // the surface crossed: the eye from 0.6 m over the waves to 0.6 m under them, looking at the horizon
    for (const [i, dz] of [0.6, 0.15, 0, -0.15, -0.6].entries()) {
      views.push({ name: `cross${i + 1}`, strip: 'cross', why: `the surface crossed: the eye ${dz >= 0 ? dz + ' m over' : -dz + ' m under'} the waves, looking at the horizon (the waterline split along the waves, the meniscus)`, wx: CLEAR,
        opts: () => { const s = seaSample(earth, nb, sc.mt ?? 0); return base(sc, day.sky, camAt(earth, upDay, s.h + dz, toward, 0)); } });
    }
  }
  return views;
}
