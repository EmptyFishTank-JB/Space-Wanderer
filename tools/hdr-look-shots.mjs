// The float frame's look, phases 2 to 4 (docs/float-frame/README.md, src/render/hdr-look.js), before and after: the real game at 1X on the HIGH preset, the card's one frame, one
// scene held still (the clock stopped), drawn three ways from the very same state: the byte frame (?gpucolor=ldr: the fallback, as it was), the float frame as phase 1 left it
// (HDR_LOOK.look off: "before") and with the light sources, the glare and the eye ("after", the eye snapped to its target). Also the eye's own numbers (read back by the tool, never
// by the game), and for the giant star an eye strip: the view turned from the dark cockpit to the star, the clock stepped on by hand, a picture at each step.
//
//   node tools/hdr-look-shots.mjs [--only star,station-night,giant,dayside,surface,sea,cockpit,hall] [--out docs/float-frame/look] [--scale 3] [--realgpu] [--time]
//     --set     settings over the HIGH preset, id=value comma apart (--set bloom=1: the LOW glare)
//     --time    also the frame's time before and after, medians over frames each closed by gl.finish (on SwiftShader: for shape only)
//   -> <out>/<scene>-ldr.png, -before.png, -after.png, giant-eye-strip.png, numbers.json
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'float-frame', 'look'))), ONLY = opt('--only', '').split(',').filter(Boolean), K = Number(opt('--scale', 3)), TIME = args.includes('--time'), REAL = realGpu(args);
const SET = opt('--set', '').split(',').filter(Boolean).map((kv) => kv.split('='));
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
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('console error:', m.text().slice(0, 300)); else if (m.type() === 'warning' && /shader|framebuffer/i.test(m.text())) console.log('console warning:', m.text().slice(0, 300)); });
  await p.goto(`${base}/?${Q}&system=${system}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.evaluate(async (SET) => {
    const G = await import('/src/render/graphics.js');
    for (const [id, v] of Object.entries(G.PRESETS.HIGH)) G.setGfx(id, v);
    G.setGfx('renderScale', 1); G.setGfx('renderer', 'gpu');
    for (const id of ['grain', 'fringes', 'corners']) G.setGfx(id, 0); // (the grain is random every frame)
    try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 60; P.PREP.nearK = 1; } catch { /* fine */ }
    for (const [id, v] of SET) G.setGfx(id, Number.isNaN(Number(v)) ? v : Number(v));
  }, SET);
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 300000 }).catch(() => console.log('the card frame did not come on'));
  return p;
}

/** A free camera at a place about a body (float-frame-shots.mjs's): { body, lat, sun (the star's cosine there), far (radii from the middle, looking at it), turn }. */
const place = (p, q) => p.evaluate(async (q) => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, sc = pl.session.scene, body = sc.byId[q.body], sh = pl.session.ship, V = W.v3;
  if (pl.flying !== 'ship') pl.takeHelm(); // (a start on foot: at the helm first, the free camera is the flight's)
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  if (!pl.session.fcam) pl.enterFreeCam();
  const Lb = W.toBody(body, V.norm(V.mul(body.c, -1))), lat = q.lat ?? 0.2;
  let lon = 0, best = 9;
  for (let k = 0; k < 1440; k++) { const n = W.atLatLon(body, lat, (k / 1440) * 2 * Math.PI), d = Math.abs(V.dot(n, Lb) - (q.sun ?? 0.6)); if (d < best) { best = d; lon = (k / 1440) * 2 * Math.PI; } }
  const n = W.atLatLon(body, lat, lon), side = V.norm(V.cross(n, Lb)), fore = V.cross(side, n);
  sh.gear = true; C.placeOnGround(sc, sh, body.id, n, fore); sh.v = [0, 0, 0];
  const P = V.mul(n, body.R * q.far), look = V.norm(V.add(V.mul(P, -1), V.mul(side, body.R * q.far * (q.turn ?? 0))));
  sh.p = V.add(P, V.mul(side, 1.5)); sh.mode = 'normal'; sh.gear = false;
  const up0 = Math.abs(V.dot(look, n)) > 0.95 ? side : n, r = V.norm(V.cross(look, up0)), u = V.cross(r, look), fc = pl.session.fcam;
  Object.assign(fc, { p: V.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, V.cross(look, u)), u: W.fromBody(body, u), hud: false, note: null });
}, q);

/** The ship at its arrival (where a jump drops it: skipmenu's own placing), at the helm, the bridge view turned `off` degrees off the star (0: at it; 180: away). */
const helmAt = (p, off) => p.evaluate((off) => {
  const P = window.__pilot, s = P.session, sh = s.ship, n = Math.hypot(...sh.p), d = sh.p.map((x) => -x / n);
  const z = [0, 0, 1], cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], nrm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
  const side = nrm(cr(d, z)), up0 = cr(side, d), a = (off * Math.PI) / 180;
  const f = nrm(d.map((v, i) => v * Math.cos(a) + (side[i] * 0.8 + up0[i] * 0.6) * Math.sin(a)));
  const r = nrm(cr(f, z)), u = cr(r, f);
  Object.assign(sh, { f, r, u, throttle: 0, v: [0, 0, 0] }); s.comms.length = 0;
}, off);

// (float-frame-shots.mjs's placings, for the scenes the two tools share: a camera over the ground, the Beetle's cab)
/** A free camera at a place about a body: { body, lat, sun (the star's cosine there, to find the longitude), altM (over the ground), heading (rad from toward the sun), pitch (rad, down negative), wet, far (radii from the center, looking at it) }. */
const placeAt = (p, q) => p.evaluate(async (q) => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, sc = pl.session.scene, body = sc.byId[q.body], sh = pl.session.ship, V = W.v3;
  if (pl.flying !== 'ship') pl.takeHelm();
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
  // the Sun over Earth's night edge, looking at it: its disc, the glare and the cross
  star: {
    system: 'real:sol',
    setup: async (p) => {
      await place(p, { body: 'earth', far: 3, sun: 0.2, lat: 0.1 });
      await p.evaluate(async () => {
        const W = await import('/src/flight/world3d.js'), V = W.v3, fc = window.__pilot.session.fcam;
        const look = V.norm(V.mul(fc.p, -1)), side = V.norm(V.cross(look, [0, 0, 1])), f = V.norm(V.add(look, V.mul(side, 0.12))), r = V.norm(V.cross(f, [0, 0, 1])), u = V.cross(r, f);
        Object.assign(fc, { f, r: V.cross(f, u), u });
      });
    },
  },
  // the station from 4 km off its side away from the star: its lamps and beacons on the unlit hull
  'station-night': {
    system: 'mw1:0.-1.-1.4',
    settle: 12000,
    setup: (p) => p.evaluate(async () => {
      const W = await import('/src/flight/world3d.js'), pl = window.__pilot, s = pl.session, sc = s.scene, st = sc.station, V = W.v3;
      if (pl.flying !== 'ship') pl.takeHelm();
      if (!s.fcam) pl.enterFreeCam();
      const c = st.c, away = V.norm(c), side = V.norm(V.cross(away, [0, 0, 1])), P = V.add(c, V.mul(V.norm(V.add(away, V.mul(side, 0.45))), 4.2));
      const f = V.norm(V.sub(c, P)), r = V.norm(V.cross(f, [0, 0, 1])), u = V.cross(r, f), sh = s.ship, fr = W.stationFrame(st, sc.t);
      // (the ship beside the camera, in the station's frame: what the station's model is drawn for)
      sh.dock = null; sh.mode = 'normal'; sh.fr = { kind: 'station' }; sh.p = W.toStation(fr, V.add(P, V.mul(r, 0.05))).map((v) => v / 1000); sh.v = [0, 0, 0]; sh.gear = false;
      Object.assign(s.fcam, { p: P, f, r: V.cross(f, u), u, hud: false, note: null });
      return { c, P, frame: sh.fr };
    }),
  },
  // the arrival at Betelgeuse (a red supergiant filling much of the view), from the bridge, a few degrees off the nose (giant-arrival-shots.mjs's arrival)
  giant: {
    system: 'real:betelgeuse',
    settle: 6000,
    setup: async (p) => { await p.evaluate(() => window.__pilot.takeHelm()); await p.waitForTimeout(800); await p.evaluate(() => window.__pilot.dev.setView('ship', 'bridge')); await helmAt(p, 6); },
    strip: true,
  },
  // Earth's day side from orbit
  dayside: { system: 'real:sol', setup: (p) => place(p, { body: 'earth', far: 2.4, sun: 0.85, lat: 0.25, turn: 0.1 }) },
  // land on Earth by day, the sea with the sun low (the day scenes the eye must leave at exposure 1)
  surface: { system: 'real:sol', setup: (p) => placeAt(p, { body: 'earth', sun: 0.5, lat: 0.62, wet: false, altM: 30, pitch: -0.08 }) },
  sea: { system: 'real:sol', setup: (p) => placeAt(p, { body: 'earth', sun: 0.35, lat: 0.3, wet: true, altM: 20, pitch: -0.1, heading: 0.1 }) },
  // the Beetle's cab at night, its lamps on (the dark interior the eye opens a little for)
  cockpit: { system: 'mw1:0.-1.-1.4', setup: async (p) => { await beetle(p, -0.55); await p.waitForTimeout(3000); } },
  // the station's hangar hall, lit (nothing over white but its beacons: what the look leaves as it was)
  hall: {
    system: 'mw1:0.-1.-1.4',
    settle: 20000,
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
const setMode = (p, mode) => p.evaluate(async (mode) => { const F = await import('/src/render/gpu/frame.js'), X = await import('/src/render/gpu/context.js'); F.setColorMode(X.gpuDevice(), mode); }, mode);
const setLook = (p, look) => p.evaluate(async (look) => { const H = await import('/src/render/hdr-look.js'); H.HDR_LOOK.look = look; }, look);
const snapEye = (p) => p.evaluate(async () => { const X = await import('/src/render/gpu/post-gl.js'), P = X.gpuPost(); if (P) P.eyeSnap = true; });
const eyeNow = (p) => p.evaluate(async () => { const X = await import('/src/render/gpu/post-gl.js'), P = X.gpuPost(); return P ? P.eyeRead() : null; });
const stats = (p) => p.evaluate(() => { const st = window.__pilot.dev.stats(), g = st.gpuFrame; return g ? { tail: g.tail, readbacks: g.readbacks, readPixels: g.readPixels, uploads: g.uploads, passes: g.passes, hdrLook: st.hdrLook ?? window.__pilot.dev.renderer?.()?.stats?.hdrLook ?? null } : null; });
const compare = (p, a, b) => p.evaluate(async ([a, b]) => {
  const load = (u) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = u; });
  const px = async (u) => { const i = await load(u), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height).data; };
  const A = await px(a), B = await px(b);
  let n = 0, sum = 0, max = 0, over2 = 0, over16 = 0, la = 0, lb = 0, wa = 0, wb = 0;
  for (let k = 0; k < A.length; k += 4) {
    let d = 0;
    for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(A[k + c] - B[k + c]));
    n++; sum += d; max = Math.max(max, d); if (d > 2) over2++; if (d > 16) over16++;
    la += (A[k] * 77 + A[k + 1] * 150 + A[k + 2] * 29) >> 8; lb += (B[k] * 77 + B[k + 1] * 150 + B[k + 2] * 29) >> 8;
    if (Math.min(A[k], A[k + 1], A[k + 2]) >= 250) wa++;
    if (Math.min(B[k], B[k + 1], B[k + 2]) >= 250) wb++;
  }
  const pc = (v) => +((100 * v) / n).toFixed(2);
  return { meanDiff: +(sum / n).toFixed(3), maxDiff: max, pctOver2: pc(over2), pctOver16: pc(over16), meanLuma: [+(la / n).toFixed(2), +(lb / n).toFixed(2)], pctWhite: [pc(wa), pc(wb)] };
}, [a, b]);
/** Pictures in a grid three across (nearest, K times), saved. */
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

const NF = path.join(OUT, 'numbers.json'), NUMBERS = fs.existsSync(NF) ? JSON.parse(fs.readFileSync(NF, 'utf8')) : {};
NUMBERS.card = REAL ? 'real GPU' : 'SwiftShader (software)';
try {
  for (const [name, S] of Object.entries(SCENES)) {
    if (ONLY.length && !ONLY.includes(name)) continue;
    const t0 = Date.now();
    const p = await open(S.system);
    await S.setup(p);
    await p.waitForTimeout(S.settle ?? 3000);
    await grab(p, 20);
    await p.evaluate(() => window.__still(true));
    await grab(p, 4);
    await setMode(p, 'ldr');
    const ldr = await grab(p), ldr2 = await grab(p);
    const st = { ldr: await stats(p) };
    await setMode(p, 'hdr'); await setLook(p, false);
    const before = await grab(p);
    st.before = await stats(p);
    await setLook(p, true); await snapEye(p);
    const after = await grab(p, 4);
    st.after = await stats(p);
    const R = { noise: await compare(p, ldr, ldr2), ldrToBefore: await compare(p, ldr, before), beforeToAfter: await compare(p, before, after), eye: await eyeNow(p), frame: st };
    await save(p, [ldr], path.join(OUT, `${name}-ldr.png`));
    await save(p, [before], path.join(OUT, `${name}-before.png`));
    await save(p, [after], path.join(OUT, `${name}-after.png`));
    if (S.strip) {
      // the eye: settled on the view turned away from the star (the dark cockpit), then turned to it and the clock stepped on: 0, 0.25, 0.5, 1, 2 and 4 s
      await helmAt(p, 150); await snapEye(p); await grab(p, 4);
      const away = await eyeNow(p);
      await helmAt(p, 6);
      const shots = [], eyes = [];
      let t = 0;
      for (const at of [0, 0.25, 0.5, 1, 2, 4]) {
        while (t < at - 1e-6) { await p.evaluate(() => window.__advance(125)); await grab(p, 0); t += 0.125; }
        shots.push(await grab(p, 0)); eyes.push({ t: at, ...(await eyeNow(p)) });
      }
      await save(p, shots, path.join(OUT, `${name}-eye-strip.png`));
      R.strip = { away, steps: eyes };
    }
    if (TIME) {
      await p.evaluate(() => window.__still(false));
      R.ms = {};
      for (const [k, look] of [['before', false], ['after', true]]) { await setLook(p, look); await grab(p, 6); R.ms[k] = await timed(p); }
    }
    NUMBERS[name] = R;
    console.log(name, `${((Date.now() - t0) / 1000).toFixed(0)}s`, JSON.stringify(R));
    fs.writeFileSync(NF, JSON.stringify(NUMBERS, null, 1) + '\n');
    await p.context().close();
  }
} finally { await browser.close(); srv.close(); }
