// The main menu's twenty-one backdrops (the first five here; the next twelve in menustages2.js, the pulsar (6) and the last three in menustages3.js) (src/flight/menuscene.js draws whichever is picked; the first, Sagan Spire in front of
// Mavis 1102, is staged there). Each is a shot staged in the game's own worlds and drawn by its own renderer at 320×180
// under the film look, the camera drifting slowly on a loop:
//   1  spire:     Sagan Spire 60 km in front of Mavis 1102 (menuscene.js, as it has always been)
//   2  earth:     Tsiolkovsky Station (Sol's twin-wheel, placed by hand) against Earth, its continents lit by the Sun
//   3  pluto:     an outpost near Pluto, Charon beside it and the Sun a small bright point beyond
//   4  earthrise: the Moon's ground a few km below the camera, its horizon gently curved, Earth half lit over it
//   5  aerostat:  the air of Mavis 1102 at Sagan Spire, ships coming and going from its pads, Aero-glints about
// Which one comes up: at random each time the game opens, never the one before (remembered in localStorage), or the one
// the address names (?menuscene=3, or by id: ?menuscene=earthrise). Pure but for the storage and the address it's given.
import { systemScene, v3, advance, latLon, toBody, fromBody, atLatLon } from './world3d.js';
import { toWorld, fromWorld } from './craft.js';
import { aerostatsOf, aerostatById, spireWorld } from './aerostat.js';
import { spireTrafficAt } from './spiretraffic.js';
import { hasFauna, faunaNear, faunaStep, faunaPop, faunaRng } from './fauna.js';
import { MW1_SEED } from '../space/world.js';
import { mavisAt } from '../space/authored.js';
import { FOCAL_REF as FOCAL } from '../render/celestial.js'; // (the menus are drawn at the reference lens, not the FIELD OF VIEW setting)
import { rotate } from './world3d.js';
import { NEW_STAGES } from './menustages2.js';
import { NEW_STAGES3 } from './menustages3.js';

export const ortho = (f, u) => { f = v3.norm(f); const r = v3.norm(v3.cross(f, u)); return { f, r, u: v3.cross(r, f) }; };

// ───────── which scene ─────────
/** The scenes, in the order the address numbers them (?menuscene=1..21). */
export const MENU_SCENES = [
  { id: 'spire', name: 'Sagan Spire in front of Mavis 1102' , label: "SAGAN SPIRE, MAVIS 1102" },
  { id: 'earth', name: 'Tsiolkovsky Station and Earth' , label: "TSIOLKOVSKY AND EARTH" },
  { id: 'pluto', name: 'An outpost at Pluto, with Charon' , label: "PLUTO OUTPOST AND CHARON" },
  { id: 'earthrise', name: 'Earthrise from the Moon' , label: "EARTHRISE FROM THE MOON" },
  { id: 'aerostat', name: 'In the air at Sagan Spire, Mavis 1102' , label: "AIR AT SAGAN SPIRE" },
  { id: 'pulsar', name: 'A pulsar and its lighthouse beams' , label: "PULSAR LIGHTHOUSE" }, // (was the old painted Sagittarius A*; its stage, stageSgrA, stays for the black hole scenes built on it)
  { id: 'blackhole', name: 'A station at a black hole' , label: "BLACK HOLE STATION" },
  { id: 'saturn', name: 'Above Saturn\'s rings' , label: "SATURN'S RINGS" },
  { id: 'mavisdeep', name: 'The deep of Mavis 1102' , label: "DEEP OF MAVIS 1102" },
  { id: 'belt', name: 'An asteroid belt outpost' , label: "ASTEROID BELT OUTPOST" },
  { id: 'sirius', name: 'Sirius, a station against the pair' , label: "SIRIUS A AND B" },
  { id: 'hangar', name: 'A ship in a station\'s hangar' , label: "SHIP IN THE HANGAR" },
  { id: 'jupiter', name: 'Jupiter and Io, a station near' , label: "JUPITER AND IO" },
  { id: 'drum', name: 'A drum station and its traffic' , label: "DRUM STATION TRAFFIC" },
  { id: 'eclipse', name: 'Earth eclipsing the Sun' , label: "EARTH ECLIPSING THE SUN" },
  { id: 'sgratrue', name: 'A black hole with a thin bright disk' , label: "BLACK HOLE, BRIGHT DISK" }, // (was 'Sgr A* with the true disk': not what Sgr A* looks like, so a black hole of its own now)
  { id: 'sgratruegap', name: 'Sagittarius A* (as observed)' , label: "SAGITTARIUS A AS OBSERVED" }, // (was 'true disk, v3', the gap style with a ship: now the EHT's ring, no ship)
  { id: 'feeding', name: 'A feeding black hole' , label: "FEEDING BLACK HOLE" },
  { id: 'storm', name: 'A storm over a ridge on Mavis 1102' , label: "STORM ON MAVIS 1102" },
  { id: 'nebula', name: 'An outpost inside a nebula' , label: "OUTPOST IN A NEBULA" },
  { id: 'combat', name: 'A dogfight seen from beside a wreck' , label: "COMBAT ZONE" },
];
/** The address's parameter that names a scene, and the key the last one shown is kept under (localStorage). */
export const SCENE_PARAM = 'menuscene';
export const SCENE_KEY = 'space-wanderer.menuScene';

/** The scene an address asks for (a number from 1, or an id), as an index, or null: none asked for, or no such scene. */
export function sceneFromParam(search) {
  let v = null;
  try { v = new URLSearchParams(search || '').get(SCENE_PARAM); } catch { return null; }
  if (v == null) return null;
  v = String(v).trim().toLowerCase();
  if (/^\d+$/.test(v)) { const i = Number(v) - 1; return i >= 0 && i < MENU_SCENES.length ? i : null; }
  const i = MENU_SCENES.findIndex((s) => s.id === v);
  return i >= 0 ? i : null;
}
/** The index remembered as the last scene shown (a store with getItem), or null (nothing kept, or the store won't say). */
export function lastScene(store) {
  try {
    const v = store && store.getItem(SCENE_KEY);
    if (v == null || !/^\d+$/.test(String(v))) return null;
    const i = Number(v);
    return Number.isInteger(i) && i >= 0 && i < MENU_SCENES.length ? i : null;
  } catch { return null; }
}
/** Keep the scene shown (a store with setItem): a private window that won't take it just means the next one's free. */
export function rememberScene(store, i) {
  try { if (store) store.setItem(SCENE_KEY, String(i)); } catch { /* nothing kept: the next pick may repeat */ }
}
/**
 * The scene to show: the address's if it names one, else a random one that isn't `last` (an index, or null for none
 * yet). rnd: 0..1 (Math.random). A single scene is always itself.
 */
export function pickScene({ last = null, param = null, rnd = Math.random, n = MENU_SCENES.length } = {}) {
  if (param != null && param >= 0 && param < n) return param;
  if (n <= 1) return 0;
  const pool = [];
  for (let i = 0; i < n; i++) if (i !== last && !(MENU_SCENES[i] && MENU_SCENES[i].noRandom)) pool.push(i);
  return pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))];
}
/**
 * The scene for this opening of the game: picked (from the address and the store) and, if it wasn't the address's, kept
 * as the last. { index, id, name, forced }.
 */
export function chooseScene({ search = '', store = null, rnd = Math.random } = {}) {
  const param = sceneFromParam(search), index = pickScene({ last: lastScene(store), param, rnd });
  if (param == null) rememberScene(store, index);
  return { index, id: MENU_SCENES[index].id, name: MENU_SCENES[index].name, forced: param != null };
}

// ───────── staging helpers ─────────
/** A camera frame looking along f (up near `up`), then turned yaw (rad, right positive) and pitch (up positive). */
export function aimed(f, up, yaw = 0, pitch = 0) {
  const o = ortho(f, up);
  return ortho(v3.add(v3.add(o.f, v3.mul(o.r, Math.tan(yaw))), v3.mul(o.u, Math.tan(pitch))), o.u);
}
/** The direction (world) through a pixel of the 320×180 picture, from a camera frame. */
export const rayAt = (b, at) => v3.norm(v3.add(v3.add(b.f, v3.mul(b.r, (at[0] - 160) / FOCAL)), v3.mul(b.u, -(at[1] - 90) / FOCAL)));
/** A camera frame that puts `target` (km) on pixel `at`, D km off, looking the way `b` (a frame) looks: { p, f, r, u }. */
export const placed = (target, b, at, D) => ({ p: v3.sub(target, v3.mul(rayAt(b, at), D)), f: b.f, r: b.r, u: b.u });
export const lonOf = (body, dir) => latLon(body, toBody(body, dir)).lon;
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** The slow drift every scene has (menuscene.js DRIFT's way, scaled to the scene's distance). */
export const driftOf = (D, k = 1) => ({ period: 120, side: 0.022 * D * k, rise: 0.006 * D * k, dolly: 0.04 * D * k, pan: 0.012 });

// ───────── 2: Earth and Tsiolkovsky Station ─────────
/**
 * Tsiolkovsky Station (data/sol.json's, a twin-wheel station at its own angle round Earth) as it hangs: the camera D km
 * from it looking back down at Earth, which fills the lower right of the picture, its continents under the Sun's light
 * (mt, s: when Earth has Africa and Europe toward the camera and a gibbous phase), the station on pixel `at`.
 */
export const EARTH_SHOT = { mt: 29224800, D: 14, at: [225, 68], yaw: -0.3, pitch: 0.45, up: [0, 0, 1], station: 'earth', axis: [0.8, -0.5, 0.3] };

/** The Sol of the game, at mission time mt: the scene, with only the one station (the others are far away). */
export function solScene(space, mt, keep) {
  const scene = systemScene(MW1_SEED, 'real:sol', space, mt);
  scene.wlead = 0;
  const st = keep ? scene.stations.find((s) => s.id.endsWith(`:${keep}`)) : null;
  scene.stations = st ? [st] : []; scene.station = st || null; scene.bases = [];
  return { scene, st };
}
export function stageEarth(space, S = EARTH_SHOT) {
  const { scene, st } = solScene(space, S.mt, S.station);
  const E = scene.byId.earth, away = v3.norm(v3.sub(E.c, st.c));
  const base = placed(st.c, aimed(away, S.up, S.yaw, S.pitch), S.at, S.D);
  // (its axis turned three quarters to the camera, as the spire's is in the first scene: both wheels and the spokes show)
  st.axis = v3.norm(v3.add(v3.add(v3.mul(base.r, S.axis[0]), v3.mul(base.f, S.axis[1])), v3.mul(base.u, S.axis[2])));
  return { id: 'earth', seed: MW1_SEED, scene, st, base, drift: driftOf(S.D), fps: 12, wt0: 0 };
}

// ───────── 3: Pluto, Charon and an outpost ─────────
/**
 * Pluto seen X km out, sep degrees off the Sun (the Sun in the picture, a point of light that far out, up and to the
 * left of Pluto, azi turning the camera round the Sun's line, roll the picture's turn about its axis), a thin crescent
 * lit on the Sun's side; Charon beside it (drawn charonK times its size, a world half Pluto's across seen from some
 * 25 000 km); an outpost (a patchwork station, built for the menu: Sol's hand-placed ports have none at Pluto) D km
 * from the camera on pixel `at`. The picture's yaw and pitch put Pluto on it.
 */
export const PLUTO_SHOT = { mt: 140400, X: 2100, sep: 74, azi: 70, roll: -60, yaw: 0.6573, pitch: 0.3379, D: 5.5, at: [222, 62], type: 'patchwork', axis: [0.7, -0.5, 0.3], spin: 0.3, charonK: 3 };
export function stagePluto(space, S = PLUTO_SHOT) {
  const { scene } = solScene(space, S.mt, null);
  const P = scene.byId.pluto, Ch = scene.byId.charon;
  const s = v3.norm(v3.mul(P.c, -1)), e1 = v3.norm(v3.cross(s, [0, 0, 1])), e2 = v3.cross(s, e1), az = (S.azi * Math.PI) / 180, sep = (S.sep * Math.PI) / 180;
  const w = v3.add(v3.mul(e1, Math.cos(az)), v3.mul(e2, Math.sin(az)));
  const q = v3.norm(v3.add(v3.mul(s, Math.cos(sep)), v3.mul(w, Math.sin(sep)))); // camera to Pluto
  const sunUp = v3.norm(v3.sub(s, v3.mul(q, v3.dot(s, q)))), ro = (S.roll * Math.PI) / 180;
  const up = v3.norm(v3.add(v3.mul(sunUp, Math.cos(ro)), v3.mul(v3.cross(q, sunUp), Math.sin(ro))));
  const o = aimed(q, up, S.yaw, S.pitch), C = v3.sub(P.c, v3.mul(q, S.X));
  const base = { p: C, f: o.f, r: o.r, u: o.u };
  const c = v3.add(C, v3.mul(rayAt(base, S.at), S.D));
  const st = { id: 'stn:menu', name: '', type: S.type, host: 'pluto', off: v3.sub(c, P.c), c, axis: v3.norm(v3.add(v3.add(v3.mul(base.r, S.axis[0]), v3.mul(base.f, S.axis[1])), v3.mul(base.u, S.axis[2]))), spin: S.spin, rate: 0.01 };
  scene.station = st; scene.stations = [st]; scene.bases = [];
  Ch.R *= S.charonK;
  return { id: 'pluto', seed: MW1_SEED, scene, st, base, drift: { ...driftOf(S.D), pan: 0.03 }, fps: 12, wt0: 0, sun: s };
}

// ───────── 4: Earthrise from the Moon ─────────
/**
 * The Moon's ground `alt` km under the camera, on the Moon's near-side limb, looking out toward Earth: its horizon a
 * gentle curve (the camera a few km up), the ground cratered across the lower part of the picture, Earth a half-lit
 * disc over the horizon at `elev` degrees (drawn `earthK` times its true size: from the Moon Earth is only two degrees
 * across, eight pixels of this picture, and the photograph this is after has it five percent of the frame).
 */
export const MOON_SHOT = { mt: 885600, alt: 6, ang: 79, sunLift: 60, yaw: -0.2, pitch: 0.09, earthK: 6, side: 1, ll: null };
export function stageEarthrise(space, S = MOON_SHOT) {
  const { scene } = solScene(space, S.mt, null);
  const M = scene.byId.luna, E = scene.byId.earth;
  E.R *= S.earthK;
  const toE = v3.norm(v3.sub(E.c, M.c)), toS = v3.norm(v3.mul(M.c, -1));
  // the sun's side of the earthward point, lifted so the ground is lit low (sunLift: how far round, deg, from the
  // line of the camera's way out to the sun) and the place of the camera on the near side's edge (ang from sub-Earth)
  const sunPerp = v3.norm(v3.sub(toS, v3.mul(toE, v3.dot(toS, toE)))), n3 = v3.cross(toE, sunPerp);
  const lift = (S.sunLift * Math.PI) / 180, a = (S.ang * Math.PI) / 180;
  const tang = v3.add(v3.mul(sunPerp, Math.cos(lift)), v3.mul(n3, Math.sin(lift) * S.side));
  let up = v3.norm(v3.add(v3.mul(toE, Math.cos(a)), v3.mul(tang, Math.sin(a))));
  if (S.ll) up = fromBody(M, atLatLon(M, (S.ll[0] * Math.PI) / 180, (S.ll[1] * Math.PI) / 180)); // (or at a place on the Moon, by latitude and longitude)
  const p = v3.add(M.c, v3.mul(up, M.R + S.alt));
  // looking toward Earth along the ground, then turned
  const h = v3.norm(v3.sub(toE, v3.mul(up, v3.dot(toE, up))));
  const o = aimed(h, up, S.yaw, S.pitch);
  return { id: 'earthrise', seed: MW1_SEED, scene, st: null, skyOf: blackSky, base: { p, f: o.f, r: o.r, u: o.u }, drift: { period: 120, side: 1.5, rise: 0.2, dolly: 2, pan: 0.01 }, fps: 12, wt0: 0 };
}

// ───────── 5: in Mavis 1102's air at an aerostat ─────────
/**
 * The camera `at` m from Sagan Spire's middle (its frame: forward, right, up: out past pad 1's arm, a little above the
 * deck) looking at `look` (m, the same frame), in the giant's air; the traffic's clock starting at t0 s (a Mule, a
 * hundred and eighteen meters of hauler, half way down its approach to pad 1: it sets down some forty seconds in, and
 * the next visits follow every couple of minutes); the fauna's seed. (The Huygens Carrier is as good a place to be, but
 * its envelopes hide its deck from every side but above.)
 */
export const AIR_SHOT = { aero: 'sagan', at: [1175, 751, 130], look: [250, 250, 180], yaw: -0.3, pitch: 0, t0: 955, seed: 7 };
export function stageAerostat(space, S = AIR_SHOT) {
  const at = mavisAt(MW1_SEED, space);
  const scene = systemScene(MW1_SEED, at.systemId, space, 0);
  scene.wlead = 0; scene.stations = []; scene.station = null; scene.bases = [];
  const giant = scene.bodies.find(hasFauna), sp = aerostatById(scene, S.aero), w = spireWorld(scene, sp);
  const toW = (q) => v3.add(v3.add(v3.mul(w.f, q[0]), v3.mul(w.r, q[1])), v3.mul(w.u, q[2]));
  const p = v3.add(w.p, v3.mul(toW(S.at), 0.001)), look = v3.norm(v3.sub(toW(S.look), toW(S.at)));
  const o = aimed(look, w.u, S.yaw, S.pitch);
  const stage = {
    id: 'aerostat', seed: MW1_SEED, scene, st: null, giant, aero: sp, base: { p, f: o.f, r: o.r, u: o.u }, drift: { period: 120, side: 0.12, rise: 0.04, dolly: 0.25, pan: 0.01 },
    fps: 8, wt0: 0, pop: faunaPop(faunaRng(S.seed)), shot: S,
    // the ships on the pads' traffic, the aerostat and the life round it, at t seconds in (as the flight's own models())
    models(t, cam) {
      const T = S.t0 + t, out = [];
      for (const n of spireTrafficAt(scene, sp, `${scene.sys.id}`, T)) out.push({ id: n.id, mesh: 'npc', cls: n.cls, p: n.p, f: n.f, r: n.r, u: n.u, thrust: n.thrust, charge: n.charge, flash: n.flash, sc: n.sc, fr: { kind: 'spin', id: n.host }, gearDown: n.gearDown });
      const ww = spireWorld(scene, sp);
      out.push({ mesh: 'aerostat', kind: sp.kind, ...ww, pad: null });
      const fixed = (q) => rotate(v3.sub(q, giant.c), giant.axis, -giant.spin);
      faunaStep(stage.pop, scene, giant, fixed(cam.p), T, scene.mt, []);
      for (const m of faunaNear(scene, giant, fixed(cam.p), T, scene.seed, scene.mt, stage.pop)) {
        out.push(m.sp === 'glint' ? { mesh: 'speck', p: m.p, glint: m.glint } : { id: `fauna:${m.id}`, mesh: 'fauna', sp: m.sp, p: m.p, f: m.f, r: m.r, u: m.u, frame: m.frame, kb: m.kb, amb: m.sp === 'knockbell' ? 0.35 : m.sp === 'glintAdult' ? 0.6 : 0.5 });
      }
      return out;
    },
    frameXf: (fr) => (scene.byId[fr.id] ? { toLocal: (q) => fromWorld(scene, fr, q), toWorld: (q) => toWorld(scene, fr, q) } : null),
  };
  return stage;
}

/** The sky with no stars in it (the camera's exposure is for the sunlit ground, as the Apollo photograph's was), for scenes on the Moon. */
export const blackSky = (sky) => ({ ...sky, stars: [], nebulae: [], band: sky.band ? { ...sky.band, points: [], field: 0 } : sky.band, asterisms: [] });

/** A stage's camera at t seconds in: its base frame drifted round its loop (menuscene.js menuCam's, with the stage's own drift). */
export function driftCam(stage, t) {
  const D = stage.drift, a = (2 * Math.PI * t) / D.period, B = stage.base;
  const off = v3.add(v3.add(v3.mul(B.r, D.side * Math.sin(a)), v3.mul(B.u, D.rise * Math.sin(2 * a))), v3.mul(B.f, (D.dolly * (1 - Math.cos(a))) / 2));
  const o = ortho(v3.add(B.f, v3.mul(B.r, D.pan * Math.sin(a))), B.u);
  return { p: v3.add(B.p, off), f: o.f, r: o.r, u: o.u };
}

/** The stage of scene i (1–4 of the list, the others' staging above; the spire's is menuscene.js's own). */
export function stageOf(i, space) {
  if (i === 1) return stageEarth(space);
  if (i === 2) return stagePluto(space);
  if (i === 3) return stageEarthrise(space);
  if (i === 4) return stageAerostat(space);
  const f = NEW_STAGES3[MENU_SCENES[i] && MENU_SCENES[i].id] || NEW_STAGES[MENU_SCENES[i] && MENU_SCENES[i].id];
  return f ? f(space) : null;
}
export { advance };
