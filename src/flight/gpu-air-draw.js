// A gas giant's air on the graphics card, drawn (GPU stage 5d): the WebGL2 side of gpu-air.js's plan, the shaders gpu-air-glsl.js's.
//   march(A, Fm, view, fade)  the frame's numbers, the tables and the slow settings up (small tables, not the picture), then one draw a step layer over the grid of rays,
//                             each layer's steps drawn straight into the records' array textures on the card (two sets, the even layers' and the odd ones', so a layer is
//                             drawn into one while the layer before is read from the other: no copies, nothing read back)
//   over(F)                   one pass over the shared frame (frame.js): the air laid over what is drawn, by the frame's own depth
//   bolts(F, segs, scale)     the lightning's segments as quads over the frame, blended, each dimmed by the cloud between it and you
// Made on the card context.js keeps, apart from the other passes' programs: a card whose compiler won't build them, or whose limits are too small (draw buffers, array layers), only loses the air
// (the processor marches it, as before). Importable in Node: nothing runs on load.
import { gpuDevice, gpuMade, onWarm, gpuFailed, gpuOk, gpuFeatureOn } from '../render/gpu/context.js';
import { UPLOAD_UNIT } from '../render/gpu/frame.js';
import { build, VS } from '../render/gpu/compose-gl.js';
import { framePassFs, packOn, packBegin, packEnd } from '../render/gpu/frame-pack.js';
import { CloudMap, MU } from './gpu-cloudmap-draw.js';
import { halfKm, texelKm } from './gpu-cloudmap.js';
import { MARCH_FS, marchFs, RAYSET_FS, APRAY_FS, OVER_FS, BOLT_VS, BOLT_FS, WISP_VS, WISP_FS, FOGMAP_FS } from './gpu-air-glsl.js';
import { FRAME_FLOATS, NLAYER, REC_SETS, layersFor, NOISE_SIDE, NOISE_W, NOISE_H, MAX_FLASH, packFrame, packProps, packTables, packTablesRing, noiseBytes, flashSources, MAX_WISPS, FOG, FOG_LR, fogRays } from './gpu-air.js';

/**
 * The units the air's shaders read from: the frame's color and depth (as the post passes have them), then its own tables, the rays' state and their records. Each of the march's textures
 * has its own unit for the whole march (bound once, nothing rebound a layer): the two states (stA..C the even one, endA..C the odd one, which the last layer draws: the rays' end) and
 * the two sets of records (recA..C the even layers', recA1..C1 the odd ones'). The march is two programs of one source, the even layers' (reading the even state and the odd records,
 * drawing the odd state and an even layer) and the odd layers' (the other way round), so a layer is a program, a framebuffer, its number and a draw, and no texture is ever read
 * where it is drawn. raySet: each ray's settings, worked out once a frame before the march (RAYSET_FS). nt2: AIR_NT8's table (the stage 5 noise, for before and after).
 */
export const AU = { base: 0, baseZ: 1, recA1: 2, recB1: 3, recC1: 4, nt2: 5, raySet: 6, apA: 12, apB: 13, apC: 14, nt: 16, tab: 17, colD: 18, props: 19, stA: 20, stB: 21, stC: 22, recA: 23, recB: 24, recC: 25, endA: 26, endB: 27, endC: 28, seg: 29, map: MU.map };
export const MAX_SEG = 4096;
/**
 * A pass's stretches sent up to its two-row texture (row 0 each one's first four floats, row 1 its second four): only the n used, each row one call from a buffer kept between frames
 * (scratch, at least cap * 8 floats; grown if not), since the shaders read texels 0..n-1 alone. Was the whole cap's two rows from a buffer made new each frame (128 KB for the bolts).
 * data: 8 floats a stretch. Returns the buffer to keep.
 */
export function sendRows(gl, tex, unit, data, n, scratch) {
  const need = Math.max(1, n) * 8, S = scratch && scratch.length >= need ? scratch : new Float32Array(need);
  for (let i = 0; i < n; i++) { const o = i * 8, a = i * 4, b = (n + i) * 4; S[a] = data[o]; S[a + 1] = data[o + 1]; S[a + 2] = data[o + 2]; S[a + 3] = data[o + 3]; S[b] = data[o + 4]; S[b + 1] = data[o + 5]; S[b + 2] = data[o + 6]; S[b + 3] = data[o + 7]; }
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  if (n > 0) { gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, n, 1, gl.RGBA, gl.FLOAT, S, 0); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 1, n, 1, gl.RGBA, gl.FLOAT, S, n * 4); }
  return S;
}

export class GpuAir {
  /** On a card (context.js gpuDevice's): the programs and the noise table. Throws where one won't build or the card is too small. */
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    if (dev.zMode !== 'float') throw new Error('the card\'s air needs float render targets');
    this.dev = dev; this.gen = dev.generation; this.mode = dev.zMode;
    this.limits = { buffers: gl.getParameter(gl.MAX_DRAW_BUFFERS) | 0, layers: gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS) | 0 };
    if (this.limits.buffers < 6 || this.limits.layers < NLAYER) throw new Error(`the card's limits are too small for the air (${this.limits.buffers} draw buffers, ${this.limits.layers} layers)`);
    const prog = (vs, fs, what, units) => {
      const p = build(gl, vs, fs, dev.zMode, what);
      gl.useProgram(p);
      for (const [n, u] of Object.entries(units)) { const l = gl.getUniformLocation(p, n); if (l) gl.uniform1i(l, u); }
      return { p, loc: {} };
    };
    const common = { uRaySet: AU.raySet, uRecA1: AU.recA1, uRecB1: AU.recB1, uRecC1: AU.recC1, uNT: AU.nt, uNT2: AU.nt2, uTab: AU.tab, uColD: AU.colD, uProps: AU.props, uRecA: AU.recA, uRecB: AU.recB, uRecC: AU.recC, uEndA: AU.endA, uEndB: AU.endB, uEndC: AU.endC, uBase: AU.base, uBaseZ: AU.baseZ, uSeg: AU.seg, uMap: AU.map, uApA: AU.apA, uApB: AU.apB, uApC: AU.apC };
    // (the march's two programs: the even layers' read the even state and the odd records, the odd layers' the odd state and the even records)
    this.marchUnits = [
      { ...common, uStA: AU.stA, uStB: AU.stB, uStC: AU.stC, uRecA: AU.recA1, uRecB: AU.recB1, uRecC: AU.recC1 },
      { ...common, uStA: AU.endA, uStB: AU.endB, uStC: AU.endC, uRecA: AU.recA, uRecB: AU.recB, uRecC: AU.recC },
    ];
    this.prog_ = prog; this.marchFor = new Map(); this.nt2 = null; this.units = common;
    this.fog_ = null; this.fogBroke = false; this.fogT = null; // (the fog map's program, built the first time it is asked for, and its targets: fogMap)
    this.march_ = this.marchProg(''); // (the march with other defines is built when first asked for)
    this.raySet_ = prog(VS, RAYSET_FS, 'air rays\' settings', common);
    this.apRay_ = prog(VS, APRAY_FS, 'air aerial perspective', common); // (giant-scale.js: the clear air's extinction and light, a ray at a time)
    this.overPacked = packOn(); // (Direct3D: the over pass one output, the frame's color and depth packed: frame-pack.js)
    this.over_ = prog(VS, framePassFs(OVER_FS, this.overPacked), 'air over', common);
    this.bolt_ = prog(BOLT_VS, BOLT_FS, 'air bolts', common);
    this.wisp_ = null; this.wispBroke = false; this.wseg = null;
    this.vao = gl.createVertexArray();
    this.nt = this.noise3(AU.nt);
    this.tab = null; this.colD = null; this.props = null; this.seg = null; this.tabFor = null; this.rays = null;
    this.block = new Float32Array(FRAME_FLOATS);
    this.flashes = new Float32Array(MAX_FLASH * 8);
    this.last = null; this.fails = 0; this.error = null;
    this.map = null; this.mapBroke = false;
  }
  /**
   * The march's two programs (the even layers' and the odd ones': one source, their samplers on different units) for a set of defines (gpu-air-glsl.js marchFs; '' the game's).
   * AIR_NT8 reads the noise as stage 5 did (eight fetches a point), for before and after on a card. Built once a set.
   */
  marchProg(defs = '') {
    let P = this.marchFor.get(defs);
    if (!P) {
      const fs = defs ? marchFs(defs.split(',').filter(Boolean)) : MARCH_FS;
      P = this.marchUnits.map((u, k) => this.prog_(VS, fs, `air march ${defs}${k ? ' (odd layers)' : ''}`, u));
      P.nt8 = defs.split(',').includes('AIR_NT8');
      this.marchFor.set(defs, P);
    }
    return P;
  }
  loc(P, n) { return n in P.loc ? P.loc[n] : (P.loc[n] = this.gl.getUniformLocation(P.p, n)); }
  /** The noise's table as a 3D texture (R8, NOISE_SIDE on a side, the bytes x + 32 y + 1024 z as haze.js keeps them), filtered linearly and repeating: nz() is one fetch. */
  noise3(unit) {
    const gl = this.gl, t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_3D, t);
    gl.texStorage3D(gl.TEXTURE_3D, 1, gl.R8, NOISE_SIDE, NOISE_SIDE, NOISE_SIDE);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT], [gl.TEXTURE_WRAP_R, gl.REPEAT]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
    gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, NOISE_SIDE, NOISE_SIDE, NOISE_SIDE, gl.RED, gl.UNSIGNED_BYTE, noiseBytes());
    return t;
  }
  /** AIR_NT8's table: the noise's bytes as stage 5 read them (R8, NOISE_W x NOISE_H, eight fetches a point), made when first asked for. */
  noise2() {
    if (this.nt2) return this.nt2;
    const gl = this.gl;
    this.nt2 = this.tex2(AU.nt2, gl.R8, NOISE_W, NOISE_H);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NOISE_W, NOISE_H, gl.RED, gl.UNSIGNED_BYTE, noiseBytes());
    return this.nt2;
  }
  /** A 2D texture (nearest, clamped) on a unit, bound there. */
  tex2(unit, fmt, w, h) {
    const gl = this.gl, t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }
  /** A 2D array texture (nearest, clamped) on a unit. */
  texArray(unit, w, h, layers) {
    const gl = this.gl, t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA32F, w, h, layers);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
    return t;
  }
  /** A texture of a table's size, made again when the size changes; the data sent up. */
  table(key, unit, fmt, w, h, format, data) {
    const gl = this.gl;
    let s = this[key];
    if (!s || s.w !== w || s.h !== h) {
      if (s) gl.deleteTexture(s.t);
      s = this[key] = { t: this.tex2(unit, fmt, w, h), w, h };
    }
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, s.t);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, format, gl.FLOAT, data);
    return s;
  }
  /**
   * The rays' targets for a grid of nbx x nby: the state twice over (three RGBA32F each, read one, drawn the other), and the records' arrays, two sets (the even layers' and the odd
   * ones', three arrays each of RECS_SETS layers); a framebuffer a layer, its state's three and its own layer of one set's three. Made again when the grid changes.
   */
  targets(nbx, nby) {
    const gl = this.gl;
    let R = this.rays;
    if (R && R.nbx === nbx && R.nby === nby) return R;
    if (R) this.dropRays();
    const mk = () => this.tex2(UPLOAD_UNIT, gl.RGBA32F, nbx, nby);
    const st = [0, 1].map(() => [mk(), mk(), mk()]);
    const rec = [0, 1].map(() => [0, 1, 2].map(() => this.texArray(UPLOAD_UNIT, nbx, nby, REC_SETS)));
    // (each ray's settings: six layers, drawn once a frame before the march)
    const set = this.texArray(UPLOAD_UNIT, nbx, nby, 6), fbSet = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbSet);
    for (let k = 0; k < 6; k++) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + k, set, 0, k);
    gl.drawBuffers([0, 1, 2, 3, 4, 5].map((k) => gl.COLOR_ATTACHMENT0 + k));
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('the air\'s rays\' settings target is incomplete');
    // (the aerial perspective by ray: three targets, drawn once after the march)
    const ap = [mk(), mk(), mk()], fbAp = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbAp);
    ap.forEach((t, k) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + k, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('the air\'s aerial perspective target is incomplete');
    const fbs = [];
    for (let n = 0; n < NLAYER; n++) {
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      st[(n + 1) & 1].forEach((t, k) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + k, gl.TEXTURE_2D, t, 0));
      rec[n & 1].forEach((t, k) => gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT3 + k, t, 0, n >> 1));
      gl.drawBuffers([0, 1, 2, 3, 4, 5].map((k) => gl.COLOR_ATTACHMENT0 + k));
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('the air\'s march targets are incomplete');
      fbs.push(fb);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0 + UPLOAD_UNIT); gl.bindTexture(gl.TEXTURE_2D, null); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    R = this.rays = { nbx, nby, st, fbs, rec, set, fbSet, ap, fbAp, apOn: false, last: 0 };
    return R;
  }
  dropRays() {
    const gl = this.gl, R = this.rays;
    if (!R) return;
    for (const t of [...R.st.flat(), ...R.rec.flat(), R.set, ...R.ap]) gl.deleteTexture(t);
    for (const fb of [...R.fbs, R.fbSet, R.fbAp]) gl.deleteFramebuffer(fb);
    this.rays = null;
  }
  /** Every texture of the rays on its own unit (AU): the two states and the two sets of records. */
  bindRays(R) {
    const gl = this.gl, put = (units, ts, target) => units.forEach((u, k) => { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(target, ts[k]); });
    put([AU.stA, AU.stB, AU.stC], R.st[0], gl.TEXTURE_2D); put([AU.endA, AU.endB, AU.endC], R.st[1], gl.TEXTURE_2D);
    put([AU.recA, AU.recB, AU.recC], R.rec[0], gl.TEXTURE_2D_ARRAY); put([AU.recA1, AU.recB1, AU.recC1], R.rec[1], gl.TEXTURE_2D_ARRAY);
    put([AU.apA, AU.apB, AU.apC], R.ap, gl.TEXTURE_2D);
  }
  /** The frame's numbers and tables on their units, for a program. */
  bindFrame(P, A, Fm, view, fade) {
    const gl = this.gl;
    packFrame(A, Fm, view, fade, this.block);
    gl.uniform4fv(this.loc(P, 'uU'), this.block);
  }
  /**
   * The air marched for this frame: A is the processor's GiantAir, prepared for Fm (haze.js prepare: no ray marched there), view { w, h, focal, cx, cy, cam }. Every ray's steps are
   * kept on the card (records) for over() and bolts() to read; nothing comes back. Throws on a card trouble.
   */
  march(A, Fm, view, fade = 0) {
    const gl = this.gl, nbx = A.nbx, nby = A.nby, T = A.S.tab, TP = packTablesRing(T, Fm.fx2 ? Fm.ringG : null, Fm.key), PP = packProps(A);
    this.table('tab', AU.tab, gl.RGBA32F, TP.n, 4, gl.RGBA, TP.tab4); // (a fourth row: the rings' shadow by radius, gpu-air.js packTablesRing)
    this.table('colD', AU.colD, gl.R32F, TP.dn, 21, gl.RED, TP.colD);
    this.table('props', AU.props, gl.RGBA32F, PP.w, PP.h, gl.RGBA, PP.data);
    const R = this.targets(nbx, nby), P = this.marchProg(Fm.airDefs || '');
    // (the giant's own field mapped under the eye, a strip a frame: stage 4. A card that can't make it keeps the march without: the decks from the grid and the noise)
    const M = Fm.fx2 && Fm.flow ? this.cloudMap() : null;
    if (M) M.update(Fm.OB, Fm.flow, Fm.R, Fm.W, Fm.key);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    // (card only: the lightning inside the cloud round you, as the frame has it)
    const FL = Fm.fx2 ? flashSources(Fm, Fm.bolts ? Fm.bolts() : null, view, A.eye ? A.eye.storm : 0, this.flashes) : { data: this.flashes.fill(0), n: 0 };
    const U = M ? M.uniforms(halfKm(Fm.R), [0, 1, 2].map((l) => texelKm(Fm.R, l))) : null;
    for (const Q of P) {
      gl.useProgram(Q.p);
      this.bindFrame(Q, A, Fm, view, fade);
      gl.uniform4fv(this.loc(Q, 'uFl'), FL.data);
      gl.uniform1i(this.loc(Q, 'uFlN'), FL.n);
      gl.uniform1f(this.loc(Q, 'uMapOn'), M ? 1 : 0);
      if (U) { gl.uniform4fv(this.loc(Q, 'uMA'), U.A); gl.uniform4fv(this.loc(Q, 'uME'), U.E); gl.uniform4fv(this.loc(Q, 'uMN'), U.N); }
    }
    gl.activeTexture(gl.TEXTURE0 + AU.map); gl.bindTexture(gl.TEXTURE_2D_ARRAY, M ? M.array : null);
    this.flashN = FL.n;
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0 + AU.nt); gl.bindTexture(gl.TEXTURE_3D, this.nt);
    if (P.nt8) { gl.activeTexture(gl.TEXTURE0 + AU.nt2); gl.bindTexture(gl.TEXTURE_2D, this.noise2()); }
    for (const [k, u] of [['tab', AU.tab], ['colD', AU.colD], ['props', AU.props]]) { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, this[k].t); }
    this.bindRays(R);
    gl.viewport(0, 0, nbx, nby);
    // (each ray's settings first, one draw: the march's layers read them)
    gl.useProgram(this.raySet_.p);
    this.bindFrame(this.raySet_, A, Fm, view, fade);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.fbSet);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0 + AU.raySet); gl.bindTexture(gl.TEXTURE_2D_ARRAY, R.set);
    const lay = P.map((Q) => this.loc(Q, 'uLayer'));
    const layers = layersFor(A);
    for (let n = 0; n < layers; n++) {
      // (layer n: its program reads the state the layer before drew and, for a step taken again, that layer's record in the other set; its framebuffer is the other state and
      // its own layer n >> 1 of its set. Nothing rebound: four calls a layer)
      gl.useProgram(P[n & 1].p);
      gl.bindFramebuffer(gl.FRAMEBUFFER, R.fbs[n]);
      gl.uniform1i(lay[n & 1], n);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    // (the last layer drew the state with index layers & 1, the odd one (on endA..C): that is the rays' end)
    R.last = layers & 1;
    // (card only: the aerial perspective a ray at a time, from the rays' end (on endA..C) and their way)
    R.apOn = !!Fm.fx2;
    if (R.apOn) {
      gl.useProgram(this.apRay_.p);
      this.bindFrame(this.apRay_, A, Fm, view, fade);
      gl.activeTexture(gl.TEXTURE0 + AU.tab); gl.bindTexture(gl.TEXTURE_2D, this.tab.t);
      gl.bindFramebuffer(gl.FRAMEBUFFER, R.fbAp);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.last = { nbx, nby, layers, rays: nbx * nby, gx: A.grid.gx, gy: A.grid.gy };
    this.view = { A, Fm, view, fade };
    return true;
  }
  /** The cloud map (made the first time it is wanted), or null where it will not build here. */
  cloudMap() {
    if (this.map || this.mapBroke) return this.map;
    try { this.map = new CloudMap(this.dev); } catch (e) { this.mapBroke = true; console.warn('The giant cloud map would not build here: the air is marched without it.', e); }
    return this.map;
  }
  /** The march's results on the units a pass reads them from. */
  bindRecords() {
    this.bindRays(this.rays); // (the odd state, on endA..C, is the rays' end: the last layer's, NLAYER being odd)
  }
  /** One pass over the whole frame: the newest slot read, the other written, then it is the newest. */
  over(F) {
    const gl = this.gl, P = this.over_, { A, Fm, view, fade } = this.view, was = F.deferred;
    F.deferred = true;
    F.begin([0, 0, F.w - 1, F.h - 1], { c: AU.base, z: AU.baseZ }, null, true);
    F.deferred = was;
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    gl.useProgram(P.p);
    this.bindFrame(P, A, Fm, view, fade);
    this.bindRecords();
    gl.activeTexture(gl.TEXTURE0 + AU.tab); gl.bindTexture(gl.TEXTURE_2D, this.tab.t);
    gl.bindVertexArray(this.vao);
    if (this.overPacked) packBegin(F);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (this.overPacked) packEnd(F);
    F.commit();
    return true;
  }
  /**
   * The lightning: segs { n, data } (gpu-air.js boltSegments) drawn as quads over the frame's color (the depth left alone), blended (src alpha), each segment dimmed by the
   * cloud before it and hidden behind what is drawn within 2 km that is not the air itself. scale: the picture's width over 320 (the processor's line is a pixel at any scale; the card's grows at half the picture's rate).
   */
  bolts(F, segs, scale) {
    if (!segs.n) return true;
    const gl = this.gl, P = this.bolt_, { A, Fm, view, fade } = this.view, n = Math.min(segs.n, MAX_SEG);
    if (!this.seg) this.seg = this.tex2(AU.seg, gl.RGBA32F, MAX_SEG, 2);
    this.segRows = sendRows(gl, this.seg, AU.seg, segs.data, n, this.segRows); // (only the n used)
    F.begin([0, 0, F.w - 1, F.h - 1], { c: AU.base, z: AU.baseZ }, null, false);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.useProgram(P.p);
    this.bindFrame(P, A, Fm, view, fade);
    const lw = 1 + 0.5 * (Math.max(scale, 1) - 1); // (the line's width: a pixel at the processor's 320, growing with the picture at half the rate, so it stays a line at 1080p, not a rope)
    gl.uniform4f(this.loc(P, 'uV'), F.w, F.h, lw, 3.5 * lw);
    this.bindRecords();
    gl.activeTexture(gl.TEXTURE0 + AU.seg); gl.bindTexture(gl.TEXTURE_2D, this.seg);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
    gl.disable(gl.BLEND);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    F.commit();
    return true;
  }
  /** The fog map's program, built the first time it is asked for (the loading screen asks: render/warm-list.js 'giant-lightning'), or null where it will not build here (the effects in the air go unfogged). */
  fogProg() {
    if (this.fog_ || this.fogBroke) return this.fog_;
    try { this.fog_ = this.prog_(VS, FOGMAP_FS, 'air fog map', this.units); } catch (e) { this.fogBroke = true; console.warn('The air\'s fog map would not build here: the effects in a giant\'s air are not fogged by it.', e); }
    return this.fog_;
  }
  /**
   * The air's fog map for the effects' pass (gpu-air.js FOG; docs/air-occlusion/README.md): after march() and over(), one draw of (nbx / FOG.stride) FOG.n x (nby / FOG.stride) fragments into two RGBA16F textures (filtered linearly), every
   * FOG.stride-th ray each way asked at FOG.n distances for what the air before them lets through and scatters in. Returns { tL, tT, nbx, nby (the map's rays), step (frame pixels between them), n, s0, lr }, or null (no march this frame, or no program).
   * Nothing read back. Throws on a card trouble.
   */
  fogMap() {
    const R = this.rays, V = this.view;
    if (!R || !V || !this.fogProg()) return null;
    const [nfx, nfy] = fogRays(R.nbx, R.nby), gl = this.gl, P = this.fog_, w = nfx * FOG.n, h = nfy;
    let M = this.fogT;
    if (!M || M.w !== w || M.h !== h) {
      if (M) { gl.deleteTexture(M.tL); gl.deleteTexture(M.tT); gl.deleteFramebuffer(M.fb); }
      const mk = () => {
        const t = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0 + UPLOAD_UNIT); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        return t;
      };
      const tL = mk(), tT = mk(), fb = gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tL, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, tT, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!ok) { gl.deleteTexture(tL); gl.deleteTexture(tT); gl.deleteFramebuffer(fb); this.fogT = null; throw new Error('the air\'s fog map target is incomplete'); }
      M = this.fogT = { tL, tT, fb, w, h };
    }
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.useProgram(P.p);
    this.bindFrame(P, V.A, V.Fm, V.view, V.fade);
    this.bindRecords();
    gl.activeTexture(gl.TEXTURE0 + AU.tab); gl.bindTexture(gl.TEXTURE_2D, this.tab.t);
    gl.bindFramebuffer(gl.FRAMEBUFFER, M.fb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.viewport(0, 0, w, h);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tL: M.tL, tT: M.tT, nbx: nfx, nby: nfy, step: V.A.step * FOG.stride, off: (V.A.step * (FOG.stride - 1)) / 2, n: FOG.n, s0: FOG.s0, lr: FOG_LR }; // (nbx, nby, step: the map's own rays, every FOG.stride-th of the march's; off: march ray stride i's middle, (stride i + 0.5) step, is (i + 0.5) stride step - off)
  }
  /** The wisps' program, built the first time it is asked for (the loading screen asks: render/warm-list.js 'giant-lightning'), or null where it will not build here. */
  wispProg() {
    if (this.wisp_ || this.wispBroke) return this.wisp_;
    const gl = this.gl;
    try {
      const p = build(gl, WISP_VS, WISP_FS, this.dev.zMode, 'air wisps');
      gl.useProgram(p);
      gl.uniform1i(gl.getUniformLocation(p, 'uSeg'), AU.seg);
      gl.uniform1i(gl.getUniformLocation(p, 'uBaseZ'), AU.baseZ);
      this.wisp_ = { p, loc: {} };
    } catch (e) { this.wispBroke = true; console.warn('The wisps\' shaders would not build here.', e); }
    return this.wisp_;
  }
  /**
   * The wisps round the eye (gpu-air.js packWisps: { data, n }), blended over the frame's color, each hidden behind anything drawn nearer. view { focal, cx, cy }, tint the
   * light on them (0..1 rgb). A card that will not build their shaders goes without them.
   */
  wisps(F, W, view, tint) {
    const gl = this.gl;
    if (!W.n || !this.wispProg()) return false;
    const P = this.wisp_, n = Math.min(W.n, MAX_WISPS);
    if (!this.wseg) this.wseg = this.tex2(AU.seg, gl.RGBA32F, MAX_WISPS, 2);
    this.wispRows = sendRows(gl, this.wseg, AU.seg, W.data, n, this.wispRows); // (only the n used)
    F.begin([0, 0, F.w - 1, F.h - 1], { c: AU.base, z: AU.baseZ }, null, false);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.useProgram(P.p);
    gl.uniform4f(this.loc(P, 'uV'), F.w, F.h, view.focal, 0);
    gl.uniform4f(this.loc(P, 'uC'), view.cx, view.cy, 0, 0);
    gl.uniform3f(this.loc(P, 'uTint'), tint[0], tint[1], tint[2]);
    gl.activeTexture(gl.TEXTURE0 + AU.seg); gl.bindTexture(gl.TEXTURE_2D, this.wseg);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
    gl.disable(gl.BLEND);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    F.commit();
    return true;
  }
  /** The shaders built and tried: a one-by-one march with an empty block (nothing in the air); throws where they will not build or the card errs. */
  warm() {
    const gl = this.gl;
    const P = this.march_[0], R = this.targets(1, 1);
    gl.disable(gl.SCISSOR_TEST); gl.useProgram(P.p);
    gl.uniform4fv(this.loc(P, 'uU'), new Float32Array(FRAME_FLOATS));
    gl.bindVertexArray(this.vao);
    this.table('tab', AU.tab, gl.RGBA32F, 4, 4, gl.RGBA, new Float32Array(64));
    this.table('colD', AU.colD, gl.R32F, 4, 21, gl.RED, new Float32Array(84));
    this.table('props', AU.props, gl.RGBA32F, 6, 1, gl.RGBA, new Float32Array(24));
    gl.activeTexture(gl.TEXTURE0 + AU.nt); gl.bindTexture(gl.TEXTURE_3D, this.nt);
    for (const [u, t] of [[AU.tab, this.tab.t], [AU.colD, this.colD.t], [AU.props, this.props.t]]) { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, t); }
    this.bindRays(R);
    gl.activeTexture(gl.TEXTURE0 + AU.raySet); gl.bindTexture(gl.TEXTURE_2D_ARRAY, R.set);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.fbs[0]);
    gl.viewport(0, 0, 1, 1);
    gl.uniform1i(this.loc(P, 'uLayer'), 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // (the other programs with more than one output, each drawn once into its own framebuffer here in the warm-up: on Direct3D a program's first draw into several targets builds its pixel
    // shader again (docs/engine/d3d-outputs.md), and these keep their outputs (six and three float targets, too many to pack), so that build is the loading screen's, not the first flight's)
    for (const [Q, fb, layer] of [[this.march_[1], R.fbs[1], 1], [this.raySet_, R.fbSet, -1], [this.apRay_, R.fbAp, -1]]) {
      if (!Q) continue;
      if (Q === this.raySet_) { gl.activeTexture(gl.TEXTURE0 + AU.raySet); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null); } // (its own target: not bound where it is drawn)
      gl.useProgram(Q.p);
      gl.uniform4fv(this.loc(Q, 'uU'), new Float32Array(FRAME_FLOATS));
      if (layer >= 0) gl.uniform1i(this.loc(Q, 'uLayer'), layer);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const err = gl.getError();
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} trying the air's shaders`);
    this.dropRays();
  }
  /** A card trouble: counted (three in a row and the card's air is the processor's until a reload). */
  failed(e) {
    this.error = e && e.message ? e.message : String(e);
    if (++this.fails >= 3) console.warn('The air\'s shaders failed three times in a row: the processor marches the giants\' air until a reload.', e);
    gpuFailed(e);
  }
  ok() { this.fails = 0; gpuOk(); }
  get usable() { return this.fails < 3 && !this.dev.lost && this.dev.generation === this.gen && !this.gl.isContextLost(); }
}

let current = null, stand = undefined, brokeGen = -1;
/**
 * The air's drawer on the card as it is now (one a card, made again once it's back after a loss), or null: no card made (RENDERER on SOFTWARE), it's lost, or its shaders would not
 * build here, or the card's limits are too small (the processor marches the air). Never makes a card itself.
 */
export function gpuAir() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation || !gpuFeatureOn('air')) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuAir(dev); current.warm(); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The air\'s shaders would not build here: the processor marches the air.', e); return null; }
  }
  return current.usable ? current : null;
}
/** For the tests: a stand-in for the drawer, null for none, undefined for the real one again. */
export function setGpuAirForTest(s) { stand = s; }

// built and tried as the GPU is first chosen on a card (context.js gpuDecide), apart from the others': one that won't build here is only the air lost (the processor marches it), never the GPU
onWarm((dev) => {
  try { const g = new GpuAir(dev); g.warm(); current = g; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The air\'s shaders would not build here: the processor marches the air.', e); throw e; }
});
