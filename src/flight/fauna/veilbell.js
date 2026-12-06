// A great pale bell, 56 m across, pulsing slowly: sixteen ribs glittering, a ruffled skirt of oral arms hanging under
// it and long filaments trailing some 160 m below. Made first as the Aero-glint's adult before its sheet was found
// (the Aero-glint is glint.js now); kept for another fauna. Pure: no DOM.
import { v3, FLAP_FRAMES, faceOut, meshCache } from './shape.js';

const GA_BELL = [196, 214, 232], GA_DEEP = [120, 140, 170], GA_RIB = [235, 245, 255];
/** The bell at a frame of its pulse (z up through its crown). */
export function veilbellMesh(frame = 0) {
  frame = ((frame % FLAP_FRAMES) + FLAP_FRAMES) % FLAP_FRAMES;
  const key = `veilbell:${frame}`;
  if (meshCache.has(key)) return meshCache.get(key);
  const out = [], ph = (frame / FLAP_FRAMES) * Math.PI * 2, pull = 0.5 + 0.5 * Math.sin(ph), K = 16;
  const prof = [[0, 16], [9, 15.2], [17, 12.5], [23.5, 8], [27.5 - 2 * pull, 3], [29 - 3 * pull, -1.5]];
  const ring = (r, z) => Array.from({ length: K }, (_, i) => { const a = (i / K) * Math.PI * 2; return [Math.cos(a) * r, Math.sin(a) * r, z]; });
  const R = prof.map(([r, z]) => ring(r, z)), C = [0, 0, 6];
  for (let i = 0; i + 1 < R.length; i++) for (let k = 0; k < K; k++) {
    const a = R[i][k], b = R[i][(k + 1) % K], c = R[i + 1][(k + 1) % K], d = R[i + 1][k];
    faceOut(out, i === 0 ? [a, c, d] : [a, b, c, d], C, (k % 2 ? GA_BELL : GA_BELL.map((x) => x * 0.92)).map((x) => x * (1 - 0.05 * i)));
  }
  // under the bell: its darker underside, seen from below
  const inner = ring(22 - 4 * pull, 0), top = ring(12, 9);
  for (let k = 0; k < K; k++) { const a = inner[k], b = inner[(k + 1) % K], c = top[(k + 1) % K], d = top[k]; const n = v3.norm(v3.cross(v3.sub(b, a), v3.sub(d, a))); out.push({ pts: [a, b, c, d], n: n[2] < 0 ? n : v3.mul(n, -1), c: GA_DEEP, kind: 'ext' }); }
  // its ribs, glittering: a line of small facets from crown to rim along each
  let gi = 0;
  for (let k = 0; k < K; k++) for (let i = 1; i < prof.length; i++) {
    const a = (k / K) * Math.PI * 2, [r, z] = prof[i], x = Math.cos(a) * (r + 0.3), y = Math.sin(a) * (r + 0.3), d = 0.7;
    out.push({ pts: [[x, y, z + d], [x + d * Math.cos(a + 1.57), y + d * Math.sin(a + 1.57), z], [x, y, z - d], [x - d * Math.cos(a + 1.57), y - d * Math.sin(a + 1.57), z]], n: null, c: GA_RIB, kind: 'lamp', tag: 'sparkle', i: gi++ * 1.37 });
  }
  // the oral arms: a ruffled skirt hanging from its middle, eight broad frilled curtains
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + 0.2, sw = Math.sin(ph + k) * 2, x = Math.cos(a), y = Math.sin(a);
    out.push({ pts: [[x * 3, y * 3, 0], [x * 6, y * 6, 0], [x * 9 + sw, y * 9, -22], [x * 4 + sw, y * 4, -26]], n: null, c: [170, 160, 210], kind: 'ext' });
  }
  // the filaments: long and thin from the rim, swaying in the slow air
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2, r = 26 - 4 * pull, x = Math.cos(a) * r, y = Math.sin(a) * r, L = 110 + (k % 5) * 14, sw = Math.sin(ph * 0.5 + k * 0.7) * 8;
    out.push({ pts: [[x - 0.25, y, -1], [x + 0.25, y, -1], [x * 0.8 + sw, y * 0.8 + sw * 0.4, -L]], n: null, c: [190, 205, 225], kind: 'ext' });
  }
  meshCache.set(key, out);
  return out;
}
