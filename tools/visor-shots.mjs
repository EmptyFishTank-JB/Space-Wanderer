// The VISOR HUD style, photographed in the real game (as tools/hud-styles-shots.mjs does for every style): index.html in headless Chromium (Playwright from
// $PLAYWRIGHT or /opt/node-tools/node_modules/playwright), the pilot's own session flown out of the station, the HUD drawn by src/flight/hudstyles/visor.js.
// Writes docs/hud-styles/visor2-{calm,cruise,combat,approach,landing}.png and visor2-rim-radar-combat.png. The combat frame is photographed with a hostile
// target behind you (the oval compass's hollow mark).
//
//   node tools/visor-shots.mjs [--ui 1] [--out DIR] [--measure]     --measure also times VISOR's drawing (ms a frame) into docs/hud-styles/draw-times-visor2-ui<size>.txt
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const UI = opt('--ui', '1'), OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'hud-styles'))), suffix = UI === '1' ? '' : `-ui${UI}`;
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
try {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript((ui) => { try { localStorage.setItem('space-wanderer.uiSize', ui); localStorage.setItem('space-wanderer.hudStyle', 'visor'); localStorage.setItem('space-wanderer.visorCompass', 'oval'); localStorage.setItem('space-wanderer.visorRadar', 'scope'); } catch { /* fine */ } }, UI);
  await ctx.addInitScript(() => { window.__hudProbe = {}; });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&hudshot=1`);
  await p.waitForFunction(() => window.__pilot, null, { timeout: 60000 });
  await p.waitForTimeout(3000);
  fs.mkdirSync(OUT, { recursive: true });
  const shoot = async (name) => { await p.waitForTimeout(500); const file = path.join(OUT, `${name}${suffix}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file)); };
  const setting = (k, v) => p.evaluate(async ([k2, v2]) => { const U = await import('/src/render/ui.js'); return U[k2](v2); }, [k, v]);
  await p.evaluate(() => window.__pilot.takeHelm());
  await p.waitForTimeout(1500);
  await p.keyboard.press('Shift+L');
  await p.waitForFunction(() => window.__pilot.session && window.__pilot.session.ship.fr.kind === 'body', null, { timeout: 90000 });
  // each scene sets the ship where the picture needs it: P (the station's own frame of reference: km from it, along its axis and sideways), which way it faces, its mode
  const place = (o) => p.evaluate(async (a) => {
    const { rehome } = await import('/src/flight/craft.js'), { v3 } = await import('/src/flight/world3d.js'), s = window.__pilot.session, c = s.ship, st = s.scene.station;
    const side = v3.norm(v3.cross(st.axis, [0, 0, 1])), P = v3.add(st.c, v3.add(v3.mul(st.axis, a.axis), v3.mul(side, a.side))), to = v3.norm(v3.sub(st.c, P));
    // facing: at the station, turned `yaw` radians to the side (+: so it lies to the left) and `away` (1: facing straight away from it)
    const r0 = v3.norm(v3.cross(to, [0, 0, 1])), f = v3.norm(v3.add(v3.mul(to, Math.cos(a.yaw) * (a.away ? -1 : 1)), v3.mul(r0, Math.sin(a.yaw)))), r = v3.norm(v3.cross(f, [0, 0, 1])), u = v3.cross(r, f);
    c.fr = { kind: 'star' }; c.p = P; c.v = a.mode === 'gravity' ? [0, 0, 0] : v3.mul(f, a.speed ?? 0.2); c.f = f; c.r = r; c.u = u; c.mode = a.mode || 'normal'; c.sc = a.mode === 'gravity' ? a.sc : 0; c.throttle = a.throttle ?? 0.4; c.gear = false;
    if (v3.len(v3.sub(P, st.c)) < 60) rehome(s.scene, c, { kind: 'body', id: st.host });
    s.target = 'station'; s.hardpoints = false; s.hpK = 0; s.fighters.length = 0;
  }, o);
  await place({ axis: 900, side: 400, yaw: 0.9, speed: 0.35, throttle: 0.5 });
  await p.waitForTimeout(1500);
  await shoot('visor2-calm');
  // gravity drive to the station, from far off, the nose a little off it
  await place({ axis: 2.6e5, side: 1.5e5, yaw: 0.5, mode: 'gravity', sc: 18000, throttle: 0.7 });
  await p.waitForTimeout(2500);
  console.log('mode', await p.evaluate(() => window.__pilot.session.ship.mode));
  await shoot('visor2-cruise');
  // close in: the safe-drop window
  await place({ axis: 17, side: 9, yaw: 0.0, mode: 'gravity', sc: 7, throttle: 0.3 });
  await p.waitForTimeout(700);
  console.log('mode', await p.evaluate(() => window.__pilot.session.ship.mode));
  await shoot('visor2-drop-now');
  // approach: the station a few km off, facing it, the docking requested (the radar turns into the pad's scope)
  await place({ axis: 6.5, side: 0, yaw: 0, speed: 0.05, throttle: 0.3 });
  await p.waitForTimeout(1200); await p.keyboard.press('b'); await p.waitForTimeout(3500);
  await shoot('visor2-approach');
  // combat: the hardpoints out, pirates, the worst of them targeted, and behind you: turn the nose straight away from it, a little to the side
  await place({ axis: 1200, side: 300, yaw: 0, speed: 0.2 });
  await p.evaluate(() => { const s = window.__pilot.session; s.hardpoints = true; s.hpK = 1; window.__pilot.spawnPirates(3); });
  await p.waitForTimeout(3500);
  await p.keyboard.press('h'); await p.waitForTimeout(1200);
  await p.evaluate(async () => {
    const { v3 } = await import('/src/flight/world3d.js'), c = window.__pilot.session.ship, o = window.__hudProbe && window.__hudProbe.o;
    if (!o || !o.target) return;
    const dir = v3.norm(v3.sub(o.target.p, o.craftWorld)), f = v3.norm(v3.add(v3.mul(dir, -0.9), v3.mul(c.r, 0.4))), r = v3.norm(v3.cross(f, [0, 0, 1]));
    c.f = f; c.r = r; c.u = v3.cross(r, f);
  });
  await p.waitForTimeout(300);
  await shoot('visor2-combat');
  await setting('setVisorRadar', 'rim'); await shoot('visor2-rim-radar-combat');
  await setting('setVisorRadar', 'scope');
  if (args.includes('--measure')) {
    const res = await p.evaluate(async () => {
      const UI = await import('/src/render/ui.js'), { drawHudAny } = await import('/src/flight/hudstyles/index.js'), o = window.__hudProbe && window.__hudProbe.o;
      if (!o) return { error: 'no options captured' };
      const cv = document.createElement('canvas'); cv.width = UI.UW; cv.height = UI.UH; const cx = cv.getContext('2d'), out = { layer: `${UI.UW}x${UI.UH}`, ms: {} };
      UI.setHudStyle('visor');
      for (const [k, [a, b]] of Object.entries({ 'oval+scope': ['oval', 'scope'], 'both+both': ['both', 'both'], 'oval+rim': ['oval', 'rim'] })) {
        UI.setVisorCompass(a); UI.setVisorRadar(b);
        for (let i = 0; i < 50; i++) drawHudAny(cx, o);
        const t0 = performance.now(); for (let i = 0; i < 300; i++) drawHudAny(cx, o); out.ms[k] = +((performance.now() - t0) / 300).toFixed(3);
      }
      UI.setVisorCompass('oval'); UI.setVisorRadar('scope');
      return out;
    });
    const txt = `VISOR draw time, ms a frame (mean of 300), UI layer ${res.layer}, the combat frame\n${Object.entries(res.ms || {}).map(([k, v]) => `${k.padEnd(12)} ${v}`).join('\n')}\n`;
    console.log(txt); fs.writeFileSync(path.join(OUT, `draw-times-visor2-ui${UI}.txt`), txt);
  }

  // landing: low over the world's ground, coming down, the gear out
  await p.evaluate(async () => {
    const { v3 } = await import('/src/flight/world3d.js'), s = window.__pilot.session, c = s.ship, sc = s.scene, body = sc.bodies.filter((b) => b.kind !== 'star' && !(b.b && b.b.minor))[0], up = v3.norm([0.3, 0.2, 0.93]);
    c.fr = { kind: 'spin', id: body.id }; c.p = v3.mul(up, body.R + 3.2); c.v = v3.mul(up, -0.03); c.mode = 'normal'; c.gear = true; c.throttle = 0.1;
    const r = v3.norm(v3.cross(up, [1, 0, 0])); c.f = v3.norm(v3.cross(r, up)); c.r = r; c.u = up; c.f = v3.norm(v3.add(c.f, v3.mul(up, -0.25)));
    s.hardpoints = false; s.hpK = 0; s.target = body.id; s.fighters.length = 0;
  });
  await p.waitForTimeout(1500);
  await shoot('visor2-landing');
} finally { await browser.close(); srv.close(); }
