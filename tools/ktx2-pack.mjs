// A picture to a KTX2 texture the card reads compressed (docs/engine/memory.md): BC7 blocks by our own encoder (src/render/gpu/bc7.js: a flat block exact, modes
// 6, 1 and 3), its mips made as the game makes them (a 2 x 2 box average, src/models/hdm.js mipsOf) unless --nomips, written with src/render/gpu/ktx2.js.
// Prints each level's size, the card's memory as RGBA8 and as BC7, the PSNR and the worst texel; --check decodes the file back and compares.
//   node tools/ktx2-pack.mjs <in.png> [out.ktx2] [--nomips] [--rgba (RGBA8 levels, uncompressed: the reference)] [--min 8 (the smallest mip side)]
import fs from 'node:fs';
import { decodePng } from './png.mjs';
import { encodeBC7, decodeBC7, psnr } from '../src/render/gpu/bc7.js';
import { writeKtx2, parseKtx2, VK } from '../src/render/gpu/ktx2.js';

const args = process.argv.slice(2), files = args.filter((a) => !a.startsWith('--') && !/^\d+$/.test(a)), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
if (!files.length) { console.log('node tools/ktx2-pack.mjs <in.png> [out.ktx2] [--nomips] [--rgba] [--min 8]'); process.exit(1); }
const [src, out = src.replace(/\.png$/i, '.ktx2')] = files, MIN = Number(opt('--min', 8)), RGBA = args.includes('--rgba');
const im = decodePng(fs.readFileSync(src));
// the levels: the picture, then 2 x 2 box averages (alpha kept at the average too)
const levels = [{ w: im.w, h: im.h, data: im.data }];
if (!args.includes('--nomips')) {
  for (let L = levels[0]; L.w > MIN && L.h > MIN;) {
    const w = L.w >> 1, h = L.h >> 1, d = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) { let s = 0; for (let k = 0; k < 4; k++) s += L.data[((y * 2 + (k >> 1)) * L.w + x * 2 + (k & 1)) * 4 + c]; d[(y * w + x) * 4 + c] = s >> 2; }
    levels.push((L = { w, h, data: d }));
  }
}
const t0 = Date.now();
const enc = levels.map((L) => (RGBA ? L.data : encodeBC7(L.data, L.w, L.h)));
const file = writeKtx2({ vkFormat: RGBA ? VK.RGBA8 : VK.BC7, w: im.w, h: im.h, levels: enc, kv: { KTXwriter: 'space-wanderer tools/ktx2-pack.mjs', look: 'nearest' } });
fs.writeFileSync(out, file);
const rgbaBytes = levels.reduce((a, L) => a + L.w * L.h * 4, 0), cardBytes = enc.reduce((a, b) => a + b.length, 0);
console.log(`${src}: ${im.w} x ${im.h}, ${levels.length} levels, encoded in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
console.log(`  on the card: RGBA8 ${(rgbaBytes / 1048576).toFixed(1)} MB -> ${RGBA ? 'RGBA8' : 'BC7'} ${(cardBytes / 1048576).toFixed(1)} MB (saved ${((rgbaBytes - cardBytes) / 1048576).toFixed(1)} MB); the file ${(file.length / 1048576).toFixed(1)} MB (the PNG ${(fs.statSync(src).size / 1048576).toFixed(1)} MB)`);
const k = parseKtx2(fs.readFileSync(out));
k.levels.forEach((L, i) => {
  const back = RGBA ? L.data : decodeBC7(L.data, L.w, L.h), q = psnr(levels[i].data, back);
  if (i < 3 || i === k.levels.length - 1) console.log(`  level ${i}: ${L.w} x ${L.h}, PSNR ${q.db} dB, the worst texel off by ${q.maxDiff}`);
});
console.log(`written ${out}`);
