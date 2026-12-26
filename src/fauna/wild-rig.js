// The wild families' poses and motion (src/fauna/wild-model.js makes the species' models): legged animals of four or six legs (walk, run, graze, idle),
// fliers (flap, glide, bank) and swimmers (swim, haul out and rest). A pose is a few numbers; wildPoseRow turns them into the card's xf row (for each part,
// in the model's order, the three rows of the affine map from where it stands at rest), the same row frosthorn-rig.js makes. The legs are solved in the
// fore-and-aft plane as the Frosthorn's (two bones and a foot), with the ground's slope under them: a planted foot stays planted and on the ground, uphill
// or down. Pure.

const TAU = Math.PI * 2;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

// ───────── 3x4 affine maps, the row's layout: [a00 a01 a02 tx | a10 a11 a12 ty | a20 a21 a22 tz] ─────────
const I = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
/** a after b. */
function mul(a, b) {
  const o = new Array(12);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) o[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c];
    o[r * 4 + 3] = a[r * 4] * b[3] + a[r * 4 + 1] * b[7] + a[r * 4 + 2] * b[11] + a[r * 4 + 3];
  }
  return o;
}
const ap = (m, p) => [m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3], m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7], m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]];
/** Turned about an axis (x: roll, right side up positive; y: pitch, nose down positive; z: yaw, nose to the right positive) at pivot p, p then moved to q. */
function rot(axis, a, p, q = p) {
  const c = Math.cos(a), s = Math.sin(a);
  let m;
  if (axis === 'y') m = [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0];
  else if (axis === 'x') m = [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0];
  else m = [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0];
  const r = ap(m, p);
  m[3] = q[0] - r[0]; m[7] = q[1] - r[1]; m[11] = q[2] - r[2];
  return m;
}
const angle = (dx, dz) => Math.atan2(-dz, dx); // (in the sense of rot y: a down-pointing bone is +90 degrees)

/** The gaits by leg count: stride and lift as shares of the hip height, the share of a cycle a foot is down, each leg's place in the cycle. */
export const GAITS = {
  4: { walk: { stride: 0.95, duty: 0.66, lift: 0.14, phase: { hl: 0, fl: 0.25, hr: 0.5, fr: 0.75 } }, run: { stride: 1.9, duty: 0.38, lift: 0.3, phase: { hl: 0, hr: 0.12, fl: 0.5, fr: 0.62 } } },
  6: { walk: { stride: 0.7, duty: 0.6, lift: 0.18, phase: { fl: 0, mr: 0, hl: 0, fr: 0.5, ml: 0.5, hr: 0.5 } }, run: { stride: 1.4, duty: 0.42, lift: 0.26, phase: { fl: 0, mr: 0, hl: 0, fr: 0.5, ml: 0.5, hr: 0.5 } } },
};

/** Where a foot is in its cycle (0..1) from its rest place: { x (ahead), z (up), tilt } for a gait g whose stride and lift are in meters. */
export function footAt(g, at) {
  const u = ((at % 1) + 1) % 1, half = (g.stride * g.duty) / 2;
  if (u < g.duty) return { x: half - (u / g.duty) * 2 * half, z: 0, tilt: 0 };
  const k = (u - g.duty) / (1 - g.duty), e = k * k * (3 - 2 * k);
  return { x: -half + e * 2 * half, z: Math.sin(Math.PI * k) * g.lift, tilt: Math.sin(Math.PI * k) * 0.5 };
}

/**
 * What the rig needs to know of a model, worked out once (kept on the bones array): the legs (by their _up/_low/_foot parts), the hip height, the gaits in
 * meters, the neck's angle that puts the muzzle to the ground, and which parts move how.
 */
export function rigPlan(model) {
  const bones = model.bones;
  if (bones.plan) return bones.plan;
  const P = Object.fromEntries(bones.map((b) => [b.name, b.pivot])), legs = bones.filter((b) => b.name.endsWith('_up') && P[b.name.slice(0, -3) + '_foot']).map((b) => b.name.slice(0, -3));
  const hipZ = legs.length ? legs.reduce((s, l) => s + P[l + '_up'][2], 0) / legs.length : 1;
  const g = GAITS[legs.length >= 6 ? 6 : 4], gait = {};
  for (const k of ['walk', 'run']) gait[k] = { ...g[k], stride: g[k].stride * hipZ, lift: g[k].lift * hipZ };
  // (the neck turned down by `graze` so the muzzle, turned about the neck's pivot, comes to a tenth of the hip height over the ground; the head adds 0.3)
  let graze = 0;
  const N = P.neck || P.head, mz = model.landmarks && model.landmarks.muzzle;
  if (N && mz) {
    const dx = mz[0] - N[0], dz = mz[2] - N[2], r = Math.hypot(dx, dz), phi = Math.atan2(dz, dx), want = hipZ * 0.12 - N[2] + 0.05;
    graze = phi - Math.asin(Math.max(-1, Math.min(1, want / r)));
  }
  const plan = { kind: model.kind, legs, hipZ, gait, graze, stride: gait.walk.stride, runStride: gait.run.stride, names: bones.map((b) => b.name), P };
  Object.defineProperty(bones, 'plan', { value: plan, enumerable: false });
  return plan;
}

/** The legs solved: each a map for _up, _low, _foot (absolute, in the model's frame), the feet where the gait puts them on the sloping ground. */
function legMaps(plan, body, p, out, u, w, r) {
  const P = plan.P, gx = (p.slope && p.slope[0]) || 0, gy = (p.slope && p.slope[1]) || 0;
  for (const leg of plan.legs) {
    const H0 = P[leg + '_up'], K0 = P[leg + '_low'], A0 = P[leg + '_foot'], H = ap(body, H0);
    const fw = footAt(plan.gait.walk, u + (plan.gait.walk.phase[leg] || 0)), fr = footAt(plan.gait.run, u + (plan.gait.run.phase[leg] || 0));
    // (a splayed leg (a six-legged runner's) takes the ground's rise across it by swinging out or in at the hip, about the body's length: the rest is solved in the fore-and-aft plane)
    const ly = A0[1] - H0[1], ab = Math.abs(ly) > 0.15 ? Math.asin(Math.max(-0.6, Math.min(0.6, (gy * A0[1]) / ly))) : 0;
    const fx = A0[0] + fw.x * w + fr.x * r, gz = gx * fx + (ab ? 0 : gy * A0[1]);
    const A = [fx, H[1] + (A0[1] - H0[1]), A0[2] + fw.z * w + fr.z * r + gz];
    const L1 = Math.hypot(K0[0] - H0[0], K0[2] - H0[2]), L2 = Math.hypot(A0[0] - K0[0], A0[2] - K0[2]);
    let dx = A[0] - H[0], dz = A[2] - H[2], d = Math.hypot(dx, dz) || 1e-6;
    const dc = Math.min((L1 + L2) * 0.999, Math.max(Math.abs(L1 - L2) * 1.01, d));
    dx *= dc / d; dz *= dc / d; d = dc;
    const side = Math.sign((A0[0] - H0[0]) * (K0[2] - H0[2]) - (A0[2] - H0[2]) * (K0[0] - H0[0])) || 1;
    const along = (L1 * L1 - L2 * L2 + d * d) / (2 * d), o2 = Math.sqrt(Math.max(0, L1 * L1 - along * along)), ux = dx / d, uz = dz / d;
    const K = [H[0] + ux * along - uz * o2 * side, H[1] + (K0[1] - H0[1]), H[2] + uz * along + ux * o2 * side], Ar = [H[0] + dx, A[1], H[2] + dz];
    out[leg + '_up'] = rot('y', angle(K[0] - H[0], K[2] - H[2]) - angle(K0[0] - H0[0], K0[2] - H0[2]), H0, H);
    out[leg + '_low'] = rot('y', angle(Ar[0] - K[0], Ar[2] - K[2]) - angle(A0[0] - K0[0], A0[2] - K0[2]), K0, K);
    out[leg + '_foot'] = rot('y', fw.tilt * w + fr.tilt * r - Math.atan(gx), A0, Ar);
    if (ab) { const S = rot('x', ab, H); for (const k of ['_up', '_low', '_foot']) out[leg + k] = mul(S, out[leg + k]); }
  }
}

/**
 * A legged animal's maps by part name. p: { phase (cycles), walk, run (0..1), graze (0..1), chew, breathe (rad), look (rad), slope: [along, across] (the
 * ground's rise a meter, in the model's x and y) }.
 */
export function leggedMaps(plan, p) {
  const P = plan.P, out = {};
  const run = clamp01(p.run || 0), walk = clamp01(p.walk || 0), graze = clamp01(p.graze || 0), moving = Math.max(walk, run), u = ((p.phase || 0) % 1 + 1) % 1, hz = plan.hipZ;
  const six = plan.legs.length >= 6, gx = (p.slope && p.slope[0]) || 0, gy = (p.slope && p.slope[1]) || 0;
  const bob = moving * hz * (run * 0.06 * Math.sin(TAU * u) + (1 - run) * (six ? 0.012 : 0.022) * Math.sin(TAU * u * 2)) + 0.008 * hz * Math.sin(p.breathe || 0);
  const slopePitch = -Math.atan(gx) * (six ? 0.85 : 0.6), slopeRoll = Math.atan(gy) * (six ? 0.85 : 0.25); // (the body leans with the ground, less than it does; a six-legged runner, low and splayed, nearly as much)
  const pitch = slopePitch + run * 0.05 * Math.sin(TAU * u + 1.2) + graze * (six ? 0.12 : 0.04);
  const B = P[plan.names[0]], drop = moving * hz * (six ? 0.015 : 0.05) + graze * hz * 0.04;
  let body = rot('y', pitch, B, [B[0], B[1], B[2] + bob - drop]);
  if (slopeRoll) body = mul(rot('x', slopeRoll, [B[0], B[1], B[2] + bob - drop]), body);
  out[plan.names[0]] = body;
  legMaps(plan, body, p, out, u, moving * (1 - run), moving * run);
  // the neck and head: nodding with the step, down to the ground grazing (by the plan's angle), looking about; chewing
  const nod = (1 - graze) * walk * 0.05 * Math.sin(TAU * u * 2 + 0.6), look = (1 - graze) * (p.look || 0);
  let headParent = body;
  if (P.neck) {
    const a = graze * (plan.graze - 0.3) + nod - run * 0.15 + look;
    out.neck = mul(body, rot('y', a, P.neck));
    headParent = out.neck;
  }
  if (P.head) {
    const a = graze * (0.3 + 0.05 * Math.sin(p.chew || 0)) - run * 0.05 + look * 0.5 + (six ? graze * 0.35 : 0);
    let hm = rot('y', a, P.head);
    if (p.turn) hm = mul(rot('z', p.turn, P.head), hm);
    out.head = mul(headParent, hm);
  }
  if (P.tail) out.tail = mul(body, mul(rot('z', 0.22 * Math.sin((p.breathe || 0) * 0.8 + TAU * u * moving), P.tail), rot('y', -0.15 * run, P.tail)));
  if (P.abdomen) out.abdomen = mul(body, rot('y', -0.05 * Math.sin(TAU * u * 2) * moving - 0.04 * Math.sin(p.breathe || 0), P.abdomen));
  const flick = (k) => { const s = Math.sin((p.breathe || 0) * 0.37 + k * 1.7); return s > 0.93 ? (s - 0.93) * 6 : 0; };
  if (P.ear_l) out.ear_l = mul(out.head, rot('x', -flick(0) - 0.1 * run, P.ear_l));
  if (P.ear_r) out.ear_r = mul(out.head, rot('x', flick(1) + 0.1 * run, P.ear_r));
  if (P.horn_a && plan.kind === 'runner') { const w = 0.25 * Math.sin((p.breathe || 0) * 2.1); out.horn_a = mul(out.head, rot('z', w, P.horn_a)); } // (a runner's antennae feel about)
  return out;
}

/** A flier's maps. p: { phase (wingbeats), flap (0: gliding .. 1: beating), bank (rad, right side up), pitch (rad, nose down), look }. */
export function flierMaps(plan, p) {
  const P = plan.P, out = {}, u = ((p.phase || 0) % 1 + 1) % 1, flap = clamp01(p.flap == null ? 1 : p.flap);
  const beat = Math.sin(TAU * u), dihedral = 0.12 * (1 - flap);
  const body = mul(rot('x', p.bank || 0, [0, 0, 0]), rot('y', (p.pitch || 0) - 0.08 * flap * Math.cos(TAU * u), [0, 0, 0], [0, 0, 0.04 * flap * Math.cos(TAU * u)]));
  out.body = body;
  for (const [side, s] of [['l', -1], ['r', 1]]) {
    const pin = P[`wing_${side}_in`], pout = P[`wing_${side}_out`];
    if (!pin) continue;
    // (a wing's up is its tip raised: turned about x by s; the outer part follows a little behind and folds a little on the upstroke)
    const a = flap * 0.75 * beat + dihedral, b = flap * (0.45 * Math.sin(TAU * u - 0.7) - 0.15) + 0.05 * (1 - flap);
    out[`wing_${side}_in`] = mul(body, rot('x', s * a, pin));
    out[`wing_${side}_out`] = mul(out[`wing_${side}_in`], rot('x', s * b, pout));
  }
  if (P.head) out.head = mul(body, mul(rot('z', p.look || 0, P.head), rot('y', -(p.pitch || 0) * 0.6 - 0.06 * flap * Math.cos(TAU * u), P.head)));
  if (P.tail) out.tail = mul(body, mul(rot('y', -(p.pitch || 0) * 0.8 + 0.06 * Math.sin(TAU * u * 0.5), P.tail), rot('x', -(p.bank || 0) * 0.5, P.tail)));
  return out;
}

/** A swimmer's maps. p: { phase (cycles of its stroke), swim (0..1: in the water, stroking), walk (0..1: humping along on land), rest (0..1: lying, head down), breathe, look }. */
export function swimmerMaps(plan, p) {
  const P = plan.P, out = {}, u = ((p.phase || 0) % 1 + 1) % 1, swim = clamp01(p.swim || 0), walk = clamp01(p.walk || 0), rest = clamp01(p.rest || 0);
  const wave = Math.sin(TAU * u), B = P.body;
  const body = rot('y', swim * 0.06 * Math.sin(TAU * u + 1.4) + walk * 0.1 * Math.sin(TAU * u), B, [B[0], B[1], B[2] + walk * 0.06 * Math.max(0, Math.sin(TAU * u)) + 0.01 * Math.sin(p.breathe || 0)]);
  out.body = body;
  if (P.rear) out.rear = mul(body, rot('y', swim * 0.16 * wave - walk * 0.18 * Math.sin(TAU * u + 0.8), P.rear));
  if (P.tail) out.tail = mul(out.rear || body, rot('y', swim * 0.38 * Math.sin(TAU * u - 0.9) + rest * 0.05 * Math.sin(p.breathe || 0), P.tail));
  if (P.neck) out.neck = mul(body, rot('y', rest * 0.32 - swim * 0.12 + (1 - rest) * 0.08 * Math.sin((p.breathe || 0) * 0.3), P.neck));
  if (P.head) out.head = mul(out.neck || body, mul(rot('z', p.look || 0, P.head), rot('y', rest * 0.1 - swim * 0.05, P.head)));
  for (const [side, s] of [['l', -1], ['r', 1]]) {
    const up = P[`ff${side}_up`], low = P[`ff${side}_low`];
    if (!up) continue;
    const sweep = swim * 0.5 * Math.sin(TAU * u + 0.5) + walk * 0.5 * Math.sin(TAU * u + Math.PI), tuck = swim * 0.35;
    out[`ff${side}_up`] = mul(body, mul(rot('z', -s * tuck, up), rot('y', -sweep, up)));
    out[`ff${side}_low`] = mul(out[`ff${side}_up`], rot('x', s * (swim * 0.25 * Math.sin(TAU * u) - rest * 0.1), low));
  }
  return out;
}

/** The pose as the card's xf row (four floats a texel, three texels a part, in the model's part order); parts not posed go with their parent. */
export function wildPoseRow(model, p, into) {
  const plan = rigPlan(model), bones = model.bones, n = bones.length;
  const maps = plan.kind === 'flier' ? flierMaps(plan, p) : plan.kind === 'swimmer' ? swimmerMaps(plan, p) : leggedMaps(plan, p);
  const row = into && into.length === n * 12 ? into : new Float32Array(n * 12);
  for (let i = 0; i < n; i++) {
    const b = bones[i];
    let m = maps[b.name];
    if (!m) { m = b.parent ? maps[b.parent] || I() : I(); maps[b.name] = m; }
    row.set(m, i * 12);
  }
  return row;
}

/**
 * A pose function for a herds.js species of your own (a creature exported with tools/blender/export_fauna.py): the shape SPECIES_HERD's `pose` takes,
 * (bones, state, into) -> the xf row, posed by this rig as its kind ('grazer' or 'runner' on legs, 'flier', 'swimmer') and its muzzle (for grazing).
 */
export function poseFor(kind, landmarks = {}) {
  return (bones, state, into) => wildPoseRow({ bones, kind, landmarks }, state, into);
}
