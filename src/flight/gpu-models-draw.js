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
import { emissiveFor } from '../render/emissive.js';
import { gpuDevice, gpuMade, onWarm, gpuFailed, gpuOk, gpuFeatureOn } from '../render/gpu/context.js';
import { SOFTWARE_GPU } from '../render/gpu/choose.js';
import { frameOf, withZ } from '../render/gpu/frame.js';
import { diag, diagEvent } from '../render/gpu/diagnostics.js';
import { MODELS_VS, MODELS_FS } from './gpu-models-glsl.js';
import { ModelStore, atlasSizeFor, COST, bakeDynamic, ROW, VERT, SKIN_BLOCK, planScene, MODE, packInstance, instAt, XF_ROWS } from './gpu-models.js';
import { glError } from '../render/gpu/gl-check.js';

/** The shaders' samplers and the units they're bound to. */
export const SAMPLERS = { uPoly: 0, uInst: 1, uAtlas: 2, uRects: 3, uBaseZ: 4, uCorner: 5, uSkin: 6, uXf: 7 };
/** The air's own tables, read by the fragment shader for a hull's light in a giant's air (GPU stage 5f): the units gpu-air-draw.js keeps them on, bound again here (no table is sent for a model). */
export const AIR_SAMPLERS = { uNT: 16, uTab: 17, uColD: 18 };
const RECT_W = 4096; // (two texels an atlas entry)
/** The units the feed tiles' pass reads its two textures on (none the models' pass keeps a table on). */
const FEED_UNITS = { label: 9, pic: 10 };
/** The alpha (of 255) a live texture's texel has where its feed's picture shows (roverscreens.js FEED_KEY). */
export const FEED_KEY_ALPHA = 1;

function shader(gl, type, src, mode) {
  const s = gl.createShader(type);
  gl.shaderSource(s, withZ(src, mode));
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the models' shader: ${gl.getShaderInfoLog(s)}`);
  return s;
}

export class GpuModels {
  /** On a card (context.js gpuDevice's): its program, its atlas, its frame. Throws where they can't be made. */
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation;
    this.cost = SOFTWARE_GPU.test((dev.probe && dev.probe.renderer) || '') ? COST.software : COST.card;
    /** Texels read by the whole texel (the look); true: bilinear, for textures with more texels than the pixels they cover. */
    this.filtered = false;
    const p = (this.prog = gl.createProgram());
    gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, MODELS_VS, dev.zMode));
    gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, MODELS_FS, dev.zMode));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`the models' shader: ${gl.getProgramInfoLog(p)}`);
    gl.useProgram(p);
    for (const [name, unit] of Object.entries({ ...SAMPLERS, ...AIR_SAMPLERS })) gl.uniform1i(gl.getUniformLocation(p, name), unit);
    this.u = Object.fromEntries(['uView', 'uPhA', 'uPhB', 'uMod', 'uT', 'uBase', 'uDyn', 'uSkin0', 'uFilter', 'uU', 'uQE', 'uAL', 'uEm'].map((n) => [n, gl.getUniformLocation(p, n)]));
    // the atlas is allocated here, in the warm-up (not at the first model drawn, in the middle of a frame): as big as the card's MAX_TEXTURE_SIZE and its memory allow
    const nav = typeof navigator !== 'undefined' ? navigator : {};
    let size = atlasSizeFor(gl.getParameter(gl.MAX_TEXTURE_SIZE), nav.deviceMemory || 0, typeof location !== 'undefined' ? location.search : '');
    for (;;) {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.getError();
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, size, size);
      const err = gl.getError();
      if (!err) { this.atlas = t; break; }
      gl.deleteTexture(t);
      diagEvent(`the models' atlas of ${size} x ${size} could not be allocated (GL error 0x${err.toString(16)})`);
      if (size <= 2048 || gl.isContextLost()) throw new Error(`the models' atlas could not be allocated (GL error 0x${err.toString(16)})`);
      size >>= 1;
    }
    diag.atlas = { size, bytesMB: Math.round(size * size * 4 / 1048576), maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) };
    diagEvent(`the models' atlas: ${size} x ${size} (${diag.atlas.bytesMB} MB)`);
    this.store = new ModelStore(undefined, size);
    this.meshes = new Map(); // a mesh's id -> { version, vao, vbo, tex }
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
  vertexArray(verts, usage) {
    const gl = this.gl, vao = gl.createVertexArray(), vbo = gl.createBuffer(), S = VERT * 4;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, verts, usage);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, S, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, S, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, S, 20);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, S, 24);
    gl.bindVertexArray(null);
    return { vao, vbo };
  }
  /** A mesh's buffers on the card: made the first time it's drawn, again if its version moved on. */
  meshOf(entry) {
    let g = this.meshes.get(entry.id);
    if (g && g.version === entry.version) return g;
    const gl = this.gl;
    if (g) this.dropMesh(g);
    const rows = Math.ceil(entry.table.length / (ROW * 4));
    const va = this.vertexArray(entry.verts, gl.STATIC_DRAW);
    g = { version: entry.version, ...va, tex: this.table(entry.table, rows), n: entry.nVerts };
    if (entry.skin) g.corner = this.table(entry.skin.corners, entry.skin.rows); // (a creature the card poses: its corners' rest points, bones and morph deltas, once)
    this.meshes.set(entry.id, g);
    const bytes = entry.verts.byteLength + entry.table.byteLength + (entry.skin ? entry.skin.bytes : 0);
    this.uploads.meshes++; this.last.uploads++; this.uploads.bytes += bytes; this.last.bytes += bytes;
    return g;
  }
  dropMesh(g) { const gl = this.gl; gl.deleteVertexArray(g.vao); gl.deleteBuffer(g.vbo); gl.deleteTexture(g.tex); if (g.corner) gl.deleteTexture(g.corner); }
  /** The atlas's new textures up, and its rectangle table. */
  sendAtlas() {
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
    if (!A.pending.length) return;
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    for (const e of A.pending) {
      const d = e.tex.data;
      gl.texSubImage2D(gl.TEXTURE_2D, 0, e.x, e.y, e.w, e.h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(d.buffer, d.byteOffset, d.byteLength));
      this.uploads.bytes += d.byteLength; if (this.last) this.last.bytes += d.byteLength;
    }
    this.uploads.atlas += A.pending.length;
    A.pending.length = 0;
    if (A.entries.length * 2 > RECT_W) throw new Error('the models\' atlas has more textures than the table holds');
    gl.bindTexture(gl.TEXTURE_2D, this.rects);
    const r = A.rects();
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, A.entries.length * 2, 1, gl.RGBA, gl.FLOAT, r);
  }
  /**
   * The atlas's feed tiles: a live texture with a `feed` (card-feed.js CardFeed: a picture the card drew this frame or before, its texture kept) has its rectangle of the atlas written
   * here on the card: where the texture's own texel is the key (alpha 1 of 255, FEED_KEY) the feed's picture, scaled to the tile by the whole texel as the processor's tile did
   * (roverscreens.js aft_camera), elsewhere the texel itself (the label, the frame). The texture's own texels go up to a small texture of their own only when its rev moves (the label
   * drawn once). Nothing read back. A feed with no picture leaves the rectangle as the texture's own texels.
   */
  feedTiles() {
    const A = this.store.atlas, gl = this.gl;
    for (const e of A.entries) {
      const feed = e.tex.live && e.tex.feed, pic = feed && feed.picture(this.dev);
      if (!pic) continue;
      if (!this.feedProg) {
        const vs = '#version 300 es\nvoid main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }';
        const fs = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D uLabel; uniform highp sampler2D uPic; uniform ivec4 uR; uniform ivec2 uP;
out vec4 o;
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy) - uR.xy;
  vec4 l = texelFetch(uLabel, q, 0);
  if (abs(l.a * 255.0 - ${FEED_KEY_ALPHA}.0) < 0.5) { ivec2 s = min(uP - 1, (q * uP) / uR.zw); o = vec4(texelFetch(uPic, s, 0).rgb, 1.0); } else o = l;
}`;
        const mk = (type, src) => { const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the feed tile's shader: ${gl.getShaderInfoLog(sh)}`); return sh; };
        const p = gl.createProgram();
        gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`the feed tile's shader: ${gl.getProgramInfoLog(p)}`);
        gl.useProgram(p);
        gl.uniform1i(gl.getUniformLocation(p, 'uLabel'), FEED_UNITS.label); gl.uniform1i(gl.getUniformLocation(p, 'uPic'), FEED_UNITS.pic);
        this.feedProg = { p, uR: gl.getUniformLocation(p, 'uR'), uP: gl.getUniformLocation(p, 'uP') };
        this.feedFb = gl.createFramebuffer(); this.feedVao = gl.createVertexArray(); this.feedLabels = new Map();
      }
      let L = this.feedLabels.get(e);
      if (!L || L.w !== e.w || L.h !== e.h) {
        if (L) gl.deleteTexture(L.tex);
        const t = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0 + FEED_UNITS.label); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, e.w, e.h); this.nearest(gl.TEXTURE_2D);
        L = { tex: t, w: e.w, h: e.h, rev: -1 }; this.feedLabels.set(e, L);
      }
      gl.activeTexture(gl.TEXTURE0 + FEED_UNITS.label); gl.bindTexture(gl.TEXTURE_2D, L.tex);
      if (L.rev !== (e.tex.rev | 0)) { const d = e.tex.data; gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, e.w, e.h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(d.buffer, d.byteOffset, d.byteLength)); L.rev = e.tex.rev | 0; }
      gl.activeTexture(gl.TEXTURE0 + FEED_UNITS.pic); gl.bindTexture(gl.TEXTURE_2D, pic.tex);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.feedFb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.atlas, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
      gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
      gl.viewport(e.x, e.y, e.w, e.h);
      gl.useProgram(this.feedProg.p);
      gl.uniform4i(this.feedProg.uR, e.x, e.y, e.w, e.h); gl.uniform2i(this.feedProg.uP, pic.w, pic.h);
      gl.bindVertexArray(this.feedVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      for (const u of [FEED_UNITS.label, FEED_UNITS.pic]) { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, null); }
      gl.activeTexture(gl.TEXTURE0);
      this.last.feeds = (this.last.feeds || 0) + 1;
    }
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
    // meshes, textures and instances
    const gm = plan.draws.map((d) => this.meshOf(d.entry));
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
      dyn = bakeDynamic(plan.dyn, S.env);
      this.sendAtlas(); // (a posed polygon may bring a texture of its own)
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
    this.feedTiles(); // (a live texture that shows a picture the card drew, the Beetle's aft camera: written into the atlas on the card before the pass reads it)
    F.begin(plan.box, null, R); // (the raster up first if the processor drew since; what the other passes left on the card is read where it is)
    gl.useProgram(this.prog);
    gl.uniform4f(u.uView, R.w, R.h, R.focal, 0);
    gl.uniform4f(u.uPhA, plan.phases.ph[0], plan.phases.ph[1], plan.phases.ph[2], plan.phases.ph[3]);
    gl.uniform4f(u.uPhB, plan.phases.ph[4], plan.phases.ph[5], plan.phases.ph[6], plan.phases.ph[7]);
    gl.uniform4f(u.uMod, plan.phases.mod[0], plan.phases.mod[1], plan.phases.mod[2], plan.phases.mod[3]);
    gl.uniform1f(u.uT, plan.phases.t);
    gl.uniform1f(u.uFilter, this.filtered ? 1 : 0);
    { const hdr = F.colorMode === 'hdr' && !this.warming; gl.uniform4f(u.uEm, emissiveFor('lamp', hdr), emissiveFor('beacon', hdr), emissiveFor('screen', hdr), emissiveFor('station', hdr)); }
    const bind = (unit, tex) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); };
    bind(SAMPLERS.uInst, this.inst); bind(SAMPLERS.uAtlas, this.atlas); bind(SAMPLERS.uRects, this.rects); bind(SAMPLERS.uBaseZ, F.read().z);
    if (plan.skin) { bind(SAMPLERS.uSkin, this.skinTex); gl.uniform1i(u.uSkin0, plan.skin.first); }
    bind(SAMPLERS.uXf, this.xfTex);
    if (plan.xf) {
      // (a row an instance, each as wide as what it holds: the Beetle's whole row, an animal's few dozen texels)
      plan.xf.slice(0, XF_ROWS).forEach((r, i) => { gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, i, r.length / 4, 1, gl.RGBA, gl.FLOAT, r); this.last.bytes += r.byteLength; });
    }
    // a giant's air (plan.airLight, render-post.js airLightOf): the frame's block, the eye's place and the bolts as uniforms, the air's tables on their units (bound, not sent)
    const AL = plan.airLight;
    if (AL) {
      gl.uniform4fv(u.uU, AL.frame); gl.uniform4fv(u.uQE, AL.qe); gl.uniform4fv(u.uAL, AL.al);
      bind(AIR_SAMPLERS.uNT, AL.GA.nt); bind(AIR_SAMPLERS.uTab, AL.GA.tab.t); bind(AIR_SAMPLERS.uColD, AL.GA.colD.t);
    }
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.GREATER); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    gl.uniform1i(u.uDyn, 0);
    let faded = false;
    plan.draws.forEach((d, i) => {
      const g = gm[i];
      if (d.faded && !faded) {
        // (the creatures coming out of the haze, after the rest: mixed in by their share, the frame's depth left as it was)
        faded = true;
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
        gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      }
      bind(SAMPLERS.uPoly, g.tex);
      if (g.corner) bind(SAMPLERS.uCorner, g.corner);
      gl.bindVertexArray(g.vao);
      gl.uniform1i(u.uBase, d.first);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, g.n, d.count);
    });
    if (faded) { gl.disable(gl.BLEND); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); }
    if (this.dyn) {
      bind(SAMPLERS.uPoly, this.dyn.tex);
      gl.bindVertexArray(this.dyn.vao);
      gl.uniform1i(u.uDyn, 1); gl.uniform1i(u.uBase, 0);
      gl.drawArrays(gl.TRIANGLES, 0, this.dyn.n);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    bind(SAMPLERS.uBaseZ, null); // (the frame's depth let go of: the next pass draws into it)
    F.commit();
    if (gl.isContextLost()) return false;
    if (!F.end(R, plan.box)) return false;
    const err = glError(this, gl, `${F.w}x${F.h}|${this.meshes.size}`); // (a model met for the first time: checked again)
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
function planFromInstances(store, entry, I, R) {
  const view = { W: R.w, H: R.h, FOCAL: R.focal };
  const inst = new Float32Array(ROW * 4);
  return { view, t: 0, draws: [{ entry, first: 0, count: 1 }], inst: packOne(I, inst), n: 1, dyn: [], box: [0, 0, R.w - 1, R.h - 1], polys: 1, px: R.w * R.h, cpu: [], on: [], phases: { ph: [0, 0, 0, 0, 0, 0, 0, 0], mod: [0, 0, 0, 0], t: 0 } };
}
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
