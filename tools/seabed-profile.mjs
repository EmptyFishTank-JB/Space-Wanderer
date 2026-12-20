// The seabed's depth along a line from a coast to the deep ocean, a PNG chart (world3d.js bedDepthM: the plates' own floor on a living world, a made one on a water world; the sea's level is the line at the top).
//   node tools/seabed-profile.mjs [--out docs/worlds/near/seabed/depth-profile.png] [--km 450]
// The line runs seaward from the first coast found on each world (the same finder as tools/seabed-shots.mjs: a sunlit coast), land drawn as the relief() there, water as the floor under it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { data } from '../tests/helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, atLatLon, v3, relief, wetAt, bedDepthM, floorAt } from '../src/flight/world3d.js';
import { coastToBody } from '../src/flight/coast.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'worlds', 'near', 'seabed', 'depth-profile.png'))), KM = Number(opt('--km', 450));

const worlds = [];
for (const [name, sys, id] of [['earth1', 'mw1:-1.-7.3.2', 'p4'], ['earth2', 'mw1:6.-4.6.4', 'p2']]) worlds.push({ name, body: systemScene(MW1_SEED, sys, data.space, 0).byId[id] });
{ const at = mavisAt(MW1_SEED, data.space), sc = systemScene(MW1_SEED, at.systemId, data.space, 0); worlds.push({ name: 'damian (water world)', body: sc.bodies.find((b) => b.b && b.b.authored === 'damian'), coast: true }); }

const series = worlds.map(({ name, body, coast }) => {
  const mv = (n, t, d) => v3.norm(v3.add(v3.mul(n, Math.cos(d / body.R)), v3.mul(t, Math.sin(d / body.R))));
  let path0 = null;
  if (coast) path0 = (s) => coastToBody(body, s * 1000, 0); // (Damian's reef: east from its middle)
  else {
    for (let li = 0; li < 28 && !path0; li++) for (let k = 0; k < 360 && !path0; k++) {
      const n = atLatLon(body, [0.35, 0.2, 0.5, 0.05, -0.15, 0.7, -0.35, 0.85, -0.55][li % 9] + Math.floor(li / 9) * 0.013, (k / 360) * Math.PI * 2);
      if (wetAt(body, n)) continue;
      const east = v3.norm(v3.cross([0, 1, 0], n));
      for (let a = 0; a < 8 && !path0; a++) {
        const t = v3.norm(v3.add(v3.mul(east, Math.cos(a * 0.785)), v3.mul(v3.cross(n, east), Math.sin(a * 0.785))));
        if (!wetAt(body, mv(n, t, 40))) continue;
        let lo = 0, hi = 40; for (let q = 0; q < 14; q++) { const m = (lo + hi) / 2; if (wetAt(body, mv(n, t, m))) hi = m; else lo = m; }
        if (lo < 12) continue;
        const o = mv(n, t, lo - 9), head = v3.norm(v3.sub(t, v3.mul(o, v3.dot(t, o))));
        path0 = (s) => mv(o, head, 9 + s);
      }
    }
  }
  const pts = [];
  for (let s = coast ? 0 : -9; s <= KM; s += KM / 600) { const q = path0(s); pts.push([s, floorAt(body, q) * 1000, wetAt(body, q)]); }
  return { name, relief: body.relief, pts };
});

let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright'); process.exit(0); }
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
await page.setContent('<canvas id=c width=1200 height=900></canvas>');
await page.evaluate(([series, KM]) => {
  const c = document.getElementById('c'), g = c.getContext('2d');
  g.fillStyle = '#0d1520'; g.fillRect(0, 0, 1200, 900);
  g.font = '15px sans-serif'; g.fillStyle = '#dfe8f2'; g.fillText(`Seabed depth along a line from the coast to the deep ocean (meters under the sea's level, ${KM} km; land is above the line)`, 24, 28);
  const cols = ['#4fb3ff', '#ffb454', '#7be08a'];
  series.forEach((S, i) => {
    const top = 56 + i * 280, H = 230, L = 70, Wd = 1090, ys = S.pts.map((p) => p[1]), lo = Math.min(-1000, Math.min(...ys)), hi = Math.max(300, Math.max(...ys));
    const X = (s) => L + ((s + 9) / (KM + 9)) * Wd, Y = (m) => top + ((hi - m) / (hi - lo)) * H;
    g.fillStyle = '#16212f'; g.fillRect(L, top, Wd, H);
    g.strokeStyle = '#2a3a4f'; g.fillStyle = '#8aa0b8'; g.font = '12px sans-serif';
    const step = (hi - lo) > 6000 ? 2000 : (hi - lo) > 3000 ? 1000 : 500;
    for (let m = Math.ceil(lo / step) * step; m <= hi; m += step) { g.beginPath(); g.moveTo(L, Y(m)); g.lineTo(L + Wd, Y(m)); g.stroke(); g.fillText(`${m} m`, 8, Y(m) + 4); }
    for (let s = 0; s <= KM; s += 50) { g.beginPath(); g.moveTo(X(s), top); g.lineTo(X(s), top + H); g.stroke(); g.fillText(`${s} km`, X(s) - 14, top + H + 16); }
    g.strokeStyle = '#7fd4ff'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(L, Y(0)); g.lineTo(L + Wd, Y(0)); g.stroke();
    g.fillStyle = cols[i] + '55'; g.strokeStyle = cols[i]; g.lineWidth = 2; g.beginPath();
    S.pts.forEach(([s, m], k) => { if (k === 0) g.moveTo(X(s), Y(m)); else g.lineTo(X(s), Y(m)); });
    g.stroke(); g.lineTo(X(S.pts[S.pts.length - 1][0]), top + H); g.lineTo(X(S.pts[0][0]), top + H); g.closePath(); g.fill();
    g.fillStyle = '#dfe8f2'; g.font = '14px sans-serif'; g.fillText(`${S.name}   (relief ${S.relief.toFixed(1)} km)`, L + 8, top + 18);
    g.fillStyle = '#7fd4ff'; g.fillText('sea level', L + Wd - 66, Y(0) - 5);
  });
}, [series, KM]);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
await page.screenshot({ path: OUT });
await browser.close();
for (const S of series) { const w = S.pts.filter((p) => p[2]).map((p) => -p[1]); console.log(S.name, 'water points', w.length, 'depth m min/max', Math.round(Math.min(...w)), Math.round(Math.max(...w))); }
console.log(path.relative(ROOT, OUT));
