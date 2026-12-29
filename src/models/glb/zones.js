// The interior's zones (zone_<name>.glb: assets/stations/SPIRE_HANDOVER.md 3), streamed: the zone you are in and its neighbors loaded, far ones
// dropped when the memory budget is passed, and only the zones you can see drawn. Pure decisions; view.js acts on them.
//   - The graph: two zones are neighbors where a link_<A>_<B> marker stands (a doorway). Zone names hold underscores themselves (zone_pad_1,
//     zone_corridor_a), so a link's name is split where both halves are known zones. The pseudo zone `outside` is the exterior (link_<zone>_outside).
//   - Where you are: the zone whose box holds the eye (the smallest, where boxes overlap), else the nearest within `margin`, else none (outside).
//   - What is wanted: the zone you are in and every zone within `depth` links of it (depth 1: the neighbors, so the next room is loaded before you
//     reach its door).
//   - What is seen: from the zone you are in, through each doorway whose portal (a sphere round the link, `portalR`) is in the view and whose door is
//     open, to the zone beyond, and on through its doorways, up to `maxDepth` rooms; only loaded zones. Doors and walls hide the rest.
//   - What goes: while the loaded bytes pass the budget, the zones not wanted, farthest by links first, then least recently seen.

export const ZONES = { margin: 6, depth: 1, maxDepth: 3, portalR: 2.5 };

/** A zone file's name to the zone's: zone_pad_1.glb -> pad_1. */
export const zoneName = (file) => String(file).replace(/^.*[\\/]/, '').replace(/\.glb$/i, '').replace(/^zone_/i, '');

/** A link marker's two zones ([a, b]) given the known zone names (and `outside`), or null. Blender's .001 suffix is ignored. */
export function parseLink(name, zoneNames) {
  const s = String(name).replace(/\.\d{3,}$/, '').replace(/^link_/i, '');
  const known = new Set([...zoneNames, 'outside']);
  const parts = s.split('_');
  for (let i = 1; i < parts.length; i++) {
    const a = parts.slice(0, i).join('_'), b = parts.slice(i).join('_');
    if (known.has(a) && known.has(b) && a !== b) return [a, b];
  }
  return null;
}

/**
 * The graph from a manifest: { zones: [{ name, lo, hi, bytes }], links: [{ name, p, r?, door? }] } -> { zones (Map name -> zone), adj (Map name -> Set),
 * links ([{ name, a, b, p, r, door }]), bad (link names that name no two zones) }.
 */
export function zoneGraph(manifest) {
  const zones = new Map((manifest.zones || []).map((z) => [z.name, z])), adj = new Map([...zones.keys()].map((k) => [k, new Set()])), links = [], bad = [];
  adj.set('outside', new Set());
  for (const L of manifest.links || []) {
    const ab = parseLink(L.name, zones.keys());
    if (!ab) { bad.push(L.name); continue; }
    const [a, b] = ab;
    links.push({ name: L.name, a, b, p: L.p, r: L.r || ZONES.portalR, door: L.door || null });
    adj.get(a).add(b); adj.get(b).add(a);
  }
  return { zones, adj, links, bad };
}

const boxDist = (z, p) => Math.hypot(Math.max(z.lo[0] - p[0], 0, p[0] - z.hi[0]), Math.max(z.lo[1] - p[1], 0, p[1] - z.hi[1]), Math.max(z.lo[2] - p[2], 0, p[2] - z.hi[2]));
const vol = (z) => (z.hi[0] - z.lo[0]) * (z.hi[1] - z.lo[1]) * (z.hi[2] - z.lo[2]);

/** The zone a point is in (the smallest box holding it), else the nearest within margin (m), else null. */
export function zoneAt(G, p, margin = ZONES.margin) {
  let best = null, bv = Infinity, near = null, nd = margin;
  for (const z of G.zones.values()) {
    const d = boxDist(z, p);
    if (d === 0) { const v = vol(z); if (v < bv) { bv = v; best = z.name; } }
    else if (d < nd) { nd = d; near = z.name; }
  }
  return best || near;
}

/** Links between two zones a, b of the graph: how far each zone is from `from` (Map name -> hops; unreachable zones absent). */
export function hops(G, from) {
  const out = new Map();
  if (!from || !G.adj.has(from)) return out;
  out.set(from, 0);
  const q = [from];
  while (q.length) { const z = q.shift(); for (const n of G.adj.get(z) || []) if (!out.has(n)) { out.set(n, out.get(z) + 1); q.push(n); } }
  return out;
}

/** The zones to have loaded: the one you are in and those within depth links (never `outside`, which is the exterior's). */
export function wantedZones(G, cur, depth = ZONES.depth) {
  const want = new Set();
  for (const [z, h] of hops(G, cur)) if (h <= depth && z !== 'outside') want.add(z);
  return want;
}

/**
 * The zones to draw: from cur through doorways seen and open (doorOpen(link) not false), to loaded zones (loaded(name) true; `outside` counts as loaded
 * when the exterior is), up to maxDepth links. A doorway is seen where portalRect(link) gives its screen box ([x0, y0, x1, y1], or true for the whole
 * view, or null: not in view) and that box overlaps the box of the doorway it is seen through (a room two doors on is seen only through both). Returns
 * a Map zone -> the screen box it is seen through (the zone you are in: the whole view, true).
 */
export function visibleZones(G, cur, { portalRect, doorOpen = () => true, loaded, maxDepth = ZONES.maxDepth }) {
  const seen = new Map();
  if (!cur) return seen;
  if (loaded(cur)) seen.set(cur, true);
  let front = [[cur, true]];
  for (let d = 0; d < maxDepth && front.length; d++) {
    const next = [];
    for (const [z, via] of front) for (const L of G.links) {
      if (L.a !== z && L.b !== z) continue;
      const o = L.a === z ? L.b : L.a;
      if (seen.has(o) || !loaded(o) || doorOpen(L) === false) continue;
      const r = clipRect(via, portalRect(L));
      if (!r) continue;
      seen.set(o, r); next.push([o, r]);
    }
    front = next;
  }
  return seen;
}
/** Two screen boxes' overlap (true: the whole view; null: none). */
export function clipRect(a, b) {
  if (!a || !b) return null;
  if (a === true) return b;
  if (b === true) return a;
  const r = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  return r[0] < r[2] && r[1] < r[3] ? r : null;
}

/**
 * The zones to drop: resident [{ name, bytes, seen (when last drawn or wanted: a frame number) }], want (Set), budget (bytes), G and cur. Drops the
 * unwanted ones, farthest by links first (unreachable first of all), then least recently seen, until the rest fit; never a wanted one.
 */
export function planEviction(resident, want, budget, G, cur) {
  let total = resident.reduce((s, z) => s + z.bytes, 0);
  if (total <= budget) return [];
  const h = hops(G, cur), far = (z) => (h.has(z.name) ? h.get(z.name) : 1e9);
  const cand = resident.filter((z) => !want.has(z.name)).sort((a, b) => far(b) - far(a) || a.seen - b.seen);
  const out = [];
  for (const z of cand) { if (total <= budget) break; out.push(z.name); total -= z.bytes; }
  return out;
}
