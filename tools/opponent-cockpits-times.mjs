// A whole race's frame times, the same race each run: index.html in headless Chromium on a software card (SwiftShader), a time trial against rivals on the race's own driver, stepped by hand at a fixed
// 1/60 s (so a seed gives the same race, the same positions and the same camera route, whatever the machine's speed), and at every `--every` seconds of the race a picture is drawn a few times
// and timed (the pilot's frame: the view and the world's draw, in ms; src/ui/pilot-race.js). The same moments are drawn once more with the rivals' models left out (the session's models() filtered),
// so the share of the frame that the rivals' models cost is measured, not guessed. Prints the median and the worst frame time and that share, for the processor and for the card's path (on a
// software card the "card" is the processor standing in for one: no guide to a real card's time, only to what the game sends). `--root` serves another checkout (the "before").
//
//   node tools/opponent-cockpits-times.mjs [--root <dir>] [--kind circuit|tube] [--rivals 5] [--seed a] [--every 2] [--max 120] [--reps 3] [--out <file>] [--shots <dir> --tag before]
//   --shots <dir>: besides the timing, a picture of the grid (the lights, the field beside you) and of the race a few seconds in, at <dir>/<tag>-grid.png, <tag>-race.png for each path.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const ROOT = path.resolve(opt('--root', HERE)), KIND = opt('--kind', 'circuit'), RIVALS = +opt('--rivals', 5), SEED = opt('--seed', 'dev'), EVERY = +opt('--every', 2), MAX = +opt('--max', 120), REPS = +opt('--reps', 3);
const OUT = opt('--out', null), SHOTS = opt('--shots', null), TAG = opt('--tag', 'run'), WORLD = opt('--world', 'luna'), DAY = opt('--day', ''), MODES = opt('--modes', 'cpu,gpu').split(',');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });

/** In the page: the race stepped by hand, then drawn and timed; the rivals' models left out for a second timing. */
function PAGE() {
  const S = window.__pilot.race.race, R = S.race, orig = S.step.bind(S);
  window.__S = S;
  S.step = () => []; // (the page's own frames only draw what the hand-made steps left)
  const modelsOrig = S.models.bind(S);
  let noRivals = false;
  S.models = (...a) => {
    const out = modelsOrig(...a);
    if (!noRivals) return out;
    const ids = R.racers.filter((r) => !r.player).map((r) => r.id);
    return out.filter((m) => !ids.some((id) => m.id === `race:${id}` || m.id.startsWith(`occ:race:${id}:`)));
  };
  window.__noRivals = (v) => { noRivals = v; };
  window.__advance = async (secs) => {
    const { rivalInput } = await import('/src/flight/race.js'), { tubeInput } = await import('/src/flight/tubedriver.js');
    const n = Math.round(secs * 60);
    for (let i = 0; i < n; i++) {
      const inp = S.isTube ? tubeInput(S, 1 / 60) : rivalInput(R, R.player, 1 / 60);
      orig(1 / 60, inp, { x: 0, y: 0, behind: false });
    }
  };
  // a few page frames, each timed by the pilot (perfReset/perf); the median of them
  window.__time = async (reps) => {
    const P = window.__pilot.race, a = [];
    for (let i = 0; i < reps; i++) { P.perfReset(); await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); const f = P.perf(); if (f.n) a.push(f.avg); }
    a.sort((x, y) => x - y);
    return a.length ? a[a.length >> 1] : 0;
  };
  window.__racers = () => S.race.racers.length;
}

const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0; };
const rows = [];
try {
  for (const mode of MODES) {
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ speedFx: 1, camLag: 1 })); } catch { /* none */ } });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('page error:', e.message));
    const q = `skipmenu=1&speeder=${KIND}&world=${WORLD}&effects=1&seed=${SEED}&craft=hover-racer&view=chase${DAY ? `&day=${DAY}` : ''}&rivals=${RIVALS}${mode === 'gpu' ? '&renderer=gpu&gpuframe=1&gputrack=1' : '&renderer=software'}`;
    await p.goto(`http://127.0.0.1:${srv.address().port}/?${q}`);
    await p.waitForFunction(() => window.__pilot && window.__pilot.race && window.__pilot.race.active(), null, { timeout: 120000 });
    await p.evaluate(PAGE);
    if (mode === 'gpu') await p.evaluate(async () => { const D = await import('/src/flight/gpu-models-draw.js'), M = await import('/src/flight/gpu-models.js'); const G = D.gpuModels(); if (G) G.cost = M.COST.always; });
    // (the grid's picture from the show view's camera, in the player's frame (m: x fore, y starboard, z up): behind and beside the player, looking up the field)
    const CAMS = { grid: { eye: [-2, 27, 8.5], look: [3, 12, 1.5] }, race: null, near: { eye: [13, 24, 7.5], look: [20.5, 16, 2] }, far: { eye: [-9, 24, 7.5], look: [-18.5, 16, 2] } };
    const shot = async (name) => { if (!SHOTS) return;
      const cam = CAMS[name];
      if (cam) await p.evaluate((c) => { const S = window.__S; S.__view = S.viewName; S.viewName = 'show'; S.showCam = c; }, cam);
      await shot1(name);
      if (cam) await p.evaluate(() => { const S = window.__S; S.viewName = S.__view; S.showCam = null; });
    };
    const shot1 = async (name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.waitForTimeout(1200); await p.screenshot({ path: path.join(SHOTS, `${TAG}-${name}-${mode}.png`) }); };
    const full = [], bare = [], tris = [];
    let t = 0, shotGrid = false, shotRace = false;
    for (; t <= MAX; t += EVERY) {
      await p.evaluate((s) => window.__advance(s), t === 0 ? 0 : EVERY);
      const st = await p.evaluate(() => { const R = window.__S.race; return { phase: R.phase, t: R.t, done: R.phase === 'done' || R.player.finished != null }; });
      if (!shotGrid && t === 0) { await shot('grid'); await shot('near'); await shot('far'); shotGrid = true; }
      if (!shotRace && t >= 8) { await shot('race'); shotRace = true; }
      if (st.phase === 'grid') continue; // (the lights: not the race yet)
      const a = [], b = [];
      for (let k = 0; k < REPS; k++) {
        await p.evaluate(() => window.__noRivals(false)); a.push(await p.evaluate(() => window.__time(3)));
        await p.evaluate(() => window.__noRivals(true)); b.push(await p.evaluate(() => window.__time(3)));
      }
      await p.evaluate(() => window.__noRivals(false));
      full.push(med(a)); bare.push(med(b));
      const sc = await p.evaluate(() => { const s = window.__pilot.renderer.stats; return s.gpuModels; });
      tris.push(sc);
      if (st.done) break;
    }
    const fullMed = med(full), bareMed = med(bare);
    rows.push({ mode, samples: full.length, raceSecs: t, med: fullMed, worst: Math.max(...full), bareMed, bareWorst: Math.max(...bare), share: fullMed ? 1 - bareMed / fullMed : 0, worstShare: (() => { const i = full.indexOf(Math.max(...full)); return full[i] ? 1 - bare[i] / full[i] : 0; })() });
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }
const f = (x, d = 1) => (x == null ? '-' : x.toFixed(d));
const lines = [`${KIND} race, seed ${SEED}, ${RIVALS} rivals, world ${WORLD}, a picture every ${EVERY} s of race time (${REPS} reps of 3 frames), checkout ${ROOT}`, 'path  samples  race s  median ms  worst ms  median without rivals  worst without  rivals share (median)  (at the worst)',
  ...rows.map((r) => `${r.mode.padEnd(4)}  ${String(r.samples).padStart(7)}  ${String(r.raceSecs).padStart(6)}  ${f(r.med).padStart(9)}  ${f(r.worst).padStart(8)}  ${f(r.bareMed).padStart(21)}  ${f(r.bareWorst).padStart(13)}  ${(r.share * 100).toFixed(0).padStart(20)}%  ${(r.worstShare * 100).toFixed(0)}%`)];
const text = `${lines.join('\n')}\n(headless Chromium on SwiftShader, a software card: the processor stands in for the card, so its times are no guide to a real one)\n`;
console.log(text);
if (OUT) { fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true }); fs.writeFileSync(OUT, text); }
