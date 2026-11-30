// How a ship is built from its authored parts, the same for every hull: each
// part a beveled solid (or a panel given a depth), each room a shell (deck
// and overhead slabs, wall liners mitered at the corners, a reveal through
// the wall's thickness wherever a doorway, a window or a hatch is cut), a
// pressure door as two leaves on parallel tracks, and the hull's plates with
// the cabin's volume taken out of them so nothing of the outside shows through
// a room. All in the ship's frame: meters, x fore, y starboard, z up. A face:
// { m (material), pts, tv (the points its texture is laid on, when a face is a
// piece of a bigger one), shade, scale, src (the part it's of), grp }.
//
// The construction follows the Latchwing proposal's own (proposals/latchwing/
// STRUCTURE.md and its helpers): the same thicknesses, bevels, reveals and
// finishes, so a hull built here is the hull its author drew. Pure: no DOM.

const EPS = 0.001;
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const len = (a) => Math.hypot(...a);
const norm = (a) => { const l = len(a) || 1; return a.map((v) => v / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const cross2 = (a, b) => a[0] * b[1] - a[1] * b[0];
const add = (a, b, t = 1) => a.map((v, i) => v + b[i] * t);
const at = (p, z) => [p[0], p[1], z];
const face = (m, pts, shade, scale) => ({ m, pts, shade, scale });

export const THICKNESS = { partition: 0.16, cladding: 0.22, floor: 0.14, overhead: 0.13, pressureDoor: 0.14, collarDoor: 0.19 };

/** A face's normal, from its first corner that isn't in line with the others. */
export function normalOf(pts) {
  const o = pts[0];
  for (let i = 1; i + 1 < pts.length; i++) {
    const n = cross(sub(pts[i], o), sub(pts[i + 1], o));
    if (len(n) > 1e-9) return norm(n);
  }
  return [0, 0, 1];
}
const centroid = (pts) => pts.reduce((s, p) => add(s, p, 1 / pts.length), [0, 0, 0]);
/** Turned to face away from a point (a closed part's middle): so a solid's back faces can be culled. */
function outward(f, c) {
  if (dot(normalOf(f.pts), sub(centroid(f.pts), c)) < 0) f.pts.reverse();
  return f;
}

/** Where along a-b a segment's two ends lie (0..1 each), if it lies on that line within the edge; else null. */
function span(a, b, [p, q]) {
  const d = sub(b, a), d2 = dot(d, d);
  const r = [p, q].map((x) => dot(sub(x, a), d) / d2);
  if (r.some((v, i) => v < -EPS || v > 1 + EPS || len(sub(mix(a, b, v), [p, q][i])) > EPS)) return null;
  return r.map((v) => Math.max(0, Math.min(1, v)));
}

/** A rectangle (or, clipped, an octagon) up a wall from a segment: bottom to top. */
function ring(segment, bottom, top, clip = 0) {
  const [a, b] = segment;
  const side = norm(sub(b, a)), x = add(a, side, clip), y = add(b, side, -clip);
  return clip > 0
    ? [at(x, bottom), at(y, bottom), at(b, bottom + clip), at(b, top - clip), at(y, top), at(x, top), at(a, top - clip), at(a, bottom + clip)]
    : [at(a, bottom), at(b, bottom), at(b, top), at(a, top)];
}
/** Quads between two loops of the same count (all but the one at `skip`). */
function join(out, a, b, m, shade, scale, skip = -1) {
  for (let i = 0; i < a.length; i++) { if (i === skip) continue; const j = (i + 1) % a.length; out.push(face(m, [a[i], a[j], b[j], b[i]], shade, scale)); }
}
/** A slab between two parallel loops: both faces and the edge between. */
function plate(front, back, m, edge = m, shade, scale) {
  const out = [face(m, front, shade, scale), face(m, [...back].reverse(), shade, scale)];
  join(out, front, back, edge, shade, scale);
  return out;
}

/**
 * A part's faces: a box ({ box: [x0, y0, z0, x1, y1, z1], bevel }) is a solid chamfered on every edge and corner (its
 * edges and corners in its edgeMaterial); a panel ({ vertices, depth }) is a slab that deep behind its face (toward
 * `facing`, a point it's seen from, or away from it). Every face of a solid turned outward.
 */
export function partFaces(part) {
  const { box, material: m, shade, scale, vertices, bevel } = part;
  if (!box) {
    if (!part.depth) return [{ ...face(m, vertices.map((p) => [...p]), shade, scale), flat: true }];
    const raw = normalOf(vertices);
    const n = part.facing && dot(raw, sub(part.facing, vertices[0])) < 0 ? raw.map((v) => -v) : raw;
    const back = vertices.map((p) => add(p, n, -part.depth));
    const fs = plate(vertices.map((p) => [...p]), back, m, part.edgeMaterial || 'terminal_trim', shade, scale);
    const c = centroid([...vertices, ...back]);
    return fs.map((f) => outward(f, c));
  }
  const lo = box.slice(0, 3), hi = box.slice(3), c = mix(lo, hi, 0.5);
  const least = Math.min(...sub(hi, lo));
  const amt = bevel === false || least < 0.035 ? 0 : Math.min(bevel ?? 0.055, least * 0.24);
  // a corner of the box (which extreme on each axis), drawn in by the bevel along the given axes
  const pt = (ext, axes) => ext.map((v, k) => (v ? hi[k] - (axes.includes(k) ? amt : 0) : lo[k] + (axes.includes(k) ? amt : 0)));
  const out = [];
  for (let k = 0; k < 3; k++) {
    const [u, v] = [0, 1, 2].filter((n) => n !== k);
    for (const side of [0, 1]) {
      const pts = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([s, t]) => { const p = [0, 0, 0]; p[k] = side; p[u] = s; p[v] = t; return pt(p, [u, v]); });
      out.push(outward(face(m, pts, shade, scale), c));
    }
  }
  if (!amt) return out;
  const edge = part.edgeMaterial || m;
  for (let k = 0; k < 3; k++) {
    const [u, v] = [0, 1, 2].filter((n) => n !== k);
    for (const s of [0, 1]) for (const t of [0, 1]) {
      const a = [0, 0, 0], b = [0, 0, 0];
      a[u] = b[u] = s; a[v] = b[v] = t; b[k] = 1;
      out.push(outward(face(edge, [pt(a, [k, u]), pt(b, [k, u]), pt(b, [k, v]), pt(a, [k, v])], shade, scale), c));
    }
  }
  for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) {
    const p = [x, y, z];
    out.push(outward(face(edge, [pt(p, [0, 1]), pt(p, [1, 2]), pt(p, [0, 2])], shade, scale), c));
  }
  return out;
}

/**
 * The reveal through a wall where it's cut: a trim border (a window's own frame width), a lip, the gasket, out to the far
 * face (or the hull's glass). A doorway's reveal has no face along its floor (the deck runs through it).
 */
function aperture(out, hole, segment, outw, room, backSegment) {
  const { bottom, top, window, outer } = hole;
  const wallIn = (points, amount) => points.map((p) => add(p, outw, -amount));
  const [a, b] = segment, tangent = norm(sub(b, a)), trim = window ? hole.frame ?? 0.067 : 0.1;
  const extended = [add(a, tangent, -trim), add(b, tangent, trim)];
  const border = ring(wallIn(extended, 0.011), Math.max(room.floor, bottom - trim), Math.min(room.ceiling, top + trim), trim);
  const lip = ring(wallIn(segment, 0.032), bottom, top, trim * 0.8);
  const last = ring(hole.outerSegment || backSegment, hole.outerBottom ?? bottom, hole.outerTop ?? top, trim * 0.26);
  const seal = lip.map((p, i) => mix(p, last[i], window ? 0.26 : 0.51));
  const sill = window ? -1 : 0;
  join(out, border, lip, outer ? 'hazard_bevel' : 'brushed_panel', 0.83, undefined, sill);
  join(out, lip, seal, 'pressure_gasket', 0.72, undefined, sill);
  join(out, seal, last, window ? 'terminal_trim' : 'brushed_panel', undefined, 1, sill);
  if (window && !(hole.outerFaces && hole.outerFaces.length)) out.push(face('laminated_glass', last, 0.9));
}
function meet(a, b, c, d) {
  const u = sub(b, a), v = sub(d, c), det = cross2(u, v);
  return Math.abs(det) < EPS ? b : add(a, u, cross2(sub(c, a), v) / det);
}

/**
 * A room's shell: { outline (counterclockwise, its inner faces), floor, ceiling, floorMaterial, wallMaterial }, with its
 * doorways (portals: { a, b, segment, height, seal }) and its cuts to the outside (windows, the outer hatch: { room,
 * segment, bottom, top, outerSegment, frame, window | outer }). Liners on a wall shared with the next room stand half a
 * partition in. The deck is cut back from each threshold strip (deckThresholds), so the two never overlap; the inner
 * pressure door's cut runs on into the pocket its leaves park in.
 */
export function chamberFaces(room, portals, openings, thresholds = []) {
  const { outline, floor, ceiling, floorMaterial, wallMaterial } = room;
  const deck = outline.map((p) => at(p, floor));
  let panels = [deck];
  for (const th of thresholds.filter((q) => q.rooms.includes(room.id))) panels = panels.flatMap((q) => subtractPrism(q, th.planes));
  const out = [
    ...panels.map((pts) => ({ ...face(floorMaterial, pts, 0.91, 0.9), tv: deck })),
    ...plate(deck, outline.map((p) => at(p, floor - THICKNESS.floor)), floorMaterial, 'brushed_panel', 0.91, 0.9).slice(1),
    ...plate(outline.map((p) => at(p, ceiling)), outline.map((p) => at(p, ceiling + THICKNESS.overhead)), 'graphite', 'brushed_panel', 0.79),
  ];
  const cuts = [
    ...portals.filter((p) => p.a === room.id || p.b === room.id).map((p) => {
      const pocket = p.seal === 'inner' ? p.segment.map((q, i) => (i === 1 ? add(q, norm(sub(q, p.segment[0])), 0.18) : q)) : null;
      return { ...p, segment: pocket || p.segment, back: pocket ? p.segment : undefined, bottom: floor, top: p.height };
    }),
    ...openings.filter((p) => p.room === room.id),
  ];
  const edges = outline.map((a, i) => {
    const b = outline[(i + 1) % outline.length], t = norm(sub(b, a)), ow = [t[1], -t[0]];
    const shared = cuts.some((p) => p.b != null && span(a, b, p.segment));
    const depth = shared ? THICKNESS.partition * 0.5 : THICKNESS.cladding, inner = shared ? -depth - 0.006 : -0.006;
    return { a, b, ow, shared, depth, inner, front: [add(a, ow, inner), add(b, ow, inner)] };
  });
  edges.forEach(({ a, b, ow, shared, depth, inner, front }, i) => {
    const before = edges[(i + edges.length - 1) % edges.length], after = edges[(i + 1) % edges.length];
    const m0 = meet(...before.front, ...front), m1 = meet(...front, ...after.front);
    const holes = cuts.map((p) => ({ ...p, range: span(a, b, p.segment) })).filter((p) => p.range).sort((p, q) => Math.min(...p.range) - Math.min(...q.range));
    const edge = (x, y) => mix(a, b, x).map((p, k) => p + ow[k] * y);
    const wall = (s, e, lo, hi) => {
      if (e - s <= EPS || hi - lo <= EPS) return;
      out.push(face(wallMaterial, ring([s <= EPS ? m0 : edge(s, inner), e >= 1 - EPS ? m1 : edge(e, inner)], lo, hi), undefined, 0.74));
    };
    let cur = 0;
    for (const h of holes) {
      const [u, v] = [...h.range].sort((x, y) => x - y);
      wall(cur, u, floor, ceiling); wall(u, v, floor, h.bottom); wall(u, v, h.top, ceiling);
      const os = h.outerSegment && (h.range[0] > h.range[1] ? [...h.outerSegment].reverse() : h.outerSegment);
      // (the docking collar's own model is the long part of its tunnel)
      const collar = h.outer && os ? [edge(u, 0), edge(v, 0)].map((p, k) => mix(p, os[k], 0.105)) : null;
      const throat = h.back && (h.range[0] > h.range[1] ? [...h.back].reverse() : h.back);
      aperture(out, { ...h, outerSegment: h.outer ? collar : os }, [edge(u, inner), edge(v, inner)], ow, room, throat || [edge(u, shared ? 0 : depth), edge(v, shared ? 0 : depth)]);
      cur = v;
    }
    wall(cur, 1, floor, ceiling);
  });
  return out;
}

/**
 * A pressure door: two beveled leaves on parallel tracks across its segment, both telescoping toward its far end
 * (the side with room for a pocket). Each: { faces, travel (how far it goes, along the segment, opening) }.
 */
export function hatchLeaves(hatch, thickness, m) {
  const [a, b] = hatch.segment, tan = norm(sub(b, a)), ow = [tan[1], -tan[0]], mid = mix(a, b, 0.5), width = len(sub(b, a));
  const track = thickness * 0.26, depth = thickness * 0.45, low = (hatch.bottom ?? 0) + 0.016, high = (hatch.top ?? hatch.height) - 0.032;
  const ow3 = [...ow, 0];
  return [0, 1].map((side) => {
    const shift = (side ? 1 : -1) * track;
    const start = add(side ? mid : add(a, tan, 0.015), ow, shift), end = add(side ? add(b, tan, -0.015) : mid, ow, shift);
    const edge = ring([start, end], low, high, 0.053), inner = ring([add(start, tan, 0.015), add(end, tan, -0.015)], low + 0.014, high - 0.014, 0.045);
    const rimA = edge.map((p) => add(p, ow3, depth * 0.27)), rimB = edge.map((p) => add(p, ow3, -depth * 0.27));
    const front = inner.map((p) => add(p, ow3, depth / 2)), back = inner.map((p) => add(p, ow3, -depth / 2));
    const faces = [face(m, front, 0.91), face(m, [...back].reverse(), 0.83)];
    join(faces, front, rimA, 'hazard_bevel', 0.95); join(faces, rimA, rimB, 'pressure_gasket', 0.74); join(faces, rimB, back, 'hazard_bevel', 0.88);
    const marked = [mix(start, end, 0.26), mix(start, end, 0.74)];
    for (const d of [-1, 1]) {
      const skin = marked.map((p) => add(p, ow, d * (depth * 0.5 + 0.002))), grip = marked.map((p) => add(p, ow, d * (depth * 0.5 + (d === (side ? -1 : 1) ? 0.004 : 0.01))));
      faces.push(...plate(ring(grip, low + 0.91, low + 1.02, 0.027), ring(skin, low + 0.91, low + 1.02, 0.027), 'hazard_bevel', 'terminal_trim', 0.94));
      faces.push(face('brushed_panel', ring(skin, high - 0.48, high - 0.2, 0.018), 0.79));
    }
    return { faces, travel: [...tan.map((v) => v * (width * (side ? 0.5 : 1) + 0.018)), 0] };
  });
}

// ───── the hull, less the cabin ─────
function splitFace(pts, signed) {
  const inside = [], outside = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], sa = signed(a), sb = signed(b);
    (sa >= 0 ? inside : outside).push(a);
    if ((sa >= 0) !== (sb >= 0)) { const p = mix(a, b, sa / (sa - sb)); inside.push(p); outside.push(p); }
  }
  return { inside, outside };
}
const hasArea = (pts) => { if (pts.length < 3) return false; for (let i = 1; i + 1 < pts.length; i++) if (len(cross(sub(pts[i], pts[0]), sub(pts[i + 1], pts[0]))) > 1e-6) return true; return false; };
function subtractPrism(pts, planes) {
  if (planes.some((s) => pts.every((p) => s(p) < 0))) return [pts];
  const frags = [];
  let rest = pts;
  for (const s of planes) {
    const { inside, outside } = splitFace(rest, s);
    if (hasArea(outside)) frags.push(outside);
    if (!hasArea(inside)) return frags;
    rest = inside;
  }
  return frags;
}
/** The hull's plates, each part's faces less whatever of them lies inside a room (their texture laid as on the whole). */
export function hullFaces(parts, rooms) {
  const cl = 0.012;
  const prisms = rooms.map((r) => [(p) => p[2] - r.floor + cl, (p) => r.ceiling + cl - p[2],
    ...r.outline.map((a, i) => { const t = norm(sub(r.outline[(i + 1) % r.outline.length], a)); return (p) => cross2(t, sub(p.slice(0, 2), a)) + cl; })]);
  return parts.flatMap((part) => partFaces(part).flatMap((f) => {
    let pieces = [f.pts];
    for (const pl of prisms) pieces = pieces.flatMap((q) => subtractPrism(q, pl));
    return pieces.map((pts) => ({ ...f, pts, tv: f.pts, src: part.id }));
  }));
}

/**
 * A flush tread strip across each doorway (0.3 m, half each side; 0.15 m inside the collar), its planes to cut the decks
 * back from: [{ id, rooms, planes, faces }].
 */
export function deckThresholds(portals, outer) {
  return [...portals, outer].map((p) => {
    const [a, b] = p.segment, t = norm(sub(b, a)), n = [t[1], -t[0]], inside = p.outer ? 0 : -0.15, outside = 0.15;
    const ol = [add(a, n, inside), add(a, n, outside), add(b, n, outside), add(b, n, inside)], z = p.bottom ?? 0;
    const planes = ol.map((q, i) => { const tg = norm(sub(ol[(i + 1) % ol.length], q)); return (v) => cross2(tg, sub(v.slice(0, 2), q)); });
    return { id: p.id, rooms: p.outer ? [p.room] : [p.a, p.b], planes, faces: plate(ol.map((q) => at(q, z)), ol.map((q) => at(q, z - 0.095)), 'threshold_tread', 'shutter_drum', 0.91) };
  });
}
/** The pressure door's seals behind its shut leaves: a center seal and the perimeter, compressed while it's latched. */
export function pressureSeals(hatch, thickness) {
  const [a, b] = hatch.segment, t = norm(sub(b, a)), n = [t[1], -t[0]], middle = mix(a, b, 0.5), top = hatch.height;
  const stripe = (p, w) => [add(p, t, -w * 0.5), add(p, t, w * 0.5)];
  const bands = [
    { segment: stripe(middle, 0.076), bottom: 0, top }, { segment: [a, b], bottom: top - 0.093, top }, { segment: [a, b], bottom: 0, top: 0.063 },
    { segment: [a, add(a, t, 0.081)], bottom: 0.035, top: top - 0.055 }, { segment: [add(b, t, -0.081), b], bottom: 0.035, top: top - 0.055 },
  ];
  return bands.flatMap(({ segment, bottom, top: tp }) => {
    const edge = (d) => ring(segment.map((p) => add(p, n, d)), bottom, tp);
    return plate(edge(thickness * 0.22), edge(-thickness * 0.22), 'pressure_gasket', 'shutter_drum', 0.73);
  });
}
/**
 * A roller shutter in front of a window: its drum and guide tracks (fixed), and the slats (moving: raised by `height`
 * closed, lowered out of sight below `cutZ`, the sill, open). { fixed, moving, height, cutZ }.
 */
export function rollerShutter(win) {
  const { segment, bottom, top } = win, [a, b] = segment, t = norm(sub(b, a)), n = win.normal || [t[1], -t[0]], width = len(sub(b, a));
  const to = (u, d, z) => at(add(add(a, t, u), n, d), z);
  const slab = (x0, x1, d0, d1, z0, z1, m, edge = m) => plate([to(x0, d0, z0), to(x1, d0, z0), to(x1, d0, z1), to(x0, d0, z1)], [to(x0, d1, z0), to(x1, d1, z0), to(x1, d1, z1), to(x0, d1, z1)], m, edge);
  const sill = bottom - 0.004, axisZ = bottom - 0.057, axisD = -0.053, radius = 0.066;
  const roll = (u) => Array.from({ length: 10 }, (_, i) => { const x = (i * Math.PI) / 5; return to(u, axisD + Math.cos(x) * radius, axisZ + Math.sin(x) * radius); });
  const fixed = plate(roll(-0.019), roll(width + 0.019), 'shutter_drum', 'shutter_drum', 0.88);
  for (const x of [-0.018, width - 0.014]) {
    fixed.push(...slab(x, x + 0.035, -0.089, -0.011, sill, top + 0.009, 'shutter_drum', 'brushed_panel'));
    fixed.push(...slab(x - 0.011, x + 0.046, -0.103, -0.018, axisZ - 0.04, axisZ + 0.04, 'shutter_drum', 'brushed_panel'));
  }
  const moving = [], height = top - sill, count = Math.ceil(height / 0.085);
  for (let i = 0; i < count; i++) {
    const z0 = sill + (i * height) / count, z1 = sill + ((i + 1) * height) / count;
    moving.push(...slab(0.001, width - 0.001, -0.071, -0.049, z0, z1, 'shutter_rib'));
    moving.push(...slab(0.002, width - 0.002, -0.076, -0.071, z1 - 0.014, z1 - 0.004, 'shutter_drum'));
  }
  moving.push(...slab(0, width, -0.084, -0.046, top - 0.035, top + 0.006, 'shutter_drum', 'brushed_panel'));
  return { fixed, moving, height, cutZ: sill };
}
/**
 * A canopy's rake: authored points leaned back with height between `start` and `end` (x' = x + k (atDeck - perMeter z),
 * k the way from start to end). What's built is laid out, walked and collided in the authored frame; it's drawn raked.
 */
export function rakePoint([x, y, z], rake) {
  if (!rake) return [x, y, z];
  const w = Math.max(0, Math.min(1, (x - rake.start) / (rake.end - rake.start)));
  return [x + w * (rake.atDeck - rake.perMeter * z), y, z];
}
/** A polygon (and its texels, if given) clipped to what's at or above a height: { pts, uv }. */
export function clipAbove(pts, zc, uv = null) {
  const out = [], ou = [];
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length, a = pts[i], b = pts[j], ia = a[2] >= zc, ib = b[2] >= zc;
    if (ia) { out.push(a); if (uv) ou.push(uv[i]); }
    if (ia !== ib) { const k = (zc - a[2]) / (b[2] - a[2]); out.push(mix(a, b, k)); if (uv) ou.push(mix(uv[i], uv[j], k)); }
  }
  return { pts: out, uv: uv ? ou : null };
}

/** Point in a counterclockwise (or any simple) polygon of [x, y]. */
export function inPoly(poly, x, y) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
/** Distance from a point to a segment, in the plane. */
export function segDist(x, y, [a, b]) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
  return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t);
}
