// Version 3's 128-bit world seed (docs/terrain/contract.md): pcg4d (Jarzynski and Olano 2020) run as a sponge over "galaxy seed:system id:body id", so no two worlds of the galaxy share their ground
// (a body's local id, p1, repeats from system to system). The card is sent the four words and works out each noise layer's key from them exactly as layerKey() does. Pure.

/** One pcg4d step on four uint32s (in place; returns v). */
export function pcg4d(v) {
  let x = (Math.imul(v[0], 1664525) + 1013904223) >>> 0, y = (Math.imul(v[1], 1664525) + 1013904223) >>> 0, z = (Math.imul(v[2], 1664525) + 1013904223) >>> 0, w = (Math.imul(v[3], 1664525) + 1013904223) >>> 0;
  x = (x + Math.imul(y, w)) >>> 0; y = (y + Math.imul(z, x)) >>> 0; z = (z + Math.imul(x, y)) >>> 0; w = (w + Math.imul(y, z)) >>> 0;
  x = (x ^ (x >>> 16)) >>> 0; y = (y ^ (y >>> 16)) >>> 0; z = (z ^ (z >>> 16)) >>> 0; w = (w ^ (w >>> 16)) >>> 0;
  x = (x + Math.imul(y, w)) >>> 0; y = (y + Math.imul(z, x)) >>> 0; z = (z + Math.imul(x, y)) >>> 0; w = (w + Math.imul(y, z)) >>> 0;
  v[0] = x; v[1] = y; v[2] = z; v[3] = w;
  return v;
}
/** A string's four words. */
export function seed128(text) {
  const s = [0x9e3779b9, 0x85ebca6b, 0xc2b2ae35, 0x27d4eb2f];
  for (let i = 0; i < text.length; i++) { s[0] = (s[0] ^ text.charCodeAt(i)) >>> 0; pcg4d(s); }
  s[1] = (s[1] ^ text.length) >>> 0;
  return pcg4d(pcg4d(s));
}
/** The key of one octave (2^e m) of one noise layer (landforms.js TAG) on the world with seed s. */
export const layerKey = (s, tag, e) => pcg4d([s[0], s[1], tag, e])[0] | 0;
