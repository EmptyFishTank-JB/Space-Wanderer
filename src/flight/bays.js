// The drum's lifts and bays (drum2): each of the forty pads is an elevator platform. Between the hangar's wall (apothem 330) and the outer hull (900), under
// every pad, is a bay sized for the pad's class, closed by a hatch. A ship that sets down is carried down into its bay (about 11 s: the hatch opens, the pad goes
// down with the ship, the hatch closes above it); the docked menu opens there. On launch it plays in reverse. The ships of the pad board (padboard.js) do the same
// on their pads. Everything here is a pure function of a time (a lift's start, a visit's schedule), so there is nothing to step or save: a game saved while docked
// loads in the bay (placeOnPad), and the pad board's ships are where the clock says.
//
// What is drawn, each a model of the models pass in the pad's own frame (x along the station's axis, y across the face, z the pad's up):
//   the lift   the platform: deck, hazard border, edge lamps (the pad lights), number, size letter, chevron, the status post (green free, amber assigned, red taken)
//   the hatch  two leaves that close over the opening once the platform is down; hidden in the wall when it is open
//   the bay    the Blender room (src/models/hd/drum-bay-{s,m,l}.js), drawn for the pad being used; a plain box room until it has loaded
import { STATION, PADS, FACES, PAD_SIZES, stationFrame, fromStation, v3 } from './world3d.js';
import { GLYPHS } from '../render/gfx.js';
import { hdPolys } from '../models/index.js';

/** The lift's timeline (s): the hatch opens, the platform goes down (or up), the hatch closes. */
export const LIFT_T = { open: 2.5, move: 6, close: 2.5 };
export const LIFT_TOTAL = LIFT_T.open + LIFT_T.move + LIFT_T.close;
/** How the board's ships take their pad's lift: this long after touching down it starts down, and it is up this long before the ship leaves. */
export const NPC_LIFT = { after: 5, before: 4 };
export const COAMING = 3;
const smooth = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

/** How far the platform goes down (m): the bay's depth less the deck's rest. */
export const travelOf = (size) => STATION.bay.depth[size] - STATION.bay.deck;

/**
 * A lift `e` seconds into going down (dir 'down') or up: { depth (m below the pad's top), open (the hatch, 0 shut .. 1 open), moving, warn (the hazard lights), done }.
 * Going up is going down played backward.
 */
export function liftPose(size, dir, e) {
  const tr = travelOf(size), x = dir === 'up' ? LIFT_TOTAL - e : e, { open, move } = LIFT_T;
  const ee = Math.max(0, Math.min(LIFT_TOTAL, x));
  const hatch = ee < open ? smooth(ee / open) : ee < open + move ? 1 : 1 - smooth((ee - open - move) / LIFT_T.close);
  const depth = ee < open ? 0 : ee < open + move ? smooth((ee - open) / move) * tr : tr;
  const moving = e > 0 && e < LIFT_TOTAL;
  return { depth, open: hatch, moving, warn: moving, done: e >= LIFT_TOTAL, tr };
}
/** A lift at rest: up (the platform at the pad's top, the hatch open and stowed) or down (in the bay, the hatch shut). */
export const liftRest = (size, down) => ({ depth: down ? travelOf(size) : 0, open: down ? 0 : 1, moving: false, warn: false, done: true, tr: travelOf(size) });

/**
 * The player's lift: c.lift = { dir, t0 (the scene's time it began), pad, skip, then } from the craft. Its pose at scene time t; skipping jumps to the end.
 */
export function playerLift(c, t, size) {
  const L = c && c.lift;
  if (!L) return null;
  const e = L.skip ? LIFT_TOTAL : t - L.t0;
  return L.settled || e >= LIFT_TOTAL ? { ...liftRest(size, L.dir === 'down'), done: true } : liftPose(size, L.dir, Math.max(0, e));
}

/** A visiting ship's lift on its pad (padboard.js visit v: v.t.pad touchdown, v.t.out the start of its leaving), at the board's time T. */
export function visitLift(v, T, size) {
  const a = v.t.pad + NPC_LIFT.after, b = v.t.out - NPC_LIFT.before - LIFT_TOTAL;
  if (T < a) return liftRest(size, false);
  if (T < a + LIFT_TOTAL) return liftPose(size, 'down', T - a);
  if (T < b) return liftRest(size, true);
  if (T < b + LIFT_TOTAL) return liftPose(size, 'up', T - b);
  return liftRest(size, false);
}

// ───────── the platform and the hatch, as polygons of the models pass ─────────
const STATUS = { free: [90, 255, 140], assigned: [255, 200, 90], taken: [255, 90, 80] };
const BORDER = { S: 2.5, M: 4, L: 6 };
const liftCache = new Map(), leafCache = new Map(), bayCache = new Map();

/** A flat polygon in the lift's own frame: x along the axis, y across the face (the model's y is the pad's across axis turned over), h up; wound as given. */
const poly = (pts, n, c, kind, extra = null) => ({ pts, n, c, kind, ...(extra || {}) });
const rectAt = (x0, x1, y0, y1, h) => [[x0, -y0, h], [x1, -y0, h], [x1, -y1, h], [x0, -y1, h]];

/** A pad's platform: { status: 'free' | 'assigned' | 'taken' } picks the post's lamp. Cached (the card keeps its baked mesh by the array). */
export function padLiftMesh(pad, status = 'free') {
  const key = `${pad.n}:${status}`;
  let out = liftCache.get(key);
  if (out) return out;
  out = [];
  const { len, wid, size, n } = pad, hl = len / 2, hw = wid / 2, b = BORDER[size], U = [0, 0, 1];
  // the deck and its hazard border (lit by the pad's status: padring), a faint grid of seams, the edge lamps
  for (const [x0, x1, y0, y1] of [[-hl, hl, -hw, -hw + b], [-hl, hl, hw - b, hw], [-hl, -hl + b, -hw + b, hw - b], [hl - b, hl, -hw + b, hw - b]]) out.push(poly(rectAt(x0, x1, y0, y1, 0.25), U, [200, 160, 60], 'int', { tag: 'padring', pad: n }));
  out.push(poly(rectAt(-hl + b, hl - b, -hw + b, hw - b, 0.2), U, [58, 62, 70], 'int'));
  const seam = size === 'L' ? 14 : size === 'M' ? 10 : 8;
  for (let x = -hl + b + seam; x < hl - b - 0.5; x += seam) out.push(poly(rectAt(x - 0.12, x + 0.12, -hw + b, hw - b, 0.22), U, [74, 78, 88], 'int'));
  for (let y = -hw + b + seam; y < hw - b - 0.5; y += seam) out.push(poly(rectAt(-hl + b, hl - b, y - 0.12, y + 0.12, 0.22), U, [74, 78, 88], 'int'));
  const nl = size === 'S' ? 3 : size === 'M' ? 5 : 8;
  const lampAt = (x, y, k) => out.push(poly(rectAt(x - 1.5, x + 1.5, y - 1.5, y + 1.5, 0.3), U, [255, 170, 60], 'lamp', { tag: 'padlight', pad: n, i: k }));
  for (let k = 0; k < nl; k++) { const x = -hl + b / 2 + ((len - b) * k) / (nl - 1); lampAt(x, -hw + b / 2, k * 2); lampAt(x, hw - b / 2, k * 2 + 1); }
  // the chevron toward the slot and the label, painted to read flying in
  const cw = Math.min(hw * 0.5, 14), cx = hl - b - cw - 2;
  for (const s2 of [-1, 1]) out.push(poly([[cx, 0, 0.23], [cx + cw * 0.7, 0, 0.23], [cx, -s2 * cw, 0.23], [cx - cw * 0.5, -s2 * cw, 0.23]], U, [230, 230, 220], 'int'));
  const label = `${size}${n}`, cell = size === 'S' ? 2.2 : size === 'M' ? 3.5 : 7;
  label.split('').forEach((d, di) => {
    const g = GLYPHS[d], w = (label.length * 4 - 1) * cell;
    if (!g) return;
    for (let i = 0; i < 15; i++) if (g[i] === '1') {
      const col = i % 3, row = Math.floor(i / 3), y0 = -w / 2 + (di * 4 + col + 1) * cell, x0 = -hl * 0.35 + row * cell;
      out.push(poly([[x0 - cell, -y0, 0.23], [x0, -y0, 0.23], [x0, -(y0 - cell), 0.23], [x0 - cell, -(y0 - cell), 0.23]], U, di === 0 ? [255, 200, 90] : [230, 230, 220], 'int'));
    }
  });
  // the platform's thickness: a skirt and an underside, so it is a slab going down the shaft, and the ram's collar beneath
  const T = 2.4, sk = [70, 74, 84];
  out.push(poly([[-hl, hw, 0], [hl, hw, 0], [hl, hw, -T], [-hl, hw, -T]], [0, -1, 0], sk, 'int'), poly([[hl, -hw, 0], [-hl, -hw, 0], [-hl, -hw, -T], [hl, -hw, -T]], [0, 1, 0], sk, 'int'));
  out.push(poly([[hl, hw, 0], [hl, -hw, 0], [hl, -hw, -T], [hl, hw, -T]], [1, 0, 0], sk, 'int'), poly([[-hl, -hw, 0], [-hl, hw, 0], [-hl, hw, -T], [-hl, -hw, -T]], [-1, 0, 0], sk, 'int'));
  out.push(poly(rectAt(-hl, hl, -hw, hw, -T).reverse(), [0, 0, -1], [44, 48, 56], 'int'));
  for (const [x, y] of [[-hl * 0.6, -hw * 0.6], [hl * 0.6, -hw * 0.6], [-hl * 0.6, hw * 0.6], [hl * 0.6, hw * 0.6], [0, 0]]) {
    const r = size === 'S' ? 1.6 : 2.6;
    for (const [pts, nn] of [[[[x - r, -(y - r), -T], [x + r, -(y - r), -T], [x + r, -(y - r), -T - 5], [x - r, -(y - r), -T - 5]], [0, 1, 0]], [[[x + r, -(y + r), -T], [x - r, -(y + r), -T], [x - r, -(y + r), -T - 5], [x + r, -(y + r), -T - 5]], [0, -1, 0]],
      [[[x - r, -(y + r), -T], [x - r, -(y - r), -T], [x - r, -(y - r), -T - 5], [x - r, -(y + r), -T - 5]], [-1, 0, 0]], [[[x + r, -(y - r), -T], [x + r, -(y + r), -T], [x + r, -(y + r), -T - 5], [x + r, -(y - r), -T - 5]], [1, 0, 0]]]) out.push(poly(pts, nn, [54, 58, 66], 'int'));
  }
  // the status post at the nose: a small post with its lamp on top, green free, amber assigned, red taken
  const px = hl - b - 3.5, py = hw - b - 3.5, col = STATUS[status] || STATUS.free;
  for (const [pts, nn] of [[[[px - 1, -(py - 1), 0.2], [px + 1, -(py - 1), 0.2], [px + 1, -(py - 1), 6], [px - 1, -(py - 1), 6]], [0, 1, 0]], [[[px + 1, -(py + 1), 0.2], [px - 1, -(py + 1), 0.2], [px - 1, -(py + 1), 6], [px + 1, -(py + 1), 6]], [0, -1, 0]],
    [[[px - 1, -(py + 1), 0.2], [px - 1, -(py - 1), 0.2], [px - 1, -(py - 1), 6], [px - 1, -(py + 1), 6]], [-1, 0, 0]], [[[px + 1, -(py - 1), 0.2], [px + 1, -(py + 1), 0.2], [px + 1, -(py + 1), 6], [px + 1, -(py - 1), 6]], [1, 0, 0]]]) out.push(poly(pts, nn, [96, 100, 110], 'int'));
  out.push(poly(rectAt(px - 1.4, px + 1.4, py - 1.4, py + 1.4, 6.2), U, col, 'lamp'));
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) out.push(poly([[px + dx * 1.5 - (dy ? 1.2 : 0), -(py + dy * 1.5 - (dx ? 1.2 : 0)), 3.6], [px + dx * 1.5 + (dy ? 1.2 : 0), -(py + dy * 1.5 - (dx ? 1.2 : 0)), 3.6], [px + dx * 1.5 + (dy ? 1.2 : 0), -(py + dy * 1.5 + (dx ? 1.2 : 0)), 5.4], [px + dx * 1.5 - (dy ? 1.2 : 0), -(py + dy * 1.5 + (dx ? 1.2 : 0)), 5.4]], [dx, dy ? -dy : 0, 0], col, 'lamp'));
  liftCache.set(key, out);
  return out;
}

/** One leaf of a pad's hatch (the +x half: the other is the same turned half a turn about the pad's up): a slab just under the wall's plane. */
export function hatchLeafMesh(size) {
  let out = leafCache.get(size);
  if (out) return out;
  out = [];
  const { len, wid } = PAD_SIZES[size], hl = len / 2 + COAMING + 0.6, hw = wid / 2 + 0.6, z0 = -0.5, z1 = -1.8, U = [0, 0, 1], c = [66, 70, 80];
  const x0 = 0, x1 = hl;
  out.push(poly(rectAt(x0, x1, -hw, hw, z0), U, c, 'int'));
  out.push(poly(rectAt(x0, x0 + 1.6, -hw, hw, z0 + 0.02), U, [232, 188, 44], 'int'));
  for (let y = -hw + 4; y < hw - 2; y += 8) out.push(poly(rectAt(x0 + 4, x1 - 2, y - 0.2, y + 0.2, z0 + 0.02), U, [88, 92, 102], 'int'));
  for (const [pts, nn] of [[[[x0, hw, z0], [x1, hw, z0], [x1, hw, z1], [x0, hw, z1]], [0, -1, 0]], [[[x1, -hw, z0], [x0, -hw, z0], [x0, -hw, z1], [x1, -hw, z1]], [0, 1, 0]], [[[x1, hw, z0], [x1, -hw, z0], [x1, -hw, z1], [x1, hw, z1]], [1, 0, 0]], [[[x0, -hw, z0], [x0, hw, z0], [x0, hw, z1], [x0, -hw, z1]], [-1, 0, 0]]]) out.push(poly(pts, nn, [50, 54, 62], 'int'));
  out.push(poly(rectAt(x0, x1, -hw, hw, z1).reverse(), [0, 0, -1], [40, 44, 52], 'int'));
  leafCache.set(size, out);
  return out;
}

/** A plain box room for a bay while the built one has not loaded (and for the processor's list): the walls, floor, ceiling with its opening, a lamp strip. */
function plainBay(size) {
  const { len, wid } = PAD_SIZES[size], D = STATION.bay.depth[size], m = STATION.bay.margin, hx = len / 2 + m, hy = wid / 2 + m, zc = -3.5, zf = -D, out = [];
  const wall = (pts, n, c) => out.push(poly(pts.map(([x, y, z]) => [x, -y, z]), [n[0], -n[1], n[2]], c, 'ext'));
  wall([[-hx, -hy, zf], [hx, -hy, zf], [hx, -hy, zc], [-hx, -hy, zc]], [0, 1, 0], [104, 108, 118]);
  wall([[hx, hy, zf], [-hx, hy, zf], [-hx, hy, zc], [hx, hy, zc]], [0, -1, 0], [104, 108, 118]);
  wall([[-hx, hy, zf], [-hx, -hy, zf], [-hx, -hy, zc], [-hx, hy, zc]], [1, 0, 0], [92, 96, 106]);
  wall([[hx, -hy, zf], [hx, hy, zf], [hx, hy, zc], [hx, -hy, zc]], [-1, 0, 0], [92, 96, 106]);
  wall([[-hx, -hy, zf], [-hx, hy, zf], [hx, hy, zf], [hx, -hy, zf]], [0, 0, 1], [58, 62, 70]);
  const ox = len / 2 + 0.6, oy = wid / 2 + 0.6;
  for (const [x0, x1, y0, y1] of [[-hx, hx, -hy, -oy], [-hx, hx, oy, hy], [-hx, -ox, -oy, oy], [ox, hx, -oy, oy]]) wall([[x0, y1, zc], [x1, y1, zc], [x1, y0, zc], [x0, y0, zc]], [0, 0, -1], [62, 64, 72]);
  for (let i = 0; i < 5; i++) { const x = -hx * 0.7 + i * hx * 0.35; out.push(poly([[x - 3, hy - 1.2, zc - 4], [x + 3, hy - 1.2, zc - 4], [x + 3, hy - 1.2, zc - 6], [x - 3, hy - 1.2, zc - 6]], [0, -1, 0], [255, 246, 222], 'lamp')); }
  return out;
}

/** A bay's polygons: the Blender room (hd model drum-bay-s|m|l) once loaded, else the plain room. */
export function bayMesh(size) {
  const hd = hdPolys(`drum-bay-${size.toLowerCase()}`, 0);
  const key = hd ? 'hd' : 'plain';
  let e = bayCache.get(size);
  if (e && e.key === key) return e.polys;
  e = { key, polys: hd || plainBay(size) };
  bayCache.set(size, e);
  return e.polys;
}

// ───────── the models of the scene ─────────
const mapW = (fr, d) => v3.add(v3.add(v3.mul(fr.f, d[0]), v3.mul(fr.r, d[1])), v3.mul(fr.u, d[2]));
/** A pad's frame in the world, offset along its up (m): { p (km), f, r, u } for a model (r = f x u, the models' convention). */
export function padModelFrame(fr, pad, along = 0, flip = false) {
  const U = pad.up, x = flip ? [-1, 0, 0] : [1, 0, 0], f = mapW(fr, x), u = mapW(fr, U), r = v3.cross(f, u);
  return { p: fromStation(fr, [pad.c[0] + U[0] * along, pad.c[1] + U[1] * along, pad.c[2] + U[2] * along]), f, r, u };
}

/** Within this distance (km) of the station, the lifts, hatches and bays are drawn. */
export const DRAW_KM = 5;

/**
 * The lifts, hatches and bays for a scene at its time t: model entries (pilot.js models()): a platform for every pad (it is the pad), the hatch's leaves of a pad
 * whose lift is not wide open, and the bay of a pad being used (the player's while its platform is down, others' while their hatch is open).
 * o: { traffic (trafficAt's list), ship (the player's craft, docked or not), eye (the camera, km), T (the pad board's time) }.
 */
export function liftModels(scene, t, o = {}) {
  const st = scene.station;
  if (!st) return [];
  const fr = stationFrame(st, t);
  if (o.eye && v3.len(v3.sub(o.eye, fr.c)) > DRAW_KM) return [];
  const ship = o.ship, mine = ship && ship.mode === 'docked' && ship.dock ? ship.dock : null, out = [];
  const visits = new Map();
  for (const v of o.traffic || []) if (v.pad && v.lift) visits.set(v.pad, v);
  for (const pad of PADS) {
    const size = pad.size, lp = mine === pad.n && ship.lift ? playerLift(ship, t, size) : visits.has(pad.n) ? visits.get(pad.n).lift : liftRest(size, false);
    const rest = lp || liftRest(size, !!(mine === pad.n));
    const status = mine === pad.n ? 'taken' : visits.has(pad.n) ? (visits.get(pad.n).phase === 'docked' ? 'taken' : 'assigned') : (ship && ship.dock === pad.n ? 'assigned' : 'free');
    const base = { fr: { kind: 'station' }, amb: 0.8, sun: 0.2, pad: rest.moving || (ship && ship.dock === pad.n) ? pad.n : -1 };
    const hidden = rest.depth > 0 && rest.open < 0.02 && mine !== pad.n; // (another's platform, in its bay under a shut hatch: nothing to see)
    if (!hidden) out.push({ id: `lift:${pad.n}`, mesh: 'lift', polys: padLiftMesh(pad, status), polysLabel: `lift:${pad.n}:${status}`, ...padModelFrame(fr, pad, -rest.depth), ...base });
    if (rest.open < 0.999) {
      // the leaves: shut, they meet in the middle; open, each is out of the way under the wall (not drawn)
      const slide = (rest.open * (PAD_SIZES[size].len / 2 + COAMING + 2));
      out.push({ id: `hatch:${pad.n}:a`, mesh: 'hatch', polys: hatchLeafMesh(size), polysLabel: `hatch:${size}`, ...padModelFrame(fr, { ...pad, c: [pad.c[0] + slide, pad.c[1], pad.c[2]] }, 0, false), ...base });
      out.push({ id: `hatch:${pad.n}:b`, mesh: 'hatch', polys: hatchLeafMesh(size), polysLabel: `hatch:${size}`, ...padModelFrame(fr, { ...pad, c: [pad.c[0] - slide, pad.c[1], pad.c[2]] }, 0, true), ...base });
    }
    const showBay = (mine === pad.n && rest.depth > 0.2) || (rest.moving && rest.open > 0.02) || (rest.depth > 0 && rest.open > 0.02);
    if (showBay) out.push({ id: `bay:${pad.n}`, mesh: 'bay', polys: bayMesh(size), polysLabel: `bay:${size}:${bayCache.get(size).key}`, ...padModelFrame(fr, pad, 0), ...base, pad: -1 });
  }
  return out;
}

/** A pad's platform in the station's own frame (a lift's polygons carried back from its model frame): for the tests and any drawer that wants the pad where it stands. */
export function liftPolysInStation(pad, status = 'free') {
  const T = [0, pad.up[2], -pad.up[1]], at = ([x, y, h]) => [pad.c[0] + x + T[0] * -y + pad.up[0] * h, pad.c[1] + T[1] * -y + pad.up[1] * h, pad.c[2] + T[2] * -y + pad.up[2] * h];
  return padLiftMesh(pad, status).map((p) => ({ ...p, pts: p.pts.map(at), n: p.n ? [p.n[0], T[1] * -p.n[1] + pad.up[1] * p.n[2], T[2] * -p.n[1] + pad.up[2] * p.n[2]] : p.n }));
}

/** The pad-lift pose to give a craft (station frame, m): where its center is when its pad's platform is `depth` m down: the pad's rest point less depth along its up. */
export const lowered = (p, pad, depth) => [p[0] - pad.up[0] * depth, p[1] - pad.up[1] * depth, p[2] - pad.up[2] * depth];
export { FACES };
