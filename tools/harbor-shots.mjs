// Harbor Run (the trackside kit's course) photographed in the real game on the card's path: index.html in headless Chromium (Playwright from $PLAYWRIGHT or
// /opt/node-tools/node_modules/playwright; a software card stands in: ?gpuframe=1&gputrack=1), the dev address ?speeder=water&water=harbor-run, the player put at places on the course.
// Writes docs/harbor-run/<name>.png and docs/harbor-run/stats.txt (triangles and draws a frame, from the renderer's stats.gpuProps).
//   node tools/harbor-shots.mjs [--only start,ride,overview,stats] [--out DIR] [--system ID]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'harbor-run'))), only = opt('--only', null), SYSTEM = opt('--system', 'mw1:-1.-1.-1.0');
const want = (n) => (only ? only.split(',').includes(n) : true);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
fs.mkdirSync(OUT, { recursive: true });
const lines = [];
const shot = async (p, name) => { const file = path.join(OUT, `${name}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file)); };
async function open(query, wait = 'run') {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ speedFx: 1, camLag: 1 })); } catch { /* fine */ } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(`console ${m.type()}:`, m.text().slice(0, 240)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&speeder=water&water=harbor-run&system=${SYSTEM}&effects=1&renderer=gpu&gpuframe=1&gputrack=1&${query}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.race && window.__pilot.race.active(), null, { timeout: 120000 });
  if (wait === 'run') await p.waitForFunction(() => window.__pilot.race.race.race.phase === 'run', null, { timeout: 40000 });
  return { p, ctx };
}
/** The player put at a point of the line (index i; lat m off it), at a speed, on the water, facing along (or at psi). */
const place = (p, a) => p.evaluate((q) => {
  const rs = window.__pilot.race.race, R = rs.race, s = R.speeder || rs.speeder, tr = R.track, pt = tr.pts[((q.i % tr.pts.length) + tr.pts.length) % tr.pts.length], hd = q.psi ?? pt.hd, lat = q.lat || 0;
  s.x = pt.x - Math.sin(pt.hd) * lat; s.y = pt.y + Math.cos(pt.hd) * lat; s.psi = hd;
  s.z = tr.water.h(s.x, s.y, tr.water.now) + (s.hover || 1.6); s.vx = Math.cos(hd) * (q.speed ?? 0); s.vy = Math.sin(hd) * (q.speed ?? 0); s.vz = 0; s.crash = 0; s.crashed = false; s.hull = 1;
  if (q.hold) R.player.hold = 1e9; R.player.graceT = 3; rs.lag.q = null; if (q.view) rs.viewName = q.view;
}, a);
const props = (p) => p.evaluate(() => { const rs = window.__pilot.race.race, h = rs.propsHand(rs.cam); return { hand: !!h, kit: rs.kit ? rs.kit.state : null, stats: window.__pilot.renderer.stats.gpuProps || null, frame: window.__pilot.renderer.stats.gpuScene ? 'models' : null }; });
try {
  const base = 'rivals=3&auto=1&craft=hover-racer&seed=a&gpuprops=1';
  if (want('start')) {
    const { p, ctx } = await open(base, 'grid');
    await place(p, { i: 0, speed: 0, view: 'chase', hold: true });
    await p.evaluate(() => { const rs = window.__pilot.race.race, g = rs.track.gates[0], c = rs.race.player.c; rs.race.t = -1.6; c.x = g.x - Math.cos(g.hd) * 70; c.y = g.y - Math.sin(g.hd) * 70; c.psi = g.hd; });
    await p.waitForTimeout(4000); console.log(JSON.stringify(await props(p)));
    await shot(p, 'start-gantry'); await ctx.close();
  }
  if (want('ride') || want('overview') || want('stats')) {
    const { p, ctx } = await open(base);
    await p.evaluate(() => { window.__pilot.race.race.race.player.hold = 1e9; });
    // (the player put before a gate on its approach: gate k, d m short of it, at the gate's heading)
    const before = (k, d, view) => p.evaluate(({ k, d, view }) => { const rs = window.__pilot.race.race, g = rs.track.gates[k], c = rs.race.player.c, s = rs.speeder; c.x = g.x - Math.cos(g.hd) * d; c.y = g.y - Math.sin(g.hd) * d; c.psi = g.hd; c.vx = Math.cos(g.hd) * 70; c.vy = Math.sin(g.hd) * 70; rs.viewName = view; rs.lag.q = null; void s; }, { k, d, view });
    if (want('ride')) { await before(4, 150, 'hood'); await p.waitForTimeout(600); await before(4, 120, 'hood'); await p.waitForTimeout(250); console.log(JSON.stringify(await props(p))); await shot(p, 'ride'); }
    if (want('overview')) {
      await p.evaluate(() => { const rs = window.__pilot.race.race, g = rs.track.gates[0], c = rs.race.player.c; c.x = g.x - Math.cos(g.hd) * 140; c.y = g.y - Math.sin(g.hd) * 140; c.psi = g.hd; c.vx = c.vy = 0; rs.viewName = 'show'; rs.lag.q = null; rs.showCam = { eye: [-70, 25, 45], look: [150, 0, 8] }; });
      await p.waitForTimeout(3500); await shot(p, 'overview');
    }
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }
