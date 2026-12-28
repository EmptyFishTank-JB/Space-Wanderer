// The Trailglass Beetle as the game uses it (the user's Blender model: assets/vehicles/trailglass-beetle/, packed by tools/beetle-import.mjs into
// ./data/trailglass-beetle.js, loaded here on first use): unpacked into the polygons the card's models pass draws (the same { pts, n, c, kind, tag, grp, wheel }
// records models.js makes by hand), and what moves it: the doors, the steps, the hatch, the steering wheel and each wheel's arms, dampers and spring, posed from a
// small state (the rig). Frame: meters, +X fore, +Y starboard, +Z up, the ground at z 0 (the game's craft origin is where its tires meet the ground). Pure: no DOM.
import { SWITCHES } from './beetle-switches.js';
import { hudTiles, HOLO, holoDist } from './beetle-hud-layout.js';

export { SWITCHES };
/** The model's own facts (the handover): the driver's eye, wheel and axle numbers, kneeling, steering. Read from the layout once it is loaded; these are the same numbers, so the game's data can use them before the load. */
export const BEETLE = {
  eye: [2.317, -0.472, 2.7], mateEye: [2.317, 0.472, 2.7], floor: 1.56, standEye: 1.5, // (floor: the cabin's, m over the ground; standEye: a person's eye over it, a hunched walk under a 1.7 m ceiling)
  wheelRadius: 0.72, axles: [2.509, -1.417, -3.33], halfTrack: 1.688, kneel: 0.25, steerMax: 26 * Math.PI / 180, steerRatio: 3.4,
  length: 8.31, width: 4.05, height: 3.62, bounds: [[-4.562, -2.024, 0], [3.752, 2.024, 4.054]],
  doorPoint: { port: [0.58, -0.95], stbd: [0.58, 0.95] }, // (where you stand in the cabin to use a side door: x, y)
};
const TAU = Math.PI * 2;

// ───────── loading ─────────
let state = null; // { status: 'loading' | 'ready' | 'failed', model, promise }
/** Load (and unpack) the model; resolves with it, or null. Starts once; the first ask starts the load. */
export function loadBeetle() {
  if (state) return state.promise;
  state = { status: 'loading', model: null };
  // (the baked light, src/vehicles/beetle-bake.js, is loaded with it so every polygon is made with its corners' light; a bake that is missing or not this model's leaves the model as it was)
  state.promise = import('./data/trailglass-beetle.js').then(async (mod) => {
    const model = decode(mod.MANIFEST, mod.BIN);
    try { const [B, K] = await Promise.all([import('./data/trailglass-beetle-bake.js'), import('./beetle-bake.js')]); model.bake = await K.decodeBake(B.MANIFEST, B.BIN, model); } catch (e) { model.bake = null; }
    state.model = model; state.status = 'ready'; return model;
  }).catch((e) => { state.status = 'failed'; state.error = e; return null; });
  return state.promise;
}
/** The model now, or null (not loaded yet: the first ask starts the load). */
export function beetleModel() { if (!state) loadBeetle(); return state && state.status === 'ready' ? state.model : null; }
export const beetleStatus = () => (state ? state.status : 'idle');
/** Drop what was loaded (tests). */
export function resetBeetle() { state = null; cache.clear(); }

function bytes(b64) {
  if (typeof Buffer !== 'undefined') { const b = Buffer.from(b64, 'base64'), u = new Uint8Array(b.length); u.set(b); return u; }
  const t = atob(b64), u = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i);
  return u;
}
/** The model from its manifest and base64 binary. Each level: { name, pos (Int32Array), stream (Uint32Array), parts: [{ name, group, origin, parent, start, nf, ns }] }. */
export function decode(M, b64) {
  const u = bytes(b64);
  const view = (Type, [off, len]) => (off % 4 === 0 && u.byteOffset % 4 === 0 ? new Type(u.buffer, u.byteOffset + off, len / Type.BYTES_PER_ELEMENT) : new Type(u.slice(off, off + len).buffer));
  const levels = {};
  for (const L of M.levels) levels[L.name] = { ...L, pos: view(Int32Array, L.sections.pos), stream: view(Uint32Array, L.sections.faces) };
  const model = { manifest: M, levels, layout: M.layout, materials: M.materials, scale: M.scale, cabin: { ...M.cabin, free: view(Uint8Array, M.cabin.free) } };
  model.partByName = new Map(levels.near.parts.concat(levels.inside.parts).map((p) => [p.name, p]));
  // (each moving part a number, 1 up, the same on every level: the card poses the polygons of a part by the map the rig gives it, a row of the instance's table: gpu-models.js F_XF)
  model.partIds = new Map();
  for (const L of Object.values(levels)) for (const part of L.parts) if (groupOf(part.name) && !model.partIds.has(part.name)) model.partIds.set(part.name, model.partIds.size + 1);
  model.origins = {};
  for (const L of Object.values(levels)) for (const p of L.parts) if (p.origin && !model.origins[p.name]) model.origins[p.name] = p.origin;
  return model;
}

// ───────── vectors ─────────
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

// ───────── polygons ─────────
/** The groups of an export a mesh holds when it is not told (the outside, the wheels and springs): opts.groups says otherwise. */
const OUTSIDE = ['outside', 'wheels', 'springs'];
const key = (o) => JSON.stringify(o);
const cache = new Map();

/** The wheel record the shader poses a wheel's polygons by (rolled about its axle, turned about its upright by the steering: gpu-models-glsl.js), for a part. */
function wheelOf(model, part) {
  const m = /^(wheel|knuckle)_(front|mid|rear)_(port|stbd)$/.exec(part);
  if (!m) return null;
  const S = model.layout.suspension, i = { front: 0, mid: 1, rear: 2 }[m[2]], side = m[3] === 'port' ? -1 : 1, x = S.axles_x[i], mid = S.axles_x[1];
  return { center: [x, side * S.half_track, S.wheel_radius], steer: i === 0, dx: x - mid, side, halfTrack: S.half_track, L: S.axles_x[0] - mid, nospin: m[1] === 'knuckle' };
}

/**
 * The polygons of one mesh of the model, made once and kept: opts { level: 'near' | 'inside' | 'lod1' | 'lod2', glass: false | true (the alpha paints, drawn apart so they can
 * be dithered or left out), groups: [which groups of the export; the outside, wheels and springs by default] }. Each polygon: { pts, n, c, kind, tag, i, pad (a lamp's switches), grp (a moving group's name:
 * 'bt:...'), part, wheel, two + noCull (a sheet, lit from whichever side the eye is on) }.
 */
export function beetlePolys(opts) {
  const job = beetlePolysGen(opts);
  for (;;) { const r = job.next(); if (r.done) return r.value; }
}
/** beetlePolys as a job: the same polygons, handing the frame back every `slice` polygons (beetle-warm.js makes the levels ready ahead of the deploy, a millisecond or two a frame). Returns the polygons, or null where the model is not loaded. */
export function* beetlePolysGen(opts, slice = 1500) {
  const model = beetleModel();
  if (!model) return null;
  const k = key(opts);
  let out = cache.get(k);
  if (out) return out;
  const L = model.levels[opts.level], mats = model.materials, P = L.pos, S = model.scale, st = L.stream;
  out = [];
  const want = new Set(opts.groups || OUTSIDE);
  const BKL = model.bake && model.bake.levels[opts.level]; // (this level's baked light: a polygon's `bk`, three numbers a corner)
  let since = 0;
  for (let pi = 0; pi < L.parts.length; pi++) {
    const part = L.parts[pi];
    if (!want.has(part.group)) continue; // (the readouts' picture is never drawn: the game draws the real ones)
    if (since >= slice) { since = 0; yield; }
    const grp = groupOf(part.name), wheel = wheelOf(model, part.name);
    let at = part.start, cc = BKL ? BKL.partBase[pi] : 0;
    for (let s = 0; s < 2; s++) {
      for (let f = 0, nf = s ? part.ns : part.nf; f < nf; f++) {
        const mat = mats[st[at]], n = st[at + 1], c0 = at + 2, ci = cc;
        at += 2 + n; cc += n;
        if ((mat.kind === 'glass') !== !!opts.glass) continue;
        const pts = [];
        for (let j = 0; j < n; j++) { const v = st[c0 + j] * 3; pts.push([P[v] / S, P[v + 1] / S, P[v + 2] / S]); }
        // Newell's normal: out of the solid
        let nx = 0, ny = 0, nz = 0;
        for (let j = 0; j < n; j++) { const a = pts[j], b = pts[(j + 1) % n]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
        const l = Math.hypot(nx, ny, nz);
        if (l < 1e-12) continue;
        const poly = { pts, n: [nx / l, ny / l, nz / l], c: mat.color, kind: mat.kind, part: part.name };
        if (mat.kind === 'lamp' && mat.sw) { poly.tag = 'btsw'; poly.i = mat.sw[0]; poly.pad = mat.sw[1]; }
        if (grp) { poly.grp = grp; poly.xf = model.partIds.get(part.name); }
        if (BKL && mat.kind === 'ext') poly.bk = BKL.words.subarray(3 * ci, 3 * (ci + n));
        if (wheel) poly.wheel = wheel;
        if (s) { poly.two = true; poly.noCull = true; }
        out.push(poly); since++;
      }
    }
  }
  const have = cache.get(k); // (a call that ran to the end while this one was handed back: its array is the one in use)
  if (have) return have;
  cache.set(k, out);
  return out;
}

/** The moving group a part rides in (the importer's own rule: tools/beetle-import.mjs groupOf, copied here so the browser does not load the tool). */
export function groupOf(name) {
  let m;
  if (/^door_(port|stbd)/.test(name)) return `bt:door_${name.slice(5, 9)}`;
  if (/^rear_hatch/.test(name)) return 'bt:hatch';
  if ((m = /^steps_(port|stbd)/.exec(name))) return `bt:steps_${m[1]}`;
  if (/^charge_flap/.test(name)) return 'bt:flaps';
  if (name === 'overhead_lid') return 'bt:lid';
  if (name === 'tool_board') return 'bt:board';
  if (name === 'steering_wheel') return 'bt:steer';
  if ((m = /_(front|mid|rear)_(port|stbd)$/.exec(name)) && !/^thruster/.test(name)) return `bt:s_${m[1]}_${m[2]}`;
  return null;
}

// ───────── the rig ─────────
/** An affine map p' = M p + t as { m: [9 row-major], t }. */
const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const ident = () => ({ m: I3.slice(), t: [0, 0, 0] });
const apply = (A, p) => [A.m[0] * p[0] + A.m[1] * p[1] + A.m[2] * p[2] + A.t[0], A.m[3] * p[0] + A.m[4] * p[1] + A.m[5] * p[2] + A.t[1], A.m[6] * p[0] + A.m[7] * p[1] + A.m[8] * p[2] + A.t[2]];
const applyN = (A, n) => [A.m[0] * n[0] + A.m[1] * n[1] + A.m[2] * n[2], A.m[3] * n[0] + A.m[4] * n[1] + A.m[5] * n[2], A.m[6] * n[0] + A.m[7] * n[1] + A.m[8] * n[2]];
/** a after b (apply b first). */
const compose = (a, b) => {
  const m = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i * 3 + j] = a.m[i * 3] * b.m[j] + a.m[i * 3 + 1] * b.m[3 + j] + a.m[i * 3 + 2] * b.m[6 + j];
  return { m, t: apply(a, b.t) };
};
/** A turn of `deg` radians about the unit axis through point o. */
export function turnAbout(o, axis, ang) {
  const [x, y, z] = unit(axis), c = Math.cos(ang), s = Math.sin(ang), k = 1 - c;
  const m = [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k];
  return { m, t: [o[0] - (m[0] * o[0] + m[1] * o[1] + m[2] * o[2]), o[1] - (m[3] * o[0] + m[4] * o[1] + m[5] * o[2]), o[2] - (m[6] * o[0] + m[7] * o[1] + m[8] * o[2])] };
}
const shift = (d) => ({ m: I3.slice(), t: d.slice() });
/** The signed angle about an axis that turns vector a to vector b (both taken in the plane across the axis). */
function angleAbout(axis, a, b) {
  const x = unit(axis), pa = sub(a, x.map((q) => q * dot(a, x))), pb = sub(b, x.map((q) => q * dot(b, x)));
  return Math.atan2(dot(x, cross(pa, pb)), dot(pa, pb));
}


/** The state a rig is posed from, at rest: every control shut, the wheels level, the wheel straight, the body up. */
export const restState = () => ({ door_port: 0, door_stbd: 0, hatch: 0, steps_port: 0, steps_stbd: 0, flaps: 0, lid: 0, board: 0, steer: 0, travel: [0, 0, 0, 0, 0, 0], drop: 0 });
/** The wheel stations' order (the travel's): front port, front starboard, middle port, middle starboard, rear port, rear starboard; the same as the game's six-wheel list (beetle-suspension.js). */
export const STATIONS = [['front', 'port'], ['front', 'stbd'], ['mid', 'port'], ['mid', 'stbd'], ['rear', 'port'], ['rear', 'stbd']];

/**
 * The affine maps of the parts that are away from rest, by part name: { map: Map(part -> A), groups: Set(group names that have anything moved), centers: Map(station group -> [dx, dy, dz] the wheel's center moved by) }.
 * st: the state (restState); `drop`: the body kneeling (m), the wheels staying on the ground: each station's travel is that much more.
 */
export function rigOf(model, st) {
  const L = model.layout, S = L.suspension, map = new Map(), groups = new Set(), centers = new Map(), O = model.origins;
  // the controls: each of the layout's `moves` by the state's value of the control it is (the module's bolts and leaves stay where they are: no module is fitted yet)
  const own = new Map(), ctlOf = { door_port: 'door_port', door_stbd: 'door_stbd', hatch: 'hatch', steps_port: 'steps_port', steps_stbd: 'steps_stbd', charge_flaps: 'flaps', overhead_lid: 'lid', tool_board: 'board' };
  for (const [ctl, list] of Object.entries(L.moves)) {
    const k = ctlOf[ctl] ? st[ctlOf[ctl]] || 0 : 0;
    if (!k) continue;
    for (const mv of list) {
      if (mv.slide) own.set(mv.part, shift(mv.slide.map((v) => v * k)));
      else if (O[mv.part]) own.set(mv.part, turnAbout(O[mv.part], mv.axis, (mv.degrees * Math.PI / 180) * k));
    }
  }
  if (own.size) {
    const parentOf = new Map();
    for (const lv of Object.values(model.levels)) for (const p of lv.parts) if (p.parent) parentOf.set(p.name, p.parent);
    const total = (name) => { let A = own.get(name) || null; const par = parentOf.get(name); if (par) { const B = total(par); if (B) A = A ? compose(B, A) : B; } return A; };
    for (const lv of Object.values(model.levels)) for (const p of lv.parts) { const A = total(p.name); if (A && !map.has(p.name)) { map.set(p.name, A); const g = groupOf(p.name); if (g) groups.add(g); } }
  }
  // the steering wheel: the front wheels' angle (rad, + to starboard) times 3.4, clockwise for a turn to starboard seen from the seat
  const sw = L.points.steering_wheel;
  if (sw && st.steer) { map.set('steering_wheel', turnAbout(sw.center, sw.axis, -st.steer * (sw.turns_per_steer_degree || BEETLE.steerRatio))); groups.add('bt:steer'); }
  // the wheels' stations
  const up = S.arm_upper_pivot_yz, lo = S.arm_lower_pivot_yz, reach = S.arm_reach_yz, R0 = Math.hypot(reach[0], reach[1]), d0 = Math.atan2(reach[1], reach[0]);
  STATIONS.forEach(([axle, side], i) => {
    const dz = (st.travel[i] || 0) + (st.drop || 0);
    if (Math.abs(dz) < 1e-4) return;
    const s = side === 'port' ? -1 : 1, nm = (b) => `${b}_${axle}_${side}`, x = O[nm('knuckle')] ? O[nm('knuckle')][0] : 0;
    const phi = Math.asin(Math.max(-1, Math.min(1, (reach[1] + dz) / R0))) - d0; // (the two arms turn together: their ends, and the knuckle on them, rise by dz)
    const rot = (pivotYZ) => turnAbout([x, s * pivotYZ[0], pivotYZ[1]], [1, 0, 0], s * phi);
    const a = reach[0], dOut = a * Math.cos(phi) - reach[1] * Math.sin(phi) - a, hub = shift([0, s * dOut, dz]);
    const grp = `bt:s_${axle}_${side}`;
    groups.add(grp);
    map.set(nm('arm_upper'), rot(up)); map.set(nm('arm_lower'), rot(lo));
    for (const p of ['knuckle', 'wheel']) map.set(nm(p), hub);
    centers.set(grp, [0, s * dOut, dz]);
    // the half shaft: about its inboard end, its outboard end following the hub
    const inb = [x, s * 0.4725, S.wheel_radius], out0 = O[nm('halfshaft')] || [x, s * 1.4288, S.wheel_radius];
    map.set(nm('halfshaft'), turnAbout(inb, [1, 0, 0], angleAbout([1, 0, 0], sub(out0, inb), sub(apply(hub, out0), inb))));
    // the tie rod: about its inner end, the outer end on the knuckle (taken at the hub's side of it)
    const tr = O[nm('tie_rod')];
    if (tr) { const end = [tr[0], s * 1.373, 0.74]; map.set(nm('tie_rod'), turnAbout(tr, [1, 0, 0], angleAbout([1, 0, 0], sub(end, tr), sub(apply(hub, end), tr)))); }
    // the damper: its body turns on its top mount toward the rod's foot (which rides the lower arm), the rod follows, the spring stretches along it
    const B = O[nm('damper_body')], Rd = O[nm('damper_rod')];
    if (B && Rd) {
      const Rn = apply(map.get(nm('arm_lower')), Rd), gam = angleAbout([1, 0, 0], sub(Rd, B), sub(Rn, B)), body = turnAbout(B, [1, 0, 0], gam);
      map.set(nm('damper_body'), body);
      map.set(nm('damper_rod'), compose(turnAbout(Rn, [1, 0, 0], gam - s * phi), map.get(nm('arm_lower'))));
      const Sp = O[nm('spring')];
      if (Sp) { const d1 = unit(sub(Rn, B)), k = Math.hypot(...sub(Rn, B)) / Math.hypot(...sub(Rd, B)), S1 = apply(body, Sp), stretch = { m: [1 + (k - 1) * d1[0] * d1[0], (k - 1) * d1[0] * d1[1], (k - 1) * d1[0] * d1[2], (k - 1) * d1[1] * d1[0], 1 + (k - 1) * d1[1] * d1[1], (k - 1) * d1[1] * d1[2], (k - 1) * d1[2] * d1[0], (k - 1) * d1[2] * d1[1], 1 + (k - 1) * d1[2] * d1[2]], t: [0, 0, 0] }; stretch.t = sub(S1, apply({ m: stretch.m, t: [0, 0, 0] }, S1)); map.set(nm('spring'), compose(stretch, body)); }
    }
    // the lever (a bell crank on the frame) and its foot, which reaches the knuckle: turned about its pivot so its foot follows the hub up and down
    const lv = O[nm('lever')];
    if (lv) {
      const foot = [x - 0.14, s * 1.45, 0.9], A = turnAbout(lv, [0, 1, 0], angleAbout([0, 1, 0], sub(foot, lv), sub([foot[0], foot[1], foot[2] + dz], lv)));
      map.set(nm('lever'), A); map.set(nm('lever_foot'), A);
    }
  });
  return { map, groups, centers };
}

/** One polygon posed by a rig's map (null if its part is where it was): the same polygon with its corners, its normal and a wheel's center moved. */
export function posePoly(p, rig) {
  const A = rig.map.get(p.part);
  if (!A) return null;
  const q = { ...p, pts: p.pts.map((v) => apply(A, v)), n: applyN(A, p.n), grp: undefined };
  if (p.wheel) { const c = apply(A, p.wheel.center); q.wheel = { ...p.wheel, center: c }; }
  return q;
}

// ───────── the lamps' switches, the readouts, the doors ─────────
/** The instance's lamp mask: the bits of the switches that are on (a { name: bool } of a rover's state). */
export function switchMask(on) { let m = 0; SWITCHES.forEach((n, i) => { if (on[n]) m |= 1 << i; }); return m; }

/**
 * Where each readout tile lies on the windshield, for the driver's eye: the layout's tiles are placed by angle from the eye (right and up, degrees; the size at 1 m)
 * and carried along the line of sight onto the glass. glass(ray) is a function (origin, dir) -> distance to the pane (or null); here the windshield's polygons.
 * Returns { name: { corners: [4 points], center, w, h } } in the model's frame, the corners ordered top-left, top-right, bottom-right, bottom-left from the eye's side.
 */
export function readoutTiles(model, glassPolys) {
  const R = model.layout.readouts, eye = R.seen_from, out = {};
  const { dirOf, hit } = glassRays(eye, glassPolys);
  // (the layout's tiles, and the game's defaults for the glass HUD's tiles it has none of yet: src/vehicles/beetle-hud-layout.js)
  for (const [name, t] of Object.entries(hudTiles(model.layout))) {
    if (![t.right_degrees, t.up_degrees, t.width_at_1m, t.height_at_1m].every(Number.isFinite)) continue;
    // (right is +y, the starboard: the model's frame is left-handed, and a tile's texels run left to right for the driver; cross(c, z) had them the other way, mirroring every tile's text)
    const c = dirOf(t.right_degrees, t.up_degrees), t0 = hit(c) || 0.9, center = [eye[0] + c[0] * t0, eye[1] + c[1] * t0, eye[2] + c[2] * t0];
    const right = unit(cross([0, 0, 1], c)), upv = cross(c, right), w = t.width_at_1m * t0, h = t.height_at_1m * t0, push = 0.004;
    const P = (sx, sy) => [center[0] + right[0] * sx * w / 2 + upv[0] * sy * h / 2 - c[0] * push, center[1] + right[1] * sx * w / 2 + upv[1] * sy * h / 2 - c[1] * push, center[2] + right[2] * sx * w / 2 + upv[2] * sy * h / 2 - c[2] * push];
    out[name] = { corners: [P(-1, 1), P(1, 1), P(1, -1), P(-1, -1)], center, w, h, dist: t0 };
  }
  return out;
}
/** From an eye (looking fore along +x, right +y, up z): dirOf(rightDeg, upDeg) the unit direction, hit(dir) the distance to the nearest glass polygon along it (or null). */
export function glassRays(eye, glassPolys) {
  const dirOf = (rightDeg, upDeg) => { const a = rightDeg * Math.PI / 180, b = upDeg * Math.PI / 180; return unit([Math.cos(b) * Math.cos(a), Math.cos(b) * Math.sin(a), Math.sin(b)]); };
  const hit = (d) => {
    let best = null;
    for (const p of glassPolys) {
      const n = p.n, den = dot(n, d);
      if (Math.abs(den) < 1e-6) continue;
      const t = dot(n, sub(p.pts[0], eye)) / den;
      if (t <= 0.05 || (best && t >= best)) continue;
      const q = [eye[0] + d[0] * t, eye[1] + d[1] * t, eye[2] + d[2] * t];
      let inside = true;
      for (let i = 0; i < p.pts.length && inside; i++) { const a = p.pts[i], b = p.pts[(i + 1) % p.pts.length]; if (dot(n, cross(sub(b, a), sub(q, a))) < -1e-9) inside = false; }
      if (inside) best = t;
    }
    return best;
  };
  return { dirOf, hit };
}
/**
 * The conformal sheet: a grid of cols x rows quads laid on the glass over the HUD area's angular box (area: { right_degrees: [min, max], up_degrees: [min, max] }), each corner where the
 * ray from the eye at its angles meets the glass (a hair toward the eye), the texture's texels running linearly in those angles: so a marker drawn at (right, up) degrees in the
 * texture is on the glass exactly where that direction crosses it, whatever the glass's bend. Returns { quads: [{ corners (4, top-left first), uv: [[u,v] x4] in unit coordinates }], texelAt(right, up) -> [u, v] unit }.
 */
export function hudGrid(model, glassPolys, area, cols = 12, rows = 8, push = 0.002) {
  const eye = model.layout.readouts.seen_from, { dirOf, hit } = glassRays(eye, glassPolys), [r0, r1] = area.right_degrees, [u0, u1] = area.up_degrees;
  const t = glassFit(hit, dirOf, area);
  const P = (i, j) => {
    const r = r0 + (r1 - r0) * (i / cols), u = u1 - (u1 - u0) * (j / rows), d = dirOf(r, u), k = t(r, u) - push;
    return [eye[0] + d[0] * k, eye[1] + d[1] * k, eye[2] + d[2] * k];
  };
  const quads = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) quads.push({ corners: [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)], uv: [[i / cols, j / rows], [(i + 1) / cols, j / rows], [(i + 1) / cols, (j + 1) / rows], [i / cols, (j + 1) / rows]] });
  return { quads, texelAt: (right, up) => [(right - r0) / (r1 - r0), (u1 - up) / (u1 - u0)] };
}
/**
 * The glass's distance from the eye as a smooth function of the angles, t(right, up) in m: the quadratic that best fits where rays from the eye meet the glass polygons over (and a margin round) the
 * area. The glass mesh has gaps where a ray finds nothing, and the sheet must not kink or tear: a marker is where its direction crosses the sheet, whatever the distance along that ray, so a smooth
 * stand-in for the glass puts it right for the eye and keeps it between the eye and the cab's frame. With too few hits: a flat 0.9 m (readoutTiles' own).
 */
export function glassFit(hit, dirOf, area, margin = 8) {
  const [r0, r1] = area.right_degrees, [u0, u1] = area.up_degrees, pts = [];
  for (let r = r0 - margin; r <= r1 + margin; r += 2) for (let u = u0 - margin; u <= u1 + margin; u += 2) { const t = hit(dirOf(r, u)); if (t) pts.push([r / 30, u / 30, t]); }
  if (pts.length < 12) return () => 0.9;
  const f = (r, u) => [1, r, u, r * r, r * u, u * u], N = 6, A = Array.from({ length: N }, () => new Array(N + 1).fill(0));
  for (const [r, u, t] of pts) { const b = f(r, u); for (let i = 0; i < N; i++) { for (let j = 0; j < N; j++) A[i][j] += b[i] * b[j]; A[i][N] += b[i] * t; } }
  for (let i = 0; i < N; i++) A[i][i] += 1e-9; // (a hair of ridge: a degenerate sample stays solvable)
  for (let i = 0; i < N; i++) {
    let p = i; for (let k = i + 1; k < N; k++) if (Math.abs(A[k][i]) > Math.abs(A[p][i])) p = k;
    [A[i], A[p]] = [A[p], A[i]];
    for (let k = i + 1; k < N; k++) { const m = A[k][i] / A[i][i]; for (let j = i; j <= N; j++) A[k][j] -= m * A[i][j]; }
  }
  const c = new Array(N).fill(0);
  for (let i = N - 1; i >= 0; i--) { let v = A[i][N]; for (let j = i + 1; j < N; j++) v -= A[i][j] * c[j]; c[i] = v / A[i][i]; }
  return (r, u) => { const b = f(r / 30, u / 30), v = c.reduce((s, x, i) => s + x * b[i], 0); return Math.max(0.45, Math.min(1.3, v)); };
}

// ───────── the hologram placement ─────────
/**
 * Where each HUD block's panel floats (the hologram placement, beetle-hud-layout.js HOLO): at its angles from the driver's eye, a flat panel at the hologram's distance there, turned to face the eye
 * and leaning back (its top away from the driver) by HOLO.lean degrees, as if it rose off a panel of the dash; the size is the glass's angular size. Same shape as readoutTiles: { name: { corners (4,
 * top-left first), center, w, h, dist, normal } } in the model's frame.
 */
export function holoTiles(model, opts = {}) {
  const eye = model.layout.readouts.seen_from, R0 = opts.radius ?? HOLO.radius, lean = Math.tan((opts.lean ?? HOLO.lean) * Math.PI / 180), out = {};
  const dirOf = (rd, ud) => { const a = rd * Math.PI / 180, b = ud * Math.PI / 180; return unit([Math.cos(b) * Math.cos(a), Math.cos(b) * Math.sin(a), Math.sin(b)]); };
  for (const [name, t] of Object.entries(opts.tiles || hudTiles(model.layout))) { // (opts.tiles: other places than the layout's, e.g. the screen display's aft monitor, beetle-hud-layout.js SCREEN_TILES)
    if (![t.right_degrees, t.up_degrees, t.width_at_1m, t.height_at_1m].every(Number.isFinite)) continue;
    const c = dirOf(t.right_degrees, t.up_degrees), d = holoDist(R0, t.up_degrees, opts.rake ?? HOLO.rake), center = [eye[0] + c[0] * d, eye[1] + c[1] * d, eye[2] + c[2] * d];
    // the panel's axis: from the eye, tipped so the panel's face looks a little up (its top leaning back)
    const c2 = unit([c[0], c[1], c[2] - lean]), right = unit(cross([0, 0, 1], c2)), upv = cross(c2, right), w = t.width_at_1m * d, h = t.height_at_1m * d;
    const P = (sx, sy) => [center[0] + right[0] * sx * w / 2 + upv[0] * sy * h / 2, center[1] + right[1] * sx * w / 2 + upv[1] * sy * h / 2, center[2] + right[2] * sx * w / 2 + upv[2] * sy * h / 2];
    out[name] = { corners: [P(-1, 1), P(1, 1), P(1, -1), P(-1, -1)], center, w, h, dist: d, normal: [-c2[0], -c2[1], -c2[2]] };
  }
  return out;
}
/**
 * The hologram's marker band: a grid of cols x rows quads over the HUD area's angular box, each corner on the ray from the eye at its angles, at the band's distance (HOLO.markerRadius: behind the
 * panels), the texture's texels running linearly in those angles, as hudGrid's. Returns { quads: [{ corners, uv }], texelAt }.
 */
export function holoGrid(model, area, cols = 12, rows = 8, opts = {}) {
  const eye = model.layout.readouts.seen_from, R0 = opts.radius ?? HOLO.markerRadius, [r0, r1] = area.right_degrees, [u0, u1] = area.up_degrees;
  const P = (i, j) => {
    const r = r0 + (r1 - r0) * (i / cols), u = u1 - (u1 - u0) * (j / rows), a = r * Math.PI / 180, b = u * Math.PI / 180, d = holoDist(R0, u, opts.rake ?? HOLO.rake), v = unit([Math.cos(b) * Math.cos(a), Math.cos(b) * Math.sin(a), Math.sin(b)]);
    return [eye[0] + v[0] * d, eye[1] + v[1] * d, eye[2] + v[2] * d];
  };
  const quads = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) quads.push({ corners: [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)], uv: [[i / cols, j / rows], [(i + 1) / cols, j / rows], [(i + 1) / cols, (j + 1) / rows], [i / cols, (j + 1) / rows]] });
  return { quads, texelAt: (right, up) => [(right - r0) / (r1 - r0), (u1 - up) / (u1 - u0)] };
}
export { TAU, apply as applyAffine, applyN as applyAffineN };
