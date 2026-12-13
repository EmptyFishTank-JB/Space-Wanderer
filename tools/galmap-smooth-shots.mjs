// The galaxy map's smooth unions and enclosed factions, photographed: dev/galmap-bubbles.html in headless Chromium (Playwright from $PLAYWRIGHT or
// /opt/node-tools/node_modules/playwright), the game's own drawGalaxy and drawBubbles. Each case of dev/galmap-cases.js SMOOTH_SHOTS (and a real view
// near Sol) is drawn twice, before (smooth: 0, the hard seams) and after (the default blend, render/bubbles3d.js BUBBLE_SMOOTH), by the processor at ray
// step 1 with the smooth unions marched exactly (smoothMode 'march': the card's own picture). Writes docs/galmap-markers/smooth-*.png at
// deviceScaleFactor 1 (the 320x180 raster itself) and *-3x.png (a 3x capture, cropped to the bubble for the made-up cases).
//
//   node tools/galmap-smooth-shots.mjs                      all the shots
//   node tools/galmap-smooth-shots.mjs peanut               those named (any part of the name)
//   node tools/galmap-smooth-shots.mjs --gpu                the card's picture instead (SwiftShader here)
//   node tools/galmap-smooth-shots.mjs --shade              the processor's cheap way (the blended normals on the hard spheres: what the game draws without the card)
//   node tools/galmap-smooth-shots.mjs --before-root=DIR    the enclosed faction's "before" drawn by the page of another checkout of the repository (the commit before it
//                                                           had its own color): smooth-enclosed-before*.png (without it only the "after")
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = path.join(ROOT, 'docs', 'galmap-markers');
const args = process.argv.slice(2), gpu = args.includes('--gpu'), shade = args.includes('--shade'), want = args.filter((a) => !a.startsWith('--'));
const beforeRoot = (args.find((a) => a.startsWith('--before-root=')) || '').slice(14) || null;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const { SMOOTH_SHOTS, SHOTS } = await import(pathToFileURL(path.join(ROOT, 'dev', 'galmap-cases.js')).href);
const SOL = SHOTS.find((s) => s.name === 'real-sol').o;
// the 3x files of the made-up cases are cropped (css px of the 320 x 180 canvas, which the page puts at the top left)
const WIDE = { x: 0, y: 37, width: 210, height: 110 }; // (the map's window is the left 260 px: a bubble at the focus is at about x 105, y 92)
const LIST = [
  ...SMOOTH_SHOTS.map((s) => ({ ...s, crop: s.name.includes('enclosed') ? { x: 25, y: 32, width: 160, height: 120 } : s.name.includes('cluster') ? { x: 0, y: 22, width: 210, height: 140 } : WIDE })),
  { name: 'smooth-real-sol', o: { ...SOL, dist: 30, show: { grid: false } }, crop: null }, // (a real view near Sol: the Meridian bubbles round it, a sponge of overlapping spheres)
  { name: 'smooth-real-sol-far', o: { ...SOL, dist: 60 }, crop: null }, // (the dense Sol view)
];

const serve = (root) => {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(root, u);
    if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ srv, base: `http://127.0.0.1:${srv.address().port}` })));
};
const main = await serve(ROOT), other = beforeRoot ? await serve(path.resolve(beforeRoot)) : null;
const browser = await chromium.launch(gpu ? { headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } : {});
fs.mkdirSync(OUT, { recursive: true });
try {
  for (const scale of [1, 3]) {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: scale });
    const open = async (base) => { const page = await ctx.newPage(); page.on('pageerror', (e) => console.log('page error:', e.message)); await page.goto(`${base}/dev/galmap-bubbles.html`); await page.waitForFunction(() => window.galmapReady, null, { timeout: 90000 }); return page; };
    const page = await open(main.base), pageOld = other ? await open(other.base) : null;
    for (const s of LIST) {
      if (want.length && !want.some((w) => s.name.includes(w))) continue;
      const jobs = [['before', page, { smooth: 0 }], ['after', page, {}]];
      if (pageOld && s.name === 'smooth-enclosed') jobs[0] = ['before', pageOld, {}]; // (the commit before: the enclosed faction in the walls' pale color)
      for (const [tag, pg, extra] of jobs) {
        const info = await pg.evaluate((o) => window.galmapShot(o), { ...s.o, gpu, ...(gpu ? {} : { step: 1, cap: 1e9, smoothMode: shade ? 'shade' : 'march' }), ...extra });
        const file = path.join(OUT, `${s.name}-${tag}${shade ? '-shade' : ''}${scale === 3 ? '-3x' : ''}.png`);
        if (scale === 3 && s.crop) await pg.screenshot({ path: file, clip: s.crop }); else await pg.locator('#c').screenshot({ path: file });
        console.log(path.relative(ROOT, file), JSON.stringify({ n: info.drawn.n, walls: info.drawn.walls, ms: Math.round(info.drawn.ms) }));
      }
    }
    await ctx.close();
  }
} finally { await browser.close(); main.srv.close(); if (other) other.srv.close(); }
