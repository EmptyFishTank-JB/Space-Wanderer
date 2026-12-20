// The coordinates (src/flight/geo.js), photographed: the world map's zoomed view (the cursor's reading, the settlement's, your marker's, the
// graticule) through the game's own drawing (dev/sysmap-shot.html, at 3x), and the HUD's line under the compass in the real game at high
// orbit, 10 km up, on the ground in the ship, in the rover and on foot (index.html in headless Chromium on the card, SwiftShader here).
//
//   node tools/geo-coords-shots.mjs [--out docs/hud/coords] [--only map,hud]
//
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'hud', 'coords'))), ONLY = opt('--only', 'map,hud').split(',');
const SYSTEM = opt('--system', 'mw1:-1.-7.3.2'), BODY = opt('--body', 'p4');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
fs.mkdirSync(OUT, { recursive: true });
try {
  if (ONLY.includes('map')) {
    const p = await (await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: 3 })).newPage();
    p.on('pageerror', (e) => console.log('page error:', e.message));
    await p.goto(`${base}/dev/sysmap-shot.html`);
    await p.waitForFunction(() => window.shotReady, null, { timeout: 90000 });
    for (const s of JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'geo-coords-shots.json'), 'utf8'))) {
      const r = await p.evaluate((o) => window.sysmapShot(o), s.o);
      if (s.log) console.log(s.name, JSON.stringify(r).slice(0, 1500));
      const file = path.join(OUT, `${s.name}-3x.png`);
      await p.locator('#c').screenshot({ path: file });
      console.log(path.relative(ROOT, file));
    }
    await p.close();
  }
  if (ONLY.includes('hud')) {
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('page error:', e.message));
    p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });
    await p.goto(`${base}/?skipmenu=1&system=${SYSTEM}&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1`);
    await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 90000 });
    await p.waitForTimeout(2500);
    await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
    // the ship placed over a spot on the sunlit side, `km` up, nose along the ground (or landed there), in the world's own turning frame
    const put = (km, landed) => p.evaluate(async ([BODY, km, landed]) => {
      const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), G = await import('/src/flight/geo.js'), pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], sh = pl.session.ship, V = W.v3;
      pl.devOcean({ mode: 'ground' }); // (out flying the ship again, whatever was on)
      pl.session.suit = null; pl.session.rover = null; pl.session.look = null; if (pl.session.fcam) pl.leaveFreeCam();
      sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false;
      const Lb = W.toBody(body, V.norm(V.mul(body.c, -1)));
      let n = null; for (let k = 0; k < 720 && !n; k++) { const q = W.atLatLon(body, 0.35, (k / 720) * 2 * Math.PI); if (Math.abs(V.dot(q, Lb) - 0.6) < 0.03 && !W.wetAt(body, q)) n = q; }
      n = n || W.atLatLon(body, 0.35, 1); window.__spot = n;
      const east = V.norm(V.cross(body.basis[2], n)), head = V.norm(V.cross(n, east));
      if (landed) { sh.fr = { kind: 'spin', id: body.id }; sh.gear = true; C.placeOnGround(sc, sh, body.id, n, head); sh.v = [0, 0, 0]; }
      else {
        sh.fr = { kind: 'spin', id: body.id }; sh.p = V.mul(n, body.R + km); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false; sh.throttle = 0;
        const up = n, f = V.norm(V.add(V.mul(head, 0.97), V.mul(up, 0.1))), r = V.norm(V.cross(f, up)), u = V.cross(r, f);
        sh.f = f; sh.r = r; sh.u = u;
      }
      return { alt: km, R: body.R };
    }, [BODY, km, landed]);
    const shot = async (name) => { await p.waitForTimeout(2500); const file = path.join(OUT, `hud-${name}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file)); };
    const R = (await put(1, false)).R;
    await put(R * 1.5, false); await shot('high-orbit');
    await put(10, false); await shot('10km');
    await put(0.5, false); await shot('500m');
    await put(0, true); await shot('ground-ship');
    await p.evaluate(() => window.__pilot.boardRover(null)); await shot('rover');
    await p.evaluate(() => { const pl = window.__pilot; pl.session.rover = null; }); await put(0, true);
    await p.evaluate(() => window.__pilot.goOutside(null)); await shot('on-foot');
    await put(R * 8, false); await shot('deep-space-hidden');
  }
} finally { await browser.close(); srv.close(); }
