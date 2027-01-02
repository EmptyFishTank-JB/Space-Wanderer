// Where the camera is, for the color grade (src/render/grade.js gradeTarget): each context's weight, 0..1, worked out from the frame's options each frame (render-post.js gpuTail).
//   giant   inside a giant's air (under its cloud tops' CLOUD_KM): the ice giant's cold grade, Mavis 1102's amber, any other's warm one; `deep` from its decks on down
//   night   near a world (in its air, or a few hundred km over an airless one) with its star below the horizon
//   sunset  in a world's air with its star low: up from just under the horizon, gone by about 17 degrees up
//   under   under a sea (gpu-under.js's depth, m): the water's grade, deeper by 80 m
//   walk    the walk's place (view.js hands it over with the walk's cover: o.gradeWalk)
//   jump    Continuum's jump (o.jump): its share of the picture (1 less the system's)
//   key     the light's level against the star's full light, for the eye (hdr-look.js eyeAdapt): 1 in sunlight and in space, an interior's lamps (on foot, a station's hangar)
//           INTERIOR_KEY, dimmer at night, under water and deep in a giant: what the art draws at one brightness the eye takes as the light it really is
//   alert   the HUD's alert (hudstate.js S.alert, handed over by setGradeAlert: a frame late, eased anyway)
// Pure: the bodies' numbers only (positions in km, the star at the origin), so the tests can run it in Node.
import { CLOUD_KM, airDepth } from './render.js';
import { stationFrame, toStation, STATION } from './world3d.js';

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const GIANTS = ['gas_giant', 'ice_giant'];

let alertNow = 0, alertAt = -Infinity;
const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
/** The HUD's alert this frame (0 calm .. 1 act now), for the next frame's grade. */
export function setGradeAlert(a, now = clock()) { alertNow = Number.isFinite(a) ? clamp01(a) : 0; alertAt = now; }
/** The alert as last handed over, or 0 once the HUD has not said for half a second (on foot, in a menu: no HUD drawn). window.__gradeAlert (a number) holds it, for the pictures. */
export const gradeAlert = (now = clock()) => (typeof globalThis.__gradeAlert === 'number' ? clamp01(globalThis.__gradeAlert) : now - alertAt < 500 ? alertNow : 0);

let placeNow = null, placeAt = -Infinity;
/** The walk's place this frame (view.js, on foot; null at the helm), for the walk's own picture end (grade-end.js). */
export function setGradePlace(place, now = clock()) { placeNow = place || null; placeAt = now; }
let placeSrc = null;
/** Where the walk's place is read from (view.js: the pilot's walk), for the walk's own picture end, which runs only on foot. */
export function setGradePlaceSource(fn) { placeSrc = typeof fn === 'function' ? fn : null; }
/** The walk's place as last handed over (null once not said for half a second), else as its source says. */
export const gradePlace = (now = clock()) => (now - placeAt < 500 ? placeNow : placeSrc ? placeSrc() || null : null);

/** A giant's kind of grade: the ice giant's, Mavis 1102's, or the warm one. */
export const giantKind = (b) => (b.type === 'ice_giant' ? 'ice' : b.b && b.b.authored === 'mavis' ? 'mavis' : 'warm');
/** The sunset's weight for the star's cosine over the horizon. */
export const sunsetK = (sunUp) => smooth(-0.14, 0.0, sunUp) * (1 - smooth(0.1, 0.3, sunUp));
/** The night side's weight for the star's cosine over the horizon. */
export const nightK = (sunUp) => smooth(-0.04, -0.24, sunUp);

/** The light key of an interior lit by lamps (on foot, a station's hangar), against sunlight. */
export const INTERIOR_KEY = 0.12;
/** Whether the camera is inside a station's hangar hall (the station's frame, m: world3d.js STATION.hangar). */
export function inHangar(sc, cam) {
  for (const st of sc.stations || (sc.station ? [sc.station] : [])) {
    if (!st || !st.c || len(sub(cam.p, st.c)) > 2) continue;
    const H = STATION.hangar, q = toStation(stationFrame(st, sc.t), cam.p);
    if (q[0] >= H.x[0] && q[0] <= H.x[1] && Math.abs(q[1]) <= H.A && Math.abs(q[2]) <= H.A) return true;
  }
  return false;
}
/** The light key for a state (gradeState's) and whether the camera is in a hangar. */
export function lightKey(s, hangar = false) {
  if (s.walk || hangar) return INTERIOR_KEY;
  let k = 1;
  k *= 1 - 0.7 * s.night;
  if (s.giant) k *= 1 - 0.65 * s.giant.k * s.giant.deep;
  if (s.under) k *= 1 - s.under.k * (0.5 + 0.35 * s.under.deep);
  return k;
}

/**
 * The contexts' weights for a frame: o (the frame's options: scene, cam, jump, gradeWalk), underM (m under a sea, gpu-under.js's depth; null where not under one).
 * Returns gradeTarget's argument: { night, sunset, giant, under, walk, jump, alert }, and the eye's light key (key) and whether in a hangar (hangar).
 */
export function gradeState(o, underM = null) {
  const s = { night: 0, sunset: 0, giant: null, under: null, walk: o.gradeWalk || null, jump: 0, alert: gradeAlert() };
  if (o.jump && o.jump.jv) s.jump = clamp01(1 - (o.jump.jv.sceneK ?? 1));
  if (underM != null && underM > 0) s.under = { k: smooth(0, 1.5, underM), deep: smooth(8, 80, underM) };
  const sc = o.scene, cam = o.cam;
  s.key = lightKey(s);
  if (!sc || !cam || !sc.bodies) return s;
  let solidB = null, solidAlt = Infinity, giantB = null, giantAlt = Infinity;
  for (const b of sc.bodies) {
    if (b.kind === 'star' || !b.c || !(b.R > 0)) continue;
    const alt = len(sub(cam.p, b.c)) - b.R;
    if (GIANTS.includes(b.type)) { if (alt < giantAlt) { giantAlt = alt; giantB = b; } } else if (alt < solidAlt) { solidAlt = alt; solidB = b; }
  }
  if (giantB && giantAlt < CLOUD_KM) s.giant = { kind: giantKind(giantB), k: smooth(CLOUD_KM, CLOUD_KM * 0.4, giantAlt), deep: smooth(40, -120, giantAlt) };
  if (solidB) {
    const up = sub(cam.p, solidB.c), r = len(up), Lr = len(cam.p), sunUp = Lr > 0 && r > 0 ? -(up[0] * cam.p[0] + up[1] * cam.p[1] + up[2] * cam.p[2]) / (r * Lr) : 1;
    const air = solidB.atmosphere && solidB.atmosphere !== 'none', D = air ? airDepth(solidB) : 0;
    const near = air ? 1 - smooth(D, 3 * D, solidAlt) : 1 - smooth(30, 300, solidAlt);
    s.night = near * nightK(sunUp);
    if (air) s.sunset = (1 - smooth(0.5 * D, 1.5 * D, solidAlt)) * sunsetK(sunUp) * (solidB.atmosphere === 'thin' ? 0.6 : 1);
  }
  s.hangar = !s.walk && inHangar(sc, cam);
  s.key = lightKey(s, s.hangar);
  return s;
}
