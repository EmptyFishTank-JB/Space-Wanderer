// The float frame's color (frame.js colorMode): whether the card can hold the shared frame's color as RGBA16F, and the one program that copies the processor's bytes into
// such a slot (WebGL2 has no byte upload into a float texture). The probe asks the card once a context (gl.getError included: one time, not a frame's). Importable in
// Node: nothing runs on load.

/** The texture unit the upload goes through (frame.js UPLOAD_UNIT). */
const UNIT = 31;
const COPY_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;
const COPY_FS = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uSrc;
layout(location = 0) out vec4 oColor;
void main() { oColor = texelFetch(uSrc, ivec2(gl_FragCoord.xy), 0); }`;
const copiers = new WeakMap();
/** The program and vertex array that copy the staging bytes into a float slot, built once a context (again after a loss: `gen`). Null where it won't build. */
export function copierOf(gl, gen = 0) {
  let c = copiers.get(gl);
  if (c && c.gen === gen) return c;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, COPY_VS));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, COPY_FS));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
  c = { gen, p, loc: gl.getUniformLocation(p, 'uSrc'), vao: gl.createVertexArray() };
  copiers.set(gl, c);
  return c;
}
/**
 * The card tried with the frame's own configuration: an RGBA16F color beside an R32F depth and a 32F depth buffer is complete, a value above 1 survives a clear and a
 * blended add, and the float pixels read back as they were written. True where the frame can be 'hdr'.
 */
export function probeHdr(gl) {
  const made = { tex: [], fb: null, rb: null };
  try {
    gl.activeTexture(gl.TEXTURE0 + UNIT);
    const tex = (fmt) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, 4, 4); made.tex.push(t); return t; };
    const c = tex(gl.RGBA16F), z = tex(gl.R32F);
    gl.bindTexture(gl.TEXTURE_2D, null);
    const rb = made.rb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT32F, 4, 4);
    const fb = made.fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, c, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, z, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return false;
    gl.disable(gl.SCISSOR_TEST);
    gl.clearBufferfv(gl.COLOR, 0, [2.5, 0.5, 0, 1]);
    const k = copierOf(gl);
    if (!k) return false;
    // (a blended add onto the cleared value: the source is the staging texture's copy of 1.0 white)
    const white = tex(gl.RGBA8);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 4, 4, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(64).fill(255));
    gl.useProgram(k.p); gl.uniform1i(k.loc, UNIT); gl.bindVertexArray(k.vao);
    gl.viewport(0, 0, 4, 4);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, null);
    void white;
    const px = new Float32Array(4);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(1, 1, 1, 1, gl.RGBA, gl.FLOAT, px);
    return gl.getError() === gl.NO_ERROR && Math.abs(px[0] - 3.5) < 0.01 && Math.abs(px[1] - 1.5) < 0.01;
  } catch { return false; } finally {
    try {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindVertexArray(null); gl.useProgram(null);
      for (const t of made.tex) gl.deleteTexture(t);
      if (made.fb) gl.deleteFramebuffer(made.fb);
      if (made.rb) gl.deleteRenderbuffer(made.rb);
    } catch { /* a card gone */ }
  }
}
/** 'hdr' where the frame's color can be RGBA16F (zMode 'float' and probeHdr passes), else 'ldr'. ?gpucolor=ldr asks for 'ldr' (comparisons, tests). */
export function colorModeFor(gl, zMode, search = '') {
  let ask = null;
  try { ask = new URLSearchParams(search || '').get('gpucolor'); } catch { /* no address */ }
  if (ask === 'ldr' || zMode !== 'float') return 'ldr';
  return probeHdr(gl) ? 'hdr' : 'ldr';
}
/** A float frame's pixels (RGBA) rounded to bytes, clipped at white: what a byte frame would hold. */
export function bytesFromFloat(src, dst, from, to) {
  for (let k = from; k < to; k++) { const v = src[k]; dst[k] = v >= 1 ? 255 : v > 0 ? (v * 255 + 0.5) | 0 : 0; }
}

