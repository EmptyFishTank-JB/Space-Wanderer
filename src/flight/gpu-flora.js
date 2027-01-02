// The flora on the graphics card, drawn (the WebGL2 side of flora.js; the shaders are gpu-flora-glsl.js's). Inside the near ground's pass (gpu-ground-draw.js calls prepare() before its
// frame pass and draw() in it, after the rings and the rocks), by depth into the one GPU frame: one instanced draw a mesh level in use, one for the near impostors, one for the far list,
// one for the grass. Nothing is read back.
//
// The impostors are baked here, on the card, from each species-variant's middle level: IMP_N x IMP_N views on the hemi-octahedron, IMP_PX texels each, albedo with coverage and normal with
// occlusion, a layer a species-variant of two texture arrays; a few layers a frame until all are done (a species-variant not baked yet is drawn at its level 2 instead).
import { onSystemLeft } from '../render/resource-life.js';
import { gpuDevice, gpuMade, gpuFeatureOn } from '../render/gpu/context.js';
import { residency, texBytes } from '../render/gpu/residency.js';
import { withZ } from '../render/gpu/frame.js';
import { buildProgram } from '../render/gpu/shader-build.js';
import { framePassFs, packOn } from '../render/gpu/frame-pack.js';
import { MESH_VS, MESH_FS, IMP_VS, IMP_FS, GRASS_VS, GRASS_FS, BAKE_VS, BAKE_FS, IMP_N, IMP_SIZE, GRASS_BLADES, GRASS_RINGS, RING_N } from './gpu-flora-glsl.js';
import { Flora, INST, NEAR_REACH, NEAR_BAND, FAR_REACH, GRASS_REACH, floraWanted, growsFlora } from './flora.js';
import { grassGround } from './flora-ground.js';
import { v3 } from './world3d.js';
import { floraShown } from './flora-collide.js';
import { floraOf, warmLand, floraGenOn } from './flora-place.js';
import { floraAssets, boundOf, installGen, speciesOf, svRowOf } from './flora-assets.js';
import { genPool, genSetOf, genKeyOf, GEN_SLOTS } from './flora-gen.js';
import { GROUND_SAMPLERS } from './gpu-ground-draw.js';
/** The far list is gathered from this many times its reach (FAR_REACH) over the ground down (prepare): higher up none of its trees can be within the reach of the eye. */
export const FAR_GATHER_K = 2;

/** The flora's own texture units (the ground's are 0..12). */
export const FLORA_UNITS = { uAtlas: 13, uImpC: 13, uSV: 14, uImpN: 15, uRingH: 15 }; // (the grass's program its own samplers: the ring heights a plain texture)
const BAKE_PER_FRAME = 6;
/** The generated trees' building a frame (ms: flora-gen.js genPool's slice; a tool's own with globalThis.__floraGenMs). */
export const GEN_MS = 2;

function compile(gl, vs, fs, mode, what) {
  // (a frame program, mode given: packed on Direct3D, as the ground's pass it draws in: frame-pack.js)
  const p = buildProgram(gl, mode ? withZ(vs, mode) : vs, mode ? withZ(framePassFs(fs, packOn()), mode) : fs, `the flora's ${what} program`, { lostOk: true }); // (the warm-up's kicked program where it kicked one: shader-build.js)
  gl.useProgram(p);
  for (const [name, unit] of Object.entries({ ...GROUND_SAMPLERS, ...FLORA_UNITS })) { const l = gl.getUniformLocation(p, name); if (l) gl.uniform1i(l, unit); }
  const b = gl.getUniformBlockIndex(p, 'Ground');
  if (b !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, b, 5);
  const U = {};
  for (const n of ['uRing', 'uPadC', 'uPadF', 'uPadR', 'uWind', 'uClock', 'uVary', 'uShEye', 'uShK', 'uShW', 'uShOn', 'uFar', 'uRange', 'uGrass', 'uC', 'uR', 'uV']) U[n] = gl.getUniformLocation(p, n);
  return { p, U };
}

const NO_RINGS = new Float32Array(GRASS_RINGS * 16);
export class GpuFlora {
  constructor(dev, assets) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.A = assets; this.fails = 0;
    this.flora = new Flora(assets);
    this.mesh = compile(gl, MESH_VS, MESH_FS, dev.zMode, 'meshes');
    this.imp = compile(gl, IMP_VS, IMP_FS, dev.zMode, 'impostors');
    this.grass = compile(gl, GRASS_VS, GRASS_FS, dev.zMode, 'grass');
    this.bake = compile(gl, BAKE_VS, BAKE_FS, null, 'bake');
    // the meshes: a buffer pair a pack, a vertex array each with the instance attributes on the instance buffer
    this.inst = gl.createBuffer();
    this.instCap = 0;
    this.packs = assets.packs.map((pk) => this.makePack(pk));
    this.instVao = gl.createVertexArray(); gl.bindVertexArray(this.instVao); this.instAttribs(this.inst, 0);
    this.farBuf = gl.createBuffer(); this.farVao = gl.createVertexArray(); gl.bindVertexArray(this.farVao); this.instAttribs(this.farBuf, 0);
    this.grassBuf = gl.createBuffer(); this.grassVao = gl.createVertexArray(); gl.bindVertexArray(this.grassVao); this.instAttribs(this.grassBuf, 0);
    gl.bindVertexArray(null);
    this.farN = 0; this.farGen = -1; this.farAnchor = null;
    // the atlas (pixel art: nearest close up, mipmapped far)
    this.atlas = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + FLORA_UNITS.uAtlas); gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    if (assets.atlas) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, assets.atlas);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([90, 120, 60, 255]));
    gl.generateMipmap(gl.TEXTURE_2D);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    // the species-variants' rows (height, radius, foot, bound: the bound 0 until its impostor is baked); GEN_SLOTS more kept for a world's generated trees (flora-gen.js)
    const nSV = assets.sv.length + GEN_SLOTS;
    this.nSV = nSV; this.genVersion = 0; this.genPending = false;
    this.svRows = new Float32Array(nSV * 4);
    assets.sv.forEach((s, k) => { this.svRows.set([s.h, s.r, s.zmin, 0], k * 4); });
    for (let k = assets.sv.length; k < nSV; k++) this.svRows.set([1, 1, 0, 0], k * 4);
    this.svTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + FLORA_UNITS.uSV); gl.bindTexture(gl.TEXTURE_2D, this.svTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, nSV, 1);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, nSV, 1, gl.RGBA, gl.FLOAT, this.svRows);
    // the impostors' arrays and the bake's framebuffer
    const levels = Math.floor(Math.log2(IMP_SIZE)) + 1;
    const arr = (unit) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, gl.RGBA8, IMP_SIZE, IMP_SIZE, nSV);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
      return t;
    };
    this.impC = arr(FLORA_UNITS.uImpC); this.impN = arr(FLORA_UNITS.uImpN);
    residency.add('flora impostors', { category: 'targets', bytes: 2 * texBytes(gl.RGBA8, IMP_SIZE, IMP_SIZE, nSV, levels), pinned: true }); // (reported: residency.js)
    this.fbo = gl.createFramebuffer();
    this.depthRb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.depthRb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, IMP_SIZE, IMP_SIZE);
    // the drawn ground's finest rings' heights, for the grass (flora-ground.js)
    this.ringTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + FLORA_UNITS.uRingH); gl.bindTexture(gl.TEXTURE_2D, this.ringTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R32F, RING_N, RING_N * GRASS_RINGS);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.ground = null;
    this.baked = new Uint8Array(nSV); this.nBaked = 0;
    this.baked.fill(1, assets.sv.length); this.nBaked = GEN_SLOTS; // (the reserved rows: nothing to bake till a pool is laid in)
    this.last = { draws: 0, meshes: 0, imps: 0, far: 0, grass: 0, baked: 0 };
  }

  /** A pack's buffers and vertex array (the flora's vertex layout, the instance attributes on the instance buffer). */
  makePack(pk) {
    const gl = this.gl, vbo = gl.createBuffer(), ibo = gl.createBuffer(), vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, pk.vertex, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, pk.index, gl.STATIC_DRAW);
    const S = pk.stride;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, S, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, true, S, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.UNSIGNED_SHORT, true, S, 16);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, S, 20);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, S, 24);
    this.instAttribs(this.inst, 0);
    gl.bindVertexArray(null);
    return { vbo, ibo, vao };
  }

  /**
   * A world's generated trees (flora-gen.js): its pool built a slice a frame (GEN_MS), then laid beside the files' species (flora-assets.js installGen) and sent up once: a pack, its rows, its
   * impostors to bake. Till then a generated species is drawn as its fallback. Only on version 4's worlds (flora-place.js floraGenOn).
   */
  syncGen(body) {
    const A = this.A, fl = floraOf(body);
    this.genPending = false;
    if (!fl || !floraGenOn(body)) return;
    const key = genKeyOf(fl, body.seed);
    if (!A.gen || A.gen.key !== key) {
      const pool = genPool(key, genSetOf(fl, body.seed), globalThis.__floraGenMs || GEN_MS);
      if (!pool) { this.genPending = true; return; }
      installGen(A, pool);
      this.genMs = pool.ms;
    }
    const G = A.gen;
    if (G.version === this.genVersion) return;
    const gl = this.gl;
    const old = this.packs[G.pack];
    if (old) { gl.deleteBuffer(old.vbo); gl.deleteBuffer(old.ibo); gl.deleteVertexArray(old.vao); }
    this.packs[G.pack] = this.makePack({ vertex: G.vertex, index: G.index, stride: G.stride });
    for (let k = G.base; k < this.nSV; k++) {
      const s = G.sv[k - G.base];
      this.baked[k] = s ? 0 : 1;
      this.svRows.set(s ? [s.h, s.r, s.zmin, 0] : [1, 1, 0, 0], k * 4);
    }
    this.nBaked = this.baked.reduce((n, b) => n + b, 0);
    gl.activeTexture(gl.TEXTURE0 + FLORA_UNITS.uSV); gl.bindTexture(gl.TEXTURE_2D, this.svTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.nSV, 1, gl.RGBA, gl.FLOAT, this.svRows);
    this.genVersion = G.version;
    // (the far list holds rows: gathered again, with the generated trees)
    this.flora.far.anchor = null; this.flora.far.job = null;
  }

  /** The instance attributes (locations 5..8, a divisor of 1) on buffer b from byte offset off. */
  instAttribs(b, off) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    for (let k = 0; k < 4; k++) { gl.enableVertexAttribArray(5 + k); gl.vertexAttribPointer(5 + k, 4, gl.FLOAT, false, INST * 4, off + k * 16); gl.vertexAttribDivisor(5 + k, 1); }
  }

  /**
   * The instance attributes moved to byte offset off of the instance buffer, on a vertex array instAttribs set up (enabled, divisor 1: kept in the vertex array, so only the pointers change: a group's
   * draw sets four pointers, not twelve calls and a bind). The instance buffer must be the bound ARRAY_BUFFER.
   */
  instPointers(off) {
    const gl = this.gl;
    for (let k = 0; k < 4; k++) gl.vertexAttribPointer(5 + k, 4, gl.FLOAT, false, INST * 4, off + k * 16);
  }

  /** Bake a few more species-variants' impostors (outside the frame's pass: it draws into its own framebuffer, then puts the frame's binding and viewport back). */
  bakeSome(n = BAKE_PER_FRAME) {
    const gl = this.gl, A = this.A;
    if (this.nBaked >= this.nSV) return 0;
    const fbWas = gl.getParameter(gl.FRAMEBUFFER_BINDING), vp = gl.getParameter(gl.VIEWPORT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depthRb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.useProgram(this.bake.p);
    gl.activeTexture(gl.TEXTURE0 + FLORA_UNITS.uAtlas); gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST);
    let done = 0;
    for (let sv = 0; sv < this.nSV && done < n; sv++) {
      if (this.baked[sv]) continue;
      const s = svRowOf(A, sv), sp = s && speciesOf(A, s.id), v = sp && sp.variants[s.v], lod = v && v.lods[1], pk = lod && this.packs[lod.pack];
      if (!pk) { this.baked[sv] = 1; this.nBaked++; continue; }
      const { cz, R } = boundOf(v);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.impC, 0, sv);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, this.impN, 0, sv);
      gl.viewport(0, 0, IMP_SIZE, IMP_SIZE);
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]); gl.clearBufferfv(gl.DEPTH, 0, [1]);
      gl.bindVertexArray(pk.vao);
      gl.uniform3f(this.bake.U.uC, 0, 0, cz); gl.uniform1f(this.bake.U.uR, R);
      const px = IMP_SIZE / IMP_N;
      for (let j = 0; j < IMP_N; j++) for (let i = 0; i < IMP_N; i++) {
        const ax = ((i + 0.5) / IMP_N) * 2 - 1, ay = ((j + 0.5) / IMP_N) * 2 - 1, vx = (ax + ay) / 2, vy = (ax - ay) / 2, vz = Math.max(0, 1 - Math.abs(vx) - Math.abs(vy));
        gl.viewport(i * px, j * px, px, px);
        gl.uniform3f(this.bake.U.uV, vx, vy, vz);
        gl.drawElements(gl.TRIANGLES, lod.count, gl.UNSIGNED_INT, lod.first * 4);
      }
      this.baked[sv] = 1; this.nBaked++; done++;
      this.svRows[sv * 4 + 3] = R;
    }
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbWas);
    gl.viewport(vp[0], vp[1], vp[2], vp[3]);
    for (const [unit, t] of [[FLORA_UNITS.uImpC, this.impC], [FLORA_UNITS.uImpN, this.impN]]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); }
    gl.activeTexture(gl.TEXTURE0 + FLORA_UNITS.uSV); gl.bindTexture(gl.TEXTURE_2D, this.svTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.nSV, 1, gl.RGBA, gl.FLOAT, this.svRows);
    return done;
  }

  /**
   * The frame's work before the ground's pass: the impostors' bake, the near list's levels, the far list's slice, the grass; everything sent up. run: gpu-ground-draw.js's (c: the ground's
   * numbers, sink: detail()'s lists, view). Returns whether there is anything to draw.
   */
  prepare(run, o, R, rings = null) {
    const gl = this.gl, c = run.c, body = c.body, F = this.flora;
    this.frame = null;
    if (!growsFlora(body)) return false;
    floraShown(true); // (what is drawn is what is solid: flora-collide.js)
    // (the world's land heights, a slice a frame: till they are in, nothing is picked: a dozen frames on arriving)
    if (floraOf(body).family === 'earth' && !warmLand(body, 2)) return false;
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    this.syncGen(body);
    this.bakeSome();
    const now = t0 / 1000, f1x = run.view.focal / Math.max(1e-6, (R.w || 320) / 320);
    const plants = (run.sink && run.sink.plants) || [];
    const N = F.nearFrame(body, plants, now, f1x, (sv) => !!this.baked[sv]);
    if (N.n) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
      if (this.instCap < N.n) { this.instCap = Math.ceil(N.n * 1.5); gl.bufferData(gl.ARRAY_BUFFER, this.instCap * INST * 4, gl.DYNAMIC_DRAW); }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, N.buf, 0, N.n * INST);
    }
    // (the far list is gathered only from FAR_GATHER_K times its reach over the ground down: its trees fade out past FAR_REACH of the eye (gpu-flora-glsl.js), so from higher none of them shows,
    // and a descent from orbit gathered it every frame of the way down, 2.5 ms a frame (7.5 with none standing yet))
    // (not from the water's reflected view (run.reflect): its eye, mirrored under the water, is twice the eye's height from the real one, past the list's ANCHOR_MOVE from 125 m up, and each
    // view would start the list again every frame; it draws the main view's list, gathered round the point straight over its eye)
    if (!run.reflect && (c.overG ?? 0) * 1000 <= FAR_REACH * FAR_GATHER_K && F.farFrame(body, c.eyeB, c.tex)) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.farBuf); gl.bufferData(gl.ARRAY_BUFFER, F.far.buf, gl.STATIC_DRAW);
      this.farN = F.far.n; this.farAnchor = F.far.anchor; this.farBody = body;
    }
    if (this.farBody !== body) this.farN = 0;
    const G = F.grassFrame(body, c.eyeB, c.tex);
    if (G.n) { gl.bindBuffer(gl.ARRAY_BUFFER, this.grassBuf); gl.bufferData(gl.ARRAY_BUFFER, G.buf.subarray(0, G.n * INST), gl.DYNAMIC_DRAW); }
    // (the drawn ground under the grass: the finest rings as they are drawn this frame)
    let gnd = null;
    if (G.n && rings && rings.slots.length) {
      gnd = this.ground = grassGround(body, rings.slots, rings.morph, this.ground);
      gl.activeTexture(gl.TEXTURE0 + FLORA_UNITS.uRingH); gl.bindTexture(gl.TEXTURE_2D, this.ringTex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, RING_N, RING_N * GRASS_RINGS, gl.RED, gl.FLOAT, gnd.h);
    }
    // (the ship's clearing nearest the eye: flora-collide.js syncFloraPads)
    let pad = null, padD = Infinity;
    for (const p of body.floraPads || []) { const d = v3.len(v3.sub(p.c, c.eyeB)); if (d < padD) { pad = p; padD = d; } }
    const pc = pad ? [...v3.mul(v3.sub(pad.c, c.eyeB), 1000), pad.k] : [0, 0, 0, 0], pf = pad ? [...pad.f, pad.hl] : [1, 0, 0, 0], pr = pad ? [...pad.r, pad.hw] : [0, 1, 0, 0];
    const U = F.uniformsOf(body, c.eyeB, (o && (o.scene && o.scene.mt != null ? o.scene.mt : o.t)) || 0);
    // (the near list is there while detail() gathers plants: the eye under 1.4 times its reach over the ground)
    const nearOn = (c.overG ?? 0) * 1000 <= NEAR_REACH * 1.4;
    const fa = this.farAnchor ? [(c.eyeB[0] - this.farAnchor[0]) * 1000, (c.eyeB[1] - this.farAnchor[1]) * 1000, (c.eyeB[2] - this.farAnchor[2]) * 1000] : [0, 0, 0];
    this.frame = { N, G, U, nearOn, fa, f1x, gnd, pc, pf, pr };
    F.stats.ms = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
    return N.n > 0 || this.farN > 0 || G.n > 0;
  }

  /** The draws, inside the ground's frame pass (its block bound, its depth on unit 0). shade: run.shade (the terrain's long shadows) or null. Returns the draws made. */
  draw(shade) {
    const gl = this.gl, fr = this.frame;
    if (!fr) return 0;
    let draws = 0, tris = 0;
    const setup = (P) => {
      gl.useProgram(P.p);
      gl.uniform4fv(P.U.uWind, fr.U.wind); gl.uniform4fv(P.U.uClock, fr.U.clock); gl.uniform4fv(P.U.uVary, fr.U.vary);
      gl.uniform4fv(P.U.uPadC, fr.pc); gl.uniform4fv(P.U.uPadF, fr.pf); gl.uniform4fv(P.U.uPadR, fr.pr);
      gl.uniform2f(P.U.uShK, shade ? 1 : 0, shade && !shade.air ? 0.3 : 1.5);
      if (shade) { gl.uniform4f(P.U.uShEye, shade.eye[0], shade.eye[1], shade.eye[2], shade.R); shade.map.bind(P.U, GROUND_SAMPLERS.uShad); }
    };
    // the meshes
    if (fr.N.imp > 0) {
      setup(this.mesh);
      gl.activeTexture(gl.TEXTURE0 + FLORA_UNITS.uAtlas); gl.bindTexture(gl.TEXTURE_2D, this.atlas);
      gl.activeTexture(gl.TEXTURE0 + FLORA_UNITS.uSV); gl.bindTexture(gl.TEXTURE_2D, this.svTex);
      let pack = -1;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
      for (const g of fr.N.groups) {
        if (g.pack !== pack) { pack = g.pack; gl.bindVertexArray(this.packs[pack].vao); }
        this.instPointers(g.start * INST * 4);
        gl.drawElementsInstanced(gl.TRIANGLES, g.count, gl.UNSIGNED_INT, g.first * 4, g.n);
        draws++; tris += (g.count / 3) * g.n;
      }
    }
    // the impostors: the near list's, then the far list's
    if (fr.N.nImp > 0 || this.farN > 0) {
      setup(this.imp);
      gl.activeTexture(gl.TEXTURE0 + FLORA_UNITS.uImpC); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.impC);
      gl.activeTexture(gl.TEXTURE0 + FLORA_UNITS.uImpN); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.impN);
      gl.activeTexture(gl.TEXTURE0 + FLORA_UNITS.uSV); gl.bindTexture(gl.TEXTURE_2D, this.svTex);
      gl.uniform4f(this.imp.U.uRange, fr.nearOn ? NEAR_REACH : 0, fr.nearOn ? NEAR_BAND : 1, fr.f1x, FAR_REACH);
      if (fr.N.nImp > 0) {
        gl.bindVertexArray(this.instVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.inst); this.instPointers(fr.N.imp * INST * 4);
        gl.uniform4f(this.imp.U.uFar, 0, 0, 0, 0);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, fr.N.nImp); draws++;
      }
      if (this.farN > 0) {
        gl.bindVertexArray(this.farVao);
        gl.uniform4f(this.imp.U.uFar, fr.fa[0], fr.fa[1], fr.fa[2], 1);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.farN); draws++;
      }
    }
    // the grass
    if (fr.G.n > 0) {
      setup(this.grass);
      gl.uniform4f(this.grass.U.uGrass, GRASS_REACH, 0.42, fr.f1x, 0);
      gl.uniform4fv(this.grass.U.uRing, fr.gnd ? fr.gnd.uni : NO_RINGS);
      gl.activeTexture(gl.TEXTURE0 + FLORA_UNITS.uRingH); gl.bindTexture(gl.TEXTURE_2D, this.ringTex);
      gl.bindVertexArray(this.grassVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, GRASS_BLADES * 3, fr.G.n); draws++;
    }
    gl.bindVertexArray(null);
    this.last = { draws, shipClear: +fr.pc[3].toFixed(2), meshes: fr.N.imp, groups: fr.N.groups.length, imps: fr.N.nImp, far: this.farN, grass: fr.G.n, baked: this.nBaked, total: this.nSV, genBusy: this.genPending, gen: this.A.gen ? this.A.gen.key : null, genMs: this.genMs ? +this.genMs.toFixed(0) : 0, meshTris: tris, ms: +this.flora.stats.ms.toFixed(2), fading: this.flora.stats.fading, farBusy: !!this.flora.far.job };
    return draws;
  }
}

let current = null, brokeGen = -1, stand;
// a system left: the plants' world let go (docs/crash-memory/README.md)
onSystemLeft(() => { if (current) { current.flora.forgetWorld(); current.farBody = null; current.farAnchor = null; current.farN = 0; } });
/** The flora's drawer on the card as it is now, or null: no card, ?flora=0, the files not in yet, or its shaders would not build (the old plants are drawn then). */
export function gpuFlora() {
  if (stand !== undefined) return stand;
  if (!floraWanted() || !gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation || !gpuFeatureOn('ground')) return null;
  const A = floraAssets();
  if (!A) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuFlora(dev, A); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The flora shaders would not build here: the old plants are drawn.', e); return null; }
  }
  return current;
}
/**
 * The flora's drawer with this frame's lists made and sent (gpu-ground-draw.js, before its frame pass), or null: none, or it failed (then it stays off on this card: the old plants are drawn).
 */
export function floraFor(run, o, R, rings = null) {
  const f = gpuFlora();
  if (!f || stand !== undefined) return f;
  try { f.prepare(run, o, R, rings); return f; } catch (e) { current = null; brokeGen = f.gen; console.warn('The flora failed: the old plants are drawn.', e); return null; }
}
/** For the tests: a stand-in (null for none, undefined for the real one). */
export function setGpuFloraForTest(s) { stand = s; }
