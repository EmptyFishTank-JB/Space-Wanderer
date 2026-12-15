// The DSCF Charon (a placeholder from the user's Echoes setting): an Ixion-class Deep Space Colonial Outpost Facility,
// 700 m long, at rest in Sol's Kuiper belt (data/sol.json's relics: 40.96 AU from the Sun). Dark: essential power only,
// no running lights, a faint beacon repeating. Its six rings turn at 2 rpm, Assembly A one way, B the other.
//
// A PLACEHOLDER: a low-poly model to be remodeled in Blender; the layout is the setting's, bow to stern (s, meters from the
// bow; the mesh's x runs the other way, forward, as every model here does: x forward, y to starboard, z up, so r = f × u):
//    0-60   bow cap: the axial docking port (the only mating point), a sensor mast, a comms array, a receive dish
//   60-100  forward hub: a bearing collar and Pod Bays 1-2
//  100-260  Ring Assembly A (prograde): rings A1, A2, A3
//  260-300  midships: the sealed Research Wing module
//  300-460  Ring Assembly B (retrograde): rings B1, B2, B3
//  460-500  aft hub: the Rear Power Supply and Pod Bays 3-4
//  500-640  truss: cargo, argon tankage and the radiator wings (a panel each side, 140 m long and 130 m tall)
//  640-680  the reactor, behind its shadow shield
//  680-700  the drive array: gimballed magnetoplasma thrusters, canted 45.3 degrees
//
// It is not a port: no pads, no docking, no services (nothing in it is a station, a base or a pad); only a signal to fly to.
// Pure: no DOM.
import { v3 } from './world3d.js';

export const CHARON = {
  id: 'dscf-charon', lengthM: 700, ringRpm: 2, ringRadiusM: 85, ringInnerM: 72, ringWidthM: 24, spokes: 4, cantDeg: 45.3,
  // where each ring's middle is, meters from the bow: A1-A3 (prograde), B1-B3 (retrograde)
  rings: [['A1', 112, 1], ['A2', 180, 1], ['A3', 248, 1], ['B1', 312, -1], ['B2', 380, -1], ['B3', 448, -1]],
};
/** A ring's turning, rad/s (2 rpm). */
export const RING_RAD_S = (CHARON.ringRpm * 2 * Math.PI) / 60;
/** The parts of the placeholder, for the docs and the editor's list: [name, meters from the bow]. */
export const CHARON_PARTS = [
  ['bow cap with the axial docking port, sensor mast, comms array and receive dish', '0-60'], ['forward hub: bearing collar, Pod Bays 1-2', '60-100'],
  ['Ring Assembly A (A1, A2, A3), prograde', '100-260'], ['sealed Research Wing module', '260-300'], ['Ring Assembly B (B1, B2, B3), retrograde', '300-460'],
  ['aft hub: Rear Power Supply, Pod Bays 3-4', '460-500'], ['truss: cargo, argon tankage, radiator wings', '500-640'], ['reactor behind its shadow shield', '640-680'],
  ['drive array, canted 45.3 degrees', '680-700'],
];

// ───────── the signal: what it's called, when it's known, how it pings ─────────
/** The fixed signals (relics) a scene has: Sol's, from its data; none in any other system. */
export const relicsOf = (scene) => (scene && scene.sys && scene.sys.relics) || [];
/** A relic as a point of interest (poi.js poisIn's shape): id `poi:<id>`, no world, its place fixed in the system's frame. */
export function relicPois(scene) {
  return relicsOf(scene).map((r, k) => ({ id: `poi:${r.id}`, kind: 'relic', name: r.unknownName, tag: r.name, body: null, off: null, p: r.p.slice(), seed: 4000 + k, relic: r }));
}
/** Whether you've made it out: `profile.relics[system][id]`. */
export const relicKnown = (profile, sysId, id) => !!(profile && profile.relics && profile.relics[sysId] && profile.relics[sysId][id]);
/** Make it out (a scan, or coming near): kept with the career. Returns whether it's new. */
export function resolveRelic(profile, sysId, id) {
  if (relicKnown(profile, sysId, id)) return false;
  ((profile.relics = profile.relics || {})[sysId] = profile.relics[sysId] || {})[id] = 1;
  return true;
}
/** Coming near enough (its `revealKm`, a world's discovery range) makes it out. Returns whether it was newly resolved. */
export function relicStep(profile, sysId, relic, here) {
  if (v3.len(v3.sub(relic.p, here)) > (relic.revealKm || 2e5)) return false;
  return resolveRelic(profile, sysId, relic.id);
}
/** What it's called: "Unidentified signal" until it's made out, then "DSCF Charon (derelict)". */
export const relicLabel = (r, known) => (known ? `${r.name} (${r.kind})` : r.unknownName);
/** What the target panel says of it. */
export const relicKindLabel = (r, known) => (known
  ? 'derelict colony outpost, dark and at rest: essential power only, a faint beacon repeating. No docking: it has no port to call'
  : 'a weak signal, repeating: a dark source, at rest. Close in to make it out');
/**
 * Its beacon: how bright the ping is at session time t (0..1): a quick rise and a slow fade, once every r.pingS seconds
 * (a faint repeating ping; also, a slow pulse on the radar and the target glyph).
 */
export function pingLevel(r, t) {
  const T = r.pingS || 17, ph = (((t % T) + T) % T) / T;
  return ph < 0.04 ? ph / 0.04 : Math.exp(-(ph - 0.04) * 7);
}
/** How far its ping has spread (0..1 across a cycle): for the ring that goes out from it. */
export const pingSpread = (r, t) => { const T = r.pingS || 17; return (((t % T) + T) % T) / T; };
/** Its frame in the world, as a model's: f along its bow, u toward the ecliptic's north, r = f × u (right-handed). */
export function relicFrame(r) {
  const f = v3.norm(r.bow || [1, 0, 0]), rr = v3.norm(v3.cross(f, [0, 0, 1])), u = v3.cross(rr, f);
  return { f, r: rr, u };
}

// ───────── the model ─────────
const ax = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sx = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dt = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const X = (s) => 350 - s; // (meters from the bow, to the mesh's x: forward is +x)
// the hull, dark and weathered; the radiators; the rings' dark and lighter stripes; the dead windows; the emergency amber
const HULL = [66, 62, 58], HULL2 = [54, 52, 50], WARM = [72, 62, 52], RING_A = [76, 70, 63], RING_B = [58, 55, 53], DECK = [40, 39, 41], ANNUL = [64, 60, 57];
const RAD = [34, 38, 46], RAD_EDGE = [74, 72, 70], TANK = [80, 76, 70], CARGO = [62, 58, 50], DRIVE = [46, 43, 42], PORT_C = [18, 18, 20], AMBER = [150, 86, 26];

/**
 * One face: points in order (the winding fixed so the face looks toward `want`), its normal from them, its color and kind. The
 * flight's convention: the points counterclockwise as seen from outside, n = (p1 - p0) × (p2 - p0), outward.
 */
function face(out, pts, want, c, extra = {}) {
  let P = pts, g = cr(sx(P[1], P[0]), sx(P[2], P[0]));
  if (dt(g, want) < 0) { P = pts.slice().reverse(); g = cr(sx(P[1], P[0]), sx(P[2], P[0])); }
  out.push({ pts: P, n: unit(g), c, kind: 'ext', ...extra });
}
/** A ring of N points of radius r about the x axis at x, from angle a0. */
const circle = (x, r, N, a0 = 0) => Array.from({ length: N }, (_, i) => [x, r * Math.cos(a0 + (i / N) * Math.PI * 2), r * Math.sin(a0 + (i / N) * Math.PI * 2)]);
/**
 * A band (a frustum's side) between x0 (radius r0) and x1 (radius r1) of N faces, about the x axis; inward: the faces look
 * at the axis (the inside of a ring); shade(i): its color by face.
 */
function band(out, x0, x1, r0, r1, N, shade, o = {}) {
  const A = circle(x0, r0, N), B = circle(x1, r1, N);
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N, am = ((i + 0.5) / N) * Math.PI * 2, rad = [0, Math.cos(am), Math.sin(am)];
    face(out, [A[i], B[i], B[j], A[j]], o.inward ? rad.map((v) => -v) : rad, shade(i), o.extra);
  }
}
/** A flat end (x) of N points, whole or with a hole (r0 > 0: an annulus of N faces), looking along +x (dir 1) or -x. */
function disc(out, x, r0, r1, N, dir, c, o = {}) {
  const want = [dir, 0, 0];
  if (!(r0 > 0)) { face(out, circle(x, r1, N), want, c, o.extra); return; }
  const A = circle(x, r0, N), B = circle(x, r1, N);
  for (let i = 0; i < N; i++) face(out, [A[i], B[i], B[(i + 1) % N], A[(i + 1) % N]], want, typeof c === 'function' ? c(i) : c, o.extra);
}
/** A box (its six faces, or the ones `skip` doesn't name: 'x-', 'x+', ...), faces looking out from its middle. */
function box(out, [x0, x1], [y0, y1], [z0, z1], c, o = {}) {
  const C = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], skip = o.skip || [];
  const F = {
    'x+': [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], 'x-': [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]],
    'y+': [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], 'y-': [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
    'z+': [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], 'z-': [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]],
  };
  for (const [k, pts] of Object.entries(F)) {
    if (skip.includes(k)) continue;
    const m = pts.reduce((s, p) => ax(s, p.map((v) => v / 4)), [0, 0, 0]);
    face(out, pts, sx(m, C), typeof c === 'function' ? c(k) : c, o.extra);
  }
}
/** A lamp: a small square on a face, an emergency light at a port (dim amber, pulsing slowly: the 'glow' tag). */
function lamp(out, x, y, z, w, h, i, n = [1, 0, 0]) {
  const t1 = Math.abs(n[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0], t2 = cr(n, t1), P = (a, b) => [x + t1[0] * a + t2[0] * b, y + t1[1] * a + t2[1] * b, z + t1[2] * a + t2[2] * b];
  out.push({ pts: [P(-w / 2, -h / 2), P(w / 2, -h / 2), P(w / 2, h / 2), P(-w / 2, h / 2)], n: null, c: AMBER, kind: 'lamp', tag: 'glow', i });
}
/** What a part built about the origin looks like turned by the matrix rows R and set at T (its faces' normals turned too). */
function place(parts, R, T) {
  const turn = (v) => [dt(R[0], v), dt(R[1], v), dt(R[2], v)];
  return parts.map((p) => ({ ...p, pts: p.pts.map((v) => ax(turn(v), T)), n: p.n ? turn(p.n) : null }));
}
/** The rows of a turn about the x axis by a (so a spoke built along +y goes round the ring), and about z by a. */
const rotX = (a) => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];
const rotZ = (a) => [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], [0, 0, 1]];

let cache = null;
/**
 * The Charon's model (meters, x forward from the middle of its 700 m, y to starboard, z up): faces { pts, n, c, kind } like
 * every model's here; the rings' faces turn about the spine (`spin: { c, ax, w }`, A at +w, B at -w); the small parts
 * (spokes, the mast, struts, braces) are `fine` (drawn near); the amber is the emergency lights ('glow' lamps).
 */
export function charonMesh() {
  if (cache) return cache;
  const out = [];
  const add = (parts, extra) => { for (const p of parts) out.push(extra ? { ...p, ...extra } : p); };
  const tmp = (fn) => { const t = []; fn(t); return t; };
  const stripe = (a, b) => (i) => (i % 3 === 0 ? b : a);

  // ── the bow cap: the docking port, the cone, the mast, the comms array, the receive dish ──
  band(out, X(0), X(6), 5, 5, 8, () => HULL2); // (the port's collar)
  disc(out, X(0), 0, 5, 8, 1, PORT_C); // (the port itself, dark)
  for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2 + Math.PI / 4; lamp(out, X(0) + 0.2, 3.6 * Math.cos(a), 3.6 * Math.sin(a), 1.4, 1.4, k); } // (its emergency lights: the bow port's amber)
  band(out, X(6), X(60), 6, 15, 8, stripe(HULL, HULL2));
  add(tmp((t) => box(t, [X(34) - 0.8, X(34) + 0.8], [-0.8, 0.8], [13, 37], HULL2)), { fine: true }); // (the sensor mast, with its crossbar)
  add(tmp((t) => box(t, [X(34) - 0.4, X(34) + 0.4], [-5, 5], [33, 34.4], HULL2)), { fine: true });
  add(tmp((t) => box(t, [X(20) - 0.6, X(20) + 0.6], [7, 10], [-0.6, 0.6], HULL2)), { fine: true }); // (the comms array, starboard: a flat panel on a strut)
  box(out, [X(26), X(14)], [10, 11.2], [-5, 7], RING_B);
  // the receive dish, port: a shallow bowl facing out (-y), its back seen from inboard
  {
    const cx = X(46), cz = 3, rim = Array.from({ length: 8 }, (_, i) => [cx + 9 * Math.cos((i / 8) * Math.PI * 2), -23, cz + 9 * Math.sin((i / 8) * Math.PI * 2)]), apex = [cx, -20.4, cz];
    for (let i = 0; i < 8; i++) {
      face(out, [rim[i], rim[(i + 1) % 8], apex], [0, -1, 0], i % 2 ? [70, 68, 66] : [60, 58, 57]);
      face(out, [rim[i], rim[(i + 1) % 8], apex], [0, 1, 0.01], [40, 40, 42]);
    }
    add(tmp((t) => box(t, [cx - 0.6, cx + 0.6], [-20.4, -11], [cz - 0.6, cz + 0.6], HULL2)), { fine: true });
  }

  // ── the forward hub: its collar, the bearing, Pod Bays 1 (port) and 2 (starboard) ──
  band(out, X(60), X(100), 18, 18, 12, stripe(HULL, HULL2));
  disc(out, X(60), 15, 18, 12, 1, ANNUL);
  band(out, X(66), X(72), 21, 21, 12, () => RING_B); // (the bearing collar)
  disc(out, X(66), 18, 21, 12, 1, ANNUL); disc(out, X(72), 18, 21, 12, -1, ANNUL);
  disc(out, X(100), 11, 18, 12, -1, ANNUL);
  box(out, [X(96), X(70)], [-31, -17], [-6, 6], WARM); box(out, [X(96), X(70)], [17, 31], [-6, 6], WARM);
  lamp(out, X(70) + 0.15, -24, 0, 4, 3, 4); lamp(out, X(70) + 0.15, 24, 0, 4, 3, 5); // (their emergency lights, on the face toward the bow)

  // ── the spine, between the rings ──
  band(out, X(100), X(500), 7, 7, 8, stripe(HULL2, HULL));
  // ── midships: the sealed Research Wing, a module on the starboard side ──
  band(out, X(260), X(300), 14, 14, 12, stripe(HULL, HULL2));
  disc(out, X(260), 11, 14, 12, 1, ANNUL); disc(out, X(300), 11, 14, 12, -1, ANNUL);
  box(out, [X(298), X(262)], [10, 38], [-11, 11], WARM);
  add(tmp((t) => box(t, [X(290), X(272)], [38, 38.6], [-4, 4], DECK)), { fine: true }); // (its sealed hatch)

  // ── the rings: six, each its hub, outer and inner bands and its flat sides, four spokes; A turns one way, B the other ──
  for (const [name, s, dir] of CHARON.rings) {
    const xc = X(s), hw = CHARON.ringWidthM / 2, spin = { c: [xc, 0, 0], ax: [1, 0, 0], w: dir * RING_RAD_S }, ring = [];
    band(ring, xc + hw, xc - hw, CHARON.ringRadiusM, CHARON.ringRadiusM, 12, stripe(RING_A, RING_B)); // (outer)
    band(ring, xc + hw, xc - hw, CHARON.ringInnerM, CHARON.ringInnerM, 12, () => DECK, { inward: true }); // (inner)
    disc(ring, xc + hw, CHARON.ringInnerM, CHARON.ringRadiusM, 12, 1, (i) => (i % 3 === 0 ? RING_B : ANNUL));
    disc(ring, xc - hw, CHARON.ringInnerM, CHARON.ringRadiusM, 12, -1, (i) => (i % 3 === 0 ? RING_B : ANNUL));
    band(ring, xc + hw, xc - hw, 11, 11, 8, () => HULL2); // (hub)
    disc(ring, xc + hw, 7, 11, 8, 1, ANNUL); disc(ring, xc - hw, 7, 11, 8, -1, ANNUL);
    for (let k = 0; k < CHARON.spokes; k++) { // (the spokes, built along +y then turned about the spine)
      const sp = tmp((t) => box(t, [-1.4, 1.4], [11, CHARON.ringInnerM], [-1.4, 1.4], HULL2, { skip: ['y-', 'y+'] }));
      add(place(sp, rotX((k * Math.PI) / 2 + Math.PI / 4), [xc, 0, 0]).map((p) => ({ ...p, fine: true, spin, ring: name })), null);
    }
    for (const p of ring) out.push({ ...p, spin, ring: name });
  }

  // ── the aft hub (the Rear Power Supply, warm; Pod Bays 3 above and 4 below) ──
  band(out, X(460), X(500), 18, 18, 12, () => WARM);
  disc(out, X(460), 11, 18, 12, 1, ANNUL); disc(out, X(500), 7, 18, 12, -1, ANNUL);
  box(out, [X(490), X(466)], [-6, 6], [17, 31], HULL); box(out, [X(490), X(466)], [-6, 6], [-31, -17], HULL);
  lamp(out, X(466) + 0.15, 0, 24, 4, 3, 6); lamp(out, X(466) + 0.15, 0, -24, 4, 3, 7);

  // ── the truss: chords and braces, cargo, the argon tanks, the radiator wings on their standoffs ──
  for (const [y, z] of [[-6, -6], [6, -6], [-6, 6], [6, 6]]) box(out, [X(640), X(500)], [y - 0.7, y + 0.7], [z - 0.7, z + 0.7], HULL2);
  for (let s = 510; s <= 630; s += 20) add(tmp((t) => box(t, [X(s) - 0.4, X(s) + 0.4], [-6, 6], [-6, 6], HULL2, { skip: ['x+', 'x-'] })), { fine: true });
  for (const [s0, s1, z0, z1] of [[508, 530, 8, 16], [540, 560, 8, 16], [520, 544, -16, -8], [572, 596, -16, -8]]) box(out, [X(s1), X(s0)], [-5, 5], [z0, z1], CARGO);
  for (const z of [11, -11]) { // (the argon tanks: a cylinder with its ends)
    const tank = [];
    band(tank, X(600), X(634), 5, 5, 8, () => TANK); disc(tank, X(600), 0, 5, 8, 1, TANK); disc(tank, X(634), 0, 5, 8, -1, TANK);
    add(place(tank, [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [0, 0, z]), null);
  }
  for (const side of [-1, 1]) {
    // a radiator panel each side (140 m long, 130 m tall, thin), held off the truss on standoffs
    const y0 = side * 14, y1 = side * 16.4;
    box(out, [X(640), X(500)], [Math.min(y0, y1), Math.max(y0, y1)], [-65, 65], (k) => (k[0] === 'y' ? RAD : RAD_EDGE));
    for (const [s, z] of [[515, 40], [515, -40], [625, 40], [625, -40]]) add(tmp((t) => box(t, [X(s) - 0.6, X(s) + 0.6], [side > 0 ? 6 : -14, side > 0 ? 14 : -6], [z - 0.6, z + 0.6], HULL2)), { fine: true });
  }

  // ── the reactor behind its shadow shield ──
  band(out, X(640), X(646), 16, 16, 12, () => HULL2); disc(out, X(640), 0, 16, 12, 1, HULL); disc(out, X(646), 0, 16, 12, -1, HULL2);
  band(out, X(646), X(680), 7, 7, 8, () => DRIVE);
  band(out, X(660), X(664), 9, 9, 8, () => HULL2);
  disc(out, X(680), 0, 7, 8, -1, DRIVE);

  // ── the drive array: four magnetoplasma thrusters on a plate, the whole of it canted 45.3 degrees toward starboard ──
  {
    const arr = [];
    band(arr, 0, -6, 10, 10, 8, () => HULL2); disc(arr, 0, 0, 10, 8, 1, DRIVE); disc(arr, -6, 0, 10, 8, -1, DRIVE);
    for (const [y, z] of [[4.5, 4.5], [-4.5, 4.5], [-4.5, -4.5], [4.5, -4.5]]) {
      const bell = [], at = (v) => [v[0], v[1] + y, v[2] + z];
      band(bell, -6, -20, 2.2, 4.8, 6, () => DRIVE); disc(bell, -20, 0, 4.4, 6, -1, [24, 22, 24]);
      arr.push(...bell.map((p) => ({ ...p, pts: p.pts.map(at) })));
    }
    const th = (CHARON.cantDeg * Math.PI) / 180;
    add(place(arr, rotZ(-th), [X(680), 0, 0]), null); // (turned so its thrust, aft, points a little to starboard)
  }
  cache = out;
  return out;
}

/** Triangles in a mesh (a face of n points is n - 2). */
export const triCount = (mesh) => mesh.reduce((s, p) => s + p.pts.length - 2, 0);
