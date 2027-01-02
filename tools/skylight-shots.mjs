// Sky light (src/flight/skylight.js, gpu-skylight.js, the models' shader: gpu-models-glsl.js), before and after: the real game at 1X on the HIGH preset, the card's one frame, a ship
// (or a station) held still, drawn three times from the very same state: the SKY LIGHT row OFF (before: the star, planetshine and the space's flat ambient, as the game had it), LOW (the
// surroundings' diffuse light) and HIGH (after: and their reflections). Each scene's numbers (the cube's disks, ring, air, its draws and time) are read from the renderer's stats.
//
//   node tools/skylight-shots.mjs [--only deep-space,damian-day,damian-night,mavis-air,ice-giant,station,saturn-rings] [--out docs/skylight] [--scale 3] [--realgpu] [--time]
//     --time    also the frame's time OFF and HIGH, medians over frames each closed by gl.finish (on SwiftShader: for shape only)
//   -> <out>/<scene>-before.png, -low.png, -after.png, <out>/sheet.png (before | low | after, a row a scene), numbers.json
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'skylight'))), ONLY = opt('--only', '').split(',').filter(Boolean), K = Number(opt('--scale', 3)), TIME = args.includes('--time'), REAL = realGpu(args);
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
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('console error:', m.text().slice(0, 600)); else if (m.type() === 'warning' && /shader|framebuffer/i.test(m.text())) console.log('console warning:', m.text().slice(0, 300)); });
  await p.goto(`${base}/?${Q}&system=${system}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.evaluate(async () => {
    const G = await import('/src/render/graphics.js');
    for (const [id, v] of Object.entries(G.PRESETS.HIGH)) G.setGfx(id, v);
    G.setGfx('renderScale', 1); G.setGfx('renderer', 'gpu'); G.setGfx('dof', false);
    for (const id of ['grain', 'fringes', 'corners']) G.setGfx(id, 0); // (the grain is random every frame)
    try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 60; P.PREP.nearK = 1; } catch { /* fine */ }
  });
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 300000 }).catch(() => console.log('the card frame did not come on'));
  return p;
}

/**
 * The ship held over a world and a free camera dist m from it, both still: q { body, sun (the star's cosine at the point under the ship), lat, altKm, cam: [up, toward the star
 * along the ground, sideways] (the camera's place from the ship, a direction), dist (m), aim (the view aimed that share of dist below the ship: the world's limb in the picture), roll (rad: the ship rolled, its underside toward the camera's side) }.
 */
const orbit = (p, q) => p.evaluate(async (q) => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sc = s.scene, body = sc.byId[q.body], sh = s.ship, V = W.v3;
  if (pl.flying !== 'ship') pl.takeHelm();
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; s.inside = false; s.look = null; sh.fr = { kind: 'spin', id: body.id };
  if (!s.fcam) pl.enterFreeCam();
  const Lb = W.toBody(body, V.norm(V.mul(body.c, -1))), lat = q.lat ?? 0.2;
  let lon = q.lon ?? 0, best = q.lon != null ? -1 : 9;
  for (let k = 0; k < 1440 && best >= 0; k++) { const n = W.atLatLon(body, lat, (k / 1440) * 2 * Math.PI), d = Math.abs(V.dot(n, Lb) - q.sun); if (d < best) { best = d; lon = (k / 1440) * 2 * Math.PI; } }
  const n = W.atLatLon(body, lat, lon);
  let Lh = V.sub(Lb, V.mul(n, V.dot(Lb, n)));
  Lh = V.len(Lh) > 1e-6 ? V.norm(Lh) : V.norm(V.cross(n, [0, 0, 1]));
  const side = V.norm(V.cross(n, Lh)), P = V.mul(n, body.R + q.altKm);
  // (rolled by q.roll: its underside turned toward the camera's side as well as down to the world, so the picture has both the lit underside and the world under it)
  const o = q.roll ? C.ortho(Lh, V.norm(V.sub(V.mul(n, Math.cos(q.roll)), V.mul(side, Math.sin(q.roll))))) : C.ortho(V.norm(V.add(Lh, V.mul(side, 0.6))), n);
  Object.assign(sh, { p: P, v: [0, 0, 0], f: o.f, r: o.r, u: o.u, mode: 'normal', gear: false, throttle: 0 });
  const c = q.cam, off = V.norm(V.add(V.add(V.mul(n, c[0]), V.mul(Lh, c[1])), V.mul(side, c[2]))), Pc = V.add(P, V.mul(off, q.dist / 1000));
  const look = V.norm(V.sub(V.sub(P, V.mul(n, ((q.aim ?? 0) * q.dist) / 1000)), Pc)), up0 = Math.abs(V.dot(look, n)) > 0.95 ? side : n, r = V.norm(V.cross(look, up0)), u = V.cross(r, look);
  Object.assign(s.fcam, { p: V.add(body.c, W.fromBody(body, Pc)), f: W.fromBody(body, look), r: W.fromBody(body, r), u: W.fromBody(body, u), hud: false, note: null, fov: q.fov });
  s.comms.length = 0;
  return { type: sh.type, lon: +lon.toFixed(3), sunDot: +V.dot(n, Lb).toFixed(3) };
}, q);

/** The camera near a station orbiting a world: q { body, sun (the station moved round its world to where the star is that far from overhead), dist (km from the station), out (the share away from the world: negative, from the world's side), side (sideways), up }. */
const station = (p, q) => p.evaluate(async (q) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, s = pl.session, sc = s.scene, V = W.v3, body = sc.byId[q.body];
  if (pl.flying !== 'ship') pl.takeHelm();
  const st = (sc.stations || []).find((x) => x.body === q.body || (x.host && x.host === q.body)) || sc.station;
  if (!s.fcam) pl.enterFreeCam();
  // (the station held over the world's day side, the star q.sun from overhead there: its place is an offset from its world, sc.stations' off)
  if (q.sun != null && st.off) {
    const Ls = V.norm(V.mul(body.c, -1)), o = st.off, k = V.len(o);
    let perp = V.sub(o, V.mul(Ls, V.dot(o, Ls))); perp = V.len(perp) > 1e-6 ? V.norm(perp) : V.norm(V.cross(Ls, [0, 0, 1]));
    st.off = V.mul(V.norm(V.add(V.mul(Ls, q.sun), V.mul(perp, Math.sqrt(1 - q.sun * q.sun)))), k);
    st.c = V.add(body.c, st.off);
  }
  const fr = W.stationFrame(st, sc.t), c = fr.c, out = V.norm(V.sub(c, body.c)), side = V.norm(V.cross(out, [0, 0, 1])), up = V.cross(side, out);
  const P = V.add(c, V.mul(V.norm(V.add(V.add(V.mul(out, q.out ?? 1), V.mul(side, q.side ?? 0.5)), V.mul(up, q.up ?? 0.2))), q.dist));
  const f = V.norm(V.sub(V.sub(c, V.mul(out, (q.aim ?? 0) * q.dist)), P)), r = V.norm(V.cross(f, up)), u = V.cross(r, f), sh = s.ship; // (aim: the view that share of dist toward the world, its limb in the picture)
  sh.dock = null; sh.mode = 'normal'; sh.fr = { kind: 'station' }; sh.p = W.toStation(fr, V.add(P, V.mul(r, 0.4))).map((v) => v / 1000); sh.v = [0, 0, 0]; sh.gear = false;
  Object.assign(s.fcam, { p: P, f, r, u, hud: false, note: null, fov: q.fov });
  return { station: st.id || st.type, distEarth: +(V.len(V.sub(c, body.c)) - body.R).toFixed(0) };
}, q);

/** The body of a system by its authored name (Damian 1020: 'damian'), else the id given. */
const byName = (p, name, id) => p.evaluate(([name, id]) => { const sc = window.__pilot.session.scene, b = sc.bodies.find((x) => x.b && (x.b.authored === name || x.b.look === name)); return b ? b.id : id; }, [name, id]);
const MAVIS = 'mw1:-1.0.0.11';
const SCENES = {
  // deep space near a star: 200,000 km off Mercury (a speck), the Sun close and blazing; the hull's shadowed side as dark as space is
  'deep-space': { system: 'real:sol', setup: (p) => orbit(p, { body: 'mercury', sun: 0.3, altKm: 200000, cam: [0.2, -0.6, 1], dist: 140 }) },
  // low orbit over Damian 1020 (the water world): by day, and over the night side
  'damian-day': { system: MAVIS, setup: async (p) => orbit(p, { body: await byName(p, 'damian', 'p1'), sun: 0.8, altKm: 400, cam: [0.1, -0.2, 1], dist: 170, aim: 0.22, fov: 1.6, roll: 0.95 }) },
  'damian-night': { system: MAVIS, setup: async (p) => orbit(p, { body: await byName(p, 'damian', 'p1'), sun: -0.3, altKm: 400, cam: [0.3, 0.4, 1], dist: 170, aim: 0.22, fov: 1.6, roll: 0.95 }) },
  // inside Mavis 1102's air, 30 km over the 1-bar level by day: its sky's haze all round
  'mavis-air': { system: MAVIS, settle: 8000, setup: (p) => orbit(p, { body: 'p4', sun: 0.6, lat: 0.4, altKm: 30, cam: [0.15, -0.3, 1], dist: 120, aim: 0.1, fov: 1.6 }) },
  // the ice giant beside Mavis 1102, 1500 km over its day side
  'ice-giant': { system: MAVIS, setup: (p) => orbit(p, { body: 'p5', sun: 0.7, altKm: 1500, cam: [0.1, 0.15, 1], dist: 170, aim: 0.22, fov: 1.6, roll: 0.95 }) },
  // a station approach over Earth, Earth behind it
  station: { system: 'real:sol', settle: 12000, setup: (p) => station(p, { body: 'earth', sun: 0.7, dist: 4.5, out: -0.1, side: 1, up: 0.1, aim: 0.5, fov: 2.1 }) },
  // Saturn's rings: the ship 60,000 km over the lit face of the rings, the rings and Saturn behind it
  'saturn-rings': { system: 'real:sol', setup: (p) => orbit(p, { body: 'saturn', sun: 0.6, lat: 0.5, altKm: 60000, cam: [0.5, -0.3, 1], dist: 170, aim: 0.6, fov: 1.6, roll: 0.6 }) },
};

/** The picture as the page shows it, as a data URL, after `frames` frames. */
const grab = (p, frames = 3) => p.evaluate(async (frames) => {
  for (let i = 0; i < frames; i++) await new Promise((ok) => requestAnimationFrame(ok));
  return new Promise((ok) => requestAnimationFrame(() => {
    const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; o.getContext('2d').drawImage(c, 0, 0);
    ok(o.toDataURL('image/png'));
  }));
}, frames);
const setSky = (p, v) => p.evaluate(async (v) => { const G = await import('/src/render/graphics.js'); G.setGfx('skyLight', v); }, v);
const stats = (p) => p.evaluate(() => { const st = window.__pilot.dev.stats(), g = st.gpuFrame, r = window.__pilot.dev.renderer?.(); return { sky: (r && r.stats && r.stats.skylight) ?? st.skylight ?? null, ps: (r && r.stats && r.stats.planetshine) ?? st.planetshine ?? null, readbacks: g ? g.readbacks : null, readPixels: g ? g.readPixels : null, scene: st.gpuScene ? { instances: st.gpuScene.instances, ok: st.gpuScene.ok } : (r && r.stats && r.stats.gpuScene ? { instances: r.stats.gpuScene.instances, ok: r.stats.gpuScene.ok } : null) }; });
const compare = (p, a, b) => p.evaluate(async ([a, b]) => {
  const load = (u) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = u; });
  const px = async (u) => { const i = await load(u), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height).data; };
  const A = await px(a), B = await px(b);
  let n = 0, sum = 0, max = 0, over8 = 0; const dc = [0, 0, 0];
  for (let k = 0; k < A.length; k += 4) {
    let d = 0;
    for (let c = 0; c < 3; c++) { d = Math.max(d, Math.abs(A[k + c] - B[k + c])); dc[c] += B[k + c] - A[k + c]; }
    n++; sum += d; max = Math.max(max, d); if (d > 8) over8++;
  }
  return { meanDiff: +(sum / n).toFixed(3), maxDiff: max, pctOver8: +((100 * over8) / n).toFixed(2), meanRgbChange: dc.map((v) => +(v / n).toFixed(2)) };
}, [a, b]);
/** Pictures in a grid `cols` across (nearest, K times), saved. */
const save = async (p, urls, file, cols = 2, k = K) => {
  const big = await p.evaluate(async ([U, K, cols]) => {
    const I = await Promise.all(U.map((u) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = u; })));
    cols = Math.min(cols, I.length); const rows = Math.ceil(I.length / cols), w = I[0].width * K, h = I[0].height * K;
    const c = document.createElement('canvas'); c.width = cols * w + (cols - 1) * 2 * K; c.height = rows * h + (rows - 1) * 2 * K;
    const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    I.forEach((i, k) => g.drawImage(i, (k % cols) * (w + 2 * K), Math.floor(k / cols) * (h + 2 * K), w, h));
    return c.toDataURL('image/png');
  }, [urls, k, cols]);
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

const NF = path.join(OUT, 'numbers.json'), NUMBERS = fs.existsSync(NF) ? JSON.parse(fs.readFileSync(NF, 'utf8')) : {};
NUMBERS.card = REAL ? 'real GPU' : 'SwiftShader (software)';
let last = null;
try {
  for (const [name, S] of Object.entries(SCENES)) {
    if (ONLY.length && !ONLY.includes(name)) continue;
    const t0 = Date.now();
    if (last) { await last.context().close(); last = null; } // (one page at a time: SwiftShader's frames are big)
    let p;
    try { p = await open(S.system); await S.setup(p); } catch (e) { console.log(`${name}: ${e.message.split('\n')[0]}; once more`); if (p) await p.context().close().catch(() => {}); p = await open(S.system); }
    const where = await S.setup(p);
    await p.evaluate(async () => { const R = await import('/src/flight/render.js'); R.SpaceRenderer.prototype.orbits = () => {}; R.SpaceRenderer.prototype.wells = () => {}; }); // (no orbit or gravity well lines in the pictures)
    await p.waitForTimeout(S.settle ?? 4000);
    await S.setup(p); // (again: the session may have moved the ship while things loaded)
    await grab(p, 20);
    await p.evaluate(() => window.__still(true));
    await setSky(p, 0);
    const before = await grab(p, 4);
    const stOff = await stats(p);
    await setSky(p, 1);
    const low = await grab(p, 6);
    await setSky(p, 2);
    const after = await grab(p, 6);
    const st = await stats(p);
    const R = { where, change: await compare(p, before, after), changeLow: await compare(p, before, low), on: st, off: stOff };
    if (TIME) {
      await p.evaluate(() => window.__still(false));
      R.ms = {};
      for (const v of [0, 2]) { await setSky(p, v); await grab(p, 6); R.ms[v ? 'high' : 'off'] = await timed(p); }
    }
    await save(p, [before], path.join(OUT, `${name}-before.png`), 1);
    await save(p, [low], path.join(OUT, `${name}-low.png`), 1);
    await save(p, [after], path.join(OUT, `${name}-after.png`), 1);
    NUMBERS[name] = R;
    console.log(name, `${((Date.now() - t0) / 1000).toFixed(0)}s`, JSON.stringify(R));
    fs.writeFileSync(NF, JSON.stringify(NUMBERS, null, 1) + '\n');
    last = p;
  }
  // the sheet: every scene whose pictures are in OUT (this run's or an earlier one's), before | low | after, a row a scene
  const urls = [];
  for (const name of Object.keys(SCENES)) for (const w of ['before', 'low', 'after']) { const f = path.join(OUT, `${name}-${w}.png`); if (fs.existsSync(f)) urls.push(`data:image/png;base64,${fs.readFileSync(f).toString('base64')}`); }
  if (last && urls.length) await save(last, urls, path.join(OUT, 'sheet.png'), 3, 1);
} finally { await browser.close(); srv.close(); }
