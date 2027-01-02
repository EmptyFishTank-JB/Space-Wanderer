// The oceans pack's pictures and numbers (docs/oceans/pack1/): dev/ocean-pack.html in headless Chromium on SwiftShader (a software card: the processor stands in for the card, so its times say what
// the work costs to emulate, not what a real card takes), or with --realgpu on the machine's own card (tools/browser-launch.mjs). Every near-sea shot prints the frame's syncs and readbacks.
//
//   node tools/ocean-pack-shots.mjs [shots|waves|times|all] [--out docs/oceans/pack1] [--realgpu]
//   node tools/ocean-pack-shots.mjs rework [--only calmDay,sunset] [--notimes] [--reps 5] [--out docs/oceans/rework] [--realgpu]   the rework's views (dev/ocean-rework-views.js), their frame times and the floating check
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { realGpu, loadChromium, launchOptions } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), what = args.find((a) => !a.startsWith('--')) || 'all';
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(ROOT, opt('--out', what === 'rework' ? 'docs/oceans/rework' : 'docs/oceans/pack1'));
const REPS = Math.max(1, Number(opt('--reps', 5)) || 5); // (frames timed a view: the median, p90, p99, the worst, frames over 16.7 ms)
const ONLY = opt('--only', '') ? opt('--only', '').split(',') : null;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.css': 'text/css', '.webp': 'image/webp', '.webmanifest': 'application/json' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const real = realGpu(args), chromium = await loadChromium(), browser = await chromium.launch(launchOptions(real));
const save = (name, url) => { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(url.split(',')[1], 'base64')); };
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
  page.on('pageerror', (e) => console.log('page error:', e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console:', m.text().slice(0, 600)); });
  await page.goto(`http://127.0.0.1:${srv.address().port}/dev/ocean-pack.html?renderer=gpu&gpusea=1&gpuground=1&gpufx=1${opt('--q', '')}`);
  await page.waitForFunction(() => window.oceanPackReady, null, { timeout: 600000 });
  if (what === 'rework') {
    const views = await page.evaluate(() => window.oceanPack.views), strips = {};
    for (const { name, strip } of views) {
      if (ONLY && !ONLY.includes(name) && !(strip && ONLY.includes(strip))) continue;
      const r = await page.evaluate((n) => window.oceanPack.look(n), name);
      if (strip) (strips[strip] ||= []).push(r.url); else save(name, r.url);
      const wx = r.wx ? `wx ${r.wx.kind} rain ${r.wx.rain} snow ${r.wx.snow}` : 'wx none';
      const under = r.under ? ` under ${r.under.depth} m` : '';
      console.log(name.padEnd(13), `syncs ${JSON.stringify(r.syncs)} readbacks ${r.readbacks} sea ${r.sea && (r.sea.ok ? 'ok' : r.sea.reason)} ${wx}${under}`);
      if (!args.includes('--notimes')) console.log(''.padEnd(13), 'frame time', JSON.stringify(await page.evaluate(([n, R]) => window.oceanPack.lookTime(n, { reps: R }), [name, REPS])));
    }
    // a strip's frames side by side, a third the size each (the surface crossed)
    for (const [name, urls] of Object.entries(strips)) {
      save(name, await page.evaluate(async (U) => {
        const ims = await Promise.all(U.map((u) => new Promise((ok) => { const im = new Image(); im.onload = () => ok(im); im.src = u; })));
        const w = ims[0].width / 3, h = ims[0].height / 3, c = Object.assign(document.createElement('canvas'), { width: w * ims.length + 2 * (ims.length - 1), height: h }), g = c.getContext('2d');
        g.imageSmoothingEnabled = false; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
        ims.forEach((im, i) => g.drawImage(im, i * (w + 2), 0, w, h));
        return c.toDataURL('image/png');
      }, urls));
    }
    if (!ONLY || ONLY.includes('float')) {
      const F = await page.evaluate(() => window.oceanPack.floating());
      save('float', F.urls[0]);
      console.log('floating'.padEnd(13), JSON.stringify(F.rows.map((r) => ({ syncs: r.syncs, readbacks: r.readbacks }))));
    }
  }
  if (what === 'waves' || what === 'all') {
    for (const name of ['seaDay', 'stormSea']) console.log('card waves vs processor', name, JSON.stringify(await page.evaluate((n) => window.oceanPack.waves(n), name)));
  }
  if (what === 'shots' || what === 'all') {
    for (const [name, file] of [['stormSea', 'storm-sea-close'], ['stormAir', 'storm-air'], ['seaDay', 'sea-day'], ['coastReef', 'coast-reef'], ['coastBeach', 'coast-beach']]) {
      const r = await page.evaluate((n) => window.oceanPack.render(n, {}), name);
      save(file, r.url);
      console.log(file.padEnd(16), `syncs ${JSON.stringify(r.syncs)} readbacks ${r.readbacks} sea ${r.sea && (r.sea.ok ? `ok ${r.sea.draws} draws ${(r.sea.bytes / 1024).toFixed(0)} KB up` : r.sea.reason)}`);
    }
  }
  if (what === 'pack' || what === 'all') {
    const F = await page.evaluate(() => window.oceanPack.floating());
    F.urls.forEach((u, i) => save(`float-${i + 1}`, u));
    console.log('floating', JSON.stringify(F.rows));
    const S = await page.evaluate(() => window.oceanPack.splash()); save('splash', S.url); console.log('splash', `syncs ${JSON.stringify(S.syncs)} readbacks ${S.readbacks}`);
    const B = await page.evaluate(() => window.oceanPack.beetle()); save('beetle-wading', B.url); console.log('beetle', `depth ${B.depth} m, ${B.offshore} m offshore, the flight's surface ${B.surface} m, the rover at ${B.pos} m, syncs ${JSON.stringify(B.syncs)} readbacks ${B.readbacks}`);
    for (const before of [true, false]) { const r = await page.evaluate((b) => window.oceanPack.shoreShot(b), before); save(before ? 'shore-before' : 'shore-after', r.url); console.log(before ? 'shore before' : 'shore after', `the floor's depth 100/300/700 m out (the sea's own, the same for both pictures): ${JSON.stringify(r.depthAt)} syncs ${JSON.stringify(r.syncs)}`); }
  }
  if (what === 'times' || what === 'all') {
    for (const name of ['seaDay', 'stormSea']) console.log('frame time', name, JSON.stringify(await page.evaluate((n) => window.oceanPack.time(n, {}), name)));
  }
} finally { await browser.close(); srv.close(); }
