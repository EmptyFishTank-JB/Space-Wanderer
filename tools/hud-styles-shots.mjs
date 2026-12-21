// The HUD styles, photographed in the real game: index.html in headless Chromium (Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright),
// the pilot's own session flown out of the station (the dock computer's launch), the game's own HUD drawn by src/flight/hudstyles/. For each scene the
// style is cycled with the HUD STYLE key (F8) and the page photographed, so every style sees the same moment. Writes docs/hud-styles/<style>-<scene>[-ui<size>].png.
//
//   node tools/hud-styles-shots.mjs                      every style built, scenes calm, cruise and combat, the UI layer at 320x180 (shown at 3x)
//   node tools/hud-styles-shots.mjs --ui 0.4             the UI layer at its finest (960x540 units here): the pictures get -ui0.4
//   node tools/hud-styles-shots.mjs --styles console,halo --out DIR
//   node tools/hud-styles-shots.mjs --measure            also times each style's drawing (ms a frame, in the browser's own canvas) on the combat frame; written to docs/hud-styles/draw-times-ui<size>.txt
//
// The screen is 960x540, the picture's 320x180 at 3x; --ui 1 makes one UI unit one picture pixel (the retro look), 0.4 makes it a third of that.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const UI = opt('--ui', '1'), OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'hud-styles'))), only = opt('--styles', null);
const suffix = UI === '1' ? '' : `-ui${UI}`;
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
  await ctx.addInitScript((ui) => { try { localStorage.setItem('space-wanderer.uiSize', ui); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } }, UI);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });
  if (args.includes('--measure')) await ctx.addInitScript(() => { window.__hudProbe = {}; });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&hudshot=1`);
  await p.waitForFunction(() => window.__pilot, null, { timeout: 60000 });
  await p.waitForTimeout(3000);
  const get = (fn) => p.evaluate(fn);
  fs.mkdirSync(OUT, { recursive: true });
  let order = [], want = [], setStyle = null;
  const discover = async () => {
    // the styles in the game's own list: cycle with F8 once round (it works from the helm), reading the stored setting
    for (let i = 0; i < 8; i++) { const st = await get(() => localStorage.getItem('space-wanderer.hudStyle')); if (order.includes(st)) break; order.push(st); await p.keyboard.press('F8'); await p.waitForTimeout(150); }
    want = order.filter((st) => !only || only.split(',').includes(st));
    setStyle = async (name) => { for (let i = 0; i < order.length + 1; i++) { if ((await get(() => localStorage.getItem('space-wanderer.hudStyle'))) === name) return; await p.keyboard.press('F8'); await p.waitForTimeout(150); } };
  };
  const shoot = async (scene) => {
    for (const st of want) { await setStyle(st); await p.waitForTimeout(350); const file = path.join(OUT, `${st}-${scene}${suffix}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file)); }
  };
  await get(() => window.__pilot.takeHelm());
  await p.waitForTimeout(1500);
  await p.keyboard.press('Shift+L');
  // out of the station, over its world: the dock computer flies the ship out (about 20 s)
  await p.waitForFunction(() => window.__pilot.session && window.__pilot.session.ship.fr.kind === 'body', null, { timeout: 90000 });
  await discover();
  await get(() => { const s = window.__pilot.session; s.target = 'station'; });
  // climb away from the world's well so gravity drive will engage: throttle up, boosting
  await p.keyboard.down('w'); for (let i = 0; i < 6; i++) { await p.keyboard.press('Tab'); await p.waitForTimeout(2500); } await p.keyboard.up('w');
  await p.waitForTimeout(1500);
  await shoot('calm');
  // gravity drive: J, the world's well far enough off
  await p.keyboard.press('j'); await p.waitForTimeout(6000);
  console.log('mode', await get(() => window.__pilot.session.ship.mode));
  await shoot('cruise');
  await p.keyboard.press('j'); await p.waitForTimeout(3000);
  // combat: the hardpoints out, pirates, the worst of them targeted
  await get(() => { const s = window.__pilot.session; s.hardpoints = true; s.hpK = 1; window.__pilot.spawnPirates(3); });
  await p.waitForTimeout(3500);
  await p.keyboard.press('h'); await p.waitForTimeout(1500);
  await shoot('combat');
  if (args.includes('--measure')) {
    // the HUD's own drawing, timed: the last options the pilot built, drawn 300 times by each style on a layer-sized canvas (the first 50 not counted)
    const res = await p.evaluate(async (names) => {
      const UI = await import('/src/render/ui.js'), { drawHudAny } = await import('/src/flight/hudstyles/index.js');
      const o = window.__hudProbe && window.__hudProbe.o, out = { layer: `${UI.UW}x${UI.UH}`, ms: {} };
      if (!o) return { error: 'no options captured' };
      const cv = document.createElement('canvas'); cv.width = UI.UW; cv.height = UI.UH; const ctx = cv.getContext('2d');
      const was = UI.hudStyle();
      for (const st of names) { UI.setHudStyle(st); for (let i = 0; i < 50; i++) drawHudAny(ctx, o); const t0 = performance.now(); for (let i = 0; i < 300; i++) drawHudAny(ctx, o); out.ms[st] = +((performance.now() - t0) / 300).toFixed(3); }
      UI.setHudStyle(was);
      return out;
    }, want);
    const txt = `HUD draw time, ms a frame (mean of 300), UI layer ${res.layer}, the combat frame\n${Object.entries(res.ms || {}).map(([k, v]) => `${k.padEnd(8)} ${v}`).join('\n')}\n`;
    console.log(txt); fs.writeFileSync(path.join(OUT, `draw-times-ui${UI}.txt`), txt);
  }
} finally { await browser.close(); srv.close(); }
