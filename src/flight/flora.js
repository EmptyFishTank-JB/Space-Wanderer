// The flora (docs/flora/README.md): modeled trees, shrubs, cacti, grasses and flowers in the place of the old crossed blades and cones, on the graphics card only (the processor draws the
// old plants, as it always has). This half is the card-free part, so Node tests it: what each plant is (flora-place.js), which level of detail it is drawn at, the far trees' list and the
// near grass's patches, packed for gpu-flora.js.
//
// NEAR: the plants render.js detail() finds round the eye (the same cells and seeds: ~1,500 in a frame, out to NEAR_REACH), each picked once (flora-place.js pickPlant, kept on its instance)
// and drawn at a level by its height on screen at the real focal length: lod0 over 56 px, lod1 over 26, lod2 over 16, else its impostor, 15% of hysteresis; a change of level is a dithered
// crossfade of 0.35 s, mesh to mesh (and the impostor's band too), so nothing pops.
// FAR: the trees from the near list's reach out to FAR_REACH (3.2 km) are a list kept on the card relative to an anchor (gathered again, a slice a frame, once the eye is ANCHOR_MOVE from it),
// thinned with distance as (360 / d)^1.5 by each tree's rank: a rank lattice of strides 4, 2 and 1 (the trees kept far out are the ones on the coarse lattice), so the thinning is the same
// whatever the anchor and fades rather than pops. Their impostors fade between 1.2 and 0.5 px tall.
// GRASS: blades drawn by the card on the cube lattice's ~4 m cells round the eye out to GRASS_REACH (~42 m at 1X), their corners' heights the ground's.
import { v3, atLatLon, relief, rockFrame } from './world3d.js';
import { hash } from '../render/gfx.js';
import { scatterLayer, latticeOf, layerSeed, placeAt, cellHash, cleared, dryBare, hasScatter } from './scatter.js';
import { heightAt } from './terrain-sample.js';
import { versionOf, TERRAIN_V2 } from './terrain-version.js';
import { cellSizeM, cellCenter, projectToFace, faceDir, latticeLevel, cellsPerEdge, NARROWEST, dirToFace } from './cubesphere.js';
import { wetV1, v1Plant, growsFlora } from './flora-cells.js';
export { wetV1, v1Plant, growsFlora };
import { floraOf, pickPlant, grassAt, warmLand, TREES, floraGenOn } from './flora-place.js';
import { windOf } from './weather.js';
import { windAt } from './sea.js';
import { eastNorth } from './dry-regions.js';
import { wrap } from './card-time.js';
import { FLORA_WRAP, GUST_P } from './gpu-flora-glsl.js';
import { speciesOf } from './flora-assets.js';

/** ?floravary=1: each plant's own lean, bend, crown and leaf color, and the gust field, on every world (by default version 4's only: flora-place.js floraGenOn). */
const VARY_Q = typeof location !== 'undefined' && /[?&]floravary=1\b/.test(location.search || '');
/** The gust field's carry down the wind (m/s, at full strength; 40% of it in a calm). */
export const GUST_SPEED = 11;
/** ?flora=0: the old plants (blades and cones) on the card too. */
export const floraWanted = (search = (typeof location !== 'undefined' && location.search) || '') => !/[?&]flora=0\b/.test(search || '');
/** The near list's reach (m): render.js detail()'s plant layer; and the band the far list takes over in. */
export const NEAR_REACH = 170, NEAR_BAND = 20;
/** The far trees' reach (m), how far the eye goes before they are gathered again, and the thinning's constant (m). */
export const FAR_REACH = 3200, ANCHOR_MOVE = 250, THIN_M = 360;
/** Within this the far list's trees stand on the ground's own height (m); the gathering's time a frame (ms). */
export const EXACT_M = 420, FAR_MS = 2.5;
/** The near grass's reach (m) and its patches' cell (m, asked of the lattice). */
export const GRASS_REACH = 42, GRASS_CELL = 4;
/** The levels' thresholds (px tall at 1X), the hysteresis, the crossfade (s). */
export const LOD_PX = [56, 26, 16], HYST = 1.15, FADE_S = 0.35;
/** Floats an instance (four vec4s: place and species-variant; up and scale; yaw, fade, phase, flags; tint and stiffness). */
export const INST = 16;

/** The thinning's share kept at distance d (m). */
export const keepAt = (d) => Math.min(1, (THIN_M / Math.max(d, 1)) ** 1.5);
/** A cell's rank (0..1): the coarse lattice's cells first (strides 4, then 2, then the rest), each within its class by a hash. */
export function rankOf(i, j, h) {
  if ((i & 3) === 0 && (j & 3) === 0) return h / 16;
  if ((i & 1) === 0 && (j & 1) === 0) return 1 / 16 + (h * 3) / 16;
  return 1 / 4 + (h * 3) / 4;
}
/** A plant's turn about its up (rad) and its wind phase (turns), from its draws: the mesh and the impostor share them. */
export const yawOf = (it) => ((it.h3 * 13.37) % 1) * 2 * Math.PI;
export const phaseOf = (it) => (it.h1 * 7.1 + it.h2 * 3.3) % 1;

/** The level a plant is drawn at for its height on screen px (1X), given the level it had (hysteresis: a finer level is taken at HYST times its threshold, given up below it). 3: the impostor. */
export function lodFor(px, was = -1) {
  const nat = (k) => (px > LOD_PX[0] * k ? 0 : px > LOD_PX[1] * k ? 1 : px > LOD_PX[2] * k ? 2 : 3);
  if (was < 0) return nat(1);
  const up = nat(HYST), down = nat(1);
  return up < was ? up : down > was ? down : was;
}

/** The wind at the eye: { dir (body frame, unit, along the ground), k (0..1 strength) }. */
export function windHere(body, nB) {
  if (!body.atmosphere && !(body.b && body.b.type === 'earth_like')) return { dir: [1, 0, 0], k: 0 };
  let e, n, U;
  if (body.basis) [e, n] = eastNorth(body, nB); else { e = [1, 0, 0]; n = [0, 1, 0]; }
  if (body.seas) { const w = windAt(body, nB); U = w.U; const c = Math.cos(w.dir), s = Math.sin(w.dir); return { dir: v3.norm(v3.add(v3.mul(e, c), v3.mul(n, s))), k: Math.min(1, Math.max(0.12, U / 16)) }; }
  const sl = body.basis ? v3.dot(nB, body.basis[2]) : 0, w = windOf(sl), m = Math.hypot(w.u, w.v) || 1;
  U = m * 7;
  return { dir: v3.norm(v3.add(v3.mul(e, w.u / m), v3.mul(n, w.v / m))), k: Math.min(1, Math.max(0.12, U / 16)) };
}

/** Terrain versions 2 and 3's plant of a lattice cell, as scatter.js instanceAt makes it but not kept in its store (the far list would crowd the near plants out of it), or null. */
export function v2Plant(body, layer, f, ix, iy, hOf = null) {
  const dir = placeAt(body, layer, f, ix, iy);
  if (!dir || dryBare(body, layer, dir) || cleared(body, dir)) return null;
  const s = layerSeed(body, layer, f), h = (k) => cellHash(ix, iy, s, k);
  return { dir, nn: dir, G: v3.mul(dir, body.R + (hOf ? hOf(dir) : heightAt(body, dir))), h1: h(13), h2: h(14), h3: h(15) };
}

export class Flora {
  /** assets: flora-assets.js parseFlora's. */
  constructor(assets) {
    this.A = assets;
    this.near = { buf: new Float32Array(4096 * INST * 2), n: 0, groups: [], imp: 0 };
    this.far = { body: null, anchor: null, buf: null, n: 0, job: null, gen: 0 };
    this.grass = { buf: new Float32Array(1024 * INST), n: 0, hk: new Map(), pk: new Map(), body: null };
    this.clock = 0; this.last = null;
    this.stats = { near: 0, meshes: 0, imps: 0, far: 0, grass: 0, fading: 0, ms: 0 };
  }

  /** A system left (gpu-flora.js): the far list's and the grass's world let go (each held its body; made again for the next world drawn). */
  forgetWorld() { const F = this.far, G = this.grass; F.body = null; F.anchor = null; F.job = null; F.n = 0; F.gen++; G.body = null; G.hk.clear(); G.pk.clear(); G.n = 0; this.hg = null; }

  /** The species-variant row and the record of a plant's pick. */
  svOf(pk) {
    const sp = speciesOf(this.A, pk.id);
    if (!sp) return null;
    return sp.variants[Math.min(sp.variants.length - 1, pk.v)];
  }

  /**
   * The frame's near plants (detail()'s sink list: { rel, it, dist }), each picked, its level chosen and its crossfade run, packed by mesh: this.near { buf, n, groups: [{ key, lod (0..2), pack,
   * first, count, start, n }], imp (start of the impostors' instances), nImp }. now: seconds (the page's clock: a crossfade runs in real time). f1x: the focal length at 1X (px). baked(sv): the
   * impostor of a species-variant is ready (else its level 2 stands in).
   */
  nearFrame(body, plants, now, f1x, baked) {
    const fl = floraOf(body), N = this.near, by = new Map(), imps = [];
    // (a plant's numbers that do not change with the eye are kept with it (C); a frame's record is one of a pool kept between frames: no object made or copied a plant a frame, the same instances packed)
    const pool = this.nearPool || (this.nearPool = []), alien = fl && fl.family === 'alien' ? 1 : 0;
    let np = 0, fading = 0;
    const rec = (c, rel, fade, lod, v) => { const r = pool[np] || (pool[np] = { c: null, rel: null, fade: 0, lod: 0, v: null }); np++; r.c = c; r.rel = rel; r.fade = fade; r.lod = lod; r.v = v; return r; };
    const push = (key, r) => { let a = by.get(key); if (!a) by.set(key, (a = [])); a.push(r); };
    for (const p of plants) {
      const it = p.it;
      if (!it) continue;
      const pk = pickPlant(body, it, fl);
      if (!pk) continue;
      const v = this.svOf(pk);
      if (!v) continue;
      // (a shrub or ground plant wider than it is tall, an agave, takes its level by its width: by its height alone it was an impostor a dozen meters off)
      const dist = p.dist ?? Math.hypot(p.rel[0], p.rel[1], p.rel[2]), h = (pk.tree ? v.h : Math.max(v.h, v.r)) * pk.s, px = (f1x * h) / Math.max(dist, 0.1);
      // (the level: by height on screen; a change starts a crossfade from the level it had)
      const st = it._lod || (it._lod = { cur: lodFor(px), prev: -1, t0: -1e9 });
      const want = lodFor(px, st.cur);
      if (want !== st.cur) { st.prev = st.cur; st.cur = want; st.t0 = now; }
      let f = (now - st.t0) / FADE_S;
      if (f >= 1 || st.prev < 0) { f = 1; st.prev = -1; }
      // (past the near list's reach the far list takes the trees over: they go out over its band as it brings them in, on the complementary dither)
      const out = Math.max(0, Math.min(1, (NEAR_REACH - dist) / NEAR_BAND));
      if (out <= 0) continue;
      let c = it._fc;
      if (!c || c.pk !== pk || c.A !== this.A || c.alien !== alien) c = it._fc = { pk, A: this.A, up: it.nn, s: pk.s, yaw: yawOf(it), ph: phaseOf(it), tint: pk.tint, stiff: speciesOf(this.A, pk.id).stiff, alien, sv: v.sv };
      const lv = (l) => (l === 3 && !baked(v.sv) ? 2 : l);
      const cur = lv(st.cur);
      if (f < 1 && lv(st.prev) !== cur) {
        fading++;
        const a = lv(st.prev);
        if (a === 3) imps.push(rec(c, p.rel, 1 + f, 3, v));
        if (a < 3) push(v.sv * 3 + a, rec(c, p.rel, 1 + f, a, v));
        if (cur === 3) imps.push(rec(c, p.rel, f, 3, v)); else push(v.sv * 3 + cur, rec(c, p.rel, f, cur, v));
      } else {
        const fade = out < 1 && pk.tree ? 2 - out : out < 1 ? out : 1; // (a tree goes out as the far list comes in; anything else only fades)
        if (cur === 3) imps.push(rec(c, p.rel, fade, 3, v)); else push(v.sv * 3 + cur, rec(c, p.rel, fade, cur, v));
      }
    }
    // pack: a group a mesh, then the impostors
    let n = 0;
    let total = imps.length;
    for (const a of by.values()) total += a.length;
    if (N.buf.length < total * INST) N.buf = new Float32Array(Math.ceil(total * 1.5) * INST);
    N.groups = [];
    for (const [key, list] of by) {
      const l0 = list[0], lod = l0.v.lods[l0.lod];
      N.groups.push({ key, lod: l0.lod, pack: lod.pack, first: lod.first, count: lod.count, start: n, n: list.length });
      for (const r of list) packRec(N.buf, n++, r);
    }
    N.imp = n;
    for (const r of imps) packRec(N.buf, n++, r);
    N.n = n; N.nImp = imps.length;
    for (let k = 0; k < np; k++) { pool[k].c = null; pool[k].rel = null; pool[k].v = null; } // (nothing of this frame's plants held on to)
    this.stats.near = plants.length; this.stats.meshes = N.imp; this.stats.imps = imps.length; this.stats.fading = fading;
    return N;
  }

  /**
   * The far trees' list, gathered a slice at a time (budget: milliseconds of this frame) once the eye is ANCHOR_MOVE from its anchor: true when a new list is ready (this.far { anchor (km,
   * body-fixed), buf (INST floats a tree, its place relative to the anchor in m, the rank in the fade's slot), n }). tex: the world's texture (version 1's seas).
   */
  farFrame(body, eyeB, tex, budget = globalThis.__floraFarMs || FAR_MS) { // (__floraFarMs: a tool's own slice, tools/flora-shots.mjs: a software card's frames are seconds long)
    const F = this.far, ok = globalThis.__floraOnly || '';
    if (F.onlyKey !== ok) { F.onlyKey = ok; F.anchor = null; F.job = null; } // (a tool's species override changed: gather again)
    if (!growsFlora(body)) { if (F.body !== body) { F.body = body; F.n = 0; F.anchor = null; F.job = null; } return false; }
    const moved = F.anchor && F.body === body ? v3.len(v3.sub(eyeB, F.anchor)) * 1000 : Infinity;
    if (!F.job && moved > ANCHOR_MOVE) F.job = this.farJob(body, eyeB.slice(), tex);
    if (!F.job) return false;
    // (nothing standing yet, as on arriving: a bigger slice, so the trees are up in a second or two)
    const r = F.job.next(F.n === 0 || F.body !== body ? budget * 3 : budget);
    if (!r.done) return false;
    const { buf, n, anchor } = r.value;
    F.job = null; F.body = body; F.anchor = anchor; F.buf = buf; F.n = n; F.gen++;
    this.stats.far = n;
    return true;
  }

  /**
   * The far list's gathering, as a generator taking a time budget (ms) each step. A tree within EXACT_M stands on the ground's own height (the near list's, so it is the same plant where they
   * meet); farther out on heights read from a grid on the cube faces (40 m to 800 m out, 80 m to 1.6 km, 160 m past: a pixel's worth or less), a few thousand reads instead of one a tree.
   */
  *farJob(body, eyeB, tex) {
    const fl = floraOf(body), d0 = v3.norm(eyeB), Rm = body.R * 1000, A = this.A, v2 = versionOf(body) >= TERRAIN_V2 && hasScatter(body);
    // (the list packed as it is gathered: no long packing at the end)
    let buf = new Float32Array(4096 * INST), n = 0;
    const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    let deadline = 0, cnt = 0;
    const resume = (b) => { deadline = now() + b; }; // (the clock read after the pause, not before it: a frame passes between)
    resume(yield);
    // (the world's land heights first, a slice at a time: a generated world's or Earth's tree line is reckoned from them, flora-place.js)
    if (fl && fl.family === 'earth') while (!warmLand(body, Math.max(0, deadline - now()))) resume(yield);
    const tick = () => { if (++cnt < 32) return false; cnt = 0; return now() > deadline; }; // (a plant read counts 8: its heights are the dear part, tens of us each, more on fresh ground with rivers)
    const exact = v2 ? (d) => heightAt(body, d) : (d) => relief(body, d), grid = this.heightGrid(body, exact);
    const hFor = (dist) => (dist < EXACT_M ? exact : (d) => grid(d, dist < 800 ? 0 : dist < 1600 ? 1 : 2));
    const reach = FAR_REACH + ANCHOR_MOVE, near2 = 0;
    const take = (it, rank) => {
      const pk = pickPlant(body, it, fl);
      if (!pk || !pk.tree) return;
      const sp = speciesOf(A, pk.id);
      if (!sp) return;
      const v = sp.variants[Math.min(sp.variants.length - 1, pk.v)];
      if ((n + 1) * INST > buf.length) { const bigger = new Float32Array(buf.length * 2); bigger.set(buf); buf = bigger; }
      packInst(buf, n++, { rel: v3.mul(v3.sub(it.G, eyeB), 1000), up: it.nn, s: pk.s, yaw: yawOf(it), ph: phaseOf(it), tint: pk.tint, stiff: sp.stiff, alien: fl.family === 'alien' ? 1 : 0, sv: v.sv, fade: rank });
    };
    // (the three passes: the stride-4 cells out to the reach, the stride-2 ones while the thinning keeps more than a sixteenth, the rest while it keeps more than a quarter)
    const passes = [[4, reach], [2, Math.min(reach, THIN_M * 16 ** (2 / 3) + ANCHOR_MOVE)], [1, Math.min(reach, THIN_M * 4 ** (2 / 3) + ANCHOR_MOVE)]];
    const inClass = (i, j, st) => (st === 4 ? (i & 3) === 0 && (j & 3) === 0 : st === 2 ? (i & 1) === 0 && (j & 1) === 0 && !((i & 3) === 0 && (j & 3) === 0) : !((i & 1) === 0 && (j & 1) === 0));
    if (v2) {
      const layer = scatterLayer('plant'), { K } = latticeOf(body, layer), cell = cellSizeM(Rm, K), at = [0, 0, 0];
      for (let f = 0; f < 6; f++) {
        const p = projectToFace(d0, f);
        if (!p) continue;
        const ci = Math.floor(((p.u + 1) / 2) * K), cj = Math.floor(((p.v + 1) / 2) * K), s = layerSeed(body, layer, f);
        for (const [st, rr] of passes) {
          const span = Math.ceil(rr / (NARROWEST * cell)), keepMin = keepAt(rr - ANCHOR_MOVE);
          const j0 = Math.max(0, cj - span), j1 = Math.min(K - 1, cj + span), i0 = Math.max(0, ci - span), i1 = Math.min(K - 1, ci + span);
          for (let j = j0; j <= j1; j++) {
            const ia = Math.ceil(i0 / st) * st;
            for (let i = ia; i <= i1; i += st === 1 ? 1 : st) {
              if (!inClass(i, j, st)) continue;
              const rank = rankOf(i, j, cellHash(i, j, s, 31));
              const dEst = Math.hypot(i - ci, j - cj) * cell * NARROWEST;
              if (dEst > rr || rank >= Math.max(keepMin, keepAt(dEst - ANCHOR_MOVE))) continue;
              faceDir(f, cellCenter(K, i), cellCenter(K, j), at);
              const dd = Math.acos(Math.min(1, v3.dot(at, d0))) * Rm;
              if (dd > rr + cell || rank >= keepAt(dd - ANCHOR_MOVE - cell)) continue;
              const it = v2Plant(body, layer, f, i, j, hFor(dd));
              cnt += 7;
              if (it) take(it, rank);
              if (tick()) resume(yield);
            }
            if (tick()) resume(yield);
          }
        }
      }
    } else {
      const R0 = body.R, dth = 7 / 1000 / R0, lat = Math.asin(Math.max(-1, Math.min(1, v3.dot(d0, body.basis[2])))), lon = Math.atan2(v3.dot(d0, body.basis[1]), v3.dot(d0, body.basis[0]));
      const ic = Math.floor(lat / dth);
      for (const [st, rr] of passes) {
        const nr = Math.ceil(rr / 7), keepMin = keepAt(rr - ANCHOR_MOVE);
        for (let i = ic - nr; i <= ic + nr; i++) {
          const dph = dth / Math.max(0.15, Math.cos((i + 0.5) * dth)), jc = Math.floor(lon / dph), m = Math.ceil((nr * dth) / dph) + 1;
          const di = (i - ic) * 7;
          const ja = Math.ceil((jc - m) / st) * st;
          for (let j = ja; j <= jc + m; j += st === 1 ? 1 : st) {
            if (!inClass(i, j, st)) continue;
            const dEst = Math.hypot(di, (j - jc) * dph * R0 * 1000 * Math.max(0.15, Math.cos((i + 0.5) * dth))) - 10;
            if (dEst > rr) continue;
            const rank = rankOf(i, j, hash(i, j, (body.seed || 1) + 31));
            if (rank >= Math.max(keepMin, keepAt(dEst - ANCHOR_MOVE))) continue;
            const it = v1Plant(body, tex, i, j, hFor(dEst + 10));
            cnt += 7;
            if (it) take(it, rank);
            if (tick()) resume(yield);
          }
          if (tick()) resume(yield);
        }
      }
    }
    void near2;
    return { buf: buf.subarray(0, Math.max(1, n) * INST), n, anchor: eyeB };
  }

  /** Heights (km) read from grids on the cube faces, bilinear between their corners: level 0 cells of 40 m, 1 of 80 m, 2 of 160 m; the corners kept (for the world) across gatherings. */
  heightGrid(body, exact) {
    const Rm = body.R * 1000, key0 = `${body.seed}:${body.relief}:${body.terrainVersion}`;
    if (!this.hg || this.hg.key !== key0) this.hg = { key: key0, map: new Map() };
    const M = this.hg.map, L0 = latticeLevel(Rm, 40);
    return (d, lvl) => {
      const K = cellsPerEdge(Math.max(0, L0 - lvl)), { f, u, v } = dirToFace(d), x = ((u + 1) / 2) * K, y = ((v + 1) / 2) * K, i = Math.min(K - 1, Math.floor(x)), j = Math.min(K - 1, Math.floor(y)), fx = x - i, fy = y - j;
      const at = (a, b) => {
        const k = ((lvl * 6 + f) * (K + 1) + a) * (K + 1) + b; // (a number, not a string: this is the gathering's inner loop)
        let h = M.get(k);
        if (h === undefined) { h = exact(faceDir(f, -1 + (2 * a) / K, -1 + (2 * b) / K)); M.set(k, h); if (M.size > 40000) M.delete(M.keys().next().value); }
        return h;
      };
      return (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy;
    };
  }

  /**
   * The near grass's patches round the eye (this.grass { buf, n }): a lattice cell about GRASS_CELL m across each, its corner (eye-relative m), edges and corners' heights, the grass's share and
   * color from the biome. Heights and biomes are kept by cell.
   */
  grassFrame(body, eyeB, tex) {
    const G = this.grass;
    G.n = 0;
    if (!growsFlora(body)) return G;
    if (G.body !== body) { G.body = body; G.hk.clear(); G.pk.clear(); }
    const fl = floraOf(body), Rm = body.R * 1000, d0 = v3.norm(eyeB), level = latticeLevel(Rm, GRASS_CELL), K = cellsPerEdge(level), cell = cellSizeM(Rm, K);
    const v2 = versionOf(body) >= TERRAIN_V2 && hasScatter(body), plantL = scatterLayer('plant');
    const hEye = (v3.len(eyeB) - body.R - (v2 ? heightAt(body, d0) : relief(body, d0))) * 1000;
    if (hEye > GRASS_REACH * 1.5) { this.stats.grass = 0; return G; }
    // (the cells' keys as numbers, not strings: this runs for every patch round the eye, every frame; K + 1 by K + 1 a face, exact in a double for any lattice level)
    const K1 = K + 1, kOf = (f, i, j) => (f * K1 + i) * K1 + j;
    if (G.K !== K) { G.K = K; G.hk.clear(); G.pk.clear(); } // (a key holds only for its level's K)
    const hOf = (f, i, j) => {
      const key = kOf(f, i, j);
      let h = G.hk.get(key);
      if (h === undefined) {
        const d = faceDir(f, -1 + (2 * i) / K, -1 + (2 * j) / K);
        h = { d, h: v2 ? heightAt(body, d) : relief(body, d) };
        G.hk.set(key, h);
        if (G.hk.size > 6000) G.hk.delete(G.hk.keys().next().value);
      }
      return h;
    };
    const span = Math.ceil((GRASS_REACH + cell) / (NARROWEST * cell));
    for (let f = 0; f < 6; f++) {
      const p = projectToFace(d0, f);
      if (!p) continue;
      const ci = Math.floor(((p.u + 1) / 2) * K), cj = Math.floor(((p.v + 1) / 2) * K);
      for (let j = Math.max(0, cj - span); j <= Math.min(K - 1, cj + span); j++) for (let i = Math.max(0, ci - span); i <= Math.min(K - 1, ci + span); i++) {
        const c = faceDir(f, cellCenter(K, i), cellCenter(K, j)), dd = Math.acos(Math.min(1, v3.dot(c, d0))) * Rm;
        if (Math.hypot(dd, hEye) > GRASS_REACH + cell) continue;
        const key = kOf(f, i, j);
        let pz = G.pk.get(key);
        if (pz === undefined) {
          const c00 = hOf(f, i, j);
          pz = null;
          const off = (v2 ? cleared(body, c) || dryBare(body, plantL, c) : wetV1(body, tex, c) || (body.flats || []).some((fl2) => fl2.city && Math.acos(Math.min(1, v3.dot(c, fl2.n))) * body.R < fl2.r));
          const ga = off ? null : grassAt(body, c, c00.h, fl);
          if (ga) pz = { k: ga.k, col: (Math.round(ga.c[0]) << 16) + (Math.round(ga.c[1]) << 8) + Math.round(ga.c[2]), seed: ((f * 73856093) ^ (i * 19349663) ^ (j * 83492791)) & 0xffff, hc: v2 ? heightAt(body, c) : relief(body, c) };
          G.pk.set(key, pz);
          if (G.pk.size > 4000) G.pk.delete(G.pk.keys().next().value);
        }
        if (!pz) continue;
        const a = hOf(f, i, j), e = hOf(f, i + 1, j + 1), R = body.R, h0 = a.h;
        // (the patch's u and v edges taken so u x v points out of the ground: half the cube's faces have their axes the other way round)
        let b = hOf(f, i + 1, j), cc = hOf(f, i, j + 1);
        { const u = v3.sub(b.d, a.d), w = v3.sub(cc.d, a.d); if (v3.dot(v3.cross(u, w), a.d) < 0) { const t = b; b = cc; cc = t; } }
        const P = (q) => [(q.d[0] * (R + h0) - eyeB[0]) * 1000, (q.d[1] * (R + h0) - eyeB[1]) * 1000, (q.d[2] * (R + h0) - eyeB[2]) * 1000];
        const o = P(a), pu = P(b), pv = P(cc);
        if (G.buf.length < (G.n + 1) * INST) { const nb = new Float32Array(G.buf.length * 2); nb.set(G.buf); G.buf = nb; }
        const k = G.n++ * INST, B = G.buf;
        B[k] = o[0]; B[k + 1] = o[1]; B[k + 2] = o[2]; B[k + 3] = pz.k;
        B[k + 4] = pu[0] - o[0]; B[k + 5] = pu[1] - o[1]; B[k + 6] = pu[2] - o[2]; B[k + 7] = (b.h - h0) * 1000;
        B[k + 8] = pv[0] - o[0]; B[k + 9] = pv[1] - o[1]; B[k + 10] = pv[2] - o[2]; B[k + 11] = (cc.h - h0) * 1000;
        // (w: the middle's height over the corners' mean, m: the blades follow a tent through it, so a bump inside the cell does not bury them)
        B[k + 12] = pz.col; B[k + 13] = (e.h - h0) * 1000; B[k + 14] = pz.seed; B[k + 15] = (pz.hc - (a.h + b.h + cc.h + e.h) / 4) * 1000;
      }
    }
    this.stats.grass = G.n;
    return G;
  }

  /**
   * The wind and the clocks for the shaders: { wind [x, y, z, k], clock [t, gust phase, 0, alien], vary [on, the gust field's offset (m)] }. t: the mission's clock (s). The gust field is
   * carried down the wind at GUST_SPEED, the carry summed frame by frame (a change of the wind's way turns it, it never jumps), the offset wrapped to its period in float64. vary is on where
   * the plants are the climate's (version 4: flora-place.js floraGenOn), or everywhere with ?floravary=1.
   */
  uniformsOf(body, eyeB, t) {
    const nB = v3.norm(eyeB), w = windHere(body, nB), fl = floraOf(body);
    const eyeM = v3.mul(eyeB, 1000), gust = wrap(v3.dot(eyeM, w.dir) * ((2 * Math.PI) / 70), 2 * Math.PI);
    const g = this.gust || (this.gust = { t: t, adv: [0, 0, 0] }), dt = Math.max(0, Math.min(0.25, t - g.t)), sp = GUST_SPEED * (0.4 + 0.6 * w.k);
    g.t = t; g.adv = g.adv.map((a, i) => wrap(a + w.dir[i] * sp * dt, GUST_P));
    const on = floraGenOn(body) || VARY_Q ? 1 : 0;
    return { wind: [...w.dir, w.k], clock: [wrap(t, FLORA_WRAP), gust, 0, fl && fl.family === 'alien' ? 1 : 0], vary: [on, ...eyeM.map((x, i) => wrap(x - g.adv[i], GUST_P))] };
  }
}

/** A near plant's frame record (nearFrame's: its kept numbers c, where it is, its fade) into buf at k: packInst's floats. */
function packRec(buf, k, r) {
  const o = k * INST, c = r.c, rel = r.rel;
  buf[o] = rel[0]; buf[o + 1] = rel[1]; buf[o + 2] = rel[2]; buf[o + 3] = c.sv;
  buf[o + 4] = c.up[0]; buf[o + 5] = c.up[1]; buf[o + 6] = c.up[2]; buf[o + 7] = c.s;
  buf[o + 8] = c.yaw; buf[o + 9] = r.fade; buf[o + 10] = c.ph; buf[o + 11] = c.alien;
  buf[o + 12] = c.tint[0]; buf[o + 13] = c.tint[1]; buf[o + 14] = c.tint[2]; buf[o + 15] = c.stiff;
}
/** One instance's four vec4s into buf at k. */
export function packInst(buf, k, r) {
  const o = k * INST;
  buf[o] = r.rel[0]; buf[o + 1] = r.rel[1]; buf[o + 2] = r.rel[2]; buf[o + 3] = r.sv;
  buf[o + 4] = r.up[0]; buf[o + 5] = r.up[1]; buf[o + 6] = r.up[2]; buf[o + 7] = r.s;
  buf[o + 8] = r.yaw; buf[o + 9] = r.fade; buf[o + 10] = r.ph; buf[o + 11] = r.alien;
  buf[o + 12] = r.tint[0]; buf[o + 13] = r.tint[1]; buf[o + 14] = r.tint[2]; buf[o + 15] = r.stiff;
}
void rockFrame;
