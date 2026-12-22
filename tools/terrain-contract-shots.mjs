// The terrain contract's pictures (docs/terrain/contract/): the unified surface (?terrain=unified, the card's frame on a software card, ?gpureal=1) with its rocks, seen from 2 m either side of the
// date line (longitude 180 degrees) and of a cube edge, on terrain version 1 and 2 (docs/terrain/contract.md). On version 1's latitude and longitude grid the rocks past the date line depend on the side
// you look from; on version 2's cube-face lattice they are the same from both.
//   node tools/terrain-contract-shots.mjs [--lines date,edge,land] --tag before|v1|v2 [--root DIR (the tree to serve)] [--query "terrainv=1"] [--out DIR] [--system ID] [--body p4]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const ROOT = path.resolve(opt('--root', HERE)), OUT = path.resolve(opt('--out', path.join(HERE, 'docs', 'terrain', 'contract'))), TAG = opt('--tag', 'v2'), EXTRA = opt('--query', '');
const SYSTEM = opt('--system', 'mw1:0.-1.-1.4'), BODY = opt('--body', 'p4');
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
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, serviceWorkers: 'block' });
await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu' })); } catch { /* fine */ } });
const p = await ctx.newPage();
p.setDefaultTimeout(400000);
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.type() === 'error' || /terrain|shader/i.test(m.text())) console.log('console:', m.text().slice(0, 300)); });

/** The free camera `up` m over a spot on a line (the date line, or the edge of two cube faces), `side` m across it, looking down along it; the sun held a third of the way up. */
const place = (q) => p.evaluate(async ([q, BODY]) => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js');
  const pl = window.__pilot, S = pl.session, sc = S.scene, body = sc.byId[BODY], sh = S.ship, R = body.R, v3 = W.v3;
  // the line's point and the direction across it (body-fixed)
  let n, across;
  if (q.line === 'date') { n = W.atLatLon(body, 0.2, Math.PI); across = v3.norm(v3.sub(W.atLatLon(body, 0.2, -Math.PI + 1e-5), W.atLatLon(body, 0.2, Math.PI - 1e-5))); }
  else if (q.line === 'edge') { n = v3.norm([1, 1, 0.23]); across = v3.norm([-1, 1, 0]); }
  else { // (the first spot of dry land by a seeded walk: --line land, for the plants of a living world)
    for (let k = 1; k < 4000; k++) { n = W.atLatLon(body, ((k * 0.618) % 1) * 1.4 - 0.7, ((k * 0.414) % 1) * 6.28 - 3.14); if (!W.wetAt(body, n) && W.relief(body, n) > 0.05 && W.slopeAt(body, n, 0.2) < 0.1) break; }
    across = v3.norm(v3.cross(n, [0, 0, 1]));
  }
  const along = v3.norm(v3.cross(n, across)), at = (dAcross, dAlong) => v3.norm(v3.add(n, v3.add(v3.mul(across, dAcross / 1000 / R), v3.mul(along, dAlong / 1000 / R))));
  // the sun up over the spot (the world turned by moving the flight's clock)
  if (!S._lit?.[q.line]) {
    let best = 9, dt0 = 0;
    const period = Math.abs(body.period);
    for (let k = 0; k < 400; k++) {
      const dt = (k / 400) * period;
      W.advance(sc, S.mt0 + S.t + dt);
      const d = Math.abs(v3.dot(n, W.toBody(body, v3.norm(v3.mul(body.c, -1)))) - 0.45);
      if (d < best) { best = d; dt0 = dt; }
    }
    S.mt0 += dt0; W.advance(sc, S.mt0 + S.t);
    (S._lit ??= {})[q.line] = true;
  }
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; S.inside = false; S.look = null; sh.fr = { kind: 'spin', id: body.id };
  sh.gear = true; C.placeOnGround(sc, sh, body.id, at(0, -900), along); sh.v = [0, 0, 0];
  if (!S.fcam) pl.enterFreeCam();
  const eyeN = at(q.side, 0), tgt = at(0, q.ahead), P = v3.mul(eyeN, R + W.relief(body, eyeN) + q.up / 1000), T = v3.mul(tgt, R + W.relief(body, tgt));
  const look = v3.norm(v3.sub(T, P)), rr = v3.norm(v3.cross(look, eyeN)), uu = v3.cross(rr, look);
  Object.assign(S.fcam, { p: v3.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, v3.cross(look, uu)), u: W.fromBody(body, uu), hud: false, note: null });
  return { version: body.terrainVersion ?? 1 };
}, [q, BODY]);
const stats = () => p.evaluate(() => { const s = window.__pilot.renderer?.stats || {}; return { terrain: s.terrain && { ok: s.terrain.ok, reason: s.terrain.reason, patches: s.terrain.patches }, scatter: s.scatter || null }; });

try {
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${SYSTEM}&gpureal=1&terrain=unified${EXTRA ? `&${EXTRA}` : ''}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene);
  await p.waitForTimeout(2500);
  await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
  await p.waitForTimeout(500);
  for (const line of opt('--lines', 'date,edge').split(',')) for (const [name, side] of [['west', -3], ['east', 3]]) {
    const q = { line, side, up: 45, ahead: 90 };
    const r = await place(q);
    await p.waitForTimeout(line === 'date' && name === 'west' ? 30000 : 9000);
    const file = path.join(OUT, `${line}-${TAG}-${name}.png`);
    await p.screenshot({ path: file });
    console.log(path.relative(HERE, file), JSON.stringify(r), JSON.stringify(await stats()));
  }
} finally { await browser.close(); srv.close(); }
