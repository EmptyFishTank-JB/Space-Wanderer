// The HUD concept mockups, photographed: dev/hud-concepts.html in headless Chromium (Playwright from $PLAYWRIGHT or
// /opt/node-tools/node_modules/playwright), the game's own flight renderer, gfx functions and font. Writes docs/hud-concepts/<name>.png.
//
//   node tools/hud-concepts-shots.mjs                       every concept, scene and size the write-up shows
//   node tools/hud-concepts-shots.mjs console:flight        one: concept:scene[:res[:hold]]  (res 320 = the 320x180 picture at 3x, 1080 = a 1920x1080 screen)
//   --out DIR changes where the pictures go (default docs/hud-concepts)
//   --probe prints the page's scene numbers (for building the states) instead of taking pictures
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), oi = args.indexOf('--out'), OUT = oi >= 0 ? path.resolve(args[oi + 1]) : path.join(ROOT, 'docs', 'hud-concepts');
const probe = args.includes('--probe');
const rest = args.filter((a, i) => !a.startsWith('--') && (oi < 0 || i !== oi + 1));
const ALL = [];
for (const c of ['current', 'console', 'visor', 'cluster', 'halo']) {
  for (const s of ['flight', 'combat', 'cruise']) ALL.push(`${c}:${s}:320`);
  if (c === 'current') ALL.push('current:combat:1080');
  if (c !== 'current') { ALL.push(`${c}:combat:1080`, `${c}:cruise:1080`, `${c}:flight:320:hold`); }
}
const specs = rest.length ? rest : ALL;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  fs.mkdirSync(OUT, { recursive: true });
  for (const spec of specs) {
    const [concept, scene, res = '320', hold] = spec.split(':');
    const [w, h] = res === '1080' ? [1920, 1080] : [960, 540];
    const page = await (await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 })).newPage();
    page.on('pageerror', (e) => console.log('page error:', e.message));
    page.on('console', (m) => { if (m.type() === 'error' || probe) console.log('console:', m.text()); });
    await page.goto(`${base}/dev/hud-concepts.html?concept=${concept}&scene=${scene}&res=${res}&hold=${hold ? 1 : 0}&shot=1`);
    await page.waitForFunction(() => window.hudReady || window.hudError, null, { timeout: 180000 });
    const err = await page.evaluate(() => window.hudError);
    if (err) { console.log(`${spec}: ${err}`); await page.close(); continue; }
    if (!probe) {
      const name = `${concept}-${scene}${res === '1080' ? '-1080p' : ''}${hold ? '-hold' : ''}.png`, file = path.join(OUT, name);
      await page.locator('#c').screenshot({ path: file });
      console.log(path.relative(ROOT, file));
    }
    await page.close();
  }
} finally { await browser.close(); srv.close(); }
