// A city's streets on the graphics card (src/city/streets.js makes the cells, people.js the people; this draws them), stage S. One more pass after the city's life: the street cells' records (the road, sidewalks,
// trees, lamps, benches, stalls, stops, litter's bins ...) sit in a buffer each, uploaded once when a cell first comes near and drawn instanced (big things within BIG_R, small ones within SMALL_R), the
// frame's moving things (people, buses, carts, dogs, litter, steam) in one more buffer uploaded each frame, and the streetlights' pools last, added onto the ground (blended, color only: the depth is left
// as it was). Same frame, same depth rules as the city's own passes (it reads the newest depth and writes into it); nothing is read back. The night's lights come on with one uniform (uNight).
// Kinds (7: a rain streak, thin and tall, at least a pixel wide): 0 a lit box (its glow dimmed by day), 1000+ a text panel (a street name, a stall's sign), 2 a light, 3 a lamp pool, 4 a dashed line, 5 a zebra, 6 a puddle.
import { gpuDevice, gpuMade, gpuFailed, gpuOk } from '../render/gpu/context.js';
import { frameOf, withZ } from '../render/gpu/frame.js';
import { buildProgram } from '../render/gpu/shader-build.js';
import { framePassFs, packOn, packBegin, packEnd } from '../render/gpu/frame-pack.js';
import { NEAR } from '../walk/raster.js';
import { boxVerts } from './gpu-city-draw.js';
import { bakeSignAtlas, SLOT_W, SLOT_H, PER_ROW } from '../city/signs.js';
import { cellsNear, cellOf, streetTexts, STREET, REC } from '../city/streets.js';
import { FolkBoxes, streetFrame } from '../city/people.js';
import { WX_DECL, WX_FN, WX_SMEAR, wxLocs, wxBind } from './gpu-city-wx.js';
import { glError } from '../render/gpu/gl-check.js';

export const STREET_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in float aFace;
layout(location = 2) in vec4 iA;       // x, y, bottom z, yaw (the port's frame, m)
layout(location = 3) in vec4 iB;       // length (x), width (y), height, kind
layout(location = 4) in vec4 iC;       // color, glow
uniform vec4 uView;
uniform vec3 uOrg, uF, uR, uN;
uniform float uRm;
${WX_DECL}
flat out vec4 vB; flat out vec4 vC; flat out float vFace; flat out vec3 vNs;
out vec3 vLoc; out vec2 vUV; out vec2 vSz; out vec3 vL;
void main() {
  float kind = iB.w;
  vec3 size = iB.xyz;
  float cy = cos(iA.w), sy = sin(iA.w);
  if (kind > 1.5 && kind < 2.5) { // a light: never thinner than about a pixel and a half
    vec2 c0 = iA.xy; vec3 P0 = vec3(c0, iA.z - dot(c0, c0) / (2.0 * uRm));
    float zc = dot(uOrg + P0.x * uF + P0.y * uR + P0.z * uN, vec3(0.0, 0.0, 1.0));
    size = max(size, vec3(max(zc, 1.0) * 1.7 / uView.z));
  }
  if (kind > 6.5 && kind < 7.5) { // a rain streak: its width never under about a pixel
    vec2 c0 = iA.xy; vec3 P0 = vec3(c0, iA.z - dot(c0, c0) / (2.0 * uRm));
    float zc = dot(uOrg + P0.x * uF + P0.y * uR + P0.z * uN, vec3(0.0, 0.0, 1.0));
    size.xy = max(size.xy, vec2(max(zc, 1.0) * 1.1 / uView.z));
  }
  vec3 lp = vec3(aPos.x * size.x, aPos.y * size.y, aPos.z * size.z);
  vec2 xy = vec2(lp.x * cy - lp.y * sy, lp.x * sy + lp.y * cy) + iA.xy;
  if (kind < 0.5 && iC.g > iC.r * 1.1 && iC.g > iC.b * 1.1 && iA.z + lp.z > 1.8 && uWxB.z > 0.02) { // a tree's leaves in the wind: lean and sway, with the height
    float ph = iA.x * 0.37 + iA.y * 0.53;
    xy += uWxW.xy * uWxB.z * (0.16 + 0.1 * sin(uWxW.z * 2.1 + ph) + 0.06 * sin(uWxW.z * 5.3 + ph * 2.0)) * clamp((iA.z + lp.z - 1.5) / 5.0, 0.0, 1.0);
  }
  vec3 P = vec3(xy, iA.z + lp.z - dot(xy, xy) / (2.0 * uRm));
  int f = int(aFace + 0.5);
  vec2 nl = f == 0 ? vec2(1, 0) : f == 1 ? vec2(-1, 0) : f == 2 ? vec2(0, 1) : f == 3 ? vec2(0, -1) : vec2(0);
  vNs = vec3(nl.x * cy - nl.y * sy, nl.x * sy + nl.y * cy, f == 4 ? 1.0 : f == 5 ? -1.0 : 0.0);
  vUV = vec2(f == 2 ? size.x * 0.5 - lp.x : lp.x + size.x * 0.5, lp.z); vSz = size.xz;
  vL = vec3(lp.x + size.x * 0.5, lp.y + size.y * 0.5, lp.z);
  vLoc = vec3(xy, P.z); vB = vec4(size, iB.w); vC = iC; vFace = aFace;
  vec3 v = uOrg + P.x * uF + P.y * uR + P.z * uN;
  gl_Position = vec4(v.x * 2.0 * uView.z / uView.x, -v.y * 2.0 * uView.z / uView.y, v.z - 2.0 * uView.w, v.z);
}
`;
export const STREET_FS = `#version 300 es
precision highp float;
precision highp sampler2D;
flat in vec4 vB; flat in vec4 vC; flat in float vFace; flat in vec3 vNs;
in vec3 vLoc; in vec2 vUV; in vec2 vSz; in vec3 vL;
layout(location = 0) out vec4 oC;
layout(location = 1) out vec4 oZ;
uniform sampler2D uBaseZ;
uniform sampler2D uAds;
uniform vec3 uSunS;
uniform float uSunEl, uNight;
uniform vec2 uAtlas;
uniform vec4 uSlot;
uniform vec3 uNeon[5];
${WX_DECL}
/*Z_GLSL*/
${WX_FN}
${WX_SMEAR}
void main() {
  float iz = gl_FragCoord.w;
  if (iz <= zDecode(texelFetch(uBaseZ, ivec2(gl_FragCoord.xy), 0))) discard;
  float kind = vB.w; int face = int(vFace + 0.5);
  float day = smoothstep(-0.06, 0.22, uSunEl), night = uNight;
  float sun = max(dot(vNs, uSunS), 0.0) * smoothstep(-0.02, 0.12, uSunEl);
  vec3 amb = mix(vec3(0.05, 0.06, 0.1), vec3(0.42, 0.48, 0.58), day) * (0.78 + 0.22 * vNs.z);
  vec3 lit = amb + vec3(sun * 0.85) + vec3(0.55, 0.42, 0.26) * night * 0.55 * smoothstep(6.0, 0.0, vLoc.z);
  vec3 col;
  if (kind > 500.0) { // a text panel: a street name (white on blue, glow 0) or a stall's sign (neon on dark)
    float slot = kind - 1000.0, wh = vSz.x / vSz.y;
    float sx = mod(slot, uSlot.z) * uSlot.x, sy = floor(slot / uSlot.z) * uSlot.y;
    float tx = sx + uSlot.x * 0.5 + (vUV.x / vSz.x - 0.5) * wh * uSlot.y, ty = sy + (1.0 - vUV.y / vSz.y) * uSlot.y;
    float m = face == 2 ? texture(uAds, vec2(tx, ty) / uAtlas).r : 0.0;
    if (vC.w < 0.01) col = mix(vec3(0.07, 0.2, 0.42) * (lit + 0.12), vec3(0.95), m) ;
    else col = face == 2 ? vC.rgb * (0.12 + m * 1.7) * vC.w * mix(0.5, 1.0, night) : vec3(0.03, 0.035, 0.045);
  } else if (kind > 6.5) { // a rain streak: pale, a little lighter by day
    col = vC.rgb * mix(0.62, 0.95, day);
  } else if (kind > 5.5) { // a puddle: dark water, the sky in it by day, the lamps' glow at night
    if (face != 4) discard;
    vec2 q = (vL.xy / vB.xy - 0.5) * 2.0; if (dot(q, q) > 1.0) discard;
    col = mix(vec3(0.07, 0.09, 0.13), vec3(0.32, 0.4, 0.52), day) + vec3(0.4, 0.28, 0.14) * night * 0.35;
  } else if (kind > 4.5) { // a zebra crossing: bars across the box
    if (face != 4 || fract(vL.y / 1.1) > 0.55) discard;
    col = vC.rgb * (amb + vec3(sun * 0.85) + vec3(0.18) * night);
  } else if (kind > 3.5) { // a dashed line: dashes of half the period
    if (face != 4 || fract(vL.x / vC.w) > 0.45) discard;
    col = vC.rgb * (amb + vec3(sun * 0.85) + vec3(0.18) * night);
  } else if (kind > 2.5) { // a lamp pool: a soft disc of light on the ground (added)
    if (face != 4) discard;
    vec2 q = (vL.xy / vB.xy - 0.5) * 2.0; float r2 = dot(q, q); if (r2 > 1.0) discard;
    float f = pow(1.0 - r2, 1.7);
    col = vC.rgb * vC.w * f * night;
  } else if (kind > 1.5) { // a light
    col = vC.rgb * vC.w * mix(0.12, 1.0, night);
    float m = max(max(col.r, col.g), col.b);
    if (m > 1.0) col = col / m + vec3(min(0.4, (m - 1.0) * 0.14));
  } else {
    col = vC.rgb * lit + vC.rgb * vC.w * mix(0.3, 1.0, night);
    float wet = uWxB.x;
    if (wet > 0.02 && face == 4) {
      float dist = 1.0 / iz;
      if (abs(vC.r - 0.1333) < 0.004 && abs(vC.b - 0.1647) < 0.004 && vB.x > 6.0) { // wet asphalt: darker, the sky's sheen far off, and the neon and the lamps smeared along the road (the view's vertical)
        col *= 1.0 - 0.5 * wet;
        col += wxSmear(vL.y - vB.y * 0.5, vL.x, night, day, wet, dist);
      } else col *= 1.0 - 0.3 * wet;
    }
  }
  col = wxApply(col, 1.0 / iz, vLoc.z);
  oC = vec4(floor(clamp(col, 0.0, 1.0) * 255.0 + 0.5) / 255.0, 1.0);
  oZ = zEncode(iz);
  gl_FragDepth = iz / (1.0 + iz);
}
`;
export class GpuStreet {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation;
    // (Direct3D: the streets' opaque draws one output, the frame's color and depth packed, frame-pack.js; the lamp pools are added onto the frame, so they keep the program as it is)
    this.packed = packOn();
    const made = (fs) => {
      const p = buildProgram(gl, withZ(STREET_VS, dev.zMode), withZ(fs, dev.zMode), `the streets' shader`); // (the warm-up's kicked program where it kicked one: shader-build.js)
      gl.useProgram(p);
      gl.uniform1i(gl.getUniformLocation(p, 'uBaseZ'), 4); gl.uniform1i(gl.getUniformLocation(p, 'uAds'), 5);
      const v = Object.fromEntries(['uView', 'uOrg', 'uF', 'uR', 'uN', 'uRm', 'uSunS', 'uSunEl', 'uNight', 'uAtlas', 'uSlot', 'uNeon'].map((n) => [n, gl.getUniformLocation(p, n)])); Object.assign(v, wxLocs(gl, p));
      return [p, v];
    };
    [this.prog, this.u] = made(framePassFs(STREET_FS, this.packed));
    [this.progPool, this.uPool] = this.packed ? made(STREET_FS) : [this.prog, this.u];
    this.vao = gl.createVertexArray(); this.box = gl.createBuffer(); this.dyn = gl.createBuffer(); this.cap = 0; this.cells = new Map(); this.plan = null; this.atlas = null; this.dynBoxes = new FolkBoxes(9000);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.box); gl.bufferData(gl.ARRAY_BUFFER, boxVerts(), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 12);
    for (const loc of [2, 3, 4]) { gl.enableVertexAttribArray(loc); gl.vertexAttribDivisor(loc, 1); }
    gl.bindVertexArray(null);
    this.last = { draws: 0, tris: 0, instances: 0, bytes: 0, cells: 0, uploaded: 0, resident: 0, big: 0, small: 0, pool: 0, dyn: 0 };
  }
  get frame() { return frameOf(this.dev); }
  ok() { return !this.dev.lost && this.dev.generation === this.gen && !this.gl.isContextLost(); }
  /** A cell's buffers on the card (once, then kept; the farthest dropped past a cap). Returns the bytes sent. */
  load(plan, cell) {
    const key = `${cell.i},${cell.j}`; let e = this.cells.get(key);
    if (e) { this.cells.delete(key); this.cells.set(key, e); return 0; }
    const gl = this.gl; let bytes = 0; e = {};
    for (const k of ['big', 'small', 'pool']) { const a = cell[k]; e[k] = null; e['n' + k] = a.length / REC; if (a.length) { e[k] = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, e[k]); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW); bytes += a.byteLength; } }
    this.cells.set(key, e);
    while (this.cells.size > STREET.CACHE) { const [k0, v0] = this.cells.entries().next().value; for (const k of ['big', 'small', 'pool']) if (v0[k]) gl.deleteBuffer(v0[k]); this.cells.delete(k0); }
    return bytes;
  }
  /** Draw a frame of the streets: plan, the city's hand (render-post.js cityHand), the scene's clock and the options (o.wet: 0..1, rain's puddles). True once drawn. */
  drawStreets(R, hand, o = {}) {
    if (!this.ok()) return false;
    try { this.draw(R, hand, o); gpuOk(); return true; } catch (e) { this.frame.recover(R); gpuFailed(e); console.warn('The streets would not draw:', e); return false; }
  }
  bind(buf, S = REC * 4) { const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, buf); for (const [loc, off] of [[2, 0], [3, 16], [4, 32]]) gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, S, off); }
  draw(R, hand, o) {
    const gl = this.gl, F = frameOf(this.dev), u = this.u, plan = hand.plan, eye = hand.cam.e, hour = hand.hour;
    if (this.plan !== plan) { if (this.atlas) gl.deleteTexture(this.atlas); const A = bakeSignAtlas(streetTexts(plan).texts); this.atlas = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.atlas); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, A.w, A.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, A.data); gl.generateMipmap(gl.TEXTURE_2D); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); this.plan = plan; this.atlasSize = [A.w, A.h]; for (const v of this.cells.values()) for (const k of ['big', 'small', 'pool']) if (v[k]) gl.deleteBuffer(v[k]); this.cells.clear(); }
    const list = cellsNear(plan, eye[0], eye[1], o.bigR ?? STREET.BIG_R).slice(0, STREET.MAX_CELLS), smallR = o.smallR ?? STREET.SMALL_R;
    const night = 1 - Math.min(1, Math.max(0, (hand.sunEl + 0.06) / 0.28));
    const fr = o.folk === false ? null : streetFrame(plan, hour, hand.time, eye, this.dynBoxes, { wet: o.wet || 0, rain: o.rain ?? (hand.cond ? hand.cond.rain : 0), cond: hand.cond });
    const L = this.last = { draws: 0, tris: 0, instances: 0, bytes: 0, cells: list.length, uploaded: 0, resident: 0, big: 0, small: 0, pool: 0, dyn: 0, counts: fr ? fr.counts : null };
    const cellsDrawn = list.map((c) => { const cell = cellOf(plan, c.i, c.j); L.bytes += this.load(plan, cell); return { cell, e: this.cells.get(`${c.i},${c.j}`), d: c.d }; });
    L.resident = this.cells.size;
    F.size(R.w, R.h);
    const box = [0, 0, R.w - 1, R.h - 1];
    F.begin(box, null, R);
    for (const [p, v] of this.packed ? [[this.progPool, this.uPool], [this.prog, this.u]] : [[this.prog, this.u]]) { // (the frame's uniforms on each program the pass draws with)
      gl.useProgram(p);
      gl.uniform4f(v.uView, R.w, R.h, R.focal, NEAR);
      gl.uniform3fv(v.uOrg, hand.org); gl.uniform3fv(v.uF, hand.F); gl.uniform3fv(v.uR, hand.R); gl.uniform3fv(v.uN, hand.N);
      gl.uniform1f(v.uRm, hand.Rm); gl.uniform3fv(v.uSunS, hand.sunS); gl.uniform1f(v.uSunEl, hand.sunEl); gl.uniform1f(v.uNight, night);
      gl.uniform2f(v.uAtlas, this.atlasSize[0], this.atlasSize[1]); gl.uniform4f(v.uSlot, SLOT_W, SLOT_H, PER_ROW, 0);
      gl.uniform3fv(v.uNeon, hand.pal.neon.flat()); wxBind(gl, v, hand);
    }
    gl.activeTexture(gl.TEXTURE0 + 4); gl.bindTexture(gl.TEXTURE_2D, F.read().z);
    gl.activeTexture(gl.TEXTURE0 + 5); gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.GREATER); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    gl.bindVertexArray(this.vao);
    if (this.packed) packBegin(F);
    const go = (buf, n, key) => { if (!buf || !n) return; this.bind(buf); gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, n); L.draws++; L.tris += 12 * n; L.instances += n; L[key] += n; };
    for (const { cell, e } of cellsDrawn) go(e.big, e.nbig, 'big');
    for (const { cell, e, d } of cellsDrawn) if (d < smallR + 70) go(e.small, e.nsmall, 'small');
    if (fr && fr.n) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.dyn);
      if (this.cap < fr.n) { this.cap = Math.max(fr.n, 4096); gl.bufferData(gl.ARRAY_BUFFER, this.cap * REC * 4, gl.DYNAMIC_DRAW); }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, fr.inst.subarray(0, fr.n * REC)); L.bytes += fr.n * REC * 4;
      go(this.dyn, fr.n, 'dyn');
    }
    if (this.packed) { packEnd(F); gl.useProgram(this.progPool); }
    // the lamp pools, added onto the ground (color only: the depth the passes before left is kept, and the depth attachment is not written)
    if (night > 0.02) {
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      for (const { e, d } of cellsDrawn) if (d < (o.poolR ?? 260)) go(e.pool, e.npool, 'pool');
      gl.disable(gl.BLEND); gl.depthMask(true); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    }
    gl.bindVertexArray(null); gl.disable(gl.DEPTH_TEST);
    gl.activeTexture(gl.TEXTURE0 + 4); gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0 + 5); gl.bindTexture(gl.TEXTURE_2D, null);
    F.commit();
    if (gl.isContextLost()) throw new Error('the card was lost drawing the streets');
    if (!F.end(R, box)) throw new Error('the card was lost drawing the streets');
    const err = glError(this, gl, `${F.w}x${F.h}`);
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the streets`);
  }
}
let current = null, brokeGen = -1;
/** The streets' drawer on the card as it is now, or null (no card made, lost, or its shader would not build). Never makes a card itself. */
export function gpuStreet() {
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuStreet(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The streets\' shader would not build here.', e); return null; }
  }
  return current;
}
