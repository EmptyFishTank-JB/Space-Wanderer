// The Trailglass Beetle's body on its springs, photographed in the real game (docs/vehicles/beetle/suspension/): index.html in headless Chromium with its frames held and its clock
// stopped, the rover driven by the game's own craft code in exact steps of 1/60 s, and a picture taken between steps with the free camera beside it (level with the ground, not with the body).
//   node tools/beetle-ride-shots.mjs [--out DIR] [--only slope,rock,dive,roll,settle] [--measure]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchOptions, loadChromium, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'vehicles', 'beetle', 'suspension'))), ONLY = opt('--only', '').split(',').filter(Boolean), MEASURE = args.includes('--measure');
const SYSTEM = opt('--system', 'real:sol'), BODY = opt('--body', 'luna'); // (the Moon: an open grey ground to see the tires on)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await (await loadChromium()).launch(launchOptions(realGpu()));
fs.mkdirSync(OUT, { recursive: true });
const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });
await ctx.addInitScript(() => {
  try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu', renderScale: 2 })); localStorage.setItem('space-wanderer.renderScale', '2'); } catch { /* fine */ }
  // the frames held on request, and the clock stopped with them: the game then draws the same moment each time it is let draw
  const raf = window.requestAnimationFrame.bind(window), now = performance.now.bind(performance), queue = [];
  let held = null, ts = 0;
  performance.now = () => (held === null ? now() : held);
  window.requestAnimationFrame = (cb) => (held === null ? raf((t) => (held === null ? cb(t) : queue.push(cb))) : (queue.push(cb), 0));
  window.__hold = () => { held = now(); ts = held; };
  window.__draw = (n) => new Promise((done) => { const one = (i) => raf(() => { ts += 100; for (const cb of queue.splice(0)) cb(ts); if (i + 1 < n) one(i + 1); else done(); }); one(0); });
});
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));

/** Set the rover down (q.where: 'flat' | 'slope' | 'rock'), and keep the tools for driving it on window.__ride. */
const setUp = (q) => p.evaluate(async ([q, BODY]) => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), T = await import('/src/vehicles/trailglass.js'), RD = await import('/src/flight/rockdrive.js');
  const pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], sh = pl.session.ship, V = W.v3;
  await T.loadBeetle();
  sh.dock = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  if (!pl.session.fcam) pl.enterFreeCam();
  const Lb = W.toBody(body, V.norm(V.mul(body.c, -1))); // (toward the star)
  let lon = 0, best = 9;
  for (let k = 0; k < 720; k++) { const d = Math.abs(V.dot(W.atLatLon(body, 0.2, (k / 720) * 2 * Math.PI), Lb) - 0.62); if (d < best) { best = d; lon = (k / 720) * 2 * Math.PI; } }
  const base = W.atLatLon(body, 0.2, lon), east = V.norm(V.cross(base, [0, 0, 1])), north = V.cross(east, base);
  const off = (x, y) => V.norm(V.add(base, V.mul(V.add(V.mul(east, x), V.mul(north, y)), 1 / 1000 / body.R)));
  const r = C.makeCraft('rover', [0, 0, 0]);
  body.noRocks = q.where !== 'rock';
  let at = base, head = east;
  if (q.where === 'flat') {
    // the flattest open stretch near: level over 30 m either way
    let flattest = 9;
    for (let x = -3000; x <= 3000; x += 50) for (let y = -3000; y <= 3000; y += 50) {
      const h = [-30, -15, 0, 15, 30].flatMap((d) => [W.relief(body, off(x + d, y)), W.relief(body, off(x, y + d))]), s = (Math.max(...h) - Math.min(...h)) + Math.hypot(x, y) * 1e-8;
      if (s < flattest && !W.wetAt(body, off(x, y))) { flattest = s; at = off(x, y); }
    }
  }
  if (q.where === 'slope') {
    // a slope of about 16 degrees, the rover climbing it on a slant
    let found = 9;
    for (let x = -6000; x <= 6000; x += 60) for (let y = -6000; y <= 6000; y += 60) {
      const n = off(x, y), gx = (W.relief(body, off(x + 3, y)) - W.relief(body, off(x - 3, y))) / 0.006, gy = (W.relief(body, off(x, y + 3)) - W.relief(body, off(x, y - 3))) / 0.006, s = Math.hypot(gx, gy);
      const d = Math.abs(Math.atan(s) - 0.28) + Math.hypot(x, y) * 2e-6;
      if (d < found && !W.wetAt(body, n)) { found = d; at = n; const up = V.norm(V.add(V.mul(east, gx), V.mul(north, gy))), cross = V.cross(n, up); head = V.norm(V.add(up, V.mul(cross, 0.8))); }
    }
  }
  if (q.where !== 'slope') { // (the star off the starboard bow, so the front and the near side are lit)
    const t = V.norm(V.sub(Lb, V.mul(at, V.dot(Lb, at)))), s = V.cross(t, at);
    head = V.norm(V.add(t, s));
    if (V.dot(V.cross(at, head), t) < 0) head = V.norm(V.sub(t, s));
  }
  C.placeOnGround(sc, r, body.id, at, head);
  if (q.where === 'rock') {
    // a rock of 0.35 to 0.6 m under the front starboard wheel alone
    const hm = RD.rockMeters(body), wheelAt = (x, y) => V.norm(V.add(r.p, V.mul(V.add(V.mul(r.f, x), V.mul(r.r, y)), 0.001)));
    let done = false;
    for (let k = 0; k < 6000 && !done; k++) {
      const x = ((k % 60) - 30) * 2.3, y = (Math.floor(k / 60) - 50) * 2.3;
      C.placeOnGround(sc, r, body.id, off(x, y), head);
      const h = hm(wheelAt(2.509, 1.688));
      done = h > 0.35 && h < 0.6 && hm(wheelAt(2.509, -1.688)) < 0.1 && hm(wheelAt(-1.417, 1.688)) < 0.1 && hm(wheelAt(-1.417, -1.688)) < 0.1 && hm(wheelAt(-3.33, 1.688)) < 0.1 && hm(wheelAt(-3.33, -1.688)) < 0.1;
    }
    if (!done) console.log('no rock found');
  }
  r.roverKit = 'empty'; r.roverUtility = 'survey'; r.lights = true;
  pl.session.rover = r;
  const far = V.norm(V.add(r.p, V.mul(r.f, -0.6))); // (the ship well behind: it is 138 m long)
  sh.gear = true; C.placeOnGround(sc, sh, body.id, far, r.f); sh.v = [0, 0, 0];
  const steps = (n, o = {}) => {
    for (let i = 0; i < n; i++) {
      if (o.speed != null) r.speedRover = o.speed / 1000;
      r.throttle = o.throttle ?? 0;
      C.flyStep(sc, r, { pitch: 0, yaw: o.yaw || 0, roll: 0, up: 0, side: 0, brake: !!o.brake }, 1 / 60);
    }
    const R = r.ride;
    return { H: +R.H.toFixed(3), pitch: +(R.pitch * 180 / Math.PI).toFixed(2), roll: +(R.roll * 180 / Math.PI).toFixed(2), ground: +(R.groundPitch * 180 / Math.PI).toFixed(2), travel: R.travel.map((t) => +t.toFixed(2)), speed: +(r.speedRover * 1000).toFixed(1), hop: +(r.hop || 0).toFixed(2) };
  };
  /** The free camera `cam` ([ahead, starboard, up] m from the ground under the rover, level with the world), looking at `look`. */
  const view = (cam, look = [0, 0, 1.5], fov = 0.7) => {
    const n = V.norm(r.p), G = V.mul(n, body.R + W.relief(body, n)), f = V.norm(V.sub(r.f, V.mul(n, V.dot(r.f, n)))), side = V.norm(V.sub(r.r, V.mul(n, V.dot(r.r, n))));
    const m = (a) => V.add(G, V.mul(V.add(V.add(V.mul(f, a[0]), V.mul(side, a[1])), V.mul(n, a[2])), 0.001));
    const P = m(cam), at = m(look), dir = V.norm(V.sub(at, P)), rr = V.norm(V.cross(dir, n)), uu = V.cross(rr, dir);
    Object.assign(pl.session.fcam, { p: V.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, dir), r: W.fromBody(body, V.cross(dir, uu)), u: W.fromBody(body, uu), hud: false, note: null, fov });
  };
  window.__ride = { steps, view, r };
  return steps(q.settle ?? 180, { brake: true });
}, [q, BODY]);

const drive = (n, o) => p.evaluate(([n, o]) => window.__ride.steps(n, o), [n, o]);
const shot = async (cam, look, fov) => {
  await p.evaluate(([c, l, f]) => window.__ride.view(c, l, f), [cam, look, fov]);
  await p.evaluate(() => window.__draw(3));
  await p.waitForTimeout(400);
  await p.evaluate(() => window.__draw(2));
  return p.screenshot();
};
/** Pictures side by side, two across, each with its caption. */
async function strip(name, frames) {
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1280, height: 360 * Math.ceil(frames.length / 2) });
  await page.setContent(`<body style="margin:0;background:#000;display:grid;grid-template-columns:640px 640px">${frames.map(([png, text]) => `<div style="position:relative;width:640px;height:360px"><img width="640" height="360" src="data:image/png;base64,${png.toString('base64')}"><div style="position:absolute;left:8px;top:6px;padding:2px 6px;background:#000b;color:#fff;font:14px monospace">${text}</div></div>`).join('')}</body>`);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  await page.close();
  console.log(path.relative(ROOT, path.join(OUT, `${name}.png`)));
}
const say = (s) => `pitch ${s.pitch}° roll ${s.roll}° height ${s.H} m`;
const want = (n) => !ONLY.length || ONLY.includes(n);
const CHASE = [-17, 0, 6], SIDE = [0, 17, 2.2], FRONT = [17, 0, 2.2];
try {
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${SYSTEM}&gpureal=1`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 180000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 180000 }).catch(() => console.log('the card frame did not come on'));
  await setUp({ where: 'flat' });
  await p.waitForTimeout(8000);
  await p.evaluate(() => window.__hold());
  if (want('slope')) {
    const s = await setUp({ where: 'slope' });
    console.log('slope', JSON.stringify(s));
    await shot(CHASE, [0, 0, 1], 0.9); await p.waitForTimeout(3000);
    await strip('slope', [[await shot(CHASE, [0, 0, 1.2], 0.9), `on a slope, from behind: ${say(s)}`], [await shot(s.roll > 0 ? [0, -17, 2.2] : SIDE, [0, 0, 1.6], 0.7), `from the downhill side: the ground ahead rises ${s.ground}°`],
      [await shot([2.5, s.roll > 0 ? -8 : 8, 0.5], [2.5, 0, 0.6], 0.45), 'close: the front wheel on the slope'], [await shot([-2.4, s.roll > 0 ? -8 : 8, 0.5], [-2.4, 0, 0.6], 0.45), 'close: the middle and rear wheels']]);
  }
  if (want('rock')) {
    const s = await setUp({ where: 'rock' });
    console.log('rock', JSON.stringify(s));
    await shot(FRONT, [0, 0, 1.4], 0.6); await p.waitForTimeout(3000);
    await strip('rock', [[await shot(FRONT, [0, 0, 1.4], 0.6), `a rock under the front starboard wheel: ${say(s)}`], [await shot([9, 10, 2.5], [0, 0, 1.2], 0.6), `wheel travel (m) ${s.travel.join(' ')}`],
      [await shot(CHASE, [0, 0, 1.2], 0.9), 'the chase view'], [await shot([2.5, 9, 0.9], [2.0, 0, 1.0], 0.55), 'close: the tire on the rock']]);
  }
  if (want('dive')) {
    await setUp({ where: 'flat' });
    const frames = [];
    const a = await drive(120, { speed: 20 });
    frames.push([await shot(SIDE), `steady at 20 m/s: ${say(a)}`]);
    const b = await drive(18, { brake: true });
    frames.push([await shot(SIDE), `braking, 0.3 s: ${say(b)}`]);
    const c = await drive(40, { brake: true });
    frames.push([await shot(SIDE), `braking, 1 s: ${say(c)}`]);
    await setUp({ where: 'flat' });
    const d = await drive(24, { throttle: 1 });
    frames.push([await shot(SIDE), `pulling away, 0.4 s: ${say(d)}`]);
    await strip('dive-squat', frames);
    console.log('dive', JSON.stringify([a, b, c, d]));
  }
  if (want('roll')) {
    await setUp({ where: 'flat' });
    const a = await drive(120, { speed: 15 });
    const x = await shot(FRONT, [0, 0, 1.4], 0.55);
    const b = await drive(60, { speed: 15, yaw: 1 });
    const y = await shot(FRONT, [0, 0, 1.4], 0.55);
    const c = await drive(90, { speed: 15, yaw: -1 });
    const z = await shot(FRONT, [0, 0, 1.4], 0.55);
    await strip('turn-roll', [[x, `straight at 15 m/s: ${say(a)}`], [y, `turning to starboard (picture left): ${say(b)}`], [z, `turning to port: ${say(c)}`], [await shot(CHASE, [0, 0, 1.2], 0.9), 'the chase view, turning']]);
    console.log('roll', JSON.stringify([a, b, c]));
  }
  if (want('settle')) {
    await setUp({ where: 'flat' });
    await p.evaluate(() => { const r = window.__ride.r; r.hop = 0.9; r.vh = 0; });
    const frames = [];
    let s = await drive(1, {}), t = 1 / 60;
    while ((s.hop > 0) && t < 3) { s = await drive(1, {}); t += 1 / 60; }
    const marks = [0, 0.08, 0.17, 0.3, 0.45, 0.65, 0.9, 1.5];
    let at = 0;
    for (const m of marks) {
      if (m > at) { s = await drive(Math.round((m - at) * 60), {}); at = m; }
      frames.push([await shot([0, 13, 1.6], [0, 0, 1.6], 0.6), `${m.toFixed(2)} s after touchdown: height ${s.H} m`]);
      console.log('settle', m, JSON.stringify(s));
    }
    await strip('settle', frames);
  }
  if (MEASURE) console.log('measure', JSON.stringify(await p.evaluate(async (BODY) => {
    const R = await import('/src/flight/beetle-ride.js'), pl = window.__pilot, sc = pl.session.scene, r = window.__ride.r;
    sc.byId[BODY].noRocks = false;
    const real = window.__ride.steps, clock = () => Date.now();
    let t0 = clock(); real(1200, { speed: 8 }); const step = (clock() - t0) / 1200;
    const q = R.newRide(); t0 = clock(); for (let i = 0; i < 20000; i++) R.rideStep(q, { h: [0.1 * Math.sin(i), 0, 0, 0.05, 0, 0], dt: 1 / 60, speed: 10, yawRate: 0.3 }); const ride = (clock() - t0) / 20000;
    return { roverStepMs: +step.toFixed(3), rideStepMs: +ride.toFixed(4) };
  }, BODY)));
} finally { await browser.close(); srv.close(); }
