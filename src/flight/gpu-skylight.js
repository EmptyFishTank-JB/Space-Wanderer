// Sky light on the card (skylight.js has the why and the units): the game's own surroundings drawn into a small cube map
// a few times a second, projected into nine spherical-harmonic numbers a color for the diffuse light and blurred into a
// few levels for the reflections, all on the card: nothing is read back, nothing big is sent up (the disks' few dozen
// numbers as uniforms; the stars' and band's points once a system, the sky's own records, gpu-sky.js staticSky).
//
//   the stars   a cube of their own (STAR_VS/FS): each point of the sky's records added into its texel as the light it
//               carries (its display value's linear light times a 1X pixel's solid angle, over the texel's): drawn once a
//               system, the points never move in it.
//   the cube    CUBE_FS, a face at a time: the air's sky (drawSky's sums) or the dark, the stars' cube dimmed by the air,
//               the worlds' disks lit and dark with their air's rim, the ring; alpha: the share planetshine gives.
//   the SH      SH_FS: nine texels (RGBA32F), each a coefficient summed over the cube's 8 x 8 level, times 1 - alpha.
//   the shine   PRE_FS: a cube with SKY.levels levels, each the cube blurred over a cone (SKY.cone): the reflections' by roughness.
//
// The models' shader binds uSkySH (the nine) and uSkyCube (the blurred cube): gpu-models-draw.js. Card-only work.
// Importable in Node: nothing runs on load.
import { gpuDevice, gpuMade, onWarm, gpuFeatureOn } from '../render/gpu/context.js';
import { build, VS } from '../render/gpu/compose-gl.js';
import { SKY, FACES, BODY_V4, RING_V4, skyUniforms } from './skylight.js';
import { SKY_FLOATS } from './gpu-sky.js';

const NB = SKY.bodies;
const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp samplerCube;
uniform vec3 uFf, uFr, uFu;  // the face's axes (skylight.js FACES)
uniform float uN;            // its size (px)
`;
/** A face's texel's direction (the cube's own convention: s along uFr, t along uFu). */
const DIR = `vec3 faceDir() { vec2 st = gl_FragCoord.xy / uN * 2.0 - 1.0; return normalize(uFf + uFr * st.x + uFu * st.y); }`;

/** The stars' and band's points into a face: the sky's records (gpu-sky.js skyPoint), each the light it carries over its texel's solid angle. */
export const STAR_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aPos;   // direction, amplitude
layout(location = 1) in vec4 aColor; // color, screen
uniform vec3 uFf, uFr, uFu;
uniform float uN, uPix;              // the face's size; a 1X screen pixel's solid angle
out vec3 vC;
void main() {
  gl_PointSize = 1.0; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vC = vec3(0.0);
  if (aColor.w > 0.5) return;
  float z = dot(aPos.xyz, uFf);
  if (z <= 1e-4) return;
  float s = dot(aPos.xyz, uFr) / z, t = dot(aPos.xyz, uFu) / z;
  if (abs(s) >= 1.0 || abs(t) >= 1.0) return;
  float om = 4.0 / (uN * uN) / pow(1.0 + s * s + t * t, 1.5);
  vC = pow(max(floor(aColor.rgb * aPos.w), 0.0) / 255.0, vec3(2.2)) * (uPix / om);
  gl_Position = vec4(s, t, 0.0, 1.0);
}`;
export const STAR_FS = `#version 300 es
precision highp float;
in vec3 vC;
out vec4 o;
void main() { o = vec4(vC, 0.0); }`;

/** The surroundings into a face: skylight.js radianceAt, the same numbers. */
export const CUBE_FS = `${HEAD}
uniform vec4 uB[${NB * BODY_V4}];  // the disks (skylight.js skyUniforms): dir, s; Ls, ps; alb, nadK; nad, rimW; rim, d
uniform int uNB;
uniform vec4 uRing[${RING_V4}];    // ax, its disk; inner, outer, mu0, 1 + ps (0: none); tint x albedo, through; the profile
uniform vec4 uAir[3];              // up, k; L, on; c (bytes), the stars' share
uniform samplerCube uStars;
uniform float uStarsOn;
out vec4 o;
${DIR}
vec3 lin3(vec3 v) { return pow(max(v, 0.0) / 255.0, vec3(2.2)); }
void main() {
  vec3 w = faceDir();
  vec3 col;
  if (uAir[1].w > 0.5) {
    float k = uAir[0].w, zu = dot(w, uAir[0].xyz), sc = dot(w, uAir[1].xyz), h = 1.0 - max(zu, 0.0), s = max(sc, 0.0), s4 = s * s * s * s;
    float kk = k * (0.4 + 0.6 * h * h) + k * 0.8 * s4 * s4 * s4;
    col = lin3(vec3(3.0, 4.0, 9.0) + uAir[2].rgb * kk);
  } else col = lin3(vec3(2.0, 3.0, 8.0));
  if (uStarsOn > 0.5) col += textureLod(uStars, w, 0.0).rgb * uAir[2].w;
  // the nearest disk the ray meets (its t in the nearest world's distance)
  int hit = -1; float tB = 1e30; vec3 nrm = vec3(0.0, 0.0, 1.0);
  for (int i = 0; i < ${NB}; i++) {
    if (i >= uNB) break;
    vec4 b0 = uB[i * 5], b4 = uB[i * 5 + 4];
    float c = dot(w, b0.xyz), disc = c * c - (1.0 - b0.w * b0.w);
    if (c > 0.0 && disc > 0.0) {
      float tt = c - sqrt(disc), t = tt * b4.w;
      if (t < tB) { tB = t; hit = i; nrm = (w * tt - b0.xyz) / b0.w; }
    }
  }
  // the air's rims round the limbs, against what is behind them
  for (int i = 0; i < ${NB}; i++) {
    if (i >= uNB) break;
    vec4 b0 = uB[i * 5], b1 = uB[i * 5 + 1], b3 = uB[i * 5 + 3], b4 = uB[i * 5 + 4];
    if (b3.w <= 0.0 || i == hit) continue;
    float c = dot(w, b0.xyz);
    if (c <= 0.0 || (hit >= 0 && c * b4.w > tB)) continue;
    float dm = sqrt(max(0.0, 1.0 - c * c)), h = (dm - b0.w) / b0.w;
    if (h < 0.0 || h > b3.w) continue;
    vec3 ln = normalize(w * c - b0.xyz);
    float lit = max(0.0, dot(ln, b1.xyz) + 0.25) / 1.25, f = (1.0 - h / b3.w) * (1.0 - h / b3.w);
    col += b4.rgb * f * lit * 0.35;
  }
  float ps = 0.0;
  if (hit >= 0) {
    vec4 b0 = uB[hit * 5], b1 = uB[hit * 5 + 1], b2 = uB[hit * 5 + 2], b3 = uB[hit * 5 + 3], b4 = uB[hit * 5 + 4];
    float mu0 = max(0.0, dot(nrm, b1.xyz)), k = b2.w * smoothstep(0.6, 0.97, -dot(nrm, b0.xyz));
    col = mix(b2.rgb, b3.rgb, k) * mu0;
    if (b3.w > 0.0) { float e = pow(1.0 - max(0.0, -dot(nrm, w)), 3.0), lit = max(0.0, dot(nrm, b1.xyz) + 0.2) / 1.2; col += b4.rgb * e * lit * 0.5; }
    ps = b1.w;
  }
  if (uRing[1].w > 0.5) {
    int rb = int(uRing[0].w + 0.5);
    vec4 b0 = uB[rb * 5], b1 = uB[rb * 5 + 1], b4 = uB[rb * 5 + 4];
    vec3 ax = uRing[0].xyz;
    float wa = dot(w, ax);
    if (abs(wa) > 1e-6) {
      float tt = dot(b0.xyz, ax) / wa;
      vec3 p = w * tt - b0.xyz;
      float r = length(p) / b0.w;
      if (tt > 0.0 && r >= uRing[1].x && r <= uRing[1].y && (hit < 0 || tt * b4.w < tB)) {
        int j = min(7, int((r - uRing[1].x) / (uRing[1].y - uRing[1].x) * 8.0));
        float kr = j < 4 ? uRing[3][j] : uRing[4][j - 4];
        float mu0 = uRing[1].z, pl = dot(p, b1.xyz);
        bool lit = -dot(b0.xyz, ax) * mu0 > 0.0;
        float sh = (pl < 0.0 && dot(p, p) - pl * pl < b0.w * b0.w) ? 0.0 : 1.0;
        float L0 = kr * abs(mu0) * (lit ? 1.0 : uRing[2].w * (1.0 - kr)) * sh;
        col = col * (1.0 - kr) + uRing[2].rgb * L0;
        ps = ps * (1.0 - kr) + kr * (uRing[1].w - 1.0); // (on: 1 + the share planetshine gives of the ring's light)
      }
    }
  }
  o = vec4(col, ps);
}`;

/** The nine coefficients (a texel each): the cube's level of uCount / 6 texels a face, each its solid angle times the share planetshine leaves (1 - alpha). */
export const SH_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp samplerCube;
uniform samplerCube uSrc;
uniform vec3 uF[6], uR[6], uU[6];
uniform int uM;                   // texels across a face at that level
uniform float uLod;
out vec4 o;
float Y(int c, vec3 d) {
  if (c == 0) return 0.282095;
  if (c == 1) return 0.488603 * d.y;
  if (c == 2) return 0.488603 * d.z;
  if (c == 3) return 0.488603 * d.x;
  if (c == 4) return 1.092548 * d.x * d.y;
  if (c == 5) return 1.092548 * d.y * d.z;
  if (c == 6) return 0.315392 * (3.0 * d.z * d.z - 1.0);
  if (c == 7) return 1.092548 * d.x * d.z;
  return 0.546274 * (d.x * d.x - d.y * d.y);
}
void main() {
  int c = int(gl_FragCoord.x);
  float m = float(uM);
  vec3 acc = vec3(0.0);
  int per = uM * uM, n = per * 6;
  for (int k = 0; k < 4096; k++) {
    if (k >= n) break;
    int f = k / per, q = k - f * per, j = q / uM, i = q - j * uM;
    float s = (float(i) + 0.5) / m * 2.0 - 1.0, t = (float(j) + 0.5) / m * 2.0 - 1.0;
    vec3 d = normalize(uF[f] + uR[f] * s + uU[f] * t);
    vec4 L = textureLod(uSrc, d, uLod);
    float w = 4.0 / (m * m) / pow(1.0 + s * s + t * t, 1.5) * (1.0 - L.a);
    acc += L.rgb * (w * Y(c, d));
  }
  o = vec4(acc, 1.0);
}`;

/** A level of the reflections' cube: the cube blurred over a cone of uCone (rad), its taps weighted toward the middle (a lobe), read from the cube's level uLod. */
export const PRE_FS = `${HEAD}
uniform samplerCube uSrc;
uniform float uCone, uLod;
out vec4 o;
${DIR}
void main() {
  vec3 w = faceDir();
  if (uCone <= 0.0) { o = vec4(textureLod(uSrc, w, 0.0).rgb, 1.0); return; }
  vec3 t1 = normalize(cross(abs(w.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), w)), t2 = cross(w, t1);
  vec3 acc = vec3(0.0); float ws = 0.0;
  for (int k = 0; k < 24; k++) {
    float u = (float(k) + 0.5) / 24.0, th = uCone * sqrt(u), ph = float(k) * 2.399963;
    vec3 d = normalize(w * cos(th) + (t1 * cos(ph) + t2 * sin(ph)) * sin(th));
    float wt = cos(1.5 * th / uCone * 0.999) * 0.5 + 0.5;
    acc += textureLod(uSrc, d, uLod).rgb * wt; ws += wt;
  }
  o = vec4(acc / ws, 1.0);
}`;

/** The cube's level a blur of cone c reads, a face of n: its texels about the taps' spacing. */
export const preLod = (cone, n) => (cone <= 0 ? 0 : Math.max(0, Math.log2((cone * n) / (Math.PI / 2) / 2.2)));

export class GpuSkylight {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0;
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('the sky light needs float color buffers (EXT_color_buffer_float)');
    this.starP = build(gl, STAR_VS, STAR_FS, dev.zMode, 'sky light stars');
    this.cubeP = build(gl, VS, CUBE_FS, dev.zMode, 'sky light cube');
    this.shP = build(gl, VS, SH_FS, dev.zMode, 'sky light SH');
    this.preP = build(gl, VS, PRE_FS, dev.zMode, 'sky light shine');
    const locs = (p, names) => Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)]));
    this.us = locs(this.starP, ['uFf', 'uFr', 'uFu', 'uN', 'uPix']);
    this.uc = locs(this.cubeP, ['uFf', 'uFr', 'uFu', 'uN', 'uB', 'uNB', 'uRing', 'uAir', 'uStars', 'uStarsOn']);
    this.uh = locs(this.shP, ['uSrc', 'uF', 'uR', 'uU', 'uM', 'uLod']);
    this.up = locs(this.preP, ['uFf', 'uFr', 'uFu', 'uN', 'uSrc', 'uCone', 'uLod']);
    this.fb = gl.createFramebuffer();
    this.empty = gl.createVertexArray();
    this.pts = { buf: gl.createBuffer(), vao: gl.createVertexArray(), n: 0, key: null };
    gl.bindVertexArray(this.pts.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.pts.buf);
    for (let i = 0; i < 2; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, SKY_FLOATS * 4, i * 16); }
    gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.size = 0; this.stars = null; this.raw = null; this.shine = null;
    this.sh = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.sh);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, 9, 1);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.uni = null; this.made = false; this.last = null;
    this.faceU = { f: new Float32Array(18), r: new Float32Array(18), u: new Float32Array(18) };
    FACES.forEach((F, k) => { this.faceU.f.set(F.f, k * 3); this.faceU.r.set(F.r, k * 3); this.faceU.u.set(F.u, k * 3); });
  }
  get usable() { return this.fails < 3 && !this.dev.lost && this.dev.generation === this.gen && !this.gl.isContextLost(); }
  /** True once a cube has been made: the models may read it. */
  get ready() { return this.made && this.usable; }
  cube(n, levels) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, t);
    gl.texStorage2D(gl.TEXTURE_CUBE_MAP, levels, gl.RGBA16F, n, n);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_CUBE_MAP, k, gl.CLAMP_TO_EDGE);
    return t;
  }
  sized(n) {
    if (this.size === n) return;
    const gl = this.gl;
    for (const t of [this.stars, this.raw, this.shine]) if (t) gl.deleteTexture(t);
    const L = Math.floor(Math.log2(n)) + 1;
    this.stars = this.cube(n, 1); this.raw = this.cube(n, L); this.shine = this.cube(n, Math.min(SKY.levels, L));
    this.size = n; this.levels = Math.min(SKY.levels, L); this.pts.key = null; this.made = false;
  }
  face(tex, k, level, n) {
    const gl = this.gl;
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + k, tex, level);
    gl.viewport(0, 0, n, n);
  }
  faceUniforms(u, k, n) {
    const gl = this.gl, F = FACES[k];
    gl.uniform3fv(u.uFf, F.f); gl.uniform3fv(u.uFr, F.r); gl.uniform3fv(u.uFu, F.u); gl.uniform1f(u.uN, n);
  }
  /**
   * A new cube from the surroundings S (skylight.js skyScene). o: { n (the face, px), shine (the reflections' levels too), starKey (what the points are made from), starPoints() (gpu-sky.js
   * staticSky's records), pix (a 1X screen pixel's solid angle) }. The GL state it touches is put back: the framebuffer and viewport bound before, the blend and scissor off as passes expect.
   * Returns true when drawn; false (the cube left as it was) where it fails.
   */
  update(S, o) {
    if (!this.usable) return false;
    const gl = this.gl;
    const was = { fb: gl.getParameter(gl.FRAMEBUFFER_BINDING), view: gl.getParameter(gl.VIEWPORT), scissor: gl.isEnabled(gl.SCISSOR_TEST) };
    try {
      this.draw(S, o);
      this.fails = 0; this.made = true;
      return true;
    } catch (e) {
      this.error = String((e && e.message) || e);
      if (++this.fails >= 3) console.warn('The sky light failed three times in a row: the hulls are lit without it until a reload.', e);
      return false;
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, was.fb);
      gl.viewport(was.view[0], was.view[1], was.view[2], was.view[3]);
      if (was.scissor) gl.enable(gl.SCISSOR_TEST); else gl.disable(gl.SCISSOR_TEST);
      gl.bindVertexArray(null);
    }
  }
  draw(S, o) {
    const gl = this.gl, n = o.n || SKY.face[2], t0 = performance.now();
    this.sized(n);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    let points = 0;
    // the stars' cube: once a system (the points do not move in it)
    if (o.starKey !== this.pts.key) {
      const data = o.starPoints ? o.starPoints() : null;
      this.pts.n = data ? data.length / SKY_FLOATS : 0;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pts.buf);
      gl.bufferData(gl.ARRAY_BUFFER, data && data.length ? data : new Float32Array(SKY_FLOATS), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.useProgram(this.starP);
      gl.uniform1f(this.us.uPix, o.pix || 1e-4);
      gl.bindVertexArray(this.pts.vao);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      for (let k = 0; k < 6; k++) {
        this.face(this.stars, k, 0, n);
        gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        this.faceUniforms(this.us, k, n);
        if (this.pts.n) gl.drawArrays(gl.POINTS, 0, this.pts.n);
      }
      gl.disable(gl.BLEND);
      this.pts.key = o.starKey; points = this.pts.n;
    }
    // the surroundings, a face at a time
    const U = (this.uni = skyUniforms(S, this.uni || undefined));
    gl.useProgram(this.cubeP);
    const uc = this.uc;
    gl.uniform4fv(uc.uB, U.bodies); gl.uniform1i(uc.uNB, U.nb); gl.uniform4fv(uc.uRing, U.ring); gl.uniform4fv(uc.uAir, U.air);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.stars); gl.uniform1i(uc.uStars, 0); gl.uniform1f(uc.uStarsOn, this.pts.n ? 1 : 0);
    gl.bindVertexArray(this.empty);
    for (let k = 0; k < 6; k++) { this.face(this.raw, k, 0, n); this.faceUniforms(uc, k, n); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.raw);
    gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
    // the nine coefficients
    const m = Math.min(n, SKY.shTexels);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.sh, 0);
    gl.viewport(0, 0, 9, 1);
    gl.useProgram(this.shP);
    gl.uniform1i(this.uh.uSrc, 0);
    gl.uniform3fv(this.uh.uF, this.faceU.f); gl.uniform3fv(this.uh.uR, this.faceU.r); gl.uniform3fv(this.uh.uU, this.faceU.u);
    gl.uniform1i(this.uh.uM, m); gl.uniform1f(this.uh.uLod, Math.log2(n / m));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // the reflections' levels
    let shine = 0;
    if (o.shine) {
      gl.useProgram(this.preP);
      gl.uniform1i(this.up.uSrc, 0);
      for (let lv = 0; lv < this.levels; lv++) {
        const nl = n >> lv, cone = SKY.cone[lv] ?? SKY.cone[SKY.cone.length - 1];
        gl.uniform1f(this.up.uCone, cone); gl.uniform1f(this.up.uLod, preLod(cone, n));
        for (let k = 0; k < 6; k++) { this.face(this.shine, k, lv, nl); this.faceUniforms(this.up, k, nl); gl.drawArrays(gl.TRIANGLES, 0, 3); shine++; }
      }
    }
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
    this.shineMade = !!o.shine || this.shineMade;
    this.last = { n, points, draws: 6 + 1 + shine + (points ? 6 : 0), bodies: U.nb, ring: U.ring[7] > 0.5, air: U.air[7] > 0.5, ms: +(performance.now() - t0).toFixed(3) };
  }
}

let current = null, stand = undefined, brokeGen = -1;
/** The sky light's drawer on the card as it is now, or null (no card, lost, the programs would not build, or no float buffers). Never makes a card itself. */
export function gpuSkylight() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation || !gpuFeatureOn('skylight')) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuSkylight(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The sky light would not build here: the hulls are lit without it.', e); return null; }
  }
  return current.usable ? current : null;
}
/** For the tests: a stand-in, null for none, undefined for the real one again. */
export function setGpuSkylightForTest(s) { stand = s; }
onWarm((dev) => { try { current = new GpuSkylight(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The sky light would not build here: the hulls are lit without it.', e); throw e; } }, 'skylight');
