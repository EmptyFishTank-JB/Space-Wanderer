// A world seen as a ball, from a few thousand km out and from about 200 km, in the real game (index.html in headless Chromium, the free camera put where the picture
// wants it), over the land of the sunlit side. For checking the generated terrain from orbit: coasts, ranges, rivers, ice, the cube-face seams.
//   node tools/orbit-shots.mjs [--out docs/worlds/orbit] [--worlds earth:mw1:-1.-7.3.2:p4,earth2:mw1:6.-4.6.4:p2,rocky:mw1:4.-7.1.3:p1] [--alts 2.2,0.6,0.1]
//   -> <out>/<name>-<alt>.png   (alt in planet radii above the surface: 2.2 R is a few thousand km out; 0.03 R is a couple of hundred km)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'worlds', 'orbit')));
const WORLDS = opt('--worlds', 'earth1:mw1:-1.-7.3.2:p4,earth2:mw1:6.-4.6.4:p2,rocky1:mw1:4.-7.1.3:p1').split(',').map((s) => { const [name, ...r] = s.split(':'); return { name, body: r.pop(), system: r.join(':') }; });
const TIME = args.includes('--time'); // (--time: also the card's ball pass in ms a frame at each distance, wrapped round the drawers' draw())
const SOFT = args.includes('--software'); // (--software: the processor's renderer instead of the card's)
const CLEAR = args.includes('--clear'); // (--clear: the cloud layer left off the map as the page loads it, to see the ground)
const ALTS = opt('--alts', 'far:1.8,mid:0.5,near:0.03').split(',').map((s) => { const [n, v] = s.split(':'); return { n, v: +v }; }); // (altitude in radii)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(CLEAR && u === '/src/render/celestial.js' ? buf.toString().replace('clouds: cloudy ? clouds : null,', 'clouds: null,') : buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
fs.mkdirSync(OUT, { recursive: true });
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });
/** The free camera `alt` radii over the land of the sunlit side of a world, looking at the middle of the ball (at close range, down at the ground). */
const put = (BODY, alt, lat) => p.evaluate(async ([BODY, alt, lat]) => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], sh = pl.session.ship;
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  if (!pl.session.fcam) pl.enterFreeCam();
  const Lb = W.toBody(body, W.v3.norm(W.v3.mul(body.c, -1)));
  // (the longitude where the star stands about 40 degrees up and most of the ground round it is land)
  let lon = 0, bestScore = -1;
  for (const lt of [0.35, 0.1, 0.6, -0.2, -0.5, 0.85]) for (let k = 0; k < 360; k++) {
    const l = (k / 360) * 2 * Math.PI, n = W.atLatLon(body, lt, l);
    if (Math.abs(W.v3.dot(n, Lb) - 0.62) > 0.2) continue;
    let land = 0, tot = 0;
    for (let a = 0; a < 24; a++) for (const r of [0.15, 0.3, 0.45]) { const m = W.v3.norm(W.v3.add(n, W.v3.mul(W.v3.add(W.v3.mul(W.v3.cross(n, [0, 1, 0]), Math.cos(a / 24 * 6.283)), W.v3.mul(W.v3.cross(W.v3.cross(n, [0, 1, 0]), n), Math.sin(a / 24 * 6.283))), r))); tot++; if (!W.wetAt(body, m)) land++; }
    const s = land / tot - Math.abs(W.v3.dot(n, Lb) - 0.62); if (s > bestScore) { bestScore = s; lon = l; lat = lt; }
  }
  const n = W.atLatLon(body, lat, lon), up = Math.abs(n[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0];
  sh.gear = true; C.placeOnGround(sc, sh, body.id, n, W.v3.norm(W.v3.cross(n, up))); sh.v = [0, 0, 0]; // (the ship down on the ground below: the game has the world as its near ground)
  const dist = body.R * (1 + alt), P = W.v3.mul(n, dist), look = W.v3.mul(n, -1), rr = W.v3.norm(W.v3.cross(up, n)), uu = W.v3.cross(look, rr);
  const down = alt < 0.1 ? 0.5 : 0; // (close in, tilted forward so the horizon shows)
  const f = W.v3.norm(W.v3.add(look, W.v3.mul(W.v3.cross(rr, look), 0)));
  Object.assign(pl.session.fcam, { p: W.v3.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, f), r: W.fromBody(body, W.v3.norm(W.v3.cross(f, W.v3.cross(rr, f)))), u: W.fromBody(body, W.v3.norm(W.v3.cross(rr, f))), hud: false, note: null });
  sh.p = W.v3.add(P, W.v3.mul(rr, 1.5)); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false; // (the ship hung out beside the camera: the free camera is leashed to it)
  // r = f x u in this game's frames
  const fc = pl.session.fcam; fc.u = W.v3.norm(W.v3.sub(W.fromBody(body, [0, 1, 0]), W.v3.mul(fc.f, W.v3.dot(W.fromBody(body, [0, 1, 0]), fc.f)))); fc.r = W.v3.cross(fc.f, fc.u);
  return { lat, lon, score: bestScore };
}, [BODY, alt, lat]);
try {
  for (const w of WORLDS) {
    await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${w.system}${SOFT ? '' : '&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1'}`);
    await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 90000 });
    await p.waitForTimeout(2500);
    await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
    await p.evaluate(async () => { try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 40; P.PREP.nearK = 1; } catch { /* (before world-prep.js) */ } }); // (a software card draws a frame in a third of a second: the worlds' maps are made between frames, so give the slices room)
    for (const a of ALTS) {
      const r = await put(w.body, a.v, 0.35);
      // (wait for the fine map of the world, made in slices between frames: world-prep.js)
      await p.waitForFunction(async ([BODY]) => { let P; try { P = await import('/src/flight/world-prep.js'); } catch { return true; } const sc = window.__pilot.session.scene, b = sc.byId[BODY]; return P.prepState(b).hi || (b.b.type === 'gas_giant'); }, [w.body], { timeout: 120000, polling: 500 }).catch(() => console.log('no fine map for', w.body));
      await p.waitForTimeout(2200);
      if (TIME) {
        const T = await p.evaluate(async () => {
          const O = await import('/src/flight/gpu-ocean-draw.js'), Wd = await import('/src/flight/gpu-worlds-draw.js'), out = {};
          for (const [name, d] of [['ocean', O.gpuOceanReal()], ['worlds', Wd.gpuWorlds && Wd.gpuWorlds()]]) {
            if (!d || !d.draw) continue;
            if (!d._t) { const f = d.draw.bind(d); d._t = { n: 0, ms: 0 }; d.draw = (...a) => { const t0 = performance.now(); const r = f(...a); d._t.n++; d._t.ms += performance.now() - t0; return r; }; }
            d._t.n = 0; d._t.ms = 0;
          }
          await new Promise((ok) => setTimeout(ok, 3500));
          for (const [name, d] of [['ocean', O.gpuOceanReal()], ['worlds', Wd.gpuWorlds && Wd.gpuWorlds()]]) if (d && d._t) out[name] = { frames: d._t.n, ms: d._t.n ? +(d._t.ms / d._t.n).toFixed(2) : 0 };
          return out;
        });
        console.log(`ball pass ${w.name} ${a.n}: ${JSON.stringify(T)}`);
      }
      const file = path.join(OUT, `${w.name}-${a.n}${CLEAR ? '-clear' : ''}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file), JSON.stringify(r));
    }
  }
} finally { await browser.close(); srv.close(); }
