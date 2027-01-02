// The "golden" end-to-end run: a scripted, repeatable slice of the real game (index.html in headless Chromium, the keys through the browser's own keyboard,
// the game's own control layer and physics), checked at each step and timed at each step. See docs/golden/README.md and docs/DECISIONS.md.
//
//   node tools/golden-run.mjs [--renderer gpu|software] [--shots] [--json out.json] [--step <name>] [--viewport 640x360] [--out docs/golden] [--keep-going]
//     --renderer gpu       the card's path with ?gpureal=1 (SwiftShader here is treated as a real card), the default
//     --renderer software  the processor renderer (?renderer=cpu), the legacy fallback
//     --realgpu            the machine's installed Chrome on the real card (tools/browser-launch.mjs; SW_BROWSER, SW_ANGLE)
//     --shots              a screenshot per step, in <out>/<renderer>/
//     --json file          the run's numbers as JSON (default <out>/numbers-<renderer>.json when --shots or --report is given)
//     --step name          the one step (the steps before it are played first, unrecorded: each needs the state the one before leaves)
//     --shortcut           (developing a later step) replace the first four steps (gravitational cruise to landed) with a placement on the ground; never for a report
//     --profile out.cpuprofile   (with --step) a V8 sampling profile (CDP, 0.5 ms) of that step only; rank it with `node tools/profile-summary.mjs out.cpuprofile --frame-only --game`
//     --inspect "expr"   (with --step) after that step, print JSON of the page expression (e.g. "window.__pilot.dev.stats().gpuSea") a few times, a second apart
//     --report             write <out>/README.md's tables (numbers.json is merged from the renderers run so far)
//     --storage JSON       settings put in the page's storage before it loads ({ key: value }; an object value is merged into the key's JSON), e.g. '{"space-wanderer.graphics": {"aa": "taa"}}'
//
// What is scripted and what is not: the ship starts in gravitational cruise over Earth (the system's arrival puts it in gravitational cruise; the start is set up 30,000 km above the
// landing site, the one placement of the run), then every later move is through keys (gravitational cruise, the drop and glide the game does by itself, the gear, the thrusters, the
// role panel, the rover's wheels, the map's entry, B, SHIFT+L, J). The pure parts (step list, frame stats, geometry, key choices) are in tools/golden-steps.mjs.
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0.
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { STEPS, GOLDEN_WORLD, planFor, stepById, frameStats, distanceM, offsetLatLon, turnError, reportTable, numbersOf, detourSide, cardVerdict, cardSummary } from './golden-steps.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, flag = (n) => args.includes(n);
const RENDERER = opt('--renderer', 'gpu'), SHOTS = flag('--shots'), ONLY = opt('--step', ''), VP = opt('--viewport', '640x360').split('x').map(Number), OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'golden')));
const PROFILE = opt('--profile', ''), INSPECT = opt('--inspect', '');
if (PROFILE && !ONLY) { console.log('--profile needs --step <name> (it profiles that one step)'); process.exit(2); }
const SHORTCUT = flag('--shortcut'), JSON_OUT = opt('--json', ''), KEEP_GOING = flag('--keep-going'), VERBOSE = flag('--verbose');
if (!['gpu', 'software'].includes(RENDERER)) { console.log('--renderer gpu|software'); process.exit(2); }
if (ONLY && !stepById(ONLY)) { console.log(`unknown step ${ONLY}; steps: ${STEPS.map((s) => s.id).join(', ')}`); process.exit(2); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(realGpu() ? launchOptions(true) : { args: ['--use-gl=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: VP[0], height: VP[1] } });
await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
// (--storage '{"key": value, ...}': settings put in the page's storage before it loads, e.g. '{"space-wanderer.graphics": {"aa": "taa"}}' (an object is merged into what is there): a run with them)
if (opt('--storage', '')) await ctx.addInitScript((S) => { try { for (const [k, v] of Object.entries(S)) { const was = typeof v === 'object' ? JSON.parse(localStorage.getItem(k) || '{}') : null; localStorage.setItem(k, typeof v === 'object' ? JSON.stringify({ ...was, ...v }) : String(v)); } } catch { /* fine */ } }, JSON.parse(opt('--storage', '{}')));
// The frame's JS-side time (what transfers to a real card): every requestAnimationFrame callback is timed, minus the calls that make the page wait for the card (SwiftShader draws
// inside them, a real card does not): drawImage of the card's canvas, getError, finish, readPixels, ... (the same set tools/scene-perf.mjs leaves out). Kept as window.__gold.js.
await ctx.addInitScript(() => {
  window.__wait = 0; window.__js = []; window.__card = []; window.__fall = [];
  const wrap = (proto, name) => { const f = proto && proto[name]; if (!f) return; proto[name] = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { window.__wait += performance.now() - t; } }; };
  wrap(CanvasRenderingContext2D.prototype, 'drawImage'); wrap(CanvasRenderingContext2D.prototype, 'getImageData');
  if (typeof OffscreenCanvasRenderingContext2D !== 'undefined') { wrap(OffscreenCanvasRenderingContext2D.prototype, 'drawImage'); wrap(OffscreenCanvasRenderingContext2D.prototype, 'getImageData'); }
  for (const P of [typeof WebGL2RenderingContext !== 'undefined' && WebGL2RenderingContext.prototype, typeof WebGLRenderingContext !== 'undefined' && WebGLRenderingContext.prototype]) for (const n of ['readPixels', 'finish', 'getError', 'getSyncParameter', 'clientWaitSync']) wrap(P, n);
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((ts) => { const t0 = performance.now(), w0 = window.__wait; try { cb(ts); } finally { try { const st = window.__pilot && window.__pilot.dev && window.__pilot.dev.stats && window.__pilot.dev.stats(); const gf = st && st.gpuFrame; window.__fall.push(st ? `${window.__pilot.dev.frameOn() ? '' : 'frameOff '}${st.gpuSea && st.gpuSea.ok ? '' : 'sea:' + ((st.gpuSea && st.gpuSea.reason) || 'none') + ' '}${st.gpuGround && st.gpuGround.ok ? '' : 'ground:' + ((st.gpuGround && st.gpuGround.reason) || 'none') + ' '}${gf && gf.readPixels ? 'readPixels:' + gf.readPixels : ''}${gf && gf.syncs && gf.syncs.length ? ' sync:' + gf.syncs.join('|') : ''}`.trim() : '') } catch (e) { window.__fall.push('?'); } window.__js.push(Math.max(0, performance.now() - t0 - (window.__wait - w0))); const g2 = window.__pilot && window.__pilot.dev && window.__pilot.dev.stats && window.__pilot.dev.stats().gpuFrame; window.__card.push(g2 ? [g2.readPixels || 0, g2.pictures || 0, (g2.sentPictures || []).join('+'), (g2.syncs || []).join('|').slice(0, 80)] : null); if (window.__card.length > 200000) window.__card.splice(0, 100000); if (window.__js.length > 200000) window.__js.splice(0, 100000); } });
});
const p = await ctx.newPage();
const pageErrors = [];
// The page's main-thread CPU time (CDP Performance.ThreadTime: the thread's own run time, not the wall time it waited or was preempted for): on a machine whose cores the software card (SwiftShader) shares, wall times of the JS are inflated by it, this is not.
let perfCdp = null;
const threadMs = async () => { try { perfCdp ??= await ctx.newCDPSession(p); if (!perfCdp.on_) { await perfCdp.send('Performance.enable'); perfCdp.on_ = true; } const { metrics } = await perfCdp.send('Performance.getMetrics'); const m = metrics.find((x) => x.name === 'ThreadTime'); return m ? m.value * 1000 : 0; } catch { return 0; } };
p.on('pageerror', (e) => { pageErrors.push(e.message); console.log('page error:', e.message); });
p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); else if (VERBOSE && m.type() === 'warning') console.log('console warning:', m.text().slice(0, 300)); });
p.on('response', (r) => { if (r.status() >= 400) console.log('http', r.status(), r.url().replace(/^http:\/\/127.0.0.1:\d+/, '')); });

const shotDir = path.join(OUT, RENDERER);
const sleep = (ms) => p.waitForTimeout(ms);
const ev = (f, a) => p.evaluate(f, a);
/** Poll `fn` (in node) until it returns truthy, every `every` ms, up to `ms`; returns the last value. */
async function until(fn, ms, every = 150) { const t0 = Date.now(); let v = await fn(); while (!v && Date.now() - t0 < ms) { await sleep(every); v = await fn(); } return v; }
const keyDown = (k) => p.keyboard.down(k), keyUp = (k) => p.keyboard.up(k);
const tap = async (k, hold = 60) => { await p.keyboard.down(k); await sleep(hold); await p.keyboard.up(k); await sleep(30); };
const held = new Set();
/** Hold exactly these keys (releasing the others this script holds): the way a pilot's hands change. */
async function hold(keys) { const want = new Set(keys); for (const k of [...held]) if (!want.has(k)) { await p.keyboard.up(k); held.delete(k); } for (const k of want) if (!held.has(k)) { await p.keyboard.down(k); held.add(k); } }
const releaseAll = () => hold([]);

// ───────── the page's side: state snapshots (read-only) ─────────
async function installProbe() {
  await ev(async ([BODY]) => {
    const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), G = await import('/src/flight/geo.js'), V = W.v3;
    const pl = window.__pilot;
    const g = (window.__gold = { f: [], t: [], ready: true });
    let last = performance.now();
    const tick = (t) => { g.f.push(t - last); g.t.push(t); last = t; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    g.keys = []; window.addEventListener('keydown', (e) => { g.keys.push(`${e.shiftKey ? '+' : ''}${e.key}@${Math.round(performance.now())}`); if (g.keys.length > 12) g.keys.shift(); }, true);
    g.snap = () => {
      const s = pl.session, sh = s.ship, body = s.scene.byId[BODY], rv = s.rover, flying = pl.flying;
      const cur = flying === 'rover' && rv ? rv : sh;
      const out = { flying, mode: sh.mode, type: sh.type, gear: !!sh.gear, target: s.target, msg: sh.msg || null, rover: !!rv, roverKit: sh.roverKit, roverRoof: sh.roverUtility, sc: sh.sc || 0 };
      const info = (c) => {
        const wp = C.toWorld(s.scene, c.fr, c.p), alt = V.len(V.sub(wp, body.c)) - body.R, o = { altKm: alt, frame: c.fr.kind };
        if (c.fr.kind === 'spin' && c.fr.id === BODY) {
          const n = V.norm(c.p), ground = W.relief(body, n), ll = G.latLonOfDir(body, n);
          o.aglM = (V.len(c.p) - body.R - Math.max(0, ground)) * 1000; o.ll = ll; o.vz = c.kind === 'rover' ? 0 : V.dot(c.v, n) * 1000; o.speedMs = c.kind === 'rover' ? Math.abs(c.speedRover || 0) * 1000 : V.len(c.v) * 1000;
          o.up = V.dot(c.u, n); o.thr = c.throttle; o.pitchDeg = (Math.asin(Math.max(-1, Math.min(1, V.dot(c.f, n)))) * 180) / Math.PI; o.wet = !!W.wetAt(body, n); o.p = c.p;
          o.fwdE = null;
        }
        return o;
      };
      out.ship = info(sh); out.craft = cur === sh ? out.ship : info(cur);
      if (rv) out.rv = info(rv);
      out.dist = null;
      const act = pl.wp.active && pl.wp.active();
      out.wp = act ? { id: act.id, name: act.name } : null;
      out.marks = pl.wp.marks().list.map((m) => ({ id: m.id, lat: m.lat, lon: m.lon, name: m.name, body: m.body }));
      out.R = body.R;
      return out;
    };
    // a chosen landing site: sunlit, dry, flat to the eye of the landing gear (relief over a 800 m and a 3 km ring)
    g.findSite = () => {
      const body = pl.session.scene.byId[BODY], Lb = W.toBody(body, V.norm(V.mul(body.c, -1)));
      const tryPt = (n, lo, lim) => {
        if (W.wetAt(body, n)) return false;
        const h0 = W.relief(body, n); if (h0 < lo || h0 > 1.5) return false;
        const east = V.norm(V.cross(body.basis ? body.basis[2] : [0, 1, 0], n)), north = V.cross(n, east);
        for (const [d, l] of [[0.4, lim[0]], [0.8, lim[1]], [3, lim[2]]]) for (let a = 0; a < 8; a++) {
          const t = V.add(V.mul(east, Math.cos(a * 0.785)), V.mul(north, Math.sin(a * 0.785))), q = V.norm(V.add(n, V.mul(t, d / body.R)));
          if (W.wetAt(body, q) || Math.abs(W.relief(body, q) - h0) > l) return false;
        }
        return true;
      };
      // (first the ground with some height to it and a slope the gear can take; failing that, any flat dry ground)
      for (const [lo, lim] of [[0.05, [0.02, 0.04, 0.3]], [0, [0.008, 0.014, 0.12]]]) for (const lat of [0.6, 0.5, 0.7, 0.4, 0.8, 0.3, 0.2, 0.1, 0.9, 0.0, -0.1, -0.2, -0.3, -0.5, -0.6]) for (let k = 0; k < 720; k++) {
        const n = W.atLatLon(body, lat, (k / 720) * 2 * Math.PI);
        if (Math.abs(V.dot(n, Lb) - 0.62) > 0.08) continue;
        if (tryPt(n, lo, lim)) { const ll = G.latLonOfDir(body, n); return { lat: ll.lat, lon: ll.lon }; }
      }
      return null;
    };
    // from a craft (the rover when out), the turn to a lat/lon (degrees): err (rad, + to starboard) and the distance (m) along the ground
    g.toward = (lat, lon) => {
      const s = pl.session, body = s.scene.byId[BODY], c = pl.flying === 'rover' && s.rover ? s.rover : s.ship;
      if (!c.fr || c.fr.kind !== 'spin') return null;
      const n = V.norm(c.p), nm = W.atLatLon(body, (lat * Math.PI) / 180, (lon * Math.PI) / 180);
      const d = V.sub(nm, V.mul(n, V.dot(nm, n))), f = V.sub(c.f, V.mul(n, V.dot(c.f, n))), r = V.sub(c.r, V.mul(n, V.dot(c.r, n)));
      const dm = Math.acos(Math.max(-1, Math.min(1, V.dot(n, nm)))) * body.R * 1000;
      return { err: Math.atan2(V.dot(d, r), V.dot(d, f)), distM: dm, speedMs: c.kind === 'rover' ? (c.speedRover || 0) * 1000 : V.len(c.v) * 1000 };
    };
    g.tryPoint = (lat, lon, flatM) => {
      const body = pl.session.scene.byId[BODY], n = W.atLatLon(body, (lat * Math.PI) / 180, (lon * Math.PI) / 180);
      if (W.wetAt(body, n)) return false;
      const h0 = W.relief(body, n), east = V.norm(V.cross(body.basis ? body.basis[2] : [0, 1, 0], n)), north = V.cross(n, east);
      for (let a = 0; a < 8; a++) { const t = V.add(V.mul(east, Math.cos(a * 0.785)), V.mul(north, Math.sin(a * 0.785))), q = V.norm(V.add(n, V.mul(t, flatM / 1000 / body.R))); if (W.wetAt(body, q) || Math.abs(W.relief(body, q) - h0) > 0.01) return false; }
      return true;
    };
  }, [GOLDEN_WORLD.body]);
}
const snap = () => ev(() => window.__gold.snap());
/** What the HUD showed since the step began (landing and transition feedback: src/flight/landing-feedback.js `seen`): banner ids, the chip's words, the cue and prompt shapes (digits folded to 9), ground-check states. */
const seen = () => ev(() => { const s = window.__pilot.dev.landing.seen; return { banners: [...s.banners], chips: [...s.chips], cues: [...s.cues], prompts: [...s.prompts], scans: [...s.scans] }; });
/** Whether `want` appears in `list` in that order (not necessarily next to each other). */
const inOrder = (list, want) => { let i = 0; for (const x of list) if (x === want[i]) i++; return i === want.length; };

// ───────── the steps ─────────
const state = { site: null, shipLL: null, mark: null, rLog: {} };
const check = (checks, name, ok, value, expect) => { checks.push({ name, ok: !!ok, value: typeof value === 'number' ? Math.round(value * 100) / 100 : value, expect }); return !!ok; };
const WORLD = GOLDEN_WORLD;

// ── SLOT: survey ── the owner's survey module is not built yet, so the step is skipped (STEPS has `skip` on it: tools/golden-steps.mjs).
// When it lands: delete `skip` there and write `STEP_BODIES.survey = async (c) => { ... }` here (after 'deploy': the Beetle is out with the module on),
// asserting on the real game state it changes (what it scans, the data it earns), as the other steps do.
const STEP_BODIES = {
  async 'gravity-cruise'(c) {
    const site = await ev(() => window.__gold.findSite());
    if (!check(c, 'a flat dry sunlit landing site found', site, site && `${site.lat.toFixed(3)}, ${site.lon.toFixed(3)}`, 'found')) return;
    state.site = site;
    // the landing mark: the target the glide comes down to (what the map's mark button makes: pilot.wp.drop)
    const m = await ev(async ([b, site]) => {
      const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), V = W.v3, pl = window.__pilot, s = pl.session, sh = s.ship, e = s.scene.byId[b];
      pl.devOcean({ mode: 'ground' }); // (the ship out of the dock's state: flying)
      const mk = pl.wp.drop(b, site.lat, site.lon, 'LANDING');
      const n = W.atLatLon(e, (site.lat * Math.PI) / 180, (site.lon * Math.PI) / 180), nw = W.fromBody(e, n);
      const P = V.add(e.c, V.mul(nw, e.R + 30000)), f = V.norm(V.sub(e.c, P)), up = [0, 0, 1];
      sh.fr = { kind: 'star' }; sh.p = P; sh.v = [0, 0, 0]; sh.sc = 300; sh.mode = 'gravity'; sh.gear = false;
      const r = V.norm(V.cross(f, up)), u = V.cross(r, f); sh.f = f; sh.r = r; sh.u = u;
      pl.setTarget(mk.id);
      return { id: mk.id };
    }, [WORLD.body, site]);
    state.mark = m.id;
    await sleep(400);
    await hold(['w']); // (the throttle up: gravity drive speed builds)
    const a = await snap();
    check(c, 'the ship is the survey ship', a.type === 'survey', a.type, 'survey');
    check(c, 'mode is gravitational cruise', a.mode === 'gravity', a.mode, 'gravity');
    check(c, 'the landing mark is the target', a.target === m.id, a.target, m.id);
    await sleep(3500);
    const b = await snap();
    check(c, 'speed builds (km/s)', b.sc > a.sc * 1.5 && b.sc > 1000, b.sc, '> 1000');
    check(c, 'the world gets closer (km)', b.ship.altKm < a.ship.altKm - 1000, `${Math.round(a.ship.altKm)} -> ${Math.round(b.ship.altKm)}`, 'falls');
  },
  async drop(c) {
    // gravitational cruise runs itself down to the world's drop altitude, then the game puts it into the glide by itself
    let sawGlide = false, last = null;
    const done = await until(async () => { last = await snap(); if (last.mode === 'glide') sawGlide = true; return last.mode === 'normal' || last.mode === 'landed'; }, 150000, 200);
    await releaseAll();
    check(c, 'the glide began by itself', sawGlide, sawGlide, true);
    check(c, 'the glide ended in normal flight', done && last.mode === 'normal', last.mode, 'normal');
    // (timed out still far out in gravitational cruise, there's no lat/lon under the ship: the check fails cleanly instead of the step throwing)
    const dm = last.ship.ll ? distanceM(last.R, last.ship.ll, { lat: state.site.lat, lon: state.site.lon }) : null;
    check(c, 'within 8 km of the mark (m)', dm != null && dm < 8000, dm ?? `no ground under the ship (${last.mode}, ${Math.round(last.ship.altKm ?? -1)} km up)`, '< 8000');
    check(c, 'gravity drive speed gone', last.sc === 0, last.sc, 0);
    state.afterDrop = { aglM: last.ship.aglM };
    // the feedback: the GLIDE banner came up, and the cue under the compass named the mark and its bearing
    await sleep(700); // (the GLIDE COMPLETE banner comes up a few frames after the glide's end)
    const sn = await seen();
    check(c, 'the GLIDE banner came up', sn.banners.includes('glide'), sn.banners.join(','), 'glide');
    check(c, 'the glide cue reads "MARK 999° · ..."', sn.cues.some((q) => /^MARK 9+° · /.test(q)), sn.cues.slice(0, 3).join(' | '), 'MARK 999° · ...');
    check(c, 'the GLIDE COMPLETE banner (steer to the mark) came up', sn.banners.includes('glideDone'), sn.banners.join(','), 'glideDone');
  },
  async descend(c) {
    await tap('l'); // gear down
    await tap('x'); // stop: the throttle off
    const a = await snap();
    check(c, 'landing gear down', a.gear, a.gear, true);
    let s = a, t0 = Date.now(), lastKeys = '';
    while (Date.now() - t0 < 240000) {
      s = await snap();
      if (s.mode === 'landed' || s.ship.aglM < 60) break;
      await hold(['c']);
      await sleep(150);
    }
    check(c, 'height over the ground under 60 m (m)', s.ship.aglM < 61, s.ship.aglM, '< 60');
    check(c, 'vertical speed under the touchdown limit (m/s)', s.ship.vz > -7.5, s.ship.vz, '> -7');
    state.descentEnd = s;
    // the feedback: the approach prompt points at the mark (never back up to the gravity drive line), and the ground check ran before touchdown
    const sn = await seen();
    check(c, 'the approach prompt names the mark (MARK / SLOW / OVER THE ...)', sn.prompts.some((q) => /^(MARK|SLOW|OVER THE)/.test(q)), sn.prompts.join(' | ').slice(0, 160), 'MARK ...');
    check(c, 'no "CLIMB ABOVE" while descending', !sn.prompts.some((q) => /CLIMB ABOVE/.test(q)), sn.prompts.filter((q) => /CLIMB/.test(q)).join(' | '), 'none');
    check(c, 'the ground check ran before touchdown (a state was shown)', sn.scans.length > 0, sn.scans.join(','), 'some state');
    check(c, 'the GEAR DOWN banner came up', sn.banners.includes('gear'), sn.banners.join(','), 'gear');
  },
  async land(c) {
    let s = await snap(), t0 = Date.now();
    while (Date.now() - t0 < 120000) {
      s = await snap();
      if (s.mode === 'landed') break;
      await hold(s.ship.vz < -6 ? [] : ['c']);
      await sleep(120);
    }
    await releaseAll();
    await sleep(500);
    s = await snap();
    check(c, 'mode is landed', s.mode === 'landed', s.mode, 'landed');
    check(c, 'on the ground (m)', s.ship.aglM < 12, s.ship.aglM, '< 12');
    check(c, 'not moving (m/s)', s.ship.speedMs < 0.5, s.ship.speedMs, '< 0.5');
    check(c, 'dry ground under the ship', !s.ship.wet, !s.ship.wet, true);
    const dm = distanceM(s.R, s.ship.ll, { lat: state.site.lat, lon: state.site.lon });
    c.push({ name: 'landed this far from the mark (m), for the record', ok: true, value: Math.round(dm), expect: '' });
    state.landedAt = s.ship.ll;
    await sleep(600);
    const sn = await seen();
    check(c, 'the LANDED banner came up', sn.banners.includes('landed'), sn.banners.join(','), 'landed');
    check(c, 'the chip says LANDED', sn.chips.includes('LANDED'), sn.chips.join(','), 'LANDED');
    check(c, 'the prompt box says DEPLOY THE BEETLE', sn.prompts.some((q) => /DEPLOY THE BEETLE/.test(q)), sn.prompts.join(' | ').slice(0, 160), 'DEPLOY THE BEETLE');
    c.push({ name: 'landed at this height over the sea (km), tilt of the hull from the ground (deg), for the record', ok: true, value: `${s.ship.altKm.toFixed(2)} km, ${(Math.acos(Math.min(1, s.ship.up)) * 180 / Math.PI).toFixed(1)} deg`, expect: '' });
  },
  async mark(c) {
    const s0 = await snap(), rl = s0.rv.ll;
    state.liftLL = rl; // (where the lift set it down: the way back is to here)
    // a spot 300 to 900 m off, on dry flat ground: the first bearing that has one
    let spot = null;
    for (const [dM, br] of [[500, 90], [500, 270], [500, 0], [500, 180], [650, 45], [650, 135], [650, 225], [650, 315], [800, 90], [800, 270]]) {
      const q = offsetLatLon(s0.R, rl, br, dM);
      if (await ev(([a, b]) => window.__gold.tryPoint(a, b, 40), [q.lat, q.lon])) { spot = { ...q, dM, br }; break; }
    }
    if (!check(c, 'a dry flat spot found for the mark', spot, spot && `${spot.dM} m at ${spot.br} deg`, 'found')) return;
    state.markLL = spot;
    await tap('2'); // the system map
    const open = await until(() => ev(() => { const P = window.__pilot.panel; return !!(P && P.kind === 'map' && (P.items || []).length > 1); }), 60000);
    check(c, 'the map opens', open, open, true);
    await ev(([b]) => { const P = window.__pilot.panel, i = (P.items || []).findIndex((it) => it.id === b); P.sel = Math.max(0, i); }, [WORLD.body]);
    await tap(' '); // into the world's own map
    const focus = await until(() => ev(() => !!(window.__pilot.panel && window.__pilot.panel.focus)), 60000);
    check(c, 'the map is on the world', focus, focus, true);
    await sleep(1500);
    // the mark button tapped (not held: held, it marks where the reticle is): the entry panel; the place typed; Enter
    await p.keyboard.down('g'); await sleep(90); await p.keyboard.up('g');
    const panel = await until(() => ev(() => !!(window.__pilot.panel && window.__pilot.panel.wp)), 8000);
    check(c, 'the waypoint entry opens', panel, panel, true);
    const txt = `${Math.abs(spot.lat).toFixed(4)}${spot.lat >= 0 ? 'n' : 's'} ${Math.abs(spot.lon).toFixed(4)}${spot.lon >= 0 ? 'e' : 'w'}`;
    for (const ch of txt) await p.keyboard.type(ch, { delay: 20 });
    await sleep(300);
    await shotNow('mark-entry');
    await tap('Enter');
    await sleep(1200);
    const s = await snap(), mk = s.marks.filter((m) => m.id !== state.mark).pop();
    check(c, 'a waypoint was made on the world', !!mk, mk && mk.name, 'a mark');
    if (mk) {
      const d = distanceM(s.R, s.rv.ll, mk);
      check(c, 'it is 300 to 900 m from the Beetle (m)', d > 300 && d < 900, d, '300-900');
      check(c, 'it is the target', s.target === mk.id, s.target, mk.id);
      state.driveMark = mk;
    }
    await tap('Escape'); await sleep(300);
    for (let i = 0; i < 3 && (await ev(() => !!window.__pilot.panel)); i++) { await tap('Escape'); await sleep(300); }
    state.lift = s.rv.p;
  },
  async 'drive-out'(c) {
    const m = state.driveMark; if (!m) { check(c, 'there is a mark to drive to', false, null, 'a mark'); return; }
    const r = await driveTo(m, 12, 240000);
    check(c, 'the Beetle is within 12 m of the mark (m)', r.dist < 12, r.dist, '< 12');
    check(c, 'it drove on its wheels (m covered)', r.covered > 150, r.covered, '> 150');
    c.push({ name: 'detours round what stopped it (boulders stop the Beetle), for the record', ok: true, value: r.detours, expect: '' });
    state.driveStats = r;
    if (r.dist >= 12 || r.detours) c.push({ name: 'diagnostics: the drive, every 4 s', ok: true, value: r.trace.join(' | '), expect: '' });
  },
  async 'drive-back'(c) {
    const r = await driveTo({ lat: state.liftLL.lat, lon: state.liftLL.lon }, 14, 300000);
    check(c, 'the Beetle is within 14 m of where the lift set it down (m)', r.dist < 14, r.dist, '< 14');
    if (r.dist >= 14) c.push({ name: 'diagnostics: the drive, every 4 s', ok: true, value: r.trace.join(' | '), expect: '' });
  },
  async stow(c) {
    const s0 = await snap();
    check(c, 'the Beetle is out before the stow', s0.rover && s0.flying === 'rover', `${s0.rover} ${s0.flying}`, 'out');
    await tap('b');
    const ok = await until(async () => { const s = await snap(); return !s.rover; }, 15000);
    await sleep(1500);
    const s = await snap();
    check(c, 'no rover out', ok && !s.rover, s.rover, false);
    check(c, 'the helm is flown again', s.flying === 'ship', s.flying, 'ship');
    check(c, 'the ship is still landed', s.mode === 'landed', s.mode, 'landed');
    const sn = await seen();
    check(c, 'the BEETLE STOWED banner came up', sn.banners.includes('beetleStowed'), sn.banners.join(','), 'beetleStowed');
  },
  async liftoff(c) {
    const s0 = await snap();
    check(c, 'landed before the lift-off', s0.mode === 'landed', s0.mode, 'landed');
    // SHIFT+L lifts the ship a few meters; with no thrust it settles back at once (a touchdown), so the up thruster (R) and the throttle (W) go on with it, as a pilot's hands would.
    // (A first version only polled for mode 'normal' and twice in five full runs saw none: the lift and the touchdown fell between two polls.)
    let up = false, attempts = 0; const liftTrace = [];
    while (!up && attempts < 3) {
      attempts++;
      await p.keyboard.down('Shift'); await tap('l'); await p.keyboard.up('Shift');
      await hold(['r', 'w']);
      const tt = Date.now();
      up = await until(async () => { const x = await snap(); if (Date.now() - tt > liftTrace.length * 700) liftTrace.push(`${x.mode} agl=${x.ship.aglM.toFixed(1)} vz=${x.ship.vz.toFixed(1)} v=${x.ship.speedMs.toFixed(1)} up=${x.ship.up.toFixed(2)} pitch=${x.ship.pitchDeg.toFixed(0)} thr=${(x.ship.thr || 0).toFixed(2)}`); return x.mode === 'normal' && x.ship.aglM > 15; }, 10000, 100);
    }
    check(c, 'mode is normal and clear of the ground (lifted off)', up, up, true);
    if (!up) c.push({ name: 'diagnostics: after the lift-off key, every 0.7 s', ok: true, value: liftTrace.join(' | '), expect: '' });
    c.push({ name: 'lift-off key presses it took (informational: more than 1 is a missed key)', ok: true, value: attempts, expect: 1 });
    await tap('l'); // gear up
    // climb: the throttle up, the nose held 35 to 55 degrees up, until over the gravity drive ceiling
    let s = await snap(), t0 = Date.now(), maxAlt = 0;
    const ceil = await ev(async () => { const C = await import('/src/flight/craft.js'); const pl = window.__pilot, sc = pl.session.scene, e = sc.byId.earth; return C.dropAltitude(e) * 1.15; });
    while (Date.now() - t0 < 300000) {
      s = await snap(); maxAlt = Math.max(maxAlt, s.ship.altKm);
      if (s.ship.altKm > ceil + 2) break;
      const keys = ['w'];
      if (s.ship.pitchDeg < 35) keys.push('ArrowUp'); else if (s.ship.pitchDeg > 55) keys.push('ArrowDown');
      if (s.ship.aglM < 60) keys.push('r');
      await hold(keys);
      await sleep(120);
    }
    await releaseAll();
    check(c, 'the climb passes the gravity drive ceiling (km)', s.ship.altKm > ceil, `${s.ship.altKm.toFixed(1)} > ${ceil.toFixed(1)}`, '> ceiling');
    await tap('j'); // gravitational cruise
    const sc = await until(async () => (await snap()).mode === 'gravity', 40000);
    const e = await snap();
    check(c, 'the gravity drive engages above the ceiling (clear of the air)', sc, e.mode, 'gravity');
    check(c, 'flying free of the ground (km)', e.ship.altKm > ceil, e.ship.altKm, '> ceiling');
    const sn = await seen();
    check(c, 'the LIFT OFF and GRAVITY CRUISE banners came up', sn.banners.includes('liftoff') && sn.banners.includes('gravity'), sn.banners.join(','), 'liftoff, gravity');
    check(c, 'the chip went LANDED, FLIGHT, GRAVITY CRUISE', inOrder(sn.chips, ['LANDED', 'FLIGHT', 'GRAVITY CRUISE']), sn.chips.join(' > '), 'LANDED > FLIGHT > GRAVITY CRUISE');
  },
  async shortcutLand() {
    // dev only: the ship set down on the landing site (the first four steps, which take minutes, skipped)
    const site = await ev(() => window.__gold.findSite()); state.site = site;
    await ev(async ([b, site]) => {
      const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), V = W.v3, pl = window.__pilot, s = pl.session, sh = s.ship, e = s.scene.byId[b];
      pl.devOcean({ mode: 'ground' });
      const n = W.atLatLon(e, (site.lat * Math.PI) / 180, (site.lon * Math.PI) / 180), east = V.norm(V.cross(e.basis[2], n)), head = V.norm(V.cross(n, east));
      sh.fr = { kind: 'spin', id: e.id }; sh.gear = true; C.placeOnGround(s.scene, sh, e.id, n, head); sh.v = [0, 0, 0]; sh.mode = 'landed';
    }, [WORLD.body, site]);
    await sleep(2500);
  },
  async module(c) {
    await openRole();
    // the VEHICLES tab: the rows are the Beetle out/in, its rear kit and its roof kit; left and right swap a kit
    const rows = await vehicleRows();
    const kit = rows.findIndex((r) => r.id === 'roverKit'), roof = rows.findIndex((r) => r.id === 'roverRoof');
    check(c, 'the role panel lists the rear kit and the roof kit', kit >= 0 && roof >= 0, rows.map((r) => r.id).join(','), 'roverKit, roverRoof');
    if (kit < 0) return;
    await selectRow(kit);
    for (let i = 0; i < 6; i++) { const s = await snap(); if (s.roverKit === 'cargo') break; await tapKey('ArrowRight'); }
    await selectRow(roof);
    for (let i = 0; i < 3; i++) { const s = await snap(); if (s.roverRoof === 'survey') break; await tapKey('ArrowRight'); }
    const s = await snap();
    check(c, 'the rear kit is the cargo pallet', s.roverKit === 'cargo', s.roverKit, 'cargo');
    check(c, 'the roof kit is the survey antenna', s.roverRoof === 'survey', s.roverRoof, 'survey');
  },
  async deploy(c) {
    const rows = await vehicleRows(), out = rows.findIndex((r) => r.id === 'roverOut');
    check(c, 'the role panel offers the Beetle', out >= 0, out, '>= 0');
    if (out < 0) return;
    // (the direct binding, SHIFT+B: the role panel closed first; the panel's own row stays offered, as the check above says)
    for (let i = 0; i < 3 && (await ev(() => !!window.__pilot.panel)); i++) { await tap('Escape'); await sleep(300); }
    await tapKey('b', 80, true);
    const ok = await until(async () => { const s = await snap(); return s.rover && s.flying === 'rover'; }, 20000);
    await sleep(1500);
    await until(async () => { const x = await snap(); return !x.rv || x.rv.aglM < 3; }, 15000, 250); // (the lift sets it down over some game seconds: on a slow card that is more than 1.5 s of waiting)
    const s = await snap();
    check(c, 'a rover craft exists and is the one flown', ok && s.flying === 'rover', `${s.rover} ${s.flying}`, 'rover');
    if (s.rv) {
      const d = distanceM(s.R, s.rv.ll, s.ship.ll);
      check(c, 'on the ground within 60 m of the ship (m)', d < 60 && s.rv.aglM < 3, `${Math.round(d)} m, ${s.rv.aglM.toFixed(1)} m up`, '< 60');
    } else check(c, 'on the ground within 60 m of the ship (m)', false, 'no rover', '< 60');
    check(c, 'it carries the module fitted', s.roverKit === 'cargo' && s.roverRoof === 'survey', `${s.roverKit}/${s.roverRoof}`, 'cargo/survey');
    const sn = await seen();
    check(c, 'the BEETLE DEPLOYED banner came up', sn.banners.includes('beetleDeployed'), sn.banners.join(','), 'beetleDeployed');
    check(c, 'the chip says BEETLE', sn.chips.includes('BEETLE'), sn.chips.join(','), 'BEETLE');
  },
};


/** Drive the rover (the keys W S A D) to a lat/lon (degrees) until within `within` m or the time (ms) is up; { dist, covered (m), secs }. */
async function driveTo(target, within, limit) {
  const t0 = Date.now(); let covered = 0, last = null, r = null, stuckAt = 0, nextTrace = 0, detours = 0, bias = 0, biasUntil = 0; const trace = [];
  while (Date.now() - t0 < limit) {
    r = await ev(([a, b]) => window.__gold.toward(a, b), [target.lat, target.lon]);
    if (!r) break;
    const now = await snap(); if (last) covered += distanceM(now.R, last, now.rv.ll); last = now.rv.ll;
    if (r.distM < within * 0.6 || (r.distM < within && r.speedMs < 2)) break; // (near enough: the brake below stops it inside the limit)
    // held up (a boulder stops the Beetle by design: rocks.js): back off turning one way, then go on with the aim biased that way for a while
    if (r.speedMs < 0.3) { if (!stuckAt) stuckAt = Date.now(); } else stuckAt = 0;
    if (stuckAt && Date.now() - stuckAt > 2500 && r.distM > within) {
      detours++; const side = detourSide(detours);
      trace.push(`${Math.round((Date.now() - t0) / 1000)}s stuck at d=${Math.round(r.distM)}: back off ${side}`);
      await hold(['s', side === 'right' ? 'd' : 'a']); await sleep(3000);
      await releaseAll(); bias = side === 'right' ? 0.9 : -0.9; biasUntil = Date.now() + 9000; stuckAt = 0;
      if (detours > 8) break;
      continue;
    }
    const err = r.err - (Date.now() < biasUntil ? bias : 0);
    const keys = [];
    if (err > 0.08) keys.push('d'); else if (err < -0.08) keys.push('a');
    // speed by distance: easing to a roll near, braking (S) when too fast for what is left; a mark behind or beside it: slow, so the turn is a tight one
    const want = Math.max(1.2, Math.min(14, r.distM * 0.25)) * (Math.abs(err) > 0.8 ? 0.4 : 1);
    if (r.speedMs < want) keys.push('w'); else if (r.speedMs > want * 1.5 + 1.5) keys.push('s');
    await hold(keys);
    if (Date.now() - t0 > nextTrace) { nextTrace += 4000; trace.push(`${Math.round((Date.now() - t0) / 1000)}s d=${Math.round(r.distM)} err=${r.err.toFixed(2)} v=${r.speedMs.toFixed(1)} ${keys.join('')}`); }
    await sleep(100);
  }
  // stop: the brake held until it is still
  await hold(['s']);
  await until(async () => { const x = await ev(([a, b]) => window.__gold.toward(a, b), [target.lat, target.lon]); return x && x.speedMs < 0.3; }, 8000, 150);
  await releaseAll();
  await sleep(400);
  r = await ev(([a, b]) => window.__gold.toward(a, b), [target.lat, target.lon]);
  return { dist: r ? r.distM : NaN, covered, detours, secs: Math.round((Date.now() - t0) / 100) / 10, trace };
}
const shotNow = async (name) => { if (SHOTS) { await p.screenshot({ path: path.join(shotDir, `extra-${name}.png`) }); } };

/** The helm's role panel (SHIFT+C), on its VEHICLES tab (E: the next tab). */
async function openRole() {
  await tapKey('c', 60, true); // (SHIFT+C: ship.role)
  await until(() => ev(() => !!(window.__pilot.panel && window.__pilot.panel.kind === 'role')), 5000);
  for (let i = 0; i < 4 && (await ev(() => window.__pilot.panel && window.__pilot.panel.tab)) !== 2; i++) await tap('e');
  await sleep(300);
}
async function tapKey(k, hold = 60, shift = false) {
  if (shift) { await p.keyboard.down('Shift'); await tap(k, hold); await p.keyboard.up('Shift'); return; }
  await tap(k, hold);
}
const vehicleRows = () => ev(() => ((window.__pilot.panel && window.__pilot.panel.rows) || []).map((r) => ({ id: r.id })));
async function selectRow(i) { for (let n = 0; n < 12; n++) { const sel = await ev(() => window.__pilot.panel && window.__pilot.panel.sel); if (sel === i) return; await tap(sel > i ? 'ArrowUp' : 'ArrowDown'); } }

// ───────── the run ─────────
const meta = { renderer: RENDERER, viewport: VP.join('x'), machine: `${os.cpus()[0] ? os.cpus()[0].model : 'cpu'} x${os.cpus().length}, ${os.platform()} (headless Chromium, SwiftShader)`, when: new Date().toISOString().slice(0, 10), world: WORLD.name };
const query = (RENDERER === 'gpu' ? 'renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gputrack=1&gpureal=1' : 'renderer=cpu') + (opt('--query', '') ? `&${opt('--query', '')}` : ''); // (--query: more of the page's flags, e.g. terrain=unified)
await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${WORLD.system}&${query}`);
// (on a busy machine SwiftShader takes longer than the warm-up's watchdog allows and passes are left on the processor, which would fail the card check for no fault of the game's: its limits are raised here, the moment the page's modules are up)
if (RENDERER === 'gpu') await p.waitForFunction(() => window.__pilot, null, { timeout: 180000 }).then(() => ev(async () => { (await import('/src/render/gpu/context.js')).setWarmLimitsForTest(36e5, 9e5, 36e5); }));
await p.waitForFunction((s) => window.__pilot && window.__pilot.session && window.__pilot.session.systemId === s, WORLD.system, { timeout: 180000 });
await sleep(2500);
await installProbe();
// (no random encounters on the golden route: pirates and interdictions are Math.random rolls once the ship has flown a while, so a slow run could
// be pulled out of gravitational cruise and lose the glide; the run checks the flight, not the dice. src/ui/pilot/combat.js encounters)
await ev(() => { window.__pilot.session.noEncounters = true; });
if (RENDERER === 'gpu') await p.waitForFunction(() => window.__pilot.dev && window.__pilot.dev.frameOn(), null, { timeout: 180000 }).catch(() => console.log('the card frame did not come on'));
await ev(() => import('/src/vehicles/trailglass.js').then((T) => T.loadBeetle()).catch(() => {}));
// A pass the warm-up left on the processor (its time ran out on a busy or slow machine) makes the run's numbers the processor's: say so, and which.
if (RENDERER === 'gpu') {
  const off = await ev(async () => { const C = await import('/src/render/gpu/context.js'); return ['sea', 'ground', 'models', 'ocean', 'sea clouds', 'giant', 'sky'].filter((f) => !C.gpuFeatureOn(f)); }).catch(() => []);
  if (off.length) console.log(`WARNING: the warm-up left these passes on the processor: ${off.join(', ')}; the numbers below are not the card's (run again on a quieter machine).`);
}

const plan = planFor(ONLY || null), results = [];
if (SHOTS) fs.mkdirSync(shotDir, { recursive: true });
let failed = false;
for (const st of STEPS) {
  if (st.skip) { if (!ONLY || ONLY === st.id) results.push({ id: st.id, title: st.title, status: 'skipped', note: st.skip, checks: [], wallS: 0, frames: null }); continue; }
  if (!plan.includes(st.id)) continue;
  const recorded = !ONLY || ONLY === st.id;
  const body = SHORTCUT && ONLY && ['gravity-cruise', 'drop', 'descend'].includes(st.id) ? async () => {} : st.id === 'land' && SHORTCUT && ONLY ? STEP_BODIES.shortcutLand : STEP_BODIES[st.id];
  const checks = [], i0 = await ev(() => window.__gold.f.length), j0 = await ev(() => window.__js.length), c0 = await ev(() => window.__card.length), t0 = Date.now(), th0 = await threadMs();
  if (failed && !KEEP_GOING) { if (recorded) results.push({ id: st.id, title: st.title, status: 'skipped', note: 'an earlier step failed', checks: [], wallS: 0, frames: null }); continue; }
  let err = null, cdp = null;
  await ev(() => window.__pilot.dev.landing.seen.reset()); // (what the HUD shows is read per step)
  if (PROFILE && recorded) { cdp = await ctx.newCDPSession(p); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start'); }
  try { if (!body) throw new Error('no body for this step yet'); await body(checks); } catch (e) { err = e; checks.push({ name: 'the step ran', ok: false, value: String(e && e.message || e).slice(0, 200), expect: 'no error' }); }
  if (INSPECT && recorded) for (let k = 0; k < 3; k++) { try { console.log(`inspect ${st.id}:`, JSON.stringify(await ev((x) => (0, eval)(x), INSPECT)).slice(0, 3000)); } catch (e) { console.log('inspect failed:', String(e.message).slice(0, 200)); } await sleep(700); }
  await releaseAll();
  if (cdp) { const { profile } = await cdp.send('Profiler.stop'); fs.writeFileSync(PROFILE, JSON.stringify(profile)); console.log(`profile of ${st.id}: ${PROFILE}`); }
  const f = await ev((i0) => window.__gold.f.slice(i0), i0), frames = frameStats(f.slice(2)); // (the first two intervals of a step include the step's own waits' start)
  // (the page's own rAF callbacks of the step: the game's frame, and the probe's tick, which is a few microseconds; the odd ones out are the game's)
  const jsAll = await ev((j0) => window.__js.slice(j0), j0), js = frameStats(jsAll.filter((x) => x > 0.3)); frames.js = { n: js.n, median: js.median, mean: js.mean, p95: js.p95, worst: js.worst, over8: jsAll.filter((x) => x > 8).length };
  const fall = await ev((j0) => window.__fall.slice(j0), j0), fc = new Map(); for (const f of fall) if (f) fc.set(f, (fc.get(f) || 0) + 1);
  frames.fallbacks = Object.fromEntries([...fc].sort((a, b) => b[1] - a[1]).slice(0, 6)); // (frames where the card's sea or ground was not what drew, or the frame was read back: why)
  // (the card's verdict for the step: no readback and no processor picture sent in any frame the card drew; a FAIL fails the step)
  const card = RENDERER === 'gpu' ? cardVerdict(await ev((c0) => window.__card.slice(c0), c0)) : null;
  if (card) { frames.card = card; checks.push({ name: 'on the card: no readPixels, no processor picture sent', ok: card.ok, value: card.line, expect: '0 frames of either' }); }
  const th1 = await threadMs(); frames.thread = { ms: Math.round(th1 - th0), perFrame: +((th1 - th0) / Math.max(1, jsAll.filter((x) => x > 0.3).length)).toFixed(2) }; // (main-thread CPU ms for the step, and a frame's share of it)
  const ok = checks.every((x) => x.ok) && !err, wallS = Math.round((Date.now() - t0) / 100) / 10;
  let shot = null;
  if (SHOTS && recorded) { await sleep(300); shot = `${RENDERER}/${String(STEPS.indexOf(st) + 1).padStart(2, '0')}-${st.id}.png`; await p.screenshot({ path: path.join(OUT, shot) }); }
  if (recorded) results.push({ id: st.id, title: st.title, status: ok ? 'pass' : 'fail', checks, wallS, frames, shot });
  console.log(`${recorded ? '' : '(prereq) '}${st.id}: ${ok ? 'PASS' : 'FAIL'}  ${wallS}s  frames ${frames.n} median ${frames.median} p95 ${frames.p95} worst ${frames.worst}  js median ${frames.js.median} p95 ${frames.js.p95} worst ${frames.js.worst} over8 ${frames.js.over8}  thread ${frames.thread.perFrame} ms/frame${Object.keys(frames.fallbacks).length ? '  fallbacks ' + JSON.stringify(frames.fallbacks) : ''}`);
  if (VERBOSE || !ok) for (const x of checks) console.log(`   ${x.ok ? 'ok  ' : 'FAIL'} ${x.name}: ${x.value} (${x.expect})`);
  if (!ok) failed = true;
}
console.log('\n' + reportTable(results));
if (RENDERER === 'gpu') console.log('\n' + cardSummary(results));
const doc = numbersOf(meta, results);
const jsonFile = JSON_OUT || (SHOTS && !ONLY ? path.join(OUT, `numbers-${RENDERER}.json`) : '');
if (jsonFile) { fs.mkdirSync(path.dirname(path.resolve(jsonFile)), { recursive: true }); fs.writeFileSync(jsonFile, JSON.stringify({ ...doc, pageErrors }, null, 1)); }
await browser.close(); srv.close();
process.exit(results.some((r) => r.status === 'fail') ? 1 : 0);
