// The FIELD OF VIEW setting (src/render/fov.js), photographed in the real game: index.html in headless Chromium (Playwright from $PLAYWRIGHT or
// /opt/node-tools/node_modules/playwright), the setting put in the page's storage before it starts, the ship flown out of its station (the dock
// computer's launch) with the station targeted, so the HUD's markers sit on something. For each field of view: the helm docked (the survey
// bridge's walk view), the ship's own view in orbit with the station targeted, and the chase camera near the station. The Beetle's cab is
// tools/beetle-shots.mjs --fov. Writes docs/settings/fov/<kind>-<deg>.png (960x540: the picture's 320x180 at 3x, the game's own HUD on it).
//   node tools/fov-shots.mjs [--fovs 60,71.6,90,110] [--out DIR] [--render 1|1.5|2] [--cpu] [--only docked|near,chase,orbit]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'settings', 'fov'))), FOVS = opt('--fovs', '60,71.6,90,110').split(',').map(Number), RS = opt('--render', ''), CPU = args.includes('--cpu');
const ONLY = opt('--only', '').split(',').filter(Boolean);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
fs.mkdirSync(OUT, { recursive: true });
const name = (kind, deg) => `${kind}-${String(deg).replace('.', '_')}`;
try {
  // one start, the setting changed live (src/render/fov.js setFovDeg, the module the page runs on): each picture is the next frame of the same moment at a new lens
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(([rs, cpu]) => { try {
    localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic');
    localStorage.setItem('space-wanderer.graphics', JSON.stringify(cpu ? {} : rs ? { renderer: 'gpu', renderScale: Number(rs) } : { renderer: 'gpu' })); if (rs) localStorage.setItem('space-wanderer.renderScale', rs);
  } catch { /* fine */ } }, [RS, CPU]);
  const p = await ctx.newPage();
  p.setDefaultTimeout(600000);
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('console error:', m.text().slice(0, 200)); });
  const DOCKED = ONLY.includes('docked'); // (the helm docked in the hangar: the page's own start; otherwise the ship put in the air by the ocean station, the developer's way: ?ocean=air, pilot.js devOcean)
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&hudshot=1${CPU ? '' : '&gpureal=1'}${DOCKED ? '' : '&system=mw1:-1.-1.-1.0&ocean=air&dist=520&alt=140&bearing=200'}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.waitForTimeout(DOCKED ? 3000 : 12000);
  const setFov = (deg) => p.evaluate(async (d) => { const F = await import('/src/render/fov.js'); F.setFovDeg(d); return { deg: +F.fovDeg().toFixed(2), text: F.fovText() }; }, deg);
  const shot = async (kind, deg, wait = 1500) => { await p.waitForTimeout(wait); const file = path.join(OUT, `${name(kind, deg)}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file)); };
  const want = (k) => !ONLY.length || ONLY.includes(k);
  /** The target's place by the picture's own projection (SpaceRenderer.projectPicture, the one the renderer and the picks use), marked by a ring laid over the page: it must be on the thing it marks. Prints the HUD's own projection beside it. */
  const ring = async (kind, deg) => {
    const r = await p.evaluate(async () => {
      const { SpaceRenderer } = await import('/src/flight/render.js'), { screenOf } = await import('/src/flight/hud.js'), pl = window.__pilot, o = pl.wp.opts(), t = o.target;
      if (!t || !pl.session.cam) return null;
      const q = SpaceRenderer.projectPicture(pl.session.cam, t.p), h = screenOf(pl.session.cam, t.p), cv = document.querySelector('canvas'), b = cv.getBoundingClientRect();
      document.querySelectorAll('.fovring').forEach((e) => e.remove());
      if (q) { const d = document.createElement('div'); d.className = 'fovring'; const x = b.left + (q.x / 320) * b.width, y = b.top + (q.y / 180) * b.height; d.style.cssText = `position:fixed;left:${x - 14}px;top:${y - 14}px;width:28px;height:28px;border:2px solid #f0f;border-radius:50%;pointer-events:none;z-index:99`; document.body.appendChild(d); }
      return { target: t.name, picture: q && [+q.x.toFixed(1), +q.y.toFixed(1)], hud: h.on ? [+h.x.toFixed(1), +h.y.toFixed(1)] : 'off screen' };
    });
    console.log(kind, deg, JSON.stringify(r));
    await shot(kind, deg, 800);
    await p.evaluate(() => document.querySelectorAll('.fovring').forEach((e) => e.remove()));
  };
  const each = async (fn) => { for (const deg of FOVS) { console.log(deg, JSON.stringify(await setFov(deg))); await fn(deg); } };
  if (DOCKED) {
    await p.evaluate(() => window.__pilot.takeHelm());
    await p.waitForTimeout(1500);
    await each((deg) => shot('helm-docked', deg));
  } else {
    // the ship turned 22 degrees to the left of the station and 6 degrees down, so the target sits off the middle, where the lens's scale shows (a marker in the middle would be right at any lens)
    const aim = () => p.evaluate(async () => {
      const W = await import('/src/flight/world3d.js'), sh = window.__pilot.session.ship, a = (22 * Math.PI) / 180, b = (-6 * Math.PI) / 180;
      const f1 = W.v3.add(W.v3.mul(sh.f, Math.cos(a)), W.v3.mul(sh.r, -Math.sin(a))), r1 = W.v3.add(W.v3.mul(sh.r, Math.cos(a)), W.v3.mul(sh.f, Math.sin(a)));
      const f2 = W.v3.add(W.v3.mul(f1, Math.cos(b)), W.v3.mul(sh.u, Math.sin(b))), u2 = W.v3.add(W.v3.mul(sh.u, Math.cos(b)), W.v3.mul(f1, -Math.sin(b)));
      sh.f = f2; sh.r = r1; sh.u = u2;
    });
    await p.evaluate(() => { window.__pilot.session.views.ship = 'bridge'; });
    await aim();
    // the ship's own view (the helm, the system through its canopy), 520 m off the station, which is targeted: its brackets on it
    if (want('near')) await each(async (deg) => { await shot('helm-near-station', deg, 2500); await ring('ring-helm-near-station', deg); });
    await p.evaluate(() => { window.__pilot.session.views.ship = 'chase'; });
    if (want('chase')) await each(async (deg) => { await shot('chase-station', deg, 2500); await ring('ring-chase-station', deg); });
    // out in orbit: 1500 km up over the station, looking down at it
    await p.evaluate(async () => {
      const W = await import('/src/flight/world3d.js'), pl = window.__pilot, sc = pl.session.scene, base = sc.bases.find((b) => b.ocean), body = sc.byId[base.bodyId], sh = pl.session.ship;
      const P0 = W.v3.mul(base.nb, body.R + base.h), p = W.v3.mul(W.v3.add(W.v3.mul(W.v3.norm(P0), 1), W.v3.mul(base.r, 0.35)), body.R + 1500), up = W.v3.norm(p);
      const f = W.v3.norm(W.v3.sub(P0, p)), r = W.v3.norm(W.v3.cross(f, up)), u = W.v3.cross(r, f);
      sh.fr = { kind: 'spin', id: body.id }; sh.p = p; sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.throttle = 0; sh.f = f; sh.r = r; sh.u = u;
      pl.session.views.ship = 'bridge'; pl.session.target = base.id;
    });
    await aim();
    if (want('orbit')) await each(async (deg) => { await shot('helm-orbit', deg, 3500); await ring('ring-helm-orbit', deg); });
  }
  await ctx.close();
} finally { await browser.close(); srv.close(); }
