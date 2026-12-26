// THE TERRAIN'S LONG SHADOWS (terrain landforms stage 2, terrain version 3, card only): the sun's shadow of the ground over the ground, kilometers long at a low sun. Pure planning and the GLSL, with
// the WebGL2 work in TerrainShadow at the end (a card's context is handed in; importable in Node, nothing runs on load).
//
// THE MAPS. Up to five nested windows of NW x NW points round the eye, each a square of one cube face's own lattice (cubesphere.js: the same mapping the patches use), so a point is a fixed place on the
// world and never slides as the eye moves: nothing can crawl. Spacings 16 m, 64 m, 256 m, 1 km and 4 km (windows 6 km to 1,500 km); three are kept at a time, chosen by the eye's height. For each:
//   1. HEIGHTS: the world's own version 3 function (gpu-terrain-glsl.js terrain3At) at that spacing, so what the grid cannot carry is left out, as on the drawn patches.
//   2. THE MARCH: from every point toward the star along the great circle, the highest "shadow height" any ground on the way gives: a ray from a point at height h0 at elevation E passes an arc t at
//      height (R + h0) cos E / cos(E + t) - R, so ground of height h there puts the point in shadow while h0 < h (cos t - tan E sin t) - R (1 - cos t) - R tan E sin t. The world's curvature is in it.
//   Stored: that shadow height, the penumbra's half width (the star's disc at the occluder's distance, and a floor of the grid's own), and the point's height. A pixel is lit where its ground stands over
//   the shadow height: one bilinear look into each map.
// REFRESH. The work is cut into slices, so many rows a frame (nothing waits for it); a level is built into a spare texture and copied in whole, so no seam shows. Heights are made again only when the eye
// has moved an eighth of a window; the march again when the star has moved 0.03 degrees in the world's frame or the heights have changed. A new level fades in. Nothing is read back.
import { FACES, faceDir, dirToFace, edgeM } from './cubesphere.js';

export const NW = 384, LEVELS = 5, ACTIVE = 3;
export const SPACING_M = [16, 64, 256, 1024, 4096];
/** How far each level's march looks (m). */
export const REACH_M = [40000, 60000, 90000, 160000, 300000];
export const STEPS = 96;
/** The march starts this many of the level's spacings out. */
export const START_CELLS = 1.5;
/** The star's angular radius (rad), for the penumbra. */
export const SUN_RAD = 0.0047;
/** Rows of a level made a frame (heights; the march). */
export const HEIGHT_ROWS = 48, MARCH_ROWS = 24;
/** The sun's turn (rad, in the world's frame) past which a level's march is made again. */
export const SUN_STEP = 0.0005;
/** A window's center is kept on multiples of this many points, and moved once the eye is this far (points) from it. */
export const SNAP = 32, RECENTER = NW / 8;

/** The lattice's step (in the face's u, -1..1) of each level on a world of radius Rm (m), and the spacing it comes to at a face's middle. A small world's coarse windows are held to a quarter face. */
export function levelSteps(Rm) {
  const face = edgeM(Rm, 0);
  return SPACING_M.map((s) => { const du = Math.min((2 * s) / face, 1.2 / NW); return { du, sM: (du * face) / 2 }; });
}
/** The levels kept for an eye altM over the ground: three, the finest one a pixel there can use. */
export function activeLevels(altM) {
  const k0 = altM < 8000 ? 0 : altM < 40000 ? 1 : 2;
  return [k0, k0 + 1, k0 + 2];
}
/** The window of level lv round the eye's direction: { f (face), i0, j0 (its first point, whole steps of du from u = -1), du, sM }. */
export function windowAt(steps, lv, dir) {
  const { du, sM } = steps[lv], { f, u, v } = dirToFace(dir);
  const at = (x) => Math.round(((x + 1) / du - NW / 2) / SNAP) * SNAP;
  return { f, i0: at(u), j0: at(v), du, sM };
}
/** Whether the window still serves an eye at dir: its face, and the eye within RECENTER points of its middle. */
export function windowServes(win, dir) {
  const { f, u, v } = dirToFace(dir);
  if (!win || win.f !== f) return false;
  return Math.abs((u + 1) / win.du - win.i0 - NW / 2) <= RECENTER && Math.abs((v + 1) / win.du - win.j0 - NW / 2) <= RECENTER;
}
/** The direction of a window's point (i, j). */
export const pointDir = (win, i, j, out) => faceDir(win.f, -1 + (win.i0 + i) * win.du, -1 + (win.j0 + j) * win.du, out);

/** The shadow height (m) an occluder of height h (m) at arc t (rad) gives a point under a star at elevation E: the GLSL's own form (tests hold it to the plain geometry). */
export function shadowHeight(h, t, tanE, R) {
  const s = Math.sin(t), c = Math.cos(t), v = 2 * Math.sin(t / 2) ** 2;
  return h * (c - tanE * s) - R * v - R * tanE * s;
}
/** The march's distances (m) for a level of spacing sM reaching reach (m): STEPS of them, growing by one ratio. */
export function marchDistances(sM, reach) {
  const d0 = START_CELLS * sM, g = (reach / d0) ** (1 / (STEPS - 1));
  return Array.from({ length: STEPS }, (_, k) => d0 * g ** k);
}

/**
 * Which level to work on next. state: a level's { hWin (its heights' window or null), sWin (its shadow's), sun (the march's sun or null), age (frames since) }, one per level.
 * Returns { lv, what: 'height' | 'march' } or null. Levels with no shadow yet first (coarsest first: the finer marches read the coarser heights), then a window the eye has left, then the oldest march
 * whose sun has moved or whose heights are newer than it.
 */
export function nextJob(state, active, dir, sun) {
  const order = [...active].reverse();
  for (const lv of order) { const L = state[lv]; if (!L.sWin) return L.hWin && windowServes(L.hWin, dir) ? { lv, what: 'march' } : { lv, what: 'height' }; }
  for (const lv of order) if (!windowServes(state[lv].hWin, dir)) return { lv, what: 'height' };
  let best = null;
  for (const lv of order) {
    const L = state[lv], moved = Math.acos(Math.min(1, L.sun[0] * sun[0] + L.sun[1] * sun[1] + L.sun[2] * sun[2])) > SUN_STEP;
    if ((moved || L.sWin !== L.hWin) && (!best || L.at < state[best.lv].at)) best = { lv, what: 'march' };
  }
  return best;
}

// ───────── GLSL ─────────
const FACE_GLSL = (p) => `const vec3 ${p}N[6] = vec3[6](${FACES.map((f) => `vec3(${f[0].map((x) => `${x}.0`)})`)});
const vec3 ${p}S[6] = vec3[6](${FACES.map((f) => `vec3(${f[1].map((x) => `${x}.0`)})`)});
const vec3 ${p}T[6] = vec3[6](${FACES.map((f) => `vec3(${f[2].map((x) => `${x}.0`)})`)});`;

/**
 * The look into the shadow maps, for any shader: sunShadow(n, h) is how much of the star the ground at the body-fixed direction n, h meters over the radius, sees (0..1). uShOn all 0: 1.
 * uShW[k]: the level's shadow window (face, i0, j0, du); uShOn[k]: its strength.
 */
export const SHADOW_LIB = `
uniform highp sampler2DArray uShad; // (a layer a level: x the shadow height (m), y the penumbra's half width (m), z the point's height (m))
uniform vec4 uShW[${LEVELS}];
uniform float uShOn[${LEVELS}];
${FACE_GLSL('sh')}
float sunShadow(vec3 n, float h) {
  float vis = 1.0;
  for (int k = ${LEVELS - 1}; k >= 0; k--) {
    if (uShOn[k] <= 0.0) continue;
    vec4 w = uShW[k];
    int f = int(w.x + 0.5);
    float dn = dot(n, shN[f]);
    if (dn < 0.3) continue;
    vec2 uv = atan(vec2(dot(n, shS[f]), dot(n, shT[f])) / dn) * (4.0 / 3.14159265359);
    vec2 t = (uv + 1.0) / w.w - w.yz;
    float edge = min(min(t.x, t.y), min(${NW - 1}.0 - t.x, ${NW - 1}.0 - t.y));
    if (edge <= 1.0) continue;
    ivec2 i = ivec2(floor(t));
    vec2 fr = t - vec2(i);
    vec4 a = texelFetch(uShad, ivec3(i, k), 0), b = texelFetch(uShad, ivec3(i + ivec2(1, 0), k), 0), c = texelFetch(uShad, ivec3(i + ivec2(0, 1), k), 0), d = texelFetch(uShad, ivec3(i + ivec2(1, 1), k), 0);
    vec4 s = mix(mix(a, b, fr.x), mix(c, d, fr.x), fr.y);
    // (the pixel's own ground where it stands higher than the map's point: a crest keeps its sun; never lower, so no speckle from what the map's grid leaves out)
    float v = smoothstep(-1.5 * s.y, 0.5 * s.y, max(h, s.z) - s.x);
    vis = mix(vis, v, uShOn[k] * smoothstep(1.0, 40.0, edge));
  }
  return vis;
}
`;

/** The march: a row range of a level's window. uHgt: the heights (a layer a level), uHW[k] their windows, uHOn[k] whether there; uLv the level being made. */
export const MARCH_FS = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2DArray uHgt;
uniform vec4 uHW[${LEVELS}];
uniform float uHOn[${LEVELS}];
uniform float uHS[${LEVELS}]; // (the levels' spacings, m)
uniform int uLv;
uniform vec3 uSunB;
uniform vec4 uM; // x: the world's radius (m), y: the first distance (m), z: the ratio from step to step, w: the highest the ground stands (m)
layout(location = 0) out vec4 o;
${FACE_GLSL('mf')}
float heightIn(int k, vec3 n, out float ok) {
  ok = 0.0;
  vec4 w = uHW[k];
  int f = int(w.x + 0.5);
  float dn = dot(n, mfN[f]);
  if (uHOn[k] <= 0.0 || dn < 0.3) return 0.0;
  vec2 uv = atan(vec2(dot(n, mfS[f]), dot(n, mfT[f])) / dn) * (4.0 / 3.14159265359);
  vec2 t = (uv + 1.0) / w.w - w.yz;
  if (t.x < 0.0 || t.y < 0.0 || t.x > ${NW - 1}.0 - 0.001 || t.y > ${NW - 1}.0 - 0.001) return 0.0;
  ivec2 i = ivec2(floor(t));
  vec2 fr = t - vec2(i);
  ok = 1.0;
  return mix(mix(texelFetch(uHgt, ivec3(i, k), 0).x, texelFetch(uHgt, ivec3(i + ivec2(1, 0), k), 0).x, fr.x), mix(texelFetch(uHgt, ivec3(i + ivec2(0, 1), k), 0).x, texelFetch(uHgt, ivec3(i + ivec2(1, 1), k), 0).x, fr.x), fr.y);
}
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec4 w = uHW[uLv];
  int f = int(w.x + 0.5);
  float u = -1.0 + (w.y + float(P.x)) * w.w, v = -1.0 + (w.z + float(P.y)) * w.w;
  vec3 n = normalize(mfN[f] + mfS[f] * tan(u * 3.14159265359 / 4.0) + mfT[f] * tan(v * 3.14159265359 / 4.0));
  float h0 = texelFetch(uHgt, ivec3(P, uLv), 0).x, R = uM.x, s0 = uHS[uLv];
  float up = dot(n, uSunB);
  vec3 tg = uSunB - n * up;
  float tl = length(tg);
  float best = -1.0e6, bd = 0.0;
  if (tl > 1.0e-4) {
    vec3 t = tg / tl;
    float tanE = up / tl, d = uM.y;
    int k = uLv;
    for (int i = 0; i < ${STEPS}; i++) {
      // (the ray from here is over the highest ground: nothing farther can shade)
      if (h0 + d * tanE + d * d / (2.0 * R) > uM.w) break;
      float a = d / R;
      vec3 q = n * cos(a) + t * sin(a);
      // the level to read: this one, a coarser one far off (its grid's cells no finer than the steps out there), and coarser yet where the window ends
      while (k < ${LEVELS - 1} && uHS[k] * 100.0 < d && uHOn[k + 1] > 0.0) k++;
      float ok, h = heightIn(k, q, ok);
      for (int j = k + 1; j < ${LEVELS}; j++) { if (ok > 0.5) break; h = heightIn(j, q, ok); }
      if (ok > 0.5) {
        float s = sin(a), c = cos(a), vs = 2.0 * sin(a * 0.5) * sin(a * 0.5);
        float H = h * (c - tanE * s) - R * vs - R * tanE * s;
        if (H > best) { best = H; bd = d; }
      }
      d *= uM.z;
    }
  }
  o = vec4(best, max(2.0, bd * ${SUN_RAD * 1.6}) + 0.12 * s0, h0, 1.0);
}`;

export const FULL_VS = `#version 300 es
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

// ───────── the card ─────────
/** The units the builder reads its heights on, and makes its textures on. */
const UNIT = 12;

/**
 * The maps on a card. host: { make(vs, fs, what, samplers) (a linked program), heightProgram() (the height pass of a window: { p, u }, gpu-terrain-draw.js), setHeights(u) (the world's numbers and tables
 * on it) }. Call world(key) when the world changes, then step() once a frame.
 */
export class TerrainShadow {
  constructor(gl, host) {
    this.gl = gl; this.host = host;
    this.march = host.make(FULL_VS, MARCH_FS, 'shadow march', { uHgt: UNIT });
    this.mu = {}; for (const n of ['uHW', 'uHOn', 'uHS', 'uLv', 'uSunB', 'uM']) this.mu[n] = gl.getUniformLocation(this.march, n);
    const tex = (target, fmt, layers) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + UNIT);
      gl.bindTexture(target, t);
      if (layers) gl.texStorage3D(target, 1, fmt, NW, NW, layers); else gl.texStorage2D(target, 1, fmt, NW, NW);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(target, k, v);
      gl.bindTexture(target, null);
      return t;
    };
    this.hgt = tex(gl.TEXTURE_2D_ARRAY, gl.R32F, LEVELS); this.shad = tex(gl.TEXTURE_2D_ARRAY, gl.RGBA32F, LEVELS);
    this.hStage = tex(gl.TEXTURE_2D, gl.R32F, 0); this.sStage = tex(gl.TEXTURE_2D, gl.RGBA32F, 0);
    this.hFbo = gl.createFramebuffer(); this.sFbo = gl.createFramebuffer();
    for (const [f, t] of [[this.hFbo, this.hStage], [this.sFbo, this.sStage]]) { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.vao = gl.createVertexArray();
    this.uW = new Float32Array(LEVELS * 4); this.uOn = new Float32Array(LEVELS);
    this.key = null; this.reset();
    this.last = null;
  }
  reset() {
    this.state = Array.from({ length: LEVELS }, () => ({ hWin: null, sWin: null, sun: null, at: 0, on: 0 }));
    this.job = null; this.frame = 0;
    this.uOn.fill(0);
  }
  world(key, Rm, maxH) { if (key !== this.key) { this.key = key; this.reset(); this.Rm = Rm; this.steps = levelSteps(Rm); this.maxH = maxH; } }
  /**
   * A frame's slice. eye: the eye's direction (body-fixed, unit); sun: the star's; altM: the eye's height over the ground. For tools: rowsAt (rows a frame instead of HEIGHT_ROWS and MARCH_ROWS, and no
   * fade), all (everything left at once).
   */
  step({ eye, sun, altM, all = false, rowsAt = 0 }) {
    const gl = this.gl, active = activeLevels(altM);
    this.frame++;
    let rows = 0, done = 0, pending = false;
    for (let guard = 0; guard < (all ? 64 : 1); guard++) {
      if (!this.job) {
        const j = nextJob(this.state, active, eye, sun);
        if (!j) break;
        this.job = { ...j, row: 0, win: j.what === 'height' ? windowAt(this.steps, j.lv, eye) : this.state[j.lv].hWin, sun: [sun[0], sun[1], sun[2]] };
      }
      const J = this.job, n = all ? NW : Math.min(rowsAt || (J.what === 'height' ? HEIGHT_ROWS : MARCH_ROWS), NW - J.row);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
      gl.bindVertexArray(this.vao);
      gl.viewport(0, 0, NW, NW);
      gl.enable(gl.SCISSOR_TEST); gl.scissor(0, J.row, NW, n);
      gl.bindFramebuffer(gl.FRAMEBUFFER, J.what === 'height' ? this.hFbo : this.sFbo);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
      if (J.what === 'height') this.drawHeights(J); else this.drawMarch(J);
      gl.disable(gl.SCISSOR_TEST);
      J.row += n; rows += n;
      if (J.row >= NW) {
        const L = this.state[J.lv];
        gl.activeTexture(gl.TEXTURE0 + UNIT);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, J.what === 'height' ? this.hgt : this.shad);
        gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, J.lv, 0, 0, NW, NW);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
        if (J.what === 'height') L.hWin = J.win; else { L.sWin = J.win; L.sun = J.sun; L.at = this.frame; }
        this.job = null; done++;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindVertexArray(null);
    }
    // (the levels' strengths: a level fades in over half a second, and one no longer wanted fades out)
    for (let lv = 0; lv < LEVELS; lv++) {
      const L = this.state[lv], want = active.includes(lv) && L.sWin ? 1 : 0;
      L.on = all || rowsAt ? want : Math.max(0, Math.min(1, L.on + (want ? 1 : -1) / 30));
      this.uOn[lv] = L.on;
      if (L.sWin) { this.uW[lv * 4] = L.sWin.f; this.uW[lv * 4 + 1] = L.sWin.i0; this.uW[lv * 4 + 2] = L.sWin.j0; this.uW[lv * 4 + 3] = L.sWin.du; }
      if (active.includes(lv) && !L.sWin) pending = true;
    }
    this.last = { rows, done, pending, idle: !pending && active.every((lv) => { const L = this.state[lv]; return !!L.sWin && L.sWin === L.hWin && windowServes(L.hWin, eye); }), active: active.join(''), on: [...this.uOn].map((x) => +x.toFixed(2)) };
    return this.last;
  }
  drawHeights(J) {
    const gl = this.gl, H = this.host.heightProgram(), w = J.win;
    gl.useProgram(H.p);
    this.host.setHeights(H.u);
    // (the window's middle as the noise's lattice wants it: a whole 1024 m cell and the rest, in float64)
    const c = faceDir(w.f, -1 + (w.i0 + NW / 2) * w.du, -1 + (w.j0 + NW / 2) * w.du).map((x) => x * this.Rm), ci = c.map((x) => Math.floor(x / 1024));
    gl.uniform3i(H.u.uCi, ci[0], ci[1], ci[2]); gl.uniform3f(H.u.uCf, c[0] - ci[0] * 1024, c[1] - ci[1] * 1024, c[2] - ci[2] * 1024);
    gl.uniform3f(H.u.uMid, c[0], c[1], c[2]);
    gl.uniform4f(H.u.uWin, w.f, w.i0, w.j0, w.du);
    gl.uniform1f(H.u.uSpacing, w.sM); gl.uniform1i(H.u.uEMin, Math.ceil(Math.log2(2 * w.sM)));
    if (this.host.windowImpacts) this.host.windowImpacts(H.u, c, w.sM); // (stage 4: the window's craters and volcanoes)
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  drawMarch(J) {
    const gl = this.gl, U = this.mu, hw = new Float32Array(LEVELS * 4), on = new Float32Array(LEVELS), sp = new Float32Array(LEVELS);
    for (let lv = 0; lv < LEVELS; lv++) {
      const w = this.state[lv].hWin;
      sp[lv] = this.steps[lv].sM;
      if (!w) continue;
      hw.set([w.f, w.i0, w.j0, w.du], lv * 4); on[lv] = 1;
    }
    gl.useProgram(this.march);
    gl.activeTexture(gl.TEXTURE0 + UNIT); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.hgt);
    gl.uniform4fv(U.uHW, hw); gl.uniform1fv(U.uHOn, on); gl.uniform1fv(U.uHS, sp);
    gl.uniform1i(U.uLv, J.lv); gl.uniform3f(U.uSunB, J.sun[0], J.sun[1], J.sun[2]);
    const d = marchDistances(this.steps[J.lv].sM, REACH_M[J.lv]);
    gl.uniform4f(U.uM, this.Rm, d[0], d[1] / d[0], this.maxH);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
  }
  /** The maps onto a program that has SHADOW_LIB (locations { uShW, uShOn }), the maps on `unit`; off: no shadow at all. */
  bind(u, unit, off = false) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.shad);
    gl.uniform4fv(u.uShW, this.uW);
    gl.uniform1fv(u.uShOn, off ? new Float32Array(LEVELS) : this.uOn);
  }
}
