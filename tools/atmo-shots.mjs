// The air's forward scattering, in pictures (docs/forward-scatter): the menu's eclipse, Earth lit from behind, Mars's dust toward
// the sun, and the ground under a low sun, each as the processor draws it (and with the tag `after`, as the card draws it too:
// every pass on the card at once), at 1x and scaled up 3x (a pixel of the picture 3 x 3 of the file's), by dev/gpu-parity.html.
//   node tools/atmo-shots.mjs DIR before|after     into DIR: atmo-<scene>-<tag>[-gpu]_<1x|3x>.png
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const [dir, tag = 'after'] = process.argv.slice(2);
if (!dir) { console.log('usage: node tools/atmo-shots.mjs DIR before|after'); process.exit(1); }
const SCENES = { menuEclipse: 'eclipse', earthBacklit: 'earth-backlit', marsDusty: 'mars-dusty', earthLowSun: 'earth-low-sun' };
const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs';
const { chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.css': 'text/css', '.svg': 'image/svg+xml' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
fs.mkdirSync(dir, { recursive: true });
try {
  const p = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  p.on('pageerror', (e) => console.log(`page error: ${e.message}`));
  await p.goto(`http://127.0.0.1:${srv.address().port}/dev/gpu-parity.html`);
  await p.waitForFunction(() => window.parityOceanReady, null, { timeout: 120000 });
  // (before: the air as it was, none of the forward lobes: the model's amplitudes set to 0, which leaves every picture as it was)
  if (tag === 'before') await p.evaluate(async () => { const { AIR } = await import('/src/render/scatter.js'); Object.assign(AIR, { AUREOLE: 0, BACK: 0, SILVER: 0, HAZE: 0 }); });
  for (const [name, doc] of Object.entries(SCENES)) {
    for (const mode of tag === 'before' ? ['cpu'] : ['cpu', 'full']) for (const k of [1, 3]) {
      const id = await p.evaluate(([n, m, k]) => window.parityOcean.oceanPicture(n, 1, m, k), [name, mode, k]);
      const { w, h } = await p.evaluate((id) => window.parityOcean.oceanAlone(id), id);
      await p.screenshot({ path: path.join(dir, `atmo-${doc}-${tag}${mode === 'full' ? '-gpu' : ''}_${k}x.png`), clip: { x: 0, y: 0, width: w, height: h } });
    }
  }
  console.log(`pictures in ${dir}`);
} finally { await browser.close(); srv.close(); }
