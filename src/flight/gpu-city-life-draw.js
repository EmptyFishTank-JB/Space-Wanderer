// A city's life on the graphics card (src/city/life.js builds the boxes; this draws them): cars, flyers, the monorail, people, ships, cranes and ad blimps as ONE instanced draw of a unit box
// (12 floats an instance: place and yaw, size and kind, color and glow), the frame's boxes sent each frame (a few hundred KB at most: an upload, never a readback). Same frame, same depth rules as
// the city's own pass (gpu-city-draw.js): it runs right after it. Kinds: 0 a lit box, 2 a light (unlit, grown to stay a pixel or two wide at any distance, so a headlight far off is a speck and
// not a hole), 1000 + a slot: an ad screen (the slot's text from the ads' atlas, in the box's neon color). Lit by the star and, near the ground at night, by the street lamps.
import { gpuDevice, gpuMade, gpuFailed, gpuOk } from '../render/gpu/context.js';
import { frameOf, withZ } from '../render/gpu/frame.js';
import { NEAR } from '../walk/raster.js';
import { boxVerts } from './gpu-city-draw.js';
import { bakeSignAtlas, SLOT_W, SLOT_H, PER_ROW } from '../city/signs.js';
import { REC } from '../city/life.js';
import { WX_DECL, WX_FN, wxLocs, wxBind } from './gpu-city-wx.js';
import { glError } from '../render/gpu/gl-check.js';

export const LIFE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in float aFace;
layout(location = 2) in vec4 iA;       // x, y, bottom z, yaw (the port's frame, m)
layout(location = 3) in vec4 iB;       // length (x), width (y), height, kind
layout(location = 4) in vec4 iC;       // color, glow
uniform vec4 uView;
uniform vec3 uOrg, uF, uR, uN;
uniform float uRm;
flat out vec4 vB; flat out vec4 vC; flat out float vFace; flat out vec3 vNs;
out vec3 vLoc; out vec2 vUV; out vec2 vSz;
void main() {
  float kind = iB.w;
  vec3 size = iB.xyz;
  float cy = cos(iA.w), sy = sin(iA.w);
  if (kind > 1.5 && kind < 2.5) { // a light: never thinner than about a pixel and a half
    vec2 c0 = iA.xy; vec3 P0 = vec3(c0, iA.z - dot(c0, c0) / (2.0 * uRm));
    float zc = dot(uOrg + P0.x * uF + P0.y * uR + P0.z * uN, vec3(0.0, 0.0, 1.0));
    size = max(size, vec3(max(zc, 1.0) * 1.7 / uView.z));
  }
  vec3 lp = vec3(aPos.x * size.x, aPos.y * size.y, aPos.z * size.z);
  vec2 xy = vec2(lp.x * cy - lp.y * sy, lp.x * sy + lp.y * cy) + iA.xy;
  vec3 P = vec3(xy, iA.z + lp.z - dot(xy, xy) / (2.0 * uRm));
  int f = int(aFace + 0.5);
  vec2 nl = f == 0 ? vec2(1, 0) : f == 1 ? vec2(-1, 0) : f == 2 ? vec2(0, 1) : f == 3 ? vec2(0, -1) : vec2(0);
  vNs = vec3(nl.x * cy - nl.y * sy, nl.x * sy + nl.y * cy, f == 4 ? 1.0 : f == 5 ? -1.0 : 0.0);
  vUV = vec2(f == 2 ? size.x * 0.5 - lp.x : lp.x + size.x * 0.5, lp.z); vSz = size.xz;
  vLoc = vec3(xy, P.z); vB = vec4(size, iB.w); vC = iC; vFace = aFace;
  vec3 v = uOrg + P.x * uF + P.y * uR + P.z * uN;
  gl_Position = vec4(v.x * 2.0 * uView.z / uView.x, -v.y * 2.0 * uView.z / uView.y, v.z - 2.0 * uView.w, v.z);
}
`;
export const LIFE_FS = `#version 300 es
precision highp float;
precision highp sampler2D;
flat in vec4 vB; flat in vec4 vC; flat in float vFace; flat in vec3 vNs;
in vec3 vLoc; in vec2 vUV; in vec2 vSz;
layout(location = 0) out vec4 oC;
layout(location = 1) out vec4 oZ;
uniform sampler2D uBaseZ;
uniform sampler2D uAds;
uniform vec3 uSunS;
uniform float uSunEl;
uniform vec2 uAtlas;
uniform vec4 uSlot;
${WX_DECL}
/*Z_GLSL*/
${WX_FN}
void main() {
  float iz = gl_FragCoord.w;
  if (iz <= zDecode(texelFetch(uBaseZ, ivec2(gl_FragCoord.xy), 0))) discard;
  float kind = vB.w; int face = int(vFace + 0.5);
  float day = smoothstep(-0.06, 0.22, uSunEl), night = 1.0 - day;
  float sun = max(dot(vNs, uSunS), 0.0) * smoothstep(-0.02, 0.12, uSunEl);
  vec3 amb = mix(vec3(0.05, 0.06, 0.1), vec3(0.42, 0.48, 0.58), day) * (0.78 + 0.22 * vNs.z);
  vec3 col;
  if (kind > 500.0) { // an ad screen: the text on its front face, in the neon; a dark back and rim
    col = vec3(0.03, 0.035, 0.045);
    if (face == 2) {
      float slot = kind - 1000.0, wh = vSz.x / vSz.y;
      float sx = mod(slot, uSlot.z) * uSlot.x, sy = floor(slot / uSlot.z) * uSlot.y;
      float tx = sx + uSlot.x * 0.5 + (vUV.x / vSz.x - 0.5) * wh * uSlot.y , ty = sy + (1.0 - vUV.y / vSz.y) * uSlot.y;
      float m = texture(uAds, vec2(tx, ty) / uAtlas).r;
      col = vC.rgb * (0.16 + m * 1.7) * vC.w;
    }
  } else if (kind > 1.5) { // a light
    col = vC.rgb * vC.w;
    float m = max(max(col.r, col.g), col.b);
    if (m > 1.0) col = col / m + vec3(min(0.4, (m - 1.0) * 0.14));
  } else {
    vec3 lamp = vec3(0.55, 0.4, 0.22) * night * 0.85 * smoothstep(9.0, 0.0, vLoc.z);
    col = vC.rgb * (amb + vec3(sun * 0.85) + lamp) + vC.rgb * vC.w;
  }
  col = wxApply(col, 1.0 / iz, vLoc.z);
  oC = vec4(floor(clamp(col, 0.0, 1.0) * 255.0 + 0.5) / 255.0, 1.0);
  oZ = zEncode(iz);
  gl_FragDepth = iz / (1.0 + iz);
}
`;
function compile(gl, type, src, mode) {
  const s = gl.createShader(type);
  gl.shaderSource(s, withZ(src, mode)); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the city life's shader: ${gl.getShaderInfoLog(s)}`);
  return s;
}
export class GpuCityLife {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation;
    const p = (this.prog = gl.createProgram());
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, LIFE_VS, dev.zMode)); gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, LIFE_FS, dev.zMode));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`the city life's shader: ${gl.getProgramInfoLog(p)}`);
    gl.useProgram(p);
    gl.uniform1i(gl.getUniformLocation(p, 'uBaseZ'), 4); gl.uniform1i(gl.getUniformLocation(p, 'uAds'), 5);
    this.u = Object.fromEntries(['uView', 'uOrg', 'uF', 'uR', 'uN', 'uRm', 'uSunS', 'uSunEl', 'uAtlas', 'uSlot'].map((n) => [n, gl.getUniformLocation(p, n)])); Object.assign(this.u, wxLocs(gl, p));
    this.vao = gl.createVertexArray(); this.box = gl.createBuffer(); this.inst = gl.createBuffer(); this.atlas = null; this.adsKey = null; this.cap = 0;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.box); gl.bufferData(gl.ARRAY_BUFFER, boxVerts(), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 12);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    for (const [loc, off] of [[2, 0], [3, 16], [4, 32]]) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, REC * 4, off); gl.vertexAttribDivisor(loc, 1); }
    gl.bindVertexArray(null);
    this.last = { draws: 0, tris: 0, instances: 0, bytes: 0 };
  }
  get frame() { return frameOf(this.dev); }
  ok() { return !this.dev.lost && this.dev.generation === this.gen && !this.gl.isContextLost(); }
  /** Draw a frame's boxes: life = the CityLife (its ads' atlas), fr = { inst, n } (life.frame()), hand = the city's hand (render-post.js cityHand). True once drawn. */
  drawLife(R, life, fr, hand) {
    if (!this.ok()) return false;
    try { this.draw(R, life, fr, hand); gpuOk(); return true; } catch (e) { this.frame.recover(R); gpuFailed(e); console.warn('The city\'s life would not draw:', e); return false; }
  }
  draw(R, life, fr, hand) {
    const gl = this.gl, F = frameOf(this.dev), u = this.u, n = fr.n;
    this.last = { draws: 0, tris: 0, instances: n, bytes: n * REC * 4 };
    if (!n) return;
    if (this.adsKey !== life) {
      if (this.atlas) gl.deleteTexture(this.atlas);
      const A = bakeSignAtlas(life.ads); this.atlas = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.atlas);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, A.w, A.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, A.data); gl.generateMipmap(gl.TEXTURE_2D);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      this.adsKey = life; this.atlasSize = [A.w, A.h];
    }
    F.size(R.w, R.h);
    const box = [0, 0, R.w - 1, R.h - 1];
    F.begin(box, null, R);
    gl.useProgram(this.prog);
    gl.uniform4f(u.uView, R.w, R.h, R.focal, NEAR);
    gl.uniform3fv(u.uOrg, hand.org); gl.uniform3fv(u.uF, hand.F); gl.uniform3fv(u.uR, hand.R); gl.uniform3fv(u.uN, hand.N);
    gl.uniform1f(u.uRm, hand.Rm); gl.uniform3fv(u.uSunS, hand.sunS); gl.uniform1f(u.uSunEl, hand.sunEl);
    gl.uniform2f(u.uAtlas, this.atlasSize[0], this.atlasSize[1]); gl.uniform4f(u.uSlot, SLOT_W, SLOT_H, PER_ROW, 0); wxBind(gl, u, hand);
    gl.activeTexture(gl.TEXTURE0 + 4); gl.bindTexture(gl.TEXTURE_2D, F.read().z);
    gl.activeTexture(gl.TEXTURE0 + 5); gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.GREATER); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    if (this.cap < n) { this.cap = Math.max(n, 4096); gl.bufferData(gl.ARRAY_BUFFER, this.cap * REC * 4, gl.DYNAMIC_DRAW); }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, fr.inst.subarray(0, n * REC));
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, n);
    this.last.draws = 1; this.last.tris = 12 * n;
    gl.bindVertexArray(null); gl.disable(gl.DEPTH_TEST);
    gl.activeTexture(gl.TEXTURE0 + 4); gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0 + 5); gl.bindTexture(gl.TEXTURE_2D, null);
    F.commit();
    if (gl.isContextLost()) throw new Error('the card was lost drawing the city life');
    if (!F.end(R, box)) throw new Error('the card was lost drawing the city life');
    const err = glError(this, gl, `${F.w}x${F.h}`);
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the city life`);
  }
}
let current = null, brokeGen = -1;
/** The city life's drawer on the card as it is now, or null (no card made, lost, or its shader would not build). Never makes a card itself. */
export function gpuCityLife() {
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuCityLife(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The city life\'s shader would not build here.', e); return null; }
  }
  return current;
}
