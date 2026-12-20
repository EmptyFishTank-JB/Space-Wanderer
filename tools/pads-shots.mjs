// The drum station's pads, photographed in the real game: index.html in headless Chromium (Playwright from $PLAYWRIGHT or
// /opt/node-tools/node_modules/playwright; a software card stands in), the free camera put in the hangar and the board's time set where the
// picture wants it (the game held still, the traffic worked out for that moment). Writes docs/stations/pads/<name>.png:
//   hangar-faces  visitors sitting on pads on every face, the ceiling's among them
//   landing       a visitor coming down to its pad, another lifting off, at one moment
//   ceiling-clearance  you, cleared to a ceiling pad, the pad held still in the radar's place
//   ceiling-dock  the docking computer setting you down on the ceiling pad
//   queue         a station with every pad taken (?padsfull=1): the clearance is a place in the line
//   node tools/pads-shots.mjs [--only hangar-faces,landing,...] [--out DIR] [--system ID]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'stations', 'pads'))), only = opt('--only', null), SYSTEM = opt('--system', 'mw1:0.-1.-1.4');
const want = (n) => (only ? only.split(',').includes(n) : true);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
fs.mkdirSync(OUT, { recursive: true });
async function open(query = '') {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 240)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${SYSTEM}&effects=1&renderer=gpu&gpuframe=1${query}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene && window.__pilot.session.scene.station, null, { timeout: 120000 });
  await p.waitForTimeout(2500);
  return { p, ctx };
}
const shot = async (p, name) => { const file = path.join(OUT, `${name}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file)); };
/** In the page: the board's moment (session time t), the station busy (load), the traffic worked out, as the game would at that moment. */
const SETUP = `
  window.padsLab = async (o) => {
    const W = await import('/src/flight/world3d.js'), TR = await import('/src/flight/traffic.js'), PB = await import('/src/flight/padboard.js'), C = await import('/src/flight/craft.js');
    const pl = window.__pilot, s = pl.session, sc = s.scene, st = sc.station;
    if (pl.flying !== 'ship') pl.takeHelm();
    // (the ship flying inside the hangar, as the game has it: the hangar's inside is drawn for a ship in it)
    if (!o.keepShip && s.ship.fr.kind !== 'station') { const sh = s.ship, q = C.ortho([-1, 0, 0], [0, 0, 1]); sh.mode = 'normal'; sh.fr = { kind: 'station' }; sh.dock = null; sh.p = [0, 0, -0.25]; sh.f = q.f; sh.r = q.r; sh.u = q.u; sh.v = [0, 0, 0]; sh.gear = false; }
    if (o.load != null) st.load = o.load;
    if (o.t != null) { s.t = o.t; sc.t = o.t; sc.mt = s.mt0 + o.t; W.advance(sc, sc.mt); }
    s.traffic = TR.trafficAt(sc, sc.t, C.padHeld(s.ship));
    return { W, TR, PB, C, pl, s, sc, st };
  };
  /** The free camera at a station-local point (m) looking at another, up as given (station-local). */
  window.padsCam = (L, from, to, up, fov) => {
    const { W, pl, s, sc, st } = L, fr = W.stationFrame(st, sc.t), V = W.v3;
    const w = (q) => W.fromStation(fr, q), d = (q) => V.add(V.add(V.mul(fr.f, q[0]), V.mul(fr.r, q[1])), V.mul(fr.u, q[2]));
    if (!s.fcam) pl.enterFreeCam();
    const f = V.norm(V.sub(w(to), w(from))), u0 = d(up), r = V.norm(V.cross(f, u0)), u = V.cross(r, f);
    Object.assign(s.fcam, { p: w(from), f, r, u, hud: false, note: null, fov: fov || s.fcam.fov });
  };
`;
try {
  // the hangar's visitors, on every face; a moment picked where most faces have a ship on them and the ceiling's does
  if (want('hangar-faces') || want('landing')) {
    const { p, ctx } = await open();
    await p.evaluate(SETUP);
    const pick = await p.evaluate(async () => {
      const L = await window.padsLab({ load: 0.92 }), { W, PB, TR, sc, st } = L, key = PB.padKey(sc), load = PB.padLoadOf(st), T0 = sc.mt - sc.t;
      let best = null, land = null;
      for (let t = 0; t < 14 * 800; t += 5) {
        const T = T0 + t, docked = PB.occupied(key, load, T), faces = new Set(docked.map((o) => W.PADS[o.pad - 1].face));
        const score = faces.size * 10 + docked.length + (faces.has(2) ? 20 : 0);
        if (!best || score > best.score) best = { t, score, faces: faces.size, n: docked.length };
        const vs = PB.visitsAt(key, load, T), ap = vs.find((v) => T > v.t.app + 0.7 * 150 && T < v.t.pad - 4), out = vs.find((v) => T > v.t.out + 0.05 * 80 && T < v.t.out + 0.3 * 80);
        if (ap && out && docked.length > 6 && (!land || docked.length > land.n)) land = { t, ap: ap.pad, out: out.pad, n: docked.length };
      }
      return { best, land };
    });
    console.log(JSON.stringify(pick));
    if (want('hangar-faces')) {
      await p.evaluate(async (t) => { const L = await window.padsLab({ load: 0.92, t }); window.padsCam(L, [380, 0, 40], [-200, 0, 20], [0, 0, 1], 1.5); }, pick.best.t);
      await p.waitForTimeout(1500); await shot(p, 'hangar-faces');
      // and looking up at the ceiling's pads, and along a wall's
      await p.evaluate(async (t) => { const L = await window.padsLab({ load: 0.92, t }); window.padsCam(L, [300, 0, -60], [-250, 0, 330], [1, 0, 0], 1.5); }, pick.best.t);
      await p.waitForTimeout(1500); await shot(p, 'hangar-ceiling');
    }
    if (want('landing')) {
      // one ship coming down to a pad on a wall or the ceiling, and one lifting off from another: each from a little way off, the pad's up as up
      const when = await p.evaluate(async () => {
        const { W, PB } = await window.padsLab({ load: 0.92 }), sc = window.__pilot.session.scene, key = PB.padKey(sc), load = PB.padLoadOf(sc.station), T0 = sc.mt - sc.t;
        let land = null, out = null;
        for (let t = 0; t < 20 * 800 && !(land && out); t += 1) {
          const T = T0 + t;
          for (const v of PB.visitsAt(key, load, T)) {
            const f = W.PADS[v.pad - 1].face;
            if (!land && f !== 6 && f !== 5 && f !== 7 && T > v.t.app + 0.88 * 150 && T < v.t.app + 0.96 * 150) land = { t, pad: v.pad };
            if (!out && f !== 6 && f !== 5 && f !== 7 && T > v.t.out + 0.05 * 80 && T < v.t.out + 0.1 * 80) out = { t, pad: v.pad };
          }
        }
        return { land, out };
      });
      console.log(JSON.stringify(when));
      for (const [name, w, phase] of [['landing', when.land, 'approach'], ['departing', when.out, 'out']]) {
        if (!w) continue;
        const r = await p.evaluate(async ({ t, pad, phase }) => {
          const L = await window.padsLab({ load: 0.92, t }), n = L.s.traffic.find((x) => x.pad === pad && x.phase === phase), P = L.W.PADS[pad - 1];
          if (!n) return { found: false };
          const loc = L.W.toStation(L.W.stationFrame(L.st, L.sc.t), n.p), from = [loc[0] + 85, loc[1] + P.up[1] * 20, loc[2] + P.up[2] * 20 - 0];
          window.padsCam(L, [loc[0] + 70, loc[1] * 0.97 + P.up[1] * 35, loc[2] * 0.97 + P.up[2] * 35], loc, P.up, 0.9);
          return { found: true, face: P.face, size: P.size, cls: n.cls.id, loc, from };
        }, { ...w, phase });
        console.log(name, JSON.stringify(r));
        await p.waitForTimeout(1500); await shot(p, name);
      }
    }
    await ctx.close();
  }
  // you: cleared to a ceiling pad, the pad held still in the radar's place; then the docking computer setting you down on it
  if (want('ceiling-clearance') || want('ceiling-dock')) {
    const { p, ctx } = await open();
    await p.evaluate(SETUP);
    const info = await p.evaluate(async () => {
      const L = await window.padsLab({ load: 0.7 }), { W, C, s, pl } = L, sh = s.ship;
      const pad = W.PADS.find((q) => q.face === 2 && q.size === 'L');
      // out on the axis, nose to the pad's far end: flying, in the station's frame, cleared for the ceiling pad (the message as the station gives it)
      sh.gear = false; sh.mode = 'normal'; sh.fr = { kind: 'station' }; sh.dock = null; sh.apOff = true;
      const msg = C.requestDocking(L.sc, sh, W.PADS.filter((q) => q.n !== pad.n).map((q) => q.n));
      const q = [pad.c[0] + 140, 0, pad.c[2] - 120], o = C.ortho([-1, 0, 0], pad.up);
      sh.p = q.map((x) => x / 1000); sh.f = o.f; sh.r = o.r; sh.u = o.u; sh.v = [0, 0, 0]; sh.throttle = 0; s.look = null;
      if (s.fcam) pl.leaveFreeCam('bridge');
      return { pad: pad.n, msg, dock: sh.dock };
    });
    console.log(JSON.stringify(info));
    await p.waitForTimeout(2500);
    if (want('ceiling-clearance')) await shot(p, 'ceiling-clearance');
    if (want('ceiling-dock')) {
      // the docking computer: held still by the free camera while it's stepped here, so the swiftshader's frame rate doesn't matter; a chase from behind and below
      const frames = [];
      await p.evaluate(async () => {
        const L = await window.padsLab({}), { W, C, s, pl } = L, AP = await import('/src/flight/autopilot.js'), sh = s.ship, sc = L.sc;
        sh.apOff = false; sh.mode = 'normal'; sh.fr = { kind: 'station' }; const pad = W.PADS[sh.dock - 1];
        sh.p = [330 / 1000, 0, 0]; const o = C.ortho([-1, 0, 0], [0, 0, 1]); sh.f = o.f; sh.r = o.r; sh.u = o.u; sh.v = [0, 0, 0]; sh.gear = true;
        window.padsRun = (secs, every) => {
          const out = []; let i = 0;
          for (let t = 0; t < secs && sh.mode !== 'docked'; t += 0.05, i++) {
            sc.t += 0.05; s.t += 0.05; sc.mt = s.mt0 + s.t;
            const ap = AP.dockingStep(sc, sh, 0.05); C.flyStep(sc, sh, ap ? ap.input : { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 }, 0.05);
          }
          return { mode: sh.mode, t: s.t, pad: pad.n };
        };
        window.padsFollow = () => {
          const q = sh.p.map((x) => x * 1000), pr = [pad.c[0] + 90, 0, 0];
          window.padsCam(L, [q[0] + 80, q[1] * 0.6 + 40, q[2] * 0.6 - 70], q, [0, 0, 1], 1.0);
        };
      });
      const stages = [[18, 'ceiling-dock-1'], [20, 'ceiling-dock-2'], [30, 'ceiling-dock-3'], [60, 'ceiling-dock-4']];
      for (const [secs, name] of stages) {
        const r = await p.evaluate(({ secs }) => { const r = window.padsRun(secs); window.padsFollow(); return r; }, { secs });
        console.log(name, JSON.stringify(r)); await p.waitForTimeout(1200); await shot(p, name);
        if (r.mode === 'docked') break;
      }
      void frames;
    }
    await ctx.close();
  }
  // a station with every pad taken: the clearance is a place in the line, and the HUD shows it
  if (want('queue')) {
    const { p, ctx } = await open('&padsfull=1');
    await p.evaluate(SETUP);
    const r = await p.evaluate(async () => {
      const L = await window.padsLab({}), { W, C, s, sc } = L, sh = s.ship;
      sh.mode = 'normal'; sh.fr = { kind: 'station' }; sh.dock = null; sh.gear = false;
      const o = C.ortho([-1, 0, 0], [0, 0, 1]); sh.p = [0.38, 0, 0]; sh.f = o.f; sh.r = o.r; sh.u = o.u; sh.v = [0, 0, 0]; sh.throttle = 0; sh.apOff = true;
      return { msg: C.requestDocking(sc, sh), line: C.queueLine(sh), q: sh.queue };
    });
    console.log(JSON.stringify(r));
    await p.waitForTimeout(2500);
    await shot(p, 'queue');
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }
