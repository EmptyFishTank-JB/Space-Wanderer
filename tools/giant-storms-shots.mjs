// The giants' storms as real storms (2026-12-31, docs/giant-storms/README.md), photographed in the real game: index.html in Chromium, the pilot's session in the
// system of each giant, the ship put where the shot wants it. For each storm:
//   <tag>-<case>-far.png     from far orbit (three radii out, over the storm)
//   <tag>-<case>-close.png   from close orbit (six of the storm's widths over the cloud tops, set back toward the equator by 1.2, looking at it a little slant)
//   <tag>-<case>-map.png     the system map's world view of the giant, turned to face the storm (its face painted from the flight's cloud model, giant-mapface.js)
// Cases: mavis-great (Mavis 1102's great storm), mavis-storm (its weather's storm), ice-storm (the ice giant's dark storm), gen-storm (a generated giant's storm,
// p9 of mw1:0.0.0.14). Each giant is turned on its axis (its spin0, the shot's own) so the storm stands 30 degrees past noon: lit, with some slant light.
//
//   node tools/giant-storms-shots.mjs [--tag after] [--root DIR] [--only mavis-great,ice-storm] [--views far,close,map] [--out DIR] [--realgpu]
//
// --root serves another checkout (the "before" pictures: `git worktree add /tmp/x <sha>`, then --root /tmp/x --tag before). SwiftShader by default (the frame times are
// not the game's); --realgpu the card (the owner's RTX: `node tools/giant-storms-shots.mjs --realgpu --tag rtx`).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const ROOT = path.resolve(opt('--root', HERE)), TAG = opt('--tag', 'after'), REAL = realGpu(args);
const OUT = path.resolve(opt('--out', path.join(HERE, 'docs', 'giant-storms', 'shots')));
const ONLY = opt('--only', 'mavis-great,mavis-storm,ice-storm,gen-storm').split(','), VIEWS = opt('--views', 'far,close,map').split(',');
const { loadData } = await import(pathToFileURL(path.join(HERE, 'tools/node-data.mjs')).href);
const { mavisAt, iceGiantAt } = await import(pathToFileURL(path.join(HERE, 'src/space/authored.js')).href);
const { MW1_SEED } = await import(pathToFileURL(path.join(HERE, 'src/space/world.js')).href);
const space = loadData().space, M = mavisAt(MW1_SEED, space), I = iceGiantAt(MW1_SEED, space);
const CASES = {
  'mavis-great': { systemId: M.systemId, bodyId: M.bodyId, which: 'great' },
  'mavis-storm': { systemId: M.systemId, bodyId: M.bodyId, which: 'storm' },
  'ice-storm': { systemId: I.systemId, bodyId: I.bodyId, which: 'storm' },
  'gen-storm': { systemId: 'mw1:0.0.0.14', bodyId: 'p9', which: 'storm' },
};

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
    const at = CASES[key];
    if (!at) { console.log(`no case ${key}`); continue; }
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
    await ctx.addInitScript(() => {
      try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.filmGrain', '0'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu', renderScale: 1 })); } catch { /* fine */ }
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(480000);
    p.on('pageerror', (e) => console.log('page error:', e.message));
    p.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text().slice(0, 300)); });
    await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${encodeURIComponent(at.systemId)}&renderer=gpu&gpuframe=1`);
    await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 240000 });
    await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 480000 }).catch(() => console.log('no card frame: the processor draws'));
    await p.evaluate(() => window.__pilot.takeHelm());
    await p.waitForTimeout(1500);
    // the storm, and the giant turned so it stands 30 degrees past noon
    const storm = await p.evaluate(async ([BODY, which]) => {
      const A = await import('/src/flight/atmosphere.js'), G = await import('/src/flight/greatstorm.js'), Wd = await import('/src/flight/world3d.js');
      const sc = window.__pilot.session.scene, b = sc.byId[BODY], W = A.weatherOf(b), mt = sc.mt || 0, V = Wd.v3;
      const g = which === 'great' && A.greatOf(W) ? G.greatCenter(A.greatOf(W), mt) : null, S = W.storm;
      const s = g ? { which: 'great', lat: g.lat, lon: g.lon, mt } : { which: 'storm', lat: S.latitude, lon: S.longitude + S.driftRadS * mt, mt };
      const ax = b.basis[2], Ld = V.norm(V.mul(b.c, -1)), perp = V.norm(V.sub(Ld, V.mul(ax, V.dot(Ld, ax))));
      const n = Wd.rotate(Wd.atLatLon(b, 0, s.lon), b.axis, b.spin), np = V.norm(V.sub(n, V.mul(ax, V.dot(n, ax)))); // (atLatLon is body-fixed: turned by the spin into the world)
      const now = Math.atan2(V.dot(V.cross(perp, np), ax), V.dot(perp, np)); // (the storm's meridian past the star's noon, about the axis)
      b.spin0 = (b.spin0 || 0) - now + 0.52;
      Wd.advance(sc, mt);
      s.width = g ? A.greatOf(W).width : S.width;
      return s;
    }, [at.bodyId, at.which]);
    console.log(`${key}: ${storm.which} at ${(storm.lat * 57.2958).toFixed(1)}, ${(((storm.lon * 57.2958) % 360) + 360) % 360 | 0} deg (mission time ${storm.mt.toFixed(0)} s)`);
    /** Put the ship `distR` radii from the giant's middle over (lat, lon) looking at that place (tilt: the look turned that far toward the star's side). */
    const place = (o) => p.evaluate(async ([o, BODY]) => {
      const Wd = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, b = s.scene.byId[BODY], V = Wd.v3, sh = s.ship;
      if (pl.freeCam) pl.leaveFreeCam();
      Object.assign(sh, { dock: null, atSpire: null, dockSpire: null, lift: null, gear: false, mode: 'normal', throttle: 0, hull: 1, fuel: 1, heat: 0.1, shield: 1, redline: null, rlAsk: null, rot: [0, 0, 0], v: [0, 0, 0] });
      s.inside = false; s.at = null; s.comms.length = 0; s.views.ship = 'cockpit';
      const n = Wd.atLatLon(b, o.lat, o.lon), eq = Wd.atLatLon(b, o.lat - Math.sign(o.lat || 1) * (o.back || 0), o.lon);
      const p0 = V.add(b.c, V.mul(eq, b.R * o.distR)), tgt = V.add(b.c, V.mul(n, b.R)), f = V.norm(V.sub(tgt, p0));
      const ref = b.basis[2], up = V.norm(V.sub(ref, V.mul(f, V.dot(ref, f))));
      const B = C.ortho(f, up); sh.fr = { kind: 'spin', id: b.id }; sh.p = V.sub(p0, b.c); sh.f = B.f; sh.r = B.r; sh.u = B.u;
      return true;
    }, [o, at.bodyId]);
    const shot = async (name) => { const f = path.join(OUT, `${TAG}-${key}-${name}.png`); await p.screenshot({ path: f }); shots.push(path.relative(HERE, f)); console.log(`  ${path.relative(HERE, f)}`); };
    if (VIEWS.includes('far')) { await place({ lat: storm.lat, lon: storm.lon, distR: 3 }); await p.waitForTimeout(REAL ? 1500 : 7000); await shot('far'); }
    // (close: six of the storm's widths over the tops, set back toward the equator by 1.2 of them so it is seen a little slant, as from a low orbit)
    if (VIEWS.includes('close')) { await place({ lat: storm.lat, lon: storm.lon, distR: 1 + 6 * storm.width, back: 1.2 * storm.width }); await p.waitForTimeout(REAL ? 1500 : 7000); await shot('close'); }
    if (VIEWS.includes('map')) {
      await p.evaluate(async ([BODY, storm]) => {
        const pl = window.__pilot, sc = pl.session.scene, b = sc.byId[BODY], Ms = await import('/src/flight/sysmap.js'), Wd = await import('/src/flight/world3d.js');
        pl.press('2');
        await new Promise((ok) => setTimeout(ok, 500));
        const P = pl.panel; if (!P || P.kind !== 'map') return;
        const d = Wd.fromBody(b, Wd.atLatLon(b, storm.lat, storm.lon));
        P.focus = Ms.worldFocus(sc, BODY); P.focus.zoom = Math.min(Ms.ZOOM_HI || 3, 3); P.focus.yaw = Math.atan2(d[0], -d[1]); P.focus.pitch = Math.max(-1.2, Math.min(1.2, Math.asin(d[2])));
        try { const F = await import('/src/flight/giant-mapface.js'); F.giantMapFaceNow(b, sc.texSeed, F.weatherClock(sc), sc.mt || 0); } catch { /* (a build without it: the texture) */ }
        P.focus.pick = `storm:${BODY}:${storm.which}`;
      }, [at.bodyId, storm]);
      await p.waitForTimeout(REAL ? 1500 : 5000);
      await shot('map');
    }
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }
console.log(`${shots.length} shots (${REAL ? 'real card' : 'SwiftShader'})`);
