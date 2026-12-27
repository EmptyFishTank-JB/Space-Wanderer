// The galaxy map's faction bubbles as a WORLD scene for the card (stage 4, docs/galaxy-map/gpu-stage4.md). Stage 1 built the bubbles'
// scene on the processor for every moving picture (render/bubbles3d.js buildScene: the spheres eye-relative, their neighbor lists, the
// walls, which spheres show, the smooth groups, all binned to the screen's tiles) and sent it all up again (up to 1.8 MB a frame). None
// of that but the binning depends on the camera. Here it is kept, in the world, from frame to frame:
//
//   - every sphere has a SLOT, its numbers relative to an origin O (near the camera, moved only when the camera goes far: REBASE_LY), so
//     they do not change as the camera moves; the card subtracts the eye (uE = C - O) as it reads them (bubbles-glsl.js, world: true);
//   - the scene is UPDATED, not rebuilt, as the set changes (panning brings a few settled systems in and takes a few out each frame): a
//     removed sphere leaves its neighbors' lists, an added one finds its neighbors through a grid of cells and its walls with them, and
//     only what that touches is worked out again (the lists sorted, which spheres show, the smooth groups) and written into the textures'
//     copies here as dirty runs of texels, so the card gets those texels and nothing else (BubbleWorld.tex[name].runs());
//   - the binning to the screen's tiles is the card's own, each frame (bubbles-gl.js: a pass for the items' screen boxes, a pass for each
//     tile's bit masks of the items it holds), so a frame with only the camera moving sends nothing up but uniforms.
//
// A full build (the first set, a different blend, the origin moved, or a set changed by more than a third) puts sphere k of the set in slot
// k, the very scene buildScene(..., { world: true }) makes; updates keep slots, so the lists' ties may fall in another order (no picture
// depends on it). Pure (no WebGL), so Node can test it against buildScene.
import { exposed } from '../bubbles3d.js';
import { TEXW } from './bubbles-pack.js';

/** The camera this far (ly) from the origin and the world is built again round it (float32's numbers stay small). */
export const REBASE_LY = 256;
/** A set changed by more than this share of its spheres is built afresh (cheaper than so many updates). */
export const REBUILD_SHARE = 1 / 3;
/** Newcomers placed a frame, at most (the rest the next frames, the nearest first). */
export const ADD_MAX = 24;
/** A full build leaves the neighbor lists' copy this many times the room its blocks take. */
export const IDX_ROOM = 1.5;

/** A float texture's copy here, TEXW texels wide (ch channels), and the runs of it written since the card last took them. */
export class WorldTex {
  constructor(ch, texels) { this.ch = ch; this.rows = Math.max(1, Math.ceil(texels / TEXW)); this.data = new Float32Array(TEXW * this.rows * ch); this.full = true; this.d = []; this.version = 0; }
  /** Room for `texels` texels (a larger copy, all of it to be sent: the card makes a larger storage). */
  ensure(texels) {
    const rows = Math.max(1, Math.ceil(texels / TEXW));
    if (rows <= this.rows) return;
    const r = Math.max(rows, Math.ceil(this.rows * 1.5)), g = new Float32Array(TEXW * r * this.ch);
    g.set(this.data); this.data = g; this.rows = r; this.full = true; this.version++;
  }
  /** Texels [k, k + n) written. */
  mark(k, n = 1) { if (!this.full && n > 0) this.d.push(k, k + n); }
  /** Texel k set to v (an array of ch numbers), marked if it changed. */
  set(k, v) {
    const o = k * this.ch, D = this.data;
    let ch = false;
    for (let c = 0; c < this.ch; c++) if (D[o + c] !== Math.fround(v[c])) { D[o + c] = v[c]; ch = true; }
    if (ch) this.mark(k);
  }
  /**
   * What to send since the last call: { full: true } (the whole copy: it was made or grown, or most of it changed) or { runs: [[k0, k1]] }
   * (texel ranges, merged, none crossing a row); then nothing is pending.
   */
  take() {
    if (this.full) { this.full = false; this.d.length = 0; return { full: true, runs: [] }; }
    const runs = this.merged();
    let n = 0; for (const [a, b] of runs) n += b - a;
    if (n > 0.5 * this.rows * TEXW || runs.length > 256) return { full: true, runs: [] }; // (most of it, or a scatter dearer to send piece by piece)
    const out = [];
    for (let [a, b] of runs) while (a < b) { const e = Math.min(b, (Math.floor(a / TEXW) + 1) * TEXW); out.push([a, e]); a = e; }
    return { full: false, runs: out };
  }
  /** The texels written since the last take, as sorted, merged runs [[k0, k1]]; then nothing is pending. */
  merged() {
    const d = this.d, pairs = [];
    for (let i = 0; i < d.length; i += 2) pairs.push([d[i], d[i + 1]]);
    d.length = 0;
    pairs.sort((a, b) => a[0] - b[0]);
    const runs = [];
    for (const [a, b] of pairs) { const l = runs[runs.length - 1]; if (l && a <= l[1]) l[1] = Math.max(l[1], b); else runs.push([a, b]); }
    return runs;
  }
  /**
   * What to send since the last call as a few rectangles, each one texSubImage2D: { full: true } (the whole copy: it was made or grown, or
   * the rectangles would carry most of it) or { rects: [[x, y, w, h]] } (texels). take() sends each run of texels by itself, and a pan writes
   * a hundred or more scattered runs a frame into the neighbor lists and the spheres: as many calls, each one a copy and a command for the
   * browser and the driver (and on some drivers a texture the last frame still reads updated piecemeal), and past 256 of them all of the
   * neighbor lists, 1.3 MB, at once (the REALISTIC view's pans, every dozen frames: docs/galaxy-map/gpu-stage4.md). Here a row's runs go as
   * one span, and spans rows apart as one band of whole rows where the texels between cost less than another call (CALL_BYTES), at most
   * MAX_RECTS a texture (the nearest bands joined till then): a few calls a texture, a little more data.
   */
  takeRects() {
    if (this.full) { this.full = false; this.d.length = 0; return { full: true, rects: [] }; }
    const runs = this.merged();
    if (!runs.length) return { full: false, rects: [] };
    // one span a row: [y0, y1 (exclusive), x0, x1]
    const R = [];
    for (let [a, b] of runs) while (a < b) { const y = Math.floor(a / TEXW), e = Math.min(b, (y + 1) * TEXW), l = R[R.length - 1]; if (l && l[0] === y) l[3] = e - y * TEXW; else R.push([y, y + 1, a - y * TEXW, e - y * TEXW]); a = e; }
    const B = 4 * this.ch, size = (r) => (r[1] - r[0] > 1 ? TEXW * (r[1] - r[0]) : r[3] - r[2]) * B;
    const join = (p, q) => (p[0] === q[0] ? [p[0], p[1], Math.min(p[2], q[2]), Math.max(p[3], q[3])] : [p[0], q[1], 0, TEXW]);
    const extra = (i) => size(join(R[i], R[i + 1])) - size(R[i]) - size(R[i + 1]); // (the texels a join sends more)
    // (neighbors joined while that costs less than the call it saves; then, past MAX_RECTS, the cheapest joins till there are that many)
    for (let i = 0; i + 1 < R.length;) if (extra(i) <= CALL_BYTES) { R.splice(i, 2, join(R[i], R[i + 1])); if (i) i--; } else i++;
    while (R.length > MAX_RECTS) { let b = 0, bx = Infinity; for (let i = 0; i + 1 < R.length; i++) { const x = extra(i); if (x < bx) { bx = x; b = i; } } R.splice(b, 2, join(R[b], R[b + 1])); }
    let bytes = 0; for (const r of R) bytes += size(r);
    if (bytes > 0.75 * this.rows * TEXW * B) return { full: true, rects: [] };
    return { full: false, rects: R.map((r) => [r[2], r[0], r[3] - r[2], r[1] - r[0]]) };
  }
}
/** takeRects: a call's cost counted as this many bytes sent (a join that sends no more than this saves a call), and the most calls a texture. */
export const CALL_BYTES = 8192, MAX_RECTS = 16;
/**
 * Sorted, disjoint runs [[a, b]] (b exclusive) joined where the gap between two is at most `gap`, then, past `max`, across the smallest gaps
 * till there are `max`: the same items sent in fewer calls (a buffer's runs: haze-gl.js, the haze's instances, as takeRects joins a texture's).
 */
export function joinRuns(runs, gap, max = MAX_RECTS) {
  const R = [];
  for (const [a, b] of runs) { const l = R[R.length - 1]; if (l && a - l[1] <= gap) l[1] = Math.max(l[1], b); else R.push([a, b]); }
  while (R.length > max) { let k = 0; for (let i = 1; i + 1 < R.length; i++) if (R[i + 1][0] - R[i][1] < R[k + 1][0] - R[k][1]) k = i; R.splice(k, 2, [R[k][0], R[k + 1][1]]); }
  return R;
}

/** A block allocator over a growing R32F copy (the neighbor lists, the blended neighbors, the regions' candidates): blocks of a power of two texels. */
class Blocks {
  constructor(tex) { this.tex = tex; this.top = 0; this.free = new Map(); this.used = 0; }
  static size(n) { let s = 4; while (s < n) s *= 2; return s; }
  alloc(n) {
    const s = Blocks.size(n), l = this.free.get(s);
    this.used += s;
    if (l && l.length) return l.pop();
    const at = this.top; this.top += s; this.tex.ensure(this.top);
    return at;
  }
  release(at, n) { if (at < 0) return; const s = Blocks.size(n), l = this.free.get(s); if (l) l.push(at); else this.free.set(s, [at]); this.used -= s; }
  /** Writes list (numbers) into a block that fits it, moving it when it outgrows the old one: the block's place. */
  write(at, oldN, list) {
    if (at < 0 || Blocks.size(list.length) !== Blocks.size(oldN)) { this.release(at, oldN); at = this.alloc(list.length); }
    const D = this.tex.data;
    let ch = false;
    for (let q = 0; q < list.length; q++) if (D[at + q] !== list[q]) { D[at + q] = list[q]; ch = true; }
    if (ch) this.tex.mark(at, list.length);
    return at;
  }
}

const NONE = [];
/**
 * A removed sphere may split its smooth group. A walk of up to SPLIT_LOOK spheres from one of its partners that finds the others rules it out;
 * else every group is walked afresh, but at most once in RELABEL_FRAMES updates (a dense cluster's group is thousands of spheres). Till then
 * the pieces keep one number, which draws the same: pieces of a group are farther than the blend apart, where the smooth union is the
 * hard one (bubbles3d.js groupField: a member more than the blend from the nearest adds nothing).
 */
export const SPLIT_LOOK = 256, RELABEL_FRAMES = 30;
const LIVE = new Map(); // (which spheres show: by the sphere, checked against its neighbors')
const mix1 = (h, v) => { h = Math.imul(h ^ Math.round(v * 1000), 0x85ebca6b); return h ^ (h >>> 15); };
const mix32 = (x, y, z, r) => mix1(mix1(mix1(mix1(0x9e3779b9, x), y), z), r) >>> 0; // (bubbles3d.js's, with no array made for each call)
/**
 * The world scene (see the head of this file). sync() takes each frame's set and returns whether anything changed; the textures' copies
 * (tex.uSph, uWall, uIdx, uReg, uFac, uFlag) and the counts (cap: sphere slots, walls: wall items, nr: regions) are what the card reads.
 */
export class BubbleWorld {
  constructor() { this.reset(0); this.stats = { builds: 0, updates: 0, rebases: 0, added: 0, removed: 0, ms: 0 }; this.facIndex = new Map(); this.facNames = []; }
  /** Everything forgotten, room for `cap` spheres. */
  reset(cap) {
    this.cap = cap; this.O = [0, 0, 0]; this.kS = -1; this.shade = false; this.sig = ''; this.fillSig = ''; this.n = 0;
    this.x = new Float64Array(cap); this.y = new Float64Array(cap); this.z = new Float64Array(cap); this.r = new Float64Array(cap); this.r2 = new Float64Array(cap);
    this.hs = new Uint32Array(cap); this.fac = new Int32Array(cap).fill(-1); this.alive = new Uint8Array(cap); this.grp = new Int32Array(cap).fill(-1); this.live = new Uint8Array(cap);
    this.posOf = new Array(cap).fill(null); this.slotOf = new Map(); this.freeSlots = [];
    this.nb = Array.from({ length: cap }, () => NONE); this.bl = Array.from({ length: cap }, () => NONE);
    this.nbAt = new Int32Array(cap).fill(-1); this.nbN = new Int32Array(cap); this.snAt = new Int32Array(cap).fill(-1); this.snN = new Int32Array(cap);
    this.cells = new Map(); this.cs = 0; this.rmax = 0;
    this.wallKey = new Map(); this.wcap = 0; this.wi = new Int32Array(0); this.wj = new Int32Array(0); this.wpm = new Float64Array(0); this.wn = new Float64Array(0); this.wk = new Float64Array(0); this.wenc = new Int8Array(0); this.wFree = [];
    this.nr = 0; this.nrw = 0; this.regAt = []; this.regN = []; this.regKey = null;
    this.tex = { uSph: new WorldTex(4, 3 * Math.max(1, cap)), uWall: new WorldTex(4, 2), uIdx: new WorldTex(1, 4), uReg: new WorldTex(4, 4), uFac: new WorldTex(4, 1), uFlag: new WorldTex(1, Math.max(1, cap)) };
    this.blocks = new Blocks(this.tex.uIdx);
    this.dirtyNb = new Set(); this.dirtyBl = false; this.blTouched = new Set(); this.blSplit = []; this.blAdded = []; this.nextGrp = 0; this.grpSize = new Map(); this.fullBuild = false; this.relabelDue = false; this.sinceRelabel = 0; this.dirtyLive = new Set(); this.dirtySph = new Set(); this.wallsChanged = false;
    this.inSlot = new Int32Array(0); this.wDirty = new Set(); this.encBy = null; this.wcapWritten = -1;
  }
  /** The wall items the card bins: the lens walls' slots, then the filled regions' walls. */
  get walls() { return this.wcap + this.nrw; }
  /** The eye relative to the origin (what the card subtracts), float64. */
  eye(C) { return [C[0] - this.O[0], C[1] - this.O[1], C[2] - this.O[2]]; }

  /**
   * This frame's set: spheres [{ pos, r, fi }] (fi into facs, the factions' ids; cols their [r, g, b]), fill (bubblefill.js's result for this
   * set, or null), kS (the blend, ly), shade (the processor's cheap smooth mode), C (the eye). Returns true when the textures changed.
   */
  sync(spheres, facs, cols, fill, { kS = 0, shade = false, C = [0, 0, 0], setSig = '' } = {}) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    // the factions by name, numbered once for good (a set's facs come in the order its spheres do)
    const gf = facs.map((f, i) => { let g = this.facIndex.get(f); if (g === undefined) { g = this.facNames.length; this.facIndex.set(f, g); this.facNames.push(f); } this.tex.uFac.ensure(this.facNames.length); this.tex.uFac.set(g, [...(cols[i] || [200, 200, 200]), 0]); return g; });
    let sig = setSig;
    if (!sig) { // (the caller's signature of the set where it has one: drawBubbles hashes it each frame already)
      let h = 0x811c9dc5;
      const mix = (v) => { h = Math.imul(h ^ (Math.round(v * 100) | 0), 0x01000193); h ^= h >>> 13; };
      for (const s of spheres) { mix(s.pos[0]); mix(s.pos[1]); mix(s.pos[2]); mix(s.r); mix(gf[s.fi]); }
      sig = `${spheres.length}:${h >>> 0}`;
    }
    const fsig = fill && fill.regions && fill.regions.length ? fill.sig : '-';
    const far = Math.hypot(C[0] - this.O[0], C[1] - this.O[1], C[2] - this.O[2]) > REBASE_LY;
    if (sig === this.sig && fsig === this.fillSig && kS === this.kS && shade === this.shade && !far) return false;
    let full = kS !== this.kS || shade !== this.shade || this.cap < spheres.length;
    if (far && !full) this.rebase(C); // (the origin moved under the slots, not the world built afresh: a pan at 40 ly out crosses REBASE_LY every few seconds)
    // the set's spheres matched to their slots (by their place's array, the star's own, and their size and faction)
    // (stage 5: the matching's arrays kept from sync to sync, not made afresh for every panning frame)
    if (!this.inSlotBuf || this.inSlotBuf.length < spheres.length) this.inSlotBuf = new Int32Array(Math.max(256, spheres.length * 2));
    if (!this.seenBuf || this.seenBuf.length < this.cap) this.seenBuf = new Uint8Array(Math.max(256, this.cap));
    const inSlot = this.inSlotBuf.subarray(0, spheres.length).fill(-1), seen = this.seenBuf.subarray(0, this.cap).fill(0);
    let added = 0, pending = false;
    if (!full) {
      for (let k = 0; k < spheres.length; k++) {
        const s = spheres[k]; let q = s._wq; if (q === undefined || this.posOf[q] !== s.pos) q = this.slotOf.get(s.pos); // (stage 5: the slot the sphere was placed in, kept on it (the map's spheres are kept from frame to frame, galview.js bubbleSet), checked; else looked up by its place)
        if (q !== undefined && !seen[q] && this.r[q] === s.r && this.fac[q] === gf[s.fi]) { inSlot[k] = q; seen[q] = 1; } else added++;
      }
      const removed = this.n - (spheres.length - added);
      if (added + removed > Math.max(64, REBUILD_SHARE * this.n) || this.n + added > this.cap) full = true;
    }
    if (full) {
      let cap = 256; while (cap < spheres.length * 1.25) cap *= 2;
      this.reset(cap);
      this.kS = kS; this.shade = shade; this.O = C.map((v) => Math.round(v)); this.fullBuild = true;
      for (let i = 0; i < gf.length; i++) this.tex.uFac.set(gf[i], [...(cols[i] || [200, 200, 200]), 0]);
      this.cs = 2 * Math.max(1.2, ...spheres.map((s) => s.r)) + kS + 1e-9;
      for (let k = 0; k < spheres.length; k++) { this.place(k, spheres[k], gf[spheres[k].fi]); inSlot[k] = k; }
      for (let k = 0; k < spheres.length; k++) this.link(k, true);
      this.stats.builds++; this.stats.added += spheres.length;
    } else {
      // out: the slots not in this set; in: the spheres not matched
      let removed = 0;
      for (let q = 0; q < this.cap; q++) if (this.alive[q] && !seen[q]) { this.unplace(q); removed++; }
      const fresh = [], want = [];
      for (let k = 0; k < spheres.length; k++) if (inSlot[k] < 0) want.push(k);
      // (a batch of newcomers, the star field's cells coming in as a pan crosses into them, is placed ADD_MAX a frame, the nearest to the eye first:
      // the rest the next frames (the set's signature is not kept till they are in), so no one frame links and lists them all)
      if (want.length > ADD_MAX) {
        const d2 = (k) => { const p = spheres[k].pos; return (p[0] - C[0]) ** 2 + (p[1] - C[1]) ** 2 + (p[2] - C[2]) ** 2; };
        want.sort((a, b) => d2(a) - d2(b)); want.length = ADD_MAX; pending = true;
      }
      for (const k of want) { const q = this.freeSlots.length ? this.freeSlots.pop() : this.n; inSlot[k] = q; this.place(q, spheres[k], gf[spheres[k].fi]); fresh.push(q); }
      const linked = new Set();
      for (const q of fresh) { this.link(q, false, linked); linked.add(q); } // (two new neighbors: the pair found once, by the first of them linked)
      this.stats.updates++; this.stats.added += fresh.length; this.stats.removed += removed;
    }
    this.inSlot = Int32Array.from(inSlot);
    this.finish(fill, gf, spheres);
    // (a full build sends everything anyway: the neighbor lists' copy given room to grow by half, so the blocks a pan moves about do not
    // outgrow it a few seconds later, a new storage on the card and all 1.3 MB of it sent again in the middle of the pan)
    if (full) this.tex.uIdx.ensure(Math.ceil(this.blocks.top * IDX_ROOM));
    this.sig = pending ? '' : sig; this.fillSig = fsig; this.pending = pending;
    this.stats.ms = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
    return true;
  }
  /**
   * The origin moved to the camera C (rounded) under the world: every slot's numbers, the walls' planes and the regions written relative to it
   * again, the grid's cells keyed again; the neighbors, walls, groups and lists stand (none of them depends on where the origin is). A full
   * build did this before: every sphere linked again and all of it sent up, every REBASE_LY of a pan.
   */
  rebase(C) {
    const O = C.map((v) => Math.round(v)), d0 = O[0] - this.O[0], d1 = O[1] - this.O[1], d2 = O[2] - this.O[2];
    for (let q = 0; q < this.n; q++) if (this.alive[q]) { this.x[q] -= d0; this.y[q] -= d1; this.z[q] -= d2; this.dirtySph.add(q); }
    for (let w = 0; w < this.wcap; w++) if (this.wi[w] >= 0) { this.wk[w] -= this.wn[3 * w] * d0 + this.wn[3 * w + 1] * d1 + this.wn[3 * w + 2] * d2; this.wDirty.add(w); }
    this.O = O; this.wallsChanged = true; this.regKey = null;
    this.regrid(this.cs);
    this.stats.rebases++;
  }
  /** Sphere s in slot q (its numbers relative to the origin), in its grid cell; no neighbors yet. */
  place(q, s, g) {
    this.x[q] = s.pos[0] - this.O[0]; this.y[q] = s.pos[1] - this.O[1]; this.z[q] = s.pos[2] - this.O[2]; this.r[q] = s.r; this.r2[q] = s.r * s.r; this.fac[q] = g; this.alive[q] = 1;
    this.posOf[q] = s.pos; this.slotOf.set(s.pos, q); s._wq = q; this.nb[q] = []; this.bl[q] = [];
    this.hs[q] = mix32(s.pos[0], s.pos[1], s.pos[2], s.r); // (its hash for the live cache, once)
    if (q >= this.n) this.n = q + 1;
    if (2 * s.r + this.kS > this.cs) this.regrid(2 * s.r + this.kS + 1e-9);
    const k = this.cellKey(this.x[q], this.y[q], this.z[q]); let l = this.cells.get(k); if (!l) this.cells.set(k, (l = [])); l.push(q);
    this.dirtySph.add(q); this.dirtyNb.add(q); this.dirtyLive.add(q);
  }
  cellKey(x, y, z) { const c = this.cs; return ((Math.floor(x / c) + 50000) * 100000 + (Math.floor(y / c) + 50000)) * 100000 + (Math.floor(z / c) + 50000); }
  regrid(cs) { this.cs = cs; this.cells.clear(); for (let q = 0; q < this.n; q++) if (this.alive[q]) { const k = this.cellKey(this.x[q], this.y[q], this.z[q]); let l = this.cells.get(k); if (!l) this.cells.set(k, (l = [])); l.push(q); } }
  /** Slot q's neighbors (spheres that intersect it), its blend partners (same faction within the blend) and its walls, found through the grid; once: only the slots after it (a full build's sweep). */
  link(q, once, linked = null) {
    if (!once) this.blAdded.push(q);
    const c = this.cs, X = this.x, Y = this.y, Z = this.z, kS = this.kS, bx = Math.floor(X[q] / c), by = Math.floor(Y[q] / c), bz = Math.floor(Z[q] / c);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const l = this.cells.get(((bx + dx + 50000) * 100000 + (by + dy + 50000)) * 100000 + (bz + dz + 50000));
      if (!l) continue;
      for (const j of l) {
        if (j === q || (once && j < q) || (linked && linked.has(j))) continue;
        const ex = X[j] - X[q], ey = Y[j] - Y[q], ez = Z[j] - Z[q], rs = this.r[q] + this.r[j], d2 = ex * ex + ey * ey + ez * ez;
        const same = this.fac[q] === this.fac[j];
        if (d2 >= rs * rs) { if (kS > 0 && same && d2 < (rs + kS) * (rs + kS)) this.join(q, j); continue; }
        this.nb[q].push(j); this.nb[j].push(q); this.dirtyNb.add(j); this.dirtyLive.add(j);
        if (!same) this.addWall(Math.min(q, j), Math.max(q, j)); else if (kS > 0) this.join(q, j);
      }
    }
  }
  join(i, j) { this.bl[i].push(j); this.bl[j].push(i); this.dirtyBl = true; this.blTouched.add(i); this.blTouched.add(j); }
  /** Slot q let go: out of its neighbors' lists, its partners', its walls and its cell. */
  unplace(q) {
    for (const j of this.nb[q]) { const l = this.nb[j], a = l.indexOf(q); if (a >= 0) l.splice(a, 1); this.dirtyNb.add(j); this.dirtyLive.add(j); if (this.fac[j] !== this.fac[q]) this.dropWall(Math.min(q, j), Math.max(q, j)); }
    for (const j of this.bl[q]) { const l = this.bl[j], a = l.indexOf(q); if (a >= 0) l.splice(a, 1); this.dirtyBl = true; this.blTouched.add(j); }
    if (this.bl[q].length) this.blSplit.push(this.bl[q].slice()); // (its group may fall apart where it held it together)
    if (this.grp[q] >= 0) this.grpSize.set(this.grp[q], (this.grpSize.get(this.grp[q]) || 1) - 1);
    if (this.bl[q].length) this.dirtyBl = true;
    const l = this.cells.get(this.cellKey(this.x[q], this.y[q], this.z[q])); if (l) { const a = l.indexOf(q); if (a >= 0) l.splice(a, 1); }
    this.slotOf.delete(this.posOf[q]); this.posOf[q] = null;
    this.tex.uFlag.set(q, [0]);
    this.nb[q] = NONE; this.bl[q] = NONE; this.alive[q] = 0; this.live[q] = 0; this.grp[q] = -1; this.fac[q] = -1; this.r2[q] = -1;
    this.blocks.release(this.nbAt[q], this.nbN[q]); this.nbAt[q] = -1; this.nbN[q] = 0;
    this.blocks.release(this.snAt[q], this.snN[q]); this.snAt[q] = -1; this.snN[q] = 0;
    this.freeSlots.push(q); this.dirtySph.add(q); this.dirtyNb.delete(q); this.dirtyLive.delete(q);
  }
  /** The radical plane of slots i < j (bubbles3d.js wallOf, relative to the origin): a wall where it passes through their lens. */
  addWall(i, j) {
    const nx = this.x[j] - this.x[i], ny = this.y[j] - this.y[i], nz = this.z[j] - this.z[i], nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-9) return;
    const k = (this.x[j] ** 2 + this.y[j] ** 2 + this.z[j] ** 2 - this.x[i] ** 2 - this.y[i] ** 2 - this.z[i] ** 2 - this.r2[j] + this.r2[i]) / 2;
    const s = (k - (nx * this.x[i] + ny * this.y[i] + nz * this.z[i])) / nl, pm = s * s - this.r2[i];
    if (pm >= 0) return; // (the spheres' contact is no lens)
    let w = this.wFree.length ? this.wFree.pop() : this.wcap;
    if (w >= this.wi.length) this.growWalls(Math.max(16, this.wi.length * 2));
    if (w >= this.wcap) this.wcap = w + 1;
    this.wi[w] = i; this.wj[w] = j; this.wn[3 * w] = nx; this.wn[3 * w + 1] = ny; this.wn[3 * w + 2] = nz; this.wk[w] = k; this.wpm[w] = pm; this.wenc[w] = 0;
    this.wallKey.set(i * 1048576 + j, w); this.wallsChanged = true; this.wDirty.add(w);
  }
  dropWall(i, j) { const key = i * 1048576 + j, w = this.wallKey.get(key); if (w === undefined) return; this.wallKey.delete(key); this.wi[w] = -1; this.wj[w] = -1; this.wFree.push(w); this.wallsChanged = true; this.wDirty.add(w); }
  growWalls(m) {
    const g = (A, T, per = 1, f = 0) => { const b = new T(m * per); b.fill(f); b.set(A); return b; };
    this.wn = g(this.wn, Float64Array, 3); this.wi = g(this.wi, Int32Array, 1, -1); this.wj = g(this.wj, Int32Array, 1, -1); this.wk = g(this.wk, Float64Array); this.wpm = g(this.wpm, Float64Array); this.wenc = g(this.wenc, Int8Array);
  }
  /** After the slots changed: the lists sorted and written, which spheres show, the smooth groups, the regions, the walls' enclosed sides; the textures' copies. */
  finish(fill, gf, spheres) {
    const T = this.tex, S = T.uSph, cap = this.cap;
    const sc = { mx: this.x, my: this.y, mz: this.z, rr: this.r, rr2: this.r2 };
    // each changed neighbor list, the deepest overlap first (ties by slot), into its block
    for (const q of this.dirtyNb) {
      if (!this.alive[q]) continue;
      const l = this.nb[q], dep = l.map((j) => this.r[j] - Math.hypot(this.x[j] - this.x[q], this.y[j] - this.y[q], this.z[j] - this.z[q])), at0 = l.map((_, t) => t);
      at0.sort((a, b) => dep[b] - dep[a] || l[a] - l[b]);
      const sorted = at0.map((t) => l[t]); for (let t = 0; t < l.length; t++) l[t] = sorted[t];
      const at = this.blocks.write(this.nbAt[q], this.nbN[q], l);
      if (at !== this.nbAt[q] || l.length !== this.nbN[q]) this.dirtySph.add(q);
      this.nbAt[q] = at; this.nbN[q] = l.length;
    }
    this.dirtyNb.clear();
    // which spheres show any surface (bubbles3d.js exposed: the same exact test over the same neighbors)
    T.uFlag.ensure(cap);
    for (const q of this.dirtyLive) {
      if (!this.alive[q]) continue;
      // (cached by the sphere and its neighbors, as buildScene's: a rebuilt world, or a sphere whose neighbors came back, asks again)
      const key = this.hs[q];
      let sig = key; for (const j of this.nb[q]) sig = (sig + Math.imul(this.hs[j], 2654435761)) >>> 0;
      const hit = LIVE.get(key);
      let on;
      if (hit && hit.sig === sig) on = hit.on; else { on = exposed(sc, q, this.nb[q]) ? 1 : 0; if (LIVE.size > 40000) LIVE.clear(); LIVE.set(key, { sig, on }); }
      this.live[q] = on; T.uFlag.set(q, [on]);
    }
    this.dirtyLive.clear();
    // the smooth groups: same-faction spheres within the blend of each other, each group by its least slot (as the union-find's root)
    if (this.dirtyBl) {
      // (a full build: every group walked, numbered afresh. An update keeps the groups' numbers (any number names a group: only which spheres
      // share one matters) and walks only where it must: an added sphere takes its partners' group, joining two or more renumbers the smaller
      // ones; a removed sphere that held two or more partners may have split its group, which a short walk from one of them usually rules
      // out by finding the others, else its pieces are walked and the pieces other than the first numbered afresh)
      const setGrp = (i, g) => { const o = this.grp[i]; if (o === g) return; if (o >= 0) this.grpSize.set(o, (this.grpSize.get(o) || 1) - 1); if (g >= 0) this.grpSize.set(g, (this.grpSize.get(g) || 0) + 1); this.grp[i] = g; this.dirtySph.add(i); };
      const walk = (a, g, limit = Infinity, stopAt = null, whole = false) => { // (the group of a, breadth first, numbered g (null: left as it is); at most limit spheres, or until every one of stopAt is reached; returns the spheres reached: { has(j), list }, good until the next walk)
        // (stage 5: the spheres reached marked in an array kept for it, by a number for each walk, not a Set: a dense cluster's group is thousands)
        if (!this.walkSeen || this.walkSeen.length < this.n) this.walkSeen = new Int32Array(Math.max(256, 2 * this.n));
        const S = this.walkSeen, st = (this.walkStamp = (this.walkStamp || 0) + 1), queue = [a], want = stopAt ? new Set(stopAt) : null;
        S[a] = st;
        let left = want ? want.size - (want.has(a) ? 1 : 0) : -1;
        for (let h = 0; h < queue.length && queue.length <= limit && left !== 0; h++) {
          const i = queue[h];
          if (g !== null) setGrp(i, g);
          for (const j of this.bl[i]) if (S[j] !== st) { if (g !== null && !this.fullBuild && !whole && this.grp[j] === g) continue; S[j] = st; queue.push(j); if (want && want.has(j)) left--; } // (renumbering: a sphere already of the number is of the group already, its side is not walked again)
        }
        return { has: (j) => S[j] === st, list: queue };
      };
      this.sinceRelabel++;
      if (this.fullBuild || (this.relabelDue && this.sinceRelabel >= RELABEL_FRAMES)) {
        this.relabelDue = false; this.sinceRelabel = 0;
        // (a relabel keeps the numbers: each group walked takes the number its first sphere had, if no group walked before took it, so only a
        // split-off piece is numbered afresh. Numbered afresh, every sphere's texels changed and all the spheres went up at once, mid-pan)
        const done = new Uint8Array(this.n), claimed = new Set();
        for (let a = 0; a < this.n; a++) {
          if (done[a] || !this.alive[a] || !this.bl[a].length) continue;
          const o = this.grp[a], g = !this.fullBuild && o >= 0 && !claimed.has(o) ? o : this.nextGrp++;
          claimed.add(g);
          for (const i of walk(a, g, Infinity, null, true).list) done[i] = 1;
        }
      } else {
        for (const P0 of this.blSplit) {
          const P = P0.filter((p) => this.alive[p]);
          for (const p of P) if (!this.bl[p].length) setGrp(p, -1);
          const L = P.filter((p) => this.bl[p].length);
          if (L.length < 2) continue;
          const near = walk(L[0], null, SPLIT_LOOK, L);
          if (!L.every((p) => near.has(p))) this.relabelDue = true; // (maybe split: the groups are walked afresh soon; till then the pieces share a number, which draws the same, see RELABEL_FRAMES)
        }
        for (const q of this.blAdded) {
          if (!this.alive[q] || !this.bl[q].length) continue;
          const labels = new Set(); for (const p of this.bl[q]) if (this.grp[p] >= 0) labels.add(this.grp[p]);
          let keep = -1, best = -1;
          for (const g of labels) { const z = this.grpSize.get(g) || 0; if (z > best) { best = z; keep = g; } }
          if (keep < 0) keep = this.nextGrp++;
          setGrp(q, keep);
          for (const p of this.bl[q]) if (this.grp[p] !== keep) walk(p, keep);
        }
      }
      this.blSplit.length = 0; this.blAdded.length = 0; this.fullBuild = false;
      for (const i of this.blTouched) { // (the partners' lists, by slot: the card's box pass asks whether any of them shows; the shade mode sums over them)
        if (i >= this.n || !this.alive[i]) continue;
        const l = this.bl[i].slice().sort((a, b) => a - b), at = this.blocks.write(this.snAt[i], this.snN[i], l);
        if (at !== this.snAt[i] || l.length !== this.snN[i]) this.dirtySph.add(i);
        this.snAt[i] = at; this.snN[i] = l.length;
      }
      this.dirtyBl = false; this.blTouched.clear();
    }
    // the spheres' texels: [m (relative to the origin), r^2] [faction, neighbors' first, count, group]; the shade mode's [first, count] at 2 cap + slot
    S.ensure(3 * cap);
    for (const q of this.dirtySph) {
      if (this.alive[q]) { S.set(2 * q, [this.x[q], this.y[q], this.z[q], this.r2[q]]); S.set(2 * q + 1, [this.fac[q], this.nbAt[q] < 0 ? 0 : this.nbAt[q], this.nbN[q], this.grp[q]]); S.set(2 * cap + q, [this.snAt[q] < 0 ? 0 : this.snAt[q], this.snN[q], 0, 0]); }
      else { S.set(2 * q, [0, 0, 0, -1]); S.set(2 * q + 1, [0, 0, 0, -1]); S.set(2 * cap + q, [0, 0, 0, 0]); }
    }
    this.dirtySph.clear();
    // the filled regions: a fill names its spheres by their place in the set it was made for (fill.posOf: their places' arrays, the stars' own,
    // bubblefill.js FillCache; a stale fill shown while a panning set settles was made for another set, so its indices are looked up by place,
    // not in this set), now the slots they are in. Written again only when the fill or those slots changed, as are the walls' texels.
    const regs = fill && fill.regions && fill.regions.length ? fill.regions : [], inSlot = this.inSlot;
    const slotFor = fill && fill.posOf ? (k) => { const p = fill.posOf[k], q = p ? this.slotOf.get(p) : undefined; return q === undefined ? -1 : q; } : (k) => (inSlot[k] === undefined ? -1 : inSlot[k]);
    const mapped = regs.map((rg) => ({ cands: rg.list.map(slotFor), rep: slotFor(rg.rep), pairs: rg.pairs.map(([a, b]) => [slotFor(a), slotFor(b)]) }));
    const regKey = `${fill && fill.sig}|${mapped.map((m) => `${m.cands.join(',')};${m.rep};${m.pairs.join(',')}`).join('|')}`;
    if (regKey === this.regKey && !this.wallsChanged) return;
    // (stage 5: the regions as they were and the lens walls' slots no more than before: only the walls added or dropped are written, by the
    // regions' enclosures as last worked out (a sphere that came or went is no region's candidate, or the key would have changed))
    if (regKey === this.regKey && this.encBy && this.wcap === this.wcapWritten) {
      const W = T.uWall, encBy = this.encBy, encOf = (i, j) => (encBy[i] >= 0 && this.fac[j] === encBy[i] ? 1 : encBy[j] >= 0 && this.fac[i] === encBy[j] ? 2 : 0);
      for (const w of this.wDirty) {
        const i = this.wi[w], j = this.wj[w];
        if (i < 0) { W.set(2 * w, [0, 0, 0, 0]); W.set(2 * w + 1, [-1, -1, 0, 0]); continue; }
        W.set(2 * w, [this.wn[3 * w], this.wn[3 * w + 1], this.wn[3 * w + 2], this.wk[w]]); W.set(2 * w + 1, [i, j, this.wpm[w], encOf(i, j) / 4]);
      }
      this.wDirty.clear(); this.wallsChanged = false;
      return;
    }
    this.regKey = regKey;
    for (let r = 0; r < this.nr; r++) this.blocks.release(this.regAt[r], this.regN[r]);
    const regWalls = [];
    this.nr = regs.length; this.regAt = []; this.regN = [];
    T.uReg.ensure(4 * Math.max(1, regs.length));
    const encBy = new Int32Array(this.n).fill(-1);
    regs.forEach((rg, r) => {
      const { cands, rep } = mapped[r], at = this.blocks.write(-1, 0, cands.map((v) => (v < 0 ? 0 : v)));
      this.regAt.push(at); this.regN.push(cands.length);
      const O = this.O, rfi = gf[rg.fi] ?? -1;
      T.uReg.set(4 * r, [rg.o[0] - O[0], rg.o[1] - O[1], rg.o[2] - O[2], rg.h]); T.uReg.set(4 * r + 1, [rg.n[0], rg.n[1], rg.n[2], rg.zoff]);
      T.uReg.set(4 * r + 2, [at, cands.length, rep < 0 ? 0 : rep, 0]); T.uReg.set(4 * r + 3, [rg.c[0] - O[0], rg.c[1] - O[1], rg.c[2] - O[2], rg.rad]);
      for (const q of cands) if (q >= 0 && this.fac[q] !== rfi) encBy[q] = rfi;
      for (const [i, j] of mapped[r].pairs) {
        if (i < 0 || j < 0) continue;
        const lo = Math.min(i, j), hi = Math.max(i, j), nx = this.x[hi] - this.x[lo], ny = this.y[hi] - this.y[lo], nz = this.z[hi] - this.z[lo];
        if (Math.hypot(nx, ny, nz) < 1e-9) continue;
        const k = (this.x[hi] ** 2 + this.y[hi] ** 2 + this.z[hi] ** 2 - this.x[lo] ** 2 - this.y[lo] ** 2 - this.z[lo] ** 2 - this.r2[hi] + this.r2[lo]) / 2;
        regWalls.push({ i: lo, j: hi, nx, ny, nz, k, reg: r + 1 });
      }
    });
    void spheres;
    // the walls' texels: the lens walls in their slots, then the regions' walls; each [n, k] [i, j, pm, region + 1 + enc / 4]
    this.nrw = regWalls.length;
    const W = T.uWall;
    W.ensure(2 * Math.max(1, this.wcap + this.nrw));
    const encOf = (i, j) => (encBy[i] >= 0 && this.fac[j] === encBy[i] ? 1 : encBy[j] >= 0 && this.fac[i] === encBy[j] ? 2 : 0);
    for (let w = 0; w < this.wcap; w++) {
      const i = this.wi[w], j = this.wj[w];
      if (i < 0) { W.set(2 * w, [0, 0, 0, 0]); W.set(2 * w + 1, [-1, -1, 0, 0]); continue; }
      W.set(2 * w, [this.wn[3 * w], this.wn[3 * w + 1], this.wn[3 * w + 2], this.wk[w]]); W.set(2 * w + 1, [i, j, this.wpm[w], encOf(i, j) / 4]);
    }
    regWalls.forEach((rw, e) => { const w = this.wcap + e; W.set(2 * w, [rw.nx, rw.ny, rw.nz, rw.k]); W.set(2 * w + 1, [rw.i, rw.j, 0, rw.reg + encOf(rw.i, rw.j) / 4]); });
    this.wallsChanged = false; this.wDirty.clear(); this.encBy = encBy; this.wcapWritten = this.wcap;
  }
}

/**
 * The card's binning (bubbles-glsl.js BOX_FS and BIN_FS) on the processor, rule for rule, in float64: the tests check it against buildScene's
 * own lists. world: a synced BubbleWorld; cam { C, f, r, u, cx, cy, foc }; view { x0, y0, x1, y1 }; tile (px); kS, reach, shade. Returns
 * { gw, gh, s, g, w, r }: each a list per tile of the slots (spheres, blended spheres), wall items and regions it holds, in order.
 */
export function binWorldCPU(world, cam, view, { tile = 8, kS = world.kS, reach = 0, shade = world.shade } = {}) {
  const { f, r: R, u, cx, cy, foc } = cam, E = world.eye(cam.C), cap = world.cap, S = world.tex.uSph.data, G = world.tex.uReg.data, Wt = world.tex.uWall.data, I = world.tex.uIdx.data;
  const EMPTY = [1e30, -1e30, 1e30, -1e30];
  const silh = (mx, my, mz, rad) => {
    const D2 = mx * mx + my * my + mz * mz, zc = mx * f[0] + my * f[1] + mz * f[2];
    let b = [-1e9, 1e9, -1e9, 1e9];
    if (!(D2 <= rad * rad * 1.0001 || zc < rad * 1.0001)) {
      const mr = mx * R[0] + my * R[1] + mz * R[2], mu = mx * u[0] + my * u[1] + mz * u[2], kk = zc * zc - rad * rad, ex = rad * Math.sqrt(Math.max(0, mr * mr + kk)), ey = rad * Math.sqrt(Math.max(0, mu * mu + kk));
      b = [cx + (foc * (mr * zc - ex)) / kk - 1, cx + (foc * (mr * zc + ex)) / kk + 1, cy - (foc * (mu * zc + ey)) / kk - 1, cy - (foc * (mu * zc - ey)) / kk + 1];
    }
    return { b, shows: !(zc < -rad) && !(b[1] < view.x0 || b[0] >= view.x1 || b[3] < view.y0 || b[2] >= view.y1) };
  };
  const sph = (s) => { const o = 8 * s; return [S[o] - E[0], S[o + 1] - E[1], S[o + 2] - E[2], S[o + 3]]; };
  const showsS = (s) => { const A = sph(s); if (!(A[3] > 0)) return false; const rad = Math.sqrt(A[3]); return silh(A[0], A[1], A[2], rad).shows || (kS > 0 && silh(A[0], A[1], A[2], rad + reach).shows); };
  const box = new Array(2 * cap + world.nr);
  for (let s = 0; s < cap; s++) {
    const A = sph(s);
    box[s] = EMPTY; box[cap + s] = EMPTY;
    if (!(A[3] > 0)) continue;
    const rad = Math.sqrt(A[3]), a = silh(A[0], A[1], A[2], rad), g = kS > 0 ? silh(A[0], A[1], A[2], rad + reach) : { b: EMPTY, shows: false };
    if (!(a.shows || g.shows)) continue;
    box[s] = a.b;
    if (kS > 0) { const N = 4 * (2 * cap + s), at = S[N], nn = S[N + 1]; let bl = false; for (let q = 0; q < nn; q++) if (showsS(I[at + q])) { bl = true; break; } if (bl) box[cap + s] = g.b; }
  }
  for (let q = 0; q < world.nr; q++) {
    const o = 16 * q, a = silh(G[o + 12] - E[0], G[o + 13] - E[1], G[o + 14] - E[2], G[o + 15]);
    box[2 * cap + q] = EMPTY;
    if (!a.shows) continue;
    let b = a.b, x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, ok = true;
    for (let k = 0; k < 8 && ok; k++) {
      const mx = G[o] + (k & 1 ? (G[o + 4] - 1) * G[o + 3] : 0) - E[0], my = G[o + 1] + (k & 2 ? (G[o + 5] - 1) * G[o + 3] : 0) - E[1], mz = G[o + 2] + (k & 4 ? (G[o + 6] - 1) * G[o + 3] : 0) - E[2], zc = mx * f[0] + my * f[1] + mz * f[2];
      if (zc < 0.3) { ok = false; break; }
      const sx = cx + (foc * (mx * R[0] + my * R[1] + mz * R[2])) / zc, sy = cy - (foc * (mx * u[0] + my * u[1] + mz * u[2])) / zc;
      x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
    }
    if (ok) { b = [x0 - 1, x1 + 1, y0 - 1, y1 + 1]; if (b[1] < view.x0 || b[0] >= view.x1 || b[3] < view.y0 || b[2] >= view.y1) b = EMPTY; }
    box[2 * cap + q] = b;
  }
  const gw = Math.max(1, Math.ceil((view.x1 - view.x0) / tile)), gh = Math.max(1, Math.ceil((view.y1 - view.y0) / tile));
  const covers = (b, tx, ty) => Math.floor((b[0] - view.x0) / tile) <= tx && tx <= Math.floor((b[1] - view.x0) / tile) && Math.floor((b[2] - view.y0) / tile) <= ty && ty <= Math.floor((b[3] - view.y0) / tile);
  const area = (b) => (Math.min(b[1], view.x1) - Math.max(b[0], view.x0)) * (Math.min(b[3], view.y1) - Math.max(b[2], view.y0));
  const out = { gw, gh, s: [], g: [], w: [], r: [] };
  for (let ty = 0; ty < gh; ty++) for (let tx = 0; tx < gw; tx++) {
    const s = [], g = [], w = [], r = [];
    for (let i = 0; i < cap; i++) {
      const bg = box[cap + i], blended = kS > 0 && bg[0] <= bg[1];
      if (world.tex.uFlag.data[i] > 0.5 && (shade || !blended) && covers(box[i], tx, ty)) s.push(i);
      if (kS > 0 && !shade && covers(bg, tx, ty)) g.push(i);
    }
    for (let q = 0; q < world.walls; q++) {
      const i = Wt[8 * q + 4], j = Wt[8 * q + 5], rg = Math.floor(Wt[8 * q + 7]);
      if (i < 0) continue;
      if (rg > 0) { if (covers(box[2 * cap + rg - 1], tx, ty)) w.push(q); continue; }
      const bi = box[i], bj = box[j];
      if (bi[0] <= bi[1] && bj[0] <= bj[1] && covers(area(bi) <= area(bj) ? bi : bj, tx, ty)) w.push(q);
    }
    for (let q = 0; q < world.nr; q++) if (covers(box[2 * cap + q], tx, ty)) r.push(q);
    out.s.push(s); out.g.push(g); out.w.push(w); out.r.push(r);
  }
  return out;
}

/**
 * The world's panning code run once, on a small made-up field, before a pan needs it: a scratch world built, then updated over PREWARM_FRAMES
 * frames of a pan (spheres in and out, their neighbors, walls, groups and lists) with each texture's rectangles taken. Until a function has
 * run a while, the browser interprets it, many times slower than once compiled: the first panning frames after the map opened cost 60 to 90 ms
 * more than the next ones on SwiftShader's processor (docs/galaxy-map/gpu-stage4.md section 5). bubbles-gl.js calls it when the processor is
 * idle after the map's first build. Returns the ms it took; once a page.
 */
export const PREWARM_FRAMES = 16;
let prewarmed = false;
export function prewarmWorld() {
  if (prewarmed) return 0;
  prewarmed = true;
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  let s = 12345;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
  const all = [];
  for (let i = 0; i < 900; i++) all.push({ pos: [(rnd() - 0.5) * 120, (rnd() - 0.5) * 120, (rnd() - 0.5) * 20], r: 1.2 + rnd() * 4, fi: Math.floor(rnd() * 2) });
  const w = new BubbleWorld(), facs = ['a', 'b'], cols = [[255, 205, 110], [120, 200, 255]];
  for (let f = 0; f <= PREWARM_FRAMES; f++) {
    const cx = -20 + f * 1.5, set = all.filter((q) => Math.abs(q.pos[0] - cx) < 25 && Math.abs(q.pos[1]) < 25);
    if (f === PREWARM_FRAMES) set.length = Math.max(0, set.length - 3); // (a removal that may split a group: the relabel's walk)
    w.relabelDue = w.relabelDue || f === PREWARM_FRAMES; w.sinceRelabel = f === PREWARM_FRAMES ? RELABEL_FRAMES : w.sinceRelabel;
    w.sync(set, facs, cols, null, { kS: 2, C: [cx + (f === PREWARM_FRAMES ? REBASE_LY + 1 : 0), -40, 20] }); // (the last frame far from the origin: the rebase too)
    for (const T of Object.values(w.tex)) T.takeRects();
  }
  return (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
}
