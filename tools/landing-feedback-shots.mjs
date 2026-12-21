// Landing and transition feedback, photographed in the real game (index.html in headless Chromium, Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright, the processor
// renderer: the HUD is the same canvas drawing either way). Each state is set up through the pilot's own handles (window.__pilot): each banner pushed as the craft or the pilot would,
// the chip's modes, the approach prompt over a mark, the ground check with a slope, a rock or water injected for the scanner, the deploy prompt. Writes docs/hud/landing-feedback/<name>-1x.png
// (a 320 x 180 screen) and <name>-2x.png (a 640 x 360 one: the same 320 x 180 layer at double size).
//
//   node tools/landing-feedback-shots.mjs [--out DIR] [--only name,name]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'hud', 'landing-feedback'))), ONLY = opt('--only', '') ? opt('--only', '').split(',') : null;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
fs.mkdirSync(OUT, { recursive: true });

/** The scenes: name, what to set up in the page (a function body run with the pilot and the modules), and how long to wait before the picture (ms). */
const SETUP = `
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), V = W.v3, pl = window.__pilot;
  const s = pl.session, sh = s.ship, e = s.scene.byId.earth, L = pl.dev.landing;
  const N = (lat, lon) => W.atLatLon(e, lat * Math.PI / 180, lon * Math.PI / 180);
  s.comms.length = 0; s.target = null;
  window.__S = { W, C, V, pl, s, sh, e, L, N };
`;
const SCENES = [
  // the mode chip in each mode
  ['chip-normal-space', `sh.fr = { kind: 'star' }; sh.p = V.add(e.c, [e.R * 12, 0, 0]); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false; L.queue.clear();`, 600],
  ['chip-flight', `C.placeOnGround(s.scene, sh, 'earth', N(10, 20), [0, 0, 1]); sh.mode = 'normal'; sh.gear = false; sh.p = V.mul(V.norm(sh.p), e.R + 60); L.queue.clear();`, 600],
  ['chip-gravity-cruise', `sh.fr = { kind: 'star' }; sh.p = V.add(e.c, [e.R * 12, 0, 0]); sh.mode = 'gravity'; sh.sc = 300; sh.throttle = 0.5; L.queue.clear();`, 800],
  ['chip-landed', `sh.sc = 0; C.placeOnGround(s.scene, sh, 'earth', N(10, 20), [0, 0, 1]); sh.gear = true; sh.mode = 'landed'; L.queue.clear();`, 900],
  // the banners, each as the craft or the pilot raises it
  ...[
    ['gravity', { kind: 'gravity' }], ['dropped', { kind: 'dropped', km: 5 }], ['glide', { kind: 'glide', name: 'LANDING', km: 42, band: [5, 60] }],
    ['glide-complete', { kind: 'glideDone', name: 'LANDING', km: 6.2 }], ['gear-down', { kind: 'gearDown' }], ['landed', { kind: 'landed', body: 'Earth', beetle: true }],
    ['module-fitted', { kind: 'moduleFitted', text: 'Fitted: Prismatic shield' }], ['beetle-deployed', { kind: 'beetleDeployed', kit: 'Cargo pallet' }],
    ['waypoint-set', { kind: 'waypointSet', name: 'LANDING', coords: '12.5N 101.2W' }], ['beetle-stowed', { kind: 'beetleStowed', helm: true }], ['liftoff', { kind: 'liftoff', min: 11 }],
    ['beetle-parked', { kind: 'beetleParked', body: 'Earth', system: 'Sol' }], ['beetle-lost', { kind: 'beetleLost' }], ['emergency', { kind: 'emergency', why: 'Pulled out of the glide' }],
  ].map(([n, ev]) => [`banner-${n}`, `sh.sc = 0; C.placeOnGround(s.scene, sh, 'earth', N(10, 20), [0, 0, 1]); sh.mode = 'normal'; sh.p = V.mul(V.norm(sh.p), e.R + 40); L.queue.clear(); L.push(${JSON.stringify(ev)});`, 450]),
  // the approach prompt, the cue under the compass, over a mark about 6 km off, below the gravity drive line
  ['approach-prompt', `C.placeOnGround(s.scene, sh, 'earth', N(10, 20), [0, 0, 1]); sh.mode = 'normal'; sh.gear = false; sh.p = V.mul(V.norm(sh.p), e.R + 3); const mk = pl.wp.drop('earth', 10.05, 20.06, 'LANDING'); pl.setTarget(mk.id); L.queue.clear();`, 1200],
  ['approach-prompt-slow', `C.placeOnGround(s.scene, sh, 'earth', N(10, 20), [0, 0, 1]); sh.mode = 'normal'; sh.gear = false; sh.p = V.mul(V.norm(sh.p), e.R + 0.8); const mk = pl.wp.drop('earth', 10.0105, 20.0, 'LANDING'); pl.setTarget(mk.id); L.queue.clear();`, 1200],
  // the ground check: the scanner is given a slope, a rock, water
  ...[
    ['steep', 'plane(18)'], ['slope', 'plane(12)'], ['rock', 'rock(2.6)'], ['water', 'null'], ['none', 'plane(0)'],
  ].map(([n, g]) => [`ground-${n}`, `C.placeOnGround(s.scene, sh, 'earth', N(10, 20), [0, 0, 1]); sh.mode = 'normal'; sh.gear = true; sh.p = V.mul(V.norm(sh.p), e.R + ${n === 'none' ? 0.2 : 0.045} + (W.relief(e, V.norm(sh.p)) || 0)); sh.v = [0, 0, 0]; pl.setTarget(null); L.queue.clear();
    const n0 = V.norm(sh.p), east = V.norm(V.cross([0, 0, 1], n0)), plane = (a) => (q) => V.dot(V.sub(q, n0), east) * e.R * Math.tan(a * Math.PI / 180), rock = (h) => (q) => (V.len(V.sub(q, n0)) * e.R * 1000 < 3 ? h / 1000 : 0), W0 = ${g};
    L.scanner.opts = ${n === 'water' ? '{ hAt: () => 0, wet: () => true }' : `{ hAt: W0, wet: () => false }`};`, 1400]),
  ['deploy-prompt', `C.placeOnGround(s.scene, sh, 'earth', N(10, 20), [0, 0, 1]); sh.gear = true; sh.mode = 'landed'; sh.v = [0, 0, 0]; L.scanner.opts = {}; L.queue.clear();`, 1200],
  ['idle-hint', `C.placeOnGround(s.scene, sh, 'earth', N(10, 20), [0, 0, 1]); sh.gear = true; sh.mode = 'landed'; L.queue.clear(); L.idle.quiet = 0; L.idle.count = 0; L.idle.ctx = null;`, 9500],
  ['beetle-chip', `C.placeOnGround(s.scene, sh, 'earth', N(10, 20), [0, 0, 1]); sh.gear = true; sh.mode = 'landed'; L.queue.clear(); await pl.dev.boardRover(); `, 4500],
];

for (const [scale, size] of [['1x', { width: 320, height: 180 }], ['2x', { width: 640, height: 360 }]]) {
  const ctx = await browser.newContext({ viewport: size });
  await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=real:sol&renderer=cpu`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session, null, { timeout: 120000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => window.__pilot.takeHelm());
  await p.waitForTimeout(800);
  await p.evaluate(async (init) => { await new Function(`return (async () => { ${init} })()`)(); window.__pilot.devOcean && window.__pilot.devOcean({ mode: 'ground' }); }, SETUP);
  for (const [name, body, wait] of SCENES) {
    if (ONLY && !ONLY.includes(name)) continue;
    try {
      await p.evaluate(async (b) => { const { W, C, V, pl, s, sh, e, L, N } = window.__S; await (new Function('W', 'C', 'V', 'pl', 's', 'sh', 'e', 'L', 'N', `return (async () => { ${b} })()`))(W, C, V, pl, s, sh, e, L, N); }, body);
      await p.waitForTimeout(wait);
      const file = path.join(OUT, `${name}-${scale}.png`);
      await p.screenshot({ path: file });
      console.log(path.relative(ROOT, file));
    } catch (err) { console.log(`${name} ${scale}: ${String(err.message).slice(0, 200)}`); }
  }
  await ctx.close();
}
await browser.close(); srv.close();
