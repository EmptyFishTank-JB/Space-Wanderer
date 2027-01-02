// Color grading by place and mood and the eye's auto exposure (src/render/grade.js, src/flight/grade-context.js, src/render/hdr-look.js; docs/color-grade/README.md), before and
// after: the real game at 1X on the HIGH preset, the card's one frame, each scene held still (the clock stopped) and drawn twice from the very same state: COLOR GRADING OFF
// ("before") and FULL ("after"), the grade snapped to its target. Also an exposure strip: the eye settled in the station's dim hangar hall, the camera put out on a world's sunlit
// ground and the clock stepped on by hand (0 to 6 s: the view dazzles, then settles), and the way back (the eye opening, slower). The eye's and the grade's numbers are read back by
// the tool (never by the game).
//
//   node tools/grade-shots.mjs [--only space,ice,ice-deep,mavis,mavis-deep,sunset,night,under,under-deep,ship,concourse,jump,alert,strip] [--out docs/color-grade] [--scale 3] [--realgpu] [--time] [--probe] [--set aa=taa,ao=true]
//     --probe   the GL probe (?glprobe=1, src/render/gpu/gl-probe.js): the first calls that put a WebGL error on the context, each with the state it ran in (slow: a getError a call)
//     --set     graphics settings put over every scene's (after HIGH and the scene's own): a comma list of id=value (true, false, numbers, else strings)
//     --time    also the frame's time with the grade and the eye off and on, medians over frames each closed by gl.finish (on SwiftShader: for shape only)
//   (the Earth scenes with the flat cloud sheet and low ground detail: on SwiftShader the volume clouds at the surface trip the game's frame watchdog, which drops the card)
//   -> <out>/<scene>-before.png, -after.png, <scene>-pair.png (side by side), exposure-strip.png, exposure-strip-back.png, numbers.json
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { loadData } from './node-data.mjs';
import { mavisEntry } from '../src/space/authored.js';
import { MW1_SEED } from '../src/space/world.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'color-grade'))), ONLY = opt('--only', '').split(',').filter(Boolean), K = Number(opt('--scale', 3)), TIME = args.includes('--time'), REAL = realGpu(args), PROBE = args.includes('--probe');
const SETS = Object.fromEntries(opt('--set', '').split(',').filter(Boolean).map((kv) => { const [k, v] = kv.split('='); return [k, v === 'true' ? true : v === 'false' ? false : v !== '' && !Number.isNaN(Number(v)) ? Number(v) : v]; })); // (--set aa=taa,ao=true: graphics settings over every scene's, after the preset)
const MAVIS = mavisEntry(MW1_SEED, loadData().space);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream', '.glb': 'model/gltf-binary' };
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
const Q = 'skipmenu=1&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gpufx=1&gputrack=1&gpureal=1' + (PROBE ? '&glprobe=1' : ''); // (--probe: the GL probe, src/render/gpu/gl-probe.js: every call checked, the first failing ones reported in full; slow)

async function open(system, set = null) {
  const ctx = await browser.newContext({ viewport: { width: 320, height: 180 } });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu' })); } catch { /* fine */ }
    // the clock that can be stopped (window.__still(true)) and stepped on by hand (window.__advance(ms)): the frames go on being drawn, nothing moves but by the steps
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
  p.on('console', (m) => { if (/^gl probe:/.test(m.text())) console.log(m.text().slice(0, 6000)); else if (m.type() === 'error' && !/404/.test(m.text())) console.log('console error:', m.text().slice(0, 300)); else if (m.type() === 'warning' && /shader|framebuffer/i.test(m.text())) console.log('console warning:', m.text().slice(0, 300)); });
  await p.goto(`${base}/?${Q}&system=${encodeURIComponent(system)}`);
  // (the warm-up's watchdog off: on a loaded machine SwiftShader's builds of the surface's programs can pass its limits, and the game would draw on the processor for the pictures)
  await p.waitForFunction(() => !!window.__pilot, null, { timeout: 300000 }).catch(() => {});
  await p.evaluate(async () => { const X = await import('/src/render/gpu/context.js'); X.setWarmLimitsForTest(1e9, 1e9, 1e9); });
  await p.waitForFunction((id) => window.__pilot && window.__pilot.session && window.__pilot.session.scene && window.__pilot.session.systemId === id, system, { timeout: 300000 });
  await p.evaluate(async (SET) => {
    const G = await import('/src/render/graphics.js');
    for (const [id, v] of Object.entries(G.PRESETS.HIGH)) G.setGfx(id, v);
    G.setGfx('renderScale', 1); G.setGfx('renderer', 'gpu');
    for (const id of ['grain', 'fringes', 'corners']) G.setGfx(id, 0); // (the grain is random every frame)
    try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 60; P.PREP.nearK = 1; } catch { /* fine */ }
    window.__pilot.session.noEncounters = true;
    window.__gfxLive = G.live;
    for (const [id, v] of Object.entries(SET || {})) G.setGfx(id, v);
  }, { ...(set || {}), ...SETS });
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 300000 }).catch(() => console.log('the card frame did not come on'));
  return p;
}

/** A free camera at a place about a body: { body (an id, or a function of the scene), lat, sun (the star's cosine there), altM (over the ground, or the 1-bar level of a giant), heading (rad from toward the sun), pitch, wet }. */
const placeAt = (p, q) => p.evaluate(async (q) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, sc = pl.session.scene, V = W.v3;
  const body = q.authored ? sc.bodies.find((b) => b.b && b.b.authored === q.authored) : sc.byId[q.body];
  if (!body) throw new Error(`no body ${q.body || q.authored}`);
  if (pl.flying !== 'ship') pl.takeHelm();
  const sh = pl.session.ship;
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null;
  if (!pl.session.fcam) pl.enterFreeCam();
  const Lb = W.toBody(body, V.norm(V.mul(body.c, -1))), lat = q.lat ?? 0.2;
  let lon = 0, best = 9;
  for (let k = 0; k < 1440; k++) {
    const n = W.atLatLon(body, lat, (k / 1440) * 2 * Math.PI), d = Math.abs(V.dot(n, Lb) - (q.sun ?? 0.6));
    if (d < best && (q.wet == null || !!W.wetAt(body, n) === q.wet)) { best = d; lon = (k / 1440) * 2 * Math.PI; }
  }
  const n = W.atLatLon(body, lat, lon), side = V.norm(V.cross(n, Lb)), fore = V.cross(side, n), h = q.heading ?? 0.5, head = V.add(V.mul(fore, Math.cos(h)), V.mul(side, Math.sin(h)));
  const solid = W.solid(body), g = V.mul(n, body.R + (solid ? Math.max(0, W.relief(body, n)) : 0));
  const P = V.add(g, V.mul(n, (q.altM ?? 14) / 1000)), pitch = q.pitch ?? -0.1;
  const look = V.norm(V.add(V.mul(head, Math.cos(pitch)), V.mul(n, Math.sin(pitch))));
  sh.fr = { kind: 'spin', id: body.id }; sh.p = V.sub(P, V.mul(look, 0.2)); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false; // (the ship 200 m behind the camera, out of the picture: the world's detail is made round it)
  const r = V.norm(V.cross(look, n)), u = V.cross(r, look), fc = pl.session.fcam;
  Object.assign(fc, { p: V.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, r), u: W.fromBody(body, u), hud: false, note: null });
  return { body: body.id, lon: +lon.toFixed(3), sunDot: +V.dot(n, Lb).toFixed(2) };
}, q);

/** The ship at its arrival, at the helm, the bridge view turned `off` degrees off the star (0: at it; 180: away). */
const helmAt = (p, off, view = 'bridge') => p.evaluate(([off, view]) => {
  const P = window.__pilot, s = P.session;
  if (s.fcam) P.leaveFreeCam();
  if (P.flying !== 'ship') P.takeHelm();
  const sh = s.ship, n = Math.hypot(...sh.p), d = sh.p.map((x) => -x / n);
  const z = [0, 0, 1], cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], nrm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
  const side = nrm(cr(d, z)), up0 = cr(side, d), a = (off * Math.PI) / 180;
  const f = nrm(d.map((v, i) => v * Math.cos(a) + (side[i] * 0.8 + up0[i] * 0.6) * Math.sin(a)));
  const r = nrm(cr(f, z)), u = cr(r, f);
  Object.assign(sh, { f, r, u, throttle: 0, v: [0, 0, 0] }); s.comms.length = 0;
  P.dev.setView('ship', view);
}, [off, view]);

/** The station's hangar hall from inside, a free camera down its length (tools/cpu-frame.mjs hall). */
const hall = (p) => p.evaluate(async () => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sc = s.scene, st = sc.station;
  if (pl.flying !== 'ship') pl.takeHelm();
  { const sh = s.ship, q = C.ortho([-1, 0, 0], [0, 0, 1]); sh.mode = 'normal'; sh.fr = { kind: 'station' }; sh.dock = null; sh.p = [0, 0, -0.25]; sh.f = q.f; sh.r = q.r; sh.u = q.u; sh.v = [0, 0, 0]; sh.gear = false; }
  const fr = W.stationFrame(st, sc.t), V = W.v3, w = (q) => W.fromStation(fr, q), d = (q) => V.add(V.add(V.mul(fr.f, q[0]), V.mul(fr.r, q[1])), V.mul(fr.u, q[2]));
  if (!s.fcam) pl.enterFreeCam();
  const from = [380, 0, 40], to = [-200, 0, 20], f = V.norm(V.sub(w(to), w(from))), r = V.norm(V.cross(f, d([0, 0, 1]))), u = V.cross(r, f);
  Object.assign(s.fcam, { p: w(from), f, r, u, hud: false, note: null, fov: 1.5 });
});
const onFoot = (p) => p.evaluate(() => { const pl = window.__pilot; if (pl.session.fcam) pl.leaveFreeCam(); if (pl.flying !== 'ship') pl.takeHelm(); pl.dev.flying = null; const w = pl.walkUI.here.walker; w.x -= 0.9; w.yaw = 0; w.pitch = -0.1; });
const concourse = async (p) => {
  const why = await p.evaluate(async () => {
    const C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sh = s.ship;
    if (s.fcam) pl.leaveFreeCam();
    if (!s.scene.station) return 'no station in the system';
    if (pl.flying !== 'ship') pl.takeHelm();
    if (sh.mode !== 'docked') C.placeOnPad(s.scene, sh, 1, { down: true });
    pl.dev.flying = null; pl.goConcourse();
    return pl.walkUI.place.startsWith('concourse') ? null : `walk place ${pl.walkUI.place}`;
  });
  if (why) throw new Error(why);
};
const jumpAt = async (p, u) => {
  await p.waitForFunction(() => window.__pilot.renderer.jumpReady && window.__pilot.renderer.jumpReady({ post: { gpu: true, frame: true } }), null, { timeout: 480000 }).catch(() => console.log('the card never got ready for the jump'));
  await p.evaluate(() => { const P = window.__pilot; if (P.flying !== 'ship') P.takeHelm(); P.session.comms.length = 0; P.continuum.hold(0); P.continuum.go('real:alpha-centauri'); P.dev.setView('ship', 'bridge'); });
  await p.waitForTimeout(800);
  await p.evaluate((u) => window.__pilot.continuum.hold(u), u);
  await p.waitForFunction((u) => { const s = window.__pilot.continuum.state; return s.jump && s.jump.u >= u - 1e-6; }, u, { timeout: 180000 });
};

const MW = 'mw1:0.-1.-1.4';
const SCENES = {
  // deep space: the bridge turned from the star, the stars and the dark
  space: { system: MW, setup: async (p) => { await p.evaluate(() => window.__pilot.takeHelm()); await p.waitForTimeout(800); await helmAt(p, 150); } },
  // inside the ice giant beside Mavis 1102, among its upper decks and down in its murk
  ice: { system: MAVIS.id, setup: (p) => placeAt(p, { authored: 'mavis_ice', sun: 0.6, altM: 150000, pitch: -0.05 }), settle: 8000 },
  'ice-deep': { system: MAVIS.id, setup: (p) => placeAt(p, { authored: 'mavis_ice', sun: 0.6, altM: -60000, pitch: 0 }), settle: 8000 },
  // inside Mavis 1102
  mavis: { system: MAVIS.id, setup: (p) => placeAt(p, { authored: 'mavis', sun: 0.6, altM: 90000, pitch: -0.05 }), settle: 8000 },
  'mavis-deep': { system: MAVIS.id, setup: (p) => placeAt(p, { authored: 'mavis', sun: 0.6, altM: -40000, pitch: 0 }), settle: 8000 },
  // a sunset on Earth: the star low ahead, and its night side
  sunset: { system: 'real:sol', set: { clouds3d: 'sheet', detail: 'low' }, setup: (p) => placeAt(p, { body: 'earth', sun: 0.03, lat: 0.62, wet: false, altM: 40, pitch: 0.02, heading: 0.15 }) },
  night: { system: 'real:sol', set: { clouds3d: 'sheet', detail: 'low' }, setup: (p) => placeAt(p, { body: 'earth', sun: -0.4, lat: 0.62, wet: false, altM: 60, pitch: -0.08 }) },
  // under Earth's sea by day, shallow and deeper
  under: { system: 'real:sol', set: { clouds3d: 'sheet', detail: 'low' }, setup: (p) => placeAt(p, { body: 'earth', sun: 0.7, lat: 0.3, wet: true, altM: -6, pitch: 0.05 }) },
  'under-deep': { system: 'real:sol', set: { clouds3d: 'sheet', detail: 'low' }, setup: (p) => placeAt(p, { body: 'earth', sun: 0.7, lat: 0.3, wet: true, altM: -70, pitch: 0.1 }) },
  // the interiors: aboard the survey ship, on a station's concourse
  ship: { system: MW, setup: onFoot, settle: 5000 },
  concourse: { system: MW, setup: concourse, settle: 8000, place: 'concourse' },
  // Continuum's jump, deep in the trip
  jump: { system: 'real:sol', setup: (p) => jumpAt(p, 0.4), settle: 1500 },
  // a combat alert near the station (the HUD's alert held at 1 for the after): subtle
  alert: { system: MW, setup: async (p) => { await p.evaluate(() => window.__pilot.takeHelm()); await p.waitForTimeout(800); await helmAt(p, 60, 'bridge'); }, alert: true },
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
const setGfx = (p, id, v) => p.evaluate(async ([id, v]) => { const G = await import('/src/render/graphics.js'); G.setGfx(id, v); }, [id, v]);
const snap = (p) => p.evaluate(async () => { const X = await import('/src/render/gpu/post-gl.js'), P = X.gpuPost(); if (P) P.eyeSnap = true; const Gr = await import('/src/render/grade.js'); Gr.GRADE_MIX.snap(); });
const eyeNow = (p) => p.evaluate(async () => { const X = await import('/src/render/gpu/post-gl.js'), P = X.gpuPost(); return P ? P.eyeRead() : null; });
const gradeNow = (p) => p.evaluate(async () => { const W = await import('/src/walk/walk-card.js'), R = window.__pilot.renderer; const GC = await import('/src/flight/grade-context.js'); return { hint: GC.gradePlace(), place: window.__pilot.walkUI.place, flight: (R && R.stats && R.stats.colorGrade) || null, walkEnd: W.WALK_CARD.grade || null, walkLast: W.WALK_CARD.last || null, tail: !!(R && R.tailOnCard), frameOn: window.__pilot.dev.frameOn(), live: window.__gfxLive && window.__gfxLive.renderer }; }); // (flight: the flight's frame end's; walkEnd: the walk's own end's (grade-end.js), where no glass is in view)
const readbacks = (p) => p.evaluate(() => { const g = window.__pilot.dev.stats().gpuFrame; return g ? { readbacks: g.readbacks, readPixels: g.readPixels, passes: g.passes } : null; });
const compare = (p, a, b) => p.evaluate(async ([a, b]) => {
  const load = (u) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = u; });
  const px = async (u) => { const i = await load(u), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height).data; };
  const A = await px(a), B = await px(b);
  let n = 0, sum = 0, ma = [0, 0, 0], mb = [0, 0, 0], blackA = 0, blackB = 0;
  for (let k = 0; k < A.length; k += 4) {
    let d = 0;
    for (let c = 0; c < 3; c++) { d = Math.max(d, Math.abs(A[k + c] - B[k + c])); ma[c] += A[k + c]; mb[c] += B[k + c]; }
    n++; sum += d;
    if (A[k] + A[k + 1] + A[k + 2] === 0) { blackA++; if (B[k] + B[k + 1] + B[k + 2] === 0) blackB++; }
  }
  return { meanDiff: +(sum / n).toFixed(2), meanRgb: [ma.map((v) => +(v / n).toFixed(1)), mb.map((v) => +(v / n).toFixed(1))], blackKept: blackA ? +(blackB / blackA).toFixed(3) : null };
}, [a, b]);
/** Pictures in a row (nearest, K times), saved. */
const save = async (p, urls, file, cols = Math.min(3, urls.length)) => {
  const big = await p.evaluate(async ([U, K, cols]) => {
    const I = await Promise.all(U.map((u) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = u; })));
    const rows = Math.ceil(I.length / cols), w = I[0].width * K, h = I[0].height * K;
    const c = document.createElement('canvas'); c.width = cols * w + (cols - 1) * 2 * K; c.height = rows * h + (rows - 1) * 2 * K;
    const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    I.forEach((i, k) => g.drawImage(i, (k % cols) * (w + 2 * K), Math.floor(k / cols) * (h + 2 * K), w, h));
    return c.toDataURL('image/png');
  }, [urls, K, cols]);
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
const keep = () => fs.writeFileSync(NF, JSON.stringify(NUMBERS, null, 1) + '\n');
try {
  for (const [name, S] of Object.entries(SCENES)) {
    if (ONLY.length && !ONLY.includes(name)) continue;
    const t0 = Date.now();
    let p;
    try {
      p = await open(S.system, S.set);
      const where = await S.setup(p);
      await p.waitForTimeout(S.settle ?? 4000);
      // (the card prepares new programs near a surface while the processor draws: the pictures wait for the card's frame)
      await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 480000, polling: 500 }).catch(() => console.log(name, ': the card frame did not come on'));
      if (S.place) await p.waitForFunction((pre) => window.__pilot.walkUI.place.startsWith(pre), S.place, { timeout: 120000, polling: 500 }).catch(() => console.log(name, ': not at', S.place));
      await grab(p, 20);
      await p.evaluate(() => window.__still(true));
      await setGfx(p, 'grade', 0); await snap(p);
      const before = await grab(p, 4), eyeB = await eyeNow(p);
      if (S.alert) await p.evaluate(() => { window.__gradeAlert = 0; });
      await setGfx(p, 'grade', 2); await snap(p);
      const after = await grab(p, 4);
      const R = { where: where || null, grade: await gradeNow(p), eye: await eyeB, eyeAfter: await eyeNow(p), beforeToAfter: await compare(p, before, after), frame: await readbacks(p) };
      const pics = [before, after];
      if (S.alert) {
        await p.evaluate(() => { window.__gradeAlert = 1; }); await snap(p);
        const al = await grab(p, 4);
        R.alert = { grade: await gradeNow(p), afterToAlert: await compare(p, after, al) };
        pics.push(al);
        await save(p, [al], path.join(OUT, `${name}-alert.png`));
        await p.evaluate(() => { delete window.__gradeAlert; });
      }
      await save(p, [before], path.join(OUT, `${name}-before.png`));
      await save(p, [after], path.join(OUT, `${name}-after.png`));
      await save(p, pics, path.join(OUT, `${name}-pair.png`), pics.length);
      if (TIME) {
        await p.evaluate(() => window.__still(false));
        R.ms = {};
        for (const [k, g, ae] of [['off', 0, false], ['on', 2, true]]) { await setGfx(p, 'grade', g); await setGfx(p, 'autoExposure', ae); await grab(p, 6); R.ms[k] = await timed(p); }
      }
      NUMBERS[name] = R;
      console.log(name, `${((Date.now() - t0) / 1000).toFixed(0)}s`, JSON.stringify(R));
    } catch (e) { console.log(name, 'failed:', e.message); NUMBERS[name] = { failed: e.message }; }
    keep();
    if (p) await p.context().close();
  }
  if (!ONLY.length || ONLY.includes('strip')) {
    // the exposure strip: the eye settled in the dim hangar hall, then the camera out on p4's ground in full sun, the clock stepped on: the view dazzles, then settles; and back
    const p = await open(MW), R = {};
    await hall(p); await p.waitForTimeout(12000); await grab(p, 10);
    await p.evaluate(() => window.__still(true));
    await snap(p); await grab(p, 4);
    R.hall = await eyeNow(p);
    const run = async (to, file, at) => {
      await to();
      const shots = [], steps = [];
      let t = 0;
      for (const a of at) {
        while (t < a - 1e-6) { await p.evaluate(() => window.__advance(125)); await grab(p, 0); t += 0.125; }
        shots.push(await grab(p, 0)); steps.push({ t: a, ...(await eyeNow(p)) });
      }
      await save(p, shots, path.join(OUT, file), shots.length);
      return steps;
    };
    // (the world's detail made round the camera first, the clock running, then the eye put back to the hall's before the cut)
    await p.evaluate(() => window.__still(false));
    await placeAt(p, { body: 'p4', sun: 0.85, altM: 20, pitch: -0.12 }); await p.waitForTimeout(8000); await grab(p, 10);
    await hall(p); await p.waitForTimeout(3000); await grab(p, 6);
    await p.evaluate(() => window.__still(true)); await snap(p); await grab(p, 4);
    R.out = await run(() => placeAt(p, { body: 'p4', sun: 0.85, altM: 20, pitch: -0.12 }), 'exposure-strip.png', [0, 0.25, 0.5, 1, 2, 4]);
    R.back = await run(() => hall(p), 'exposure-strip-back.png', [0, 0.5, 1, 2, 4, 8]);
    NUMBERS.strip = R; keep();
    console.log('strip', JSON.stringify(R));
    await p.context().close();
  }
} finally { await browser.close(); srv.close(); }
