// Writes icons/icon-192.png, icons/icon-512.png and icons/icon-maskable-512.png: the game's own pixel art, a 32x32 emblem
// (the title's DW in the game's pixel-font style, the orange rule under the name, a small ship and stars, in the title's
// colors) enlarged by whole-number nearest-neighbor steps so the pixels stay crisp (192 = 6x, 512 = 16x). The maskable one
// is the same picture: everything sits inside the central 80% circle that a mask leaves.
//   node tools/icons.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { hash } from '../src/render/gfx.js';

const N = 32;
const BG = [3, 6, 8], GREEN = [150, 240, 190], WHITE = [225, 235, 230], DIM = [110, 150, 130], DASH = [255, 140, 40];

/** The emblem as N x N rows of [r,g,b]. */
export function emblem() {
  const g = Array.from({ length: N }, () => Array.from({ length: N }, () => BG.slice()));
  const put = (x, y, c) => { if (x >= 0 && y >= 0 && x < N && y < N) g[y][x] = c; };
  // a faint glow behind the name, then stars (the same hash the game's skies use, so they are always in the same place)
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const d = Math.hypot(x - 15.5, y - 15.5) / 16;
    const k = Math.max(0, 1 - d) ** 2 * 0.1;
    g[y][x] = BG.map((v, i) => Math.round(v + (GREEN[i] - v) * k));
    if (d > 0.62 && hash(x, y, 7) > 0.955) put(x, y, hash(x, y, 9) > 0.5 ? WHITE : DIM);
  }
  // DW at 2x, in the pixel font's style (3x5 strokes, here 4 and 5 wide so the W reads as a W): 8 and 10 wide, 10 tall
  const D = ['1110', '1001', '1001', '1001', '1110'], W = ['10001', '10001', '10101', '10101', '01010'];
  const letter = (rows, x0, y0, c) => rows.forEach((r, j) => [...r].forEach((ch, i) => { if (ch === '1') for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) put(x0 + i * 2 + dx, y0 + j * 2 + dy, c); }));
  letter(D, 6, 13, WHITE); letter(W, 16, 13, WHITE);
  // the orange rule under the name, its short tail dimmer, as on the title
  for (let x = 8; x <= 19; x++) put(x, 25, DASH);
  for (let x = 21; x <= 23; x++) put(x, 25, DASH.map((v) => Math.round(v * 0.45)));
  // a small ship above, nose to the right: hull, wing, a green window, a warm engine glint
  const ship = ['..#####..', '.#######>', '#########', '.#######.', '..#####..'];
  const ox = 12, oy = 5;
  ship.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === '#') put(ox + i, oy + j, j === 0 || j === 4 ? DIM : WHITE); else if (ch === '>') put(ox + i, oy + j, GREEN); }));
  put(ox + 5, oy + 2, GREEN); put(ox + 6, oy + 2, GREEN);
  put(ox - 1, oy + 2, DASH); put(ox - 2, oy + 2, DASH.map((v) => Math.round(v * 0.5)));
  return g;
}

const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); out.write(type, 4, 'latin1'); data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
/** A PNG (RGB, 8 bits) of the picture enlarged by `scale` with nearest-neighbor. */
export function png(grid, scale) {
  const size = grid.length * scale, raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 3 + 1);
    raw[row] = 0;
    const src = grid[Math.floor(y / scale)];
    for (let x = 0; x < size; x++) { const c = src[Math.floor(x / scale)]; raw[row + 1 + x * 3] = c[0]; raw[row + 2 + x * 3] = c[1]; raw[row + 3 + x * 3] = c[2]; }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

if (import.meta.url === new URL(process.argv[1], 'file://').href) {
  const dir = new URL('../icons/', import.meta.url), g = emblem();
  mkdirSync(dir, { recursive: true });
  for (const [name, scale] of [['icon-192.png', 6], ['icon-512.png', 16], ['icon-maskable-512.png', 16]]) { writeFileSync(new URL(name, dir), png(g, scale)); console.log(`icons/${name}`); }
}
