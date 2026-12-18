// The Knockbell's screenshots (docs/fauna/knockbell/): dev/knockbell.html in headless Chromium (Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright),
// the models' pass on the card (swiftshader here: the card path, zero readbacks of its own), 3x render scale.
//
//   node tools/knockbell-shots.mjs            all four: open, shut, mid-knock, group
//   node tools/knockbell-shots.mjs mid        named ones; --out DIR changes where they go
//   node tools/knockbell-shots.mjs --parity   the card's own skin against the processor's posed stream (`?skin=cpu`) at moments of the knock cycle: the pixels' difference, readbacks, bytes
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), oi = args.indexOf('--out'), OUT = oi >= 0 ? path.resolve(args[oi + 1]) : path.join(ROOT, 'docs', 'fauna', 'knockbell');
const PARITY = args.includes('--parity');
const names = args.filter((a, i) => !a.startsWith('--') && (oi < 0 || i !== oi + 1));
const SHOTS = { open: 'pose=open&t=3', shut: 'pose=shut&t=3', mid: 'pose=mid&seed=11&t=MID', group: 'pose=group&t=6' };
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
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  fs.mkdirSync(OUT, { recursive: true });
  // the middle of a knock: where a snap shut is half done (found by the page's own motion: the first creature's first pair's knock 1 + 0.06 s)
  const motion = await import(pathToFileURL(path.join(ROOT, 'src', 'fauna', 'knockbell-motion.js')).href);
  const t1 = motion.pairsAt(11, 40).find((p) => p > 30) ?? motion.pairsAt(11, 40)[0], mid = (t1 + 0.07).toFixed(3);
  if (PARITY) {
    // the moments: open and waving, mid-snap shut, shut, mid-snap open (overshooting), settled; each drawn by the card's skin and by the processor's stream
    const K2 = motion.KNOCK2_AT, moments = { open: t1 - 1.3, 'snap-shut': t1 + 0.07, shut: t1 + 0.6, 'snap-open': t1 + K2 + 0.07, settling: t1 + K2 + 0.4, waving: t1 + 5, group: 6 };
    let worst = 0;
    for (const [name, t] of Object.entries(moments)) {
      if (names.length && !names.includes(name)) continue;
      const shots = [];
      for (const mode of ['gpu', 'cpu']) {
        const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
        page.on('pageerror', (e) => console.log('page error:', e.message));
        await page.goto(`${base}/dev/knockbell.html?pose=${name === 'group' ? 'group' : 'mid'}&seed=11&t=${t.toFixed(3)}&scale=3&shot=1&skin=${mode}`);
        await page.waitForFunction(() => window.knockbellReady, null, { timeout: 180000 });
        const st = await page.evaluate(() => window.knockbellStats());
        shots.push({ mode, st, png: (await page.locator('#c').screenshot()).toString('base64') });
        if (mode === 'gpu') fs.writeFileSync(path.join(OUT, `knockbell-parity-${name}.png`), Buffer.from(shots[0].png, 'base64'));
        await page.close();
      }
      const page = await (await browser.newContext()).newPage();
      const d = await page.evaluate(async ([a, b]) => {
        const img = (s) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = `data:image/png;base64,${s}`; });
        const [A, B] = [await img(a), await img(b)], c = document.createElement('canvas'); c.width = A.width; c.height = A.height;
        const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(A, 0, 0); const da = x.getImageData(0, 0, c.width, c.height).data; x.drawImage(B, 0, 0); const db = x.getImageData(0, 0, c.width, c.height).data;
        let n = 0, big = 0, sum = 0, lit = 0;
        for (let i = 0; i < da.length; i += 4) { const e = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2])); if (e) { n++; sum += e; } if (e > 24) big++; if (da[i] + da[i + 1] + da[i + 2] > 60) lit++; }
        return { px: da.length / 4, lit, differ: n, big, mean: n ? sum / n : 0 };
      }, [shots[0].png, shots[1].png]);
      await page.close();
      worst = Math.max(worst, d.big / Math.max(1, d.lit));
      const [g, c] = [shots[0].st, shots[1].st];
      console.log(name.padEnd(10), `t=${t.toFixed(2)}`, JSON.stringify(d), 'readbacks gpu/cpu', g.scene && g.scene.readbacks, c.scene && c.scene.readbacks, 'draws gpu/cpu', g.scene && g.scene.draws, c.scene && c.scene.draws, 'bytes up (per frame) gpu/cpu', g.scene && g.scene.bytesUp, c.scene && c.scene.bytesUp, 'skin block bytes', g.scene && g.scene.skinBytes, 'ms', JSON.stringify(g.ms), JSON.stringify(c.ms));
    }
    console.log('worst share of lit pixels off by more than 24/255:', worst.toFixed(5));
    process.exitCode = 0;
  }
  for (const name of PARITY ? [] : names.length ? names : Object.keys(SHOTS)) {
    const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
    page.on('pageerror', (e) => console.log('page error:', e.message));
    page.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text()); });
    await page.goto(`${base}/dev/knockbell.html?${SHOTS[name].replace('MID', mid)}&scale=3&shot=1`);
    await page.waitForFunction(() => window.knockbellReady, null, { timeout: 180000 });
    const st = await page.evaluate(() => window.knockbellStats());
    const file = path.join(OUT, `knockbell-${name}.png`);
    await page.locator('#c').screenshot({ path: file });
    console.log(path.relative(ROOT, file), JSON.stringify({ path: st.decision.path, scene: st.scene && { instances: st.scene.instances, polys: st.scene.polys, ok: st.scene.ok, readbacks: st.scene.readbacks, uploads: st.scene.uploads }, ms: st.ms }));
    await page.close();
  }
} finally { await browser.close(); srv.close(); }
