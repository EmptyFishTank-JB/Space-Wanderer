// A set of .glb files drawn by the card's models pass (src/flight/gpu-models.js planScene, gpu-models-draw.js): the exterior's levels crossfaded by
// size (lod.js), the interior's zones streamed by where the eye is (zones.js), the kit pieces drawn as instances, the moving parts posed, and every
// first upload kept within a per-frame budget so streaming never stalls a frame (nothing is read back). The lighting is the pass's own: a .glb's
// chunk is just another mesh of the plain model kind (MODE.model), so the star, the ambient, planetshine, a giant's air light per pixel (AIRLIGHT),
// lightning and the float frame's glow all reach it as they reach a ship.
//
// A set comes from a folder with a manifest.json (tools/glb-manifest.mjs writes one; docs/engine/glb-loader.md), or from one file. In the scene it is
// a model { mesh: 'glb', glb: <GlbSet>, p, f, r, u } (or an aerostat kind whose AERO_KINDS entry names a set: src/flight/aerostat.js), and its frame
// is the model's (x fore, y starboard, z up, meters).
import { loadGlb } from './load.js';
import { LodFade, thresholdsOf, lodPx, lodPick } from './lod.js';
import { zoneGraph, zoneAt, wantedZones, visibleZones, planEviction, hops, clipRect } from './zones.js';
import { collisionWorld } from './collide.js';

/** The reference lens's focal length (src/render/celestial.js FOCAL_REF: 160 / tan(0.625), tests/glb-view.test.mjs keeps them equal). */
export const GLB_FOCAL_REF = 160 / Math.tan(0.625);

/**
 * The budgets: uploadBytes (the most first-time mesh bytes sent to the card in a frame; one chunk always goes, so a stream always moves), zoneBytes
 * (the card bytes of zones kept loaded, past which far ones go), minPx (a chunk smaller than this on screen is not drawn: sub-pixel), loads (files
 * loading at once), outsideReach (m: how near a doorway to the outside must be, from outside, for its zone to load).
 */
export const GLB_BUDGET = { uploadBytes: 4 << 20, zoneBytes: 256 << 20, minPx: 0.3, loads: 2, outsideReach: 250 };

const EMPTY = new Map();
let nextEntry = 1;
/** A chunk as the models pass's mesh entry (gpu-models-draw.js meshOf uploads it the first time it is drawn or preloaded). */
function entryOf(c, label) {
  return { id: `glb${nextEntry++}:${label}`, version: 1, verts: c.verts, table: c.table, nVerts: c.nVerts, nPolys: c.tris, tris: c.tris, radius: c.radius, groups: EMPTY, byGroup: EMPTY, kind: 'glb', bytes: c.bytes };
}
/** An asset with every chunk's entry made: { ...asset, label, bytes (the card's) }. */
export function wrapAsset(asset, label) {
  for (const [i, c] of asset.chunks.entries()) c.entry = entryOf(c, `${label}/c${i}`);
  for (const [mi, m] of asset.meshes.entries()) for (const [i, c] of m.chunks.entries()) c.entry = entryOf(c, `${label}/m${mi}.${i}`);
  asset.label = label;
  asset.bytes = asset.stats.bytes;
  return asset;
}
/** An asset's entries; with kit (the shared kit's meshes by name), without the meshes it stands in for (never drawn, never sent). */
const entriesOf = (asset, kit = null) => [...asset.chunks.map((c) => c.entry), ...asset.meshes.filter((m) => !(kit && m.kit && kit.has(m.kit))).flatMap((m) => m.chunks.map((c) => c.entry))];

// ───── what the card holds, by store (a card made again starts afresh with a new store) ─────
const sentBy = new WeakMap(), stores = new Set();
const sentSet = (store) => { let s = sentBy.get(store); if (!s) { s = new Set(); sentBy.set(store, s); stores.add(store); } return s; };
/** Whether an entry is on the card of a store. */
export const isSent = (store, e) => sentSet(store).has(e.id);
/** Let go of entries: the card's copies dropped at its next frame (gpu-models-draw.js draws S.evicted). */
export function dropEntries(entries) {
  for (const store of stores) {
    const s = sentBy.get(store);
    if (!s) continue;
    const ids = entries.filter((e) => s.has(e.id)).map((e) => e.id);
    if (!ids.length) continue;
    for (const id of ids) s.delete(id);
    store.evicted = (store.evicted || []).concat(ids);
  }
}

/** A frame's context for the sets drawn in it (planScene makes one): { store, view, budget (bytes left), preload [], stats }. */
export function glbFrame(store, view) {
  return { store, view, budget: GLB_BUDGET.uploadBytes, sentNow: 0, preload: [], stats: { chunks: 0, instances: 0, culled: 0, tiny: 0, uploads: 0, uploadBytes: 0, waiting: 0 } };
}
/** Whether an entry may be drawn this frame: on the card, or sent now within the budget (one always goes). */
function admit(ctx, e) {
  const s = sentSet(ctx.store);
  if (s.has(e.id)) return true;
  if (ctx.budget < e.bytes && ctx.sentNow > 0) { ctx.stats.waiting++; return false; }
  s.add(e.id); ctx.budget -= e.bytes; ctx.sentNow++; ctx.stats.uploads++; ctx.stats.uploadBytes += e.bytes;
  return true;
}
/** Sent ahead (not drawn this frame): within what is left of the budget. */
function preload(ctx, e) {
  const s = sentSet(ctx.store);
  if (s.has(e.id)) return true;
  if (ctx.budget < e.bytes && ctx.sentNow > 0) return false; // (one always goes, a chunk bigger than the budget included: else a level made of one would never be ready)
  s.add(e.id); ctx.budget -= e.bytes; ctx.sentNow++; ctx.stats.uploads++; ctx.stats.uploadBytes += e.bytes; ctx.preload.push(e);
  return true;
}
const allSent = (store, asset, kit = null) => entriesOf(asset, kit).every((e) => isSent(store, e));

// ───── frames: a placement's rotation (rows, 9), scale and origin, composed ─────
const RT = (R, v) => [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]];
const Rv = (R, v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
const Rmul = (A, B) => { const o = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]; return o; };
const ID = [1, 0, 0, 0, 1, 0, 0, 0, 1];
/** x composed with y (y in x's frame): { R, s, t }. */
export const compose = (x, y) => ({ R: Rmul(x.R, y.R), s: x.s * y.s, t: [0, 1, 2].map((k) => x.t[k] + x.s * Rv(x.R, y.t)[k]) });
/** The inverse of a placement (R orthogonal). */
export const invert = (x) => { const Rt = [x.R[0], x.R[3], x.R[6], x.R[1], x.R[4], x.R[7], x.R[2], x.R[5], x.R[8]], t = Rv(Rt, x.t).map((v) => -v / x.s); return { R: Rt, s: 1 / x.s, t }; };

/**
 * A child's instance from its parent's (gpu-models.js modelInstance's numbers): the child's frame stands at t (m, the parent's frame), turned by R
 * (rows: the child's axes in the parent's; orthogonal, a mirror allowed), scaled by s. The eye, the view's rows and the light's directions are taken
 * into the child's frame; everything else is the parent's.
 */
export function subInstance(I, R, s, t) {
  const sc = I.sc || 1, q = [I.q[0] - sc * t[0], I.q[1] - sc * t[1], I.q[2] - sc * t[2]];
  if (R === ID) return child(I, q, sc * s, I.rows, I.L, I.U, I.dither || 0); // (a static chunk: only moved)
  return child(I, RT(R, q), sc * s, [RT(R, I.rows[0]), RT(R, I.rows[1]), RT(R, I.rows[2])], RT(R, I.L), RT(R, I.U), I.dither || 0);
}
/**
 * A child instance: the numbers the models pass reads (gpu-models.js packInstance, planScene), the parent's but for its frame. One literal of one shape:
 * thousands are made a frame in a furnished hall, and the pass reads each one's forty numbers (a spread copy, or a prototype chain, is several times slower).
 */
function child(I, q, sc, rows, L, U, dither) {
  return {
    q, sc, rows, L, U, mode: I.mode, sw: I.sw || 0, bake: I.bake || 0, sun: I.sun, top: I.top, amb: I.amb, env: I.env, thrust: I.thrust || 0, charge: I.charge || 0,
    dm: I.dm, fineAt: I.fineAt, gear: I.gear, dark: I.dark, pad: I.pad, lights: I.lights, excl: 0, amb0: I.amb0 || 0, inside: I.inside || 0, front: I.front || 0, fade: I.fade || 0,
    dither, tint: I.tint, xf: 0, roll: I.roll || 0, steer: I.steer || 0, air: I.air || 0, near: I.near || 0, noPs: I.noPs || 0, sun0: I.sun0 || 0,
    gcF: I.gcF || 0, gcR: I.gcR || 0, gcH: I.gcH || 0, gcL: I.gcL || 0, // (the gravity drive's look, gc-fx.js)
  };
}
/** A child instance with a LOD crossfade's share. */
const withDither = (I, dither) => child(I, I.q, I.sc, I.rows, I.L, I.U, dither);
/** A sphere's box on the screen (pixels from the middle, y up: [x0, y0, x1, y1]), true where it reaches round the eye, or 'behind'. */
export function sphereRect(I, c, r, view) {
  const sc = I.sc || 1, d = [c[0] * sc - I.q[0], c[1] * sc - I.q[1], c[2] * sc - I.q[2]], R = r * sc;
  const z = I.rows[2][0] * d[0] + I.rows[2][1] * d[1] + I.rows[2][2] * d[2];
  if (z < -R) return 'behind';
  if (z - R < 0.05) return true; // (round the eye: drawn)
  const x = I.rows[0][0] * d[0] + I.rows[0][1] * d[1] + I.rows[0][2] * d[2], y = I.rows[1][0] * d[0] + I.rows[1][1] * d[1] + I.rows[1][2] * d[2];
  const pr = (view.FOCAL * R) / (z - R), cx = (view.FOCAL * x) / z, cy = (view.FOCAL * y) / z;
  return [cx - pr, cy - pr, cx + pr, cy + pr, (view.FOCAL * R) / z];
}
/**
 * Whether a sphere (center c in the instance's frame, radius r, both before the instance's scale) can be seen: 'behind', 'off', 'tiny' or true. rect: a
 * screen box it must reach into (a doorway it is seen through: sphereRect's units), or null for the whole view.
 */
export function sphereSeen(I, c, r, view, minPx = GLB_BUDGET.minPx, rect = null) {
  if (!rect || rect === true) {
    // (the common case, with no doorway's box: the same test, with nothing made)
    const sc = I.sc || 1, dx = c[0] * sc - I.q[0], dy = c[1] * sc - I.q[1], dz = c[2] * sc - I.q[2], R = r * sc, w = I.rows;
    const z = w[2][0] * dx + w[2][1] * dy + w[2][2] * dz;
    if (z < -R) return 'behind';
    if (z - R < 0.05) return true;
    const x = w[0][0] * dx + w[0][1] * dy + w[0][2] * dz, y = w[1][0] * dx + w[1][1] * dy + w[1][2] * dz, F = view.FOCAL, pr = (F * R) / (z - R), cx = (F * x) / z, cy = (F * y) / z;
    if (cx + pr < -view.W / 2 || cx - pr > view.W / 2 || cy + pr < -view.H / 2 || cy - pr > view.H / 2) return 'off';
    return (F * R) / z < minPx ? 'tiny' : true;
  }
  const b = sphereRect(I, c, r, view);
  if (b === 'behind' || b === true) return b === true ? true : 'behind';
  const vw = [-view.W / 2, -view.H / 2, view.W / 2, view.H / 2], w = rect && rect !== true ? clipRect(vw, rect) : vw;
  if (!w || b[2] < w[0] || b[0] > w[2] || b[3] < w[1] || b[1] > w[3]) return 'off';
  if (b[4] < minPx) return 'tiny';
  return true;
}
/** A doorway's box on the screen (its sphere's), clipped to the view: null where it is out of the view. */
function portalRect(I, L, view) {
  const b = sphereRect(I, L.p, L.r, view);
  if (b === 'behind') return null;
  if (b === true) return true;
  return clipRect([-view.W / 2, -view.H / 2, view.W / 2, view.H / 2], b);
}
/**
 * The light inside a zone (its own floodlit air, as the drum's hangar is lit: gpu-models.js LIGHT.ambHangar): no star and no planetshine through the walls,
 * an even light everywhere and a light from above on what faces up. The lamps (emissive materials) glow as ever. GLB_INTERIOR: { amb, top }.
 */
export const GLB_INTERIOR = { amb: 0.42, top: 0.5 };
const interiorOf = (I) => ({ ...I, sun: 0, sun0: 0, amb: GLB_INTERIOR.amb, amb0: GLB_INTERIOR.amb, top: GLB_INTERIOR.top, U: [0, 0, 1], env: 1, air: 0, noPs: 1 });

/**
 * An asset's draws for an instance I (the asset's frame) into items: its static chunks, its kit instances (a kit piece from `kit`, the shared kit
 * set's, where it has the same name), its moving parts (posed by pose(name) -> { R, t } or null, about their own origins). dither: the LOD share
 * (0 none). Returns { drawn, waiting }.
 */
function assetItems(asset, I, ctx, items, { dither = 0, kit = null, pose = null, rect = null } = {}) {
  const view = ctx.view, S = ctx.stats;
  let drawn = 0, waiting = 0;
  const push = (Isub, e) => {
    if (!admit(ctx, e)) { waiting++; return; }
    items.push({ I: dither ? withDither(Isub, dither) : Isub, entry: e, blend: dither < 0 });
    drawn++;
  };
  for (const c of asset.chunks) {
    const v = sphereSeen(I, c.center, c.radius, view, GLB_BUDGET.minPx, rect);
    if (v !== true) { if (v === 'tiny') S.tiny++; else S.culled++; continue; }
    S.chunks++;
    push(subInstance(I, ID, 1, c.center), c.entry);
  }
  const place = (mesh, x, still) => {
    const M = kit && mesh.kit && kit.has(mesh.kit) ? kit.get(mesh.kit) : mesh;
    // (each chunk's middle in the set's frame: kept on a placement that never moves, worked out each frame for a posed part)
    let cts = still && x._cts && x._ctsOf === M ? x._cts : null;
    if (!cts) { cts = M.chunks.map((c) => { const v = Rv(x.R, c.center); return [x.t[0] + x.s * v[0], x.t[1] + x.s * v[1], x.t[2] + x.s * v[2]]; }); if (still) { x._cts = cts; x._ctsOf = M; } }
    for (let j = 0; j < M.chunks.length; j++) {
      const c = M.chunks[j], ct = cts[j];
      const v = sphereSeen(I, ct, c.radius * x.s, view, GLB_BUDGET.minPx, rect);
      if (v !== true) { if (v === 'tiny') S.tiny++; else S.culled++; continue; }
      S.instances++;
      push(subInstance(I, x.R, x.s, ct), c.entry);
    }
  };
  for (const q of asset.instances) place(asset.meshes[q.mesh], q, true);
  if (asset.parts.length) {
    const byName = new Map(asset.parts.map((p) => [p.name, p]));
    const worldOf = (p, seen = 0) => {
      const d = pose && pose(p.base) || pose && pose(p.name);
      let x = d ? compose(p, { R: d.R || ID, s: 1, t: d.t || [0, 0, 0] }) : p;
      const par = p.parent && byName.get(p.parent);
      if (par && seen < 8) x = compose(compose(worldOf(par, seen + 1), invert(par)), x); // (riding on its parent as the parent is posed)
      return x;
    };
    for (const p of asset.parts) { const posed = pose && (pose(p.base) || pose(p.name) || (p.parent && pose(byName.get(p.parent).base))); place(asset.meshes[p.mesh], posed ? worldOf(p) : p, !posed); }
  }
  return { drawn, waiting };
}

/**
 * A set of .glb files: the exterior's levels (finest first), the kit, the zones; loaded as wanted, drawn by items(). spec: { base (the folder's URL,
 * with a trailing slash), manifest (the object) | manifestUrl | file (one .glb: a single level, no zones), up, yawDeg, budget ({ zoneBytes }),
 * fallback (true: draw nothing until ready and let the caller draw its own mesh) }.
 */
export class GlbSet {
  constructor(spec) {
    this.spec = spec; this.base = spec.base || '';
    this.levels = []; this.zones = new Map(); this.kit = null; this.kitMap = null;
    this.lod = new LodFade(); this.lastT = null;
    this.doors = new Map(); this.poses = new Map();
    this.loading = 0; this.queue = []; this.errors = [];
    this.frame = 0; this.cur = null; this.seen = new Set(); this.eye = null;
    this.log = []; // (what loaded and how long it took: { file, ms, fetchMs, where, bytes, tris })
    this.zoneBytes = (spec.budget && spec.budget.zoneBytes) || GLB_BUDGET.zoneBytes;
    this.ready = this.start();
  }
  async start() {
    let M = this.spec.manifest;
    if (!M && this.spec.manifestUrl) { const r = await fetch(this.spec.manifestUrl); M = await r.json(); this.base = this.base || this.spec.manifestUrl.replace(/[^/]*$/, ''); }
    if (!M && this.spec.file) M = { exterior: [{ file: this.spec.file }], zones: [], links: [] };
    this.manifest = M;
    this.opts = { up: this.spec.up || M.up || 'auto', yawDeg: this.spec.yawDeg ?? M.yawDeg ?? 0 };
    this.levels = (M.exterior || []).map((x) => ({ file: x.file, asset: null, state: 'idle' }));
    for (const z of M.zones || []) this.zones.set(z.name, { ...z, asset: null, state: 'idle', seen: 0 });
    this.graph = zoneGraph(M);
    this.lodM = M.lodM || [2000, 15000];
    // the coarsest level first (it is what is seen first, from far), then the rest; the kit once there are zones to put it in
    for (let i = this.levels.length - 1; i >= 0; i--) this.want({ kind: 'level', i });
    if (M.kit) this.want({ kind: 'kit' });
    return this;
  }
  /** A file wanted: queued (or already loading or loaded). */
  want(job) {
    const T = job.kind === 'level' ? this.levels[job.i] : job.kind === 'zone' ? this.zones.get(job.name) : (this.kitJob = this.kitJob || { state: 'idle' });
    if (!T || T.state !== 'idle') return;
    T.state = 'queued'; this.queue.push(job); this.pump();
  }
  pump() {
    while (this.loading < GLB_BUDGET.loads && this.queue.length) {
      // the zone you are in first, then its neighbors, then the rest in order
      this.queue.sort((a, b) => this.priority(a) - this.priority(b));
      const job = this.queue.shift(), T = job.kind === 'level' ? this.levels[job.i] : job.kind === 'zone' ? this.zones.get(job.name) : this.kitJob;
      if (!T || T.state !== 'queued') continue;
      const file = job.kind === 'kit' ? this.manifest.kit : T.file;
      T.state = 'loading'; this.loading++;
      loadGlb(this.base + file, this.opts).then((r) => {
        T.asset = wrapAsset(r.asset, `${this.manifest.name || 'glb'}/${file}`); T.state = 'loaded';
        if (job.kind === 'kit') { this.kit = T.asset; this.kitMap = new Map(T.asset.meshes.filter((m) => m.kit).map((m) => [m.kit, m])); }
        this.log.push({ file, ms: r.ms, fetchMs: r.fetchMs, where: r.where, fileBytes: r.fileBytes, bytes: T.asset.bytes, tris: T.asset.stats.drawnTris, at: typeof performance !== 'undefined' ? +performance.now().toFixed(0) : 0 });
        if (job.kind === 'zone' && T.dropAfterLoad) this.dropZone(job.name);
      }, (e) => { T.state = 'failed'; this.errors.push(`${file}: ${e.message}`); }).finally(() => { this.loading--; this.pump(); });
    }
  }
  priority(job) {
    if (job.kind === 'level') return 10 + (this.levels.length - job.i);
    if (job.kind === 'kit') return 5;
    const h = this.cur ? hops(this.graph, this.cur).get(job.name) : null;
    return h == null ? 50 : h;
  }
  dropZone(name) {
    const z = this.zones.get(name);
    if (!z) return;
    if (z.state === 'loading' || z.state === 'queued') { z.dropAfterLoad = z.state === 'loading'; if (z.state === 'queued') z.state = 'idle'; return; }
    if (z.asset) dropEntries(entriesOf(z.asset));
    z.asset = null; z.state = 'idle'; z.dropAfterLoad = false;
    this.dropped = (this.dropped || 0) + 1;
  }
  /** Open (1) or shut (0) a door by name: its portal passes while open, and its col_door_* lets you through. */
  setDoor(name, open) { this.doors.set(name, open); }
  doorOpen = (name) => { const v = this.doors.get(name); return v == null ? true : v > 0.5; };
  /** Pose a moving part (by its name, its Blender ".001" suffix taken off): { R (rows, 9), t } about its own origin, or null for its rest. */
  pose(name, x) { if (x) this.poses.set(name, x); else this.poses.delete(name); }
  levelReady(i, store) { const L = this.levels[i]; return !!(L && L.asset && allSent(store, L.asset, this.kitMap)); }
  /** The collision world near the eye: the loaded zones' col_* and the finest loaded exterior level's (collide.js). */
  collision() {
    const lists = [...this.zones.values()].filter((z) => z.asset).map((z) => z.asset.collision);
    const L = this.levels.find((x) => x.asset);
    if (L) lists.push(L.asset.collision);
    const key = lists.map((l) => l.length).join(',') + [...this.zones.values()].map((z) => (z.asset ? 1 : 0)).join('');
    if (key !== this.colKey) { this.colKey = key; this.col = collisionWorld(lists); }
    return this.col;
  }
  /** Every marker of what is loaded (exterior levels' and zones'), by kind where asked. */
  markers(kind = null) {
    const out = [], seen = new Set();
    for (const a of [...this.levels.map((l) => l.asset), ...[...this.zones.values()].map((z) => z.asset)]) if (a) for (const m of a.markers) if ((!kind || m.kind === kind) && !seen.has(m.name)) { seen.add(m.name); out.push(m); }
    return out;
  }
  /** The bytes of the zones loaded on the card (their chunks). */
  zoneResident() { let b = 0; for (const z of this.zones.values()) if (z.asset) b += z.asset.bytes; return b; }

  /**
   * The set's draws for its instance I this frame (ctx: glbFrame's), into items. Streams the zones round the eye and preloads what comes next.
   * Returns whether anything of it is on show (false: nothing ready yet; a caller with a mesh of its own draws that instead).
   */
  items(I, ctx, items, t = null) {
    if (!this.manifest) return false;
    this.frame++;
    const store = ctx.store, view = ctx.view, sc = I.sc || 1, eye = [I.q[0] / sc, I.q[1] / sc, I.q[2] / sc];
    this.eye = eye;
    const now = t != null ? t : typeof performance !== 'undefined' ? performance.now() / 1000 : 0, dt = this.lastT == null ? 1 / 60 : Math.max(0, Math.min(0.1, now - this.lastT));
    this.lastT = now;
    // ── where the eye is: a zone, outside near the set, or far ──
    const G = this.graph, hasZones = G.zones.size > 0;
    let cur = hasZones ? zoneAt(G, eye) : null;
    const nearDoor = (L) => Math.hypot(L.p[0] - eye[0], L.p[1] - eye[1], L.p[2] - eye[2]) < GLB_BUDGET.outsideReach;
    if (!cur && hasZones) cur = 'outside';
    this.cur = cur;
    let want = new Set();
    if (cur === 'outside') { for (const L of G.links) if ((L.a === 'outside' || L.b === 'outside') && nearDoor(L)) want.add(L.a === 'outside' ? L.b : L.a); }
    else if (cur) want = wantedZones(G, cur);
    for (const n of want) { this.want({ kind: 'zone', name: n }); this.zones.get(n).seen = this.frame; }
    // ── the exterior: its level by its size in the picture ──
    const S = ctx.stats;
    let shown = false, extOn = true;
    const loadedZone = (n) => (n === 'outside' ? this.levels.some((L) => L.asset) : !!(this.zones.get(n) && this.zones.get(n).asset && allSent(store, this.zones.get(n).asset, this.kitMap)) || (n === cur && !!(this.zones.get(n) && this.zones.get(n).asset)));
    let vis = new Map();
    if (hasZones && cur) {
      vis = visibleZones(G, cur, { portalRect: (L) => portalRect(I, L, view), doorOpen: (L) => (L.door ? this.doorOpen(L.door) : true), loaded: loadedZone });
      extOn = cur === 'outside' || vis.has('outside');
    }
    this.visible = new Set(vis.keys());
    const extRect = cur && cur !== 'outside' ? vis.get('outside') || null : null; // (the exterior seen from inside: only through its doorway's box)
    if (extOn && this.levels.length) {
      const R = this.manifest.radius || (this.levels.find((L) => L.asset) || { asset: { radius: 1 } }).asset.radius || 1;
      const T = thresholdsOf(R, this.lodM.slice(0, this.levels.length - 1), GLB_FOCAL_REF), px = lodPx(R, I.dm || Math.hypot(...I.q), view.FOCAL);
      const plan = this.lod.step(px, T, (i) => this.levelReady(i, store), dt);
      this.lodNow = plan;
      if (plan) {
        // (a crossfade: the level coming in by its share t of a 4 x 4 screen door, the other the rest; the pass's own dither, gpu-models-glsl.js vDith)
        const a = this.levels[plan.lod].asset, t2 = plan.other != null ? plan.t : 1, opt = { kit: this.kitMap, pose: (n) => this.poses.get(n), rect: extRect };
        if (plan.other != null && t2 > 0) { assetItems(a, I, ctx, items, { ...opt, dither: Math.max(t2, 1e-3) }); assetItems(this.levels[plan.other].asset, I, ctx, items, { ...opt, dither: -Math.max(t2, 1e-3) }); }
        else if (plan.other != null) assetItems(this.levels[plan.other].asset, I, ctx, items, opt);
        else assetItems(a, I, ctx, items, opt);
        shown = true;
      }
      // sent ahead: the level wanted at this size (it may be two away, after a jump), every loaded one while none is on show (coarsest first), and the
      // levels either side of the one on show, so a switch finds them on the card
      const want = lodPick(px, T).lod, order = [want];
      if (!plan) for (let i = this.levels.length - 1; i >= 0; i--) order.push(i);
      else order.push(plan.lod - 1, plan.lod + 1);
      for (const i of order) { const L = this.levels[i]; if (L && L.asset) for (const e of entriesOf(L.asset, this.kitMap)) if (!preload(ctx, e)) break; }
    }
    // ── the zones on show ──
    const Iin = vis.size ? interiorOf(I) : null;
    for (const [n, rect] of vis) {
      if (n === 'outside') continue;
      const z = this.zones.get(n);
      if (!z || !z.asset) continue;
      z.seen = this.frame;
      assetItems(z.asset, Iin, ctx, items, { kit: this.kitMap, pose: (q) => this.poses.get(q), rect: rect === true ? null : rect }); // (a zone through a doorway: only what reaches into the doorway's box)
      shown = true;
    }
    // the wanted zones' chunks sent ahead (the kit's first, which they share)
    if (this.kit && want.size) for (const e of entriesOf(this.kit)) if (!preload(ctx, e)) break;
    for (const n of [...want].sort((a, b) => (a === cur ? -1 : b === cur ? 1 : 0))) { const z = this.zones.get(n); if (z && z.asset) for (const e of entriesOf(z.asset, this.kitMap)) if (!preload(ctx, e)) break; }
    // ── what goes: the zones not wanted, past the budget ──
    const resident = [...this.zones.values()].filter((z) => z.asset).map((z) => ({ name: z.name, bytes: z.asset.bytes, seen: z.seen }));
    for (const n of planEviction(resident, new Set([...want, ...vis.keys()]), this.zoneBytes, G, cur === 'outside' ? null : cur)) this.dropZone(n);
    S.zone = cur; S.visible = [...vis.keys()]; S.resident = resident.length; S.residentBytes = this.zoneResident();
    return shown;
  }
}

/** The set of an aerostat kind (src/flight/aerostat.js AERO_KINDS[kind].glb: the hook the spire switches to), made once a spec. */
const bySpec = new Map();
export function glbSetFor(spec) {
  if (!spec) return null;
  const key = typeof spec === 'string' ? spec : spec.manifestUrl || spec.file || JSON.stringify(spec);
  let s = bySpec.get(key);
  if (!s) { s = new GlbSet(typeof spec === 'string' ? { manifestUrl: spec } : spec); bySpec.set(key, s); }
  return s;
}
/** The set a scene model draws, if any: its own (m.glb), or its aerostat kind's (AERO_KINDS[kind].glb, null today). */
export function glbOfModel(m, M) {
  if (m.glb) return m.glb;
  if (m.mesh === 'aerostat' && M && M.AERO_KINDS) { const K = M.AERO_KINDS[m.kind]; if (K && K.glb) return glbSetFor(K.glb); }
  return null;
}
