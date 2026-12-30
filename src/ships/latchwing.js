// The Latchwing: a 17 m short-haul recovery tender, a narrow blister bridge
// ahead of a pressure spine, an offset recovery jaw to port and a utility
// fairing to starboard, twin drives aft. Its hull, its seven rooms and every
// fitting in them are its proposal's (proposals/latchwing/, brought in by
// tools/ship-import.mjs, built by ./build.js); what the game adds is what it
// needs to fly and fight: small laser mounts on its two weapon-rated
// auxiliary rails (where the proposal left blanking plates), two utility
// mounts on the spine carrying whatever's fitted there, the glow of its drives,
// a floodlight under the nose, landing pads that retract, the collar hatch
// swinging open, and the capture prongs running out of the jaw when the cargo
// scoop is deployed (the jaw is the Latchwing's scoop).
//
// Three views of the same hull, all in its own frame (m: x fore, y starboard,
// z up): hullMesh() for the flight renderer and the shipyard, cabin() for
// walking it, cockpitMesh() for the seat. Pure: no DOM.
import { GEOMETRY as G, MATERIALS, ACTIONS } from './data/latchwing.js';
import { partFaces, chamberFaces, hatchLeaves, hullFaces, THICKNESS, normalOf, deckThresholds, pressureSeals, rollerShutter, rakePoint } from './build.js';
import { materialSet, uvsOf, faceShade } from './materials.js';

export { G as GEOMETRY, ACTIONS };
export const mats = () => materialSet(MATERIALS);
/** Where an authored point is drawn: the canopy raked (its glass leaning back toward the top), the rest as authored. */
export const fit = (p) => rakePoint(p, G.canopyRake);

// ───── what the game adds ─────
/** The two auxiliary rails, each with a small pulse laser on its mount: the muzzle at the barrel's tip. */
export const HARDPOINTS = [
  { id: 'hp_s_p', size: 'small', mount: 'service_port', muzzle: [4.74, -1.17, -1.13] },
  { id: 'hp_s_s', size: 'small', mount: 'service_starboard', muzzle: [4.74, 1.17, -1.13] },
];
/** Two utility mounts on the spine, abaft the bridge: their base, on the plating. */
export const UTILITY_MOUNTS = [
  { id: 'util1', name: 'Dorsal utility mount, port', at: [-1.7, -0.62, 3.3] },
  { id: 'util2', name: 'Dorsal utility mount, starboard', at: [-1.7, 0.62, 3.3] },
];
/** The floodlight's lens, under the nose, looking ahead and a little down. */
export const FLOODLIGHT = [7.45, 0, -0.6];
const RAIL_PLATES = new Set(['service_rail_port_blank', 'service_rail_port_safety', 'service_rail_starboard_blank', 'service_rail_starboard_safety']);
const bx = (id, material, box, bevel) => ({ id, material, box, ...(bevel === undefined ? {} : { bevel }) });

/** A small pulse laser on a rail mount: yoke, body, shroud, barrel, its emitter, a stripe. */
function laser(h) {
  const y = h.muzzle[1], id = h.id;
  return [
    bx(`${id}_yoke`, 'graphite', [2.74, y - 0.16, -1.02, 3.24, y + 0.16, -0.89]),
    bx(`${id}_body`, 'steel', [2.52, y - 0.14, -1.24, 3.62, y + 0.14, -1.02]),
    bx(`${id}_stripe`, 'orange', [3.0, y - 0.143, -1.205, 3.22, y + 0.143, -1.055], false),
    bx(`${id}_shroud`, 'graphite', [3.62, y - 0.09, -1.2, 4.1, y + 0.09, -1.06]),
    bx(`${id}_barrel`, 'steel', [4.1, y - 0.035, -1.165, 4.7, y + 0.035, -1.095], false),
    bx(`${id}_emitter`, 'cyan', [4.7, y - 0.045, -1.175, 4.74, y + 0.045, -1.085], false),
  ];
}
/** What a utility mount carries, by what's fitted there (src/flight/kit.js), or its blanking cap. */
function utility(u, kind) {
  const [x, y, z] = u.at, id = u.id;
  const out = [bx(`${id}_base`, 'steel', [x - 0.3, y - 0.24, z - 0.03, x + 0.3, y + 0.24, z + 0.06])];
  if (kind === 'heatsink' || kind === 'chaff') {
    // a launcher: its breech, its tube pointing aft and up, the cap over its mouth
    const cap = kind === 'chaff' ? 'orange' : 'amber';
    out.push(bx(`${id}_breech`, 'graphite', [x - 0.12, y - 0.15, z + 0.06, x + 0.26, y + 0.15, z + 0.24]));
    out.push(bx(`${id}_tube`, kind === 'chaff' ? 'stencil' : 'teal', [x - 0.34, y - 0.1, z + 0.1, x - 0.12, y + 0.1, z + 0.3]));
    out.push(bx(`${id}_cap`, cap, [x - 0.37, y - 0.085, z + 0.115, x - 0.34, y + 0.085, z + 0.285], false));
    out.push(bx(`${id}_vent`, 'vent', [x + 0.0, y - 0.152, z + 0.09, x + 0.22, y + 0.152, z + 0.2], false));
  } else if (kind === 'cells') {
    // a shield cell bank: a low armored case, its charge strip
    out.push(bx(`${id}_case`, 'teal', [x - 0.28, y - 0.2, z + 0.06, x + 0.28, y + 0.2, z + 0.22]));
    out.push(bx(`${id}_charge`, 'cyan', [x - 0.2, y - 0.205, z + 0.12, x + 0.2, y + 0.205, z + 0.16], false));
    out.push(bx(`${id}_lid`, 'graphite', [x - 0.24, y - 0.16, z + 0.22, x + 0.24, y + 0.16, z + 0.25], false));
  } else if (kind === 'ecm') {
    // an electronic countermeasure: a stack, its emitter on top
    out.push(bx(`${id}_drum`, 'graphite', [x - 0.18, y - 0.18, z + 0.06, x + 0.18, y + 0.18, z + 0.17]));
    out.push(bx(`${id}_mast`, 'steel', [x - 0.11, y - 0.11, z + 0.17, x + 0.11, y + 0.11, z + 0.31]));
    out.push(bx(`${id}_emitter`, 'cyan', [x - 0.07, y - 0.07, z + 0.31, x + 0.07, y + 0.07, z + 0.35], false));
  } else {
    out.push(bx(`${id}_blank`, 'teal', [x - 0.2, y - 0.16, z + 0.06, x + 0.2, y + 0.16, z + 0.09], false));
    out.push(bx(`${id}_safety`, 'orange', [x - 0.18, y - 0.14, z + 0.09, x + 0.18, y + 0.14, z + 0.095], false));
  }
  return out;
}
/** The drives' glow, on the aft face of each bell; the floodlight's lens. */
function lamps() {
  return [
    ...G.landmarks.thrusterExhausts.map(([x, y]) => ({ id: `thrust_${y < 0 ? 'port' : 'starboard'}`, material: 'cyan', vertices: [[x + 0.01, y - 0.3, 0.12], [x + 0.01, y - 0.3, 1.32], [x + 0.01, y + 0.3, 1.32], [x + 0.01, y + 0.3, 0.12]], tag: 'thrust' })),
    bx('floodlight', 'light', [FLOODLIGHT[0] - 0.14, -0.13, -0.58, FLOODLIGHT[0] + 0.1, 0.13, -0.47]),
  ];
}

// ───── which parts move, and how ─────
/** The twin drives swivel on their links (where each is mounted to the hull), about an axis athwartships. */
export const DRIVE_PIVOT = [-5.6, 0, 0.7];
const DRIVE_P = /^port_engine(?!_link)|^thrust_port/, DRIVE_S = /^starboard_engine(?!_link)|^thrust_starboard/;
/** How far apart the two drives turn to roll the ship (rad, at full roll): port one way, starboard the other. */
export const ROLL_SPLIT = 0.6;
const PAD = /^pad_/;
const COLLAR = new Set(G.landmarks.outerHatchExteriorParts);
const PRONG = /^capture_(prong|stop)/;
const NAV = { nav_red: 'nav', nav_green: 'nav' };
/** A part's group: what moves it (the gear, the collar hatch, the scoop), or nothing. */
const hullGroup = (id) => (PAD.test(id) ? 'gear' : COLLAR.has(id) ? 'collar' : PRONG.test(id) ? 'prongs' : DRIVE_P.test(id) ? 'driveP' : DRIVE_S.test(id) ? 'driveS' : null);
// ───── how far the drives can swing ─────
const boxOf = (p) => {
  if (p.box) return p.box;
  const v = p.vertices, xs = v.map((q) => q[0]), ys = v.map((q) => q[1]), zs = v.map((q) => q[2]);
  return [Math.min(...xs), Math.min(...ys), Math.min(...zs), Math.max(...xs), Math.max(...ys), Math.max(...zs)];
};
const meets = (a, b, m = 0.01) => a[0] < b[3] - m && a[3] > b[0] + m && a[1] < b[4] - m && a[4] > b[1] + m && a[2] < b[5] - m && a[5] > b[2] + m;
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** A point pitched about the drives' pivot. */
const pitchAt = (q, t) => { const c = Math.cos(t), s = Math.sin(t), dx = q[0] - DRIVE_PIVOT[0], dz = q[2] - DRIVE_PIVOT[2]; return [DRIVE_PIVOT[0] + dx * c - dz * s, q[1], DRIVE_PIVOT[2] + dx * s + dz * c]; };
/** A part's faces as polygons (a box's six, a panel itself). */
const facesOfPart = (p) => {
  if (!p.box) return [p.vertices];
  const [x0, y0, z0, x1, y1, z1] = p.box;
  return [[[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
    [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]];
};
/** Does a segment pass through a (convex) polygon? */
function crossesPoly(a, b, poly) {
  const n = cross3(sub3(poly[1], poly[0]), sub3(poly[2], poly[0])), nl = Math.hypot(...n);
  if (nl < 1e-9) return false;
  const da = dot3(sub3(a, poly[0]), n) / nl, db = dot3(sub3(b, poly[0]), n) / nl;
  if ((da > 0.005 && db > 0.005) || (da < -0.005 && db < -0.005) || Math.abs(da - db) < 1e-9) return false;
  const k = da / (da - db), p = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const c = dot3(cross3(sub3(poly[(i + 1) % poly.length], poly[i]), sub3(p, poly[i])), n);
    if (Math.abs(c) < 1e-9) continue;
    if (!sign) sign = Math.sign(c); else if (Math.sign(c) !== sign) return false;
  }
  return true;
}
/** Does a segment pass through a box (shrunk a little, so what only touches doesn't count)? */
function crossesBox(a, b, x, m = 0.012) {
  let t0 = 0, t1 = 1;
  for (let i = 0; i < 3; i++) {
    const lo = x[i] + m, hi = x[i + 3] - m, d = b[i] - a[i];
    if (Math.abs(d) < 1e-12) { if (a[i] <= lo || a[i] >= hi) return false; continue; }
    let u = (lo - a[i]) / d, v = (hi - a[i]) / d;
    if (u > v) [u, v] = [v, u];
    t0 = Math.max(t0, u); t1 = Math.min(t1, v);
    if (t0 >= t1) return false;
  }
  return true;
}
const boxEdges = (x) => { const c = (i, j, k) => [i ? x[3] : x[0], j ? x[4] : x[1], k ? x[5] : x[2]], out = []; for (const [p, q] of [[[0, 0, 0], [1, 0, 0]], [[0, 1, 0], [1, 1, 0]], [[0, 0, 1], [1, 0, 1]], [[0, 1, 1], [1, 1, 1]], [[0, 0, 0], [0, 1, 0]], [[1, 0, 0], [1, 1, 0]], [[0, 0, 1], [0, 1, 1]], [[1, 0, 1], [1, 1, 1]], [[0, 0, 0], [0, 0, 1]], [[1, 0, 0], [1, 0, 1]], [[0, 1, 0], [0, 1, 1]], [[1, 1, 0], [1, 1, 1]]]) out.push([c(...p), c(...q)]); return out; };
/**
 * The range a drive swings through (rad, [lo, hi] about aft), with the gear down or up: as far each way as it goes
 * before any edge of the nacelle would pass through a plate of the hull it isn't mounted on (whatever it touches at
 * rest is its mounting), or any edge of such a plate through the nacelle, or its exhaust would play on the hull
 * within a dozen meters. `why` (optional) collects what stopped it.
 */
function driveRange(side, gearUp, why = null) {
  const mine = G.exterior.filter((p) => (side === 'P' ? DRIVE_P : DRIVE_S).test(p.id)).map(boxOf);
  const ex = G.landmarks.thrusterExhausts.find((q) => (side === 'P' ? q[1] < 0 : q[1] > 0));
  const lift = (p) => (PAD.test(p.id) && gearUp ? { ...p, box: p.box && [p.box[0], p.box[1], p.box[2] + 0.86, p.box[3], p.box[4], p.box[5] + 0.86], vertices: p.vertices && p.vertices.map((q) => [q[0], q[1], q[2] + 0.86]) } : p);
  // what's near enough the swing to matter, and not its own mounting
  const reach = 4.6, nearPivot = (b) => Math.hypot(Math.max(b[0] - DRIVE_PIVOT[0], 0, DRIVE_PIVOT[0] - b[3]), Math.max(b[2] - DRIVE_PIVOT[2], 0, DRIVE_PIVOT[2] - b[5])) < reach;
  const yspan = [Math.min(...mine.map((b) => b[1])) - 0.6, Math.max(...mine.map((b) => b[4])) + 0.6];
  const obst = G.exterior.filter((p) => !/_engine/.test(p.id)).map(lift).map((p) => ({ id: p.id, b: boxOf(p), faces: facesOfPart(p) }))
    .filter((o) => o.b[4] > yspan[0] && o.b[1] < yspan[1] && !mine.some((b) => meets(b, o.b, -0.005)));
  const sweep = obst.filter((o) => nearPivot(o.b));
  const myEdges = mine.flatMap(boxEdges);
  const hit = (t) => {
    for (const [a, b] of myEdges) { const A = pitchAt(a, t), B = pitchAt(b, t); for (const o of sweep) for (const f of o.faces) if (crossesPoly(A, B, f)) return o.id; }
    for (const o of sweep) for (const f of o.faces) for (let i = 0; i < f.length; i++) {
      const A = pitchAt(f[i], -t), B = pitchAt(f[(i + 1) % f.length], -t);
      for (const x of mine) if (crossesBox(A, B, x)) return o.id;
    }
    const e0 = pitchAt(ex, t), d = [-Math.cos(t), 0, -Math.sin(t)];
    for (const dy of [-0.35, 0, 0.35]) for (const dz of [-0.35, 0.35]) {
      const A = [e0[0] + d[2] * dz, e0[1] + dy, e0[2] - d[0] * dz], B = [A[0] + d[0] * 12, A[1], A[2] + d[2] * 12];
      for (const o of obst) for (const f of o.faces) if (crossesPoly(A, B, f)) return `the exhaust on ${o.id}`;
    }
    return null;
  };
  const step = Math.PI / 90;
  let hi = 0, lo = 0;
  while (hi < Math.PI && !hit(hi + step)) hi += step;
  while (lo > -Math.PI && !hit(lo - step)) lo -= step;
  if (why) why.push(hit(hi + step), hit(lo - step));
  return [lo, hi];
}
export { driveRange };
/**
 * Each drive's range, gear down [0] and up [1], in driveRange's steps (PI / 90) as it finds them from the hull's geometry: kept here because finding them is ~0.4 s
 * of sweeps, which fell in the first frame a Latchwing was drawn (a station's traffic, as you arrive: docs/engine/arrival-hitch.md). tests/arrival-prefetch.test.mjs
 * finds them again from the geometry and fails if they have moved (the hull's data brought in again): set them to what it reports. The angles are built as
 * driveRange builds them (a step added at a time), so they are the same numbers to the last bit.
 */
export const DRIVE_STEPS = { P: [[-1, 11], [-1, 41]], S: [[-2, 11], [-2, 19]] };
const stepsAngle = (n) => { const st = Math.PI / 90; let a = 0; for (let i = 0; i < Math.abs(n); i++) a = n > 0 ? a + st : a - st; return a; };
let ranges = null;
export const driveRanges = () => ranges || (ranges = Object.fromEntries(Object.entries(DRIVE_STEPS).map(([k, v]) => [k, v.map(([lo, hi]) => [stepsAngle(lo), stepsAngle(hi)])])));
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** An angle kept in a range: its nearer end, the way round it would have turned, when it's out. */
const keep = (a, [lo, hi]) => { if (a >= lo && a <= hi) return a; const gap = (x) => Math.abs(wrapA(a - x)); return gap(lo) < gap(hi) ? lo : hi; };
/**
 * Where the drives point for a pose: { P, S }, the push's vector, split to roll the ship (port one way, starboard the
 * other), the pair moved together into what both can reach so the split shows, then each kept in its own range.
 */
export function driveAngles(pose = {}) {
  const R = driveRanges(), k = pose.gear === false ? 1 : 0, rP = R.P[k], rS = R.S[k];
  const v = keep(wrapA(pose.vector || 0), [Math.max(rP[0], rS[0]), Math.min(rP[1], rS[1])]), split = ROLL_SPLIT * Math.max(-1, Math.min(1, pose.roll || 0));
  let p = v + split, s = v - split;
  const up = Math.max(0, rP[0] - p, rS[0] - s), down = Math.max(0, p - rP[1], s - rS[1]);
  p += up - down; s += up - down;
  return { P: keep(p, rP), S: keep(s, rS) };
}
export const driveAngle = (side, pose) => driveAngles(pose)[side];

/**
 * How a group stands, for a pose { gear (down), collar (0 shut .. 1 open), scoop (deployed), vector (rad: the drives
 * swiveled, their exhausts from aft toward down), roll (-1..1: the drives split to roll it) }: an offset, a turn about
 * the collar's hinge, or a drive's pitch.
 */
export function groupPose(grp, pose) {
  if (grp === 'driveP' || grp === 'driveS') { const a = driveAngles(pose)[grp === 'driveP' ? 'P' : 'S']; return Math.abs(a) > 0.002 ? { pivot: DRIVE_PIVOT, pitch: a } : null; }
  if (grp === 'gear') return pose.gear === false ? { off: [0, 0, 0.86] } : null;
  if (grp === 'prongs') return pose.scoop ? { off: [0.6, 0, 0] } : null;
  if (grp === 'collar') return pose.collar > 0 ? { pivot: G.landmarks.outerHatchHinge, turn: -1.75 * pose.collar } : null;
  return null;
}
/** A point moved as its group stands. */
export function posed(p, gp) {
  if (!gp) return p;
  if (gp.off) return [p[0] + gp.off[0], p[1] + gp.off[1], p[2] + gp.off[2]];
  if (gp.pitch !== undefined) { const c = Math.cos(gp.pitch), sn = Math.sin(gp.pitch), dx = p[0] - gp.pivot[0], dz = p[2] - gp.pivot[2]; return [gp.pivot[0] + dx * c - dz * sn, p[1], gp.pivot[2] + dx * sn + dz * c]; }
  const c = Math.cos(gp.turn), s = Math.sin(gp.turn), dx = p[0] - gp.pivot[0], dy = p[1] - gp.pivot[1];
  return [gp.pivot[0] + dx * c - dy * s, gp.pivot[1] + dx * s + dy * c, p[2]];
}

/**
 * Where the drives' burn comes out, for a pose: each exhaust { p (m), d (the way it streams, unit), r (m) }, swiveled
 * with the drives.
 */
export function exhausts(pose = {}) {
  return G.landmarks.thrusterExhausts.map((q) => {
    const gp = groupPose(q[1] < 0 ? 'driveP' : 'driveS', pose), d = gp ? [-Math.cos(gp.pitch), 0, -Math.sin(gp.pitch)] : [-1, 0, 0];
    return { p: fit(posed(q, gp)), d, r: 0.5 };
  });
}

// ───── faces into the renderers' shape ─────
const GLOW_KIND = (m) => (m.glass ? 'glass' : m.glow > 0.5 ? 'lamp' : 'ext');
/**
 * A face for the rasters: { pts, uv, tex, sh (its own light), glow, c (its color, lit as drawn, for far off), kind ('ext'
 * | 'glass' | 'lamp'), tag, n (when it's a closed solid's, so its back can be culled), src, grp }.
 */
function polyOf(f, M) {
  // (its texels as authored; drawn raked; a part that moves keeps its authored points, posed and raked as it's drawn)
  const m = M.get(f.m), pts = f.pts.map(fit), n = normalOf(pts), sh = f.shade ?? faceShade(normalOf(f.tv || f.pts));
  const c = m.avg.map((v) => Math.min(255, v * (m.glow ? 1 : sh)));
  return { pts, apts: f.grp ? f.pts : null, uv: uvsOf(f, m), tex: m.tex, sh, glow: m.glow, c, kind: GLOW_KIND(m), tag: f.tag, n: f.cull ? n : null, ln: n, src: f.src, grp: f.grp, mat: f.m };
}
const tagged = (part) => (part.tag ? part.tag : NAV[part.material] ? 'nav' : part.id === 'comms_beacon' ? 'beacon' : undefined);
/** Every face of these parts, each knowing its part, its group and whether it's a closed solid's. */
function facesOf(parts, cutRooms) {
  const out = [];
  for (const p of parts) {
    const fs = cutRooms ? hullFaces([p], cutRooms) : partFaces(p).map((f) => ({ ...f, src: p.id }));
    const closed = !!p.box || !!p.depth, grp = hullGroup(p.id), tag = tagged(p);
    for (const f of fs) out.push({ ...f, src: p.id, grp, tag, cull: closed && !f.flat });
  }
  return out;
}

const hullCache = new Map(), hullJobs = new Map();
const hullKey = (fit = {}) => UTILITY_MOUNTS.map((u) => fit[u.id] || '-').join(',');
/**
 * The hull for the flight renderer and the shipyard: faces in its own frame (m), the moving ones grouped. fit: what's on
 * the utility mounts ({ util1: 'chaff', ... }). The rails always carry their lasers. (A build begun ahead by hullMeshJob is finished here.)
 */
export function hullMesh(fit = {}) {
  const key = hullKey(fit);
  if (hullCache.has(key)) return hullCache.get(key);
  const job = hullJobs.get(key) || hullMeshJob(fit);
  for (;;) { const r = job.next(); if (r.done) return r.value; }
}
/** Whether the hull for this fit is made. */
export const hullMeshReady = (fit = {}) => hullCache.has(hullKey(fit));
/**
 * hullMesh as a job (a generator): the same faces in the same order, the frame handed back after each part and every 64 faces (the whole was ~20 ms on the owner's
 * machine, in the frame the station's traffic first showed one: docs/engine/hitches.md). ships/index.js hullsAhead runs it a slice a frame, ahead of the first sight.
 */
export function* hullMeshJob(fit = {}) {
  const key = hullKey(fit);
  if (hullCache.has(key)) return hullCache.get(key);
  const me = (function* () {
    const M = mats();
    yield;
    const parts = G.exterior.filter((p) => !RAIL_PLATES.has(p.id));
    const extra = [...HARDPOINTS.flatMap(laser), ...UTILITY_MOUNTS.flatMap((u) => utility(u, fit[u.id])), ...lamps()];
    // (the hull's plates less the cabin; the collar hatch and the parts that move whole; what the game adds)
    const fixed = parts.filter((p) => !hullGroup(p.id)), moving = parts.filter((p) => hullGroup(p.id));
    const faces = [];
    for (const [list, rooms] of [[fixed, G.rooms], [moving, null], [extra, null]]) for (const p of list) { for (const f of facesOf([p], rooms)) faces.push(f); yield; }
    const out = [];
    for (let i = 0; i < faces.length; i++) { out.push(polyOf(faces[i], M)); if ((i & 63) === 63) yield; }
    hullCache.set(key, out);
    hullJobs.delete(key);
    if (hullCache.size > 8) hullCache.delete(hullCache.keys().next().value);
    return out;
  })();
  hullJobs.set(key, me);
  return yield* me;
}

// ───── the cabin, for walking ─────
const NAMES = { cockpit: 'Flight blister', chart: 'Chart and systems', hub: 'Main passage', salvage: 'Recovery bay', crew: 'Crew and utilities', engineering: 'Engineering', airlock: 'Aft lock' };
const INFO = {
  cockpit: 'The blister bridge: the seat, the stick and throttle, the center display, glass all round the nose. Sit down to take the helm.',
  chart: 'The chart desk and the systems wall behind the bridge, the shutter controls by the door.',
  hub: 'The boarding hub every room opens off: the bridge forward, the bay to port, the crew space to starboard, engineering aft.',
  salvage: 'The recovery bay: a gantry on its rails overhead, the load clamps on the deck, the observer window over the jaw.',
  crew: 'A bunk, the galley wall, the recycler and the cabin lights: the crew space, on the starboard side.',
  engineering: 'The drives\' inverter, the breaker panel, the coolant bypass and the comms feed; the pressure hatch aft to the lock.',
  airlock: 'The aft lock: the inner hatch forward, the collar hatch aft, the cycle switch and its pressure gauge.',
};
const ROLE = { cockpit: 'sensor', chart: 'sensor', hub: 'passage', salvage: 'service', crew: 'hab', engineering: 'power', airlock: 'security' };
/** A part's name, from its id: 'pilot_seat_back' → 'Pilot seat back'. */
export const partName = (id) => { const s = id.replace(/_\d+$/, '').replace(/_/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); };
// the instrument faces that change with what they show, by the control they follow: { part: [state key, { value: material }] }
export const PANELS = {
  center_flight_display: ['pilot', { TRIM: 'instrument_trim', APPROACH: 'instrument_approach', DIAGNOSTIC: 'instruments_diagnostics' }],
  chart_map: ['nav', { LOCAL: 'instruments_nav', SALVAGE: 'instrument_manifest', ROUTE: 'instrument_route' }],
  life_support_screen: ['life', { CREW: 'instruments_air', ECO: 'nav_green', PURGE: 'instrument_diagnostic' }],
  pressure_gauge: ['pressure', { CABIN: 'instruments_lock', VACUUM: 'instrument_diagnostic' }],
  coolant_gauge: ['coolant', { PRIMARY: 'instruments_thermal', BYPASS: 'instrument_diagnostic' }],
};
const CRANE = new Set(['gantry_bridge', 'gantry_carriage', 'gantry_drop', 'gantry_hook', 'gantry_hook_tip']);
const cabinGroup = (id) => (CRANE.has(id) ? 'crane' : id === 'clamp_jaw_0' ? 'clampA' : id === 'clamp_jaw_1' ? 'clampB' : null);

let cabinCache = null;
/**
 * The cabin to walk: { name, mesh: { polys, eyes }, rooms (outlines, floors, ceilings), portals, interactions, spots }.
 * Its polys: the rooms' shells, every fitting (the instruments with a face for each of their pages), the pressure door's
 * two leaves, the shutters over the bridge glass, a lamp at each control, and the hull outside the glass.
 */
export function cabin() {
  if (cabinCache) return cabinCache;
  const M = mats();
  const outer = { room: 'airlock', outer: true, segment: G.landmarks.outerHatchSegment, outerSegment: G.landmarks.outerHatchOuterSegment, bottom: G.landmarks.outerHatchBottom ?? 0.12, top: G.landmarks.outerHatchHeight };
  const openings = [...G.windows.map((p) => ({ ...p, window: true })), outer];
  const polys = [];
  const push = (fs, extra = {}) => { for (const f of fs) polys.push({ ...polyOf(f, M), ...extra }); };
  // the shells, the decks cut back from a flush tread strip across every doorway
  const thresholds = deckThresholds(G.portals, outer);
  for (const r of G.rooms) push(chamberFaces(r, G.portals, openings, thresholds).map((f) => ({ ...f, src: `room:${r.id}` })), { room: r.id });
  for (const th of thresholds) push(th.faces.map((f) => ({ ...f, src: 'threshold' })));
  // the fittings (a panel is given a little depth, seen from its room), the instruments one face per page
  const eyes = Object.fromEntries(G.rooms.map((r) => { const c = r.outline.reduce((s, [x, y]) => [s[0] + x / r.outline.length, s[1] + y / r.outline.length], [0, 0]); return [r.id, [...c, r.floor + 1.58]]; }));
  eyes.cockpit = G.landmarks.pilotEye;
  const depthed = (p) => (p.vertices ? { depth: 0.024, facing: eyes[p.room], ...p } : p);
  for (const p of G.interior) {
    const pan = PANELS[p.id];
    const grp = cabinGroup(p.id), base = { src: p.id, grp, cull: !!p.box || !!p.vertices, room: p.room };
    if (pan) { Object.entries(pan[1]).forEach(([val, mat], i) => push(partFaces(depthed({ ...p, material: mat })).map((f) => ({ ...f, ...base })), { page: [pan[0], val], first: i === 0 })); continue; }
    push(partFaces(depthed(p)).map((f) => ({ ...f, ...base })));
  }
  // the pressure door's leaves, each its own group (they telescope: one goes the whole way, the other half)
  const hatch = G.portals.find((p) => p.id === 'pressure_hatch');
  const leaves = hatchLeaves(hatch, THICKNESS.pressureDoor, 'brushed_panel');
  leaves.forEach((l, i) => push(l.faces.map((f) => ({ ...f, src: 'pressure_hatch', grp: `leaf${i}` }))));
  // its seals, behind the leaves while it's latched
  push(pressureSeals(hatch, THICKNESS.pressureDoor).map((f) => ({ ...f, src: 'pressure_hatch', grp: 'seals' })));
  // a roller shutter at each bridge pane: its drum and tracks, and the slats that rise out of the sill to close it
  G.windows.filter((w) => w.room === 'cockpit' && w.shutter !== false).forEach((w, i) => {
    const k = rollerShutter(w);
    push(k.fixed.map((f) => ({ ...f, src: 'shutters' })));
    push(k.moving.map((f) => ({ ...f, src: 'shutters', grp: `shutter:${i}` })), { lift: k.height, cut: k.cutZ });
  });
  // a lamp at each control: cyan, amber when it's the one in reach
  for (const a of G.interactions) {
    const [x, y, z] = a.point, b = [x - 0.035, y - 0.035, z - 0.035, x + 0.035, y + 0.035, z + 0.035];
    for (const m of ['cyan', 'amber']) push(partFaces({ box: b, material: m, bevel: false }).map((f) => ({ ...f, src: a.id, grp: `lamp:${a.id}:${m}` })));
  }
  // the hull outside, for the glass to look out on (its plates less the cabin, so none of it stands in a room)
  const hull = hullMesh();
  for (const p of hull) polys.push({ ...p, hull: true });
  // what each control's parts are called: the control's own name, and what E does there
  const label = {};
  for (const a of G.interactions) for (const id of [a.id, ...(a.parts || [])]) label[id] = label[id] || a.label;
  // bounds, for culling: each poly's middle and reach
  for (const p of polys) {
    if (label[p.src]) { p.label = label[p.src]; p.info = 'A control: E within reach.'; }
    const c = p.pts.reduce((s, q) => [s[0] + q[0] / p.pts.length, s[1] + q[1] / p.pts.length, s[2] + q[2] / p.pts.length], [0, 0, 0]);
    p.mid = c; p.rad = Math.max(...p.pts.map((q) => Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2])));
    if (p.apts) p.amid = p.apts.reduce((s, q) => [s[0] + q[0] / p.apts.length, s[1] + q[1] / p.apts.length, s[2] + q[2] / p.apts.length], [0, 0, 0]);
    p.name = p.src && p.src.startsWith('room:') ? NAMES[p.src.slice(5)] : p.src ? partName(p.src) : 'Hull';
  }
  const spots = {
    seat: { room: 'cockpit', x: 5.45, y: 0, yaw: 0 }, // just behind the seat: sitting down takes the helm
    lock: { room: 'airlock', x: G.landmarks.airlockEntry[0], y: G.landmarks.airlockEntry[1], yaw: 0 },
    outer: { room: 'airlock', x: -5.84, y: 0.25 },
    spawn: { room: G.spawn.room, x: G.spawn.x, y: G.spawn.y, yaw: G.spawn.yaw || 0 },
  };
  cabinCache = {
    name: 'the Latchwing', mesh: { polys, eyes, leafTravel: leaves.map((l) => l.travel), crane: G.landmarks.gantryTravel, hinge: G.landmarks.outerHatchHinge, groupPose, fit }, spots,
    rooms: G.rooms.map((r) => ({ ...r, name: NAMES[r.id] || r.name, info: INFO[r.id] || '', role: ROLE[r.id] || 'service' })),
    portals: G.portals,
    solids: G.interior.filter((p) => p.solid === true && p.box && p.box[2] < 1.68 && p.box[5] > 0.12).map((p) => ({ room: p.room, x: [p.box[0], p.box[3]], y: [p.box[1], p.box[4]], name: partName(p.id) })),
    interactions: G.interactions,
    actions: ACTIONS,
  };
  return cabinCache;
}

let cockpitCache = null;
/**
 * The seat's view: the bridge and the chart room as walked (their shells and fittings), the hull outside the glass, all
 * from the pilot's eye (m: fore, starboard, up). The instruments show their first page; the blinds and the control
 * lamps are left out. For the flight renderer's cockpit pass.
 */
export function cockpitMesh() {
  if (cockpitCache) return cockpitCache;
  const C = cabin(), eye = G.landmarks.pilotEye, near = new Set(['cockpit', 'chart']);
  const firstPage = (p) => !p.page || Object.keys(PANELS[p.src][1])[0] === p.page[1];
  cockpitCache = C.mesh.polys
    .filter((p) => (p.hull ? p.mid[0] > 2.5 : p.room && near.has(p.room)) && !/^(lamp:|shutter:|seals)/.test(p.grp || '') && firstPage(p))
    .map((p) => ({ ...p, pts: p.pts.map((q) => [q[0] - eye[0], q[1] - eye[1], q[2] - eye[2]]) }));
  return cockpitCache;
}
