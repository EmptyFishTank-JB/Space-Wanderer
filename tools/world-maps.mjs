// Equirectangular hillshade and biome maps of generated worlds, new generator or the old, and a contact sheet of many seeds.
//   node tools/world-maps.mjs [--legacy] [--out docs/worlds]   the five fixed worlds -> <out>/<name>-<mode>-{shade,color}.png
//   node tools/world-maps.mjs --sheet [--earth 8 --rocky 4 --icy 2 --hot 2] [--out docs/worlds]
//        -> <out>/seeds/<kind>-<n>-color.png for each reviewed seed, <out>/contact-sheet.png (color maps in a grid, numbers under each), seeds.json (the numbers)
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const args = process.argv.slice(2), legacy = args.includes('--legacy'), sheet = args.includes('--sheet'), arg = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, OUT = arg('--out', 'docs/worlds');
if (legacy) process.env.SW_LEGACY_TERRAIN = '1';
const { relief, atLatLon, systemScene } = await import('../src/flight/world3d.js');
const { bodyTexture, TEX_W, TEX_H } = await import('../src/render/celestial.js');
const { data, fresh } = await import('../tests/helpers.mjs');
const { scanWorlds } = await import('./world-scan.mjs');
const { terrainFor, riverAt } = await import('../src/flight/terrain.js');
fs.mkdirSync(OUT, { recursive: true });
const W = 720, H = 360, mode = legacy ? 'before' : 'after';
const seed = fresh().space.galaxySeed;
const ppm = (file, w, h, buf) => { fs.writeFileSync(file, Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), buf])); };
/** The relief of a world on a W x H map, and the texture's color on it (bilinear, so the map isn't blocky). */
function render(b) {
  const hs = new Float32Array(W * H), col = Buffer.alloc(W * H * 3), tex = bodyTexture(b.b, b.texSeed);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const lat = (0.5 - (j + 0.5) / H) * Math.PI, lon = ((i + 0.5) / W) * Math.PI * 2; hs[j * W + i] = relief(b, atLatLon(b, lat, lon));
    const fu = (i + 0.5) / W * TEX_W - 0.5, fv = Math.max(0, Math.min(TEX_H - 1, (1 - (j + 0.5) / H) * TEX_H - 0.5)), i0 = Math.floor(fu), j0 = Math.min(TEX_H - 2, Math.floor(fv)), a = fu - i0, c = fv - j0;
    for (let ch = 0; ch < 3; ch++) { const g = (jj, ii) => tex.data[(jj * TEX_W + ((ii + TEX_W) % TEX_W)) * 3 + ch]; col[(j * W + i) * 3 + ch] = (g(j0, i0) * (1 - a) + g(j0, i0 + 1) * a) * (1 - c) + (g(j0 + 1, i0) * (1 - a) + g(j0 + 1, i0 + 1) * a) * c; }
  }
  const sh = Buffer.alloc(W * H * 3), sc = 1 / (b.relief * 0.05 + 1e-6);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const h = hs[j * W + i], hx = hs[j * W + Math.min(W - 1, i + 1)], hy = hs[Math.min(H - 1, j + 1) * W + i], l = Math.max(0, Math.min(255, 150 + (h - hx) * sc * 60 + (h - hy) * sc * 60)); const d = Math.max(0, Math.min(1, h / b.relief * 0.5 + 0.5)); for (let c = 0; c < 3; c++) sh[(j * W + i) * 3 + c] = l * (0.7 + 0.3 * d); }
  return { hs, col, sh };
}
const topng = () => { try { execFileSync('python3', ['-c', `import glob,os,PIL.Image as I\nfor f in glob.glob('${OUT}/**/*.ppm', recursive=True):\n I.open(f).save(f[:-4]+'.png')\n os.remove(f)`]); } catch { console.log('(no PIL: left as .ppm)'); } };
if (sheet) {
  const want = { earth: +arg('--earth', 8), rocky: +arg('--rocky', 4), icy: +arg('--icy', 2), hot: +arg('--hot', 2) }, list = scanWorlds(want), stats = [], cnt = {};
  fs.mkdirSync(`${OUT}/seeds`, { recursive: true });
  for (const g of list) {
    const n = (cnt[g.kind] = (cnt[g.kind] || 0) + 1), name = `${g.kind}-${n}`, t0 = performance.now(), r = render(g.body), P = terrainFor(g.b, g.body.texSeed);
    let land = 0, rivers = 0, N = 0; for (const h of r.hs) { if (h > 0) land++; N++; }
    const sea = bodyTexture(g.b, g.body.texSeed).sea; let ice = 0, ll = 0;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const k = (j * W + i) * 3; if (r.col[k] > 205 && r.col[k + 1] > 210 && r.col[k + 2] > 215) ice++; }
    stats.push({ name, id: g.id, type: g.b.type, tempK: Math.round(g.b.tempK), radiusKm: Math.round(g.b.radiusKm), plates: P.plates.length, contPlates: P.plates.filter((p) => p.cont).length, landFrac: +(land / N).toFixed(3), whiteFrac: +(ice / N).toFixed(3), lakes: P.riv ? P.riv.lakes : 0, ms: Math.round(performance.now() - t0) });
    ppm(`${OUT}/seeds/${name}-color.ppm`, W, H, r.col); ppm(`${OUT}/seeds/${name}-shade.ppm`, W, H, r.sh);
    console.log(JSON.stringify(stats[stats.length - 1]));
  }
  fs.writeFileSync(`${OUT}/seeds.json`, JSON.stringify(stats, null, 1));
  topng();
  try { execFileSync('python3', ['-c', `
import json, PIL.Image as I, PIL.ImageDraw as D
S = json.load(open('${OUT}/seeds.json')); cols = 3; w, h = 360, 180; rows = (len(S) + cols - 1) // cols
im = I.new('RGB', (cols * w, rows * (h + 14)), (14, 16, 22)); d = D.Draw(im)
for n, s in enumerate(S):
  x, y = (n % cols) * w, (n // cols) * (h + 14); im.paste(I.open('${OUT}/seeds/%s-color.png' % s['name']).resize((w, h), I.LANCZOS), (x, y))
  d.text((x + 3, y + h + 1), '%s %s %dK land %.0f%% white %.0f%% plates %d/%d' % (s['name'], s['type'][:6], s['tempK'], s['landFrac']*100, s['whiteFrac']*100, s['contPlates'], s['plates']), fill=(220, 220, 220))
im.save('${OUT}/contact-sheet.png')`]); } catch (e) { console.log('(contact sheet needs python3 PIL)'); }
} else {
  const worlds = [['rocky', 'mw1:0.-1.-1.4', 'p4'], ['rocky-big', 'mw1:0.-1.-1.4', 'p3'], ['icy', 'mw1:0.-1.-1.4', 'p5'], ['metal', 'mw1:0.-1.-1.4', 'p0']], out = [];
  for (const [name, sid, bid] of worlds) { const sc = systemScene(seed, sid, data.space, 1e6); out.push([name, sc.byId[bid]]); }
  const e = scanWorlds({ earth: 1 })[0]; if (e) out.push(['earthlike', e.body]);
  for (const [name, b] of out) { const r = render(b); ppm(`${OUT}/${name}-${mode}-shade.ppm`, W, H, r.sh); ppm(`${OUT}/${name}-${mode}-color.ppm`, W, H, r.col); console.log(name, b.id, b.type, 'relief', b.relief.toFixed(2)); }
  topng();
}
