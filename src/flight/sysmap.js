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
import { bodyTextureLater, typePalette, TEX_W, TEX_H, makeCanvas, ringGeom, ringletK, ringProfile, ringTintAt, CLOUD_C } from '../render/celestial.js';
import { lookOf, lookAir } from '../render/looks.js';
import { backdrop } from '../render/ui.js';
import { v3, rotate, solid, orbitOffset, orbitAngle, stationById, stationKey, stationsOf } from './world3d.js';
import { beltClusters } from './belts.js';
import { aerostatsOf } from './aerostat.js';
import { wrap, ribbon, BOOKMARK_C, FACTION_C } from './panels.js';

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
 * The system as the map lays it out. Returns { cols: [{ kind: 'star' | 'world' | 'belt', item?, belt?, kids: [item] }],
 * items (every one you can pick, column by column, each world before what hangs off it) }. An item: { id, name,
 * kind ('star' | 'planet' | 'moon' | 'station' | 'settlement'), b (the scene's body, for a world), col, row, side (0, or
 * 1 for a moon's one station beside it, or 2 for each of a moon's several, down a branch of their own), host (the item it hangs off), landable, populated, faction, site (a settlement's) } and,
 * for the panels that read the old map's items, port, base (a settlement), moonOf.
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
  // a wide companion star: under the primary, on its own
  const comp = scene.sys && scene.sys.star && scene.sys.star.companion;
  if (comp) {
    const ci = { id: 'companion', name: `${scene.sys.name} B`, kind: 'companion', comp, col: 0, row: 1, side: 0 };
    cols[0].kids.push(ci); items.push(ci);
  }
  for (const o of order) {
    if (o.belt) {
      // a belt: picked like a world, on the row with them
      const bi = { id: o.belt.id, name: o.belt.name, kind: 'belt', belt: o.belt, col: cols.length, row: 0, side: 0 };
      const kids = scene.bodies.filter((b) => b.kind !== 'star' && b.b && b.b.parent === 'star' && b.b.group === o.belt.id && isKnown(b) && grouped(b))
        .sort((p, q) => p.b.a - q.b.a).map((b, i) => ({ ...bodyItem(b, bi.col, bi), row: i + 1, grouped: true }));
      cols.push({ kind: 'belt', belt: o.belt, item: bi, kids }); items.push(bi, ...kids);
      continue;
    }
    const col = cols.length, it = bodyItem(o.b, col, null), kids = [];
    // its station, its moons, nearest first; a moon's own station beside it. (A settlement is on its world's ground,
    // not on a stem: its world has the people's dots round it, and the world's own view shows where it stands.)
    // (a tree: on each stem a body's stations come first, then its moons, each lot nearest first; the primary's stem
    // runs south, and what orbits a moon stems out to its right, beside it: one station on a stub, several down a branch
    // that turns south off the stub, each on a row of its own, the moons after them moved down to make room)
    const byD = (p, q) => p.d - q.d;
    const near = [
      ...it.own.filter((p) => p.kind !== 'settlement').map((p) => ({ p, d: v3.len(p.st.off) })).sort(byD),
      ...scene.bodies.filter((m) => m.b && m.b.parent === o.b.id && isKnown(m)).map((m) => ({ m, d: v3.len(v3.sub(m.c, o.b.c)) })).sort(byD),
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
  }
  return { cols, items };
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
 * Returns a canvas 2r+1 square, the world centered on it. key: kept and repainted only when it changes.
 */
export function paintBall(b, sysSeed, r, cam, light, amb = 0.4, key = null) {
  const id = `${b.id}:${r}`;
  const got = balls.get(id);
  if (got && key && got.key === key) return got.canvas;
  const n = 2 * r + 1, cv = got && got.canvas.width === n ? got.canvas : makeCanvas(n, n), cx = cv.getContext('2d');
  // (its texture if it's built; else, while it's built between frames, the ball in its palette's color, painted again
  // next time whatever the key)
  const img = cx.createImageData(n, n), d = img.data, sim = b.b || b, tex = bodyTextureLater(sim, sysSeed);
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
  for (let j = 0; j < n; j++) {
    const dy = (r - j) / (r + 0.5);
    for (let i = 0; i < n; i++) {
      const dx = (i - r) / (r + 0.5), q = dx * dx + dy * dy;
      if (q > 1) continue;
      const nz = Math.sqrt(1 - q);
      const a = A[0] * dx + A[1] * dy + A[2] * nz, e1 = E1[0] * dx + E1[1] * dy + E1[2] * nz, e2 = E2[0] * dx + E2[1] * dy + E2[2] * nz;
      const lat = Math.asin(Math.max(-1, Math.min(1, a))), lon = Math.atan2(e2, e1);
      const fu = Math.floor((((lon / (Math.PI * 2)) * TEX_W) % TEX_W + TEX_W) % TEX_W), fv = Math.max(0, Math.min(TEX_H - 1, Math.floor((lat / Math.PI + 0.5) * (TEX_H - 1))));
      const t = (fv * TEX_W + fu) * 3;
      let c0 = flat ? flat[0] : tex.data[t], c1 = flat ? flat[1] : tex.data[t + 1], c2 = flat ? flat[2] : tex.data[t + 2];
      if (tex && tex.clouds) { const k = tex.clouds[fv * TEX_W + fu] / 255; c0 += (CC[0] - c0) * k; c1 += (CC[1] - c1) * k; c2 += (CC[2] - c2) * k; }
      const lam = Lr * dx + Lu * dy + Lb * nz, sh = amb + (1 - amb) * clamp01(lam * 1.05 + 0.05);
      let o0 = c0 * sh, o1 = c1 * sh, o2 = c2 * sh;
      if (thick) { const k = Math.pow(1 - nz, 3) * rimK; o0 += (rim[0] - o0) * k; o1 += (rim[1] - o1) * k; o2 += (rim[2] - o2) * k; }
      const o = (j * n + i) * 4;
      d[o] = o0; d[o + 1] = o1; d[o + 2] = o2; d[o + 3] = q > 0.94 ? 200 : 255;
    }
  }
  cx.putImageData(img, 0, 0);
  balls.set(id, { key: tex ? key : null, canvas: cv });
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
 * 2 ext + 1 square, the world's middle at its center.
 */
export function paintRings(b, sysSeed, Rpx, cam, light, sq, unsq, front, key = null) {
  const G = ringGeom(b.b || b, sysSeed), ext = Math.ceil(Rpx * sq(G.outer)) + 1, n = ext * 2 + 1;
  const id = `${b.id}:${front ? 1 : 0}`, got = ringsKept.get(id);
  if (got && key && got.key === `${key}:${Rpx}`) return got.out;
  const cv = got && got.out.canvas.width === n ? got.out.canvas : makeCanvas(n, n), g = cv.getContext('2d');
  const img = g.createImageData(n, n), d = img.data, ax = b.axis || [0, 0, 1];
  // edge on, the sheet is a line: tipped a hair so it still shows
  let fA = v3.dot(cam.f, ax);
  if (Math.abs(fA) < 0.02) fA = fA < 0 ? -0.02 : 0.02;
  const rA = v3.dot(cam.r, ax), uA = v3.dot(cam.u, ax), L = v3.norm(light), lit0 = 0.62 + 0.38 * Math.abs(v3.dot(L, ax)); // (a touch brighter than the flight's: no glare to see it by)
  const tint = G.tint;
  for (let j = 0; j < n; j++) {
    const sy = ext - j;
    for (let i = 0; i < n; i++) {
      const sx = i - ext, t = -(sx * rA + sy * uA) / fA;
      if ((t < 0) !== front) continue; // (t along the camera's look: before the middle, it's the near half)
      const q = v3.add(v3.add(v3.mul(cam.r, sx), v3.mul(cam.u, sy)), v3.mul(cam.f, t)), s = v3.len(q) / Rpx;
      const k = unsq(s);
      if (!(k > G.inner && k < G.outer)) continue;
      const pp = 1 / (Rpx * Math.max(0.1, Math.abs(fA))); // (how many radii a pixel spans there)
      const ra = ringProfile(G, k, pp) * 0.9 * ringletK(G, k, pp), tc = G.bands ? ringTintAt(G, k) : tint;
      // the world's shadow: the point, in radii, on the far side of the world from the star and within its radius of the line
      const P = v3.mul(q, k / (s * Rpx)), along = v3.dot(P, L);
      const lit = along < 0 && v3.len(v3.sub(P, v3.mul(L, along))) < 1 ? 0.18 : lit0;
      const o = (j * n + i) * 4;
      d[o] = tc[0] * lit; d[o + 1] = tc[1] * lit; d[o + 2] = tc[2] * lit; d[o + 3] = Math.round(255 * ra);
    }
  }
  g.putImageData(img, 0, 0);
  const out = { canvas: cv, ext };
  ringsKept.set(id, { key: `${key}:${Rpx}`, out });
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
function roof(ctx, x, y, c = SETTLE_C, a = 1) { icon(ctx, PORT_ICONS.settlement, x, y, c, a); }
/** A station's icon, by its type (the drum's when it hasn't one). */
function portIcon(ctx, x, y, c = PORT_C, a = 1, type = 'drum') { icon(ctx, PORT_ICONS[type] || PORT_ICONS.drum, x, y, c, a); }
function corners(ctx, x, y, s, c) {
  // (the arms longer round something big, so they read as brackets and not as dots)
  const L = Math.max(2, Math.min(7, Math.round(s / 9)));
  for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { rect(ctx, c, x + dx * s - (dx > 0 ? L - 1 : 0), y + dy * s, L, 1); rect(ctx, c, x + dx * s, y + dy * s - (dy > 0 ? L - 1 : 0), 1, L); }
}
/** A world's size on the schematic, from its radius: 2 px for the smallest moons up to 9 for the giants. */
export const mapRadius = (Rkm, moon = false) => Math.max(moon ? 1 : 2, Math.min(moon ? 4 : 9, Math.round((moon ? 0.6 : 1.2) + Math.log2(Math.max(1, Rkm / (moon ? 400 : 1000))) * (moon ? 0.9 : 1.4))));

/**
 * The schematic. map: { scene, texSeed, t, marks: [{ p }] (mission goals, world), ship: { p } | null, bookmarked (ids),
 * describe(item) -> lines, other (another system's: nothing of yours there), counts }; ui: { sel, scroll }; target: an id.
 * size: the UI layer's { w, h } (else 320 × 180). Returns the items, each left with its place on screen (at).
 */
export function drawSystemMap(ctx, map, ui, target, size = null) {
  const W = size ? size.w : 320, H = size ? size.h : 180, SX = W - 320, MW = W - 108;
  const { scene } = map, t = map.t || 0;
  rect(ctx, [2, 4, 8], 0, 0, W, H, 0.95);
  const tree = map.tree || systemTree(scene, map.known || null), items = tree.items;
  ui.sel = Math.max(0, Math.min(items.length - 1, ui.sel ?? 0));
  const sel = items[ui.sel];
  // the chart laid out first as a chart of its own (zoomed: ui.czoom spreads it and grows the worlds), then moved as the
  // pilot has moved it (dragged, the stick), or so the pick stays in view (ui.follow, as the keys step); centered at first
  const z = Math.max(0.6, Math.min(3, ui.czoom || 1)), zr = Math.min(z, 2.4), nCols = tree.cols.length - 1;
  const starR = Math.round(Math.min(40, 16 * z)), x0 = starR + Math.round(30 * z), viewTop = 22, viewBot = H - 34;
  const step = Math.round(Math.max(17, Math.min(34, Math.floor((MW - 70) / Math.max(1, nCols)))) * z);
  // each column as wide as the names hanging off its stem need (a moon's branch of stations most), at least a step
  // a port by the first word of its name (Varga Port: VARGA), or its whole name where another port's starts the same
  const firstOf = (it) => String(it.name).split(' ')[0].toUpperCase(), seen = new Map();
  for (const it of items) if (it.port || it.kind === 'station' || it.kind === 'settlement') seen.set(firstOf(it), (seen.get(firstOf(it)) || 0) + 1);
  const nameOf = (it) => (it.kind === 'moon' ? shortName((it.host || {}).name || '', it.name).toUpperCase() : it.grouped ? String(it.name).toUpperCase() : seen.get(firstOf(it)) > 1 ? String(it.name).toUpperCase().slice(0, 18) : firstOf(it));
  const labelW = (it) => textWidth(nameOf(it));
  // a moon's branch turns south just past the moon's name (its stub running through it); its stations a tick further on
  const moonR = (m) => Math.max(1, Math.round(mapRadius(m.b.R, true) * zr));
  const branchX = (m) => Math.max(Math.round(10 * zr), moonR(m) + 5 + labelW(m) + 3);
  const offOf = (k) => (k.side === 2 ? branchX(k.host) + Math.round(8 * z) : k.side ? branchX(k.host) + Math.round(4 * z) : 0); // (one station: just past the moon's name too)
  const xs = [0, x0];
  for (let ci = 1; ci < tree.cols.length; ci++) {
    const c = tree.cols[ci];
    let need = step;
    if (c.kind === 'world' || c.kind === 'belt') for (const k of c.kids) {
      const off = offOf(k), r = k.b ? moonR(k) : 2;
      need = Math.max(need, off + r + 5 + labelW(k) + Math.round(8 * z));
    }
    c.w = need;
    xs.push(xs[ci] + need);
  }
  const colX = (c) => xs[c];
  let bottom = starR + 10;
  for (const c of tree.cols) {
    if (c.kind === 'star') {
      c.item.at = [0, 0]; c.item.r = starR;
      for (const k of c.kids) { k.r = Math.round(5 * zr); k.at = [Math.round(14 * z), starR + Math.round(30 * z)]; bottom = Math.max(bottom, k.at[1] + 12); }
      continue;
    }
    const x = colX(tree.cols.indexOf(c));
    let r;
    if (c.kind === 'belt') { c.at = [x, 0]; c.item.at = [x, 0]; c.item.r = Math.round(4 * zr); if (!c.kids.length) continue; r = Math.round(8 * zr); } // (its rubble, and what's in it below)
    else { r = Math.max(2, Math.round(mapRadius(c.item.b.R) * zr)); c.item.at = [x, 0]; c.item.r = r; }
    let y = r + Math.round(8 * z);
    let lastRow = 0;
    for (const k of c.kids) {
      if (k.row !== lastRow) { y += lastRow === 0 ? Math.round(4 * z) : Math.round(13 * z); lastRow = k.row; }
      const mr = k.b ? Math.max(1, Math.round(mapRadius(k.b.R, true) * zr)) : 2;
      k.r = mr;
      k.off = offOf(k); // (a branch's ports off it, right of where it runs)
      k.at = [x + k.off, y];
      bottom = Math.max(bottom, y + mr + 6);
    }
  }
  const left = -starR - 6, right = nCols ? colX(nCols) + 30 : 60, top = -starR - 14;
  let px0 = ui.scroll, py0 = ui.panY;
  if (px0 == null || py0 == null) {
    // first look: the whole chart centered in the view (too wide for it, from the star's side)
    const vw = MW - 8, vh = viewBot - viewTop;
    px0 = right - left <= vw ? (left + right) / 2 - MW / 2 : left - 6;
    py0 = bottom - top <= vh ? (top + bottom) / 2 - (viewTop + viewBot) / 2 : top - viewTop;
  } else if (ui.follow !== false && sel && sel.at) {
    const [sx, sy] = sel.at, sr = (sel.r || 4) + 6;
    if (sx + sr - px0 > MW - 8) px0 = sx + sr - (MW - 8);
    if (sx - sr - px0 < 4) px0 = sx - sr - 4;
    if (sy + sr - py0 > viewBot) py0 = sy + sr - viewBot;
    if (sy - sr - py0 < viewTop) py0 = sy - sr - viewTop;
  }
  // (as far as brings any part of the chart to the middle of the view, and no farther)
  px0 = Math.max(left - MW / 2, Math.min(right - MW / 2, px0));
  py0 = Math.max(top - (viewBot - viewTop) / 2, Math.min(bottom - (viewTop + viewBot) / 2, py0));
  ui.scroll = px0; ui.panY = py0;
  for (const it of items) if (it.at) it.at = [it.at[0] - px0, it.at[1] - py0];
  for (const c of tree.cols) if (c.kind === 'belt') c.at = [c.at[0] - px0, c.at[1] - py0];
  const ox = -px0, spineY = -py0;
  ctx.save(); ctx.beginPath(); ctx.rect(0, 14, MW, H - 32); ctx.clip();
  // a faint grid behind it all, moving with the chart
  {
    const g = Math.max(8, Math.round(20 * z)), gx = ((ox % g) + g) % g, gy = ((spineY % g) + g) % g;
    for (let x = gx; x < MW; x += g) rect(ctx, [40, 70, 80], Math.round(x), 14, 1, H - 32, 0.12);
    for (let y = gy; y < H; y += g) rect(ctx, [40, 70, 80], 0, Math.round(y), MW, 1, 0.12);
  }
  // the star, whole, and its glow; a companion below it
  const starC = hex(scene.star.b.color || '#ffffff'), [sx0, sy0] = tree.cols[0].item.at;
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
    for (let y = sy0 + starR + 2; y < cyp - k.r - 2; y += 3) px(ctx, DIM, cxp, y, 0.6);
    ctx.fillStyle = `rgb(${(COMP_C[k.comp.cls] || [255, 190, 150]).join(',')})`; ctx.beginPath(); ctx.arc(cxp, cyp, k.r, 0, Math.PI * 2); ctx.fill();
    text(ctx, `${k.comp.cls}`, cxp + k.r + 3, cyp - 2, DIM);
  }
  // the line out through the worlds, and each world's stem down through what hangs off it
  const lastX = tree.cols.length > 1 ? colX(tree.cols.length - 1) + ox : sx0 + starR;
  rect(ctx, LINE_C, Math.round(sx0 + starR), spineY, Math.max(0, Math.round(lastX - sx0 - starR)), 1, 0.9);
  for (const c of tree.cols) {
    if (c.kind === 'belt') {
      // a belt: a scatter of rubble across the line
      const [x, y] = c.at;
      for (let k = 0; k < 14 + Math.round(10 * zr); k++) px(ctx, [150, 140, 120], x + (hash(k, 1, 7) - 0.5) * 5 * zr, y + (hash(k, 2, 7) - 0.5) * 16 * zr, 0.8);
      if (!c.kids.length) continue; // (else its stem down through the small bodies in it, as a world's)
    }
    if (!c.kids.length) continue;
    const [x] = c.item.at, onStem = c.kids.filter((k) => !k.side), yEnd = (onStem.length ? onStem[onStem.length - 1] : c.kids[c.kids.length - 1]).at[1];
    rect(ctx, LINE_C, x, spineY + c.item.r + 2, 1, yEnd - spineY - c.item.r - 2, 0.9);
    for (const k of c.kids) {
      if (k.side !== 1) continue;
      // a moon's one station: the stub out to it, broken where the moon's name sits on it
      const m = k.host, l1 = x + (m.r || 2) + 4 + labelW(m) + 2;
      rect(ctx, LINE_C, x + (m.r || 2) + 2, k.at[1], 1, 1, 0.9);
      rect(ctx, LINE_C, l1, k.at[1], Math.max(1, k.at[0] - (k.r || 2) - 2 - l1), 1, 0.9);
    }
    for (const m of c.kids) {
      const br = c.kids.filter((k) => k.side === 2 && k.host === m);
      if (!br.length) continue;
      // out to the right of the moon, then south past each of its stations, a tick off to each
      const bx = x + branchX(m), my = m.at[1], yLast = br[br.length - 1].at[1], l0 = x + (m.r || 2) + 4, l1 = l0 + labelW(m) + 2;
      rect(ctx, LINE_C, x + (m.r || 2) + 2, my, 1, 1, 0.9); // (the stub, broken where the moon's name sits on it)
      rect(ctx, LINE_C, l1, my, Math.max(1, bx - l1), 1, 0.9);
      rect(ctx, LINE_C, bx, my, 1, yLast - my + 1, 0.9);
      for (const k of br) rect(ctx, LINE_C, bx + 1, k.at[1], Math.max(1, k.at[0] - bx - 4), 1, 0.9);
    }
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
      if (it.landable) landRing(ctx, x, y, r, it.kind === 'moon' ? 0.65 : 0.9, it.kind === 'moon');
      if (it.populated) peopleRing(ctx, x, y, r + (it.landable ? 2 : 0), FACTION_C[it.faction] || [200, 200, 200], t + it.col);
    } else if (it.kind === 'station') portIcon(ctx, x, y, PORT_C, 1, it.st ? it.st.type : scene.station && scene.station.type);
    else if (it.kind === 'settlement') roof(ctx, x, y);
  }
  // names: each world's (its letter) over it; each moon's and port's beside it
  for (const it of items) {
    if (!it.at || it.kind === 'star' || it.kind === 'companion') continue;
    const [x, y] = it.at, on = it === sel;
    if (it.kind === 'belt') { const l = it.belt.short || 'BELT'; text(ctx, l, Math.round(x - textWidth(l) / 2), y - Math.round(12 * zr) - 6, on ? WHITE : [140, 130, 110]); continue; }
    if (it.kind === 'planet' && !it.grouped) { const l = cut(shortName(scene.sys.name, it.name).toUpperCase(), Math.max(2, Math.floor((step - 2) / 4))); text(ctx, l, Math.round(x - textWidth(l) / 2), y - it.r - (it.populated || it.landable ? 15 : 9), on ? WHITE : [130, 165, 150]); continue; }
    const l = nameOf(it);
    const lx = x + (it.r || 2) + (it.landable ? 5 : 4), cw = (tree.cols[it.col] && tree.cols[it.col].w) || step, room = Math.max(1, Math.floor((cw - (lx - x) - (it.off || 0) - 4) / 4)); // (kept short of the next column)
    text(ctx, cut(l, room), lx, y - 2, on ? WHITE : it.kind === 'moon' ? [110, 140, 130] : it.kind === 'station' ? [160, 175, 170] : [180, 150, 100]);
  }
  text(ctx, scene.star.b.cls || '', Math.round(sx0 - textWidth(scene.star.b.cls || '') / 2), Math.round(sy0 + starR + 3), DIM);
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
    map.describe(sel).forEach((l, i) => { for (const s of wrap(l, 24)) { if (yy > H - 26) return; text(ctx, s.toUpperCase(), 218 + SX, yy, i === 0 ? AMBER : i === 1 ? WHITE : DIM); yy += 7; } if (i === 1) yy += 2; });
    if (sel.b && sel.kind !== 'star' && sel.kind !== 'companion' && yy < H - 30) text(ctx, map.zoomKey ? `${map.zoomKey}: ZOOM IN` : 'SPACE: ZOOM IN', 218 + SX, H - 24, LAND_C);
  }
  text(ctx, sep(map.hint || 'ARROWS PICK  SPACE ZOOM IN  ENTER TARGET  B BOOKMARK  2 CLOSE'), 4, H - 9, DIM);
  return items;
}

/**
 * A world in focus: its ball in the middle, turned as ui.focus has it ({ id, yaw, pitch, zoom, pick }), lit from its
 * star; its axis through the poles, the equator as a ring; round it the orbits of its station and its moons with each
 * where it is now, and the arc of its own orbit; its settlements on the ground where they stand. Whatever passes behind
 * the world is drawn before it and whatever passes in front after it, and the names over all. A selector floats over
 * the pick (the world itself, a settlement, the station, a moon), and the panel says what that is. map as for
 * drawSystemMap, plus charted (resolved, mapped by id). Returns the things that can be picked, in the order they're
 * stepped through: [{ id, kind ('world' | 'settlement' | 'station' | 'moon'), name, at, hidden, dir (world, from the
 * world's middle), item (as the map's items are, for the panels) }]. With ui.focus.seek set and the pick round the far
 * side, ui.focus.seekTo is left with the yaw and pitch that would bring it round.
 */
/** Your own marker's color on the maps: a pale cyan, apart from the ports' and the settlements'. */
const YOU_C = [190, 255, 235];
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
  const Rpx = Math.max(8, Math.round(Math.min(70, fit * (F.zoom || 1))));
  const toScreen = (p, k = null) => {
    // p: world km from the world's middle; k: its distance in radii as shown (else from p)
    const d = v3.len(p) || 1, s = Rpx * (k != null ? k : squeeze(d / b.R)), q = v3.mul(p, s / d);
    return { x: cx + v3.dot(q, r), y: cy - v3.dot(q, u), z: -v3.dot(q, f) };
  };
  const hidden = (q) => q.z < 0 && Math.hypot(q.x - cx, q.y - cy) < Rpx + 0.5;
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
      pts.push({ x: cx + v3.dot(q, r), y: cy - v3.dot(q, u), z: -v3.dot(q, f) });
    }
    rings.push({ pts, c: [90, 110, 160], a: 0.55, dash: 1 });
    const tip = toScreen(v3.mul(dir, b.R), 2.4);
    if (!hidden(tip)) label(`TO ${shortName(scene.sys.name, parent.name).toUpperCase() || 'STAR'}`.slice(0, 16), tip.x + 3, tip.y - 3, [90, 110, 160], false, 0.85);
  }
  // the orbits of its moons and its station, in the plane they turn in, each where it is now
  const circle = (rad, z = 0) => Array.from({ length: 73 }, (_, i) => { const a = (i / 72) * Math.PI * 2; return toScreen([Math.cos(a) * rad, Math.sin(a) * rad, z]); });
  const things = [{ id: b.id, kind: 'world', name: b.name, at: [cx, cy], r: Rpx, hidden: false, dir: null, item: { id: b.id, name: b.name, b, kind: b.kind === 'moon' ? 'moon' : 'planet' } }];
  const behind = [], front = [];
  for (const base of bases) {
    const n = rotate(base.nb, b.axis || [0, 0, 1], b.spin || 0), q = toScreen(v3.mul(n, b.R), 1);
    things.push({ id: base.id, kind: 'settlement', name: base.name, at: [q.x, q.y], hidden: q.z < 0, dir: n, item: { id: base.id, name: base.name, port: true, base: true, kind: 'settlement' } });
  }
  // an aerostat high in its air (Sagan Spire, over Mavis 1102), over the clouds where it holds station
  for (const sp of aerostatsOf(scene)) {
    if (sp.body !== b) continue;
    const n = rotate(v3.norm(sp.P), b.axis || [0, 0, 1], b.spin || 0), q = toScreen(v3.mul(n, b.R + sp.altKm), 1);
    things.push({ id: `spire:${sp.id}`, kind: 'aerostat', name: sp.name, at: [q.x, q.y], hidden: q.z < 0, dir: n, item: { id: `spire:${sp.id}`, name: sp.name, kind: 'aerostat' } });
  }
  for (const st of sts) {
    const rad = Math.hypot(st.off[0], st.off[1]), sid = stationKey(scene, st);
    rings.push({ pts: circle(rad, st.off[2]), c: [200, 210, 220], a: 0.45 });
    const q = toScreen(st.off);
    (q.z < 0 ? behind : front).push(() => { if (!hidden(q)) portIcon(ctx, q.x, q.y, PORT_C, 1, st.type); });
    if (!hidden(q)) label(String(st.name).toUpperCase().slice(0, 18), q.x + 6, q.y - 2, target === sid ? AMBER : [190, 200, 196], true);
    things.push({ id: sid, kind: 'station', name: st.name, at: [q.x, q.y], hidden: hidden(q), dir: v3.norm(st.off), item: { id: sid, name: st.name, port: true, kind: 'station' } });
  }
  for (const m of moons) {
    const off = v3.sub(m.c, b.c), small = m.b && m.b.minor && m.id !== target; // (a moonlet (Sol's): its dot only, unless it's the target)
    if (small) { /* (no orbit line, no name: Saturn's twenty would hide the world) */ } else if (m.orbit && m.b && m.b.period) {
      // its orbit as it is, in its own tilted plane; brighter ahead of it, the way it's going
      const q0 = orbitAngle(m, scene.mt || 0);
      rings.push({ pts: Array.from({ length: 97 }, (_, i) => toScreen(orbitOffset(m, 0, q0 + (i / 96) * Math.PI * 2))), c: [80, 160, 190], a: 0.5 });
      rings.push({ pts: Array.from({ length: 13 }, (_, i) => toScreen(orbitOffset(m, 0, q0 + (i / 12) * 0.55))), c: [150, 225, 245], a: 0.9 });
    } else rings.push({ pts: circle(Math.hypot(off[0], off[1])), c: [80, 160, 190], a: 0.5 });
    const q = toScreen(off), mr = Math.max(2, Math.min(5, Math.round(Rpx * 0.12 * Math.max(0.4, m.R / b.R) * 3)));
    (q.z < 0 ? behind : front).push(() => {
      if (hidden(q)) return;
      const cv = paintBall(m, map.texSeed, mr, cam, v3.mul(m.c, -1), 0.3, `${map.texSeed}:${mr}:f:${F.yaw.toFixed(2)}:${F.pitch.toFixed(2)}`);
      ctx.drawImage(cv, Math.round(q.x - mr), Math.round(q.y - mr));
    });
    if (!hidden(q) && !small) label(shortName(b.name, m.name).toUpperCase(), q.x + mr + 2, q.y - 2, m.id === target ? AMBER : [150, 185, 170]);
    things.push({ id: m.id, kind: 'moon', name: m.name, at: [q.x, q.y], hidden: hidden(q), dir: v3.norm(off), r: mr, item: { id: m.id, name: m.name, b: m, moonOf: b, kind: 'moon' } });
  }
  // the axis through the poles, the equator as a ring round it, rings if it has them
  const ax = b.axis || [0, 0, 1], e1 = (b.basis || [[1, 0, 0]])[0], e2 = v3.cross(ax, e1);
  rings.push({ pts: Array.from({ length: 97 }, (_, i) => { const a = (i / 96) * Math.PI * 2; return toScreen(v3.add(v3.mul(e1, Math.cos(a) * b.R), v3.mul(e2, Math.sin(a) * b.R)), 1.12); }), c: LAND_C, a: 0.8 });
  for (const [sgn, lab] of [[1, 'N'], [-1, 'S']]) {
    const pts = [1, 1.1, 1.2, 1.3, 1.4, 1.5].map((k) => toScreen(v3.mul(ax, sgn * b.R), k));
    rings.push({ pts, c: LAND_C, a: 0.9 });
    const p1 = pts[pts.length - 1];
    if (!hidden(p1)) label(lab, p1.x - 1 + Math.sign(p1.x - cx) * 3, p1.y - 3 + Math.sign(p1.y - cy) * 4, LAND_C, false, p1.z < 0 ? 0.6 : 1);
  }
  // behind the world, the world, in front of it (its rings too: the far half, then the near)
  const key = `${map.texSeed}:${Rpx}:${F.yaw.toFixed(3)}:${F.pitch.toFixed(3)}:${(b.spin || 0).toFixed(3)}`;
  const sheet = (front) => { if (!b.rings) return; const R = paintRings(b, map.texSeed, Rpx, cam, v3.mul(b.c, -1), squeeze, unsq, front, key); ctx.drawImage(R.canvas, cx - R.ext, cy - R.ext); };
  sheet(false);
  ringPass(false);
  for (const fn of behind) fn();
  ctx.drawImage(paintBall(b, map.texSeed, Rpx, cam, v3.mul(b.c, -1), 0.38, key), cx - Rpx, cy - Rpx);
  sheet(true);
  ringPass(true);
  for (const fn of front) fn();
  // its settlements, standing on the ground where they are (round the far side, not shown)
  for (const th of things) {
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
  if (target === b.id) corners(ctx, cx, cy, Rpx + 5, AMBER);
  // you, where you are over it (on it, or round it out to its farthest moon): small, in your own color. Zoomed out, a
  // pointer down to the spot; zoomed in, an arrowhead turned the way you're heading. Faded and set to one side where it
  // would sit on another icon, and round the far side, a faint caret at the edge in its direction.
  const you = map.ship && map.ship.p ? v3.sub(map.ship.p, b.c) : null;
  if (you && v3.len(you) < b.R * far * 1.2) {
    const q = toScreen(you), x = Math.round(q.x), y = Math.round(q.y);
    // (its pixels gathered, then laid on a thin dark backing so it reads over the orbit lines and the world)
    const pix = [], rect = (_c, _col, px, py, w, h, al = 1) => { for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) pix.push([Math.round(px) + i, Math.round(py) + j, al]); };
    if (hidden(q)) {
      const a2 = Math.atan2(q.y - cy, q.x - cx), ex = Math.round(cx + Math.cos(a2) * (Rpx + 3)), ey = Math.round(cy + Math.sin(a2) * (Rpx + 3));
      rect(ctx, YOU_C, ex, ey, 1, 1, 0.5); rect(ctx, YOU_C, ex + Math.round(Math.cos(a2 + 2.4) * 1.5), ey + Math.round(Math.sin(a2 + 2.4) * 1.5), 1, 1, 0.4); rect(ctx, YOU_C, ex + Math.round(Math.cos(a2 - 2.4) * 1.5), ey + Math.round(Math.sin(a2 - 2.4) * 1.5), 1, 1, 0.4);
    } else {
      const crowd = things.some((th) => th.kind !== 'world' && !th.hidden && Math.hypot(th.at[0] - x, th.at[1] - y) < 9), a = crowd ? 0.8 : 0.95;
      rect(ctx, YOU_C, x, y, 1, 1, a); // (the spot itself)
      if (Rpx < 40) {
        // a pointer over it: a small wedge, its tip a pixel above the spot (to its left if something's there already)
        const px0 = crowd ? x - 5 : x, py0 = crowd ? y - 2 : y - 2;
        for (let k = 0; k < 3; k++) rect(ctx, YOU_C, px0 - 2 + k, py0 - 3 + k, 5 - 2 * k, 1, a);
        if (crowd) rect(ctx, YOU_C, x - 3, y - 1, 2, 1, a * 0.6);
      } else {
        // an arrowhead the way you're heading, over the ground, a little above the spot
        const fw = map.ship.f || [1, 0, 0], hx = v3.dot(fw, r), hy = -v3.dot(fw, u), hl = Math.hypot(hx, hy) || 1, dx = hx / hl, dy = hy / hl;
        const ox = crowd ? x - 6 : x, oy = crowd ? y - 3 : y - 5;
        for (let k = -2; k <= 3; k++) rect(ctx, YOU_C, Math.round(ox + dx * k), Math.round(oy + dy * k), 1, 1, a);
        for (const s2 of [-1, 1]) for (let k = 1; k <= 2; k++) rect(ctx, YOU_C, Math.round(ox + dx * (3 - k) - dy * s2 * k), Math.round(oy + dy * (3 - k) + dx * s2 * k), 1, 1, a);
        if (!crowd) rect(ctx, YOU_C, x, y - 2, 1, 1, 0.5);
      }
      if (!crowd && Rpx >= 24) label('YOU', x + 4, y + 2, YOU_C, true, 0.85);
    }
    for (const [px, py, al] of pix) rectOf(ctx, [0, 0, 0], px - 1, py - 1, 3, 3, 0.35 * al);
    for (const [px, py, al] of pix) rectOf(ctx, YOU_C, px, py, 1, 1, al);
  }
  for (const L of labels) {
    if (L.bg) rect(ctx, [4, 8, 10], L.x - 1, L.y - 1, textWidth(L.s) + 2, 7, 0.75);
    text(ctx, L.s, L.x, L.y, L.c, L.a);
  }
  // the selector, floating over the pick (round the far side: the world turns to bring it round)
  const pick = things.find((th) => th.id === F.pick) || things[0];
  F.pick = pick.id;
  if (ui.cursorOn) { /* (the cursor's brackets are the selector) */ } else if (pick.kind === 'world') {
    const s = Rpx + 7 + Math.round(Math.sin(t * 3) * 1.5);
    corners(ctx, cx, cy, s, WHITE);
  } else if (!pick.hidden) {
    const x = Math.round(pick.at[0]), y = Math.round(pick.at[1]) - (pick.kind === 'settlement' ? 2 : 0), bob = Math.round(Math.sin(t * 3) * 1.5);
    corners(ctx, x, y, (pick.r || 3) + 4 + bob, WHITE);
    // a chevron over it, bobbing
    const ty = y - (pick.r || 3) - 11 + bob;
    for (let k = 0; k < 3; k++) rect(ctx, WHITE, x - 2 + k, ty + k, 5 - 2 * k, 1);
  }
  if (F.seek && pick.dir) {
    // round the far side: the yaw and pitch that face it (a settlement head on; what orbits, a little to the side)
    const d = pick.dir, yaw = Math.atan2(d[0], -d[1]) + (pick.kind === 'settlement' ? 0 : 0.55), pitch = pick.kind === 'settlement' ? Math.max(-1.2, Math.min(1.2, Math.asin(Math.max(-1, Math.min(1, d[2]))))) : F.pitch;
    F.seekTo = pick.hidden || pick.kind === 'settlement' ? { yaw, pitch } : null;
    if (!F.seekTo) F.seek = false;
  }
  ctx.restore();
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
    if (pick.kind === 'moon') text(ctx, `${map.zoomKey || 'SPACE'}: ZOOM TO IT`, 218 + SX, H - 24, LAND_C);
  }
  text(ctx, sep(map.hint || 'DRAG OR WASD TURN  Q/E PICK  WHEEL ZOOM  ENTER TARGET  ESC BACK'), 4, H - 9, DIM);
  return things;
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
  // draw them
  ctx.globalCompositeOperation = 'lighter';
  for (let r = 4; r > 0; r--) rect(ctx, starC, cx - r, cy - r, r * 2 + 1, r * 2 + 1, 0.12);
  ctx.globalCompositeOperation = 'source-over';
  rect(ctx, mix(starC, [255, 255, 255], 0.5), cx - 1, cy - 1, 3, 3);
  for (const it of items) {
    if (it.id === 'star') continue;
    const [x, y] = it.at;
    if (it.port) { const c = it.base ? AMBER : WHITE; if (it.base) { px(ctx, c, x, y); px(ctx, c, x - 1, y + 1); px(ctx, c, x + 1, y + 1); } else rect(ctx, c, x - 1, y - 1, 2, 2); continue; }
    const pal = typePalette(it.b.b), col = pal.a || pal.ocean || pal.base || [200, 200, 200];
    const s = it.moonOf ? 1 : it.b.R > 40000 ? 3 : it.b.R > 15000 ? 2 : 2;
    rect(ctx, col, Math.round(x - s / 2), Math.round(y - s / 2), s, s);
    if (it.b.rings && !it.moonOf) { rect(ctx, [200, 185, 160], Math.round(x - 3), Math.round(y), 7, 1, 0.6); }
    if (!it.moonOf) { const lab = it.name.split(' ').slice(-1)[0].toUpperCase(); text(ctx, lab, x + 4, y - 2, [100, 130, 120]); }
  }
  // bookmarked, a ribbon over it
  if (map.bookmarked) for (const it of items) if (map.bookmarked.has(it.id)) ribbon(ctx, it.at[0] - 1, it.at[1] - 8);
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
  if (!(ui.follow === false && o3.minD != null)) o3.minD = Math.max(sel && sel.b ? sel.R * 2.6 : 400, 40); // (held while the camera stays put)
  o3.maxD = wide ? 20000 * AU_KM : far * 6;
  o3.dist = Math.max(o3.minD, Math.min(o3.maxD, o3.dist));
  o3.pitch = Math.max(-1.45, Math.min(1.45, o3.pitch));
  const cp = Math.cos(o3.pitch), o = [cp * Math.sin(o3.yaw), -cp * Math.cos(o3.yaw), Math.sin(o3.pitch)];
  const C = v3.add(o3.at, v3.mul(o, o3.dist)), f = v3.mul(o, -1), r = v3.norm(v3.cross(f, [0, 0, 1])), u = v3.cross(r, f);
  const cx = Math.round(MW / 2), cy = Math.round((H - 14) / 2) + 8, FOC = H * 0.95;
  const proj = (p) => { const d = v3.sub(p, C), z = v3.dot(d, f); if (z <= o3.dist * 1e-3) return null; const s = FOC / z; return { x: cx + v3.dot(d, r) * s, y: cy - v3.dot(d, u) * s, z, s }; };
  const onScreen = (q, m = 0) => q && q.x > -m && q.x < MW + m && q.y > 14 - m && q.y < H - 18 + m;
  const loop = (pt, n, c, a) => { let prev = null; for (let i = 0; i <= n; i++) { const q = proj(pt(i / n)); if (q && prev && (onScreen(q, 40) || onScreen(prev, 40))) line(ctx, c, prev.x, prev.y, q.x, q.y, a); prev = q; } };
  ctx.save(); ctx.beginPath(); ctx.rect(0, 14, MW, H - 32); ctx.clip();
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
  draws.sort((a, b) => b.z - a.z);
  const labels = [];
  for (const { it, q, rp } of draws) {
    const x = Math.round(q.x), y = Math.round(q.y);
    if (it.kind === 'star') {
      const rr = Math.max(2, Math.min(150, Math.round(rp)));
      ctx.globalCompositeOperation = 'lighter';
      for (let g = 4; g > 0; g--) rect(ctx, hex(scene.star.b.color || '#ffffff'), x - rr - g * 2, y - rr - g * 2, (rr + g * 2) * 2 + 1, (rr + g * 2) * 2 + 1, 0.04);
      ctx.globalCompositeOperation = 'source-over';
      const cv = paintStar(scene.star, rr, t);
      ctx.drawImage(cv, x - rr, y - rr);
      labels.push([shortName(scene.sys.name, it.name).toUpperCase() || 'STAR', x + rr + 3, y - 3, [230, 220, 170]]);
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
  const sh = map.ship && proj(map.ship.p);
  if (onScreen(sh)) { const x = Math.round(sh.x), y = Math.round(sh.y); line(ctx, GREEN, x - 3, y + 2, x, y - 3); line(ctx, GREEN, x + 3, y + 2, x, y - 3); labels.push(['YOU', x + 5, y - 3, GREEN]); }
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
  text(ctx, `TO SCALE · CAMERA ${span} OUT`, 4, 10, DIM);
  box(ctx, 214 + SX, 14, 102, H - 30, 0.85);
  if (sel) {
    let yy = 18;
    (map.describe ? map.describe(sel) : [sel.name]).forEach((l, i) => { for (const s of wrap(l, 24)) { if (yy > H - 26) return; text(ctx, s.toUpperCase(), 218 + SX, yy, i === 0 ? AMBER : i === 1 ? WHITE : DIM); yy += 7; } if (i === 1) yy += 2; });
  }
  text(ctx, sep(map.hint || 'UP/DOWN PICK  DRAG OR WASD TURN  WHEEL ZOOM  SPACE INTO IT  ENTER TARGET  2 CLOSE'), 4, H - 8, DIM);
  return items;
}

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
    const l = cur.hold.action === 'clear' ? 'CLEARING' : 'PLOTTING';
    text(ctx, l, Math.round(x - textWidth(l) / 2), Math.round(y + R + 3), c);
  }
}
