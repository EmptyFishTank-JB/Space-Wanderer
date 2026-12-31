// The system map: the system laid out as a chart rather than an orrery. The
// star (and a companion, if it has one) at the left; its worlds in a row out
// from it in the order of their orbits, belts among them; hanging down from
// each world what belongs to it, nearest first: settlements on its ground,
// its station, its moons (a moon's own ports beside it). Marks tell you what
// each world is to a pilot: a ring with a landing cradle under it where you
// can make landfall, a turning ring of dots in the faction's color where
// people live (a settlement on it, or a station round it), a roof where a
// settlement stands, a ribbon where you've bookmarked.
//
// Zoom into a world (or a moon) and it fills the map: a ball you can turn to
// see its ground, lit from its star, its axis through the poles, its equator
// as a ring, and round it the orbits of its moons and its station, each where
// it is now, and the arc of its own orbit; its settlements stand on it where
// they are. A panel beside it says what it is. Drawn in the pixel font onto
// the UI layer; the pilot keeps the selection and the camera. Pure but for
// the canvas it paints the ball on.
//
// The map's first look is kept as the other view: the orrery, the system from
// above on a log scale (drawOrrery); the pilot switches between the two.
//
// Sol (sol.js) has more than any generated system: its small bodies hang under
// the belts they belong to (the main belt's asteroids, the Trojans, the Kuiper
// belt's, the comets) as moons hang under their worlds, the dwarf planets keeping
// columns of their own; its orbits are drawn as the ellipses they are, and the
// orreries leave out the small bodies (b.minor) to show the worlds.
import { rect, text, textWidth, px, line, mix, hex, clamp01, hash, sep, noise3 } from '../render/gfx.js';
const rectOf = rect; // (rect by another name, where a local rect gathers pixels)
import { bodyTextureLater, typePalette, TEX_W, TEX_H, makeCanvas, ringGeom, ringletK, ringProfile, ringTintAt, CLOUD_C, rimOf, airK } from '../render/celestial.js';
import { lookOf, lookAir } from '../render/looks.js';
import { backdrop } from '../render/ui.js';
import { latLonOnBall, latLonOf, latLonOfDir, fmtLatLon, decimalsFor, decimalsRes, dirOf } from './geo.js';
import { v3, rotate, toBody, fromBody, solid, orbitOffset, orbitAngle, stationById, stationKey, stationsOf, stationFrame, PADS } from './world3d.js';
import { KM_PER_LS, LS_PER_AU, LS_PER_RSUN } from '../space/system.js';
import { beltClusters } from './belts.js';
import { aerostatsOf, AERO_KINDS } from './aerostat.js';
import { stationMesh, baseMesh } from './models.js';
import { oceanStationMesh } from './oceanmesh.js';
import { STATION_TYPES } from './stationtypes.js';
import { previewMesh } from './preview.js';
import { wrap, ribbon, BOOKMARK_C, FACTION_C } from './panels.js';
import { shipHeading, drawDart } from './sysmap-ship.js';
import { giantStorms, stormPlace, hasWeather } from './storm-finder.js';
import { giantMapFace, weatherClock } from './giant-mapface.js';
import { paintStar3d, paintZone, habitableZone, companionOf, starKind } from './sysmap-star.js';

const GREEN = [150, 240, 190], AMBER = [240, 200, 120], DIM = [110, 150, 130], WHITE = [225, 235, 230], RED = [255, 110, 90];
/** The marks' colors: landfall (a world you can set down on), a settlement, a port. */
export const LAND_C = [110, 205, 235], SETTLE_C = AMBER, PORT_C = WHITE;
const LINE_C = [58, 92, 100];
/** A companion star's color, by its class. */
const COMP_C = { O: [165, 190, 255], B: [185, 205, 255], A: [215, 228, 255], F: [245, 245, 255], G: [255, 240, 210], K: [255, 205, 150], M: [255, 165, 115], D: [225, 235, 255] };
const box = (ctx, x, y, w, h, a = 0.85) => { rect(ctx, [4, 8, 10], x, y, w, h, a); rect(ctx, DIM, x, y, w, 1, 0.6); rect(ctx, DIM, x, y + h - 1, w, 1, 0.6); rect(ctx, DIM, x, y, 1, h, 0.6); rect(ctx, DIM, x + w - 1, y, 1, h, 0.6); };
const cut = (s, n) => { s = String(s); return s.length > n ? `${s.slice(0, n - 1)}.` : s; };

/** What a world is, in a word or two, and in a line. */
export const WORLD_KIND = {
  rocky: ['Rocky world', 'Bare rock worn by old impacts, with little metal near the surface.'],
  high_metal: ['High metal world', 'Rock rich in metals near the surface: good ground for prospecting.'],
  metal_rich: ['Metal-rich world', 'Mostly metal: a dense core under a thin, dark crust.'],
  icy: ['Icy world', 'Water ice over rock: cold, bright and brittle, cracked by its own tides.'],
  earth_like: ['Earth-like world', 'Seas, weather and life: a world people could walk on unaided.'],
  water_world: ['Water world', 'One ocean the whole way round under a heavy sky: no ground to land on.'],
  ammonia: ['Ammonia world', 'Ammonia seas under a thick sky; strange chemistry, and maybe strange life.'],
  gas_giant: ['Gas giant', 'Hydrogen and helium banded by storms the size of worlds: no surface at all.'],
  ice_giant: ['Ice giant', 'Water, ammonia and methane ices under a blue haze: no surface at all.'],
};
/** A world's name within its system: "B", "C 2" (the whole name where it isn't the system's). */
export const shortName = (sysName, name) => (String(name).startsWith(sysName) ? String(name).slice(sysName.length).trim() : String(name)) || String(name);

// ───────── binary pairs ─────────
const M_SUN = 332946, KM_PER_AU = LS_PER_AU * KM_PER_LS; // (the Sun's mass in Earth's)
/**
 * Where two bodies' shared center lies: masses m1, m2 (in any one unit), radii r1, r2 and their distance apart (km).
 * Both go round it (their barycenter), on the line between them, as far from each as the other's share of their mass
 * puts it. Returns { big (0: the first is the heavier, 1: the second), d (km from the heavier's center), out (km past its
 * surface: below 0, inside it), binary (it lies outside the heavier one: a binary pair, the two going round a point in
 * the space between them, as Pluto and Charon do; the Moon's with Earth lies inside Earth, so the Moon goes round Earth) }.
 */
export function barycenter(m1, r1, m2, r2, sep) {
  const first = m1 >= m2, M = first ? m1 : m2, m = first ? m2 : m1, R = first ? r1 : r2;
  const d = M + m > 0 ? (sep * m) / (M + m) : 0;
  return { big: first ? 0 : 1, d, out: d - R, binary: d > R };
}
const pairsKept = new WeakMap(); // (a scene's pairs: its bodies' masses and orbits don't change)
/**
 * The scene's binary pairs (barycenter's rule): each body going round the star (a world, a dwarf planet, a small body
 * in a belt) with the moon it shares a center outside itself with (the heaviest such moon, where more than one would),
 * and the star with a companion where theirs lies outside the heavier star. A star and its worlds aren't counted (the
 * Sun's with Jupiter lies just past the Sun's surface, but a planet's column is its own). Returns [{ kind ('moon' |
 * 'star'), a (the id of the heavier: a world's or 'star' / 'companion'), b (the other's), aName, bName, sepKm, dKm (the
 * shared center's distance from a's center), aRKm (a's radius), bRKm }].
 */
export function binaryPairs(scene) {
  if (pairsKept.has(scene)) return pairsKept.get(scene);
  const out = [], sys = scene.sys || {};
  pairsKept.set(scene, out);
  for (const w of scene.bodies) {
    if (!w.b || w.kind === 'star' || w.b.parent !== 'star' || !(w.b.mass > 0)) continue;
    let best = null;
    for (const m of scene.bodies) {
      if (!m.b || m.b.parent !== w.id || !(m.b.mass > 0) || !(m.b.a > 0)) continue;
      const sepKm = m.b.a * KM_PER_LS, bc = barycenter(w.b.mass, w.R, m.b.mass, m.R, sepKm);
      if (bc.binary && (!best || m.b.mass > best.m.b.mass)) best = { m, bc, sepKm };
    }
    if (!best) continue;
    const [A, B] = best.bc.big === 0 ? [w, best.m] : [best.m, w];
    out.push({ kind: 'moon', a: A.id, b: B.id, aName: A.name, bName: B.name, sepKm: best.sepKm, dKm: best.bc.d, aRKm: A.R, bRKm: B.R });
  }
  const S = sys.star, C = S && S.companion;
  if (C && C.mass > 0 && S.mass > 0 && C.sepAU > 0) {
    const r1 = (S.radius || 0) * KM_PER_LS, r2 = (C.radiusSun || 0) * KM_PER_LS * LS_PER_RSUN, sepKm = C.sepAU * KM_PER_AU;
    const bc = barycenter(S.mass * M_SUN, r1, C.mass * M_SUN, r2, sepKm), star = scene.star || { name: sys.name }, cname = `${sys.name} B`;
    if (bc.binary) out.push(bc.big === 0
      ? { kind: 'star', a: 'star', b: 'companion', aName: star.name, bName: cname, sepKm, dKm: bc.d, aRKm: r1, bRKm: r2 }
      : { kind: 'star', a: 'companion', b: 'star', aName: cname, bName: star.name, sepKm, dKm: bc.d, aRKm: r2, bRKm: r1 });
  }
  return out;
}
/** A distance for the panels: km, or AU when it's far. */
const farKm = (km) => (km >= 1e7 ? `${(km / KM_PER_AU).toFixed(km >= 10 * KM_PER_AU ? 0 : 1)} AU` : `${Math.round(km).toLocaleString('en-US')} KM`);
/** The pair `id` is in (an item's or a body's id, or 'star' / 'companion'), or null. */
export const pairOf = (pairs, id) => (pairs || []).find((p) => p.a === id || p.b === id) || null;
/**
 * What the chart's panel says of a body in a binary pair (lines, as describe()'s): that it's one of a pair, with what,
 * and where their shared center lies (from the heavier one's center, and how far out past its surface: between the
 * two, in the space outside it).
 */
export function pairLines(pair, id) {
  if (!pair) return [];
  const other = pair.a === id ? pair.bName : pair.aName, d = farKm(pair.dKm).toLowerCase();
  // (two stars hundreds of AU apart: their shared center is so far out that its height over the heavier one's surface
  // says nothing more)
  if (pair.aRKm < 0.01 * pair.dKm) return [`binary pair with ${other}`, `both circle a shared center ${d} from ${pair.aName}, out between the two`];
  return [`binary pair with ${other}`, `both circle a shared center ${d} from ${pair.aName}'s center: ${farKm(pair.dKm - pair.aRKm).toLowerCase()} out past its surface, between the two`];
}

/**
 * A star as the map paints it, pixel by pixel like the worlds: its disc darker toward the limb, its surface boiling
 * with granules (brighter cells, darker lanes) and, on a cool star, a few spots, all in its own color; turning slowly.
 * Cached a quarter second at a time.
 */
const starBalls = new Map();
export function paintStar(star, r, t) {
  const frame = Math.floor(t * 4), key = `${star.id}:${r}:${star.seed || 0}`, got = starBalls.get(key);
  if (got && got.frame === frame) return got.canvas;
  const n = 2 * r + 1, cv = got ? got.canvas : makeCanvas(n, n), cx = cv.getContext('2d'), img = cx.createImageData(n, n), d = img.data;
  const sim = star.b || {}, base = hex(sim.color || '#ffffff'), cool = sim.cls === 'M' || sim.cls === 'K', sd = (star.seed || 1) % 997;
  for (let j = 0; j < n; j++) {
    const dy = (r - j) / (r + 0.5);
    for (let i = 0; i < n; i++) {
      const dx = (i - r) / (r + 0.5), q = dx * dx + dy * dy;
      if (q > 1) continue;
      const nz = Math.sqrt(1 - q);
      // where on the sphere (turning about its axis, slowly), for the granules to wrap round it
      const lon = Math.atan2(dx, nz) + t * 0.05, lat = Math.asin(Math.max(-1, Math.min(1, dy)));
      const X = Math.cos(lat) * Math.cos(lon), Y = Math.cos(lat) * Math.sin(lon), Z = Math.sin(lat);
      const g = noise3(X * 9 + sd, Y * 9, Z * 9 + t * 0.15) * 0.65 + noise3(X * 22, Y * 22 + sd, Z * 22 - t * 0.3) * 0.35;
      const spot = cool ? clamp01((noise3(X * 3 + sd, Y * 3, Z * 3) - 0.78) * 6) : 0;
      const limb = 0.5 + 0.5 * Math.pow(nz, 0.6), hot = mix(base, [255, 255, 255], 0.5 * nz);
      const k = limb * (0.82 + 0.3 * g) * (1 - 0.55 * spot), o = (j * n + i) * 4;
      d[o] = Math.min(255, hot[0] * k); d[o + 1] = Math.min(255, hot[1] * k); d[o + 2] = Math.min(255, hot[2] * k); d[o + 3] = 255;
    }
  }
  cx.putImageData(img, 0, 0);
  starBalls.set(key, { canvas: cv, frame });
  if (starBalls.size > 24) starBalls.delete(starBalls.keys().next().value);
  return cv;
}

/**
 * The system as the map lays it out. Returns { cols: [{ kind: 'star' | 'world' | 'belt' | 'pair', item?, belt?, kids: [item] }],
 * items (every one you can pick, column by column, each world before what hangs off it), pairs (binaryPairs') }. An item:
 * { id, name, kind ('star' | 'companion' | 'belt' | 'planet' | 'moon' | 'station' | 'settlement'), b (the scene's body,
 * for a world), col, row, side (0, or 1 for a moon's one station beside it, or 2 for each of a moon's several, down a
 * branch of their own, or 3 for a small body's binary partner beside it on its belt's stem), host (the item it hangs
 * off), landable, populated, faction, site (a settlement's), pair (the binary pair it's one of, as binaryPairs has it),
 * mate (the item it's paired with) } and, for the panels that read the old map's items, port, base (a settlement),
 * moonOf. A binary pair sits side by side: a world's partner on the row of worlds just after it (a column of kind
 * 'pair', what goes round the partner hanging down its own stem), a small body's beside it on its belt's stem (side 3),
 * a companion star at the left of the star (col -1); a companion that isn't a pair hangs under the star.
 */
export function systemTree(scene, known = null) {
  // (known(b): whether a world's been found yet: one not found isn't on the map; a port tells you its world)
  const isKnown = (b) => !known || known(b) || stationsOf(scene).some((st) => st.host === b.id) || scene.bases.some((x) => x.bodyId === b.id);
  const items = [], cols = [];
  const star = { id: 'star', name: scene.star.name, kind: 'star', b: scene.star, col: 0, row: 0, side: 0 };
  cols.push({ kind: 'star', item: star, kids: [] });
  items.push(star);
  const belts = ((scene.sys && scene.sys.bodies) || []).filter((b) => b.kind === 'belt'), beltIds = new Set(belts.map((x) => x.id));
  // (a small body in one of the system's belts (Sol's: its group) hangs under the belt, as a moon under its world; a
  // dwarf planet keeps a column of its own)
  const grouped = (b) => !!(b.b.group && beltIds.has(b.b.group) && b.b.class !== 'dwarf' && b.b.class !== 'planet');
  const worlds = scene.bodies.filter((b) => b.kind !== 'star' && b.b && b.b.parent === 'star' && isKnown(b) && !grouped(b));
  const order = [...worlds.map((b) => ({ a: b.b.a, b })), ...belts.map((x) => ({ a: x.a, belt: x }))].sort((p, q) => p.a - q.a);
  const portsOn = (bodyId) => {
    const out = scene.bases.filter((x) => x.bodyId === bodyId).map((site) => ({ id: site.id, name: site.name, kind: 'settlement', site, faction: site.faction, port: true }));
    for (const st of stationsOf(scene)) if (st.host === bodyId) out.push({ id: stationKey(scene, st), name: st.name, kind: 'station', st, faction: st.faction, port: true });
    return out;
  };
  const bodyItem = (b, col, host) => {
    const own = portsOn(b.id);
    const ground = solid(b); // (any world with ground: the ship sets down on it, as the flight has it)
    return { id: b.id, name: b.name, kind: b.kind === 'moon' ? 'moon' : 'planet', b, col, row: 0, side: 0, host: host || null, moonOf: host ? host.b : undefined, landable: ground, populated: own.some((p) => p.kind === 'settlement'), faction: own.length ? own[0].faction : null, settled: own.some((p) => p.kind === 'settlement'), own };
  };
  // binary pairs: a world's partner (a moon of it in the data, once it's been found) beside it, not on its stem
  const pairs = binaryPairs(scene);
  const mateOf = (b) => { const p = pairOf(pairs, b.id); if (!p || p.kind !== 'moon') return null; const m = scene.byId[p.a === b.id ? p.b : p.a]; return m && m.b && m.b.parent === b.id && isKnown(m) ? { m, p } : null; };
  const join = (x, y, p) => { x.pair = p; y.pair = p; x.mate = y; y.mate = x; };
  // a wide companion star: at the left of the star, the two joined, where they're a binary pair; else under it
  const comp = scene.sys && scene.sys.star && scene.sys.star.companion;
  if (comp) {
    const sp = pairOf(pairs, 'companion');
    const ci = { id: 'companion', name: `${scene.sys.name} B`, kind: 'companion', comp, col: sp ? -1 : 0, row: sp ? 0 : 1, side: 0 };
    if (sp) join(star, ci, sp);
    cols[0].kids.push(ci); items.push(ci);
  }
  for (const o of order) {
    if (o.belt) {
      // a belt: picked like a world, on the row with them (a small body in it with a binary partner: the partner beside it)
      const bi = { id: o.belt.id, name: o.belt.name, kind: 'belt', belt: o.belt, col: cols.length, row: 0, side: 0 }, kids = [];
      scene.bodies.filter((b) => b.kind !== 'star' && b.b && b.b.parent === 'star' && b.b.group === o.belt.id && isKnown(b) && grouped(b))
        .sort((p, q) => p.b.a - q.b.a).forEach((b, i) => {
          const k = { ...bodyItem(b, bi.col, bi), row: i + 1, grouped: true }, mt = mateOf(b);
          kids.push(k);
          if (mt) { const mi = { ...bodyItem(mt.m, bi.col, k), row: i + 1, side: 3 }; join(k, mi, mt.p); kids.push(mi); }
        });
      // a signal set by hand that lies in this belt (Sol's: the DSCF Charon, in the Kuiper belt): the last on its stem
      for (const r of (scene.sys && scene.sys.relics) || []) {
        const rLs = Math.hypot(r.p[0], r.p[1], r.p[2]) / KM_PER_LS;
        if (rLs < o.belt.inner || rLs > o.belt.outer) continue;
        kids.push({ id: `poi:${r.id}`, name: r.unknownName, kind: 'signal', relic: r, col: bi.col, row: Math.max(0, ...kids.map((k) => k.row)) + 1, side: 0, host: bi, port: false });
      }
      cols.push({ kind: 'belt', belt: o.belt, item: bi, kids }); items.push(bi, ...kids);
      continue;
    }
    const col = cols.length, it = bodyItem(o.b, col, null), kids = [], mate = mateOf(o.b);
    // its station, its moons, nearest first; a moon's own station beside it. (A settlement is on its world's ground,
    // not on a stem: its world has the people's dots round it, and the world's own view shows where it stands.)
    // (a tree: on each stem a body's stations come first, then its moons, each lot nearest first; the primary's stem
    // runs south, and what orbits a moon stems out to its right, beside it: one station on a stub, several down a branch
    // that turns south off the stub, each on a row of its own, the moons after them moved down to make room)
    const byD = (p, q) => p.d - q.d;
    const near = [
      ...it.own.filter((p) => p.kind !== 'settlement').map((p) => ({ p, d: v3.len(p.st.off) })).sort(byD),
      ...scene.bodies.filter((m) => m.b && m.b.parent === o.b.id && isKnown(m) && (!mate || m !== mate.m)).map((m) => ({ m, d: v3.len(v3.sub(m.c, o.b.c)) })).sort(byD),
    ];
    let row = 0;
    for (const n of near) {
      row++;
      if (n.p) { kids.push({ ...n.p, host: it, col, row, side: 0, base: n.p.kind === 'settlement' }); continue; }
      const mi = bodyItem(n.m, col, it);
      mi.row = row;
      kids.push(mi);
      const sts = mi.own.filter((p) => p.kind !== 'settlement').sort((p, q) => v3.len(p.st.off) - v3.len(q.st.off));
      if (sts.length === 1) kids.push({ ...sts[0], host: mi, col, row, side: 1 });
      else for (const p of sts) kids.push({ ...p, host: mi, col, row: ++row, side: 2 });
    }
    cols.push({ kind: 'world', item: it, kids });
    items.push(it, ...kids);
    if (mate) {
      // its binary partner: the next on the row, joined to it, its own ports down its own stem, nearest first
      const pc = cols.length, mi = { ...bodyItem(mate.m, pc, it), row: 0 };
      join(it, mi, mate.p);
      const pk = mi.own.filter((p) => p.kind !== 'settlement').sort((p, q) => v3.len(p.st.off) - v3.len(q.st.off)).map((p, i) => ({ ...p, host: mi, col: pc, row: i + 1, side: 0 }));
      cols.push({ kind: 'pair', item: mi, kids: pk, of: it });
      items.push(mi, ...pk);
    }
  }
  return { cols, items, pairs };
}

/**
 * The next pick on the map for a key: left and right go from world to world along the row (keeping as far down the
 * stem as the next one goes), up and down along a world's stem. Returns the new index into items.
 */
export function stepSel(items, sel, key) {
  const cur = items[sel];
  if (!cur) return 0;
  if (key === 'ArrowUp' || key === 'ArrowDown') {
    const same = items.map((it, i) => [it, i]).filter(([it]) => it.col === cur.col);
    const at = same.findIndex(([, i]) => i === sel), to = same[at + (key === 'ArrowDown' ? 1 : -1)];
    return to ? to[1] : sel;
  }
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const cols = [...new Set(items.map((it) => it.col))].sort((a, b) => a - b), ci = cols.indexOf(cur.col);
    const next = cols[ci + (key === 'ArrowRight' ? 1 : -1)];
    if (next == null) return sel;
    const there = items.map((it, i) => [it, i]).filter(([it]) => it.col === next && it.side === 0 && it.row <= cur.row);
    return there.length ? there[there.length - 1][1] : sel;
  }
  return sel;
}

/** A world's or a moon's facts for the panel beside it, as [label, value] rows (and its kind and its line first). */
export function bodyFacts(scene, b, charted = 0) {
  const s = b.b || {}, kind = WORLD_KIND[b.type] || [String(b.type).replace(/_/g, ' '), ''];
  const parent = s.parent && s.parent !== 'star' ? scene.byId[s.parent] : scene.star;
  const days = (sec) => (sec >= 2 * 365.25 * 86400 ? `${(sec / (365.25 * 86400)).toFixed(1)} YR` : sec >= 2 * 86400 ? `${(sec / 86400).toFixed(1)} D` : `${(sec / 3600).toFixed(1)} H`);
  // (to its orbit, where that's known (Sol's); else to the system's plane)
  const tilt = s.tiltDeg != null ? Math.round(s.tiltDeg) : Math.round((Math.acos(Math.max(-1, Math.min(1, b.axis ? b.axis[2] : 1))) * 180) / Math.PI);
  const moons = scene.bodies.filter((m) => m.b && m.b.parent === b.id).length;
  const rows = [
    ['EARTH MASSES', s.mass != null ? (s.mass < 0.01 ? s.mass.toFixed(4) : s.mass.toFixed(2)) : '-'],
    ['RADIUS', `${Math.round(b.R).toLocaleString('en-US')} KM`],
    ['GRAVITY', `${(s.gravity ?? b.g / 9.81).toFixed(2)} G`],
    ['SURFACE TEMP', s.tempK != null ? `${s.tempK} K` : '-'],
    ['ATMOSPHERE', String(s.atmosphere || 'none').toUpperCase()],
    ['VOLCANISM', s.volcanism ? 'ACTIVE' : 'NONE'],
    ['ORBITS', shortName(scene.sys.name, parent ? parent.name : '-').toUpperCase() || 'THE STAR'],
    ['ORBITAL PERIOD', s.period ? days(s.period) : '-'],
    ['ORBIT RADIUS', s.parent === 'star' ? `${(s.a / 499).toFixed(2)} AU` : `${Math.round((s.a || 0) * 299792).toLocaleString('en-US')} KM`],
    ['ROTATION', s.chaotic ? `CHAOTIC, ~${days(Math.abs(b.period))}` : `${days(Math.abs(b.period))}${b.period < 0 ? ' BACKWARD' : ''}`],
    ['AXIAL TILT', `${tilt} DEG`],
    ['RINGS', b.rings ? (s.ring && s.ring.ringlets ? `${s.ring.ringlets.toLocaleString('en-US')} RINGLETS` : 'YES') : 'NO'],
    ['LANDFALL', solid(b) && b.type !== 'water_world' ? 'YES' : 'NO'], // (a water world: sea the whole way round)
  ];
  if (s.orbit) {
    // an orbit of its own (Sol's): its shape, how it's tilted, how near it comes and how far it goes
    const o = s.orbit, round = s.parent === 'star', far = (ls) => (round ? `${(ls / 499).toFixed(ls < 4990 ? 3 : 1)} AU` : `${Math.round(ls * 299792).toLocaleString('en-US')} KM`);
    const at = rows.findIndex((r) => r[0] === 'ORBIT RADIUS');
    rows[at] = ['SEMI-MAJOR AXIS', far(o.a)];
    rows.splice(at + 1, 0, ['ECCENTRICITY', o.e.toFixed(o.e < 0.01 ? 4 : 3)], ['INCLINATION', `${o.iDeg.toFixed(o.iDeg < 10 ? 2 : 1)} DEG${o.frame === 'equator' ? ' TO EQUATOR' : ''}`],
      [round ? 'PERIHELION' : 'PERIAPSIS', far(o.a * (1 - o.e))], [round ? 'APHELION' : 'APOAPSIS', far(o.a * (1 + o.e))]);
  }
  if (s.classLabel) rows.unshift(['CLASS', s.classLabel.toUpperCase()]);
  const pr = pairOf(binaryPairs(scene), b.id);
  if (pr) {
    // one of a binary pair: what with, and where their shared center lies (from this one's center), how far out past
    // the heavier one's surface
    const other = pr.a === b.id ? pr.bName : pr.aName, dHere = pr.a === b.id ? pr.dKm : pr.sepKm - pr.dKm;
    const nm = (n) => shortName(scene.sys.name, n).toUpperCase();
    rows.splice(rows.findIndex((r) => r[0] === 'ORBITS') + 1, 0, ['BINARY PAIR', `WITH ${nm(other)}`], ['SHARED CENTER', farKm(dHere)], [`OUT PAST ${cut(nm(pr.aName), 8)}`, farKm(pr.dKm - pr.aRKm)]);
  }
  if (moons) rows.push(['MOONS', `${moons}`]);
  const sig = s.signals || {};
  rows.push(['SIGNALS', charted >= 1 ? [sig.geo ? `${sig.geo} GEO` : '', sig.bio ? `${sig.bio} BIO` : '', sig.anomaly ? 'ODD' : ''].filter(Boolean).join(' ') || 'NONE' : 'UNSCANNED']);
  if (s.ring && s.ring.widthKm) rows.splice(rows.findIndex((r) => r[0] === 'RINGS') + 1, 0, ['RINGS WIDE', `${s.ring.widthKm.toLocaleString('en-US')} KM`]);
  return { kind: kind[0], about: s.about || kind[1], rows }; // (a world made by hand says what it is in its own words)
}

// ───────── the ball: a world painted from its texture, turned and lit as the map's camera sees it ─────────
const balls = new Map();
/**
 * Paint a world as a ball r px across its middle, seen from `cam` ({ r, u, f }: world directions, f from the camera
 * toward the world), turned by its own spin, lit from `light` (world, toward the star) over `amb` of ambient.
 * Returns a canvas 2r+1 square, the world centered on it. key: kept and repainted only when it changes. win: only a
 * window of that square painted ({ x, y, w, h }, px from its top left, reaching past it as it likes), onto a canvas the
 * window's size: a ball much bigger than the view costs only what shows. face: a giant's face from the flight's own clouds (giant-mapface.js:
 * { data } on the texture's grid) in place of its texture, its storms where the flight has them.
 */
export function paintBall(b, sysSeed, r, cam, light, amb = 0.4, key = null, win = null, face = null) {
  const id = win ? `${b.id}:w` : `${b.id}:${r}`, n = 2 * r + 1; // (a window's canvas kept by its world alone: its size and radius change as the view glides, the key says when to repaint)
  const x0 = win ? win.x : 0, y0 = win ? win.y : 0, w = win ? win.w : n, h = win ? win.h : n;
  const k = key && win ? `${key}|${x0},${y0},${w},${h}` : key;
  const got = balls.get(id);
  if (got && k && got.key === k) return got.canvas;
  const cv = got && got.canvas.width === w && got.canvas.height === h ? got.canvas : makeCanvas(w, h), cx = cv.getContext('2d');
  // (its texture if it's built; else, while it's built between frames, the ball in its palette's color, painted again
  // next time whatever the key)
  const img = cx.createImageData(w, h), d = img.data, sim = b.b || b, tex = bodyTextureLater(sim, sysSeed);
  const P0 = tex ? null : typePalette(sim), flat = tex ? null : P0.a || P0.base || P0.ocean || [150, 150, 150];
  const axis = b.axis || [0, 0, 1], basis = b.basis || [[1, 0, 0], [0, 1, 0], axis], spin = b.spin || 0;
  // the camera's directions in the world's own frame (unturned), so each pixel's ground is three dot products away
  const back = (v) => rotate(v, axis, -spin), R = back(cam.r), U = back(cam.u), B = back(v3.mul(cam.f, -1));
  const dots = (e) => [v3.dot(R, e), v3.dot(U, e), v3.dot(B, e)];
  const E1 = dots(basis[0]), E2 = dots(basis[1]), A = dots(basis[2]);
  const Lw = v3.norm(light), Lr = v3.dot(cam.r, Lw), Lu = v3.dot(cam.u, Lw), Lb = -v3.dot(cam.f, Lw);
  // the air at the limb: a look's own color and thickness (Venus's glow, Mars's thin haze), else thick air's blue
  const L = lookOf(sim), lk = lookAir(sim), CC = (tex && tex.cloudC) || CLOUD_C;
  const thick = lk != null ? lk > 0.2 : sim.atmosphere === 'thick' || sim.atmosphere === 'giant', rimK = lk != null ? 0.75 * lk : 0.7;
  const rim = L && L.rim ? L.rim : sim.type === 'earth_like' || sim.type === 'water_world' ? [120, 170, 255] : [190, 210, 240];
  for (let j = Math.max(0, y0), j1 = Math.min(n, y0 + h); j < j1; j++) {
    const dy = (r - j) / (r + 0.5);
    for (let i = Math.max(0, x0), i1 = Math.min(n, x0 + w); i < i1; i++) {
      const dx = (i - r) / (r + 0.5), q = dx * dx + dy * dy;
      if (q > 1) continue;
      const nz = Math.sqrt(1 - q);
      const a = A[0] * dx + A[1] * dy + A[2] * nz, e1 = E1[0] * dx + E1[1] * dy + E1[2] * nz, e2 = E2[0] * dx + E2[1] * dy + E2[2] * nz;
      const lat = Math.asin(Math.max(-1, Math.min(1, a))), lon = Math.atan2(e2, e1);
      const fu = Math.floor((((lon / (Math.PI * 2)) * TEX_W) % TEX_W + TEX_W) % TEX_W), fv = Math.max(0, Math.min(TEX_H - 1, Math.floor((lat / Math.PI + 0.5) * (TEX_H - 1))));
      const t = (fv * TEX_W + fu) * 3;
      const D = face ? face.data : tex && tex.data;
      let c0 = flat ? flat[0] : D[t], c1 = flat ? flat[1] : D[t + 1], c2 = flat ? flat[2] : D[t + 2];
      if (tex && tex.clouds && !face) { const k = tex.clouds[fv * TEX_W + fu] / 255; c0 += (CC[0] - c0) * k; c1 += (CC[1] - c1) * k; c2 += (CC[2] - c2) * k; }
      const lam = Lr * dx + Lu * dy + Lb * nz, sh = amb + (1 - amb) * clamp01(lam * 1.05 + 0.05);
      let o0 = c0 * sh, o1 = c1 * sh, o2 = c2 * sh;
      if (thick) { const k = Math.pow(1 - nz, 3) * rimK; o0 += (rim[0] - o0) * k; o1 += (rim[1] - o1) * k; o2 += (rim[2] - o2) * k; }
      const o = ((j - y0) * w + i - x0) * 4;
      d[o] = o0; d[o + 1] = o1; d[o + 2] = o2; d[o + 3] = q > 0.94 ? 200 : 255;
    }
  }
  cx.putImageData(img, 0, 0);
  balls.set(id, { key: tex ? k : null, canvas: cv });
  if (balls.size > 40) balls.delete(balls.keys().next().value);
  return cv;
}

// ───────── a world's rings, as the flight draws them ─────────
const ringsKept = new Map();
/**
 * A world's rings as the flight has them (celestial.js ringGeom: their inner and outer edges and tint; ringProfile, the
 * flight's bands and gaps; the world's shadow laid across them), in its equator's plane, seen by the map's camera (as paintBall).
 * Only the half nearer the camera than the world's middle (front) or the half beyond it. sq(k): how far out k radii
 * are drawn, in radii (the map squeezes distance); its inverse is `unsq`. Returns { canvas, ext }: the canvas is
 * 2 ext + 1 square, the world's middle at its center. win: only a window of that square painted, as paintBall's.
 */
export function paintRings(b, sysSeed, Rpx, cam, light, sq, unsq, front, key = null, win = null) {
  const G = ringGeom(b.b || b, sysSeed), ext = Math.ceil(Rpx * sq(G.outer)) + 1, n = ext * 2 + 1;
  const x0 = win ? win.x : 0, y0 = win ? win.y : 0, w = win ? win.w : n, h = win ? win.h : n;
  const kk = `${key}:${Rpx}${win ? `|${x0},${y0},${w},${h}` : ''}`;
  const id = `${b.id}:${front ? 1 : 0}${win ? ':w' : ''}`, got = ringsKept.get(id);
  if (got && key && got.key === kk) return got.out;
  const cv = got && got.out.canvas.width === w && got.out.canvas.height === h ? got.out.canvas : makeCanvas(w, h), g = cv.getContext('2d');
  const img = g.createImageData(w, h), d = img.data, ax = b.axis || [0, 0, 1];
  // edge on, the sheet is a line: tipped a hair so it still shows
  let fA = v3.dot(cam.f, ax);
  if (Math.abs(fA) < 0.02) fA = fA < 0 ? -0.02 : 0.02;
  const rA = v3.dot(cam.r, ax), uA = v3.dot(cam.u, ax), L = v3.norm(light), lit0 = 0.62 + 0.38 * Math.abs(v3.dot(L, ax)); // (a touch brighter than the flight's: no glare to see it by)
  const tint = G.tint, pp = 1 / (Rpx * Math.max(0.1, Math.abs(fA))); // (how many radii a pixel spans there)
  // (the sheet runs between these as shown, squared, in px from the middle: what's off it is passed over at once)
  const lo = Math.min(G.inner, sq(G.inner)) * Rpx * 0.999, hi = Math.max(G.outer, sq(G.outer)) * Rpx * 1.001, lo2 = lo * lo, hi2 = hi * hi;
  const [rx, ry, rz] = cam.r, [ux, uy, uz] = cam.u, [fx, fy, fz] = cam.f, [Lx, Ly, Lz] = L;
  // (the sheet's opacity and tint out from the middle, a quarter of a pixel apart: each pixel looks its own up)
  const dk = 1 / (4 * Rpx), N = Math.ceil((G.outer - G.inner) / dk) + 1, raL = new Float32Array(N), tcL = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const k = Math.min(G.outer, G.inner + i * dk), tc = G.bands ? ringTintAt(G, k) : tint;
    raL[i] = ringProfile(G, k, pp) * 0.9 * ringletK(G, k, pp); tcL[i * 3] = tc[0]; tcL[i * 3 + 1] = tc[1]; tcL[i * 3 + 2] = tc[2];
  }
  for (let j = Math.max(0, y0), j1 = Math.min(n, y0 + h); j < j1; j++) {
    const sy = ext - j;
    for (let i = Math.max(0, x0), i1 = Math.min(n, x0 + w); i < i1; i++) {
      const sx = i - ext, t = -(sx * rA + sy * uA) / fA;
      if ((t < 0) !== front) continue; // (t along the camera's look: before the middle, it's the near half)
      const qx = rx * sx + ux * sy + fx * t, qy = ry * sx + uy * sy + fy * t, qz = rz * sx + uz * sy + fz * t, q2 = qx * qx + qy * qy + qz * qz;
      if (q2 <= lo2 || q2 >= hi2) continue;
      const ql = Math.sqrt(q2), k = unsq(ql / Rpx);
      if (!(k > G.inner && k < G.outer)) continue;
      const li = Math.min(N - 1, Math.round((k - G.inner) / dk)), ra = raL[li];
      // the world's shadow: the point, in radii, on the far side of the world from the star and within its radius of the line
      const m = k / ql, Px = qx * m, Py = qy * m, Pz = qz * m, along = Px * Lx + Py * Ly + Pz * Lz;
      const ex = Px - Lx * along, ey = Py - Ly * along, ez = Pz - Lz * along;
      const lit = along < 0 && ex * ex + ey * ey + ez * ez < 1 ? 0.18 : lit0;
      const o = ((j - y0) * w + i - x0) * 4;
      d[o] = tcL[li * 3] * lit; d[o + 1] = tcL[li * 3 + 1] * lit; d[o + 2] = tcL[li * 3 + 2] * lit; d[o + 3] = Math.round(255 * ra);
    }
  }
  g.putImageData(img, 0, 0);
  const out = { canvas: cv, ext };
  ringsKept.set(id, { key: kk, out });
  if (ringsKept.size > 12) ringsKept.delete(ringsKept.keys().next().value);
  return out;
}

// the schematic's own small marks
function landRing(ctx, x, y, r, a = 1, small = false) {
  // landfall: a ring open at its foot, and a cradle under it (a little V), as a landing pad's guide
  const rr = r + (small ? 2 : 3), gap = small ? 0.5 : 0.32;
  for (let k = 0; k < 40; k++) { const t = (k / 40) * Math.PI * 2; if (Math.abs(t - Math.PI / 2) < gap) continue; px(ctx, LAND_C, x + Math.cos(t) * rr, y + Math.sin(t) * rr, a); }
  if (small) { px(ctx, LAND_C, x - 1, y + rr, a); px(ctx, LAND_C, x + 1, y + rr, a); px(ctx, LAND_C, x, y + rr + 1, a); return; }
  px(ctx, LAND_C, x - 2, y + rr + 1, a); px(ctx, LAND_C, x + 2, y + rr + 1, a); px(ctx, LAND_C, x - 1, y + rr + 2, a); px(ctx, LAND_C, x + 1, y + rr + 2, a); px(ctx, LAND_C, x, y + rr + 3, a);
}
function peopleRing(ctx, x, y, r, c, t, a = 1) {
  // people: six dots turning round it in their faction's color, as the galaxy map marks inhabited stars
  const rr = r + 6.5, t0 = t * 0.9;
  for (let k = 0; k < 6; k++) { const q = t0 + (k * Math.PI) / 3, dx = Math.round(x + Math.cos(q) * rr), dy = Math.round(y + Math.sin(q) * rr * 0.85); rect(ctx, [4, 8, 10], dx - 1, dy - 1, 4, 4, 0.7 * a); rect(ctx, c, dx, dy, 2, 2, a); }
}
/**
 * The ports' icons, a little pixel picture of each kind ('#' its color, '+' lit, '-' dark: a slot, a window band):
 * each station type as it looks, and a settlement on its ground (domes, a mast, the pad's edge).
 */
export const PORT_ICONS = {
  drum: ['..###..', '.#####.', '#######', '##---##', '#######', '.#####.', '..###..'],
  wheel: ['..###..', '.#...#.', '#..#..#', '#.#-#.#', '#..#..#', '.#...#.', '..###..'],
  pylons: ['#.....#', '.#...#.', '..###..', '..#-#..', '..###..', '.#...#.', '#.....#'],
  spire: ['...+...', '...#...', '..###..', '..#-#..', '..###..', '.#####.', '...#...'],
  orb: ['..###..', '.#+####', '#+#####', '#######', '#######', '.#####.', '..###..'],
  cylinder: ['.......', '.#####.', '#######', '#+-+-+#', '#######', '.#####.', '.......'],
  rock: ['..##.#.', '.#####.', '######.', '###-###', '.######', '.####..', '..##...'],
  patchwork: ['##.##..', '##.##.#', '...#..#', '####+.#', '.##.###', '.##.###', '....###'],
  settlement: ['.....+...', '.....#...', '.##..#.##', '####.####', '#########', '---------'],
};
function icon(ctx, rows, x, y, c, a = 1) {
  const h = rows.length, w = rows[0].length, x0 = Math.round(x) - Math.floor(w / 2), y0 = Math.round(y) - Math.floor(h / 2);
  rows.forEach((row, j) => { for (let i = 0; i < w; i++) { const ch = row[i]; if (ch === '.') continue; rect(ctx, ch === '+' ? mix(c, [255, 255, 255], 0.55) : ch === '-' ? [4, 8, 10] : c, x0 + i, y0 + j, 1, 1, a); } });
}
/** A signal source set by hand (a relic): a small diamond, a ring spreading from it and fading once each ping. */
function signalMark(ctx, x, y, t, relic, a = 1) {
  const T = (relic && relic.pingS) || 17, ph = ((t % T) + T) % T / T, C = [255, 190, 90];
  for (const [dx, dy] of [[0, -2], [-1, -1], [1, -1], [-2, 0], [2, 0], [-1, 1], [1, 1], [0, 2]]) px(ctx, C, Math.round(x) + dx, Math.round(y) + dy, a);
  px(ctx, [255, 240, 200], Math.round(x), Math.round(y), a);
  const k = 3 + ph * 9;
  for (let i = 0; i < 28; i++) { const q = (i / 28) * Math.PI * 2; px(ctx, C, x + Math.cos(q) * k, y + Math.sin(q) * k, (1 - ph) * 0.7 * a); }
}
function roof(ctx, x, y, c = SETTLE_C, a = 1) { icon(ctx, PORT_ICONS.settlement, x, y, c, a); }
/** A station's icon, by its type (the drum's when it hasn't one). */
function portIcon(ctx, x, y, c = PORT_C, a = 1, type = 'drum') { icon(ctx, PORT_ICONS[type] || PORT_ICONS.drum, x, y, c, a); }
function corners(ctx, x, y, s, c) {
  // (the arms longer round something big, so they read as brackets and not as dots)
  const L = Math.max(2, Math.min(7, Math.round(s / 9)));
  for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { rect(ctx, c, x + dx * s - (dx > 0 ? L - 1 : 0), y + dy * s, L, 1); rect(ctx, c, x + dx * s, y + dy * s - (dy > 0 ? L - 1 : 0), 1, L); }
}
/** A binary pair's shared center: a small diamond, its middle lit. */
function centerMark(ctx, x, y, a = 1) {
  for (const [dx, dy] of [[0, -2], [-1, -1], [1, -1], [-2, 0], [2, 0], [-1, 1], [1, 1], [0, 2], [0, 0]]) px(ctx, dx || dy ? AMBER : [255, 240, 200], Math.round(x) + dx, Math.round(y) + dy, a);
}
/** A world's size on the schematic, from its radius: 2 px for the smallest moons up to 9 for the giants. */
export const mapRadius = (Rkm, moon = false) => Math.max(moon ? 1 : 2, Math.min(moon ? 4 : 9, Math.round((moon ? 0.6 : 1.2) + Math.log2(Math.max(1, Rkm / (moon ? 400 : 1000))) * (moon ? 0.9 : 1.4))));

/**
 * The chart's zoom: out to CHART_ZLO, in to CHART_ZHI (zoomed all the way in, zooming on goes into the pick); it opens
 * at CHART_Z0.
 */
export const CHART_ZLO = 0.6, CHART_ZHI = 3, CHART_Z0 = 1;
/**
 * A zoom's next notch (the wheel's, a key's): the powers of k (1, 1.25, 1.5625 ... 0.8, 0.64 ...) up (dir 1) or down
 * (-1) from z, kept between lo and hi, so a notch in and a notch out come back to where they were, even at the ends.
 */
export function zoomNotch(z, dir, lo, hi, k = 1.25) {
  const n = Math.log(Math.max(1e-9, z)) / Math.log(k), m = dir > 0 ? Math.floor(n + 1e-6) + 1 : Math.ceil(n - 1e-6) - 1;
  return Math.max(lo, Math.min(hi, k ** m));
}
/**
 * The pan that keeps one point of a view where it is on the screen while the view's zoom goes from z0 to z1: `pan` the
 * view's offset (what's at u in the view's own units is drawn at u × z − pan), `at` that point on the screen. A zoom
 * in then out about the same point comes back to the same pan.
 */
export const panAbout = (pan, at, z0, z1) => ((pan + at) * z1) / z0 - at;

// the chart's own sizes, in its units (a pixel each at zoom 1)
const STAR_R = 16, COMP_R = 5, COMP_X = -(STAR_R + 24 + COMP_R), PORT_R = 2, EDGE = 44;
/** So many pixels at the smallest zoom, in the chart's units: room for something drawn its size in pixels at every zoom. */
const fitPx = (px) => px / CHART_ZLO;
/** How far past its edge an item's name beside it starts (in pixels): clear of its landfall ring, of its people's dots. */
const sidePad = (it) => (it.populated ? 9 : it.landable ? 5 : 4);
/** Whether an item is a world's binary partner on the row of worlds (a column of its own, its name over it). */
const onRow = (it) => !!(it.mate && it.kind === 'moon' && it.row === 0 && it.side === 0);

/**
 * The chart's names: a world's (its letter in a generated system, its whole name where it has one: Sol's MERCURY,
 * PLUTO) over it; a moon's (its number, or its own name: CHARON) beside it; a port's by the first word of its name
 * (Varga Port: VARGA), or its whole name where another port's starts the same. Returns name(it) and over(it) (whether
 * it's written over the item, centered, rather than beside it).
 */
export function chartNames(scene, items) {
  const firstOf = (it) => String(it.name).split(' ')[0].toUpperCase(), seen = new Map();
  for (const it of items) if (it.port || it.kind === 'station' || it.kind === 'settlement') seen.set(firstOf(it), (seen.get(firstOf(it)) || 0) + 1);
  const sysName = (scene.sys && scene.sys.name) || '';
  const over = (it) => it.kind === 'belt' || (it.kind === 'planet' && !it.grouped) || onRow(it);
  const name = (it) => {
    if (it.kind === 'star' || it.kind === 'companion') return '';
    if (it.kind === 'belt') return String(it.belt.short || 'BELT').toUpperCase();
    if (it.kind === 'signal') return 'SIGNAL';
    if (over(it)) return shortName(sysName, it.name).toUpperCase();
    if (it.grouped) return String(it.name).toUpperCase();
    if (it.kind === 'moon') return shortName((it.host || {}).name || '', it.name).toUpperCase();
    return seen.get(firstOf(it)) > 1 ? String(it.name).toUpperCase().slice(0, 18) : firstOf(it);
  };
  return { name, over };
}

/**
 * The chart laid out once for every zoom, in its own units (a pixel each at zoom 1): drawn, each place is times the
 * zoom less the pan, so a zoom scales it all alike, across as down, about the point it's zoomed on, and comes back
 * zoomed out. The names stay their size in pixels, so each column is as wide as the names down it (and the names over
 * it and the next) need at the smallest zoom, CHART_ZLO: at every zoom they fit, and none runs into another. Sets on
 * each item bx, by (its place) and br (its size: a port's in pixels, its icon's); on each column x and w. Returns the
 * chart's box { left, right, top, bottom } (reaching EDGE past what's on it, so a zoom about anything on it never needs
 * the pan held in) and what's on it, fill (the same box without that margin).
 */
export function chartLayout(tree, MW, names) {
  const nCols = tree.cols.length - 1, lw = (it) => textWidth(names.name(it));
  const stepB = Math.max(17, Math.min(34, Math.floor((MW - 70) / Math.max(1, nCols))));
  const worldR = (b) => mapRadius(b.R), moonR = (b) => mapRadius(b.R, true);
  // sizes: the star, a companion, a belt's rubble, a world (the giants biggest), its partner beside it in proportion,
  // what hangs off a stem (by the moons' scale), a port (its icon, in pixels)
  for (const it of tree.items) {
    it.br = it.kind === 'star' ? STAR_R : it.kind === 'companion' ? COMP_R : it.kind === 'belt' ? 4 : !it.b ? PORT_R
      : onRow(it) ? Math.max(moonR(it.b), (worldR(it.mate.b) * it.b.R) / it.mate.b.R) : it.kind === 'planet' && !it.grouped ? worldR(it.b) : moonR(it.b);
  }
  // a moon's branch turns south just past the moon's name (its stub running through it); its stations a tick further
  // on; a small body's binary partner sits past its name
  const branchX = (m) => Math.max(10, m.br + fitPx(sidePad(m) + lw(m) + 3));
  const offOf = (k) => (k.side === 3 ? k.mate.br + fitPx(sidePad(k.mate) + lw(k.mate) + 6) + k.br : k.side === 2 ? branchX(k.host) + 8 : k.side ? branchX(k.host) + 4 : 0);
  // (what a kid's name needs to its right: its place, its size, the name and a gap short of the next column's things)
  const sideNeed = (k) => offOf(k) + (k.b ? k.br + fitPx(sidePad(k) + lw(k) + 10) : fitPx(PORT_R + 4 + lw(k) + 10));
  const headW = (c) => (c ? lw(c.item) : 0);
  const x0 = STAR_R + 30, xs = [0, x0];
  for (let ci = 1; ci < tree.cols.length; ci++) {
    const c = tree.cols[ci], next = tree.cols[ci + 1];
    let need = next ? Math.max(stepB, fitPx((headW(c) + headW(next)) / 2 + 6)) : Math.max(30, fitPx(headW(c) / 2 + 4));
    for (const k of c.kids) need = Math.max(need, sideNeed(k));
    c.w = need;
    xs.push(xs[ci] + need);
  }
  tree.cols.forEach((c, ci) => { c.x = xs[ci]; });
  let bottom = STAR_R;
  for (const c of tree.cols) {
    if (c.kind === 'star') {
      c.item.bx = 0; c.item.by = 0;
      for (const k of c.kids) { if (k.col < 0) { k.bx = COMP_X; k.by = 0; } else { k.bx = 14; k.by = STAR_R + 30; } bottom = Math.max(bottom, k.by + k.br); }
      continue;
    }
    const x = c.x;
    c.item.bx = x; c.item.by = 0;
    let y = (c.kind === 'belt' ? 8 : c.item.br) + 8, lastRow = 0;
    const paired = new Set(c.kids.filter((k) => k.side === 3).map((k) => k.row)); // (a row with a pair on it: room over it for their bracket)
    for (const k of c.kids) {
      if (k.row !== lastRow) { y += lastRow === 0 ? 4 : 13; if (paired.has(k.row)) y += 6; lastRow = k.row; }
      k.off = offOf(k);
      k.bx = x + k.off; k.by = y;
      bottom = Math.max(bottom, y + (k.b ? k.br : 4));
    }
  }
  const comp = tree.cols[0].kids.find((k) => k.col < 0), last = tree.cols[tree.cols.length - 1];
  const fill = { left: (comp ? COMP_X - COMP_R : -STAR_R) - 6, right: nCols ? last.x + last.w : STAR_R + 30, top: -STAR_R - 14, bottom: bottom + 6 };
  return { left: fill.left - EDGE, right: fill.right + EDGE, top: fill.top - EDGE, bottom: fill.bottom + EDGE, fill };
}

/**
 * The schematic. map: { scene, texSeed, t, marks: [{ p }] (mission goals, world), ship: { p } | null, bookmarked (ids),
 * describe(item) -> lines, other (another system's: nothing of yours there), counts }; ui: { sel, scroll, panY, czoom,
 * follow }; target: an id. size: the UI layer's { w, h } (else 320 × 180). Returns the items, each left with its place on
 * screen (at) and its size there (r); leaves the names it wrote on ui.labels ([{ id, text, x, y, w, h }]).
 */
export function drawSystemMap(ctx, map, ui, target, size = null) {
  const W = size ? size.w : 320, H = size ? size.h : 180, SX = W - 320, MW = W - 108;
  const { scene } = map, t = map.t || 0;
  rect(ctx, [2, 4, 8], 0, 0, W, H, 0.95);
  const tree = map.tree || systemTree(scene, map.known || null), items = tree.items;
  ui.sel = Math.max(0, Math.min(items.length - 1, ui.sel ?? 0));
  const sel = items[ui.sel];
  // the chart laid out in its own units, the same at every zoom (chartLayout); drawn at its place times the zoom (ui.czoom),
  // moved as the pilot has moved it (dragged, the stick, zoomed about a point), or so the pick stays in view (ui.follow,
  // as the keys step); centered at first
  const z = Math.max(CHART_ZLO, Math.min(CHART_ZHI, ui.czoom || CHART_Z0)), viewTop = 22, viewBot = H - 34;
  ui.czoom = z; // (what a zoom goes from)
  const names = chartNames(scene, items), box0 = chartLayout(tree, MW, names);
  const rOf = (it) => (it.kind === 'star' ? Math.max(2, Math.round(STAR_R * z)) : !it.b && it.kind !== 'companion' && it.kind !== 'belt' ? PORT_R : Math.max(it.kind === 'planet' && !it.grouped ? 2 : 1, Math.round(it.br * z)));
  const left = box0.left * z, right = box0.right * z, top = box0.top * z, bottom = box0.bottom * z;
  let px0 = ui.scroll, py0 = ui.panY;
  if (px0 == null || py0 == null) {
    // first look: the whole chart centered in the view (too wide for it, from the star's side)
    const F = box0.fill, l0 = F.left * z, r0 = F.right * z, t0 = F.top * z, b0 = F.bottom * z, vw = MW - 8, vh = viewBot - viewTop;
    px0 = r0 - l0 <= vw ? (l0 + r0) / 2 - MW / 2 : l0 - 6;
    py0 = b0 - t0 <= vh ? (t0 + b0) / 2 - (viewTop + viewBot) / 2 : t0 - viewTop;
  } else if (ui.follow !== false && sel && sel.bx != null) {
    const sx = sel.bx * z, sy = sel.by * z, sr = rOf(sel) + 6;
    if (sx + sr - px0 > MW - 8) px0 = sx + sr - (MW - 8);
    if (sx - sr - px0 < 4) px0 = sx - sr - 4;
    if (sy + sr - py0 > viewBot) py0 = sy + sr - viewBot;
    if (sy - sr - py0 < viewTop) py0 = sy - sr - viewTop;
  }
  // (held only where the chart would all but leave the view: its box reaches far enough past what's on it that a zoom
  // about anything on it never comes to this, so what's under the pointer stays there)
  const keep = 24;
  px0 = Math.max(left - MW + keep, Math.min(right - keep, px0));
  py0 = Math.max(top - viewBot + keep, Math.min(bottom - viewTop - keep, py0));
  ui.scroll = px0; ui.panY = py0;
  for (const it of items) { it.at = [Math.round(it.bx * z - px0), Math.round(it.by * z - py0)]; it.r = rOf(it); }
  for (const c of tree.cols) if (c.kind === 'belt') c.at = c.item.at;
  const ox = -px0, spineY = Math.round(-py0), X = (bx) => Math.round(bx * z - px0);
  ctx.save(); ctx.beginPath(); ctx.rect(0, 14, MW, H - 32); ctx.clip();
  // a faint grid behind it all, moving and scaling with the chart
  {
    const g = 20 * z, gx = ((ox % g) + g) % g, gy = ((-py0 % g) + g) % g;
    for (let x = gx; x < MW; x += g) rect(ctx, [40, 70, 80], Math.round(x), 14, 1, H - 32, 0.12);
    for (let y = gy; y < H; y += g) rect(ctx, [40, 70, 80], 0, Math.round(y), MW, 1, 0.12);
  }
  // the star, whole, and its glow; a companion beside it (a binary pair) or below it
  const starC = hex(scene.star.b.color || '#ffffff'), [sx0, sy0] = tree.cols[0].item.at, starR = tree.cols[0].item.r;
  for (let rr = Math.round(starR * 1.8); rr > starR; rr -= 2) { ctx.globalAlpha = 0.05; ctx.fillStyle = `rgb(${starC.map(Math.round).join(',')})`; ctx.beginPath(); ctx.arc(sx0, sy0, rr, 0, Math.PI * 2); ctx.fill(); }
  ctx.globalAlpha = 1;
  const scls = scene.star.b.cls;
  if (scls === 'BH') {
    // a black hole: the shadow, a ring of bent light round it
    ctx.fillStyle = 'rgb(0,0,0)'; ctx.beginPath(); ctx.arc(sx0, sy0, starR * 0.8, 0, Math.PI * 2); ctx.fill();
    for (let k = 0; k < 64; k++) { const a = (k / 64) * Math.PI * 2; px(ctx, [255, 200, 150], sx0 + Math.cos(a) * starR * 0.86, sy0 + Math.sin(a) * starR * 0.86, 0.6 + 0.4 * Math.sin(a * 3 + t)); }
  } else if (scls === 'N') {
    // a neutron star: a hard point, its two jets sweeping round
    const a = t * 0.7, jx = Math.sin(a) * starR * 0.5, jy = starR * 1.6;
    line(ctx, [150, 190, 255], sx0 - jx, sy0 - jy, sx0 + jx, sy0 + jy, 0.8);
    ctx.fillStyle = 'rgb(220,235,255)'; ctx.beginPath(); ctx.arc(sx0, sy0, Math.max(2, starR * 0.25), 0, Math.PI * 2); ctx.fill();
  } else {
    // pixelated, as the worlds are, its own surface showing
    const R0 = Math.max(2, Math.round(starR));
    ctx.drawImage(paintStar(scene.star, R0, t), Math.round(sx0 - R0), Math.round(sy0 - R0));
  }
  for (const k of tree.cols[0].kids) {
    const [cxp, cyp] = k.at;
    if (k.col >= 0) for (let y = sy0 + starR + 2; y < cyp - k.r - 2; y += 3) px(ctx, DIM, cxp, y, 0.6);
    ctx.fillStyle = `rgb(${(COMP_C[k.comp.cls] || [255, 190, 150]).join(',')})`; ctx.beginPath(); ctx.arc(cxp, cyp, k.r, 0, Math.PI * 2); ctx.fill();
  }
  // the line out through the worlds, and each world's stem down through what hangs off it
  const lastX = tree.cols.length > 1 ? tree.cols[tree.cols.length - 1].item.at[0] : sx0 + starR;
  rect(ctx, LINE_C, Math.round(sx0 + starR), spineY, Math.max(0, Math.round(lastX - sx0 - starR)), 1, 0.9);
  for (const c of tree.cols) {
    if (c.kind === 'belt') {
      // a belt: a scatter of rubble across the line
      const [x, y] = c.at;
      for (let k = 0; k < 14 + Math.round(10 * Math.min(z, 2.4)); k++) px(ctx, [150, 140, 120], x + (hash(k, 1, 7) - 0.5) * 5 * z, y + (hash(k, 2, 7) - 0.5) * 16 * z, 0.8);
      if (!c.kids.length) continue; // (else its stem down through the small bodies in it, as a world's)
    }
    if (c.kind === 'star' || !c.kids.length) continue;
    const [x] = c.item.at, onStem = c.kids.filter((k) => !k.side), yEnd = (onStem.length ? onStem[onStem.length - 1] : c.kids[c.kids.length - 1]).at[1];
    rect(ctx, LINE_C, x, spineY + c.item.r + 2, 1, yEnd - spineY - c.item.r - 2, 0.9);
    for (const k of c.kids) {
      if (k.side !== 1) continue;
      // a moon's one station: the stub out to it, broken where the moon's name sits on it
      const m = k.host, l1 = x + (m.r || 2) + sidePad(m) + textWidth(names.name(m)) + 2;
      rect(ctx, LINE_C, x + (m.r || 2) + 2, k.at[1], 1, 1, 0.9);
      rect(ctx, LINE_C, l1, k.at[1], Math.max(1, k.at[0] - (k.r || 2) - 2 - l1), 1, 0.9);
    }
    for (const m of c.kids) {
      const br = c.kids.filter((k) => k.side === 2 && k.host === m);
      if (!br.length) continue;
      // out to the right of the moon, then south past each of its stations, a tick off to each
      const bx = X(c.x + br[0].off - 8), my = m.at[1], yLast = br[br.length - 1].at[1], l0 = x + (m.r || 2) + sidePad(m), l1 = l0 + textWidth(names.name(m)) + 2;
      rect(ctx, LINE_C, x + (m.r || 2) + 2, my, 1, 1, 0.9); // (the stub, broken where the moon's name sits on it)
      rect(ctx, LINE_C, l1, my, Math.max(1, bx - l1), 1, 0.9);
      rect(ctx, LINE_C, bx, my, 1, yLast - my + 1, 0.9);
      for (const k of br) rect(ctx, LINE_C, bx + 1, k.at[1], Math.max(1, k.at[0] - bx - 4), 1, 0.9);
    }
  }
  // binary pairs: side by side, joined by a bracket over them, a mark on it over their shared center (dropping to the
  // line between them), their names over it
  const lifted = new Map(); // (a pair on the row of worlds: how high its names go, over the bracket)
  for (const a of items) {
    const b = a.mate;
    if (!b || !a.at || !b.at || a.pair.a !== a.id) continue;
    const reach = (it) => it.r + (it.populated ? 10 : it.landable ? 4 : 2);
    const barY = Math.round(Math.min(a.at[1] - reach(a), b.at[1] - reach(b)) - 4);
    const [ax, ay] = a.at, [bx, by] = b.at, dir = Math.sign(bx - ax) || 1;
    // the shared center, between the two: as far across the gap between their edges as it really is (Pluto's and
    // Charon's lies just outside Pluto), never on either one
    const e0 = ax + dir * (a.r + 1), e1 = bx - dir * (b.r + 1), gap = Math.max(0, a.pair.sepKm - a.pair.aRKm - a.pair.bRKm);
    const u = gap > 0 ? clamp01((a.pair.dKm - a.pair.aRKm) / gap) : 0.5;
    let cxp = Math.round(e0 + (e1 - e0) * u);
    if (Math.abs(e1 - e0) >= 4) cxp = dir > 0 ? Math.max(e0 + 2, Math.min(e1 - 2, cxp)) : Math.min(e0 - 2, Math.max(e1 + 2, cxp));
    const BR = [130, 175, 165], on = sel === a || sel === b;
    rect(ctx, BR, Math.min(ax, bx), barY, Math.abs(bx - ax) + 1, 1, on ? 1 : 0.75);
    for (const [x, y, it] of [[ax, ay, a], [bx, by, b]]) rect(ctx, BR, x, barY, 1, Math.max(1, Math.round(y - reach(it)) - barY), on ? 1 : 0.75);
    for (let y = barY + 3; y < Math.max(ay, by) - 1; y += 2) px(ctx, BR, cxp, y, 0.55);
    centerMark(ctx, cxp, barY);
    if (onRow(a) || onRow(b)) { lifted.set(a, barY - 9); lifted.set(b, barY - 9); }
  }
  // the worlds and moons, painted; their marks
  const light = [-1, 0, 0.35], cam = { r: [1, 0, 0], u: [0, 0, 1], f: [0, 1, 0] };
  const el = 0.38, camTilt = { r: [1, 0, 0], u: [0, Math.sin(el), Math.cos(el)], f: [0, Math.cos(el), -Math.sin(el)] };
  for (const it of items) {
    if (!it.at || it.kind === 'star' || it.kind === 'belt' || it.kind === 'companion') continue;
    const [x, y] = it.at;
    if (x < -12 - it.r || x > MW + 12 + it.r) continue;
    if (it.b) {
      const r = it.r;
      // a world's light comes from the star at the left; shown edge on to its orbit (one with rings from a little above
      // it, so its rings show as the flight draws them: the far half, the world, the near half)
      const ringed = !!it.b.rings, view = ringed ? camTilt : cam, one = (v) => v;
      const sheet = (front) => { if (!ringed) return; const R = paintRings(it.b, map.texSeed, r, view, light, one, one, front, `${map.texSeed}:map`); ctx.drawImage(R.canvas, Math.round(x - R.ext), Math.round(y - R.ext)); };
      sheet(false);
      const cv = paintBall(it.b, map.texSeed, r, view, light, 0.3, `${map.texSeed}:${r}:map${ringed ? ':t' : ''}`);
      ctx.drawImage(cv, Math.round(x - r), Math.round(y - r));
      sheet(true);
      if (it.landable) landRing(ctx, x, y, r, it.kind === 'moon' && !onRow(it) ? 0.65 : 0.9, it.kind === 'moon' && !onRow(it));
      if (it.populated) peopleRing(ctx, x, y, r + (it.landable ? 2 : 0), FACTION_C[it.faction] || [200, 200, 200], t + it.col);
    } else if (it.kind === 'station') portIcon(ctx, x, y, PORT_C, 1, it.st ? it.st.type : scene.station && scene.station.type);
    else if (it.kind === 'settlement') roof(ctx, x, y);
    else if (it.kind === 'signal') signalMark(ctx, x, y, t, it.relic);
  }
  // names: each world's over it (Sol's whole names, a generated world's letter); each moon's and port's beside it. The
  // layout leaves room for each at every zoom; written the pick's first, then the worlds', the moons', the ports', none
  // over another (one that would be is cut short, or left out)
  const placed = [], hit = (b) => placed.some((q) => b.x < q.x + q.w + 1 && q.x < b.x + b.w + 1 && b.y < q.y + q.h + 1 && q.y < b.y + b.h + 1);
  const put = (it, l, x, y, c, centered = false) => {
    for (let s = l; s.length; s = s.length > 2 ? `${s.slice(0, s.length - 2)}.` : '') {
      const w = textWidth(s) + 1, bx = Math.round(centered ? x - (w - 1) / 2 : x), b = { id: it ? it.id : null, text: s, x: bx, y: Math.round(y), w, h: 5 };
      if (hit(b)) { if (centered || s.length <= 2) return; continue; }
      placed.push(b); text(ctx, s, bx, b.y, c); return;
    }
  };
  const order = [...items].filter((it) => it.at).sort((p, q) => rank(p) - rank(q));
  function rank(it) { return it === sel ? 0 : it.kind === 'star' || it.kind === 'companion' ? 1 : names.over(it) ? 2 : it.b ? 3 : 4; }
  for (const it of order) {
    const [x, y] = it.at, on = it === sel;
    if (x < -60 || x > MW + 60) continue;
    if (it.kind === 'star') { const l = scene.star.b.cls || ''; if (l) put(it, l, x, y + it.r + 3, DIM, true); continue; }
    if (it.kind === 'companion') { if (it.col < 0) put(it, `${it.comp.cls}`, x, y + it.r + 3, DIM, true); else put(it, `${it.comp.cls}`, x + it.r + 3, y - 2, DIM); continue; }
    const l = names.name(it);
    if (it.kind === 'belt') { put(it, l, x, y - Math.round(12 * z) - 6, on ? WHITE : [140, 130, 110], true); continue; }
    if (names.over(it)) { put(it, l, x, lifted.has(it) ? lifted.get(it) : y - it.r - (it.populated || it.landable ? 15 : 9), on ? WHITE : [130, 165, 150], true); continue; }
    put(it, l, x + (it.r || 2) + sidePad(it), y - 2, on ? WHITE : it.kind === 'moon' ? [110, 140, 130] : it.kind === 'station' ? [160, 175, 170] : [180, 150, 100]);
  }
  ui.labels = placed;
  // bookmarked: a ribbon over it; mission goals: a diamond by what they're nearest; you: an arrow by yours
  const nearestTo = (p) => {
    let best = null, bd = Infinity;
    for (const it of items) {
      if (it.kind === 'settlement') continue;
      const c = it.kind === 'station' ? (it.st || scene.station).c : it.b ? it.b.c : null;
      if (!c) continue;
      const d = v3.len(v3.sub(p, c)) - (it.b ? it.b.R : 0);
      if (d < bd) { bd = d; best = it; }
    }
    return best;
  };
  if (map.bookmarked) for (const it of items) if (it.at && map.bookmarked.has(it.id)) ribbon(ctx, it.at[0] - 1, it.at[1] - (it.r || 2) - 10, BOOKMARK_C);
  wpGlyph(ctx, items, map); // (surface waypoints: a diamond by the world they're on)
  for (const mk of map.marks || []) {
    const it = nearestTo(mk.p);
    if (!it || !it.at) continue;
    const x = it.at[0] - (it.r || 2) - 5, y = it.at[1];
    for (const [dx, dy] of [[0, -2], [-1, -1], [1, -1], [-2, 0], [2, 0], [-1, 1], [1, 1], [0, 2]]) px(ctx, [240, 170, 110], x + dx, y + dy);
  }
  if (map.ship && map.ship.p) {
    const it = nearestTo(map.ship.p);
    if (it && it.at) { const x = it.at[0] - (it.r || 2) - 4, y = it.at[1] + (it.r || 2) + 3; line(ctx, GREEN, x - 3, y + 3, x, y); line(ctx, GREEN, x - 3, y, x, y); line(ctx, GREEN, x, y + 3, x, y); }
  }
  // the target, the pick
  const tgt = items.find((it) => it.id === target);
  if (tgt && tgt.at) { const [x, y] = tgt.at, s = (tgt.r || 2) + 4; for (const [dx, dy] of [[-s, 0], [s, 0], [0, -s], [0, s]]) px(ctx, AMBER, x + dx, y + dy); }
  if (sel && sel.at && !ui.cursorOn) corners(ctx, Math.round(sel.at[0]), Math.round(sel.at[1]), (sel.r || 2) + 4, WHITE); // (with the cursor, its brackets are the selector)
  ctx.restore();
  // the header, the key to the marks, the hints
  text(ctx, `SYSTEM MAP · ${scene.sys.name.toUpperCase()}`, 4, 3, GREEN);
  if (map.viewLine) text(ctx, map.viewLine, MW - 4 - textWidth(map.viewLine), 3, DIM);
  const nw = tree.cols.filter((c) => c.kind === 'world').length, nm = items.filter((it) => it.kind === 'moon').length, np = items.filter((it) => it.port).length + scene.bases.length; // (the stations, and the settlements on the ground)
  text(ctx, `${nw} WORLD${nw === 1 ? '' : 'S'} · ${nm} MOON${nm === 1 ? '' : 'S'} · ${np} PORT${np === 1 ? '' : 'S'}${map.other ? ' · AS CHARTED' : ''}`, 4, 10, DIM);
  let lx = 4;
  const ly = H - 23;
  const key = (draw, label) => { draw(lx + 4, ly + 2); text(ctx, label, lx + 11, ly, DIM); lx += textWidth(label) + 18; };
  key((x, y) => { for (let k = 0; k < 16; k++) { const q = (k / 16) * Math.PI * 2; if (Math.abs(q - Math.PI / 2) > 0.4) px(ctx, LAND_C, x + Math.cos(q) * 3, y + Math.sin(q) * 3); } px(ctx, LAND_C, x, y + 4); }, 'LANDFALL');
  key((x, y) => { for (let k = 0; k < 6; k++) { const q = t * 0.9 + (k * Math.PI) / 3; rect(ctx, [200, 200, 200], Math.round(x + Math.cos(q) * 3.5), Math.round(y + Math.sin(q) * 3.5), 1, 1); } }, 'PEOPLE');
  key((x, y) => portIcon(ctx, x, y, PORT_C, 1, scene.station && scene.station.type), 'STATION');
  // the pick, in the panel
  box(ctx, 214 + SX, 14, 102, H - 30);
  if (sel) {
    let yy = 18;
    // (one of a binary pair: what it's paired with, and where their shared center is, after what it is)
    const lines = map.describe(sel), pl = pairLines(sel.pair, sel.id);
    if (pl.length) lines.splice(Math.min(2, lines.length), 0, ...pl);
    lines.forEach((l, i) => { for (const s of wrap(l, 24)) { if (yy > H - 26) return; text(ctx, s.toUpperCase(), 218 + SX, yy, i === 0 ? AMBER : i === 1 ? WHITE : DIM); yy += 7; } if (i === 1) yy += 2; });
    if (sel.b && sel.kind !== 'star' && sel.kind !== 'companion' && yy < H - 30) text(ctx, map.zoomKey ? `${map.zoomKey}: ZOOM IN` : 'SPACE: ZOOM IN', 218 + SX, H - 24, LAND_C);
  }
  text(ctx, sep(map.hint || 'ARROWS PICK  SPACE ZOOM IN  ENTER TARGET  B BOOKMARK  2 CLOSE'), 4, H - 9, DIM);
  return items;
}

// ───────── a world in focus, what's round it, and the ports' own views ─────────
/**
 * How the world view frames a pick round the world: its middle glides onto the pick and the zoom comes in FRAME_ZOOM
 * times, FRAME_RATE a second (1 - e^(-rate × t) of the way). The ball is no bigger than RPX_CAP px across its middle with
 * the world centered, RPX_FRAMED framed on a pick (where it may run off the view), either times the zoom past 1 (so
 * zooming in always comes closer), and never past RPX_MAX.
 */
export const FRAME_ZOOM = 1.5, FRAME_RATE = 4;
const RPX_CAP = 70, RPX_FRAMED = 150, RPX_MAX = 360;
/** How far a world's view or a port's zooms: out to ZOOM_LO, in to ZOOM_HI (all the way in: zooming on goes into the pick). */
export const ZOOM_LO = 0.6, ZOOM_HI = 3;

/**
 * The world view's frame, a step on (dt, s): its middle eased toward `aim` (where `id`, the thing it's framed on, is
 * shown: the world's radii from its middle, a 3-vector; null for the world's own middle) and its zoom toward FRAME_ZOOM
 * (or 1). What's eased is the middle's offset from the aim, so once there the view follows the aim exactly as it moves,
 * and a new aim is glided to from wherever the middle is. F: the focus (F.mid, F.off, F.fOn and F.fz are kept on it).
 * Returns F.
 */
export function frameStep(F, id, aim, dt) {
  const to = aim || [0, 0, 0], on = aim ? id : null, k = 1 - Math.exp(-Math.max(0, dt) * FRAME_RATE);
  if (!F.mid) F.mid = [0, 0, 0];
  if (F.fOn !== on || !F.off) { F.off = v3.sub(F.mid, to); F.fOn = on; }
  F.off = v3.mul(F.off, 1 - k);
  F.mid = v3.add(to, F.off);
  const z = F.fz || 1;
  F.fz = z + ((aim ? FRAME_ZOOM : 1) - z) * k;
  return F;
}

/**
 * What the maps' cursor at (x, y) is over: of `list` (things with at and r), the one it's nearest in proportion to its
 * size, within its size and 6 px (and never less than minR px: the selector locked at the middle snaps from a little
 * farther, as the galaxy map's sight does); or null. In a world's view (round true) the world itself is never pointed
 * at, only what's round it; nor is anything round the far side.
 */
export function cursorPick(list, x, y, round = false, minR = 0) {
  let best = null, bs = Infinity;
  for (const it of list) {
    if (!it.at || it.hidden || (round && it.kind === 'world')) continue;
    const d = Math.hypot(it.at[0] - x, it.at[1] - y), r = Math.max(minR, (it.r || it.rp || 2) + 6), sc = d / r;
    if (d < r && sc < bs) { bs = sc; best = it; }
  }
  return best;
}

/**
 * A port by the id the map and the flight know it by: { kind ('station' | 'aerostat' | 'settlement'), id, name, body
 * (its world), st | sp | base, pads (how many), type (a station's kind, an aerostat's) }, or null.
 */
export function portIn(scene, id) {
  if (id == null) return null;
  const st = stationById(scene, id);
  if (st) return { kind: 'station', id: stationKey(scene, st), name: st.name, body: scene.byId[st.host], st, pads: PADS.length, type: st.type || 'drum' };
  const sp = String(id).startsWith('spire:') ? aerostatsOf(scene).find((a) => `spire:${a.id}` === id) : null;
  if (sp) return { kind: 'aerostat', id, name: sp.name, body: sp.body, sp, pads: AERO_KINDS[sp.kind].pads().length, type: sp.kind };
  const base = scene.bases.find((x) => x.id === id);
  if (base) return { kind: 'settlement', id, name: base.name, body: scene.byId[base.bodyId], base, pads: (base.pads || []).length };
  return null;
}

/**
 * A world's own view on the map, its focus: { id, yaw, pitch, zoom, idle, pick, back }, turned a little, with `pick`
 * picked if given (else the world itself). One level up (back) from a moon's is its planet's, the moon picked there;
 * from a planet's, the whole system (null). Null if there's no such world.
 */
export function worldFocus(scene, id, pick = null) {
  const b = scene.byId[id];
  if (!b || b.kind === 'star') return null;
  const up = b.b && b.b.parent && b.b.parent !== 'star' ? scene.byId[b.b.parent] : null;
  const F = { id, yaw: 0.35, pitch: 0.32, zoom: 1, idle: 0, back: up && up.kind !== 'star' ? worldFocus(scene, up.id, id) : null };
  if (pick != null) F.pick = pick;
  return F;
}

/**
 * Into a thing round the world in view F (a world's focus): a moon of it becomes the world in focus, turned as F is; a
 * port of it (a station, an aerostat, a settlement) opens its own view ({ kind: 'port', id, port (its kind), host }).
 * Back from either is F, the thing picked there. Returns the new focus, or null if there's nothing to go into.
 */
export function focusInto(scene, F, id) {
  if (!F || F.kind === 'port' || id == null || id === F.id) return null;
  const b = scene.byId[id];
  if (b) {
    if (b.kind === 'star' || !b.b || b.b.parent !== F.id) return null;
    F.pick = id;
    return { ...worldFocus(scene, id), yaw: F.yaw, pitch: F.pitch, back: F };
  }
  const P = portIn(scene, id);
  if (!P || !P.body || P.body.id !== F.id) return null;
  F.pick = P.id;
  // (first seen from its lit side: a station from out between its world and the star's way, so its world is behind it
  // where the star's on that side too; on its world's night side, from the star's way with the world off to one side;
  // a port on or over a world with the star at the camera's back, a little to one side)
  const fr = portFrame(scene, P, scene.t || 0), L = v3.norm(v3.mul(fr.c, -1)), V = fr.view;
  const toward = P.kind !== 'station' ? L : v3.dot(V[0], L) < 0 ? v3.add(L, v3.mul(V[0], 0.3)) : v3.add(V[0], v3.mul(L, 0.9)), yaw = Math.atan2(v3.dot(toward, V[1]), v3.dot(toward, V[0])) + (P.kind === 'station' ? 0.25 : 0.5);
  return { kind: 'port', id: P.id, port: P.kind, host: P.body.id, pick: P.id, yaw, pitch: P.kind === 'settlement' ? 0.5 : 0.28, zoom: 1, idle: 0, back: F };
}
/** One level back from a view: a moon's to its planet's, a port's to its world's, a world's to the whole system (null). */
export const focusBack = (F) => (F && F.back) || null;

/**
 * A world in focus: its ball turned as ui.focus has it ({ id, yaw, pitch, zoom, pick }), lit from its star; its axis
 * through the poles, the equator as a ring; round it the orbits of its station and its moons with each where it is now,
 * and the arc of its own orbit; its settlements on the ground where they stand. Whatever passes behind the world is
 * drawn before it and whatever passes in front after it, and the names over all. A selector floats over the pick (the
 * world itself, a settlement, the station, a moon), and the panel says what that is. A pick round the world is framed:
 * the view's middle glides from the world's onto it and comes a step closer (frameStep), and follows it as the world
 * turns and it goes round, so it stays put on the screen; the world picked again (not merely fallen back to, ui.focus.
 * loose), or the pick round the far side, and the view eases back to the world centered. map as for drawSystemMap, plus
 * charted (resolved, mapped by id). Returns the things that can be picked, in the order they're stepped through, the
 * world first: [{ id, kind ('world' | 'settlement' | 'aerostat' | 'station' | 'moon'), name, at, r, hidden, dir (world,
 * from the world's middle), item (as the map's items are, for the panels) }]. With ui.focus.seek set and the pick round
 * the far side, ui.focus.seekTo is left with the yaw and pitch that would bring it round.
 */
/** A giant's storm's color on its map: an electric violet, the lightning's, apart from the ports' and the waypoints'. */
export const STORM_C = [205, 170, 255];
/**
 * A storm's mark (storm-finder.js): a broken ring round it as wide as its clouds are on the ball (rr px, at least 4), so the storm itself shows inside,
 * flickering white now and then (as often as it flashes), on a dark backing.
 */
function stormIcon(ctx, x, y, rr, t, sm) {
  const n = Math.max(12, Math.round(rr * 6)), flick = hash(Math.floor(t * 8), 7, (sm.lat * 1000) | 0) < Math.min(0.5, (sm.perMin / 60 / 8) * 4);
  const pts = [];
  for (let i = 0; i < n; i++) { if (i % 4 === 3) continue; const a = (i / n) * Math.PI * 2; pts.push([Math.round(x + Math.cos(a) * rr), Math.round(y + Math.sin(a) * rr)]); }
  for (const [px, py] of pts) rectOf(ctx, [0, 0, 0], px - 1, py - 1, 3, 3, 0.3);
  for (const [px, py] of pts) rectOf(ctx, flick ? [255, 255, 255] : STORM_C, px, py, 1, 1, 0.95);
}
/** Your own marker's color on the maps: a pale cyan, apart from the ports' and the settlements'. */
const YOU_C = [190, 255, 235];
/** A surface waypoint's color on the globe, and the one in use (src/flight/waypoint.js). */
const WP_C = [150, 200, 255], WP_ACT = [255, 214, 90];
/** A small waypoint diamond by a world's icon on the chart and the orrery: the worlds in map.wpBodies (id -> true if its mark is the one in use) carry one. */
function wpGlyph(ctx, items, map) {
  if (!map.wpBodies) return;
  for (const it of items) {
    if (!it.at || !map.wpBodies.has(it.id)) continue;
    const col = map.wpBodies.get(it.id) ? WP_ACT : WP_C, x = Math.round(it.at[0] + (it.r || 2) + 3), y = Math.round(it.at[1] - (it.r || 2) - 3);
    for (const [dx, dy] of [[0, -2], [-1, -1], [1, -1], [-1, 1], [1, 1], [0, 2], [-2, 0], [2, 0]]) rectOf(ctx, [0, 0, 0], x + dx, y + dy, 1, 1, 0.4);
    for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) rectOf(ctx, col, x + dx, y + dy, 1, 1, 1);
  }
}
/** How near a world your marker's coordinates are shown on its map: in its radii. */
const COORD_NEAR = 3;
export function drawWorldFocus(ctx, map, ui, target, size = null) {
  const W = size ? size.w : 320, H = size ? size.h : 180, SX = W - 320, MW = W - 108;
  const { scene } = map, F = ui.focus, b = scene.byId[F.id], t = map.t || 0;
  rect(ctx, [2, 4, 8], 0, 0, W, H, 0.96);
  if (!b) return [];
  const cx = Math.round(MW / 2), cy = Math.round((H - 14) / 2) + 8;
  // the camera, turned round the world over the plane of the system
  const cp = Math.cos(F.pitch), o = [cp * Math.sin(F.yaw), -cp * Math.cos(F.yaw), Math.sin(F.pitch)];
  const f = v3.mul(o, -1), r = v3.norm(v3.cross(f, [0, 0, 1])), u = v3.cross(r, f), cam = { r, u, f };
  // what's round it, out to its farthest moon: sizes squeezed (a log of the distance) so the ball and its moons both fit
  const moons = scene.bodies.filter((m) => m.b && m.b.parent === b.id);
  const sts = stationsOf(scene).filter((x) => x.host === b.id);
  const bases = scene.bases.filter((x) => x.bodyId === b.id);
  const far = Math.max(1.6, ...moons.map((m) => v3.len(v3.sub(m.c, b.c)) / b.R), ...sts.map((st) => v3.len(st.off) / b.R));
  // (true to scale out to the rings' edge, where it has rings, so they're as wide as they are; beyond, a log of it)
  const RG = b.rings ? ringGeom(b.b || b, map.texSeed) : null, K0 = RG ? RG.outer + 0.05 : 1;
  const squeeze = (k) => (k <= K0 ? Math.max(1, k) : K0 + 0.55 * Math.log(k / K0));
  const unsq = (v) => (v <= K0 ? v : K0 * Math.exp((v - K0) / 0.55));
  const fit = Math.min(MW / 2 - 8, (H - 40) / 2) / squeeze(far * 1.05);
  // where each thing round it is (km from the world's middle; k: its distance as shown, in radii, else squeezed from
  // it), in the order they're stepped through: its settlements, an aerostat in its air, its stations, its moons
  const ax = b.axis || [0, 0, 1], spinOf = (v) => rotate(v, ax, b.spin || 0);
  const spots = [
    ...bases.map((base) => ({ id: base.id, kind: 'settlement', name: base.name, p: v3.mul(spinOf(base.nb), b.R), k: 1, base })),
    ...aerostatsOf(scene).filter((sp) => sp.body === b).map((sp) => ({ id: `spire:${sp.id}`, kind: 'aerostat', name: sp.name, p: v3.mul(spinOf(v3.norm(sp.P)), b.R + sp.altKm), k: 1, sp })),
    ...sts.map((st) => ({ id: stationKey(scene, st), kind: 'station', name: st.name, p: st.off, k: null, st })),
    ...moons.map((m) => ({ id: m.id, kind: 'moon', name: m.name, p: v3.sub(m.c, b.c), k: null, m })),
    // (a giant's storms, where the weather has them now: storm-finder.js; picked, targeted and flown to as a port is)
    ...giantStorms(b, scene.mt || 0).map((sm) => ({ id: sm.id, kind: 'storm', name: sm.name, p: v3.mul(fromBody(b, stormPlace(b, sm).n), b.R), k: 1, sm })),
  ];
  // (as shown: radii from the world's middle; round the far side: behind the world's middle and, for what's off the
  // ground, behind the ball too; that's the same however the view's moved or zoomed)
  const shown = (s) => { const d = v3.len(s.p) || 1; return v3.mul(s.p, (s.k ?? squeeze(d / b.R)) / d); };
  const behindAt = (s, q) => v3.dot(q, f) > 0 && (s.k === 1 || Math.hypot(v3.dot(q, r), v3.dot(q, u)) < 1);
  // the frame: a new pick round the world is framed; the world picked again lets it go, unless the pick only fell back
  // to it (the cursor off everything: F.loose), when the view stays as it is; round the far side it's let go until it
  // comes back round
  // (a pick the controller's cursor only sweeps over (F.sweep) isn't framed: the view waits till it rests)
  if (F.pick !== F.seen && !F.sweep) { F.seen = F.pick; if (spots.some((s) => s.id === F.pick)) F.frame = F.pick; else if (!F.loose) F.frame = null; }
  if (!F.sweep) F.loose = false;
  const fs = F.frame != null ? spots.find((s) => s.id === F.frame) : null;
  if (!fs) F.frame = null;
  const aim = fs && !behindAt(fs, shown(fs)) ? shown(fs) : null, dt = Math.max(0, Math.min(0.1, t - (F.ft ?? t)));
  F.ft = t;
  frameStep(F, fs ? fs.id : null, aim, dt);
  // (moved about by hand, F.pan: radii the view's middle is slid from where the frame has it; once the view frames a pick
  // it glides back to nothing as the frame glides onto the pick, so the pick stays where the reticle has it)
  if (F.pan) { if (aim) F.pan = v3.mul(F.pan, Math.exp(-dt * FRAME_RATE)); const pl = v3.len(F.pan), pm = squeeze(far * 1.05) + 1; if (pl > pm) F.pan = v3.mul(F.pan, pm / pl); if (pl < 1e-4) F.pan = null; }
  const fz = F.fz || 1, zoom = F.zoom || 1, cap = Math.min(RPX_MAX, (RPX_CAP + (RPX_FRAMED - RPX_CAP) * clamp01((fz - 1) / (FRAME_ZOOM - 1))) * Math.max(1, zoom));
  const Rpx = Math.max(8, Math.round(Math.min(cap, fit * zoom * fz)));
  // the world's middle on the screen: the view's middle (F.mid) is at the view's
  F.rpx = Rpx;
  const mid = F.pan ? v3.add(F.mid, F.pan) : F.mid;
  const bx = cx - v3.dot(mid, r) * Rpx, by = cy + v3.dot(mid, u) * Rpx, bx0 = Math.round(bx), by0 = Math.round(by);
  // (a ball or a ring sheet e px out from the middle that runs past the view's edge: only the window of it that shows is
  // painted, the view's size, laid at the view's corner)
  const VY = 14, VH = H - 32, winOf = (e) => (bx0 - e < 0 || by0 - e < VY || bx0 + e >= MW || by0 + e >= VY + VH ? { x: e - bx0, y: VY - by0 + e, w: MW, h: VH } : null);
  const toScreen = (p, k = null) => {
    // p: world km from the world's middle; k: its distance in radii as shown (else from p)
    const d = v3.len(p) || 1, s = Rpx * (k != null ? k : squeeze(d / b.R)), q = v3.mul(p, s / d);
    return { x: bx + v3.dot(q, r), y: by - v3.dot(q, u), z: -v3.dot(q, f) };
  };
  const hidden = (q) => q.z < 0 && Math.hypot(q.x - bx, q.y - by) < Rpx + 0.5;
  // the lines round it, each drawn in two halves: the stretches behind the world before it, the rest after
  const rings = [];
  const ringPass = (front) => {
    for (const R of rings) {
      for (let i = 0; i + 1 < R.pts.length; i++) {
        const p = R.pts[i], q = R.pts[i + 1];
        if ((R.dash && i % 3 === 2) || ((p.z + q.z) / 2 >= 0) !== front) continue;
        line(ctx, R.c, p.x, p.y, q.x, q.y, front ? R.a : R.a * 0.55);
      }
    }
  };
  // the names, drawn over everything once it's all down (but not for what's round the far side)
  const labels = [];
  const label = (s, x, y, c, bg = false, a = 1) => labels.push({ s, x: Math.round(x), y: Math.round(y), c, bg, a });
  ctx.save(); ctx.beginPath(); ctx.rect(0, 14, MW, H - 32); ctx.clip();
  // its own orbit: a wide arc through it, bending toward what it goes round
  const parent = b.b && b.b.parent && b.b.parent !== 'star' ? scene.byId[b.b.parent] : scene.star;
  if (parent) {
    const toP = v3.sub(parent.c, b.c), dir = v3.norm([toP[0], toP[1], 0]), big = 7, side = v3.norm(v3.cross([0, 0, 1], dir));
    const pts = [];
    for (let k = -40; k <= 40; k++) {
      const a = (k / 40) * 0.9, c = v3.add(v3.mul(dir, big), v3.mul(v3.add(v3.mul(dir, -Math.cos(a)), v3.mul(side, Math.sin(a))), big));
      const q = v3.mul(c, Rpx);
      pts.push({ x: bx + v3.dot(q, r), y: by - v3.dot(q, u), z: -v3.dot(q, f) });
    }
    rings.push({ pts, c: [90, 110, 160], a: 0.55, dash: 1 });
    const tip = toScreen(v3.mul(dir, b.R), 2.4);
    if (!hidden(tip)) label(`TO ${shortName(scene.sys.name, parent.name).toUpperCase() || 'STAR'}`.slice(0, 16), tip.x + 3, tip.y - 3, [90, 110, 160], false, 0.85);
  }
  // the orbits of its moons and its station, in the plane they turn in, each where it is now
  const circle = (rad, z = 0) => Array.from({ length: 73 }, (_, i) => { const a = (i / 72) * Math.PI * 2; return toScreen([Math.cos(a) * rad, Math.sin(a) * rad, z]); });
  const things = [{ id: b.id, kind: 'world', name: b.name, at: [bx, by], r: Rpx, hidden: false, dir: null, item: { id: b.id, name: b.name, b, kind: b.kind === 'moon' ? 'moon' : 'planet' } }];
  const behind = [], front = [], pairHere = pairOf(binaryPairs(scene), b.id);
  // (a moon's ball grows as the view comes in on it, past the size it has from out at the whole world)
  const mCap = Math.round(5 * Math.max(1, Rpx / Math.max(8, Math.min(RPX_CAP, fit))));
  for (const s of spots) {
    if (s.kind === 'storm') {
      const n = v3.norm(s.p), q = toScreen(s.p, 1);
      things.push({ id: s.id, kind: 'storm', name: s.name, at: [q.x, q.y], r: Math.max(4, Math.min(40, Math.round((s.sm.widthKm / 2 / b.R) * Rpx))), hidden: q.z < 0, dir: n, item: { id: s.id, name: s.name, kind: 'storm', storm: s.sm, bodyId: b.id } });
      continue;
    }
    if (s.kind === 'settlement' || s.kind === 'aerostat') {
      // a settlement on the ground where it stands; an aerostat high in its air (Sagan Spire, over Mavis 1102), over the
      // clouds where it holds station
      const n = v3.norm(s.p), q = toScreen(s.p, 1);
      things.push({ id: s.id, kind: s.kind, name: s.name, at: [q.x, q.y], hidden: q.z < 0, dir: n, item: s.kind === 'settlement' ? { id: s.id, name: s.name, port: true, base: true, kind: 'settlement' } : { id: s.id, name: s.name, kind: 'aerostat' } });
      continue;
    }
    if (s.kind === 'station') {
      const st = s.st, rad = Math.hypot(st.off[0], st.off[1]);
      rings.push({ pts: circle(rad, st.off[2]), c: [200, 210, 220], a: 0.45 });
      const q = toScreen(st.off);
      (q.z < 0 ? behind : front).push(() => { if (!hidden(q)) portIcon(ctx, q.x, q.y, PORT_C, 1, st.type); });
      if (!hidden(q)) label(String(st.name).toUpperCase().slice(0, 18), q.x + 6, q.y - 2, target === s.id ? AMBER : [190, 200, 196], true);
      things.push({ id: s.id, kind: 'station', name: st.name, at: [q.x, q.y], hidden: hidden(q), dir: v3.norm(st.off), item: { id: s.id, name: st.name, port: true, kind: 'station' } });
      continue;
    }
    const m = s.m, off = s.p, small = m.b && m.b.minor && m.id !== target; // (a moonlet (Sol's): its dot only, unless it's the target)
    if (small) { /* (no orbit line, no name: Saturn's twenty would hide the world) */ } else if (m.orbit && m.b && m.b.period) {
      // its orbit as it is, in its own tilted plane; brighter ahead of it, the way it's going
      const q0 = orbitAngle(m, scene.mt || 0);
      rings.push({ pts: Array.from({ length: 97 }, (_, i) => toScreen(orbitOffset(m, 0, q0 + (i / 96) * Math.PI * 2))), c: [80, 160, 190], a: 0.5 });
      rings.push({ pts: Array.from({ length: 13 }, (_, i) => toScreen(orbitOffset(m, 0, q0 + (i / 12) * 0.55))), c: [150, 225, 245], a: 0.9 });
    } else rings.push({ pts: circle(Math.hypot(off[0], off[1])), c: [80, 160, 190], a: 0.5 });
    const q = toScreen(off), mr = Math.max(2, Math.min(m.id === F.frame ? mCap : 5, Math.round(Rpx * 0.12 * Math.max(0.4, m.R / b.R) * 3))); // (the others kept small, so they part as the view comes in)
    (q.z < 0 ? behind : front).push(() => {
      if (hidden(q)) return;
      const cv = paintBall(m, map.texSeed, mr, cam, v3.mul(m.c, -1), 0.3, `${map.texSeed}:${mr}:f:${F.yaw.toFixed(2)}:${F.pitch.toFixed(2)}`);
      ctx.drawImage(cv, Math.round(q.x - mr), Math.round(q.y - mr));
    });
    if (!hidden(q) && !small) label(shortName(b.name, m.name).toUpperCase(), q.x + mr + 2, q.y - 2, m.id === target ? AMBER : [150, 185, 170]);
    if (pairHere && (pairHere.a === m.id || pairHere.b === m.id)) {
      // a binary partner: the shared center they both go round, on the line between them (Pluto's and Charon's just
      // outside Pluto)
      const k = pairHere.a === b.id ? pairHere.dKm / pairHere.sepKm : 1 - pairHere.dKm / pairHere.sepKm, cq = toScreen(v3.mul(off, k));
      (cq.z < 0 ? behind : front).push(() => { if (!hidden(cq)) centerMark(ctx, cq.x, cq.y); });
      if (!hidden(cq)) label('SHARED CENTER', cq.x + 5, cq.y - 2, AMBER, true, 0.85);
    }
    things.push({ id: m.id, kind: 'moon', name: m.name, at: [q.x, q.y], hidden: hidden(q), dir: v3.norm(off), r: mr, item: { id: m.id, name: m.name, b: m, moonOf: b, kind: 'moon' } });
  }
  // the axis through the poles, the equator as a ring round it, rings if it has them
  const e1 = (b.basis || [[1, 0, 0]])[0], e2 = v3.cross(ax, e1);
  rings.push({ pts: Array.from({ length: 97 }, (_, i) => { const a = (i / 96) * Math.PI * 2; return toScreen(v3.add(v3.mul(e1, Math.cos(a) * b.R), v3.mul(e2, Math.sin(a) * b.R)), 1.12); }), c: LAND_C, a: 0.8 });
  // (a light graticule on the ground, every 30 degrees, when it's on: Z, or the map view's button; the same frame as the coordinates)
  if (map.grid) {
    const surf = (lat, lon) => toScreen(v3.mul(fromBody(b, dirOf(b, lat, lon)), b.R), 1);
    for (const lat of [-60, -30, 30, 60]) rings.push({ pts: Array.from({ length: 73 }, (_, i) => surf(lat, (i / 72) * 360)), c: LAND_C, a: 0.22 });
    for (let lon = 0; lon < 360; lon += 30) rings.push({ pts: Array.from({ length: 49 }, (_, i) => surf(-90 + (i / 48) * 180, lon)), c: LAND_C, a: lon === 0 ? 0.4 : 0.22 });
  }
  for (const [sgn, lab] of [[1, 'N'], [-1, 'S']]) {
    const pts = [1, 1.1, 1.2, 1.3, 1.4, 1.5].map((k) => toScreen(v3.mul(ax, sgn * b.R), k));
    rings.push({ pts, c: LAND_C, a: 0.9 });
    const p1 = pts[pts.length - 1];
    if (!hidden(p1)) label(lab, p1.x - 1 + Math.sign(p1.x - bx) * 3, p1.y - 3 + Math.sign(p1.y - by) * 4, LAND_C, false, p1.z < 0 ? 0.6 : 1);
  }
  // behind the world, the world, in front of it (its rings too: the far half, then the near)
  const key = `${map.texSeed}:${Rpx}:${F.yaw.toFixed(3)}:${F.pitch.toFixed(3)}:${(b.spin || 0).toFixed(3)}`;
  const sheet = (front) => {
    if (!b.rings) return;
    const win = winOf(Math.ceil(Rpx * squeeze(RG.outer)) + 1), R = paintRings(b, map.texSeed, Rpx, cam, v3.mul(b.c, -1), squeeze, unsq, front, key, win);
    ctx.drawImage(R.canvas, win ? 0 : bx0 - R.ext, win ? VY : by0 - R.ext);
  };
  sheet(false);
  ringPass(false);
  for (const fn of behind) fn();
  const bw = winOf(Rpx), face = hasWeather(b) ? giantMapFace(b, map.texSeed, weatherClock(scene), scene.mt || 0) : null; // (a giant: its face from the flight's own clouds once made, giant-mapface.js)
  ctx.drawImage(paintBall(b, map.texSeed, Rpx, cam, v3.mul(b.c, -1), 0.38, face ? `${key}:face${face.stamp}` : key, bw, face), bw ? 0 : bx0 - Rpx, bw ? VY : by0 - Rpx);
  sheet(true);
  ringPass(true);
  for (const fn of front) fn();
  // its settlements, standing on the ground where they are (round the far side, not shown)
  for (const th of things) {
    if (th.kind === 'storm' && !th.hidden) { const sm = th.item.storm; stormIcon(ctx, Math.round(th.at[0]), Math.round(th.at[1]), th.r, t, sm); label(`${String(th.name).toUpperCase()} ${Math.max(1, Math.round(sm.perMin))}/MIN`, th.at[0] + th.r + 3, th.at[1] - th.r - 4, th.id === target ? AMBER : STORM_C, true); continue; }
    if (th.kind === 'aerostat' && !th.hidden) {
      // its icon: the envelope, a stem down to the pads
      const x = Math.round(th.at[0]), y = Math.round(th.at[1]);
      rect(ctx, PORT_C, x - 2, y - 6, 5, 2); rect(ctx, PORT_C, x - 1, y - 7, 3, 1); rect(ctx, PORT_C, x, y - 4, 1, 4); rect(ctx, PORT_C, x - 2, y - 1, 5, 1);
      label(String(th.name).toUpperCase().slice(0, 18), x + 6, y - 6, th.id === target ? AMBER : [190, 200, 196], true);
      continue;
    }
    if (th.kind !== 'settlement' || th.hidden) continue;
    const x = Math.round(th.at[0]), y = Math.round(th.at[1]);
    roof(ctx, x, y - 4);
    rect(ctx, SETTLE_C, x, y, 1, 1);
    label(String(th.name).toUpperCase().slice(0, 18), x + 8, y - 6, th.id === target ? AMBER : SETTLE_C, true); // (clear of its icon)
  }
  // its surface waypoints (src/flight/waypoint.js): a pin and diamond on the ground where each is, the one in use lit, with its name and coordinates (round the far side, not shown)
  for (const m of map.wpMarks || []) {
    const q = toScreen(v3.mul(fromBody(b, dirOf(b, m.lat, m.lon)), b.R), 1);
    if (hidden(q) || q.z < -0.02 * Rpx) continue;
    const x = Math.round(q.x), y = Math.round(q.y), col = m.active ? WP_ACT : WP_C;
    for (const [dx, dy] of [[0, -1], [-1, -2], [1, -2], [0, -3], [-2, -2], [2, -2], [-1, -4], [1, -4], [0, -5], [0, 0]]) rectOf(ctx, [0, 0, 0], x + dx - 1, y + dy - 1, 3, 3, 0.35); // (a dark backing)
    for (const [dx, dy] of [[0, -3], [-1, -4], [1, -4], [-2, -5], [2, -5], [-1, -6], [1, -6], [0, -7]]) rectOf(ctx, col, x + dx, y + dy, 1, 1, 1); // (the diamond, up on its pin)
    rectOf(ctx, col, x, y - 2, 1, 2, 1); rectOf(ctx, col, x, y, 1, 1, 1);
    if (Rpx >= 18) label(`${m.name} ${fmtLatLon(m.lat, m.lon, Math.min(3, Math.max(1, decimalsRes(b, b.R / Rpx))))}`, x + 5, y - 9, col, true);
  }
  if (target === b.id) corners(ctx, bx0, by0, Rpx + 5, AMBER);
  // you, where you are over it (on it, or round it out to its farthest moon): small, in your own color. Zoomed out, a
  // pointer down to the spot; zoomed in, an arrowhead turned the way you're heading. Faded and set to one side where it
  // would sit on another icon, and round the far side, a faint caret at the edge in its direction.
  const you = map.ship && map.ship.p ? v3.sub(map.ship.p, b.c) : null;
  const youLL = you && v3.len(you) < b.R * COORD_NEAR ? (() => { const q = latLonOf(b, map.ship.p), dec = decimalsFor(b, q.alt); return { ...q, text: fmtLatLon(q.lat, q.lon, dec), short: fmtLatLon(q.lat, q.lon, Math.min(dec, 2)) }; })() : null; // (on or near this world: its coordinates by the marker and under the view)
  if (you && v3.len(you) < b.R * far * 1.2) {
    const q = toScreen(you), x = Math.round(q.x), y = Math.round(q.y);
    // (its pixels gathered, then laid on a thin dark backing so it reads over the orbit lines and the world)
    let dart = null;
    const pix = [], rect = (_c, _col, px, py, w, h, al = 1) => { for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) pix.push([Math.round(px) + i, Math.round(py) + j, al]); };
    if (hidden(q)) {
      const a2 = Math.atan2(q.y - by, q.x - bx), ex = Math.round(bx + Math.cos(a2) * (Rpx + 3)), ey = Math.round(by + Math.sin(a2) * (Rpx + 3));
      rect(ctx, YOU_C, ex, ey, 1, 1, 0.5); rect(ctx, YOU_C, ex + Math.round(Math.cos(a2 + 2.4) * 1.5), ey + Math.round(Math.sin(a2 + 2.4) * 1.5), 1, 1, 0.4); rect(ctx, YOU_C, ex + Math.round(Math.cos(a2 - 2.4) * 1.5), ey + Math.round(Math.sin(a2 - 2.4) * 1.5), 1, 1, 0.4);
    } else {
      const crowd = things.some((th) => th.kind !== 'world' && !th.hidden && Math.hypot(th.at[0] - x, th.at[1] - y) < 9), a = crowd ? 0.8 : 0.95;
      rect(ctx, YOU_C, x, y, 1, 1, a); // (the spot itself)
      dart = { x: crowd ? x - 5 : x, y: crowd ? y - 4 : y - 5, size: Rpx < 40 ? 5 : 7 }; // (a small solid dart over it, pointing the way you're going: laid on once the backing is)
      if (!crowd && Rpx >= 24) label(youLL ? `YOU ${youLL.short}` : 'YOU', x + 4, y + 2, YOU_C, true, 0.85);
    }
    for (const [px, py, al] of pix) rectOf(ctx, [0, 0, 0], px - 1, py - 1, 3, 3, 0.35 * al);
    for (const [px, py, al] of pix) rectOf(ctx, YOU_C, px, py, 1, 1, al);
    if (dart) drawDart(ctx, dart.x, dart.y, shipHeading(map.ship), cam, v3.norm(v3.mul(map.ship.p, -1)), dart.size, YOU_C);
  }
  for (const L of labels) {
    if (L.bg) rect(ctx, [4, 8, 10], L.x - 1, L.y - 1, textWidth(L.s) + 2, 7, 0.75);
    text(ctx, L.s, L.x, L.y, L.c, L.a);
  }
  // the selector, floating over the pick (round the far side: the world turns to bring it round)
  const pick = things.find((th) => th.id === F.pick) || things[0];
  F.pick = pick.id;
  if (F.seen === undefined) F.seen = F.pick;
  if (ui.cursorOn) { /* (the cursor's brackets are the selector) */ } else if (pick.kind === 'world') {
    const s = Rpx + 7 + Math.round(Math.sin(t * 3) * 1.5);
    corners(ctx, bx0, by0, s, WHITE);
  } else if (!pick.hidden) {
    const x = Math.round(pick.at[0]), y = Math.round(pick.at[1]) - (pick.kind === 'settlement' ? 2 : 0), bob = Math.round(Math.sin(t * 3) * 1.5);
    corners(ctx, x, y, (pick.r || 3) + 4 + bob, WHITE);
    // a chevron over it, bobbing
    const ty = y - (pick.r || 3) - 11 + bob;
    for (let k = 0; k < 3; k++) rect(ctx, WHITE, x - 2 + k, ty + k, 5 - 2 * k, 1);
  }
  if (F.seek && pick.dir) {
    // round the far side: the yaw and pitch that face it (a settlement or an aerostat head on; what orbits, a little to
    // the side)
    const surf = pick.kind === 'settlement' || pick.kind === 'aerostat' || pick.kind === 'storm', d = pick.dir, yaw = Math.atan2(d[0], -d[1]) + (surf ? 0 : 0.55);
    const pitch = surf ? Math.max(-1.2, Math.min(1.2, Math.asin(Math.max(-1, Math.min(1, d[2]))))) : F.pitch;
    F.seekTo = pick.hidden || surf ? { yaw, pitch } : null;
    if (!F.seekTo) F.seek = false;
  }
  ctx.restore();
  // the coordinates: under the cursor where it's over the ball (to what a pixel of the ball is worth), and yours
  {
    const Cc = ui.cursorOn && ui.cur && Number.isFinite(ui.cur.x) ? ui.cur : { x: cx, y: cy }, ddx = (Cc.x - bx0) / (Rpx + 0.5), ddy = (by0 - Cc.y) / (Rpx + 0.5);
    const ll = ui.cursorOn || ui.cursorXY ? latLonOnBall(b, cam, ddx, ddy) : null;
    ui.readout = { cursor: null, you: youLL ? youLL.text : null, ll: null }; // (what the foot of the view says, for whoever wants it; ll: the reticle's own place, for marking)
    if (ll) {
      ui.readout.ll = ll;
      const dec = Math.min(4, decimalsRes(b, b.R / Rpx / 2));
      ui.readout.cursor = fmtLatLon(ll.lat, ll.lon, dec);
      text(ctx, 'CURSOR', 4, H - 16, DIM);
      text(ctx, ui.readout.cursor, 32, H - 16, WHITE);
    }
    if (map.wpLine) { rect(ctx, [4, 8, 10], 3, H - 24, textWidth(map.wpLine) + 2, 7, 0.8); text(ctx, map.wpLine, 4, H - 23, WP_ACT); } // (the waypoint in use on this world: its place, how far and which way)
    if (youLL) { const l = `YOU ${youLL.text}`; text(ctx, l, MW - 4 - textWidth(l), H - 16, YOU_C); }
  }
  // the header and the panel: the pick's facts (the world's), or what the pick is
  text(ctx, `SYSTEM MAP · ${scene.sys.name.toUpperCase()} · ${String(b.name).toUpperCase()}`, 4, 3, GREEN);
  text(ctx, map.bookmarked && map.bookmarked.has(pick.id) ? 'BOOKMARKED' : '', 4, 10, BOOKMARK_C);
  if (things.length > 1) { const l = `${things.indexOf(pick) + 1}/${things.length} ${map.cycleKeys || 'Q/E'} PICK`; text(ctx, l, MW - 4 - textWidth(l), 3, DIM); }
  box(ctx, 214 + SX, 14, 102, H - 30);
  let yy = 18;
  if (pick.kind === 'world') {
    const facts = bodyFacts(scene, b, (map.charted || {})[b.id] || 0);
    text(ctx, cut(String(b.name).toUpperCase(), 24), 218 + SX, yy, AMBER); yy += 7;
    text(ctx, facts.kind.toUpperCase(), 218 + SX, yy, WHITE); yy += 9;
    for (const l of wrap(facts.about.toUpperCase(), 24).slice(0, 4)) { text(ctx, l, 218 + SX, yy, DIM); yy += 7; }
    yy += 2;
    for (const [k, v] of facts.rows) {
      if (yy > H - 26) break;
      text(ctx, k, 218 + SX, yy, DIM);
      const vv = cut(v, 12);
      text(ctx, vv, 312 + SX - textWidth(vv), yy, k === 'LANDFALL' && v === 'YES' ? LAND_C : WHITE);
      yy += 7;
    }
  } else {
    (map.describe ? map.describe(pick.item) : [pick.name]).forEach((l, i) => { for (const s2 of wrap(l, 24)) { if (yy > H - 34) return; text(ctx, s2.toUpperCase(), 218 + SX, yy, i === 0 ? AMBER : i === 1 ? WHITE : DIM); yy += 7; } if (i === 1) yy += 2; });
    // where it is: a settlement's or an aerostat's coordinates, a station's over the ground below it
    if ((pick.kind === 'settlement' || pick.kind === 'aerostat' || pick.kind === 'station' || pick.kind === 'storm') && pick.dir) {
      const ll = latLonOfDir(b, toBody(b, pick.dir)), l = fmtLatLon(ll.lat, ll.lon, pick.kind === 'station' ? 1 : 3);
      text(ctx, pick.kind === 'station' ? 'OVER' : 'AT', 218 + SX, H - 32, DIM);
      text(ctx, l, 312 + SX - textWidth(l), H - 32, WHITE);
    }
    // (a moon, or a port: zoomed on in, its own view; map.intoLine says how with a controller; a storm: targeted, and flown to)
    if (pick.kind === 'storm') text(ctx, map.stormLine || 'HOLD ENTER: PLOT A COURSE', 218 + SX, H - 24, STORM_C);
    else text(ctx, map.intoLine || `${map.zoomKey || 'SPACE'}: ZOOM INTO IT`, 218 + SX, H - 24, LAND_C);
  }
  text(ctx, sep(map.hint || 'DRAG OR WASD TURN  Q/E PICK  WHEEL +/- ZOOM (ALL IN: INTO IT)  ENTER TARGET  ESC BACK'), 4, H - 9, DIM);
  return things;
}

// ───────── a port in focus: its model, turned, against what it's seen against ─────────
const framings = new WeakMap(), floors = new Map();
/**
 * Where to point the camera at a model, and how far round it reaches (m, its own frame): the middle of its box (a
 * station's on its axis, so it doesn't wobble as it turns) and its farthest point from there, its lamps left out (a
 * station's approach lights run far out ahead of it).
 */
function framingOf(faces, onAxis = false) {
  let F = framings.get(faces);
  if (F) return F;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const q of faces) if (q.kind !== 'lamp') for (const p of q.pts) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
  const at = lo.map((v, i) => (onAxis && i > 0 ? 0 : (v + hi[i]) / 2));
  let R = 1;
  for (const q of faces) if (q.kind !== 'lamp') for (const p of q.pts) R = Math.max(R, Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]));
  F = { at, R };
  framings.set(faces, F);
  return F;
}
/** A world's own color at a place on it (n: body-fixed): its texture's texel there once it's built, else its palette's. */
function colorAt(b, sysSeed, n, cloudy = false) {
  const sim = b.b || b, tex = bodyTextureLater(sim, sysSeed), P0 = typePalette(sim);
  const flat = P0.land || P0.base || P0.a || P0.ocean || [140, 130, 115];
  if (!tex) return { c: flat, ready: false };
  const basis = b.basis || [[1, 0, 0], [0, 1, 0], b.axis || [0, 0, 1]];
  const lat = Math.asin(Math.max(-1, Math.min(1, v3.dot(n, basis[2])))), lon = Math.atan2(v3.dot(n, basis[1]), v3.dot(n, basis[0]));
  const fu = Math.floor((((lon / (Math.PI * 2)) * TEX_W) % TEX_W + TEX_W) % TEX_W), fv = Math.max(0, Math.min(TEX_H - 1, Math.floor((lat / Math.PI + 0.5) * (TEX_H - 1))));
  const i = (fv * TEX_W + fu) * 3;
  let c = [tex.data[i], tex.data[i + 1], tex.data[i + 2]];
  if (cloudy && tex.clouds) c = mix(c, tex.cloudC || CLOUD_C, tex.clouds[fv * TEX_W + fu] / 255);
  return { c, ready: true };
}
/**
 * What a port on or over a world stands on, as faces for the rasterizer (m, the port's own frame, z up): a settlement's
 * patch of its world's ground, out 16 km, mottled; an aerostat's floor of its giant's clouds, banded along the wind, far
 * below it. Where there's air, the far ground fades into the haze. Kept.
 */
function floorOf(P, sysSeed, haze) {
  const b = P.body, ground = P.kind === 'settlement', n = ground ? P.base.nb : v3.norm(P.sp.P);
  const here = colorAt(b, sysSeed, n, !ground), key = `${P.id}:${b.id}:${sysSeed}:${here.ready}`;
  if (floors.has(key)) return floors.get(key);
  const sim = b.b || b, P0 = typePalette(sim), air = airK(sim) > 0.05, seed = (b.seed || 1) % 997;
  const N = ground ? 32 : 24, S = ground ? 1000 : 12500, z = ground ? -0.6 : -P.sp.altKm * 1000, out = [];
  // (the bands run along the wind, east and west: north in the aerostat's frame is its heading turned back)
  const hd = ground ? 0 : P.sp.heading || 0, north = [Math.cos(hd), -Math.sin(hd)];
  const A = P0.a || here.c, B = P0.b || A, C = P0.c || A;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const x0 = (i - N / 2) * S, y0 = (j - N / 2) * S, xm = x0 + S / 2, ym = y0 + S / 2, d = Math.hypot(xm, ym);
      let c;
      if (ground) c = here.c.map((v) => v * (0.86 + 0.22 * noise3(xm / 3500, ym / 3500, seed) + 0.06 * hash(i * 37 + j, seed, 3)));
      else {
        const s = xm * north[0] + ym * north[1], w = noise3(xm / 40000, ym / 40000, seed) * 2.5;
        const band = 0.5 + 0.5 * Math.sin(s / 9000 + w);
        c = mix(mix(mix(A, B, band), C, clamp01((noise3(xm / 15000, ym / 15000, seed + 7) - 0.35) * 2) * 0.6), here.c, 0.3);
      }
      if (air || !ground) c = mix(c, haze, clamp01(1 - Math.exp(-d / (ground ? 12000 : 90000))) * (ground ? 0.75 : 0.85));
      out.push({ pts: [[x0, y0, z], [x0 + S, y0, z], [x0 + S, y0 + S, z], [x0, y0 + S, z]], n: [0, 0, 1], c, kind: 'ext' });
    }
  }
  floors.set(key, out);
  if (floors.size > 8) floors.delete(floors.keys().next().value);
  return out;
}

/**
 * A port (portIn's) as its own view sees it at time t (s): its model (faces, m), the model's axes in the world (mesh:
 * x, y, z; a station's turning on its axis as it does in flight), the frame the camera turns round it in (view: the third
 * its up; a station's out from its world first, its up toward the system's north), and its middle in the world (c, km).
 */
export function portFrame(scene, P, t) {
  const b = P.body, spinOf = (v) => rotate(v, b.axis || [0, 0, 1], b.spin || 0);
  if (P.kind === 'station') {
    const st = P.st, fr = stationFrame(st, t), ax = st.axis, n0 = v3.sub([0, 0, 1], v3.mul(ax, ax[2]));
    const e3 = v3.len(n0) > 1e-3 ? v3.norm(n0) : v3.norm(v3.cross(ax, [1, 0, 0]));
    return { faces: stationMesh(P.type), mesh: [fr.f, fr.r, fr.u], view: [ax, v3.cross(e3, ax), e3], c: st.c };
  }
  if (P.kind === 'aerostat') {
    const sp = P.sp, mesh = [spinOf(sp.f), spinOf(sp.r), spinOf(sp.u)];
    return { faces: AERO_KINDS[sp.kind].mesh(), mesh, view: mesh, c: v3.add(b.c, spinOf(sp.P)) };
  }
  const base = P.base, mesh = [spinOf(base.f), spinOf(base.r), spinOf(base.u)];
  return { faces: base.ocean ? oceanStationMesh(1) : baseMesh(), mesh, view: mesh, c: v3.add(b.c, v3.mul(spinOf(base.nb), b.R + (base.h || 0))) };
}

/**
 * A port in focus (ui.focus: { kind: 'port', id, yaw, pitch, zoom }): its model in 3D, drawn by the software rasterizer
 * (preview.js previewMesh), turned round as the focus has it, lit from the system's star, against what it's seen
 * against: a station in front of its world (the world painted behind it as big as it looks from there, or only its
 * limb), turning on its axis as it does in flight; an aerostat over a floor of its giant's clouds; a settlement on a
 * patch of its world's ground, its pads and buildings standing on it. The panel says what it is (map.describe), its
 * world and how many pads it has. map as for drawWorldFocus. Returns the port as the one thing there is to pick: [{ id,
 * kind, name, at, r, hidden, item }] (none if it isn't there).
 */
export function drawPortFocus(ctx, map, ui, target, size = null) {
  const W = size ? size.w : 320, H = size ? size.h : 180, SX = W - 320, MW = W - 108;
  const { scene } = map, F = ui.focus, t = map.t || 0, P = portIn(scene, F.id);
  rect(ctx, [2, 4, 8], 0, 0, W, H, 0.96);
  if (!P || !P.body) return [];
  const b = P.body, sim = b.b || b, vw = MW, vh = H - 32, vx = 0, vy = 14, mx = vx + vw / 2, my = vy + vh / 2, focal = vh * 1.1;
  const { faces, mesh, view, c } = portFrame(scene, P, scene.t || t);
  const toM = (v) => [v3.dot(v, mesh[0]), v3.dot(v, mesh[1]), v3.dot(v, mesh[2])], fromM = (q) => v3.add(v3.add(v3.mul(mesh[0], q[0]), v3.mul(mesh[1], q[1])), v3.mul(mesh[2], q[2]));
  // the camera: round the model's middle at the focus's yaw and pitch (a settlement's never under its ground), as far
  // out as frames it, nearer as it's zoomed
  const lo = P.kind === 'settlement' ? 0.06 : P.kind === 'aerostat' ? -1.1 : -1.45;
  F.pitch = Math.max(lo, Math.min(1.45, F.pitch));
  const fm = framingOf(faces, P.kind === 'station');
  const cp = Math.cos(F.pitch), o = v3.add(v3.add(v3.mul(view[0], cp * Math.cos(F.yaw)), v3.mul(view[1], cp * Math.sin(F.yaw))), v3.mul(view[2], Math.sin(F.pitch)));
  // (zoomed in, never nearer than the model's farthest reach toward the eye: the camera stays outside it, not in the
  // balloon or the hangar)
  const D = Math.max((fm.R * focal) / (Math.min(vw, vh) * 0.42) / (F.zoom || 1), reachOf(faces, fm.at, toM(o)) + 0.08 * fm.R);
  const at = fromM(fm.at), eye = v3.add(at, v3.mul(o, D)), f = v3.mul(o, -1), r = v3.norm(v3.cross(f, view[2])), u = v3.cross(r, f);
  // the light: the star's way (a world's night side: only what the ground still catches of it, the lamps lit; high over
  // a giant's clouds, the day lasts a little longer and the clouds throw some back)
  const Lw = v3.norm(v3.mul(c, -1)), up = P.kind === 'station' ? null : view[2];
  const day = !up ? 1 : P.kind === 'aerostat' ? clamp01(v3.dot(Lw, up) * 3 + 0.6) : clamp01(v3.dot(Lw, up) * 4 + 0.35);
  const air = airK(sim) > 0.05 || P.kind === 'aerostat', haze = P.kind === 'aerostat' ? rimOf(sim) : air ? rimOf(sim) : [0, 0, 0];
  const proj = (d) => { const z = v3.dot(d, f); return z > 1e-6 ? { x: mx + (focal * v3.dot(d, r)) / z, y: my - (focal * v3.dot(d, u)) / z } : null; };
  ctx.save(); ctx.beginPath(); ctx.rect(vx, vy, vw, vh); ctx.clip();
  // the sky: space and its stars; a world's air a haze brightest at the horizon (by day)
  const sky = air && P.kind !== 'station';
  if (sky) {
    const hy = my - focal * Math.tan(Math.max(-1.3, Math.min(1.3, F.pitch))), hz = mix([6, 8, 14], haze, 0.85 * day), top = mix([2, 3, 8], mix(haze, [20, 30, 60], 0.6), 0.5 * day);
    for (let y = vy; y < vy + vh; y += 2) rect(ctx, mix(top, hz, clamp01(1 - (hy - y) / (vh * 0.9))), vx, y, vw, 2);
  }
  if (!sky || day < 0.5) {
    for (let i = 0; i < 160; i++) {
      const z0 = hash(i, 11, 5) * 2 - 1, a = hash(i, 12, 5) * Math.PI * 2, s0 = Math.sqrt(1 - z0 * z0), d = [s0 * Math.cos(a), s0 * Math.sin(a), z0];
      if (up && v3.dot(d, up) < 0.02) continue; // (under the horizon: the ground's there)
      const q = proj(d);
      if (q) rect(ctx, [200, 210, 230], Math.round(q.x), Math.round(q.y), 1, 1, (0.25 + 0.6 * hash(i, 13, 5)) * (sky ? 1 - day * 2 : 1));
    }
  }
  // a station's world behind it: painted as a ball as big as it looks from there, or past the view's edge its limb
  if (P.kind === 'station') {
    const wc = v3.sub(v3.mul(v3.sub(b.c, c), 1000), eye), dist = v3.len(wc), Rm = b.R * 1000, dir = v3.norm(wc);
    const cz = v3.dot(dir, f), alpha = Math.asin(Math.min(0.9999, Rm / dist)), theta = Math.acos(Math.max(-1, Math.min(1, cz)));
    if (theta - alpha < 1.2) {
      // (the disc's middle and size along the line out from the view's middle, from where its near and far limbs land)
      const side = v3.norm(v3.sub(dir, v3.mul(f, cz))), sx = v3.dot(side, r), sy = v3.dot(side, u);
      const near = focal * Math.tan(theta - alpha), farA = theta + alpha, farP = farA < 1.45 ? focal * Math.tan(farA) : near + vw * 4;
      const rr = Math.max(1, (farP - near) / 2), mid = (near + farP) / 2, wx = mx + sx * mid, wy = my - sy * mid;
      // (as big as it is, only the window of it in the view painted: a limb stays as crisp as a whole ball)
      const rp = Math.max(4, Math.min(4000, Math.round(rr))), fb = dir, rb = v3.norm(v3.cross(fb, view[2])), camB = { r: rb, u: v3.cross(rb, fb), f: fb };
      const ox = Math.round(wx) - rp, oy = Math.round(wy) - rp;
      const cv = paintBall(b, map.texSeed, rp, camB, v3.mul(b.c, -1), 0.12, `${map.texSeed}:${rp}:port:${fb.map((x) => x.toFixed(3)).join(',')}:${(b.spin || 0).toFixed(3)}`, { x: vx - ox, y: vy - oy, w: vw, h: vh });
      ctx.drawImage(cv, vx, vy);
    }
  }
  // the model (and what it stands on), into a picture the size of the view, laid over it
  let all = faces;
  if (P.kind !== 'station') {
    // (the ground and the model together, put in one list once: made afresh only when either is)
    const fl = floorOf(P, map.texSeed, haze);
    if (!portAll || portAll.fl !== fl || portAll.faces !== faces) portAll = { fl, faces, all: [...fl, ...faces] };
    all = portAll.all;
  }
  const bytes = previewMesh(all, vw, vh, { eye: toM(eye), f: toM(f), r: toM(r), u: toM(u), L: toM(Lw), focal, amb: P.kind === 'station' ? 0.2 : 0.24 + 0.1 * day, lit: P.kind === 'station' ? 0.95 : 0.9 * day });
  const pic = portPicture(vw, vh), pg = pic.getContext('2d');
  if (!portImg || portImg.width !== vw || portImg.height !== vh) portImg = pg.createImageData(vw, vh);
  const img = portImg;
  img.data.set(bytes);
  pg.putImageData(img, 0, 0);
  ctx.drawImage(pic, vx, vy);
  ctx.restore();
  // the header, and the panel: what it is (as the world's view says it), its world, its pads
  const wn = shortName(scene.sys.name, b.name).toUpperCase();
  text(ctx, `SYSTEM MAP · ${scene.sys.name.toUpperCase()} · ${String(b.name).toUpperCase()} · ${String(P.name).toUpperCase()}`, 4, 3, GREEN);
  text(ctx, map.bookmarked && map.bookmarked.has(P.id) ? 'BOOKMARKED' : '', 4, 10, BOOKMARK_C);
  if (target === P.id) text(ctx, 'TARGETED', MW - 4 - textWidth('TARGETED'), 3, AMBER);
  const item = P.kind === 'station' ? { id: P.id, name: P.name, port: true, kind: 'station' } : P.kind === 'settlement' ? { id: P.id, name: P.name, port: true, base: true, kind: 'settlement' } : { id: P.id, name: P.name, kind: 'aerostat' };
  box(ctx, 214 + SX, 14, 102, H - 30);
  let yy = 18;
  const lines = (map.describe ? map.describe(item) : [P.name]).filter((l) => l !== '');
  // (its kind of station, for "station", where the lines don't say it already)
  const kindName = P.kind === 'station' ? String((STATION_TYPES[P.type] || STATION_TYPES.drum).name) : null;
  if (kindName && lines.length > 1 && !lines.slice(2).some((l) => String(l).toLowerCase().includes(kindName.toLowerCase()))) lines[1] = kindName;
  lines.forEach((l, i) => { for (const s2 of wrap(l, 24)) { if (yy > H - 62) return; text(ctx, s2.toUpperCase(), 218 + SX, yy, i === 0 ? AMBER : i === 1 ? WHITE : DIM); yy += 7; } if (i === 1) yy += 2; });
  yy += 3;
  const sizes = P.kind === 'station' ? ['L', 'M', 'S'].map((k) => `${PADS.filter((p) => p.size === k).length}${k}`).join(' ') : null;
  const rows = [
    [P.kind === 'station' ? 'ORBITS' : P.kind === 'aerostat' ? 'OVER' : 'ON', wn],
    ['PADS', `${P.pads}`],
    ...(sizes ? [['PAD SIZES', sizes]] : []),
    ...(P.kind === 'station' ? [['ALTITUDE', `${Math.round(v3.len(P.st.off) - b.R).toLocaleString('en-US')} KM`]] : P.kind === 'aerostat' ? [['ALTITUDE', `${P.sp.altKm} KM`]] : []),
  ];
  for (const [k, v] of rows) {
    if (yy > H - 26) break;
    text(ctx, k, 218 + SX, yy, DIM);
    const vv = cut(v, 12);
    text(ctx, vv, 312 + SX - textWidth(vv), yy, WHITE);
    yy += 7;
  }
  text(ctx, sep(map.hint || 'DRAG OR WASD TURN  WHEEL OR +/- ZOOM  ENTER TARGET  B BOOKMARK  ESC BACK'), 4, H - 9, DIM);
  F.pick = P.id;
  return [{ id: P.id, kind: P.kind, name: P.name, at: [mx, my], r: 18, hidden: false, dir: null, item }];
}
let portCanvas = null, portImg = null, portAll = null;
const reaches = new WeakMap();
/**
 * How far a model reaches from `at` along the unit direction d (its faces' own frame, m): the eye put past it is
 * outside the model whichever way it looks in. Kept per model and coarse direction.
 */
function reachOf(faces, at, d) {
  let m = reaches.get(faces);
  if (!m) reaches.set(faces, (m = new Map()));
  const k = `${at.map((x) => x.toFixed(1)).join(',')}|${d.map((x) => Math.round(x * 64)).join(',')}`;
  let s = m.get(k);
  if (s == null) {
    s = 0;
    for (const q of faces) if (q.kind !== 'lamp') for (const p of q.pts) s = Math.max(s, (p[0] - at[0]) * d[0] + (p[1] - at[1]) * d[1] + (p[2] - at[2]) * d[2]);
    if (m.size > 4096) m.clear();
    m.set(k, s);
  }
  return s;
}
/** The canvas the port's picture is put on before it's laid over the view (kept, the view's size). */
function portPicture(w, h) {
  if (!portCanvas || portCanvas.width !== w || portCanvas.height !== h) portCanvas = makeCanvas(w, h);
  return portCanvas;
}

// ───────── the other view: the orrery, the system from above ─────────
/**
 * The system from above, as the map first was: an orrery on a log scale so the inner worlds and the outer ones fit
 * together, moons and ports beside their worlds, your mission goals and you. map as for drawSystemMap (ship: { p, f }
 * or null); ui: { sel } (an index into the list this returns). Returns the list of items, for selection.
 */
export function drawOrrery(ctx, map, ui, target, size = null) {
  // (size: the whole UI layer's, in its units, so a smaller UI shows a bigger map rather than a smaller window; else the panel's 320 × 180)
  const W = size ? size.w : 320, H = size ? size.h : 180, SX = W - 320;
  const { scene } = map;
  if (size) rect(ctx, [2, 4, 8], 0, 0, W, H, 0.94); else backdrop(ctx, [2, 4, 8], 0.94);
  text(ctx, `SYSTEM MAP · ${scene.sys.name.toUpperCase()}`, 4, 3, GREEN);
  if (map.viewLine) text(ctx, map.viewLine, W - 112 - textWidth(map.viewLine), 3, DIM);
  // (moved about and zoomed as the pilot has it: ui.scroll, ui.panY, ui.ozoom)
  const cx0 = Math.round((W - 112) / 2), cy0 = Math.round(H / 2) + 6;
  const cx = cx0 - (ui.scroll || 0), cy = cy0 - (ui.panY || 0), Rmax = Math.round(Math.min(cx0 - 24, cy0 - 16) * (ui.ozoom || 1));
  ctx.save(); ctx.beginPath(); ctx.rect(0, 14, W - 108, H - 32); ctx.clip();
  const planets = scene.bodies.filter((b) => (b.kind === 'planet' || (b.kind !== 'star' && b.b.parent === 'star')) && !b.b.minor).sort((a, b) => v3.len(a.c) - v3.len(b.c));
  const rFar = Math.max(1, ...planets.map((b) => v3.len(b.c))) * 1.12, r0 = scene.star.R * 3;
  const K = Rmax / Math.log10(1 + rFar / r0);
  const to = (p) => { const r = Math.hypot(p[0], p[1]), a = Math.atan2(p[1], p[0]), rs = K * Math.log10(1 + r / r0); return [cx + rs * Math.cos(a), cy - rs * Math.sin(a)]; };
  // the orbits
  for (const b of planets) {
    if (b.orbit && b.orbit.kepler) { for (let i = 0; i < 240; i++) { const [x, y] = to(orbitOffset(b, 0, (i / 240) * Math.PI * 2)); px(ctx, [40, 60, 70], x, y); } continue; } // (an ellipse: Sol's)
    const rs = K * Math.log10(1 + v3.len(b.c) / r0);
    for (let a = 0; a < Math.PI * 2; a += 1.6 / Math.max(8, rs)) px(ctx, [40, 60, 70], cx + rs * Math.cos(a), cy - rs * Math.sin(a));
  }
  // the items: star, each planet then its moons, the station by its host, the settlement by its world
  const items = [];
  const starC = hex(scene.star.b.color || '#ffffff');
  items.push({ id: 'star', name: scene.star.name, b: scene.star, at: [cx, cy] });
  for (const b of planets) {
    const at = to(b.c);
    items.push({ id: b.id, name: b.name, b, at });
    const moons = scene.bodies.filter((m) => m.b && m.b.parent === b.id && !m.b.minor).sort((m1, m2) => v3.len(v3.sub(m1.c, b.c)) - v3.len(v3.sub(m2.c, b.c)));
    moons.forEach((m, i) => { const off = v3.sub(m.c, b.c), a = Math.atan2(off[1], off[0]), rr = 6 + i * 3; items.push({ id: m.id, name: m.name, b: m, at: [at[0] + rr * Math.cos(a), at[1] - rr * Math.sin(a)], moonOf: b }); });
    // its stations (and its moons'), each a little out from it the way it lies
    for (const st of stationsOf(scene)) {
      const h = scene.byId[st.host];
      if (!h || (h.id !== b.id && !(h.b && h.b.parent === b.id))) continue;
      const off = v3.sub(st.c, b.c), a = Math.atan2(off[1], off[0]), rr = h.id === b.id ? 4 : 7;
      items.push({ id: stationKey(scene, st), name: st.name, port: true, st, at: [at[0] + rr * Math.cos(a), at[1] - rr * Math.sin(a) - 1] });
    }
    for (const base of scene.bases) if (base.bodyId === b.id) items.push({ id: base.id, name: base.name, port: true, base: true, at: [at[0], at[1] + 4] });
  }
  for (const base of scene.bases) if (!items.some((it) => it.id === base.id)) { const host = items.find((it) => it.id === base.bodyId); if (host) items.push({ id: base.id, name: base.name, port: true, base: true, at: [host.at[0], host.at[1] + 4] }); }
  // the signals set by hand (the DSCF Charon), where they lie
  for (const r of (scene.sys && scene.sys.relics) || []) items.push({ id: `poi:${r.id}`, name: r.unknownName, kind: 'signal', relic: r, at: to(r.p) });
  // draw them
  ctx.globalCompositeOperation = 'lighter';
  for (let r = 4; r > 0; r--) rect(ctx, starC, cx - r, cy - r, r * 2 + 1, r * 2 + 1, 0.12);
  ctx.globalCompositeOperation = 'source-over';
  rect(ctx, mix(starC, [255, 255, 255], 0.5), cx - 1, cy - 1, 3, 3);
  for (const it of items) {
    if (it.id === 'star') continue;
    const [x, y] = it.at;
    if (it.kind === 'signal') { signalMark(ctx, x, y, map.t || 0, it.relic); text(ctx, 'SIGNAL', x + 6, y - 2, [200, 160, 90]); continue; }
    if (it.port) { const c = it.base ? AMBER : WHITE; if (it.base) { px(ctx, c, x, y); px(ctx, c, x - 1, y + 1); px(ctx, c, x + 1, y + 1); } else rect(ctx, c, x - 1, y - 1, 2, 2); continue; }
    const pal = typePalette(it.b.b), col = pal.a || pal.ocean || pal.base || [200, 200, 200];
    const s = it.moonOf ? 1 : it.b.R > 40000 ? 3 : it.b.R > 15000 ? 2 : 2;
    rect(ctx, col, Math.round(x - s / 2), Math.round(y - s / 2), s, s);
    if (it.b.rings && !it.moonOf) { rect(ctx, [200, 185, 160], Math.round(x - 3), Math.round(y), 7, 1, 0.6); }
    if (!it.moonOf) { const lab = it.name.split(' ').slice(-1)[0].toUpperCase(); text(ctx, lab, x + 4, y - 2, [100, 130, 120]); }
  }
  // bookmarked, a ribbon over it
  if (map.bookmarked) for (const it of items) if (map.bookmarked.has(it.id)) ribbon(ctx, it.at[0] - 1, it.at[1] - 8);
  wpGlyph(ctx, items, map); // (surface waypoints: a diamond by the world they're on)
  // mission goals and the ship
  for (const mk of map.marks || []) { const [x, y] = mk.at || to(mk.p); px(ctx, [240, 170, 110], x, y - 1); px(ctx, [240, 170, 110], x - 1, y); px(ctx, [240, 170, 110], x + 1, y); px(ctx, [240, 170, 110], x, y + 1); }
  const sh = map.ship ? to(map.ship.p) : null;
  if (sh) {
    const hd = Math.atan2(map.ship.f[1], map.ship.f[0]), tip = [sh[0] + Math.cos(hd) * 4, sh[1] - Math.sin(hd) * 4];
    line(ctx, GREEN, sh[0] + Math.cos(hd + 2.5) * 3, sh[1] - Math.sin(hd + 2.5) * 3, tip[0], tip[1]);
    line(ctx, GREEN, sh[0] + Math.cos(hd - 2.5) * 3, sh[1] - Math.sin(hd - 2.5) * 3, tip[0], tip[1]);
  }
  // the selection and the target
  ui.sel = Math.max(0, Math.min(items.length - 1, ui.sel ?? 0));
  const sel = items[ui.sel], tgt = items.find((it) => it.id === target);
  if (tgt) { const [x, y] = tgt.at; for (const [dx, dy] of [[-4, 0], [4, 0], [0, -4], [0, 4]]) px(ctx, AMBER, x + dx, y + dy); if (sh) line(ctx, [120, 110, 70], sh[0], sh[1], x, y, 0.4); }
  if (sel && !ui.cursorOn) { const [x, y] = sel.at; for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { rect(ctx, WHITE, x + dx * 5 - (dx > 0 ? 1 : 0), y + dy * 5, 2, 1); rect(ctx, WHITE, x + dx * 5, y + dy * 5 - (dy > 0 ? 1 : 0), 1, 2); } }
  // what's selected
  ctx.restore();
  box(ctx, 214 + SX, 14, 102, H - 30, 0.85);
  if (sel) {
    const lines = map.describe(sel);
    let yy = 18;
    lines.forEach((l, i) => { for (const s of wrap(l, 24)) { text(ctx, s.toUpperCase(), 218 + SX, yy, i === 0 ? AMBER : i === 1 ? WHITE : DIM); yy += 7; } if (i === 1) yy += 2; });
  }
  text(ctx, sep(map.hint || 'UP/DOWN SELECT  ENTER TARGET  B BOOKMARK  2 CLOSE  (LOG SCALE)'), 4, H - 8, DIM);
  return items;
}

// ───────── the third view: the system in 3D, to scale ─────────
const AU_KM = 149597870.7;
/**
 * The system as it is, to scale: every world and moon where it is now and as big as it is, the worlds' orbits in the
 * system's plane and the moons' in their own tilted ones, seen from a camera turned round the pick that eases across
 * to it as the pick changes (ui.o3: { yaw, pitch, dist (km) }; drag, the keys or the sticks turn it, the wheel or the
 * triggers bring it in and out). A world too small to see from here is a dot; near enough, its ball, rings and all.
 * map, ui (sel) and the return (the items, each left with its place on screen) as drawOrrery's.
 */
export function drawOrrery3d(ctx, map, ui, target, size = null) {
  const W = size ? size.w : 320, H = size ? size.h : 180, SX = W - 320, MW = W - 108;
  const { scene } = map, t = map.t || 0, seed = map.texSeed;
  rect(ctx, [2, 4, 8], 0, 0, W, H, 0.96);
  // the items, in the orrery's order: the star, then each world (nearest first) with its moons and its ports
  const planets = scene.bodies.filter((b) => b.kind !== 'star' && b.b && b.b.parent === 'star' && !b.b.minor).sort((a, b) => v3.len(a.c) - v3.len(b.c));
  const items = [{ id: 'star', name: scene.star.name, b: scene.star, kind: 'star', p: scene.star.c, R: scene.star.R }];
  // a wide companion star, out at its separation in the system's plane (25 AU and more: far beyond the worlds)
  const comp = companionOf(scene, AU_KM);
  if (comp) items.push({ id: 'companion', name: comp.name, kind: 'companion', comp: comp.comp, cstar: comp.star, p: comp.p, R: comp.R });
  // (a system of Kepler orbits, Sol's: framed on its planets, and the camera free to go out to the Oort cloud)
  const wide = planets.some((b) => b.orbit && b.orbit.kepler);
  const portsOf = (b) => {
    for (const st of stationsOf(scene)) if (st.host === b.id) items.push({ id: stationKey(scene, st), name: st.name, port: true, kind: 'station', p: st.c, R: 0.5, host: b, st });
    for (const base of scene.bases) if (base.bodyId === b.id) items.push({ id: base.id, name: base.name, port: true, base: true, kind: 'settlement', p: v3.add(b.c, v3.mul(rotate(base.nb, b.axis || [0, 0, 1], b.spin || 0), b.R + (base.h || 0))), R: 0.1, host: b, nb: base.nb });
  };
  for (const b of planets) {
    items.push({ id: b.id, name: b.name, b, kind: 'planet', p: b.c, R: b.R });
    portsOf(b);
    for (const m of scene.bodies.filter((x) => x.b && x.b.parent === b.id && !x.b.minor).sort((m1, m2) => v3.len(v3.sub(m1.c, b.c)) - v3.len(v3.sub(m2.c, b.c)))) {
      items.push({ id: m.id, name: m.name, b: m, moonOf: b, kind: 'moon', p: m.c, R: m.R });
      portsOf(m);
    }
  }
  ui.sel = Math.max(0, Math.min(items.length - 1, ui.sel ?? 0));
  const sel = items[ui.sel];
  // the camera: round the pick, easing across to it; in to a few of its radii, out past the farthest world
  const far = Math.max(scene.star.R * 20, ...planets.filter((b) => !wide || b.b.class === 'planet').map((b) => v3.len(b.c)));
  const o3 = ui.o3 || (ui.o3 = { yaw: 0.5, pitch: 0.6, dist: far * 2.4 });
  const dt = Math.max(0, Math.min(0.1, t - (o3.t ?? t))); o3.t = t;
  // (a pick by the cursor leaves the camera where it is (ui.follow false), so nothing slides from under it; a step by
  // the keys or the D-pad, or a zoom in, brings it round to the pick)
  const goal = ui.follow === false && o3.at ? o3.at : sel ? sel.p : [0, 0, 0];
  if (!o3.at) o3.at = goal.slice();
  const ease = 1 - Math.exp(-dt * 5);
  o3.at = o3.at.map((v, i) => v + (goal[i] - v) * ease);
  if (!(ui.follow === false && o3.minD != null)) o3.minD = Math.max(sel && (sel.b || sel.kind === 'companion') ? sel.R * 2.6 : 400, 40); // (held while the camera stays put)
  o3.maxD = wide ? 20000 * AU_KM : far * 6;
  o3.dist = Math.max(o3.minD, Math.min(o3.maxD, o3.dist));
  o3.pitch = Math.max(-1.45, Math.min(1.45, o3.pitch));
  const cp = Math.cos(o3.pitch), o = [cp * Math.sin(o3.yaw), -cp * Math.cos(o3.yaw), Math.sin(o3.pitch)];
  const C = v3.add(o3.at, v3.mul(o, o3.dist)), f = v3.mul(o, -1), r = v3.norm(v3.cross(f, [0, 0, 1])), u = v3.cross(r, f);
  const [cx, cy] = orreryCenter(W, H), FOC = H * 0.95;
  o3.foc = FOC;
  const proj = (p) => { const d = v3.sub(p, C), z = v3.dot(d, f); if (z <= o3.dist * 1e-3) return null; const s = FOC / z; return { x: cx + v3.dot(d, r) * s, y: cy - v3.dot(d, u) * s, z, s }; };
  const onScreen = (q, m = 0) => q && q.x > -m && q.x < MW + m && q.y > 14 - m && q.y < H - 18 + m;
  const loop = (pt, n, c, a) => { let prev = null; for (let i = 0; i <= n; i++) { const q = proj(pt(i / n)); if (q && prev && (onScreen(q, 40) || onScreen(prev, 40))) line(ctx, c, prev.x, prev.y, q.x, q.y, a); prev = q; } };
  ctx.save(); ctx.beginPath(); ctx.rect(0, 14, MW, H - 32); ctx.clip();
  // the habitable zone, a soft green band on the plane under everything else (the balls are drawn over it, so they hide it
  // where they're in front of it); not for a star that gives no light (a black hole, a neutron star)
  const hz = map.hz === false ? null : habitableZone(scene.star);
  if (hz && hz.outer * AU_KM * FOC / (v3.len(C) + hz.outer * AU_KM) > 0.6) {
    const zone = { inner: hz.inner * AU_KM, outer: hz.outer * AU_KM }, band = paintZone(zone, { C, r, u, f, foc: FOC, cx, cy }, MW, H - 32, 14);
    if (band) ctx.drawImage(band, 0, 14);
    for (const [rad, a] of [[zone.inner, 0.3], [zone.outer, 0.3]]) loop((k) => [Math.cos(k * Math.PI * 2) * rad, Math.sin(k * Math.PI * 2) * rad, 0], 128, [110, 220, 150], a);
    const q = proj([zone.outer * 0.7071, -zone.outer * 0.7071, 0]);
    if (onScreen(q)) text(ctx, 'HAB ZONE', Math.round(q.x) + 3, Math.round(q.y) - 3, [110, 220, 150], 0.7);
  }
  // the system's plane: rings a round number of AU out, for the scale
  const ringsTo = wide ? Math.max(far, o3.dist / 2.4) : far; // (out as far as the camera is)
  for (const au of [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, ...(wide ? [500, 1000, 2000, 5000, 10000] : [])]) {
    const rad = au * AU_KM;
    if (rad < ringsTo * 0.06 || rad > ringsTo * 1.6) continue;
    loop((k) => [Math.cos(k * Math.PI * 2) * rad, Math.sin(k * Math.PI * 2) * rad, 0], 96, [60, 80, 100], 0.16);
    const q = proj([0, -rad, 0]);
    if (onScreen(q)) text(ctx, `${au} AU`, Math.round(q.x) + 2, Math.round(q.y) + 1, [70, 90, 110], 0.6);
  }
  // the orbits: the worlds' round the star; the moons' in their tilted planes, where they're big enough to see
  for (const b of planets) {
    const rad = Math.hypot(b.c[0], b.c[1]), on = (sel && (sel.id === b.id || (sel.moonOf && sel.moonOf.id === b.id))) || target === b.id;
    if (b.orbit && b.orbit.kepler) loop((k) => orbitOffset(b, 0, k * Math.PI * 2), 160, on ? [110, 160, 190] : [60, 100, 120], on ? 0.7 : 0.4); // (its ellipse, tilted as it is: Sol's)
    else loop((k) => [Math.cos(k * Math.PI * 2) * rad, Math.sin(k * Math.PI * 2) * rad, 0], 160, on ? [110, 160, 190] : [60, 100, 120], on ? 0.7 : 0.4);
  }
  // the belts' clusters, faint, where there's a system of them made by hand (Sol's)
  if (wide) for (const c of beltClusters(scene)) { const q = proj(c.p); if (onScreen(q)) rect(ctx, c.ice ? [120, 150, 170] : [150, 130, 100], Math.round(q.x), Math.round(q.y), 1, 1, 0.7); }
  for (const it of items) {
    if (it.kind !== 'moon' || !it.b.orbit) continue;
    const P = it.moonOf, qp = proj(P.c);
    if (!qp || v3.len(v3.sub(it.p, P.c)) * qp.s < 5) continue;
    const q0 = orbitAngle(it.b, scene.mt || 0);
    loop((k) => v3.add(P.c, orbitOffset(it.b, 0, q0 + k * Math.PI * 2)), 96, sel === it || target === it.id ? [140, 210, 235] : [70, 140, 170], 0.5);
    loop((k) => v3.add(P.c, orbitOffset(it.b, 0, q0 + k * 0.55)), 12, [150, 225, 245], 0.85);
  }
  // the bodies, far to near: a ball (rings and all) where it's big enough, else a dot; the ports by their worlds
  const draws = [];
  for (const it of items) {
    const q = proj(it.p);
    it.at = null;
    if (!q || !onScreen(q, 200)) continue;
    const rp = it.R * q.s;
    it.at = [q.x, q.y]; it.r = Math.max(2, Math.min(40, rp)); it.rp = rp;
    draws.push({ z: q.z, it, q, rp });
  }
  // you: a small solid dart pointing the way you're going, among the bodies by its depth (so a world in front of it hides it)
  const shq = map.ship && proj(map.ship.p);
  if (onScreen(shq, 20)) draws.push({ z: shq.z, ship: true, q: shq });
  draws.sort((a, b) => b.z - a.z);
  const labels = [];
  for (const dr of draws) {
    if (dr.ship) {
      const x = Math.round(dr.q.x), y = Math.round(dr.q.y), foot = proj([map.ship.p[0], map.ship.p[1], 0]);
      // (a faint stem down (or up) to the plane, so its height reads)
      if (foot) { line(ctx, GREEN, x, y, foot.x, foot.y, 0.28); px(ctx, GREEN, Math.round(foot.x), Math.round(foot.y), 0.6); }
      drawDart(ctx, x, y, shipHeading(map.ship), { r, u, f }, v3.norm(v3.mul(map.ship.p, -1)), 7, GREEN);
      labels.push(['YOU', x + 8, y - 3, GREEN]);
      continue;
    }
    const { it, q, rp } = dr;
    const x = Math.round(q.x), y = Math.round(q.y);
    if (it.kind === 'star' || it.kind === 'companion') {
      // a star as its kind is (sysmap-star.js): the size to scale, but no smaller than a few pixels (a neutron star is a dozen km)
      const S = it.kind === 'star' ? scene.star : it.cstar, kd = starKind(S), rr = Math.max(kd === 'bh' ? 3 : 2, Math.min(150, Math.round(rp)));
      const sp = paintStar3d(S, rr, t, { r, u, f }, scene.star.axis);
      ctx.drawImage(sp.canvas, x - sp.ext, y - sp.ext);
      const off = kd === 'bh' ? rr * 3.7 : kd === 'wd' ? rr * 2.5 : kd === 'pulsar' || kd === 'neutron' ? 8 : rr;
      labels.push([it.kind === 'star' ? shortName(scene.sys.name, it.name).toUpperCase() || 'STAR' : String(it.name).toUpperCase(), Math.round(x + off + 3), y - 3, target === it.id ? AMBER : [230, 220, 170]]);
      continue;
    }
    if (it.port) {
      // a station once it stands apart from its world; a settlement on the near face of a world big enough to show it
      const hq = proj(it.host.c), apart = hq ? Math.hypot(hq.x - q.x, hq.y - q.y) : 0, hr = hq ? it.host.R * hq.s : 0;
      if (it.kind === 'station' && apart > Math.max(6, hr + 4)) { portIcon(ctx, x, y, PORT_C, 1, it.st.type); if (apart > 20) labels.push([String(it.name).toUpperCase().slice(0, 18), x + 6, y - 2, [190, 200, 196]]); }
      else if (it.kind === 'settlement' && hr > 10 && v3.dot(v3.norm(v3.sub(it.p, it.host.c)), v3.norm(v3.sub(C, it.host.c))) > 0.1) { roof(ctx, x, y - 4); labels.push([String(it.name).toUpperCase().slice(0, 18), x + 8, y - 6, SETTLE_C]); }
      else it.at = null;
      continue;
    }
    const b = it.b;
    if (rp >= 2.5) {
      const rr = Math.min(160, Math.round(rp)), fb = v3.norm(v3.sub(it.p, C)), rb = v3.norm(v3.cross(fb, [0, 0, 1])), view = { r: rb, u: v3.cross(rb, fb), f: fb };
      const light = v3.mul(it.p, -1), key = `${seed}:${rr}:o3:${fb.map((v) => v.toFixed(2)).join(',')}:${(b.spin || 0).toFixed(2)}`, one = (v) => v;
      const sheet = (front) => { if (!b.rings) return; const R = paintRings(b, seed, rr, view, light, one, one, front, `${key}:r`); ctx.drawImage(R.canvas, x - R.ext, y - R.ext); };
      sheet(false);
      ctx.drawImage(paintBall(b, seed, rr, view, light, 0.22, key), x - rr, y - rr);
      sheet(true);
    } else {
      const pal = typePalette(b.b), col = pal.a || pal.ocean || pal.base || [200, 200, 200], s = it.kind === 'moon' ? 1 : 2;
      rect(ctx, col, x - (s >> 1), y - (s >> 1), s, s, it.kind === 'moon' ? 0.8 : 1);
      if (b.rings && it.kind === 'planet') rect(ctx, [200, 185, 160], x - 2, y, 5, 1, 0.5);
    }
    // names: the worlds always (where there's room); a moon once its orbit opens out round its world
    const mq = it.moonOf ? proj(it.moonOf.c) : null, spread = mq ? Math.hypot(mq.x - q.x, mq.y - q.y) : 99;
    if (it.kind === 'planet' || spread > 14) labels.push([shortName(it.moonOf ? it.moonOf.name : scene.sys.name, it.name).toUpperCase(), x + Math.max(2, Math.round(rp)) + 3, y - 3, target === it.id ? AMBER : it.kind === 'moon' ? [130, 175, 160] : [150, 185, 170]]);
  }
  // your goals, and you
  for (const mk of map.marks || []) { const q = mk.p && proj(mk.p); if (!onScreen(q)) continue; const x = Math.round(q.x), y = Math.round(q.y); for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) px(ctx, [240, 170, 110], x + dx, y + dy); }
  // the names over it all, the ones that would land on another's left off
  const taken = [];
  for (const [s, x, y, c] of labels) {
    const w = textWidth(s);
    if (taken.some((b) => x < b[0] + b[2] && x + w > b[0] && Math.abs(y - b[1]) < 6)) continue;
    taken.push([x, y, w]);
    text(ctx, s, x, y, c);
  }
  // the target and the pick
  const tg = items.find((it) => it.id === target);
  if (tg && tg.at) { const [x, y] = tg.at, s = Math.round(tg.r) + 4; for (const [dx, dy] of [[-s, 0], [s, 0], [0, -s], [0, s]]) px(ctx, AMBER, x + dx, y + dy); }
  if (sel && sel.at && !ui.cursorOn) corners(ctx, Math.round(sel.at[0]), Math.round(sel.at[1]), Math.round(Math.max(2, Math.min(H / 2, sel.rp || 0))) + 4 + Math.round(Math.sin(t * 3) * 1.2), WHITE);
  ctx.restore();
  // the header, and the pick's facts
  text(ctx, `SYSTEM MAP · ${scene.sys.name.toUpperCase()}`, 4, 3, GREEN);
  if (map.viewLine) text(ctx, map.viewLine, MW - 4 - textWidth(map.viewLine), 3, DIM);
  const span = o3.dist > AU_KM * 0.05 ? `${(o3.dist / AU_KM).toFixed(o3.dist > AU_KM * 10 ? 0 : 2)} AU` : `${Math.round(o3.dist).toLocaleString('en-US')} KM`;
  text(ctx, `TO SCALE · CAMERA ${span} OUT${hz ? ' · HAB ZONE' : ''}`, 4, 10, DIM);
  box(ctx, 214 + SX, 14, 102, H - 30, 0.85);
  if (sel) {
    let yy = 18;
    (map.describe ? map.describe(sel) : [sel.name]).forEach((l, i) => { for (const s of wrap(l, 24)) { if (yy > H - 26) return; text(ctx, s.toUpperCase(), 218 + SX, yy, i === 0 ? AMBER : i === 1 ? WHITE : DIM); yy += 7; } if (i === 1) yy += 2; });
  }
  text(ctx, sep(map.hint || 'UP/DOWN PICK  DRAG MOVE  RIGHT-DRAG OR WASD TURN  WHEEL ZOOM  Z HAB ZONE  ENTER TARGET  2 CLOSE'), 4, H - 8, DIM);
  return items;
}

/**
 * The middle of the 3D orrery's and a world's view on the screen, where the map's cursor is locked and the camera's look-at
 * point shows: [x, y] for a layer of W × H (the map's window is W - 108 wide, under the header and over the hint).
 */
export function orreryCenter(W, H) { return [Math.round((W - 108) / 2), Math.round((H - 14) / 2) + 8]; }

/** How big the brackets round a pick are (px from its middle), in whichever view it's from. */
export function pickSize(it, H = 180) {
  if (!it) return 6;
  if (it.kind === 'world' && it.r) return Math.round(it.r) + 7;
  if (it.rp != null) return Math.round(Math.max(2, Math.min(H / 2, it.rp))) + 4;
  return (it.r || 2) + 4;
}

/**
 * The maps' cursor, for a controller: a round sight moved with the stick. Over something it splits, its four arcs
 * sliding out and bending into the four corner brackets round it (k: 0 the ring, 1 the brackets; s their size).
 * hold: { k, action ('plot' | 'clear') }: a ring round it filling while the button's held, as the galaxy map's.
 */
export function drawMapCursor(ctx, cur, t = 0) {
  const { x, y } = cur, k = Math.max(0, Math.min(1, cur.k || 0)), s = cur.s || 6, r0 = 5;
  const L = Math.max(2, Math.min(7, Math.round(s / 9))) + 1, N = 14, e = k * k * (3 - 2 * k);
  for (const [dx, dy] of [[1, -1], [-1, -1], [-1, 1], [1, 1]]) {
    // a quarter of the ring (short of the diagonals' gaps), and the bracket it becomes
    const a0 = Math.atan2(dy * 0.22, dx), a1 = Math.atan2(dy, dx * 0.22);
    for (let i = 0; i <= N; i++) {
      const u = i / N, a = a0 + (a1 - a0) * u;
      const ring = [Math.cos(a) * r0, Math.sin(a) * r0];
      const br = u < 0.5 ? [dx * (s - L + (u / 0.5) * L), dy * s] : [dx * s, dy * (s - ((u - 0.5) / 0.5) * L)];
      px(ctx, WHITE, Math.round(x + ring[0] + (br[0] - ring[0]) * e), Math.round(y + ring[1] + (br[1] - ring[1]) * e));
    }
  }
  if (k < 0.6) px(ctx, WHITE, Math.round(x), Math.round(y), 1 - k / 0.6); // (its middle, while it's a ring)
  if (cur.hold) {
    const c = cur.hold.action === 'clear' ? RED : AMBER, n = 32, lit = Math.floor(cur.hold.k * n), R = s + 4;
    for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (i / n) * Math.PI * 2; px(ctx, c, x + Math.cos(a) * R, y + Math.sin(a) * R, i < lit ? 1 : 0.22); }
    const l = cur.hold.label || (cur.hold.action === 'clear' ? 'CLEARING' : 'PLOTTING');
    text(ctx, l, Math.round(x - textWidth(l) / 2), Math.round(y + R + 3), c);
  }
}
