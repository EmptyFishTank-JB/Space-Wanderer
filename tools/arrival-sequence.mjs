// Arrivals, frame by frame (tools/arrival-lib.mjs's probe): the game from a cold start (the loading screen let finish), then arrivals somewhere new, each one's
// frames timed from its start: the worst frame and the 99th percentile, the frames over 16.7 and 25 ms, the readbacks and links, the bytes uploaded, and the worst
// frame's uploads by site (and with --profile its hot functions, the DevTools protocol's CPU profile). Each arrival is made twice (`second`: the same place again,
// what a player returning there sees).
//   map        the galaxy map opened in flight (the game's own key, 3), shut and opened again
//   jump       a jump into another system (the navigation list's target, J, the tunnel, the switch: continuum.js commitArrival), frames from the switch
//   drop       supercruise toward a world, dropped near it and the descent toward the ground (the scene's frames from the drop on)
//   dock       a station approach and docking (the ship put on the approach, the docking computer brings it in)
//   bench:<id> one of the benchmark's scenes as tools/first-use-probe.mjs enters it (galaxy-map, terrain-descent-dry, giant-air, drum-approach)
//   node tools/arrival-sequence.mjs [--only map,jump,drop,dock,bench:galaxy-map,...] [--seconds 4] [--profile] [--json out.json] [--realgpu]
// Here: SwiftShader with ?gpureal=1 (every pass of a real card): the times are SwiftShader's; --realgpu runs the machine's installed Chrome on its card.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { arrivalProbe, windowStats, uploadSites, profileWindow } from './arrival-lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const ONLY = opt('--only', 'map,jump,drop,dock').split(','), SECONDS = Number(opt('--seconds', 4)), PROFILE = args.includes('--profile'), JSON_OUT = opt('--json', ''), REAL = realGpu(args);
const QUERY = opt('--query', '');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream', '.glb': 'model/gltf-binary' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${srv.address().port}`;

const browser = await chromium.launch(launchOptions(REAL));
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
await ctx.addInitScript(() => { try { localStorage.clear(); localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
await ctx.addInitScript(arrivalProbe);
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
const cdp = PROFILE ? await ctx.newCDPSession(p) : null;
if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); }

const t0 = Date.now();
await p.goto(`${base}/?skipmenu=1&hudshot=1&system=real:sol&renderer=gpu&gpuframe=1${REAL ? '' : '&gpureal=1'}&loading=1${QUERY ? `&${QUERY}` : ''}`);
await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
await p.waitForFunction(() => window.__loading && !window.__loading.shown, null, { timeout: 900000, polling: 250 }).catch(() => console.log('the loading screen never handed over'));
await p.waitForFunction(() => window.__pilot.session.systemId === 'real:sol', null, { timeout: 120000 }).catch(() => {});
await p.waitForTimeout(2000);
console.log(JSON.stringify({ boot: { playableS: +((Date.now() - t0) / 1000).toFixed(1) } }));

const label = (l) => p.evaluate((l) => { window.__arr.label = l; }, l);
const frames = (l) => p.evaluate((l) => window.__arr.frames.filter((f) => f.label === l), l);
async function profiled(fn) {
  if (!cdp) { await fn(); return null; }
  await cdp.send('Profiler.start');
  const offset = await p.evaluate(() => performance.now());
  await fn();
  const { profile } = await cdp.send('Profiler.stop');
  return { profile, offset };
}
/** One arrival measured: `go` starts it (in the page), then `secs` seconds of frames under `name`. */
async function measure(name, go, secs = SECONDS, after = null) {
  await label(`pre:${name}`);
  const prof = await profiled(async () => {
    await label(name);
    await go();
    await p.waitForTimeout(secs * 1000);
    if (after) await after();
  });
  await label('between');
  const fr = (await frames(name)).filter((f) => !f.phase || f.phase === 'warmup' || f.phase === 'measure');
  const st = windowStats(fr), w = fr[st.worstIndex];
  const out = { arrival: name, ...st, first: fr.slice(0, 8).map((f) => +f.ms.toFixed(1)), worstSites: w ? uploadSites(w) : [] };
  if (prof && w) out.hot = profileWindow(prof.profile, prof.offset, w.at, w.at + w.ms);
  console.log(JSON.stringify(out));
  return out;
}

const press = (k) => p.evaluate((k) => window.__pilot.press(k), k);
const report = { card: REAL ? 'real GPU' : 'SwiftShader (software)', arrivals: [] };
const atHelm = () => p.evaluate(() => { const P = window.__pilot; if (P.flying !== 'ship') P.takeHelm(); const S = P.session; S.comms.length = 0; S.noEncounters = true; });

const SCEN = {
  /** The galaxy map opened in flight, held, shut, and opened again. */
  async map() {
    await atHelm();
    for (const pass of ['first', 'second']) {
      report.arrivals.push(await measure(`map:${pass}`, () => press('3'), SECONDS));
      await press('3'); await p.waitForTimeout(1500); // (shut: the game's own key toggles it)
      await p.evaluate(() => { const P = window.__pilot; if (P.panel && P.panel.kind === 'galaxy') P.press('Escape'); });
      await p.waitForTimeout(1000);
    }
  },
};
async function bench(id) {
  for (const pass of ['first', 'second']) {
    report.arrivals.push(await measure(`bench:${id}:${pass}`, () => p.evaluate(async (id) => {
      const S = await import('/src/bench/scenes.js');
      if (!window.__allScenes) window.__allScenes = [...S.BENCH_SCENES, ...(S.EXTRA_SCENES || []), ...(S.PROBE_SCENES || [])];
      S.BENCH_SCENES.splice(0, S.BENCH_SCENES.length, ...window.__allScenes.filter((s) => s.id === id).map((s) => ({ ...s, seconds: 3 })));
      window.__arr.phase = () => { const b = window.__pilot.bench, r = b && b.runner; return r ? r.phase : ''; };
      window.__pilot.runBenchmark();
    }, id), SECONDS, async () => {
      await p.waitForFunction(() => window.__pilot.bench && window.__pilot.bench.report, null, { timeout: 600000, polling: 250 }).catch(() => {});
    }));
    await p.evaluate(() => { window.__arr.phase = null; const b = window.__pilot.bench; try { if (b && b.close) b.close(); } catch { /* fine */ } });
    await p.keyboard.press('Escape').catch(() => {}); await p.waitForTimeout(800);
    await p.evaluate(() => { const b = window.__pilot.bench; if (b && b.report && b.dismiss) b.dismiss(); }).catch(() => {});
  }
}

for (const s of ONLY) {
  try {
    if (s.startsWith('bench:')) await bench(s.slice(6));
    else if (SCEN[s]) await SCEN[s]();
    else console.log(`no arrival ${s}`);
  } catch (e) { console.log(`${s}: failed: ${e.message.split('\n')[0]}`); report.arrivals.push({ arrival: s, error: e.message.split('\n')[0] }); }
}
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(report, null, 1));
await browser.close();
srv.close();
