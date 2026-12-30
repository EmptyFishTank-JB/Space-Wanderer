// The hitch run: a scripted session of normal play, every frame timed, and each frame over 16.7 ms given its cause (what code ran in it). The game from a cold start
// (the loading screen let finish) in Sol, then the events below in order, each a labeled window of frames (tools/arrival-lib.mjs's probe: the rAF callback's time,
// its uploads, links, readbacks; tools/hitch-lib.mjs's: the waits on the card, the saves, the long tasks, the frame-to-frame gap, the named sections and, on a card
// with timer queries, the card's time per section). With the DevTools sampling profiler on (the default), each slow frame names the game functions that ran in it.
//   cruise   steady flight, 4 s (the baseline: per-frame garbage shows as GC in slow frames)
//   audio    the first key press (the browser lets the sound start): the engine built, the flight's voices; then a few of the game's sounds played the first time
//   cam      the view switched (V), twice
//   sysmap   the system map opened (2), shut
//   map      the galaxy map opened (3), shut, opened again
//   save     the game saved five times (the autosave's own call: profile and flight)
//   combat   two pirates behind, the guns fired, then each destroyed (the explosions' first use)
//   dock     7 km off Sol's station, docking asked for (B): the docking computer brings it in
//   onfoot   docked: out onto the concourse (the station interior on foot), then back to the seat
//   undock   launch (Shift+L) off the pad and out
//   dock2    the second docking: the same approach again
//   drop     gravitational cruise toward Mars, the drop and 12 s of the glide
//   jump     a jump into a settled system 7 to 15 ly off (pilot.continuum.go), 5 s after the switch
//   node tools/hitch-run.mjs [--realgpu] [--only cruise,map,...] [--skip jump,...] [--top 6] [--no-profile] [--interval 500] [--json out.json] [--root <checkout>] [--query k=v]
// --tree: the two worst frames' game functions with their inclusive times (what called what).
// One run of all of it is ~4 min on the RTX (longer here); --only splits it. --root serves another checkout (a worktree of main: the before numbers).
// Here: SwiftShader with ?gpureal=1: `cb` times are SwiftShader's (the card's work runs in the waits); `cpu` (the callback less the waits on the card) is the
// processor's share and carries over. --realgpu: the machine's Chrome on its card; judge by `cb` and `gap` there.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { arrivalProbe } from './arrival-lib.mjs';
import { hitchProbe, eventStats, nameCause, profileIndex, looseLongTasks, eventLine, BUDGET_MS } from './hitch-lib.mjs';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const ALL = ['cruise', 'audio', 'cam', 'sysmap', 'map', 'save', 'combat', 'dock', 'onfoot', 'undock', 'dock2', 'drop', 'jump'];
const SKIP = new Set(opt('--skip', '').split(',').filter(Boolean));
const ONLY = opt('--only', ALL.join(',')).split(',').filter((e) => !SKIP.has(e));
const ROOT = path.resolve(opt('--root', path.join(path.dirname(fileURLToPath(import.meta.url)), '..')));
const TREE = args.includes('--tree'), REAL = realGpu(args), PROFILE = !args.includes('--no-profile'), TOP = Number(opt('--top', 6)), JSON_OUT = opt('--json', ''), INTERVAL = Number(opt('--interval', 500));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${srv.address().port}`;

const lo = launchOptions(REAL);
lo.args = [...lo.args, '--autoplay-policy=no-user-gesture-required'];
const browser = await chromium.launch(lo);
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
await ctx.addInitScript(() => { try { localStorage.clear(); localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
await ctx.addInitScript(arrivalProbe);
await ctx.addInitScript(hitchProbe);
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
const cdp = PROFILE ? await ctx.newCDPSession(p) : null;
if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: INTERVAL }); }

const t0 = Date.now();
const QUERY = opt('--query', '');
await p.goto(`${base}/?skipmenu=1&hudshot=1&system=real:sol&renderer=gpu&gpuframe=1${REAL ? '' : '&gpureal=1'}&loading=1${QUERY ? `&${QUERY}` : ''}`);
await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
await p.waitForFunction(() => window.__loading && !window.__loading.shown, null, { timeout: 900000, polling: 250 }).catch(() => console.log('the loading screen never handed over'));
await p.waitForFunction(() => window.__pilot.session.systemId === 'real:sol', null, { timeout: 120000 }).catch(() => {});
await p.waitForTimeout(2000);
// the named sections: the game's parts wrapped with the section timer (card times where the card has timer queries)
const wrapped = await p.evaluate(async () => {
  const { createSectionTimer } = await import('/src/bench/section-timer.js'), { gpuDevice } = await import('/src/render/gpu/context.js'), P = await import('/tools/drive-profile-parts.mjs');
  const dev = gpuDevice(), T = createSectionTimer({ gl: dev && dev.gl, now: () => performance.now() - window.__hitch.wait });
  const done = await P.wrapParts(T, window.__pilot);
  // (the pilot's tick (the simulation, the saves) and its frame (what is drawn beside the renderer's parts): the walk's hooks, src/ui/pilot.js)
  const hk = window.__pilot && window.__pilot.walkUI && window.__pilot.walkUI.hooks;
  if (hk) { if (T.wrap(hk, 'tick', 'tick')) done.push('hooks.tick'); if (T.wrap(hk, 'frame', 'pilot frame')) done.push('hooks.frame'); }
  window.__hitch.timer = T;
  return { card: T.available, n: done.length };
});
console.log(JSON.stringify({ boot: { playableS: +((Date.now() - t0) / 1000).toFixed(1) }, card: REAL ? 'real GPU' : 'SwiftShader (software)', sections: wrapped.n, cardTimes: wrapped.card }));

const label = (l) => p.evaluate((l) => { window.__arr.label = l; }, l);
const press = (k, shift = false) => p.evaluate(([k, s]) => window.__pilot.press(k, s), [k, shift]);
const until = async (fn, ms, arg) => p.waitForFunction(fn, arg, { timeout: ms, polling: 250 }).then(() => true).catch(() => false);
const atHelm = () => p.evaluate(() => { const P = window.__pilot; if (P.flying !== 'ship') P.takeHelm(); const S = P.session; S.comms.length = 0; S.noEncounters = true; });
const phase = () => p.evaluate(() => { window.__arr.phase = () => { const S = window.__pilot.session, sh = S.ship; return `${S.systemId}|${sh.mode}|${S.jump ? S.jump.phase : '-'}|${window.__pilot.flying || '-'}`; }; });
nameCause.tree = TREE;
const report = { card: REAL ? 'real GPU' : 'SwiftShader (software)', budgetMs: BUDGET_MS, events: [] };

/** One event: `go` (in Node, driving the page) run under the label `name`, the frames read back, their stats, and the slow frames' causes. */
async function event(name, go, pick = null) {
  await label(`pre:${name}`);
  let prof = null, offset = 0;
  if (cdp) { await cdp.send('Profiler.start'); offset = await p.evaluate(() => performance.now()); await p.waitForTimeout(300); } // (a moment for the profiler to settle: the frames just after its start go unsampled)
  await label(name);
  const tStart = await p.evaluate(() => performance.now());
  let err = null;
  try { await go(); } catch (e) { err = e.message.split('\n')[0]; }
  await label('between');
  const tEnd = await p.evaluate(() => performance.now());
  if (cdp) prof = (await cdp.send('Profiler.stop')).profile;
  const { all, lts } = await p.evaluate(([l, a, b]) => { const fr = window.__arr.frames.filter((f) => f.label === l); window.__hitch.attachCard(fr); return { all: fr, lts: window.__hitch.longtasks.filter((t) => t.at >= a && t.at <= b) }; }, [name, tStart, tEnd]);
  const fr = pick ? pick(all) : all;
  const st = eventStats(fr), idx = prof ? profileIndex(prof, offset) : null;
  // (slow: over budget by the callback on a real card; here, where the software card's drawing sits in the callback, by its processor share)
  const slowBy = (f) => (REAL ? f.ms : f.ms - (f.wait || 0));
  const slow = fr.filter((f) => slowBy(f) > BUDGET_MS).sort((a, b) => slowBy(b) - slowBy(a));
  const out = { event: name, ...st, slowFrames: slow.length, worstFrames: slow.slice(0, TOP).map((f) => nameCause(f, idx)), looseLongTasks: looseLongTasks(lts, fr, idx).slice(0, TOP), ...(err ? { error: err } : {}) };
  console.log(eventLine(name, st));
  for (const w of out.worstFrames) console.log(`   ${String(w.ms).padStart(6)} ms (cpu ${w.cpu}) ${w.causes.join(' | ')}`);
  if (TREE) for (const w of out.worstFrames.slice(0, 2)) if (w.tree) console.log(`   inclusive, the ${w.ms} ms frame:\n${w.tree.slice(0, 28).map((x) => `      ${String(x.ms).padStart(6)}  ${x.fn}`).join('\n')}`);
  for (const t of out.looseLongTasks) console.log(`   long task outside a frame ${t.ms} ms ${(t.hot || []).map((x) => `${x.fn} ${x.ms}`).join('; ')}`);
  if (err) console.log(`   error: ${err}`);
  report.events.push(out);
  return out;
}
const wait = (ms) => p.waitForTimeout(ms);
/** The frames from the first whose phase passes `test`, for `secs` seconds. */
const fromFirst = (test, secs) => (all) => { const i = all.findIndex((f) => test(f.phase || '')); if (i < 0) return all; const t = all[i].at; return all.slice(i).filter((f) => f.at - t <= secs * 1000); };

const approach = () => p.evaluate(async () => {
  const W = await import('/src/flight/world3d.js'), V = W.v3, pl = window.__pilot, s = pl.session, sh = s.ship, st = s.scene.station;
  const off = V.norm(V.add(V.norm(V.mul(st.c, -1)), [0.2, 0.3, 0.1])), P = V.add(st.c, V.mul(off, 7)), f = V.norm(V.sub(st.c, P)), r = V.norm(V.cross(f, [0, 0, 1]));
  Object.assign(sh, { fr: { kind: 'star' }, p: P, v: [0, 0, 0], sc: 0, mode: 'normal', gear: false, f, r, u: V.cross(r, f), throttle: 0, dock: null, apOff: false });
  s.target = 'station';
});
async function dockRun() {
  await atHelm(); await approach(); await wait(300); await press('b');
  await until(() => window.__pilot.session.ship.mode === 'docked', REAL ? 40000 : 60000);
  await wait(1500);
}

const EV = {
  cruise: async () => { await atHelm(); await phase(); await wait(4000); },
  audio: async () => {
    await p.keyboard.press('Shift'); await wait(2500);
    await p.evaluate(() => { const s = window.__pilot.sound; for (const k of ['beep', 'scIn', 'boom', 'laser', 'hit', 'dock']) try { s.play(k, { k: 0.4 }); } catch { /* not a sound */ } });
    await wait(2000);
  },
  cam: async () => { await atHelm(); for (let i = 0; i < 3; i++) { await press('v'); await wait(1500); } },
  sysmap: async () => { await atHelm(); await press('2'); await wait(3000); await press('Escape'); await wait(1000); },
  map: async () => {
    await atHelm();
    for (let i = 0; i < 2; i++) { await press('3'); await wait(3000); await press('3'); await wait(800); await p.evaluate(() => { const P = window.__pilot; if (P.panel) P.press('Escape'); }); await wait(800); }
  },
  save: async () => { for (let i = 0; i < 5; i++) { await p.evaluate(() => window.__pilot.grantCredits(0)); await wait(400); } },
  combat: async () => {
    await atHelm();
    await p.evaluate(() => { const S = window.__pilot.session; S.noEncounters = false; S.ship.hull = 1; window.__pilot.spawnPirates(2); window.__pilot.fire(true); });
    await wait(3000);
    for (let i = 0; i < 2; i++) { await p.evaluate((i) => { const S = window.__pilot.session, f = S.fighters.filter((x) => x.role === 'pirate' && !x.dead)[0]; if (f) { f.dead = true; f.lastBy = S.ship; } S.ship.hull = 1; }, i); await wait(2500); }
    await p.evaluate(() => { const S = window.__pilot.session; window.__pilot.fire(false); S.fighters.length = 0; S.noEncounters = true; S.policeAt = null; S.ship.hull = 1; });
    await wait(500);
  },
  dock: dockRun,
  onfoot: async () => {
    const docked = await p.evaluate(() => window.__pilot.session.ship.mode === 'docked');
    if (!docked) throw new Error('not docked');
    await p.evaluate(() => window.__pilot.goConcourse()); await wait(4000);
    await p.evaluate(() => window.__pilot.takeHelm()); await wait(1500);
  },
  undock: async () => {
    if (await p.evaluate(() => window.__pilot.session.ship.mode !== 'docked')) { await dockRun(); await label('undock'); }
    await atHelm(); await press('l', true); await wait(6000);
  },
  dock2: dockRun,
  drop: async () => {
    await atHelm(); await phase();
    await p.evaluate(async () => {
      const W = await import('/src/flight/world3d.js'), V = W.v3, pl = window.__pilot, s = pl.session, sh = s.ship, e = s.scene.byId.mars;
      const lat = 0.2, lon = 0.6, mk = pl.wp.drop('mars', (lat * 180) / Math.PI, (lon * 180) / Math.PI, 'HITCH');
      const nw = W.fromBody(e, W.atLatLon(e, lat, lon)), P = V.add(e.c, V.mul(nw, e.R + 30000)), f = V.norm(V.sub(e.c, P)), r = V.norm(V.cross(f, [0, 0, 1]));
      Object.assign(sh, { fr: { kind: 'star' }, p: P, v: [0, 0, 0], sc: 300, mode: 'gravity', gear: false, f, r, u: V.cross(r, f), throttle: 1, dock: null });
      pl.setTarget(mk.id);
    });
    await p.keyboard.down('w'); await wait(2500); await p.keyboard.up('w');
    await until(() => window.__pilot.session.ship.mode === 'glide', 120000);
    await wait(12000);
    await p.evaluate(() => { const sh = window.__pilot.session.ship; sh.mode = 'normal'; sh.sc = 0; });
  },
  jump: async () => {
    await atHelm(); await phase();
    const to = await p.evaluate(async () => {
      const G = await import('/src/space/galaxy.js'), Pt = await import('/src/space/ports.js'), S = window.__pilot.session, here = S.scene.sys.pos;
      const data = window.__spaceData || (await (await fetch('/data/space.json')).json());
      const ns = G.neighbors(S.seed, here, 15, data).filter((n) => { const d = Math.hypot(...n.pos.map((v, i) => v - here[i])); return d > 7 && Pt.inhabited(S.seed, n) && Pt.stationIn && Pt.stationIn(S.seed, n.id, data); });
      return ns.length ? ns[0].id : null;
    });
    if (!to) throw new Error('no settled system 7 to 15 ly from Sol');
    await p.evaluate((id) => { window.__pilot.session.comms.length = 0; window.__pilot.continuum.hold(null); return window.__pilot.continuum.go(id); }, to);
    await until((id) => window.__pilot.session.systemId === id && !window.__pilot.session.jump, 300000, to);
    await wait(5000);
  },
};
const PICK = { jump: fromFirst((ph) => !ph.startsWith('real:sol|'), 12) };

for (const e of ONLY) {
  if (!EV[e]) { console.log(`no event ${e}`); continue; }
  await event(e, EV[e], PICK[e] || null);
}
// the run's own summary: per event, the worst frame, frames over budget, p99 (cb, and cpu here)
console.log('\nsummary (ms)   ' + (REAL ? 'cb = the frame on the card' : 'cb = SwiftShader frame, cpu = processor share'));
for (const e of report.events) console.log(`${e.event.padEnd(8)} worst ${e.cb.worst}  >16.7 ${e.cb.over16}  p99 ${e.cb.p99}   cpu worst ${e.cpu.worst}  >16.7 ${e.cpu.over16}  p99 ${e.cpu.p99}`);
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(report, null, 1));
await browser.close();
srv.close();
