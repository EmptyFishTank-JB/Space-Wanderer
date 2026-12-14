// The HUD compass, photographed: the dashboard drawn by the game's own hud.js on a 320x180 canvas in headless Chromium
// (Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright), with the target dead behind, behind and
// left, and ahead. Writes docs/hud-compass/<name>-<state>-3x.png (deviceScaleFactor 3, nearest-neighbor).
//
//   node tools/hud-compass-shots.mjs after                 this tree's hud.js
//   node tools/hud-compass-shots.mjs before <dir>          a tree to photograph as "before" (e.g. a git archive of the old commit)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const [name = 'after', dir] = process.argv.slice(2), TREE = dir ? path.resolve(dir) : ROOT, OUT = path.join(ROOT, 'docs', 'hud-compass');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const PAGE = `<!doctype html><meta charset=utf-8><style>html,body{margin:0;background:#05070d}canvas{display:block;width:320px;height:180px;image-rendering:pixelated}</style><canvas id=c width=320 height=180></canvas>
<script type=module>
import { dashboard } from '/src/flight/hud.js';
const unit = (deg) => [Math.cos(deg * Math.PI / 180), Math.sin(deg * Math.PI / 180), 0]; // azimuth to the right of the nose (+x), level
window.shot = (az) => {
  const cv = document.getElementById('c'), ctx = cv.getContext('2d');
  ctx.fillStyle = '#05070d'; ctx.fillRect(0, 0, 320, 180);
  const cam = { p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] };
  const c = { kind: 'ship', mode: 'normal', ...cam, v: [0, 0, 0], spec: { vmax: 0.2 }, throttle: 0.4, pips: [4, 4, 4], shield: 1, hull: 1, fuel: 0.8, heat: 0.1 };
  const p = unit(az).map((x) => x * 20);
  dashboard(ctx, { cam, blips: [{ p, c: [255, 200, 130] }], radarK: 1 }, c, { name: 'Target', kind: 'station', kindLabel: 'Station', p }, [0, 0, 0], 0);
};
window.ready = true;
</script>`;
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (u === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
  const file = path.join(TREE, u);
  if (!file.startsWith(TREE)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch();
try {
  fs.mkdirSync(OUT, { recursive: true });
  for (const [state, az] of [['behind', 180], ['behind-left', -160], ['ahead', 0]]) {
    const page = await (await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: 3 })).newPage();
    page.on('pageerror', (e) => console.log('page error:', e.message));
    await page.goto(`http://127.0.0.1:${srv.address().port}/`);
    await page.waitForFunction(() => window.ready, null, { timeout: 30000 });
    await page.evaluate((a) => window.shot(a), az);
    const file = path.join(OUT, `${name}-${state}-3x.png`);
    await page.locator('#c').screenshot({ path: file });
    console.log(path.relative(ROOT, file));
    await page.close();
  }
} finally { await browser.close(); srv.close(); }
