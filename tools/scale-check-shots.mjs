// The scale check of the rover view, and the clouds as they are (docs/scale-check/): measured pictures from the real game (index.html in headless Chromium, the frames held and stepped
// by hand, no lighting of its own), each labeled with its numbers. It changes nothing in the game. Small dev hooks are patched into four files as this tool SERVES them (the files on disk are
// not touched): render-post.js takes the herd instances from window.__scaleBeasts where it is set; render.js also notes the plants it hands the card (to find a gap in the woods); pilot.js
// leaves the HUD off where window.__noHud is set (the HUD covers what is straight ahead); gpu-sea-draw.js reads the weather field out inside a frame, where its textures are bound.
//   node tools/scale-check-shots.mjs [--out docs/scale-check] [--only cab,chase,ruler,clouds] [--scales 1,2] [--realgpu]
// --realgpu (or SW_REAL_GPU=1): the installed Chrome on the real card (tools/browser-launch.mjs). Without it SwiftShader, with ?gpureal=1. Writes numbers.json beside the pictures.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchOptions, loadChromium, realGpu } from './browser-launch.mjs';
import { GOLDEN_WORLD, offsetLatLon } from './golden-steps.mjs';
import { focalOf, vfovOf, angleSpanDeg, project, solarTime, hhmm, blobs } from './scale-check-lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'scale-check'))), ONLY = opt('--only', '').split(',').filter(Boolean), SCALES = opt('--scales', '1,2').split(',').map(Number);
// (the mission time the cloud shots are stopped at: a new game's start, about 11:30 at the golden run's site; the cloud sites may move it by quarter days to stand in daylight)
const MT0 = 958022640;
const REAL = realGpu(args), BODY = GOLDEN_WORLD.body, VW = 1280, VH = 720;
const want = (n) => !ONLY.length || ONLY.includes(n);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
const PATCH = {
  '/src/flight/gpu-sea-draw.js': [['drawCloudL() {', 'drawCloudL() { if (globalThis.__wxAsk) { const q = globalThis.__wxAsk; globalThis.__wxAsk = null; globalThis.__wxGot = this.debugWeather(...q); }']],
  '/src/ui/pilot.js': [['session.cabGlass = btCab && glassHudOn(', 'session.cabGlass = !globalThis.__noHud && btCab && glassHudOn('], ['&& !(draw && session.cabGlass)) {', '&& !(draw && session.cabGlass) && !globalThis.__noHud) {']],
  '/src/flight/render-post.js': [['beasts = hp ? herdBeasts(hp, MODE) : null;', 'beasts = globalThis.__scaleBeasts ? globalThis.__scaleBeasts(MODE, o) : hp ? herdBeasts(hp, MODE) : null;']],
  '/src/flight/render.js': [['if (sink) { sink.plants.push({', 'globalThis.__scalePlants?.push({ rel: [...rel], r: s0 * (tree ? 0.55 : 0.45), h: s0, eyeB: [...eyeB] }); if (sink) { sink.plants.push({']],
};
const patched = new Set();
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end(); }
    if (PATCH[u]) {
      let s = buf.toString('utf8');
      for (const [a, b] of PATCH[u]) { if (s.includes(a)) { s = s.replace(a, b); patched.add(u); } else console.log('PATCH MISSED in', u, a); }
      buf = Buffer.from(s);
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf);
  });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const browser = await chromium.launch(launchOptions(REAL));
fs.mkdirSync(OUT, { recursive: true });

const NUM_FILE = path.join(OUT, 'numbers.json');
const numbers = fs.existsSync(NUM_FILE) ? JSON.parse(fs.readFileSync(NUM_FILE, 'utf8')) : {};
const save = () => fs.writeFileSync(NUM_FILE, `${JSON.stringify(numbers, null, 1)}\n`);
const note = (key, v) => { numbers[key] = v; save(); console.log(key, JSON.stringify(v)); };

// ───────── a page of the game, at a render scale ─────────
async function openPage(rs) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH } });
  await ctx.addInitScript((rs) => {
    try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.removeItem('space-wanderer.fov'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu', renderScale: rs })); localStorage.setItem('space-wanderer.renderScale', String(rs)); } catch { /* fine */ }
    // frames held and stepped by hand (as tools/beetle-ride-shots.mjs)
    const raf = window.requestAnimationFrame.bind(window), now = performance.now.bind(performance), queue = [];
    let held = null, ts = 0;
    performance.now = () => (held === null ? now() : held);
    window.requestAnimationFrame = (cb) => (held === null ? raf((t) => (held === null ? cb(t) : queue.push(cb))) : (queue.push(cb), 0));
    window.__hold = () => { held = now(); ts = held; };
    window.__draw = (n) => new Promise((done) => { const one = (i) => raf(() => { ts += 100; held = ts; for (const cb of queue.splice(0)) cb(ts); if (i + 1 < n) one(i + 1); else done(); }); one(0); });
  }, rs);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (/candidates/.test(m.text())) console.log(m.text()); else if (m.type() === 'error' && !/404/.test(m.text()) || /shader|compile/i.test(m.text())) console.log('console', m.type(), m.text().slice(0, 300)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${GOLDEN_WORLD.system}${REAL ? '' : '&gpureal=1'}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 300000 }).catch(() => console.log('the card frame did not come on'));
  await p.waitForTimeout(3000);
  await p.evaluate(async (BODY) => {
    const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), G = await import('/src/flight/geo.js'), GL = await import('/src/flight/gpu-last.js'), T = await import('/src/vehicles/trailglass.js');
    await T.loadBeetle();
    const pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], V = W.v3, R = body.R;
    const nOf = (lat, lon) => W.atLatLon(body, (lat * Math.PI) / 180, (lon * Math.PI) / 180);
    const toSun = () => W.toBody(body, V.norm(V.mul(body.c, -1)));
    const SC = (window.__sc = {
      body, W, V,
      /** Stop the world at mission time mt: the sun, the world's turn and with it the clouds stay where they are (the clouds otherwise drift some 160 m/s over the ground, so a cell would be gone by the next picture). */
      freeze(mt) { Object.defineProperty(pl.session, 't', { configurable: true, get: () => 8, set: () => {} }); pl.session.mt0 = mt - 8; W.advance(sc, mt); }, // (advance: the free camera holds the world's clock, so it is put there too)
      /** The weather field read out inside a frame (GpuSea.debugWeather needs the frame's own textures bound). */
      async wx(...box) { window.__wxAsk = box; window.__wxGot = null; await window.__draw(1); if (!window.__wxGot) throw new Error('no layered cloud pass this frame: no weather read-out'); return window.__wxGot; },
      ll: (n) => G.latLonOfDir(body, n),
      relief: (lat, lon) => W.relief(body, nOf(lat, lon)) * 1000,
      wet: (lat, lon) => !!W.wetAt(body, nOf(lat, lon)),
      sun: (lat, lon) => V.dot(nOf(lat, lon), toSun()),
      subLon: () => G.latLonOfDir(body, toSun()).lon,
      // (the golden run's landing site: tools/golden-run.mjs findSite, the same search)
      goldenSite() {
        const Lb = toSun();
        const tryPt = (n, lo, lim) => {
          if (W.wetAt(body, n)) return false;
          const h0 = W.relief(body, n); if (h0 < lo || h0 > 1.5) return false;
          const east = V.norm(V.cross(body.basis ? body.basis[2] : [0, 1, 0], n)), north = V.cross(n, east);
          for (const [d, l] of [[0.4, lim[0]], [0.8, lim[1]], [3, lim[2]]]) for (let a = 0; a < 8; a++) {
            const q = V.norm(V.add(n, V.mul(V.add(V.mul(east, Math.cos(a * 0.785)), V.mul(north, Math.sin(a * 0.785))), d / R)));
            if (W.wetAt(body, q) || Math.abs(W.relief(body, q) - h0) > l) return false;
          }
          return true;
        };
        for (const [lo, lim] of [[0.05, [0.02, 0.04, 0.3]], [0, [0.008, 0.014, 0.12]]]) for (const lat of [0.6, 0.5, 0.7, 0.4, 0.8, 0.3, 0.2, 0.1, 0.9, 0.0, -0.1, -0.2, -0.3, -0.5, -0.6]) for (let k = 0; k < 720; k++) {
          const n = W.atLatLon(body, lat, (k / 720) * 2 * Math.PI);
          if (Math.abs(V.dot(n, Lb) - 0.62) <= 0.08 && tryPt(n, lo, lim)) return G.latLonOfDir(body, n);
        }
        return null;
      },
      /** The rover set down at lat/lon heading `head` (degrees from north), flown by the game's own view `view`. */
      rover(lat, lon, head, view) {
        const sh = pl.session.ship, n = nOf(lat, lon), east = V.norm(V.cross(body.basis[2], n)), north = V.cross(n, east), h = (head * Math.PI) / 180;
        if (pl.session.fcam) pl.leaveFreeCam();
        sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; pl.session.suit = null; sh.fr = { kind: 'spin', id: body.id };
        const r = C.makeCraft('rover', [0, 0, 0]);
        C.placeOnGround(sc, r, body.id, n, V.add(V.mul(north, Math.cos(h)), V.mul(east, Math.sin(h))));
        r.roverKit = 'empty'; r.roverUtility = 'survey'; r.lights = false; pl.session.rover = r;
        const far = V.norm(V.add(r.p, V.mul(r.f, -0.6))); sh.gear = true; C.placeOnGround(sc, sh, body.id, far, r.f); sh.v = [0, 0, 0]; // (the ship well behind: it is 138 m long)
        pl.dev.flying = 'rover'; pl.session.views.rover = view; SC.r = r; return true;
      },
      /** lat/lon of the point [ahead, starboard] m from the rover's origin, on the ground. */
      at(ahead, stbd) { const r = SC.r; return G.latLonOfDir(body, V.norm(V.add(r.p, V.mul(V.add(V.mul(r.f, ahead), V.mul(r.r, stbd)), 0.001)))); },
      /** A point [ahead, starboard, up] m in the rover's frame, in the frame of the camera that drew the last picture: [right, up, ahead] m. */
      cam(pt) {
        const r = SC.r, P = V.add(r.p, V.mul(V.add(V.add(V.mul(r.f, pt[0]), V.mul(r.r, pt[1])), V.mul(r.u, pt[2])), 0.001)), c = SC.lastCam, d = V.mul(V.sub(V.add(body.c, W.fromBody(body, P)), c.p), 1000);
        return [V.dot(d, c.r), V.dot(d, c.u), V.dot(d, c.f)];
      },
      /** The free camera at [ahead, starboard, up] m from the ground under the rover, looking at `look`, with the lens `fov` (radians). */
      free(from, look, fov) {
        const r = SC.r, n = V.norm(r.p), G0 = V.mul(n, R + W.relief(body, n)), f = V.norm(V.sub(r.f, V.mul(n, V.dot(r.f, n)))), side = V.norm(V.sub(r.r, V.mul(n, V.dot(r.r, n))));
        const m = (a) => V.add(G0, V.mul(V.add(V.add(V.mul(f, a[0]), V.mul(side, a[1])), V.mul(n, a[2])), 0.001));
        const P = m(from), dir = V.norm(V.sub(m(look), P)), rr = V.norm(V.cross(dir, n)), uu = V.cross(rr, dir);
        if (!pl.session.fcam) pl.enterFreeCam();
        Object.assign(pl.session.fcam, { p: V.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, dir), r: W.fromBody(body, V.cross(dir, uu)), u: W.fromBody(body, uu), hud: false, note: null, fov });
      },
      /** The point `ahead` m north and `right` m to the screen's right of a heading north from `a`, along the ground. (The camera's own axes, not compass bearings: on this world east by cross(axis, up) is falling longitude.) */
      off(a, ahead, right) { const n = nOf(a.lat, a.lon), e = V.norm(V.cross(body.basis[2], n)), nn = V.cross(n, e); return G.latLonOfDir(body, V.norm(V.add(n, V.mul(V.add(V.mul(nn, ahead), V.mul(e, right)), 0.001 / R)))); },
      /** Where the ray of a pixel (320x180, lens `fov`) of the free camera meets the shell altM over the sea. */
      pixel(x, y, altM, fov) {
        const c = window.__pilot.session.fcam, F = 160 / Math.tan(fov / 2), d = V.norm(V.add(V.add(c.f, V.mul(c.r, (x - 160) / F)), V.mul(c.u, -(y - 90) / F))), o = V.sub(c.p, body.c), r = R + altM / 1000;
        const b = V.dot(o, d), t = -b - Math.sqrt(b * b - (V.dot(o, o) - r * r));
        return G.latLonOfDir(body, W.toBody(body, V.norm(V.add(o, V.mul(d, t)))));
      },
      /** The free camera at lat/lon, altM over the sea (km radius + altM), heading and pitch (degrees). The ship is left 1.5 km away. */
      freeAt(lat, lon, altM, head, pitch, fov) {
        const sh = pl.session.ship;
        sh.dock = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id }; pl.dev.flying = 'ship';
        if (!pl.session.fcam) pl.enterFreeCam();
        const n = nOf(lat, lon), east = V.norm(V.cross(body.basis[2], n)), north = V.cross(n, east), h = (head * Math.PI) / 180, pi = (pitch * Math.PI) / 180;
        const P = V.mul(n, R + altM / 1000), hd = V.add(V.mul(north, Math.cos(h)), V.mul(east, Math.sin(h)));
        const look = V.norm(V.add(V.mul(hd, Math.cos(pi)), V.mul(n, Math.sin(pi)))), rr = V.norm(V.cross(look, n)), uu = V.cross(rr, look);
        Object.assign(pl.session.fcam, { p: V.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, V.cross(look, uu)), u: W.fromBody(body, uu), hud: false, note: null, fov });
        sh.p = V.add(P, V.mul(rr, 1.5)); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false;
      },
      /** The survey ship flying level at lat/lon, altM over the sea, in the game's chase view. */
      ship(lat, lon, altM, head, view = 'chase') {
        const sh = pl.session.ship, n = nOf(lat, lon), east = V.norm(V.cross(body.basis[2], n)), north = V.cross(n, east), h = (head * Math.PI) / 180;
        if (pl.session.fcam) pl.leaveFreeCam();
        sh.dock = null; sh.atSpire = null; pl.session.inside = false; pl.session.look = null; pl.session.suit = null; pl.session.rover = null; pl.dev.flying = 'ship'; pl.session.views.ship = view;
        const f = V.add(V.mul(north, Math.cos(h)), V.mul(east, Math.sin(h))), r = V.norm(V.cross(f, n)), u = V.cross(r, f);
        Object.assign(sh, { fr: { kind: 'spin', id: body.id }, p: V.mul(n, R + altM / 1000), v: [0, 0, 0], f, r, u, mode: 'normal', gear: false, throttle: 0, sc: 0 });
        return { type: sh.type };
      },
      /** The hides' beasts at `list` [{ lat, lon }], broadside to the rover, as instances of the models' pass (herdBeasts' own numbers). */
      beasts(list) {
        window.__scaleBeasts = (MODE, o) => {
          SC.lastCam = { p: [...o.cam.p], f: [...o.cam.f], r: [...o.cam.r], u: [...o.cam.u] };
          const eyeB = W.toBody(body, V.sub(o.cam.p, body.c)), f = W.toBody(body, o.cam.f), r = W.toBody(body, o.cam.r), u = W.toBody(body, o.cam.u), L = toSun();
          return list.map((b) => {
            const n = nOf(b.lat, b.lon), rel = V.mul(V.sub(V.mul(n, R + W.relief(body, n)), eyeB), 1000), ahead = b.fore ? SC.r.f : SC.r.r;
            const X = V.norm(V.sub(ahead, V.mul(n, V.dot(ahead, n)))), Y = V.cross(n, X), loc = (v) => [V.dot(v, X), V.dot(v, Y), V.dot(v, n)];
            return { step: 0, I: { mode: MODE.herd, q: loc(V.mul(rel, -1)), rows: [loc(r), loc(u), loc(f)], L: loc(L), U: [0, 0, 0], sun: 1, top: 0, amb: 0, env: 1, sc: 1, thrust: 0, charge: 0, dm: V.len(rel), fineAt: 0, gear: 1, dark: 0, pad: -1, lights: 1, excl: 0, inside: 0, front: 0, tint: GL.HIDES[0] } };
          });
        };
      },
    });
    /** A spot near lat/lon whose ground is flat and whose sightlines (to 55 m ahead, the side camera's 46 m to starboard, the chase camera behind) hold no plant or rock. */
    SC.clearSpot = (lat, lon, plants) => {
      const n0 = nOf(lat, lon), east = V.norm(V.cross(body.basis[2], n0)), north = V.cross(n0, east);
      const items = plants.map((q) => { const P = V.add(q.eyeB, V.mul(q.rel, 0.001)), d = V.mul(V.sub(V.mul(V.norm(P), R), V.mul(n0, R)), 1000); return { e: V.dot(d, east), n: V.dot(d, north), r: q.r }; });
      let best = null;
      for (let ring = 0; ring <= 40; ring++) for (let k = 0; k < Math.max(1, ring * 6); k++) {
        const a = (k / Math.max(1, ring * 6)) * 2 * Math.PI, x = Math.cos(a) * ring * 2.5, y = Math.sin(a) * ring * 2.5;
        const nn = V.norm(V.add(n0, V.mul(V.add(V.mul(east, x), V.mul(north, y)), 0.001 / R))), h0 = W.relief(body, nn);
        for (let head = 0; head < 360; head += 15) {
          const h = (head * Math.PI) / 180, fx = Math.sin(h), fy = Math.cos(h); // (east, north of the heading; starboard is (fy, -fx))
          let bad = 0;
          for (const q of items) {
            const dx = q.e - x, dy = q.n - y, ah = dx * fx + dy * fy, sb = dx * fy - dy * fx;
            if (ah > -2 && ah < 62 && Math.abs(sb + 0.47) < q.r + 3 + ah * 0.04) bad++;
            else if (sb > -2 && sb < 48 && ah > -13 - q.r && ah < 9 + q.r) bad++; // (the side view)
            else if (ah <= -2 && ah > -34 && Math.abs(sb) < q.r + 4) bad++;       // (the chase camera)
          }
          let rough = 0;
          for (const d of [10, 20, 30, 50]) { const q = V.norm(V.add(nn, V.mul(V.add(V.mul(east, fx), V.mul(north, fy)), d * 0.001 / R))); rough = Math.max(rough, Math.abs(W.relief(body, q) - h0) * 1000); if (W.wetAt(body, q)) bad += 9; }
          const sun = toSun(), sx = V.dot(sun, east), sy = V.dot(sun, north), sl = Math.hypot(sx, sy) || 1, lit = (sx * fy - sy * fx) / sl; // (the star to starboard lights the side view)
          const score = bad * 100 + rough * 3 + (1 - lit) + ring * 0.01;
          if (!best || score < best.score) best = { score, bad, rough, head, ...G.latLonOfDir(body, nn) };
        }
        if (best && best.bad === 0 && best.rough < 0.5 && ring > 6) return best;
      }
      return best;
    };
  }, BODY);
  return { p, ctx, rs }; // (the clock runs for the scale shots, the HUD's glass fades in by it; the cloud shots stop it)
}

// ───────── pictures ─────────
/** Draw until the picture settles, then take it. `pose` (a page function and its argument) is applied again before the last frames, so physics does not carry the craft off. */
async function snap(P, pose, n = 8) {
  const { p } = P;
  if (pose) await p.evaluate(pose[0], pose[1]);
  await p.evaluate((n) => window.__draw(n), n);
  if (pose) await p.evaluate(pose[0], pose[1]);
  await p.evaluate(() => window.__draw(2));
  return p.screenshot();
}
let labelPage = null;
const canvasPage = async () => { if (!labelPage) { const c = await browser.newContext(); labelPage = await c.newPage(); } return labelPage; };
/** A picture with its numbers drawn in: `lines` in a bar under it, `marks` over it (coordinates in the game's 320x180: { box: [x0,y0,x1,y1] } | { line: [x0,y0,x1,y1], dash } | { text: [x, y, string] }). */
async function label(file, png, text, marks = []) {
  const lines = text.flatMap((t) => t.match(/.{1,114}(?:\s|$)|\S+/g).map((x) => x.trimEnd())); // (wrapped to the picture's width: 18 px monospace)
  const q = await canvasPage();
  const b64 = await q.evaluate(async ([data, lines, marks, jpg]) => {
    const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()), bar = 12 + lines.length * 24, c = new OffscreenCanvas(bm.width, bm.height + bar), g = c.getContext('2d'), k = bm.width / 320;
    g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bm, 0, 0);
    g.lineWidth = 2; g.font = 'bold 19px monospace';
    for (const m of marks) {
      g.strokeStyle = m.c || '#ffd040'; g.fillStyle = m.c || '#ffd040'; g.setLineDash(m.dash ? [8, 6] : []);
      if (m.box) g.strokeRect(m.box[0] * k, m.box[1] * k, (m.box[2] - m.box[0]) * k, (m.box[3] - m.box[1]) * k);
      if (m.line) { g.beginPath(); g.moveTo(m.line[0] * k, m.line[1] * k); g.lineTo(m.line[2] * k, m.line[3] * k); g.stroke(); }
      if (m.circle) { g.beginPath(); g.arc(m.circle[0] * k, m.circle[1] * k, m.circle[2] * k, 0, 7); g.stroke(); }
      if (m.text) { const [x, y, s] = m.text, w = g.measureText(s).width; g.fillStyle = '#000c'; g.fillRect(x * k - 4, y * k - 18, w + 8, 24); g.fillStyle = m.c || '#ffd040'; g.fillText(s, x * k, y * k); }
    }
    g.setLineDash([]); g.fillStyle = '#eee'; g.font = '18px monospace';
    lines.forEach((s, i) => g.fillText(s, 10, bm.height + 26 + i * 24));
    const blob = await c.convertToBlob(jpg ? { type: 'image/jpeg', quality: 0.88 } : { type: 'image/png' }), u = new Uint8Array(await blob.arrayBuffer());
    let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
    return btoa(s);
  }, [png.toString('base64'), lines, marks, file.endsWith('.jpg')]);
  fs.writeFileSync(path.join(OUT, file), Buffer.from(b64, 'base64'));
  console.log('wrote', file);
}
/** The picture brought to 320x180 (the game's own at render scale 1), as RGBA. */
const small = async (png) => (await canvasPage()).evaluate(async (data) => { const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()), c = new OffscreenCanvas(320, 180), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0, 320, 180); return Array.from(g.getImageData(0, 0, 320, 180).data); }, png.toString('base64'));
/** Where two pictures differ inside `box` (320x180): the box of the differing pixels, or null. `same` is a second picture without the thing: what differs between it and `a` (the cab's screens moving) is left out. */
function diffBox(a, b, box, same = a) {
  const x0 = Math.max(0, Math.floor(box[0])), y0 = Math.max(0, Math.floor(box[1])), x1 = Math.min(319, Math.ceil(box[2])), y1 = Math.min(179, Math.ceil(box[3]));
  const mask = new Uint8Array(320 * 180);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = (y * 320 + x) * 4; const d = (u, v) => Math.abs(u[i] - v[i]) + Math.abs(u[i + 1] - v[i + 1]) + Math.abs(u[i + 2] - v[i + 2]); if (d(a, b) > 36 && d(a, same) <= 24) mask[y * 320 + x] = 1; }
  const bs = blobs(mask, 320, 180).filter((q) => q.n >= 3);
  return bs.length ? { x0: Math.min(...bs.map((q) => q.x0)), y0: Math.min(...bs.map((q) => q.y0)), x1: Math.max(...bs.map((q) => q.x1)) + 1, y1: Math.max(...bs.map((q) => q.y1)) + 1, n: bs.reduce((s, q) => s + q.n, 0) } : null;
}
const round = (x, d = 1) => +x.toFixed(d);
/** The projected box of the points `pts` ([ahead, starboard, up] in the rover's frame) through the last picture's camera. */
async function boxOf(P, pts, fov) {
  const q = await P.p.evaluate((pts) => pts.map((x) => window.__sc.cam(x)), pts);
  const s = q.map(([x, y, z]) => project(x, y, z, fov)).filter(Boolean);
  return s.length ? [Math.min(...s.map((v) => v[0])), Math.min(...s.map((v) => v[1])), Math.max(...s.map((v) => v[0])), Math.max(...s.map((v) => v[1]))] : null;
}

const EYE = [2.317, -0.472, 2.7], FOV0 = 1.25, DEG = 180 / Math.PI;
// (the beast's corners broadside, its ground point at [ahead, stbd]: length along starboard (-1.4..1.95), width along ahead (+-0.55), 0..1.75 m high)
const beastPts = (ahead, stbd) => [-1.4, 1.95].flatMap((l) => [-0.55, 0.55].flatMap((w) => [0, 1.75].map((z) => [ahead + w, stbd + l, z])));

let site = null;
async function findSite(P) {
  if (site) return site;
  if (numbers.site) return (site = numbers.site);
  const g = await P.p.evaluate(() => window.__sc.goldenSite());
  // plants and rocks as the card is handed them, round a place; the golden site is wooded, so the least wooded flat place within 6 km is taken, then a gap in it
  const plantsAt = async (a) => {
    await P.p.evaluate(([a]) => { window.__scalePlants = null; window.__sc.rover(a.lat, a.lon, 0, 'cockpit'); }, [a]);
    await P.p.evaluate(() => window.__draw(6));
    await P.p.evaluate(() => { window.__scalePlants = []; });
    await P.p.evaluate(() => window.__draw(1));
    return P.p.evaluate(() => { const q = window.__scalePlants; window.__scalePlants = null; return q; });
  };
  const near = (q) => q.filter((x) => Math.hypot(...x.rel) < 70).length;
  let pick = null;
  for (const km of [0, 1.5, 3, 4.5, 6]) for (let b = 0; b < (km ? 360 : 1); b += 45) {
    const a = km ? offsetLatLon(6371, g, b, km * 1000) : g;
    const rough = await P.p.evaluate(([a]) => { const S = window.__sc; if (S.wet(a.lat, a.lon)) return 999; const h = S.relief(a.lat, a.lon); return Math.max(...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => Math.abs(S.relief(a.lat + x * 0.0004, a.lon + y * 0.0004) - h))); }, [a]);
    if (rough > 2.5) continue;
    const q = await plantsAt(a), score = near(q) + rough * 4 + km;
    if (!pick || score < pick.score) pick = { ...a, score, near: near(q) };
  }
  const plants = [];
  for (const [dn, de] of [[0, 0], [60, 0], [-60, 0], [0, 60], [0, -60]]) plants.push(...await plantsAt(offsetLatLon(6371, offsetLatLon(6371, pick, 0, dn), 90, de)));
  const s = await P.p.evaluate(([g, plants]) => window.__sc.clearSpot(g.lat, g.lon, plants), [pick, plants]);
  const info = await P.p.evaluate(([s]) => ({ sun: window.__sc.sun(s.lat, s.lon), subLon: window.__sc.subLon(), ground: window.__sc.relief(s.lat, s.lon) }), [s]);
  site = { lat: s.lat, lon: s.lon, head: s.head, goldenLat: g.lat, goldenLon: g.lon, groundM: info.ground, sunElevDeg: Math.asin(info.sun) * DEG, solar: hhmm(solarTime(s.lon, info.subLon)), blockers: s.bad, roughM: s.rough, plantsSeen: plants.length };
  note('site', site);
  return site;
}
const where = () => `Earth ${site.lat.toFixed(4)} ${site.lon.toFixed(4)}, ${site.solar} solar, sun ${site.sunElevDeg.toFixed(0)} deg up (the golden run's site, moved to a gap in the trees)`;

/** Turn the HUD off (or on): the glass's textures are made anew. */
const hud = (P, on) => P.p.evaluate((on) => { window.__noHud = !on; window.__pilot.session.roverScreens = null; window.__pilot.session.cabGlass = null; }, on);

async function cabShots(P) {
  await findSite(P);
  const tag = `x${P.rs}`;
  // [view, beast's distance from the cab eye (m), lens, its offset to starboard of the eye (m), HUD]
  const list = [['cockpit', 10, FOV0, 0, false], ['cockpit', 20, FOV0, 0, false], ['cockpit', 50, FOV0, 0, false], ['cockpit', 20, Math.PI / 3, 0, false], ['cockpit', 20, FOV0, 0, true],
    ['chase', 20, FOV0, 0, false], ['chase', 20, FOV0, 6, false]];
  for (const [view, dist, fov, side, withHud] of list) {
    if (!want(view === 'cockpit' ? 'cab' : 'chase')) continue;
    const deg = Math.round(fov * DEG * 10) / 10;
    await P.p.evaluate(async (deg) => { const F = await import('/src/render/fov.js'); F.setFovDeg(deg); }, fov === FOV0 ? 71.62 : 60);
    await hud(P, withHud);
    await P.p.evaluate(([s, view]) => window.__sc.rover(s.lat, s.lon, s.head, view), [site, view]);
    const ahead = EYE[0] + dist, stbd = EYE[1] + side, ll = await P.p.evaluate(([a, b]) => window.__sc.at(a, b), [ahead, stbd]);
    await P.p.evaluate(() => window.__sc.beasts([]));
    const bg = await snap(P, null, 16), bg2 = await snap(P, null, 3);
    await P.p.evaluate((ll) => window.__sc.beasts([ll]), ll);
    const png = await snap(P, null, 2);
    const box = await boxOf(P, beastPts(ahead, stbd), fov);
    const d = diffBox(await small(bg), await small(png), [box[0] - 2, box[1] - 2, box[2] + 2, box[3] + 2], await small(bg2));
    const h = d ? d.y1 - d.y0 : 0, w = d ? d.x1 - d.x0 : 0;
    const angle = angleSpanDeg(EYE[2], dist, 0, 1.75), vf = vfovOf(fov) * DEG;
    const name = `${view === 'cockpit' ? 'cab' : 'chase'}-${dist}m-fov${Math.round(deg)}${side ? '-aside' : ''}${withHud ? '-hud' : ''}-${tag}`;
    const rec = { dist, fovDeg: deg, view, hud: withHud, renderScale: P.rs, asideM: side, measuredPx: { w, h }, projectedPx: { w: round(box[2] - box[0]), h: round(box[3] - box[1]) }, angleFromCabEyeDeg: round(angle, 2), verticalFovDeg: round(vf), shareOfPictureHeight: round((h / 180) * 100) };
    note(name, rec);
    const marks = d && !withHud ? [{ line: [d.x1 + 3, d.y0, d.x1 + 3, d.y1] }, { line: [d.x1 + 1, d.y0, d.x1 + 5, d.y0] }, { line: [d.x1 + 1, d.y1, d.x1 + 5, d.y1] }, { text: [Math.min(250, d.x1 + 8), (d.y0 + d.y1) / 2 + 2, `${h} px`] }] : [];
    await label(`${name}.png`, png, [
      `${view === 'cockpit' ? 'CAB (rover cockpit view, eye 2.70 m)' : 'CHASE view'}, HUD ${withHud ? 'ON (as played)' : 'off'}: beast ${dist} m from the cab eye${side ? `, ${side} m to starboard` : ''}, lens ${deg} deg wide (${round(vf)} high), scale ${P.rs}`,
      `beast 1.75 m tall, 3.35 m long, broadside: ${withHud ? `projected ${rec.projectedPx.h} px high (the HUD draws over it)` : `whole it projects to ${rec.projectedPx.h} px high; seen: ${h} px high x ${w} px wide of 320x180 (${rec.shareOfPictureHeight}% of the height)${P.rs > 1 ? `, about ${h * P.rs} px at ${320 * P.rs}x${180 * P.rs}` : ''}`}`,
      `${view === 'cockpit' ? `vertical angle from the cab eye: ${round(angle, 2)} deg. ` : ''}${where()}`,
    ], marks);
  }
  await P.p.evaluate(async () => { const F = await import('/src/render/fov.js'); F.setFovDeg(71.62); });
}

async function rulerShots(P) {
  await findSite(P);
  const tag = `x${P.rs}`, fov = 0.46;
  await hud(P, false);
  await P.p.evaluate(([s]) => window.__sc.rover(s.lat, s.lon, s.head, 'cockpit'), [site]);
  const ll = await P.p.evaluate(() => window.__sc.at(-7.6, 0));
  // (the real game beast behind the tail, its length along the rover's: broadside to the side camera)
  await P.p.evaluate((ll) => window.__sc.beasts([{ ...ll, fore: true }]), ll);
  // (from whichever side the ground is lower, and no lower than 2.2 m over the ground it stands on: a camera in a rise of the ground sees nothing)
  const [under, stbd, port] = await P.p.evaluate(() => [[-1.6, 0], [-1.6, 46], [-1.6, -46]].map(([a, b]) => { const q = window.__sc.at(a, b); return window.__sc.relief(q.lat, q.lon); }));
  const side = stbd <= port ? 1 : -1, up = 2.2 + Math.max(0, (side > 0 ? stbd : port) - under);
  const png = await snap(P, [([fov, y, z]) => window.__sc.free([-1.6, y, z], [-1.6, 0, 2.0], fov), [fov, side * 46, up]], 16);
  const at = async (pt) => { const [x, y, z] = await P.p.evaluate((pt) => window.__sc.cam(pt), pt); return project(x, y, z, fov); };
  const seg = async (a, b, extra = {}) => { const p0 = await at(a), p1 = await at(b); return { line: [...p0, ...p1], ...extra }; };
  const rect = async (x0, x1, z0, z1, y, extra = {}) => [await seg([x0, y, z0], [x1, y, z0], extra), await seg([x1, y, z0], [x1, y, z1], extra), await seg([x1, y, z1], [x0, y, z1], extra), await seg([x0, y, z1], [x0, y, z0], extra)];
  const text = async (pt, s, c, dx = 0, dy = 0) => { const q = await at(pt); return { text: [q[0] + dx, q[1] + dy, s], c }; };
  const C = { man: '#60e0ff', beast: '#ffd040', door: '#ff6060', std: '#80ff80', veh: '#ffffff' };
  const marks = [];
  // the person: 1.8 m, 0.5 m across at the shoulders, ahead of the nose
  const mx = 5.4;
  marks.push(...await rect(mx - 0.25, mx + 0.25, 0, 1.55, 0, { c: C.man }));
  { const c = await at([mx, 0, 1.675]), t = await at([mx, 0, 1.8]); marks.push({ circle: [c[0], c[1], c[1] - t[1]], c: C.man }); }
  marks.push(await text([mx, 0, 1.8], '1.8 m', C.man, -10, -4));
  marks.push(...await rect(-9.0, -5.65, 0, 1.6, 0, { c: C.beast, dash: true }), await text([-9.0, 0, 1.6], 'beast, back 1.6 m', C.beast, 0, -5));
  const y = side * 1.29, name = side > 0 ? 'starboard' : 'port';
  // the Beetle's own door leaf (geometry.json door_stbd and door_port alike: x 0.19..0.97, z 1.58..2.77) and a 2.0 m door from the same sill
  marks.push(...await rect(0.194, 0.965, 1.578, 2.767, y, { c: C.door }), await text([0.965, y, 2.2], 'door 1.19 m', C.door, 3, 3));
  marks.push(await seg([-0.1, y, 1.578], [-0.1, y, 3.578], { c: C.std }), await seg([-0.35, y, 3.578], [0.15, y, 3.578], { c: C.std }), await seg([-0.35, y, 1.578], [0.15, y, 1.578], { c: C.std }), await text([-0.1, y, 3.578], '2.0 m door', C.std, -48, -3));
  marks.push(await seg([-4.562, 0, 4.45], [3.752, 0, 4.45], { c: C.veh }), await text([-1.5, 0, 4.45], '8.31 m long', C.veh, -20, -4));
  marks.push(await seg([3.9, 0, 0], [3.9, 0, 4.054], { c: C.veh }), await text([3.9, 0, 4.054], '4.05 m', C.veh, side > 0 ? 3 : -26, side > 0 ? 0 : -3));
  marks.push(await seg([-10.2, 0, 0], [7.2, 0, 0], { c: '#888', dash: true }));
  await label(`ruler-side-${tag}.png`, png, [
    `RULER: outside side view from ${name}, 46 m off, long lens (${round(fov * DEG)} deg), render scale ${P.rs}. Outlines are projected 3D points; the beast behind is the game's own.`,
    'Beetle 8.31 x 4.05 x 4.05 m (top with antenna), wheels 1.44 m across. Door leaf 0.77 x 1.19 m, sill 1.58 m up. Cab floor 1.56 m, 1.7 m inside.',
    'Person 1.8 m. Beast: back 1.6 m, head top 1.75 m, 3.35 m nose to rump.',
    where(),
  ], marks);
}

// ───────── the clouds ─────────
/** The weather model's column at lat/lon (GpuSea.debugWeather with the column's own sun) and what it makes of it (weather.js, gpu-cloud-wx-glsl.js). */
const columnAt = (P, lat, lon) => P.p.evaluate(async ([lat, lon]) => {
  const Wx = await import('/src/flight/weather.js'), C3 = await import('/src/flight/gpu-cloud3d.js'), SC = window.__sc;
  const sun = SC.sun(lat, lon), e = 0.02, g = await SC.wx(lat - e, lat + e, lon - e, lon + e, 1, 1, sun);
  const [ci, cs, as, ns, ac, cc, cb, cu, sys, hum, ins, zt, mp, shSt, lift, lee] = g;
  const heat = Math.max(0, Math.min(1, (sun - 0.04) * 1.8)), lcl = Wx.lclOf(hum, heat, lift), fog = Wx.smooth(0.55, 0.9, hum) * (1 - heat) * (1 - ins);
  const zSt = (Wx.WX.st.base + Wx.WX.st.baseVar * (1 - hum)) * (1 - fog) + 30 * fog, scB = Math.max(Wx.WX.sc.base, lcl * 0.75 + 250), clim = C3.climateOf(SC.body);
  const cover = { stratus: mp * shSt, stratocumulus: mp * (1 - shSt), cumulus: cu, cumulonimbus: cb, altocumulus: ac, altostratus: as, nimbostratus: ns, cirrus: ci, cirrocumulus: cc, cirrostratus: cs };
  const thick = (q) => Math.min(6000, (300 + 1500 * clim.towers * q ** 0.6) * (0.35 + 0.9 * ins) * Math.min(clim.thick, 1.2));
  const ground = SC.relief(lat, lon);
  return { lat, lon, sunElevDeg: (Math.asin(sun) * 180) / Math.PI, solar: null, subLon: SC.subLon(), hum, ins, sys, lift, lee, mapTerrainM: zt, groundM: ground, lclM: lcl,
    cumulusBaseAsl: zt + lcl, cumulusBaseAgl: zt + lcl - ground, scBaseAsl: zt + scB, scBaseAgl: zt + scB - ground, stBaseAsl: zt + zSt, stBaseAgl: zt + zSt - ground,
    cumulusModelThickM: thick(0.92), cover: Object.fromEntries(Object.entries(cover).map(([k, v]) => [k, +v.toFixed(2)])) };
}, [lat, lon]);
/** The genus to name for a column: the low genera by cover (the ones a ground view is under). */
const lowGenus = (c) => ['cumulus', 'stratocumulus', 'stratus', 'cumulonimbus'].reduce((a, g) => (c.cover[g] >= 0.05 && c.cover[g] > c.cover[a] ? g : a), 'cumulus');
const baseOf = (c, g) => (g === 'stratus' ? [c.stBaseAgl, c.stBaseAsl] : g === 'stratocumulus' ? [c.scBaseAgl, c.scBaseAsl] : [c.cumulusBaseAgl, c.cumulusBaseAsl]);
const coverText = (c) => Object.entries(c.cover).filter(([, v]) => v >= 0.05).map(([k, v]) => `${k} ${v}`).join(', ') || 'none';

/** The sites the weather model chooses: a humid coast and a dry inland place, both with cumulus and little above them. */
async function cloudSites(P) {
  if (numbers.sites && Object.keys(numbers.sites).length) return numbers.sites;
  const sites = {};
  let field = null;
  for (const dt of [0, 21600, 43200, 64800]) {
    if (sites.humid && sites.dry) break;
    await P.p.evaluate((mt) => window.__sc.freeze(mt), MT0 + dt);
    await P.p.evaluate(() => window.__sc.freeAt(20, 90, 3000, 90, 5));
    await P.p.evaluate(() => window.__draw(8));
    const picks = await P.p.evaluate(async () => {
    const SC = window.__sc;
    const nx = 360, ny = 120, lat0 = -55, lat1 = 60, g = await SC.wx(lat0, lat1, -180, 180, nx, ny, 0.65);
    const cells = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const lat = lat0 + ((j + 0.5) / ny) * (lat1 - lat0), lon = -180 + ((i + 0.5) / nx) * 360, v = g.subarray((j * nx + i) * 16, (j * nx + i) * 16 + 16);
      cells.push({ lat, lon, v });
    }
    // over the land: where the model's cumulus has its base under the ground (the model's heights are from the sea there)
    const Wx = await import('/src/flight/weather.js'), heat = Math.max(0, Math.min(1, (0.65 - 0.04) * 1.8));
    let land = 0, high = 0, under = 0, low = 0, withCu = 0, gmax = 0;
    for (const c of cells) {
      if (SC.wet(c.lat, c.lon)) continue;
      const w = Math.cos(c.lat * Math.PI / 180), h = SC.relief(c.lat, c.lon), base = Wx.lclOf(c.v[9], heat, 0);
      land += w; gmax = Math.max(gmax, h); if (h > 1000) high += w;
      if (c.v[7] > 0.15) { withCu += w; if (base < h) under += w; else if (base - h < 500) low += w; }
    }
    const pc = (a, b) => +((100 * a) / Math.max(1e-9, b)).toFixed(1);
    const out = {}, stat = (i) => { let lo = 1e9, hi = -1e9, m = 0; for (const c of cells) { lo = Math.min(lo, c.v[i]); hi = Math.max(hi, c.v[i]); m += c.v[i]; } return [+lo.toFixed(2), +(m / cells.length).toFixed(2), +hi.toFixed(2)]; };
    out.field = { landOver1000mPct: pc(high, land), highestSampledM: Math.round(gmax), cumulusLandPct: pc(withCu, land), ofThoseBaseUnderGroundPct: pc(under, withCu), ofThoseBaseUnder500mAglPct: pc(low, withCu), as: stat(2), ns: stat(3), ac: stat(4), cb: stat(6), cu: stat(7), hum: stat(9), terrainM: stat(11), mapCover: stat(12) };
    for (const kind of ['humid', 'dry']) {
      const cand = [];
      for (const c of cells) {
        const [, , as, ns, ac, , cb, cu, , hum, , , mp] = c.v;
        if (ns > 0.05 || as > 0.25 || ac > 0.3 || cb > 0.15 || mp > 0.3 || SC.wet(c.lat, c.lon)) continue; // (little map cloud: little stratus or stratocumulus, the low cloud is mainly cumulus)
        if (kind === 'humid' ? !(cu > 0.2 && hum > 0.48) : !(cu > 0.15 && hum < 0.45)) continue;
        const hm = SC.relief(c.lat, c.lon); // (the true ground: the model's own terrain is read out as 0 over all of Earth)
        if (kind === 'humid' ? hm > 700 : hm < 100 || hm > 1500) continue;
        if (Wx.lclOf(hum, heat, 0) - hm < 500) continue; // (a base clear of the ground)
        cand.push({ lat: c.lat, lon: c.lon, score: cu - ac - as - 2 * mp + (kind === 'humid' ? hum : 0.6 - hum) });
      }
      cand.sort((a, b) => b.score - a.score);
      for (const c of cand) {
        const sun = SC.sun(c.lat, c.lon);
        if (sun < 0.2 || sun > 0.95) continue;
        const near = (km) => [0, 45, 90, 135, 180, 225, 270, 315].filter((b) => SC.wet(c.lat + (km / 111) * Math.cos(b * Math.PI / 180), c.lon + ((km / 111) * Math.sin(b * Math.PI / 180)) / Math.max(0.3, Math.cos(c.lat * Math.PI / 180)))).length;
        const seaKm = [30, 60, 100, 150, 250, 400, 600, 1000].find((km) => near(km) > 0) || 9999;
        if (kind === 'dry' && near(80) > 0) continue;
        // (the humid site: the one nearest the sea among those the model offers)
        if (kind === 'humid') { if (!out.humid || seaKm < out.humid.seaKm) out.humid = { ...c, seaKm }; continue; }
        out[kind] = { ...c, seaKm }; break;
      }
      console.log(kind, 'candidates', cand.length, 'first', JSON.stringify(cand.slice(0, 2).map((c) => [c.lat.toFixed(1), c.lon.toFixed(1), c.score.toFixed(2), SC.sun(c.lat, c.lon).toFixed(2)])), out[kind] ? 'picked' : 'none passed the sun and sea tests');
    }
    return out;
  });
    field ||= picks.field;
    for (const kind of ['humid', 'dry']) if (picks[kind] && !sites[kind]) sites[kind] = { ...picks[kind], mt: MT0 + dt };
  }
  note('weatherField', field);
  note('sites', sites);
  return sites;
}

/** A flat dry spot near the column for the rover (the golden run's own flatness test, loosely). */
const landSpot = (P, a) => P.p.evaluate(([a]) => {
  const SC = window.__sc;
  let best = null;
  for (let r = 0; r < 40; r++) for (let k = 0; k < Math.max(1, r * 4); k++) {
    const t = (k / Math.max(1, r * 4)) * 2 * Math.PI, lat = a.lat + (r * 0.004) * Math.cos(t), lon = a.lon + (r * 0.004) * Math.sin(t) / Math.cos(a.lat * Math.PI / 180);
    if (SC.wet(lat, lon)) continue;
    const h = SC.relief(lat, lon), rough = Math.max(...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => Math.abs(SC.relief(lat + x * 0.0004, lon + y * 0.0004) - h)));
    if (!best || rough + r * 0.05 < best.s) best = { lat, lon, s: rough + r * 0.05, rough };
    if (rough < 0.4) return { lat, lon, rough };
  }
  return best;
}, [a]);

/** A heading (and a spot beside) with no tree in the way, near `a`. */
async function treeGap(P, a) {
  const key = `gap-${a.lat.toFixed(3)},${a.lon.toFixed(3)}`;
  if (numbers[key]) return numbers[key];
  const plants = [];
  for (const [dn, de] of [[0, 0], [50, 0], [-50, 0], [0, 50], [0, -50]]) {
    const q = offsetLatLon(6371, offsetLatLon(6371, a, 0, dn), 90, de);
    await P.p.evaluate(([q]) => { window.__scalePlants = null; window.__sc.rover(q.lat, q.lon, 0, 'cockpit'); }, [q]);
    await P.p.evaluate(() => window.__draw(6));
    await P.p.evaluate(() => { window.__scalePlants = []; });
    await P.p.evaluate(() => window.__draw(1));
    plants.push(...await P.p.evaluate(() => { const r = window.__scalePlants; window.__scalePlants = null; return r; }));
  }
  const s = await P.p.evaluate(([a, plants]) => window.__sc.clearSpot(a.lat, a.lon, plants), [a, plants]);
  note(key, { lat: s.lat, lon: s.lon, head: s.head });
  return numbers[key];
}

async function groundClouds(P, key, a) {
  await hud(P, false);
  await P.p.evaluate((mt) => window.__sc.freeze(mt), a.mt || MT0);
  const tag = `x${P.rs}`, at = await treeGap(P, key === 'golden' ? a : await landSpot(P, a)), c = await columnAt(P, at.lat, at.lon), g = lowGenus(c), [agl, asl] = baseOf(c, g);
  c.solar = hhmm(solarTime(at.lon, c.subLon));
  note(`column-${key}`, c);
  await P.p.evaluate(() => { delete window.__scaleBeasts; });
  const lines = (view) => [
    `${{ humid: 'HUMID SITE', dry: 'DRY INLAND', golden: 'THE GOLDEN SITE' }[key]} ${at.lat.toFixed(2)} ${at.lon.toFixed(2)}, ${c.solar} solar, sun ${c.sunElevDeg.toFixed(0)} deg, ground ${Math.round(c.groundM)} m over the sea. ${view}. Render scale ${P.rs}.`,
    `${c.cover[g] < 0.05 ? `no low cloud at this column; a ${g} here would have its` : g.toUpperCase()} base ${Math.round(agl)} m above ground, ${Math.round(asl)} m above sea (model). Humidity ${c.hum.toFixed(2)}, instability ${c.ins.toFixed(2)}${g === 'cumulus' ? `, depth up to ~${Math.round(c.cumulusModelThickM)} m` : ''}.`,
    `cover at this column: ${coverText(c)}`,
  ];
  await P.p.evaluate(([at]) => window.__sc.rover(at.lat, at.lon, at.head, 'cockpit'), [at]);
  for (const [name, pitch] of [['horizon', 0], ['up30', 30]]) {
    await P.p.evaluate((pitch) => { window.__pilot.session.look = pitch ? { on: true, yaw: 0, pitch: (-pitch * Math.PI) / 180, roll: 0 } : null; }, pitch);
    const png = await snap(P, null, 16);
    await label(`clouds-${key}-cab-${name}-${tag}.jpg`, png, lines(pitch ? 'Cab view, head turned 30 deg up' : 'Cab view, looking at the horizon'));
  }
  await P.p.evaluate(() => { window.__pilot.session.look = null; window.__pilot.session.rover = null; }); // (or the camera is inside the parked Beetle)
  const png = await snap(P, [([at]) => window.__sc.freeAt(at.lat, at.lon, window.__sc.relief(at.lat, at.lon) + 2.7, at.head, 30, 1.25), [at]], 14);
  await label(`clouds-${key}-sky-up30-${tag}.jpg`, png, lines('No cab: the open sky from 2.7 m, 30 deg up'));
}

/** The cumulus cell nearest the column: looked straight down on, with the march's own opacity (window.__c3dbg = 1: green), then from the side for its base and top. */
async function findCell(P, a, c) {
  if (numbers[`cell-${a.key}`]) return numbers[`cell-${a.key}`];
  const fov = 1.25, F = focalOf(fov), mid = c.cumulusBaseAsl + 300, alt = c.cumulusBaseAsl + 6000;
  await P.p.evaluate(() => { window.__c3dbg = 1; });
  const down = await small(await snap(P, [([a, alt]) => window.__sc.freeAt(a.lat, a.lon, alt, 0, -89.8, 1.25), [a, alt]], 10));
  const mask = new Uint8Array(320 * 180); for (let i = 0; i < 320 * 180; i++) mask[i] = down[i * 4 + 1] > 150 ? 1 : 0;
  const bs = blobs(mask, 320, 180).filter((b) => b.n > 60 && b.x0 > 0 && b.y0 > 0 && b.x1 < 319 && b.y1 < 179);
  if (!bs.length) { await P.p.evaluate(() => { window.__c3dbg = 0; }); return null; }
  // the widest of the ones near the middle (a whole cell in view)
  const score = (b) => b.n / (1 + Math.hypot(b.cx - 160, b.cy - 90) / 60);
  const b = bs.sort((x, y) => score(y) - score(x))[0], mpp = (alt - mid) / F;
  // (the blob's middle weighted toward its opaque core)
  let sx = 0, sy = 0, sw = 0;
  for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) { const g = down[(y * 320 + x) * 4 + 1]; if (g > 150) { const w = (g / 255) ** 6; sx += x * w; sy += y * w; sw += w; } }
  const ll = await P.p.evaluate(([x, y, h]) => window.__sc.pixel(x, y, h, 1.25), [sx / sw, sy / sw, mid]);
  const cell = { lat: ll.lat, lon: ll.lon, widthEastM: Math.round((b.x1 - b.x0 + 1) * mpp), widthNorthM: Math.round((b.y1 - b.y0 + 1) * mpp), blobsInView: bs.length, coverShare: +(mask.reduce((s, x) => s + x, 0) / (320 * 180)).toFixed(3), footprintKm: [+((320 * mpp) / 1000).toFixed(1), +((180 * mpp) / 1000).toFixed(1)] };
  // from the side, 3 km south of it at its base's height: the lowest and highest cloudy rows in the columns its width covers
  const off = (ahead, right = 0) => P.p.evaluate(([c, x, y]) => window.__sc.off(c, x, y), [cell, ahead, right]);
  const south = await off(-3000), eye = c.cumulusBaseAsl + 400;
  const side = await small(await snap(P, [([s, eye]) => window.__sc.freeAt(s.lat, s.lon, eye, 0, 0, 1.25), [south, eye]], 10));
  const half = Math.max(4, Math.round((cell.widthEastM / 2 / 3000) * F));
  const m2 = new Uint8Array(320 * 180); for (let y = 0; y < 180; y++) for (let x = Math.max(0, 160 - half); x < Math.min(320, 160 + half); x++) m2[y * 320 + x] = side[(y * 320 + x) * 4 + 1] > 150 ? 1 : 0;
  const s2 = blobs(m2, 320, 180)[0];
  if (s2) Object.assign(cell, { seenBaseAsl: Math.round(eye - ((s2.y1 - 90) * 3000) / F), seenTopAsl: Math.round(eye + ((90 - s2.y0) * 3000) / F), topClipped: s2.y0 === 0 });
  await P.p.evaluate(() => { window.__c3dbg = 0; });
  note(`cell-${a.key}`, cell);
  return cell;
}

/** How fogged the middle of a picture is: mean and spread of its luma (the middle third). */
function fogOf(rgba) {
  let s = 0, s2 = 0, n = 0;
  for (let y = 30; y < 150; y++) for (let x = 60; x < 260; x++) { const i = (y * 320 + x) * 4, l = 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]; s += l; s2 += l * l; n++; }
  return { mean: round(s / n), sd: round(Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2))) };
}

async function airClouds(P, key, a) {
  await hud(P, false);
  await P.p.evaluate((mt) => window.__sc.freeze(mt), a.mt || MT0);
  const tag = `x${P.rs}`, c = await columnAt(P, a.lat, a.lon);
  c.solar = hhmm(solarTime(a.lon, c.subLon));
  note(`air-column-${key}`, c);
  await P.p.evaluate(() => { delete window.__scaleBeasts; });
  const cell = await findCell(P, { ...a, key }, c);
  if (!cell) { console.log('NO CUMULUS CELL found from above at', key); return; }
  const base = cell.seenBaseAsl ?? c.cumulusBaseAsl, top = cell.seenTopAsl ?? c.cumulusBaseAsl + c.cumulusModelThickM;
  // how opaque the march finds the view from the middle of the cell (the middle of the picture, its own opacity read out as green), at five heights: the densest is "inside"
  await P.p.evaluate(() => { window.__c3dbg = 1; });
  const opacity = [];
  for (const k of [0.1, 0.25, 0.4, 0.55, 0.7]) {
    const alt = base + k * (top - base), op = await small(await snap(P, [([s, alt]) => window.__sc.freeAt(s.lat, s.lon, alt, 0, 0, 1.25), [cell, alt]], 6));
    let sum = 0, cnt = 0; for (let y = 70; y < 110; y++) for (let x = 130; x < 190; x++) { sum += op[(y * 320 + x) * 4 + 1]; cnt++; }
    opacity.push({ altAsl: Math.round(alt), ahead: +(sum / cnt / 255).toFixed(2) });
  }
  await P.p.evaluate(() => { window.__c3dbg = 0; });
  note(`inside-opacity-${key}-${tag}`, opacity);
  const best = opacity.reduce((a, b) => (b.ahead > a.ahead ? b : a)), inside = best.altAsl;
  const width = Math.max(cell.widthEastM, cell.widthNorthM);
  const alts = [['300m', c.groundM + 300, '300 m above ground'], ['1km', c.groundM + 1000, '1 km above ground'], ['base', base + 20, 'at the cloud base'], ['inside', inside, 'INSIDE the cumulus'], ['top', top + 120, 'just above the tops']];
  const line2 = `cumulus cell (measured from above and the side): ${cell.widthEastM} x ${cell.widthNorthM} m wide, base ${Math.round(base)} m, top ${Math.round(top)} m above sea (${Math.round(base - c.groundM)}..${Math.round(top - c.groundM)} m above ground)`;
  const cam = cell, off = (ahead, right = 0) => P.p.evaluate(([c, x, y]) => window.__sc.off(c, x, y), [cell, ahead, right]);
  for (const [name, alt, what] of alts) {
    // (in chase view the ship sits at the cell; heading north, the cell ahead of it for the ones outside)
    const back = name === 'inside' ? 0 : Math.max(1200, width);
    const from = back ? await off(-back) : cam;
    const png = await snap(P, [([s, alt]) => window.__sc.ship(s.lat, s.lon, alt, 0), [from, alt]], 16);
    const fog = fogOf(await small(png));
    note(`ship-${key}-${name}-${tag}`, { altAsl: Math.round(alt), altAgl: Math.round(alt - c.groundM), cellAheadM: Math.round(back), fog });
    await label(`clouds-${key}-ship-${name}-${tag}.jpg`, png, [
      `SHIP (138 m) flying level, chase view, ${what}: ${Math.round(alt - c.groundM)} m above ground, ${Math.round(alt)} m above sea; the cell ${back ? `${Math.round(back)} m ahead` : 'round the ship'}. Render scale ${P.rs}.`,
      line2,
      `${a.lat.toFixed(2)} ${a.lon.toFixed(2)}, ${c.solar} solar; cover: ${coverText(c)}`,
    ]);
  }
  // flying into it: no ship, a level free camera, from 2 km short to the middle
  const steps = [2000, 1000, 600, 400, 200, 0];
  for (const d of steps) {
    const from = d ? await off(-d) : cam;
    const png = await snap(P, [([s, alt]) => window.__sc.freeAt(s.lat, s.lon, alt, 0, 0, 1.25), [from, inside]], 12);
    const fog = fogOf(await small(png));
    note(`fly-${key}-${d}m-${tag}`, fog);
    await label(`clouds-${key}-fly-${String(d).padStart(4, '0')}m-${tag}.jpg`, png, [`FLYING INTO the cell (no ship): ${d} m short of its middle, ${Math.round(inside)} m above sea. Middle of the picture: brightness ${fog.mean}, spread ${fog.sd}. Render scale ${P.rs}.`, line2]);
  }
  // the ship beside the tower: the cell ahead and to starboard, the ship level with its middle
  const beside = await off(-(width * 0.9 + 500), -(width * 0.5 + 150));
  const png = await snap(P, [([s, alt]) => window.__sc.ship(s.lat, s.lon, alt, 15), [beside, inside]], 16);
  await label(`clouds-${key}-ship-beside-${tag}.jpg`, png, [`SHIP (138 m long) BESIDE the cumulus, chase view, level with it at ${Math.round(inside)} m above sea. Cell ahead to starboard, about ${Math.round(width * 0.9 + 500)} m on. Render scale ${P.rs}.`, line2]);
}

try {
  for (const rs of SCALES) {
    const P = await openPage(rs);
    await P.p.evaluate(() => window.__hold());
    await P.p.evaluate(() => window.__draw(6));
    const size = await P.p.evaluate(() => { const c = [...document.querySelectorAll('canvas')].map((c) => [c.width, c.height]); return { canvases: c, frameOn: window.__pilot.dev.frameOn() }; });
    note(`page-x${rs}`, { ...size, patched: [...patched], real: REAL });
    if (want('cab') || want('chase')) await cabShots(P);
    if (want('ruler')) await rulerShots(P);
    if (want('clouds')) {
      const sites = await cloudSites(P);
      for (const [key, a] of Object.entries(sites)) { await groundClouds(P, key, a); await airClouds(P, key, a); }
      await findSite(P);
      await groundClouds(P, 'golden', { lat: site.lat, lon: site.lon });
    }
    await P.ctx.close();
  }
} finally { await browser.close(); srv.close(); }
