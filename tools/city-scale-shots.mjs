// City scale: the street seen from the rover's cab, from outside, and on foot (dev/city-scale.html), in headless Chromium on a software card (SwiftShader).
//
//   node tools/city-scale-shots.mjs [--out docs/cities/scale] [--tag before|after] [shot names]   -> OUT/<shot>-<tag>.png
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs/cities/scale'))), TAG = opt('--tag', 'after');
const skip = new Set(['--out', '--tag']);
const names = args.filter((a, i) => !a.startsWith('--') && !skip.has(args[i - 1]));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
fs.mkdirSync(OUT, { recursive: true });
const out = {};
try {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 760 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(`console ${m.type()}:`, m.text()); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/dev/city-scale.html?renderer=gpu&gpuframe=1&gpuground=1`);
  await p.waitForFunction(() => window.cityScaleReady, null, { timeout: 120000 });
  const info = await p.evaluate(() => ({ decision: window.cityScale.decision, renderer: window.cityScale.renderer, names: window.cityScale.names, scale: window.cityScale.scale }));
  console.log(JSON.stringify(info));
  for (const name of names.length ? names : info.names) {
    await p.evaluate((n) => window.cityScale.run(n), name); // (twice: the first builds the tables)
    const r = await p.evaluate((n) => window.cityScale.run(n), name);
    await p.locator('#c').screenshot({ path: path.join(OUT, `${name}-${TAG}.png`) });
    out[name] = r; console.log(name, JSON.stringify(r));
  }
} finally { await browser.close(); srv.close(); }
