// The shots of Nyxar's lakes and Kelvaris's leads (docs/worlds/kelvaris-nyxar/liquids/): dev/kn-liquids.html in headless Chromium on SwiftShader (a software card: its times say what the work costs to
// emulate, not what a real card takes), or with --realgpu on the machine's own card (tools/browser-launch.mjs). Every shot prints the frame's syncs and readbacks and whether the lakes' pass ran.
//
//   node tools/kn-liquids-shots.mjs [name ...] [--times] [--out docs/worlds/kelvaris-nyxar/liquids] [--realgpu] [--scale 1]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { realGpu, loadChromium, launchOptions } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(ROOT, opt('--out', 'docs/worlds/kelvaris-nyxar/liquids')), SCALE = Number(opt('--scale', '1'));
const times = args.includes('--times');
const names = args.filter((a, i) => !a.startsWith('--') && !['--out', '--scale'].includes(args[i - 1]));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.css': 'text/css', '.webp': 'image/webp', '.webmanifest': 'application/json' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const real = realGpu(args), chromium = await loadChromium(), browser = await chromium.launch(launchOptions(real));
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
  page.on('pageerror', (e) => console.log('page error:', e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console:', m.text().slice(0, 900)); });
  await page.goto(`http://127.0.0.1:${srv.address().port}/dev/kn-liquids.html?renderer=gpu&gpusea=1&gpuground=1&gpufx=1`);
  await page.waitForFunction(() => window.knReady, null, { timeout: 600000 });
  const list = names.length ? names : await page.evaluate(() => window.knLiquids.names);
  fs.mkdirSync(OUT, { recursive: true });
  for (const name of list) {
    if (times) { console.log(name.padEnd(20), 'ms with and without the lakes pass', JSON.stringify(await page.evaluate(([n, s]) => window.knLiquids.time(n, { s }), [name, SCALE]))); continue; }
    const r = await page.evaluate(([n, s]) => window.knLiquids.render(n, { s }), [name, SCALE]);
    fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(r.url.split(',')[1], 'base64'));
    console.log(name.padEnd(20), `${r.ms} ms, sun ${r.sunDeg} deg, ground ${r.ground}, syncs ${JSON.stringify(r.syncs)} readbacks ${r.readbacks} lakes ${JSON.stringify(r.lakes)}`);
  }
} finally { await browser.close(); srv.close(); }
