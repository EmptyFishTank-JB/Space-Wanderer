// The speeder, photographed in the real game: index.html in headless Chromium (Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright),
// dropped straight onto a track by the developer address (?speeder=circuit&world=luna&auto=1: the player's speeder driven by the rivals' own
// driver, so a frame can be had at a given speed), and its frames taken: the model, the start grid, at speed (at each SPEED EFFECTS level, and on
// the boost), a bend with banking, the racing HUD. Also times the world's draw (the browser's own, on its software renderer unless there's a card).
// Writes docs/speeder/<name>.png.
//
//   node tools/speeder-shots.mjs                 every picture
//   node tools/speeder-shots.mjs --only model,grid
//   node tools/speeder-shots.mjs --only crafts,racing,swivel,mixed     the Blender-made craft: each one's model view, each at speed on the burn, a turn with the swivel, a mixed grid
//   node tools/speeder-shots.mjs --only camera,minimap,stats     the chase camera over each craft at rest and at speed (cam-<craft>-rest|speed), the minimap on a circuit and on a run, the craft stats on the race board
//   node tools/speeder-shots.mjs --world mars --gpu      the address's ?renderer=gpu for the frames (a card, or the software one standing in)
//   node tools/speeder-shots.mjs --out DIR --measure     also the frame times, written to docs/speeder/frame-times.txt
//   node tools/speeder-shots.mjs --only none --measure-craft     the frame times with the player's racer close and five rivals on the light model (--gpu: on the card), by craft, appended to frame-times.txt
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'speeder'))), only = opt('--only', null), WORLD = opt('--world', 'luna'), GPU = args.includes('--gpu');
const want = (n) => !only || only.split(',').includes(n);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (u === '/__blank.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><meta charset="utf-8"><body style="margin:0;background:#000"><canvas id="c" width="320" height="180" style="width:960px;height:540px;image-rendering:pixelated;display:block"></canvas>'); }
  const file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
fs.mkdirSync(OUT, { recursive: true });
const times = [];
/** A fresh page on a track: query is the speeder address's parts. */
async function open(query, effects = 1, kind = 'circuit') {
  if (!/(^|&)craft=/.test(query)) query += '&craft=placeholder'; // (the pictures of the placeholder slab stay that; the craft pictures name theirs)
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript((fx) => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ speedFx: fx, camLag: 1 })); } catch { /* fine */ } }, effects);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&speeder=${kind}&world=${WORLD}&effects=${effects}${GPU ? '&renderer=gpu' : ''}&${query}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.race && window.__pilot.race.active(), null, { timeout: 90000 });
  return { p, ctx };
}
const shot = async (p, name) => { const file = path.join(OUT, `${name}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file)); };
const state = (p) => p.evaluate(() => { const r = window.__pilot.race.race, s = r.speeder, h = r.view().hud; return { speed: s.speed, t: r.race.t, bank: s.bank, boosting: s.boosting, gate: h.gate, phase: r.race.phase, lap: h.lap, place: h.place }; });
const until = async (p, fn, arg, ms = 60000) => p.waitForFunction(fn, arg, { timeout: ms, polling: 50 });

try {
  // the model: three-quarter view from the front, the speeder alone on the grid, lit
  if (want('model')) {
    const { p, ctx } = await open('rivals=0&view=show', 1);
    await p.waitForTimeout(1500); await shot(p, 'model'); await ctx.close();
  }
  // the Blender-made craft (src/vehicles/): each one's model view; each at speed in the race with the burn on (the boost held); a turn, seen from behind
  // and to the side so the swiveled thrusters and their plumes show; the start grid with a mixed field
  if (want('crafts')) {
    for (const [id, name] of [['hover-racer', 'racer'], ['hover-saucer', 'saucer']]) {
      const { p, ctx } = await open(`rivals=0&view=show&craft=${id}`, 1);
      await p.waitForTimeout(1500); await shot(p, `model-${name}`);
      // (the same from behind: the thrusters, the nozzles)
      await p.evaluate(() => { window.__pilot.race.race.showAt = [-6.5, 4.2, 1.4]; });
      await p.waitForTimeout(600); await shot(p, `model-${name}-aft`); await ctx.close();
    }
  }
  if (want('racing')) {
    for (const [id, name] of [['hover-racer', 'racer'], ['hover-saucer', 'saucer']]) {
      // (the boost held on the driver's line: a try or two, in case a bend or a rock puts it off the line and into a crash)
      for (let k = 0; k < 4; k++) {
        const { p, ctx } = await open(`rivals=3&auto=1&craft=${id}&seed=r${k}`, 1);
        await until(p, () => window.__pilot.race.race.speeder.speed > 130);
        await p.keyboard.down('Shift'); await p.waitForTimeout(900);
        const ok = await p.evaluate(() => { const s = window.__pilot.race.race.speeder; return s.boosting && s.crash <= 0 && s.speed > 140; });
        if (ok || k === 3) await shot(p, `racing-${name}`);
        await p.keyboard.up('Shift'); await ctx.close();
        if (ok) break;
      }
    }
  }
  if (want('swivel')) {
    for (const [id, name] of [['hover-racer', 'racer'], ['hover-saucer', 'saucer']]) {
      // (the lens effects at LOW, so the thrusters are not lost in the blur; the camera high behind, looking down on the thrusters so their angle shows)
      const { p, ctx } = await open(`rivals=2&auto=1&craft=${id}`, 0);
      await until(p, () => { const r = window.__pilot.race.race, a = r.swivel.get('you'); return r.speeder.speed > 70 && a && Math.abs(a.yaw_1 || 0) > 0.2; });
      await p.evaluate(() => { const r = window.__pilot.race.race; r.viewName = 'show'; r.showAt = [-4.2, 0.4, 5.6]; });
      await p.waitForTimeout(150);
      console.log(name, 'swivel', JSON.stringify(await p.evaluate(() => window.__pilot.race.race.swivel.get('you'))));
      await shot(p, `swivel-${name}`); await ctx.close();
    }
  }
  // the chase camera over each craft, at rest (the grid, the lights gone, still) and at speed (the rivals' driver, past 130 m/s): the road ahead and the next gate show over it
  if (want('camera')) {
    for (const [id, name] of [['placeholder', 'placeholder'], ['hover-racer', 'racer'], ['hover-saucer', 'saucer'], ['hover-sphere', 'sphere']]) {
      const rest = await open(`rivals=0&craft=${id}`, 1);
      await until(rest.p, () => { const r = window.__pilot.race.race; return r && r.race.phase === 'run' && r.race.t > 1.6; });
      await shot(rest.p, `cam-${name}-rest`); await rest.ctx.close();
      const sp = await open(`rivals=0&auto=1&craft=${id}`, 1);
      await until(sp.p, () => window.__pilot.race.race.speeder.speed > 0.9 * window.__pilot.race.race.speeder.P.top);
      await shot(sp.p, `cam-${name}-speed`); await sp.ctx.close();
    }
  }
  // the minimap: a circuit (the whole lap, north up) and a run (a window that follows, heading up), with rivals
  if (want('minimap')) {
    for (const [kind, name] of [['circuit', 'circuit'], ['p2p', 'p2p']]) {
      const { p, ctx } = await open('rivals=3&auto=1&craft=hover-racer', 1, kind);
      await until(p, () => window.__pilot.race.race.speeder.speed > 120 && window.__pilot.race.race.race.player.gatesDone >= 1);
      await p.waitForTimeout(2500);
      await shot(p, `minimap-${name}`); await ctx.close();
    }
  }
  // the race board's CRAFT choice with its stat bars (the services panel drawn on its own: a real board from the settlement, each craft)
  if (want('stats')) {
    const { data } = await import(pathToFileURL(path.join(ROOT, 'tests', 'helpers.mjs')).href);
    const { systemScene } = await import(pathToFileURL(path.join(ROOT, 'src/flight/world3d.js')).href), { MW1_SEED } = await import(pathToFileURL(path.join(ROOT, 'src/space/world.js')).href), { getSystem } = await import(pathToFileURL(path.join(ROOT, 'src/space/system.js')).href), { board, ports } = await import(pathToFileURL(path.join(ROOT, 'src/flight/missions.js')).href);
    const sys = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
    const b0 = scene.bases[0], port = ports(scene).find((q) => q.id === b0.id), list = board(scene, port, sys.startMt, null);
    const sel = Math.max(0, list.findIndex((m) => m.kind === 'race' && m.variant === 'circuit'));
    const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
    page.on('pageerror', (e) => console.log('page error:', e.message)); page.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });
    await page.goto(`http://127.0.0.1:${srv.address().port}/__blank.html`);
    for (const [id, name] of [['placeholder', 'placeholder'], ['hover-racer', 'racer'], ['hover-saucer', 'saucer'], ['hover-sphere', 'sphere']]) {
      await page.evaluate(async ({ port, list, sel, id, mt }) => {
        const P = await import('/src/flight/panels.js'), G = await import('/src/render/gfx.js');
        const ctx = document.getElementById('c').getContext('2d'); ctx.clearRect(0, 0, 320, 180);
        const profile = { standing: {}, credits: 12400, fuel: 0.8, hull: 1, missions: [], raceCraft: id };
        P.drawServices(ctx, { port, board: list, active: [], ready: [], profile, mt, note: null, handed: null }, { tab: 0, sel, focus: 'list' });
        void G;
      }, { port: JSON.parse(JSON.stringify(port)), list: JSON.parse(JSON.stringify(list)), sel, id, mt: sys.startMt });
      await shot(page, `board-${name}`);
    }
    await page.context().close();
    // (the developer page's stats for the sphere: the same bars, and the numbers under them)
    const dev = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 3 })).newPage();
    await dev.goto(`http://127.0.0.1:${srv.address().port}/dev/speeder.html?craft=hover-sphere&rivals=0`);
    await dev.waitForSelector('#stats .bar5');
    await dev.locator('#stats').screenshot({ path: path.join(OUT, 'dev-stats.png') }); console.log('docs/speeder/dev-stats.png');
    await dev.context().close();
  }
  if (want('mixed')) {
    const { p, ctx } = await open('rivals=5&craft=hover-racer', 1);
    await until(p, () => { const r = window.__pilot.race.race; return r && r.race.t > -2.2; });
    await shot(p, 'grid-mixed'); await ctx.close();
  }
  // the start grid: the lights, the field in front of you
  if (want('grid')) {
    const { p, ctx } = await open('rivals=5', 1);
    await until(p, () => { const r = window.__pilot.race.race; return r && r.race.t > -2.2; });
    await shot(p, 'grid'); await ctx.close();
  }
  // at speed: the player's speeder on the rivals' driver, at each effects level, then on the boost; a frame sequence of the climb through the speeds
  if (want('speed')) {
    for (const [fx, name] of [[0, 'low'], [1, 'medium'], [2, 'high']]) {
      const { p, ctx } = await open('rivals=0&auto=1', fx);
      await until(p, () => window.__pilot.race.race.speeder.speed > 138);
      await shot(p, `speed-${name}`);
      if (fx === 1) {
        // the boost, held on the keys (Shift) as the player does: the field of view and the lens pushed
        await p.keyboard.down('Shift'); await p.waitForTimeout(500);
        await shot(p, 'boost-start'); await p.waitForTimeout(1200); await shot(p, 'boost'); await p.keyboard.up('Shift');
      }
      await ctx.close();
    }
    // and the same speed with the effects flat: no widening, no blur, fringes or streaks (what the setting's LOW is the gentle end of), for the comparison
    const { p, ctx } = await open('rivals=0&auto=1', 1);
    await until(p, () => window.__pilot.race.race.speeder.speed > 60);
    await shot(p, 'speed-60'); await ctx.close();
  }
  // a turn with the bank: the first bend of the circuit at speed
  if (want('turn')) {
    const { p, ctx } = await open('rivals=2&auto=1', 1);
    await until(p, () => Math.abs(window.__pilot.race.race.speeder.bank) > 0.2 && window.__pilot.race.race.speeder.speed > 110);
    await shot(p, 'turn'); await ctx.close();
  }
  // a drift: the keys' own (steer and Space), no driver
  if (want('drift')) {
    const { p, ctx } = await open('rivals=0', 1);
    await until(p, () => window.__pilot.race.race.race.phase === 'run');
    await p.keyboard.down('w'); await until(p, () => window.__pilot.race.race.speeder.speed > 90);
    await p.keyboard.down('d'); await p.keyboard.down(' '); await p.waitForTimeout(900);
    await shot(p, 'drift'); await ctx.close();
  }
  // the racing HUD at speed, on a clean full frame: the finish's panel too, by the race run fast (a short track would do; here the result is drawn from a finished race by the page itself)
  if (want('hud')) {
    const { p, ctx } = await open('rivals=5&auto=1', 1);
    await until(p, () => window.__pilot.race.race.speeder.speed > 120 && window.__pilot.race.race.race.player.gatesDone >= 2);
    await shot(p, 'hud'); await ctx.close();
  }
  if (args.includes('--measure-craft')) {
    // the world's draw with the player's craft close behind (chase) and five rivals: the placeholder, the racer and the saucer. Three rounds, each craft in turn
    // (the machine's own noise is large: the figure is the median of the rounds' averages, the 95th the median of theirs, the worst the worst of all)
    const crafts = ['placeholder', 'hover-racer', 'hover-saucer'], got = Object.fromEntries(crafts.map((c) => [c, []])), med = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
    for (let round = 0; round < 3; round++) for (const craft of crafts) {
      const { p, ctx } = await open(`rivals=5&auto=1&craft=${craft}`, 1);
      await until(p, () => window.__pilot.race.race.speeder.speed > 120);
      await p.waitForTimeout(500); await p.evaluate(() => window.__pilot.race.perfReset && window.__pilot.race.perfReset());
      await p.waitForTimeout(5000);
      got[craft].push(await p.evaluate(() => { const rs = window.__pilot.race.race; return { ...window.__pilot.race.perf(), lods: rs.race.racers.map((x) => (rs.lods.has(x.id) ? rs.lods.get(x.id) : '-')).join('') }; }));
      await ctx.close();
    }
    const lines = crafts.map((c) => { const r = got[c]; return `craft ${c}, player close + 5 rivals (detail by racer: ${r[r.length - 1].lods}): world draw ${med(r.map((x) => x.avg)).toFixed(1)} ms average, ${med(r.map((x) => x.p95)).toFixed(1)} ms at the 95th, ${Math.max(...r.map((x) => x.max)).toFixed(1)} ms worst, medians of 3 rounds of ${r.map((x) => x.n).join('/')} frames (${GPU ? 'renderer GPU' : 'software'}${process.env.NOTE ? `; ${process.env.NOTE}` : ''})`; });
    fs.appendFileSync(path.join(OUT, 'frame-times.txt'), `${lines.join('\n')}\n`);
    console.log(lines.join('\n'));
  }
  if (args.includes('--measure')) {
    // the world's draw, timed in the browser: grid, then at speed with five rivals, per SPEED EFFECTS level
    const lines = [];
    for (const fx of [0, 1, 2]) {
      const { p, ctx } = await open('rivals=5&auto=1', fx);
      await until(p, () => window.__pilot.race.race.speeder.speed > 120);
      await p.waitForTimeout(500); await p.evaluate(() => window.__pilot.race.perfReset && window.__pilot.race.perfReset());
      await p.waitForTimeout(6000);
      const r = await p.evaluate(() => window.__pilot.race.perf());
      lines.push(`speed effects ${['LOW', 'MEDIUM', 'HIGH'][fx]}: world draw ${r.avg.toFixed(1)} ms average, ${r.p95.toFixed(1)} ms at the 95th, ${r.max.toFixed(1)} ms worst, over ${r.n} frames (${GPU ? 'renderer GPU' : 'software'}${process.env.NOTE ? `; ${process.env.NOTE}` : ''})`);
      await ctx.close();
    }
    fs.writeFileSync(path.join(OUT, 'frame-times.txt'), `${lines.join('\n')}\n`);
    console.log(lines.join('\n'));
  }
} finally { await browser.close(); srv.close(); }
