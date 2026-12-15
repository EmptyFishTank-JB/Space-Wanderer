// The Spire Ring Promenade (assets/concepts/docs/concepts-info-gemini.md): the walkable deck of an aerostat (src/flight/aerostat.js),
// a promenade wrapped all the way round the station's core. Weathered off-white and hazard-yellow airlock gates on its
// inner wall (one to each pad's boarding tube), tall canted windows all along its outer wall looking out over the
// cantilevered pads and the clouds, and between the gates the port's counters: the contracts terminals, a bar, the
// market stall and the outfitter, the crew board in the lounge. Its people stand at their counters, or walk the ring.
//
// Built as a hull is (src/ships/build.js's form, walked by src/walk/world.js's buildMeshWorld): the ring is 32 rooms, a
// wedge each, open to the next all the way round, so it's walked as one curving hall. Its faces are drawn from a small
// material atlas of its own. Its frame: x along the spire's f, y along its r (so its gates point at the real pads),
// z up, meters from the core's axis; the outside seen through the glass is the real one (src/ui/pilot.js maps the eye
// out to the deck). Pure: no DOM.
import { hash, strHash } from '../render/gfx.js';
import { materialSet, uvsOf, faceShade } from '../ships/materials.js';
import { normalOf } from '../ships/build.js';
import { timing } from './crowd.js';
import { alienOf, describe, speciesMix, fromMix, lookOf, SPECIES } from '../aliens/alien.js';
import { say } from '../aliens/speech.js';

export const RING = { N: 32, ri: 18, ro: 26, h: 5.6, sill: 0.85, cant: 1.7 }; // wedges, inner and outer radius, ceiling, sill, how far the glass leans out
const TAU = Math.PI * 2, DEG = Math.PI / 180;
/** Where each pad's gate is (rad round the ring): out toward its pad. */
export const GATE_AT = [45, 135, 225, 315].map((d) => d * DEG);
/** The port's counters round the ring (rad), between the gates. */
export const SPOTS = { board: 0, bar: 90 * DEG, market: 168 * DEG, outfit: 192 * DEG, crew: 270 * DEG, departures: 22 * DEG };

// ───── its finishes: tiles of its own, drawn as small pixel patterns ─────
const tile = (w, h, f) => Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => f(x, y)).join(''));
const ATLAS = {
  // weathered off-white wall panels, seams and fasteners, a rust run here and there
  panel: { tileMeters: 1.6, palette: { '.': '#c8c3b6', '+': '#d9d5c9', '#': '#8e897e', 'o': '#6f6b63', 'r': '#a47e62', ':': '#bdb7a9' }, tile: tile(16, 16, (x, y) => (y === 0 || x === 0 ? '#' : (x === 2 || x === 13) && (y === 2 || y === 13) ? 'o' : x === 11 && y > 3 && y < 12 && (y % 3) ? 'r' : y < 3 ? '+' : (x + y * 3) % 11 === 0 ? ':' : '.')) },
  // the lower band of the walls: darker, scuffed
  dado: { tileMeters: 1.2, palette: { '.': '#6c6a64', '#': '#45443f', ':': '#7d7a72' }, tile: tile(16, 16, (x, y) => (y === 0 || x === 0 ? '#' : (x * 7 + y * 5) % 13 === 0 ? ':' : '.')) },
  // hazard yellow and black, on the slant
  hazard: { tileMeters: 0.8, palette: { 'y': '#d6b03a', 'k': '#262421', 'w': '#b59330' }, tile: tile(16, 16, (x, y) => (((x + y) >> 2) % 2 ? 'k' : (x + y) % 4 === 0 ? 'w' : 'y')) },
  // the promenade's floor: big warm-gray tiles
  floor: { tileMeters: 2.4, palette: { '.': '#7d776e', '#': '#5a554e', ':': '#8a847a', '-': '#6f6a62' }, tile: tile(16, 16, (x, y) => (x === 0 || y === 0 ? '#' : (x * 3 + y * 7) % 17 === 0 ? ':' : (x + y) % 9 === 0 ? '-' : '.')) },
  // a tread strip along the glass
  tread: { tileMeters: 0.6, palette: { '.': '#3e3d3a', 'x': '#57554f' }, tile: tile(8, 8, (x, y) => ((x + y) % 4 === 0 || (x - y + 8) % 4 === 0 ? 'x' : '.')) },
  // the overhead: dark coffers
  ceiling: { tileMeters: 2, palette: { '.': '#3b3c40', '#': '#2a2b2f', '+': '#4a4b50' }, tile: tile(16, 16, (x, y) => (x < 1 || y < 1 ? '#' : x === 1 || y === 1 ? '+' : '.')) },
  // a light strip, warm
  light: { tileMeters: 1, emissive: 0.9, palette: { 'w': '#fff0c8', 'y': '#f2d697' }, tile: tile(8, 4, (x, y) => (y === 0 || y === 3 ? 'y' : 'w')) },
  // the window frames, steel
  frame: { tileMeters: 1, palette: { '.': '#55585e', '#': '#3c3f44', '+': '#6c7077' }, tile: tile(8, 8, (x) => (x === 0 ? '+' : x === 7 ? '#' : '.')) },
  // a gate's leaves: off-white with a hazard band across and a seam down the middle
  gate: { tileMeters: 2.6, projection: 'fit', palette: { '.': '#d1ccc0', '#': '#7f7a70', 'y': '#d6b03a', 'k': '#262421', 'o': '#a9a397' }, tile: tile(16, 24, (x, y) => (x === 7 || x === 8 ? '#' : y >= 12 && y <= 14 ? (((x + y) >> 1) % 2 ? 'k' : 'y') : y === 0 || x === 0 || x === 15 ? 'o' : '.')) },
  // a lit sign over a gate: amber on black
  sign: { tileMeters: 1, projection: 'fit', emissive: 0.85, palette: { 'k': '#16120c', 'a': '#ffb347', 'd': '#7a5520' }, tile: tile(24, 8, (x, y) => (y === 0 || y === 7 ? 'd' : (y > 1 && y < 6 && x > 1 && x < 22 && (x % 3) !== 0 && (y % 2 || x % 4)) ? 'a' : 'k')) },
  // a terminal's screen: teal text on dark
  screen: { tileMeters: 1, projection: 'fit', emissive: 0.8, palette: { 'k': '#0c1a1c', 't': '#59d4c6', 'd': '#2a6e68' }, tile: tile(16, 12, (x, y) => (y === 0 || y === 11 || x === 0 || x === 15 ? 'd' : y % 2 === 0 && x > 1 && x < 3 + ((x * 7 + y * 3) % 11) ? 't' : 'k')) },
  // a counter's front: brown laminate, a steel kick plate
  counter: { tileMeters: 1.2, palette: { '.': '#6a4b36', '-': '#7c5a42', '#': '#4a3426', 's': '#8a8d92' }, tile: tile(16, 16, (x, y) => (y >= 13 ? 's' : y === 0 ? '#' : (y * 5 + (x >> 2)) % 7 === 0 ? '-' : '.')) },
  top: { tileMeters: 1, palette: { '.': '#2e2f33', '+': '#4a4c51' }, tile: tile(8, 8, (x, y) => (y === 0 ? '+' : '.')) },
  // benches, planters, greens
  bench: { tileMeters: 0.8, palette: { '.': '#8b6f4e', '#': '#5e4a33' }, tile: tile(8, 8, (x, y) => (y % 3 === 0 ? '#' : '.')) },
  planter: { tileMeters: 1, palette: { '.': '#4d5054', '#': '#33363a' }, tile: tile(8, 8, (x, y) => (y === 0 ? '#' : '.')) },
  leaves: { tileMeters: 0.7, palette: { 'g': '#3f7a3a', 'l': '#5fa150', 'd': '#2a5428' }, tile: tile(8, 8, (x, y) => ((x * 3 + y * 5) % 7 === 0 ? 'l' : (x + y * 2) % 5 === 0 ? 'd' : 'g')) },
  cable: { tileMeters: 1, palette: { '.': '#34363a', '#': '#24262a' }, tile: tile(4, 4, (x) => (x === 0 ? '#' : '.')) },
};
const M = () => materialSet(ATLAS);
/** The finishes (for the other aerostats' concourses, walk/keel.js). */
export const aerostatMaterials = M;

/**
 * The promenade: a layout for src/walk/world.js ({ name, mesh: { polys }, rooms, portals, solids, npcs, ... }) and what's
 * where on it (spots: the gates, the counters, as points to stand at).
 * sp: the spire (its name). crew: who's looking for a berth today (from the crew board), by the crew board.
 */
export function promenadeLayout(sp, seed = 0, { crew = [] } = {}) {
  const { N, ri, ro, h, sill, cant } = RING, mats = M(), polys = [];
  const at = (r, a, z = 0) => [Math.cos(a) * r, Math.sin(a) * r, z];
  const wedge = (i) => [((i - 0.5) / N) * TAU, ((i + 0.5) / N) * TAU]; // (each centered on its angle, so a gate is in the middle of one)
  const roomOf = wedgeOf;
  /** A face for the rasters, from points and a finish (a solid's are culled from behind; a flat one shows both sides). */
  const add = (m, pts, { shade, room, name, info, scale, tv, cull = true } = {}) => {
    const mat = mats.get(m), f = { m, pts, tv, scale }, n = normalOf(pts), sh = shade ?? faceShade(n);
    const mid = pts.reduce((s, q) => [s[0] + q[0] / pts.length, s[1] + q[1] / pts.length, s[2] + q[2] / pts.length], [0, 0, 0]);
    polys.push({ pts, uv: uvsOf(f, mat), tex: mat.tex, sh, glow: mat.glow, c: mat.avg, kind: 'int', n: cull ? n : null, ln: n, mid, rad: Math.max(...pts.map((q) => Math.hypot(q[0] - mid[0], q[1] - mid[1], q[2] - mid[2]))), room: room || roomOf(Math.atan2(mid[1], mid[0])), name: name || sp.name, info: info || '' });
  };
  /** A box set radially at angle a: from r0 to r1 out, w wide, z0 to z1 up (its faces turned with the ring). */
  const rbox = (m, a, r0, r1, w, z0, z1, opts = {}) => {
    const t = [-Math.sin(a), Math.cos(a)], o = [Math.cos(a), Math.sin(a)], P = (r, s, z) => [o[0] * r + t[0] * s, o[1] * r + t[1] * s, z];
    const c = [[r0, -w / 2], [r1, -w / 2], [r1, w / 2], [r0, w / 2]];
    const lo = c.map(([r, s]) => P(r, s, z0)), hi = c.map(([r, s]) => P(r, s, z1));
    add(opts.topM || m, [...hi], { ...opts }); // (counterclockwise from above: faces up)
    for (let k = 0; k < 4; k++) add(opts.sideM && k === 0 ? opts.sideM : m, [lo[k], lo[(k + 1) % 4], hi[(k + 1) % 4], hi[k]], { ...opts });
  };

  // ── the ring: each wedge its floor, overhead, inner wall, sill and canted glass ──
  const rooms = [], portals = [];
  for (let i = 0; i < N; i++) {
    const [a0, a1] = wedge(i), id = `pr_${i}`;
    rooms.push({ id, outline: [at(ri, a0).slice(0, 2), at(ro, a0).slice(0, 2), at(ro, a1).slice(0, 2), at(ri, a1).slice(0, 2)], floor: 0, ceiling: h, name: `${sp.name} promenade`, info: `The ring promenade of ${sp.name}, all the way round its core: the gates to the pads on the inner wall, the clouds outside the glass.`, role: 'concourse' });
    portals.push({ id: `pr_link_${i}`, a: id, b: `pr_${(i + 1) % N}`, segment: [at(ri, a1).slice(0, 2), at(ro, a1).slice(0, 2)], height: h });
    // the floor: tiles, a tread strip along the glass
    add('floor', [at(ri, a0), at(ro - 0.6, a0), at(ro - 0.6, a1), at(ri, a1)], { room: id, shade: 0.9 });
    add('tread', [at(ro - 0.6, a0), at(ro, a0), at(ro, a1), at(ro - 0.6, a1)], { room: id, shade: 0.9 });
    // the overhead, out over the canted glass, and a light strip down the middle of the ring
    add('ceiling', [at(ri, a1, h), at(ro + cant, a1, h), at(ro + cant, a0, h), at(ri, a0, h)], { room: id, shade: 0.75 });
    add('light', [at(21.6, a1, h - 0.02), at(22.4, a1, h - 0.02), at(22.4, a0, h - 0.02), at(21.6, a0, h - 0.02)], { room: id, shade: 1 });
    // the sill under the glass, and the glass's frame: a mullion at each wedge's edge, a transom, the head
    add('dado', [at(ro, a1, 0), at(ro, a0, 0), at(ro, a0, sill), at(ro, a1, sill)], { room: id });
    add('frame', [at(ro, a0, sill), at(ro, a1, sill), at(ro + 0.12, a1, sill + 0.08), at(ro + 0.12, a0, sill + 0.08)], { room: id, cull: false });
    const up = (z) => ro + ((z - sill) / (h - sill)) * cant; // (the glass leans out as it rises)
    for (const zt of [3.3]) add('frame', [at(up(zt), a1, zt), at(up(zt), a0, zt), at(up(zt + 0.14), a0, zt + 0.14), at(up(zt + 0.14), a1, zt + 0.14)], { room: id, cull: false });
    const m0 = a0 - 0.006, m1 = a0 + 0.006;
    add('frame', [at(ro, m0, sill), at(ro, m1, sill), at(ro + cant, m1, h), at(ro + cant, m0, h)], { room: id, cull: false, name: 'Window frame' });
    // the inner wall: the dado, the panels, a hazard band under the overhead; a gate's wedge has its gate cut in
    const gate = GATE_AT.findIndex((g) => Math.abs(((g - (a0 + a1) / 2 + Math.PI * 3) % TAU) - Math.PI) < (a1 - a0) * 0.51);
    const wall = (s0, s1, z0, z1, m = 'panel') => add(m, [at(ri, s0, z0), at(ri, s1, z0), at(ri, s1, z1), at(ri, s0, z1)], { room: id });
    if (gate < 0) {
      wall(a0, a1, 0, 1.0, 'dado'); wall(a0, a1, 1.0, h - 0.5); wall(a0, a1, h - 0.5, h, 'hazard');
    } else {
      // the gate: a hazard-yellow frame round two off-white leaves, a lit sign over it with its pad's number
      const c = (a0 + a1) / 2, gw = 2.6 / ri, gh = 3.2;
      wall(a0, c - gw / 2 - 0.02, 0, 1.0, 'dado'); wall(c + gw / 2 + 0.02, a1, 0, 1.0, 'dado');
      wall(a0, c - gw / 2 - 0.02, 1.0, h - 0.5); wall(c + gw / 2 + 0.02, a1, 1.0, h - 0.5); wall(a0, a1, h - 0.5, h, 'hazard');
      wall(c - gw / 2 - 0.02, c + gw / 2 + 0.02, gh + 0.3, h - 0.5);
      // (the frame stands proud of the wall: its jambs and its head, in hazard yellow)
      rbox('hazard', c - gw / 2 - 0.12 / ri, ri - 0.02, ri + 0.25, 0.24, 0, gh + 0.3, { room: id, name: `Gate ${gate + 1}`, info: `The airlock gate to pad ${gate + 1}'s boarding tube.` });
      rbox('hazard', c + gw / 2 + 0.12 / ri, ri - 0.02, ri + 0.25, 0.24, 0, gh + 0.3, { room: id, name: `Gate ${gate + 1}`, info: `The airlock gate to pad ${gate + 1}'s boarding tube.` });
      rbox('hazard', c, ri - 0.02, ri + 0.25, 2.6 + 0.48, gh, gh + 0.3, { room: id, name: `Gate ${gate + 1}` });
      add('gate', [at(ri + 0.02, c - gw / 2, 0), at(ri + 0.02, c + gw / 2, 0), at(ri + 0.02, c + gw / 2, gh), at(ri + 0.02, c - gw / 2, gh)], { room: id, name: `Gate ${gate + 1}: pad ${gate + 1}`, info: `The airlock to pad ${gate + 1}: down through the arm and along the boarding tube to whatever's on the pad.` });
      add('sign', [at(ri + 0.04, c - 0.7 / ri, gh + 0.55), at(ri + 0.04, c + 0.7 / ri, gh + 0.55), at(ri + 0.04, c + 0.7 / ri, gh + 1.15), at(ri + 0.04, c - 0.7 / ri, gh + 1.15)], { room: id, name: `PAD ${gate + 1}`, info: 'The gate\'s sign: its pad, and whether a tube is sealed to a ship there.' });
    }
  }

  // ── the port's counters, between the gates (each solid where it stands) ──
  const solids = [];
  const solid = (a, r0, r1, w, name) => {
    // (its footprint as a box in x, y: the walker keeps off it)
    const t = [-Math.sin(a), Math.cos(a)], o = [Math.cos(a), Math.sin(a)], pts = [[r0, -w / 2], [r1, -w / 2], [r1, w / 2], [r0, w / 2]].map(([r, s]) => [o[0] * r + t[0] * s, o[1] * r + t[1] * s]);
    const b = { x: [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0]))], y: [Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))], name };
    // (in each wedge it reaches into: the walker checks a wedge's own)
    const da = w / 2 / r0 + 0.02;
    for (const id of new Set([roomOf(a - da), roomOf(a), roomOf(a + da)])) solids.push({ room: id, ...b });
  };
  const counter = (a, w, name, info, screen = false) => {
    rbox('counter', a, ri + 1.3, ri + 2.1, w, 0, 1.08, { topM: 'top', name, info });
    if (screen) rbox('screen', a, ri + 1.45, ri + 1.6, Math.min(1.4, w * 0.4), 1.08, 1.6, { name, info, sideM: 'screen' });
    solid(a, ri + 1.3, ri + 2.1, w, name);
  };
  // the contracts terminals: three kiosks
  for (const k of [-1, 0, 1]) {
    const a = SPOTS.board + k * (2.2 / (ri + 1)), nm = 'Contracts terminal', info = `The port's work: couriers, passages, surveys, samples of the air below. E at the screen.`;
    rbox('panel', a, ri + 0.6, ri + 1.2, 0.9, 0, 1.25, { topM: 'top', name: nm, info });
    rbox('screen', a, ri + 0.62, ri + 0.7, 0.75, 1.25, 1.95, { name: nm, info, sideM: 'screen' });
    solid(a, ri + 0.6, ri + 1.2, 0.9, nm);
  }
  counter(SPOTS.bar, 6.5, 'The Updraft', 'A long counter and a short menu. They pour a fair glass here, and the view is the best on the ring.');
  rbox('panel', SPOTS.bar, ri, ri + 0.5, 5.5, 1.1, 2.6, { name: 'The Updraft', info: 'Bottles on a rail behind the bar, strapped in for the gusts.' });
  for (const k of [-2, -1, 0, 1, 2]) rbox('bench', SPOTS.bar + k * (1.25 / (ri + 2.6)), ri + 2.45, ri + 2.85, 0.4, 0, 0.72, { name: 'Bar stool' });
  counter(SPOTS.market, 4.2, 'Market stall', `${sp.name}'s market: what the spire makes from the air, what it wants hauled up, the day's prices. E at the counter.`, true);
  counter(SPOTS.outfit, 4.2, 'Outfitter', 'Pressure hulls, scoops and the rest, fitted while you wait on the pad. E at the counter.', true);
  // the crew board on the inner wall, the lounge's benches out by the glass
  add('screen', [at(ri + 0.05, SPOTS.crew - 1.6 / ri, 1.2), at(ri + 0.05, SPOTS.crew + 1.6 / ri, 1.2), at(ri + 0.05, SPOTS.crew + 1.6 / ri, 2.8), at(ri + 0.05, SPOTS.crew - 1.6 / ri, 2.8)], { name: 'Crew board', info: 'Who\'s looking for a berth today. E at the board.' });
  add('screen', [at(ri + 0.05, SPOTS.departures - 1.2 / ri, 2.0), at(ri + 0.05, SPOTS.departures + 1.2 / ri, 2.0), at(ri + 0.05, SPOTS.departures + 1.2 / ri, 3.0), at(ri + 0.05, SPOTS.departures - 1.2 / ri, 3.0)], { name: 'Departures', info: 'The pads, and who\'s on them: in, docked, cleared out.' });
  const benches = [250, 262, 278, 290, 70, 110, 150, 210, 330, 10].map((d) => d * DEG);
  for (const a of benches) { rbox('bench', a, ro - 2.2, ro - 1.6, 2.4, 0.42, 0.5, { name: 'Bench', info: 'A bench facing the glass.' }); rbox('planter', a, ro - 2.2, ro - 1.6, 2.4, 0, 0.42, { name: 'Bench' }); solid(a, ro - 2.2, ro - 1.6, 2.4, 'Bench'); }
  // planters against the inner wall, greens in them (grown up here, in the cloud-light)
  for (const d of [30, 60, 120, 150, 210, 240, 300, 330]) {
    const a = d * DEG;
    rbox('planter', a, ri + 0.05, ri + 0.95, 1.6, 0, 0.6, { name: 'Planter', info: 'Ferns and a dwarf citrus, grown up here under the lamps.' });
    rbox('leaves', a, ri + 0.1, ri + 0.9, 1.4, 0.6, 1.35, { name: 'Planter', info: 'Ferns and a dwarf citrus, grown up here under the lamps.' });
    solid(a, ri + 0.05, ri + 0.95, 1.6, 'Planter');
  }

  // ── its people ──
  const hh = strHash(`${seed}:${sp.id}:promenade`), r = (k) => hash(hh, k), mix = speciesMix(hh), alienShare = 0.3 + r(90) * 0.25;
  const LINES = {
    bartender: ['Updraft special: something cold, something sharp. Don\'t ask what the bubbles are.', 'When the storm lights up below, the whole ring comes to this side.', 'The tube to pad three sticks in a crosswind. Mind it.'],
    clerk: ['Most of the work here is sampling runs. Down into the air and back up with a full bottle.', 'Haulers bring us water and metal. We send down gas. Simple.', 'Bounties are paid anywhere in the system you earned them.'],
    stallholder: ['Hydrogen, helium, the heavy fractions from the intake. All cheap up here.', 'Fresh water fetches a fortune. Bring some next time.', 'The deep gas is what the refineries want. We pump it up the funnel.'],
    outfitter: ['Going below the clouds? Get a braced hull. The pressure doesn\'t forgive.', 'A deep-atmosphere hull earns its price twice over down there.', 'Scoops clog in the haze. I\'ll clear yours for nothing if you buy something.'],
    traveler: ['They say on a clear day you can see the storm\'s eye from the bar.', 'My ship\'s on pad two. The tube sways. I hate the tube.', 'The lightning down there. You feel the thunder in the floor.', 'I came up for a week. That was a year ago.', 'Every few minutes another ship comes down out of the haze. Never gets old.', 'Mind the gusts on the pads. The arms flex more than you\'d think.'],
  };
  const STAFF = { bartender: 'trader', clerk: 'broker', outfitter: 'engineer', stallholder: 'trader' };
  const HUMAN_STAFF = { bartender: 'trader', clerk: 'clerk', outfitter: 'mechanic', stallholder: 'trader' };
  let n = 0;
  const person = (role, a, rr, facingIn = true) => {
    const k = 20 + n++ * 7, staff = role !== 'traveler', alien = r(k + 6) < (staff ? alienShare * 0.6 : alienShare);
    const ind = alien ? alienOf(strHash(`${hh}:alien:${k}`), { species: fromMix(mix, r(k + 5)), role: STAFF[role] || null }) : alienOf(strHash(`${hh}:human:${k}`), { species: 'human', faction: null, role: staff ? HUMAN_STAFF[role] : 'traveler' });
    const d = describe(ind), [x, y] = at(rr, a);
    return {
      role, room: roomOf(a), at: [x, y, 0], facing: 1, yaw: facingIn ? a + Math.PI : a,
      name: staff ? `${ind.name.split(' ')[0]}, the ${role}` : ind.name, sub: staff ? `${role[0].toUpperCase()}${role.slice(1)} · ${sp.name}${alien ? ` · ${SPECIES[ind.species].name}` : ''}` : d.sub,
      info: staff ? d.info.replace(/^[^·]+· /, '') : d.info, lines: staff ? LINES[role].map((l, i) => say(ind.dialect, l, ind.seed, i)) : ind.lines,
      look: lookOf(ind), person: ind, alien: alien ? ind : null,
    };
  };
  const npcs = [
    person('bartender', SPOTS.bar, ri + 0.85, false),
    person('clerk', SPOTS.board + 3.4 / ri, ri + 1.4, false),
    person('stallholder', SPOTS.market, ri + 0.85, false),
    person('outfitter', SPOTS.outfit, ri + 0.85, false),
    person('traveler', SPOTS.bar - 0.06, ri + 3.4),
    person('traveler', SPOTS.bar + 0.08, ri + 3.2),
    person('traveler', 255 * DEG, ro - 2.6, false),
    person('traveler', 120 * DEG, ro - 1.0, false),
    person('traveler', 40 * DEG, ri + 4, false),
    person('traveler', 200 * DEG, ro - 1.1, false),
    person('traveler', 300 * DEG, ri + 3, true),
    // the crew looking for a berth, by the crew board
    ...crew.slice(0, 4).map((c, i) => { const a = SPOTS.crew + (i - 1.5) * 0.09, [x, y] = at(ri + 2.6 + (i % 2) * 1.2, a); return { role: 'crew', crewId: c.id, room: roomOf(a), at: [x, y, 0], facing: 1, yaw: a + Math.PI, name: c.name, sub: `Crew for hire · ${c.roleName} (${c.skillName})${c.alien ? ` · ${SPECIES[c.alien.species].name}` : ''}`, info: c.alien ? describe(c.alien).info : '', lines: c.lines, look: c.alien ? lookOf(c.alien) : c.person ? lookOf(c.person) : c.look, alien: c.alien || null, person: c.person || c.alien || null }; }),
    // and people walking the ring, round and round, stopping at the glass now and then
    ...Array.from({ length: 10 }, (_, i) => walkerOf(hh, i, mix, alienShare, roomOf)),
  ];
  return {
    name: sp.name, decks: [{ id: 'deck', name: 'Promenade', z: [0, h] }], doorH: 3.2, hatches: [], shafts: [], ducts: [], windows: [], modules: [], hull: { parts: [] },
    mesh: { polys }, rooms, portals, solids, npcs, spots: spotsOf(),
  };
}

/** The wedge of the ring an angle (rad) is in. */
export const wedgeOf = (a) => `pr_${((Math.round((((a % TAU) + TAU) % TAU) / TAU * RING.N) % RING.N) + RING.N) % RING.N}`;

/** Where things are, as points to stand at (m): the gates (by pad), the counters. */
function spotsOf() {
  const { ri } = RING, at = (r, a) => [Math.cos(a) * r, Math.sin(a) * r];
  return { gates: GATE_AT.map((a, i) => ({ pad: i + 1, a, at: at(ri + 1.2, a) })), board: at(ri + 1.6, SPOTS.board), bar: at(ri + 2.6, SPOTS.bar), market: at(ri + 3.1, SPOTS.market), outfit: at(ri + 3.1, SPOTS.outfit), crew: at(ri + 1.4, SPOTS.crew) };
}

const WALKER_LINES = ['Round the ring twice before breakfast. Doctor\'s orders.', 'Have you seen the storm from the far side? Go and look.', 'Waiting on a hauler to come in on pad four.', 'The bar does a decent noodle. Don\'t tell the bartender I said decent.', 'Every gust, the whole ring creaks. You get used to it.', 'If you\'re hiring, try the crew board by the lounge.'];
/** One walker of the ring: { route (round the ring at its own radius, either way, a stop or two at the glass), ... }. */
function walkerOf(hh, i, mix, alienShare, roomOf) {
  const { ri, ro } = RING, h = hh + i * 7919, dir = hash(h, 1) < 0.5 ? 1 : -1, rad = ri + 2.6 + hash(h, 2) * (ro - ri - 5.4), a0 = hash(h, 3) * TAU, steps = 48;
  const stopAt = [Math.floor(hash(h, 4) * steps), Math.floor(hash(h, 5) * steps)];
  const route = [];
  for (let k = 0; k < steps; k++) {
    const a = a0 + dir * (k / steps) * TAU;
    route.push([Math.cos(a) * rad, Math.sin(a) * rad, 0]);
    if (stopAt.includes(k)) { route.push([Math.cos(a) * (ro - 0.9), Math.sin(a) * (ro - 0.9), 4 + hash(h, 6 + k) * 8]); route.push([Math.cos(a) * rad, Math.sin(a) * rad, 0]); }
  }
  const speed = 1.0 + hash(h, 7) * 0.4, legs = timing(route, speed);
  const al = hash(h, 8) < alienShare ? alienOf(strHash(`${hh}:walker:${i}`), { species: fromMix(mix, hash(h, 9)) }) : alienOf(strHash(`${hh}:walker-h:${i}`), { species: 'human', role: ['traveler', 'pilot', 'dockhand', 'trader'][Math.floor(hash(h, 10) * 4)] });
  const human = al.species === 'human';
  return {
    id: `walker-${i}`, role: 'walker', name: al.name, sub: human ? 'Passing through' : `${SPECIES[al.species] ? SPECIES[al.species].name : al.species} · passing through`, info: '',
    lines: human ? [WALKER_LINES[i % WALKER_LINES.length], WALKER_LINES[(i + 3) % WALKER_LINES.length]].map((l, k) => say(al.dialect, l, al.seed, k)) : al.lines.slice(0, 2),
    look: lookOf(al), person: al, alien: human ? null : al, route, legs, cycle: legs[legs.length - 1].t1, phase: hash(h, 11) * 600, speed, room: roomOf(a0), at: [route[0][0], route[0][1], 0], facing: 1,
  };
}

/** Which of the port's places a spot on the promenade is at (within reach), if any: { kind ('gate' | 'board' | ...), pad }. */
export function promenadeSpot(x, y, reach = 1.6) {
  const s = spotsOf();
  for (const g of s.gates) if (Math.hypot(x - g.at[0], y - g.at[1]) < reach) return { kind: 'gate', pad: g.pad };
  for (const k of ['board', 'bar', 'market', 'outfit', 'crew']) if (Math.hypot(x - s[k][0], y - s[k][1]) < reach) return { kind: k };
  return null;
}
