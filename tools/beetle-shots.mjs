// The Trailglass Beetle in the real game, photographed (docs/vehicles/beetle/): index.html in headless Chromium (Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright),
// a software card treated as a real one (?gpureal=1), the rover put on the ground by the game's own craft code and the free camera or the seat put where each picture wants it.
//   node tools/beetle-shots.mjs [--out DIR] [--only name,name] [--beetle classic] [--measure] [--render 1|1.5|2|3] [--cabhud screen|glass|hologram] [--ui 0.3..1] [--scale 3|4] [--fov DEG] [--prefix TEXT] [--realgpu]
//   -> DIR/<name>.png (docs/vehicles/beetle by default); --measure prints the models pass's cost and frame times for each.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'vehicles', 'beetle'))), SYSTEM = opt('--system', 'mw1:0.-1.-1.4'), BODY = opt('--body', 'p4'), ONLY = opt('--only', '').split(',').filter(Boolean);
const FOVDEG = opt('--fov', ''), PREFIX = opt('--prefix', ''); // (--fov: the game's FIELD OF VIEW setting in degrees, 60..110; --prefix: put before each file's name)
const RSCALE = opt('--render', ''), CABHUD = opt('--cabhud', ''), UISIZE = opt('--ui', '1'); // (--render 1|1.5|2: the game's RENDER SCALE setting, 3 by the ?rscale= override; --ui: the UI SIZE, 1 by default)
const CLASSIC = opt('--beetle', '') === 'classic', MEASURE = args.includes('--measure'), W3 = Number(opt('--scale', 3));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(realGpu() ? launchOptions(true) : { args: ['--use-gl=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); // (--realgpu: the installed Chrome on the real card, tools/browser-launch.mjs)
fs.mkdirSync(OUT, { recursive: true });
const ctx = await browser.newContext({ viewport: { width: 320 * W3, height: 180 * W3 } });
await ctx.addInitScript(([rs, fov, ui]) => { try { if (fov) localStorage.setItem('space-wanderer.fov', fov); localStorage.setItem('space-wanderer.uiSize', ui); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify(rs ? { renderer: 'gpu', renderScale: Number(rs) } : { renderer: 'gpu' })); if (rs) localStorage.setItem('space-wanderer.renderScale', rs); } catch { /* fine */ } }, [RSCALE, FOVDEG, UISIZE]);
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.type() === 'error' || /beetle/i.test(m.text())) console.log('console', m.type(), m.text().slice(0, 240)); });

/** The scene: a rover on the ground near the ship at a place on the world, in the state `q.state` (merged onto the craft), the free camera `q.cam` ([forward, right, up] m from the rover's origin, looking at `q.look`). */
const scene = (q) => p.evaluate(async ([q, BODY]) => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), T = await import('/src/vehicles/trailglass.js');
  const pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], sh = pl.session.ship;
  await T.loadBeetle();
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  if (!pl.session.fcam) pl.enterFreeCam();
  if (!pl.session.rover || q.fresh) {
    const Lb = W.toBody(body, W.v3.norm(W.v3.mul(body.c, -1)));
    let lon = 0, best = 9;
    for (let k = 0; k < 720; k++) { const d = Math.abs(W.v3.dot(W.atLatLon(body, 0.2, (k / 720) * 2 * Math.PI), Lb) - (q.sun ?? 0.6)); if (d < best) { best = d; lon = (k / 720) * 2 * Math.PI; } }
    const start = W.atLatLon(body, 0.2, lon);
    const r = C.makeCraft('rover', [0, 0, 0]);
    C.placeOnGround(sc, r, body.id, start, W.v3.mul(W.v3.norm(W.v3.cross(start, [0, 0, 1])), q.flip ? -1 : 1));
    r.roverKit = q.kit || 'empty'; r.roverUtility = q.roof || 'survey'; r.lights = q.lights !== false;
    pl.session.rover = r;
    const far = W.v3.norm(W.v3.add(start, W.v3.mul(r.r, -0.2 / body.R)));
    sh.gear = true; C.placeOnGround(sc, sh, body.id, far, r.f); sh.v = [0, 0, 0];
  }
  const r = pl.session.rover;
  Object.assign(r, q.state || {});
  if (q.lock) { r.lock = r.lock || (await import('/src/flight/roverlock.js')).newLock(); Object.assign(r.lock, q.lock); if (q.lock.door) r.lock.door = { ...r.lock.door, ...q.lock.door }; if (q.lock.steps) r.lock.steps = { ...r.lock.steps, ...q.lock.steps }; }
  for (let i = 0; i < (q.steps || 0); i++) C.flyStep(sc, r, { pitch: 0, yaw: q.yaw || 0, roll: 0, up: 0, side: 0 }, 1 / 60);
  if (q.suit) {
    // on foot on the ground beside the rover, the suit's own view, facing it
    const sg = q.suit[1] < 0 ? -1 : 1, e = C.makeCraft('suit', [0, 0, 0]), n = W.v3.norm(r.p);
    const P = W.v3.norm(W.v3.add(r.p, W.v3.mul(W.v3.add(W.v3.mul(r.f, q.suit[0]), W.v3.mul(r.r, q.suit[1])), 0.001)));
    C.placeOnGround(sc, e, body.id, P, W.v3.mul(r.r, -sg));
    e.o2 = 1; e.hz = 0; e.look = q.look0 || 0; pl.session.suit = e; pl.dev.flying = 'suit'; if (pl.session.fcam) pl.leaveFreeCam(); pl.session.t += q.dt || 0;
    return { suit: true };
  }
  if (q.walk) {
    if (pl.session.fcam) pl.leaveFreeCam();
    pl.session.views.rover = 'cockpit';
    if (pl.session.suit && !pl.session.suit.inRover) pl.session.suit = null;
    if (!pl.session.suit) { pl.dev.flying = 'rover'; pl.dev.roverWalk.leaveSeat(); } else pl.dev.flying = 'suit';
    const e = pl.session.suit;
    if (q.walk.at) { e.inRover.x = q.walk.at[0]; e.inRover.y = q.walk.at[1]; }
    // heading: yaw 0 fore, + to starboard
    const rv = pl.session.rover, a = q.walk.yaw || 0;
    const rot = (v, ax, an) => W.rotate(v, ax, an);
    e.u = rv.u.slice(); e.f = rot(rv.f, rv.u, -a); e.r = rot(rv.r, rv.u, -a); e.look = q.walk.pitch || 0;
    if (q.walk.open) { const L = rv.lock; Object.assign(L, { phase: 'open', side: q.walk.open, kneel: 1, pressure: 0 }); L.door[q.walk.open] = 1; L.steps[q.walk.open] = 1; }
    pl.session.t += q.dt || 0;
    return { walk: e.inRover, p: e.p.map((x) => +x.toFixed(6)) };
  }
  if (q.seat) { if (pl.session.fcam) pl.leaveFreeCam(); pl.dev.flying = 'rover'; pl.session.views.rover = q.seat; pl.session.look = q.head ? { on: true, yaw: q.head[0], pitch: q.head[1], roll: 0 } : null; pl.session.t += q.dt || 0;
    return { seat: q.seat, frameOn: pl.dev.frameOn(), on: pl.dev.beetleOn() }; }
  const n = W.v3.norm(r.p), m = (a) => W.v3.add(r.p, W.v3.mul(W.v3.add(W.v3.add(W.v3.mul(r.f, a[0]), W.v3.mul(r.r, a[1])), W.v3.mul(n, a[2])), 0.001));
  const P = m(q.cam), at = m(q.look || [0, 0, 1.6]);
  const look = W.v3.norm(W.v3.sub(at, P)), rr = W.v3.norm(W.v3.cross(look, n)), uu = W.v3.cross(rr, look), fc = pl.session.fcam;
  pl.session.t += q.dt || 0;
  Object.assign(fc, { p: W.v3.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, W.v3.cross(look, uu)), u: W.fromBody(body, uu), hud: false, note: null, fov: q.fov });
  return { speed: r.speedRover, mesh: T.beetleStatus() };
}, [q, BODY]);

const SHOTS = {
  'pilot-chase': { seat: 'chase' },
  'eye-free': { cam: [2.317, -0.472, 2.7], look: [20, -0.472, 2.0], flip: true, fresh: true },
  'outside-scale': { suit: [1.6, 4.2], lock: { phase: 'open', side: 'stbd', kneel: 1, door: { stbd: 1 }, steps: { stbd: 1 }, pressure: 0 }, state: { lights: true }, look0: 0.12 },
  'night-chase': { cam: [-16, 7, 4.5], look: [0, 0, 1.8], sun: -0.55, fresh: true },
  'night-cockpit': { seat: 'cockpit', sun: -0.55, fresh: true, head: [0, 0.1] },
  'night-front': { cam: [14, 5, 2.4], look: [1, 0, 1.8], sun: -0.55, fresh: true },
  'walk-aisle': { walk: { at: [1.0, 0], yaw: 0, pitch: 0 } },
  'walk-door': { walk: { at: [0.62, -0.6], yaw: -1.57, pitch: 0, open: 'port' } },
  'walk-seat': { walk: { at: [1.6, 0], yaw: 0, pitch: 0.15 } },
  'in-door': { cam: [0.62, 0.1, 3.05], look: [0.62, -1.2, 2.4], lock: { phase: 'open', side: 'port', kneel: 1, door: { port: 1 }, steps: { port: 1 }, pressure: 0 }, fov: 1.3 },
  'in-rear': { cam: [1.6, 0.0, 3.05], look: [-0.5, 0, 2.6], fov: 1.3 },
  'in-front': { cam: [0.2, 0.0, 3.05], look: [2.6, 0, 2.5], fov: 1.3 },
  'cockpit-day': { seat: 'cockpit' },
  'cockpit-down': { seat: 'cockpit', head: [0, 0.55] },
  'cockpit-left': { seat: 'cockpit', head: [0.9, 0.25] },
  'cockpit-right': { seat: 'cockpit', head: [-0.9, 0.25] },
  // the glass HUD (docs/vehicles/beetle/glass-hud/): day and night, ahead, looking left, with a waypoint set
  'glass-day-ahead': { seat: 'cockpit' },
  'glass-night-ahead': { seat: 'cockpit', sun: -0.95, fresh: true },
  'glass-day-left': { seat: 'cockpit', head: [0.9, 0.12] },
  'glass-night-left': { seat: 'cockpit', head: [0.9, 0.12], sun: -0.95, fresh: true },
  'glass-day-waypoint': { seat: 'cockpit', wp: 160, wpSide: 22 },
  'glass-night-waypoint': { seat: 'cockpit', sun: -0.95, fresh: true, wp: 160, wpSide: 22 },
  // the cab HUD's hologram placement (docs/vehicles/beetle/holo-hud/): the same views; the placement and the scale come from --cabhud and --render. left20: head turned 20 degrees left and down 29, the wheel and the pillar in view
  'holo-day-waypoint': { seat: 'cockpit', wp: 160, wpSide: 22 },
  'holo-night-waypoint': { seat: 'cockpit', sun: -0.95, fresh: true, wp: 160, wpSide: 22 },
  'holo-day-left20': { seat: 'cockpit', head: [0.35, 0.5], wp: 160, wpSide: 22 },
  'holo-night-left20': { seat: 'cockpit', head: [0.35, 0.5], sun: -0.95, fresh: true, wp: 160, wpSide: 22 },
  // the cab's trim (docs/vehicles/beetle/trim-fix/): the dash's top edge from the cabin and close from outside
  'trim-cabin': { cam: [1.6, 0.0, 2.85], look: [3.1, 0.0, 2.35], fov: 1.3 },
  'trim-close': { cam: [5.2, -3.2, 3.2], look: [2.9, -0.3, 2.45], fov: 0.9 },
  'chase-day': { cam: [-18.5, 0, 6.5], look: [3, 0, 1.6] },
  'three-quarter': { cam: [11, 8, 3.6], look: [-0.4, 0, 1.7] },
  'side-doors-open': { cam: [0.9, -7.5, 2.6], look: [0.6, 0, 1.9], lock: { phase: 'open', side: 'port', kneel: 1, door: { port: 1 }, steps: { port: 1 }, pressure: 0 } },
};
try {
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${SYSTEM}&gpureal=1${CLASSIC ? '&beetle=classic' : ''}${CABHUD ? `&cabhud=${CABHUD}` : ''}${Number(RSCALE) > 2 ? `&rscale=${RSCALE}` : ''}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 120000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 120000 }).catch(() => console.log('the card frame did not come on'));
  for (const [name, q] of Object.entries(SHOTS)) {
    if (ONLY.length && !ONLY.includes(name)) continue;
    const r = await scene({ ...q, fresh: q.fresh || name === Object.keys(SHOTS)[0] });
    console.log(name, JSON.stringify(r));
    await p.waitForTimeout(MEASURE ? 6000 : 3500);
    // (the world turns while the passes settle: put the rover where the sun is right, now, and take the picture soon after)
    if (!q.walk && !q.suit && !MEASURE && q.wp == null) { await scene({ ...q, fresh: true }); await p.waitForTimeout(1500); }
    if (q.wp != null) {
      // a waypoint `q.wp` m ahead (and `q.wpSide` m to starboard) of the rover, made the target (the glass HUD's diamond, bearing and nav tile): dropped now, as the world turns while the passes settle
      console.log('waypoint', JSON.stringify(await p.evaluate(async ([q, BODY]) => {
        const W = await import('/src/flight/world3d.js'), G = await import('/src/flight/geo.js'), pl = window.__pilot, body = pl.session.scene.byId[BODY], o = pl.wp.opts(), cw = o.craftWorld;
        const P = W.v3.add(cw, W.v3.mul(W.v3.add(W.v3.mul(o.nose.f, q.wp), W.v3.mul(o.nose.r, q.wpSide || 0)), 0.001)), ll = G.latLonOf(body, P);
        for (const m of pl.wp.marks().list.slice()) pl.wp.clear(m.id); // (marks within 50 m of a new one merge into it: start clean)
        const m = pl.wp.drop(body.id, ll.lat, ll.lon, 'CAMP ONE');
        return m ? { id: m.id } : null;
      }, [q, BODY])));
      await p.waitForTimeout(1500);
    }
    const file = path.join(OUT, `${PREFIX}${CLASSIC ? 'classic-' : ''}${name}.png`);
    await p.screenshot({ path: file });
    console.log(path.relative(ROOT, file));
    if (MEASURE) console.log('measure', name, JSON.stringify(await p.evaluate(() => new Promise((done) => {
      // frames over 6 s by requestAnimationFrame: the page's own cadence on this (software) card
      const ts = []; const tick = (t) => { ts.push(t); if (t - ts[0] < 6000) requestAnimationFrame(tick); else { const d = ts.slice(1).map((x, i) => x - ts[i]).sort((a, b) => a - b); done({ frames: d.length, medianMs: Math.round(d[d.length >> 1]), meanMs: Math.round((ts.at(-1) - ts[0]) / d.length), p90Ms: Math.round(d[Math.floor(d.length * 0.9)]) }); } }; requestAnimationFrame(tick);
    }))));
  }
} finally { await browser.close(); srv.close(); }
