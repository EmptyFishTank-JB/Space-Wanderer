// A manta-like flyer, 9 m across: a broad flat wing of a body, dusky violet above and pale beneath, cephalic lobes
// curled forward, a whip of a tail, rows of soft lights along its wings. Made first as the Vesper Ray before its sheet
// was found (the Vesper Ray is vesper.js now); kept for another fauna. Pure: no DOM.
import { v3, FLAP_FRAMES, meshCache } from './shape.js';

const SPAN = 9;
const DORSAL = [118, 72, 132], VENTRAL = [226, 196, 204], LOBE = [138, 88, 146], TAIL = [96, 60, 108];
const GLOW = [[120, 220, 255], [190, 140, 255]];
/**
 * A manta-like flyer (m: x forward, y to starboard, z up), 9 m across, at a frame of its wingbeat: the wing a grid each side, thick at
 * the body and thin to the tip, the beat a wave running out along the span (the tips lagging the root).
 */
export function mantaMesh(frame = 0) {
  frame = ((frame % FLAP_FRAMES) + FLAP_FRAMES) % FLAP_FRAMES;
  if (meshCache.has(`manta:${frame}`)) return meshCache.get(`manta:${frame}`);
  const out = [], ph = (frame / FLAP_FRAMES) * Math.PI * 2, S = 7, V = 5, half = SPAN / 2;
  // (the downstroke quick, the upstroke slow: the beat's shape skewed)
  const beat = (x) => Math.sin(x + 0.35 * Math.sin(x));
  const lift = (s) => 1.35 * s ** 1.6 * beat(ph - 1.3 * s) + 0.25 * s * s;
  const at = (s, v, side, top) => {
    const xl = 2.3 - 2.9 * s, xt = -2.3 + 1.7 * s, x = xl + (xt - xl) * v;
    const th = (1 - s * s) * Math.sin(Math.PI * v) ** 0.7 * (top ? 0.55 : -0.32);
    return [x, side * s * half, lift(s) + th + 0.08 * s * Math.sin(Math.PI * v) * beat(ph - 1.3 * s - 0.6)];
  };
  const face = (pts, out0, c, kind = 'ext', extra = {}) => {
    const n = v3.norm(v3.cross(v3.sub(pts[1], pts[0]), v3.sub(pts[2], pts[0])));
    out.push({ pts, n: v3.dot(n, out0) >= 0 ? n : v3.mul(n, -1), c, kind, ...extra });
  };
  for (const side of [-1, 1]) for (const top of [true, false]) {
    for (let i = 0; i < S; i++) for (let j = 0; j < V; j++) {
      const s0 = i / S, s1 = (i + 1) / S, v0 = j / V, v1 = (j + 1) / V;
      const q = [at(s0, v0, side, top), at(s1, v0, side, top), at(s1, v1, side, top), at(s0, v1, side, top)];
      // (darker toward the tips above; a paler rim beneath)
      const c = top ? DORSAL.map((x) => x * (1.05 - 0.3 * s0)) : VENTRAL.map((x) => x * (0.9 + 0.1 * (1 - s0)));
      face(q, top ? [0, 0, 1] : [0, 0, -1], c);
    }
  }
  // its cephalic lobes: two curled fins either side of the mouth, angled down and in
  for (const side of [-1, 1]) {
    const y0 = side * 0.45, y1 = side * 0.85;
    const L = [[2.2, y0, 0.05], [2.25, y1, 0.0], [3.3, side * 0.7, -0.35], [3.1, side * 0.4, -0.25]];
    out.push({ pts: L, n: null, c: LOBE, kind: 'ext' });
  }
  // its tail: a whip behind, a little dorsal fin at its root
  const sw = Math.sin(ph - 2.2) * 0.35;
  out.push({ pts: [[-2.1, -0.12, 0.05], [-2.1, 0.12, 0.05], [-8.2, sw, 0.1 + sw * 0.4]], n: null, c: TAIL, kind: 'ext' });
  out.push({ pts: [[-1.4, 0, 0.45], [-2.3, 0, 0.12], [-1.2, 0, 0.12]], n: null, c: DORSAL, kind: 'ext' });
  // its eyes, small and pale, at the lobes' roots
  for (const side of [-1, 1]) out.push({ pts: [[2.05, side * 0.62, 0.2], [2.15, side * 0.72, 0.18], [1.95, side * 0.72, 0.2]], n: null, c: [230, 220, 160], kind: 'lamp' });
  // the lights: rows along each wing, on its upper face, a hair above it, pulsing (render.js's 'glow')
  let gi = 0;
  for (const side of [-1, 1]) for (const [v, col] of [[0.35, 0], [0.62, 1]]) for (let k = 1; k <= 5; k++) {
    const s = 0.14 + k * 0.15, c = at(s, v, side, true), d = 0.11;
    const P = (dx, dy) => [c[0] + dx, c[1] + dy * side, c[2] + 0.02];
    out.push({ pts: [P(d, 0), P(0, d), P(-d, 0), P(0, -d)], n: null, c: GLOW[col], kind: 'lamp', tag: 'glow', i: gi++ * 0.7, fine: true });
  }
  // and beneath: a pale line of them along each wing's underside, seen from below
  for (const side of [-1, 1]) for (let k = 1; k <= 4; k++) {
    const s = 0.18 + k * 0.17, c = at(s, 0.5, side, false), d = 0.1;
    const P = (dx, dy) => [c[0] + dx, c[1] + dy * side, c[2] - 0.02];
    out.push({ pts: [P(d, 0), P(0, d), P(-d, 0), P(0, -d)], n: null, c: GLOW[0], kind: 'lamp', tag: 'glow', i: gi++ * 0.7, fine: true });
  }
  meshCache.set(`manta:${frame}`, out);
  return out;
}
