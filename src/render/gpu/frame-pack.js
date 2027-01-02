// One color output a program on Direct3D 11 (docs/engine/d3d-outputs.md). ANGLE's D3D11 backend compiles a program's pixel shader at link time for its lowest-numbered output alone
// (ProgramExecutableD3D GetDefaultOutputLayoutFromShader); a draw into more than one enabled color target has another pixel shader generated and compiled with FXC inside the draw call, on the
// browser's GPU thread, alone, every page's drawing stopped meanwhile (Context11::triggerDrawCallProgramRecompilation). Every frame pass writes the frame's color and its depth (oColor, oDepth: two
// targets), so on Direct3D each paid for its pixel shader twice, the second time where nothing else could run: about 30 s of the owner's 48 s loading screen, and a hitch of up to seconds the
// first time a pass not drawn during the loading screen drew in play (the sea's mesh, the clouds' march).
//
// THE PACKED PASS. A frame pass's program is built with packFrameOut: its two outputs become plain variables and one output is written instead, an RGBA32UI texel holding both exactly:
//   x, y  the color as four half floats (what an RGBA16F slot holds)     z  the depth's float32 bits (zDecode: bit for bit the raster's 1/z, either depth mode)
//   w     the color as four bytes (what an RGBA8 slot holds)
// The pass draws into the frame's pack target (packBegin: the RGBA32UI texture beside the frame's own hardware depth buffer, so the pass's depth test and its early rejection are as they were),
// then packEnd unpacks the texels it wrote into the slot it draws into (two small programs, the color's and the depth's, one output each: no second pixel shader either), and the pass goes on
// there (the blended draws after, which stay on the slot). A texel the pass did not write keeps the clear's marker (z all ones, a NaN no depth is) and the slot keeps what begin copied there.
// The color is rounded once, as the slot itself would round it (a half float to the nearest even, a byte to the nearest): the picture is the same.
//
// On by the loop rule (frame.js setLoopRule: 'd3d' for a Direct3D renderer, or one whose name is not known), set as the card's context is made (setPackRule, context.js); ?outpack=1 / ?outpack=0
// force it either way (SwiftShader's comparisons). Off where no context set it (a test's stand-in).
// Everywhere else (the OpenGL backend, the Electron build's default) the passes draw both targets as before. Importable in Node: nothing runs on load.
import { buildProgram, kickAll } from './shader-build.js';
import { withZ, loopRuleNow, UPLOAD_UNIT } from './frame.js';
import { shadowState } from './state-cache.js';

/** The packed program's one output. */
export const PACK_OUT = 'oFramePack';
/** The clear's marker in the pack target's z channel: no depth's bits (all ones: a NaN). */
export const PACK_EMPTY = 0xffffffff;

let rule = null; // (set as a context is made, context.js: its loop rule is Direct3D's; null before any: off, so a test's stand-in context draws the passes as they were)
/** The packing's rule as the card's context is made (context.js, after setLoopRule: on where the loop rule in force is 'd3d'); null forgets it (the tests). */
export function setPackRule(on = loopRuleNow() === 'd3d') { rule = on === null ? null : !!on; }
/** Whether frame passes build packed programs now (the rule set with the context, ?outpack= over it). */
export function packOn() {
  const q = typeof location !== 'undefined' && /[?&]outpack=([01])\b/.exec(location.search || '');
  if (q) return q[1] === '1';
  return rule === true;
}

const OUT_RE = (loc) => new RegExp(`layout\\s*\\(\\s*location\\s*=\\s*${loc}\\s*\\)\\s*out\\s+(?:highp\\s+|mediump\\s+|lowp\\s+)?vec4\\s+(\\w+)\\s*;`);
/**
 * A frame pass's fragment shader (its source before withZ / withZLean: the depth snippet's placeholder still in it) with its two outputs (location 0 the color, location 1 the depth, zEncode's)
 * made variables and one RGBA32UI output written from them at the end of main (the original main runs first, as it was; a discard still discards). Throws where the shader is not of that shape.
 */
/** Two half floats as the float slot rounds them: packHalf2x16, and past the half float's top (65520 and up, where packHalf2x16 is not defined: SwiftShader gives a NaN) the infinity the slot stores. */
export const HALF_GLSL = `uint frameHalf(float v) { return abs(v) >= 65520.0 ? (v < 0.0 ? 64512u : 31744u) : (packHalf2x16(vec2(v, 0.0)) & 65535u); }
uint frameHalf2(vec2 v) { return frameHalf(v.x) | (frameHalf(v.y) << 16); }
`;
export function packFrameOut(fs) {
  // (both set first, as the card sets outputs a shader leaves unwritten: 0; the depth's bits exact, a NaN never the marker)
  return packTwoFs(fs, `uint zb = floatBitsToUint(zDecode($Z));
  if (zb == ${PACK_EMPTY >>> 0}u) zb = 2147483647u;
  uvec4 cb = uvec4(clamp($C, 0.0, 1.0) * 255.0 + 0.5); // (a byte slot's rounding: to the nearest; GLSL ES 3.00 has no packUnorm4x8)
  ${PACK_OUT} = uvec4(frameHalf2($C.rg), frameHalf2($C.ba), zb, cb.x | (cb.y << 8) | (cb.z << 16) | (cb.w << 24));`, HALF_GLSL);
}
/**
 * The general form: a two-output shader (location 0 and 1, vec4 each) with both made variables (set to 0 first) and one RGBA32UI output, PACK_OUT, written at the end of main by `body`, GLSL in which
 * $C and $Z stand for the two (the near sea's cloud march and fogs' pass pack their own way: gpu-sea-draw.js).
 */
export function packTwoFs(fs, body, lib = '') {
  const a = OUT_RE(0).exec(fs), b = OUT_RE(1).exec(fs);
  if (!a || !b) throw new Error('packFrameOut: the shader has no color and depth outputs at locations 0 and 1');
  if ((fs.match(/layout\s*\(\s*location\s*=\s*\d+\s*\)\s*out\b/g) || []).length !== 2) throw new Error('packFrameOut: the shader has outputs other than the color and the depth');
  const mains = fs.match(/\bvoid\s+main\s*\(\s*\)/g) || [];
  if (mains.length !== 1) throw new Error('packFrameOut: no single main()');
  const [c, z] = [a[1], b[1]];
  let out = fs.replace(a[0], `vec4 ${c};`).replace(b[0], `vec4 ${z};\nlayout(location = 0) out highp uvec4 ${PACK_OUT};`);
  out = out.replace(/\bvoid\s+main\s*\(\s*\)/, 'void framePassMain()');
  return `${out}
${lib}void main() {
  ${c} = vec4(0.0); ${z} = vec4(0.0);
  framePassMain();
  ${body.split('$C').join(c).split('$Z').join(z)}
}
`;
}
/** packFrameOut where packing is on, the shader as it is elsewhere. */
export const framePassFs = (fs, on = packOn()) => (on ? packFrameOut(fs) : fs);

const UNPACK_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;
/** The unpack: the pack target's texel at the pixel into the slot's color and depth, where the pass wrote it. */
export const UNPACK_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
/*Z_GLSL*/
uniform usampler2D uPack;
// (a half float's infinity and NaN by hand, as IEEE floats: unpackHalf2x16 is not defined there. SwiftShader's slot stores some of these infinities as NaNs where the pass's own did not: colors past
// the half float's top, 65520 and up, which no frame color reaches; tools/d3d-pack-exact.mjs on the card)
float frameUnhalf(uint h) { return (h & 31744u) == 31744u ? uintBitsToFloat(((h & 32768u) << 16) | 2139095040u | ((h & 1023u) << 13)) : unpackHalf2x16(h).x; }
vec2 frameUnhalf2(uint u) { return vec2(frameUnhalf(u & 65535u), frameUnhalf(u >> 16)); }
uniform int uHdr;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
void main() {
  uvec4 t = texelFetch(uPack, ivec2(gl_FragCoord.xy), 0);
  if (t.z == ${PACK_EMPTY >>> 0}u) discard;
  oColor = uHdr != 0 ? vec4(frameUnhalf2(t.x), frameUnhalf2(t.y)) : vec4(uvec4(t.w, t.w >> 8, t.w >> 16, t.w >> 24) & 255u) / 255.0;
  oDepth = zEncode(uintBitsToFloat(t.z));
}`;
const unpackers = new WeakMap(); // gl -> { [mode]: { gen, c: { p, uHdr }, z: { p }, vao } }
/** The unpack's two programs' sources for a depth mode, [vs, fs] each (the color alone, the depth alone: each one output, so neither builds a second pixel shader at its draw). */
export const unpackSources = (mode) => [[UNPACK_VS, withZ(keepOnly(UNPACK_FS, 0), mode)], [UNPACK_VS, withZ(keepOnly(UNPACK_FS, 1), mode)]];
/** The unpack programs kicked into the context's pool (context.js, as the device is made: built beside everything else, taken at the first packed pass with nothing waited for). */
export function kickUnpacker(gl, mode) { try { return kickAll(gl, unpackSources(mode)); } catch { return null; } }
function unpackerOf(gl, mode, gen) {
  let m = unpackers.get(gl);
  if (!m) { m = {}; unpackers.set(gl, m); }
  const k = m[mode];
  if (k && k.gen === gen) return k;
  const [c, z] = unpackSources(mode).map(([vs, fs], i) => {
    const p = buildProgram(gl, vs, fs, `the frame's unpack (${i ? 'depth' : 'color'})`);
    gl.useProgram(p); gl.uniform1i(gl.getUniformLocation(p, 'uPack'), UPLOAD_UNIT);
    return { p, uHdr: gl.getUniformLocation(p, 'uHdr') };
  });
  m[mode] = { gen, c, z, vao: gl.createVertexArray() };
  return m[mode];
}
/** The frame's pack target for its size (again when the frame was made again: its hardware depth buffer is the one attached). */
function packTarget(F) {
  const gl = F.gl, P = F.pack;
  if (P && P.w === F.w && P.h === F.h && P.depth === F.depth) return P;
  if (P) releasePack(F);
  gl.activeTexture(gl.TEXTURE0 + UPLOAD_UNIT);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32UI, F.w, F.h);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.bindTexture(gl.TEXTURE_2D, null);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, F.depth);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('the frame\'s pack target is incomplete');
  F.pack = { w: F.w, h: F.h, depth: F.depth, tex, fb };
  return F.pack;
}
/** The pack target let go (GpuFrame.release). */
export function releasePack(F) {
  const P = F.pack;
  if (!P) return;
  try { F.gl.deleteTexture(P.tex); F.gl.deleteFramebuffer(P.fb); } catch { /* lost */ }
  F.pack = null;
}
const EMPTY = new Uint32Array([0, 0, PACK_EMPTY, 0]);
// (the color mask and the scissor box from the state cache's shadow: asked of the context, each is a wait for the GPU process, and three or four a packed pass were the packing's whole frame cost on
// the owner's card, 3 to 5 ms: tools/d3d-pack-cost.mjs. Asked of the context only where the shadow does not know, the first pass after a reset)
const maskNow = (gl) => shadowState(gl, 'colorMask') || gl.getParameter(gl.COLOR_WRITEMASK);
const boxNow = (gl) => shadowState(gl, 'scissor') || gl.getParameter(gl.SCISSOR_BOX);
/**
 * After F.begin: the pass's packed draws go into the pack target (cleared to the marker over the pass's box: begin's scissor), with the frame's hardware depth buffer as begin left it. The pass's own
 * state (its depth test, culling) is not touched. Blending does not apply to the integer target: a packed draw is an opaque one.
 */
export function packBegin(F) {
  const gl = F.gl, P = packTarget(F);
  gl.bindFramebuffer(gl.FRAMEBUFFER, P.fb);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
  const mask = maskNow(gl);
  gl.colorMask(true, true, true, true);
  gl.clearBufferuiv(gl.COLOR, 0, EMPTY);
  gl.colorMask(mask[0], mask[1], mask[2], mask[3]);
  // (the part cleared, so the unpack covers the same: a pass may change its scissor between, the flora's bake does)
  F.packCut = gl.isEnabled(gl.SCISSOR_TEST) ? boxNow(gl) : null;
  F.packing = true;
}
/** The texels the packed draws wrote, into the slot the pass draws into (its framebuffer bound again, both targets on, as begin left it); everything the unpack touches is put back. */
export function packEnd(F) {
  const gl = F.gl, P = F.pack;
  F.packing = false;
  const u = unpackerOf(gl, F.mode, F.gen || 0);
  const was = {
    program: gl.getParameter(gl.CURRENT_PROGRAM), vao: gl.getParameter(gl.VERTEX_ARRAY_BINDING), unit: gl.getParameter(gl.ACTIVE_TEXTURE),
    depth: gl.isEnabled(gl.DEPTH_TEST), blend: gl.isEnabled(gl.BLEND), cull: gl.isEnabled(gl.CULL_FACE), mask: maskNow(gl),
    cut: gl.isEnabled(gl.SCISSOR_TEST), box: boxNow(gl),
  };
  const C = F.packCut;
  if (C) { gl.enable(gl.SCISSOR_TEST); gl.scissor(C[0], C[1], C[2], C[3]); } else gl.disable(gl.SCISSOR_TEST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, F.write().fb);
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.colorMask(true, true, true, true);
  gl.bindVertexArray(u.vao);
  gl.activeTexture(gl.TEXTURE0 + UPLOAD_UNIT); gl.bindTexture(gl.TEXTURE_2D, P.tex);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]); gl.useProgram(u.c.p); gl.uniform1i(u.c.uHdr, F.colorMode === 'hdr' ? 1 : 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1]); gl.useProgram(u.z.p); gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.useProgram(was.program || null); gl.bindVertexArray(was.vao || null); gl.activeTexture(was.unit || gl.TEXTURE0);
  if (was.depth) gl.enable(gl.DEPTH_TEST);
  if (was.blend) gl.enable(gl.BLEND);
  if (was.cull) gl.enable(gl.CULL_FACE);
  gl.colorMask(was.mask[0], was.mask[1], was.mask[2], was.mask[3]);
  if (was.cut) gl.enable(gl.SCISSOR_TEST); else gl.disable(gl.SCISSOR_TEST);
  gl.scissor(was.box[0], was.box[1], was.box[2], was.box[3]);
}
/** The framebuffer a pass's opaque draws go to: the pack target between packBegin and packEnd, else the slot's. */
export const drawFb = (F) => (F.packing && F.pack ? F.pack.fb : F.write().fb);

// ---- ONE OUTPUT OF TWO. ANGLE's link-time layout is the lowest output's attachment alone: for a program whose one output is at location 1 that is [ATTACHMENT1], so a draw with drawBuffers
// [NONE, ATTACHMENT1] builds nothing more (measured: tools/fxc-wine/draw-time.c). keepOnly makes a two-output shader one of its outputs: the other a variable, never written, so the compiler drops
// what only it needed, as the draw-time pixel shader did. The depth-alone draws (the sheet's, the clouds' and the storm's second draw, where the cloud is past half opaque) take zOnlyFs's program in
// place of the two-output one, drawn the same way ([NONE, ATTACHMENT1], the same framebuffer, the same depth test): the same depth, exact. The near sea's nodes are drawn by the two halves.
/** A shader with every output but the one at `loc` made a plain variable. Throws where there is no output at `loc`. */
export function keepOnly(fs, loc) {
  let out = fs, kept = false;
  for (const m of fs.matchAll(/layout\s*\(\s*location\s*=\s*(\d+)\s*\)\s*out\s+(?:highp\s+|mediump\s+|lowp\s+)?(\w+)\s+(\w+)\s*;/g)) {
    if (Number(m[1]) === loc) { kept = true; continue; }
    out = out.replace(m[0], `${m[2]} ${m[3]};`);
  }
  if (!kept) throw new Error(`keepOnly: the shader has no output at location ${loc}`);
  return out;
}
/** The color output alone (location 0). */
export const colorOnlyFs = (fs) => keepOnly(fs, 0);
/** The depth output alone (location 1): drawn with [NONE, ATTACHMENT1], its link's own layout. */
export const zOnlyFs = (fs) => keepOnly(fs, 1);
/** The depth-alone draw's buffers: the second target only. */
export function zBegin(F) { F.gl.drawBuffers([F.gl.NONE, F.gl.COLOR_ATTACHMENT1]); }
/** Both targets on again. */
export function zEnd(F) { F.gl.drawBuffers([F.gl.COLOR_ATTACHMENT0, F.gl.COLOR_ATTACHMENT1]); }
