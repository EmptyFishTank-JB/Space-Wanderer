// The Trailglass Beetle's baked light (tools/blender/bake_beetle_light.py bakes it in Blender with Cycles, tools/beetle-bake.mjs packs it into ./data/trailglass-beetle-bake.js): for each
// corner of each face of each level, the ambient occlusion, the diffuse light of the lamps' "lights on" state (cab strips, floor LEDs, bays, steps, headlamps: direct and bounced, in color)
// and a neutral daylight sky's. The card multiplies the occlusion into the model's light, adds the lamp bounce (by the lamp switches that are on, less by day) and the sky's (by daylight),
// each times the paint's own color (gpu-models-glsl.js). Pure: no DOM.
//
// How it reaches the card without a new vertex format: a corner's five bytes (ao, sky, bounce r, g, b; sky and bounce stored as their square roots) are three floats in [2, 4) whose 22
// mantissa bits hold whole numbers exactly: the polygon's `bk` (3 numbers a corner), written by gpu-models.js writeVerts into a static mesh's vertex in the places a polygon with no texture
// has nothing (the instance number and the texel); the vertex shader reads them back. A posed polygon (a door off its rest) carries none: it is lit as before.
import { SWITCHES } from './beetle-switches.js';

/** The strengths the shader scales the three bakes by (tuned against the owner's Blender renders: warm amber cab light, soft bounce on the walls, dark corners that still read). */
export const BK = {
  ao: 0.9,        // how much of the occlusion multiplies the model's own light (1: all of it)
  bounce: 1.1,    // the lamps' bounce, times the paint's color, at full (0..1 is the bake's own scale: the 99th percentile of the cab's light is 1)
  sky: 0.34,      // the sky's light, times the paint's color, in full daylight
  night: 0.8,     // how much of the lamps' bounce daylight takes away
  cabBit: 1 << SWITCHES.indexOf('cabin_lights'), amberBit: 1 << SWITCHES.indexOf('amber_lights'),
};
const SCALE = 4194304; // 2^22
/** Whole number 0..4194303 as a float32 in [2, 4): exact. */
export const wordOf = (n) => 2 + n / SCALE;
export const wordNumber = (w) => Math.floor((w - 2) * SCALE + 0.5);
/** A corner's three floats [instance, texel u, texel v] from its five bytes: ao, sky (sqrt coded), r, g, b (sqrt coded). */
export function packCorner(ao, sky, r, g, b, out = [0, 0, 0], at = 0) {
  out[at] = wordOf(ao + 256 * sky); out[at + 1] = wordOf(r + 256 * g); out[at + 2] = wordOf(b);
  return out;
}
/** The five bytes back from a corner's three floats (the shader's own arithmetic, for the tests). */
export function unpackCorner(w0, w1, w2) {
  const a = wordNumber(w0), b = wordNumber(w1), c = wordNumber(w2);
  return { ao: a % 256, sky: Math.floor(a / 256), r: b % 256, g: Math.floor(b / 256), b: c };
}

const bytes = (b64) => {
  if (typeof Buffer !== 'undefined') { const b = Buffer.from(b64, 'base64'); return new Uint8Array(b.buffer, b.byteOffset, b.length); }
  const t = atob(b64), u = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i);
  return u;
};
/** Inflate raw deflate bytes (the browser's and node's DecompressionStream). */
export async function inflate(u8) {
  const s = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

/**
 * The bake module (./data/trailglass-beetle-bake.js: MANIFEST and BIN) unpacked: { levels: { name: { corners, words (Float32Array, 3 a corner), partBase (Uint32Array, the corner a part starts at) } }, manifest }.
 * model: the Beetle (trailglass.js decode); a level whose corner count or fingerprint is not the model's (the model was exported again and the bake not) is left out.
 */
export async function decodeBake(M, b64, model) {
  const raw = await inflate(bytes(b64)), levels = {};
  for (const [name, L] of Object.entries(M.levels)) {
    const ML = model.levels[name];
    if (!ML) continue;
    const base = new Uint32Array(ML.parts.length + 1);
    let c = 0;
    ML.parts.forEach((p, i) => { base[i] = c; let at = p.start; for (let f = 0, n = p.nf + p.ns; f < n; f++) { const k = ML.stream[at + 1]; c += k; at += 2 + k; } });
    base[ML.parts.length] = c;
    if (c !== L.corners || fingerprint(ML) !== L.fingerprint) continue;
    const N = L.corners, ao = raw.subarray(L.at, L.at + N), sky = raw.subarray(L.at + N, L.at + 2 * N), r = raw.subarray(L.at + 2 * N, L.at + 3 * N), g = raw.subarray(L.at + 3 * N, L.at + 4 * N), b = raw.subarray(L.at + 4 * N, L.at + 5 * N);
    const words = new Float32Array(3 * N), tmp = [0, 0, 0];
    for (let i = 0; i < N; i++) { packCorner(ao[i], sky[i], r[i], g[i], b[i], tmp); words[3 * i] = tmp[0]; words[3 * i + 1] = tmp[1]; words[3 * i + 2] = tmp[2]; }
    levels[name] = { corners: N, words, partBase: base };
  }
  return { manifest: M, levels };
}
/** A level's fingerprint: the counts and a sum of its stream's numbers (so a re-exported model is not given another's bake). */
export function fingerprint(L) {
  let h = 2166136261 >>> 0;
  const st = L.stream;
  for (let i = 0; i < st.length; i++) h = Math.imul(h ^ st[i], 16777619) >>> 0;
  const P = L.pos;
  for (let i = 0; i < P.length; i += 97) h = Math.imul(h ^ P[i], 16777619) >>> 0;
  return `${st.length}:${L.pos.length}:${h.toString(16)}`;
}
