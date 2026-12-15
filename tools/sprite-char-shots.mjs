// Photographs dev/sprite-char.html (a sprite-set character in a small walk scene) at several camera yaws and pitches, each at 3x
// (960 x 540 for the 320 x 180 picture), in headless Chromium (Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright).
// Writes docs/sprite-chars/<name>.png.
//
//   node tools/sprite-char-shots.mjs [--out DIR] [--set ID]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'sprite-chars'))), SET = opt('--set', 'test-figure');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const exe = fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined;
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
fs.mkdirSync(OUT, { recursive: true });
// name: [camera yaw (the viewer's place round the world, degrees), pitch (its height angle over the figure's middle), the figure's facing, action, time]
const SHOTS = {
  'front-eye': [0, 0, 0, 'idle', 0.0], 'right-eye': [90, 0, 0, 'walk', 0.2], 'back-eye': [180, 0, 0, 'walk', 0.45], 'left-eye': [-90, 0, 0, 'walk', 0.7],
  'front-below': [20, -25, 0, 'idle', 0.0], 'quarter-30': [45, 30, 0, 'walk', 0.3], 'quarter-60': [-45, 60, 0, 'walk', 0.6], 'top-85': [135, 85, 0, 'walk', 0.15],
};
const page = await (await browser.newContext({ viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 1 })).newPage();
page.on('pageerror', (e) => console.log('page error:', e.message));
for (const [name, [az, elev, facing, action, t]] of Object.entries(SHOTS)) {
  await page.goto(`http://127.0.0.1:${srv.address().port}/dev/sprite-char.html?set=${SET}&az=${az}&elev=${elev}&facing=${facing}&action=${action}&t=${t}&still=1&dist=3.6`);
  await page.waitForFunction(() => window.rendered === true, null, { timeout: 15000 });
  await page.screenshot({ path: path.join(OUT, `${name}.png`), clip: { x: 0, y: 0, width: 1000, height: 1000 } });
  console.log('wrote', name);
}
await browser.close(); srv.close();
