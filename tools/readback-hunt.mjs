// The readback hunt (docs/gpu-everything/readback-hunt.md): the real game (index.html, renderer=gpu&gpuframe=1, the card path) played through a few scenes with every API that
// can bring something back from the card or make the page wait for it wrapped (tools/readback-hunt-lib.mjs huntProbe), each call's site counted, inside the game's frame and
// outside it; the page's console and the browser's own log (GL driver messages: "GPU stall due to ReadPixels") kept beside them.
//
//   node tools/readback-hunt.mjs [--only climb,station,descent,galaxy] [--secs 60] [--realgpu] [--json out.json] [--strict] [--trace 12]
//     climb    Mavis 1102's deep air: the ship hung at -30 km, nose up 70 degrees, W and Space held, the boost tapped whenever ready (tools/climb-probe.mjs's climb)
//     station  a station approach: the ship 3 km out on the station's axis, drifting in at 120 m/s
//     descent  Earth: the ship at 25 km diving 30 degrees under the horizon at 1.2 km/s
//     galaxy   the galaxy map open over open flight
//     --trace N  also a Chrome trace of each scene's first N seconds: the browser's own ReadPixels and readbacks (a copy of the card's canvas into a canvas the browser keeps
//                on the processor, a getImageData of one it keeps on the card: nothing in the page sees those) and its command buffer's waits, per frame; and the browser's GPU
//                feature status (whether 2D canvases are on the card: where they are not, every drawImage of the card's canvas into one is a ReadPixels)
//     --strict  exit 1 when any scene's frames made a readback, or waited on the card (getError, finish, a sync, a query), in more than one frame
// SwiftShader by default, every pass of the card taken as on a real one (?gpureal=1 and the ground's, the sea's, the effects' and the track's flags, as tools/gpu-audit.mjs;
// frame times are SwiftShader's, and its 2D canvases are the processor's, so each copy of the card's canvas into one is a ReadPixels here); --realgpu: the machine's Chrome on its card (tools/browser-launch.mjs).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { huntProbe, huntLines, huntOffenders } from './readback-hunt-lib.mjs';
import { loadData } from './node-data.mjs';
import { mavisEntry } from '../src/space/authored.js';
import { MW1_SEED } from '../src/space/world.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const TRACE = +opt('--trace', 0);
const ONLY = opt('--only', 'climb,station,descent,galaxy').split(',').filter(Boolean), SECS = +opt('--secs', 60), REAL = realGpu(args), JSON_OUT = opt('--json', null), STRICT = args.includes('--strict');
const MAVIS = mavisEntry(MW1_SEED, loadData().space);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const lo = launchOptions(REAL);
const browser = await chromium.launch({ ...lo, args: [...lo.args, '--enable-logging=stderr', '--v=0', '--autoplay-policy=no-user-gesture-required'] });
// (the browser's own log: the GPU process's driver messages land here, not in the page's console)
const gpuLog = [];
try { const pr = browser.process && browser.process(); if (pr && pr.stderr) pr.stderr.on('data', (d) => { for (const l of String(d).split('\n')) if (/stall|ReadPixels|GL Driver|performance warning|GL_INVALID|CONTEXT_LOST/i.test(l) && gpuLog.length < 500) gpuLog.push(l.slice(0, 300)); }); } catch { /* no process handle (connected over CDP) */ }
const base = `http://127.0.0.1:${srv.address().port}`;
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function open(system) {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
  await ctx.addInitScript(huntProbe);
  const p = await ctx.newPage();
  p.setDefaultTimeout(600000);
  p.console = []; p.timeline = [];
  p.on('pageerror', (e) => { p.console.push(`pageerror: ${e.message.slice(0, 200)}`); });
  p.on('console', (m) => { const t = m.text(); if ((m.type() === 'error' || m.type() === 'warning' || /stall|ReadPixels|GL Driver|WebGL/i.test(t)) && p.console.length < 300) p.console.push(`${m.type()}: ${t.slice(0, 300)}`); });
  await p.goto(`${base}/?skipmenu=1&system=${encodeURIComponent(system)}&renderer=gpu&gpuframe=1${REAL ? '' : '&gpuground=1&gpusea=1&gpufx=1&gputrack=1&gpureal=1'}&credits=250000`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.waitForFunction((id) => window.__pilot.session.systemId === id, system, { timeout: 300000 }).catch(() => {});
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 300000 }).catch(() => console.log('the card frame did not come on'));
  await sleep(1500);
  await p.keyboard.press('x');
  return p;
}
const held = new Set();
async function hold(p, keys) { const want = new Set(keys); for (const k of [...held]) if (!want.has(k)) { await p.keyboard.up(k); held.delete(k); } for (const k of want) if (!held.has(k)) { await p.keyboard.down(k); held.add(k); } }

/** The ship over a body (id): alt km up at lat/lon, the nose pitched (rad, + up) toward the north, moving along the nose at spd km/s. */
const putOver = (p, q) => p.evaluate(async (q) => {
  const W = await import('/src/flight/world3d.js'), V = W.v3, pl = window.__pilot, s = pl.session, sh = s.ship, b = s.scene.byId[q.body];
  s.noEncounters = true;
  if (s.fcam) pl.leaveFreeCam();
  if (pl.flying !== 'ship') pl.takeHelm();
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; s.inside = false; s.look = null;
  const n = W.atLatLon(b, q.lat, q.lon), ax = b.basis[2], north = V.norm(V.sub(ax, V.mul(n, V.dot(ax, n))));
  const f = V.norm(V.add(V.mul(north, Math.cos(q.pitch)), V.mul(n, Math.sin(q.pitch)))), r = V.norm(V.cross(f, n)), u = V.cross(r, f);
  sh.fr = { kind: 'spin', id: b.id }; sh.p = V.mul(n, b.R + q.alt); sh.v = V.mul(f, q.spd || 0); sh.sc = 0; sh.mode = 'normal'; sh.gear = false; sh.throttle = 0; sh.faOff = false; sh.hatch = false;
  sh.f = f; sh.r = r; sh.u = u;
  pl.dev.setView('ship', q.view || 'chase');
}, q);

/** The counting started (and the browser's trace of the first seconds, with --trace, alongside the scene's own steps). */
async function startCounting(p) {
  await p.evaluate(() => window.__hunt.start());
  if (p.traceAt) { p.tracing = traced(p, p.traceAt).catch((e) => ({ error: e.message.slice(0, 120) })); p.traceAt = 0; }
}

const SCENES = {
  climb: {
    system: MAVIS.id,
    async run(p) {
      await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
      await putOver(p, { body: MAVIS.body, lat: 0.2, lon: 1.4, alt: -30, pitch: 70 * Math.PI / 180, spd: 0 });
      await sleep(1500);
      await startCounting(p);
      await hold(p, ['w', ' ']);
      const t0 = Date.now();
      while (Date.now() - t0 < SECS * 1000) {
        await sleep(1000);
        const b = await p.evaluate(() => +(window.__pilot.session.ship.boostT || 0)).catch(() => 1);
        if (!(b > 0)) await p.keyboard.press('Tab').catch(() => {});
        const st = await SCENES.climb.state(p).catch(() => null), ms = await p.evaluate(() => Math.round(performance.now() - window.__hunt.t0)).catch(() => 0);
        if (st) { p.timeline.push({ ms, ...st }); if (p.timeline.length % 30 === 0) console.log(`  ${Math.round(ms / 1000)} s: ${JSON.stringify(st)}`); }
        if (st && st.altKm > 105) break;
      }
      await hold(p, []);
    },
    state: (p) => p.evaluate(async (id) => { const W = await import('/src/flight/world3d.js'), s = window.__pilot.session, sh = s.ship, b = s.scene.byId[id]; return { altKm: +(W.v3.len(sh.p) - b.R).toFixed(1), bar: sh.air && +sh.air.bar.toFixed(2), spd: Math.round(W.v3.len(sh.v) * 1000) }; }, MAVIS.body),
  },
  station: {
    system: 'mw1:0.-1.-1.4',
    async run(p) {
      await p.evaluate(async () => {
        const C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sh = s.ship;
        if (s.fcam) pl.leaveFreeCam();
        if (pl.flying !== 'ship') pl.takeHelm();
        const q = C.ortho([-1, 0, 0], [0, 0, 1]);
        s.noEncounters = true; sh.dock = null; sh.atSpire = null; s.inside = false; s.look = null;
        sh.mode = 'normal'; sh.fr = { kind: 'station' }; sh.p = [3, 0, 0]; sh.f = q.f; sh.r = q.r; sh.u = q.u; sh.v = [-0.12, 0, 0]; sh.gear = false; sh.throttle = 0;
        pl.dev.setView('ship', 'chase');
      });
      await sleep(1500);
      await startCounting(p);
      await sleep(SECS * 1000);
    },
    state: (p) => p.evaluate(() => { const sh = window.__pilot.session.ship; return { fr: sh.fr.kind, p: sh.p.map((x) => +x.toFixed(2)), mode: sh.mode }; }),
  },
  descent: {
    system: 'real:sol',
    async run(p) {
      await putOver(p, { body: 'earth', lat: 0.6, lon: 0.3, alt: 25, pitch: -0.5, spd: 1.2 });
      await sleep(1500);
      await startCounting(p);
      await hold(p, ['w']);
      await sleep(SECS * 1000);
      await hold(p, []);
    },
    state: (p) => p.evaluate(async () => { const W = await import('/src/flight/world3d.js'), s = window.__pilot.session, sh = s.ship, b = s.scene.byId.earth; return { altKm: sh.fr.id === 'earth' ? +(W.v3.len(sh.p) - b.R).toFixed(2) : null, mode: sh.mode }; }),
  },
  galaxy: {
    system: 'mw1:0.-1.-1.4',
    async run(p) {
      await p.evaluate(() => { const pl = window.__pilot; if (pl.session.fcam) pl.leaveFreeCam(); if (pl.flying !== 'ship') pl.takeHelm(); });
      await sleep(500);
      await p.evaluate(() => window.__pilot.press('3'));
      await sleep(3000);
      await startCounting(p);
      // (the map turned and zoomed a little, as a player does)
      const t0 = Date.now();
      while (Date.now() - t0 < SECS * 1000) { await hold(p, ['ArrowLeft']); await sleep(1500); await hold(p, ['ArrowUp']); await sleep(1500); await hold(p, []); await sleep(500); }
    },
    state: (p) => p.evaluate(() => ({ panel: window.__pilot.panel && window.__pilot.panel.kind })),
  },
};

const results = [];
let page = null, sys = null;
/** The browser's GPU feature status (CDP SystemInfo.getInfo: what chrome://gpu shows; '2d_canvas' says whether 2D canvases are on the card), as 'name: status' lines. */
async function gpuStatus() {
  try {
    const cdp = await browser.newBrowserCDPSession(), info = await cdp.send('SystemInfo.getInfo'), fs = (info.gpu && info.gpu.featureStatus) || {};
    const dev = info.gpu && info.gpu.devices && info.gpu.devices[0];
    return [`device: ${dev ? `${dev.vendorString || dev.vendorId} ${dev.deviceString || dev.deviceId}` : '?'}`, ...Object.entries(fs).filter(([k]) => /canvas|webgl|raster|compositing|gpu_compositing|skia/i.test(k)).map(([k, v]) => `${k}: ${v}`)];
  } catch (e) { return [`no GPU info: ${e.message.slice(0, 100)}`]; }
}
/** The browser's own readbacks and waits over secs of a page: { frames, readPixels, readbacks, waits, perFrame, names }. */
async function traced(p, secs) {
  const f0 = await p.evaluate(() => window.__hunt.frames);
  await browser.startTracing(p, { categories: ['gpu', 'disabled-by-default-gpu.decoder', 'skia', 'blink'] });
  await sleep(secs * 1000);
  const buf = await browser.stopTracing(), f1 = await p.evaluate(() => window.__hunt.frames);
  const names = {};
  let rp = 0, rb = 0, wt = 0;
  for (const e of JSON.parse(buf.toString()).traceEvents || []) {
    if (e.ph === 'E') continue;
    const n = e.name || '';
    if (n === 'GLES2::ReadPixels') rp++;
    else if (/readback|ReadbackImagePixels|readPixels/i.test(n) && !/kReadPixels/.test(n)) rb++;
    else if (/^CommandBufferHelper::Finish$|^ImplementationBase::WaitForCmd$/.test(n)) wt++;
    else continue;
    names[n] = (names[n] || 0) + 1;
  }
  const frames = f1 - f0;
  return { frames, readPixels: rp, readbacks: rb, waits: wt, perFrame: frames ? { readPixels: +(rp / frames).toFixed(2), readbacks: +(rb / frames).toFixed(2), waits: +(wt / frames).toFixed(2) } : null, names };
}
const status = TRACE ? await gpuStatus() : null;
if (status) { console.log('the browser\'s GPU features:'); for (const l of status) console.log(`  ${l}`); }
try {
  for (const id of ONLY) {
    const S = SCENES[id];
    if (!S) { console.log(`no scene ${id}`); continue; }
    if (S.system !== sys || !page) { if (page) await page.context().close(); page = await open(S.system); sys = S.system; }
    const g0 = gpuLog.length, c0 = page.console.length, t0 = Date.now();
    try {
      if (TRACE) page.traceAt = TRACE; // (the scene's first seconds traced once its counting starts: startCounting)
      await S.run(page);
      const tl = page.timeline.splice(0), rep = await page.evaluate(() => window.__hunt.stop()), state = await S.state(page).catch((e) => ({ error: e.message.slice(0, 100) }));
      // (the game's own account of its last frame: what it counted, and what brought the frame back to the processor)
      const game = await page.evaluate(() => { try { const g = window.__pilot.dev.stats().gpuFrame; return g ? { readbacks: g.readbacks, readPixels: g.readPixels, uploads: g.uploads, pictures: g.pictures, sent: g.sentPictures, syncs: g.syncs, waits: g.waits, glErrors: g.glErrors, strays: g.strays, tail: g.tail } : null; } catch (e) { return { error: e.message }; } }).catch(() => null);
      console.log(`  the game's last frame: ${JSON.stringify(game)}`);
      const off = huntOffenders(rep, { minFrames: 2 });
      const tr = page.tracing ? await page.tracing : null; page.tracing = null;
      if (tr) console.log(`  browser trace over ${tr.frames} frames: ${tr.readPixels} GLES2::ReadPixels (${tr.perFrame && tr.perFrame.readPixels} a frame), ${tr.readbacks} other readbacks, ${tr.waits} command buffer waits; ${JSON.stringify(tr.names)}`);
      results.push({ id, wallS: Math.round((Date.now() - t0) / 1000), state, game, trace: tr, ...rep, offenders: off.length, timeline: tl, console: page.console.slice(c0), gpuLog: gpuLog.slice(g0) });
      console.log(`\n== ${id}: ${rep.frames} frames, ${rep.framesWithReadback} with a readback, ${rep.framesWithStall} with a sync query; ${off.length} offending sites; ${JSON.stringify(state)}`);
      const at = (ms) => { const r = tl.find((x) => x.ms >= ms); return r ? ` (first at ${Math.round(ms / 1000)} s, ${JSON.stringify(r)})` : ''; };
      huntLines(rep, 45).forEach((l, i) => console.log(l + (tl.length && rep.rows[i].frames < rep.frames * 0.5 ? at(rep.rows[i].firstAt) : '')));
      for (const l of page.console.slice(c0).slice(0, 20)) console.log(`  console ${l}`);
      for (const l of gpuLog.slice(g0).slice(0, 20)) console.log(`  browser ${l}`);
    } catch (e) {
      results.push({ id, error: e.message.split('\n')[0] });
      console.log(`${id}: NOT RUN (${e.message.split('\n')[0]})`);
      await page.context().close().catch(() => {}); page = null;
    }
  }
} finally { await browser.close().catch(() => {}); srv.close(); }
const bad = results.filter((r) => r.offenders > 0 || r.error);
if (status) results.unshift({ id: 'gpu-features', status });
const line = `READBACK HUNT: ${bad.length ? 'FAIL' : 'PASS'} (${results.length} scenes, ${results.reduce((s, r) => s + (r.frames || 0), 0)} frames)${bad.length ? `; offending: ${bad.map((r) => r.id).join(', ')}` : ''}${REAL ? '' : ' [SwiftShader]'}`;
console.log('\n' + line);
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ card: REAL ? 'real GPU' : 'SwiftShader', when: new Date().toISOString(), summary: line, scenes: results }, null, 1) + '\n');
process.exit(STRICT && bad.length ? 1 : 0);
