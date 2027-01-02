// The near ground on the graphics card, drawn: the WebGL2 side of gpu-ground.js's plan. Four programs' worth (gpu-ground-glsl.js: the rings, the rocks, the plants), the rings' static
// triangle data as a texture array (a layer a ring the card has been given, the least recently drawn given up), the frame's records of every ring as one float texture, the table of
// rock shapes, the instances, the grains as integer textures, and the block as a uniform buffer. In the one GPU frame (src/render/gpu/frame.js) the pass reads the picture as it stands
// (the sky, the stars and the ball the processor drew) and draws the ground into it by depth: one instanced draw for all the rings, one for the rocks, one for the plants; nothing is read
// back unless the frame isn't the one-frame kind. Anything wrong on the way (the card lost, an error) and the raster is as it was: the caller draws the same frame on the processor.
//
// Made on the card context.js keeps, afresh each time the card comes back after a loss; built and tried while you choose the GPU (onWarm). A card whose compiler won't build it, with no
// float render targets, or whose limits are too small, only loses the near ground.
import { wxLocsOf, wxSet } from './gpu-wx-ground-glsl.js';
import { gpuDevice, gpuMade, onWarm, gpuFailed, gpuOk, gpuAerialWanted, gpuFeatureOn } from '../render/gpu/context.js';
import { frameOf, withZ } from '../render/gpu/frame.js';
import { buildProgram } from '../render/gpu/shader-build.js';
import { framePassFs, packOn, packBegin, packEnd } from '../render/gpu/frame-pack.js';
import { GROUND_VS, GROUND_FS, groundVS, groundFS, ROCK_VS, ROCK_FS, PLANT_VS, FLAT_FS } from './gpu-ground-glsl.js';
import { CLOUD_NODES, CLOUD_NODES_H } from './gpu-clouds.js';
import { TRIS, STAT_TEXELS, DYN_TEXELS, MAX_GRIDS, MAX_ROCKS, MAX_PLANTS, MAX_SHAPES, LAYERS, SHAPE_W, INST_TEXELS, GROUND_FLOATS, MAX_FACETS, packGround, frameRecords, packShape, SH, packRock, packPlant, ShapeTable } from './gpu-ground.js';
import { grainFor, grainBroad, grainRock } from './grain.js';
import { TEX_W, TEX_H } from '../render/celestial.js';
import { fineMap, fineMapStats } from './gpu-fine-map.js';
import { glError } from '../render/gpu/gl-check.js';
import { floraFor } from './gpu-flora.js';
import { setHand } from './handoff-fade.js';
import { POOL_VS, POOL_FS } from './gpu-rock-pool-glsl.js';
import { applyClip } from '../render/gpu/clip-plane.js';
import { POOL_W, POOL_INST, MAX_POOL, POOL_ROWS, packPoolTable, planPool, packPoolRock, runVerts, runOff } from './gpu-rock-pool.js';
import { PoolRock } from './scatter.js';
import { poolOf, LOD_N } from './rock-pool.js';

/** The program's samplers and the units they're bound to (the frame's own depth is the first). */
export const GROUND_SAMPLERS = { uBaseZ: 0, uGrain: 1, uBroad: 2, uRockGrain: 3, uStat: 4, uDyn: 5, uShapes: 6, uRocks: 7, uPlants: 8, uCloud: 9, uMap: 10, uHi: 11, uShad: 12, uPoolShapes: 13, uPoolInst: 14 }; // (13, 14: stage 3's rock pool, gpu-rock-pool.js)
const MAX_FAILS = 3;
/**
 * After three failures in a row the processor draws the ground, and the card is tried again after RETRY_FIRST frames asked for (about two seconds at 60), then twice as long after each further
 * failure, at most RETRY_MAX (about a minute). It used to be given up until a reload: an error another pass left on the context (gl-check.js asks only at a pass's first draws) failed the ground
 * for good, though nothing was wrong with it (the exposure strip's 1282: the effects' samplers, docs/engine/gl-probe.md). A success starts the count again.
 */
export const GROUND_RETRY = { first: 120, max: 3600 };

export class GpuGround {
  /** On a card (context.js gpuDevice's): its programs, tables and block. Throws where they can't be made. */
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0; this.wait = GROUND_RETRY.first; this.skipped = 0;
    if (dev.zMode !== 'float') throw new Error('the near ground wants float render targets');
    if (!(gl.getParameter(gl.MAX_UNIFORM_BLOCK_SIZE) >= GROUND_FLOATS * 4) || !(gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) >= 15) || !(gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) >= 5)) throw new Error('the card\'s limits are too small for the near ground');
    if (!(gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS) >= LAYERS)) throw new Error('the card\'s texture arrays are too short for the near ground');
    this.packed = packOn(); // (Direct3D: one output, the frame's color and depth packed: frame-pack.js)
    const make = (vs, fs, what) => {
      const p = buildProgram(gl, withZ(vs, dev.zMode), withZ(framePassFs(fs, this.packed), dev.zMode), `the near ground's ${what} program`); // (the warm-up's kicked program where it kicked one: shader-build.js)
      gl.useProgram(p);
      for (const [name, unit] of Object.entries(GROUND_SAMPLERS)) { const l = gl.getUniformLocation(p, name); if (l) gl.uniform1i(l, unit); }
      const b = gl.getUniformBlockIndex(p, 'Ground');
      if (b !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, b, 5);
      return p;
    };
    this.mesh = make(GROUND_VS, GROUND_FS, 'rings');
    this.meshFx = make(groundVS(true), groundFS(true), 'rings (effects)');
    this.wxL = [this.mesh, this.meshFx].map((p) => ({ p, L: wxLocsOf(gl, p) })); // (the weather on the ground: gpu-wx-ground-glsl.js)
    this.cloudTex = (() => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + GROUND_SAMPLERS.uCloud);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, CLOUD_NODES + 1, CLOUD_NODES_H + 1);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      return t;
    })();
    this.rocks = make(ROCK_VS, ROCK_FS, 'rocks');
    this.plants = make(PLANT_VS, FLAT_FS, 'plants');
    this.pool = make(POOL_VS, POOL_FS, 'rock pool'); this.poolRun = gl.getUniformLocation(this.pool, 'uRun'); // (stage 3: the rock pool, gpu-rock-pool-glsl.js)
    this.shadeU = [this.rocks, this.plants, this.pool].map((p) => ({ p, uShEye: gl.getUniformLocation(p, 'uShEye'), uShK: gl.getUniformLocation(p, 'uShK'), uShW: gl.getUniformLocation(p, 'uShW'), uShOn: gl.getUniformLocation(p, 'uShOn') }));
    this.vao = gl.createVertexArray();
    this.ubo = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, GROUND_FLOATS * 4, gl.DYNAMIC_DRAW);
    this.block = new Float32Array(GROUND_FLOATS);
    const tex = (unit, target, fmt, w, h, layers = 0, filter = gl.NEAREST) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(target, t);
      if (layers) gl.texStorage3D(target, 1, fmt, w, h, layers); else gl.texStorage2D(target, 1, fmt, w, h);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(target, k, v);
      return t;
    };
    this.stat = tex(GROUND_SAMPLERS.uStat, gl.TEXTURE_2D_ARRAY, gl.RGBA32F, STAT_TEXELS, TRIS, LAYERS);
    this.dyn = tex(GROUND_SAMPLERS.uDyn, gl.TEXTURE_2D, gl.RGBA32F, DYN_TEXELS, MAX_GRIDS * TRIS);
    this.dynTex = () => tex(GROUND_SAMPLERS.uDyn, gl.TEXTURE_2D, gl.RGBA32F, DYN_TEXELS, MAX_GRIDS * TRIS); // (the water's reflected view's own, made when it first draws: draw)
    this.shapes = tex(GROUND_SAMPLERS.uShapes, gl.TEXTURE_2D, gl.RGBA32F, SHAPE_W, MAX_SHAPES);
    this.rockTab = tex(GROUND_SAMPLERS.uRocks, gl.TEXTURE_2D, gl.RGBA32F, INST_TEXELS, MAX_ROCKS);
    this.plantTab = tex(GROUND_SAMPLERS.uPlants, gl.TEXTURE_2D, gl.RGBA32F, INST_TEXELS, MAX_PLANTS);
    this.poolTab = tex(GROUND_SAMPLERS.uPoolShapes, gl.TEXTURE_2D, gl.RGBA32F, POOL_W, POOL_ROWS); this.poolInst = tex(GROUND_SAMPLERS.uPoolInst, gl.TEXTURE_2D, gl.RGBA32F, POOL_INST, MAX_POOL);
    this.poolKey = null; this.poolBuf = new Float32Array(MAX_POOL * POOL_INST * 4);
    const grain = (unit, g) => {
      const t = tex(unit, gl.TEXTURE_2D, gl.R8UI, g.w, g.h);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, g.w, g.h, gl.RED_INTEGER, gl.UNSIGNED_BYTE, g.data);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      return t;
    };
    this.grains = {}; this.grainType = null; this.rockGrain = null;
    this.grain = grain; // (the world's grains, made when the first world's type is known: setGrains)
    this.dynBuf = new Float32Array(MAX_GRIDS * TRIS * DYN_TEXELS * 4);
    this.rockBuf = new Float32Array(MAX_ROCKS * INST_TEXELS * 4); this.plantBuf = new Float32Array(MAX_PLANTS * INST_TEXELS * 4);
    this.shapeBuf = new Float32Array(SHAPE_W * 4);
    this.shapeTable = new ShapeTable(); this.layerOwner = new Array(LAYERS).fill(null); this.layerUsed = new Int32Array(LAYERS); this.stamp = 0;
    this.last = { draws: 0, bytes: 0, grids: 0, tris: 0, rocks: 0, plants: 0 };
    this.uploads = { frames: 0, bytes: 0 };
    this.setGrains('rocky');
    this.maps = new Map(); // a world's texture → { map, hi } on the card (the crisp look's color source: the 384 map, and the fine map where the world has one)
    this.blank = null;
  }
  /** A 1 x 1 texture for a map unit nothing reads (the program wants every sampler bound). */
  blankMap() {
    if (this.blank) return this.blank;
    const gl = this.gl, t = (this.blank = gl.createTexture());
    gl.activeTexture(gl.TEXTURE0 + GROUND_SAMPLERS.uMap);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }
  /**
   * A world's maps on the card (kept for the world the ground is over; the others let go): the 384 x 192 color map (RGB8 made RGBA8, linear, mipmapped, wrapping round the world), and the
   * fine map (RGBA8 with the height in alpha, mipmapped) where it exists. Sent once a texture (the fine map again if it has been remade). Returns { map, hi } (hi null where there is none).
   */
  mapsFor(tex) {
    const gl = this.gl;
    let m = this.maps.get(tex);
    if (!m) {
      for (const [k, v] of this.maps) { gl.deleteTexture(v.map); this.maps.delete(k); } // (one world at a time: the ground is over one; its fine map is gpu-fine-map.js's, shared with the ball and the sea)
      const w = TEX_W, h = TEX_H, rgba = new Uint8Array(w * h * 4);
      for (let i = 0; i < w * h; i++) { rgba[i * 4] = tex.data[i * 3]; rgba[i * 4 + 1] = tex.data[i * 3 + 1]; rgba[i * 4 + 2] = tex.data[i * 3 + 2]; rgba[i * 4 + 3] = 255; }
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + GROUND_SAMPLERS.uMap);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(w, h))) + 1, gl.RGBA8, w, h);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      gl.generateMipmap(gl.TEXTURE_2D);
      this.mapParams(gl.LINEAR_MIPMAP_LINEAR);
      m = { map: t, hi: null };
      this.maps.set(tex, m);
      this.sent += rgba.byteLength;
    }
    // (the fine map: the one texture the ball and the near sea read too; asked for every frame, sent the first time)
    if (tex.hi) { const b0 = fineMapStats.bytes; m.hi = fineMap(this.dev, tex.hi, GROUND_SAMPLERS.uHi); this.sent += fineMapStats.bytes - b0; } else m.hi = null;
    return m;
  }
  mapParams(min) {
    const gl = this.gl;
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, min], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
  /** The grains for a kind of world (grain.js: made once a kind, tiny). */
  setGrains(type) {
    if (this.grainType === type) return;
    const gl = this.gl;
    for (const t of [this.grains.g, this.grains.b, this.grains.r]) if (t) gl.deleteTexture(t);
    this.grains = { g: this.grain(GROUND_SAMPLERS.uGrain, grainFor(type)), b: this.grain(GROUND_SAMPLERS.uBroad, grainBroad(type)), r: this.grain(GROUND_SAMPLERS.uRockGrain, grainRock(type)) };
    this.grainType = type;
  }
  /** The layer a ring's static data is in (sent now if it is not there), the least recently used one given up (none that this frame has used). */
  layerOf(S) {
    const gl = this.gl;
    let L = S.layer;
    if (L != null && S.layerGen === this.gen && this.layerOwner[L] === S) { this.layerUsed[L] = this.stamp; return L; }
    L = -1; let best = this.stamp;
    for (let k = 0; k < LAYERS; k++) { if (!this.layerOwner[k]) { L = k; break; } if (this.layerUsed[k] < best) { best = this.layerUsed[k]; L = k; } }
    if (L < 0) return -1;
    if (this.layerOwner[L]) this.layerOwner[L].layer = null;
    this.layerOwner[L] = S; S.layer = L; S.layerGen = this.gen; this.layerUsed[L] = this.stamp;
    gl.activeTexture(gl.TEXTURE0 + GROUND_SAMPLERS.uStat);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.stat);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, L, STAT_TEXELS, TRIS, 1, gl.RGBA, gl.FLOAT, S.T);
    this.sent += S.T.byteLength;
    return L;
  }
  /**
   * A frame's near ground (run: { c (render.js ground()'s numbers), plan (planGround's), view { W, H, focal }, origin { Rm, u0, w0 }, sink { rocks, plants } (detail()'s lists) }) drawn into the
   * raster R: true once it's in; false, with R untouched, where the card is lost or anything failed (three in a row and the card's ground is the processor's for a while: GROUND_RETRY).
   */
  drawGround(R, run, o) {
    if (this.fails >= MAX_FAILS) { if (++this.skipped < (this.wait ||= GROUND_RETRY.first)) return false; this.skipped = 0; } // (given up for now: tried again once the wait is over)
    if (this.dev.lost || this.dev.generation !== this.gen || this.gl.isContextLost()) return false;
    const F = frameOf(this.dev);
    try {
      this.error = null;
      if (!this.draw(R, run, o)) { F.recover(R); this.error = 'the card was lost'; return false; }
      if (this.fails >= MAX_FAILS) console.info('The near ground is back on the card.');
      this.fails = 0; this.wait = GROUND_RETRY.first; this.skipped = 0; gpuOk();
      return true;
    } catch (e) {
      F.recover(R);
      this.error = String((e && e.message) || e);
      if (++this.fails === MAX_FAILS) console.warn(`The near ground shader failed three times in a row: the processor draws the ground, and the card is tried again in ${GROUND_RETRY.first} frames.`, e);
      else if (this.fails > MAX_FAILS) this.wait = Math.min(GROUND_RETRY.max, 2 * (this.wait || GROUND_RETRY.first));
      gpuFailed(e);
      return false;
    }
  }
  /** drawGround's work: throws on an error, false where the card was lost on the way. */
  draw(R, run, o) {
    const gl = this.gl, Fr = frameOf(this.dev), W = R.w, H = R.h, { plan, view, origin, sink, c } = run;
    Fr.size(W, H);
    this.stamp++; this.sent = 0;
    this.shapeTable.begin();
    if (!run.warm) this.setGrains(c.body.b.type);
    // the rings: a layer each, the frame's records of all of them
    const slots = plan.slots.map((s) => ({ ...s, layer: this.layerOf(s.S) }));
    if (slots.some((s) => s.layer < 0)) throw new Error('no layer for a ring');
    let tris = 0;
    // (the water's reflected view (run.reflect): its records in a table and a texture of its own, held apart from the main view's, its seabed left out: gpu-ground.js frameRecords)
    const dynBuf = run.reflect ? (this.dynBufR ||= new Float32Array(this.dynBuf.length)) : this.dynBuf, rv = run.reflect ? { rec: 'reflect', dry: true } : null;
    const dynT = run.reflect ? (this.dynR ||= this.dynTex()) : this.dyn;
    dynBuf.changed = false;
    slots.forEach((s, k) => { tris += frameRecords(c.body, s.g, s.S, s.vx, { ...view, seam: !!run.seamless, ...rv }, origin, s.ringTile, dynBuf, k * TRIS); });
    const rows = slots.length * TRIS;
    gl.activeTexture(gl.TEXTURE0 + GROUND_SAMPLERS.uDyn); gl.bindTexture(gl.TEXTURE_2D, dynT);
    // (sent only where a ring's records were made again, or the rows are others: every ring held (the eye parked, or moved under its rings' holds) leaves the texture as it is, 200 KB a frame not sent)
    if (dynBuf.changed || dynBuf.sentRows !== rows) { gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, DYN_TEXELS, rows, gl.RGBA, gl.FLOAT, dynBuf, 0); this.sent += rows * DYN_TEXELS * 16; dynBuf.sentRows = rows; }
    // the rocks' shapes (a shape once), the rocks and the plants
    let nr = 0, np = 0, pr = null, pp = null;
    if (sink) {
      gl.activeTexture(gl.TEXTURE0 + GROUND_SAMPLERS.uShapes); gl.bindTexture(gl.TEXTURE_2D, this.shapes);
      for (const r of sink.rocks) {
        if (r.rk instanceof PoolRock) { (pr ??= []).push(r); continue; } // (stage 3's pool: its own table and draws, below)
        if (nr >= MAX_ROCKS) break;
        const { slot, fresh } = this.shapeTable.slot(r.key);
        if (slot < 0) continue;
        if (fresh) { packShape(r.rk, this.shapeBuf); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, slot, SHAPE_W, 1, gl.RGBA, gl.FLOAT, this.shapeBuf); this.sent += SHAPE_W * 16; }
        packRock(r, slot, this.rockBuf, nr++);
      }
      for (const p of sink.plants) { if (np >= MAX_PLANTS) break; packPlant(p, this.plantBuf, np++); }
      if (nr) { gl.activeTexture(gl.TEXTURE0 + GROUND_SAMPLERS.uRocks); gl.bindTexture(gl.TEXTURE_2D, this.rockTab); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, INST_TEXELS, nr, gl.RGBA, gl.FLOAT, this.rockBuf, 0); this.sent += nr * INST_TEXELS * 16; }
      if (pr) {
        // the rock pool (stage 3): the world's shapes once, the frame's rocks by LOD (gpu-rock-pool.js planPool: a crossfading rock in two runs)
        const pool = poolOf(c.body);
        gl.activeTexture(gl.TEXTURE0 + GROUND_SAMPLERS.uPoolShapes); gl.bindTexture(gl.TEXTURE_2D, this.poolTab);
        if (this.poolKey !== pool.key || this.poolGen !== this.gen) { const T = packPoolTable(pool); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, POOL_W, POOL_ROWS, gl.RGBA, gl.FLOAT, T); this.sent += T.byteLength; this.poolKey = pool.key; this.poolGen = this.gen; }
        pp = planPool(pr, view.focal, pool);
        pp.rows.forEach((row, k) => packPoolRock(row, this.poolBuf, k));
        if (pp.rows.length) { gl.activeTexture(gl.TEXTURE0 + GROUND_SAMPLERS.uPoolInst); gl.bindTexture(gl.TEXTURE_2D, this.poolInst); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, POOL_INST, pp.rows.length, gl.RGBA, gl.FLOAT, this.poolBuf, 0); this.sent += pp.rows.length * POOL_INST * 16; }
      }
      if (np) { gl.activeTexture(gl.TEXTURE0 + GROUND_SAMPLERS.uPlants); gl.bindTexture(gl.TEXTURE_2D, this.plantTab); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, INST_TEXELS, np, gl.RGBA, gl.FLOAT, this.plantBuf, 0); this.sent += np * INST_TEXELS * 16; }
    }
    // the card's own light (o.post.raceFx): the racers' lamps per pixel, the clouds' shadows from a coarse field (gpu-clouds.js)
    const fx = run.fx || null;
    let flags = 0;
    if (fx && fx.lamps && c.lamps && c.lamps.length) flags |= 1;
    // (fx.cloudTex: the card's own shade from the full weather volume (gpu-sea-draw.js shadowField, drawn this frame before the ground), read as it is; else the coarse field's bytes)
    const cloudTex = fx && fx.cloudTex ? fx.cloudTex : this.cloudTex;
    if (fx && fx.cloudTex) flags |= 2;
    if (fx && fx.cloud && !fx.cloudTex) {
      flags |= 2;
      gl.activeTexture(gl.TEXTURE0 + GROUND_SAMPLERS.uCloud); gl.bindTexture(gl.TEXTURE_2D, this.cloudTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, CLOUD_NODES + 1, CLOUD_NODES_H + 1, gl.RED, gl.UNSIGNED_BYTE, fx.cloud);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      this.sent += fx.cloud.byteLength;
    }
    // the crisp look (bit 4): the world's maps on the card, read per pixel (the 384 map always, the fine map where the world has one)
    let maps = null;
    if (run.crisp && c.tex && c.tex.data && !run.warm) { flags |= 4; maps = this.mapsFor(c.tex); if (gpuAerialWanted()) flags |= 8; if (run.seamless) flags |= 16; if (run.fill) flags |= 32; if (run.seabed) flags |= 64; } // (bit 16: the seamless look, gpu-ground-glsl.js) // (bit 8: the ball's aerial perspective and light, aerial-glsl.js)
    packGround(c, { ...view, fx: fx || maps ? flags : 0, hi: !!(maps && maps.hi) }, { slots }, this.block);
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.block);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 5, this.ubo);
    this.sent += GROUND_FLOATS * 4;
    // (every table on its unit afresh: the other drawers' passes use the same units)
    const bind = (unit, target, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, t); };
    bind(GROUND_SAMPLERS.uGrain, gl.TEXTURE_2D, this.grains.g); bind(GROUND_SAMPLERS.uBroad, gl.TEXTURE_2D, this.grains.b); bind(GROUND_SAMPLERS.uRockGrain, gl.TEXTURE_2D, this.grains.r);
    bind(GROUND_SAMPLERS.uStat, gl.TEXTURE_2D_ARRAY, this.stat); bind(GROUND_SAMPLERS.uDyn, gl.TEXTURE_2D, dynT); bind(GROUND_SAMPLERS.uShapes, gl.TEXTURE_2D, this.shapes);
    bind(GROUND_SAMPLERS.uRocks, gl.TEXTURE_2D, this.rockTab); bind(GROUND_SAMPLERS.uPlants, gl.TEXTURE_2D, this.plantTab);
    bind(GROUND_SAMPLERS.uMap, gl.TEXTURE_2D, maps ? maps.map : this.blankMap()); bind(GROUND_SAMPLERS.uHi, gl.TEXTURE_2D, maps && maps.hi ? maps.hi : this.blankMap());
    // (the flora, gpu-flora.js: its lists made and sent, its impostors baked, before the pass; it draws the plants in it instead of the blades and cones)
    // (rings: the drawn ground as it is this frame, for its grass: flora-ground.js; the geomorph's numbers where the look morphs, flags' bit 16)
    const flora = sink && !run.warm ? floraFor(run, o, R, { slots, morph: flags & 16 ? this.block.slice(SH.MORPH * 4, (SH.MORPH + slots.length) * 4) : null }) : null;
    // the frame's pass: the picture as it stands, the ground drawn into it by depth
    const box = [0, 0, W - 1, H - 1];
    Fr.begin(box, { z: GROUND_SAMPLERS.uBaseZ }, R);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.GREATER); gl.depthMask(true); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    if (this.packed) packBegin(Fr); // (every draw of the pass opaque: the flora's too, packed as the ground's)
    gl.bindVertexArray(this.vao);
    let draws = 0;
    // (rocks and plants on the unified surface stand in the terrain's long shadows: run.shade { map, eye (m, body-fixed), R (m), air })
    const shade = run.shade || null;
    for (const u of this.shadeU) {
      gl.useProgram(u.p);
      gl.uniform2f(u.uShK, shade ? 1 : 0, shade && !shade.air ? 0.3 : 1.5);
      if (shade) { gl.uniform4f(u.uShEye, shade.eye[0], shade.eye[1], shade.eye[2], shade.R); shade.map.bind(u, GROUND_SAMPLERS.uShad); }
    }
    gl.activeTexture(gl.TEXTURE0 + GROUND_SAMPLERS.uCloud); gl.bindTexture(gl.TEXTURE_2D, cloudTex);
    for (const w of this.wxL) { gl.useProgram(w.p); wxSet(gl, w.L); } // (this frame's weather on the ground: zeros in clear dry weather)
    setHand(gl, [this.mesh, this.meshFx], run.hand ?? 1); // (the handoff's band: the rings leave the ball's pixels to it, handoff-fade.js; 1 for every pixel theirs)
    gl.useProgram(fx ? this.meshFx : this.mesh); applyClip(gl, fx ? this.meshFx : this.mesh); // (the water reflection's clip: zeros but in the reflected view, clip-plane.js)
    gl.drawArraysInstanced(gl.TRIANGLES, 0, TRIS * 3, slots.length); draws++;
    if (nr) { gl.useProgram(this.rocks); applyClip(gl, this.rocks); gl.drawArraysInstanced(gl.TRIANGLES, 0, MAX_FACETS * 3, nr); draws++; }
    if (pp && pp.runs.length) {
      gl.useProgram(this.pool); applyClip(gl, this.pool);
      bind(GROUND_SAMPLERS.uPoolShapes, gl.TEXTURE_2D, this.poolTab); bind(GROUND_SAMPLERS.uPoolInst, gl.TEXTURE_2D, this.poolInst);
      for (const run of pp.runs) { gl.uniform3i(this.poolRun, LOD_N[run.lod], runOff(run.lod), run.first); gl.drawArraysInstanced(gl.TRIANGLES, 0, runVerts(run.lod), run.count); draws++; }
    }
    if (np && !flora) { gl.useProgram(this.plants); applyClip(gl, this.plants); gl.drawArraysInstanced(gl.TRIANGLES, 0, 5 * 3, np); draws++; }
    if (flora) draws += flora.draw(shade);
    gl.bindVertexArray(null);
    if (this.packed) packEnd(Fr);
    gl.disable(gl.DEPTH_TEST);
    Fr.commit();
    this.last = { draws, bytes: this.sent, grids: slots.length, tris, rocks: nr, plants: np, pool: pp ? { rocks: pr.length, rows: pp.rows.length, lods: pp.lods, fading: pp.fading, tris: pp.runs.reduce((a, r) => a + (runVerts(r.lod) / 3) * r.count, 0) } : null, fx: flags, crisp: !!maps, layers: this.layerOwner.filter(Boolean).length, flora: flora ? flora.last : null };
    this.uploads.frames++; this.uploads.bytes += this.sent;
    if (gl.isContextLost()) return false;
    if (!Fr.end(R, box)) return false;
    const err = glError(this, gl, `${nr > 0}${np > 0}|${flags}|${!!maps}`);
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the near ground`);
    return true;
  }
  /**
   * The programs built and tried (the first draw is when a browser really builds them): one pixel drawn with nothing in the tables (no triangle is drawn: the records say so); it must
   * come back as it went in, depth too. Throws where they won't build or give back another pixel.
   */
  warm() {
    const R = { w: 1, h: 1, focal: 1, buf: new ArrayBuffer(4), depth: new Float32Array(1) };
    new Uint8Array(R.buf).set([10, 20, 30, 255]);
    R.depth[0] = 0.5;
    const body = { b: { type: 'rocky' }, R: 1, relief: 1 }, S = { T: new Float32Array(TRIS * STAT_TEXELS * 4), Pc: [0, 0, 0], cell: new Uint16Array(TRIS * 2), idx: new Uint16Array(TRIS * 3), nn: new Float64Array(TRIS * 3), tf: [], skip: new Uint8Array(TRIS), disp: new Float64Array(TRIS * 9) };
    const g = { n: 17, g: 1, cu: 0, cv: 0, hole: [0, 16, 0, 16] };
    const run = { warm: true, plan: { slots: [{ g, S, vx: new Float64Array(17 * 17 * 3), ringTile: 1 }] }, view: { W: 1, H: 1, focal: 1 }, origin: { Rm: 1, u0: 0, w0: 0 }, sink: { rocks: [], plants: [] }, c: { body, eyeB: [0, 0, 0], fB: [0, 0, 1], rB: [1, 0, 0], uB: [0, 1, 0], Lb: [0, 0, 1], landC: [0, 0, 0], lamps: [] } };
    if (!this.draw(R, run, null)) throw new Error('the card was lost while the near ground\'s shaders were tried');
    const got = [...new Uint8Array(R.buf)].join();
    if (got !== '10,20,30,255' || R.depth[0] !== 0.5) throw new Error(`the near ground's shaders gave back ${got} / ${R.depth[0]}, not 10,20,30,255 / 0.5`);
    frameOf(this.dev).where = 'cpu';
  }
}
let current = null, stand = undefined, brokeGen = -1;
/**
 * The near ground's drawer on the card as it is now (one a card, made again once it's back after a loss), or null: no card made (RENDERER on SOFTWARE), it's lost, or its shader would
 * not build here (the processor draws the ground). Never makes a card itself.
 */
export function gpuGround() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation || !gpuFeatureOn('ground')) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuGround(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The near ground shader would not build here: the processor draws the ground.', e); return null; }
  }
  return current;
}
/** For the tests: a stand-in for the drawer (drawGround(R, run, o)), null for none, undefined for the real one again. */
export function setGpuGroundForTest(s) { stand = s; }
/** Whether the shaders failed to build on a card's generation (the near ground only is lost). */
export const groundBroken = (generation) => brokeGen === generation;

// built and tried as the GPU is first chosen on a card (context.js gpuDecide), apart from the others': one that won't build here is only the near ground lost (the processor draws it)
onWarm((dev) => {
  try { const g = new GpuGround(dev); g.warm(); current = g; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The near ground shader would not build here: the processor draws the ground.', e); throw e; }
}, 'ground', { heavy: true }); // (heavy: left on the processor, not kept, when the warm-up's whole time is used up before its turn)
