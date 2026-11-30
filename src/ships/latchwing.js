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
/** The twin drives swivel on their links, about an axis athwartships through each nacelle's middle. */
export const DRIVE_PIVOT = [-6.2, 0, 0.73];
const DRIVE = /^(port|starboard)_engine(?!_link)|^thrust_/;
const PAD = /^pad_/;
const COLLAR = new Set(G.landmarks.outerHatchExteriorParts);
const PRONG = /^capture_(prong|stop)/;
const NAV = { nav_red: 'nav', nav_green: 'nav' };
/** A part's group: what moves it (the gear, the collar hatch, the scoop), or nothing. */
const hullGroup = (id) => (PAD.test(id) ? 'gear' : COLLAR.has(id) ? 'collar' : PRONG.test(id) ? 'prongs' : DRIVE.test(id) ? 'drives' : null);
/**
 * How a group stands, for a pose { gear (down), collar (0 shut .. 1 open), scoop (deployed), vector (rad: the drives
 * swiveled, their exhausts from aft toward down) }: an offset, a turn about the collar's hinge, or the drives' pitch.
 */
export function groupPose(grp, pose) {
  if (grp === 'drives') return Math.abs(pose.vector || 0) > 0.002 ? { pivot: DRIVE_PIVOT, pitch: pose.vector } : null;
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
  const gp = groupPose('drives', pose), d = gp ? [-Math.cos(gp.pitch), 0, -Math.sin(gp.pitch)] : [-1, 0, 0];
  return G.landmarks.thrusterExhausts.map((q) => ({ p: fit(posed(q, gp)), d, r: 0.5 }));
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

const hullCache = new Map();
/**
 * The hull for the flight renderer and the shipyard: faces in its own frame (m), the moving ones grouped. fit: what's on
 * the utility mounts ({ util1: 'chaff', ... }). The rails always carry their lasers.
 */
export function hullMesh(fit = {}) {
  const key = UTILITY_MOUNTS.map((u) => fit[u.id] || '-').join(',');
  if (hullCache.has(key)) return hullCache.get(key);
  const M = mats();
  const parts = G.exterior.filter((p) => !RAIL_PLATES.has(p.id));
  const extra = [...HARDPOINTS.flatMap(laser), ...UTILITY_MOUNTS.flatMap((u) => utility(u, fit[u.id])), ...lamps()];
  // (the hull's plates less the cabin; the collar hatch and the parts that move whole; what the game adds)
  const fixed = parts.filter((p) => !hullGroup(p.id)), moving = parts.filter((p) => hullGroup(p.id));
  const faces = [...facesOf(fixed, G.rooms), ...facesOf(moving, null), ...facesOf(extra, null)];
  const out = faces.map((f) => polyOf(f, M));
  hullCache.set(key, out);
  if (hullCache.size > 8) hullCache.delete(hullCache.keys().next().value);
  return out;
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
    name: 'the Latchwing', mesh: { polys, eyes, leafTravel: leaves.map((l) => l.travel), crane: G.landmarks.gantryTravel, hinge: G.landmarks.outerHatchHinge, drivePivot: DRIVE_PIVOT, fit }, spots,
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
