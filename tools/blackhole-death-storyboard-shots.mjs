// Real frames near a black hole for the point-of-no-return concept storyboard (tools/blackhole-death-storyboard.mjs; docs/concepts/blackhole-death/).
// The game itself in headless Chromium (SwiftShader, ?gpureal=1, RENDER SCALE 2), the ship put at set distances from a feeding black hole.
// Nothing in the game is changed. Each distance gives three 1280x720 frames: <name>-cockpit.png (cockpit view, HUD on) and <name>-outside.png
// (the free camera at the same pose, HUD off: the sky alone, so the post-process can bend the outside without bending the cockpit), and
// <name>-away.png (the cockpit turned from the hole, over dark sky: what is bright there is cockpit and HUD, the post-process's mask).
//   node tools/blackhole-death-storyboard-shots.mjs --out DIR [--only name,name]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', 'blackhole-frames')), ONLY = opt('--only', '').split(',').filter(Boolean);
const SYSTEM = 'mw1:-1.-1.-1.32'; // a black hole with a companion star, so it is fed (dev/blackhole.html's default)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
/** L: the lens's scale on the 320 wide picture (render.js lensFor), which sets the distance. el: degrees over the disk. at: where the hole sits (320x180). view: cockpit | chase. */
const SHOTS = {
  far: { L: 13, el: 16, at: [186, 78], mode: 'gravity' },
  near: { L: 28, el: 16, at: [176, 80], mode: 'gravity' },
  drop: { L: 44, el: 15, at: [168, 82], mode: 'normal' },
  close: { L: 75, el: 13, at: [160, 82], mode: 'normal' },
  brink: { L: 120, el: 11, at: [160, 84], mode: 'normal' },
  chase: { L: 44, el: 20, at: [160, 74], mode: 'normal', view: 'chase' },
};

const chromium = await loadChromium();
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(false));
fs.mkdirSync(OUT, { recursive: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
await ctx.addInitScript(() => { try { localStorage.setItem('terrarium.controls', JSON.stringify({ v: 2, hints: false })); localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu', renderScale: 2 })); localStorage.setItem('space-wanderer.renderScale', '2'); } catch { /* fine */ } });
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));

/** The ship put where shot q wants it, seen through `view` ('cockpit' | 'chase' | 'free': the free camera 1 km ahead of the seat, the ship behind it; 'away': the cockpit turned from the hole). */
const place = (q, view) => p.evaluate(async ([q, view]) => {
  const W = await import('/src/flight/world3d.js'), A = await import('/src/flight/accretion.js'), Cel = await import('/src/render/celestial.js');
  const pl = window.__pilot, s = pl.session, sc = s.scene, star = sc.star, sh = s.ship, v3 = W.v3;
  const G = A.holeGas(star, sc), n = G.n, a = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], p1 = v3.norm(v3.cross(n, a)), e = (q.el * Math.PI) / 180;
  const c = v3.add(v3.mul(p1, Math.cos(e)), v3.mul(n, Math.sin(e))), f = v3.mul(c, -1), r = v3.norm(v3.cross(f, n)), u = v3.cross(r, f);
  const F = Cel.FOCAL, dist = (2.95 * (star.b.mass || 10) * 3000) / Math.tan(q.L / F);
  const ax = (q.at[0] - 160) / F, ay = -(q.at[1] - 90) / F, ff = v3.norm(v3.add(v3.add(f, v3.mul(r, -ax)), v3.mul(u, -ay))), rr = v3.norm(v3.cross(ff, u)), uu = v3.cross(rr, ff);
  if (s.fcam) pl.leaveFreeCam();
  s.inside = false; s.look = null; sh.dock = null; sh.atSpire = null; sh.dockSpire = null; sh.gear = false; s.target = null; s.comms.length = 0;
  sh.fr = { kind: 'star' }; sh.p = v3.add(star.c, v3.mul(c, dist)); sh.v = [0, 0, 0]; sh.rot = [0, 0, 0];
  sh.f = ff; sh.r = rr; sh.u = uu; sh.mode = q.mode; sh.throttle = 0; sh.sc = q.mode === 'gravity' ? 1 : 0; sh.shake = 0; sh.flash = 0;
  s.views.ship = view === 'free' || view === 'away' ? 'cockpit' : view;
  if (view === 'away') { sh.f = v3.mul(ff, -1); sh.r = v3.mul(rr, -1); }
  if (view === 'free') { pl.enterFreeCam(); const o = { f: v3.norm(v3.add(ff, v3.mul(uu, -0.08))) }; o.r = v3.norm(v3.cross(o.f, uu)); o.u = v3.cross(o.r, o.f); Object.assign(s.fcam, { p: v3.add(sh.p, v3.mul(o.f, 1)), f: o.f, r: o.r, u: o.u, hud: false, note: null }); }
  return { dist: Math.round(dist), name: sc.sys.name, mode: sh.mode, mass: star.b.mass, frameOn: pl.dev.frameOn() };
}, [q, view]);

try {
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${SYSTEM}&gpureal=1`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 120000 });
  await p.waitForTimeout(2500);
  await p.evaluate((sys) => window.__pilot.devOcean({ system: sys, mode: 'ground' }), SYSTEM);
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 120000 }).catch(() => console.log('the card frame did not come on'));
  await p.waitForTimeout(14000); // (the arrival's banners and toasts go)
  const info = {};
  for (const [name, q] of Object.entries(SHOTS)) {
    if (ONLY.length && !ONLY.includes(name)) continue;
    for (const [view, suffix] of q.view === 'chase' ? [['chase', 'chase']] : [['cockpit', 'cockpit'], ['free', 'outside'], ['away', 'away']]) {
      info[name] = await place(q, view);
      await p.waitForTimeout(view === 'free' ? 6000 : 5000);
      await place(q, view); // (put back: the ship in gravity cruise has moved on)
      await p.waitForTimeout(700);
      await p.screenshot({ path: path.join(OUT, `${name}-${suffix}.png`) });
      console.log(name, suffix, JSON.stringify(info[name]));
    }
  }
  fs.writeFileSync(path.join(OUT, 'info.json'), JSON.stringify(info));
} finally { await browser.close(); srv.close(); }
