// A lamp hidden behind a hull shows no glare (docs/lamp-occlusion/README.md): the player's survey ship in space, its navigation lights on, seen in the free camera from below and from
// behind at a few distances, the real game at 1X on the HIGH preset (the card's one frame, the float frame and its glare's cross), the clock stopped. Each view drawn twice from the very
// same state: the occlusion test off ("before": HALO_OCC.on = false, as the game was) and on ("after"). Also the frame's own numbers (readbacks, passes) and, with --time, its time.
//
//   node tools/lamp-occlusion-shots.mjs [--out docs/lamp-occlusion] [--scale 3] [--realgpu] [--time] [--preset HIGH|ULTRA] [--only under,behind,cockpit,chase]
//   -> <out>/<scene>-before.png, <scene>-after.png (a strip of the distances), numbers.json
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const PRESET = opt('--preset', 'HIGH').toUpperCase(), OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'lamp-occlusion'))), K = Number(opt('--scale', 3)), TIME = args.includes('--time'), REAL = realGpu(args), ONLY = opt('--only', '').split(',').filter(Boolean);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream' };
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
const base = `http://127.0.0.1:${srv.address().port}`;
const Q = 'skipmenu=1&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gpufx=1&gputrack=1&gpureal=1';

async function open() {
  const ctx = await browser.newContext({ viewport: { width: 320, height: 180 } });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu' })); } catch { /* fine */ }
    let at = null;
    const now = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window);
    performance.now = () => (at ?? now());
    window.requestAnimationFrame = (cb) => raf((ts) => cb(at ?? ts));
    window.__still = (on) => { at = on ? now() : null; };
    window.__advance = (ms) => { if (at != null) at += ms; };
    window.__realNow = now;
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(600000);
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('console error:', m.text().slice(0, 300)); else if (m.type() === 'warning' && /shader|framebuffer/i.test(m.text())) console.log('console warning:', m.text().slice(0, 300)); });
  await p.goto(`${base}/?${Q}&system=mw1:0.-1.-1.4`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.evaluate(async (PRESET) => {
    const G = await import('/src/render/graphics.js');
    for (const [id, v] of Object.entries(G.PRESETS[PRESET])) G.setGfx(id, v);
    G.setGfx('renderScale', 1); G.setGfx('renderer', 'gpu');
    for (const id of ['grain', 'fringes', 'corners']) G.setGfx(id, 0);
  }, PRESET);
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 300000 }).catch(() => console.log('the card frame did not come on'));
  return p;
}

/** The ship held still in open space (the station's frame, 2 km out), the nav lights on (night: the hull lit only by the lamps and the star). */
const holdShip = (p) => p.evaluate(async () => {
  const C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sh = s.ship;
  if (pl.flying !== 'ship') pl.takeHelm();
  const q = C.ortho([-1, 0, 0], [0, 0, 1]);
  Object.assign(sh, { mode: 'normal', fr: { kind: 'station' }, dock: null, atSpire: null, dockSpire: null, p: [2, 0.4, -0.3], f: q.f, r: q.r, u: q.u, v: [0, 0, 0], gear: false, throttle: 0 });
  s.inside = false; s.look = null; s.comms.length = 0;
});
/** The free camera `d` m from the ship's middle along its axes' direction dir = [fore, right, up] (normalized), looking at it. */
const camAt = (p, dir, d) => p.evaluate(async ([dir, d]) => {
  const C = await import('/src/flight/craft.js'), W = await import('/src/flight/world3d.js'), V = W.v3, pl = window.__pilot, s = pl.session;
  if (!s.fcam) pl.enterFreeCam();
  const w = C.worldOf(s.scene, s.ship), off = V.norm(V.add(V.add(V.mul(w.f, dir[0]), V.mul(w.r, dir[1])), V.mul(w.u, dir[2])));
  const P = V.add(w.p, V.mul(off, d / 1000)), f = V.mul(off, -1), up0 = Math.abs(V.dot(f, w.u)) > 0.9 ? w.f : w.u, r = V.norm(V.cross(f, up0)), u = V.cross(r, f);
  Object.assign(s.fcam, { p: P, f, r, u, hud: false, note: null, attach: 'world', fov: null });
}, [dir, d]);
/** The cockpit (the bridge view), turned to look up and back past the cockpit's frame toward the ship's top lamps. */
const cockpit = (p, yaw, pitch) => p.evaluate(([yaw, pitch]) => {
  const pl = window.__pilot, s = pl.session;
  if (s.fcam) pl.leaveFreeCam('bridge');
  s.views.ship = 'bridge'; s.look = { on: true, yaw, pitch };
}, [yaw, pitch]);
/** The drive burning (the plume: render.js plumes) and four cargo canisters floating 20 to 60 m off the ship (the session's loot: each a canister with its beacon), or both taken away. */
const burnAndSalvage = (p, on) => p.evaluate((on) => {
  const s = window.__pilot.session, sh = s.ship;
  sh.throttle = on ? 1 : 0; sh.burn = on ? 1 : 0;
  s.loot = (s.loot || []).filter((l) => !l.lampShot);
  if (on) for (const [k, d] of [[-0.03, 0.025, 0.004], [-0.05, -0.03, -0.006], [0.02, 0.04, 0.01], [-0.012, -0.02, 0.016]].entries()) s.loot.push({ kind: 'cargo', fr: sh.fr, p: [sh.p[0] + d[0], sh.p[1] + d[1], sh.p[2] + d[2]], t: k * 1.7, lampShot: true });
}, on);
const setOcc = (p, on) => p.evaluate(async (on) => { const X = await import('/src/flight/gpu-fx.js'); X.HALO_OCC.on = on; X.GLOW_HDR.screen = on; }, on);

const grab = (p, frames = 3) => p.evaluate(async (frames) => {
  for (let i = 0; i < frames; i++) await new Promise((ok) => requestAnimationFrame(ok));
  return new Promise((ok) => requestAnimationFrame(() => {
    const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; o.getContext('2d').drawImage(c, 0, 0);
    ok(o.toDataURL('image/png'));
  }));
}, frames);
const stats = (p) => p.evaluate(() => { const st = window.__pilot.dev.stats(), g = st.gpuFrame; return g ? { readbacks: g.readbacks, readPixels: g.readPixels, passes: g.passes } : null; });
/** How many pixels differ by more than 16 levels, and the mean luma of each. */
const compare = (p, a, b) => p.evaluate(async ([a, b]) => {
  const load = (u) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = u; });
  const px = async (u) => { const i = await load(u), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height).data; };
  const A = await px(a), B = await px(b);
  let n = 0, over16 = 0, la = 0, lb = 0;
  for (let k = 0; k < A.length; k += 4) {
    let d = 0;
    for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(A[k + c] - B[k + c]));
    n++; if (d > 16) over16++;
    la += (A[k] * 77 + A[k + 1] * 150 + A[k + 2] * 29) >> 8; lb += (B[k] * 77 + B[k + 1] * 150 + B[k + 2] * 29) >> 8;
  }
  return { px16: over16, meanLuma: [+(la / n).toFixed(2), +(lb / n).toFixed(2)] };
}, [a, b]);
const save = async (p, urls, file) => {
  const big = await p.evaluate(async ([U, K]) => {
    const I = await Promise.all(U.map((u) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = u; })));
    const cols = Math.min(3, I.length), rows = Math.ceil(I.length / cols), w = I[0].width * K, h = I[0].height * K;
    const c = document.createElement('canvas'); c.width = cols * w + (cols - 1) * 2 * K; c.height = rows * h + (rows - 1) * 2 * K;
    const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    I.forEach((i, k) => g.drawImage(i, (k % cols) * (w + 2 * K), Math.floor(k / cols) * (h + 2 * K), w, h));
    return c.toDataURL('image/png');
  }, [urls, K]);
  fs.writeFileSync(file, Buffer.from(big.split(',')[1], 'base64'));
};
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

// the views: each a list of (direction in the ship's axes [fore, right, up], distance m), or the cockpit's look
const SCENES = {
  under: { views: [[[-0.25, 0.1, -1], 25], [[-0.25, 0.1, -1], 60], [[-0.25, 0.1, -1], 140]] },
  behind: { views: [[[-1, 0.15, -0.35], 30], [[-1, 0.15, -0.35], 80], [[-1, 0.15, -0.35], 180]] },
  cockpit: { cockpit: [[0.5, 0.35], [-0.6, 0.3], [0.9, -0.2]] },
  // (the owner's view of the starbursts: behind and over the ship, its drive burning, salvage canisters floating beside it)
  chase: { burn: true, views: [[[-1, 0, 0.3], 260], [[-1, 0.25, 0.35], 150], [[-0.6, -0.7, 0.4], 90]] },
};

const NF = path.join(OUT, 'numbers.json'), NUMBERS = fs.existsSync(NF) ? JSON.parse(fs.readFileSync(NF, 'utf8')) : {};
NUMBERS.card = REAL ? 'real GPU' : 'SwiftShader (software)';
try {
  const p = await open();
  await holdShip(p);
  await p.waitForTimeout(2000);
  await grab(p, 10);
  await p.evaluate(() => window.__still(true));
  // (the scene's clock set on to where the nav lights and beacons are at their brightest, sin(3 t) = 1 (render.js modelLamp), so the pictures show them lit: they blink; the free camera holds the
  // scene's clock, so it stays there)
  await camAt(p, [-1, 0, 0], 50);
  await p.evaluate(() => { const sc = window.__pilot.session.scene, t = sc.t; sc.t = t + (((((Math.PI / 2 - 3 * t) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / 3); });
  await grab(p, 3);
  NUMBERS.navPhase = +Math.sin(3 * (await p.evaluate(() => window.__pilot.session.scene.t))).toFixed(3);
  for (const [name, S] of Object.entries(SCENES)) {
    if (ONLY.length && !ONLY.includes(name)) continue;
    const shots = { before: [], after: [] }, R = { diff: [], frame: null };
    if (S.burn) await burnAndSalvage(p, true);
    const views = S.views || S.cockpit;
    for (const v of views) {
      if (S.views) await camAt(p, v[0], v[1]); else await cockpit(p, v[0], v[1]);
      await grab(p, 6);
      await setOcc(p, false); const a = await grab(p, 3);
      await setOcc(p, true); const b = await grab(p, 3);
      shots.before.push(a); shots.after.push(b);
      R.diff.push(await compare(p, a, b));
      R.frame = await stats(p);
    }
    if (TIME) { await p.evaluate(() => window.__still(false)); R.ms = {}; for (const on of [false, true]) { await setOcc(p, on); await grab(p, 6); R.ms[on ? 'after' : 'before'] = await timed(p); } await p.evaluate(() => window.__still(true)); }
    await save(p, shots.before, path.join(OUT, `${name}-before.png`));
    await save(p, shots.after, path.join(OUT, `${name}-after.png`));
    if (S.burn) await burnAndSalvage(p, false);
    NUMBERS[name] = R;
    console.log(name, JSON.stringify(R));
    fs.writeFileSync(NF, JSON.stringify(NUMBERS, null, 1) + '\n');
  }
  await p.context().close();
} finally { await browser.close(); srv.close(); }
