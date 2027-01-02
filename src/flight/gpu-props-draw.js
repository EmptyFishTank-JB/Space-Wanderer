// The trackside pieces on the graphics card (src/flight/trackside.js says which are drawn): ONE program, one vertex buffer a piece and level (made the first time it is drawn), and per
// frame only each piece-and-level's instances (x, y, z, heading, lights, arm: 32 bytes a placing). One instanced draw per piece and level for all its placings; the clear glass after the
// solids, blended, depth not written. It is a pass of the shared GPU frame (src/render/gpu/frame.js): the frame's depth tests every pixel (the sea, the racers drawn before it) and the
// pass writes the same depth the other passes read, no readback. Resolution independent: the picture's size and focal length are uniforms. Nothing is drawn by the processor in its place
// (the legacy path keeps the gates' simple meshes). A failed pass leaves the frame as it was and the game goes on without the pieces.
import { gpuDevice, gpuMade, gpuFailed, gpuOk } from '../render/gpu/context.js';
import { frameOf, withZ } from '../render/gpu/frame.js';
import { buildProgram } from '../render/gpu/shader-build.js';
import { framePassFs, packOn, packBegin, packEnd } from '../render/gpu/frame-pack.js';
import { NEAR } from '../walk/raster.js';
import { STRIDE, FLAGS } from './trackside.js';
import { glError } from '../render/gpu/gl-check.js';

export const PROPS_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aN;      // the face's normal (signed bytes, normalized)
layout(location = 2) in vec4 aCol;    // color and alpha
layout(location = 3) in uvec4 aAux;   // part (0 body, 1..5 start light, 6 arm), flags (1 emissive, 2 lens)
layout(location = 4) in vec4 iA;      // x, y, z, heading (track frame)
layout(location = 5) in vec4 iB;      // lights (0 dark, 1..5 lit, 6 go), arm angle
uniform vec4 uView;     // picture width, height, focal length, near
uniform vec3 uEye, uR, uU, uF;
uniform vec3 uL;        // the star's direction in the track's frame
uniform vec4 uLight;    // ambient, the star's share
uniform vec3 uPivot;    // the arm's pivot (piece frame)
flat out vec4 vCol;
void main() {
  vec3 p = aPos;
  uint part = aAux.x, fl = aAux.y;
  if (part == 6u) { float a = iB.y, c = cos(a), s = sin(a); vec3 q = p - uPivot; p = uPivot + vec3(q.x, q.y * c - q.z * s, q.y * s + q.z * c); } // (the arm up about the pivot's X)
  float c = cos(iA.w), s = sin(iA.w);
  vec3 w = vec3(iA.x + p.x * c + p.y * s, iA.y + p.x * s - p.y * c, iA.z + p.z);
  vec3 n = vec3(aN.x * c + aN.y * s, aN.x * s - aN.y * c, aN.z);
  if (part == 6u) { float a = iB.y, ca = cos(a), sa = sin(a); n = vec3(aN.x, aN.y * ca - aN.z * sa, aN.y * sa + aN.z * ca); n = vec3(n.x * c + n.y * s, n.x * s - n.y * c, n.z); }
  vec3 col = aCol.rgb;
  float lit = max(0.0, dot(n, uL));
  vec3 shade = col * (uLight.x + (1.0 - uLight.x) * lit * uLight.y);
  if ((fl & 1u) != 0u) shade = col;                                   // a lamp: its own color
  if ((fl & 2u) != 0u) {                                              // a start gantry's lens: lit by the countdown
    float k = float(part), on = iB.x;
    shade = on >= 6.0 ? vec3(0.1, 1.0, 0.25) : (on >= k ? vec3(1.0, 0.08, 0.05) : col * 0.12);
  }
  vCol = vec4(shade, aCol.a);
  vec3 d = w - uEye;
  vec3 v = vec3(dot(d, uR), dot(d, uU), dot(d, uF));
  gl_Position = vec4(v.x * 2.0 * uView.z / uView.x, -v.y * 2.0 * uView.z / uView.y, v.z - 2.0 * uView.w, v.z);
}
`;
export const PROPS_FS = `#version 300 es
precision highp float;
precision highp sampler2D;
flat in vec4 vCol;
layout(location = 0) out vec4 oC;
layout(location = 1) out vec4 oZ;
uniform sampler2D uBaseZ;   // the picture's depth as it is before this pass (the shared frame's)
uniform float uClear;       // 1: the clear glass's draw (blended over, no depth written)
/*Z_GLSL*/
void main() {
  float iz = gl_FragCoord.w;
  if (iz <= zDecode(texelFetch(uBaseZ, ivec2(gl_FragCoord.xy), 0))) discard;
  oC = vec4(floor(clamp(vCol.rgb, 0.0, 1.0) * 255.0 + 0.5) / 255.0, uClear > 0.5 ? vCol.a : 1.0);
  oZ = zEncode(iz);
  gl_FragDepth = iz / (1.0 + iz);
}
`;


export class GpuProps {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation;
    // (Direct3D: the opaque pieces' program one output, the frame's color and depth packed, frame-pack.js; the clear glass is blended onto the frame, so it keeps the program as it is)
    this.packed = packOn();
    const made = (fs) => {
      const p = buildProgram(gl, withZ(PROPS_VS, dev.zMode), withZ(fs, dev.zMode), `the props' shader`); // (the warm-up's kicked program where it kicked one: shader-build.js)
      gl.useProgram(p);
      gl.uniform1i(gl.getUniformLocation(p, 'uBaseZ'), 4);
      return [p, Object.fromEntries(['uView', 'uEye', 'uR', 'uU', 'uF', 'uL', 'uLight', 'uPivot', 'uClear'].map((n) => [n, gl.getUniformLocation(p, n)]))];
    };
    [this.prog, this.u] = made(framePassFs(PROPS_FS, this.packed));
    [this.progClear, this.uClear] = this.packed ? made(PROPS_FS) : [this.prog, this.u];
    this.bufs = new Map(); // `${piece}:${level}` -> { vao, vbo, inst, cap, nOpaque, nClear }
    this.kit = null;
    /** What the last frame did: draws, triangles, instances, bytes of instances sent, buffers made. */
    this.last = { draws: 0, tris: 0, instances: 0, bytes: 0, made: 0 };
  }
  get frame() { return frameOf(this.dev); }
  ok() { return !this.dev.lost && this.dev.generation === this.gen && !this.gl.isContextLost(); }
  /** A piece level's buffers on the card, made the first time. */
  bufferOf(kit, id, level) {
    const key = `${id}:${level}`;
    let b = this.bufs.get(key);
    if (b) return b;
    const gl = this.gl, L = kit.pieces.get(id).levels[level], vao = gl.createVertexArray(), vbo = gl.createBuffer(), inst = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, L.buf, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, STRIDE, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, true, STRIDE, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, STRIDE, 16);
    gl.enableVertexAttribArray(3); gl.vertexAttribIPointer(3, 4, gl.UNSIGNED_BYTE, STRIDE, 20);
    gl.bindBuffer(gl.ARRAY_BUFFER, inst);
    for (const [loc, off] of [[4, 0], [5, 16]]) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 32, off); gl.vertexAttribDivisor(loc, 1); }
    gl.bindVertexArray(null);
    b = { vao, vbo, inst, cap: 0, nOpaque: L.nOpaque, nClear: L.nClear };
    this.bufs.set(key, b); this.last.made++;
    return b;
  }
  /** Let go of the buffers (a course that is over, or a kit that is not this one). */
  release() { const gl = this.gl; for (const b of this.bufs.values()) { gl.deleteVertexArray(b.vao); gl.deleteBuffer(b.vbo); gl.deleteBuffer(b.inst); } this.bufs.clear(); this.kit = null; }
  /**
   * Draw a frame's plan (trackside.js planProps) with the hand's camera and light. R: the raster { w, h, focal }. True once drawn; false where the card is lost or failed (the frame is as it was).
   */
  drawProps(R, plan, hand) {
    if (!this.ok()) return false;
    try { this.draw(R, plan, hand); gpuOk(); return true; } catch (e) { this.frame.recover(R); gpuFailed(e); console.warn('The trackside pieces would not draw:', e); return false; }
  }
  draw(R, plan, hand) {
    const gl = this.gl, F = frameOf(this.dev), u = this.u;
    if (this.kit !== hand.kit) { this.release(); this.kit = hand.kit; }
    this.last = { draws: 0, tris: plan.tris, instances: 0, bytes: 0, made: 0 };
    F.size(R.w, R.h);
    const items = plan.groups.map((g) => ({ g, b: this.bufferOf(hand.kit, g.id, g.level) }));
    for (const { g, b } of items) {
      gl.bindBuffer(gl.ARRAY_BUFFER, b.inst);
      if (g.inst.length > b.cap) { gl.bufferData(gl.ARRAY_BUFFER, g.inst, gl.STREAM_DRAW); b.cap = g.inst.length; } else gl.bufferSubData(gl.ARRAY_BUFFER, 0, g.inst);
      this.last.bytes += g.inst.byteLength; this.last.instances += g.count;
    }
    const box = [0, 0, R.w - 1, R.h - 1];
    F.begin(box, null, R);
    for (const [p, v] of this.packed ? [[this.progClear, this.uClear], [this.prog, this.u]] : [[this.prog, this.u]]) { // (the frame's uniforms on each program the pass draws with)
      gl.useProgram(p);
      gl.uniform4f(v.uView, R.w, R.h, R.focal, NEAR);
      gl.uniform3fv(v.uEye, hand.eye); gl.uniform3fv(v.uR, hand.r); gl.uniform3fv(v.uU, hand.u); gl.uniform3fv(v.uF, hand.f); gl.uniform3fv(v.uL, hand.sun);
      gl.uniform4f(v.uLight, hand.amb, hand.sunK, 0, 0);
    }
    let uu = u;
    gl.activeTexture(gl.TEXTURE0 + 4); gl.bindTexture(gl.TEXTURE_2D, F.read().z);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.GREATER); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    const piv = (id) => { const a = hand.kit.pieces.get(id).pivots.arm || [0, 0, 0]; gl.uniform3f(uu.uPivot, a[0], a[1], a[2]); };
    gl.uniform1f(uu.uClear, 0);
    if (this.packed) packBegin(F);
    for (const { g, b } of items) { if (!b.nOpaque) continue; piv(g.id); gl.bindVertexArray(b.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, b.nOpaque, g.count); this.last.draws++; }
    if (this.packed) { packEnd(F); gl.useProgram(this.progClear); uu = this.uClear; }
    // the clear glass over them: blended by its alpha, the frame's depth left as it was
    gl.uniform1f(uu.uClear, 1);
    gl.depthMask(false); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    for (const { g, b } of items) { if (!b.nClear) continue; piv(g.id); gl.bindVertexArray(b.vao); gl.drawArraysInstanced(gl.TRIANGLES, b.nOpaque, b.nClear, g.count); this.last.draws++; }
    gl.disable(gl.BLEND); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); gl.depthMask(true);
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    gl.activeTexture(gl.TEXTURE0 + 4); gl.bindTexture(gl.TEXTURE_2D, null);
    F.commit();
    if (gl.isContextLost()) throw new Error('the card was lost drawing the pieces');
    if (!F.end(R, box)) throw new Error('the card was lost drawing the pieces');
    const err = glError(this, gl, `${F.w}x${F.h}`);
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the trackside pieces`);
  }
}

let current = null, brokeGen = -1;
/** The pieces' drawer on the card as it is now, or null (no card made, lost, or its shader would not build here). Never makes a card itself. */
export function gpuProps() {
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuProps(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The trackside pieces\' shader would not build here.', e); return null; }
  }
  return current;
}
void FLAGS;
