// A race's track on the graphics card (GPU roadmap: races on the GPU, stage 1): the track's geometry as STATIC data, uploaded once for the race, drawn by the same
// shader as the flight's models (gpu-models-glsl.js: the same lamps, glass lattice, textures and lighting as the processor's model()), with the work that decides what
// is drawn done here once a frame and kept small: which chunks are in view, at what level of detail, whether the outside parts are wanted. Pure: no WebGL (the
// drawer is gpu-models-draw.js's), so Node tests it.
//
// WHAT IT IS. A track is a list of CHUNKS (a tube's 50 m pieces seg_000..., a built raceway's 120 m deck pieces, a Blender track's segments): each a sphere (where it stands in
// the track's own frame, its radius) with LEVELS of detail, each level a few PARTS (the inside of a tube chunk, its outside `_out`, a deck at night...), each part an array of
// the game's own polygons. The chunks are static (built once on the track: src/flight/gpu-track-src.js); a part is baked ONCE per race into a vertex buffer and a poly-record
// table (the store below, kept by the models' store while the same track races), and uploaded once; a frame only says which parts to draw, as instances, and where.
// Everything smaller (gates, buoys, crystals, pylons, chevrons, the water kit) is an ordinary model whose mesh the same store keeps for the race (no least-recently-used
// eviction: a race's meshes are few and stay).
//
// WHAT A FRAME DOES (planTrack): a chunk out of range or behind the camera is dropped by a cheap test; the rest get their pose and their screen box (a sphere against the
// picture, which is the frustum test; none: off-screen, not drawn); the level by distance (TUNE.lodScale x each level's own reach); the outside parts left out while the
// camera is inside a closed tube; over a budget of triangles the farthest are taken down to their lightest level and then dropped. The budgets here are the card's: the
// processor's stay in the sessions (tubesession.js POLY_BUDGET), which is what draws the same track where the card can't (hand.cpu()).
// Resolution: nothing here knows 320 x 180 (the screen box takes the picture's size and focal length from the caller).

/** What a frame of track may cost on the card, against the processor's (tubesession.js POLY_BUDGET: 9,000 polygons, about 20,000 triangles; chunks to 1,400 m; levels to 160 m and 600 m). */
export const TUNE = {
  lodScale: 2.2, // a level's reach (the track's own, in m) times this: a tube chunk is at its full detail to 350 m, not 160 m
  far: 2600, // the farthest a chunk's sphere may reach from the camera (m)
  triBudget: 450000, // the triangles of the track's chunks in a frame (inner and outer parts together); a near tube chunk may carry 10,000 to 15,000 of its own
};
/** The processor's own numbers, for the parity checks (the same levels and reach as the sessions' loops): lodScale 1, far 1400, no budget (a scene that fits). */
export const EQUAL_TUNE = { lodScale: 1, far: 1400, triBudget: Infinity };
/** The part names the pieces of a track have (the tube's own: seg_012, seg_012_lod1, seg_012_out). */
export const partName = (base, lod = 0, out = false) => `${base}${lod ? `_lod${lod}` : ''}${out ? '_out' : ''}`;

let SEQ = 0;
/**
 * The baked parts of one race's track, kept while the same track is raced. bake(polys, env) is gpu-models.js bakePolys and env its atlas (the card's one atlas, so the
 * track's textures sit with the models'). A part is baked the first time it is wanted and never again; `bytes` is what the card was or will be sent for them.
 */
export class TrackStore {
  constructor(bake, env, key) {
    this.bake = bake; this.env = env; this.key = key; this.seq = ++SEQ;
    this.parts = new Map(); this.byArray = new WeakMap();
    this.bytes = 0; this.tris = 0; this.bakes = 0; this.anon = 0;
  }
  /** A part by its name: its polygons (an array, or a function of none that makes it) the first time; the baked entry { id, version, verts, table, nVerts, nPolys, tris, radius, groups, src }. */
  part(key, polys) {
    let e = this.parts.get(key);
    if (e) return e;
    const src = typeof polys === 'function' ? polys() : polys;
    e = this.bake(src, this.env);
    e.id = `trk${this.seq}:${key}`; e.version = 1; e.src = src; e.kind = 'poly'; e.track = true;
    this.parts.set(key, e); this.byArray.set(src, e);
    this.bytes += e.verts.byteLength + e.table.byteLength; this.tris += e.tris; this.bakes++;
    return e;
  }
  /** A part for a polygon array that has no name of its own (a gate's, a buoy's: the mesh builders cache them, so the array is the same each frame). */
  partOf(polys) {
    return this.byArray.get(polys) || this.part(`m${this.anon++}`, polys);
  }
  /** The ids of every part (for the card to let go of when the race is over). */
  ids() { return [...this.parts.values()].map((e) => e.id); }
}

/**
 * The screen box (whole pixels: x0, y0, x1, y1) a chunk's sphere can cover, or null when it is off the picture or behind the eye: the frustum test. A sphere of radius rad
 * (m, times the instance's scale) whose middle is where the instance's origin is in the eye's frame (I.q, I.rows: gpu-models.js modelInstance); the whole picture where it reaches
 * the eye's plane. Conservative on purpose (the box holds every point of the sphere however far off the axis it stands, which a disc of f r / z does not at a wide field of view).
 */
export function sphereBox(I, rad, view) {
  const { W, H, FOCAL } = view, r = rad * (I.sc || 1) * 1.05 + 1, R = I.rows, q = I.q;
  const x = -(R[0][0] * q[0] + R[0][1] * q[1] + R[0][2] * q[2]), y = -(R[1][0] * q[0] + R[1][1] * q[1] + R[1][2] * q[2]), z = -(R[2][0] * q[0] + R[2][1] * q[1] + R[2][2] * q[2]);
  if (z < -r) return null;
  if (z - r < 0.4) return [0, 0, W - 1, H - 1];
  const lo = (c) => (c - r) / (c - r >= 0 ? z + r : z - r), hi = (c) => (c + r) / (c + r >= 0 ? z - r : z + r);
  const x0 = W / 2 + FOCAL * lo(x), x1 = W / 2 + FOCAL * hi(x), y0 = H / 2 - FOCAL * hi(y), y1 = H / 2 - FOCAL * lo(y);
  const b = [Math.max(0, Math.floor(x0)), Math.max(0, Math.floor(y0)), Math.min(W - 1, Math.ceil(x1)), Math.min(H - 1, Math.ceil(y1))];
  return b[0] > b[2] || b[1] > b[3] ? null : b;
}

/** The models that go through the track's store: the track's own pieces (a model's `mesh`). The racers' craft ('speeder', 'npc'...) are the models' own. */
export const TRACK_MESHES = new Set(['built', 'gate', 'pylon', 'chevron']);

/**
 * A frame's chunks. hand: the session's hand-off { key, kind, chunks, eye (the camera in the track's frame), fwd (its way, a unit vector there, or null), tanH, pose(chunk) ->
 * world { p, f, r, u }, fr, inClosed, night, amb, tune }; ctx: { store (a TrackStore), instanceOf(m) (gpu-models.js modelInstance), view ({ W, H, FOCAL }) }.
 * Returns { items: [{ I, m, entry, box }], cpu: [models the card can't draw], stats }.
 */
export function planTrack(hand, o, ctx) {
  const T = hand.tune || TUNE, { store } = ctx, st = { chunks: hand.chunks.length, far: 0, cone: 0, view: 0, drawn: 0, parts: 0, tris: 0, outSkipped: 0, demoted: 0, dropped: 0, lod: [0, 0, 0, 0], budget: T.triBudget, bakes: 0 };
  const items = [], cpu = [], eye = hand.eye, fwd = hand.fwd, tan = hand.tanH == null ? 3 : hand.tanH;
  const bakes0 = store.bakes;
  const vis = [];
  for (const ch of hand.chunks) {
    const dx = ch.at[0] - eye[0], dy = ch.at[1] - eye[1], dz = ch.at[2] - (eye[2] || 0), d = Math.hypot(dx, dy, dz);
    if (d - ch.rad > T.far) { st.far++; continue; }
    if (fwd) {
      const f = dx * fwd[0] + dy * fwd[1] + dz * fwd[2];
      if (f < -ch.rad - 30 || Math.sqrt(Math.max(0, d * d - f * f)) - ch.rad > Math.max(0, f + ch.rad) * tan + 30) { st.cone++; continue; }
    }
    // (its pose in the world and the instance the card will light it by; the screen box of its sphere is the frustum test)
    const P = hand.pose(ch), m = { id: `race:${ch.id}`, mesh: 'built', ...P, fr: hand.fr, burn: false, noShadow: true, sun: 1, ...(hand.amb != null ? { amb: hand.amb } : {}) };
    const I = ctx.instanceOf(m);
    if (!I) { vis.push({ ch, m, I: null, dd: d }); continue; }
    const box = sphereBox(I, ch.rad, ctx.view);
    if (!box) { st.view++; continue; }
    vis.push({ ch, m, I, box, dd: Math.max(0, I.dm - ch.rad * 0.55) });
  }
  // (the level of each by its distance: the reach of a level is its own times lodScale; beyond the last it takes what is left)
  const pick = (v) => { const L = v.ch.levels; let k = 0; while (k < L.length - 1 && v.dd >= L[k].to * T.lodScale) k++; return k; };
  for (const v of vis) v.lvl = pick(v);
  const partsOf = (v, lvl) => v.ch.levels[lvl].parts(hand).filter((p) => !(p.out && hand.inClosed));
  const cost = (v) => { let n = 0; for (const p of v.parts) n += store.part(p.key, p.polys).tris; return n; };
  for (const v of vis) {
    v.parts = partsOf(v, v.lvl); v.tris = cost(v);
    if (hand.inClosed) for (const p of v.ch.levels[v.lvl].parts(hand)) if (p.out) st.outSkipped++;
  }
  let total = vis.reduce((n, v) => n + v.tris, 0);
  if (total > T.triBudget) {
    // (over budget: the farthest to their lightest level, then dropped, until it fits)
    const far = vis.slice().sort((a, b) => b.dd - a.dd), last = (v) => v.ch.levels.length - 1;
    for (const v of far) {
      if (total <= T.triBudget) break;
      if (v.lvl < last(v)) { total -= v.tris; v.lvl = last(v); v.parts = partsOf(v, v.lvl); v.tris = cost(v); total += v.tris; st.demoted++; }
    }
    for (const v of far) { if (total <= T.triBudget) break; total -= v.tris; v.parts = []; v.tris = 0; v.dropped = true; st.dropped++; }
  }
  for (const v of vis) {
    if (v.dropped) continue;
    st.drawn++; st.lod[Math.min(3, v.lvl)]++;
    for (const p of v.parts) {
      const entry = store.part(p.key, p.polys), m = v.I ? { ...v.m, poly: entry.src, id: `race:${p.key}` } : { ...v.m, poly: entry.src };
      st.parts++; st.tris += entry.tris;
      if (v.I) items.push({ I: v.I, m, entry, box: v.box }); else cpu.push(m);
    }
  }
  st.bakes = store.bakes - bakes0;
  return { items, cpu, stats: st };
}
