// Equirectangular hillshade and biome maps of generated worlds, new generator or the old.
//   node tools/world-maps.mjs [--legacy] [--out docs/worlds]  ->  <out>/<name>-<mode>-{shade,color}.ppm (then PNG if python3 PIL is there)
import fs from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
const args = process.argv.slice(2), legacy = args.includes('--legacy'), oi = args.indexOf('--out'), OUT = oi >= 0 ? args[oi + 1] : 'docs/worlds';
if (legacy) process.env.SW_LEGACY_TERRAIN = '1';
const { relief, atLatLon, v3, systemScene, wetAt } = await import('../src/flight/world3d.js');
const { bodyTexture, TEX_W, TEX_H } = await import('../src/render/celestial.js');
const { data } = await import('../tests/helpers.mjs');
fs.mkdirSync(OUT, { recursive: true });
const W = 720, H = 360, mode = legacy ? 'before' : 'after';
const worlds = [['rocky', 'rocky', 'mw1:0.-1.-1.4', 'p4'], ['rocky-big', 'rocky', 'mw1:0.-1.-1.4', 'p3'], ['icy', 'icy', 'mw1:0.-1.-1.4', 'p5'], ['metal', 'metal_rich', 'mw1:0.-1.-1.4', 'p0']];
const seed = (await import('../tests/helpers.mjs')).fresh().space.galaxySeed;
// an earth-like world: search a few systems for one
const { getSystem } = await import('../src/space/system.js');
let earth = null;
for (let i = 0; i < 400 && !earth; i++) { const id = `mw1:${i % 9 - 4}.${(i * 7) % 9 - 4}.${(i * 3) % 9 - 4}.${i % 5}`; try { const sc = systemScene(seed, id, data.space, 1e6); const b = sc.bodies.find((x) => x.type === 'earth_like'); if (b) { earth = [b, sc]; console.log('earth', id, b.id); } } catch { /* no such system */ } }
const out = [];
for (const [name, , sid, bid] of worlds) { const sc = systemScene(seed, sid, data.space, 1e6); out.push([name, sc.byId[bid]]); }
if (earth) out.push(['earthlike', earth[0]]);
const ppm = (file, buf) => { fs.writeFileSync(file, Buffer.concat([Buffer.from(`P6\n${W} ${H}\n255\n`), buf])); };
for (const [name, b] of out) {
  const hs = new Float32Array(W * H), col = Buffer.alloc(W * H * 3), tex = bodyTexture(b.b, b.texSeed);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const lat = (0.5 - (j + 0.5) / H) * Math.PI, lon = ((i + 0.5) / W) * Math.PI * 2; hs[j * W + i] = relief(b, atLatLon(b, lat, lon)); const fu = Math.floor(i / W * TEX_W), fv = Math.min(TEX_H - 1, Math.floor((1 - (j + 0.5) / H) * TEX_H)), k = (fv * TEX_W + fu) * 3; for (let c = 0; c < 3; c++) col[(j * W + i) * 3 + c] = tex.data[k + c]; }
  const sh = Buffer.alloc(W * H * 3), sc = 1 / (b.relief * 0.05 + 1e-6);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const h = hs[j * W + i], hx = hs[j * W + Math.min(W - 1, i + 1)], hy = hs[Math.min(H - 1, j + 1) * W + i], l = Math.max(0, Math.min(255, 150 + (h - hx) * sc * 60 + (h - hy) * sc * 60)); const d = Math.max(0, Math.min(1, h / b.relief * 0.5 + 0.5)); for (let c = 0; c < 3; c++) sh[(j * W + i) * 3 + c] = l * (0.7 + 0.3 * d); }
  ppm(`${OUT}/${name}-${mode}-shade.ppm`, sh); ppm(`${OUT}/${name}-${mode}-color.ppm`, col);
  console.log(name, b.id, b.type, 'relief', b.relief.toFixed(2));
}
try { execFileSync('python3', ['-c', `import glob,PIL.Image as I\nfor f in glob.glob('${OUT}/*.ppm'):\n I.open(f).save(f[:-4]+'.png')\n import os; os.remove(f)`]); } catch { console.log('(no PIL: left as .ppm)'); }
