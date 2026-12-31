// Temporal anti-aliasing (TAA) and temporal upscaling (TAAU) for the card's flight frame: the parts that are only numbers, kept apart from the card's
// passes (src/render/gpu/taa-gl.js) so the tests can run them in Node. docs/taa/README.md has the whole design; in short:
//
// THE JITTER. Each frame the view is turned by a fraction of a pixel (a Halton (2, 3) point in a pixel), so over a few frames every pixel has been
// sampled at many places inside it. The turn is a turn of the CAMERA (jitterCam: its axes rotated by jx / focal and jy / focal), not a shift of each
// pass's projection, so every pass of the frame, the card's and the processor's alike, is jittered the same way with nothing changed in any of them.
// A turn about the eye moves every point on the picture the same way whatever its distance (it is a homography, the same for the sky and for the
// cockpit), so the resolve undoes it exactly: for each output pixel it finds where that pixel's ray fell in this frame's jittered picture.
//
// THE MOTION. Each output pixel's point is found from the frame's depth (1/z in meters along the jittered camera's forward axis) and carried back to
// where it was in the last frame: the static world by the camera's own move; anything inside one of up to TAA_OBJ spheres by that sphere's rigid move
// (motionList: the ships and craft of the scene by their world frames, a station by its spin, the nearest worlds by their spin and orbit, the cockpit
// with the craft's frame), written so float32 on the card keeps the precision (P' = P + E P + t, E and t worked out here in doubles). The sky
// (depth 0) moves by the camera's turn alone; the cab's 2D art (depth 1000: one millimeter) stays where it is on the screen.
//
// THE MODES (taaPlan): 'taa' at a render scale over 1X (jitter, the full resolve, a light sharpening); 'still' at 1X (no jitter and no resampling blur:
// the history fetched pixel for pixel, only the shimmer between frames calmed, so the hard pixel look stays); 'up' (temporal upscaling: drawn at
// upScaleOf(out) and resolved into the output scale's picture, the output keeping detail from the jittered frames before).
//
// Importable in Node: nothing runs on load.

/** The most motion spheres the resolve takes (the shader's loop bound; the nearest kept). */
export const TAA_OBJ = 16;
/** The jitter's sequence length: 8 at a native scale, 16 when upscaling (more places in each output pixel to fill). */
export const JITTER_N = { taa: 8, up: 16 };
/** What the render scale's upscale choice draws at, as a share of the output scale (0.5: 1080p drawn at 540p; ?taau=0.67 for 720p). */
export const UP_RATIO = 0.5;
/**
 * The tunable numbers (docs/taa/README.md has the reasons): the current frame's share where the history holds (alpha: about a 10-frame window at 60 a
 * second), the upscale's (each output pixel sees a near sample only some frames: a longer window), its floor, the still mode's, the share in a giant's air or a cloud deck (more history: the ray-march noise averaged over more frames), the
 * clip box's half width in standard deviations (gamma, tighter as the picture moves), the depth difference past which a point was hidden last frame
 * (disocclusion), and the sharpening after the resolve.
 */
export const TAA_TUNE = { alpha: 0.1, alphaUp: 0.07, alphaMin: 0.02, alphaStill: 0.25, alphaVolume: 0.06, gamma: 1.25, gammaMoving: 0.85, disocclusion: 0.12, sharpen: 0.3, sharpenUp: 0.5, cab: 500 };

/** The radical inverse of i in base b: the Halton sequence's i-th point (i from 1). */
export function halton(i, b) {
  let f = 1, r = 0;
  while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); }
  return r;
}
/** The jitter for frame number `frame` (any integer), a cycle of n: [jx, jy] in pixels, each in (-0.5, 0.5). */
export function jitterAt(frame, n = JITTER_N.taa) {
  const i = (((frame % n) + n) % n) + 1;
  return [halton(i, 2) - 0.5, halton(i, 3) - 0.5];
}

// ── small vector helpers (doubles) ──
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/**
 * The camera turned so the picture moves by (jx, jy) pixels at its middle (x right, y down), at the picture's focal length (px). The axes stay
 * orthonormal and keep their handedness (Gram-Schmidt from the turned forward axis); the position is the camera's. Other fields are kept.
 */
export function jitterCam(cam, jx, jy, focal) {
  const a = jx / focal, b = jy / focal;
  // (a point straight ahead lands at x = W/2 + F (f . rJ) / (f . fJ): fJ = f - r a + u b moves it by +jx right and +jy down)
  const f = norm(add(add(cam.f, mul(cam.r, -a)), mul(cam.u, b)));
  const r = norm(sub(cam.r, mul(f, dot(cam.r, f))));
  const u0 = sub(cam.u, mul(f, dot(cam.u, f)));
  const u = norm(sub(u0, mul(r, dot(u0, r))));
  return { ...cam, f, r, u };
}
/** The camera's axes as the rows of a matrix [r, u, f] (camera space: x right, y up, z forward). */
export const axesOf = (cam) => [cam.r, cam.u, cam.f];
/** A rows' matrix times its other's transpose: B's axes seen in A's camera space (rows = B's axes in A's coordinates), 9 numbers row by row. */
export function relAxes(B, A) {
  const out = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out[i * 3 + j] = dot(B[i], A[j]);
  return out;
}
/** A 3 x 3 (row by row) times a vector. */
export const m3v = (M, v) => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2]];

/** The render scale the upscale choice draws at for an output scale: its share (ratio) rounded to a half step (the flight renderer's own steps), never under 1X nor over the output. */
export function upScaleOf(out, ratio = UP_RATIO) {
  const s = Math.round(out * ratio * 2) / 2;
  return Math.max(1, Math.min(out, s));
}

/**
 * The frame's TAA plan, or null for none: o { aa (the ANTI-ALIASING row), up (an upscale's output scale, or 0), scale (the render scale being drawn),
 * out (the output scale), search (?taa=0 off, ?taa=1 on at any scale, ?taajitter=0 no jitter (a measurement)) }.
 * Returns { mode: 'taa' | 'still' | 'up', jitter: bool, n (the jitter's cycle), s (render over output, 1 or less), sharpen }.
 */
export function taaPlan({ aa, up = 0, scale = 1, out = scale, search = '' }) {
  const q = (k) => { const m = new RegExp(`[?&]${k}=([\\w.]+)`).exec(search || ''); return m ? m[1] : null; };
  if (q('taa') === '0') return null;
  const asked = aa === 'taa' || q('taa') === '1';
  const upOn = !!up && out > scale;
  if (!asked && !upOn) return null;
  const s = upOn ? scale / out : 1;
  const mode = upOn ? 'up' : scale <= 1 ? 'still' : 'taa';
  const jitter = mode !== 'still' && q('taajitter') !== '0';
  const sh = q('taasharp');
  return { mode, jitter, n: mode === 'up' ? JITTER_N.up : JITTER_N.taa, s, sharpen: sh != null ? Math.max(0, Math.min(1, +sh)) : mode === 'still' ? 0 : mode === 'up' ? TAA_TUNE.sharpenUp : TAA_TUNE.sharpen };
}

/**
 * A rigid thing's move between the last frame and this one, as the resolve takes it in the current camera's space (meters, x right, y up, z forward):
 * cur, prev { c (world km), f, r, u (world unit axes) }, A the current camera's rows (axesOf), eye (world km). Returns { c (center), E (9: D - I), t }
 * so that a point P on it now was at P + E P + t (D the frame's turn from now to then, in camera space). Worked out in doubles: c' - D c is small
 * where c and c' are millions of meters away (a world's center), which float32 on the card could not subtract.
 */
export function rigidMove(cur, prev, A, eye) {
  const Bc = [cur.f, cur.r, cur.u], Bp = [prev.f, prev.r, prev.u];
  // D (world) = Bp^T Bc  (a vector's coordinates on the thing's axes now, laid on its axes then); in camera space: A D A^T
  const Dw = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) Dw[i * 3 + j] = Bp[0][i] * Bc[0][j] + Bp[1][i] * Bc[1][j] + Bp[2][i] * Bc[2][j];
  const cw = mul(sub(cur.c, eye), 1000), cpw = mul(sub(prev.c, eye), 1000);
  const tw = sub(cpw, m3v(Dw, cw));
  const toCam = (v) => [dot(A[0], v), dot(A[1], v), dot(A[2], v)];
  // camera space: A Dw A^T
  const AD = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) AD[i * 3 + j] = A[i][0] * Dw[j] + A[i][1] * Dw[3 + j] + A[i][2] * Dw[6 + j];
  const E = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) E[i * 3 + j] = AD[i * 3] * A[j][0] + AD[i * 3 + 1] * A[j][1] + AD[i * 3 + 2] * A[j][2] - (i === j ? 1 : 0);
  return { c: toCam(cw), E, t: toCam(tw) };
}
/** A world's frame (its center and its turned axes) from its center, its basis [e1, e2, axis] and its spin (rad): what rigidMove takes. */
export function spunFrame(c, basis, spin) {
  const [e1, e2, ax] = basis, cs = Math.cos(spin), sn = Math.sin(spin);
  const rot = (v) => { const d = dot(ax, v), x = [ax[1] * v[2] - ax[2] * v[1], ax[2] * v[0] - ax[0] * v[2], ax[0] * v[1] - ax[1] * v[0]]; return [v[0] * cs + x[0] * sn + ax[0] * d * (1 - cs), v[1] * cs + x[1] * sn + ax[1] * d * (1 - cs), v[2] * cs + x[2] * sn + ax[2] * d * (1 - cs)]; };
  return { c, f: rot(e1), r: rot(e2), u: ax };
}

/**
 * The motion spheres for this frame: things { key, c, f, r, u (world), rad (m) } now, the map of where each key was last frame (prev: key -> { c, f, r, u }),
 * the current camera (cam: { p, f, r, u }). A thing with no last place, or one that jumped more than `jumpKm` (a respawn, a new thing under an old
 * key), is left out (the static world's move then, with the clip box to catch it). The TAA_OBJ nearest (by distance to the sphere), ordered smallest
 * first (the resolve takes the first sphere a point is in: a ship in a hangar is the ship's, not the station's). Returns [{ key, c, rad, E, t }].
 */
export function motionList(things, prev, cam, { jumpKm = 5, max = TAA_OBJ } = {}) {
  const A = axesOf(cam), out = [];
  for (const T of things) {
    const P = prev && prev.get(T.key);
    if (!P || !(T.rad > 0)) continue;
    if (Math.hypot(T.c[0] - P.c[0], T.c[1] - P.c[1], T.c[2] - P.c[2]) > (T.jumpKm ?? jumpKm)) continue; // (T.jumpKm: a world's own, which moves far in a frame along its orbit)
    const m = rigidMove(T, P, A, cam.p);
    const d = Math.hypot(m.c[0], m.c[1], m.c[2]) - T.rad;
    out.push({ key: T.key, c: m.c, rad: T.rad, E: m.E, t: m.t, d });
  }
  out.sort((a, b) => a.d - b.d);
  const kept = out.slice(0, max);
  kept.sort((a, b) => a.rad - b.rad);
  return kept;
}
/** The spheres packed for the shader: three vec4 arrays of TAA_OBJ (center and radius; t; E's rows as three vec4 each), and the count. */
export function packMotion(list) {
  const C = new Float32Array(TAA_OBJ * 4), T = new Float32Array(TAA_OBJ * 4), E = new Float32Array(TAA_OBJ * 12);
  const n = Math.min(TAA_OBJ, list.length);
  for (let i = 0; i < n; i++) {
    const m = list[i];
    C.set([m.c[0], m.c[1], m.c[2], m.rad], i * 4);
    T.set([m.t[0], m.t[1], m.t[2], 0], i * 4);
    for (let r = 0; r < 3; r++) E.set([m.E[r * 3], m.E[r * 3 + 1], m.E[r * 3 + 2], 0], i * 12 + r * 4);
  }
  return { C, T, E, n };
}

/**
 * The resolve's camera numbers: cur, prev { cam (unjittered), camJ (jittered), Wo, Ho, Fo (output size and focal), Wr, Hr, Fr (the drawn picture's) }.
 * Returns { MJ (the current jittered axes in the current camera's space, 9), MP (the last unjittered camera's, 9), MPJ (the last jittered's, 9),
 * dp (the last eye less this one, meters, in the current camera's space) } or null where there is no last frame.
 */
export function resolveMats(cur, prev) {
  const A = axesOf(cur.cam);
  const MJ = relAxes(axesOf(cur.camJ), A);
  if (!prev) return { MJ, MP: null, MPJ: null, dp: null };
  const dpw = mul(sub(prev.cam.p, cur.cam.p), 1000);
  return { MJ, MP: relAxes(axesOf(prev.cam), A), MPJ: relAxes(axesOf(prev.camJ), A), dp: [dot(A[0], dpw), dot(A[1], dpw), dot(A[2], dpw)] };
}
/**
 * Whether the last frame's history can be used for this one: the same sizes and mode, the frame right after it (fx.frame), no cut (the camera
 * turned under maxTurn rad and moved under maxKm), the same scene. Else the resolve starts again from this frame alone.
 */
export function historyOk(cur, prev, { maxTurn = 0.6, maxKm = 200 } = {}) {
  if (!prev) return false;
  if (cur.Wo !== prev.Wo || cur.Ho !== prev.Ho || cur.Wr !== prev.Wr || cur.Hr !== prev.Hr || cur.mode !== prev.mode) return false;
  if (cur.frame != null && prev.frame != null && cur.frame !== prev.frame + 1) return false;
  if (cur.scene !== prev.scene) return false;
  if (dot(cur.cam.f, prev.cam.f) < Math.cos(maxTurn)) return false;
  return Math.hypot(...sub(cur.cam.p, prev.cam.p)) <= maxKm;
}
