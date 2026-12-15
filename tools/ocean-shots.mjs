// The ocean station, photographed in the real game: index.html in headless Chromium (Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright), on the developer
// address (?system=<id>&ocean=pad|air|sea: main.js), the free camera put where the picture wants it (in the station's own frame: m north, m west, m over its deck), the frames
// taken at 3x (960x540 of the game's 320x180). Writes docs/ocean-station/<name>.png.
//
//   node tools/ocean-shots.mjs                      every picture
//   node tools/ocean-shots.mjs --only air,pad --out DIR --system mw1:-1.-1.-1.0
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const PAD2 = [-161.2, 161.2]; // (pad 2: 228 m out at 135 degrees)
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'ocean-station'))), only = opt('--only', null), SYSTEM = opt('--system', 'mw1:-1.-1.-1.0');
const want = (n) => !only || only.split(',').includes(n);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
fs.mkdirSync(OUT, { recursive: true });
const shot = async (p, name) => { const file = path.join(OUT, `${name}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file)); };

async function open(query) {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&${query}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene && window.__pilot.session.scene.bases.some((b) => b.ocean), null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  return p;
}
/** The free camera at `at` looking at `to`, both in the station's frame (m: north, west, up from the deck); `fov` untouched. */
const cam = (p, at, to) => p.evaluate(async ([at, to]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, sc = pl.session.scene, b = sc.bases.find((x) => x.ocean), body = sc.byId[b.bodyId];
  if (!pl.session.fcam) pl.enterFreeCam();
  const fc = pl.session.fcam, P0 = W.v3.add(body.c, W.v3.mul(W.fromBody(body, b.nb), body.R + b.h)), f = W.fromBody(body, b.f), r = W.fromBody(body, b.r), u = W.fromBody(body, b.u);
  const pt = (q) => W.v3.add(P0, W.v3.mul(W.v3.add(W.v3.add(W.v3.mul(f, q[0]), W.v3.mul(r, q[1])), W.v3.mul(u, q[2])), 0.001));
  const P = pt(at), T = pt(to), d = W.v3.norm(W.v3.sub(T, P)), rr = W.v3.norm(W.v3.cross(d, u)), uu = W.v3.cross(rr, d);
  // (this game's frames: r = f x u)
  Object.assign(fc, { p: P, f: d, r: W.v3.cross(d, uu), u: uu }); fc.hud = false; fc.note = null; fc.note = null;
  return { dist: W.v3.len(W.v3.sub(T, P)) * 1000 };
}, [at, to]);
const settle = (p, ms = 900) => p.waitForTimeout(ms);
/** Down the docked menu's gangway down onto the concourse, then the walker put at (x, y) in a room, facing yaw (rad, from +x toward +y), pitch (rad up). */
const inside = async (p, room, x, y, yaw, pitch = -0.08) => {
  if (!(await p.evaluate(() => (window.__pilot.walkUI.place || '').startsWith('moonpool')))) {
    await p.evaluate(() => { const k = window.__pilot; for (let i = 0; i < 3; i++) k.dockKey('down'); k.dockKey('choose'); }); // (PORT SERVICES, RACING, LAUNCH, then DISEMBARK)
    await p.waitForFunction(() => (window.__pilot.walkUI.place || '').startsWith('moonpool'), null, { timeout: 15000 });
    await p.waitForTimeout(1200);
  }
  await p.evaluate(([room, x, y, yaw, pitch]) => { const w = window.__pilot.walkUI.here.walker; w.place(room, x, y); w.yaw = yaw; w.pitch = pitch; }, [room, x, y, yaw, pitch]);
  await p.waitForTimeout(6200); // (the arrival's caption fades)
};

try {
  const q = `system=${SYSTEM}`;
  if (want('air') || want('air2') || want('dusk')) {
    const p = await open(`${q}&ocean=air&bearing=200&dist=520&alt=140`);
    if (want('air')) { await cam(p, [-330, 230, 170], [20, -10, -6]); await settle(p); await shot(p, 'exterior-air'); }
    if (want('air2')) { await cam(p, [330, -420, 120], [-120, 160, -4]); await settle(p); await shot(p, 'exterior-rig'); }
    await p.close();
  }
  if (want('pad')) {
    const p = await open(`${q}&ocean=pad&pad=2`);
    await cam(p, [-60, 232, 34], [PAD2[0], PAD2[1], 6]); await settle(p); await shot(p, 'landing-pad');
    await p.close();
  }
  if (want('approach')) {
    const p = await open(`${q}&ocean=approach&pad=2&alt=16`);
    await cam(p, [-60, 78, 30], [PAD2[0], PAD2[1], 8]); await settle(p, 1200); await shot(p, 'landing-approach');
    await p.close();
  }
  if (want('interior')) {
    const p = await open(`${q}&ocean=pad&pad=3`);
    await inside(p, 'mp_gate', 0, -22, Math.PI / 2, 0.0); await shot(p, 'interior-pad-lobby');
    await inside(p, 'mp_quay_s', -12, 0, 0, -0.42); await shot(p, 'interior-moon-pool');
    await inside(p, 'mp_quay_s', -12.2, -9, 0.55, -0.3); await shot(p, 'interior-moon-pool-quay');
    await inside(p, 'mp_quay_e', 8.4, -10.2, Math.PI / 2 + 0.43, 0.04); await shot(p, 'interior-moon-pool-launch'); // (across the pool to its launch edge: the davit, the open water)
    await inside(p, 'mp_bar', 15.4, 5.5, 0.1, -0.06); await shot(p, 'interior-bar');
    await inside(p, 'mp_market', 15.4, -5.5, 0.35, -0.06); await shot(p, 'interior-market');
    await inside(p, 'mp_work', -15.2, -5.5, 3.3, -0.1); await shot(p, 'interior-workshop');
    await inside(p, 'mp_med', -15.2, 5.0, 3.0, -0.1); await shot(p, 'interior-medbay');
    await inside(p, 'mp_cargo', 0, 13.4, Math.PI / 2, -0.1); await shot(p, 'interior-cargo');
    await p.close();
  }
  if (want('sea')) {
    const p = await open(`${q}&ocean=air&bearing=200&dist=520&alt=140`);
    await cam(p, [-6, -6, -13], [26, 26, -11]); await settle(p); await shot(p, 'sea-level-dock');
    await cam(p, [-170, 120, -13], [0, 0, -8]); await settle(p); await shot(p, 'sea-level-skirt');
    await p.close();
  }
} finally { await browser.close(); srv.close(); }

