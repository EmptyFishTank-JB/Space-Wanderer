// The Cloud Spire: an aerostat station hanging in a giant's air like a deep-sea buoy, from the user's concept (and
// assets/concepts/stations/aerostat/tower/*.jpg). A great ribbed, oblate lifting envelope with lightning arrestors round
// it; tension cables down to an industrial tower banded in hazard yellow; at its middle a ring deck with its windows
// (the promenade), four round pads on trussed arms out from it, a ring of gas tanks under it, and a tapered intake
// funnel reaching down into the storm bands to draw off their volatiles.
//
// Sagan Spire, over Mavis 1102: named for Carl Sagan, who with Edwin Salpeter imagined life floating in a giant's
// clouds. It holds station (its fans against the wind) high in the air over the cloud tops, so it's fixed to the
// world's turning frame: where a ship flying near it is, its pads stand still under it.
//
// Its model is in meters, x fore, y starboard, z up from the pads' deck; its place in km, body-fixed. Pure.
import { v3, atLatLon, rotate } from './world3d.js';
import { hash } from '../render/gfx.js';
import { carrierMesh, carrierContact, carrierTubeMesh, carrierHoloMesh, carrierLanes, CARRIER, CARRIER_PADS } from './carrier.js';

/** How much bigger the built spire is than its drawing (the pads big enough for the biggest ships to come). */
export const SPIRE_K = 2.5;
/** The spire's shape as drawn (m): what's solid, and where the pads are. */
const SPIRE0 = {
  env: { rx: 270, rz: 165, z: 560 }, // the lifting envelope: an oblate spheroid
  deck: { r: 98, z0: -12, z1: 22 }, // the ring deck with its promenade
  tower: { r: 52, z0: -110, z1: 318 }, // the core, up to its head (the envelope floats above it, on its cables)
  funnel: { r0: 40, r1: 12, z0: -110, z1: -420 }, // the intake, tapering down
  pad: { r: 58, d: 205, top: 6 }, // four round pads, each 205 m out on its arm, their tops 6 m up
};
/** Each pad's arm platform (in the drawing's units, out along the pad's direction): from the ring deck's wall to the pad's
 * edge, its half width and depth; the tube head at its end (its length, half width, height). */
const ARM0 = { r0: 96, r1: 149, hw: 14, depth: 8, len: 7, headW: 4.2, headH: 5 };
/** The boarding tube: its radius and its height over the pad (m). */
const TUBE = { r: 3.2, z: 4.5 };
const PADS0 = [0, 1, 2, 3].map((i) => { const a = Math.PI / 4 + (i * Math.PI) / 2; return { n: i + 1, x: Math.cos(a) * SPIRE0.pad.d, y: Math.sin(a) * SPIRE0.pad.d }; });
const scaled = (o) => (typeof o === 'number' ? o * SPIRE_K : Object.fromEntries(Object.entries(o).map(([k, v]) => [k, scaled(v)])));
/** The spire's shape as built (m), SPIRE_K times its drawing. */
export const SPIRE = scaled(SPIRE0);
export const SPIRE_PADS = PADS0.map((q) => ({ n: q.n, x: q.x * SPIRE_K, y: q.y * SPIRE_K }));
/** The arm platforms, built (m). */
export const SPIRE_ARM = scaled(ARM0);

/** Mavis 1102's spire: its name, where on the world it stands (rad) and how high over the 1-bar level (km). */
export const SAGAN = { id: 'sagan', name: 'Sagan Spire', lat: 0.42, lon: 2.35, altKm: 18 };

// ───────── the aerostats: Mavis 1102's stations in its air ─────────
/** The Huygens Carrier (carrier.js): over the storm's northern edge, lower, its deck along the wind. */
export const HUYGENS = { id: 'huygens', name: 'Huygens Carrier', lat: 0.335, lon: 0.62, altKm: 14, kind: 'carrier', heading: Math.PI / 2 };
/** Every aerostat there is: where on its world, how high, which way it heads, and of what kind. */
export const AEROSTATS = [{ ...SAGAN, kind: 'spire', heading: 0 }, HUYGENS];
/**
 * What each kind of aerostat is: its pads (m, its frame: { n, x, y }), their tops and size, its model, its hologram,
 * its boarding tube, its contact (what's solid, what's landed on), its traffic's lanes, and its concourse.
 */
// glb: the hook for a kind drawn from Blender's export, a set of .glb files (src/models/glb/view.js GlbSet; docs/engine/glb-loader.md): the URL of the set's manifest.json
// (Sagan Spire's will be 'assets/stations/sagan-spire/manifest.json', made by node tools/glb-manifest.mjs from the folder SPIRE_HANDOVER.md asks for). null: the procedural mesh
// below, as today. Once set, the card draws the set (its exterior levels, its zones round the eye) as soon as it has something to show, and `mesh` stays for the processor,
// the system map and until then; the pads, lanes and contact below stay the kind's own until the spire's markers (land_N) are wired to them.
export const AERO_KINDS = {
  spire: { label: 'aerostat', glb: null, pads: () => SPIRE_PADS, padTop: () => SPIRE.pad.top, padR: () => SPIRE.pad.r, mesh: () => spireMesh(), holo: () => spireHoloMesh(), tube: (n, k) => tubeMesh(n, k), contact: (ap, c, input) => spireContact(ap, c, input), lanes: (pad, hgt, az, az2) => spireLanes(pad, hgt, az, az2), concourse: 'promenade', toHall: 'THROUGH THE BOARDING TUBE TO THE PROMENADE', reachM: 1600 },
  carrier: { label: 'aerostat carrier', glb: null, pads: () => CARRIER_PADS, padTop: () => CARRIER.pad.top, padR: () => CARRIER.pad.half, mesh: () => carrierMesh(), holo: () => carrierHoloMesh(), tube: (n, k) => carrierTubeMesh(n, k), contact: (ap, c, input) => carrierContact(ap, c, input), lanes: (pad, hgt, az, az2) => carrierLanes(pad, hgt, az, az2), concourse: 'keel', toHall: 'THROUGH THE TUBE TO THE KEEL GALLERY', reachM: 1300 },
};
/** An aerostat's kind. */
export const kindOf = (ap) => AERO_KINDS[ap.kind];
/** What the airlock's E says, docked at an aerostat with its tube sealed: where the tube goes (its kind's concourse: the spire's promenade, the carrier's Keel Gallery; short enough for the prompt's 46 characters with its key). */
export const tubeLabel = (ap) => ((ap && AERO_KINDS[ap.kind]) || AERO_KINDS.spire).toHall;
/**
 * The aerostats in a scene, where their world is there: each { id, name, kind, body, P (its middle, body-fixed km),
 * f, r, u (its axes, body-fixed), L (its frame, m, to body-fixed km), pads: [{ n, P }] }.
 */
export function aerostatsOf(scene) {
  if (scene._aero !== undefined) return scene._aero;
  const body = scene.bodies.find((b) => b.b && b.b.authored === 'mavis');
  if (!body) return (scene._aero = []);
  return (scene._aero = AEROSTATS.map((def) => {
    const n = atLatLon(body, def.lat, def.lon), ax = body.basis[2];
    const north = v3.norm(v3.sub(ax, v3.mul(n, v3.dot(ax, n)))), f = rotate(north, n, def.heading || 0), r = v3.norm(v3.cross(n, f)), u = n;
    const P = v3.mul(n, body.R + def.altKm);
    const L = (x, y, z) => v3.add(P, v3.add(v3.add(v3.mul(f, x / 1000), v3.mul(r, y / 1000)), v3.mul(u, z / 1000)));
    const K = AERO_KINDS[def.kind], pads = K.pads().map((q) => ({ n: q.n, P: L(q.x, q.y, K.padTop()) }));
    return { ...def, body, P, f, r, u, L, pads };
  }));
}
/** An aerostat by its id, or null. */
export const aerostatById = (scene, id) => aerostatsOf(scene).find((a) => a.id === id) || null;
/** The aerostat a craft is near (within km, in its world's air), or null. */
export function aerostatNear(scene, c, km = 8) {
  if (!c.fr || c.fr.kind !== 'spin') return null;
  let best = null, bd = km;
  for (const a of aerostatsOf(scene)) { if (a.body.id !== c.fr.id) continue; const d = v3.len(v3.sub(c.p, a.P)); if (d < bd) { bd = d; best = a; } }
  return best;
}
/** The spire, Sagan Spire, if its world is there (as aerostatsOf has it). */
export const spireOf = (scene) => aerostatById(scene, 'sagan');
/** Where the spire is in the world now: its middle (km) and its axes, turned with its world. */
export function spireWorld(scene, sp) {
  const b = sp.body, w = (v) => rotate(v, b.axis, b.spin);
  return { p: v3.add(b.c, w(sp.P)), f: w(sp.f), r: w(sp.r), u: w(sp.u) };
}

/**
 * The legs a visiting ship flies to and from a spire's pad (m, the spire's frame): in along the pad's arm (so it never
 * crosses the tower or the envelope) from a drop point high out on that side; out, up and away along the arm.
 */
export function spireLanes(pad, hgt, az, az2) {
  const P = SPIRE.pad, dl = Math.hypot(pad.x, pad.y), out = [pad.x / dl, pad.y / dl];
  const sit = [pad.x, pad.y, P.top + hgt / 2 + 2], hover = [pad.x, pad.y, P.top + 140];
  const lane = (k, z) => [pad.x + out[0] * k, pad.y + out[1] * k, z];
  const ang = Math.atan2(pad.y, pad.x), drop = [Math.cos(ang + az) * 14000, Math.sin(ang + az) * 14000, 3500], away = [Math.cos(ang + az2) * 16000, Math.sin(ang + az2) * 16000, 6000];
  return {
    drop, sit, face: [-out[0], -out[1], 0], turnAt: 0.78, out,
    inLegs: [[0, drop], [0.55, lane(2200, 900)], [0.78, lane(500, 300)], [0.9, hover], [1, sit]],
    outLegs: [[0, sit], [0.12, hover], [0.3, lane(600, 400)], [0.55, lane(2600, 1500)], [1, away]],
  };
}

/**
 * A craft near the spire (in its world's turning frame): kept out of what's solid, set down on a pad. The tower, the
 * ring deck, the funnel and the envelope push it back out (hard, a knock to the hull); a pad's top is ground: come
 * down on it gear down, slow and level, and the ship lands. Returns 'landed' with the pad, or null.
 */
export function spireContact(sp, c, input) {
  const d = v3.sub(c.p, sp.P), x = v3.dot(d, sp.f) * 1000, y = v3.dot(d, sp.r) * 1000, z = v3.dot(d, sp.u) * 1000;
  const S0 = SPIRE, reach = S0.pad.d + S0.pad.r + 60;
  if (x * x + y * y > reach * reach || z < S0.funnel.z1 - 80 || z > S0.env.z + S0.env.rz + 80) return null; // (nowhere near it)
  const toW = (lx, ly, lz) => v3.add(sp.P, v3.add(v3.add(v3.mul(sp.f, lx / 1000), v3.mul(sp.r, ly / 1000)), v3.mul(sp.u, lz / 1000)));
  const knock = (nrm) => {
    // pushed out along nrm (local), its speed into the surface taken away; a knock if it came in hard
    const nw = v3.norm(v3.add(v3.add(v3.mul(sp.f, nrm[0]), v3.mul(sp.r, nrm[1])), v3.mul(sp.u, nrm[2])));
    const vin = v3.dot(c.v, nw);
    if (vin < 0) { c.v = v3.sub(c.v, v3.mul(nw, vin * 1.3)); c.impact = Math.max(c.impact || 0, -vin * 1000 * 0.8); c.shake = 0.4; }
  };
  const rr = Math.hypot(x, y), S = SPIRE, clear = (c.spec.clear || 0.003) * 1000, hull = Math.max(4, clear);
  // the pads: their tops ground, their rims and undersides solid
  for (const pad of SPIRE_PADS) {
    const dx = x - pad.x, dy = y - pad.y, dr = Math.hypot(dx, dy);
    if (dr > S.pad.r) continue;
    const above = z - S.pad.top;
    if (above >= clear || above < -14 - clear) continue;
    if (above < -7) { c.p = toW(x, y, S.pad.top - 14 - clear); knock([0, 0, -1]); return null; } // (up into its underside)
    c.p = toW(x, y, S.pad.top + clear);
    const up = sp.u, vr = v3.dot(c.v, up);
    if (c.gear && -vr < 0.007 && v3.dot(c.u, up) > 0.82 && !(input && input.up > 0)) return { landed: true, pad: pad.n };
    if (vr < 0) knock([0, 0, 1]);
    return null;
  }
  // the arms' platforms, flush with the pads: their tops walked on (not landed on), their tube heads solid
  const A = SPIRE_ARM;
  for (const pad of SPIRE_PADS) {
    const dl = Math.hypot(pad.x, pad.y), ux = pad.x / dl, uy = pad.y / dl, u = x * ux + y * uy, v = -x * uy + y * ux;
    if (u < A.r0 || u > A.r1 || Math.abs(v) > A.hw + hull) continue;
    const top = u > A.r1 - A.len && Math.abs(v) < A.headW + hull ? S.pad.top + A.headH : S.pad.top, above = z - top;
    if (above >= clear || above < -A.depth - clear - (top - S.pad.top)) continue;
    if (above < -(top - S.pad.top) - A.depth * 0.5) { c.p = toW(x, y, S.pad.top - A.depth - clear); knock([0, 0, -1]); return null; } // (up into its underside)
    c.p = toW(x, y, top + clear);
    if (v3.dot(c.v, sp.u) < 0) knock([0, 0, 1]);
    return null;
  }
  // the ring deck, the core and the funnel: upright cylinders (the funnel tapering)
  const solid = (r0, z0, z1) => z > z0 - hull && z < z1 + hull && rr < r0 + hull;
  let R0 = 0;
  if (solid(S.deck.r, S.deck.z0, S.deck.z1)) R0 = S.deck.r;
  else if (solid(S.tower.r, S.tower.z0, S.tower.z1)) R0 = S.tower.r;
  else if (z < S.funnel.z0 && z > S.funnel.z1 - hull) { const k = (S.funnel.z0 - z) / (S.funnel.z0 - S.funnel.z1); R0 = S.funnel.r0 + (S.funnel.r1 - S.funnel.r0) * Math.min(1, k); if (rr > R0 + hull) R0 = 0; }
  if (R0 && rr > 1e-3) { const k = (R0 + hull) / rr; c.p = toW(x * k, y * k, z); knock([x / rr, y / rr, 0]); return null; }
  // the envelope
  const E = S.env, ex = rr / (E.rx + hull), ez = (z - E.z) / (E.rz + hull), e2 = ex * ex + ez * ez;
  if (e2 < 1 && e2 > 1e-6) {
    const k = 1 / Math.sqrt(e2), nx = (x / (E.rx * E.rx)), ny = (y / (E.rx * E.rx)), nz = ((z - E.z) / (E.rz * E.rz)), nl = Math.hypot(nx, ny, nz) || 1;
    c.p = toW(x * k, y * k, E.z + (z - E.z) * k); knock([nx / nl, ny / nl, nz / nl]);
  }
  return null;
}

// ───────── its model ─────────
let meshCache = null;
const WHITE = [198, 194, 186], WHITE2 = [176, 172, 165], RIB = [118, 118, 116], STEEL = [96, 98, 104], DARK = [58, 60, 66];
const YELLOW = [212, 176, 52], RUST = [128, 92, 70], DECK = [70, 72, 78], CABLE = [52, 54, 58];
const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const jit = (i, j, s, k = 0.08) => 1 + (hash(i, j, s) - 0.5) * k;

/**
 * The spire's polygons ({ pts, n, c, kind, tag }, in m). Detailed rather than blocky: the envelope's panels and ribs,
 * its belts and arrestors; the cables; the tower's sections, bands, windows and pipes; the ring deck's promenade
 * glazing; the pads with their markings, rims, lights and trussed arms; the tank ring; the funnel's ribs and rings.
 */
export function spireMesh() {
  if (meshCache) return meshCache;
  const out = [];
  let fine = false; // (the small parts, drawn only near: fine(() => ...))
  const small = (f) => { fine = true; f(); fine = false; };
  const push = (pts, c, kind = 'ext', tag, n) => {
    if (n === undefined) {
      const a = pts[0], b = pts[1], cc = pts[2], nn = v3.cross(v3.sub(b, a), v3.sub(cc, a)), l = v3.len(nn);
      n = l > 1e-9 ? v3.mul(nn, 1 / l) : null;
    }
    out.push({ pts, n, c, kind, ...(tag ? { tag } : {}), ...(fine ? { fine: true } : {}) });
  };
  // a face whose normal points away from `from` (a point inside): turned the right way whichever order it came in
  const face = (pts, c, from, kind, tag) => {
    // its normal by Newell's method (sound for a quad with two corners the same, as at a sphere's pole)
    let nn = [0, 0, 0];
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; nn = [nn[0] + (p[1] - q[1]) * (p[2] + q[2]), nn[1] + (p[2] - q[2]) * (p[0] + q[0]), nn[2] + (p[0] - q[0]) * (p[1] + q[1])]; }
    if (v3.len(nn) < 1e-9) return; // (no area: nothing to draw)
    nn = v3.norm(nn);
    const mid = pts.reduce((s, p) => v3.add(s, v3.mul(p, 1 / pts.length)), [0, 0, 0]);
    if (v3.dot(nn, v3.sub(mid, from)) < 0) { pts = pts.slice().reverse(); push(pts, c, kind, tag, v3.mul(nn, -1)); }
    else push(pts, c, kind, tag, nn);
  };
  const ring = (r, z, k, N) => [Math.cos((k / N) * Math.PI * 2) * r, Math.sin((k / N) * Math.PI * 2) * r, z];
  // a band of a surface of revolution between two rings (r0, z0) and (r1, z1), N sides, colored by side
  const band = (r0, z0, r1, z1, N, col, kind = 'ext', tag) => {
    for (let k = 0; k < N; k++) {
      const c = typeof col === 'function' ? col(k) : col;
      if (!c) continue;
      face([ring(r0, z0, k, N), ring(r0, z0, k + 1, N), ring(r1, z1, k + 1, N), ring(r1, z1, k, N)], c, [0, 0, (z0 + z1) / 2], typeof kind === 'function' ? kind(k) : kind, tag);
    }
  };
  const disc = (r, z, N, c, up, tag, cx = 0, cy = 0) => {
    for (let k = 0; k < N; k++) {
      const a = ring(r, z, k, N), b = ring(r, z, k + 1, N);
      const pts = [[cx, cy, z], [cx + a[0], cy + a[1], z], [cx + b[0], cy + b[1], z]];
      push(up ? pts : pts.reverse(), c, 'ext', tag, [0, 0, up ? 1 : -1]);
    }
  };
  // a beam between two points, w wide (m): two crossed flat strips, seen from any side
  const beam = (A, B, w, c) => {
    const d = v3.norm(v3.sub(B, A)), s1 = v3.norm(v3.cross(d, Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), s2 = v3.cross(d, s1);
    for (const s of [s1, s2]) { const o = v3.mul(s, w / 2); push([v3.sub(A, o), v3.add(A, o), v3.add(B, o), v3.sub(B, o)], c, 'ext', null, null); }
  };
  const box = (cx, cy, z0, sx, sy, sz, c) => { const p = (x, y, z) => [cx + x, cy + y, z]; const C = [cx, cy, z0 + sz / 2]; for (const q of [[p(-sx, -sy, z0), p(sx, -sy, z0), p(sx, -sy, z0 + sz), p(-sx, -sy, z0 + sz)], [p(sx, -sy, z0), p(sx, sy, z0), p(sx, sy, z0 + sz), p(sx, -sy, z0 + sz)], [p(sx, sy, z0), p(-sx, sy, z0), p(-sx, sy, z0 + sz), p(sx, sy, z0 + sz)], [p(-sx, sy, z0), p(-sx, -sy, z0), p(-sx, -sy, z0 + sz), p(-sx, sy, z0 + sz)], [p(-sx, -sy, z0 + sz), p(sx, -sy, z0 + sz), p(sx, sy, z0 + sz), p(-sx, sy, z0 + sz)]]) face(q, c, C); };
  const lamp = (p, c, s = 1.6, tag) => push([[p[0] - s, p[1], p[2]], [p[0], p[1] - s, p[2] + s * 0.4], [p[0] + s, p[1], p[2]], [p[0], p[1] + s, p[2] - s * 0.4]], c, 'lamp', tag, null);

  // ── the envelope: an oblate spheroid of panels, weathered off-white, rust running down its lower curve ──
  const E = SPIRE0.env, NL = 36, NA = 16;
  const at = (k, j, lift = 0) => { const th = -Math.PI / 2 + (j / NA) * Math.PI, rr = (E.rx + lift) * Math.cos(th); return [Math.cos((k / NL) * Math.PI * 2) * rr, Math.sin((k / NL) * Math.PI * 2) * rr, E.z + (E.rz + lift) * Math.sin(th)]; };
  for (let j = 0; j < NA; j++) for (let k = 0; k < NL; k++) {
    let c = shade((k + j) % 2 ? WHITE : WHITE2, jit(k, j, 3));
    if (j >= 6 && j <= 7 && (k % 9 === 2 || k % 9 === 3)) c = shade(YELLOW, jit(k, j, 4)); // hazard panels
    if (j < 5 && hash(k, j, 7) < 0.3) c = v3.add(v3.mul(c, 0.55), v3.mul(RUST, 0.45)); // streaks under it
    face([at(k, j), at(k + 1, j), at(k + 1, j + 1), at(k, j + 1)], c, [0, 0, E.z]);
  }
  // its ribs: raised meridians, every third panel line
  small(() => { for (let k = 0; k < NL; k += 3) for (let j = 1; j < NA - 1; j++) {
    const a0 = at(k, j, 2.5), a1 = at(k, j + 1, 2.5), t0 = at(k + 0.12, j, 2.5), t1 = at(k + 0.12, j + 1, 2.5);
    face([a0, t0, t1, a1], RIB, [0, 0, E.z]);
  } });
  // two belts round it: the equator's girder and a lower one, with their running lights
  for (const [th, hgt] of [[0, 14], [-0.48, 9]]) {
    const r0 = E.rx * Math.cos(th) + 3, z0 = E.z + E.rz * Math.sin(th);
    band(r0, z0 - hgt / 2, r0, z0 + hgt / 2, 48, (k) => (k % 2 ? STEEL : DARK));
    small(() => { for (let k = 0; k < 24; k++) lamp(ring(r0 + 1, z0, k + 0.5, 24), k % 6 === 0 ? [255, 60, 40] : [255, 190, 90], 1.8, k % 6 === 0 ? 'beacon' : null); });
  }
  // the crown: a cap ring and a mast with its beacon; lightning arrestors round the top and hanging round the rim
  band(40, E.z + E.rz - 2, 30, E.z + E.rz + 10, 16, STEEL);
  disc(30, E.z + E.rz + 10, 16, DARK, true);
  beam([0, 0, E.z + E.rz + 10], [0, 0, E.z + E.rz + 70], 3, STEEL);
  lamp([0, 0, E.z + E.rz + 72], [255, 50, 40], 3, 'beacon');
  const spike = (base, tip, w, c) => { const d = v3.norm(v3.sub(tip, base)), s = v3.norm(v3.cross(d, [0, 0, 1].map((v, i) => (i === 0 ? 0.3 : v)))), t = v3.cross(d, s); for (let q = 0; q < 3; q++) { const a = (q / 3) * Math.PI * 2, b = ((q + 1) / 3) * Math.PI * 2, A = v3.add(base, v3.add(v3.mul(s, Math.cos(a) * w), v3.mul(t, Math.sin(a) * w))), B = v3.add(base, v3.add(v3.mul(s, Math.cos(b) * w), v3.mul(t, Math.sin(b) * w))); face([A, B, tip], c, base); } };
  small(() => { for (let k = 0; k < 12; k++) { const b = at(k * 3 + 1.5, NA - 3), tip = v3.add(b, v3.mul(v3.norm(v3.sub(b, [0, 0, E.z - 80])), 38)); spike(b, tip, 2.2, STEEL); }
  for (let k = 0; k < 20; k++) { const b = ring(E.rx + 2, E.z - 10, k + 0.25, 20), tip = [b[0] * 1.03, b[1] * 1.03, b[2] - 55]; spike(b, tip, 2, STEEL); } });
  // on each of those rods, a little wind rotor: a hub and three blades, turning in the wind (each its own pace and way)
  small(() => { for (let k = 0; k < 20; k++) {
    const b = ring(E.rx + 2, E.z - 10, k + 0.25, 20), c = [b[0] * 1.015, b[1] * 1.015, b[2] - 26], w = (1.6 + hash(k, 5, 31) * 2.4) * (k % 3 ? 1 : -1);
    const spin = { c, ax: [0, 0, 1], w };
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + k, d = [Math.cos(a), Math.sin(a), 0], sd = [-d[1], d[0], 0], tip = v3.add(c, v3.mul(d, 9)), root = v3.add(c, v3.mul(d, 1.2));
      // (pitched a little, as a blade is)
      const p0 = v3.add(root, v3.add(v3.mul(sd, 1.1), [0, 0, 0.4])), p1 = v3.add(tip, v3.add(v3.mul(sd, 0.7), [0, 0, 0.3])), p2 = v3.add(tip, v3.add(v3.mul(sd, -0.7), [0, 0, -0.3])), p3 = v3.add(root, v3.add(v3.mul(sd, -1.1), [0, 0, -0.4]));
      out.push({ pts: [p0, p1, p2, p3], n: null, c: i === 0 ? YELLOW : WHITE2, kind: 'ext', fine: true, spin });
    }
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2, a2 = ((i + 1) / 6) * Math.PI * 2; face([[c[0] + Math.cos(a) * 1.4, c[1] + Math.sin(a) * 1.4, c[2] - 1.2], [c[0] + Math.cos(a2) * 1.4, c[1] + Math.sin(a2) * 1.4, c[2] - 1.2], [c[0] + Math.cos(a2) * 1.4, c[1] + Math.sin(a2) * 1.4, c[2] + 1.2], [c[0] + Math.cos(a) * 1.4, c[1] + Math.sin(a) * 1.4, c[2] + 1.2]], DARK, c); }
  } });

  // ── the tension cables: from under the envelope down to the tower's collar, and from its rim to the ring deck ──
  // (the envelope isn't joined to the tower: the station hangs from it by these alone)
  for (let k = 0; k < 24; k++) beam(at(k * (NL / 24), 3, -1), ring(29, 304, k + 0.5, 24), 1.4, CABLE);
  for (let k = 0; k < 16; k++) beam(ring(E.rx * 0.93, E.z - E.rz * 0.4, k + 0.2, 16), ring(SPIRE0.deck.r - 6, SPIRE0.deck.z1 + 2, k + 0.2, 16), 1.2, CABLE);
  small(() => { for (let k = 0; k < 24; k++) { const a = ring(29, 304, k + 0.5, 24); box(a[0], a[1], 300, 1.6, 1.6, 4, DARK); } }); // (their anchor shackles round the head)

  // ── the tower: its sections up from the deck, banded, windowed, piped ──
  const T = 28;
  const sec = (r0, z0, r1, z1, col) => band(r0, z0, r1, z1, T, col);
  // its head: a capped drum, open to the sky between it and the envelope
  band(32, 300, 30, 304, T, DARK); disc(30, 304, T, DARK, true);
  sec(32, 300, 32, 230, (k) => shade(WHITE2, jit(k, 2, 9)));
  band(33, 262, 33, 270, T, (k) => (k % 2 ? [255, 214, 150] : DARK), (k) => (k % 2 ? 'lamp' : 'ext')); // a lit window band
  band(44, 230, 32, 236, T, STEEL);
  sec(44, 230, 44, 150, (k) => shade(k % 7 === 3 ? WHITE2 : WHITE, jit(k, 3, 9)));
  band(45, 196, 45, 206, T, (k) => (k % 2 ? YELLOW : shade(YELLOW, 0.6))); // the hazard band, chevroned
  band(45, 168, 45, 174, T, (k) => (k % 3 ? [255, 214, 150] : DARK), (k) => (k % 3 ? 'lamp' : 'ext'));
  band(52, 150, 44, 158, T, STEEL);
  sec(52, 150, 52, 60, (k) => shade(WHITE, jit(k, 4, 9)));
  band(53, 96, 53, 104, T, YELLOW);
  band(53, 120, 53, 126, T, (k) => (k % 2 ? [255, 214, 150] : DARK), (k) => (k % 2 ? 'lamp' : 'ext'));
  band(60, 60, 52, 66, T, STEEL);
  sec(60, 60, 60, SPIRE0.deck.z1, (k) => shade(WHITE2, jit(k, 5, 9)));
  // pipes up its sides, and a few boxes of plant on it
  small(() => { for (let k = 0; k < 8; k++) { const a = ring(54, 0, k + 0.5, 8); beam([a[0], a[1], SPIRE0.deck.z1], [a[0] * 0.86, a[1] * 0.86, 228], 2.4, k % 2 ? STEEL : RUST); } });
  for (let k = 0; k < 6; k++) { const a = ring(19, 0, k, 6); box(a[0], a[1], 304, 4, 4, 6 + (k % 3) * 3, k % 2 ? STEEL : WHITE2); }
  // antennas and a dish on the tower's head
  beam([8, 0, 304], [8, 0, 350], 1.5, STEEL); beam([-6, 6, 304], [-6, 6, 336], 1.2, STEEL);
  lamp([8, 0, 351], [255, 50, 40], 1.6, 'beacon');
  for (let k = 0; k < 8; k++) face([[-12, -10, 322], [-12 + Math.cos((k / 8) * 6.283) * 7, -10, 322 + Math.sin((k / 8) * 6.283) * 7], [-12 + Math.cos(((k + 1) / 8) * 6.283) * 7, -10, 322 + Math.sin(((k + 1) / 8) * 6.283) * 7]], WHITE, [-12, -18, 322]);

  // ── the ring deck: its rim, the promenade's tall canted windows lit warm, its roof and floor ──
  const D = SPIRE0.deck;
  band(D.r - 6, D.z1, 60, D.z1 + 8, 40, STEEL);
  // the canted wall, steel, and in it two rows of small panes, lit warm from the promenade, framed between
  band(D.r, D.z0 + 8, D.r - 6, D.z1, 40, (k) => shade(STEEL, jit(k, 8, 9)));
  // (from afar, the wall's a band of warm light)
  band(D.r + 0.2, D.z0 + 10, D.r - 4.6, D.z1 - 2, 40, [190, 160, 110], 'lamp', 'far');
  small(() => { for (const [za, zb] of [[D.z0 + 10, D.z0 + 15], [D.z0 + 17, D.z0 + 22]]) {
    const N = 120;
    for (let k = 0; k < N; k++) {
      if (k % 4 === 3) continue; // (a frame every fourth)
      const t0 = (k + 0.12) / N, t1 = (k + 0.88) / N, rr = (z) => D.r - ((z - D.z0 - 8) / (D.z1 - D.z0 - 8)) * 6 + 0.4;
      const pt = (t, z) => [Math.cos(t * Math.PI * 2) * rr(z), Math.sin(t * Math.PI * 2) * rr(z), z];
      const lit = hash(k, za, 21) < 0.8;
      face([pt(t0, za), pt(t1, za), pt(t1, zb), pt(t0, zb)], lit ? [232, 196, 132] : [70, 90, 100], [0, 0, (za + zb) / 2], lit ? 'lamp' : 'glass');
    }
  } });
  band(D.r, D.z0, D.r, D.z0 + 8, 40, (k) => (k % 10 < 5 ? YELLOW : DARK));
  disc(D.r, D.z0, 40, DECK, false);
  small(() => { for (let k = 0; k < 20; k++) lamp(ring(D.r + 1, D.z0 + 4, k + 0.5, 20), [255, 190, 90], 1.4); });

  // ── the pads: each a round deck on its trussed arms, its marks, its rim and lights ──
  const P = SPIRE0.pad;
  for (const pd of PADS0) {
    const cx = pd.x, cy = pd.y, ang = Math.atan2(cy, cx);
    disc(P.r, P.top, 24, DECK, true, null, cx, cy);
    // the touchdown ring and the pad's own ring (lit for the pad you're given), and a cross
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2, b = ((k + 1) / 24) * Math.PI * 2, rr = [P.r * 0.62, P.r * 0.7];
      const q = (r, t) => [cx + Math.cos(t) * r, cy + Math.sin(t) * r, P.top + 0.1];
      push([q(rr[0], a), q(rr[1], a), q(rr[1], b), q(rr[0], b)], YELLOW, 'ext', null, [0, 0, 1]);
      const r2 = [P.r * 0.88, P.r * 0.93];
      out.push({ pts: [q(r2[0], a), q(r2[1], a), q(r2[1], b), q(r2[0], b)], n: [0, 0, 1], c: [200, 200, 200], kind: 'ext', tag: 'padring', pad: pd.n });
    }
    for (const t of [0, Math.PI / 2]) { const c0 = Math.cos(ang + t), s0 = Math.sin(ang + t), w = 2.2, L2 = P.r * 0.4; push([[cx - c0 * L2 - s0 * w, cy - s0 * L2 + c0 * w, P.top + 0.15], [cx - c0 * L2 + s0 * w, cy - s0 * L2 - c0 * w, P.top + 0.15], [cx + c0 * L2 + s0 * w, cy + s0 * L2 - c0 * w, P.top + 0.15], [cx + c0 * L2 - s0 * w, cy + s0 * L2 + c0 * w, P.top + 0.15]], [220, 220, 210], 'ext', null, [0, 0, 1]); }
    // its rim and underside
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2, b = ((k + 1) / 24) * Math.PI * 2, q = (r, t, z) => [cx + Math.cos(t) * r, cy + Math.sin(t) * r, z];
      face([q(P.r, a, P.top), q(P.r, b, P.top), q(P.r, b, P.top - 7), q(P.r, a, P.top - 7)], k % 4 < 2 ? WHITE2 : YELLOW, [cx, cy, P.top - 3]);
      face([q(P.r, a, P.top - 7), q(P.r, b, P.top - 7), q(P.r * 0.3, b, P.top - 16), q(P.r * 0.3, a, P.top - 16)], STEEL, [cx, cy, P.top + 20]);
      face([q(P.r * 0.3, a, P.top - 16), q(P.r * 0.3, b, P.top - 16), [cx, cy, P.top - 18]], DARK, [cx, cy, P.top + 20]); // (its underside closed)
      if (k % 2 === 0) out.push({ pts: [q(P.r + 0.5, a, P.top + 0.6), q(P.r + 0.5, a + 0.08, P.top + 0.6), q(P.r + 0.5, a + 0.08, P.top + 2.4), q(P.r + 0.5, a, P.top + 2.4)], n: null, c: k % 6 === 0 ? [255, 60, 40] : [255, 185, 80], kind: 'lamp', tag: 'padlight', pad: pd.n, i: k });
    }
    // the arms: a trussed girder pair from the ring deck, crossed between, and a strut under each
    const dir = [Math.cos(ang), Math.sin(ang), 0], side = [-Math.sin(ang), Math.cos(ang), 0];
    for (const s of [-1, 1]) {
      const o = v3.mul(side, s * 12), A0 = v3.add(v3.mul(dir, D.r - 2), [o[0], o[1], 0]), B0 = v3.add(v3.mul(dir, P.d - P.r * 0.8), [o[0], o[1], 0]);
      const top = (p) => [p[0], p[1], P.top - 8], bot = (p) => [p[0], p[1], P.top - 24];
      beam(top(A0), top(B0), 3, STEEL); beam(bot(A0), bot(B0), 3, STEEL);
      small(() => { for (let i = 0; i < 6; i++) { const a = v3.add(A0, v3.mul(v3.sub(B0, A0), i / 6)), b = v3.add(A0, v3.mul(v3.sub(B0, A0), (i + 1) / 6)); beam(top(a), bot(b), 1.5, DARK); beam(bot(a), top(b), 1.5, DARK); } });
    }
    beam(v3.add(v3.mul(dir, 64), [0, 0, -80]), [cx * 0.82, cy * 0.82, P.top - 16], 3.5, STEEL);
    // the arm's platform: a plated deck on the girders, from the ring deck's wall out to the pad's edge, flush with the
    // pad, where the structure branches out to it; railed, its edges lit; and at its end the tube head, where the
    // boarding tube comes out of the arm to the ship on the pad
    const A = ARM0, Q = (u, v, z) => [dir[0] * u + side[0] * v, dir[1] * u + side[1] * v, z], zt = P.top - 0.3, zb = P.top - A.depth;
    const mid = Q((A.r0 + A.r1) / 2, 0, (zt + zb) / 2);
    face([Q(A.r0, -A.hw, zt), Q(A.r1, -A.hw, zt), Q(A.r1, A.hw, zt), Q(A.r0, A.hw, zt)], DECK, mid);
    for (let i = 0; i < 6; i++) { const u0 = A.r0 + ((A.r1 - A.r0) * i) / 6, u1 = A.r0 + ((A.r1 - A.r0) * (i + 1)) / 6; for (const s of [-1, 1]) face([Q(u0, s * A.hw, zt), Q(u1, s * A.hw, zt), Q(u1, s * A.hw, zb), Q(u0, s * A.hw, zb)], i % 2 ? WHITE2 : YELLOW, mid); }
    face([Q(A.r0, -A.hw, zb), Q(A.r1, -A.hw, zb), Q(A.r1, A.hw, zb), Q(A.r0, A.hw, zb)], STEEL, mid);
    face([Q(A.r1, -A.hw, zt), Q(A.r1, A.hw, zt), Q(A.r1, A.hw, zb), Q(A.r1, -A.hw, zb)], STEEL, mid);
    // a walkway stripe down the middle, and the rails and lights along the edges
    face([Q(A.r0, -1.2, zt + 0.08), Q(A.r1 - A.len, -1.2, zt + 0.08), Q(A.r1 - A.len, 1.2, zt + 0.08), Q(A.r0, 1.2, zt + 0.08)], YELLOW, Q((A.r0 + A.r1) / 2, 0, zt - 5));
    small(() => { for (const s of [-1, 1]) {
      beam(Q(A.r0, s * (A.hw - 0.4), zt + 1.6), Q(A.r1, s * (A.hw - 0.4), zt + 1.6), 0.4, STEEL);
      for (let i = 0; i <= 8; i++) { const u = A.r0 + ((A.r1 - A.r0) * i) / 8; beam(Q(u, s * (A.hw - 0.4), zt), Q(u, s * (A.hw - 0.4), zt + 1.6), 0.3, STEEL); if (i % 2) lamp(Q(u, s * (A.hw + 0.3), zt - 1), i === 7 ? [255, 60, 40] : [255, 190, 90], 0.9); }
    } });
    // the tube head: a squat block at the platform's end, banded, a dark round port in its face toward the pad
    const h0 = A.r1 - A.len, hw = A.headW, top = zt + A.headH, hc = Q((h0 + A.r1) / 2, 0, (zt + top) / 2);
    face([Q(h0, -hw, top), Q(A.r1, -hw, top), Q(A.r1, hw, top), Q(h0, hw, top)], STEEL, hc);
    for (const s of [-1, 1]) face([Q(h0, s * hw, zt), Q(A.r1, s * hw, zt), Q(A.r1, s * hw, top), Q(h0, s * hw, top)], WHITE, hc);
    face([Q(h0, -hw, zt), Q(h0, hw, zt), Q(h0, hw, top), Q(h0, -hw, top)], WHITE2, hc);
    face([Q(A.r1, -hw, zt), Q(A.r1, hw, zt), Q(A.r1, hw, top), Q(A.r1, -hw, top)], WHITE2, hc);
    for (const s of [-1, 1]) face([Q(h0 - 0.05, s * hw * 1.002, top - 1.4), Q(A.r1 + 0.05, s * hw * 1.002, top - 1.4), Q(A.r1 + 0.05, s * hw * 1.002, top - 0.6), Q(h0 - 0.05, s * hw * 1.002, top - 0.6)], YELLOW, hc);
    // (its port: an octagon, dark, a lit rim; the tube runs out of it)
    const pc = Q(A.r1 + 0.06, 0, P.top + TUBE.z / SPIRE_K), pr = TUBE.r / SPIRE_K + 0.5;
    for (let j = 0; j < 8; j++) { const t0 = (j / 8) * Math.PI * 2, t1 = ((j + 1) / 8) * Math.PI * 2, o = (t, rr) => v3.add(pc, [side[0] * Math.cos(t) * rr, side[1] * Math.cos(t) * rr, Math.sin(t) * rr]);
      push([pc, o(t0, pr), o(t1, pr)], [30, 32, 36], 'ext', null, null); push([o(t0, pr), o(t0, pr + 0.4), o(t1, pr + 0.4), o(t1, pr)], [255, 190, 90], 'lamp', null, null); }
    lamp(Q(A.r1 - 1, 0, top + 0.8), [255, 60, 40], 1, 'beacon');
  }

  // ── the tank ring under the deck: spheres, banded ──
  const sphere = (cx, cy, cz, r, c, band2) => { const N = 10, M = 6; for (let j = 0; j < M; j++) for (let k = 0; k < N; k++) { const pt = (kk, jj) => { const th = -Math.PI / 2 + (jj / M) * Math.PI, ph = (kk / N) * Math.PI * 2; return [cx + Math.cos(th) * Math.cos(ph) * r, cy + Math.cos(th) * Math.sin(ph) * r, cz + Math.sin(th) * r]; }; face([pt(k, j), pt(k + 1, j), pt(k + 1, j + 1), pt(k, j + 1)], j === 3 && band2 ? band2 : shade(c, jit(k, j, 11, 0.12)), [cx, cy, cz]); } };
  band(76, D.z0, 66, -34, 32, STEEL);
  sec(66, -34, 50, -110, (k) => shade(WHITE2, jit(k, 6, 9)));
  for (let k = 0; k < 10; k++) { const a = ring(70, 0, k + 0.5, 10); sphere(a[0], a[1], -58, 17, WHITE, YELLOW); }
  // ── the intake funnel: tapering down into the storm, ribbed and ringed, an orange glow in its mouth ──
  const F = SPIRE0.funnel, FN = 8;
  for (let i = 0; i < FN; i++) {
    const z0 = F.z0 + ((F.z1 - F.z0) * i) / FN, z1 = F.z0 + ((F.z1 - F.z0) * (i + 1)) / FN, r0 = F.r0 + ((F.r1 - F.r0) * i) / FN, r1 = F.r0 + ((F.r1 - F.r0) * (i + 1)) / FN;
    sec(r0, z0, r1, z1, (k) => shade(i % 2 ? WHITE2 : STEEL, jit(k, i, 13)));
    band(r1 + 2, z1 + 4, r1 + 2, z1 - 2, T, DARK);
  }
  small(() => { for (let k = 0; k < 12; k++) { const a = ring(F.r0 + 2, F.z0, k, 12), b = ring(F.r1 + 2, F.z1 + 10, k, 12); beam(a, b, 2, RIB); } });
  const m0 = out.length;
  disc(F.r1, F.z1, 12, [255, 120, 50], false);
  for (let i = m0; i < out.length; i++) out[i].kind = 'lamp';
  // built SPIRE_K times its drawing
  for (const p of out) { p.pts = p.pts.map((v) => [v[0] * SPIRE_K, v[1] * SPIRE_K, v[2] * SPIRE_K]); if (p.spin && !p.spin.done) { p.spin.c = v3.mul(p.spin.c, SPIRE_K); p.spin.done = true; } }
  return (meshCache = out);
}

// ───────── the boarding tube ─────────
const tubeCache = new Map();
/**
 * The sealed boarding tube out to a ship on pad n, extended k (0..1) of its run: from where the pad's arm meets it,
 * along over the deck toward the pad's middle, a ribbed pressure tube on a gantry, lit, its collar at the end (m, the
 * spire's frame). From the deck to your ship's airlock, never out in the air.
 */
export function tubeMesh(n, k) {
  const q = Math.round(Math.max(0, Math.min(1, k)) * 24), key = `${n}:${q}`;
  if (tubeCache.has(key)) return tubeCache.get(key);
  const out = [], pad = SPIRE_PADS[n - 1], P = SPIRE.pad;
  const dir = v3.norm([pad.x, pad.y, 0]), side = [-dir[1], dir[0], 0];
  const z = P.top + TUBE.z, r = TUBE.r, s0 = SPIRE_ARM.r1, s1 = s0 + (P.r * 0.7) * (q / 24); // (out of the tube head's port)
  const at = (s, a, rr = r) => v3.add(v3.mul(dir, s), [side[0] * Math.cos(a) * rr, side[1] * Math.cos(a) * rr, z + Math.sin(a) * rr]);
  const segs = Math.max(1, Math.ceil(((s1 - s0) / (P.r * 0.62)) * 8));
  for (let i = 0; i < segs; i++) {
    const a0 = s0 + ((s1 - s0) * i) / segs, a1 = s0 + ((s1 - s0) * (i + 1)) / segs;
    for (let j = 0; j < 8; j++) {
      const t0 = (j / 8) * Math.PI * 2, t1 = ((j + 1) / 8) * Math.PI * 2, pts = [at(a0, t0), at(a1, t0), at(a1, t1), at(a0, t1)];
      const mid = v3.add(v3.mul(dir, (a0 + a1) / 2), [0, 0, z]), cx = v3.mul(v3.add(v3.add(pts[0], pts[1]), v3.add(pts[2], pts[3])), 0.25);
      out.push({ pts, n: v3.norm(v3.sub(cx, mid)), c: j === 2 ? [212, 176, 52] : i % 2 ? [176, 172, 165] : [198, 194, 186], kind: 'ext' });
    }
    // a rib, and a lamp along its top, every section
    for (let j = 0; j < 8; j++) { const t0 = (j / 8) * Math.PI * 2, t1 = ((j + 1) / 8) * Math.PI * 2; out.push({ pts: [at(a1, t0, r + 0.5), at(a1 - 0.8, t0, r + 0.5), at(a1 - 0.8, t1, r + 0.5), at(a1, t1, r + 0.5)], n: null, c: [96, 98, 104], kind: 'ext' }); }
    const L = at((a0 + a1) / 2, Math.PI / 2, r + 0.6);
    out.push({ pts: [[L[0] - 0.6, L[1], L[2]], [L[0], L[1] - 0.6, L[2]], [L[0] + 0.6, L[1], L[2]], [L[0], L[1] + 0.6, L[2]]], n: null, c: [255, 196, 110], kind: 'lamp' });
    // its gantry leg down to the deck
    const g = v3.add(v3.mul(dir, (a0 + a1) / 2), [0, 0, 0]);
    out.push({ pts: [[g[0] - side[0] * 0.8, g[1] - side[1] * 0.8, P.top], [g[0] + side[0] * 0.8, g[1] + side[1] * 0.8, P.top], [g[0] + side[0] * 0.8, g[1] + side[1] * 0.8, z - r], [g[0] - side[0] * 0.8, g[1] - side[1] * 0.8, z - r]], n: null, c: [58, 60, 66], kind: 'ext' });
  }
  // the collar at its end: a ring, green lit once it's on
  for (let j = 0; j < 8; j++) { const t0 = (j / 8) * Math.PI * 2, t1 = ((j + 1) / 8) * Math.PI * 2; out.push({ pts: [at(s1, t0, r + 1), at(s1 + 0.6, t0, r + 1), at(s1 + 0.6, t1, r + 1), at(s1, t1, r + 1)], n: null, c: q >= 24 ? [90, 230, 140] : [255, 150, 60], kind: 'lamp' }); }
  tubeCache.set(key, out);
  return out;
}

/**
 * The spire as the target hologram draws it: its mesh without the small parts, and each pad as a few big faces (its deck
 * a single round face, its rim and its arm), marked keep, so the hologram (which keeps only a dense mesh's biggest faces)
 * always shows the pads.
 */
export function spireHoloMesh() {
  const out = spireMesh().filter((q) => !q.fine && q.tag !== 'far'), P = SPIRE.pad, D = SPIRE.deck, N = 16;
  for (const pd of SPIRE_PADS) {
    const at = (r, t, z) => [pd.x + Math.cos(t) * r, pd.y + Math.sin(t) * r, z], ts = [...Array(N).keys()].map((k) => (k / N) * Math.PI * 2);
    out.push({ pts: ts.map((t) => at(P.r, t, P.top)), n: [0, 0, 1], c: [200, 200, 200], kind: 'ext', keep: true });
    out.push({ pts: ts.map((t) => at(P.r * 0.3, t, P.top - 16 * SPIRE_K)), n: [0, 0, -1], c: [120, 120, 120], kind: 'ext', keep: true });
    for (let k = 0; k < N; k += 2) { const a = ts[k], b = ts[(k + 2) % N]; out.push({ pts: [at(P.r, a, P.top), at(P.r, b, P.top), at(P.r * 0.3, b, P.top - 16 * SPIRE_K), at(P.r * 0.3, a, P.top - 16 * SPIRE_K)], n: null, c: [150, 150, 150], kind: 'ext', keep: true }); }
    const ang = Math.atan2(pd.y, pd.x), d = [Math.cos(ang), Math.sin(ang)], s = [-d[1] * 12 * SPIRE_K, d[0] * 12 * SPIRE_K], r0 = D.r, r1 = Math.hypot(pd.x, pd.y) - P.r * 0.8, z = P.top - 8 * SPIRE_K;
    out.push({ pts: [[d[0] * r0 - s[0], d[1] * r0 - s[1], z], [d[0] * r1 - s[0], d[1] * r1 - s[1], z], [d[0] * r1 + s[0], d[1] * r1 + s[1], z], [d[0] * r0 + s[0], d[1] * r0 + s[1], z]], n: [0, 0, 1], c: [150, 150, 150], kind: 'ext', keep: true });
  }
  return out;
}
