// A body as parts, in meters, in its own frame (x fore, y to its left, z up
// from the ground under it): ellipsoids, boxes and tapered cylinders, each with
// its own axes and on a bone that swings as it walks. The same model draws the
// flat sprites (sprite.js: front, sides, back) and is what a low-poly 3D model
// would be built from later (an ellipsoid a low sphere, a cylinder an n-gon
// prism). Clothing and gear go on by the body's anchors, so one coat fits every
// species that wears coats. Pure: no DOM.

export const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
};
const AX = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

/**
 * The parts. Each: { k: 'ell' | 'box' | 'cyl', c (center), r (half sizes; a cylinder's at its foot), ax (its three
 * axes), mat (a material of the individual's: skin, skin2, eye, glow, cloth, cloth2, metal, leather, horn, dark,
 * glass), bone, pat (a pattern on it), band ({ n, w }: only the band |p.n| < w of an ellipsoid shows, p in unit
 * sphere terms: a strap, a belt), taper (a cylinder's top radius over its foot's) }.
 */
export const ell = (c, r, mat, o = {}) => ({ k: 'ell', c, r, ax: o.ax || AX, mat, bone: o.bone || 'root', pat: o.pat || null, band: o.band || null });
export const box = (c, r, mat, o = {}) => ({ k: 'box', c, r, ax: o.ax || AX, mat, bone: o.bone || 'root', pat: o.pat || null });
export const cyl = (c, r, taper, mat, o = {}) => ({ k: 'cyl', c, r, taper, ax: o.ax || AX, mat, bone: o.bone || 'root', pat: o.pat || null });

/** Axes with z along d (and x as near the body's forward as it can be). */
export function axesAlong(d) {
  const z = v3.norm(d);
  let x = v3.sub([1, 0, 0], v3.mul(z, z[0]));
  if (v3.len(x) < 1e-3) x = v3.sub([0, 0, 1], v3.mul(z, z[2]));
  x = v3.norm(x);
  return [x, v3.cross(z, x), z];
}
/** A limb, or anything long: an ellipsoid from a to b (a little past each end, so joints meet), r thick (or [rx, ry]). */
export function limb(a, b, r, mat, o = {}) {
  const d = v3.sub(b, a), L = v3.len(d), [rx, ry] = Array.isArray(r) ? r : [r, r];
  return ell(v3.mul(v3.add(a, b), 0.5), [rx, ry, L / 2 + Math.min(rx, ry) * (o.over ?? 0.5)], mat, { ...o, ax: axesAlong(d) });
}
/** A rod: a cylinder from a to b, r thick. */
export function rod(a, b, r, mat, o = {}) {
  const d = v3.sub(b, a), L = v3.len(d), ax = axesAlong(d);
  return cyl(v3.mul(v3.add(a, b), 0.5), [r, r, L / 2], o.taper ?? 1, mat, { ...o, ax });
}

/**
 * Bones: { id, p (its pivot), axis ('pitch': fore and aft, 'roll': side to side, 'yaw': about the vertical), amp
 * (rad, at the stride's height), ph (its phase, rad) }; and the body's bob (m) over a stride.
 * A pose: 0 standing, 1..4 the four steps of a stride.
 */
export function boneAngle(b, frame) {
  if (!frame) return b.rest || 0;
  return (b.rest || 0) + b.amp * Math.sin(((frame - 1) * Math.PI) / 2 + (b.ph || 0));
}
function rotate(v, axis, a) {
  const c = Math.cos(a), s = Math.sin(a), [x, y, z] = v;
  if (axis === 'pitch') return [x * c - z * s, y, x * s + z * c]; // + swings what hangs below forward
  if (axis === 'roll') return [x, y * c - z * s, y * s + z * c];
  return [x * c - y * s, x * s + y * c, z];
}
/**
 * The parts in a pose: each moved and turned by its bone (and the bone's parent), the whole body bobbing; and, for a
 * stoop (rad), everything above the waist bent forward about it (a tall one under a low ceiling).
 */
export function posed(model, frame, stoop = 0) {
  const bones = Object.fromEntries((model.bones || []).map((b) => [b.id, b]));
  const bob = frame ? (model.bob || 0) * Math.cos(((frame - 1) * Math.PI) / 2) ** 2 : 0;
  const waist = (model.anchors && model.anchors.waist) || 0, legs = /^(leg|shin)/;
  return model.parts.map((p) => {
    let c = p.c, ax = p.ax;
    for (let b = bones[p.bone]; b; b = bones[b.parent]) {
      const a = boneAngle(b, frame);
      if (!a) continue;
      c = v3.add(rotate(v3.sub(c, b.p), b.axis, a), b.p);
      ax = ax.map((e) => rotate(e, b.axis, a));
    }
    if (stoop && !legs.test(p.bone) && p.c[2] > waist) { const piv = [0, 0, waist]; c = v3.add(rotate(v3.sub(c, piv), 'pitch', -stoop), piv); ax = ax.map((e) => rotate(e, 'pitch', -stoop)); }
    return { ...p, c: bob ? [c[0], c[1], c[2] + bob] : c, ax };
  });
}

// ───────── clothing and gear, on any body by its anchors ─────────
// anchors: { torso: { c, r }, waist (z), waistR ([rx, ry]), shoulder (z), shoulderY (m out to each side), knee (z),
// hem (z: as low as a robe goes), back ([x, y, z]: the middle of the back's surface), face ([x, y, z]: the front of
// the face), headTop (z), hands: { L: { p, bone }, R: { p, bone } }, arms: [{ a, b, r, bone }] (the upper arms; and
// forearms, if a robe's sleeves are to reach down them; legs, the thighs and shins, for what covers the legs),
// thigh: { p, bone } (the right thigh's front), jewel: [[x, y, z], ...] (where jewelry hangs) }

/** Clothing of a kind: the parts. */
export function dress(kind, A) {
  const T = A.torso, out = [], tr = T.r, cx = T.c[0];
  const sash = () => out.push(ell(T.c, [tr[0] * 1.07, tr[1] * 1.07, tr[2] * 1.07], 'cloth2', { band: { n: v3.norm([0, 0.75, 0.66]), w: 0.13 } }));
  const skirt = (bottom, flare, mat = 'cloth', pat = null) => {
    const hz = (A.waist - bottom) / 2, rx = A.waistR[0] * 1.1, ry = A.waistR[1] * 1.1;
    out.push(cyl([cx, 0, bottom + hz], [rx * flare, ry * flare, hz], 1 / flare, mat, { pat }));
  };
  switch (kind) {
    case 'robe': {
      // shoulders to the ankles, flaring; wide sleeves over the arms, a sash across it, a collar
      const top = A.shoulder, hz = (top - A.hem) / 2, flare = 1.5;
      out.push(cyl([cx, 0, A.hem + hz], [tr[0] * 1.06 * flare, tr[1] * 1.04 * flare, hz], 1 / flare, 'cloth'));
      out.push(ell([cx, 0, top], [tr[0] * 1.05, tr[1] * 0.95, 0.05], 'cloth2'));
      for (const a of [...A.arms, ...(A.forearms || [])]) out.push(limb(a.a, a.b, a.r * 1.6, 'cloth', { bone: a.bone }));
      sash();
      break;
    }
    case 'coat': {
      out.push(ell(T.c, [tr[0] * 1.08, tr[1] * 1.08, tr[2] * 1.04], 'cloth'));
      skirt(A.knee, 1.35);
      for (const a of A.arms) out.push(limb(a.a, a.b, a.r * 1.35, 'cloth', { bone: a.bone }));
      out.push(ell(T.c, [tr[0] * 1.1, tr[1] * 1.1, tr[2] * 1.06], 'cloth2', { band: { n: [0, 0, 1], w: 0.08 } })); // its belt
      break;
    }
    case 'wrap': skirt(A.knee, 1.25); sash(); break;
    case 'kilt': skirt(A.knee + (A.waist - A.knee) * 0.15, 1.3, 'cloth', 'kilt'); out.push(ell([cx, 0, A.waist], [A.waistR[0] * 1.15, A.waistR[1] * 1.15, 0.07], 'leather', { band: { n: [0, 0, 1], w: 0.45 } })); break;
    case 'harness': {
      for (const s of [1, -1]) out.push(ell(T.c, [tr[0] * 1.06, tr[1] * 1.06, tr[2] * 1.06], 'leather', { band: { n: v3.norm([0, s * 0.72, 0.7]), w: 0.09 } }));
      out.push(ell([cx, 0, A.waist], [A.waistR[0] * 1.1, A.waistR[1] * 1.1, 0.08], 'leather', { band: { n: [0, 0, 1], w: 0.4 } }));
      out.push(box([T.c[0] + tr[0] * 0.98, 0, T.c[2] + tr[2] * 0.15], [0.02, 0.05, 0.05], 'metal')); // the buckle where they cross
      break;
    }
    case 'apron': out.push(ell([cx + tr[0] * 0.78, 0, (A.waist + A.knee) / 2 + 0.06], [0.05, tr[1] * 0.68, (A.shoulder - A.knee) * 0.42], 'cloth')); out.push(ell(T.c, [tr[0] * 1.05, tr[1] * 1.05, tr[2] * 1.05], 'cloth2', { band: { n: [0, 0, 1], w: 0.07 } })); break;
    case 'mantle': {
      out.push(ell([cx - 0.02, 0, A.shoulder], [tr[0] * 1.3, Math.max(tr[1] * 1.25, A.shoulderY * 1.2), 0.09], 'cloth'));
      out.push(ell([A.back[0] - 0.02, 0, (A.shoulder + A.waist) / 2], [0.05, tr[1] * 1.15, (A.shoulder - A.waist) * 0.62], 'cloth'));
      out.push(ell([cx + tr[0] * 0.9, 0, A.shoulder - 0.04], [0.03, 0.05, 0.05], 'metal')); // its clasp
      break;
    }
    case 'plates': {
      out.push(box([cx + tr[0] * 0.92, 0, T.c[2] + tr[2] * 0.2], [0.035, tr[1] * 0.72, tr[2] * 0.5], 'metal'));
      for (const a of A.arms) out.push(ell(a.a, [a.r * 2, a.r * 2, a.r * 1.4], 'metal', { bone: a.bone }));
      break;
    }
    case 'veil': out.push(cyl([cx, 0, (A.headTop + A.waist) / 2 + 0.06], [tr[0] * 1.12, tr[1] * 1.12, (A.headTop - A.waist) / 2], 0.32, 'cloth')); break;
    // ── what people wear (bodies with legs and forearms among their anchors) ──
    case 'jumpsuit': case 'flightsuit': {
      // one piece: the body, the sleeves to the wrist, the legs to the ankle; a belt; a flight suit's harness and patch
      out.push(ell(T.c, [tr[0] * 1.05, tr[1] * 1.04, tr[2] * 1.04], 'cloth'));
      for (const a of [...A.arms, ...(A.forearms || []), ...(A.legs || [])]) out.push(limb(a.a, a.b, a.r * 1.16, 'cloth', { bone: a.bone }));
      out.push(ell([cx, 0, A.waist], [A.waistR[0] * 1.14, A.waistR[1] * 1.12, 0.03], 'cloth2', { band: { n: [0, 0, 1], w: 0.6 } }));
      if (kind === 'flightsuit') {
        for (const sd of [1, -1]) out.push(ell(T.c, [tr[0] * 1.09, tr[1] * 1.09, tr[2] * 1.08], 'leather', { band: { n: v3.norm([0, sd * 0.72, 0.7]), w: 0.07 } }));
        out.push(box([T.c[0], A.shoulderY * 0.95, A.shoulder - 0.07], [0.03, 0.012, 0.03], 'cloth2')); // a patch on the left shoulder
      }
      break;
    }
    case 'jacket': {
      out.push(ell([cx, 0, T.c[2] + tr[2] * 0.15], [tr[0] * 1.09, tr[1] * 1.08, tr[2] * 0.92], 'cloth'));
      for (const a of [...A.arms, ...(A.forearms || [])]) out.push(limb(a.a, a.b, a.r * 1.22, 'cloth', { bone: a.bone }));
      out.push(ell([cx + 0.01, 0, A.shoulder + 0.01], [tr[0] * 0.8, tr[1] * 0.55, 0.035], 'cloth2')); // the collar
      out.push(box([cx + tr[0] * 1.07, 0, T.c[2]], [0.006, 0.008, tr[2] * 0.8], 'cloth2')); // the zip down its front
      break;
    }
    case 'vest': {
      out.push(ell([cx, 0, T.c[2] + tr[2] * 0.1], [tr[0] * 1.08, tr[1] * 1.06, tr[2] * 0.95], 'cloth', { band: { n: [0, 0, 1], w: 0.75 } }));
      for (const sd of [1, -1]) out.push(box([cx + tr[0] * 1.02, sd * tr[1] * 0.45, T.c[2] - tr[2] * 0.25], [0.02, 0.03, 0.03], 'cloth2')); // pockets
      break;
    }
    case 'armor': {
      // a security officer's: a chest plate, pads on the shoulders, a helmet with a visor
      out.push(ell(T.c, [tr[0] * 1.12, tr[1] * 1.08, tr[2] * 1.0], 'cloth'));
      out.push(box([cx + tr[0] * 0.98, 0, T.c[2] + tr[2] * 0.25], [0.035, tr[1] * 0.7, tr[2] * 0.45], 'metal'));
      for (const a of A.arms) out.push(ell(a.a, [a.r * 2.1, a.r * 2.1, a.r * 1.5], 'metal', { bone: a.bone }));
      for (const a of A.legs || []) out.push(limb(a.a, a.b, a.r * 1.18, 'cloth', { bone: a.bone }));
      if (A.headC) {
        out.push(ell([A.headC[0] - 0.005, 0, A.headC[2] + 0.015], [A.headR[0] * 1.18, A.headR[1] * 1.2, A.headR[2] * 1.12], 'metal', { band: { n: [0.55, 0, 0.84], w: 0.62 } }));
        out.push(ell([A.face[0] - 0.01, 0, A.face[2] + 0.02], [0.03, A.headR[1] * 0.9, 0.035], 'glass'));
      }
      break;
    }
    case 'dress': {
      out.push(ell(T.c, [tr[0] * 1.05, tr[1] * 1.04, tr[2] * 1.03], 'cloth'));
      skirt(A.knee - 0.08, 1.45);
      break;
    }
    case 'warharness': case 'tabard': {
      // the Kra'thul clans': a red tabard front and back from a heavy belt to the shins; with the harness, a black leather
      // cuirass over the chest, a V of straps at its collar, spiked bone pauldrons and bracers
      const low = Math.max(A.hem, A.knee - (A.waist - A.knee) * 0.3), hz = (A.waist - low) / 2;
      for (const sd of [1, -1]) out.push(ell([cx + sd * A.waistR[0] * 1.0, 0, low + hz], [0.022, A.waistR[1] * 0.5, hz], 'cloth2'));
      out.push(ell([cx, 0, A.waist], [A.waistR[0] * 1.16, A.waistR[1] * 1.14, 0.05], 'leather', { band: { n: [0, 0, 1], w: 0.55 } }));
      out.push(ell([cx + A.waistR[0] * 1.12, 0, A.waist], [0.02, 0.045, 0.035], 'metal')); // the buckle
      if (kind === 'tabard') { sash(); break; }
      out.push(ell([cx, 0, T.c[2] + tr[2] * 0.05], [tr[0] * 1.08, tr[1] * 1.04, tr[2] * 1.02], 'cloth'));
      for (const sd of [1, -1]) out.push(ell(T.c, [tr[0] * 1.11, tr[1] * 1.08, tr[2] * 1.06], 'leather', { band: { n: v3.norm([0, sd * 0.6, 0.8]), w: 0.08 } }));
      for (const a of A.arms) {
        // a pauldron: a dark plate over the shoulder, its rim in bone, two thick spikes up and out
        const up = [a.a[0], a.a[1] * 1.04, a.a[2] + a.r * 0.45], out1 = Math.sign(a.a[1]);
        out.push(ell([up[0], up[1], up[2] - a.r * 0.25], [a.r * 1.75, a.r * 1.65, a.r * 0.9], 'horn', { bone: a.bone }));
        out.push(ell(up, [a.r * 1.6, a.r * 1.5, a.r * 0.95], 'cloth', { bone: a.bone }));
        for (const k of [-1, 1]) out.push(limb([up[0] + k * a.r * 0.55, up[1] + out1 * a.r * 0.5, up[2] + a.r * 0.5], [up[0] + k * a.r * 0.8, up[1] + out1 * a.r * 1.9, up[2] + a.r * 2.1], 0.024, 'horn', { bone: a.bone })); // its spikes
      }
      for (const a of A.forearms || []) out.push(limb(v3.add(a.a, v3.mul(v3.sub(a.b, a.a), 0.35)), a.b, a.r * 1.25, 'dark', { bone: a.bone })); // the bracers
      break;
    }
    case 'ribbons': {
      for (let i = 0; i < 4; i++) {
        const a = ((i + 0.5) / 4) * Math.PI * 2, at = [cx + Math.cos(a) * tr[0] * 0.95, Math.sin(a) * tr[1] * 0.95, A.waist];
        out.push(limb(at, [at[0] * 1.1, at[1] * 1.1, A.waist - (A.waist - A.knee) * (0.7 + (i % 2) * 0.3)], [0.012, 0.035], i % 2 ? 'cloth2' : 'cloth', { bone: i % 2 ? 'tendA' : 'tendB' }));
      }
      break;
    }
    default: break;
  }
  return out;
}

/** A piece of gear: the parts. side: 1 its left, -1 its right (the hand it's in, the shoulder it's on). */
export function equip(kind, A, side = -1) {
  const T = A.torso, out = [], tr = T.r, H = A.hands[side > 0 ? 'L' : 'R'], O = A.hands[side > 0 ? 'R' : 'L'];
  switch (kind) {
    case 'pack': out.push(box([A.back[0] - 0.08, 0, A.back[2]], [0.09, tr[1] * 0.62, Math.min(0.2, tr[2] * 0.55)], 'leather')); out.push(box([A.back[0] - 0.17, 0, A.back[2] + 0.05], [0.015, tr[1] * 0.5, 0.06], 'metal')); break;
    case 'tanks': for (const s of [1, -1]) { out.push(cyl([A.back[0] - 0.07, s * 0.075, A.back[2] - 0.12], [0.06, 0.06, 0.15], 1, 'metal')); out.push(cyl([A.back[0] - 0.07, s * 0.075, A.back[2] + 0.06], [0.03, 0.03, 0.03], 1, 'dark')); } break;
    case 'belt': out.push(ell([T.c[0], 0, A.waist], [A.waistR[0] * 1.12, A.waistR[1] * 1.12, 0.08], 'leather', { band: { n: [0, 0, 1], w: 0.35 } })); for (const s of [1, -1]) out.push(box([T.c[0] + A.waistR[0] * 0.55, s * A.waistR[1] * 0.85, A.waist - 0.04], [0.04, 0.035, 0.05], 'leather')); break;
    case 'lamp': { const p = [T.c[0] + 0.02, side * A.shoulderY * 0.85, A.shoulder + 0.07]; out.push(box(p, [0.05, 0.035, 0.035], 'metal')); out.push(ell([p[0] + 0.05, p[1], p[2]], [0.012, 0.026, 0.026], 'glow')); break; }
    case 'goggles': { const [x, , z] = A.face; for (const s of [1, -1]) out.push(ell([x - 0.005, s * 0.045, z + 0.03], [0.022, 0.03, 0.026], 'glass')); out.push(ell(A.headC, v3.mul(A.headR, 1.06), 'leather', { band: { n: [0, 0, 1], w: 0.1 } })); break; }
    case 'mask': { const [x, , z] = A.face; out.push(box([x + 0.01, 0, z - 0.03], [0.03, 0.06, 0.045], 'metal')); out.push(box([x + 0.04, 0, z - 0.03], [0.006, 0.04, 0.01], 'glow')); break; }
    case 'staff': { const p = H.p; out.push(rod([p[0] + 0.03, p[1], 0.02], [p[0] + 0.03, p[1], A.headTop * 1.02], 0.02, 'leather', { bone: H.bone })); out.push(ell([p[0] + 0.03, p[1], A.headTop * 1.02 + 0.04], [0.035, 0.035, 0.045], 'glow', { bone: H.bone })); break; }
    case 'pad': { const p = H.p; out.push(box([p[0] + 0.07, p[1], p[2] + 0.06], [0.012, 0.06, 0.08], 'dark', { bone: H.bone })); out.push(box([p[0] + 0.083, p[1], p[2] + 0.06], [0.002, 0.05, 0.068], 'glow', { bone: H.bone })); break; }
    case 'satchel': { out.push(box([T.c[0] + 0.02, side * (A.waistR[1] + 0.07), A.waist - 0.08], [0.09, 0.045, 0.085], 'leather')); out.push(ell(T.c, v3.mul(tr, 1.08), 'leather', { band: { n: v3.norm([0, -side * 0.72, 0.7]), w: 0.05 } })); break; }
    case 'tool': { const p = H.p; out.push(rod([p[0] + 0.04, p[1], p[2] + 0.1], [p[0] + 0.04, p[1], p[2] - 0.38], 0.018, 'leather', { bone: H.bone })); out.push(box([p[0] + 0.04, p[1], p[2] - 0.4], [0.08, 0.04, 0.045], 'metal', { bone: H.bone })); break; }
    case 'carbine': {
      // a guard's carbine, held across the body, muzzle forward
      const x = T.c[0] + tr[0] * 0.9, z = (A.waist + A.shoulder) / 2, y = -side * 0.03;
      out.push(box([x + 0.16, y, z], [0.26, 0.035, 0.045], 'dark'));
      out.push(box([x + 0.47, y, z + 0.012], [0.08, 0.016, 0.016], 'metal'));
      out.push(box([x + 0.05, y, z - 0.08], [0.03, 0.022, 0.06], 'dark'));
      out.push(box([x + 0.3, y, z + 0.05], [0.025, 0.012, 0.01], 'glow'));
      break;
    }
    case 'blade': {
      // a long curved blade in its scabbard, slung across the back, the hilt over the shoulder
      const b0 = [A.back[0] - 0.05, -side * 0.15, A.back[2] + 0.22], b1 = [A.back[0] - 0.05, side * 0.16, A.back[2] - 0.32];
      out.push(limb(b0, b1, [0.018, 0.028], 'leather'), limb(b0, [b0[0] + 0.02, b0[1] - side * 0.05, b0[2] + 0.14], 0.016, 'metal'));
      out.push(ell(b0, [0.03, 0.04, 0.012], 'metal'));
      break;
    }
    case 'holster': { const t = A.thigh; out.push(box([t.p[0] + 0.02, t.p[1], t.p[2]], [0.035, 0.05, 0.1], 'leather', { bone: t.bone })); out.push(box([t.p[0] + 0.055, t.p[1], t.p[2] + 0.07], [0.01, 0.025, 0.03], 'metal', { bone: t.bone })); break; }
    case 'drone': { const p = [T.c[0] - 0.1, side * (A.shoulderY + 0.28), A.shoulder + 0.3]; out.push(ell(p, [0.07, 0.07, 0.05], 'metal', { bone: 'drone' })); out.push(ell([p[0] + 0.065, p[1], p[2]], [0.012, 0.025, 0.02], 'glow', { bone: 'drone' })); for (const s of [1, -1]) out.push(box([p[0], p[1] + s * 0.09, p[2]], [0.05, 0.02, 0.006], 'dark', { bone: 'drone' })); break; }
    case 'lantern': { const p = O.p; out.push(rod(p, [p[0] + 0.02, p[1], p[2] - 0.14], 0.006, 'dark', { bone: O.bone })); out.push(box([p[0] + 0.02, p[1], p[2] - 0.2], [0.04, 0.04, 0.055], 'glow', { bone: O.bone })); out.push(box([p[0] + 0.02, p[1], p[2] - 0.14], [0.045, 0.045, 0.008], 'metal', { bone: O.bone })); break; }
    case 'canisters': for (let i = 0; i < 3; i++) { const a = Math.PI * (0.7 + i * 0.3) * side; out.push(cyl([T.c[0] + Math.cos(a) * A.waistR[0], Math.sin(a) * A.waistR[1], A.waist - 0.1], [0.035, 0.035, 0.07], 1, i === 1 ? 'glow' : 'metal')); } break;
    case 'jewelry': for (const p of A.jewel || []) out.push(ell(p, [0.022, 0.022, 0.03], 'glow')); break;
    case 'headset': { if (!A.headC) break; const y = side * A.headR[1] * 1.02; out.push(ell([A.headC[0], y, A.headC[2]], [0.022, 0.012, 0.025], 'dark')); out.push(limb([A.headC[0], y, A.headC[2] - 0.01], [A.face[0] - 0.01, side * 0.025, A.face[2] - 0.03], 0.005, 'dark')); out.push(ell([A.face[0] - 0.005, side * 0.02, A.face[2] - 0.03], [0.008, 0.008, 0.008], 'glow')); break; }
    case 'cup': { const p = O.p; out.push(cyl([p[0] + 0.04, p[1], p[2] + 0.02], [0.025, 0.025, 0.04], 1.1, 'cloth2', { bone: O.bone })); break; }
    default: break;
  }
  return out;
}
