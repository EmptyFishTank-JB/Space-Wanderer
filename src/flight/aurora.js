// A gas giant's polar auroras (drawn by the card only: the giant's face shader from orbit, the air's over pass from inside the
// upper air). Each giant has a magnetic axis a little off its spin axis (a few degrees for a gas giant, tens for an ice giant:
// the real ones' where the world is real), an auroral oval round each magnetic pole where the curtains hang, a faint glow over
// the cap inside it, and a hydrogen air's colors: the Balmer lines' red and blue-violet, so a giant's aurora is a pink to
// magenta curtain going violet at its top, not Earth's oxygen green. Brightest on the night side; on the day side washed out.
//
//   auroraOf(body) -> { pole (unit, body-fixed: z the spin axis), colat (rad: the oval's distance from the magnetic pole), width
//     (rad: the oval's half-width), strength (0..1.5), color (the curtain's foot, 0..255), top (its top's), h0, hw (km over the
//     1-bar level: the curtains' middle and half-height), seed }
//   auroraField(A, b, t, fine) -> 0..about 1.3: how much curtain there is over the body-fixed direction b at mission time t (the same
//     function as the shaders' auroraAt; for the tests and the tools); fine 0..1 adds the curtains' rays (some tens of km apart: the
//     sky seen from under them has them; from orbit they'd be finer than a pixel)
import { strHash, hash } from '../render/gfx.js';
import { weatherOf } from './atmosphere.js';

const D = Math.PI / 180;
/** The real giants' magnetic tilts (degrees) and how far their ovals lie from the magnetic pole. */
const REAL = {
  jupiter: { tilt: 9.6, colat: 16, strength: 1.2 },
  saturn: { tilt: 0.1, colat: 15, strength: 0.8 },
  uranus: { tilt: 59, colat: 18, strength: 0.45 },
  neptune: { tilt: 47, colat: 20, strength: 0.45 },
  mavis: { tilt: 7.5, colat: 14, strength: 1.1 },
};
const cache = new Map();
/** A giant's auroras (see the header); null for a world that isn't a giant. */
export function auroraOf(body) {
  const sim = body.b || body, type = sim.type || body.type;
  if (type !== 'gas_giant' && type !== 'ice_giant') return null;
  const W = weatherOf(body), key = `${body.seed || 0}:${body.id}:${W.id}`;
  let A = cache.get(key);
  if (A) return A;
  const h = strHash(`${key}:aurora`), ice = type === 'ice_giant', r = REAL[W.id];
  const tilt = (r ? r.tilt : ice ? 20 + 35 * hash(h, 1) : 2 + 10 * hash(h, 1)) * D, az = hash(h, 2) * Math.PI * 2;
  A = {
    pole: [Math.sin(tilt) * Math.cos(az), Math.sin(tilt) * Math.sin(az), Math.cos(tilt)],
    colat: (r ? r.colat : 12 + 8 * hash(h, 3)) * D, width: (0.8 + 0.6 * hash(h, 4)) * D,
    strength: r ? r.strength : (ice ? 0.4 : 0.8) + 0.5 * hash(h, 5),
    color: ice ? [150, 105, 255] : [255, 80, 175], top: ice ? [90, 120, 255] : [170, 90, 255],
    h0: 450 + 250 * hash(h, 6), hw: 220 + 120 * hash(h, 7), seed: h % 9973,
  };
  if (cache.size > 16) cache.delete(cache.keys().next().value);
  cache.set(key, A);
  return A;
}

// (the shaders' 1D noise, giantflow.js vn1's table as a hash: the same here so the tests see what the card draws)
function h1(i, s) {
  let x = (Math.imul(i & 4095, 374761393) ^ Math.imul(s, 668265263)) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
/** 1D value noise whose cells repeat every n (so a noise of u * n round the oval meets itself where u wraps). */
function vn(x, s, n) { const i = Math.floor(x), u = x - i, w = u * u * (3 - 2 * u), i0 = ((i % n) + n) % n, i1 = (i0 + 1) % n; return h1(i0, s) + (h1(i1, s) - h1(i0, s)) * w; }

/** How much curtain over body-fixed direction b (unit) at time t: the oval's band, wavy and rayed, and the cap's glow. */
export function auroraField(A, b, t, fine = 0) {
  const cm = b[0] * A.pole[0] + b[1] * A.pole[1] + b[2] * A.pole[2], hemi = cm < 0 ? -1 : 1;
  const th = Math.acos(Math.min(1, Math.abs(cm)));
  if (th > A.colat + 9 * A.width) return 0;
  const m = A.pole.map((x) => x * hemi), ref = Math.abs(m[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  let e1 = [m[1] * ref[2] - m[2] * ref[1], m[2] * ref[0] - m[0] * ref[2], m[0] * ref[1] - m[1] * ref[0]];
  const l = Math.hypot(...e1); e1 = e1.map((x) => x / l);
  const e2 = [m[1] * e1[2] - m[2] * e1[1], m[2] * e1[0] - m[0] * e1[2], m[0] * e1[1] - m[1] * e1[0]];
  const phi = Math.atan2(b[0] * e2[0] + b[1] * e2[1] + b[2] * e2[2], b[0] * e1[0] + b[1] * e1[1] + b[2] * e1[2]), u = (phi / (Math.PI * 2)) + 0.5;
  const s = A.seed + (hemi < 0 ? 37 : 0);
  const wav = (vn(u * 5 + t * 0.004, s + 1, 5) - 0.5) * 5 + (vn(u * 13 - t * 0.011, s + 2, 13) - 0.5) * 2 + (vn(u * 90 + t * 0.03, s + 5, 90) - 0.5) * 0.8;
  const x = (th - A.colat) / A.width + wav, arc = 0.5 + 0.5 * Math.cos(x * 4.2 + 2.6 * vn(u * 23 - t * 0.02, s + 7, 23)), oval = Math.exp(-x * x) * (0.1 + 0.9 * arc ** 6);
  const patch = 0.45 + 0.55 * vn(u * 7 - t * 0.006, s + 3, 7), rays = (0.35 + 0.65 * vn(u * 40 + t * 0.05, s + 4, 40) ** 2) * (0.35 + 0.65 * vn(u * 400 + t * 0.3, s + 6, 400));
  const cap = 0.015 * Math.max(0, Math.min(1, (A.colat - th) / A.colat));
  const streak = fine > 0 ? 1 - fine + fine * (0.25 + 1.2 * vn(u * 2400 + t * 0.8, s + 8, 2400) ** 3) : 1;
  return A.strength * (oval * patch * rays * streak + cap);
}

/** The aurora's clock as the shaders take it: mission time folded so float32 keeps its fractions (a seam every 5.5 hours). */
/**
 * Whether any curtain can be in sight from an eye (body-fixed km from the middle, R the 1-bar radius): its magnetic
 * colatitude, either pole's, within the oval's reach plus how far round the world the eye sees the curtains' tops. The air's
 * over pass is handed none otherwise (it costs nothing where no aurora can be seen).
 */
export function auroraSeen(A, eye, R) {
  if (!A) return false;
  const d = Math.hypot(eye[0], eye[1], eye[2]), top = R + A.h0 + 4 * A.hw;
  if (d <= 0) return false;
  const reach = Math.acos(Math.min(1, R / Math.max(R, d))) + Math.acos(R / top) + A.colat + 9 * A.width + 0.02;
  const th = Math.acos(Math.min(1, Math.abs(eye[0] * A.pole[0] + eye[1] * A.pole[1] + eye[2] * A.pole[2]) / d));
  return th < reach;
}
/** How much of a curtain's light at z half-heights (hw) from its middle h0: a sharp lower border, a long fading top. */
export const curtainProfile = (z) => (z < 0 ? Math.exp(-((2.2 * z) ** 2)) : Math.exp(-0.9 * z));
export const auroraClock = (t) => ((t % 20000) + 20000) % 20000;
/** The four vec4s a shader is handed: pole and strength; colat, width, clock, seed; foot color and h0; top color and hw. */
export function auroraVec4s(A, t) {
  if (!A) return [[0, 0, 1, 0], [0, 1, 0, 0], [0, 0, 0, 0], [0, 0, 0, 1]];
  return [[...A.pole, A.strength], [A.colat, A.width, auroraClock(t), A.seed], [...A.color, A.h0], [...A.top, A.hw]];
}
/** GLSL: auroraField, line for line (A0: pole, strength; A1: colat, width, clock, seed). Needs nothing else. */
export const AURORA_GLSL = `
float aurH1(int i, int s) {
  uint x = (uint(i & 4095) * 374761393u) ^ (uint(s) * 668265263u);
  x = (x ^ (x >> 13)) * 1274126177u;
  return float(x ^ (x >> 16)) / 4294967296.0;
}
float aurVn(float x, int s, int n) { float fi = floor(x), u = x - fi, w = u * u * (3.0 - 2.0 * u); int i0 = ((int(fi) % n) + n) % n, i1 = (i0 + 1) % n; float a = aurH1(i0, s); return a + (aurH1(i1, s) - a) * w; }
float auroraAt(vec3 b, vec4 A0, vec4 A1, float fine) {
  if (A0.w <= 0.0) return 0.0;
  float cm = dot(b, A0.xyz), hemi = cm < 0.0 ? -1.0 : 1.0;
  if (abs(cm) < cos(min(3.0, A1.x + 9.0 * A1.y))) return 0.0; // (far from either oval: no acos)
  float th = acos(min(1.0, abs(cm)));
  if (th > A1.x + 9.0 * A1.y) return 0.0;
  vec3 m = A0.xyz * hemi, rf = abs(m.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 e1 = normalize(cross(m, rf)), e2 = cross(m, e1);
  float phi = atan(dot(b, e2), dot(b, e1)), u = phi / 6.283185307179586 + 0.5, t = A1.z;
  int s = int(A1.w) + (hemi < 0.0 ? 37 : 0);
  float wav = (aurVn(u * 5.0 + t * 0.004, s + 1, 5) - 0.5) * 5.0 + (aurVn(u * 13.0 - t * 0.011, s + 2, 13) - 0.5) * 2.0 + (aurVn(u * 90.0 + t * 0.03, s + 5, 90) - 0.5) * 0.8;
  float x = (th - A1.x) / A1.y + wav, arc = 0.5 + 0.5 * cos(x * 4.2 + 2.6 * aurVn(u * 23.0 - t * 0.02, s + 7, 23)), a2 = arc * arc, oval = exp(-x * x) * (0.1 + 0.9 * a2 * a2 * a2);
  float patchK = 0.45 + 0.55 * aurVn(u * 7.0 - t * 0.006, s + 3, 7), rv = aurVn(u * 40.0 + t * 0.05, s + 4, 40), rays = (0.35 + 0.65 * rv * rv) * (0.35 + 0.65 * aurVn(u * 400.0 + t * 0.3, s + 6, 400));
  float cap = 0.015 * clamp((A1.x - th) / A1.x, 0.0, 1.0);
  float sv = fine > 0.0 ? aurVn(u * 2400.0 + t * 0.8, s + 8, 2400) : 0.0, streak = fine > 0.0 ? 1.0 - fine + fine * (0.25 + 1.2 * sv * sv * sv) : 1.0;
  return A0.w * (oval * patchK * rays * streak + cap);
}
`;
