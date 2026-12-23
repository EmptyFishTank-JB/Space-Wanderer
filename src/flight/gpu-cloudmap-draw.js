// The cloud map drawn (gas giants stage 4): the WebGL2 side of gpu-cloudmap.js. A half-float array texture of MAP_LEVELS squares the march samples; each square is drawn into
// a scratch texture (a strip of rows a frame, or whole the first time and after a jump) from a snapshot of the field's frame, then copied into its layer, so the march only
// ever reads a whole square. All on the card: nothing is read back.
import { build } from '../render/gpu/compose-gl.js';
import { UPLOAD_UNIT } from '../render/gpu/frame.js';
import { MAP_VS, MAP_FS } from './gpu-cloudmap-glsl.js';
import { GIANT_FLOATS, GIANT_VEC4, packField, packPaint } from './gpu-giant.js';
import { NL, NI } from './giantflow.js';
import { TEX_W, TEX_H } from '../render/celestial.js';
import { MAP_SIZE, MAP_LEVELS, MAP_STRIPS, packMapBlock, packLevel, mapBasis, staleness } from './gpu-cloudmap.js';

/** The units: the march's map, then the map program's own tables (their samplers' and block's binding points, apart from the air's). */
export const MU = { map: 30, tab: 1, pal: 2, paint: 3, block: 5 };

export class CloudMap {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    const p = (this.p = build(gl, MAP_VS, MAP_FS, dev.zMode, 'the giant cloud map'));
    gl.useProgram(p);
    for (const [n, u] of [['uTab', MU.tab], ['uPal', MU.pal], ['uPaint', MU.paint]]) { const l = gl.getUniformLocation(p, n); if (l) gl.uniform1i(l, u); }
    const bi = gl.getUniformBlockIndex(p, 'Giant');
    if (bi !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, bi, MU.block);
    this.uM = gl.getUniformLocation(p, 'uM');
    this.vao = gl.createVertexArray();
    this.ubo = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, GIANT_VEC4 * 16, gl.DYNAMIC_DRAW);
    const tex = (target, fmt, w, h, depth, filter) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + UPLOAD_UNIT);
      gl.bindTexture(target, t);
      if (depth) gl.texStorage3D(target, 1, fmt, w, h, depth); else gl.texStorage2D(target, 1, fmt, w, h);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(target, k, v);
      gl.bindTexture(target, null);
      return t;
    };
    this.array = tex(gl.TEXTURE_2D_ARRAY, gl.RGBA16F, MAP_SIZE, MAP_SIZE, MAP_LEVELS, gl.LINEAR);
    this.scratch = tex(gl.TEXTURE_2D, gl.RGBA16F, MAP_SIZE, MAP_SIZE, 0, gl.NEAREST);
    this.tab = tex(gl.TEXTURE_2D, gl.RGBA32F, NL, 1, 0, gl.NEAREST);
    this.pal = tex(gl.TEXTURE_2D, gl.RGBA32F, NI, 3, 0, gl.NEAREST);
    this.paint = tex(gl.TEXTURE_2D, gl.RGBA8, TEX_W, TEX_H, 0, gl.NEAREST);
    this.fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.scratch, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) throw new Error('the cloud map\'s target is incomplete');
    this.block = new Float32Array(GIANT_FLOATS);
    this.built = [null, null, null]; // { anchor, basis, wt, key } as the march reads them
    this.job = null; // a square being drawn
    this.field = null; this.strips = 0;
    this.uni = { A: new Float32Array(12), E: new Float32Array(12), N: new Float32Array(12) };
  }
  /** The field's own tables up (once a field). */
  upload(flow) {
    if (this.field === flow.GF) return;
    const gl = this.gl, F = packField(flow.GF), paint = packPaint(flow.tex);
    gl.activeTexture(gl.TEXTURE0 + UPLOAD_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, this.tab); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NL, 1, gl.RGBA, gl.FLOAT, F.tab);
    gl.bindTexture(gl.TEXTURE_2D, this.pal); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NI, 3, gl.RGBA, gl.FLOAT, F.pal);
    gl.bindTexture(gl.TEXTURE_2D, this.paint); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TEX_W, TEX_H, gl.RGBA, gl.UNSIGNED_BYTE, paint);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.field = flow.GF;
  }
  start(l, eye, flow, R, W, wt, key) {
    const basis = mapBasis(eye);
    packMapBlock(flow, R, this.block);
    this.job = { l, strip: 0, basis, wt, key, R, level: packLevel(basis, R, l, W), block: Float32Array.from(this.block) };
  }
  /** Draw strips [from, to) of the square under way; when it is whole, copy it into its layer. */
  draw(to) {
    const gl = this.gl, J = this.job, h = MAP_SIZE / MAP_STRIPS;
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, J.block);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, MU.block, this.ubo);
    gl.useProgram(this.p);
    gl.uniform4fv(this.uM, J.level);
    for (const [u, t] of [[MU.tab, this.tab], [MU.pal, this.pal], [MU.paint, this.paint]]) { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, t); }
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.viewport(0, 0, MAP_SIZE, MAP_SIZE);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, J.strip * h, MAP_SIZE, (to - J.strip) * h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    this.strips += to - J.strip;
    J.strip = to;
    if (J.strip >= MAP_STRIPS) {
      gl.activeTexture(gl.TEXTURE0 + UPLOAD_UNIT);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.array);
      gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, J.l, 0, 0, MAP_SIZE, MAP_SIZE);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
      this.built[J.l] = { anchor: J.basis.a, basis: J.basis, wt: J.wt, key: J.key, R: J.R };
      this.job = null;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  /**
   * Keep the squares up to date for this frame: eye (body-fixed km), flow { GF, FR, tex }, R, W (the weather), key (the giant). Squares never drawn, or left far behind, are
   * drawn whole now; else at most one strip of the stalest.
   */
  update(eye, flow, R, W, key) {
    this.upload(flow);
    const u = mapBasis(eye).a, wt = flow.FR.wt;
    const s = [0, 1, 2].map((l) => staleness(this.built[l], u, wt, key, R, l));
    if (this.job && this.job.key !== key) this.job = null;
    let drew = false;
    for (let l = 0; l < MAP_LEVELS; l++) {
      if (s[l] > 4) { this.job = null; this.start(l, eye, flow, R, W, wt, key); this.draw(MAP_STRIPS); drew = true; s[l] = 0; }
    }
    if (drew) return;
    if (!this.job) {
      let best = -1, k = 1;
      for (let l = 0; l < MAP_LEVELS; l++) if (s[l] > k) { k = s[l]; best = l; }
      if (best >= 0) this.start(best, eye, flow, R, W, wt, key);
    }
    if (this.job) this.draw(this.job.strip + 1);
  }
  /** The squares' places for the march: { A, E, N (3 vec4s each: [anchor, half], [east, R], [north, km a texel]) }. */
  uniforms(halves, texels) {
    const { A, E, N } = this.uni;
    for (let l = 0; l < MAP_LEVELS; l++) {
      const B = this.built[l];
      A.set([...B.basis.a, halves[l]], l * 4); E.set([...B.basis.e, B.R], l * 4); N.set([...B.basis.n, texels[l]], l * 4);
    }
    return this.uni;
  }
}
