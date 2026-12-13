// Forward scatter in a belt: a resource site in Saturn's B ring seen with the star behind the rocks, drawn in Node (the raster alone: no
// canvas, so the star's glare, which the page lays over it, isn't in it) and written as PNGs at 1x (the 320x180 raster itself) and 3x
// (the same picture, nearest-neighbor), as the other docs' pictures are. The haze is render.js beltHaze (scatter.js).
//
//   node tools/scatter-shots.mjs DIR            the sunward view and the view away from it, a hazardous site, into DIR
//   node tools/scatter-shots.mjs DIR --off      the same with forward scatter off (the "before": HAZE.BELT_K 0)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { solScene } from './render-hash.mjs';
import { SpaceRenderer } from '../src/flight/render.js';
import { ringOf, rocksNear, rockAt, INTENSITY } from '../src/flight/rings.js';
import { v3 } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';
import { HAZE } from '../src/render/scatter.js';

const args = process.argv.slice(2), off = args.includes('--off'), dir = args.find((a) => !a.startsWith('--')) || '.';
if (off) HAZE.BELT_K = 0;

/** A PNG (RGBA8) from a raster's bytes, each pixel k times k. */
function png(bytes, w, h, k = 1) {
  const W = w * k, H = h * k, raw = Buffer.alloc(H * (W * 3 + 1));
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    for (let x = 0; x < W; x++) { const i = ((Math.floor(y / k) * w) + Math.floor(x / k)) * 4, o = y * (W * 3 + 1) + 1 + x * 3; raw[o] = bytes[i]; raw[o + 1] = bytes[i + 1]; raw[o + 2] = bytes[i + 2]; }
  }
  const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc = (b) => { let c = -1; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const { scene, sky } = solScene();
const saturn = scene.byId.saturn, ring = ringOf(scene, saturn);
// a hazardous site in the B ring (1.5 radii out), the eye 0.5 km over its plane, looking at the star or away from it
const rr = saturn.R * 1.7, ang = 1.1, local = [Math.cos(ang) * rr, Math.sin(ang) * rr, 0.4];
const site = { ring, intensity: 'Hazardous', local: [local[0], local[1], 0] };
const eye = rockAt(ring, local);
const rocks = rocksNear(ring, eye, 5.5, [site]);
for (const k of rocks) { k.p = rockAt(ring, k.l); k.tint = ring.tint; }
const toStar = v3.norm(v3.sub(scene.star.c, eye));
const view = (dir, up) => ({ p: eye, ...ortho(v3.norm(v3.add(dir, v3.mul(up, 0.12))), up) });
const up = ring.axis;
const shots = { 'belt-sunward': view(toStar, up), 'belt-away': view(v3.mul(toStar, -1), up) };
console.log(`${INTENSITY.Hazardous.label} site, ${rocks.length} rocks drawn, forward scatter ${off ? 'off' : 'on'}`);
fs.mkdirSync(dir, { recursive: true });
for (const [name, cam] of Object.entries(shots)) {
  const r = new SpaceRenderer();
  r.render(null, { scene, sky, cam, t: 12.5, orbits: false, rocks }, 1);
  for (const k of [1, 3]) fs.writeFileSync(path.join(dir, `${name}_${k}x.png`), png(r.R.bytes, r.R.w, r.R.h, k));
  console.log(`${name}: ${path.join(dir, `${name}_1x.png`)}`);
}
