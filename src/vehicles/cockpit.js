// The COCKPITS and seated PILOTS of the craft that have them: the hover racer's (assets/models/COCKPIT_HANDOVER.md) and the orb's (ORB_HANDOVER.md), each brought in by tools/model-import.mjs as
// src/vehicles/data/<craft>-cockpit.js and <craft>-pilot-m.js, <craft>-pilot-f.js, as the game uses them: unpacked into polygon records
// like the vehicles' (src/vehicles/model.js: pts, n, c, kind, tag, part, i), in the craft's own frame, with
//   - the cockpit's controls (the racer's yoke, throttles, boost guard, skid lever and pedals; the orb's two sticks, lever and pedals) as groups that turn about their
//     point and axis by the angle their input asks (cockpitRig),
//   - the orb's other moving parts as chains of steps, each turned about its own point and then by its parent's: the sticks' lean with the throttle, the things that float (mug, level, compass, garden:
//     src/vehicles/floats.js), the doors, ladders and chair of its boarding (src/vehicles/boarding.js),
//   - a pilot's bones (the moving ones as groups) that turn about their heads, carried by their parents, blended from the poses
//     by the craft's inputs (pilotRig: the handover's formula), and with the chair when it turns,
//   - the four screens as quads with a live texture (src/vehicles/screens.js draws into them),
//   - the pixel boards as textures, the labels (the text on dials and buttons) a part that can be left out,
//   - the player's color on the parts the export marks (`player`: "paint", "light"), where a color is given.
// Three levels of detail: 0 the full model (the graphics card's), 1 the light one (the processor's, in the cockpit view), 2 seen from
// outside through the canopy. A craft's own: every function takes the craft's id (the racer's by default, as before). Pure: no DOM.
import { COCKPIT } from './data/hover-racer-cockpit.js';
import { PILOT as PILOT_M } from './data/hover-racer-pilot-m.js';
import { PILOT as PILOT_F } from './data/hover-racer-pilot-f.js';
import { COCKPIT as ORB_COCKPIT } from './data/hover-sphere-cockpit.js';
import { PILOT as ORB_PILOT_M } from './data/hover-sphere-pilot-m.js';
import { PILOT as ORB_PILOT_F } from './data/hover-sphere-pilot-f.js';
import { COCKPIT as SAUCER_COCKPIT } from './data/hover-saucer-cockpit.js';
import { PILOT as SAUCER_PILOT_M } from './data/hover-saucer-pilot-m.js';
import { PILOT as SAUCER_PILOT_F } from './data/hover-saucer-pilot-f.js';
import { unpack, newell, isFlatConvex, triangulate, turnMatrix, turned, turnAbout, materialLook, modelOf } from './model.js';
import { holdTurns } from './motion.js';

const D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const clamp01 = (v) => clamp(v, 0, 1);

/** The craft that have a cockpit and pilots, each with its own (the others are drawn as they are). */
const KITS = {
  [COCKPIT.craft]: { cockpit: COCKPIT, pilots: { 'pilot-m': PILOT_M, 'pilot-f': PILOT_F } },
  [ORB_COCKPIT.craft]: { cockpit: ORB_COCKPIT, pilots: { 'pilot-m': ORB_PILOT_M, 'pilot-f': ORB_PILOT_F } },
  [SAUCER_COCKPIT.craft]: { cockpit: SAUCER_COCKPIT, pilots: { 'pilot-m': SAUCER_PILOT_M, 'pilot-f': SAUCER_PILOT_F } },
};
/** The racer's, which stands for any craft not named (and is what the functions without a craft use). */
export const CRAFT_WITH_COCKPIT = COCKPIT.craft;
export const CRAFTS_WITH_COCKPIT = Object.keys(KITS);
export const hasCockpit = (craft) => !!KITS[craft];
/** A craft's pilot holds (SAUCER_HANDOVER.md: the right hand leaves the wheel for the hand brake while drifting), { name: { input, bones, up, pulled } }, or null. */
export const holdsOf = (craft) => { const P = KITS[craft] && KITS[craft].pilots['pilot-m']; return (P && P.holds) || null; };
export { COCKPIT };
/** A craft's cockpit model (the racer's where the craft has none). */
export const cockpitOf = (craft = CRAFT_WITH_COCKPIT) => (KITS[craft] || KITS[CRAFT_WITH_COCKPIT]).cockpit;
/** The racer's pilots, by id (a craft's own: pilotsOf). */
export const PILOTS = { 'pilot-m': PILOT_M, 'pilot-f': PILOT_F };
export const PILOT_IDS = Object.keys(PILOTS);
/** A craft's pilots, by id. */
export const pilotsOf = (craft = CRAFT_WITH_COCKPIT) => (KITS[craft] || KITS[CRAFT_WITH_COCKPIT]).pilots;
export const pilotModel = (who, craft = CRAFT_WITH_COCKPIT) => { const P = pilotsOf(craft); return P[who] || P['pilot-m']; };

/** A small string hash (FNV-1a), for choosing a pilot by a seed: the same each time, no sim RNG. */
function strHash(s) { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
/** The pilot a racer has: the one asked for (a profile's choice) if it is one of them, else by the seed and the racer's id (a rival's). */
export function pilotFor(seed, id, want = null) {
  if (want && PILOTS[want]) return want;
  return PILOT_IDS[strHash(`${seed}:${id}`) % PILOT_IDS.length];
}

// ───────── the levels ─────────
/**
 * The level of detail of a cockpit or a pilot: in the cockpit view the full model on the graphics card and the light one on the processor; from outside, always the one for looking in
 * through the canopy. gpu: whether the card draws it.
 */
export function occupantLod(view, gpu) { return view === 'cockpit' ? (gpu ? 0 : 1) : 2; }
/** The craft's length on a 320 wide picture (px) from which the pilot and the cockpit are drawn at all, from outside: under it they are a speck behind the glass. */
export const OCCUPANT_PX = 56;
/** The most moving groups (of a mesh) the graphics card keeps apart: gpu-models.js GROUPS (a test holds the two the same). */
export const MOVING_LIMIT = 24;

// ───────── unpacking ─────────
const looksCache = new WeakMap();
/** A cockpit's or pilot's material looks, the player's color on the materials marked `player` ("paint": the color; "light": a shade brighter, for the glowing strips and the needles) where a color is given. */
function looksOf(M, tint = null) {
  let byTint = looksCache.get(M);
  if (!byTint) { byTint = new Map(); looksCache.set(M, byTint); }
  const key = tint ? tint.join(',') : '';
  let l = byTint.get(key);
  if (!l) {
    l = {};
    for (const [k, m] of Object.entries(M.materials)) {
      l[k] = materialLook(k, m);
      if (tint && m.player === 'paint') l[k] = { ...l[k], c: tint.slice(0, 3) };
      else if (tint && m.player === 'light') l[k] = { ...l[k], c: lightOf(tint) };
    }
    byTint.set(key, l);
  }
  return l;
}
/** The player's light color: the paint a shade brighter (a light strip glows, so it reads brighter than the paint it sits by). */
export const lightOf = (c) => c.slice(0, 3).map((v) => Math.min(255, Math.round(v * 1.18 + 22)));
const texOf = new Map(); // (a board's texture, one object a file: the atlas and the raster read its data)
function boardTexture(C, file) {
  const key = `${C.id}:${file}`;
  let t = texOf.get(key);
  if (!t) { const s = C.textures[file]; t = { w: s.w, h: s.h, data: Uint32Array.from(s.data), wrap: true }; texOf.set(key, t); }
  return t;
}
const avgOf = (t) => { let r = 0, g = 0, b = 0; const n = t.w * t.h; for (let i = 0; i < n; i++) { const p = t.data[i]; r += p & 255; g += (p >>> 8) & 255; b += (p >>> 16) & 255; } return [Math.round(r / n), Math.round(g / n), Math.round(b / n)]; };

/** The screens' names in order: the main, the status, the map, the rear one. */
export const SCREEN_NAMES = Object.keys(COCKPIT.screens);

// ───────── the chains: what moves each part ─────────
/**
 * A craft's cockpit chains: for each part that moves beyond a plain control, the ordered steps that carry it ({ lead (the group's name), xs (step names, the part's own first then its parent's) }), and the groups
 * (group -> its steps). A step name is 'mv:<control>' (a control's turn for its input), 'th:<part>' (the sticks' lean with the throttle), 'fl:<name>' (a float), 'bd:<move>' (a boarding move); cockpitRig makes each
 * step's turn for a frame. The racer has none (its controls are the plain `mvt` turns it always had): `ext` says whether this craft has any.
 */
const kitCache = new Map();
function kitOf(craft) {
  const C = cockpitOf(craft);
  let kit = kitCache.get(C.id);
  if (kit) return kit;
  const hull = modelOf(C.craft), B = hull && hull.boarding ? hull.boarding : null, ext = !!(C.floats || C.throttle || B || C.spins || C.swings);
  kit = { C, B, ext, parts: new Map(), groups: new Map(), pilotTurns: !!(B && B.moves.some((m) => m.pilot)), level: C.options && C.options.level && C.options.level.ship ? C.options.level.ship : null };
  if (ext) {
    const ent = (part, lead) => { let e = kit.parts.get(part); if (!e) { e = { lead, xs: [] }; kit.parts.set(part, e); } return e; };
    const ctrl = new Map();
    for (const mv of C.moves) for (const part of mv.parts) ctrl.set(part, mv);
    // the controls (the sticks' lean with the throttle first, then the steer's turn)
    for (const [part, mv] of ctrl) { const e = ent(part, mv.name); if (C.throttle && C.throttle.parts.includes(part)) e.xs.push(`th:${part}`); e.xs.push(`mv:${mv.name}`); }
    // the floats: each link's own steps (the coffee's two, the second first), then its parents'
    if (C.floats) {
      const F = C.floats, links = [...F.mug.chain, ...F.level.chain, ...F.compass.chain], by = new Map(links.map((l) => [l.name, l])), own = (l) => (l.name === 'coffee' ? ['fl:coffee_b', 'fl:coffee_a'] : [`fl:${l.name}`]);
      for (const l of links) { const xs = []; for (let q = l; q; q = q.parent ? by.get(q.parent) : null) xs.push(...own(q)); for (const part of l.parts) { const e = ent(part, l.name); e.xs.push(...xs); } }
      for (const part of F.garden.parts) { const e = ent(part, 'garden_ball'); e.xs.push('fl:garden'); }
    }
    // the spins and the swings (the saucer's drive ring and dice): each part's own step first, then the boarding's that carry it (the dice go up with the canopy)
    for (const sp of C.spins || []) for (const part of sp.parts) ent(part, sp.name).xs.push(`sp:${sp.name}`);
    for (const sw of C.swings || []) for (const part of sw.parts) ent(part, sw.name).xs.push(`sw:${sw.name}`);
    // the boarding: the cockpit's parts of each move, by the most specific move that lists them (the eject handle is the chair's and its own: its own, which comes with the chair)
    if (B) {
      const byB = new Map(B.moves.map((m) => [m.name, m])), chainOf = (m) => { const c = []; for (let q = m; q; q = q.parent ? byB.get(q.parent) : null) c.push(q.name); return c; };
      const pick = new Map();
      for (const mv of B.moves) for (const part of mv.cockpit) { const was = pick.get(part); if (!was || chainOf(mv).length > chainOf(was).length) pick.set(part, mv); }
      for (const [part, mv] of pick) { const e = ent(part, mv.name); e.xs.push(...chainOf(mv).map((n) => `bd:${n}`)); }
    }
    for (const e of kit.parts.values()) { const g = `ck:${e.lead}`; if (!kit.groups.has(g)) kit.groups.set(g, new Set()); for (const x of e.xs) kit.groups.get(g).add(x); }
  }
  kitCache.set(C.id, kit);
  return kit;
}
/** The groups (names) a craft's cockpit moves apart on the card: the controls', the floats', the boarding's. */
export const cockpitGroups = (craft) => [...kitOf(craft).groups.keys()];

const cockpitCache = new Map();
/**
 * The cockpit's mesh for a level (0 full, 1 light, 2 outside): the polygon records, in the craft's frame. o: { craft (the racer's by default), labels (the text on the dials and the buttons: the full level's `labels` part, true by
 * default), seated (somebody is in the seat: the empty straps and the clear panes that the renderers would draw solid are left out, true by default), screens (an object of the four live textures by screen name, src/vehicles/screens.js: each screen a
 * quad that shows its texture; without, a dark flat quad), tint (the player's color [r, g, b]: the parts marked `player` take it, "paint" as it is and "light" a shade brighter; none: as modeled), level (the orb's option: 'ship' puts
 * the little ship in the level's ring instead of the world; default 'world') }. A moving control's polygons carry its group (grp 'ck:<name>') and its move (mvt: { name, point, axis }); a part with a chain (the orb's) its steps (xs). { tris } counts the triangles.
 */
export function cockpitMesh(lod = 0, o = {}) {
  const craft = o.craft || CRAFT_WITH_COCKPIT, kit = kitOf(craft), C = kit.C;
  const labels = o.labels !== false, seated = o.seated !== false, live = o.screens || null, tint = o.tint && C.matNames.some((n) => C.materials[n].player) ? o.tint : null, ship = o.level === 'ship' && kit.level ? kit.level : null;
  const key = `${C.id}:${lod}:${labels ? 'L' : '-'}${seated ? 'S' : '-'}:${live ? 'live' : ''}:${tint ? tint.join(',') : ''}${ship ? ':ship' : ''}`;
  // (a mesh with live screens is made once for one set of textures)
  const hit = cockpitCache.get(key);
  if (hit && hit.live === live) return hit.mesh;
  const looks = looksOf(C, tint), moveOf = new Map(), hide = new Set(seated ? C.hideWhenSeated : []);
  if (ship) for (const n of ship.insteadOf) hide.add(n);
  for (const mv of C.moves) for (const part of mv.parts) moveOf.set(part, mv);
  const out = [];
  let tris = 0, i = 0;
  const records = unpack(C, lod);
  // (the orb's level option: the little ship in the ring, turning as the globe does; the full and the light level have it, the outside one does not show it)
  if (ship && lod < 2) for (const r of unpack({ lods: ship.lods, matNames: C.matNames }, lod)) records.push(r);
  for (const r of records) {
    if (hide.has(r.part)) continue;
    if (!labels && r.part === C.labels) continue;
    const look = looks[r.material], m = C.materials[r.material], chain = kit.ext ? kit.parts.get(r.part === 'gyro_ship' ? ship.turnsAs : r.part) : null;
    let xs = chain ? (lod < 2 ? chain.xs : chain.xs.filter((n) => n.startsWith('bd:'))) : null; // (seen from outside only the boarding's parts move)
    if (xs && !xs.length) xs = null;
    const mv = !kit.ext && lod < 2 ? moveOf.get(r.part) : null; // (seen from outside nothing moves, on the racer)
    const base = { c: look.c, kind: look.kind, part: r.part };
    let tex = null, tag;
    if (m.texture) { tex = boardTexture(C, m.texture); base.c = avgOf(tex); base.kind = 'ext'; }
    else if (/^screen_\d$/.test(r.material)) { base.kind = 'ext'; tag = 'screen'; if (live && live[r.material]) tex = live[r.material]; }
    if (tag) base.tag = tag; else if (look.tag) base.tag = look.tag;
    const grp = xs ? `ck:${chain.lead}` : null;
    const rec = (verts, uv) => {
      const n = newell(verts), l = Math.hypot(n[0], n[1], n[2]);
      if (l < 1e-10) return;
      const q = { ...base, pts: verts, n: [n[0] / l, n[1] / l, n[2] / l], i: i++ };
      if (tex && uv) { q.tex = tex; q.uv = uv.map((t) => [t[0] * tex.w, t[1] * tex.h]); }
      if (mv) { q.grp = `ck:${mv.name}`; q.mvt = mv; }
      if (xs) { q.grp = grp; q.xs = xs; }
      out.push(q); tris += verts.length - 2;
    };
    if (isFlatConvex(r.vertices)) rec(r.vertices, r.uv);
    else for (const t of triangulate(r.vertices)) rec(t.map((k) => r.vertices[k]), r.uv ? t.map((k) => r.uv[k]) : null);
  }
  out.tris = tris;
  cockpitCache.set(key, { live, mesh: out });
  return out;
}

const pilotCache = new Map();
/**
 * A pilot's mesh for a level: the polygon records in the craft's frame, each with its bone (bn); the polygons of a bone that ever moves (PILOT.moving: a bone with a pose of its own or under
 * one that has) in the group 'b:<bone>', the others (hips, spine, chest, the collar bones) in none, so they are one static mass: the groups are 16 of the 24 a mesh may keep apart. A craft whose chair turns (the orb's) puts that
 * static mass in the group 'b:rest' too, which moves, as the chair does, with the pilot: so the whole of him turns with it.
 */
export function pilotMesh(who, lod = 0, craft = CRAFT_WITH_COCKPIT) {
  const P = pilotModel(who, craft), kit = kitOf(craft), key = `${craft}:${P.id}:${lod}`;
  let out = pilotCache.get(key);
  if (out) return out;
  const looks = looksOf(P), moving = new Set(P.moving);
  out = [];
  let tris = 0, i = 0;
  for (const r of unpack(P, lod)) {
    const look = looks[r.material], grp = moving.has(r.bone) ? `b:${r.bone}` : kit.pilotTurns ? 'b:rest' : null, base = { c: look.c, kind: look.kind, part: r.part, bn: r.bone, ...(look.tag ? { tag: look.tag } : {}), ...(grp ? { grp } : {}) };
    const rec = (verts) => {
      const n = newell(verts), l = Math.hypot(n[0], n[1], n[2]);
      if (l < 1e-10) return;
      out.push({ ...base, pts: verts, n: [n[0] / l, n[1] / l, n[2] / l], i: i++ }); tris += verts.length - 2;
    };
    if (isFlatConvex(r.vertices)) rec(r.vertices);
    else for (const t of triangulate(r.vertices)) rec(t.map((k) => r.vertices[k]));
  }
  out.tris = tris;
  pilotCache.set(key, out);
  return out;
}

/** The triangles a level of the cockpit or of a pilot is drawn with. */
export const cockpitTriangles = (lod, o) => cockpitMesh(lod, o).tris;
export const pilotTriangles = (who, lod, craft) => pilotMesh(who, lod, craft).tris;
/** How many groups of moving parts a mesh has (a polygon's group name, once each): the card keeps up to MOVING_LIMIT. */
export const groupCount = (mesh) => new Set(mesh.filter((p) => p.grp).map((p) => p.grp)).size;

// ───────── the controls ─────────
/**
 * A control's angle (rad) for its input: the export's keys (input: degrees), linear between them and held at the ends, then held within the control's own min..max. The model is at angle 0.
 * (The racer's yoke: steer -1 is +25 degrees, +1 is -25; a throttle: 0 is 46, 1 is 0; the boost guard: 0 is shut at 62, 1 is open at 0; the skid lever: 1 (down) is 48; a pedal: 1 is 8. The orb's stick: steer -1 is -12.8, +1 is 12.8.)
 */
export function moveAngle(mv, x) {
  const K = mv.angle;
  let d;
  if (x <= K[0][0]) d = K[0][1];
  else if (x >= K[K.length - 1][0]) d = K[K.length - 1][1];
  else { let k = 0; while (x > K[k + 1][0]) k++; d = K[k][1] + (K[k + 1][1] - K[k][1]) * ((x - K[k][0]) / (K[k + 1][0] - K[k][0])); }
  return clamp(d, mv.min, mv.max) * D2R;
}

/**
 * What a racer's controls say, from its craft's state and (the player's) own input: { steer (-1 left .. 1 right, the craft's own smoothed steer), throttle (0..1), boost (the boost button), boost_ready
 * (0..1: the guard lifts as the meter fills, and stays up while it burns), skids_down (0 stowed .. 1 down: the skid lever follows the skids' state, src/vehicles/skids.js), brake, drift }.
 * c: the speeder (c.steer, c.thr, c.boost, c.boosting, c.drifting); input: { brake, boost, drift } of the player, none for a rival; skidsT: the skids' t (0 down .. 1 stowed).
 */
export function controlsOf(c, input = null, skidsT = 0) {
  const boosting = !!c.boosting;
  return {
    steer: clamp(c.steer || 0, -1, 1), throttle: clamp01(c.thr || 0), boost: boosting || !!(input && input.boost) ? 1 : 0,
    boost_ready: boosting ? 1 : clamp01((c.boost || 0) * 4), skids_down: clamp01(1 - (skidsT || 0)),
    brake: input ? clamp01(input.brake || 0) : 0, drift: c.drifting || (input && input.drift && Math.abs(c.steer || 0) > 0.25) ? 1 : 0,
  };
}

/** A step that does nothing (a turn of no angle, a slide of none): a cockpit rig leaves it out. */
const turnStep = (point, axis, ang) => ({ point, axis, ang, R: Math.abs(ang) > 1e-6 ? turnMatrix(axis, ang) : null, on: Math.abs(ang) > 1e-6 });
/**
 * The cockpit's rig for the controls: { moves: { <control>: rad } (0 where it stands at rest), mats: {} } for posePoly. Each control's angle is moveAngle of its input; the model is drawn at 0.
 * A craft with chains (the orb's) also gets { steps: { name: { point, axis, ang, R, on } | { d, on } }, act: the groups that stand off the model }: the controls' turns ('mv:'), the sticks' lean with the throttle ('th:'),
 * the floats ('fl:', ext.floats: floatSteps) and the boarding's moves ('bd:', ext.board: the values, boardValues). craft: the craft's id (the racer's by default).
 */
export function cockpitRig(ctl, craft = CRAFT_WITH_COCKPIT, ext = null) {
  const kit = kitOf(craft), C = kit.C, moves = {};
  // (a control the pilot's hand holds follows the hand: ext.hold { <control>: 0..1 } is its input then, not the craft's: the lever is pulled by the hand, which comes to it first)
  for (const mv of C.moves) moves[mv.name] = moveAngle(mv, ext && ext.hold && mv.name in ext.hold ? ext.hold[mv.name] : ctl[mv.input] ?? mv.rest);
  if (!kit.ext) return { moves, mats: {} };
  const steps = {}, ctrl = new Map();
  for (const mv of C.moves) { steps[`mv:${mv.name}`] = turnStep(mv.point, mv.axis, moves[mv.name]); for (const part of mv.parts) ctrl.set(part, mv); }
  if (C.throttle) for (const part of C.throttle.parts) { const mv = ctrl.get(part); steps[`th:${part}`] = turnStep(mv.point, C.throttle.axis, C.throttle.degrees * D2R * clamp01(ctl.throttle || 0)); }
  if (ext && ext.floats) Object.assign(steps, ext.floats);
  if (ext && ext.motion) Object.assign(steps, ext.motion);
  if (ext && ext.board && kit.B) {
    for (const mv of kit.B.moves) {
      const v = ext.board[mv.name] || 0;
      steps[`bd:${mv.name}`] = mv.degrees != null ? turnStep(mv.point, mv.axis, mv.degrees * D2R * v) : { d: [mv.slide[0] * v, mv.slide[1] * v, mv.slide[2] * v], on: v > 1e-4 };
    }
  }
  const act = new Set();
  for (const [g, xs] of kit.groups) for (const x of xs) if (steps[x] && steps[x].on) { act.add(g); break; }
  return { moves, mats: {}, steps, act, craft };
}

// ───────── the pilot's pose ─────────
/** How far the head turns for a full look (deg: neck and head together, the look poses' own: 60 to a side, 24 up, 30 down). */
export const LOOK_FULL = { yaw: 60, up: 24, down: 30 };
/**
 * The weight of each pose for the inputs: { steer_l, steer_r (the stick left or right), pedal_l (brake), pedal_r (drift), boost (the thumb), look_l, look_r, look_up, look_down (from the head's yaw and
 * pitch, rad) }, each 0..1; and the orb's: throttle (the hands lean with the sticks), skids (the right hand to the lever while the skids move), eject and eject_pull (the left hand to the handle: ctl.eject, ctl.eject_pull;
 * the game has no ejecting yet, so they stay 0). A pose's degrees are scaled by its weight (the handover: "Scale deg by the input to blend").
 */
export function poseWeights(ctl, look = null) {
  const yaw = (look ? look.yaw : 0) / D2R, pit = (look ? look.pitch : 0) / D2R, sk = clamp01(ctl.skids_down ?? 0);
  const w = {
    steer_l: clamp01(-(ctl.steer || 0)), steer_r: clamp01(ctl.steer || 0), pedal_l: clamp01(ctl.brake || 0), pedal_r: clamp01(ctl.drift || 0), boost: clamp01(ctl.boost || 0),
    look_l: clamp01(-yaw / LOOK_FULL.yaw), look_r: clamp01(yaw / LOOK_FULL.yaw), look_up: clamp01(pit / LOOK_FULL.up), look_down: clamp01(-pit / LOOK_FULL.down),
  };
  // (the orb's more poses, only where they weigh something: a missing one is none)
  for (const [k, v] of [['throttle', clamp01(ctl.throttle || 0)], ['skids', clamp01(4 * sk * (1 - sk))], ['eject', clamp01(ctl.eject || 0)], ['eject_pull', clamp01(ctl.eject_pull || 0)]]) if (v > 0) w[k] = v;
  return w;
}

// (the lean with the throttle comes first: the hands follow the sticks, which lean and then steer)
const POSE_ORDER = ['throttle', 'steer_l', 'steer_r', 'pedal_l', 'pedal_r', 'boost', 'skids', 'eject', 'eject_pull', 'look_l', 'look_r', 'look_up', 'look_down'];
const parentIndex = new WeakMap();
const boneOf = (P) => { let m = parentIndex.get(P); if (!m) { m = new Map(P.bones.map((b) => [b.name, b])); parentIndex.set(P, m); } return m; };

/**
 * A pilot's rig for the pose weights: { chain(bone): the turns that carry a bone's points ([{ pv: { point, axis }, ang, R }], the bone's own first, then each parent's: the handover's loop
 * `for (b = bone; b; b = parent(b)) if (pose[b]) p = turnAbout(p, { point: b.head, axis: pose[b].axis }, deg * Math.PI / 180)`, with deg scaled by the weight), hide (the set of bones, and the
 * bones under them, that are left out: in the cockpit view the head) }. weights: poseWeights. view: 'cockpit' hides the pilot's hideInCockpitView. craft: the craft's id (its own pilot). chair: the turn of the chair
 * the pilot sits in ({ point, axis, ang, R } or null: boarding.json's `pilot: true` move), which carries every bone last, as the chair carries him.
 */
export function pilotRig(who, weights, view = 'outside', craft = CRAFT_WITH_COCKPIT, chair = null, hold = null) {
  const P = pilotModel(who, craft), bones = boneOf(P), own = new Map(), memo = new Map(), table = P.morePoses ? { ...P.poses, ...P.morePoses } : P.poses, on = chair && chair.on ? { pv: { point: chair.point, axis: chair.axis }, ang: chair.ang, R: chair.R } : null;
  // the holds (the saucer's hand brake): a hold `hold[name] = { a, b }` (eased, 0..1) takes its bones' steer turns away and puts a blend of quaternions in their place (steering pose -> `up` by a -> `pulled` by b)
  const held = new Map(), holding = [];
  if (hold && P.holds) for (const [name, H] of Object.entries(P.holds)) { const st = hold[name]; if (st && st.a > 1e-4) { holding.push({ H, st }); for (const bn of H.bones) held.set(bn, st); } }
  const addTurn = (bn, axis, ang) => { if (!own.has(bn)) own.set(bn, []); own.get(bn).push({ pv: { point: bones.get(bn).head, axis }, ang, R: turnMatrix(axis, ang) }); };
  for (const pn of POSE_ORDER) {
    if (pn === 'steer_l' && held.size) {
      for (const { H, st } of holding) {
        const steer = {};
        for (const sn of ['steer_l', 'steer_r']) { const w = weights[sn] || 0; if (w > 1e-4) for (const bn of H.bones) if (table[sn] && table[sn][bn]) (steer[bn] = steer[bn] || []).push({ axis: table[sn][bn].axis, deg: table[sn][bn].deg, w }); }
        for (const t of holdTurns(H, steer, st.a, st.b)) if (t.ang > 1e-6) addTurn(t.bone, t.axis, t.ang);
      }
    }
    const w = weights[pn] || 0;
    if (w <= 1e-4) continue;
    for (const [bn, t] of Object.entries(table[pn] || {})) {
      if (held.has(bn) && (pn === 'steer_l' || pn === 'steer_r')) continue;
      const ang = t.deg * w * D2R;
      if (!own.has(bn)) own.set(bn, []);
      own.get(bn).push({ pv: { point: bones.get(bn).head, axis: t.axis }, ang, R: turnMatrix(t.axis, ang) });
    }
  }
  const chain = (bone) => {
    let c = memo.get(bone);
    if (!c) { c = []; for (let b = bones.get(bone); b; b = b.parent ? bones.get(b.parent) : null) { const t = own.get(b.name); if (t) c.push(...t); } if (on) c.push(on); memo.set(bone, c); }
    return c;
  };
  const hide = new Set();
  if (view === 'cockpit') for (const h of P.hideInCockpitView) for (const b of P.bones) { for (let q = b; q; q = q.parent ? bones.get(q.parent) : null) if (q.name === h) { hide.add(b.name); break; } }
  return { chain, hide, who: P.id, craft, chairOn: !!on };
}

/**
 * A polygon posed by a rig, or null where it stands at rest (the static mesh has it): a cockpit control's polygon turned about its point and axis by the control's angle (rig.moves), a part with a chain (the orb's) by each
 * of its steps in turn (rig.steps), a pilot's turned by its bone's chain. Returns { pts, n } (the corners turned, the normal turned with them).
 */
export function posePoly(p, rig) {
  if (p.xs) {
    let pts = p.pts, n = p.n, any = false;
    for (const name of p.xs) {
      const st = rig.steps && rig.steps[name];
      if (!st || !st.on) continue;
      any = true;
      if (st.d) pts = pts.map((v) => [v[0] + st.d[0], v[1] + st.d[1], v[2] + st.d[2]]);
      else { pts = pts.map((v) => turnAbout(v, st, st.ang, st.R)); n = turned(st.R, n); }
    }
    return any ? { pts, n } : null;
  }
  if (p.mvt) {
    const a = rig.moves && rig.moves[p.mvt.name];
    if (!a || Math.abs(a) < 1e-6) return null;
    const R = rig.mats[p.mvt.name] || (rig.mats[p.mvt.name] = turnMatrix(p.mvt.axis, a));
    return { pts: p.pts.map((v) => turnAbout(v, p.mvt, a, R)), n: turned(R, p.n) };
  }
  if (p.bn && rig.chain) {
    const ch = rig.chain(p.bn);
    if (!ch.length) return null;
    let pts = p.pts, n = p.n;
    for (const t of ch) { const R = t.R; pts = pts.map((v) => turnAbout(v, t.pv, t.ang, R)); n = turned(R, n); }
    return { pts, n };
  }
  return null;
}
/** The step of the chair the pilot sits in under a cockpit rig (boarding.json's `pilot: true` move): { point, axis, ang, R, on } or null (the racer's does not turn). */
export function chairOf(rig, craft = CRAFT_WITH_COCKPIT) {
  const kit = kitOf(craft), mv = kit.B && kit.B.moves.find((m) => m.pilot);
  return mv && rig.steps ? rig.steps[`bd:${mv.name}`] || null : null;
}
/** Whether a polygon is left out by a rig (a hidden bone's: the pilot's head in the cockpit view). */
export const hiddenBy = (p, rig) => !!(p.bn && rig.hide && rig.hide.has(p.bn));
/** Whether a rig moves a group at all (its angle or chain is not nothing): the graphics card leaves the group out of the static draw only then. */
export function groupMoves(grp, rig) {
  if (grp.startsWith('ck:')) { if (rig.act) return rig.act.has(grp); const a = rig.moves && rig.moves[grp.slice(3)]; return !!a && Math.abs(a) > 1e-6; }
  if (grp === 'b:rest') return !!rig.chairOn;
  if (grp.startsWith('b:') && rig.chain) return rig.chain(grp.slice(2)).length > 0;
  return false;
}
/** Where a point of a pilot's bone stands under a rig (the handover's formula, for the tests and the pictures). */
export function posedPoint(p, bone, rig) { let q = p; for (const t of rig.chain(bone)) q = turnAbout(q, t.pv, t.ang, t.R); return q; }

// ───────── the seat and the eye ─────────
/** How far the cockpit view looks down from level at rest (rad): the eye is high over the dash and the yoke, so the view tips down to take the hands and the screens in with the road. The right stick looks on from there. */
export const EYE_PITCH = -0.2;
/** The racer's markers: the eye (the camera in the cockpit view) and the seat (the cushion), in the racer's frame (a craft's own: markersOf). */
export const MARKERS = COCKPIT.markers;
export const markersOf = (craft = CRAFT_WITH_COCKPIT) => cockpitOf(craft).markers;
