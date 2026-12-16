// The Moon Pool Concourse (assets/concepts/concourses/water/platform-sub-pen.jpg, assets/concepts/docs/concepts-info-gemini.md "The Moonpool Quay"):
// the walkable inside of an ocean station (src/flight/oceanstation.js), on its waterline deck. A calm basin of the sea in the
// middle of it, open to the sky through the station's well, a quay of grated steel and concrete all round it with piers
// out into the water (after assets/concepts/interiors/moon-pool-base: an orange rail, ladders, cyan lights, planters, floodlights; a hover skiff at its berth, a clear launch edge, the future dive point); round the quay, through their own doors: a bar and
// travelers' lounge with a window onto the swell, the market and the contracts and racing terminals, the workshop with the
// outfitter's counter, a medbay, the cargo bay with its gantry, and the pad lobby, four blast doors, one to each pad.
//
// Built as the ring promenade and the Keel Gallery are (walk/promenade.js, walk/keel.js; assets/models/CONCOURSES.md's mesh
// interior form: rooms as floor outlines, portals as doorways, solid fittings as what you cannot walk through), the faces drawn
// from a small material atlas of its own. Its frame: x along the station's north, y along its west, z up from the quay floor,
// meters, the middle of the pool the origin. Pure: no DOM.
import { hash, strHash } from '../render/gfx.js';
import { materialSet, uvsOf, faceShade } from '../ships/materials.js';
import { normalOf } from '../ships/build.js';
import { timing } from './crowd.js';
import { alienOf, describe, speciesMix, fromMix, lookOf, SPECIES } from '../aliens/alien.js';
import { say } from '../aliens/speech.js';
import { pilotPerson, asPilotCrew } from './pilots.js';

/** The pool (m): its half sizes, the water's depth under the quay. */
export const POOL = { hx: 10, hy: 8, depth: 1.6 };
/**
 * The launch edge on the pool's west side (the way the cargo bay's doors face): its half width (m). FUTURE DIVE POINT: the pool is kept clear and open in front of it so that,
 * later, boats and the dive crews can go down into the sea from here (underwater exploration). There is no racing through the moon pool.
 */
export const DIVE = { half: 3.4, room: 'mp_quay_w' };
/** The water kept clear in front of the launch edge: nothing floats or is moored in it (x0, x1, y0, y1 in m). */
export const POOL_CLEAR = [-POOL.hx, POOL.hx, 0, POOL.hy];
/**
 * How far the pool's water rises over its mean level (m) for the sea's swell at the station (m, from flight/sea.js seaSample(...).h: the same swell the picture's sea has at the
 * station): the well is a damped column, a fifth of the open water's height and never more than 0.4 m, so the pier and the quay edge stay dry.
 */
export const tideOf = (h) => Math.max(-0.4, Math.min(0.4, (h || 0) * 0.2));
/** The rooms: floor rectangles [x0, x1, y0, y1], ceiling heights, names. */
export const ROOMS = {
  mp_quay_n: { r: [10, 14, -12, 12], h: 6.4, name: 'Moon pool quay', role: 'concourse', info: 'The quay along the pool\'s north side: grating over the sea, bollards, a lamp on every post. The bar and the market are off it.' },
  mp_quay_e: { r: [-10, 10, -12, -8], h: 6.4, name: 'Moon pool quay', role: 'concourse', info: 'The quay along the pool\'s east side. The pad lobby\'s door is at its middle.' },
  mp_quay_s: { r: [-14, -10, -12, 12], h: 6.4, name: 'Moon pool quay', role: 'concourse', info: 'The quay along the pool\'s south side, past the workshop and the medbay.' },
  mp_quay_w: { r: [-10, 10, 8, 12], h: 6.4, name: 'Moon pool quay', role: 'concourse', info: 'The quay along the pool\'s west side. The big doors at its middle are the cargo bay\'s.' },
  mp_bar: { r: [14, 26, 0, 12], h: 4.2, name: 'The Low Tide', role: 'bar', info: 'A long counter, a crew board, tables and a window onto the swell. The lounge is the end by the glass.' },
  mp_market: { r: [14, 26, -12, 0], h: 4.2, name: 'Market and contracts', role: 'office', info: 'The market stall, the contracts terminals and the racing hub\'s: the station\'s trade and its work.' },
  mp_work: { r: [-26, -14, -12, 0], h: 4.2, name: 'Workshop', role: 'workshop', info: 'A tool wall, a lift beam, an engine on a stand, and the outfitter\'s counter at the end.' },
  mp_med: { r: [-26, -14, 0, 12], h: 4.2, name: 'Medbay', role: 'medical', info: 'Two beds, a cabinet of everything, and a medic who has seen worse. Salt air gets in everywhere.' },
  mp_cargo: { r: [-10, 10, 12, 26], h: 6.6, name: 'Cargo bay', role: 'service', info: 'Containers stacked three high and a gantry on its rail overhead. The sea doors are shut.' },
  mp_gate: { r: [-10, 10, -26, -12], h: 4.6, name: 'Pad lobby', role: 'dock', info: 'Four blast doors, one to each of the station\'s pads. A screen lists the ships on them.' },
};
/** The doorways between rooms: [a, b, segment [[x, y], [x, y]], height]; the quay's four rooms are open to one another. */
const DOORS = [
  ['mp_quay_n', 'mp_quay_e', [[10, -12], [10, -8]], 6.4], ['mp_quay_e', 'mp_quay_s', [[-10, -12], [-10, -8]], 6.4],
  ['mp_quay_s', 'mp_quay_w', [[-10, 8], [-10, 12]], 6.4], ['mp_quay_w', 'mp_quay_n', [[10, 8], [10, 12]], 6.4],
  ['mp_quay_n', 'mp_bar', [[14, 4], [14, 7]], 3.2], ['mp_quay_n', 'mp_market', [[14, -7], [14, -4]], 3.2],
  ['mp_quay_s', 'mp_med', [[-14, 4], [-14, 7]], 3.2], ['mp_quay_s', 'mp_work', [[-14, -7], [-14, -4]], 3.2],
  ['mp_quay_w', 'mp_cargo', [[-2.4, 12], [2.4, 12]], 4.4], ['mp_quay_e', 'mp_gate', [[-2, -12], [2, -12]], 3.4],
];
/** Where the blast doors are on the lobby's far wall (x, m), by pad. */
export const BLAST_X = [-7.5, -2.5, 2.5, 7.5];
export const BLAST_Y = -26;
/** The places to stand and press E (m): kind, point. */
const SPOTS = {
  board: [24.0, -6.2], race: [24.0, -2.6], market: [18.6, -9.2], outfit: [-21.0, -9.2], crew: [24.2, 10.0], bar: [20.0, 7.9], med: [-20.0, 7.0],
};
/** Where you come in from pad n's blast door (m), the way you face (rad). */
export const moonpoolArrival = (n) => ({ x: BLAST_X[Math.max(0, Math.min(3, n - 1))], y: BLAST_Y + 1.6, yaw: Math.PI / 2 });

// ───── its finishes ─────
const tile = (w, h, f) => Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => f(x, y)).join(''));
const ATLAS = {
  panel: { tileMeters: 1.6, palette: { '.': '#7e8e96', '+': '#8c9ca4', '#': '#4f5d65', 'o': '#3c474e', 'r': '#9a7458' }, tile: tile(16, 16, (x, y) => (y === 0 || x === 0 ? '#' : (x === 2 || x === 13) && (y === 2 || y === 13) ? 'o' : x === 11 && y > 4 && y < 11 ? 'r' : (x * 5 + y * 3) % 17 === 0 ? '+' : '.')) },
  dado: { tileMeters: 1.2, palette: { '.': '#4f5a5e', '#': '#363e41', ':': '#5f6b6f', 'b': '#a46a34' }, tile: tile(16, 16, (x, y) => (y === 0 ? '#' : y === 14 || y === 15 ? 'b' : (x * 7 + y * 5) % 13 === 0 ? ':' : '.')) },
  hazard: { tileMeters: 0.8, palette: { 'y': '#d6b03a', 'k': '#262421', 'w': '#b59330' }, tile: tile(16, 16, (x, y) => (((x + y) >> 2) % 2 ? 'k' : (x + y) % 4 === 0 ? 'w' : 'y')) },
  floor: { tileMeters: 1.0, palette: { '.': '#3a3f42', '#': '#23272a', ':': '#565d61', 's': '#6e7578' }, tile: tile(16, 16, (x, y) => (x % 4 === 0 || y % 4 === 0 ? '#' : (x + y) % 5 === 0 ? ':' : '.')) },
  concrete: { tileMeters: 2.4, palette: { '.': '#8a8d8a', '#': '#656865', ':': '#9c9f9a', 'w': '#6d7578' }, tile: tile(16, 16, (x, y) => (x === 0 || y === 0 ? '#' : (x * 3 + y * 7) % 17 === 0 ? ':' : y > 11 && (x + y) % 3 === 0 ? 'w' : '.')) },
  ceiling: { tileMeters: 2, palette: { '.': '#2f3438', '#': '#1e2225', '+': '#444b50', 'p': '#6f5a42' }, tile: tile(16, 16, (x, y) => (x < 1 || y < 1 ? '#' : y === 8 && x > 1 ? 'p' : x === 1 || y === 1 ? '+' : '.')) },
  light: { tileMeters: 1, emissive: 0.9, palette: { 'w': '#ffeac0', 'y': '#f0cf8a' }, tile: tile(8, 4, (x, y) => (y === 0 || y === 3 ? 'y' : 'w')) },
  frame: { tileMeters: 1, palette: { '.': '#5b5f63', '#': '#3b3e42', '+': '#767b80' }, tile: tile(8, 8, (x) => (x === 0 ? '+' : x === 7 ? '#' : '.')) },
  gate: { tileMeters: 2.6, projection: 'fit', palette: { '.': '#6f777a', '#': '#2f3538', 'y': '#d6b03a', 'k': '#262421', 'o': '#8b9396', 'b': '#a34a3a' }, tile: tile(16, 24, (x, y) => (x === 7 || x === 8 ? '#' : y < 2 || y > 21 ? '#' : y >= 11 && y <= 13 ? (((x + y) >> 1) % 2 ? 'k' : 'y') : (x === 3 || x === 12) && y > 3 && y < 9 ? 'b' : (x + y) % 6 === 0 ? 'o' : '.')) },
  sign: { tileMeters: 1, projection: 'fit', emissive: 0.85, palette: { 'k': '#16120c', 'a': '#ffb347', 'd': '#7a5520' }, tile: tile(24, 8, (x, y) => (y === 0 || y === 7 ? 'd' : (y > 1 && y < 6 && x > 1 && x < 22 && (x % 3) !== 0 && (y % 2 || x % 4)) ? 'a' : 'k')) },
  screen: { tileMeters: 1, projection: 'fit', emissive: 0.8, palette: { 'k': '#0c1a1c', 't': '#59d4c6', 'd': '#2a6e68' }, tile: tile(16, 12, (x, y) => (y === 0 || y === 11 || x === 0 || x === 15 ? 'd' : y % 2 === 0 && x > 1 && x < 3 + ((x * 7 + y * 3) % 11) ? 't' : 'k')) },
  counter: { tileMeters: 1.2, palette: { '.': '#6a4b36', '-': '#7c5a42', '#': '#4a3426', 's': '#8a8d92' }, tile: tile(16, 16, (x, y) => (y >= 13 ? 's' : y === 0 ? '#' : (y * 5 + (x >> 2)) % 7 === 0 ? '-' : '.')) },
  top: { tileMeters: 1, palette: { '.': '#2e2f33', '+': '#4a4c51' }, tile: tile(8, 8, (x, y) => (y === 0 ? '+' : '.')) },
  bench: { tileMeters: 0.8, palette: { '.': '#8b6f4e', '#': '#5e4a33' }, tile: tile(8, 8, (x, y) => (y % 3 === 0 ? '#' : '.')) },
  water: { tileMeters: 2.2, emissive: 0.35, palette: { '.': '#1f6b7a', ':': '#2b8794', '#': '#17525e', 'w': '#6fc3c9' }, tile: tile(16, 16, (x, y) => ((x * 3 + y * 5) % 23 === 0 ? 'w' : (x + y * 2) % 9 === 0 ? ':' : (x * 2 + y) % 11 === 0 ? '#' : '.')) },
  crate: { tileMeters: 1.4, palette: { '.': '#a8683a', '#': '#6f4222', ':': '#c18150', 'g': '#4f7a70' }, tile: tile(16, 16, (x, y) => (x === 0 || y === 0 || x === 15 || y === 15 ? '#' : x === y || x === 15 - y ? ':' : '.')) },
  crateg: { tileMeters: 1.4, palette: { '.': '#4f7a70', '#': '#2f4c46', ':': '#6a9a8e' }, tile: tile(16, 16, (x, y) => (x === 0 || y === 0 || x === 15 || y === 15 ? '#' : y % 4 === 2 ? ':' : '.')) },
  craft: { tileMeters: 1.5, palette: { '.': '#c9a53a', '#': '#8a6c22', ':': '#e0c05a', 'g': '#5a666a' }, tile: tile(16, 16, (x, y) => (y === 0 ? '#' : (x * 5 + y * 3) % 19 === 0 ? ':' : y > 12 ? 'g' : '.')) },
  craftg: { tileMeters: 1.5, palette: { '.': '#9aa3a8', '#': '#5f686d', ':': '#b6bdc1', 'r': '#a05a46' }, tile: tile(16, 16, (x, y) => (y === 0 ? '#' : y > 12 ? 'r' : (x * 5 + y * 3) % 19 === 0 ? ':' : '.')) },
  med: { tileMeters: 1.6, palette: { '.': '#c4cdd0', '#': '#7e898c', 'g': '#4fa67a', ':': '#d6dde0' }, tile: tile(16, 16, (x, y) => (y === 0 || x === 0 ? '#' : (x > 5 && x < 10 && y > 2 && y < 13) || (y > 6 && y < 9 && x > 2 && x < 13) ? 'g' : (x * 3 + y) % 11 === 0 ? ':' : '.')) },
  steel: { tileMeters: 1, palette: { '.': '#6c7479', '#': '#444b50', '+': '#8a9298' }, tile: tile(8, 8, (x, y) => (x === 0 || y === 0 ? '#' : (x + y * 3) % 7 === 0 ? '+' : '.')) },
  rail: { tileMeters: 0.5, palette: { '.': '#d98a2b', '#': '#a3611a', ':': '#f0aa4a' }, tile: tile(8, 8, (x, y) => (y === 0 ? '#' : x === 3 && y < 4 ? ':' : '.')) },
  aqua: { tileMeters: 0.5, emissive: 0.95, palette: { 'a': '#7fe8ee', 'c': '#3fc4d0' }, tile: tile(8, 4, (x, y) => (y === 0 || y === 3 ? 'c' : 'a')) },
  foam: { tileMeters: 1.4, emissive: 0.5, palette: { '.': '#9fd3d6', 'w': '#e4f6f4', ':': '#6fb8bf' }, tile: tile(16, 16, (x, y) => ((x * 5 + y * 3) % 7 < 2 ? 'w' : (x + y) % 5 === 0 ? ':' : '.')) },
  planter: { tileMeters: 1, palette: { '.': '#5e666b', '#': '#3b4246', 'o': '#d98a2b' }, tile: tile(8, 8, (x, y) => (y === 0 ? 'o' : x === 0 || y === 7 ? '#' : '.')) },
  leaf: { tileMeters: 0.6, palette: { '.': '#3f7a3c', '#': '#27502a', ':': '#62a050', 'f': '#d65a6a' }, tile: tile(8, 8, (x, y) => ((x * 3 + y * 5) % 11 === 0 ? 'f' : (x + y * 2) % 4 === 0 ? ':' : (x * 2 + y) % 5 === 0 ? '#' : '.')) },
  pipe: { tileMeters: 0.7, palette: { '.': '#8a5a38', '#': '#5f3b22', ':': '#a8734a' }, tile: tile(8, 8, (x) => (x === 0 || x === 7 ? '#' : x === 2 ? ':' : '.')) },
};
const M = () => materialSet(ATLAS);

/**
 * The concourse as a layout for src/walk/world.js ({ name, mesh: { polys }, rooms, portals, solids, npcs, spots, ... }).
 * base: the ocean station (its name, id, faction). crew: who's looking for a berth today (from the crew board). sea(mt) (the swell's height at the station, m) and clock() (the mission
 * clock, s): the pool's water rises and falls with that swell (mesh.tide() is how much, for the renderer to lift group 'tide' by); with neither, it lies still.
 */
export function moonpoolLayout(base, seed = 0, { crew = [], sea = null, clock = null } = {}) {
  const mats = M(), polys = [];
  const mid3 = (pts) => pts.reduce((s, q) => [s[0] + q[0] / pts.length, s[1] + q[1] / pts.length, s[2] + q[2] / pts.length], [0, 0, 0]);
  const centerOf = (id) => { const r = ROOMS[id].r; return [(r[0] + r[1]) / 2, (r[2] + r[3]) / 2, ROOMS[id].h / 2]; };
  /** A face from points and a finish, turned toward `toward` (a point) or away from `away`; a flat one with neither shows from both sides. */
  const add = (m, pts, { shade, room, name, info, scale, tv, toward, away, cull = true, grp } = {}) => {
    let p = pts, n = normalOf(p);
    const mid = mid3(p);
    if (toward && n[0] * (toward[0] - mid[0]) + n[1] * (toward[1] - mid[1]) + n[2] * (toward[2] - mid[2]) < 0) { p = p.slice().reverse(); n = normalOf(p); }
    if (away && n[0] * (mid[0] - away[0]) + n[1] * (mid[1] - away[1]) + n[2] * (mid[2] - away[2]) < 0) { p = p.slice().reverse(); n = normalOf(p); }
    const mat = mats.get(m), f = { m, pts: p, tv, scale }, sh = shade ?? faceShade(n);
    polys.push({ pts: p, uv: uvsOf(f, mat), tex: mat.tex, sh, glow: mat.glow, c: mat.avg, kind: 'int', n: cull ? n : null, ln: n, mid, rad: Math.max(...p.map((q) => Math.hypot(q[0] - mid[0], q[1] - mid[1], q[2] - mid[2]))), room, name: name || ROOMS[room].name, info: info || '', ...(grp ? { grp, apts: p, amid: mid } : {}) });
  };
  /** A box (x0..x1, y0..y1, z0..z1) in a room, faces out; `topM` and `sideM` its top and sides' finish; `solid`: not walked through. */
  const solids = [];
  const box = (room, m, x0, x1, y0, y1, z0, z1, o = {}) => {
    const C = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], P = (x, y, z) => [x, y, z], opts = { room, away: C, ...o };
    add(o.topM || m, [P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], opts);
    const S = o.sideM || m;
    add(S, [P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)], opts); add(S, [P(x1, y1, z0), P(x0, y1, z0), P(x0, y1, z1), P(x1, y1, z1)], opts);
    add(S, [P(x0, y1, z0), P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1)], opts); add(S, [P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1)], opts);
  };
  const solid = (room, x0, x1, y0, y1, name) => solids.push({ room, x: [x0, x1], y: [y0, y1], name });

  // ── rooms: floor, overhead, light strips, and walls with their doors, windows and the pool's edge ──
  const rooms = [], portals = [];
  const doorsOf = (id) => DOORS.filter((d) => d[0] === id || d[1] === id);
  for (const [id, R] of Object.entries(ROOMS)) {
    const [x0, x1, y0, y1] = R.r, h = R.h;
    rooms.push({ id, outline: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], floor: 0, ceiling: h, name: R.name, info: R.info, role: R.role });
    const quay = id.startsWith('mp_quay');
    add(quay ? 'floor' : id === 'mp_cargo' || id === 'mp_gate' ? 'floor' : 'concrete', [[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]], { room: id, shade: 0.92 });
    // the overhead: over the quay only the strip along the outer wall (the pool's side is open to the sky), over a room all of it
    const c0 = id === 'mp_quay_n' ? [12, 14, y0, y1] : id === 'mp_quay_s' ? [-14, -12, y0, y1] : id === 'mp_quay_e' ? [x0, x1, y0, y0 + 2] : id === 'mp_quay_w' ? [x0, x1, y1 - 2, y1] : [x0, x1, y0, y1];
    add('ceiling', [[c0[0], c0[2], h], [c0[1], c0[2], h], [c0[1], c0[3], h], [c0[0], c0[3], h]], { room: id, shade: 0.75, toward: [(c0[0] + c0[1]) / 2, (c0[2] + c0[3]) / 2, 0] });
    // light strips
    if (quay) { const lx = id === 'mp_quay_n' ? 13.2 : id === 'mp_quay_s' ? -13.2 : 0, horiz = id === 'mp_quay_e' || id === 'mp_quay_w'; const ly = id === 'mp_quay_e' ? y0 + 1 : id === 'mp_quay_w' ? y1 - 1 : 0; if (horiz) add('light', [[x0 + 1, ly - 0.2, h - 0.03], [x1 - 1, ly - 0.2, h - 0.03], [x1 - 1, ly + 0.2, h - 0.03], [x0 + 1, ly + 0.2, h - 0.03]], { room: id, shade: 1, toward: [0, ly, 0] }); else add('light', [[lx - 0.2, y0 + 1, h - 0.03], [lx + 0.2, y0 + 1, h - 0.03], [lx + 0.2, y1 - 1, h - 0.03], [lx - 0.2, y1 - 1, h - 0.03]], { room: id, shade: 1, toward: [lx, 0, 0] }); }
    else for (const k of [0.3, 0.7]) { const xx = x0 + (x1 - x0) * k; add('light', [[xx - 0.25, y0 + 1, h - 0.03], [xx + 0.25, y0 + 1, h - 0.03], [xx + 0.25, y1 - 1, h - 0.03], [xx - 0.25, y1 - 1, h - 0.03]], { room: id, shade: 1, toward: [xx, (y0 + y1) / 2, 0] }); }
  }
  for (const [a, b, seg, height] of DOORS) portals.push({ id: `${a}__${b}`, a, b, segment: seg, height });

  /** One wall of a room, from A to B along its edge, z 0 to h, its faces toward the room's middle, openings cut: gaps [{ s0, s1 (m along from A), top, bottom (a window's sill), frame }]. */
  const wall = (room, A, B, gaps = [], o = {}) => {
    const R = ROOMS[room], h = R.h, L = Math.hypot(B[0] - A[0], B[1] - A[1]), d = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], C = centerOf(room);
    const P = (s, z) => [A[0] + d[0] * s, A[1] + d[1] * s, z];
    const band = (s0, s1, z0, z1, m) => { if (s1 - s0 > 1e-3 && z1 - z0 > 1e-3) add(m, [P(s0, z0), P(s1, z0), P(s1, z1), P(s0, z1)], { room, toward: C, name: o.name, info: o.info }); };
    const col = (s0, s1, z0, z1) => { band(s0, s1, z0, Math.min(z1, 1.0), 'dado'); band(s0, s1, Math.max(z0, 1.0), z1, 'panel'); };
    const g = gaps.slice().sort((p, q) => p.s0 - q.s0);
    let at = 0;
    for (const q of g) {
      col(at, q.s0, 0, h);
      if (q.bottom) col(q.s0, q.s1, 0, q.bottom);
      col(q.s0, q.s1, q.top, h);
      at = q.s1;
      // the frame: jambs and a head, in hazard yellow for a door, steel for a window; its box stands a little proud into the room
      const fm = q.window ? 'frame' : 'hazard', n = [-d[1], d[0]], tw = (C[0] - A[0]) * n[0] + (C[1] - A[1]) * n[1] > 0 ? 1 : -1, off = 0.1 * tw, lo = q.bottom || 0;
      const jb = (s) => { const w = 0.16, a = P(s - w / 2, lo), b = P(s + w / 2, lo); add(fm, [[a[0], a[1], lo], [b[0], b[1], lo], [b[0] + n[0] * off, b[1] + n[1] * off, lo], [a[0] + n[0] * off, a[1] + n[1] * off, lo]], { room, cull: false }); add(fm, [[a[0] + n[0] * off, a[1] + n[1] * off, lo], [b[0] + n[0] * off, b[1] + n[1] * off, lo], [b[0] + n[0] * off, b[1] + n[1] * off, q.top], [a[0] + n[0] * off, a[1] + n[1] * off, q.top]], { room, cull: false, name: q.name, info: q.info }); };
      jb(q.s0); jb(q.s1);
      add(fm, [[...P(q.s0, q.top).slice(0, 2), q.top], [...P(q.s1, q.top).slice(0, 2), q.top], [P(q.s1, q.top + 0.25)[0], P(q.s1, q.top + 0.25)[1], q.top + 0.25], [P(q.s0, q.top + 0.25)[0], P(q.s0, q.top + 0.25)[1], q.top + 0.25]], { room, cull: false, name: q.name });
      if (q.sign) add('sign', [P((q.s0 + q.s1) / 2 - 0.9, q.top + 0.3), P((q.s0 + q.s1) / 2 + 0.9, q.top + 0.3), P((q.s0 + q.s1) / 2 + 0.9, q.top + 0.8), P((q.s0 + q.s1) / 2 - 0.9, q.top + 0.8)], { room, toward: C, name: q.sign });
      if (q.leaf) add('gate', [P(q.s0, 0), P(q.s1, 0), P(q.s1, q.top), P(q.s0, q.top)], { room, toward: C, name: q.name, info: q.info });
    }
    col(at, L, 0, h);
  };
  // each room's four walls (the quay's sides toward the pool and toward its neighbors are open)
  const wl = (room, A, B, gaps, o) => wall(room, A, B, gaps, o);
  const dr = (s0, s1, top = 3.2, extra = {}) => ({ s0, s1, top, ...extra });
  // the quay: its outer walls (north and south) with the doors to the bar, market, workshop and medbay; the east and west quays' outer walls with the lobby's and the cargo bay's
  wl('mp_quay_n', [14, -12], [14, 12], [dr(5, 8, 3.2, { name: 'Market and contracts', info: 'The market and the terminals.' }), dr(16, 19, 3.2, { name: 'The Low Tide', info: 'The bar and lounge.' })]);
  wl('mp_quay_n', [10, 12], [14, 12], [], {}); wl('mp_quay_n', [14, -12], [10, -12], [], {});
  wl('mp_quay_s', [-14, 12], [-14, -12], [dr(5, 8, 3.2, { name: 'Medbay' }), dr(16, 19, 3.2, { name: 'Workshop' })]);
  wl('mp_quay_s', [-10, 12], [-14, 12], [], {}); wl('mp_quay_s', [-14, -12], [-10, -12], [], {});
  wl('mp_quay_e', [10, -12], [-10, -12], [dr(8, 12, 3.4, { name: 'Pad lobby', info: 'The lobby behind it: four blast doors, one to each pad.' })]);
  wl('mp_quay_w', [-10, 12], [10, 12], [dr(7.6, 12.4, 4.4, { name: 'Cargo bay', info: 'The cargo bay: containers and the gantry.' })]);
  // the rooms off it: the quay side done above, the other three walls here
  const roomWalls = {
    mp_bar: [[[14, 12], [14, 0], [dr(5, 8, 3.2, { name: 'The quay', info: 'Back to the quay.' })]], [[26, 0], [26, 12], [{ s0: 3, s1: 9, top: 3.3, bottom: 1.0, window: true, name: 'The bar window', info: 'The swell, and the sky over it. The skirt takes the worst of it: you can still hear it.' }]], [[26, 12], [14, 12], []], [[14, 0], [26, 0], []]],
    mp_market: [[[14, 0], [14, -12], [{ s0: 4, s1: 7, top: 3.2, name: 'The quay', info: 'Back to the quay.' }]], [[26, -12], [26, 0], []], [[14, -12], [26, -12], []], [[26, 0], [14, 0], []]],
    mp_work: [[[-14, 0], [-14, -12], [{ s0: 4, s1: 7, top: 3.2, name: 'The quay', info: 'Back to the quay.' }]], [[-26, 0], [-26, -12], [{ s0: 3, s1: 8, top: 3.2, bottom: 1.0, window: true, name: 'The workshop window', info: 'The swell, and a gray sky over it.' }]], [[-14, -12], [-26, -12], []], [[-26, 0], [-14, 0], []]],
    mp_med: [[[-14, 12], [-14, 0], [{ s0: 5, s1: 8, top: 3.2, name: 'The quay', info: 'Back to the quay.' }]], [[-26, 0], [-26, 12], [{ s0: 4, s1: 8, top: 3.2, bottom: 1.2, window: true, name: 'The medbay window', info: 'Rain on the glass.' }]], [[-26, 12], [-14, 12], []], [[-14, 0], [-26, 0], []]],
    mp_cargo: [[[-10, 12], [-10, 26], []], [[-10, 26], [10, 26], [{ s0: 5, s1: 15, top: 5.0, name: 'The sea doors', info: 'Shut and dogged: the cargo bay\'s doors onto the sea, where the supply boats come alongside.', leaf: true }]], [[10, 26], [10, 12], []], [[10, 12], [-10, 12], [{ s0: 7.6, s1: 12.4, top: 4.4, name: 'The quay', info: 'Back to the quay.' }].map((q) => ({ ...q, s0: 7.6, s1: 12.4 }))]],
    mp_gate: [[[-10, -12], [-10, -26], []], [[10, -12], [10, -26], []], [[-10, -26], [10, -26], BLAST_X.map((x, i) => ({ s0: x + 10 - 1.5, s1: x + 10 + 1.5, top: 3.4, name: `Blast door: pad ${i + 1}`, info: `The blast door to pad ${i + 1}: out along the cantilever and onto the deck.`, leaf: true, sign: `PAD ${i + 1}` }))], [[-10, -12], [10, -12], [{ s0: 8, s1: 12, top: 3.4, name: 'The quay', info: 'Back to the quay.' }].map((q) => ({ ...q, s0: 8, s1: 12 }))]],
  };
  // (a wall's A is where its s runs from: the entries above are spelled A, B, gaps)
  for (const [room, list] of Object.entries(roomWalls)) for (const [A, B, gaps] of list) wall(room, A, B, gaps, {});
  void doorsOf;

  // ── the pool, after assets/concepts/interiors/moon-pool-base: a basin of the sea the quay is built round, its edge banded in hazard yellow, an orange rail with ladders down into it,
  // cyan lights under the lip, floodlights on tripods, planters along the quay. It is a CLEAR, OPEN pool: nothing in the water but one skiff at its east berth, the west edge a launch edge.
  // The whole sheet of water (and what floats on it) is group 'tide': the renderer lifts it by mesh.tide() each frame, the sea's swell at the station (see tideOf). ──
  const pr = 'mp_quay_n', Z = -POOL.depth, G = { grp: 'tide' };
  // the water: a sheet of cells (about 2 m), each tinted a little differently so the surface reads as moving water; lighter toward the edges (shallower), darker in the middle
  {
    const nx = 10, ny = 8, cx = (POOL.hx * 2) / nx, cy = (POOL.hy * 2) / ny;
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const x0 = -POOL.hx + i * cx, y0 = -POOL.hy + j * cy, mx = (i + 0.5) / nx - 0.5, my = (j + 0.5) / ny - 0.5, mid = 1 - Math.min(1, Math.hypot(mx * 2, my * 2)), ripple = Math.sin(i * 1.9 + j * 2.7) * 0.5 + Math.sin(i * 0.7 - j * 1.3) * 0.5;
      add('water', [[x0, y0, Z], [x0 + cx, y0, Z], [x0 + cx, y0 + cy, Z], [x0, y0 + cy, Z]], { room: pr, shade: 0.8 + 0.1 * ripple - 0.1 * mid, cull: false, name: 'The moon pool', info: 'The sea, let in under the station through the well: it rises and falls with the swell outside, gently, a few decimeters.', ...G });
    }
  }
  // a band of foam along the walls at the waterline
  for (const [x0, y0, x1, y1] of [[-POOL.hx, -POOL.hy, POOL.hx, -POOL.hy + 0.5], [-POOL.hx, POOL.hy - 0.5, POOL.hx, POOL.hy], [-POOL.hx, -POOL.hy, -POOL.hx + 0.5, POOL.hy], [POOL.hx - 0.5, -POOL.hy, POOL.hx, POOL.hy]]) {
    add('foam', [[x0, y0, Z + 0.03], [x1, y0, Z + 0.03], [x1, y1, Z + 0.03], [x0, y1, Z + 0.03]], { room: pr, shade: 1, cull: false, name: 'The moon pool', info: 'Foam along the walls where the water works against them.', ...G });
  }
  const rim = (x0, y0, x1, y1) => add('concrete', [[x0, y0, 0], [x1, y1, 0], [x1, y1, Z - 0.5], [x0, y0, Z - 0.5]], { room: pr, toward: [0, 0, Z / 2], cull: true, name: 'The pool\'s edge' });
  rim(POOL.hx, -POOL.hy, POOL.hx, POOL.hy); rim(-POOL.hx, POOL.hy, -POOL.hx, -POOL.hy); rim(POOL.hx, POOL.hy, -POOL.hx, POOL.hy); rim(-POOL.hx, -POOL.hy, POOL.hx, -POOL.hy);
  // the lights under the lip, a cyan strip all round (they stay above the water)
  for (const [x0, y0, x1, y1] of [[POOL.hx, -POOL.hy + 0.2, POOL.hx, POOL.hy - 0.2], [-POOL.hx, POOL.hy - 0.2, -POOL.hx, -POOL.hy + 0.2], [POOL.hx - 0.2, POOL.hy, -POOL.hx + 0.2, POOL.hy], [-POOL.hx + 0.2, -POOL.hy, POOL.hx - 0.2, -POOL.hy]]) {
    add('aqua', [[x0, y0, -0.32], [x1, y1, -0.32], [x1, y1, -0.2], [x0, y0, -0.2]], { room: pr, toward: [0, 0, -0.26], shade: 1, cull: true, name: 'A pool light', info: 'A strip of cyan light under the lip: it shows where the edge is, day and night.' });
  }
  // the quay's edge: a hazard band all round, 0.45 m wide, on the grating
  for (const [x0, x1, y0, y1, room] of [[POOL.hx, POOL.hx + 0.45, -POOL.hy - 0.45, POOL.hy + 0.45, 'mp_quay_n'], [-POOL.hx - 0.45, -POOL.hx, -POOL.hy - 0.45, POOL.hy + 0.45, 'mp_quay_s'], [-POOL.hx, POOL.hx, POOL.hy, POOL.hy + 0.45, 'mp_quay_w'], [-POOL.hx, POOL.hx, -POOL.hy - 0.45, -POOL.hy, 'mp_quay_e']]) {
    add('hazard', [[x0, y0, 0.012], [x1, y0, 0.012], [x1, y1, 0.012], [x0, y1, 0.012]], { room, shade: 0.95, cull: false, name: 'The pool\'s edge', info: 'Hazard yellow: the edge, and a meter and a half of sea under it.' });
  }
  // the rail round the edge: orange, a top bar and a mid bar and a post each 2.5 m, in runs (solid: false: the pool itself is nowhere you can walk). The west edge has a gap: the launch edge.
  const railRun = (room, ax, ay, bx, by) => {
    const horiz = ay === by, L = horiz ? Math.abs(bx - ax) : Math.abs(by - ay), n = Math.max(1, Math.round(L / 2.5)), o = { name: 'The rail', info: 'An orange guard rail round the pool, ladders down at the ends.', solid: false };
    for (const z of [1.0, 0.55]) { if (horiz) box(room, 'rail', Math.min(ax, bx), Math.max(ax, bx), ay - 0.025, ay + 0.025, z, z + 0.05, o); else box(room, 'rail', ax - 0.025, ax + 0.025, Math.min(ay, by), Math.max(ay, by), z, z + 0.05, o); }
    for (let k = 0; k <= n; k++) { const t = k / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t; box(room, 'rail', x - 0.035, x + 0.035, y - 0.035, y + 0.035, 0, 1.05, o); }
  };
  const E = 0.15;
  railRun('mp_quay_n', POOL.hx + E, -POOL.hy, POOL.hx + E, POOL.hy); railRun('mp_quay_s', -POOL.hx - E, -POOL.hy, -POOL.hx - E, POOL.hy);
  railRun('mp_quay_e', -POOL.hx, -POOL.hy - E, POOL.hx, -POOL.hy - E);
  railRun('mp_quay_w', -POOL.hx, POOL.hy + E, -DIVE.half - 0.6, POOL.hy + E); railRun('mp_quay_w', DIVE.half + 0.6, POOL.hy + E, POOL.hx, POOL.hy + E);
  // the cyan beacons on the corner posts
  for (const [x, y, room] of [[POOL.hx + E, -POOL.hy, 'mp_quay_n'], [POOL.hx + E, POOL.hy, 'mp_quay_n'], [-POOL.hx - E, -POOL.hy, 'mp_quay_s'], [-POOL.hx - E, POOL.hy, 'mp_quay_s']]) box(room, 'aqua', x - 0.08, x + 0.08, y - 0.08, y + 0.08, 1.05, 1.28, { name: 'A beacon', solid: false });
  // ladders down into the water: two on the east edge, one on the north's end (a pair of rails and rungs, the rungs to just under the lowest water)
  const ladder = (room, x, y, along) => {
    const lo = Z - 0.5;
    for (const s of [-0.22, 0.22]) { if (along === 'x') box(room, 'rail', x + s - 0.02, x + s + 0.02, y - 0.03, y + 0.03, lo, 1.0, { name: 'A ladder', solid: false }); else box(room, 'rail', x - 0.03, x + 0.03, y + s - 0.02, y + s + 0.02, lo, 1.0, { name: 'A ladder', solid: false }); }
    for (let z = lo + 0.2; z < 0.9; z += 0.35) { if (along === 'x') box(room, 'rail', x - 0.22, x + 0.22, y - 0.02, y + 0.02, z, z + 0.04, { name: 'A ladder', info: 'Down into the pool: for the dive crews, and for anyone who goes in off the quay by accident.', solid: false }); else box(room, 'rail', x - 0.02, x + 0.02, y - 0.22, y + 0.22, z, z + 0.04, { name: 'A ladder', solid: false }); }
  };
  ladder('mp_quay_e', -8, -POOL.hy + 0.05, 'x'); ladder('mp_quay_e', 8, -POOL.hy + 0.05, 'x'); ladder('mp_quay_n', POOL.hx - 0.05, 5.5, 'y');
  // ── FUTURE DIVE POINT ── the launch edge on the west side, x -DIVE.half..DIVE.half: no rail, a hazard apron, open water under a winch beam, nothing moored near it (the water in front of it is
  // kept clear: POOL_CLEAR). Later this is where the dive crews go down into the sea from the station (underwater exploration); there is no racing through the pool, and nothing to build here
  // yet but the edge itself and the davit that will lower a bell or a boat.
  add('hazard', [[-DIVE.half, POOL.hy, 0.015], [DIVE.half, POOL.hy, 0.015], [DIVE.half, POOL.hy + 1.6, 0.015], [-DIVE.half, POOL.hy + 1.6, 0.015]], { room: 'mp_quay_w', shade: 1, cull: false, name: 'The launch edge', info: 'The launch edge: a hazard apron to the water, no rail, a davit overhead. Boats and, one day, the dive crews go in here. Keep clear.' });
  add('aqua', [[-DIVE.half, POOL.hy - 0.01, 0.03], [DIVE.half, POOL.hy - 0.01, 0.03], [DIVE.half, POOL.hy - 0.01, 0.1], [-DIVE.half, POOL.hy - 0.01, 0.1]], { room: 'mp_quay_w', toward: [0, 0, 0], shade: 1, cull: false, name: 'The launch edge' });
  for (const s of [-1, 1]) { box('mp_quay_w', 'steel', s * (DIVE.half + 0.5) - 0.18, s * (DIVE.half + 0.5) + 0.18, POOL.hy + 0.8, POOL.hy + 1.16, 0, 3.8, { name: 'The davit post', info: 'One of the davit\'s posts: the winch beam runs between them over the water.' }); solid('mp_quay_w', s * (DIVE.half + 0.5) - 0.2, s * (DIVE.half + 0.5) + 0.2, POOL.hy + 0.78, POOL.hy + 1.18, 'A davit post'); box('mp_quay_w', 'aqua', s * (DIVE.half + 0.5) - 0.1, s * (DIVE.half + 0.5) + 0.1, POOL.hy + 0.7, POOL.hy + 0.8, 3.0, 3.3, { name: 'A davit lamp', solid: false }); }
  box('mp_quay_w', 'hazard', -DIVE.half - 0.7, DIVE.half + 0.7, POOL.hy + 0.9, POOL.hy + 1.06, 3.8, 4.1, { name: 'The winch beam', info: 'A beam across the launch edge for a hoist: a dive bell, or a boat, goes down from here.', solid: false });
  box('mp_quay_w', 'steel', -0.15, 0.15, POOL.hy - 2.6, POOL.hy + 1.0, 3.55, 3.8, { name: 'The davit arm', info: 'The arm swings out over the water.', solid: false }); box('mp_quay_w', 'rail', -0.1, 0.1, POOL.hy - 2.55, POOL.hy - 2.35, 2.6, 3.55, { name: 'The hoist line', solid: false });
  // a pier finger at the east berth, a bollard on it, and the skiff that floats there (in the 'tide' group: it rides the water)
  box('mp_quay_e', 'floor', -3, 3, -POOL.hy, -POOL.hy + 1.0, Z + 0.4, Z + 0.6, { name: 'A pier', info: 'Grated decking just over the water, a mooring ring every few meters.', solid: false });
  box('mp_quay_e', 'steel', 2.7, 2.9, -POOL.hy + 0.4, -POOL.hy + 0.6, Z + 0.6, Z + 1.0, { name: 'A bollard', solid: false });
  // a skiff: a small hover craft after the picture, lofted ellipses along its length, floating with its pods in the water (it moves with the swell)
  const craftHull = (room, m, cx, cy, ang, len, w, h, z0, name, info) => {
    const secs = [[-0.5, 0.12, 0.3], [-0.38, 0.6, 0.8], [-0.1, 1, 1], [0.25, 0.95, 1], [0.45, 0.6, 0.7], [0.5, 0.1, 0.25]];
    const ring = (t, sw, sh, yoff = 0) => Array.from({ length: 8 }, (_, k) => { const a = (k / 8) * Math.PI * 2, lx = t * len, ly = Math.cos(a) * w * 0.5 * sw + yoff, lz = Math.sin(a) * h * 0.5 * sh; return [cx + lx * Math.cos(ang) - ly * Math.sin(ang), cy + lx * Math.sin(ang) + ly * Math.cos(ang), z0 + h * 0.5 + lz]; });
    const hull = (yoff, sc) => { const rings = secs.map(([t, sw, sh]) => ring(t, sw * sc, sh * sc, yoff)), C = [cx, cy, z0 + h]; for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < 8; k++) { const j = (k + 1) % 8; add(m, [rings[i][k], rings[i][j], rings[i + 1][j], rings[i + 1][k]], { room, away: C, name, info, ...G }); } };
    hull(0, 1); hull(w * 0.7, 0.45); hull(-w * 0.7, 0.45); // (the hull and a pod each side)
  };
  craftHull('mp_quay_e', 'craftg', 0, -POOL.hy + 2.6, Math.PI / 2 * 0 + 0.0, 5.6, 1.7, 1.0, Z - 0.1, 'A hover skiff', 'A small hover craft riding the pool, pods in the water, a line to the pier: it rises and falls with the swell.');
  // the quay's furniture: bollards with a lamp on every post, hose reels, canisters, planters, floodlights on tripods
  for (const [x, y, room] of [[11.2, -9, 'mp_quay_n'], [11.2, 9, 'mp_quay_n'], [-11.2, -9, 'mp_quay_s'], [-11.2, 9, 'mp_quay_s'], [-6, 10.8, 'mp_quay_w'], [6, 10.8, 'mp_quay_w'], [-6, -10.8, 'mp_quay_e'], [6, -10.8, 'mp_quay_e']]) {
    box(room, 'steel', x - 0.12, x + 0.12, y - 0.12, y + 0.12, 0, 0.5, { name: 'A bollard' });
    box(room, 'steel', x - 0.05, x + 0.05, y - 0.05, y + 0.05, 0.5, 2.4, { name: 'A quay lamp' }); box(room, 'light', x - 0.18, x + 0.18, y - 0.18, y + 0.18, 2.4, 2.55, { name: 'A quay lamp', solid: false });
    solid(room, x - 0.2, x + 0.2, y - 0.2, y + 0.2, 'A post');
  }
  for (const [x, y, room] of [[13.4, -10.4, 'mp_quay_n'], [13.4, 10.4, 'mp_quay_n'], [-13.4, 10.4, 'mp_quay_s'], [-13.4, -10.4, 'mp_quay_s']]) {
    box(room, 'pipe', x - 0.5, x + 0.5, y - 0.4, y + 0.4, 0, 0.9, { name: 'A hose reel', info: 'Coiled hose: for washing down, for pumping, for towing a line out.' }); solid(room, x - 0.55, x + 0.55, y - 0.45, y + 0.45, 'A hose reel');
  }
  for (const [x, y, room] of [[-13.4, -8.8, 'mp_quay_s'], [-13.4, -8.0, 'mp_quay_s'], [13.5, 11.3, 'mp_quay_n']]) { box(room, 'hazard', x - 0.28, x + 0.28, y - 0.28, y + 0.28, 0, 1.1, { name: 'A gas canister', info: 'Breathing mix for the dive crews: chained to the wall, valves capped.' }); solid(room, x - 0.3, x + 0.3, y - 0.3, y + 0.3, 'A canister'); }
  for (const [x, y, room] of [[13.35, -1.8, 'mp_quay_n'], [13.35, 1.8, 'mp_quay_n'], [-13.35, -1.8, 'mp_quay_s'], [-13.35, 1.8, 'mp_quay_s']]) {
    box(room, 'planter', x - 0.4, x + 0.4, y - 0.9, y + 0.9, 0, 0.55, { name: 'A planter', info: 'Salt-tolerant green in a steel trough: the one soft thing on the quay.' }); box(room, 'leaf', x - 0.34, x + 0.34, y - 0.84, y + 0.84, 0.55, 0.95, { name: 'A planter', solid: false }); solid(room, x - 0.45, x + 0.45, y - 0.95, y + 0.95, 'A planter');
  }
  for (const [x, y, room] of [[13.4, -3.3, 'mp_quay_n'], [-13.4, 3.3, 'mp_quay_s'], [-7.5, 11.4, 'mp_quay_w']]) {
    for (const [dx, dy] of [[0.35, 0], [-0.2, 0.3], [-0.2, -0.3]]) box(room, 'steel', x + dx * 0.5 - 0.02, x + dx * 0.5 + 0.02, y + dy * 0.5 - 0.02, y + dy * 0.5 + 0.02, 0, 1.6, { name: 'A floodlight tripod', solid: false });
    box(room, 'steel', x - 0.03, x + 0.03, y - 0.03, y + 0.03, 1.6, 2.4, { name: 'A floodlight tripod', solid: false }); box(room, 'aqua', x - 0.3, x + 0.3, y - 0.1, y + 0.1, 2.4, 2.8, { name: 'A floodlight', info: 'A work light on a tripod, turned on the water.', solid: false });
    solid(room, x - 0.3, x + 0.3, y - 0.3, y + 0.3, 'A floodlight');
  }
  // the outer walls' steel: a post every few meters up the north and south quay's far walls, an orange band round them
  for (const [x, room] of [[13.9, 'mp_quay_n'], [-13.9, 'mp_quay_s']]) for (const y of [-10, -2, 2, 10]) { box(room, 'steel', x - 0.1, x + 0.1, y - 0.18, y + 0.18, 0, 6.3, { name: 'A wall post', solid: false }); box(room, 'rail', x - 0.11, x + 0.11, y - 0.19, y + 0.19, 1.2, 1.4, { name: 'A wall post', solid: false }); }

  // ── the bar and lounge: a counter along the south end, tables, the crew board by the glass ──
  box('mp_bar', 'counter', 16, 24, 8.4, 9.2, 0, 1.05, { topM: 'top', name: 'The Low Tide', info: 'A long counter of old hull plate with a laminate top. Pilots drink here and tell lies.' }); solid('mp_bar', 16, 24, 8.4, 9.2, 'The bar');
  box('mp_bar', 'steel', 17, 17.8, 9.5, 10, 1.05, 1.7, { name: 'Taps', solid: false }); box('mp_bar', 'screen', 18, 22, 11.88, 11.94, 1.4, 2.7, { name: 'The menu', info: 'Fish, rice, noodles, and what the cook calls stew.', solid: false });
  for (const x of [17, 19, 21, 23]) { box('mp_bar', 'bench', x - 0.22, x + 0.22, 7.5, 7.9, 0.45, 0.6, { name: 'Stool' }); }
  for (const [x, y] of [[18, 3], [22.5, 3.2], [22.4, 6.0]]) { box('mp_bar', 'counter', x - 0.55, x + 0.55, y - 0.55, y + 0.55, 0, 0.75, { topM: 'top', name: 'A table' }); solid('mp_bar', x - 0.6, x + 0.6, y - 0.6, y + 0.6, 'A table'); for (const s of [-1, 1]) { box('mp_bar', 'bench', x - 0.3, x + 0.3, y + s * 1.0 - 0.2, y + s * 1.0 + 0.2, 0.42, 0.52, { name: 'Stool' }); } }
  box('mp_bar', 'screen', 25.94, 25.99, 9.6, 11.6, 1.2, 2.6, { name: 'Crew board', info: 'Who is looking for a berth: pilots, gunners, engineers. E at the board.', solid: false });
  // ── the market and the terminals ──
  box('mp_market', 'counter', 16, 21.4, -10.8, -9.9, 0, 1.05, { topM: 'top', name: 'Market stall', info: `${base.name}'s market: what the sea and its rigs make, what the ring wants hauled in. E at the counter.` }); solid('mp_market', 16, 21.4, -10.8, -9.9, 'Market stall');
  box('mp_market', 'screen', 17, 20.4, -11.9, -11.85, 1.2, 2.5, { name: 'The market board', info: 'The day\'s prices.', solid: false });
  for (const y of [-6.4, -2.8]) { box('mp_market', 'panel', 24.4, 25.3, y - 0.5, y + 0.5, 0, 1.2, { topM: 'top', name: y < -4 ? 'Contracts terminal' : 'Racing hub terminal', info: y < -4 ? 'The ring\'s work: couriers, passages, surveys, salvage. E at the screen.' : 'The racing hub: events on the open sea round the station, the garage, the standings. E at the screen.' }); box('mp_market', 'screen', 25.2, 25.3, y - 0.45, y + 0.45, 1.2, 1.9, { name: y < -4 ? 'Contracts terminal' : 'Racing hub terminal', solid: false }); solid('mp_market', 24.3, 25.4, y - 0.55, y + 0.55, 'Terminal'); }
  box('mp_market', 'sign', 25.94, 25.99, -5, -0.6, 2.7, 3.4, { name: 'RACING: WATER SURFACE', info: 'Posters for the water races: spray, buoys and a rooster tail.', solid: false });
  // ── the workshop ──
  box('mp_work', 'counter', -24.5, -18, -10.8, -9.9, 0, 1.05, { topM: 'top', name: 'Outfitter', info: 'Weapons, shields, scoops and drives, fitted while you wait. E at the counter.' }); solid('mp_work', -24.5, -18, -10.8, -9.9, 'Outfitter');
  box('mp_work', 'steel', -22, -17, -6, -4, 0, 0.9, { topM: 'top', name: 'A workbench', info: 'Vices, a drill press and a bin of things that used to be part of something.' }); solid('mp_work', -22, -17, -6, -4, 'A workbench');
  box('mp_work', 'crateg', -20.5, -18.5, -3.2, -1.2, 0, 1.2, { name: 'An engine on a stand', info: 'A thruster nacelle, half stripped, on a rolling stand.' }); solid('mp_work', -20.5, -18.5, -3.2, -1.2, 'An engine');
  box('mp_work', 'steel', -17.3, -17.0, -8, -1, 3.0, 3.3, { name: 'A lift beam', solid: false });
  for (const y of [-11.3, -9.3]) box('mp_work', 'steel', -25.9, -25.5, y - 0.4, y + 0.4, 0.8, 2.2, { name: 'A tool wall', solid: false });
  // ── the medbay ──
  for (const y of [3.5, 6.5]) { box('mp_med', 'med', -24.8, -22.6, y - 0.5, y + 0.5, 0.35, 0.8, { name: 'A bed' }); box('mp_med', 'steel', -24.8, -22.6, y - 0.4, y + 0.4, 0, 0.35, { name: 'A bed', solid: false }); solid('mp_med', -24.9, -22.5, y - 0.55, y + 0.55, 'A bed'); }
  box('mp_med', 'med', -25.7, -25.0, 9.5, 11.5, 0, 2.0, { name: 'The medical cabinet', info: 'Everything the ring has, in labeled drawers.' }); solid('mp_med', -25.8, -24.9, 9.4, 11.6, 'The cabinet');
  box('mp_med', 'med', -15.0, -14.1, 8.8, 10.6, 0, 1.0, { topM: 'top', name: 'The medic\'s desk' }); solid('mp_med', -15.1, -14.0, 8.7, 10.7, 'The desk');
  // ── the cargo bay: containers three high, the gantry's rail overhead ──
  const stack = (x, y, sx, sy, n, m) => { for (let k = 0; k < n; k++) box('mp_cargo', k % 2 ? 'crateg' : m, x - sx, x + sx, y - sy, y + sy, k * 2.1, k * 2.1 + 2.05, { name: 'A container', solid: false }); solid('mp_cargo', x - sx, x + sx, y - sy, y + sy, 'Containers'); };
  stack(-7, 16, 1.2, 3, 3, 'crate'); stack(-7, 22, 1.2, 2.5, 2, 'crate'); stack(7, 17, 1.2, 3.2, 3, 'crate'); stack(7.2, 22.5, 1.5, 2.2, 2, 'crateg'); stack(-3.8, 24.4, 1.8, 0.9, 1, 'crate'); stack(3.4, 24.4, 1.8, 0.9, 2, 'crate');
  box('mp_cargo', 'steel', -9.8, -9.5, 12.5, 25.5, 5.4, 5.7, { name: 'The gantry rail', solid: false }); box('mp_cargo', 'steel', 9.5, 9.8, 12.5, 25.5, 5.4, 5.7, { name: 'The gantry rail', solid: false });
  box('mp_cargo', 'hazard', -9.8, 9.8, 18.4, 19.2, 5.2, 5.6, { name: 'The gantry', info: 'A bridge crane on its rails, its hook over the middle of the bay.', solid: false });
  // ── the pad lobby: benches, lockers, the departures board ──
  for (const [x0, x1] of [[-8, -4.6], [4.6, 8]]) { box('mp_gate', 'bench', x0, x1, -18.4, -17.6, 0.42, 0.5, { name: 'Bench' }); box('mp_gate', 'planter', x0, x1, -18.4, -17.6, 0, 0.42, { name: 'Bench' }); solid('mp_gate', x0, x1, -18.4, -17.6, 'Bench'); }
  for (const s of [-1, 1]) for (let k = 0; k < 4; k++) { const y = -24 + k * 1.2 + (s > 0 ? 0 : 0); box('mp_gate', 'steel', s * 9.2 - 0.3, s * 9.2 + 0.3, y - 0.5, y + 0.5, 0, 2.0, { name: 'A dive-suit locker', info: 'Suits, helmets and a spare air bottle.', solid: false }); }
  solid('mp_gate', -9.6, -8.6, -24.6, -19.4, 'Lockers'); solid('mp_gate', 8.6, 9.6, -24.6, -19.4, 'Lockers');
  box('mp_gate', 'screen', -3.2, 3.2, -12.06, -12.0, 2.6, 3.8, { name: 'Departures', info: 'The pads, and who is on them: in, docked, cleared out.', solid: false });
  void SPECIES;

  // ── its people ──
  const hh = strHash(`${seed}:${base.id}:moonpool`), r = (k) => hash(hh, k), mix = speciesMix(hh), alienShare = 0.28 + r(90) * 0.2;
  const LINES = {
    bartender: ['Tide\'s turning. You can hear the pool start to lean on the piers.', 'Boat crews come in off the rigs, drink one, sleep four hours, go back out.', 'Racers? They drink water and talk about the buoys. Not my best customers.'],
    clerk: ['Work\'s on the terminals: hauls to the rig, passages, salvage off the swell.', 'There is a water race Saturdays. The terminal beside it has the entries.', 'Bounties are paid anywhere in the system you earned them.'],
    stallholder: ['Fish, desalinated water, rig parts. What isn\'t made here comes in by hauler.', 'The market follows the weather: a storm, and everything out here costs double.', 'Buy what the ring makes, sell what it\'s short of. That\'s the whole trade.'],
    outfitter: ['Salt gets into everything. A sealed scoop is worth the credits out here.', 'Shields rated for spray, if you\'re racing: I fit them, I don\'t fly them.', 'I can fit a quieter drive. The pad crews ask me to, every month.'],
    medic: ['Sit down. Salt-water sores, burns, a rig crane\'s idea of a joke. I\'ve patched worse.', 'Sea legs take a week. Don\'t let anyone tell you otherwise.', 'If you\'re racing, drink water and eat first. Everyone forgets.'],
    mechanic: ['Hull plate rusts from the inside out. Out here, everything does.', 'Whoever left that engine on the stand: it\'s yours, and I\'m charging storage.', 'The racers\' nacelles come in here after every event, wet.'],
    dockhand: ['Three tons of desalinated water, six of rig parts. Everything wet.', 'The gantry takes a container a minute when it isn\'t jammed.', 'If you hear the sea doors, step back. They don\'t wait for people.'],
    traveler: ['I came for the race. I stayed for the fish.', 'You can feel the whole ring rock when a big wave hits the skirt.', 'My ship\'s on pad three. The blast doors are on the other side of the quay.', 'Look at the pool: it rises and falls with the swell outside. Slowly.', 'First time on the water? Don\'t look at the rig. Look at the horizon.'],
  };
  const STAFF = { bartender: 'trader', clerk: 'broker', outfitter: 'engineer', stallholder: 'trader', medic: 'medic', mechanic: 'engineer', dockhand: 'trader' };
  const HUMAN_STAFF = { bartender: 'trader', clerk: 'clerk', outfitter: 'mechanic', stallholder: 'trader', medic: 'medic', mechanic: 'mechanic', dockhand: 'dockhand' };
  let n = 0;
  const person = (role, room, x, y, yaw) => {
    const k = 20 + n++ * 7, staff = role !== 'traveler', alien = r(k + 6) < (staff ? alienShare * 0.6 : alienShare);
    const ind = alien ? alienOf(strHash(`${hh}:alien:${k}`), { species: fromMix(mix, r(k + 5)), role: STAFF[role] || null }) : alienOf(strHash(`${hh}:human:${k}`), { species: 'human', faction: staff ? base.faction : null, role: staff ? HUMAN_STAFF[role] : 'traveler' });
    const d = describe(ind), nm = (staff ? { bartender: 'barkeep', dockhand: 'dockhand' }[role] || role : '');
    return { role, room, at: [x, y, 0], facing: 1, yaw, name: staff ? `${ind.name.split(' ')[0]}, the ${nm}` : ind.name, sub: staff ? `${nm[0].toUpperCase()}${nm.slice(1)} · ${base.name}${alien ? ` · ${SPECIES[ind.species].name}` : ''}` : d.sub, info: staff ? d.info.replace(/^[^·]+· /, '') : d.info, lines: staff ? LINES[role].map((l, i) => say(ind.dialect, l, ind.seed, i)) : ind.lines, look: lookOf(ind), person: ind, alien: alien ? ind : null };
  };
  const npcs = [
    person('bartender', 'mp_bar', 20, 9.9, -Math.PI / 2),
    person('traveler', 'mp_bar', 18, 3.9, -Math.PI / 2), person('traveler', 'mp_bar', 22.5, 4.7, Math.PI / 2),
    person('clerk', 'mp_market', 24.4, -4.6, Math.PI),
    person('stallholder', 'mp_market', 18.7, -11.5, Math.PI / 2),
    person('outfitter', 'mp_work', -21.2, -11.5, Math.PI / 2),
    person('mechanic', 'mp_work', -16.2, -4.2, Math.PI),
    person('medic', 'mp_med', -15.6, 9.7, Math.PI),
    person('dockhand', 'mp_cargo', -3, 15, -Math.PI / 2),
    person('traveler', 'mp_gate', -3, -21, 0), person('traveler', 'mp_gate', 5, -20, Math.PI),
    person('traveler', 'mp_quay_n', 12.2, 2, Math.PI), person('traveler', 'mp_quay_s', -12.2, 5, 0),
    ...crew.slice(0, 4).map((c, i) => ({ role: 'crew', crewId: c.id, room: 'mp_bar', at: [[24.4, 7.4], [24.4, 8.6], [21.4, 6.6], [24.4, 6.2]][i].concat(0), facing: 1, yaw: i % 2 ? Math.PI : -Math.PI / 2, name: c.name, sub: `Crew for hire · ${c.roleName} (${c.skillName})${c.alien ? ` · ${SPECIES[c.alien.species].name}` : ''}`, info: c.alien ? describe(c.alien).info : '', lines: c.lines, look: c.alien ? lookOf(c.alien) : c.person ? lookOf(c.person) : c.look, alien: c.alien || null, person: c.person || c.alien || null })),
    ...Array.from({ length: 6 }, (_, i) => (i >= 4 ? asPilotCrew(walkerOf(hh, i, mix, alienShare), `${seed}:${base.id}`, i - 4, base.name) : walkerOf(hh, i, mix, alienShare))), // (the last two of the six walkers round the quay are pit crew, one at a run)
    // the racers of the water races and the pit crew of the pads, drawn from the Blender-made pilot sprites (src/walk/pilots.js): two racers by the race terminal and the bar, two crew in the pad lobby
    pilotPerson(`${seed}:${base.id}`, 'racer', 0, base.name, { room: 'mp_market', at: [22.4, -1.2], yaw: Math.PI, faction: base.faction }), pilotPerson(`${seed}:${base.id}`, 'racer', 1, base.name, { room: 'mp_bar', at: [17, 6], yaw: Math.PI / 2, faction: base.faction }),
    pilotPerson(`${seed}:${base.id}`, 'crew', 0, base.name, { room: 'mp_gate', at: [-6, -19.6], yaw: 0, faction: base.faction }), pilotPerson(`${seed}:${base.id}`, 'crew', 1, base.name, { room: 'mp_gate', at: [7, -21.4], yaw: Math.PI, faction: base.faction }),
  ];
  return {
    name: base.name, decks: [{ id: 'deck', name: 'Waterline deck', z: [0, 6.6] }], doorH: 3.2, hatches: [], shafts: [], ducts: [], windows: [], modules: [], hull: { parts: [] },
    mesh: { polys, tide: () => (sea && clock ? tideOf(sea(clock())) : 0) }, rooms, portals, solids, npcs, spots: SPOTS,
  };
}

const WALKER_LINES = ['Round the pool before breakfast. It clears my head of the swell.', 'Waiting on a supply boat. They are always late, and wet.', 'Have you seen the sub they brought in? Rust from end to end.', 'I run the cargo gantry. Ask me nothing about the cargo.', 'There is a race on the open sea Saturdays. I bet on the green one.'];
/** One walker: round the quay, now and then a lean on the rail by the water. */
function walkerOf(hh, i, mix, alienShare) {
  const h = hh + i * 7919, dir = hash(h, 1) < 0.5 ? 1 : -1, ring = [[12, -10], [12, 10], [-12, 10], [-12, -10]];
  const k0 = Math.floor(hash(h, 2) * 4), route = [];
  for (let k = 0; k < 4; k++) { const c = ring[(k0 + dir * k + 4) % 4], nx = ring[(k0 + dir * (k + 1) + 4) % 4]; route.push([c[0], c[1], hash(h, 5 + k) < 0.4 ? 4 + hash(h, 9 + k) * 8 : 0]); route.push([(c[0] + nx[0]) / 2, (c[1] + nx[1]) / 2, 0]); }
  const speed = 1.0 + hash(h, 7) * 0.4, legs = timing(route, speed);
  const al = hash(h, 8) < alienShare ? alienOf(strHash(`${hh}:walker:${i}`), { species: fromMix(mix, hash(h, 9)) }) : alienOf(strHash(`${hh}:walker-h:${i}`), { species: 'human', role: ['traveler', 'pilot', 'dockhand', 'trader'][Math.floor(hash(h, 10) * 4)] });
  const human = al.species === 'human';
  return { id: `walker-${i}`, role: 'walker', name: al.name, sub: human ? 'Passing through' : `${SPECIES[al.species] ? SPECIES[al.species].name : al.species} · passing through`, info: '', lines: human ? [WALKER_LINES[i % WALKER_LINES.length]].map((l, k) => say(al.dialect, l, al.seed, k)) : al.lines.slice(0, 2), look: lookOf(al), person: al, alien: human ? null : al, route, legs, cycle: legs[legs.length - 1].t1, phase: hash(h, 11) * 600, speed, room: 'mp_quay_n', at: [route[0][0], route[0][1], 0], facing: 1 };
}

/** Which of the concourse's places a spot is at (within reach): { kind ('gate' with its pad | 'board' | 'race' | 'market' | 'outfit' | 'crew' | 'bar' | 'med') } or null. */
export function moonpoolSpot(x, y, reach = 1.7) {
  for (let i = 0; i < BLAST_X.length; i++) if (Math.hypot(x - BLAST_X[i], y - (BLAST_Y + 1.4)) < reach * 0.85) return { kind: 'gate', pad: i + 1 };
  for (const [k, p] of Object.entries(SPOTS)) if (Math.hypot(x - p[0], y - p[1]) < reach) return { kind: k };
  return null;
}
