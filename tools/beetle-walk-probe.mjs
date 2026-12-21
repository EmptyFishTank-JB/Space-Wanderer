// (Probe: the Trailglass Beetle's walk and its airlock in the real game; the screenshots are beetle-shots.mjs)
// The Trailglass Beetle in the real game, photographed (docs/vehicles/beetle/): index.html in headless Chromium (Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright),
// a software card treated as a real one (?gpureal=1), the rover put on the ground by the game's own craft code and the free camera or the seat put where each picture wants it.
//   node tools/beetle-shots.mjs [--out DIR] [--only name,name] [--beetle classic] [--measure]
//   -> DIR/<name>.png (docs/vehicles/beetle by default); --measure prints the models pass's cost and frame times for each.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'vehicles', 'beetle'))), SYSTEM = opt('--system', 'mw1:0.-1.-1.4'), BODY = opt('--body', 'p4'), ONLY = opt('--only', '').split(',').filter(Boolean);
const CLASSIC = opt('--beetle', '') === 'classic', MEASURE = args.includes('--measure'), W3 = Number(opt('--scale', 3));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
fs.mkdirSync(OUT, { recursive: true });
const ctx = await browser.newContext({ viewport: { width: 320 * W3, height: 180 * W3 } });
await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu' })); } catch { /* fine */ } });
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.type() === 'error' || /beetle/i.test(m.text())) console.log('console', m.type(), m.text().slice(0, 240)); });


// The Beetle's walk, probed in the real game: up from the seat, to the port door, the airlock cycle (kneel, pump down, door, steps), out on the ground, and back in and shut.
const probe = () => p.evaluate(async () => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), T = await import('/src/vehicles/trailglass.js');
  const pl = window.__pilot, out = [], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await T.loadBeetle();
  const sc = pl.session.scene, body = sc.byId['p4'], sh = pl.session.ship;
  sh.fr = { kind: 'spin', id: body.id };
  const start = W.atLatLon(body, 0.2, 1.0), r = C.makeCraft('rover', [0, 0, 0]);
  C.placeOnGround(sc, r, body.id, start, W.v3.norm(W.v3.cross(start, [0, 0, 1])));
  pl.session.rover = r; sh.dock = null; sh.atSpire = null; pl.session.inside = false; sh.gear = true; C.placeOnGround(sc, sh, body.id, W.v3.norm(W.v3.add(start, W.v3.mul(r.r, -0.2 / body.R))), r.f); sh.v = [0, 0, 0]; pl.dev.flying = 'rover'; pl.session.views.rover = 'cockpit';
  const log = (what) => out.push(`${what}: flying=${pl.dev.flying} phase=${r.lock && r.lock.phase} door=${r.lock && r.lock.door.port.toFixed(2)} steps=${r.lock && r.lock.steps.port.toFixed(2)} kneel=${r.lock && r.lock.kneel.toFixed(2)} p=${r.lock && r.lock.pressure.toFixed(2)} suit=${pl.session.suit ? (pl.session.suit.inRover ? 'in ' + pl.session.suit.inRover.x.toFixed(2) + ',' + pl.session.suit.inRover.y.toFixed(2) : 'ground') : 'none'}`);
  r.speedRover = 0.002; pl.dev.roverWalk.leaveSeat(); log('moving: refused');
  r.speedRover = 0; pl.dev.roverWalk.leaveSeat(); log('left the seat');
  const e = pl.session.suit;
  // walk to the door by the game's own step: toward port
  e.inRover.x = 0.62; e.inRover.y = -0.3; e.f = W.v3.mul(r.r, -1); e.r = r.f.slice();
  for (let i = 0; i < 60; i++) C.flyStep(sc, e, { yaw: 0, fwd: 1, side: 0, run: false }, 1 / 60);
  log('walked toward the port door (the sill)');
  pl.dev.roverWalk.interact(); log('E at the door');
  const until = async (f, ms = 90000) => { const t0 = performance.now(); while (!f() && performance.now() - t0 < ms) await sleep(200); };
  await until(() => r.lock.phase === 'open'); log('the lock cycled');
  window.__walkOn = true; // (the page holds W: see the outer script)
  await until(() => pl.session.suit && !pl.session.suit.inRover, 20000); log('walked out through the open door');
  window.__walkOn = false;
  const ev = pl.session.suit; out.push('on the ground ' + (ev && ev.p ? W.v3.len(W.v3.sub(ev.p, r.p)) * 1000 : -1).toFixed(2) + ' m from the rover');
  ev.p = W.v3.add(ev.p, W.v3.mul(r.r, -0.0004)); // (a step back toward the door)
  pl.dev.roverWalk.interact(); await sleep(300); log('E outside the open door');
  await until(() => pl.session.suit && pl.session.suit.inRover, 8000); log('inside again');
  pl.dev.roverWalk.interact(); log('E: shut the door');
  await until(() => r.lock.phase === 'idle'); log('shut and filled');
  return out;
});
try {
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${SYSTEM}&gpureal=1`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 120000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
  p.evaluate(() => { window.__walkOn = false; });
  const run = probe();
  // (W held while the probe says so: the pilot's own input steps the walker, as a player's does)
  const keyLoop = (async () => { let down = false; for (;;) { const on = await p.evaluate(() => !!window.__walkOn).catch(() => false); if (on && !down) { await p.keyboard.down('w'); down = true; } if (!on && down) { await p.keyboard.up('w'); down = false; } await new Promise((r) => setTimeout(r, 150)); } })();
  for (const l of await run) console.log(l);
} finally { await browser.close(); srv.close(); }
