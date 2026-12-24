// The air of the worlds whose look asks for it (render/looks.js `veil`, `grade`: Kelvaris and Nyxar), on the graphics card: two full-screen passes over the one GPU frame, each reading the frame and writing
// it back (no picture up, nothing read back). A world without them is untouched: nothing here runs. Card-only; the processor draws what it always has.
//   THE VEIL, once the sky and the worlds are in the frame and before the ground: the sky takes its shape (a paler band on the horizon, a darker zenith), and everything beyond the air (the giant and its
//   rings, the star) is seen THROUGH it: the sky's own light in front, and what is behind it times the air's transmittance along the ray (veilT), so a night side is the sky's color, never a black hole in it.
//   THE GIANT'S GHOST (a veil with `ghost`: Nyxar, whose ringed giant always shows softly, the owner 2026-12-22): once the clouds are in, the giant and its rings are laid back faintly over the sky by their
//   own geometry (a lit sphere and its ring plane), so haze, cloud and fog never wholly hide them.
//   THE GRADE, once the ground, the clouds and the ships are in: what is near is toned as the world's light tones it (shadows one way, lit ground another, a lift), fading out as you climb out of the air.
// Importable in Node: nothing runs on load.
import { gpuDevice, gpuMade, onWarm, gpuFailed, gpuOk, gpuFeatureOn } from '../render/gpu/context.js';
import { build, VS } from '../render/gpu/compose-gl.js';
import { frameOf } from '../render/gpu/frame.js';
import { glError } from '../render/gpu/gl-check.js';
import { lookOf } from '../render/looks.js';

/** Things beyond this (m) are beyond the air: the worlds and their rings; nearer is the world you are at. */
export const VEIL_FAR_M = 2e7;
/** The share of the light from behind that crosses the air at a height of the ray over the horizon (its sine), at the share d of the air over the eye (1 on the ground, 0 above): never under floor. */
export const veilT = (V, elSin, d) => 1 - d * (1 - Math.max(V.floor, Math.exp((-V.tau) / Math.max(0.12, elSin + 0.04))));
/** The share of the air over an eye alt (km) up, in an air depth km deep (as the sky's own strength: render.js skyFill). */
export const airShare = (alt, depth) => Math.min(1, 1.3 * (1 - Math.min(1, Math.max(0, alt) / depth)));
/** A world's veil and grade (its look's), or null. */
export const alienAirOf = (body) => { const L = lookOf((body && (body.b || body)) || null); return L && (L.veil || L.grade) ? { veil: L.veil || null, grade: L.grade || null } : null; };

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
export const ALIEN_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uBase;
uniform sampler2D uBaseZ;
uniform int uMode;        // 0 the veil, 1 the grade
uniform vec4 uView;       // W, H, FOCAL, the air's share over the eye
uniform vec3 uF, uR, uU, uUp, uL;
uniform vec4 uSky;        // the sky's color, its strength (skyFill's k)
uniform vec4 uHor;        // the horizon band's color (0..255), its strength
uniform vec4 uZen;        // the zenith's color, its strength
uniform vec4 uT;          // veil: tau, floor, the band's width (sine), day (0..1)
uniform vec4 uLit;        // grade: the lit tone, the lift
uniform vec4 uShade;      // grade: the shadow tone, the strength
uniform vec4 uGiant;      // the ghost: the way to the giant, how many of its radii away it is
uniform vec4 uRing;       // its rings' pole, the ghost's strength (0: none)
uniform vec2 uRingR;      // the rings' inner and outer edges (radii)
// the giant and its rings along a ray, as a faint light (0..1): a sphere lit from uL, and its ring plane
vec3 ghost(vec3 d) {
  if (uRing.w <= 0.0) return vec3(0.0);
  vec3 C = uGiant.xyz * uGiant.w;
  float b = dot(C, d), h = b * b - dot(C, C) + 1.0, a = 0.0, tS = 1e9;
  vec3 c = vec3(0.0);
  if (b > 0.0 && h > 0.0) {
    tS = b - sqrt(h);
    vec3 n = d * tS - C;
    float lit = smoothstep(-0.15, 0.6, dot(n, uL)), edge = smoothstep(0.0, 0.25, h); // (soft at its limb)
    c = vec3(0.86, 0.76, 0.58) * (0.08 + 0.92 * lit) * edge;
  }
  float dn = dot(d, uRing.xyz), t = abs(dn) > 1e-4 ? dot(C, uRing.xyz) / dn : -1.0;
  if (t > 0.0 && t < tS) {
    float r = length(d * t - C);
    a = smoothstep(uRingR.x, uRingR.x + 0.08, r) * (1.0 - smoothstep(uRingR.y - 0.08, uRingR.y, r)) * (0.55 + 0.25 * sin(r * 23.0));
    c = mix(c, vec3(0.8, 0.74, 0.62), a);
  }
  return c * uRing.w;
}
/*Z_GLSL*/
layout(location = 0) out vec4 oColor;
// the sky's own shape over a color that is the air's plain gradient there
vec3 shaped(vec3 c, float el) {
  float day = uT.w * uView.w;
  c = mix(c, uZen.rgb / 255.0, uZen.w * smoothstep(0.05, 0.8, el) * day);
  return mix(c, uHor.rgb / 255.0, uHor.w * exp(-max(el, 0.0) / uT.z) * day);
}
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec4 base = texelFetch(uBase, P, 0);
  float iz = zDecode(texelFetch(uBaseZ, P, 0));
  float dx = (float(P.x) + 0.5 - uView.x / 2.0) / uView.z, dy = -(float(P.y) + 0.5 - uView.y / 2.0) / uView.z;
  vec3 d = normalize(uF + uR * dx + uU * dy);
  float el = dot(d, uUp);
  if (uMode == 1) {
    // (what is near only: the sky and the worlds beyond keep their own color, and take the giant's ghost over the clouds, above the horizon)
    if (iz <= ${f(1 / VEIL_FAR_M)}) { oColor = vec4(min(base.rgb + ghost(d) * uView.w * smoothstep(0.0, 0.08, el), 1.0), base.a); return; }
    float l = dot(base.rgb, vec3(0.299, 0.587, 0.114));
    vec3 c = base.rgb * mix(uShade.rgb, uLit.rgb, smoothstep(0.06, 0.6, l));
    c = 1.0 - pow(max(1.0 - c, 0.0), vec3(uLit.w)); // (a lift that keeps black black and white white)
    oColor = vec4(mix(base.rgb, clamp(c, 0.0, 1.0), uShade.w), base.a);
    return;
  }
  if (iz > ${f(1 / VEIL_FAR_M)}) { oColor = base; return; }
  // the plain sky along this ray, as gpu-sky.js draws it (without the dust's aureole: that stays in the frame's own)
  float sc = max(dot(d, uL), 0.0), h = 1.0 - max(el, 0.0), s4 = sc * sc * sc * sc, k = uSky.w;
  float kk = k * (0.4 + 0.6 * h * h) + k * 0.8 * s4 * s4 * s4;
  vec3 plain = min((vec3(3.0, 4.0, 9.0) + uSky.rgb * kk) / 255.0, 1.0);
  float T = 1.0 - uView.w * (1.0 - max(uT.y, exp(-uT.x / max(0.12, el + 0.04))));
  vec3 c;
  if (iz <= 0.0) {
    // the sky, and what is drawn into it without a depth (stars, thin rings): what stands over the plain sky is dimmed by the air
    vec3 over = base.rgb - plain;
    c = shaped(min(base.rgb, plain), el) + max(over, 0.0) * T;
  } else c = shaped(plain, el) + max(base.rgb - 3.0 / 255.0, 0.0) * T; // (a world beyond: the sky in front of it and its light through)
  oColor = vec4(clamp(c, 0.0, 1.0), base.a);
}`;

export class GpuAlienAir {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0;
    this.p = build(gl, VS, ALIEN_FS, dev.zMode, 'alien air');
    this.u = Object.fromEntries(['uBase', 'uBaseZ', 'uMode', 'uView', 'uF', 'uR', 'uU', 'uUp', 'uL', 'uSky', 'uHor', 'uZen', 'uT', 'uLit', 'uShade', 'uGiant', 'uRing', 'uRingR'].map((n) => [n, gl.getUniformLocation(this.p, n)]));
    this.vao = gl.createVertexArray();
  }
  get usable() { return this.fails < 3 && !this.dev.lost && this.dev.generation === this.gen && !this.gl.isContextLost(); }
  /** One pass over the frame. s: { mode, W, H, FOCAL, share, f, r, u, up, L, sky [r, g, b, k], hor, zen, T, lit, shade }. True once drawn. */
  pass(R, s) {
    if (!this.usable) return false;
    const gl = this.gl;
    try {
      const Fr = frameOf(this.dev), W = Fr.w, H = Fr.h, box = [0, 0, W - 1, H - 1], u = this.u;
      Fr.begin(box, { c: 0, z: 1 }, R);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.depthMask(false);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
      gl.useProgram(this.p); gl.bindVertexArray(this.vao);
      gl.uniform1i(u.uBase, 0); gl.uniform1i(u.uBaseZ, 1); gl.uniform1i(u.uMode, s.mode);
      gl.uniform4f(u.uView, s.W, s.H, s.FOCAL, s.share);
      gl.uniform3fv(u.uF, s.f); gl.uniform3fv(u.uR, s.r); gl.uniform3fv(u.uU, s.u); gl.uniform3fv(u.uUp, s.up); gl.uniform3fv(u.uL, s.L);
      for (const [n, v] of [['uSky', s.sky], ['uHor', s.hor], ['uZen', s.zen], ['uT', s.T], ['uLit', s.lit], ['uShade', s.shade]]) gl.uniform4fv(u[n], v || [0, 0, 0, 0]);
      gl.uniform4fv(u.uGiant, s.giant || [0, 0, 1, 10]); gl.uniform4fv(u.uRing, s.ring || [0, 0, 1, 0]); gl.uniform2fv(u.uRingR, s.ringR || [1.3, 2.2]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
      gl.depthMask(true);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      Fr.commit();
      if (gl.isContextLost()) return false;
      if (!Fr.end(R, box)) return false;
      const err = glError(this, gl, `${W}x${H}`);
      if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing a world's air`);
      this.fails = 0; gpuOk();
      return true;
    } catch (e) {
      this.error = String((e && e.message) || e);
      if (++this.fails >= 3) console.warn('The air of Kelvaris and Nyxar failed three times in a row: left out until a reload.', e);
      gpuFailed(e);
      return false;
    }
  }
}

/**
 * The passes' numbers for a frame: the eye in body's air (or over it) at alt km, depth km deep; k the sky's strength there (skyFill's), sunSin the star's height at the eye. mode 0 the veil, 1 the grade.
 * null where there is nothing to do.
 */
export function alienAirPlan(mode, { body, alt, depth, k, c, up, L, W, H, FOCAL, f: F, r, u, giant = null }) {
  const A = alienAirOf(body), share = airShare(alt, depth);
  if (!A || share <= 0.001 || !(mode === 0 ? A.veil : A.grade)) return null;
  const sunSin = up[0] * L[0] + up[1] * L[1] + up[2] * L[2], day = Math.max(0, Math.min(1, sunSin * 2.5 + 0.3));
  const base = { mode, W, H, FOCAL, share, f: F, r, u, up, L, sky: [c[0], c[1], c[2], k] };
  if (mode === 0) { const V = A.veil; return { ...base, hor: [...V.horizon, V.horizonK], zen: [...V.zenith, V.zenithK], T: [V.tau, V.floor, V.horizonW, day] }; }
  const G = A.grade, g = A.veil && A.veil.ghost && giant;
  return { ...base, ...(g ? { giant: [...giant.dir, giant.dist], ring: [...giant.pole, A.veil.ghost], ringR: giant.ring } : {}), lit: [...G.lit, G.gain], shade: [...G.shade, share] };
}

let current = null, brokeGen = -1;
/** The drawer on the card as it is now (one a card), or null. Never makes a card itself. */
export function gpuAlienAir() {
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation || !gpuFeatureOn('alien air')) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuAlienAir(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The shader of Kelvaris and Nyxar\'s air would not build here: they are drawn without it.', e); return null; }
  }
  return current.usable ? current : null;
}
onWarm((dev) => { try { current = new GpuAlienAir(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The shader of Kelvaris and Nyxar\'s air would not build here: they are drawn without it.', e); throw e; } }, 'alien air');
