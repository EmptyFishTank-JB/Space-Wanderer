// The one HUD pixel grid, photographed in the real game (index.html in headless Chromium, Playwright from $PLAYWRIGHT or /opt/node-tools): the flight HUD
// docked, in gravitational cruise, in orbit, on the approach with the landing feedback and in combat with a target, at render scale 1x (UI SIZE 100%), 1x FINE, 1.5x and 2x, on a
// 1920 x 1080 screen (six screen pixels to a picture pixel). Writes docs/hud/pixel-grid/<scene>-<scale>.png.
//
//   node tools/hud-pixel-grid-shots.mjs [--out DIR] [--only 1x,2x] [--scenes docked,cruise,orbit,approach,combat] [--style classic]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'hud', 'pixel-grid'))), ONLY = opt('--only', '') ? opt('--only', '').split(',') : null, SCENES = opt('--scenes', 'docked,cruise,orbit,approach,combat').split(','), STYLE = opt('--style', 'classic');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
fs.mkdirSync(OUT, { recursive: true });
const VARIANTS = [['1x', '1', null], ['1x-fine', '1', '0.5'], ['1.5x', '1.5', null], ['2x', '2', null]];
let errors = 0;
try {
  for (const [name, rs, ui] of VARIANTS) {
    if (ONLY && !ONLY.includes(name)) continue;
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    await ctx.addInitScript(([rs, ui, style]) => { try { localStorage.setItem('space-wanderer.renderScale', rs); localStorage.setItem('space-wanderer.screenFit', 'pixel'); localStorage.setItem('space-wanderer.hudStyle', style); if (ui) localStorage.setItem('space-wanderer.uiSize', ui); } catch { /* fine */ } }, [rs, ui, STYLE]);
    let p = await ctx.newPage();
    const watch = () => p.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
    watch();
    const shoot = async (scene) => {
      const file = path.join(OUT, `${scene}-${name}${STYLE === 'classic' ? '' : `-${STYLE}`}.png`);
      await p.screenshot({ path: file });
      console.log(path.relative(ROOT, file), await p.evaluate(async () => { const U = await import('/src/render/ui.js'); return `rs ${U.RS_HUD} k ${U.K} layer ${U.LW}x${U.LH} units ${U.UW}x${U.UH}`; }));
    };
    if (SCENES.includes('docked')) {
      // on a settlement's pad on the Moon (the developer's address), the docked menu up over the dashboard
      await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=real:sol&renderer=cpu&credits=90000&racinghub=menu&world=luna`);
      await p.waitForFunction(() => window.__pilot && window.__pilot.dockMenu.a > 0.9, null, { timeout: 120000 });
      await p.waitForTimeout(1200); await shoot('docked');
      await p.close(); p = await ctx.newPage(); watch();
    }
    if (SCENES.every((x) => x === 'docked')) { await ctx.close(); continue; }
    await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=real:sol&renderer=cpu`);
    await p.waitForFunction(() => window.__pilot && window.__pilot.session, null, { timeout: 120000 });
    await p.waitForTimeout(2500);
    await p.evaluate(() => window.__pilot.takeHelm());
    await p.waitForTimeout(1500);
    const place = (body) => p.evaluate(async (b) => {
      const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), V = W.v3, pl = window.__pilot, s = pl.session, sh = s.ship, e = s.scene.byId.earth, L = pl.dev.landing;
      const N = (lat, lon) => W.atLatLon(e, lat * Math.PI / 180, lon * Math.PI / 180);
      await (new Function('W', 'C', 'V', 'pl', 's', 'sh', 'e', 'L', 'N', `return (async () => { ${b} })()`))(W, C, V, pl, s, sh, e, L, N);
    }, body);
    if (SCENES.includes('cruise')) { await p.waitForTimeout(1500); await shoot('cruise'); }
    if (SCENES.includes('orbit')) {
      // above Earth in normal space, the station targeted
      await place(`s.comms.length = 0; sh.fr = { kind: 'star' }; sh.p = V.add(e.c, [0, -e.R * 2.4, e.R * 0.3]); sh.f = V.norm(V.sub(e.c, sh.p)); sh.r = V.norm(V.cross(sh.f, [0, 0, 1])); sh.u = V.cross(sh.r, sh.f); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false; sh.throttle = 0.4; pl.setTarget('station'); L.queue.clear();`);
      await p.waitForTimeout(2500); await shoot('orbit');
    }
    if (SCENES.includes('approach')) {
      // gear down just over a slope on Earth: the ground check in the radar's place, its word, the chip and a banner
      await place(`C.placeOnGround(s.scene, sh, 'earth', N(10, 20), [0, 0, 1]); sh.mode = 'normal'; sh.gear = true; sh.p = V.mul(V.norm(sh.p), e.R + 0.045 + (W.relief(e, V.norm(sh.p)) || 0)); sh.v = [0, 0, 0]; sh.throttle = 0; pl.setTarget(null); L.queue.clear();
        const n0 = V.norm(sh.p), east = V.norm(V.cross([0, 0, 1], n0)); L.scanner.opts = { hAt: (q) => V.dot(V.sub(q, n0), east) * e.R * Math.tan(12 * Math.PI / 180), wet: () => false };
        L.push({ kind: 'gearDown' });`);
      await p.waitForTimeout(700); await shoot('approach');
      await place(`L.scanner.opts = {};`);
    }
    if (SCENES.includes('combat')) {
      await place(`L.queue.clear(); sh.fr = { kind: 'star' }; sh.p = V.add(e.c, [0, -e.R * 2.4, e.R * 0.3]); sh.f = V.norm(V.sub(e.c, sh.p)); sh.r = V.norm(V.cross(sh.f, [0, 0, 1])); sh.u = V.cross(sh.r, sh.f); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false; sh.shield = 0.55; sh.hull = 0.7; sh.heat = 0.6; s.hardpoints = true; s.hpK = 1; pl.spawnPirates(2);`);
      await p.waitForTimeout(3000); await p.keyboard.press('h'); await p.waitForTimeout(1200); await shoot('combat');
    }
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }
console.log(errors ? `${errors} page errors` : 'no page errors');
