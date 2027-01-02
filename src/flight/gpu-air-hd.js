// The HD showcase's giant air drawer (offline quality: dev/hd-showcase.js, tools/hd-showcase.mjs; docs/hd-showcase/README.md). A GpuAir (gpu-air-draw.js) whose march only
// sends the frame's numbers, tables and cloud map up, and whose pass over the picture marches a ray for every pixel (gpu-air-hd-glsl.js), in tiles (each tile a draw, the card
// finished between them, so no draw runs long enough for the browser's watchdog). Put in place of the game's drawer by the showcase page alone (gpu-air-draw.js setGpuAirForTest):
// the game never makes one, and its own drawer, shaders and frame are untouched. With `hd.on` false it is the game's drawer (the page's "today's renderer" pictures).
import { GpuAir, AU } from './gpu-air-draw.js';
import { VS } from '../render/gpu/compose-gl.js';
import { halfKm, texelKm } from './gpu-cloudmap.js';
import { UI, packTables, packProps, flashSources } from './gpu-air.js';
import { hdOverFs } from './gpu-air-hd-glsl.js';
import { framePassFs, packOn, packBegin, packEnd } from '../render/gpu/frame-pack.js';

/** The HD pass's settings (the README's table of what each costs). */
export const HD_DEFAULTS = Object.freeze({
  on: true,
  jitter: [0, 0], seed: 0, // (a sub-frame's offset in pixels, and its seed for the steps' jitter)
  stepK: 0.3, // (each step this share of the game's own)
  maxSteps: 360,
  erode: 0.6, detailKm: 1.3, octaves: 3, // (the detail noise: how much it eats the edges, its largest size in km of the air's scale, octaves)
  lightReach: 14, lightSteps: 7, shadowK: 0.08, ambShade: 0.7, // (the march toward the star: reach in km of the scale, steps, the optical depth's scale, the glow left in deep shade)
  gFwd: 0.62, gBack: -0.25, powder: 0.35,
  pixelFoot: true, // (every noise scale as fine as a pixel's footprint; false: the game's ray grid's)
  tile: 96, finish: true,
});

/** The phase's scale: a point lit from the side, unshadowed, as bright as the game's (its own phase there, 0.78, times the light its shadow test gives unshadowed, 1.24), and a little more (1.15: the
 * game's slope term brightens the sunward faces up to 1.38, which the light march gives only where the face is unshadowed). */
export function hdPhaseScale(o = HD_DEFAULTS) {
  const hg = (c, g) => (1 - g * g) / Math.pow(1 + g * g - 2 * g * c, 1.5), ph = (c, k) => hg(c, o.gFwd * k) * 0.78 + hg(c, o.gBack * k) * 0.22;
  let ms = 0, a = 1, g = 1;
  for (let i = 0; i < 4; i++) { ms += a * ph(0, g); a *= 0.55; g *= 0.6; }
  return (0.78 * 1.24 * 1.15) / ms;
}

export class GpuAirHD extends GpuAir {
  constructor(dev, opts = {}) {
    super(dev);
    this.hd = { ...HD_DEFAULTS, ...opts };
    this.hdPacked = packOn(); // (Direct3D: one output, the frame's color and depth packed: frame-pack.js)
    this.hdP = this.prog_(VS, framePassFs(hdOverFs(), this.hdPacked), 'air HD', { uNT: AU.nt, uTab: AU.tab, uColD: AU.colD, uProps: AU.props, uMap: AU.map, uBase: AU.base, uBaseZ: AU.baseZ });
    this.hdStats = null;
  }
  /** The frame's air: the game's march when HD is off; else only what the HD pass reads (the tables, the slow settings, the cloud map, the flashes). */
  march(A, Fm, view, fade = 0) {
    if (!this.hd.on) return super.march(A, Fm, view, fade);
    const gl = this.gl, TP = packTables(A.S.tab), PP = packProps(A);
    this.table('tab', AU.tab, gl.RGBA32F, TP.n, 3, gl.RGBA, TP.tab);
    this.table('colD', AU.colD, gl.R32F, TP.dn, 21, gl.RED, TP.colD);
    this.table('props', AU.props, gl.RGBA32F, PP.w, PP.h, gl.RGBA, PP.data);
    const M = Fm.fx2 && Fm.flow ? this.cloudMap() : null;
    if (M) M.update(Fm.OB, Fm.flow, Fm.R, Fm.W, Fm.key);
    const FL = Fm.fx2 ? flashSources(Fm, Fm.bolts ? Fm.bolts() : null, view, A.eye ? A.eye.storm : 0, this.flashes) : { data: this.flashes.fill(0), n: 0 };
    this.hdMap = M ? { M, U: M.uniforms(halfKm(Fm.R), [0, 1, 2].map((l) => texelKm(Fm.R, l))) } : null;
    this.hdFl = { data: Float32Array.from(FL.data), n: FL.n };
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.last = { nbx: A.nbx, nby: A.nby, layers: 0, rays: view.w * view.h, gx: A.grid.gx, gy: A.grid.gy, hd: true };
    this.view = { A, Fm: { ...Fm, scaleOff: true }, view, fade }; // (the HD showcase keeps its own look: the air at its true scale (docs/giant-scale/) is the game's pass, its aerial perspective laid by the rays' records the HD pass has none of)
    return true;
  }
  /** The HD pass over the frame: every pixel's own ray, tile by tile. */
  over(F) {
    if (!this.hd.on) return super.over(F);
    const gl = this.gl, P = this.hdP, o = this.hd, { A, Fm, view, fade } = this.view, was = F.deferred, t0 = performance.now();
    F.deferred = true;
    F.begin([0, 0, F.w - 1, F.h - 1], { c: AU.base, z: AU.baseZ }, null, true);
    F.deferred = was;
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.useProgram(P.p);
    this.bindFrame(P, A, Fm, view, fade);
    // (every noise scale as fine as a pixel, not the ray grid's block: the footprint a km off is a pixel's)
    if (o.pixelFoot) this.block[UI.FT * 4] = 1 / view.focal;
    gl.uniform4fv(this.loc(P, 'uU'), this.block);
    gl.uniform4f(this.loc(P, 'uHD'), o.jitter[0], o.jitter[1], o.seed, o.stepK);
    gl.uniform4f(this.loc(P, 'uHD2'), o.erode, o.detailKm, o.lightReach, o.shadowK);
    gl.uniform4f(this.loc(P, 'uHD3'), o.gFwd, o.gBack, hdPhaseScale(o), o.powder);
    gl.uniform4f(this.loc(P, 'uHD4'), o.maxSteps, o.lightSteps, o.ambShade, o.octaves);
    gl.uniform4fv(this.loc(P, 'uFl'), this.hdFl.data);
    gl.uniform1i(this.loc(P, 'uFlN'), this.hdFl.n);
    const MP = this.hdMap;
    gl.uniform1f(this.loc(P, 'uMapOn'), MP ? 1 : 0);
    if (MP) { gl.uniform4fv(this.loc(P, 'uMA'), MP.U.A); gl.uniform4fv(this.loc(P, 'uME'), MP.U.E); gl.uniform4fv(this.loc(P, 'uMN'), MP.U.N); }
    gl.activeTexture(gl.TEXTURE0 + AU.map); gl.bindTexture(gl.TEXTURE_2D_ARRAY, MP ? MP.M.array : null);
    gl.activeTexture(gl.TEXTURE0 + AU.nt); gl.bindTexture(gl.TEXTURE_3D, this.nt);
    for (const [k, u] of [['tab', AU.tab], ['colD', AU.colD], ['props', AU.props]]) { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, this[k].t); }
    gl.bindVertexArray(this.vao);
    gl.enable(gl.SCISSOR_TEST);
    if (this.hdPacked) packBegin(F); // (the whole frame's box: the tiles' scissors are inside it)
    const ts = o.tile;
    let tiles = 0;
    for (let y = 0; y < F.h; y += ts) {
      for (let x = 0; x < F.w; x += ts) {
        gl.scissor(x, y, Math.min(ts, F.w - x), Math.min(ts, F.h - y));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        tiles++;
        if (o.finish) gl.finish();
      }
    }
    if (this.hdPacked) packEnd(F);
    gl.activeTexture(gl.TEXTURE0 + AU.map); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    F.commit();
    this.hdStats = { tiles, ms: +(performance.now() - t0).toFixed(1), w: F.w, h: F.h };
    return true;
  }
  /** The wisps are the 320 picture's near detail: in HD the cloud's own is drawn. */
  wisps(F, W, view, tint) { return this.hd.on ? false : super.wisps(F, W, view, tint); }
}
