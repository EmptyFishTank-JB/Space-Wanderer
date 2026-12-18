// A small seeded random (mulberry32) and the helpers the generator uses. Nothing here touches Math.random: the same
// seed gives the same numbers on every machine.

/** A 32-bit hash of any seed (a number, or a string such as "dusk-14"), FNV-1a. */
export function hashSeed(seed) {
  const s = String(seed);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** The random function for a seed: () => [0, 1). */
export function rng(seed) {
  let a = hashSeed(seed) || 1;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** A separate random for one concern ("melody", "bass", ...) of a seed, so changing one setting does not reshuffle everything else. */
export const rngFor = (seed, label) => rng(`${hashSeed(seed)}:${label}`);

export const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const pick = (r, a) => a[Math.min(a.length - 1, Math.floor(r() * a.length))];
/** A pick by weights ([[value, weight], ...]). */
export function pickWeighted(r, pairs) {
  const total = pairs.reduce((s, p) => s + p[1], 0);
  if (total <= 0) return pairs[0][0];
  let x = r() * total;
  for (const [v, w] of pairs) { x -= w; if (x <= 0) return v; }
  return pairs[pairs.length - 1][0];
}
