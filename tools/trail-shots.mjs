// The drives' trails (src/flight/engine-trail.js, the card's ribbons), pictured in the real game (index.html in headless Chromium: SwiftShader here, the machine's own card with --realgpu): the survey ship
// by the ice giant in Mavis 1102's system, in space (1,500 km over its cloud tops) and in its air (15 km over the 1-bar level, where a contrail forms), boosting and cruising, from the chase camera and
// from the side; each before (the old puffs, SpaceRenderer.oldTrails) and after. The game is held still for each picture and the flight stepped by the script at 30 steps a second with one frame
// drawn after each step (window.__pilot.step), so the trail is laid as it is in play; the boost runs also once at 10 frames a second (a step of 0.1 s a frame: no gaps however slow the frame).
//   node tools/trail-shots.mjs [--realgpu] [--out docs/trails/shots] [--only space-boost,space-cruise,air-boost,air-cruise] [--secs 4]
//   -> <out>/<scenario>-<before|after>-<chase|side>[-10fps].png (960 x 540), <out>/<scenario>-strip.png (320 x 180 cells: before chase, after chase, before side, after side[, after 10 fps]),
//      <out>/run.json (the frame times held at the air boost, new and old, SwiftShader's unless --realgpu; the ribbons and bytes a frame; readbacks)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { decodePng, encodePng } from './png.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const REAL = realGpu(args), OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'trails', 'shots'))), SECS = Number(opt('--secs', 4));
const ONLY = opt('--only', '') ? opt('--only', '').split(',') : null;
const { loadData } = await import(pathToFileURL(path.join(ROOT, 'tools/node-data.mjs')).href);
const { iceGiantAt } = await import(pathToFileURL(path.join(ROOT, 'src/space/authored.js')).href);
const { MW1_SEED } = await import(pathToFileURL(path.join(ROOT, 'src/space/world.js')).href);
const ICE = iceGiantAt(MW1_SEED, loadData().space);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.wasm': 'application/wasm', '.bin': 'application/octet-stream' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));
fs.mkdirSync(OUT, { recursive: true });
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => {
  try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.filmGrain', '0'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu', renderScale: 1 })); } catch { /* fine */ }
  let s = 0x2545f491; Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
});
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => { errors.push(e.message); console.log('page error:', e.message); });
p.on('console', (m) => { if (m.type() === 'error' || /shader|compile/i.test(m.text())) console.log('console:', m.text().slice(0, 400)); });

// the game held still (its clock frozen inside each frame), each drawn frame counted
const HOLD = `
  window.__holdReady = (async () => {
    const A = await import('/src/render/app.js'), P = A.TerrariumRenderer.prototype;
    if (P.__held) return true;
    P.__held = true; window.__fc = 0;
    const f0 = P.frame, pn = performance.now.bind(performance);
    P.frame = function (...a) {
      if (window.__T) window.__T.push(pn());
      if (!window.__still) { window.__fc++; return f0.apply(this, a); }
      const at = window.__stillAt ?? (window.__stillAt = pn());
      performance.now = () => at;
      this.last = at / 1000;
      try { return f0.apply(this, a); } finally { performance.now = pn; window.__fc++; }
    };
    return true;
  })();
`;
const cell = (buf) => { const im = decodePng(buf), k = im.w / 320, out = new Uint8Array(320 * 180 * 4); for (let y = 0; y < 180; y++) for (let x = 0; x < 320; x++) { const s = (Math.floor(y * k) * im.w + Math.floor(x * k)) * 4, d = (y * 320 + x) * 4; for (let c = 0; c < 4; c++) out[d + c] = im.data[s + c]; } return out; };
const strip = (cells) => { const W = cells.length * 322 - 2, H = 180, out = new Uint8Array(W * H * 4); cells.forEach((c, i) => { for (let y = 0; y < 180; y++) for (let x = 0; x < 320; x++) { const s = (y * 320 + x) * 4, d = (y * W + i * 322 + x) * 4; out[d] = c[s]; out[d + 1] = c[s + 1]; out[d + 2] = c[s + 2]; out[d + 3] = 255; } }); for (let i = 0; i < W * H; i++) out[i * 4 + 3] = 255; return encodePng({ w: W, h: H, data: out }); };

const report = { card: REAL ? 'real GPU' : 'SwiftShader (software: frame times are not the game\'s)', ice: ICE, scenarios: {} };
try {
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${encodeURIComponent(ICE.systemId)}&renderer=gpu&gpuframe=1`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 240000 });
  await p.evaluate(async () => { try { (await import('/src/render/gpu/context.js')).setWarmLimitsForTest(36e5, 9e5, 36e5); } catch { /* fine */ } });
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 480000 }).catch(() => console.log('no card frame: the processor draws'));
  await p.addScriptTag({ content: HOLD });
  await p.evaluate(() => window.__holdReady);
  await p.evaluate(() => window.__pilot.takeHelm());
  await p.waitForTimeout(800);

  /** The ship over the ice giant at alt km (over the 1-bar level), on the day side with the star `sunEl` degrees up, flying level east at speed (km/s); old: the old trail on the card. */
  const place = (o) => p.evaluate(async ([o, BODY]) => {
    const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), Rn = await import('/src/flight/render.js'), pl = window.__pilot, s = pl.session, sc = s.scene, b = sc.byId[BODY], V = W.v3, sh = s.ship;
    window.__still = true;
    if (pl.freeCam) pl.leaveFreeCam();
    Rn.SpaceRenderer.oldTrails = !!o.old;
    const R = pl.renderer; R.trailStats = null; if (R.trails) R.trails.reset(); if (R.trail) R.trail.length = 0; if (R.exLast) R.exLast.clear();
    sh.type = 'survey';
    Object.assign(sh, { dock: null, atSpire: null, dockSpire: null, lift: null, gear: false, mode: 'normal', throttle: o.throttle, hull: 1, fuel: 1, heat: 0.1, shield: 1, redline: null, rlAsk: null, rot: [0, 0, 0], faOff: false, boostT: 0, boostCD: 0 });
    s.inside = false; s.at = null; s.target = null; s.comms.length = 0; pl.dev.flying = 'ship'; s.views.ship = 'chase';
    const fr = { kind: 'spin', id: b.id };
    // (the longitude where the star stands sunEl up, searched: the body turns, so its own frame's longitudes are looked at in the world)
    let best = null;
    for (let i = 0; i < 72; i++) {
      const lon = (i / 72) * Math.PI * 2, n = W.atLatLon(b, 0.25, lon), up = C.dirToWorld(sc, fr, n), P = C.toWorld(sc, fr, V.mul(n, b.R + o.alt)), el = Math.asin(V.dot(up, V.norm(V.sub(sc.star.c, P)))) * 180 / Math.PI;
      if (!best || Math.abs(el - o.sunEl) < Math.abs(best.el - o.sunEl)) best = { lon, el, n };
    }
    const n = best.n, east = V.norm(V.cross([0, 0, 1], n)), B = C.ortho(east, V.norm(V.sub(n, V.mul(east, V.dot(n, east)))));
    sh.fr = fr; sh.p = V.mul(n, b.R + o.alt); sh.f = B.f; sh.r = B.r; sh.u = B.u; sh.v = V.mul(B.f, o.speed);
    return { name: b.name, sunEl: +best.el.toFixed(1) };
  }, [o, ICE.bodyId]);
  /** Fly secs, a frame drawn after every step of `step` s (holding the boost, the nose level). */
  const fly = (secs, step, boost) => p.evaluate(async ([secs, step, boost]) => {
    const pl = window.__pilot, s = pl.session, sh = s.ship, V = (await import('/src/flight/world3d.js')).v3;
    window.__still = true;
    const frame = async () => { const f0 = window.__fc; const t0 = performance.now(); while (window.__fc === f0 && performance.now() - t0 < 20000) await new Promise((ok) => setTimeout(ok, 5)); };
    for (let i = 0; i < Math.round(secs / step); i++) {
      if (boost) { sh.boostT = 3; sh.boostCD = 3; }
      const n = V.norm(sh.p), f = V.norm(V.sub(sh.f, V.mul(n, V.dot(sh.f, n)))); sh.f = f; sh.u = n; sh.r = V.mul(V.cross(f, n), -1); // (level)
      pl.step(step);
      await frame();
    }
    const R = pl.renderer;
    return { t: s.t, speed: V.len(sh.v) * 1000, alt: V.len(sh.p) - s.scene.byId[sh.fr.id].R, trail: R.trailStats || null, fx: R.fxLast || null, readbacks: R.stats.gpuFrame ? R.stats.gpuFrame.readbacks : null };
  }, [secs, step, boost]);
  const side = () => p.evaluate(async () => {
    const C = await import('/src/flight/craft.js'), V = (await import('/src/flight/world3d.js')).v3, pl = window.__pilot, s = pl.session, sh = s.ship;
    pl.enterFreeCam();
    const P = C.toWorld(s.scene, sh.fr, sh.p), f = C.dirToWorld(s.scene, sh.fr, sh.f), r = C.dirToWorld(s.scene, sh.fr, sh.r), u = C.dirToWorld(s.scene, sh.fr, sh.u);
    const eye = V.add(P, V.add(V.add(V.mul(r, 0.2), V.mul(f, -0.1)), V.mul(u, 0.05))), look = V.norm(V.sub(V.add(P, V.mul(f, -0.12)), eye));
    const rr = V.norm(V.cross(look, u)), uu = V.cross(rr, look);
    Object.assign(s.fcam, { p: eye, f: look, r: rr, u: uu, hud: false, note: null });
  });
  const settle = async () => { await p.evaluate(() => { window.__stillAt = null; }); await p.waitForTimeout(REAL ? 300 : 1200); };
  const shot = async (name) => { const f = path.join(OUT, `${name}.png`), buf = await p.screenshot({ path: f }); console.log(`  ${path.relative(ROOT, f)}`); return cell(buf); };
  const heldMs = () => p.evaluate(async () => { window.__T = []; await new Promise((ok) => setTimeout(ok, 3000)); const T = window.__T; window.__T = null; const d = T.slice(1).map((x, i) => x - T[i]).sort((a, b) => a - b); return d.length ? { frames: d.length, median: +d[d.length >> 1].toFixed(1), p90: +d[Math.floor(d.length * 0.9)].toFixed(1) } : null; });

  const SC = { 'space-boost': { alt: 1500, boost: true, speed: 0.46 }, 'space-cruise': { alt: 1500, boost: false, speed: 0.26 }, 'air-boost': { alt: 15, boost: true, speed: 0.46 }, 'air-cruise': { alt: 15, boost: false, speed: 0.26 } };
  for (const [name, S] of Object.entries(SC)) {
    if (ONLY && !ONLY.includes(name)) continue;
    const R = report.scenarios[name] = {}, cells = [];
    for (const old of [true, false]) {
      const tag = old ? 'before' : 'after';
      R[tag] = { place: await place({ alt: S.alt, sunEl: 28, speed: S.speed, throttle: 1, old }) };
      R[tag].flight = await fly(SECS, 1 / 30, S.boost);
      if (args.includes('--probe') && !old) console.log('probe', JSON.stringify(await p.evaluate(async () => {
        const pl = window.__pilot, R = pl.renderer, TB = R.trails, cam = pl.session.cam || R.o.cam, D = (await import('/src/flight/gpu-fx-draw.js')).gpuFx();
        if (!TB) return { none: true, cam: !!cam };
        const Rn = await import('/src/flight/render.js'), ex = Rn.exhaustsOf({ mesh: 'ship' }).map((e) => [e.p.map((v) => +v.toFixed(2)), +e.r.toFixed(2)]);
        const out = { ex, tracks: [...TB.idx.keys()], err: D && D.error, last: D && D.last, frKey: TB.frKey.filter(Boolean) };
        const i = TB.idx.values().next().value, N = TB.N, n = TB.count[i], X = R.o.frameXf(TB.fr[i]), c = R.o.cam;
        const ax = (P) => { const w = X ? X.toWorld(P) : P, d = [0, 1, 2].map((k) => (w[k] - c.p[k]) * 1000); return [d[0] * c.r[0] + d[1] * c.r[1] + d[2] * c.r[2], d[0] * c.u[0] + d[1] * c.u[1] + d[2] * c.u[2], d[0] * c.f[0] + d[1] * c.f[1] + d[2] * c.f[2]].map((v) => +v.toFixed(1)); };
        const at = (j) => { const s = i * N + (TB.head[i] + N - n + j) % N; return ax([TB.P[s * 3], TB.P[s * 3 + 1], TB.P[s * 3 + 2]]); };
        out.n = n; out.first = at(0); out.mid = at(n >> 1); out.newest = at(n - 1); out.head = ax([TB.hP[i * 3], TB.hP[i * 3 + 1], TB.hP[i * 3 + 2]]); out.t = R.o.t; out.hT = TB.hT[i]; out.H = TB.hH[i]; out.S = TB.hS[i]; out.A = TB.hA[i];
        return out;
      })));
      await settle();
      console.log(`${name}/${tag}: ${JSON.stringify(R[tag].flight)}`);
      const c1 = await shot(`${name}-${tag}-chase`);
      if (name === 'air-boost') R[tag].heldMs = await heldMs();
      await side(); await settle();
      const c2 = await shot(`${name}-${tag}-side`);
      await p.evaluate(() => window.__pilot.leaveFreeCam());
      cells.push([c1, c2]);
    }
    const all = [cells[0][0], cells[1][0], cells[0][1], cells[1][1]];
    if (S.boost) {
      await place({ alt: S.alt, sunEl: 28, speed: S.speed, throttle: 1, old: false });
      R.fps10 = await fly(SECS, 0.1, true);
      await side(); await settle();
      all.push(await shot(`${name}-after-side-10fps`));
      await p.evaluate(() => window.__pilot.leaveFreeCam());
    }
    const f = path.join(OUT, `${name}-strip.png`); fs.writeFileSync(f, strip(all)); console.log(`  ${path.relative(ROOT, f)}`);
  }
  await p.evaluate(async () => { (await import('/src/flight/render.js')).SpaceRenderer.oldTrails = false; });
} finally {
  report.errors = [...new Set(errors)].slice(0, 20);
  fs.writeFileSync(path.join(OUT, 'run.json'), `${JSON.stringify(report, null, 1)}\n`);
  console.log(`report: ${path.relative(ROOT, path.join(OUT, 'run.json'))}`);
  await browser.close();
  srv.close();
}
