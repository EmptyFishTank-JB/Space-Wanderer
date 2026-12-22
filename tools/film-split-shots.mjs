// The film look's three settings, photographed on the card (docs/film-split/): index.html in headless Chromium (SwiftShader) on the GPU,
// one flight scene (the free camera beside the ship over a planet) with the clock stopped, and a picture with all three off, each alone
// and all three, at STRONG so they can be seen. Each is taken with the card's film pass, and how the picture reached it is printed
// (card: the frame's own texture, nothing sent up or read back; upload: a canvas sent up).
//   node tools/film-split-shots.mjs [--out DIR] [--level 2]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchOptions, loadChromium, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'film-split'))), LEVEL = Number(opt('--level', '2'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await (await loadChromium()).launch(launchOptions(realGpu()));
fs.mkdirSync(OUT, { recursive: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
await ctx.addInitScript(() => {
  try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu', renderScale: 2 })); localStorage.setItem('space-wanderer.renderScale', '2'); } catch { /* fine */ }
  // the frames held on request, and the clock stopped with them: the same moment each time it is let draw
  const raf = window.requestAnimationFrame.bind(window), now = performance.now.bind(performance), queue = [];
  let held = null, ts = 0;
  performance.now = () => (held === null ? now() : held);
  window.requestAnimationFrame = (cb) => (held === null ? raf((t) => (held === null ? cb(t) : queue.push(cb))) : (queue.push(cb), 0));
  window.__hold = () => { held = now(); ts = held; };
  window.__draw = (n) => new Promise((done) => { const one = (i) => raf(() => { ts += 0.001; for (const cb of queue.splice(0)) cb(ts); if (i + 1 < n) one(i + 1); else done(); }); one(0); });
});
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
try {
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=real:sol&gpureal=1`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 180000 });
  await p.waitForTimeout(3000);
  await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' })); // (out flying)
  await p.waitForTimeout(2000);
  // the ship in a low orbit, seen from the free camera behind and to one side, the world under it
  await p.evaluate(async () => {
    const W = await import('/src/flight/world3d.js'), V = W.v3;
    const pl = window.__pilot, sc = pl.session.scene, sh = pl.session.ship, body = sc.byId.earth;
    sh.dock = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id }; sh.gear = false;
    const sun = W.toBody(body, V.norm(V.mul(body.c, -1))), side = V.norm(V.cross(sun, [0, 0, 1])), up = V.norm(V.add(sun, V.mul(side, 0.7)));
    const fwd = V.norm(V.cross([0, 0, 1], up)), at = V.mul(up, body.R + 180);
    sh.p = at; sh.f = fwd; sh.u = up; sh.r = V.cross(fwd, up); sh.v = [0, 0, 0]; // (the spin frame: in the world's own terms; the free camera is in space's)
    if (!pl.session.fcam) pl.enterFreeCam();
    const r = V.norm(V.cross(fwd, up)), cam = V.add(at, V.add(V.add(V.mul(fwd, -0.22), V.mul(r, 0.14)), V.mul(up, 0.09)));
    const dir = V.norm(V.sub(V.add(at, V.mul(up, -0.03)), cam)), rr = V.norm(V.cross(dir, up)), uu = V.cross(rr, dir);
    Object.assign(pl.session.fcam, { p: V.add(body.c, W.fromBody(body, cam)), f: W.fromBody(body, dir), r: W.fromBody(body, rr), u: W.fromBody(body, uu), hud: false, note: null, fov: 1.1 });
  });
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 180000 }).catch(() => console.log('the card frame did not come on'));
  await p.waitForTimeout(8000);
  await p.evaluate(() => window.__hold());
  const L = LEVEL;
  const SHOTS = { 'all-off': [0, 0, 0], 'grain-only': [L, 0, 0], 'fringes-only': [0, L, 0], 'corners-only': [0, 0, L], 'all-on': [L, L, L] };
  for (const [name, [grain, fringes, corners]] of Object.entries(SHOTS)) {
    const how = await p.evaluate(async ([g, f, c]) => {
      const F = await import('/src/render/film.js'), { gpuPost } = await import('/src/render/gpu/post-gl.js');
      F.setFilmPart('grain', g); F.setFilmPart('fringes', f); F.setFilmPart('corners', c);
      await window.__draw(2);
      const X = gpuPost(), before = X && X.filmFrom ? { ...X.filmFrom } : null;
      await window.__draw(2);
      const after = X && X.filmFrom;
      return after ? Object.fromEntries(Object.keys(after).map((k) => [k, after[k] - (before ? before[k] : 0)])) : 'no card';
    }, [grain, fringes, corners]);
    await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(OUT, `${name}.png`) });
    console.log(name, JSON.stringify(how), path.relative(ROOT, path.join(OUT, `${name}.png`)));
  }
} finally { await browser.close(); srv.close(); }
