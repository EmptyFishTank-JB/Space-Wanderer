// A bell-shaped drifter, jellyfish-like: made first as the Knockbell, set aside for another fauna (the Knockbell is
// knockbell.js now, from its sheet). Pure: no DOM.
import { v3, FLAP_FRAMES, faceOut, ringAt, meshCache } from './shape.js';

const BELL = [150, 178, 186], BELL_IN = [70, 92, 104], CLAPPER = [96, 74, 62];
/**
 * A drifting bell (m: z up through its crown), at a frame of its pulse: a bell 4 m across, its skirt drawing in as it
 * pulses; a ring of lights round the rim, a clapper hanging inside, and eight tendrils trailing under it.
 */
export function driftbellMesh(frame = 0) {
  frame = ((frame % FLAP_FRAMES) + FLAP_FRAMES) % FLAP_FRAMES;
  const key = `driftbell:${frame}`;
  if (meshCache.has(key)) return meshCache.get(key);
  const out = [], ph = (frame / FLAP_FRAMES) * Math.PI * 2, pull = 0.5 + 0.5 * Math.sin(ph), K = 12;
  // the bell's profile (radius, height), the skirt drawn in at the pulse
  const prof = [[0, 2.3], [0.8, 2.2], [1.45, 1.85], [1.85, 1.25], [2.0 - 0.25 * pull, 0.55], [1.9 - 0.35 * pull, 0.0]];
  const ring = (r, z) => Array.from({ length: K }, (_, i) => { const a = (i / K) * Math.PI * 2; return [Math.cos(a) * r, Math.sin(a) * r, z]; });
  const R = prof.map(([r, z]) => ring(r, z)), C = [0, 0, 1.1];
  for (let i = 0; i + 1 < R.length; i++) for (let k = 0; k < K; k++) {
    const a = R[i][k], b = R[i][(k + 1) % K], c = R[i + 1][(k + 1) % K], d = R[i + 1][k];
    faceOut(out, i === 0 ? [a, c, d] : [a, b, c, d], C, BELL.map((x) => x * (1 - 0.08 * i)));
  }
  // its inside, seen from under it: a darker lining just within the skirt
  const inner = ring(1.6 - 0.3 * pull, 0.15), top = ring(1.1, 1.4);
  for (let k = 0; k < K; k++) { const a = inner[k], b = inner[(k + 1) % K], c = top[(k + 1) % K], d = top[k]; const n = v3.norm(v3.cross(v3.sub(b, a), v3.sub(d, a))); out.push({ pts: [a, b, c, d], n: n[2] < 0 ? n : v3.mul(n, -1), c: BELL_IN, kind: 'ext' }); }
  // the clapper: a heavy lump hanging in it
  const cl = [0, 0, 0.35 + 0.1 * pull], s = 0.32;
  for (const [a, b, c] of [[[s, 0, 0], [0, s, 0], [0, 0, s]], [[0, s, 0], [-s, 0, 0], [0, 0, s]], [[-s, 0, 0], [0, -s, 0], [0, 0, s]], [[0, -s, 0], [s, 0, 0], [0, 0, s]], [[0, s, 0], [s, 0, 0], [0, 0, -s]], [[-s, 0, 0], [0, s, 0], [0, 0, -s]], [[0, -s, 0], [-s, 0, 0], [0, 0, -s]], [[s, 0, 0], [0, -s, 0], [0, 0, -s]]]) faceOut(out, [v3.add(cl, a), v3.add(cl, b), v3.add(cl, c)], cl, CLAPPER);
  // the rim's lights, pulsing (render.js's 'glow')
  for (let k = 0; k < K; k++) { const a = (k / K) * Math.PI * 2, r = 1.92 - 0.3 * pull, x = Math.cos(a) * r, y = Math.sin(a) * r, d = 0.15; out.push({ pts: [[x, y, 0.05 + d], [x + d * Math.cos(a + 1.57), y + d * Math.sin(a + 1.57), 0.05], [x, y, 0.05 - d], [x - d * Math.cos(a + 1.57), y - d * Math.sin(a + 1.57), 0.05]], n: null, c: [150, 255, 210], kind: 'lamp', tag: 'glow', i: k * 0.5 }); }
  // the tendrils: eight, swaying under it
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + 0.2, r = 1.5 - 0.2 * pull, x = Math.cos(a) * r, y = Math.sin(a) * r, sw = Math.sin(ph + k) * 0.3;
    out.push({ pts: [[x - 0.05, y, 0], [x + 0.05, y, 0], [x * 0.8 + sw, y * 0.8, -3.2]], n: null, c: [120, 150, 160], kind: 'ext' });
  }
  meshCache.set(key, out);
  return out;
}

