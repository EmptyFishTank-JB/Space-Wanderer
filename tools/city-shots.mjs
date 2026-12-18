// The city generator's pictures and numbers (dev/city-shots.html): Port Merrow on Tamsin at night from low flight, at dusk, by day, at street level, a sign close up (and an alien one, in its script and
// translated), and the world from orbit, taken in headless Chromium on a software card (SwiftShader: the picture and the counts are the game's, the times are the processor standing in for a card).
//
//   node tools/city-shots.mjs [--out docs/cities] [shot names]   (the life* shots, job 2: numbers-life.json)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs/cities')));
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
const rows = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 760 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(`console ${m.type()}:`, m.text()); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/dev/city-shots.html?renderer=gpu&gpuframe=1&gpuground=1`);
  await p.waitForFunction(() => window.cityShotsReady, null, { timeout: 120000 });
  const info = await p.evaluate(() => ({ decision: window.cityShots.decision, renderer: window.cityShots.renderer, names: window.cityShots.names, plan: window.cityShots.plan }));
  console.log(JSON.stringify(info));
  const want = args.filter((a) => !a.startsWith('--') && info.names.includes(a));
  for (const name of want.length ? want : info.names) {
    await p.evaluate((n) => window.cityShots.run(n), name); // (twice: the first builds the tables)
    const r = await p.evaluate((n) => window.cityShots.run(n), name);
    await p.locator('#c').screenshot({ path: path.join(OUT, `${name}.png`) });
    const ms = await p.evaluate((n) => window.cityShots.time(n, 5), name);
    const off = name === 'orbit' ? null : await p.evaluate((n) => window.cityShots.without(n, 5), name);
    const offLife = name.startsWith('life') ? await p.evaluate((n) => window.cityShots.withoutLife(n, 5), name) : null;
    const offLights = /^(lights|smog|haze|earth)/.test(name) ? await p.evaluate((n) => window.cityShots.withoutLights(n, 5), name) : null;
    const offStreets = name.startsWith('st') ? await p.evaluate((n) => window.cityShots.withoutStreets(n, 5), name) : null;
    rows.push({ name, ...r, median: ms, without: off, withoutLife: offLife, withoutLights: offLights, withoutStreets: offStreets });
    console.log(name, JSON.stringify({ streets: r.streets && { ok: r.streets.ok, ms: r.streets.ms, draws: r.streets.draws, tris: r.streets.tris, instances: r.streets.instances, dyn: r.streets.dyn, bytes: r.streets.bytes, cells: r.streets.cells }, withoutStreets: offStreets, lights: r.lights, smog: r.smog, syncs: r.syncs, ms: r.ms, median: ms, hour: r.hour, life: r.life, city: r.city, frame: r.frame, without: off, withoutLife: offLife, withoutLights: offLights, ground: r.ground, sunEl: r.sunEl }));
  }
} finally { await browser.close(); srv.close(); }
fs.writeFileSync(path.join(OUT, rows.length && rows.every((r) => r.name.startsWith('life')) ? 'numbers-life.json' : rows.length && rows.every((r) => /^(lights|smog|haze|earth)/.test(r.name)) ? 'numbers-lights.json' : rows.length && rows.every((r) => r.name.startsWith('st')) ? 'numbers-streets.json' : rows.length && rows.every((r) => r.name.startsWith('wx')) ? 'numbers-weather.json' : 'numbers.json'), `${JSON.stringify(rows, null, 1)}\n`);
