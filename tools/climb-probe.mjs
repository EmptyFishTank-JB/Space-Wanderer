// The climb out of Mavis 1102's storm deck, quick (the end of tools/mavis-playtest.mjs's clouds step without the hour's dive): the ship hung at
// -30 km under the 1 bar level where the clouds step is played, the nose up 70 degrees by the arrows, then W and Space held (the throttle full,
// the up thrusters) to 45 km, the way the step climbs. Each second: the flight (height, pressure, climb rate, hull), the page's JS heap and its
// Web Audio (tools/audio-probe.mjs: the nodes alive, the param calls, every non-finite value), the browser's memory; a page crash and the
// browser's own log (the AudioContext's error) are caught. The rows go to --out (default: the system's temp folder).
//
//   node tools/climb-probe.mjs [--realgpu] [--renderer gpu|cpu] [--from -30] [--to 45] [--max-min 25] [--out file.json] [--boost]
//     --audio-hz N   the flight sound's per-frame calls (update, redline, city) made N more times a second with each frame's own arguments, as an
//                    uncapped card's frame rate makes them (SwiftShader draws about 10 frames a second; the owner's card hundreds)
//     --boost   tap the boost (Tab, the ship's boost binding) each time it's ready, as hard a climb as the ship has
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { loadData } from './node-data.mjs';
import { mavisEntry } from '../src/space/authored.js';
import { MW1_SEED } from '../src/space/world.js';
import { AUDIO_PROBE_INIT, WRAP_SOUND, readAudioProbe, audioProbeSummary } from './audio-probe.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, flag = (n) => args.includes(n);
const HZ = +opt('--audio-hz', 0); // (the game's per-frame flight sound called this many extra times a second, with the frame's own arguments: a fast card's frame rate)
const REAL = realGpu(args), RENDERER = opt('--renderer', 'gpu'), FROM = +opt('--from', -30), TO = +opt('--to', 45), MAXMIN = +opt('--max-min', 25), BOOST = flag('--boost');
const OUT = path.resolve(opt('--out', path.join(os.tmpdir(), `climb-probe-${Date.now()}.json`)));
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
const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });
await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
await ctx.addInitScript(AUDIO_PROBE_INIT);
const p = await ctx.newPage();
const out = { card: REAL ? 'real GPU' : 'SwiftShader (software)', renderer: RENDERER, from: FROM, to: TO, boost: BOOST, rows: [], console: [], crashed: null };
let crashed = false;
p.on('crash', () => { crashed = true; out.crashed = { at: new Date().toISOString(), row: out.rows.length }; console.log('PAGE CRASHED'); });
p.on('pageerror', (e) => { out.console.push({ type: 'pageerror', text: e.message.slice(0, 300) }); console.log('page error:', e.message.slice(0, 200)); });
p.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || m.type() === 'warning' || /AudioContext|WebAudio/i.test(t)) { if (out.console.length < 400) out.console.push({ type: m.type(), text: t.slice(0, 300) }); if (m.type() === 'error' || /AudioContext/.test(t)) console.log(`console ${m.type()}:`, t.slice(0, 200)); } });
/** The resident memory (MB) of this tool's browser processes, by kind. */
function browserRss() {
  if (process.platform === 'win32') return null; // (no ps -o on Windows: the heap reading from CDP still works)
  try {
    const rows = execSync('ps -eo pid=,ppid=,rss=,args=').toString().trim().split('\n').map((l) => l.trim().split(/\s+/)).map((r) => ({ pid: +r[0], ppid: +r[1], rss: +r[2], type: (r.slice(3).join(' ').match(/--type=([a-z-]+)/) || [])[1] || 'browser', util: (r.slice(3).join(' ').match(/--utility-sub-type=([a-zA-Z.]+)/) || [])[1] }));
    const mine = new Set([process.pid]); let grew = true; while (grew) { grew = false; for (const r of rows) if (!mine.has(r.pid) && mine.has(r.ppid)) { mine.add(r.pid); grew = true; } }
    const by = {}; for (const r of rows) if (mine.has(r.pid)) { const k = r.util ? r.util.split('.').pop() : r.type; by[k] = Math.round((by[k] || 0) + r.rss / 1024); }
    return by;
  } catch { return null; }
}
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const held = new Set();
async function hold(keys) { const want = new Set(keys); for (const k of [...held]) if (!want.has(k)) { await p.keyboard.up(k); held.delete(k); } for (const k of want) if (!held.has(k)) { await p.keyboard.down(k); held.add(k); } }

try {
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${encodeURIComponent(MAVIS.id)}&${RENDERER === 'cpu' ? 'renderer=cpu' : 'renderer=gpu&gpuframe=1'}&credits=250000`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.waitForFunction((id) => window.__pilot.session.systemId === id, MAVIS.id, { timeout: 300000 });
  await sleep(1500);
  await p.keyboard.press('x'); // (a key: the browser lets the game's sound start)
  await p.waitForFunction(() => window.__pilot.sound && window.__pilot.sound.ctx, null, { timeout: 30000 }).catch(() => console.log('note: no sound context'));
  console.log('sound wrapped:', await p.evaluate(WRAP_SOUND));
  await p.evaluate(async ([BODY, alt]) => {
    const W = await import('/src/flight/world3d.js'), V = W.v3, pl = window.__pilot, s = pl.session, sh = s.ship, b = s.scene.byId[BODY];
    s.noEncounters = true;
    pl.devOcean({ mode: 'ground' });
    const n = W.atLatLon(b, 0.2, 1.4), ax = b.basis[2], north = V.norm(V.sub(ax, V.mul(n, V.dot(ax, n))));
    sh.fr = { kind: 'spin', id: b.id }; sh.p = V.mul(n, b.R + alt); sh.v = [0, 0, 0]; sh.sc = 0; sh.mode = 'normal'; sh.gear = false; sh.throttle = 0; sh.faOff = false; sh.hatch = false;
    sh.f = north; sh.r = V.norm(V.cross(north, n)); sh.u = n;
    window.__climb = { body: b, V };
  }, [MAVIS.body, FROM]);
  const st = () => p.evaluate(() => {
    const { body: b, V } = window.__climb, s = window.__pilot.session, sh = s.ship, out = { t: +s.t.toFixed(1), mode: sh.mode, hull: sh.hull, throttle: +(sh.throttle || 0).toFixed(2), boostT: +(sh.boostT || 0).toFixed(2), heat: +(sh.heat || 0).toFixed(2), rl: sh.redline ? { on: !!sh.redline.on, tumble: !!sh.redline.tumble } : null };
    if (sh.fr.kind === 'spin' && sh.fr.id === b.id) {
      out.altKm = +(V.len(sh.p) - b.R).toFixed(2); out.bar = sh.air ? +sh.air.bar.toFixed(3) : null; out.windMS = sh.air ? Math.round(sh.air.windMS) : null; out.storm = sh.air ? +(sh.air.storm || 0).toFixed(2) : null;
      out.vz = Math.round(V.dot(sh.v, V.norm(sh.p)) * 1000); out.spd = Math.round(V.len(sh.v) * 1000);
      out.pitch = Math.round((Math.asin(Math.max(-1, Math.min(1, V.dot(sh.f, V.norm(sh.p))))) * 180) / Math.PI);
    }
    return out;
  });
  if (HZ > 0) await p.evaluate((hz) => {
    const s = window.__pilot.sound, last = {};
    for (const m of ['update', 'redline', 'city']) { const f = s[m]; s[m] = function (...a) { last[m] = a; return f.apply(this, a); }; s[m].real = f; }
    let owe = 0, t = performance.now();
    setInterval(() => {
      const now = performance.now(); owe += ((now - t) / 1000) * hz; t = now;
      for (; owe >= 1; owe--) for (const m of ['update', 'redline', 'city']) if (last[m]) s[m].real.apply(s, last[m]);
    }, 4);
  }, HZ);
  await sleep(1500);
  // the nose up by the arrows
  for (let i = 0, s = await st(); i < 200 && s.pitch != null && Math.abs(s.pitch - 70) > 4; i++, s = await st()) { await hold([s.pitch > 70 ? 'ArrowDown' : 'ArrowUp']); await sleep(Math.min(300, Math.abs(s.pitch - 70) * 12)); await hold([]); }
  await readAudioProbe(p);
  await hold(['w', ' ']);
  const t0 = Date.now();
  while (!crashed && Date.now() - t0 < MAXMIN * 60000) {
    await sleep(1000);
    if (crashed) break;
    const s = await st().catch(() => null), a = await readAudioProbe(p).catch(() => null);
    if (!s) break;
    if (BOOST && !(s.boostT > 0)) { await p.keyboard.press('Tab').catch(() => {}); }
    const row = { wall: Math.round((Date.now() - t0) / 1000), ...s, audio: a, rss: browserRss() };
    out.rows.push(row);
    console.log(`${String(row.wall).padStart(4)} s  ${s.altKm ?? '-'} km ${s.bar ?? '-'} bar vz ${s.vz} spd ${s.spd} hull ${s.hull} | heap ${a && a.heapMB} MB nodes ${a && a.liveNodes} src ${a && a.liveSources} fps ${a && a.perS && a.perS.fps} bufMB/s ${a && a.perS && a.perS.bufferMB} conv ${a && a.convolverSets} made/s ${a && a.perS && a.perS.created} params/s ${a && a.perS && a.perS.params} nonfinite ${a && a.nonFinite} range ${a && a.outOfRange} errs ${a && a.errors} ${a && a.ctxState} plays ${a && JSON.stringify(a.playsSince || {})} | rss ${JSON.stringify(row.rss)}`);
    if (s.altKm == null || s.altKm > TO) break;
  }
  await hold([]).catch(() => {});
  out.summary = crashed ? null : await audioProbeSummary(p).catch(() => null);
} catch (e) { out.error = String(e.stack || e).split('\n').slice(0, 4).join(' / '); console.log('error:', out.error); }
finally {
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
  console.log(`wrote ${OUT}${crashed ? ' (the page crashed)' : ''}`);
  await browser.close().catch(() => {}); srv.close();
}
