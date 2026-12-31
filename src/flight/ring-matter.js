// What a ring's, a belt's or a resource site's rocks are made of (docs/ring-rocks/README.md): five materials and each ring's mix of them, from what it is and how
// warm its world is. Water ice is stable in vacuum below about 150 K, so a cold giant's rings are almost all ice (Saturn's: 90-95% water ice by mass, a little
// silicate and tholin darkening them, the C ring and the Cassini Division dirtier than the B ring), a warm one's are rock and dust; the asteroid belts are the
// spectral classes of the real main belt (S: silicate, C: carbonaceous, M: metallic, by share), an icy belt (the Kuiper belt's, the Oort cloud's) dirty ice and
// dark organics. The colors are albedos in the picture's 0..255 (the real span, ice ~0.6 to a C-type's ~0.05, pressed into what the pixels can show: a
// carbonaceous rock is a third of ice's brightness, not a twelfth). Pure: no DOM.
import { hash, strHash } from '../render/gfx.js';

/**
 * The materials, by id (the card's shader reads the id): albedo color, how mirror-like (spec), how much ice glitters (sparkle), its frost (where cold traps
 * hold it), its opposition surge (B0: a porous regolith's or an icy surface's brightening when the sun is behind the eye), whether it is a metal (its highlight
 * takes its own color).
 */
export const MATERIALS = [
  { id: 0, key: 'ice', name: 'water ice', c: [208, 218, 232], spec: 0.5, sparkle: 1, frost: 1, B0: 0.45, metal: 0 },
  { id: 1, key: 'dirty', name: 'dirty ice', c: [172, 166, 158], spec: 0.3, sparkle: 0.5, frost: 0.6, B0: 0.45, metal: 0 },
  { id: 2, key: 'silicate', name: 'silicate rock', c: [142, 130, 116], spec: 0.08, sparkle: 0, frost: 0.15, B0: 0.4, metal: 0 },
  { id: 3, key: 'carbon', name: 'carbonaceous rock', c: [74, 70, 66], spec: 0.04, sparkle: 0, frost: 0.1, B0: 0.5, metal: 0 },
  { id: 4, key: 'metal', name: 'iron-nickel', c: [160, 154, 146], spec: 0.8, sparkle: 0.15, frost: 0, B0: 0.2, metal: 1 },
];
export const MAT = Object.fromEntries(MATERIALS.map((m) => [m.key, m.id]));

/** A world's temperature (K): its record's, else from its star's light and distance (an airless body's equilibrium temperature, 278 K at 1 AU from the Sun). */
export function tempOf(body, scene) {
  const b = (body && body.b) || {};
  if (Number.isFinite(b.tempK)) return b.tempK;
  const st = scene && scene.sys && scene.sys.star, c = body && body.c;
  if (!st || !c) return 150;
  const au = Math.hypot(c[0], c[1], c[2]) / 1.496e8;
  return 278 * Math.pow(st.lum || 1, 0.25) / Math.sqrt(Math.max(0.01, au));
}

/**
 * A ring's mix (the share of each material, summing to 1) from its world's temperature and the ring's tint (bluer and brighter: cleaner ice). ring: rings.js
 * ringOf's record, or a belt cluster's (its `cluster` and its belt's `ice`).
 */
export function ringMix(ring, scene) {
  if (ring.mix) return ring.mix;
  let mix;
  if (ring.cluster) mix = (ring.ice ?? (ring.tint && ring.tint[2] > ring.tint[0])) ? [0.18, 0.47, 0.1, 0.25, 0] : [0, 0.01, 0.5, 0.41, 0.08];
  else {
    const T = tempOf(ring.body, scene), t = ring.tint || [190, 185, 175];
    const blue = Math.max(0, Math.min(1, (t[2] - t[0] + 20) / 50)), bright = Math.max(0, Math.min(1, (t[0] + t[1] + t[2] - 420) / 240));
    const cold = Math.max(0, Math.min(1, (190 - T) / 70)); // (1 under 120 K, 0 over 190 K: ice does not last in a warm world's rings)
    const clean = Math.min(1, 0.55 + 0.3 * bright + 0.15 * blue); // (of the icy share, how much is clean ice; the rest is ice dirtied by silicate and organics)
    const ice = cold * clean, dirty = cold * (1 - clean) + (1 - cold) * 0.08, rock = Math.max(0, 1 - ice - dirty);
    mix = [ice, dirty, rock * 0.62, rock * 0.33, rock * 0.05];
  }
  const s = mix.reduce((a, b) => a + b, 0);
  return (ring.mix = mix.map((v) => Math.max(0, v) / s));
}
/** The ice in a mix (clean ice, and half of the dirty): how much the ring sparkles. */
export const iceOf = (mix) => mix[0] + 0.5 * mix[1];

/** A material picked from a mix by u (0..1). */
export function pickMaterial(mix, u) {
  let a = 0;
  for (let k = 0; k < mix.length; k++) { a += mix[k]; if (u < a) return k; }
  return mix.length - 1;
}

/**
 * A rock's look: { mat (id), c: [r, g, b] (0..1 albedo, the material's color varied a little and tinted by the ring where it is), frost (0..1) }. tint: the ring's
 * color there (its band's), mix its materials, h a hash seed for the rock, cold (0..1: how far under the ice line the world is: frost on even the rock).
 */
export function rockLook(mix, tint, h, cold = 0) {
  const mat = pickMaterial(mix, hash(h, 101)), M = MATERIALS[mat];
  const v = 0.86 + 0.28 * hash(h, 102), w = (hash(h, 103) - 0.5) * 0.1;
  // the ring's own color mixed in (a ring's tint is what its rocks and dust look like together): more on ice (its color is the dust and tholins in it)
  const tk = mat === 4 ? 0.1 : mat <= 1 ? 0.45 : 0.3, tn = tint || [200, 200, 200], tb = (tn[0] + tn[1] + tn[2]) / 3 || 1;
  const c = M.c.map((x, i) => {
    const ti = (tn[i] / tb) * x;
    return Math.max(0, Math.min(1, ((x + (ti - x) * tk) * v * (1 + (i === 0 ? w : i === 2 ? -w : 0))) / 255));
  });
  const frost = Math.max(0, Math.min(1, M.frost * (0.35 + 0.65 * hash(h, 104)) * (mat <= 1 ? 1 : cold)));
  return { mat, c, frost };
}

/** rockLook written into out at o (mat, r, g, b, frost), nothing made on the way: the field's columns (ring-field.js) make thousands. */
export function rockLookInto(out, o, mix, tint, h, cold = 0) {
  const mat = pickMaterial(mix, hash(h, 101)), M = MATERIALS[mat];
  const v = (0.86 + 0.28 * hash(h, 102)) / 255, w = (hash(h, 103) - 0.5) * 0.1;
  const tk = mat === 4 ? 0.1 : mat <= 1 ? 0.45 : 0.3, tb = (tint[0] + tint[1] + tint[2]) / 3 || 1;
  for (let i = 0; i < 3; i++) {
    const x = M.c[i], ti = (tint[i] / tb) * x, c = (x + (ti - x) * tk) * v * (1 + (i === 0 ? w : i === 2 ? -w : 0));
    out[o + 1 + i] = c < 0 ? 0 : c > 1 ? 1 : c;
  }
  out[o] = mat;
  const fr = M.frost * (0.35 + 0.65 * hash(h, 104)) * (mat <= 1 ? 1 : cold);
  out[o + 4] = fr < 0 ? 0 : fr > 1 ? 1 : fr;
}
/** The seed of a ring's pool of shapes: one pool everywhere (the variety is in the instances), kept as a hook. */
export const poolSeedOf = () => 0;
/** A stable hash for a ring (its world's id, or the cluster's). */
export const ringHash = (ring) => strHash(`ringrocks:${ring.id || (ring.body && ring.body.id)}`);
