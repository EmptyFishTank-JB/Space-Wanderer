// The float frame's before/after pictures and numbers (docs/float-frame/README.md): the real game at 1X on the HIGH preset, the card's one frame, one scene held still (the clock stopped), drawn
// with the frame as it was (RGBA8, ?gpucolor=ldr) and as a float frame (RGBA16F) from the very same state, the color mode switched in the page. Each scene is also drawn twice in the old
// mode, so what the two differ by with nothing changed (the noise floor) is known.
//
//   node tools/float-frame-shots.mjs [--only space,sun,station,surface,sea,giant,cockpit-a,cockpit-b] [--out docs/float-frame] [--scale 4] [--realgpu] [--time]
//     --scale   the saved pictures' enlargement (nearest); the numbers are of the 320 x 180 picture itself
//     --set     settings over the HIGH preset, id=value comma apart (--set bloom=0: what the float frame changes with no bloom)
//     --time    also the frame's time in each mode, medians over frames each closed by gl.finish (on SwiftShader: for shape only)
//   -> <out>/<scene>-ldr.png, <scene>-hdr.png, numbers.json
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'float-frame'))), ONLY = opt('--only', '').split(',').filter(Boolean), K = Number(opt('--scale', 4)), TIME = args.includes('--time');
const SET = opt('--set', '').split(',').filter(Boolean).map((kv) => kv.split('=')); // (settings over the preset: --set bloom=0,aa=off: which pass a difference comes from)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(realGpu()));
fs.mkdirSync(OUT, { recursive: true });
const base = `http://127.0.0.1:${srv.address().port}`;
const Q = 'skipmenu=1&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gpufx=1&gputrack=1&gpureal=1';

async function open(system) {
  const ctx = await browser.newContext({ viewport: { width: 320, height: 180 } });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu' })); } catch { /* fine */ }
    // the clock that can be stopped (window.__still(true)): the frames go on being drawn, nothing moves
    let at = null;
    const now = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window);
    performance.now = () => (at ?? now());
    window.requestAnimationFrame = (cb) => raf((ts) => cb(at ?? ts));
    window.__still = (on) => { at = on ? now() : null; };
    window.__realNow = now;
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(600000);
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('console error:', m.text().slice(0, 200)); else if (m.type() === 'warning' && /shader|WebGL|framebuffer/i.test(m.text())) console.log('console warning:', m.text().slice(0, 300)); });
  await p.goto(`${base}/?${Q}&system=${system}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.evaluate(async (SET) => {
    const G = await import('/src/render/graphics.js');
    for (const [id, v] of Object.entries(G.PRESETS.HIGH)) G.setGfx(id, v);
    G.setGfx('renderScale', 1); G.setGfx('renderer', 'gpu');
    for (const id of ['grain', 'fringes', 'corners']) G.setGfx(id, 0); // (the grain is random every frame: two pictures of one still scene would differ by it)
    try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 60; P.PREP.nearK = 1; } catch { /* fine */ }
    window.__pilot.devOcean?.({ mode: 'ground' });
    window.__pilot.dev?.devOcean?.({ mode: 'ground' });
    for (const [id, v] of SET) G.setGfx(id, Number.isNaN(Number(v)) ? v : Number(v));
  }, SET);
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 300000 }).catch(() => console.log('the card frame did not come on'));
  return p;
}

/** A free camera at a place about a body: { body, lat, sun (the star's cosine there, to find the longitude), altM (over the ground), heading (rad from toward the sun), pitch (rad, down negative), wet, far (radii from the center, looking at it) }. */
const place = (p, q) => p.evaluate(async (q) => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, sc = pl.session.scene, body = sc.byId[q.body], sh = pl.session.ship, V = W.v3;
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  if (!pl.session.fcam) pl.enterFreeCam();
  const Lb = W.toBody(body, V.norm(V.mul(body.c, -1))), lat = q.lat ?? 0.2;
  let lon = 0, best = 9;
  for (let k = 0; k < 1440; k++) {
    const n = W.atLatLon(body, lat, (k / 1440) * 2 * Math.PI), d = Math.abs(V.dot(n, Lb) - (q.sun ?? 0.6));
    if (d < best && (q.wet == null || !!W.wetAt(body, n) === q.wet)) { best = d; lon = (k / 1440) * 2 * Math.PI; }
  }
  const n = W.atLatLon(body, lat, lon), side = V.norm(V.cross(n, Lb)), fore = V.cross(side, n), h = q.heading ?? 0.5, head = V.add(V.mul(fore, Math.cos(h)), V.mul(side, Math.sin(h)));
  const away = V.norm(V.add(n, V.mul(head, -0.4 / body.R)));
  sh.gear = true; C.placeOnGround(sc, sh, body.id, away, head); sh.v = [0, 0, 0];
  let P, look;
  if (q.far) {
    const off = V.norm(V.add(n, V.mul(side, q.off ?? 0)));
    P = V.mul(off, body.R * q.far);
    const at = V.mul(off, 0), tilt = V.norm(V.add(V.sub(at, P), V.mul(side, body.R * q.far * (q.turn ?? 0))));
    look = tilt; sh.p = V.add(P, V.mul(side, 1.5)); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false;
  } else {
    const g = V.mul(n, body.R + Math.max(0, W.relief(body, n)));
    P = V.add(g, V.mul(n, (q.altM ?? 14) / 1000));
    const pitch = q.pitch ?? -0.16;
    look = V.norm(V.add(V.mul(head, Math.cos(pitch)), V.mul(n, Math.sin(pitch))));
  }
  const up0 = Math.abs(V.dot(look, n)) > 0.95 ? side : n, r = V.norm(V.cross(look, up0)), u = V.cross(r, look), fc = pl.session.fcam;
  Object.assign(fc, { p: V.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, V.cross(look, u)), u: W.fromBody(body, u), hud: false, note: null, fov: q.fov });
  return { lon, sunDot: +V.dot(n, Lb).toFixed(2) };
}, q);

/** The Beetle's cab (tools/beetle-shots.mjs's placing), at two places: the star below the ground there (a) and well up (b). */
const beetle = (p, sun) => p.evaluate(async (sun) => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), T = await import('/src/vehicles/trailglass.js');
  const pl = window.__pilot, sc = pl.session.scene, body = sc.byId.p4, sh = pl.session.ship;
  await T.loadBeetle();
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  const Lb = W.toBody(body, W.v3.norm(W.v3.mul(body.c, -1)));
  let lon = 0, best = 9;
  for (let k = 0; k < 720; k++) { const d = Math.abs(W.v3.dot(W.atLatLon(body, 0.2, (k / 720) * 2 * Math.PI), Lb) - sun); if (d < best) { best = d; lon = (k / 720) * 2 * Math.PI; } }
  const start = W.atLatLon(body, 0.2, lon), r = C.makeCraft('rover', [0, 0, 0]);
  C.placeOnGround(sc, r, body.id, start, W.v3.norm(W.v3.cross(start, [0, 0, 1])));
  r.roverKit = 'empty'; r.roverUtility = 'survey'; r.lights = true; pl.session.rover = r;
  sh.gear = true; C.placeOnGround(sc, sh, body.id, W.v3.norm(W.v3.add(start, W.v3.mul(r.r, -0.2 / body.R))), r.f); sh.v = [0, 0, 0];
  if (pl.session.fcam) pl.leaveFreeCam();
  pl.dev.flying = 'rover'; pl.session.views.rover = 'cockpit'; pl.session.look = { on: true, yaw: 0, pitch: 0.25, roll: 0 };
}, sun);

const SCENES = {
  space: { system: 'real:sol', setup: (p) => place(p, { body: 'earth', far: 3, sun: 0.35, lat: 0.3, turn: 0.15 }) },
  sun: {
    system: 'real:sol',
    // over Earth's night edge, looking at the star: its disc, glare and the bloom round them
    setup: async (p) => {
      await place(p, { body: 'earth', far: 3, sun: 0.2, lat: 0.1 });
      await p.evaluate(async () => {
        const W = await import('/src/flight/world3d.js'), V = W.v3, pl = window.__pilot, fc = pl.session.fcam;
        const look = V.norm(V.add(V.mul(fc.p, -1), [0, 0, 0])), side = V.norm(V.cross(look, [0, 0, 1])), f = V.norm(V.add(look, V.mul(side, 0.12))), r = V.norm(V.cross(f, [0, 0, 1])), u = V.cross(r, f);
        Object.assign(fc, { f, r: V.cross(f, u), u, p: V.add(fc.p, V.mul(side, 0)) });
      });
    },
  },
  station: {
    system: 'mw1:0.-1.-1.4',
    settle: 25000, // (the hall's detailed model is loaded behind the game: under a loaded software card it comes late)
    setup: (p) => p.evaluate(async () => {
      const W = await import('/src/flight/world3d.js'), TR = await import('/src/flight/traffic.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sc = s.scene, st = sc.station;
      if (pl.flying !== 'ship') pl.takeHelm();
      if (s.ship.fr.kind !== 'station') { const sh = s.ship, q = C.ortho([-1, 0, 0], [0, 0, 1]); sh.mode = 'normal'; sh.fr = { kind: 'station' }; sh.dock = null; sh.p = [0, 0, -0.25]; sh.f = q.f; sh.r = q.r; sh.u = q.u; sh.v = [0, 0, 0]; sh.gear = false; }
      st.load = 0.92; s.traffic = TR.trafficAt(sc, sc.t, C.padHeld(s.ship));
      const fr = W.stationFrame(st, sc.t), V = W.v3, w = (q) => W.fromStation(fr, q), d = (q) => V.add(V.add(V.mul(fr.f, q[0]), V.mul(fr.r, q[1])), V.mul(fr.u, q[2]));
      if (!s.fcam) pl.enterFreeCam();
      const from = [380, 0, 40], to = [-200, 0, 20], f = V.norm(V.sub(w(to), w(from))), r = V.norm(V.cross(f, d([0, 0, 1]))), u = V.cross(r, f);
      Object.assign(s.fcam, { p: w(from), f, r, u, hud: false, note: null, fov: 1.5 });
    }),
  },
  surface: { system: 'real:sol', setup: (p) => place(p, { body: 'earth', sun: 0.5, lat: 0.62, wet: false, altM: 30, pitch: -0.08 }) },
  sea: { system: 'real:sol', setup: (p) => place(p, { body: 'earth', sun: 0.35, lat: 0.3, wet: true, altM: 20, pitch: -0.1, heading: 0.1 }) },
  giant: { system: 'real:sol', setup: (p) => place(p, { body: 'jupiter', far: 2.2, sun: 0.55, lat: 0.2, turn: 0.25 }) },
  'cockpit-a': { system: 'mw1:0.-1.-1.4', setup: (p) => beetle(p, -0.55) },
  'cockpit-b': { system: 'mw1:0.-1.-1.4', setup: (p) => beetle(p, 0.6) },
};

/** The picture as the page shows it (the game's own canvas, 320 x 180 here), as a data URL, after `frames` frames. */
const grab = (p, frames = 3) => p.evaluate(async (frames) => {
  for (let i = 0; i < frames; i++) await new Promise((ok) => requestAnimationFrame(ok));
  return new Promise((ok) => requestAnimationFrame(() => {
    const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; o.getContext('2d').drawImage(c, 0, 0);
    ok(o.toDataURL('image/png'));
  }));
}, frames);
const setMode = (p, mode) => p.evaluate(async (mode) => {
  const F = await import('/src/render/gpu/frame.js'), X = await import('/src/render/gpu/context.js');
  F.setColorMode(X.gpuDevice(), mode);
}, mode);
/** Two pictures against one another, and the big one saved. */
/** The last frame's trips to the processor (render-post.js stats.gpuFrame). */
const stats = (p) => p.evaluate(() => { const g = window.__pilot.dev.stats().gpuFrame; return g ? { tail: g.tail, readbacks: g.readbacks, readPixels: g.readPixels, pictures: g.pictures, uploads: g.uploads, passes: g.passes, syncs: g.syncs } : null; });
const compare = (p, a, b) => p.evaluate(async ([a, b]) => {
  const load = (u) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = u; });
  const px = async (u) => { const i = await load(u), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height).data; };
  const A = await px(a), B = await px(b);
  let n = 0, sum = 0, max = 0, over2 = 0, over16 = 0, up = 0, down = 0, la = 0, lb = 0, wa = 0, wb = 0;
  const darkA = new Set(), darkB = new Set();
  for (let k = 0; k < A.length; k += 4) {
    let d = 0;
    for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(A[k + c] - B[k + c]));
    const ya = (A[k] * 77 + A[k + 1] * 150 + A[k + 2] * 29) >> 8, yb = (B[k] * 77 + B[k + 1] * 150 + B[k + 2] * 29) >> 8;
    n++; sum += d; max = Math.max(max, d); if (d > 2) over2++; if (d > 16) over16++; if (yb > ya + 2) up++; if (yb < ya - 2) down++;
    la += ya; lb += yb;
    if (Math.max(A[k], A[k + 1], A[k + 2]) === 255) wa++;
    if (Math.max(B[k], B[k + 1], B[k + 2]) === 255) wb++;
    if (ya < 40) darkA.add((A[k] << 16) | (A[k + 1] << 8) | A[k + 2]);
    if (yb < 40) darkB.add((B[k] << 16) | (B[k + 1] << 8) | B[k + 2]);
  }
  const pc = (v) => +((100 * v) / n).toFixed(2);
  return { meanDiff: +(sum / n).toFixed(3), maxDiff: max, pctOver2: pc(over2), pctOver16: pc(over16), pctBrighter: pc(up), pctDarker: pc(down), meanLuma: [+(la / n).toFixed(2), +(lb / n).toFixed(2)], pctClipped: [pc(wa), pc(wb)], darkColors: [darkA.size, darkB.size] };
}, [a, b]);
const save = async (p, url, file) => {
  const big = await p.evaluate(async ([u, K]) => {
    const i = await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = u; });
    const c = document.createElement('canvas'); c.width = i.width * K; c.height = i.height * K;
    const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(i, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  }, [url, K]);
  fs.writeFileSync(file, Buffer.from(big.split(',')[1], 'base64'));
};
/** The frame's time now: medians over frames each closed by gl.finish (the clock running: what moves, moves). */
const timed = (p) => p.evaluate(async () => {
  const X = await import('/src/render/gpu/context.js'), gl = X.gpuDevice().gl, T = [];
  for (let i = 0; i < 12; i++) {
    await new Promise((ok) => requestAnimationFrame(ok));
    const t0 = window.__realNow();
    await new Promise((ok) => requestAnimationFrame(ok));
    gl.finish();
    T.push(window.__realNow() - t0);
  }
  T.sort((a, b) => a - b);
  return +T[6].toFixed(1);
});

const NUMBERS = fs.existsSync(path.join(OUT, 'numbers.json')) ? JSON.parse(fs.readFileSync(path.join(OUT, 'numbers.json'), 'utf8')) : {};
try {
  for (const [name, S] of Object.entries(SCENES)) {
    if (ONLY.length && !ONLY.includes(name)) continue;
    const t0 = Date.now();
    const p = await open(S.system);
    await S.setup(p);
    await p.waitForTimeout(S.settle ?? 3000);
    await grab(p, 20);
    if (name.startsWith('cockpit')) await grab(p, 20);
    await p.evaluate(() => window.__still(true));
    await grab(p, 4);
    await setMode(p, 'ldr');
    const a = await grab(p), a2 = await grab(p);
    const was = await stats(p);
    await setMode(p, 'hdr');
    const b = await grab(p);
    const R = { mode: await p.evaluate(async () => { const X = await import('/src/render/gpu/context.js'), F = await import('/src/render/gpu/frame.js'), d = X.gpuDevice(); return { probe: F.probeHdr(d.gl), frame: F.frameOf(d).colorMode }; }) };
    R.noise = await compare(p, a, a2);
    R.diff = await compare(p, a, b);
    R.frame = { ldr: was, hdr: await stats(p) };
    await save(p, a, path.join(OUT, `${name}-ldr.png`));
    await save(p, b, path.join(OUT, `${name}-hdr.png`));
    if (TIME) {
      await p.evaluate(() => window.__still(false));
      R.ms = {};
      for (const m of ['ldr', 'hdr']) { await setMode(p, m); await grab(p, 6); R.ms[m] = await timed(p); }
    }
    NUMBERS[name] = R;
    console.log(name, `${((Date.now() - t0) / 1000).toFixed(0)}s`, JSON.stringify(R));
    fs.writeFileSync(path.join(OUT, 'numbers.json'), JSON.stringify(NUMBERS, null, 1) + '\n');
    await p.context().close();
  }
} finally { await browser.close(); srv.close(); }
