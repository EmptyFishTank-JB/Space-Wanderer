// Arrivals, frame by frame (tools/arrival-lib.mjs's probe): the game from a cold start (the loading screen let finish), then arrivals somewhere new, each one's
// frames timed from its start: the worst frame and the 99th percentile, the frames over 16.7 and 25 ms, the readbacks and links, the bytes uploaded, and the worst
// frame's uploads by site (and with --profile its hot functions, the DevTools protocol's CPU profile). Each arrival is made twice (`second`: the same place again,
// what a player returning there sees).
//   map        the galaxy map opened in flight (the game's own key, 3), shut and opened again
//   (the order matters: the jump leaves Sol, so it goes last)
//   jump       a jump into another system (the navigation list's target, J, the tunnel, the switch: continuum.js commitArrival), frames from the switch
//   drop       supercruise toward a world, dropped near it and the descent toward the ground (the scene's frames from the drop on)
//   dock       a station approach and docking (the ship put on the approach, the docking computer brings it in)
//   bench:<id> one of the benchmark's scenes as tools/first-use-probe.mjs enters it (galaxy-map, terrain-descent-dry, giant-air, drum-approach)
//   node tools/arrival-sequence.mjs [--only map,jump,drop,dock,bench:galaxy-map,...] [--seconds 4] [--drop-seconds 30] [--profile] [--draws] [--json out.json] [--realgpu]\n// --root <checkout>: serve another tree (a worktree of main: the before numbers)
// --draws: the worst frame's draws by site (calls, megapixels of viewport), for the card's one-time passes
// Here: SwiftShader with ?gpureal=1 (every pass of a real card): the times are SwiftShader's; --realgpu runs the machine's installed Chrome on its card.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { arrivalProbe, windowStats, uploadSites, profileWindow, drawSites } from './arrival-lib.mjs';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const ROOT = path.resolve(opt('--root', path.join(path.dirname(fileURLToPath(import.meta.url)), '..'))); // (--root: another checkout served, the before numbers from main's tree)
const ONLY = opt('--only', 'map,dock,drop,jump').split(','), SECONDS = Number(opt('--seconds', 4)), PROFILE = args.includes('--profile'), JSON_OUT = opt('--json', ''), REAL = realGpu(args);
const DROP_S = Number(opt('--drop-seconds', 30)); // (the glide's frames measured: its first 30 s, the descent; the whole glide with a larger number)
const QUERY = [opt('--query', ''), args.includes('--draws') ? 'arrdraws=1' : ''].filter(Boolean).join('&');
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
/** One arrival measured: `go` starts it (in the page), then `secs` seconds of frames under `name` (or until `after` resolves); `pick` keeps the frames of the arrival itself (default: all of them). */
async function measure(name, go, secs = SECONDS, after = null, pick = null) {
  await label(`pre:${name}`);
  const prof = await profiled(async () => {
    await label(name);
    await go();
    await p.waitForTimeout(secs * 1000);
    if (after) await after();
  });
  await label('between');
  const all = await frames(name), fr = pick ? pick(all) : all;
  const st = windowStats(fr), w = fr[st.worstIndex];
  const out = { arrival: name, ...st, first: fr.slice(0, 8).map((f) => +f.ms.toFixed(1)), worstSites: w ? uploadSites(w) : [], ...(w && w.draws ? { worstDraws: drawSites(w), nextDraws: fr[st.worstIndex + 3] ? drawSites(fr[st.worstIndex + 3], 4) : [] } : {}) };
  if (prof && w) out.hot = profileWindow(prof.profile, prof.offset, w.at, w.at + w.ms);
  if (prof && fr.length > 12) out.hotLate = profileWindow(prof.profile, prof.offset, fr[10].at, fr[fr.length - 1].at + fr[fr.length - 1].ms); // (the frames after the arrival's first ten: what the steady frames spend)
  if (prof && fr.length) { const e = fr[Math.min(4, fr.length - 1)]; out.hotStart = profileWindow(prof.profile, prof.offset, fr[0].at, e.at + e.ms); } // (the first five frames together: the arrival's own work, whatever frame it fell in)
  console.log(JSON.stringify(out));
  return out;
}

const press = (k) => p.evaluate((k) => window.__pilot.press(k), k);
const report = { card: REAL ? 'real GPU' : 'SwiftShader (software)', arrivals: [] };
const atHelm = () => p.evaluate(() => { const P = window.__pilot; if (P.flying !== 'ship') P.takeHelm(); const S = P.session; S.comms.length = 0; S.noEncounters = true; });

/** The game's state each frame, for picking an arrival's frames: the system, the ship's mode, the jump's phase. */
const statePhase = () => p.evaluate(() => { window.__arr.phase = () => { const S = window.__pilot.session, sh = S.ship; return `${S.systemId}|${sh.mode}|${S.jump ? S.jump.phase : '-'}|${S.ap || '-'}`; }; });
const until = async (fn, ms, arg) => p.waitForFunction(fn, arg, { timeout: ms, polling: 250 }).then(() => true).catch(() => false);
/** The frames from the first one whose phase passes `test`, for `secs` seconds of the page's clock. */
const fromFirst = (test, secs) => (all) => { const i = all.findIndex((f) => test(f.phase || '')); if (i < 0) return []; const t = all[i].at; return all.slice(i).filter((f) => f.at - t <= secs * 1000); };

const SCEN = {
  /**
   * A jump into another system: the game's own trip (pilot.continuum.go: the tunnel, the destination staged in it, the switch), to a system 7 to 15 ly off that has a station,
   * the frames from the switch on. Then back to Sol and in again (second: the same place again).
   */
  async jump() {
    await atHelm(); await statePhase();
    const to = await p.evaluate(async () => {
      const G = await import('/src/space/galaxy.js'), Pt = await import('/src/space/ports.js'), S = window.__pilot.session, here = S.scene.sys.pos;
      const sp = window.__pilot.renderer && window.__spaceData;
      const data = sp || (await (await fetch('/data/space.json')).json());
      const ns = G.neighbors(S.seed, here, 15, data).filter((n) => { const d = Math.hypot(...n.pos.map((v, i) => v - here[i])); return d > 7 && Pt.inhabited(S.seed, n) && Pt.stationIn && Pt.stationIn(S.seed, n.id, data); });
      return ns.length ? ns[0].id : null;
    });
    if (!to) throw new Error('no settled system 7 to 15 ly from Sol');
    for (const [pass, dest] of [['first', to], ['back', 'real:sol'], ['second', to]]) {
      const from = await p.evaluate(() => window.__pilot.session.systemId);
      const r = await measure(`jump:${pass}`, () => p.evaluate((id) => { window.__pilot.session.comms.length = 0; window.__pilot.continuum.hold(null); return window.__pilot.continuum.go(id); }, dest), 0,
        async () => { await until((id) => window.__pilot.session.systemId === id && !window.__pilot.session.jump, 600000, dest); await p.waitForTimeout(SECONDS * 1000); },
        fromFirst((ph) => !ph.startsWith(`${from}|`), SECONDS));
      r.to = dest;
      if (pass !== 'back') report.arrivals.push(r);
    }
  },
  /**
   * A supercruise drop to a world and the descent: gravitational cruise from 30,000 km over a mark on Mars, the throttle up, the game's own drop into the glide and the glide
   * down (craft.js glideFrom), the frames from the drop on for DROP_S seconds (--drop-seconds). Second: the same again.
   */
  async drop() {
    await atHelm(); await statePhase();
    for (const pass of ['first', 'second']) {
      const r = await measure(`drop:${pass}`, async () => {
        await p.evaluate(async () => {
          const W = await import('/src/flight/world3d.js'), V = W.v3, pl = window.__pilot, s = pl.session, sh = s.ship, e = s.scene.byId.mars;
          pl.devOcean({ mode: 'ground' });
          const lat = 0.2, lon = 0.6, mk = pl.wp.drop('mars', (lat * 180) / Math.PI, (lon * 180) / Math.PI, 'ARRIVAL');
          const nw = W.fromBody(e, W.atLatLon(e, lat, lon)), P = V.add(e.c, V.mul(nw, e.R + 30000)), f = V.norm(V.sub(e.c, P)), r = V.norm(V.cross(f, [0, 0, 1]));
          Object.assign(sh, { fr: { kind: 'star' }, p: P, v: [0, 0, 0], sc: 300, mode: 'gravity', gear: false, f, r, u: V.cross(r, f), throttle: 1, dock: null });
          pl.setTarget(mk.id);
        });
        await p.keyboard.down('w'); await p.waitForTimeout(2500); await p.keyboard.up('w');
      }, 0, async () => {
        await until(() => window.__pilot.session.ship.mode === 'glide', 300000);
        await until(() => window.__pilot.session.ship.mode !== 'glide', DROP_S * 1000);
      }, fromFirst((ph) => /\|(glide|normal)\|/.test(ph), DROP_S));
      report.arrivals.push(r);
      await p.evaluate(() => { const sh = window.__pilot.session.ship; sh.mode = 'normal'; sh.sc = 0; });
    }
  },
  /** A station approach and docking: the ship 7 km off the system's station, nose on it, docking asked for (B): the docking computer brings it in. Frames until docked (or SECONDS * 8). Second: undocked, out again and in. */
  async dock() {
    await atHelm(); await statePhase();
    for (const pass of ['first', 'second']) {
      const r = await measure(`dock:${pass}`, async () => {
        await p.evaluate(async () => {
          const W = await import('/src/flight/world3d.js'), V = W.v3, pl = window.__pilot, s = pl.session, sh = s.ship, st = s.scene.station;
          const off = V.norm(V.add(V.norm(V.mul(st.c, -1)), [0.2, 0.3, 0.1])), P = V.add(st.c, V.mul(off, 7)), f = V.norm(V.sub(st.c, P)), r = V.norm(V.cross(f, [0, 0, 1]));
          Object.assign(sh, { fr: { kind: 'star' }, p: P, v: [0, 0, 0], sc: 0, mode: 'normal', gear: false, f, r, u: V.cross(r, f), throttle: 0, dock: null, apOff: false });
          s.target = 'station';
        });
        await p.waitForTimeout(300);
        await press('b');
      }, 0, async () => { await until(() => window.__pilot.session.ship.mode === 'docked', SECONDS * 8000); }, null);
      report.arrivals.push(r);
      await p.evaluate(() => { const pl = window.__pilot; if (pl.session.ship.mode === 'docked') pl.takeHelm(); });
    }
  },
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
    }, (all) => all.filter((f) => f.phase === 'warmup' || f.phase === 'measure')));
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
