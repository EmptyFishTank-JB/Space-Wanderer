// Temporal anti-aliasing and temporal upscaling on the card (docs/taa/README.md; the numbers: src/render/taa.js): two passes at the frame's end, after
// the world, the cab and the overlays are in it and before the picture's own effects (bloom, the float frame's tone pass, sharpening, the palette).
//
//   resolve  For each pixel of the OUTPUT picture (the render scale's own, or the upscale's larger one): its ray found in this frame's jittered
//            picture (the camera's turn undone: uMJ), the 3 x 3 drawn pixels round it gathered (a Gaussian in output pixels for the new sample, the
//            mean and spread of the nine in YCoCg for the clip box, the nearest depth for the motion), its point carried back to the last frame (the
//            camera's move, or a motion sphere's rigid move: uObj*), the last output read there (Catmull-Rom, 5 bilinear taps; the 'still' mode at 1X:
//            the texel itself, no resampling), clipped into the box, and the two mixed by the new sample's share. A point whose depth the last frame
//            did not have there (it was hidden: the last frame's depth, kept, says so), or that falls off the picture, starts again from this frame.
//            Everything is mixed with the colors tone-mapped (c / (1 + luma), undone at the end): a single bright pixel does not flicker the average.
//            Writes the output frame's color and depth, and the new history.
//   sharpen  The output sharpened a little (the picture less the average of its four neighbors, kept inside their range: no halos), never fed back
//            into the history.
//
// Nothing is read back; the last frame's depth is copied on the card. The textures: two history textures (RGBA16F, linear) at the output size, the last
// depth (R32F) at the drawn size, and the output frame (a GpuFrame of the output size, the frame's color mode). Float render targets are needed (as
// the post passes need them). Programs built on the loading screen's warm list (src/render/warm-list.js: taa). Importable in Node: nothing runs on load.
import { gpuDevice, gpuMade, gpuFeatureOn } from './context.js';
import { UPLOAD_UNIT, GpuFrame } from './frame.js';
import { build, VS } from './compose-gl.js';
import { TAA_OBJ, TAA_TUNE } from '../taa.js';

/** The texture units the resolve reads: the drawn color and depth, the history, the last depth. */
export const TU = { c: 0, z: 1, h: 2, pz: 3 };

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
float lumOf(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 tmOf(vec3 c) { return c / (1.0 + lumOf(c)); }
vec3 itmOf(vec3 c) { return c / max(1e-4, 1.0 - lumOf(c)); }
vec3 cleanOf(vec3 s) { return mix(max(s, vec3(0.0)), vec3(0.0), isnan(s)); }
`;

/** The resolve. */
export const RESOLVE_FS = `${HEAD}
uniform sampler2D uCur;   // the drawn picture (the render scale's), nearest
uniform sampler2D uCurZ;  // its depth (1/z, m)
uniform sampler2D uHist;  // the last output, tone-mapped (the output's size), linear
uniform sampler2D uPrevZ; // the last drawn picture's depth (its size), nearest
uniform vec4 uOut;        // output width, height, focal (px), the last frame's output focal
uniform vec4 uRen;        // drawn width, height, focal, the last frame's drawn focal
uniform vec3 uMJ[3];      // this frame's jittered camera axes in its unjittered camera's space (rows)
uniform vec3 uMP[3];      // the last frame's unjittered camera axes, in this camera's space
uniform vec3 uMPJ[3];     // the last frame's jittered camera axes, in this camera's space
uniform vec3 uDp;         // the last eye less this one (m, this camera's space)
uniform vec4 uMode;       // x the history is good, y still (no resampling: 1X), z the new sample's share, w the clip box's half width (standard deviations)
uniform vec4 uMode2;      // x the disocclusion threshold, y drawn over output (1 or less), z the cab's depth (and nearer), w the share's floor
uniform vec4 uMode3;      // x the box's half width moving, y the share's normalizer (the Gaussian's sum at the drawn density)
uniform int uN;
uniform vec4 uObjC[${TAA_OBJ}];     // the motion spheres: center (m, this camera's space), radius
uniform vec4 uObjT[${TAA_OBJ}];     // t
uniform vec4 uObjE[${TAA_OBJ * 3}]; // E's rows
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
layout(location = 2) out vec4 oHist;
vec3 toY(vec3 c) { return vec3(0.25 * c.r + 0.5 * c.g + 0.25 * c.b, 0.5 * c.r - 0.5 * c.b, -0.25 * c.r + 0.5 * c.g - 0.25 * c.b); }
vec3 fromY(vec3 y) { float t = y.x - y.z; return vec3(t + y.y, y.x + y.z, t - y.y); }
// (the history at a point of the output picture: Catmull-Rom from five bilinear taps)
vec3 histAt(vec2 p, vec2 size) {
  vec2 t1 = floor(p - 0.5) + 0.5, f = p - t1;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, t0 = (t1 - 1.0) / size, t3 = (t1 + 2.0) / size, t12 = (t1 + w2 / w12) / size;
  vec3 r = texture(uHist, vec2(t12.x, t0.y)).rgb * (w12.x * w0.y) + texture(uHist, vec2(t0.x, t12.y)).rgb * (w0.x * w12.y) + texture(uHist, t12).rgb * (w12.x * w12.y)
         + texture(uHist, vec2(t3.x, t12.y)).rgb * (w3.x * w12.y) + texture(uHist, vec2(t12.x, t3.y)).rgb * (w12.x * w3.y);
  float ws = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return clamp(r / ws, vec3(0.0), vec3(0.9999));
}
vec3 clipBox(vec3 lo, vec3 hi, vec3 h) {
  vec3 c = 0.5 * (lo + hi), e = 0.5 * (hi - lo) + 1e-5, v = h - c, a = abs(v / e);
  float m = max(a.x, max(a.y, a.z));
  return m > 1.0 ? c + v / m : h;
}
vec3 rows(vec3 r0, vec3 r1, vec3 r2, vec3 v) { return vec3(dot(r0, v), dot(r1, v), dot(r2, v)); }
void main() {
  vec2 po = gl_FragCoord.xy; // (an output pixel's middle: x right, y down the picture's rows)
  ivec2 Nr = ivec2(uRen.xy), No = ivec2(uOut.xy);
  // its ray, in this camera's space, and where it fell in the drawn (jittered) picture
  vec3 v0 = vec3((po.x - 0.5 * uOut.x) / uOut.z, -(po.y - 0.5 * uOut.y) / uOut.z, 1.0);
  vec3 vJ = rows(uMJ[0], uMJ[1], uMJ[2], v0);
  vec2 pr = vec2(0.5 * uRen.x + uRen.z * vJ.x / vJ.z, 0.5 * uRen.y - uRen.z * vJ.y / vJ.z);
  ivec2 ic = clamp(ivec2(floor(pr)), ivec2(0), Nr - 1);
  float izC = zDecode(texelFetch(uCurZ, ic, 0));
  bool cab = izC >= uMode2.z;
  if (cab) { pr = po * uMode2.y; ic = clamp(ivec2(floor(pr)), ivec2(0), Nr - 1); } // (the cab's art is drawn on the screen, not in the world: never jittered, never moved)
  // the nine drawn pixels round it
  vec3 m1 = vec3(0.0), m2 = vec3(0.0), mn = vec3(1e9), mx = vec3(-1e9), sumO = vec3(0.0), sumR = vec3(0.0);
  float wO = 0.0, wR = 0.0, izN = 0.0, s = uMode2.y;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      ivec2 q = clamp(ic + ivec2(i, j), ivec2(0), Nr - 1);
      vec3 c = tmOf(cleanOf(texelFetch(uCur, q, 0).rgb)), y = toY(c);
      m1 += y; m2 += y * y; mn = min(mn, y); mx = max(mx, y);
      vec2 d = vec2(q) + 0.5 - pr;
      float w = exp(-2.29 * dot(d, d) / (s * s)); // (in output pixels: the new sample's weight at this output pixel)
      float wr = exp(-2.29 * dot(d, d));           // (in drawn pixels: the picture's own upsample, where there is no history)
      sumO += c * w; wO += w; sumR += c * wr; wR += wr;
      izN = max(izN, zDecode(texelFetch(uCurZ, q, 0)));
    }
  }
  vec3 mean = m1 / 9.0, sd = sqrt(max(m2 / 9.0 - mean * mean, vec3(0.0)));
  float iz = cab ? izC : izN; // (the nearest of the nine: a thin thing's edge moves with the thing)
  // the point, carried back to the last frame
  bool ok = uMode.x > 0.5;
  vec2 pp = po;
  float izE = -1.0;
  vec3 back = vec3(0.0); // (the last frame's jittered view of the point, for its depth then)
  if (!cab && ok) {
    if (iz <= 0.0) {
      vec3 q = rows(uMP[0], uMP[1], uMP[2], v0);
      ok = q.z > 0.0;
      pp = vec2(0.5 * uOut.x + uOut.w * q.x / q.z, 0.5 * uOut.y - uOut.w * q.y / q.z);
      back = rows(uMPJ[0], uMPJ[1], uMPJ[2], v0); izE = 0.0;
    } else {
      vec3 P = v0 * (1.0 / iz / vJ.z), P2 = P;
      for (int k = 0; k < ${TAA_OBJ}; k++) {
        if (k >= uN) break;
        vec3 d = P - uObjC[k].xyz;
        if (dot(d, d) < uObjC[k].w * uObjC[k].w) { P2 = P + rows(uObjE[3 * k].xyz, uObjE[3 * k + 1].xyz, uObjE[3 * k + 2].xyz, P) + uObjT[k].xyz; break; }
      }
      vec3 q = rows(uMP[0], uMP[1], uMP[2], P2 - uDp);
      ok = q.z > 0.0;
      pp = vec2(0.5 * uOut.x + uOut.w * q.x / q.z, 0.5 * uOut.y - uOut.w * q.y / q.z);
      back = rows(uMPJ[0], uMPJ[1], uMPJ[2], P2 - uDp);
      izE = back.z > 0.0 ? 1.0 / back.z : -1.0;
    }
    ok = ok && pp.x >= 0.0 && pp.y >= 0.0 && pp.x < uOut.x && pp.y < uOut.y;
    // hidden last frame? the last frame's depths in the 3 x 3 round the point (the same reach as this frame's nearest-of-nine) against the depth the point would
    // have had: kept if any of them matches (a 2 x 2 rejected an edge's pixels nearly every frame: the nearest of nine here, a background texel there)
    if (ok && izE >= 0.0 && back.z > 0.0) {
      ivec2 bc = clamp(ivec2(floor(vec2(0.5 * uRen.x + uRen.w * back.x / back.z, 0.5 * uRen.y - uRen.w * back.y / back.z))), ivec2(0), Nr - 1);
      float best = 1e9;
      for (int j = -1; j <= 1; j++) {
        for (int i = -1; i <= 1; i++) {
          float zp = zDecode(texelFetch(uPrevZ, clamp(bc + ivec2(i, j), ivec2(0), Nr - 1), 0));
          best = min(best, izE <= 0.0 ? (zp <= 0.0 ? 0.0 : 1.0) : abs(zp - izE) / max(max(zp, izE), 1e-12));
        }
      }
      ok = best <= uMode2.x;
    }
  }
  vec3 curO = sumO / max(wO, 1e-6), curR = sumR / max(wR, 1e-6), res;
  // (the new sample: at 1X still, the drawn pixel itself (no softening); else the Gaussian round the output pixel; with no history at a smaller drawn scale, the drawn picture's own smooth upsample)
  vec3 cur = uMode.y > 0.5 ? tmOf(cleanOf(texelFetch(uCur, ic, 0).rgb)) : curO;
  if (!ok) res = uMode.y > 0.5 || s >= 0.999 ? cur : curR;
  else {
    vec3 h = uMode.y > 0.5 ? texelFetch(uHist, clamp(ivec2(floor(pp)), ivec2(0), No - 1), 0).rgb : histAt(pp, uOut.xy);
    float motion = length(pp - po), g = mix(uMode.w, uMode3.x, clamp(motion / 4.0, 0.0, 1.0));
    vec3 lo = max(mean - g * sd, mn), hi = min(mean + g * sd, mx);
    h = fromY(clipBox(lo, hi, toY(h)));
    float a = uMode.y > 0.5 ? uMode.z : clamp(uMode.z * wO / uMode3.y, uMode2.w, 0.6);
    a = mix(a, max(a, 0.2), clamp((motion - 2.0) / 14.0, 0.0, 1.0)); // (fast motion: less of the resampled history, less smear)
    res = mix(h, cur, a);
  }
  res = clamp(res, vec3(0.0), vec3(0.9999));
  oHist = vec4(res, 1.0);
  ivec2 me = clamp(ivec2(floor(po * s)), ivec2(0), Nr - 1);
  oColor = vec4(itmOf(res), texelFetch(uCur, me, 0).a);
  oDepth = zEncode(cab ? izC : zDecode(texelFetch(uCurZ, me, 0)));
}`;

/** The sharpening after it: the pixel less the mean of its four neighbors, by k, kept within their range (no halo), on the tone-mapped colors. */
export const SHARPEN_FS = `${HEAD}
uniform sampler2D uBase;
uniform sampler2D uBaseZ;
uniform float uK;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy), N = textureSize(uBase, 0) - 1;
  vec4 b = texelFetch(uBase, P, 0);
  vec3 c = tmOf(cleanOf(b.rgb));
  vec3 n = tmOf(cleanOf(texelFetch(uBase, clamp(P + ivec2(0, -1), ivec2(0), N), 0).rgb)), s = tmOf(cleanOf(texelFetch(uBase, clamp(P + ivec2(0, 1), ivec2(0), N), 0).rgb));
  vec3 e = tmOf(cleanOf(texelFetch(uBase, clamp(P + ivec2(1, 0), ivec2(0), N), 0).rgb)), w = tmOf(cleanOf(texelFetch(uBase, clamp(P + ivec2(-1, 0), ivec2(0), N), 0).rgb));
  vec3 lo = min(c, min(min(n, s), min(e, w))), hi = max(c, max(max(n, s), max(e, w)));
  vec3 o = clamp(c + uK * (c - 0.25 * (n + s + e + w)), lo, hi);
  oColor = vec4(itmOf(o), b.a);
  oDepth = texelFetch(uBaseZ, P, 0);
}`;

export class GpuTaa {
  /** On a card (context.js gpuDevice's, with float targets): the programs. Throws where one won't build. */
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    if (dev.zMode !== 'float') throw new Error('TAA needs float render targets');
    this.dev = dev; this.gen = dev.generation; this.mode = dev.zMode;
    this.resolveP = build(gl, VS, RESOLVE_FS, this.mode, 'taa resolve');
    gl.useProgram(this.resolveP);
    for (const [n, u] of [['uCur', TU.c], ['uCurZ', TU.z], ['uHist', TU.h], ['uPrevZ', TU.pz]]) gl.uniform1i(gl.getUniformLocation(this.resolveP, n), u);
    this.sharpenP = build(gl, VS, SHARPEN_FS, this.mode, 'taa sharpen');
    gl.useProgram(this.sharpenP);
    gl.uniform1i(gl.getUniformLocation(this.sharpenP, 'uBase'), TU.c); gl.uniform1i(gl.getUniformLocation(this.sharpenP, 'uBaseZ'), TU.z);
    this.locs = new Map();
    this.vao = gl.createVertexArray();
    this.hist = null; // { w, h, tex: [2], at (the one holding the newest) }
    this.pz = null;   // { w, h, tex, fb }: the last drawn depth
    this.T = null;    // the output frame
    this.fbs = new Map(); // the resolve's framebuffers: output slot x history
    this.have = false; // the history holds a frame
  }
  loc(p, n) { const k = n; let m = this.locs.get(p); if (!m) this.locs.set(p, (m = {})); return k in m ? m[k] : (m[k] = this.gl.getUniformLocation(p, n)); }
  tex(fmt, w, h, linear) {
    const gl = this.gl, t = gl.createTexture(), f = linear ? gl.LINEAR : gl.NEAREST;
    gl.activeTexture(gl.TEXTURE0 + UPLOAD_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, f], [gl.TEXTURE_MAG_FILTER, f], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return t;
  }
  /** The output frame, the history and the last depth for these sizes (made again when they change: the history then starts over). Returns the output frame. */
  sized(Wo, Ho, Wr, Hr, colorMode) {
    const gl = this.gl;
    if (!this.T || this.T.colorMode !== colorMode) { if (this.T) this.T.release(); this.T = new GpuFrame(gl, this.mode, colorMode); this.dropFbs(); this.have = false; }
    if (this.T.w !== Wo || this.T.h !== Ho) { this.T.size(Wo, Ho); this.dropFbs(); this.have = false; }
    this.T.deferred = true;
    if (!this.hist || this.hist.w !== Wo || this.hist.h !== Ho) {
      if (this.hist) for (const t of this.hist.tex) gl.deleteTexture(t);
      this.hist = { w: Wo, h: Ho, tex: [this.tex(gl.RGBA16F, Wo, Ho, true), this.tex(gl.RGBA16F, Wo, Ho, true)], at: 0 };
      this.dropFbs(); this.have = false;
    }
    if (!this.pz || this.pz.w !== Wr || this.pz.h !== Hr) {
      if (this.pz) { gl.deleteTexture(this.pz.tex); gl.deleteFramebuffer(this.pz.fb); }
      const tex = this.tex(gl.R32F, Wr, Hr, false), fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.pz = { w: Wr, h: Hr, tex, fb };
      this.have = false;
    }
    return this.T;
  }
  dropFbs() { for (const fb of this.fbs.values()) this.gl.deleteFramebuffer(fb); this.fbs.clear(); }
  /** The resolve's framebuffer: the output frame's slot i (color, depth) and history texture j. */
  fbOf(i, j) {
    const key = i * 2 + j;
    let fb = this.fbs.get(key);
    if (fb) return fb;
    const gl = this.gl, S = this.T.slots[i];
    fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, S.color, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, S.z, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT2, gl.TEXTURE_2D, this.hist.tex[j], 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb); throw new Error('the TAA resolve\'s framebuffer is incomplete'); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.fbs.set(key, fb);
    return fb;
  }
  bind(unit, t) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }
  /** Forget the history (a cut, a scene left): the next resolve starts from its own frame. */
  reset() { this.have = false; }
  /**
   * The resolve of frame F (the drawn picture, its newest slot) into the output frame, and the sharpening after it. u: { Wo, Ho, Fo, FoP, Fr, FrP,
   * mats (taa.js resolveMats), motion (packMotion), valid (the history is this view's last frame), still, alpha, gamma, gammaMoving, sharpen }.
   * Returns the output frame (its newest slot the picture), with its passes counted on F.
   */
  resolve(F, u) {
    const gl = this.gl, Wr = F.w, Hr = F.h, T = this.sized(u.Wo, u.Ho, Wr, Hr, F.colorMode), H = this.hist;
    const valid = !!(u.valid && this.have && u.mats.MP);
    const wi = 1 - T.cur, hj = 1 - H.at;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbOf(wi, hj));
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.viewport(0, 0, u.Wo, u.Ho);
    const r = F.read();
    this.bind(TU.c, r.color); this.bind(TU.z, r.z); this.bind(TU.h, H.tex[H.at]); this.bind(TU.pz, this.pz.tex);
    const p = this.resolveP, L = (n) => this.loc(p, n), M = u.mats, I9 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    gl.useProgram(p);
    gl.uniform4f(L('uOut'), u.Wo, u.Ho, u.Fo, valid ? u.FoP : u.Fo);
    gl.uniform4f(L('uRen'), Wr, Hr, u.Fr, valid ? u.FrP : u.Fr);
    gl.uniform3fv(L('uMJ'), M.MJ);
    gl.uniform3fv(L('uMP'), M.MP || I9);
    gl.uniform3fv(L('uMPJ'), M.MPJ || I9);
    gl.uniform3fv(L('uDp'), M.dp || [0, 0, 0]);
    gl.uniform4f(L('uMode'), valid ? 1 : 0, u.still ? 1 : 0, u.alpha, u.gamma);
    gl.uniform4f(L('uMode2'), TAA_TUNE.disocclusion, Wr / u.Wo, TAA_TUNE.cab, TAA_TUNE.alphaMin);
    // (the Gaussian's sum over a plane of samples at the drawn density, in output pixels: pi / 2.29 x (drawn / output)^2, so the share averages alpha whatever the scale)
    const s = Wr / u.Wo;
    gl.uniform4f(L('uMode3'), u.gammaMoving, (Math.PI / 2.29) * s * s, 0, 0);
    const m = u.motion;
    gl.uniform1i(L('uN'), valid ? m.n : 0);
    gl.uniform4fv(L('uObjC'), m.C); gl.uniform4fv(L('uObjT'), m.T); gl.uniform4fv(L('uObjE'), m.E);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    for (const k of Object.values(TU)) this.bind(k, null);
    T.cur = wi; T.where = 'gpu'; T.hwValid = false;
    H.at = hj;
    F.counts.passes++;
    // (this frame's depth, kept for the next frame's disocclusion test: copied on the card)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, r.fb);
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.pz.fb);
    gl.blitFramebuffer(0, 0, Wr, Hr, 0, 0, Wr, Hr, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.have = true;
    if (u.sharpen > 0) this.sharpen(T, u.sharpen, F);
    return T;
  }
  /** The output sharpened by k, into its other slot. */
  sharpen(T, k, F) {
    const gl = this.gl, r = T.read(), w = T.write();
    gl.bindFramebuffer(gl.FRAMEBUFFER, w.fb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.viewport(0, 0, T.w, T.h);
    this.bind(TU.c, r.color); this.bind(TU.z, r.z);
    gl.useProgram(this.sharpenP);
    gl.uniform1f(this.loc(this.sharpenP, 'uK'), k);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.bind(TU.c, null); this.bind(TU.z, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    T.cur = 1 - T.cur; T.where = 'gpu'; T.hwValid = false;
    F.counts.passes++;
  }
  release() {
    const gl = this.gl;
    this.dropFbs();
    if (this.hist) for (const t of this.hist.tex) gl.deleteTexture(t);
    if (this.pz) { gl.deleteTexture(this.pz.tex); gl.deleteFramebuffer(this.pz.fb); }
    if (this.T) this.T.release();
    this.hist = null; this.pz = null; this.T = null; this.have = false;
  }
}

let current = null, brokeGen = -1;
/** The TAA passes on the card as it is now, or null: no card, it's lost, no float targets, or a shader would not build here (then TAA is off: FXAA in its place). */
export function gpuTaa() {
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation || !gpuFeatureOn('taa') || dev.zMode !== 'float') return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuTaa(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The TAA shaders would not build here: FXAA in its place.', e); return null; }
  }
  return current;
}
/** For the tests: whether the TAA passes failed to build on this card's generation. */
export const taaBroken = (generation) => brokeGen === generation;
