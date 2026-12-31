// The unified planet terrain on the graphics card, drawn: the WebGL2 side of gpu-terrain.js. A layer of a float texture array for every patch the card holds (the least recently drawn given up): its
// heights (made on the card by the height pass, gpu-terrain-glsl.js: the same function as relief(), once a patch, nothing read back) and its sea-level offsets from its middle (made here in float64 once a
// patch). A frame sends only the patches' small records, the block of the light and the haze (the near ground's own block: gpu-ground.js packGround), and draws all of them in one instanced call into the
// one GPU frame (src/render/gpu/frame.js) by depth, over the picture as it stands. Anything wrong on the way (the card lost, an error) and the raster is as it was: the caller carries on as without it.
import { onSystemLeft } from '../render/resource-life.js';
import { wxLocsOf, wxSet } from './gpu-wx-ground-glsl.js';
import { gpuDevice, gpuMade, gpuFailed, gpuOk, gpuAerialWanted } from '../render/gpu/context.js';
import { frameOf, withZ } from '../render/gpu/frame.js';
import { residency, texBytes } from '../render/gpu/residency.js';
import { HEIGHT_VS, HEIGHT_FS, HEIGHT3_FS, HEIGHTW_FS, TERRAIN_VS, TERRAIN_FS } from './gpu-terrain-glsl.js';
import { TerrainShadow } from './gpu-terrain-shadow.js';
import { airOf } from './gpu-terrain-light.js';
import { boundKm } from './geology.js';
import { MAX_DRY } from './drylands.js';
import { dryColors } from './gpu-terrain-dry-look.js';
import { NS, N, PATCH_VERTS, INST_TEXELS, LAYERS, MAX_PATCHES, MAX_ISL, MAX_CRATERS, PLATE_M, RIV_W, RIV_H, patchKey, patchOffsets, packInstance, edgeM, capFresh, reachM, FRESH_PER_FRAME } from './gpu-terrain.js';
import { GROUND_FLOATS, packGround } from './gpu-ground.js';
import { TEX_W, TEX_H, meanTempC } from '../render/celestial.js';
import { fineMap, fineMapStats } from './gpu-fine-map.js';
import { TerrainMaterials, MAT_BUMP, ruledMode } from './gpu-terrain-materials.js';
import { eMinOf } from './landforms.js';
import { impactList, packImpacts, MAX_IMP, IMP_TEXELS, IMP_ROWS } from './impacts.js';
import { decalJob, packDecals, decalStrength, decalsOff, MAX_DECALS, DECAL_TEXELS } from './crater-decals.js';
import { riverList, packRivers, MAX_RIV, RIV_TEXELS, RIV_ROWS } from './rivers.js';
import { glError } from '../render/gpu/gl-check.js';

/** The units the terrain's textures are on (the frame's own depth is 0); the height pass reads its tables on the units after. */
export const TERRAIN_SAMPLERS = { uBaseZ: 0, uH: 1, uO: 2, uInst: 3, uMap: 4, uHi: 5, uMatA: 6, uMatB: 7, uShad: 8, uBaseC: 9, uS: 10 };
/** Terrain version 3's stage 2 (scale and light): what the page's address turns off (?terrainlight=0 all of it: stage 1's picture; ?terrainshadow=0, ?terrainair=0, ?gullies=0). */
export const lightFlags = (search = (typeof location !== 'undefined' && location.search) || '') => {
  const off = (n) => new RegExp(`[?&]${n}=0\\b`).test(search || '');
  const all = off('terrainlight');
  return { on: !all, shadows: !all && !off('terrainshadow'), air: !all && !off('terrainair'), slopes: !all && !off('gullies') };
};
const HEIGHT_SAMPLERS = { uGrid: 6, uRiv: 7, uIsl: 8, uCrat: 9, uSea: 10, uDry: 11 };
/** Version 3's per-patch table of craters and volcanoes (stage 4: impacts.js), on its own unit. */
const IMP_UNIT = 12;
/** Most milliseconds a frame spends making its new patches' river lists on the processor (GpuTerrain rivAhead): past it the rest wait for the next frame. */
export const RIV_LIST_MS = 6;
/** Version 3's per-patch table of rivers and canyons (stage 5: rivers.js), on its own unit. */
const RIV_UNIT = 13;
/** Stage 3's crater decals (crater-decals.js), on their own unit. */
const DECAL_UNIT = 14;
const MAX_FAILS = 3;

function shader(gl, type, src, mode, what) {
  const s = gl.createShader(type);
  gl.shaderSource(s, withZ(src, mode));
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the unified terrain's ${what} shader: ${gl.getShaderInfoLog(s)}`);
  return s;
}

/** The wind of the dry region nearest the eye (its ripples lie square to it), body-fixed; none far from any. */
export function windAtEye(dry, eye) {
  let best = 0, d = [0, 0, 0];
  const el = Math.hypot(eye[0], eye[1], eye[2]) || 1;
  for (const g of (dry && dry.list) || []) {
    const c = (g.n[0] * eye[0] + g.n[1] * eye[1] + g.n[2] * eye[2]) / el;
    if (g.kind === 1 && c > best) { best = c; d = g.d; }
  }
  return d;
}

/** How far a patch's farthest sample is from its middle (m): its craters' list reaches that far (kept on its offsets). */
export function patchRho(off) {
  if (off.rho) return off.rho;
  let m = 0;
  for (let i = 0; i < off.data.length; i += 4) m = Math.max(m, off.data[i] * off.data[i] + off.data[i + 1] * off.data[i + 1] + off.data[i + 2] * off.data[i + 2]);
  return (off.rho = Math.sqrt(m));
}

export class GpuTerrain {
  /** On a card (context.js gpuDevice's): its programs and tables. Throws where they can't be made. */
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0;
    if (dev.zMode !== 'float') throw new Error('the unified terrain wants float render targets');
    if (!(gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) >= 13) || !(gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) >= 4) || !(gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS) >= 256)) throw new Error('the card\'s limits are too small for the unified terrain');
    this.layers = Math.min(LAYERS, gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS));
    const make = (vs, fs, what, samplers) => {
      const p = gl.createProgram();
      gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, vs, dev.zMode, `${what} vertex`));
      gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, fs, dev.zMode, `${what} fragment`));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`the unified terrain's ${what} program: ${gl.getProgramInfoLog(p)}`);
      gl.useProgram(p);
      for (const [name, unit] of Object.entries(samplers)) { const l = gl.getUniformLocation(p, name); if (l) gl.uniform1i(l, unit); }
      const b = gl.getUniformBlockIndex(p, 'Ground');
      if (b !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, b, 5);
      return p;
    };
    this.make = make; this.hp3 = null; this.shadow = null; this.hpW = null; this.flags = lightFlags(); // (terrain version 3's height pass is built the first time a version 3 world is drawn)
    this.hp = make(HEIGHT_VS, HEIGHT_FS, 'height', HEIGHT_SAMPLERS);
    this.dp = make(TERRAIN_VS, TERRAIN_FS, 'patch', { ...TERRAIN_SAMPLERS, uDecal: DECAL_UNIT });
    this.dDecN = gl.getUniformLocation(this.dp, 'uDecalN'); this.dDecK = gl.getUniformLocation(this.dp, 'uDecalK'); this.decalOff = decalsOff(); this.decals = { n: 0, at: null, frame: 0, list: [] };
    this.vao = gl.createVertexArray();
    this.fbo = gl.createFramebuffer();
    this.ubo = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, GROUND_FLOATS * 4, gl.DYNAMIC_DRAW);
    this.block = new Float32Array(GROUND_FLOATS);
    const tex = (unit, target, fmt, w, h, layers = 0) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(target, t);
      if (layers) gl.texStorage3D(target, 1, fmt, w, h, layers); else gl.texStorage2D(target, 1, fmt, w, h);
      residency.add('terrain layers', { category: 'textures', bytes: texBytes(fmt, w, h, layers), pinned: true }); // (reported: residency.js)
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(target, k, v);
      return t;
    };
    this.tex = tex;
    this.H = tex(TERRAIN_SAMPLERS.uH, gl.TEXTURE_2D_ARRAY, gl.RGBA32F, NS, NS, this.layers);
    this.O = tex(TERRAIN_SAMPLERS.uO, gl.TEXTURE_2D_ARRAY, gl.RGBA32F, NS, NS, this.layers);
    this.inst = tex(TERRAIN_SAMPLERS.uInst, gl.TEXTURE_2D, gl.RGBA32F, INST_TEXELS, MAX_PATCHES);
    this.instBuf = new Float32Array(MAX_PATCHES * INST_TEXELS * 4);
    this.owner = new Array(this.layers).fill(null); this.used = new Int32Array(this.layers); this.slots = new Map(); this.stamp = 0;
    this.world = null; this.maps = new Map(); this.blank = null;
    this.last = { draws: 0, patches: 0, fresh: 0, bytes: 0, heightPx: 0 };
    this.totals = { fresh: 0, frames: 0 };
    this.sent = 0;
    // (the locations of the height pass's numbers)
    this.hu = {}; for (const n of ['uT0', 'uT1', 'uT2', 'uT3', 'uE1', 'uAX', 'uE2', 'uPatch', 'uStep', 'uFlatN', 'uFlatH', 'uFlats']) this.hu[n] = gl.getUniformLocation(this.hp, n);
    this.du = gl.getUniformLocation(this.dp, 'uTr');
    this.du2 = {}; for (const n of ['uS2', 'uMode', 'uModeK', 'uFx', 'uAir', 'uAXd', 'uE1d', 'uShW', 'uShOn', 'uSand', 'uPave', 'uStrata', 'uDryWind', 'uMeanT', 'uSnowK']) this.du2[n] = gl.getUniformLocation(this.dp, n);
    this.dV3 = gl.getUniformLocation(this.dp, 'uV3');
    this.dWx = wxLocsOf(gl, this.dp); // (the weather on the ground: gpu-wx-ground-glsl.js)
    this.dMatK = gl.getUniformLocation(this.dp, 'uMatK'); this.dMatW = gl.getUniformLocation(this.dp, 'uMatW');
    // the materials (stage 2): baked on the card a frame at a time; without them the stage 1 look
    this.mats = null;
    { const q = /[?&]matdebug=(\d)/.exec(typeof location !== 'undefined' ? location.search : ''), c = /[?&]matcost=(\d+)/.exec(typeof location !== 'undefined' ? location.search : ''); this.matDebug = q ? +q[1] : 0; this.matCost = c ? +c[1] : 0; this.matSearch = typeof location !== 'undefined' ? location.search : ''; }
    if (!/[?&]terrainmat=0/.test(typeof location !== 'undefined' ? location.search : '')) { try { this.mats = new TerrainMaterials(gl, TERRAIN_SAMPLERS.uMatA, TERRAIN_SAMPLERS.uMatB); } catch (e) { console.warn('The terrain materials are off here.', e); } }
  }
  blankTex(unit) {
    const gl = this.gl;
    if (this.blank) return this.blank;
    const t = (this.blank = gl.createTexture());
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }
  /** The world's tables on the card (made once a world; the last one's let go): the plates' cube map, the rivers, the islands, the craters, the sea's mask. */
  worldTables(params, key) {
    const gl = this.gl;
    if (this.world && this.world.key === key) return this.world;
    this.dropWorld();
    const W = { key, params, tex: [] };
    const f2 = (unit, target, fmt, w, h, layers, format, type, data) => {
      const t = this.tex(unit, target, fmt, w, h, layers);
      if (data) { if (layers) gl.texSubImage3D(target, 0, 0, 0, 0, w, h, layers, format, type, data); else gl.texSubImage2D(target, 0, 0, 0, w, h, format, type, data); this.sent += data.byteLength; }
      W.tex.push(t);
      return t;
    };
    f2(HEIGHT_SAMPLERS.uGrid, gl.TEXTURE_2D_ARRAY, gl.RGBA32F, params.grid ? PLATE_M : 1, params.grid ? PLATE_M : 1, 6, gl.RGBA, gl.FLOAT, params.grid || null);
    f2(HEIGHT_SAMPLERS.uRiv, gl.TEXTURE_2D, gl.RG32F, params.riv ? RIV_W : 1, params.riv ? RIV_H : 1, 0, gl.RG, gl.FLOAT, params.riv || null);
    const isl = new Float32Array(2 * 4 * Math.max(1, params.isl.length));
    params.isl.forEach((c, i) => { isl.set([c.c[0], c.c[1], c.c[2], c.cut, c.h, c.s, 0, 0], i * 8); });
    f2(HEIGHT_SAMPLERS.uIsl, gl.TEXTURE_2D, gl.RGBA32F, 2, Math.max(1, params.isl.length), 0, gl.RGBA, gl.FLOAT, isl);
    const cr = new Float32Array(2 * 4 * Math.max(1, params.craters.length));
    params.craters.forEach((c, i) => { cr.set([c.n[0], c.n[1], c.n[2], c.cosOut, c.rad, 0, 0, 0], i * 8); });
    f2(HEIGHT_SAMPLERS.uCrat, gl.TEXTURE_2D, gl.RGBA32F, 2, Math.max(1, params.craters.length), 0, gl.RGBA, gl.FLOAT, cr);
    let mask = null;
    if (params.sea) { mask = new Uint8Array(TEX_W * TEX_H); for (let k = 0; k < mask.length; k++) mask[k] = params.sea[k] ? 255 : 0; }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    f2(HEIGHT_SAMPLERS.uSea, gl.TEXTURE_2D, gl.R8, mask ? TEX_W : 1, mask ? TEX_H : 1, 0, gl.RED, gl.UNSIGNED_BYTE, mask);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    f2(HEIGHT_SAMPLERS.uDry, gl.TEXTURE_2D, gl.RGBA32F, 4, MAX_DRY, 0, gl.RGBA, gl.FLOAT, params.dry ? params.dry.data : new Float32Array(4 * 4 * MAX_DRY));
    this.world = W;
    // every height is this world's: the layers are not
    this.slots.clear(); this.owner.fill(null);
    return W;
  }
  dropWorld() {
    const gl = this.gl;
    if (this.rivPre) this.rivPre.clear(); // (each list holds its world's whole river network, rv: a world left kept it alive, docs/crash-memory/README.md)
    if (!this.world) return;
    for (const t of this.world.tex) gl.deleteTexture(t);
    this.world = null;
  }
  /** A world's color maps on the card (the 384 map, the fine map where there is one); one world's kept at a time. */
  mapsFor(tex) {
    const gl = this.gl;
    let m = this.maps.get(tex);
    if (!m) {
      for (const [k, v] of this.maps) { gl.deleteTexture(v.map); this.maps.delete(k); }
      const w = TEX_W, h = TEX_H, rgba = new Uint8Array(w * h * 4);
      for (let i = 0; i < w * h; i++) { rgba[i * 4] = tex.data[i * 3]; rgba[i * 4 + 1] = tex.data[i * 3 + 1]; rgba[i * 4 + 2] = tex.data[i * 3 + 2]; rgba[i * 4 + 3] = tex.snowA ? tex.snowA[i] : 255; } // (alpha: the planet generator's snow line, gpu-terrain-light.js snowCode)
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + TERRAIN_SAMPLERS.uMap);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(w, h))) + 1, gl.RGBA8, w, h);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      gl.generateMipmap(gl.TEXTURE_2D);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      m = { map: t, hi: null };
      this.maps.set(tex, m);
      this.sent += rgba.byteLength;
    }
    if (tex.hi) { const b0 = fineMapStats.bytes; m.hi = fineMap(this.dev, tex.hi, TERRAIN_SAMPLERS.uHi); this.sent += fineMapStats.bytes - b0; } else m.hi = null;
    return m;
  }
  /** The layer a patch's heights are in (made now if it is not there: its offsets sent, its height pass queued), the least recently drawn given up (none this frame used). -1 if none. */
  layerOf(body, p, queue) {
    const key = patchKey(body, p);
    let s = this.slots.get(key);
    if (s) { this.used[s.layer] = this.stamp; return s; }
    let L = -1, best = this.stamp;
    for (let k = 0; k < this.layers; k++) { if (!this.owner[k]) { L = k; break; } if (this.used[k] < best) { best = this.used[k]; L = k; } }
    if (L < 0) return null;
    if (this.owner[L]) this.slots.delete(this.owner[L]);
    const off = patchOffsets(this.world.params.R * 1000, p.f, p.L, p.ix, p.iy);
    s = { layer: L, off, key };
    this.owner[L] = key; this.slots.set(key, s); this.used[L] = this.stamp;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + TERRAIN_SAMPLERS.uO);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.O);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, L, NS, NS, 1, gl.RGBA, gl.FLOAT, off.data);
    this.sent += off.data.byteLength;
    queue.push({ s, p });
    return s;
  }
  /** Terrain version 3's height program (made once; it reads the patch offsets on the unit the draw has them on). */
  height3() {
    const gl = this.gl;
    if (this.hp3) return this.hp3;
    this.hp3 = this.make(HEIGHT_VS, HEIGHT3_FS(), 'version 3 height', { ...HEIGHT_SAMPLERS, uOff: TERRAIN_SAMPLERS.uO, uImp: IMP_UNIT, uRivT: RIV_UNIT });
    this.hu3 = {};
    for (const n of ['uT0', 'uT1', 'uT2', 'uT3', 'uE1', 'uAX', 'uE2', 'uFlatN', 'uFlatH', 'uFlats', 'uPatch', 'uStep', 'uL0', 'uL1', 'uL2', 'uLSeed', 'uSeed', 'uEMin', 'uCi', 'uCf', 'uLayer', 'uSpacing', 'uDryN', 'uImpN', 'uImpRow', 'uRivN', 'uRivRow']) this.hu3[n] = gl.getUniformLocation(this.hp3, n);
    return this.hp3;
  }
  /** The world's numbers and tables on a height program (u: its locations), for the patches' passes and the shadows' windows alike. */
  setWorld(u) {
    const gl = this.gl, params = this.world.params;
    const P = params.P || { seed: 0, k1: 0, k2: 0, stripe: 1, shift: 0, icy: 0 };
    gl.uniform4f(u.uT0, params.plates ? 1 : 0, params.relief, P.seed, params.bodySeed);
    gl.uniform4f(u.uT1, P.k1, P.k2, P.stripe, P.shift);
    gl.uniform4f(u.uT2, P.icy, params.seas, params.rivOn, params.craters.length);
    gl.uniform4f(u.uT3, params.isl.length, params.R, params.pg32 ? 1 : 0, 0);
    gl.uniform3fv(u.uE1, params.e1); gl.uniform3fv(u.uAX, params.ax); gl.uniform3fv(u.uE2, params.e2);
    const flats = params.flats || [];
    if (u.uDryN) gl.uniform1i(u.uDryN, params.dry ? params.dry.count : 0);
    gl.uniform1i(u.uFlats, flats.length);
    if (flats.length) { gl.uniform4fv(u.uFlatN, new Float32Array(flats.flatMap((fl) => [fl.n[0], fl.n[1], fl.n[2], fl.r]))); gl.uniform1fv(u.uFlatH, new Float32Array(flats.map((fl) => fl.h))); }
    for (const [name, unit] of Object.entries(HEIGHT_SAMPLERS)) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(name === 'uGrid' ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, this.world.tex[Object.keys(HEIGHT_SAMPLERS).indexOf(name)]); }
    if (params.v3) {
      const G = params.geo;
      gl.uniform4f(u.uL0, G.rangeM, G.beltWidth, G.scarpM, G.scarpW); gl.uniform4f(u.uL1, G.scarpT, G.detailM, G.stp, G.q); gl.uniform4f(u.uL2, G.bump, G.kd, G.tail, (params.imp && params.imp.flat) || 0); gl.uniform1i(u.uLSeed, G.seed);
      gl.uniform4ui(u.uSeed, G.s128[0], G.s128[1], G.s128[2], G.s128[3]);
    }
  }
  /** The shadow maps' height program: the patches' function over a window of a face (made once). */
  heightWindow() {
    const gl = this.gl;
    if (this.hpW) return this.hpW;
    const p = this.make(HEIGHT_VS, HEIGHTW_FS(), 'shadow height', { ...HEIGHT_SAMPLERS, uImp: IMP_UNIT, uRivT: RIV_UNIT }), u = {};
    for (const n of ['uT0', 'uT1', 'uT2', 'uT3', 'uE1', 'uAX', 'uE2', 'uFlatN', 'uFlatH', 'uFlats', 'uL0', 'uL1', 'uL2', 'uLSeed', 'uSeed', 'uEMin', 'uCi', 'uCf', 'uMid', 'uWin', 'uSpacing', 'uDryN', 'uImpN', 'uImpRow', 'uRivN', 'uRivRow']) u[n] = gl.getUniformLocation(p, n);
    return (this.hpW = { p, u });
  }
  /**
   * Stage 4: the craters and volcanoes of up to IMP_ROWS patches (or windows: { mid (m, body-fixed), rho (m), sM }) into the card's table, one row each (impacts.js impactList, packImpacts), bound on
   * its unit. Returns the counts (into counts at k0 onward).
   */
  impRows(jobs, k0 = 0, counts = []) {
    const gl = this.gl, imp = this.world.params.imp, W = MAX_IMP * IMP_TEXELS;
    this.I ??= this.tex(IMP_UNIT, gl.TEXTURE_2D, gl.RGBA32F, W, IMP_ROWS);
    this.impBuf ??= new Float32Array(W * IMP_ROWS * 4);
    this.impStats ??= { max: 0, over: 0 };
    let rows = 0;
    jobs.slice(0, IMP_ROWS).forEach((j, r) => { counts[k0 + r] = packImpacts(impactList(imp, j.mid, j.rho, j.sM, this.impList ??= [], this.impStats), j.mid, this.impBuf, r); rows = r + 1; });
    gl.activeTexture(gl.TEXTURE0 + IMP_UNIT); gl.bindTexture(gl.TEXTURE_2D, this.I);
    if (rows) { gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, rows, gl.RGBA, gl.FLOAT, this.impBuf, 0); this.sent += W * rows * 16; }
    return counts;
  }
  /**
   * Stage 5: the rivers and canyons of up to RIV_ROWS patches (or windows) into the card's table, one row each (rivers.js riverList, packRivers), bound on its unit. Returns the counts.
   */
  rivRows(jobs, k0 = 0, counts = []) {
    const gl = this.gl, rv = this.world.params.rv, W = MAX_RIV * RIV_TEXELS;
    this.RV ??= this.tex(RIV_UNIT, gl.TEXTURE_2D, gl.RGBA32F, W, RIV_ROWS);
    this.rivBuf ??= new Float32Array(W * RIV_ROWS * 4);
    this.rivStats ??= { max: 0, over: 0 };
    let rows = 0;
    jobs.slice(0, RIV_ROWS).forEach((j, r) => { counts[k0 + r] = rv ? packRivers(rv.listFor ? rv.listFor(j) : this.rivListOf(rv, j), j.mid, this.rivBuf, r) : 0; rows = r + 1; });
    gl.activeTexture(gl.TEXTURE0 + RIV_UNIT); gl.bindTexture(gl.TEXTURE_2D, this.RV);
    if (rows && rv) { gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, rows, gl.RGBA, gl.FLOAT, this.rivBuf, 0); this.sent += W * rows * 16; }
    return counts;
  }
  /**
   * A job's river list: a patch's made ahead this frame (rivAhead), used once; a shadow window's kept (its height pass is drawn in slices, a list each slice before); else made now.
   */
  rivListOf(rv, j) {
    const pre = this.rivPre ??= new Map(), wk = j.key ? null : `${j.mid[0]},${j.mid[1]},${j.mid[2]}:${j.sM}`, k = j.key || wk;
    let l = pre.get(k);
    if (l && l.rv === rv) { if (j.key) pre.delete(k); return l; }
    l = riverList(rv, j.mid, j.rho, j.sM, [], this.rivStats); l.rv = rv;
    if (wk) { if (pre.size > 256) pre.clear(); pre.set(wk, l); }
    return l;
  }
  /**
   * Stage 5: the river lists of a frame's new patches made ahead, nearest first, until ms have gone (always the first): a patch's list over fresh ground makes its cells' nodes (rivers.js), up to tens
   * of milliseconds. Returns how many of make, from the first, have their lists.
   */
  rivAhead(bodyId, make, ms) {
    const rv = this.world.params.rv, pre = this.rivPre ??= new Map(), Rm = this.world.params.R * 1000, t0 = performance.now();
    if (pre.size > 2048) pre.clear();
    for (let i = 0; i < make.length; i++) {
      const p = make[i], key = patchKey(bodyId, p), l = pre.get(key);
      if (l && l.rv === rv) continue;
      if (i && performance.now() - t0 > ms) return i;
      const off = patchOffsets(Rm, p.f, p.L, p.ix, p.iy), list = riverList(rv, off.c, patchRho(off), edgeM(Rm, p.L) / N, [], this.rivStats);
      list.rv = rv; pre.set(key, list);
    }
    return make.length;
  }
  /** A shadow window's craters and volcanoes (only the bigger ones: a window holds hundreds of patches' worth), and its rivers' and canyons' bigger ones, on the window's height program. */
  windowImpacts(u, mid, sM) {
    const gl = this.gl, job = { mid, rho: 0.75 * 384 * sM, sM: 8 * sM }, c = this.impRows([job]), r = this.rivRows([job]);
    gl.uniform1i(u.uImpRow, 0); gl.uniform1i(u.uImpN, c[0]);
    gl.uniform1i(u.uRivRow, 0); gl.uniform1i(u.uRivN, r[0]);
  }
  /** The height pass: each new patch's samples into its layer of the heights. */
  heights(queue) {
    const gl = this.gl, params = this.world.params;
    if (!queue.length) return;
    const v3 = !!params.v3, hp = v3 ? this.height3() : this.hp;
    gl.useProgram(hp);
    const u = v3 ? this.hu3 : this.hu;
    this.setWorld(u);
    if (v3) {
      this.S ??= this.tex(11, gl.TEXTURE_2D_ARRAY, gl.RGBA16F, NS, NS, this.layers); // (the ranges' slope beside the heights, for later erosion and shading; stage 4's marks)
      gl.activeTexture(gl.TEXTURE0 + TERRAIN_SAMPLERS.uO); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.O);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.drawBuffers(v3 ? [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1] : [gl.COLOR_ATTACHMENT0]);
    gl.viewport(0, 0, NS, NS);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.vao);
    const jobOf = (e) => ({ mid: e.s.off.c, rho: patchRho(e.s.off), sM: edgeM(params.R * 1000, e.p.L) / N, key: e.s.key });
    const counts = v3 ? this.impRows(queue.map(jobOf), 0) : null, rcounts = v3 ? this.rivRows(queue.map(jobOf), 0) : null; // (RIV_ROWS is IMP_ROWS: both tables turn over together)
    queue.forEach(({ s, p }, qi) => {
      if (v3 && qi % IMP_ROWS === 0 && qi) { const js = queue.slice(qi, qi + IMP_ROWS).map(jobOf); this.impRows(js, qi, counts); this.rivRows(js, qi, rcounts); gl.useProgram(hp); }
      if (v3) { gl.uniform1i(u.uImpRow, qi % IMP_ROWS); gl.uniform1i(u.uImpN, counts[qi]); gl.uniform1i(u.uRivRow, qi % RIV_ROWS); gl.uniform1i(u.uRivN, rcounts[qi]); }
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.H, 0, s.layer);
      if (v3) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, this.S, 0, s.layer);
      gl.uniform4i(u.uPatch, p.ix * N, p.iy * N, p.f, p.L);
      gl.uniform1f(u.uStep, 2 ** (1 - p.L - 5));
      if (v3) {
        const c = s.off.c, ci = [Math.floor(c[0] / 1024), Math.floor(c[1] / 1024), Math.floor(c[2] / 1024)];
        gl.uniform3i(u.uCi, ci[0], ci[1], ci[2]); gl.uniform3f(u.uCf, c[0] - ci[0] * 1024, c[1] - ci[1] * 1024, c[2] - ci[2] * 1024);
        const sM = edgeM(params.R * 1000, p.L) / N;
        gl.uniform1i(u.uLayer, s.layer); gl.uniform1f(u.uSpacing, sM); gl.uniform1i(u.uEMin, eMinOf(sM));
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
    gl.bindVertexArray(null);
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, null, 0, 0);
    if (v3) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, null, 0, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  /**
   * A frame's terrain (run: { c (the near ground's numbers: gpu-ground.js packGround), view { W, H, focal }, body, eye (m, body-fixed), patches (gpu-terrain.js selectPatches' list), cover, params }) drawn into the raster R:
   * true once it is in; false, with R untouched, where the card is lost or anything failed (three in a row and the unified terrain is off until a reload).
   */
  drawTerrain(R, run) {
    if (this.fails >= MAX_FAILS || this.dev.lost || this.dev.generation !== this.gen || this.gl.isContextLost()) return false;
    const F = frameOf(this.dev);
    try {
      this.error = null;
      if (!this.draw(R, run)) { F.recover(R); this.error = 'the card was lost'; return false; }
      this.fails = 0; gpuOk();
      return true;
    } catch (e) {
      F.recover(R);
      this.error = String((e && e.message) || e);
      if (++this.fails >= MAX_FAILS) console.warn('The unified terrain failed three times in a row: off until a reload.', e);
      gpuFailed(e);
      return false;
    }
  }
  draw(R, run) {
    const gl = this.gl, Fr = frameOf(this.dev), W = R.w, H = R.h, { c, view, body, eye, patches, cover, params, alt = 0, relief = 0 } = run;
    Fr.size(W, H);
    this.stamp++; this.sent = 0;
    const key = `${body.id}:${body.seed}:${body.texSeed}:${params.v3 ? 3 : 0}:${params.plates ? 1 : 0}:${params.rivOn}:${(params.flats || []).map((f) => f.h).join(',')}`;
    this.worldTables(params, key);
    const queue = [], rows = [];
    let list = patches, pending = false;
    if (params.v3) { // (version 3: so many new patches a frame at most, nearest first; a coarser one stands in for the rest)
      const cap = (typeof window !== 'undefined' && window.__terrainCap) || FRESH_PER_FRAME; // (window.__terrainCap: tools/terrain-v3-check.mjs's measure with no cap)
      const ready = (p) => this.slots.has(patchKey(body.id, p)), rpOf = (L) => (L === 0 ? 1e30 : 2 * reachM(params.R * 1000, L, view.focal, run.tau));
      let c = capFresh(patches, ready, cap, rpOf);
      if (params.rv && !params.rv.listFor && c.make.length) { // (stage 5: no more than RIV_LIST_MS of river lists a frame; the rest of the new patches wait, a coarser one standing in)
        this.rivStats ??= { max: 0, over: 0 };
        const t0 = performance.now(), n = this.rivAhead(body.id, c.make, typeof window !== 'undefined' && window.__terrainCap ? Infinity : RIV_LIST_MS);
        if (n < c.make.length) { c = capFresh(patches, ready, n, rpOf); this.rivAhead(body.id, c.make, Infinity); }
        this.rivMs = performance.now() - t0;
      } else this.rivMs = 0;
      for (const p of c.make) this.layerOf(body.id, p, queue);
      list = c.list; pending = c.pending;
    }
    for (const p of list) { if (rows.length >= MAX_PATCHES) break; const s = this.layerOf(body.id, p, queue); if (!s) break; rows.push([p, s]); }
    this.heights(queue);
    const F2 = this.flags, stage2 = !!params.v3 && F2.on;
    let shade = null;
    if (stage2 && F2.shadows && (cover > 0 || relief > 0)) {
      this.shadow ??= new TerrainShadow(gl, { make: this.make, heightProgram: () => this.heightWindow(), setHeights: (u) => this.setWorld(u), windowImpacts: (u, mid, sM) => this.windowImpacts(u, mid, sM) });
      this.shadow.world(key, body.R * 1000, boundKm(body) * 1000);
      const el = Math.hypot(eye[0], eye[1], eye[2]);
      for (const [name, unit] of Object.entries(HEIGHT_SAMPLERS)) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(name === 'uGrid' ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, this.world.tex[Object.keys(HEIGHT_SAMPLERS).indexOf(name)]); }
      shade = this.shadow.step({ eye: [eye[0] / el, eye[1] / el, eye[2] / el], sun: c.Lb, altM: Math.max(0, alt * 1000 - ((c.aer && c.aer.zG) || 0)), rowsAt: (typeof window !== 'undefined' && window.__terrainShadowRows) || 0 }); // (window.__terrainShadowRows: tools/terrain-light-shots.mjs, more a frame and no fade)
    }
    const n = rows.length;
    rows.forEach(([p, s], k) => packInstance(p, s.layer, s.off, eye, cover, this.instBuf, k));
    gl.activeTexture(gl.TEXTURE0 + TERRAIN_SAMPLERS.uInst); gl.bindTexture(gl.TEXTURE_2D, this.inst);
    if (n) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, INST_TEXELS, n, gl.RGBA, gl.FLOAT, this.instBuf, 0);
    this.sent += n * INST_TEXELS * 16;
    const maps = c.tex && c.tex.data ? this.mapsFor(c.tex) : null;
    packGround(c, { ...view, fx: 0, hi: !!(maps && maps.hi) }, { slots: [] }, this.block);
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.block);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 5, this.ubo);
    this.sent += GROUND_FLOATS * 4;
    const bind = (unit, target, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, t); };
    bind(TERRAIN_SAMPLERS.uH, gl.TEXTURE_2D_ARRAY, this.H); bind(TERRAIN_SAMPLERS.uO, gl.TEXTURE_2D_ARRAY, this.O); bind(TERRAIN_SAMPLERS.uInst, gl.TEXTURE_2D, this.inst);
    bind(TERRAIN_SAMPLERS.uMap, gl.TEXTURE_2D, maps ? maps.map : this.blankTex(TERRAIN_SAMPLERS.uMap)); bind(TERRAIN_SAMPLERS.uHi, gl.TEXTURE_2D, maps && maps.hi ? maps.hi : this.blankTex(TERRAIN_SAMPLERS.uMap));
    if (this.mats) { try { this.mats.step(); } catch (e) { console.warn('A terrain material would not bake: the materials are off.', e); this.mats = null; } }
    const box = [0, 0, W - 1, H - 1], over = stage2 && relief > 0 && cover < 0.999;
    Fr.begin(box, over ? { z: TERRAIN_SAMPLERS.uBaseZ, c: TERRAIN_SAMPLERS.uBaseC } : { z: TERRAIN_SAMPLERS.uBaseZ }, R);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.GREATER); gl.depthMask(true); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    gl.useProgram(this.dp);
    gl.uniform4f(this.du, body.R * 1000, params.v3 ? 0.2 : 0.03, gpuAerialWanted() ? 1 : 0, 0); // (version 3's cliffs want deeper skirts where levels meet)
    gl.uniform1i(this.dV3, params.v3 ? 1 : 0);
    wxSet(gl, this.dWx); // (this frame's weather on the ground: zeros in clear dry weather)
    const mats = this.mats;
    if (mats) mats.bind();
    const bb = body.b || body;
    gl.uniform4f(this.dMatK, mats && mats.count ? 1 : 0, MAT_BUMP, mats ? mats.mask : 0, ruledMode(!!(c.tex && c.tex.snowA), this.matSearch)); // (w: 1 the planet generator's ground, its map carrying the climate; 2 elsewhere: gpu-terrain-materials.js ruledMode)
    gl.uniform4f(this.dMatW, (bb.tempK || body.tempK || 0) > 600 ? 1 : (bb.volcanism || body.volcanism) && bb.type !== 'earth_like' ? 0.7 : 0, /* (a hot world is lava; a volcanic one that is not a living world, partly; Earth is not) */ params.P && params.P.icy ? 1 : 0, typeof window !== 'undefined' && window.__matCost !== undefined ? window.__matCost : this.matCost, this.matDebug);
    const U = this.du2, atmo = c.atmo || 0;
    gl.uniform1i(U.uS2, stage2 ? 1 : 0);
    if (stage2) {
      gl.uniform4f(U.uFx, F2.shadows ? 1 : 0, F2.air ? 1 : 0, F2.slopes ? (atmo > 0 ? 1 : 2) : 0, atmo >= 0.7 ? 0.4 : 0.28);
      gl.uniform4fv(U.uAir, airOf(atmo, c.aer && c.aer.skyC));
      gl.uniform3fv(U.uAXd, params.ax); gl.uniform3fv(U.uE1d, params.e1);
      gl.uniform1f(U.uModeK, relief);
      gl.uniform1f(U.uMeanT, meanTempC(body.b || body));
      gl.uniform1f(U.uSnowK, c.tex && c.tex.snowA ? 1 : 0);
      const col = dryColors(body);
      gl.uniform3f(U.uSand, ...col.sand); gl.uniform3f(U.uPave, ...col.pave); gl.uniform3f(U.uStrata, ...col.strata);
      gl.uniform3f(U.uDryWind, ...windAtEye(params.dry, eye));
      bind(TERRAIN_SAMPLERS.uS, gl.TEXTURE_2D_ARRAY, this.S);
      if (this.shadow) this.shadow.bind(U, TERRAIN_SAMPLERS.uShad, !F2.shadows); else gl.uniform1fv(U.uShOn, new Float32Array(5));
    }
    // stage 3's crater decals (version 3 and up, worlds with little air): the craters the view can show, picked again when the eye has moved a fiftieth of its height or every 12 frames
    const dk = params.v3 && params.imp && !this.decalOff ? decalStrength(atmo) : 0;
    let nd = 0;
    if (dk > 0) {
      const D = this.decals, mv = D.at ? Math.hypot(eye[0] - D.at[0], eye[1] - D.at[1], eye[2] - D.at[2]) : Infinity, altM = Math.max(1, alt * 1000);
      this.DT ??= this.tex(DECAL_UNIT, gl.TEXTURE_2D, gl.RGBA32F, DECAL_TEXELS, MAX_DECALS);
      this.decalBuf ??= new Float32Array(MAX_DECALS * DECAL_TEXELS * 4);
      if (D.key !== key) { D.list = []; D.job = null; }
      if (!D.job && (mv > altM * 0.02 + 0.5 || ++D.frame > 12 || D.key !== key)) { D.job = decalJob(params.imp, eye, altM, view.focal); D.frame = 0; D.key = key; D.at = [eye[0], eye[1], eye[2]]; }
      if (D.job) { const t0 = performance.now(); for (;;) { const r = D.job.next(); if (r.done) { D.list = r.value; D.job = null; break; } if (performance.now() - t0 > 1.5) break; } } // (a class of cell craters a step, 1.5 ms a frame at most: the list swaps in when done)
      nd = packDecals(D.list, eye, this.decalBuf); // (the offsets go up every frame: they are from the eye)
      bind(DECAL_UNIT, gl.TEXTURE_2D, this.DT);
      if (nd) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, DECAL_TEXELS, nd, gl.RGBA, gl.FLOAT, this.decalBuf, 0);
      this.sent += nd * DECAL_TEXELS * 16;
    }
    gl.uniform1i(this.dDecN, nd); gl.uniform1f(this.dDecK, dk);
    gl.bindVertexArray(this.vao);
    if (n && (cover > 0 || !over)) { gl.uniform1i(U.uMode, 0); gl.drawArraysInstanced(gl.TRIANGLES, 0, PATCH_VERTS, n); }
    if (n && over) { gl.uniform1i(U.uMode, 1); gl.drawArraysInstanced(gl.TRIANGLES, 0, PATCH_VERTS, n); }
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    Fr.commit();
    this.last = { decals: nd, materials: this.mats ? this.mats.count : 0, matMs: this.mats ? +this.mats.ms.toFixed(1) : 0, draws: n ? 1 : 0, patches: n, fresh: queue.length, pending, bytes: this.sent, heightPx: queue.length * NS * NS, layers: this.owner.filter(Boolean).length, rivMs: +(this.rivMs || 0).toFixed(1), shade, relief: over ? +relief.toFixed(2) : 0 };
    this.totals.fresh += queue.length; this.totals.frames++;
    if (gl.isContextLost()) return false;
    if (!Fr.end(R, box)) return false;
    const err = glError(this, gl, 'terrain');
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the unified terrain`);
    return true;
  }
}

let current = null, brokeGen = -1;
// a system left: its world's tables and river lists let go (they hold the world's rivers and craters; the next world drawn makes its own)
onSystemLeft(() => { if (current) current.dropWorld(); });
/** The unified terrain's drawer on the card as it is now (made on the first ask; one a card), or null: no card made, it is lost, or its shaders would not build here. */
export function gpuTerrain() {
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuTerrain(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The unified terrain shader would not build here.', e); return null; }
  }
  return current;
}
