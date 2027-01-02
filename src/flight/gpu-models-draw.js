// The models on the graphics card, drawn: the WebGL2 side of gpu-models.js's scene. One program (gpu-models-glsl.js), a
// vertex buffer and a poly-record texture for each mesh (made the first time it's wanted and kept, by mesh id and version),
// one atlas for every texture, and per frame only the instances (a texture a few kilobytes big) and the posed parts of the
// moving ones (a stream). All the models go in ONE pass over one box of the GPU frame (src/render/gpu/frame.js: the
// picture's color and depth as the card holds them, shared with every other pass): the raster up (only if the processor
// drew since), the pass, and nothing back unless the processor needs it. Anything wrong on the way (the card lost, an error) and the raster is as it was, the models
// handed back to the processor to draw the same frame (render-post.js sceneOnCard).
//
// Made on the card context.js keeps (made only once the GPU is chosen), afresh each time the card comes back after a loss;
// built and tried while you're on the GRAPHICS screen choosing it (onWarm), not in the middle of a flight.
import { trackCache, bytesDeep } from '../render/resource-life.js';
import { glassWxNow } from './gpu-wx-ground-glsl.js';
import { emissiveFor } from '../render/emissive.js';
import { gpuDevice, gpuMade, onWarm, gpuFailed, gpuOk, gpuFeatureOn } from '../render/gpu/context.js';
import { SOFTWARE_GPU } from '../render/gpu/choose.js';
import { frameOf, withZ } from '../render/gpu/frame.js';
import { buildProgram } from '../render/gpu/shader-build.js';
import { framePassFs, packOn, packBegin, packEnd } from '../render/gpu/frame-pack.js';
import { diag, diagEvent } from '../render/gpu/diagnostics.js';
import { MODELS_VS, MODELS_FS } from './gpu-models-glsl.js';
import { ModelStore, PAL_ROWS, atlasSizeFor, COST, bakeDynamic, ROW, VERT, SKIN_BLOCK, planScene, MODE, packInstance, instAt, XF_ROWS } from './gpu-models.js';
import { applyClip } from '../render/gpu/clip-plane.js';
import { glError } from '../render/gpu/gl-check.js';
import { queueOf, uploadFrameNo } from '../render/gpu/upload-queue.js';
import { residency } from '../render/gpu/residency.js';
import { stationPrefetchParts } from './drumhd.js';
import { feedOf, markFeed } from './feed-tiles.js';
export { FEED_KEY_ALPHA } from './feed-tiles.js';

/** The shaders' samplers and the units they're bound to. */
export const SAMPLERS = { uPoly: 0, uInst: 1, uAtlas: 2, uRects: 3, uBaseZ: 4, uCorner: 5, uSkin: 6, uXf: 7, uFeed: 8, uIdx: 13, uPal: 14 }; // (uIdx, uPal (13, 14: 9 and 10 are the sky light's, SKY_SAMPLERS; 11 and 12 the ring rocks'): the index atlas and its palettes, gpu-models.js TexAtlas) // (uFeed: the feed's picture, feed-tiles.js)
/** The sky light's (gpu-skylight.js): its nine coefficients (a 2D texture) and its blurred cube (a cube map: a unit of its own, never a 2D texture's). */
export const SKY_SAMPLERS = { uSkySH: 9 };
export const SKY_CUBE_UNIT = 10;
/** The air's own tables, read by the fragment shader for a hull's light in a giant's air (GPU stage 5f): the units gpu-air-draw.js keeps them on, bound again here (no table is sent for a model). */
export const AIR_SAMPLERS = { uNT: 16, uTab: 17, uColD: 18 };
const RECT_W = 4096; // (two texels an atlas entry)
/** The models' atlas's first rows on the card (it is size wide, and grows as its shelves fill: growAtlas). Most systems use a few hundred rows of the 8192; Sol's built drum most of them. */
export const ATLAS_ROWS0 = 1024;
/** The index atlas's first rows (a byte a texel, as wide as the atlas): it grows as the models' atlas does. */
export const INDEX_ROWS0 = 256;
const GL_R8UI = 0x8232, GL_RED_INTEGER = 0x8d94;
/** The ms a frame may spend baking the meshes wanted ahead (prefetchTick). */
export const PREFETCH_MS = 1.5;

export class GpuModels {
  /** On a card (context.js gpuDevice's): its program, its atlas, its frame. Throws where they can't be made. */
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation;
    this.cost = SOFTWARE_GPU.test((dev.probe && dev.probe.renderer) || '') ? COST.software : COST.card;
    /** Texels read by the whole texel (the look); true: bilinear, for textures with more texels than the pixels they cover. */
    this.filtered = false;
    // (Direct3D: the opaque draws' program has one output, the frame's color and depth packed, frame-pack.js; the creatures fading in are blended onto the frame, which an integer target
    // cannot be, so they keep the program as it is: drawn into the color alone, its link's own layout, no second build either)
    this.packed = packOn();
    const made = (fs) => {
      const p = buildProgram(gl, withZ(MODELS_VS, dev.zMode), withZ(fs, dev.zMode), `the models' shader`); // (the warm-up's kicked program where it kicked one: shader-build.js)
      gl.useProgram(p);
      for (const [name, unit] of Object.entries({ ...SAMPLERS, ...AIR_SAMPLERS, ...SKY_SAMPLERS })) gl.uniform1i(gl.getUniformLocation(p, name), unit);
      gl.uniform1i(gl.getUniformLocation(p, 'uSkyCube'), SKY_CUBE_UNIT);
      return [p, Object.fromEntries(['uView', 'uPhA', 'uPhB', 'uMod', 'uT', 'uBase', 'uDyn', 'uSkin0', 'uFilter', 'uU', 'uQE', 'uAL', 'uEm', 'uGlass', 'uFeedP', 'uPs', 'uPsOn', 'uSkyOn', 'uSkyR', 'uSkyU', 'uSkyF', 'uSkyLod'].map((n) => [n, gl.getUniformLocation(p, n)]))];
    };
    [this.prog, this.u] = made(framePassFs(MODELS_FS, this.packed));
    [this.progFade, this.uFade] = this.packed ? made(MODELS_FS) : [this.prog, this.u];
    // the atlas is allocated here, in the warm-up (not at the first model drawn, in the middle of a frame): as big as the card's MAX_TEXTURE_SIZE and its memory allow
    const nav = typeof navigator !== 'undefined' ? navigator : {};
    let size = atlasSizeFor(gl.getParameter(gl.MAX_TEXTURE_SIZE), nav.deviceMemory || 0, typeof location !== 'undefined' ? location.search : '');
    for (;;) {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.getError();
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, size, Math.min(size, ATLAS_ROWS0)); // (the rows the shelves reach, not the whole square: it grows as they fill, growAtlas)
      const err = gl.getError();
      if (!err) { this.atlas = t; this.atlasRows = Math.min(size, ATLAS_ROWS0); break; }
      gl.deleteTexture(t);
      diagEvent(`the models' atlas of ${size} x ${size} could not be allocated (GL error 0x${err.toString(16)})`);
      if (size <= 2048 || gl.isContextLost()) throw new Error(`the models' atlas could not be allocated (GL error 0x${err.toString(16)})`);
      size >>= 1;
    }
    diag.atlas = { size, rows: this.atlasRows, bytesMB: Math.round(size * this.atlasRows * 4 / 1048576), maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) };
    diagEvent(`the models' atlas: ${size} wide, ${this.atlasRows} rows on the card so far (${diag.atlas.bytesMB} MB)`);
    this.store = new ModelStore(undefined, size);
    this.atlasRes = residency.add('models atlas', { category: 'textures', bytes: size * this.atlasRows * 4, pinned: true });
    // the index atlas and its palettes (gpu-models.js TexAtlas: a texture kept as palette indices, the built models' baked atlases, read as the same colors for a quarter of the memory)
    this.idxTex = gl.createTexture(); this.idxRows = Math.min(size, INDEX_ROWS0);
    gl.bindTexture(gl.TEXTURE_2D, this.idxTex); gl.texStorage2D(gl.TEXTURE_2D, 1, GL_R8UI, size, this.idxRows); this.nearest(gl.TEXTURE_2D);
    this.palTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.palTex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 256, PAL_ROWS); this.nearest(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.idxRes = residency.add('models index atlas', { category: 'textures', bytes: size * this.idxRows + 256 * PAL_ROWS * 4, pinned: true });
    this.store.atlas.indexed = true;
    trackCache('models (gpu-models-draw.js)', () => { const A = this.store.atlas; let bytes = 0; for (const e of A.entries) bytes += bytesDeep(e.tex, 1); for (const m of this.store.meshes.values()) bytes += bytesDeep(m, 1); return { n: this.store.meshes.size, cap: this.store.cap, atlasEntries: A.entries.length, atlasRow: A.y, atlasSize: A.size, atlasRowsOnCard: this.atlasRows, atlasFull: A.full, bytes }; });
    this.meshes = new Map(); // a mesh's id -> { version, vao, vbo, tex, keys, deps, ready }
    // (the uploads spread over frames, src/render/gpu/upload-queue.js: a new mesh's buffer and table and the atlas's new textures go up a few MB a frame; a mesh is drawn
    // only once all of it is in, or finished at once when a frame must draw it; the stations' LODs and hangar are baked and sent ahead, while still far: prefetchStation)
    this.queue = queueOf(gl); this.atlasSeq = 0; this.atlasWait = new Set(); this.atlasKeyOf = new WeakMap(); this.pre = { want: [], job: null, seen: new Set() };
    this.store.card = this; // (gpu-models.js planScene asks it what is ready, and hands it the stations to make ready)
    this.inst = null; this.instRows = 0;
    this.skinTex = null; this.skinRows = 0; // (the posed creatures' blocks, gpu-skin.js)
    this.dyn = null;
    // the Beetle's moving parts' poses (F_XF): a row an instance, ROW texels wide; XF_ROWS rows, written each frame it is on
    this.xfTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.xfTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, ROW, XF_ROWS);
    this.nearest(gl.TEXTURE_2D);
    this.atlasSent = 0; this.rects = null; // (this.atlas: made above)
    /** What the last frame did: meshes uploaded, instances, polygons, posed polygons. */
    this.last = { uploads: 0, instances: 0, dyn: 0, bytes: 0, draws: 0 };
    this.uploads = { meshes: 0, atlas: 0, bytes: 0 };
  }
  /** The shared GPU frame (src/render/gpu/frame.js): every pass of the card draws into it. */
  get frame() { return frameOf(this.dev); }
  nearest(target) {
    const gl = this.gl;
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(target, k, v);
  }
  /** A float table texture (RGBA32F, ROW wide, rows high) with data in it. */
  table(data, rows) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, ROW, rows);
    this.nearest(gl.TEXTURE_2D);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ROW, rows, gl.RGBA, gl.FLOAT, data);
    return t;
  }
  /** A vertex array over a vertex buffer: point, texel, polygon, instance. */
  vertexArray(verts, usage, sized = false) {
    const gl = this.gl, vao = gl.createVertexArray(), vbo = gl.createBuffer(), S = VERT * 4;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, sized ? verts.byteLength : verts, usage); // (sized: the storage only, its bytes sent by the upload queue)
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, S, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, S, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, S, 20);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, S, 24);
    gl.bindVertexArray(null);
    return { vao, vbo };
  }
  /** A mesh's buffers on the card: made the first time it's drawn, again if its version moved on. */
  meshOf(entry, priority = 0) {
    let g = this.meshes.get(entry.id);
    if (g && g.version === entry.version) { if (g.res) g.res.touch(); return g; }
    const gl = this.gl, q = this.queue || (this.queue = queueOf(gl)); // (made in the constructor; a stand-in object without it gets the context's)
    if (!this.atlasWait) { this.atlasWait = new Set(); this.atlasKeyOf = new WeakMap(); }
    if (g) this.dropMesh(g);
    const rows = Math.ceil(entry.table.length / (ROW * 4));
    // (the storage made now, its bytes queued: the buffer through COPY_WRITE_BUFFER, the table a few rows a chunk; keyed by id and version)
    const va = this.vertexArray(entry.verts, gl.STATIC_DRAW, true), tex = gl.createTexture(), kv = `mesh:${entry.id}:${entry.version}:v`, kt = `mesh:${entry.id}:${entry.version}:t`;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, ROW, rows);
    this.nearest(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D, null);
    q.buffer(gl, { key: kv, buf: va.vbo, data: entry.verts, priority });
    q.texture2D(gl, { key: kt, tex, w: ROW, h: rows, format: gl.RGBA, type: gl.FLOAT, data: entry.table, priority });
    g = { version: entry.version, ...va, tex, n: entry.nVerts, keys: [kv, kt], deps: this.depsOf(entry), ready: false };
    if (entry.skin) g.corner = this.table(entry.skin.corners, entry.skin.rows); // (a creature the card poses: its corners' rest points, bones and morph deltas, once)
    this.meshes.set(entry.id, g);
    const bytes = entry.verts.byteLength + entry.table.byteLength + (entry.skin ? entry.skin.bytes : 0);
    // (the card copy registered: one not wanted for a while, past the meshes' budget, is let go; the store keeps its baked arrays, so it is queued again when next wanted: residency.js)
    const id = entry.id, cardBytes = entry.verts.byteLength + ROW * rows * 16 + (entry.skin ? entry.skin.bytes : 0);
    g.res = residency.add(`models mesh (${entry.kind || 'poly'})`, { category: 'meshes', bytes: cardBytes, evict: () => { if (this.meshes.get(id) === g) { this.dropMesh(g); this.meshes.delete(id); } } });
    this.uploads.meshes++; this.last.uploads++; this.uploads.bytes += bytes; this.last.bytes += bytes;
    return g;
  }
  /**
   * The atlas textures a mesh reads that are still on their way (their queue keys): its polygons' textures found as writeRecord finds them (gpu-models.js: a
   * station's by name, a hull's levels, one texture). A mesh with no polygon list (a track's part): every texture still on its way.
   */
  depsOf(entry) {
    const q = this.queue;
    if (!entry.polys) return [...this.atlasWait].filter((k) => q.waiting(k));
    if (!this.atlasWait.size) return [];
    const A = this.store.atlas, env = this.store.env;
    const seen = new Set(), out = new Set();
    for (const p of entry.polys) {
      const t = p.tex;
      if (!t || seen.has(t)) continue;
      seen.add(t);
      for (const k of typeof t === 'string' ? [env.stationTex && env.stationTex[t]] : [t.mips, t]) {
        const i = k ? A.byTex.get(k) : undefined;
        if (i === undefined) continue;
        for (let j = 0, n = Array.isArray(k) ? k.length : 1; j < n; j++) { const key = this.atlasKeyOf.get(A.entries[i + j]); if (key && q.waiting(key)) out.add(key); }
      }
    }
    return [...out];
  }
  /** Whether a mesh's card copy is all in: its buffer, its table and the atlas textures that were on their way when it was made. */
  meshReady(g) {
    if (!g.keys || g.ready) return true;
    const q = this.queue;
    return (g.ready = g.keys.every((k) => q.ready(k)) && g.deps.every((k) => q.ready(k)));
  }
  /** A mesh this frame must draw: whatever of it is still waiting sent now (the old way: never a half-sent mesh drawn). */
  finishMesh(g) {
    if (this.meshReady(g)) return false;
    for (const k of g.deps) this.queue.finish(k);
    for (const k of g.keys) this.queue.finish(k);
    g.ready = true; this.last.finished = (this.last.finished || 0) + 1; this.uploads.late = (this.uploads.late || 0) + 1;
    return true;
  }
  /** Whether the mesh under `label` (a store label: gpu-models.js planScene) is baked and all on the card: drawable without waiting. */
  readyMesh(label) {
    const e = this.store.meshes.get(label), g = this.meshes.get(label);
    return !!(e && g && g.version === e.version && this.meshReady(g));
  }
  /** A mesh wanted soon ({ label, src, kind }): baked a slice a frame and sent through the queue (prefetchTick), ahead of its first draw. */
  wantMesh(part) {
    if (this.pre.seen.has(part.label) || this.readyMesh(part.label)) return;
    this.pre.seen.add(part.label); this.pre.want.push(part);
  }
  /** A station of the scene in preloadStation's range (gpu-models.js planScene): its LODs and hangar, coarsest first, made ready on the card ahead of their first draw. */
  prefetchStation(st) {
    const parts = st && stationPrefetchParts(st.type);
    if (parts) for (const p of parts) this.wantMesh(p);
    this.prefetchFrame(); // (it goes on while the station is a speck and the pass draws nothing: not only in a frame that draws)
  }
  /** The frame's slice of the meshes wanted ahead and the queue's share, once a frame (whichever comes first: a station handed over, or the pass's draw). */
  prefetchFrame() {
    const f = uploadFrameNo();
    if (f && this.preFrame === f) return;
    this.preFrame = f;
    if (this.dev && (this.dev.lost || this.dev.generation !== this.gen)) return;
    if (this.gl.isContextLost && this.gl.isContextLost()) return;
    this.prefetchTick();
    this.queue.pump();
  }
  /** A frame's share of the meshes wanted ahead: baking a slice at a time (store.meshJob) for up to PREFETCH_MS, then the baked mesh's card copy queued at a low priority. */
  prefetchTick() {
    const P = this.pre, t0 = performance.now();
    while (performance.now() - t0 < PREFETCH_MS && (P.job || P.want.length)) {
      if (!P.job) {
        const part = P.want.shift();
        const e = this.store.meshes.get(part.label);
        if (e && e.src === part.src) { this.sendAtlas(); this.meshOf(e, 5); P.seen.delete(part.label); continue; }
        P.job = { part, gen: this.store.meshJob(part.label, part.src, part.kind, 300) };
      }
      const r = P.job.gen.next();
      if (r.done) { this.sendAtlas(); this.meshOf(r.value, 5); P.seen.delete(P.job.part.label); P.job = null; }
    }
  }
  /**
   * The atlas's shelves have reached past the rows on the card: a taller texture (`need` rounded up to 1,024 rows and at least a quarter more, at most the square), the old rows copied
   * into it on the card (copyTexSubImage2D from a framebuffer over the old: no readback, the same texels), the uploads still on their way to the old one sent to the
   * new one instead, and the old one let go. A card that cannot give the rows reports GL_OUT_OF_MEMORY at the pass's own error check after the draw (glError), as
   * the full square made at the warm-up would have; `?atlas=4096` (or 2048) caps the rows as it caps the square.
   */
  growAtlas(need) { return this.growRows('atlas', 'atlasRows', gl => gl.RGBA8, 4, need, this.atlasRes, 'models\' atlas'); }
  /** The index atlas's rows grown as growAtlas grows the atlas's (the same copy on the card; bytes, R8UI). */
  growIndex(need) { return this.growRows('idxTex', 'idxRows', () => GL_R8UI, 1, need, this.idxRes, 'index atlas', 256 * PAL_ROWS * 4); }
  growRows(texKey, rowsKey, fmtOf, bpt, need, res, what, extra = 0) {
    const gl = this.gl, A = this.store.atlas, W = A.size, old = this[texKey], oldRows = this[rowsKey] || W;
    const step = 1024, rows = Math.min(W, Math.ceil(Math.max(need, oldRows * 1.25) / step) * step); // (the rows the shelves reach, rounded up to 1024 and at least a quarter more: a few copies on the way, not the doubling's overshoot)
    if (rows <= oldRows) return false;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, fmtOf(gl), W, rows); // (no getError here, the frame's budget of them holds: a card out of memory shows at the pass's own check after its draw, glError, and the pass fails over as for any error)
    this.nearest(gl.TEXTURE_2D);
    const rd = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, old, 0);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, W, oldRows);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, rd);
    gl.deleteFramebuffer(fb);
    gl.bindTexture(gl.TEXTURE_2D, null);
    for (const j of this.queue.jobs) if (j.tex === old) j.tex = t; // (what was still to be sent goes into the new rows' texture; what was sent is in the copy)
    gl.deleteTexture(old);
    this[texKey] = t; this[rowsKey] = rows;
    if (res) res.setBytes(W * rows * bpt + extra);
    if (texKey === 'atlas') diag.atlas = { ...(diag.atlas || {}), rows, bytesMB: Math.round(W * rows * 4 / 1048576) };
    diagEvent(`the ${what} grew to ${rows} rows (${Math.round(W * rows * bpt / 1048576)} MB)`);
    this.atlasGrew = (this.atlasGrew || 0) + 1;
    return true;
  }
  dropMesh(g) { const gl = this.gl; if (g.res) { g.res.drop(); g.res = null; } if (g.keys) for (const k of g.keys) this.queue.cancel(k); gl.deleteVertexArray(g.vao); gl.deleteBuffer(g.vbo); gl.deleteTexture(g.tex); if (g.corner) gl.deleteTexture(g.corner); }
  /** The atlas's new textures up, and its rectangle table. */
  sendAtlas(now = false) {
    const gl = this.gl, A = this.store.atlas;
    if (!this.rects) {
      gl.bindTexture(gl.TEXTURE_2D, this.atlas);
      this.nearest(gl.TEXTURE_2D);
      this.rects = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.rects);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, RECT_W, 1);
      this.nearest(gl.TEXTURE_2D);
    }
    // a live texture (a cockpit's screen, drawn again every frame): sent again when its rev has moved on
    const live = A.entries.filter((e) => e.tex.live && e.rev !== (e.tex.rev | 0) && !A.pending.includes(e));
    if (live.length) {
      gl.bindTexture(gl.TEXTURE_2D, this.atlas);
      for (const e of live) { const d = e.tex.data; e.rev = e.tex.rev | 0; gl.texSubImage2D(gl.TEXTURE_2D, 0, e.x, e.y, e.w, e.h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(d.buffer, d.byteOffset, d.byteLength)); }
      this.uploads.live = (this.uploads.live || 0) + live.length;
    }
    // (the table goes up again with new textures, or when the feed's entry changes: the feed's mark rides in it, feed-tiles.js)
    const mark = `${this.feedNow ? this.feedNow.index : -1}|${A.entries.length}`;
    if (!A.pending.length && mark === this.rectsMark) return;
    // (the new textures queued, a few rows a chunk (upload-queue.js); `now`: sent at once, for what this frame draws straight after, the posed polygons')
    for (const k of this.atlasWait) if (this.queue.ready(k)) this.atlasWait.delete(k);
    { let need = 0, needIx = 0; for (const e of A.pending) if (e.indexed) needIx = Math.max(needIx, e.y + e.h); else need = Math.max(need, e.y + e.h); if (need > (this.atlasRows || A.size)) this.growAtlas(need); if (needIx > (this.idxRows || A.size)) this.growIndex(needIx); }
    if (A.palPending && A.palPending.length) { // (a new palette's row: 256 colors, a kilobyte, sent at once)
      gl.bindTexture(gl.TEXTURE_2D, this.palTex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      for (const { row, pal } of A.palPending) { const b = new Uint8Array(1024); for (let i = 0, n = Math.min(256, pal.length / 3); i < n; i++) { b[i * 4] = pal[i * 3]; b[i * 4 + 1] = pal[i * 3 + 1]; b[i * 4 + 2] = pal[i * 3 + 2]; b[i * 4 + 3] = 255; } gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, b); }
      A.palPending.length = 0;
    }
    for (const e of A.pending) {
      const key = `atlas:${this.atlasSeq++}`;
      if (e.indexed) this.queue.texture2D(gl, { key, tex: this.idxTex, x: e.x, y: e.y, w: e.w, h: e.h, format: GL_RED_INTEGER, type: gl.UNSIGNED_BYTE, data: e.tex.idx, priority: 1 }); // (its indices, a byte a texel: never its words)
      else { const d = e.tex.data; this.queue.texture2D(gl, { key, tex: this.atlas, x: e.x, y: e.y, w: e.w, h: e.h, format: gl.RGBA, type: gl.UNSIGNED_BYTE, data: new Uint8Array(d.buffer, d.byteOffset, d.byteLength), priority: 1 }); }
      const d = e.indexed ? e.tex.idx : e.tex.data;
      this.atlasKeyOf.set(e, key);
      if (now) this.queue.finish(key); else this.atlasWait.add(key);
      this.uploads.bytes += d.byteLength; if (this.last) this.last.bytes += d.byteLength;
    }
    this.uploads.atlas += A.pending.length;
    A.pending.length = 0;
    if (A.entries.length * 2 > RECT_W) throw new Error('the models\' atlas has more textures than the table holds');
    gl.bindTexture(gl.TEXTURE_2D, this.rects);
    const r = markFeed(A.rects(), this.feedNow); // (the feed's entry marked: the shader shows its picture there, feed-tiles.js)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, A.entries.length * 2, 1, gl.RGBA, gl.FLOAT, r);
    this.rectsMark = mark;
  }
  /** The instance table up (grown as needed). */
  sendInstances(plan) {
    const gl = this.gl, rows = Math.ceil(plan.inst.length / (ROW * 4));
    if (!this.inst || rows > this.instRows) {
      if (this.inst) gl.deleteTexture(this.inst);
      this.instRows = Math.max(rows, 8);
      this.inst = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.inst);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, ROW, this.instRows);
      this.nearest(gl.TEXTURE_2D);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.inst);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ROW, rows, gl.RGBA, gl.FLOAT, plan.inst);
  }
  /** The posed creatures' blocks up (plan.skin.data: a block a creature, gpu-skin.js; the table grown as needed): about a kilobyte a creature. */
  sendSkins(plan) {
    const gl = this.gl, rows = Math.ceil(plan.skin.data.length / (ROW * 4));
    if (!this.skinTex || rows > this.skinRows) {
      if (this.skinTex) gl.deleteTexture(this.skinTex);
      this.skinRows = Math.max(rows, 2);
      this.skinTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.skinTex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, ROW, this.skinRows);
      this.nearest(gl.TEXTURE_2D);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.skinTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ROW, rows, gl.RGBA, gl.FLOAT, plan.skin.data);
    this.uploads.skins = (this.uploads.skins || 0) + 1; this.last.skinBytes = plan.skin.n * SKIN_BLOCK.texels * 16;
  }
  /**
   * A scene (gpu-models.js planScene's) drawn into the raster R: true once it's in; false, with R untouched, where the
   * card is lost or anything failed (counted: three in a row and the GPU is off until a reload, context.js), for the
   * processor to draw it instead.
   */
  drawScene(R, plan, o) {
    if (this.dev.lost || this.dev.generation !== this.gen || this.gl.isContextLost()) return false;
    try {
      if (!this.draw(R, plan)) { this.frame.recover(R); return false; }
      gpuOk();
      return true;
    } catch (e) {
      this.frame.recover(R);
      gpuFailed(e);
      return false;
    }
  }
  /** drawScene's work: throws on an error, false where the card was lost on the way. */
  draw(R, plan) {
    const gl = this.gl, F = frameOf(this.dev), S = this.store, u = this.u;
    this.last = { uploads: 0, instances: plan.n, dyn: plan.dyn.length, bytes: 0, draws: plan.draws.length };
    F.size(R.w, R.h);
    this.feedNow = feedOf(S.atlas, this.dev); // (the Beetle's aft camera: its picture read by this pass where its tile has the key, feed-tiles.js; nothing drawn into the atlas)
    // meshes, textures and instances: the meshes wanted ahead a slice further on, the atlas's new textures and the new meshes queued, this frame's share sent,
    // and anything this frame draws that is still waiting sent now (never a half-sent mesh drawn)
    this.prefetchFrame();
    this.sendAtlas();
    const tUp = performance.now(), gm = plan.draws.map((d) => this.meshOf(d.entry));
    if (plan.preload) for (const e of plan.preload) this.meshOf(e); // (a .glb set's chunks queued ahead of being drawn, within the upload queue's budget: src/models/glb/view.js)
    this.queue.pump();
    for (const g of gm) this.finishMesh(g);
    for (const g of gm) if (g && !g.drawnOnce) { g.drawnOnce = true; this.drawnCount = (this.drawnCount || 0) + 1; } // (models drawn for the first time: what the error check below follows, not the prefetched ones)
    this.last.uploadMs = +(performance.now() - tUp).toFixed(3); // (the meshes' first uploads this frame, the processor's side of them)
    if (S.evicted) { for (const id of S.evicted) { const g = this.meshes.get(id); if (g) { this.dropMesh(g); this.meshes.delete(id); } } S.evicted = null; }
    if (S.droppedTrack) { for (const id of S.droppedTrack) { const g = this.meshes.get(id); if (g) { this.dropMesh(g); this.meshes.delete(id); } } S.droppedTrack = null; } // (a race's track that is over: its parts let go)
    this.sendAtlas();
    this.sendInstances(plan);
    if (plan.skin) this.sendSkins(plan);
    let dyn = null;
    if (!plan.dyn.length && this.dyn) { this.dropMesh(this.dyn); this.dyn = null; this.dynKey = null; } // (nothing posed now: the last frame's posed polygons are not drawn again)
    // (the same polygons in the same slots as the frame before, as the Beetle's doors and wheels held where they are: the card's copy is kept, not baked and sent again)
    const idOf = (d) => d.p || d.xf; // (a polygon, or a posed one: its rest shape and map, which the Beetle's rig keeps the same while its state does not move)
    const same = plan.dyn.length && this.dyn && this.dynKey && this.dynKey.length === plan.dyn.length && plan.dyn.every((d, i) => idOf(d) && idOf(d) === this.dynKey[i].p && d.slot === this.dynKey[i].slot);
    if (plan.dyn.length && !same) {
      this.dynKey = plan.dyn.every((d) => idOf(d)) ? plan.dyn.map((d) => ({ p: idOf(d), slot: d.slot })) : null;
      dyn = bakeDynamic(plan.dyn, S.env, { scratch: true }); // (its arrays kept between frames: sent up below, at once)
      this.sendAtlas(true); // (a posed polygon may bring a texture of its own: sent now, it is drawn this frame)
      { // (and the textures the posed polygons read that are still on their way, sent now: their rest polygons', a creature's mesh's; one without polygons to look at, all of them)
        const dp = []; let all = false;
        for (const d of plan.dyn) { if (d.p || d.xf) dp.push(d.p || d.xf.p); else if (d.skin) { if (d.skin.entry && d.skin.entry.polys) for (const q of d.skin.entry.polys) dp.push(q); else all = true; } }
        for (const k of all ? [...this.atlasWait] : this.depsOf({ polys: dp })) this.queue.finish(k);
      }
      const rows = Math.ceil(dyn.table.length / (ROW * 4));
      if (this.dyn && this.dyn.cap >= rows && this.dyn.vbo) {
        // (the stream's buffer and record table are kept and written over (the buffer orphaned): no object made and let go of each frame it moves)
        gl.bindBuffer(gl.ARRAY_BUFFER, this.dyn.vbo); gl.bufferData(gl.ARRAY_BUFFER, dyn.verts, gl.STREAM_DRAW); gl.bindBuffer(gl.ARRAY_BUFFER, null);
        gl.bindTexture(gl.TEXTURE_2D, this.dyn.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ROW, rows, gl.RGBA, gl.FLOAT, dyn.table);
        this.dyn.n = dyn.nVerts;
      } else {
        if (this.dyn) { this.dropMesh(this.dyn); this.dyn = null; }
        const cap = Math.ceil(rows * 1.5), va = this.vertexArray(dyn.verts, gl.STREAM_DRAW);
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, ROW, cap);
        this.nearest(gl.TEXTURE_2D);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ROW, rows, gl.RGBA, gl.FLOAT, dyn.table);
        this.dyn = { ...va, tex: t, n: dyn.nVerts, cap };
      }
    }
    F.begin(plan.box, null, R); // (the raster up first if the processor drew since; what the other passes left on the card is read where it is)
    const bind = (unit, tex) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); };
    const SK = plan.sky && plan.sky.G && plan.sky.G.ready ? plan.sky : null; // (the sky light: render-post.js skylightOf; its cube and nine on the card, gpu-skylight.js)
    const skyOn = SK ? (SK.level > 1 && SK.G.shineMade ? 2 : 1) : 0;
    this.last.sky = skyOn;
    // (the frame's uniforms on each program the pass draws with: the packed one's, and the fading creatures' where packing is on)
    for (const [prog, u, first] of this.packed ? [[this.progFade, this.uFade, false], [this.prog, this.u, true]] : [[this.prog, this.u, true]]) {
      gl.useProgram(prog); applyClip(gl, prog, 'models'); // (the water reflection's clip: zeros but in the reflected view, clip-plane.js)
      gl.uniform4f(u.uView, R.w, R.h, R.focal, 0);
      gl.uniform4f(u.uPhA, plan.phases.ph[0], plan.phases.ph[1], plan.phases.ph[2], plan.phases.ph[3]);
      gl.uniform4f(u.uPhB, plan.phases.ph[4], plan.phases.ph[5], plan.phases.ph[6], plan.phases.ph[7]);
      gl.uniform4f(u.uMod, plan.phases.mod[0], plan.phases.mod[1], plan.phases.mod[2], plan.phases.mod[3]);
      gl.uniform1f(u.uT, plan.phases.t);
      gl.uniform1f(u.uFilter, this.filtered ? 1 : 0);
      { const g = glassWxNow(); gl.uniform4f(u.uGlass, g[0], g[1], g[2], g[3]); } // (the weather's drops on glass: gpu-wx-ground-glsl.js; zeros in clear dry weather)
      { const hdr = F.colorMode === 'hdr' && !this.warming; gl.uniform4f(u.uEm, emissiveFor('lamp', hdr), emissiveFor('beacon', hdr), emissiveFor('screen', hdr), emissiveFor('station', hdr)); }
      { const P = plan.ps || PS_NONE; gl.uniform4fv(u.uPs, P); gl.uniform1f(u.uPsOn, P[7] > 0.5 || P[15] > 0.5 || SK ? 1 : 0); } // (planetshine: render-post.js planetshineOf, planetshine.js psUniforms; none: all 0; the factor is the sky light's too)
      gl.uniform1i(u.uSkyOn, skyOn);
      if (SK) {
        gl.uniform3fv(u.uSkyR, SK.r); gl.uniform3fv(u.uSkyU, SK.u); gl.uniform3fv(u.uSkyF, SK.f); gl.uniform1f(u.uSkyLod, SK.G.levels - 1);
        bind(SKY_SAMPLERS.uSkySH, SK.G.sh);
        gl.activeTexture(gl.TEXTURE0 + SKY_CUBE_UNIT); gl.bindTexture(gl.TEXTURE_CUBE_MAP, SK.G.shine);
      }
      bind(SAMPLERS.uIdx, this.idxTex); bind(SAMPLERS.uPal, this.palTex); // (the index atlas and its palettes: bound every frame, another pass may have left a float texture on these units)
      bind(SAMPLERS.uInst, this.inst); bind(SAMPLERS.uAtlas, this.atlas); bind(SAMPLERS.uRects, this.rects); bind(SAMPLERS.uBaseZ, F.read().z);
      if (plan.skin) { bind(SAMPLERS.uSkin, this.skinTex); gl.uniform1i(u.uSkin0, plan.skin.first); }
      { const fp = this.feedNow && this.feedNow.pic; bind(SAMPLERS.uFeed, fp ? fp.tex : this.atlas); gl.uniform2i(u.uFeedP, fp ? fp.w : 0, fp ? fp.h : 0); if (fp && first) this.last.feeds = 1; } // (no feed: a texture bound all the same, never read; before uXf's: the poses' rows below go up to the texture on the unit left active)
      bind(SAMPLERS.uXf, this.xfTex);
      if (plan.xf && first) {
        // (a row an instance, each as wide as what it holds: the Beetle's whole row, an animal's few dozen texels)
        plan.xf.slice(0, XF_ROWS).forEach((r, i) => { gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, i, r.length / 4, 1, gl.RGBA, gl.FLOAT, r); this.last.bytes += r.byteLength; });
      }
      // a giant's air (plan.airLight, render-post.js airLightOf): the frame's block, the eye's place and the bolts as uniforms, the air's tables on their units (bound, not sent)
      const AL = plan.airLight;
      if (AL) {
        gl.uniform4fv(u.uU, AL.frame); gl.uniform4fv(u.uQE, AL.qe); gl.uniform4fv(u.uAL, AL.al);
        gl.activeTexture(gl.TEXTURE0 + AIR_SAMPLERS.uNT); gl.bindTexture(gl.TEXTURE_3D, AL.GA.nt); bind(AIR_SAMPLERS.uTab, AL.GA.tab.t); bind(AIR_SAMPLERS.uColD, AL.GA.colD.t);
      }
    }
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.GREATER); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    let faded = false, uu = this.u;
    if (this.packed) { gl.useProgram(this.progFade); gl.uniform1i(this.uFade.uDyn, 0); gl.useProgram(this.prog); packBegin(F); }
    gl.uniform1i(uu.uDyn, 0);
    plan.draws.forEach((d, i) => {
      const g = gm[i];
      if (d.faded && !faded) {
        // (the creatures coming out of the haze, after the rest: mixed in by their share, the frame's depth left as it was)
        faded = true;
        if (this.packed) { packEnd(F); gl.useProgram(this.progFade); uu = this.uFade; } // (the opaque ones into the slot first, then these blended onto it)
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
        gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      }
      bind(SAMPLERS.uPoly, g.tex);
      if (g.corner) bind(SAMPLERS.uCorner, g.corner);
      gl.bindVertexArray(g.vao);
      gl.uniform1i(uu.uBase, d.first);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, g.n, d.count);
    });
    if (faded) { gl.disable(gl.BLEND); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); }
    if (this.dyn) {
      if (this.packed && faded) { gl.useProgram(this.prog); uu = this.u; packBegin(F); }
      bind(SAMPLERS.uPoly, this.dyn.tex);
      gl.bindVertexArray(this.dyn.vao);
      gl.uniform1i(uu.uDyn, 1); gl.uniform1i(uu.uBase, 0);
      gl.drawArrays(gl.TRIANGLES, 0, this.dyn.n);
    }
    if (this.packed && (!faded || this.dyn)) packEnd(F);
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    bind(SAMPLERS.uBaseZ, null); // (the frame's depth let go of: the next pass draws into it)
    bind(SAMPLERS.uFeed, null); // (the feed's picture let go of: the feed's own frame draws into it next)
    F.commit();
    if (gl.isContextLost()) return false;
    if (!F.end(R, plan.box)) return false;
    const err = glError(this, gl, `${F.w}x${F.h}|${this.drawnCount || 0}`); // (a model drawn for the first time: checked again; meshes prefetched ahead don't count, so a station streaming in doesn't ask the card for errors every frame)
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the models`);
    return true;
  }
  /**
   * The shader built and tried (the first draw is when a browser really builds it): one lit triangle drawn into a
   * small picture and what comes back checked. Throws where it won't build or gives back the wrong pixel.
   */
  warm() {
    const w = 8, R = { w, h: w, focal: w, buf: new ArrayBuffer(w * w * 4), depth: new Float32Array(w * w) };
    const poly = { pts: [[-1, -1, 2], [1, -1, 2], [0, 1, 2]], n: null, c: [200, 40, 20], kind: 'lamp' };
    const E = this.store.mesh('warm', [poly]);
    const I = { mode: MODE.model, q: [0, 0, 0], rows: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], L: [0, 0, 1], U: [0, 0, 1], sun: 1, top: 0, amb: 0.14, env: 1, sc: 1, thrust: 0, charge: 0, dm: 2, fineAt: 4000, gear: 1, dark: 0, pad: -1, lights: 1, excl: 0, inside: 0, front: 0, tint: [0, 0, 0] };
    const plan = planFromInstances(this.store, E, I, R);
    this.warming = true; // (the test polygon is a lamp, and its exact color is checked: no float frame's brightening)
    try { if (!this.draw(R, plan)) throw new Error('the card was lost while its shader was tried'); } finally { this.warming = false; }
    const k = (w / 2) * w + w / 2, c = [...new Uint8Array(R.buf).slice(k * 4, k * 4 + 4)];
    if (c.join() !== '200,40,20,255' || Math.abs(R.depth[k] - 0.5) > 1e-6) throw new Error(`the models' shader gave back ${c} / ${R.depth[k]}, not 200,40,20,255 / 0.5`);
    this.frame.where = 'cpu';
    this.frame.release();
  }
}

/** A plan of one mesh and one instance (the warm-up's). */
export function planFromInstances(store, entry, I, R) {
  const view = { W: R.w, H: R.h, FOCAL: R.focal };
  const inst = new Float32Array(ROW * 4);
  return { view, t: 0, draws: [{ entry, first: 0, count: 1 }], inst: packOne(I, inst), n: 1, dyn: [], box: [0, 0, R.w - 1, R.h - 1], polys: 1, px: R.w * R.h, cpu: [], on: [], phases: { ph: [0, 0, 0, 0, 0, 0, 0, 0], mod: [0, 0, 0, 0], t: 0 } };
}
/** No planetshine: the uniforms all 0. */
const PS_NONE = new Float32Array(16);
function packOne(I, out) { packInstance(I, out, instAt(0)); return out; }

let current = null, stand = undefined, brokeGen = -1;
/**
 * The models' drawer on the card as it is now (one a card, made again once it's back after a loss), or null: no card
 * made (RENDERER on SOFTWARE), it's lost, or its shader would not build here (the processor draws the models, and the
 * worlds and the holes stay on the card). Never makes a card itself.
 */
export function gpuModels() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation || !gpuFeatureOn('models')) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuModels(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The models\' shader would not build here: the processor draws the models.', e); return null; }
  }
  return current;
}
/** For the tests: a stand-in for the drawer (its cost and drawScene(R, plan, o)), null for none, undefined for the real one again. */
export function setGpuModelsForTest(s) { stand = s; }
/** Whether the models' shader failed to build on a card's generation (the models only are lost). */
export const modelsBroken = (generation) => brokeGen === generation;

/**
 * Built and tried as the GPU is first chosen on a card (context.js gpuDecide), apart from the worlds': a shader that won't
 * build here, or a card that gives back the wrong pixel, is only the models lost (the processor draws them), never the GPU.
 */
export function warmModels(dev) {
  try { const g = new GpuModels(dev); g.warm(); current = g; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The models\' shader would not build here: the processor draws the models.', e); throw e; }
}
onWarm(warmModels, 'models', { heavy: true }); // (heavy: the atlas's 256 MB and the shader; left on the processor, not kept, when the warm-up's whole time is used up before its turn)
export { planScene };
