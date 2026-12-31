// Finding the storms in a giant, and the gravity-cruise meter's label (2026-12-31, docs/storm-finder/README.md), photographed in the real game: index.html in
// Chromium, the pilot's session in the system of the ice giant beside Mavis 1102 (and of Mavis 1102), the ship put where the shot wants it. For each giant:
//   <tag>-<world>-flight.png   the flight's own picture of the giant from three radii out over its storm (what the game draws, the storm where the weather has it)
//   <tag>-<world>-map.png      the system map's view of the same giant, turned to face the same way (the storm picked, where the build marks storms)
//   <tag>-<world>-hud.png      low over the clouds, the storm targeted (where the build can), the HUD's gravity-cruise meter by the altitude tape
//
//   node tools/storm-finder-shots.mjs [--tag after] [--root DIR] [--only ice,mavis] [--out DIR] [--realgpu]
//
// --root serves another checkout (the "before" pictures from main: `git worktree add /tmp/x origin/main`, then --root /tmp/x --tag before); the storms'
// places are worked out in the page from atmosphere.js, which both have. SwiftShader by default (the frame times are not the game's); --realgpu the card.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const ROOT = path.resolve(opt('--root', HERE)), TAG = opt('--tag', 'after'), REAL = realGpu(args);
const OUT = path.resolve(opt('--out', path.join(HERE, 'docs', 'storm-finder', 'shots'))), ONLY = opt('--only', 'ice,mavis').split(',');
const { loadData } = await import(pathToFileURL(path.join(HERE, 'tools/node-data.mjs')).href);
const { mavisAt, iceGiantAt } = await import(pathToFileURL(path.join(HERE, 'src/space/authored.js')).href);
const { MW1_SEED } = await import(pathToFileURL(path.join(HERE, 'src/space/world.js')).href);
const space = loadData().space, WORLDS = { ice: iceGiantAt(MW1_SEED, space), mavis: mavisAt(MW1_SEED, space) };

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.wasm': 'application/wasm', '.bin': 'application/octet-stream' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const chromium = await loadChromium(), browser = await chromium.launch(launchOptions(REAL));
fs.mkdirSync(OUT, { recursive: true });
const shots = [];
try {
  for (const key of ONLY) {
    const at = WORLDS[key];
    if (!at) continue;
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
    await ctx.addInitScript(() => {
      try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.filmGrain', '0'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu', renderScale: 1 })); } catch { /* fine */ }
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(480000);
    p.on('pageerror', (e) => console.log('page error:', e.message));
    await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${encodeURIComponent(at.systemId)}&renderer=gpu&gpuframe=1`);
    await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 240000 });
    await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 480000 }).catch(() => console.log('no card frame: the processor draws'));
    await p.evaluate(() => window.__pilot.takeHelm());
    await p.waitForTimeout(1500);
    // the storm the shots face: the weather's own (the ice giant's dark storm; Mavis 1102's great storm, the one that drifts farthest from any paint)
    const storm = await p.evaluate(async ([BODY, which]) => {
      const A = await import('/src/flight/atmosphere.js'), G = await import('/src/flight/greatstorm.js'), sc = window.__pilot.session.scene, b = sc.byId[BODY], W = A.weatherOf(b), mt = sc.mt || 0;
      const g = which === 'great' && A.greatOf(W) ? G.greatCenter(A.greatOf(W), mt) : null, S = W.storm;
      return g ? { which: 'great', lat: g.lat, lon: g.lon, mt } : { which: 'storm', lat: S.latitude, lon: S.longitude + S.driftRadS * mt, mt };
    }, [at.bodyId, key === 'mavis' ? 'great' : 'storm']);
    console.log(`${key}: ${storm.which} at ${(storm.lat * 57.2958).toFixed(1)}, ${(((storm.lon * 57.2958) % 360) + 360) % 360 | 0} deg (mission time ${storm.mt.toFixed(0)} s)`);
    /** Put the ship `distR` radii from the giant's middle over (lat, lon) looking at its middle (dist > 1), or `alt` km over a place looking along the ground toward the storm. */
    const place = (o) => p.evaluate(async ([o, BODY]) => {
      const Wd = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, b = s.scene.byId[BODY], V = Wd.v3, sh = s.ship;
      if (pl.freeCam) pl.leaveFreeCam();
      Object.assign(sh, { dock: null, atSpire: null, dockSpire: null, lift: null, gear: false, mode: 'normal', throttle: 0, hull: 1, fuel: 1, heat: 0.1, shield: 1, redline: null, rlAsk: null, rot: [0, 0, 0], v: [0, 0, 0] });
      s.inside = false; s.at = null; s.comms.length = 0; s.views.ship = o.view || 'cockpit';
      const n = Wd.atLatLon(b, o.lat, o.lon);
      let p0, f;
      if (o.distR) { p0 = V.mul(n, b.R * o.distR); f = V.mul(n, -1); } else {
        const t = Wd.atLatLon(b, o.tlat, o.tlon); p0 = V.mul(n, b.R + o.alt);
        const along = V.norm(V.sub(t, V.mul(n, V.dot(t, n)))); f = V.norm(V.add(along, V.mul(n, -0.12)));
      }
      const ref = o.distR ? Wd.atLatLon(b, Math.PI / 2, 0) : n, up = V.norm(V.sub(ref, V.mul(f, V.dot(ref, f)))); // (from afar the world's north up; low over it, the local up)
      const B = C.ortho(f, up); sh.fr = { kind: 'spin', id: b.id }; sh.p = p0; sh.f = B.f; sh.r = B.r; sh.u = B.u;
      return true;
    }, [o, at.bodyId]);
    const shot = async (name) => { const f = path.join(OUT, `${TAG}-${key}-${name}.png`); await p.screenshot({ path: f }); shots.push(path.relative(HERE, f)); console.log(`  ${path.relative(HERE, f)}`); };
    // 1. the flight's own picture of the giant over its storm
    await place({ lat: storm.lat, lon: storm.lon, distR: 3 });
    await p.waitForTimeout(REAL ? 1500 : 6000);
    await shot('flight');
    // 2. the system map's view of it, turned to face the same way (its face made at once where the build has one: giant-mapface.js)
    await p.evaluate(async ([BODY, storm]) => {
      const pl = window.__pilot, sc = pl.session.scene, b = sc.byId[BODY], M = await import('/src/flight/sysmap.js'), Wd = await import('/src/flight/world3d.js');
      pl.press('2');
      await new Promise((ok) => setTimeout(ok, 500));
      const P = pl.panel; if (!P || P.kind !== 'map') return;
      const d = Wd.fromBody(b, Wd.atLatLon(b, storm.lat, storm.lon));
      P.focus = M.worldFocus(sc, BODY); P.focus.zoom = Math.min(M.ZOOM_HI || 3, 3); P.focus.yaw = Math.atan2(d[0], -d[1]); P.focus.pitch = Math.max(-1.2, Math.min(1.2, Math.asin(d[2])));
      try { const F = await import('/src/flight/giant-mapface.js'); F.giantMapFaceNow(b, sc.texSeed, F.weatherClock(sc), sc.mt || 0); } catch { /* (a build without it: the texture) */ }
      P.focus.pick = `storm:${BODY}:${storm.which}`; // (the storm picked, where the build lists storms; else the selector falls back to the world)
    }, [at.bodyId, storm]);
    await p.waitForTimeout(REAL ? 1500 : 5000);
    await shot('map');
    // 3. low over the clouds, 6 degrees of longitude from the storm, looking toward it; the storm targeted where the build has storms as targets
    await p.evaluate(() => { const pl = window.__pilot; for (let i = 0; i < 4 && pl.panel; i++) pl.press('Escape'); });
    await place({ lat: storm.lat + 0.05, lon: storm.lon - 0.1, alt: 400, tlat: storm.lat, tlon: storm.lon });
    await p.evaluate(([BODY, which]) => { const pl = window.__pilot, id = `storm:${BODY}:${which}`; if (pl.wp.info(id)) pl.session.target = id; }, [at.bodyId, storm.which]);
    await p.waitForTimeout(REAL ? 1500 : 6000);
    await shot('hud');
    const hud = await p.evaluate(() => { const o = window.__pilot.wp.opts(), t = o && o.target; return t ? { name: t.name, kind: t.kind, label: t.kindLabel } : null; });
    console.log('  target:', JSON.stringify(hud));
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }
console.log(`${shots.length} shots (${REAL ? 'real card' : 'SwiftShader'})`);
