// Turntable stills of a built model straight from Blender (Cycles, its GLB with the baked atlas), full size and at the game's 320 x 180 through the game's palette
// and dither (src/render/post.js quantizePass), the small ones shown 3x. Into docs/models/hd/ by default.
//
//   node tools/hd-turntable.mjs courser [view ...]        views are name:azimuth:elevation, azimuth 0 = from the stern, 90 = from starboard
//   SW_BPY_PYTHON=<python with bpy> ; --out DIR ; --lod N ; --palette c256|c64|c16 ; --dither 2|4
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { encodePng, decodePng } from './png.mjs';
import { quantizePass } from '../src/render/post.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const a = process.argv.slice(2), opt = (n, d) => { const i = a.indexOf(n); if (i < 0) return d; const v = a[i + 1]; a.splice(i, 2); return v; };
const out = opt('--out', join(root, 'docs/models/hd')), lod = opt('--lod', '0'), palette = opt('--palette', 'c256'), dither = +opt('--dither', 4);
const id = a.shift();
if (!id) { console.error('usage: node tools/hd-turntable.mjs <id> [name:az:el ...]'); process.exit(2); }
const views = a.length ? a : ['iso:35:22', 'front:160:14', 'side:90:6', 'top:0:80', 'aft:0:12', 'below:60:-35'];
mkdirSync(out, { recursive: true });
const py = process.env.SW_BPY_PYTHON || 'python3', glb = join(root, 'assets/models/hd', id, `${id}.glb`);
const run = (prefix, w, h) => { const r = spawnSync(py, [join(root, 'tools/blender/hd_turntable.py'), glb, prefix, lod, String(w), String(h), ...views], { stdio: ['ignore', 'ignore', 'inherit'] }); if (r.status) process.exit(1); };
run(join(out, `turntable-${id}`), 1280, 720);
const tmp = join(out, `.small-${id}`); run(tmp, 320, 180);
for (const v of views) {
  const name = v.split(':')[0], img = decodePng(readFileSync(`${tmp}-${name}.png`)), bytes = new Uint8ClampedArray(img.data);
  quantizePass(bytes, img.w, img.h, { palette, dither });
  const K = 3, up = new Uint8Array(img.w * K * img.h * K * 4);
  for (let y = 0; y < img.h * K; y++) for (let x = 0; x < img.w * K; x++) { const s = ((y / K | 0) * img.w + (x / K | 0)) * 4, d = (y * img.w * K + x) * 4; up[d] = bytes[s]; up[d + 1] = bytes[s + 1]; up[d + 2] = bytes[s + 2]; up[d + 3] = 255; }
  writeFileSync(join(out, `turntable-${id}-${name}-320x180-${palette}.png`), encodePng({ w: img.w * K, h: img.h * K, data: up }));
  console.log(`turntable-${id}-${name}.png, turntable-${id}-${name}-320x180-${palette}.png`);
}
import('node:fs').then((fs) => { for (const v of views) fs.rmSync(`${tmp}-${v.split(':')[0]}.png`, { force: true }); });
