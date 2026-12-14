// The system map's 3D screenshots (docs/orrery-3d/, docs/mirror-fix/): the 3D orrery on Sol, a red dwarf, a pulsar, a black hole
// and a panned view with the center cursor; a world's close-up panned; a settlement's own view. At 3x (the 320x180 map scaled up whole).
//
//   node tools/orrery3d-shots.mjs [--tag before|after] [--root DIR] [--only name,name]
//
// --root: serve another checkout (the old drawing, for the "before" shots: the harness's calls are the same in both). Playwright from
// $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const tag = opt('--tag', 'after'), ROOT = path.resolve(opt('--root', HERE)), only = opt('--only', null);
const OUT = path.join(HERE, 'docs', opt('--out', 'orrery-3d'));
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${srv.address().port}`;
const AU = 149597870.7;
const ORR = { mode: 'orrery3d' };
const SHOTS = JSON.parse(fs.readFileSync(path.join(HERE, 'tools', 'orrery3d-shots.json'), 'utf8')).map((s) => ({ ...s, AU }));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const p = await (await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: 3 })).newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text()); });
  await p.goto(`${base}/dev/sysmap-shot.html`);
  await p.waitForFunction(() => window.shotReady, null, { timeout: 90000 });
  fs.mkdirSync(OUT, { recursive: true });
  for (const s of SHOTS) {
    if (only && !only.split(',').includes(s.name)) continue;
    const o = JSON.parse(JSON.stringify(s.o).replace(/"(-?[\d.e+-]+)AU"/g, (_, v) => String(+v * AU)));
    const r = await p.evaluate((o) => window.sysmapShot(o), o);
    if (s.log) console.log(s.name, JSON.stringify(r).slice(0, 2500));
    const file = path.join(OUT, `${s.name}-${tag}-3x.png`);
    await p.locator('#c').screenshot({ path: file });
    console.log(path.relative(HERE, file));
  }
} finally { await browser.close(); srv.close(); }
