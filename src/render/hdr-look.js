// The float frame's look (docs/float-frame/README.md, phases 2 to 4): what the card does with light brighter than white once it is in the frame. Card only, and only on a float
// frame (frame.js colorMode 'hdr'); a byte frame and the processor's picture are as they were. Three parts, each with its numbers here once, for the shaders (post-gl.js) and
// for their plain-JS twins (the tests, and a reference to read):
//
// - THE LIGHT SOURCES above white (emissive.js): the star's face, its glare, beacons and lamps.
// - THE GLARE (post-gl.js glare*): a wide glow and a short cross of light made only of the light ABOVE white, on copies of the picture at the game's own 320 x 180 (a block of
//   the render scale's pixels a texel), laid back at that size too, so it steps in the picture's own pixels and the palette and dither after it see it as they see the rest.
//   A picture with nothing above white has no glare at all: on today's content it changes nothing. It follows the BLOOM row (OFF: none; LOW: two levels, no cross; HIGH: all).
// - THE EYE (post-gl.js eye*): the exposure eased toward what the picture's light asks for, measured on the card into a 1 x 1 texture that the tone pass reads, so nothing is read
//   back. A dead band round the game's own look (a day landscape, a lit hall, a planet from orbit stay at exposure 1); past it the eye stops down for a star filling the view and
//   opens a little in the dark; quicker to a bright view than to a dark one, as eyes are. It follows the TONE MAPPING row (FILMIC on a float frame; OFF: a plain clamp, no eye).
//
// ?hdrlook=1 draws the float frame as phase 1 left it (none of the three), for before-and-after pictures from one state (tools/hdr-look-shots.mjs); ?gpueye=0 holds the
// exposure at 1. Importable in Node: nothing runs on load but the address's read.

/** Switches: { look } (false: phase 1's float frame), { eye } (false: exposure held at 1). The shots tool sets them in the page. */
export const HDR_LOOK = { look: true, eye: true };
try {
  const q = new URLSearchParams((globalThis.location && globalThis.location.search) || '');
  if (q.get('hdrlook') === '1') HDR_LOOK.look = false;
  if (q.get('gpueye') === '0') HDR_LOOK.eye = false;
} catch { /* no address */ }

/**
 * The glare's options at a BLOOM level (1 low, 2 high; 0 none) and render scale s: k (the glow's strength, added to the encoded values as the float frame's bloom adds),
 * levels (the copies, each half the last: 80 x 45, 40 x 23, ...), the weight of each wider level against the one before (fall), the cross's strength, the light it is made of
 * (over crossOver: bright points, a beacon, a star, not a lit lamp strip), its reach (in the picture's own pixels; 0: none) and its fall-off a pixel, and the most a pixel's light over white counts for (a single blazing pixel would else light the whole frame).
 */
export const glareOptions = (level, s = 1) => (level >= 2
  ? { k: 0.8, levels: 4, fall: 0.8, cross: 0.3, crossOver: 1.6, reach: 24, decay: 0.86, cap: 24, scale: s }
  : level === 1 ? { k: 0.55, levels: 2, fall: 0.7, cross: 0, crossOver: 1.6, reach: 0, decay: 0.86, cap: 24, scale: s } : null);

/** A glow's weights by level, as the up chain adds them (each level plus `fall` times the wider one under it): level i's share of the whole. */
export function glareWeights(o) {
  const w = [];
  for (let i = 0; i < o.levels; i++) w.push(Math.pow(o.fall, i));
  return w;
}

/**
 * The eye. Its meter: a chain down to 1 x 1 on the card, every pixel counted: the picture in blocks of `block` pixels at 1X (the render scale's times that: 80 x 45 blocks at any
 * scale), up to samples x samples pixels a block (all of them up to that size), each pixel's luminance (linear light, Rec. 709) counted when it is lit (over `lit`: black sky and
 * unlit hull are not what an eye adapts to), as the mean of its log; blocks weighted toward the middle; their sums added into at most `cells` and those into the eye.
 * L is the lit pixels' log-average, cover their share.
 * Its target: 1 while L is in [lo, hi]; above hi, (hi / L) ^ down (never under min); under lo, (lo / L) ^ up (never over max); drawn toward 1 where little is lit
 * (cover under coverLo: 1; over coverHi: all of it), so deep space stays black and its stars stay points. Its pace: the exposure eases (in its log) with a time constant of
 * tauDown seconds toward a darker exposure (a bright view: the eye's light adaptation, quick) and tauUp toward a brighter one (the dark: slower, as the eye's own is), and is
 * snapped to its target after a gap over `gap` seconds (a pause, a menu, a new scene) or when it holds nothing yet. Graphics setting AUTO EXPOSURE (off: held at 1).
 */
export const EYE = {
  cells: [16, 9], block: 4, samples: 6, lit: 0.003, center: 0.6,
  lo: 0.025, hi: 0.22, up: 0.4, down: 0.7, min: 0.35, max: 1.2,
  coverLo: 0.04, coverHi: 0.4,
  tauDown: 0.55, tauUp: 2.2, gap: 1,
  // the eye's adaptation to the light itself (eyeAdapt): the picture's L times the place's light key (grade-context.js lightKey: 1 in sunlight, an interior's lamps a small share
  // of it), the log of what it is adapted to eased toward it (into brighter light in adaptIn s, into the dark in adaptOut s: slower, as eyes are), frozen where little is lit;
  // the exposure taken is (the light / what the eye is adapted to) ^ trans, within [transMin, transMax]: 1 once adapted (every settled view as the game draws it), a dazzle
  // stepping out of a dim hangar into sunlight that settles, a dark that opens slowly stepping back in. The whole exposure is held within [eMin, eMax].
  adaptIn: 0.9, adaptOut: 3.5, trans: 0.6, transMin: 0.3, transMax: 2.5, eMin: 0.25, eMax: 2.8,
  luma: [0.2126, 0.7152, 0.0722],
};
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The eye's target exposure for a picture's lit log-average L and lit share cover (the shader's twin). */
export function eyeTarget(L, cover, E = EYE) {
  let t = 1;
  if (L > E.hi) t = Math.max(E.min, Math.pow(E.hi / L, E.down));
  else if (L < E.lo) t = Math.min(E.max, Math.pow(E.lo / Math.max(L, 1e-6), E.up));
  return Math.exp(Math.log(t) * smooth(E.coverLo, E.coverHi, cover));
}
/** One step of the eye: the exposure e eased toward target t over dt seconds (the shader's twin). e <= 0 or not finite (nothing yet), or dt over the gap: the target. */
export function eyeStep(e, t, dt, E = EYE) {
  if (!(e > 0) || !Number.isFinite(e) || dt > E.gap) return t;
  const tau = t < e ? E.tauDown : E.tauUp, a = 1 - Math.exp(-Math.max(0, dt) / tau);
  return Math.exp(Math.log(e) + (Math.log(t) - Math.log(e)) * a);
}
/**
 * The whole eye's step (the shader's twin, eyeAdapt): state { eAbs (the eased exposure of the picture's own look), La (the log of the light the eye is adapted to) } or null,
 * the picture's L and cover, the place's light key, dt (s). Returns { e (the exposure taken), eAbs, La, Ls (the log of the light now) }.
 */
export function eyeAdapt(st, L, cover, key, dt, E = EYE) {
  const t = eyeTarget(L, cover, E), w = smooth(E.coverLo, E.coverHi, cover), Ls = Math.log(Math.max(L * key, 1e-6));
  const snap = !st || !(st.eAbs > 0) || dt > E.gap;
  const eAbs = snap ? t : eyeStep(st.eAbs, t, dt, E);
  let La = snap ? Ls : st.La;
  if (!snap) La += (Ls - La) * (1 - Math.exp(-Math.max(0, dt) / (Ls > La ? E.adaptIn : E.adaptOut))) * w;
  const tr = Math.exp(Math.min(Math.log(E.transMax), Math.max(Math.log(E.transMin), (Ls - La) * E.trans)) * w);
  return { e: Math.min(E.eMax, Math.max(E.eMin, eAbs * tr)), eAbs, La, Ls };
}
/** A cell's weight toward the middle of the picture (u, v: the cell's middle in 0..1). */
export const eyeWeight = (u, v, E = EYE) => 1 - E.center * Math.min(1, ((u - 0.5) ** 2 + (v - 0.5) ** 2) / 0.5);
/**
 * The eye's meter in JS over a picture of linear light (rgb: Float32Array of w x h x 3): { L, cover } as the card's chain takes them (the blocks for the render scale w / 320,
 * the same pixels in each, the weights). For the tests.
 */
export function eyeMeter(rgb, w, h, E = EYE) {
  const b = Math.max(2, Math.floor(E.block * (w / 320) + 0.5)), mw = Math.ceil(w / b), mh = Math.ceil(h / b), n = Math.min(b, E.samples), st = b / n;
  let sw = 0, sl = 0, sc = 0;
  for (let j = 0; j < mh; j++) for (let i = 0; i < mw; i++) {
    let lg = 0, lit = 0, cnt = 0;
    for (let q = 0; q < n; q++) for (let a = 0; a < n; a++) {
      const x = i * b + Math.floor((a + 0.5) * st), y = j * b + Math.floor((q + 0.5) * st);
      if (x >= w || y >= h) continue;
      const k = (y * w + x) * 3, l = E.luma[0] * rgb[k] + E.luma[1] * rgb[k + 1] + E.luma[2] * rgb[k + 2];
      cnt++;
      if (l > E.lit) { lg += Math.log(Math.min(l, 64)); lit++; }
    }
    const wt = eyeWeight((i + 0.5) / mw, (j + 0.5) / mh, E);
    sw += wt * cnt; sl += wt * lg; sc += wt * lit;
  }
  return { L: sc > 0 ? Math.exp(sl / sc) : 0, cover: sw > 0 ? sc / sw : 0 };
}
