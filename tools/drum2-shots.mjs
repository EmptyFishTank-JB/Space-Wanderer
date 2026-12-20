// The drum station (drum2: the chamfered cube, the lifts and bays, the lane lights), photographed in the real game: index.html in headless Chromium (Playwright from $PLAYWRIGHT or
// /opt/node-tools/node_modules/playwright; a software card stands in), the free camera put in the hangar and the board's time set where the
// picture wants it (the game held still, the traffic worked out for that moment). Writes docs/models/drum2/ingame/<name>.png:
//   approach-10km  the drum from 10 km on its axis, the corridor's lights counting in      approach-3km   from 3 km
//   slot           entering the slot, the green and red lights either side                 hangar         inside, the pads clear and wide, the guidance lanes
//   lowering-N     your ship on its pad going down into its bay, four moments              bay            docked: the bay round you (cockpit and chase)
//   lod            the same drum at a run of distances, the LOD crossfade
//   node tools/drum2-shots.mjs [--only approach-10km,...] [--out DIR] [--system ID]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'models', 'drum2', 'ingame'))), only = opt('--only', null), SYSTEM = opt('--system', 'mw1:0.-1.-1.4');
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

const LOADED = async (p) => p.evaluate(async () => { const M = await import('/src/models/index.js'); await Promise.all(['drum', 'drum-hangar', 'drum-bay-s', 'drum-bay-m', 'drum-bay-l'].map(M.loadHdModel)); return true; });
try {
  const { p, ctx } = await open();
  await p.evaluate(SETUP);
  await LOADED(p);
  const at = async (name, from, to, up = [0, 0, 1], fov = 1.0, extra = {}) => {
    await p.evaluate(async ({ from, to, up, fov, extra }) => { const L = await window.padsLab({ load: 0.5, t: extra.t ?? 120, keepShip: !!extra.keepShip }); window.padsCam(L, from, to, up, fov); }, { from, to, up, fov, extra });
    await p.waitForTimeout(1800); await shot(p, name);
  };
  if (want('approach-10km')) await at('approach-10km', [10900, 400, 300], [900, 0, 0], [0, 0, 1], 1.0);
  if (want('approach-3km')) await at('approach-3km', [3900, 160, 90], [900, 0, 0], [0, 0, 1], 1.0);
  if (want('approach-1km')) await at('approach-1km', [1900, 330, 230], [900, 0, 0], [0, 0, 1], 1.0);
  if (want('slot')) await at('slot', [1080, 20, 8], [900, 0, 0], [0, 0, 1], 1.2);
  if (want('hangar')) await at('hangar', [700, 0, -40], [-300, 0, -300], [0, 0, 1], 1.2, { keepShip: true });
  if (want('hangar-ceiling')) await at('hangar-ceiling', [600, 0, 40], [-200, 0, 330], [1, 0, 0], 1.2, { keepShip: true });
  if (want('hull-side')) await at('hull-side', [300, 2600, 500], [0, 0, 0], [0, 0, 1], 0.9);
  if (want('hull-back')) await at('hull-back', [-3200, 1500, 900], [-600, 0, 0], [0, 0, 1], 0.9);
  await ctx.close();
} finally {
  await browser.close(); srv.close();
}
