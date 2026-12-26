// The GPU-everything audit (docs/gpu-everything/README.md "The audit"): the real game (index.html) with RENDERER on GPU and the one GPU frame, visiting the main views one after another,
// and in each counting, frame by frame, every way the picture leaves the card (tools/gpu-audit-lib.mjs auditProbe: WebGL readPixels, 2D getImageData, the card's canvas copied into a
// canvas kept in memory) with the card frame's own counts beside them. A view fails if any frame of it, after its settling time, read anything back; the run fails if any view does.
//
//   node tools/gpu-audit.mjs [--only flight,bridge,beetle,galaxy,sysmap,station,concourse,onfoot] [--frames 30] [--settle 4000] [--set id=value,...] [--json out.json] [--shots DIR] [--realgpu]
//     --set    graphics settings over the HIGH preset (--set bloom=0)
//     --shots  a picture of each view as the page shows it (taken after its frames were counted, never inside them)
//   -> a table and one line: GPU AUDIT: PASS|FAIL (...); exit code 1 on FAIL
// SwiftShader by default (?gpureal=1: every pass of the card taken as on a real one); --realgpu: the machine's Chrome on its own card (tools/browser-launch.mjs).
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { auditProbe, auditVerdict, auditSummary, auditTable } from './gpu-audit-lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const ONLY = opt('--only', '').split(',').filter(Boolean), FRAMES = Number(opt('--frames', 30)), SETTLE = Number(opt('--settle', 4000)), REAL = realGpu(args);
const SET = opt('--set', '').split(',').filter(Boolean).map((kv) => kv.split('=')), JSON_OUT = opt('--json', null), SHOTS = opt('--shots', null);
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
const base = `http://127.0.0.1:${srv.address().port}`;
const Q = `skipmenu=1&renderer=gpu${REAL ? '' : '&gpuframe=1&gpuground=1&gpusea=1&gpufx=1&gputrack=1&gpureal=1'}`;
const SYSTEM = 'mw1:0.-1.-1.4'; // (a system with a station and a rocky world, p4, the Beetle's shots' own)

async function open() {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu' })); } catch { /* fine */ } });
  await ctx.addInitScript(auditProbe);
  const p = await ctx.newPage();
  p.setDefaultTimeout(600000);
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('console error:', m.text().slice(0, 300)); });
  await p.goto(`${base}/?${Q}&system=${SYSTEM}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.evaluate(async (SET) => {
    const G = await import('/src/render/graphics.js');
    for (const [id, v] of Object.entries(G.PRESETS.HIGH)) G.setGfx(id, v);
    G.setGfx('renderScale', 1); G.setGfx('renderer', 'gpu');
    try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 60; P.PREP.nearK = 1; } catch { /* fine */ }
    for (const [id, v] of SET) G.setGfx(id, Number.isNaN(Number(v)) ? v : Number(v));
  }, SET);
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 300000 }).catch(() => console.log('the card frame did not come on'));
  return p;
}

/** The ship in open flight `far` radii out from p4 on its day side, the view as given (chase: the flight renderer alone; bridge: the helm's). */
const flyAt = (p, view, far = 2.5) => p.evaluate(async ([view, far]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, s = pl.session, sc = s.scene, body = sc.byId.p4, sh = s.ship, V = W.v3;
  if (s.fcam) pl.leaveFreeCam();
  if (pl.flying !== 'ship') pl.takeHelm();
  const sun = V.norm(V.mul(body.c, -1)), side = V.norm(V.cross(sun, [0, 0, 1])), out = V.norm(V.add(sun, V.mul(side, 0.6)));
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; s.inside = false; s.look = null;
  sh.fr = { kind: 'spin', id: body.id }; sh.mode = 'normal'; sh.gear = false; sh.v = [0, 0, 0]; sh.throttle = 0;
  const P = V.mul(W.toBody(body, out), body.R * far), f = V.norm(V.mul(P, -1)), r = V.norm(V.cross(f, [0, 0, 1])), u = V.cross(r, f);
  sh.p = P; Object.assign(sh, { f, r, u });
  pl.dev.setView('ship', view);
}, [view, far]);

/** The Beetle's cab on p4 by day, its lamps on (tools/beetle-shots.mjs's placing): the aft camera's tile on the glass. */
const beetle = (p) => p.evaluate(async () => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), T = await import('/src/vehicles/trailglass.js');
  const pl = window.__pilot, sc = pl.session.scene, body = sc.byId.p4, sh = pl.session.ship;
  await T.loadBeetle();
  if (pl.flying !== 'ship') pl.takeHelm();
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  const Lb = W.toBody(body, W.v3.norm(W.v3.mul(body.c, -1)));
  let lon = 0, best = 9;
  for (let k = 0; k < 720; k++) { const d = Math.abs(W.v3.dot(W.atLatLon(body, 0.2, (k / 720) * 2 * Math.PI), Lb) - 0.5); if (d < best) { best = d; lon = (k / 720) * 2 * Math.PI; } }
  const start = W.atLatLon(body, 0.2, lon), r = C.makeCraft('rover', [0, 0, 0]);
  C.placeOnGround(sc, r, body.id, start, W.v3.norm(W.v3.cross(start, [0, 0, 1])));
  r.roverKit = 'empty'; r.roverUtility = 'survey'; r.lights = true; pl.session.rover = r;
  sh.gear = true; C.placeOnGround(sc, sh, body.id, W.v3.norm(W.v3.add(start, W.v3.mul(r.r, -0.2 / body.R))), r.f); sh.v = [0, 0, 0]; sh.mode = 'landed';
  if (pl.session.fcam) pl.leaveFreeCam();
  pl.dev.flying = 'rover'; pl.session.views.rover = 'cockpit'; pl.session.look = null;
  return { beetle: pl.dev.beetleOn() };
});

/** The station's hangar hall from inside, a free camera down its length (the flight renderer inside the station). */
const hall = (p) => p.evaluate(async () => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sc = s.scene, st = sc.station;
  if (pl.flying !== 'ship') pl.takeHelm();
  if (s.ship.fr.kind !== 'station') { const sh = s.ship, q = C.ortho([-1, 0, 0], [0, 0, 1]); sh.mode = 'normal'; sh.fr = { kind: 'station' }; sh.dock = null; sh.p = [0, 0, -0.25]; sh.f = q.f; sh.r = q.r; sh.u = q.u; sh.v = [0, 0, 0]; sh.gear = false; }
  const fr = W.stationFrame(st, sc.t), V = W.v3, w = (q) => W.fromStation(fr, q), d = (q) => V.add(V.add(V.mul(fr.f, q[0]), V.mul(fr.r, q[1])), V.mul(fr.u, q[2]));
  if (!s.fcam) pl.enterFreeCam();
  const from = [380, 0, 40], to = [-200, 0, 20], f = V.norm(V.sub(w(to), w(from))), r = V.norm(V.cross(f, d([0, 0, 1]))), u = V.cross(r, f);
  Object.assign(s.fcam, { p: w(from), f, r, u, hud: false, note: null, fov: 1.5 });
});

const VIEWS = {
  flight: { what: 'the ship in flight over p4, chase view', setup: (p) => flyAt(p, 'chase') },
  bridge: { what: 'the survey ship\'s bridge from the helm, p4 through the canopy', setup: async (p) => { await flyAt(p, 'bridge'); } },
  beetle: { what: 'the Beetle\'s cab by day, the aft camera\'s tile on the glass', settle: 8000, setup: beetle },
  galaxy: { what: 'the galaxy map', setup: async (p) => { await flyAt(p, 'chase'); await p.waitForTimeout(500); await p.evaluate(() => window.__pilot.press('3')); } },
  sysmap: { what: 'the system map', setup: async (p) => { await flyAt(p, 'chase'); await p.waitForTimeout(500); await p.evaluate(() => window.__pilot.press('2')); } },
  station: { what: 'the station\'s hangar hall from inside (flight renderer)', settle: 8000, setup: hall },
  concourse: {
    what: 'on foot on the station\'s concourse',
    setup: async (p) => {
      const why = await p.evaluate(async () => {
        const C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sh = s.ship;
        if (s.fcam) pl.leaveFreeCam();
        if (!s.scene.station) return 'no station in the system';
        if (sh.mode !== 'docked') C.placeOnPad(s.scene, sh, 1, { down: true }); // (the game's start can be out in flight: the ship put on pad 1, as a game loaded docked)
        pl.dev.flying = null; pl.goConcourse();
        return pl.walkUI.place.startsWith('concourse') ? null : `walk place ${pl.walkUI.place}`;
      });
      if (why) throw new Error(why);
    },
  },
  onfoot: { what: 'on foot inside the survey ship', setup: (p) => p.evaluate(() => { const pl = window.__pilot; if (pl.session.fcam) pl.leaveFreeCam(); if (pl.flying !== 'ship') pl.takeHelm(); pl.dev.flying = null; const w = pl.walkUI.here.walker; w.x -= 0.9; w.yaw = 0; w.pitch = -0.1; }) },
};
// (on foot aboard first, where the game starts; then the concourse, which docks the ship; the others move it)
const ORDER = ['onfoot', 'concourse', 'flight', 'bridge', 'galaxy', 'sysmap', 'beetle', 'station'];

const results = [];
const grab = (p) => p.evaluate(() => { const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]; return c.toDataURL('image/png'); });
let page = null;
try {
  page = await open();
  for (const id of ORDER) {
    if (ONLY.length && !ONLY.includes(id)) continue;
    const V = VIEWS[id], t0 = Date.now();
    try {
      await page.evaluate(() => { const pl = window.__pilot; if (pl.panel) pl.press('Escape'); });
      const info = await V.setup(page);
      await page.waitForTimeout(V.settle ?? SETTLE);
      await page.evaluate(() => window.__audit.start());
      // (the frames counted: at least FRAMES of them, or two minutes on a slow card)
      await page.waitForFunction((n) => window.__audit.frames.length >= n, FRAMES, { timeout: 120000, polling: 500 }).catch(() => {});
      const frames = await page.evaluate(() => window.__audit.stop());
      const verdict = auditVerdict(frames), extra = await page.evaluate(() => { const pl = window.__pilot; return { flying: pl.flying, view: pl.session && pl.flying && pl.session.views[pl.flying], panel: pl.panel && pl.panel.kind, place: pl.walkUI && pl.walkUI.place, frameOn: pl.dev.frameOn() }; });
      results.push({ id, what: V.what, verdict, state: { ...extra, ...(info || {}) }, wallS: Math.round((Date.now() - t0) / 1000) });
      console.log(`${id}: ${verdict.ok ? 'PASS' : 'FAIL'} ${verdict.frames} frames, readPixels ${verdict.perFrame.readPixels.max}/${verdict.perFrame.readPixels.mean}, readbacks ${verdict.perFrame.readbacks.max}/${verdict.perFrame.readbacks.mean} ${JSON.stringify(extra)}${verdict.why.length ? ' ' + JSON.stringify(verdict.why) : ''}`);
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); const url = await grab(page); fs.writeFileSync(path.join(SHOTS, `${id}.png`), Buffer.from(url.split(',')[1], 'base64')); }
    } catch (e) {
      results.push({ id, what: V.what, verdict: null, error: e.message.split('\n')[0] });
      console.log(`${id}: NOT SET UP (${e.message.split('\n')[0]})`);
    }
  }
} finally { await browser.close(); srv.close(); }
console.log('\n' + auditTable(results));
const line = auditSummary(results);
console.log('\n' + line + (REAL ? '' : ' [SwiftShader]'));
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ card: REAL ? 'real GPU' : 'SwiftShader (?gpureal=1)', when: new Date().toISOString(), summary: line, views: results }, null, 1) + '\n');
process.exit(line.includes('PASS') ? 0 : 1);
