// Surface waypoints (src/flight/waypoint.js), photographed in the real game (index.html in headless Chromium on the card, SwiftShader here):
// the world map with the mark button held (its ring filling), the mark and its readout, the coordinate entry, the gravity drive target marker on
// the waypoint, the drop arriving over it, the HUD marker and the compass tick in the glide, the beacon on the ground from the ship and from
// the rover, and the arrival message.
//
//   node tools/waypoint-shots.mjs [--out docs/hud/waypoint] [--only map,fly]
//
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'hud', 'waypoint'))), ONLY = opt('--only', 'map,fly').split(',');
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
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });
  await p.goto(`${base}/?skipmenu=1&system=${SYSTEM}&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 90000 });
  await p.waitForTimeout(2500);
  const shot = async (name, wait = 1500) => { await p.waitForTimeout(wait); const file = path.join(OUT, `${name}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file)); };
  const ev = (f, a) => p.evaluate(f, a);
  // the ship, free of any dock, over a spot on the sunlit side of the world, `km` up, nose along the ground (or landed there)
  const put = (km, landed, mode = 'normal') => p.evaluate(async ([BODY, km, landed, mode]) => {
    const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], sh = pl.session.ship, V = W.v3;
    pl.devOcean({ mode: 'ground' });
    pl.session.suit = null; pl.session.rover = null; pl.session.look = null; if (pl.session.fcam) pl.leaveFreeCam();
    sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false;
    const Lb = W.toBody(body, V.norm(V.mul(body.c, -1)));
    let n = window.__spot || null;
    for (let k = 0; k < 720 && !n; k++) { const q = W.atLatLon(body, 0.35, (k / 720) * 2 * Math.PI); if (Math.abs(V.dot(q, Lb) - 0.6) < 0.03 && !W.wetAt(body, q)) n = q; }
    n = n || W.atLatLon(body, 0.35, 1); window.__spot = n;
    const east = V.norm(V.cross(body.basis[2], n)), head = V.norm(V.cross(n, east));
    if (landed) { sh.fr = { kind: 'spin', id: body.id }; sh.gear = true; C.placeOnGround(sc, sh, body.id, n, head); sh.v = [0, 0, 0]; }
    else {
      sh.fr = { kind: 'spin', id: body.id }; sh.p = V.mul(n, body.R + km); sh.v = [0, 0, 0]; sh.mode = mode; sh.gear = false; sh.throttle = 0;
      const up = n, f = V.norm(V.add(V.mul(head, 0.97), V.mul(up, 0.1))), r = V.norm(V.cross(f, up)), u = V.cross(r, f);
      sh.f = f; sh.r = r; sh.u = u;
    }
    return { R: body.R };
  }, [BODY, km, landed, mode]);
  if (ONLY.includes('map')) {
    await ev(() => { window.__pilot.session.ship.mode = 'normal'; });
    await put(1, false);
    await p.waitForTimeout(500);
    // the system map, then the world's own view
    await ev(([b]) => { const pl = window.__pilot; pl.press('2'); }, [BODY]);
    await p.waitForFunction(() => window.__pilot.panel && (window.__pilot.panel.items || []).length > 1, null, { timeout: 60000 });
    await ev(([b]) => { const pl = window.__pilot, P = pl.panel, i = (P.items || []).findIndex((it) => it.id === b); P.sel = Math.max(0, i); pl.press(' '); }, [BODY]);
    await p.waitForFunction(() => window.__pilot.panel && window.__pilot.panel.focus, null, { timeout: 60000 });
    await p.waitForTimeout(1500);
    await ev(() => { const F = window.__pilot.panel.focus; F.zoom = 2.2; F.idle = -999; });
    // turn the globe so the ship's spot is under the reticle: the view toward it
    await ev(async ([b]) => {
      const W = await import('/src/flight/world3d.js'), pl = window.__pilot, F = pl.panel.focus, body = pl.session.scene.byId[b], d = W.fromBody(body, window.__spot);
      F.yaw = Math.atan2(d[0], -d[1]); F.pitch = Math.asin(d[2]); F.seek = false; F.idle = -999;
    }, [BODY]);
    await shot('map-world', 1800);
    // the mark button held: the ring filling round the reticle
    await ev(() => { const pl = window.__pilot; pl.keys.add('g'); pl.press('g'); });
    await shot('map-hold-ring', 450);
    await p.waitForTimeout(900);
    await ev(() => { const pl = window.__pilot; pl.keys.delete('g'); });
    await shot('map-mark-placed', 1200);
    // held again over the mark: clearing
    await ev(() => { const pl = window.__pilot; pl.keys.add('g'); pl.press('g'); });
    await shot('map-hold-clear-ring', 500);
    await ev(() => { const pl = window.__pilot; pl.keys.delete('g'); });
    await p.waitForTimeout(300);
    // the entry: tapped, the panel; typed coordinates
    await ev(() => { const pl = window.__pilot; pl.keys.add('g'); pl.press('g'); });
    await p.waitForTimeout(80);
    await ev(() => { const pl = window.__pilot; pl.keys.delete('g'); });
    await p.waitForTimeout(500);
    await shot('map-panel', 600);
    for (const ch of '35.5n 112.25w') await ev((c) => window.__pilot.press(c), ch);
    await shot('map-entry-typed', 600);
    await ev(() => window.__pilot.press('Enter'));
    await shot('map-entry-marked', 2500);
    // the panel again, with the marks in its list (Tab to the list, the pick on a mark)
    await ev(() => { const pl = window.__pilot; pl.keys.add('g'); pl.press('g'); });
    await p.waitForTimeout(80);
    await ev(() => { const pl = window.__pilot; pl.keys.delete('g'); });
    await p.waitForTimeout(500);
    await ev(() => window.__pilot.press('Tab'));
    await shot('map-panel-list', 600);
    await ev(() => window.__pilot.press('Escape'));
  }
  if (ONLY.includes('fly')) {
    await ev(() => { const pl = window.__pilot; for (let i = 0; i < 4 && pl.panel; i++) pl.press('Escape'); });
    await p.waitForTimeout(500);
    // a waypoint on the ground a few km from the spot we use, east of it
    const mk = await ev(async ([b, eastKm]) => {
      const W = await import('/src/flight/world3d.js'), G = await import('/src/flight/geo.js'), pl = window.__pilot, body = pl.session.scene.byId[b], V = W.v3;
      const n0 = window.__spot, east = V.norm(V.cross(body.basis[2], n0)), n = V.norm(V.add(n0, V.mul(east, eastKm / body.R)));
      for (const m of [...pl.wp.marks().list]) pl.wp.clear(m.id);
      const ll = G.latLonOfDir(body, n), m = pl.wp.drop(b, ll.lat, ll.lon, 'CAMP');
      return { id: m.id, lat: m.lat, lon: m.lon };
    }, [BODY, 14]);
    console.log('mark', JSON.stringify(mk));
    // the ship in a frame of the world, `along` km west of the mark, `alt` km up, nose toward it (a little down)
    const place = (along, alt, pitchDown, mode, speed) => p.evaluate(async ([b, id, along, alt, pitchDown, mode, speed]) => {
      const W = await import('/src/flight/world3d.js'), pl = window.__pilot, sc = pl.session.scene, body = sc.byId[b], sh = pl.session.ship, V = W.v3, WP = await import('/src/flight/waypoint.js');
      pl.session.suit = null; pl.session.rover = null; pl.session.look = null; if (pl.session.fcam) pl.leaveFreeCam(); sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false;
      const m = pl.wp.marks().list.find((x) => x.id === id), nm = W.atLatLon(body, m.lat * Math.PI / 180, m.lon * Math.PI / 180);
      const east = V.norm(V.cross(body.basis[2], nm)), n = V.norm(V.sub(nm, V.mul(east, along / body.R)));
      const g = Math.max(0, W.relief(body, n)), P = V.mul(n, body.R + g + alt), T = V.mul(nm, body.R + WP.groundKm(body, m.lat, m.lon));
      sh.fr = { kind: 'spin', id: body.id }; sh.p = P; sh.v = [0, 0, 0]; sh.mode = mode || 'normal'; sh.gear = false; sh.throttle = 0; sh.glide = null;
      const dir = V.norm(V.sub(T, P)), up = n, hd = V.norm(V.sub(dir, V.mul(up, V.dot(dir, up)))), f = pitchDown === null ? dir : V.norm(V.add(V.mul(hd, Math.cos(pitchDown)), V.mul(up, -Math.sin(pitchDown)))), r = V.norm(V.cross(f, up)), u = V.cross(r, f);
      sh.f = f; sh.r = r; sh.u = u;
      if (mode === 'gravity') { sh.sc = speed; sh.v = [0, 0, 0]; }
      return true;
    }, [BODY, mk.id, along, alt, pitchDown, mode, speed]);
    // in gravitational cruise: the target marker on the waypoint, with its name, coordinates, distance and time to arrive
    await place(2500, 600, null, 'gravity', 0.6);
    await shot('sc-target-marker', 2500);
    // the drop: out of gravitational cruise toward it, a glide down onto it
    await place(30, 8, 0.25, 'gravity', 1.5);
    await p.waitForTimeout(600);
    await ev(() => window.__pilot.press('j'));
    await shot('drop-glide-start', 1500);
    await shot('glide-hud-marker', 2500);
    await ev(() => { const sh = window.__pilot.session.ship; console.log('mode', sh.mode); });
    // normal flight low over the ground: the HUD marker, the compass tick, the beacon standing at the spot
    await place(1.6, 0.07, 0.03, 'normal', 0);
    await shot('flight-ship-beacon', 2500);
    await place(0.5, 0.03, 0.02, 'normal', 0);
    await shot('flight-ship-beacon-close', 2500);
    await place(4, 0.4, 0.1, 'normal', 0);
    await shot('flight-ship-beacon-far', 2500);
    // the rover: the ship landed short of the mark, the rover out, turned toward it
    await place(1.2, 0.0, 0, 'normal', 0);
    await ev(() => { const pl = window.__pilot; pl.session.ship.mode = 'landed'; });
    await p.evaluate(() => window.__pilot.boardRover(null));
    await p.waitForTimeout(1500);
    await ev(async ([b, id]) => {
      const W = await import('/src/flight/world3d.js'), pl = window.__pilot, V = W.v3, body = pl.session.scene.byId[b], rv = pl.session.rover, m = pl.wp.marks().list.find((x) => x.id === id);
      if (!rv) return;
      const nm = W.atLatLon(body, m.lat * Math.PI / 180, m.lon * Math.PI / 180), n = V.norm(rv.p), d = V.sub(V.mul(nm, body.R), rv.p), hd = V.norm(V.sub(d, V.mul(n, V.dot(d, n))));
      rv.f = hd; rv.r = V.norm(V.cross(hd, n)); rv.u = n; rv.v = [0, 0, 0];
    }, [BODY, mk.id]);
    await shot('flight-rover-beacon', 2500);
    // arrived: the rover on the spot
    await ev(async ([b, id]) => {
      const W = await import('/src/flight/world3d.js'), WP = await import('/src/flight/waypoint.js'), pl = window.__pilot, V = W.v3, body = pl.session.scene.byId[b], rv = pl.session.rover, m = pl.wp.marks().list.find((x) => x.id === id);
      if (!rv) return;
      const nm = W.atLatLon(body, m.lat * Math.PI / 180, m.lon * Math.PI / 180);
      const east = V.norm(V.cross(body.basis[2], nm)), q = V.norm(V.sub(nm, V.mul(east, 0.016 / body.R))); rv.p = V.mul(q, body.R + Math.max(0, W.relief(body, q)) + 0.0015); rv.v = [0, 0, 0]; pl.wp.step();
    }, [BODY, mk.id]);
    await shot('arrived-message', 900);
  }
} finally { await browser.close(); srv.close(); }
