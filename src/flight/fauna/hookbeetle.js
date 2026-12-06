// A hooked beetle-like hanger, 3 m nose to tail: a segmented armored body, a hooked beak, six limbs jointed once and
// ending in curved hooks, two amber eyes. Made first as the Keelhook before its sheet was found (the Keelhook is
// keelhook.js now); kept for another fauna. Pure: no DOM.
import { FLAP_FRAMES, faceOut, ringAt, meshCache } from './shape.js';

const HOOK_SHELL = [128, 96, 62], HOOK_PLATE = [92, 70, 48], HOOK_BONE = [226, 214, 186];
/** The beetle at a frame of its grip: its limbs opening and closing (most open a quarter of the way round). */
export function hookbeetleMesh(frame = 0) {
  frame = ((frame % FLAP_FRAMES) + FLAP_FRAMES) % FLAP_FRAMES;
  const key = `hookbeetle:${frame}`;
  if (meshCache.has(key)) return meshCache.get(key);
  const out = [], ph = (frame / FLAP_FRAMES) * Math.PI * 2, grip = 0.5 + 0.5 * Math.sin(ph);
  // the body: rings along it, fat in the middle, the plates darker every other segment
  const xs = [1.5, 1.1, 0.5, -0.2, -0.9, -1.5], rs = [[0.12, 0.1], [0.36, 0.28], [0.48, 0.36], [0.44, 0.34], [0.3, 0.24], [0.08, 0.07]], K = 8;
  const rings = xs.map((x, i) => ringAt(x, rs[i][0], rs[i][1], K, 0.05 * Math.sin(i)));
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < K; k++) {
    const a = rings[i][k], b = rings[i][(k + 1) % K], c = rings[i + 1][(k + 1) % K], d = rings[i + 1][k];
    faceOut(out, [a, b, c, d], [(a[0] + d[0]) / 2, 0, 0], i % 2 ? HOOK_PLATE : HOOK_SHELL);
  }
  // the beak: a hooked wedge down from the nose
  out.push({ pts: [[1.5, -0.1, 0.05], [1.5, 0.1, 0.05], [1.85, 0, -0.05], [1.7, 0, -0.32]], n: null, c: HOOK_BONE, kind: 'ext' });
  // the limbs: three a side, out and down, the hooks curling in as it grips
  for (const side of [-1, 1]) for (const [x, sp] of [[0.7, 0.4], [0.05, 0], [-0.6, -0.35]]) {
    const root = [x, side * 0.38, -0.05], knee = [x + sp * 0.3, side * (1.05 - 0.25 * grip), 0.35 - 0.2 * grip], foot = [x + sp * 0.5, side * (1.15 - 0.45 * grip), -0.55 - 0.15 * grip];
    const w = 0.07;
    out.push({ pts: [[root[0] - w, root[1], root[2]], [root[0] + w, root[1], root[2]], [knee[0] + w, knee[1], knee[2]], [knee[0] - w, knee[1], knee[2]]], n: null, c: HOOK_SHELL, kind: 'ext' });
    out.push({ pts: [[knee[0] - w, knee[1], knee[2]], [knee[0] + w, knee[1], knee[2]], [foot[0] + w * 0.5, foot[1], foot[2]], [foot[0] - w * 0.5, foot[1], foot[2]]], n: null, c: HOOK_PLATE, kind: 'ext' });
    // (the hook: a curved claw, tip turned in)
    const tip = [foot[0], foot[1] - side * (0.25 + 0.15 * grip), foot[2] + 0.18];
    out.push({ pts: [[foot[0] - 0.06, foot[1], foot[2]], [foot[0] + 0.06, foot[1], foot[2]], [tip[0], (foot[1] + tip[1]) / 2 + side * 0.04, foot[2] - 0.12], tip], n: null, c: HOOK_BONE, kind: 'ext' });
  }
  for (const side of [-1, 1]) out.push({ pts: [[1.3, side * 0.18, 0.2], [1.38, side * 0.26, 0.18], [1.24, side * 0.26, 0.2]], n: null, c: [255, 170, 60], kind: 'lamp', tag: 'glow', i: side });
  meshCache.set(key, out);
  return out;
}
