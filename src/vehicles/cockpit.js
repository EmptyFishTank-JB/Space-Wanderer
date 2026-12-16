// The hover racer's COCKPIT and its seated PILOTS (assets/models/COCKPIT_HANDOVER.md; brought in by tools/model-import.mjs as
// src/vehicles/data/hover-racer-cockpit.js and ...-pilot-m.js, ...-pilot-f.js), as the game uses them: unpacked into polygon records
// like the vehicles' (src/vehicles/model.js: pts, n, c, kind, tag, part, i), in the racer's own frame, with
//   - the cockpit's seven controls (yoke, two throttles, the boost guard, the skid lever, two pedals) as groups that turn about their
//     point and axis by the angle their input asks (cockpitRig),
//   - a pilot's bones (the moving ones as groups) that turn about their heads, carried by their parents, blended from the poses
//     by the racer's inputs (pilotRig: the handover's formula),
//   - the four screens as quads with a live texture (src/vehicles/screens.js draws into them),
//   - the pixel boards as textures, the labels (the text on dials and buttons) a part that can be left out.
// Three levels of detail: 0 the full model (the graphics card's), 1 the light one (the processor's, in the cockpit view), 2 seen from
// outside through the canopy. Pure: no DOM.
import { COCKPIT } from './data/hover-racer-cockpit.js';
import { PILOT as PILOT_M } from './data/hover-racer-pilot-m.js';
import { PILOT as PILOT_F } from './data/hover-racer-pilot-f.js';
import { unpack, newell, isFlatConvex, triangulate, turnMatrix, turned, turnAbout, materialLook } from './model.js';

const D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const clamp01 = (v) => clamp(v, 0, 1);

/** The craft that has a cockpit and pilots (the others are drawn as they are). */
export const CRAFT_WITH_COCKPIT = COCKPIT.craft;
export const hasCockpit = (craft) => craft === CRAFT_WITH_COCKPIT;
export { COCKPIT };
/** The pilots, by id. */
export const PILOTS = { 'pilot-m': PILOT_M, 'pilot-f': PILOT_F };
export const PILOT_IDS = Object.keys(PILOTS);
export const pilotModel = (who) => PILOTS[who] || PILOT_M;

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
const matLooks = new WeakMap();
function looksOf(M) {
  let l = matLooks.get(M);
  if (!l) { l = {}; for (const [k, m] of Object.entries(M.materials)) l[k] = materialLook(k, m); matLooks.set(M, l); }
  return l;
}
const texOf = new Map(); // (a board's texture, one object a file: the atlas and the raster read its data)
function boardTexture(file) {
  let t = texOf.get(file);
  if (!t) { const s = COCKPIT.textures[file]; t = { w: s.w, h: s.h, data: Uint32Array.from(s.data), wrap: true }; texOf.set(file, t); }
  return t;
}
const avgOf = (t) => { let r = 0, g = 0, b = 0; const n = t.w * t.h; for (let i = 0; i < n; i++) { const p = t.data[i]; r += p & 255; g += (p >>> 8) & 255; b += (p >>> 16) & 255; } return [Math.round(r / n), Math.round(g / n), Math.round(b / n)]; };

/** The screens' names in order: the main, the status, the map, the rear one. */
export const SCREEN_NAMES = Object.keys(COCKPIT.screens);

const cockpitCache = new Map();
/**
 * The cockpit's mesh for a level (0 full, 1 light, 2 outside): the polygon records, in the racer's frame. o: { labels (the text on the dials and the buttons: the full level's `labels` part, true by
 * default), seated (somebody is in the seat: the empty straps are left out, true by default), screens (an object of the four live textures by screen name, src/vehicles/screens.js: each screen a
 * quad that shows its texture; without, a dark flat quad) }. A moving control's polygons carry its group (grp 'ck:<name>') and its move (mvt: { name, point, axis }). { tris } counts the triangles.
 */
export function cockpitMesh(lod = 0, o = {}) {
  const labels = o.labels !== false, seated = o.seated !== false, live = o.screens || null;
  const key = `${lod}:${labels ? 'L' : '-'}${seated ? 'S' : '-'}:${live ? 'live' : ''}`;
  // (a mesh with live screens is made once for one set of textures)
  const hit = cockpitCache.get(key);
  if (hit && hit.live === live) return hit.mesh;
  const looks = looksOf(COCKPIT), moveOf = new Map(), hide = new Set(seated ? COCKPIT.hideWhenSeated : []);
  for (const mv of COCKPIT.moves) for (const part of mv.parts) moveOf.set(part, mv);
  const out = [];
  let tris = 0, i = 0;
  for (const r of unpack(COCKPIT, lod)) {
    if (hide.has(r.part)) continue;
    if (!labels && r.part === COCKPIT.labels) continue;
    const look = looks[r.material], m = COCKPIT.materials[r.material], mv = lod < 2 ? moveOf.get(r.part) : null; // (seen from outside nothing moves)
    const base = { c: look.c, kind: look.kind, part: r.part };
    let tex = null, tag;
    if (m.texture) { tex = boardTexture(m.texture); base.c = avgOf(tex); base.kind = 'ext'; }
    else if (/^screen_\d$/.test(r.material)) { base.kind = 'ext'; tag = 'screen'; if (live && live[r.material]) tex = live[r.material]; }
    if (tag) base.tag = tag; else if (look.tag) base.tag = look.tag;
    const rec = (verts, uv) => {
      const n = newell(verts), l = Math.hypot(n[0], n[1], n[2]);
      if (l < 1e-10) return;
      const q = { ...base, pts: verts, n: [n[0] / l, n[1] / l, n[2] / l], i: i++ };
      if (tex && uv) { q.tex = tex; q.uv = uv.map((t) => [t[0] * tex.w, t[1] * tex.h]); }
      if (mv) { q.grp = `ck:${mv.name}`; q.mvt = mv; }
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
 * A pilot's mesh for a level: the polygon records in the racer's frame, each with its bone (bn); the polygons of a bone that ever moves (PILOT.moving: a bone with a pose of its own or under
 * one that has) in the group 'b:<bone>', the others (hips, spine, chest, the collar bones) in none, so they are one static mass: the groups are 16 of the 24 a mesh may keep apart.
 */
export function pilotMesh(who, lod = 0) {
  const P = pilotModel(who), key = `${P.id}:${lod}`;
  let out = pilotCache.get(key);
  if (out) return out;
  const looks = looksOf(P), moving = new Set(P.moving);
  out = [];
  let tris = 0, i = 0;
  for (const r of unpack(P, lod)) {
    const look = looks[r.material], base = { c: look.c, kind: look.kind, part: r.part, bn: r.bone, ...(look.tag ? { tag: look.tag } : {}), ...(moving.has(r.bone) ? { grp: `b:${r.bone}` } : {}) };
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
export const pilotTriangles = (who, lod) => pilotMesh(who, lod).tris;
/** How many groups of moving parts a mesh has (a polygon's group name, once each): the card keeps up to MOVING_LIMIT. */
export const groupCount = (mesh) => new Set(mesh.filter((p) => p.grp).map((p) => p.grp)).size;

// ───────── the controls ─────────
/**
 * A control's angle (rad) for its input: the export's keys (input: degrees), linear between them and held at the ends, then held within the control's own min..max. The model is at angle 0.
 * (A yoke: steer -1 is +25 degrees, +1 is -25; a throttle: 0 is 46, 1 is 0; the boost guard: 0 is shut at 62, 1 is open at 0; the skid lever: 1 (down) is 48; a pedal: 1 is 8.)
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

/**
 * The cockpit's rig for the controls: { moves: { <control>: rad } (0 where it stands at rest), mats: {} } for posePoly. Each control's angle is moveAngle of its input; the model is drawn at 0.
 */
export function cockpitRig(ctl) {
  const moves = {};
  for (const mv of COCKPIT.moves) moves[mv.name] = moveAngle(mv, ctl[mv.input] ?? mv.rest);
  return { moves, mats: {} };
}

// ───────── the pilot's pose ─────────
/** How far the head turns for a full look (deg: neck and head together, the look poses' own: 60 to a side, 24 up, 30 down). */
export const LOOK_FULL = { yaw: 60, up: 24, down: 30 };
/**
 * The weight of each pose for the inputs: { steer_l, steer_r (the stick left or right), pedal_l (brake), pedal_r (drift), boost (the thumb), look_l, look_r, look_up, look_down (from the head's yaw and
 * pitch, rad) }, each 0..1. A pose's degrees are scaled by its weight (the handover: "Scale deg by the input to blend").
 */
export function poseWeights(ctl, look = null) {
  const yaw = (look ? look.yaw : 0) / D2R, pit = (look ? look.pitch : 0) / D2R;
  return {
    steer_l: clamp01(-(ctl.steer || 0)), steer_r: clamp01(ctl.steer || 0), pedal_l: clamp01(ctl.brake || 0), pedal_r: clamp01(ctl.drift || 0), boost: clamp01(ctl.boost || 0),
    look_l: clamp01(-yaw / LOOK_FULL.yaw), look_r: clamp01(yaw / LOOK_FULL.yaw), look_up: clamp01(pit / LOOK_FULL.up), look_down: clamp01(-pit / LOOK_FULL.down),
  };
}

const POSE_ORDER = ['steer_l', 'steer_r', 'pedal_l', 'pedal_r', 'boost', 'look_l', 'look_r', 'look_up', 'look_down'];
const parentIndex = new WeakMap();
const boneOf = (P) => { let m = parentIndex.get(P); if (!m) { m = new Map(P.bones.map((b) => [b.name, b])); parentIndex.set(P, m); } return m; };

/**
 * A pilot's rig for the pose weights: { chain(bone): the turns that carry a bone's points ([{ pv: { point, axis }, ang, R }], the bone's own first, then each parent's: the handover's loop
 * `for (b = bone; b; b = parent(b)) if (pose[b]) p = turnAbout(p, { point: b.head, axis: pose[b].axis }, deg * Math.PI / 180)`, with deg scaled by the weight), hide (the set of bones, and the
 * bones under them, that are left out: in the cockpit view the head) }. weights: poseWeights. view: 'cockpit' hides the pilot's hideInCockpitView.
 */
export function pilotRig(who, weights, view = 'outside') {
  const P = pilotModel(who), bones = boneOf(P), own = new Map(), memo = new Map();
  for (const pn of POSE_ORDER) {
    const w = weights[pn] || 0;
    if (w <= 1e-4) continue;
    for (const [bn, t] of Object.entries(P.poses[pn] || {})) {
      const ang = t.deg * w * D2R;
      if (!own.has(bn)) own.set(bn, []);
      own.get(bn).push({ pv: { point: bones.get(bn).head, axis: t.axis }, ang, R: turnMatrix(t.axis, ang) });
    }
  }
  const chain = (bone) => {
    let c = memo.get(bone);
    if (!c) { c = []; for (let b = bones.get(bone); b; b = b.parent ? bones.get(b.parent) : null) { const t = own.get(b.name); if (t) c.push(...t); } memo.set(bone, c); }
    return c;
  };
  const hide = new Set();
  if (view === 'cockpit') for (const h of P.hideInCockpitView) for (const b of P.bones) { for (let q = b; q; q = q.parent ? bones.get(q.parent) : null) if (q.name === h) { hide.add(b.name); break; } }
  return { chain, hide, who: P.id };
}

/**
 * A polygon posed by a rig, or null where it stands at rest (the static mesh has it): a cockpit control's polygon turned about its point and axis by the control's angle (rig.moves), a pilot's turned by its
 * bone's chain. Returns { pts, n } (the corners turned, the normal turned with them).
 */
export function posePoly(p, rig) {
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
/** Whether a polygon is left out by a rig (a hidden bone's: the pilot's head in the cockpit view). */
export const hiddenBy = (p, rig) => !!(p.bn && rig.hide && rig.hide.has(p.bn));
/** Whether a rig moves a group at all (its angle or chain is not nothing): the graphics card leaves the group out of the static draw only then. */
export function groupMoves(grp, rig) {
  if (grp.startsWith('ck:')) { const a = rig.moves && rig.moves[grp.slice(3)]; return !!a && Math.abs(a) > 1e-6; }
  if (grp.startsWith('b:') && rig.chain) return rig.chain(grp.slice(2)).length > 0;
  return false;
}
/** Where a point of a pilot's bone stands under a rig (the handover's formula, for the tests and the pictures). */
export function posedPoint(p, bone, rig) { let q = p; for (const t of rig.chain(bone)) q = turnAbout(q, t.pv, t.ang, t.R); return q; }

// ───────── the seat and the eye ─────────
/** How far the cockpit view looks down from level at rest (rad): the eye is high over the dash and the yoke, so the view tips down to take the hands and the screens in with the road. The right stick looks on from there. */
export const EYE_PITCH = -0.2;
/** The cockpit's markers: the eye (the camera in the cockpit view) and the seat (the cushion), in the racer's frame. */
export const MARKERS = COCKPIT.markers;
