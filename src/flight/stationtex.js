// The station's surfaces, in pixel art: hull plating with its seams, vents,
// hatches and warning stripes, the lighter face round the slot, hazard
// stripes on the slot's frame, the tunnel's ribbed walls, and in the hangar
// deck plates with their scuffs and stains, tall wall panels with lit control
// windows, and a dark ceiling grid. Each comes with smaller copies of itself
// for distance, so the turning drum reads as plating near and doesn't shimmer
// far off. Made once, in code (no images). Pure: no DOM.
import { pack } from '../walk/raster.js';
import { hash } from '../render/gfx.js';

/** Meters per texel on each surface. */
export const TEX_M = { hull: 2, face: 2, trim: 1, tunnel: 1.25, floor: 1, wall: 1.25, ceil: 1.5 };
/** The base color each texture is drawn round (a face's own color, against this, sets its tone). */
export const TEX_BASE = { hull: [150, 154, 162], face: [140, 144, 152], trim: [178, 168, 120], tunnel: [70, 74, 82], floor: [84, 88, 96], wall: [96, 100, 110], ceil: [64, 68, 76] };

const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const YELLOW = [214, 172, 44], BLACK = [38, 38, 42], AMBER = [255, 196, 110], WARM = [255, 214, 150];

/** A texture from a function of the texel, as the rasterizer takes it. */
function make(w, h, fn) {
  const data = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = pack(fn(x, y));
  return { w, h, data, wrap: true };
}
/** Halved and halved again, each texel the average of four, down to 4 across. */
function mips(t) {
  const out = [t];
  let c = t;
  while (c.w > 4 && c.h > 4) {
    const w = c.w >> 1, h = c.h >> 1, d = new Uint32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0;
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const v = c.data[(y * 2 + dy) * c.w + x * 2 + dx]; r += v & 255; g += (v >>> 8) & 255; b += (v >>> 16) & 255; }
      d[y * w + x] = pack([r / 4, g / 4, b / 4]);
    }
    c = { w, h, data: d, wrap: true };
    out.push(c);
  }
  return out;
}

/** Hull plating: panels laid like brick, seams, and on some panels a vent, a hatch, a warning band or a light. */
function hull(base, seed, big = 16) {
  return make(64, 64, (x, y) => {
    const row = Math.floor(y / big), px = x + (row % 2) * (big / 2), col = Math.floor(px / big) % (64 / big);
    const u = px % big, v = y % big, h = hash(seed, row * 31 + col);
    let c = mul(base, 0.9 + 0.18 * hash(seed + 1, row * 31 + col));
    if (u === 0 || v === 0) return mul(base, 0.7); // the seams
    if (u === 1 || v === 1) c = mul(c, 1.06); // a lit edge, the plate's lip
    const kind = h < 0.18 ? 'vent' : h < 0.3 ? 'hatch' : h < 0.38 ? 'band' : h < 0.44 ? 'light' : 'plain';
    if (kind === 'vent' && u >= 4 && u < 12 && v >= 5 && v < 11) return v % 2 ? mul(base, 0.42) : mul(base, 0.75);
    if (kind === 'hatch' && u >= 4 && u <= 11 && v >= 4 && v <= 11) { if (u === 4 || u === 11 || v === 4 || v === 11) return mul(base, 0.62); if (u === 7 && v === 7) return AMBER; return mul(c, 0.94); }
    if (kind === 'band' && v >= 6 && v < 9) return ((u + v) >> 1) % 2 ? YELLOW : BLACK;
    if (kind === 'light' && u === big - 4 && v === 3) return [255, 90, 70];
    // grime: a little darker low on each plate, and specks
    if (hash(seed + 2, x * 67 + y) < 0.06) c = mul(c, 0.9);
    return mul(c, 1 - 0.08 * (v / big));
  });
}

/** Diagonal hazard stripes, yellow and black, for the slot's frame. */
const trim = () => make(16, 16, (x, y) => (Math.floor((x + y) / 4) % 2 ? YELLOW : BLACK));

/** The tunnel: dark panels between bright ribs, an amber guide light on every other rib. */
function tunnel() {
  const base = TEX_BASE.tunnel;
  return make(32, 32, (x, y) => {
    if (x % 16 < 2) return x % 32 < 2 && y % 16 === 8 ? AMBER : mul(base, 1.35); // the ribs
    if (y % 8 === 0) return mul(base, 0.75);
    return mul(base, 0.95 + 0.1 * hash(5, Math.floor(x / 16) * 9 + Math.floor(y / 8)));
  });
}

/** Deck plating: plates with seams and bolts, tread on some, scuffs and oil stains. */
function floor() {
  const base = TEX_BASE.floor;
  const stain = (x, y) => { // a few soft blobs, wrapped
    let k = 0;
    for (let i = 0; i < 5; i++) {
      const cx = hash(41, i) * 64, cy = hash(42, i) * 64, r = 3 + hash(43, i) * 6;
      const dx = Math.min(Math.abs(x - cx), 64 - Math.abs(x - cx)), dy = Math.min(Math.abs(y - cy), 64 - Math.abs(y - cy));
      if (dx * dx + dy * dy < r * r) k = Math.max(k, 1 - Math.sqrt(dx * dx + dy * dy) / r);
    }
    return k;
  };
  return make(64, 64, (x, y) => {
    const u = x % 16, v = y % 16, pl = Math.floor(x / 16) + Math.floor(y / 16) * 4;
    if (u === 0 || v === 0) return mul(base, 0.62);
    if ((u === 2 || u === 14) && (v === 2 || v === 14)) return mul(base, 1.25); // bolts
    let c = mul(base, 0.95 + 0.12 * hash(44, pl));
    if (hash(45, pl) < 0.5 && u > 3 && u < 13 && v > 3 && v < 13 && (u + v) % 3 === 0) c = mul(c, 1.14); // tread
    if (hash(46, x * 64 + y) < 0.05) c = mul(c, 0.88);
    const s = stain(x, y);
    return s > 0 ? mix(c, [40, 38, 36], Math.min(0.55, s * 0.8)) : c;
  });
}

/** The hangar's walls: tall panels, pipes, a trim band, and here and there a lit control window. */
function wall() {
  const base = TEX_BASE.wall;
  return make(64, 64, (x, y) => {
    const col = Math.floor(x / 16), u = x % 16, v = y % 32, rowP = Math.floor(y / 32);
    if (u === 0) return mul(base, 0.68);
    if (v === 0) return mul(base, 0.74);
    if (y % 64 >= 28 && y % 64 < 31) return mul(base, 1.22); // a trim band across
    if ((u === 12 || u === 13) && hash(53, col) < 0.35) return u === 12 ? mul(base, 0.82) : mul(base, 1.12); // a pipe, lit along one side
    const h = hash(51, col * 7 + rowP);
    if (h < 0.12 && v >= 8 && v < 13 && u >= 2 && u < 10) return v === 8 ? mul(base, 0.5) : (u + col) % 4 === 0 ? mul(WARM, 0.55) : WARM; // a control window
    if (h > 0.85 && v >= 18 && v < 20) return ((u + v) >> 1) % 2 ? YELLOW : BLACK;
    return mul(base, 0.93 + 0.12 * hash(52, col * 7 + rowP) - 0.05 * (v / 32));
  });
}

/** The ceiling: a dark grid of grating between beams. */
function ceil() {
  const base = TEX_BASE.ceil;
  return make(64, 64, (x, y) => {
    if (x % 32 < 2 || y % 32 < 2) return mul(base, 1.4);
    if (x % 4 === 0 || y % 4 === 0) return mul(base, 0.7);
    return mul(base, 0.95);
  });
}

let cache = null;
/** Every station texture, each as its list of sizes, largest first. */
export function stationTextures() {
  if (cache) return cache;
  cache = {
    hull: mips(hull(TEX_BASE.hull, 11)),
    face: mips(hull(TEX_BASE.face, 23, 32)),
    trim: mips(trim()),
    tunnel: mips(tunnel()),
    floor: mips(floor()),
    wall: mips(wall()),
    ceil: mips(ceil()),
  };
  return cache;
}
