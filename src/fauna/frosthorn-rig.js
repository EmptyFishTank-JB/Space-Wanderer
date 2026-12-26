// The Frosthorn's pose and motion (the model: src/fauna/data/frosthorn.js, rigid parts on a tree). A pose is a few numbers (where in its stride it is,
// how much it walks or runs, how far its head is down, its chewing, breathing); poseRow turns them into the card's xf row: for each part, in the
// model's part order, the three rows of the affine map that moves the part from where it stands at rest. The legs are solved in the fore-and-aft
// plane (two bones and a flat foot), so a planted foot stays planted while the body goes over it. Pure.

/** The gaits: stride (m a cycle), the share of a cycle each foot is on the ground, how high a foot lifts (m), each leg's place in the cycle. */
export const GAIT = {
  walk: { stride: 1.4, duty: 0.68, lift: 0.22, phase: { hl: 0, fl: 0.25, hr: 0.5, fr: 0.75 } },
  run: { stride: 2.6, duty: 0.4, lift: 0.48, phase: { hl: 0, hr: 0.12, fl: 0.5, fr: 0.62 } },
};
const LEGS = ['fl', 'fr', 'hl', 'hr'];
const TAU = Math.PI * 2;

/** An affine map in the x-z plane: turned by a (nose down positive: +x toward -z) about pivot p, the pivot moved to q. { c, s, tx, tz, ty } */
const turn = (a, p, q = p) => { const c = Math.cos(a), s = Math.sin(a); return { c, s, tx: q[0] - (c * p[0] + s * p[2]), ty: q[1] - p[1], tz: q[2] - (-s * p[0] + c * p[2]) }; };
const apply = (m, p) => [m.c * p[0] + m.s * p[2] + m.tx, p[1] + m.ty, -m.s * p[0] + m.c * p[2] + m.tz];
const angle = (dx, dz) => Math.atan2(-dz, dx); // (in the same sense as turn: a down-pointing bone is +90 degrees)

/** Where a foot is in its cycle u (0..1), from its rest place: { x (ahead, m), z (up, m), tilt (rad) }. */
export function footAt(g, at) {
  const u = ((at % 1) + 1) % 1;
  const half = (g.stride * g.duty) / 2;
  if (u < g.duty) return { x: half - (u / g.duty) * 2 * half, z: 0, tilt: 0 };
  const k = (u - g.duty) / (1 - g.duty), e = k * k * (3 - 2 * k);
  return { x: -half + e * 2 * half, z: Math.sin(Math.PI * k) * g.lift, tilt: Math.sin(Math.PI * k) * 0.5 };
}

/**
 * A pose's maps, by part name. p: { phase (cycles, any number), walk (0..1), run (0..1), graze (0..1: head to the ground), chew (rad), breathe (rad),
 * look (rad: the head turned up and down a little), slope ([rise a meter ahead, to +y]: the ground under it; none: level) }.
 */
export function poseMaps(bones, p) {
  const P = Object.fromEntries(bones.map((b) => [b.name, b.pivot])), out = {};
  const run = Math.min(1, Math.max(0, p.run || 0)), walk = Math.min(1, Math.max(0, p.walk || 0)), graze = Math.min(1, Math.max(0, p.graze || 0));
  const u = ((p.phase || 0) % 1 + 1) % 1, moving = Math.max(walk, run);
  const bob = moving * (run * 0.10 * Math.sin(TAU * u * 1) + (1 - run) * 0.035 * Math.sin(TAU * u * 2)) + 0.012 * Math.sin(p.breathe || 0);
  const gx = (p.slope && p.slope[0]) || 0, gy = (p.slope && p.slope[1]) || 0; // (the ground's rise a meter ahead and to +y: the body leans with it, the feet stand on it)
  const pitch = run * 0.07 * Math.sin(TAU * u + 1.2) + graze * 0.05 - Math.atan(gx) * 0.6;
  const body = turn(pitch, P.body, [P.body[0], P.body[1], P.body[2] + bob - moving * 0.11 - graze * 0.05]);
  out.body = body;
  // the neck, the head (nodding with the step, or down to the lichen and chewing), the tail
  const compose = (name, parent, a) => { const q = apply(parent.m, P[name]); const total = parent.a + a; return { m: turn(total, P[name], q), a: total }; };
  const B = { m: body, a: pitch };
  const nod = (1 - graze) * walk * 0.05 * Math.sin(TAU * u * 2 + 0.6);
  const neck = compose('neck', B, graze * 0.62 + nod - run * 0.12 + (1 - graze) * (p.look || 0));
  out.neck = neck.m;
  const head = compose('head', neck, graze * (-0.02 + 0.05 * Math.sin(p.chew || 0)) - run * 0.06 + (1 - graze) * (p.look || 0) * 0.5);
  out.head = head.m;
  out.tail = compose('tail', B, -0.10 * run + 0.07 * Math.sin((p.breathe || 0) * 0.7 + TAU * u * moving)).m;
  // the legs: the hip goes with the body, the foot where its gait puts it; the knee bends as it does at rest
  for (const leg of LEGS) {
    const up = leg + '_up', low = leg + '_low', foot = leg + '_foot', H0 = P[up], K0 = P[low], A0 = P[foot], H = apply(body, H0);
    const fw = footAt(GAIT.walk, u + GAIT.walk.phase[leg]), fr = footAt(GAIT.run, u + GAIT.run.phase[leg]);
    const w = moving * (1 - run), r = moving * run;
    const ax = A0[0] + fw.x * w + fr.x * r, A = [ax, H[1] + (A0[1] - H0[1]), A0[2] + fw.z * w + fr.z * r + gx * ax + gy * A0[1]];
    const L1 = Math.hypot(K0[0] - H0[0], K0[2] - H0[2]), L2 = Math.hypot(A0[0] - K0[0], A0[2] - K0[2]);
    let dx = A[0] - H[0], dz = A[2] - H[2], d = Math.hypot(dx, dz);
    const dmax = (L1 + L2) * 0.999, dmin = Math.abs(L1 - L2) + 0.05, dc = Math.min(dmax, Math.max(dmin, d));
    dx *= dc / d; dz *= dc / d; d = dc;
    // (which side of hip-to-ankle the knee is on at rest)
    const side = Math.sign((A0[0] - H0[0]) * (K0[2] - H0[2]) - (A0[2] - H0[2]) * (K0[0] - H0[0])) || 1;
    const along = (L1 * L1 - L2 * L2 + d * d) / (2 * d), out2 = Math.sqrt(Math.max(0, L1 * L1 - along * along)), ux = dx / d, uz = dz / d;
    const K = [H[0] + ux * along - uz * out2 * side, H[1] + (K0[1] - H0[1]), H[2] + uz * along + ux * out2 * side];
    const Ar = [H[0] + dx, A[1], H[2] + dz];
    out[up] = turn(angle(K[0] - H[0], K[2] - H[2]) - angle(K0[0] - H0[0], K0[2] - H0[2]), H0, H);
    out[low] = turn(angle(Ar[0] - K[0], Ar[2] - K[2]) - angle(A0[0] - K0[0], A0[2] - K0[2]), K0, K);
    out[foot] = turn(fw.tilt * w + fr.tilt * r - Math.atan(gx), A0, Ar);
  }
  return out;
}

/** The pose as the card's xf row (four floats a texel, three texels a part, the parts in the model's order). `into` is reused when given. */
export function poseRow(bones, p, into = new Float32Array(bones.length * 12)) {
  const maps = poseMaps(bones, p);
  bones.forEach((b, i) => {
    const m = maps[b.name];
    into.set([m.c, 0, m.s, m.tx, 0, 1, 0, m.ty, -m.s, 0, m.c, m.tz], i * 12);
  });
  return into;
}
