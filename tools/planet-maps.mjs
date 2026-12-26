// The planet generator's maps (terrain version 4, docs/terrain/planet/): for each world an equirectangular sheet of its plates and boundaries, the crust's age, the heights, the temperature, the rain
// with the winds, the biomes and the map the game paints, plus the numbers (what the generator cost, the biomes' shares).
//   node tools/planet-maps.mjs [--worlds name:system:body,...] [--out docs/terrain/planet/maps] [--w 384] [--keep-panels]
// Node only (no browser). The sheets need python3 with PIL for the labels; the panels are written as PNGs either way.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { encodePng } from './png.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'terrain', 'planet', 'maps'))), W = +opt('--w', 384), H = W / 2;
export const PLANET_WORLDS = 'earth2:mw1:-1.-7.3.2:p4,earth3:mw1:6.-4.6.4:p2,earth5:mw1:0.-6.-2.3:p2,earth6:mw1:-3.3.-7.2:p2,earth7:mw1:9.-5.-3.4:p5,rocky2:mw1:4.-7.1.3:p1';
const WORLDS = opt('--worlds', PLANET_WORLDS).split(',').map((s) => { const [name, ...r] = s.split(':'); return { name, body: r.pop(), system: r.join(':') }; });

const { MW1_SEED } = await import('../src/space/world.js');
const { systemScene, terrainOf } = await import('../src/flight/world3d.js');
const { data } = await import('../tests/helpers.mjs');
const { setDefaultVersion } = await import('../src/flight/terrain-version.js');
const { terrainUnit, crustAt, reliefKmOf, OCEAN_MYR } = await import('../src/flight/terrain.js');
const { climateOf, climateHere, BIOMES } = await import('../src/flight/planet-climate.js');
const { bodyTexture, TEX_W, TEX_H } = await import('../src/render/celestial.js');

fs.mkdirSync(OUT, { recursive: true });
const ramp = (stops, t) => { t = Math.max(0, Math.min(1, t)); const x = t * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x)), f = x - i; return [0, 1, 2].map((c) => stops[i][c] + (stops[i + 1][c] - stops[i][c]) * f); };
const TEMP = [[40, 30, 120], [60, 110, 200], [150, 210, 230], [240, 240, 200], [240, 170, 60], [200, 50, 30], [110, 10, 20]];
const RAIN = [[120, 70, 30], [200, 160, 90], [230, 220, 150], [120, 190, 110], [40, 140, 120], [30, 80, 170], [40, 30, 120]];
const AGE = [[220, 40, 40], [240, 150, 60], [240, 230, 120], [110, 190, 200], [50, 90, 180], [30, 40, 110]];
const HYP = [[20, 40, 110], [60, 110, 190], [150, 200, 230], [70, 130, 70], [170, 170, 100], [150, 110, 80], [240, 240, 240]];
const dirOf = (i, j) => { const lat = (0.5 - (j + 0.5) / H) * Math.PI, lon = ((i + 0.5) / W) * Math.PI * 2, c = Math.cos(lat); return [c * Math.cos(lon), Math.sin(lat), c * Math.sin(lon)]; };
const stats = [];
for (const w of WORLDS) {
  setDefaultVersion(4);
  const sc = systemScene(MW1_SEED, w.system, data.space, 0), body = sc.byId[w.body];
  if (!body) { console.log(`${w.name}: no body ${w.body} in ${w.system}`); setDefaultVersion(null); continue; }
  const b = body.b, t0 = performance.now(), P = terrainOf(body), tP = performance.now() - t0;
  if (!P || !P.pg) { console.log(`${w.name}: not a planet generator world`); setDefaultVersion(null); continue; }
  const t1 = performance.now(); for (let f = 0; f < 6; f++) terrainUnit(P, [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]][f], false); const tF = performance.now() - t1;
  const t2 = performance.now(), C = climateOf(P, b), tC = performance.now() - t2;
  const t3 = performance.now(), tex = bodyTexture(b, body.texSeed), tT = performance.now() - t3;
  const relKm = reliefKmOf(b), N = W * H, panels = {};
  for (const k of ['plates', 'age', 'height', 'temp', 'rain', 'biome', 'map']) panels[k] = new Uint8Array(N * 4).fill(255);
  const plateCol = P.plates.map((p, i) => { const h = (i * 0.6180339) % 1, base = p.cont ? [150, 130, 90] : [70, 100, 150]; return base.map((v, c) => Math.max(0, Math.min(255, v + 60 * Math.sin(6.283 * (h + c / 3))))); });
  const bio = new Array(BIOMES.length).fill(0), hs = new Float32Array(N), plateId = new Int32Array(N);
  let landW = 0, totW = 0;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i, d = dirOf(i, j), u = terrainUnit(P, d, false), cr = crustAt(P, d), wt = Math.cos((0.5 - (j + 0.5) / H) * Math.PI);
    hs[k] = u; plateId[k] = cr.plate; totW += wt;
    const set = (name, c) => { panels[name][k * 4] = c[0]; panels[name][k * 4 + 1] = c[1]; panels[name][k * 4 + 2] = c[2]; };
    let pc = plateCol[cr.plate];
    if (cr.d < 0.012 && cr.boundary) pc = cr.boundary === 'closing' ? [230, 40, 40] : cr.boundary === 'opening' ? [40, 230, 230] : [250, 220, 40];
    set('plates', u < 0 ? pc.map((v) => v * 0.75) : pc);
    set('age', cr.cont ? ramp([[90, 80, 70], [170, 160, 150]], cr.ageMyr / 3500) : ramp(AGE, cr.ageMyr / OCEAN_MYR));
    set('height', ramp(HYP, u < 0 ? 0.5 + u * 0.6 : 0.5 + u * 0.55));
    if (C) {
      const q = climateHere(C, d, Math.max(0, u) * relKm);
      set('temp', ramp(TEMP, ((u < 0 ? q.tSea : q.T) + 40) / 80));
      set('rain', ramp(RAIN, Math.log10(Math.max(10, q.rain)) / 3.6 - 0.25).map((v) => (u < 0 ? v * 0.55 : v)));
      set('biome', u < 0 ? [26, 40, 70] : BIOMES[q.biome].c);
      if (u >= 0) { bio[q.biome] += wt; landW += wt; }
    }
    const fu = ((i + 0.5) / W) * TEX_W - 0.5, fv = Math.max(0, Math.min(TEX_H - 1, (1 - (j + 0.5) / H) * (TEX_H - 1))), i0 = Math.floor(fu), j0 = Math.min(TEX_H - 2, Math.floor(fv)), a = fu - i0, c = fv - j0;
    set('map', [0, 1, 2].map((ch) => { const g = (jj, ii) => tex.data[(jj * TEX_W + ((ii + TEX_W) % TEX_W)) * 3 + ch]; return (g(j0, i0) * (1 - a) + g(j0, i0 + 1) * a) * (1 - c) + (g(j0 + 1, i0) * (1 - a) + g(j0 + 1, i0 + 1) * a) * c; }));
  }
  // the coasts drawn dark on the climate's panels; hillshade over the height panel; the winds as short strokes on the rain panel
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const k = j * W + i, e = j * W + ((i + 1) % W), s = Math.min(H - 1, j + 1) * W + i; if ((hs[k] < 0) !== (hs[e] < 0) || (hs[k] < 0) !== (hs[s] < 0)) for (const name of ['temp', 'rain', 'age']) { panels[name][k * 4] = panels[name][k * 4 + 1] = panels[name][k * 4 + 2] = 20; } }
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const k = j * W + i, l = 1 + Math.max(-0.4, Math.min(0.4, (hs[k] - hs[j * W + ((i + 1) % W)] + hs[k] - hs[Math.min(H - 1, j + 1) * W + i]) * 25)); for (let c = 0; c < 3; c++) panels.height[k * 4 + c] = Math.max(0, Math.min(255, panels.height[k * 4 + c] * l)); }
  if (C) for (let j = 8; j < H; j += 16) for (let i = 8; i < W; i += 16) {
    const q = climateHere(C, dirOf(i, j), 0), sp = Math.hypot(q.wu, q.wv) || 1;
    for (let t = 0; t <= 7; t++) { const x = Math.round(i + (q.wu / sp) * t), y = Math.round(j - (q.wv / sp) * t); if (x < 0 || y < 0 || x >= W || y >= H) continue; const k = y * W + x; panels.rain[k * 4] = panels.rain[k * 4 + 1] = panels.rain[k * 4 + 2] = t > 5 ? 0 : 255; }
  }
  const dir = path.join(OUT, w.name); fs.mkdirSync(dir, { recursive: true });
  for (const [k, px] of Object.entries(panels)) fs.writeFileSync(path.join(dir, `${k}.png`), encodePng({ w: W, h: H, data: px }));
  const shares = Object.fromEntries(BIOMES.map((B, i) => [B.name, landW ? +((100 * bio[i]) / landW).toFixed(1) : 0]).filter(([, v]) => v > 0));
  const row = { name: w.name, system: w.system, body: w.body, type: b.type, tempK: Math.round(b.tempK || 0), radiusKm: Math.round(b.radiusKm), plates: P.plates.length, landPct: C ? +((100 * landW) / totW).toFixed(1) : null, ms: { plates: +tP.toFixed(0), faces: +tF.toFixed(0), climate: +tC.toFixed(0), climateOwn: C ? +C.ms.toFixed(0) : 0, map: +tT.toFixed(0) }, biomes: shares };
  stats.push(row); console.log(JSON.stringify(row));
  setDefaultVersion(null);
}
fs.writeFileSync(path.join(OUT, 'maps.json'), JSON.stringify(stats, null, 1));
try {
  execFileSync('python3', ['-c', `
import json, PIL.Image as I, PIL.ImageDraw as D
S = json.load(open(${JSON.stringify(path.join(OUT, 'maps.json'))})); out = ${JSON.stringify(OUT)}; w, h = ${W}, ${H}
names = [('plates', 'PLATES (red closing, cyan opening, yellow sliding)'), ('age', 'CRUST AGE (sea floor red young to blue old)'), ('height', 'HEIGHT'), ('temp', 'TEMPERATURE AT THE GROUND (-40 to 40 C)'), ('rain', 'RAIN (10 mm to 4 m a year) AND WINDS'), ('biome', 'BIOMES'), ('map', 'THE MAP THE GAME PAINTS')]
for s in S:
  im = I.new('RGB', (2 * w + 12, 4 * (h + 18) + 40), (14, 16, 22)); d = D.Draw(im)
  d.text((6, 4), '%s  %s %s  %s %dK  R %d km  %d plates%s' % (s['name'], s['system'], s['body'], s['type'], s['tempK'], s['radiusKm'], s['plates'], '  land %.0f%%' % s['landPct'] if s['landPct'] is not None else '  no seas: no climate'), fill=(230, 230, 230))
  d.text((6, 18), ', '.join('%s %.0f%%' % (k, v) for k, v in s['biomes'].items() if v >= 1)[:180], fill=(200, 200, 200))
  for n, (k, label) in enumerate(names):
    x, y = (n % 2) * (w + 12), 40 + (n // 2) * (h + 18)
    im.paste(I.open('%s/%s/%s.png' % (out, s['name'], k)).convert('RGB'), (x, y + 14)); d.text((x + 4, y + 1), label, fill=(220, 220, 220))
  x, y = w + 12, 40 + 3 * (h + 18) + 14
  bi = ${JSON.stringify(BIOMES.map((B) => [B.name, B.c]))}
  for m, (nm, c) in enumerate(bi):
    yy = y + m * 13; d.rectangle((x + 4, yy, x + 14, yy + 9), fill=tuple(c)); d.text((x + 20, yy - 1), nm, fill=(220, 220, 220))
  im.save('%s/sheet-%s.png' % (out, s['name']))
`]);
  if (!args.includes('--keep-panels')) for (const w of stats) fs.rmSync(path.join(OUT, w.name), { recursive: true, force: true }); // (the sheets hold them all)
} catch (e) { console.log('(the sheets need python3 with PIL)', String(e.message).slice(0, 200)); }
