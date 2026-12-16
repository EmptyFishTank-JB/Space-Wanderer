// Resale, photographed in the real game (see tools/outfitting-shots.mjs for how): the STORAGE folder at two stations with the same
// six modules stored, the SELL rows showing what each station pays, and the line that says why. Writes docs/outfitting/
// 11-resale-<system>.png for each station.
//
//   node tools/resale-shots.mjs                      the two stations below
//   node tools/resale-shots.mjs --out DIR --systems "mw1:0.-1.0.32,mw1:-1.0.0.11"
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'outfitting')));
// a Military and Extraction system at war, and a Tourism and Agriculture one, lightly policed
const SYSTEMS = opt('--systems', 'mw1:0.-1.0.32,mw1:-1.0.0.11').split(',');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
fs.mkdirSync(OUT, { recursive: true });
try {
  for (const sys of SYSTEMS) {
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('page error:', e.message));
    await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&credits=90000&racinghub=menu&system=${encodeURIComponent(sys)}`);
    await p.waitForFunction(() => window.__pilot && window.__pilot.dockMenu.a > 0.9, null, { timeout: 90000 });
    await p.waitForTimeout(500);
    const info = await p.evaluate(async () => {
      const pl = window.__pilot, d = pl.dockMenu;
      const { stow } = await import('/src/flight/storage.js'), pr = pl.profile;
      for (const id of ['burst:medium', 'beam:medium', 'cannon:medium', 'mining:small', 'chaff', 'ecm']) stow(pr, id, null); // (no port yet: it's adopted where the menu opens)
      d.sel = 4; pl.dockKey('choose');
      const { TABS } = await import('/src/flight/panels.js');
      const P = pl.panel; P.tab = TABS.indexOf('OUTFIT'); P.focus = 'list'; P.sel = 0; P.out = { path: ['storage'], stack: [0] };
      return { at: pl.session ? pl.session.at : null };
    });
    await p.waitForTimeout(900);
    const file = path.join(OUT, `11-resale-${sys.replace(/[^a-z0-9]+/gi, '-')}.png`);
    await p.screenshot({ path: file }); console.log(path.relative(ROOT, file), info.at || '');
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }
