// The descent's frame-to-frame differences as a small chart (tools/near-descent.mjs writes <world>-diff-<look>.json): before (--look old) and after (new) over the frames' heights, the heights where the
// finest ring's cell changes (ground.js baseCell) marked, and the spike over its neighbors' median printed. Needs Playwright (it draws on a canvas in a page).
//   node tools/near-chart.mjs [--dir docs/worlds/near/seamless] [--worlds earth1,rocky1,icy1] [--key mid|coarse|fine]
//   -> <dir>/<world>-diff-chart.png
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const DIR = path.resolve(opt('--dir', path.join(ROOT, 'docs', 'worlds', 'near', 'seamless'))), KEY = opt('--key', 'mid');
const WORLDS = opt('--worlds', 'earth1,rocky1,icy1').split(',');
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright'); process.exit(0); }
const browser = await chromium.launch(), page = await browser.newPage();
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
/** The worst spike: a frame's difference over the median of its three neighbors each side. */
const spikes = (d) => { let m = 0, at = 0; for (let i = 0; i < d.length; i++) { const nb = []; for (let k = Math.max(0, i - 3); k <= Math.min(d.length - 1, i + 3); k++) if (k !== i) nb.push(d[k]); const s = d[i] / Math.max(0.05, med(nb)); if (s > m) { m = s; at = i; } } return { ratio: +m.toFixed(2), at }; };
for (const w of WORLDS) {
  const get = (look) => { const f = path.join(DIR, `${w}-diff-${look}.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; };
  const old = get('old'), cur = get('new');
  if (!old && !cur) continue;
  const series = [['before (?seamless=0)', old, '#d9534f'], ['after', cur, '#4aa3df']].filter((x) => x[1]).map(([name, j, color]) => ({ name, color, d: j.diffs.map((x) => x[KEY]), alts: j.alts.slice(1) }));
  for (const s of series) s.spike = spikes(s.d);
  const png = await page.evaluate(async ([series, key]) => {
    const W = 900, H = 330, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
    g.fillStyle = '#10151c'; g.fillRect(0, 0, W, H);
    const L = 56, T = 28, R = 16, B = 52, pw = W - L - R, ph = H - T - B, n = Math.max(...series.map((s) => s.d.length)), top = Math.max(...series.flatMap((s) => s.d)) * 1.1;
    const X = (i) => L + (i / (n - 1)) * pw, Y = (v) => T + ph - (v / top) * ph;
    g.strokeStyle = '#2b3542'; g.fillStyle = '#9aa7b4'; g.font = '11px sans-serif'; g.lineWidth = 1;
    for (let k = 0; k <= 4; k++) { const v = (top * k) / 4, y = Y(v); g.beginPath(); g.moveTo(L, y); g.lineTo(W - R, y); g.stroke(); g.fillText(v.toFixed(1), 14, y + 4); }
    // (the heights where the finest ring's cell changes, as frames: the frames are log spaced over the heights)
    const a0 = series[0].alts[0], a1 = series[0].alts[series[0].alts.length - 1];
    for (let k = 1; k >= -8; k--) { const alt = (2 ** (k + 0.5)) / 0.06, f = Math.log(a0 / alt) / Math.log(a0 / a1); if (f < 0 || f > 1) continue; const x = L + f * pw; g.strokeStyle = '#4a5a2e'; g.setLineDash([3, 4]); g.beginPath(); g.moveTo(x, T); g.lineTo(x, T + ph); g.stroke(); g.setLineDash([]); }
    for (const s of series) {
      g.strokeStyle = s.color; g.lineWidth = 2; g.beginPath();
      s.d.forEach((v, i) => { const x = X(i), y = Y(v); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.stroke();
      const x = X(s.spike.at), y = Y(s.d[s.spike.at]); g.fillStyle = s.color; g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill();
    }
    g.fillStyle = '#d8dee6'; g.font = '13px sans-serif';
    series.forEach((s, i) => { g.fillStyle = s.color; g.fillRect(L + 4 + i * 450, 8, 14, 4); g.fillStyle = '#d8dee6'; g.fillText(`${s.name}: worst spike x${s.spike.ratio} over its neighbors`, L + 24 + i * 450, 14); });
    g.fillStyle = '#9aa7b4'; g.font = '11px sans-serif';
    for (let k = 0; k <= 6; k++) { const f = k / 6, alt = a0 * (a1 / a0) ** f, x = L + f * pw; g.fillText(alt >= 1 ? `${alt.toFixed(0)} km` : `${(alt * 1000).toFixed(alt < 0.02 ? 1 : 0)} m`, x - 16, T + ph + 16); }
    g.fillText(`mean absolute difference of the ${key === 'mid' ? '4-pixel blocks' : key === 'coarse' ? '16-pixel blocks' : 'pixels'}' luma, frame to the next; dotted: where the finest ring's cell changes`, L, H - 12);
    return c.toDataURL('image/png').split(',')[1];
  }, [series, KEY]);
  fs.writeFileSync(path.join(DIR, `${w}-diff-chart.png`), Buffer.from(png, 'base64'));
  console.log(w, series.map((s) => `${s.name}: spike x${s.spike.ratio} at frame ${s.spike.at} (${s.alts[s.spike.at]} km)`).join(' | '));
}
await browser.close();
