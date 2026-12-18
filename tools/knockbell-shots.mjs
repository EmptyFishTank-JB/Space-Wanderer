// The Knockbell's screenshots (docs/fauna/knockbell/): dev/knockbell.html in headless Chromium (Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright),
// the models' pass on the card (swiftshader here: the card path, zero readbacks of its own), 3x render scale.
//
//   node tools/knockbell-shots.mjs            all four: open, shut, mid-knock, group
//   node tools/knockbell-shots.mjs mid        named ones; --out DIR changes where they go
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), oi = args.indexOf('--out'), OUT = oi >= 0 ? path.resolve(args[oi + 1]) : path.join(ROOT, 'docs', 'fauna', 'knockbell');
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
  for (const name of names.length ? names : Object.keys(SHOTS)) {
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
