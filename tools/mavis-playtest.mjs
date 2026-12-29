// The Mavis 1102 play test: the pieces of the painted red gas giant that were "done, untested in play" played end to end in the real game (index.html in Chromium; SwiftShader here, the
// owner's card with --realgpu), the keys through the browser's own keyboard and the game's own control layer and physics, as the golden run does (tools/golden-run.mjs).
// Each step is checked against the game's own state and a picture is kept; the results are docs/mavis/playtest.json and the pictures docs/mavis/shots/ (docs/mavis/playtest.md is the checklist).
//
//   node tools/mavis-playtest.mjs [--step clouds,sagan,huygens,sampling,lightning,sagan-walk,huygens-walk] [--renderer gpu|cpu] [--out docs/mavis] [--realgpu] [--no-shots] [--verbose] [--as-is]
//     --as-is          the mission clock as a fresh save has it (by default each step but the lightning is moved on to the morning where it is played, for its pictures)
//     --renderer cpu   the processor renderer: on SwiftShader the card's frame in Mavis's air is about 3.5 a second (the game's clock then runs at a third of real time), the
//                      processor's about 14, so the long flights are played there; the pictures that matter are taken on the card
//
// What is placed and what is flown: each step starts with one placement (the ship hung still in Mavis 1102's air a few km off an aerostat, or high over the clouds), the way the golden run's
// start is placed; every move after it is by keys: the thrusters (Q/E, Space/C), the throttle (Shift+W/S), the yaw (the arrows), the gear (L), request docking (B), launch (Shift+L), the
// cargo scoop (Home), on foot W/A/S/D and E, the services' keys. The steering is a small closed loop in this script (key held for part of each tick), never a write to the ship.
// The sampling step also takes a contract off the aerostat's board (the services' MISSIONS tab, Enter) and flies down to its band and back.
// Each step also reads the page every 5 s (tools/audio-probe.mjs): the JS heap (exact), the Web Audio nodes alive and made, the AudioParam calls a
// second and every value set on one that isn't finite or is out of its range, the AudioContext's errors, the one-shots played by name, the frames a
// second and the browser's memory: printed every 30 s (each 5 s with --verbose) and kept in playtest.json (steps.<id>.data.audio), up to a crash.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { loadData } from './node-data.mjs';
import { mavisEntry } from '../src/space/authored.js';
import { MW1_SEED } from '../src/space/world.js';
import { padPlan, pwm, bandOf } from './mavis-playtest-plan.mjs';
import { AEROSTATS } from '../src/flight/aerostat.js';
import { AUDIO_PROBE_INIT, WRAP_SOUND, readAudioProbe, audioProbeSummary } from './audio-probe.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, flag = (n) => args.includes(n);
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'mavis'))), SHOTS = !flag('--no-shots'), VERBOSE = flag('--verbose'), REAL = realGpu(args);
const NIGHT = flag('--as-is'); // (the mission clock as the save has it; by default each step is moved on to the morning where it's played, for its pictures)
const RENDERER = opt('--renderer', 'gpu'); // gpu: the card (?renderer=gpu&gpuframe=1); cpu: the processor, about four times quicker on SwiftShader (the play itself is the same)
const ALL = ['clouds', 'sagan', 'huygens', 'sampling', 'lightning'];
const STEPS = opt('--step', ALL.join(',')).split(',');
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
const browser = await chromium.launch(launchOptions(REAL));
const shotDir = path.join(OUT, 'shots');
fs.mkdirSync(shotDir, { recursive: true });

let p = null;
const pageErrors = [];
const sleep = (ms) => p.waitForTimeout(ms);
const ev = (f, a) => p.evaluate(f, a);
async function until(fn, ms, every = 150) { const t0 = Date.now(); let v = await fn(); while (!v && Date.now() - t0 < ms) { await sleep(every); v = await fn(); } return v; }
const held = new Set();
async function hold(keys) { const want = new Set(keys); for (const k of [...held]) if (!want.has(k)) { await p.keyboard.up(k); held.delete(k); } for (const k of want) if (!held.has(k)) { await p.keyboard.down(k); held.add(k); } }
const releaseAll = () => hold([]);
const tap = async (k, ms = 70) => { await p.keyboard.down(k); await sleep(ms); await p.keyboard.up(k); await sleep(40); };
const shiftTap = async (k, ms = 70) => { await p.keyboard.down('Shift'); await p.keyboard.down(k); await sleep(ms); await p.keyboard.up(k); await p.keyboard.up('Shift'); await sleep(40); };
const shots = [];
async function shot(name, note) {
  if (!SHOTS) return null;
  await sleep(REAL ? 300 : 1200);
  const file = path.join(shotDir, `${name}.png`);
  await p.screenshot({ path: file });
  const rel = path.relative(OUT, file);
  for (let k = shots.findIndex((q) => q.name === name); k >= 0; k = shots.findIndex((q) => q.name === name)) shots.splice(k, 1); // (the same picture taken again: the last one kept)
  shots.push({ name, file: rel, note });
  return rel;
}

/** A fresh page in Mavis 1102's system, at the helm, out flying; the probe (window.__mv) put in. */
async function openPage() {
  if (p) await p.close().catch(() => {});
  const ctx = browser.contexts()[0] || await browser.newContext({ viewport: { width: 640, height: 360 } });
  if (!ctx.__init) { ctx.__init = true; await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } }); await ctx.addInitScript(AUDIO_PROBE_INIT); }
  p = await ctx.newPage();
  held.clear();
  p.on('pageerror', (e) => { pageErrors.push(e.message); console.log('page error:', e.message); });
  p.on('console', (m) => { if ((m.type() === 'error' && !/Failed to load resource/.test(m.text())) || /AudioContext|terrarium: (the audio|the flight sound|flight sound|audio)/.test(m.text())) { console.log(`console ${m.type()}:`, m.text().slice(0, 300)); if (cur && /AudioContext|audio context/.test(m.text())) cur.notes.push(`console ${m.type()}: ${m.text().slice(0, 200)}`); } });
  p.on('crash', () => { console.log('PAGE CRASHED; the last audio reading:', JSON.stringify(audioRows[audioRows.length - 1] || null)); if (cur) cur.notes.push(`the page crashed (${new Date().toISOString()})`); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${encodeURIComponent(MAVIS.id)}&${RENDERER === 'cpu' ? 'renderer=cpu' : 'renderer=gpu&gpuframe=1'}&credits=250000`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.waitForFunction((id) => window.__pilot.session.systemId === id, MAVIS.id, { timeout: 300000 });
  await sleep(1500);
  await ev(async (BODY) => {
    const W = await import('/src/flight/world3d.js'), A = await import('/src/flight/aerostat.js'), C = await import('/src/flight/craft.js'), V = W.v3, pl = window.__pilot;
    const mv = (window.__mv = { log0: 0 });
    mv.body = () => pl.session.scene.byId[BODY];
    /** The ship in an aerostat's frame (m, m/s; x fore, y starboard, z up from the pads' deck), or in the giant's air. */
    mv.st = (apId) => {
      pl.session.noEncounters = true; // no random pirates or interdictions in a play test (a wanted pirate cut the cloud dive short on the RTX, 2026-12-28); the session's own switch, as tools/golden-run.mjs uses
      const s = pl.session, sh = s.ship, b = mv.body(), out = { flying: pl.flying, mode: sh.mode, gear: !!sh.gear, throttle: sh.throttle, atSpire: sh.atSpire || null, dockSpire: sh.dockSpire || null, spireId: sh.spireId || null, tubeT: sh.tubeT || 0, at: s.at || null, hatch: !!sh.hatch, hull: sh.hull, impact: sh.impact || 0, place: pl.walkUI.place, panel: pl.panel ? pl.panel.kind : null, credits: pl.profile.credits, msg: sh.msg || null };
      if (sh.fr.kind === 'spin' && sh.fr.id === b.id) {
        out.altKm = V.len(sh.p) - b.R; out.air = sh.air ? { bar: sh.air.bar, windMS: sh.air.windMS, clouds: sh.air.clouds, storm: sh.air.storm, tempK: sh.air.tempK } : null;
        out.vz = V.dot(sh.v, V.norm(sh.p)) * 1000; out.pitchDeg = (Math.asin(Math.max(-1, Math.min(1, V.dot(sh.f, V.norm(sh.p))))) * 180) / Math.PI;
        const ap = apId && A.aerostatById(s.scene, apId);
        if (ap) {
          const d = V.sub(sh.p, ap.P), L = (v) => [V.dot(v, ap.f), V.dot(v, ap.r), V.dot(v, ap.u)];
          out.loc = L(d).map((x) => x * 1000); out.vel = L(sh.v).map((x) => x * 1000); out.fL = L(sh.f); out.rL = L(sh.r); out.uL = L(sh.u);
        }
      }
      return out;
    };
    /** Hang the ship still at a point in an aerostat's frame (m), nose toward its middle, flight assist on, gear up: the step's one placement. */
    mv.place = (apId, x, y, z) => {
      const s = pl.session, sh = s.ship, ap = A.aerostatById(s.scene, apId);
      pl.devOcean({ mode: 'ground' });
      const P = V.add(ap.P, V.add(V.add(V.mul(ap.f, x / 1000), V.mul(ap.r, y / 1000)), V.mul(ap.u, z / 1000)));
      sh.fr = { kind: 'spin', id: ap.body.id }; sh.p = P; sh.v = [0, 0, 0]; sh.sc = 0; sh.mode = 'normal'; sh.gear = false; sh.throttle = 0; sh.faOff = false; sh.hatch = false;
      const look = V.sub(V.sub(ap.P, P), V.mul(ap.u, V.dot(V.sub(ap.P, P), ap.u))), up = ap.u, f = V.norm(look), r = V.norm(V.cross(f, up));
      sh.f = f; sh.r = r; sh.u = V.cross(r, f);
      s.target = `spire:${apId}`;
      return true;
    };
    /** Hang the ship still at a height (km over the 1 bar level) over a lat/lon (rad), level, nose north. */
    mv.placeHigh = (lat, lon, altKm) => {
      const s = pl.session, sh = s.ship, b = mv.body();
      pl.devOcean({ mode: 'ground' });
      const n = W.atLatLon(b, lat, lon), ax = b.basis[2], north = V.norm(V.sub(ax, V.mul(n, V.dot(ax, n))));
      sh.fr = { kind: 'spin', id: b.id }; sh.p = V.mul(n, b.R + altKm); sh.v = [0, 0, 0]; sh.sc = 0; sh.mode = 'normal'; sh.gear = false; sh.throttle = 0; sh.faOff = false; sh.hatch = false;
      sh.f = north; sh.r = V.norm(V.cross(north, n)); sh.u = n;
      return true;
    };
    /**
     * Daylight where the step is played (for its pictures: the play is the same by night): the mission clock moved on (session.mt0, the one start the clock counts from) to the
     * time in the next day of the world's turning when the sun stands `elevDeg` over the horizon at lat/lon (rad), in the morning. Returns the sun's height there (deg).
     */
    mv.dayAt = (lat, lon, elevDeg = 40) => {
      const s = pl.session, sc = s.scene, b = mv.body(), star = sc.bodies.find((q) => q.kind === 'star'), n0 = W.atLatLon(b, lat, lon), mt0 = s.mt0 + s.t;
      const elev = (mt) => { W.advance(sc, mt); const n = W.rotate(n0, b.axis, b.spin), sun = V.norm(V.sub(star ? star.c : [0, 0, 0], b.c)); return (Math.asin(Math.max(-1, Math.min(1, V.dot(n, sun)))) * 180) / Math.PI; };
      let best = mt0, bd = 1e9, prev = elev(mt0);
      for (let k = 1; k <= 400; k++) { const mt = mt0 + (b.period * k) / 400, e = elev(mt); if (e > prev && Math.abs(e - elevDeg) < bd) { bd = Math.abs(e - elevDeg); best = mt; } prev = e; }
      s.mt0 += best - mt0; W.advance(sc, s.mt0 + s.t);
      return elev(s.mt0 + s.t);
    };
    /** The game's message log since the last call (the HUD's lines and the comms'). */
    mv.log = () => { const L = window.__pilot.dev.msgs.lines || []; const out = L.slice(mv.log0).map((e) => e.text); mv.log0 = L.length; return out; };
    mv.logAll = () => (window.__pilot.dev.msgs.lines || []).map((e) => e.text);
    /** The E and Q actions where the walker stands (the game's own list: the walk's hooks). */
    mv.acts = () => { const w = pl.walkUI; try { return (w.hooks.actions(null, w.here.walker) || []).map((a) => `${a.key} ${a.label}`); } catch (e) { return [`(error: ${e.message})`]; } };
    /**
     * The walk to a place on the concourse ('gate' your pad's, 'board', 'bar', ...), found on a grid of the places the game's own walk lets you stand (world.js walkable): a Dijkstra
     * out from where the walker stands, to the standing cell within reach of the place that's nearest by the way round (not through the counters, the benches or the core).
     * mv.planWalk(kind) makes the path; mv.walkGoal(kind) says where to head next along it: { d (m to the place), turn (rad: the next point's bearing less the walker's yaw) }.
     */
    const Pm = await import('/src/walk/promenade.js'), Kl = await import('/src/walk/keel.js'), Wd = await import('/src/walk/world.js');
    mv.goalPoint = (kind) => {
      const place = pl.walkUI.place, sh = pl.session.ship;
      if (place.startsWith('promenade')) {
        const R = Pm.RING, at = (r, a) => [Math.cos(a) * r, Math.sin(a) * r];
        const A = { board: [R.ri + 1.6, Pm.SPOTS.board], bar: [R.ri + 2.6, Pm.SPOTS.bar], market: [R.ri + 3.1, Pm.SPOTS.market], outfit: [R.ri + 3.1, Pm.SPOTS.outfit], crew: [R.ri + 1.4, Pm.SPOTS.crew], gate: [R.ri + 1.2, Pm.GATE_AT[(sh.atSpire || 1) - 1]] }[kind];
        return at(A[0], A[1]);
      }
      if (place.startsWith('keel')) {
        const L = Kl.LIFTS[(sh.atSpire || 1) - 1];
        return { bar: [-20, 1.3], board: [12, 1.1], market: [21, -3.2], outfit: [21, 3.2], crew: [0, 2.8], gate: [L.at[0] + L.n[0] * 1.0, L.at[1] + L.n[1] * 1.0] }[kind];
      }
      return null;
    };
    mv.planWalk = (kind, reach = 1.1) => {
      const w = pl.walkUI, wk = w.here.walker, world = w.here.world, deck = wk.deck, goal = mv.goalPoint(kind);
      if (!goal || !wk.room) return null;
      const rs = Object.values(world.rooms), x0 = Math.min(...rs.map((r) => r.x[0])) - 1, x1 = Math.max(...rs.map((r) => r.x[1])) + 1, y0 = Math.min(...rs.map((r) => r.y[0])) - 1, y1 = Math.max(...rs.map((r) => r.y[1])) + 1, c = 0.3;
      const nx = Math.ceil((x1 - x0) / c), ny = Math.ceil((y1 - y0) / c), ok = new Uint8Array(nx * ny), dist = new Float64Array(nx * ny).fill(Infinity), from = new Int32Array(nx * ny).fill(-1);
      // (a standing cell: inside a room's outline, clear of its walls (the edges no doorway opens in) and of its furniture by the walker's girth)
      const R0 = 0.32, sd = (x, y, a, b) => { const ex = b[0] - a[0], ey = b[1] - a[1], l2 = ex * ex + ey * ey, t = l2 ? Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / l2)) : 0; return Math.hypot(x - a[0] - ex * t, y - a[1] - ey * t); };
      const walls = rs.flatMap((r) => (r.edges || []).filter((e) => !world.doors.some((d) => sd(d.at[0], d.at[1], e[0], e[1]) < 0.02)));
      const blocks = rs.flatMap((r) => r.blocks);
      const stand = (x, y) => !!Wd.roomAt(world, deck, x, y) && !walls.some((e) => sd(x, y, e[0], e[1]) < R0) && !blocks.some((b) => x > b.x[0] - R0 && x < b.x[1] + R0 && y > b.y[0] - R0 && y < b.y[1] + R0);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) ok[j * nx + i] = stand(x0 + (i + 0.5) * c, y0 + (j + 0.5) * c) ? 1 : 0;
      const cx = (i) => x0 + (i + 0.5) * c, cy = (j) => y0 + (j + 0.5) * c;
      const si = Math.max(0, Math.min(nx - 1, Math.floor((wk.x - x0) / c))), sj = Math.max(0, Math.min(ny - 1, Math.floor((wk.y - y0) / c)));
      const q = [[0, si, sj]]; dist[sj * nx + si] = 0; ok[sj * nx + si] = 1;
      while (q.length) {
        let m = 0; for (let k = 1; k < q.length; k++) if (q[k][0] < q[m][0]) m = k;
        const [d, i, j] = q[m]; q[m] = q[q.length - 1]; q.pop();
        if (d > dist[j * nx + i]) continue;
        for (const [di, dj, wgt] of [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]]) {
          const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nx || b >= ny || !ok[b * nx + a]) continue;
          if (di && dj && (!ok[j * nx + a] || !ok[b * nx + i])) continue; // (no corner cut past a block)
          const nd = d + wgt; if (nd < dist[b * nx + a]) { dist[b * nx + a] = nd; from[b * nx + a] = j * nx + i; q.push([nd, a, b]); }
        }
      }
      // the end: the reachable standing cell within reach of the place, nearest the walker by the way round
      let end = -1, bd = Infinity;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; if (dist[k] < bd && Math.hypot(cx(i) - goal[0], cy(j) - goal[1]) < reach) { bd = dist[k]; end = k; } }
      if (end < 0) return (mv.path = { kind, pts: [], goal, none: true });
      const pts = [];
      for (let k = end; k >= 0; k = from[k]) pts.push([cx(k % nx), cy(Math.floor(k / nx))]);
      pts.reverse();
      return (mv.path = { kind, pts, goal, at: 0, len: bd * c });
    };
    mv.walkGoal = (kind) => {
      const w = pl.walkUI, wk = w.here.walker;
      if (!mv.path || mv.path.kind !== kind || w.place !== mv.path.place) { if (!mv.planWalk(kind)) return null; mv.path.place = w.place; }
      const P = mv.path, goal = P.goal, d = Math.hypot(goal[0] - wk.x, goal[1] - wk.y);
      if (!P.pts.length) return { d, turn: 0, x: wk.x, y: wk.y, yaw: wk.yaw, reach: 0.9, none: true };
      // (the nearest point of the path from where it got to, then a meter on)
      let bi = P.at, bd = Infinity;
      for (let k = P.at; k < Math.min(P.pts.length, P.at + 30); k++) { const q = P.pts[k], dd = Math.hypot(q[0] - wk.x, q[1] - wk.y); if (dd < bd) { bd = dd; bi = k; } }
      P.at = bi;
      const end = P.pts[P.pts.length - 1], tgt = P.pts[Math.min(P.pts.length - 1, bi + 4)], left = Math.hypot(end[0] - wk.x, end[1] - wk.y);
      let turn = Math.atan2(tgt[1] - wk.y, tgt[0] - wk.x) - wk.yaw; while (turn > Math.PI) turn -= 2 * Math.PI; while (turn < -Math.PI) turn += 2 * Math.PI;
      return { d: left < 0.35 ? Math.min(d, 0.5) : left + 0.4, toPlace: d, turn, x: wk.x, y: wk.y, yaw: wk.yaw, reach: 0.6, via: bi + 4 < P.pts.length - 1 };
    };
  }, MAVIS.body);
  await ev(WRAP_SOUND).catch(() => false); // (the one-shots counted by name: the sound object is the game's, made at boot)
}

// ───────── the audio and memory readings, each step ─────────
let audioRows = [], audioTimer = null;
/** Read the page every 5 s while a step runs (tools/audio-probe.mjs); the rows kept even if the page dies. */
function audioWatch(on) {
  clearInterval(audioTimer); audioTimer = null;
  if (!on) return;
  audioRows = [];
  const t0 = Date.now();
  let busy = false;
  audioTimer = setInterval(async () => {
    if (busy || !p) return;
    busy = true;
    try {
      await ev(WRAP_SOUND).catch(() => false);
      const a = await readAudioProbe(p);
      if (!a) return;
      const row = { s: Math.round((Date.now() - t0) / 1000), heapMB: a.heapMB, liveNodes: a.liveNodes, liveSources: a.liveSources, nodesPerS: a.perS ? a.perS.created : null, paramsPerS: a.perS ? a.perS.params : null, fps: a.perS ? a.perS.fps : null, nonFinite: a.nonFinite, outOfRange: a.outOfRange, errors: a.errors, ctx: a.ctxState, plays: a.playsSince || {}, rssMB: browserRss() };
      audioRows.push(row);
      if (VERBOSE || audioRows.length % 6 === 1) console.log(`    audio ${row.s} s: heap ${row.heapMB} MB, nodes ${row.liveNodes} (sources ${row.liveSources}, ${row.nodesPerS ?? "-"}/s made), params ${row.paramsPerS ?? "-"}/s at ${row.fps ?? "-"} fps, non-finite ${row.nonFinite}, out of range ${row.outOfRange}, context errors ${row.errors} (${row.ctx}), plays ${JSON.stringify(row.plays)}, rss ${JSON.stringify(row.rssMB)}`);
    } catch { /* the page closed or crashed: the rows so far stay */ } finally { busy = false; }
  }, 5000);
}
/** At a step's end: the readings and the probe's totals kept, and checked (no value that isn't finite, no context lost). */
async function audioReport() {
  audioWatch(false);
  const sum = await audioProbeSummary(p).catch(() => null);
  const rows = audioRows, max = (k) => rows.reduce((m, r) => Math.max(m, r[k] ?? 0), 0);
  cur.data.audio = { samples: rows, peak: { heapMB: max('heapMB'), liveNodes: max('liveNodes'), liveSources: max('liveSources'), paramsPerS: max('paramsPerS') }, summary: sum };
  if (!sum) { note('no audio reading at the end of the step (the page gone, or no sound)'); return; }
  check('no value that is not finite reached Web Audio', sum.nonFinite === 0, `${sum.nonFinite} of ${sum.paramCalls} param calls${sum.nonFiniteSamples.length ? `; first: ${sum.nonFiniteSamples[0].method}(${sum.nonFiniteSamples[0].v}) at ${sum.nonFiniteSamples[0].at}` : ''}`, '0');
  check('the AudioContext had no error', !sum.errors.length, sum.errors.length ? JSON.stringify(sum.errors.slice(0, 3)) : 'none', 'none');
  if (sum.outOfRange) note(`${sum.outOfRange} audio param values out of range (clamped by the browser); first: ${JSON.stringify(sum.outOfRangeSamples[0])}`);
}

// ───────── the checks ─────────
const results = {};
let cur = null;
const check = (name, ok, value, expect) => { cur.checks.push({ name, ok: !!ok, value: typeof value === 'number' ? Math.round(value * 100) / 100 : value, expect }); console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}: ${typeof value === 'object' ? JSON.stringify(value) : value}${expect !== undefined ? ` (want ${expect})` : ''}`); return !!ok; };
const note = (s) => { cur.notes.push(s); console.log('  note:', s); };
const st = (ap) => ev((ap) => window.__mv.st(ap), ap);
const log = () => ev(() => window.__mv.log());
let seenLog = [];
const logNow = async () => { const l = await log(); seenLog.push(...l); if (VERBOSE) for (const x of l) console.log('   log:', x); return l; };

/**
 * Fly the ship by keys to a point in an aerostat's frame (m): each tick the error in the ship's axes, a wanted velocity from it (capped by `vmax` and by how near), and the keys held for
 * part of the tick to get there (Q/E sideways, Space/C up and down, Shift+W/S the throttle for fore and aft); the yaw holds the nose on `face` (a heading in the aerostat's frame) when given.
 * Stops within `tol` m (and `vtol` m/s) or after `ms`. Returns the last state.
 */
async function flyTo(ap, goal, { tol = 25, vtol = 4, ms = 240000, vmax = 50, vzmax = 30, face = null, faceGoal = false, tick = 260, quiet = false } = {}) {
  const t0 = Date.now();
  let s = await st(ap), n = 0;
  while (Date.now() - t0 < ms) {
    s = await st(ap);
    if (!s.loc || s.mode !== 'normal') break;
    const e = goal.map((g, i) => g - s.loc[i]), dist = Math.hypot(...e), sp = Math.hypot(...s.vel);
    if (dist < tol && sp < vtol) break;
    const plan = padPlan(s, e, { vmax, vzmax, face: faceGoal && Math.hypot(e[0], e[1]) > 600 ? Math.atan2(e[1], e[0]) : face }); // (faceGoal: the nose turned to the goal while it's far: a long way flown tail first is slow)
    if (!quiet && VERBOSE && n++ % 8 === 0) console.log(`    d ${dist.toFixed(0)} m e [${e.map((x) => x.toFixed(0))}] v [${s.vel.map((x) => x.toFixed(1))}] thr ${s.throttle.toFixed(2)} keys ${JSON.stringify(plan)}`);
    // the throttle first (Shift held only for it, no other key pressed meanwhile: Shift+C is the role panel)
    if (plan.thr) { await p.keyboard.down('Shift'); await p.keyboard.down(plan.thr.key); await sleep(plan.thr.ms); await p.keyboard.up(plan.thr.key); await p.keyboard.up('Shift'); }
    const keys = [...(plan.side ? [plan.side.key] : []), ...(plan.up ? [plan.up.key] : []), ...(plan.yaw ? [plan.yaw.key] : [])];
    await hold(keys);
    // each key for its share of the tick
    const ends = [plan.side, plan.up, plan.yaw].filter(Boolean).map((q) => ({ key: q.key, at: q.ms })).sort((a, b) => a.at - b.at);
    let t = 0;
    // (a key wanted the whole tick stays down into the next: the probe's read between ticks would otherwise let it go for as long again)
    for (const x of ends) { if (x.at >= tick) break; if (x.at > t) await sleep(x.at - t); t = Math.max(t, x.at); await p.keyboard.up(x.key); held.delete(x.key); }
    if (tick > t) await sleep(tick - t);
  }
  await releaseAll();
  return s;
}

/** Turn the nose to a pitch (degrees, up positive) by the arrows (the pitch keys), the wings kept level by the game's flight assist. */
async function pitchTo(deg, ms = 30000) {
  const t0 = Date.now();
  let s = await st(null);
  while (Date.now() - t0 < ms && s.pitchDeg != null && Math.abs(s.pitchDeg - deg) > 4) {
    const k = s.pitchDeg > deg ? 'ArrowDown' : 'ArrowUp';
    await hold([k]); await sleep(Math.min(300, Math.abs(s.pitchDeg - deg) * 12)); await releaseAll();
    s = await st(null);
  }
  return s;
}
/** Let the climb or sink die away (flight assist, nothing held) until the vertical speed is small. */
async function settleZ(ap, ms = 20000) { return until(async () => { const s = await st(ap); return Math.abs(s.vz || 0) < 3 ? s : null; }, ms, 250); }
/** Cut the throttle (X) and let flight assist bring the ship to rest. */
async function settle(ap, ms = 8000) { await tap('x'); return until(async () => { const s = await st(ap); return s.vel && Math.hypot(...s.vel) < 1.5 ? s : null; }, ms, 200).then(async (s) => s || st(ap)); }

/** Down onto the pad under the ship, gear down: C held for part of each tick, slow near the top. Returns the state when landed (or the last). */
async function setDown(ap, padTop, padXY, { ms = 300000 } = {}) {
  const t0 = Date.now();
  let s = await st(ap), prog = 0;
  if (!s.gear) await tap('l');
  while (Date.now() - t0 < ms) {
    s = await st(ap);
    if (s.mode === 'landed' || !s.loc) break;
    const h = s.loc[2] - padTop, vz = s.vel[2], want = -Math.max(2, Math.min(25, h * 0.15));
    if (VERBOSE && (prog++ % 12 === 0)) console.log(`    down h ${h.toFixed(1)} m vz ${vz.toFixed(1)} want ${want.toFixed(1)} off ${Math.hypot(padXY[0] - s.loc[0], padXY[1] - s.loc[1]).toFixed(1)} m gear ${s.gear} mode ${s.mode}`);
    const e = [padXY[0] - s.loc[0], padXY[1] - s.loc[1], 0];
    const plan = padPlan(s, e, { vmax: 12, vzmax: 0, face: null });
    const k = [];
    if (plan.side) k.push(plan.side.key);
    const down = vz > want + 1 ? pwm(Math.min(1, (vz - want) / 20), 260) : 0;
    if (down) k.push('c');
    if (vz < want - 3) k.push(' ');
    await hold(k);
    await sleep(Math.max(40, Math.min(260, down || 140)));
    if (down) { await p.keyboard.up('c'); held.delete('c'); }
    await sleep(Math.max(0, 260 - (down || 140)));
  }
  await releaseAll();
  return s;
}

// ───────── the steps ─────────
const BODIES = {};

/** Flying in and out of the cloud layers: from 120 km over the 1 bar level down through the layers to the storm deck (about 3 bar) and back up, by keys, the air read on the way. */
BODIES.clouds = async () => {
  await ev(() => window.__mv.placeHigh(0.2, 1.4, 60));
  await sleep(2000);
  const a = await st(null);
  check('placed high over the clouds, in the giant\'s air', a.altKm > 50 && a.air, `${a.altKm.toFixed(1)} km, ${a.air ? a.air.bar.toExponential(2) : '-'} bar`, '> 50 km');
  await shot('clouds-1-high', '60 km over the 1 bar level, looking north over the cloud tops');
  // the nose down 70 degrees (the arrows), then the throttle full (W held) and C (on SwiftShader the game's clock runs at about a third of real time,
  // so the 90 km down and back take most of an hour of wall time: the loops' limits are long)
  const marks = [40, 18, 4, -12, -30];
  const seen = [];
  await pitchTo(-70);
  let s = await st(null), t0 = Date.now(), i = 0, maxBar = 0, prog = 0;
  await hold(['w', 'c']);
  while (Date.now() - t0 < 2400000 && i < marks.length) {
    s = await st(null);
    if (!s.air) break;
    maxBar = Math.max(maxBar, s.air.bar);
    if (VERBOSE && (prog++ % 20 === 0)) console.log(`    down ${s.altKm.toFixed(1)} km ${s.air.bar.toFixed(3)} bar pitch ${s.pitchDeg.toFixed(0)} vz ${s.vz.toFixed(0)} m/s`);
    if (s.altKm < marks[i]) {
      await releaseAll();
      seen.push({ altKm: +s.altKm.toFixed(1), bar: +s.air.bar.toFixed(3), clouds: s.air.clouds, windMS: Math.round(s.air.windMS), tempK: Math.round(s.air.tempK), hull: s.hull });
      await shot(`clouds-2-down-${String(i + 1)}`, `on the way down: ${s.altKm.toFixed(0)} km, ${s.air.bar.toFixed(2)} bar`);
      i++;
      await hold(['w', 'c']);
    }
    if (s.air.bar > 3.2) break;
    await sleep(250);
  }
  await releaseAll(); await tap('x');
  s = await st(null);
  cur.data.down = seen;
  check('flew down through the layers by keys to the storm deck', maxBar > 2, `${maxBar.toFixed(2)} bar at ${s.altKm === undefined ? 'out of the giant\'s air' : `${s.altKm.toFixed(1)} km`}`, '> 2 bar');
  check('the hull held (rated 10 bar)', s.hull === undefined || s.hull > 0.5, s.hull, '> 0.5');
  // and back up: the nose up, Space, the throttle full
  await pitchTo(70);
  t0 = Date.now();
  await hold(['w', ' ']);
  const up = [];
  let j = 0; const upMarks = [-10, 10, 30, 55];
  while (Date.now() - t0 < 2400000 && j < upMarks.length) {
    s = await st(null);
    if (!s.air) break;
    if (s.altKm > upMarks[j]) { await releaseAll(); up.push({ altKm: +s.altKm.toFixed(1), bar: +s.air.bar.toFixed(4) }); if (j === 1 || j === 3) await shot(`clouds-3-up-${j}`, `climbing out: ${s.altKm.toFixed(0)} km, ${s.air.bar.toFixed(3)} bar`); j++; await hold(['w', ' ']); }
    await sleep(250);
  }
  await releaseAll(); await tap('x');
  cur.data.up = up;
  check('climbed back out over the cloud tops', j >= 4, `${s.altKm.toFixed(1)} km`, '> 55 km');
  const l = await logNow();
  cur.data.log = l.slice(-30);
};

/** An aerostat played through: the approach and docking request, a landing on every pad, the tube, the concourse walked, the services, its traffic seen. */
async function aerostatStep(ap) {
  const info = await ev(async (ap) => { const A = await import('/src/flight/aerostat.js'), sp = A.aerostatById(window.__pilot.session.scene, ap), K = A.kindOf(sp); return { name: sp.name, kind: sp.kind, pads: K.pads(), top: K.padTop(), r: K.padR(), concourse: K.concourse }; }, ap);
  cur.data.pads = {};
  // 1. the approach: 5 km out, level with its deck, still; request docking
  await ev(([ap]) => window.__mv.place(ap, -5000, 1200, 300), [ap]);
  await sleep(2500);
  await logNow();
  await shot(`${ap}-1-approach`, `${info.name} from 5 km out`);
  await tap('b');
  await sleep(600);
  let s = await st(ap);
  const l1 = await logNow();
  check('docking requested (B): a pad given', s.dockSpire >= 1, `pad ${s.dockSpire}; "${l1.filter((x) => /cleared|pad/i.test(x)).slice(-1)[0] || ''}"`, 'a pad');
  // traffic: the aerostat's own ships about it
  const traffic = await ev(async (ap) => { const T = await import('/src/flight/spiretraffic.js'), A = await import('/src/flight/aerostat.js'), s = window.__pilot.session, sp = A.aerostatById(s.scene, ap); const t = T.spireTrafficAt(s.scene, sp, s.systemId, s.scene.t); return t ? { n: (t.ships || t).length } : null; }, ap).catch((e) => ({ err: String(e.message || e).slice(0, 120) }));
  cur.data.traffic = traffic;
  check('its traffic is there (ships to and from its pads)', traffic && (traffic.n > 0), JSON.stringify(traffic), '> 0');
  // the pads in order: the given one first, then the rest
  const order = [s.dockSpire, ...info.pads.map((q) => q.n).filter((n) => n !== s.dockSpire)];
  for (const n of order) {
    const pad = info.pads.find((q) => q.n === n), hz = info.top + 160;
    const first = n === order[0];
    console.log(` pad ${n}`);
    // over the pad (along its arm on the spire: out past its edge first, so the tower and envelope are never crossed)
    const dl = Math.hypot(pad.x, pad.y) || 1, outK = info.kind === 'spire' ? 1 + 420 / dl : 1;
    const via = info.kind === 'spire' ? [pad.x * outK, pad.y * outK, hz] : [pad.x, pad.y + (pad.y >= 0 ? 0 : 0), hz];
    const t0 = Date.now();
    s = await flyTo(ap, via, { tol: 40, vtol: 6, vmax: first ? 60 : 35 });
    s = await flyTo(ap, [pad.x, pad.y, hz], { tol: 20, vtol: 3, vmax: 25 });
    s = await settle(ap);
    const off = Math.hypot(s.loc[0] - pad.x, s.loc[1] - pad.y);
    check(`pad ${n}: flown over it by keys`, off < info.r * 0.6, `${off.toFixed(0)} m off its middle, ${(s.loc[2] - info.top).toFixed(0)} m up, ${((Date.now() - t0) / 1000).toFixed(0)} s`, `< ${Math.round(info.r * 0.6)} m`);
    if (first) await shot(`${ap}-2-over-pad${n}`, `over pad ${n}, cleared, gear coming down`);
    s = await setDown(ap, info.top, [pad.x, pad.y]);
    await sleep(800);
    s = await st(ap);
    const l2 = await logNow();
    const ok = check(`pad ${n}: landed on it`, s.mode === 'landed' && s.atSpire === n, `${s.mode}, atSpire ${s.atSpire}, knock ${Math.round(s.impact)}; "${l2.filter((x) => /pad|Landed|Down on/i.test(x)).slice(-1)[0] || ''}"`, `landed on ${n}`);
    cur.data.pads[n] = { ok, off: Math.round(off), s: ((Date.now() - t0) / 1000) | 0, impact: Math.round(s.impact) };
    if (!ok) { note(`pad ${n}: not landed (${s.mode}), the rest of the pad left`); await ev(([ap]) => window.__mv.place(ap, -3000, 0, 300), [ap]); await sleep(1000); continue; }
    // the tube: cleared, it comes out and seals in four seconds; then the port's ours
    if (!s.dockSpire) { await tap('b'); await sleep(500); }
    const sealed = await until(async () => { const q = await st(ap); return q.tubeT >= 1 && q.at ? q : null; }, 30000, 300);
    s = await st(ap);
    check(`pad ${n}: the boarding tube out and sealed, the port's services ours`, !!sealed, `tube ${s.tubeT.toFixed(2)}, at ${s.at}`, `spire:${ap}`);
    if (first) {
      await shot(`${ap}-3-landed-pad${n}`, `down on pad ${n}, the boarding tube sealed to the airlock`);
      await ev(() => window.__pilot.dev.setView('ship', 'chase'));
      await shot(`${ap}-3b-landed-pad${n}-chase`, `down on pad ${n} from behind: the ship on the pad, the tube`);
      await ev(() => window.__pilot.dev.setView('ship', 'bridge'));
      await walkAndServices(ap, info, n);
    }
    // off again: launch (Shift+L), up clear of the pad
    await shiftTap('l');
    await sleep(1500);
    s = await st(ap);
    const l3 = await logNow();
    if (s.mode === 'landed') { await hold([' ']); await sleep(1500); await releaseAll(); s = await st(ap); }
    check(`pad ${n}: lifted off (Shift+L)`, s.mode === 'normal', `${s.mode}; "${l3.slice(-1)[0] || ''}"`, 'normal');
    await hold([' ']); await sleep(2500); await releaseAll(); if ((await st(ap)).gear) await tap('l');
  }
}

/** From the helm: out of the seat, to the airlock, through the boarding tube to the concourse; walked to its board and counters, the services opened, a drink; back aboard. */
async function walkAndServices(ap, info, padN) {
  const wantPlace = info.concourse === 'keel' ? 'keel' : 'promenade';
  // the services from the seat: the docked menu (Enter)
  await tap('Enter');
  await sleep(700);
  let s = await st(ap);
  const menuUp = s.panel || (await ev(() => !!(window.__pilot.session && window.__pilot.session.dockMenu)));
  cur.data.servicesFromSeat = s.panel;
  check('the services from the seat (Enter)', !!menuUp, `panel ${s.panel}`, 'a panel');
  await shot(`${ap}-4-services`, 'the port\'s services from the seat');
  for (let i = 0; i < 3 && (await st(ap)).panel; i++) { await tap('Escape'); await sleep(300); }
  // out of the seat (Escape): walking the ship
  await tap('Escape');
  await sleep(900);
  s = await st(ap);
  check('out of the seat (Escape): on foot aboard', !s.flying && s.place === 'ship', `flying ${s.flying}, place ${s.place}`, 'on foot, ship');
  // (placed at the airlock's outer hatch: the survey ship's own decks between the bridge and the airlock are not what is tested here)
  await ev(() => { const w = window.__pilot.walkUI, r = w.world.rooms.airlock; w.here.walker.place('airlock', (r.x[0] + r.x[1]) / 2, r.y[0] + 1.2); w.here.walker.yaw = -Math.PI / 2; });
  await sleep(500);
  const acts = await actions();
  check('at the airlock\'s outer hatch: the boarding tube offered', acts.some((a) => /THROUGH THE (BOARDING )?TUBE/.test(a)), acts.join(' | '), 'E THROUGH THE ... TUBE TO ...');
  const tubeLabel = acts.find((a) => /THROUGH THE (BOARDING )?TUBE/.test(a)) || '';
  cur.data.tubeLabel = tubeLabel;
  check(`the hatch's label names where the tube goes (${wantPlace === 'keel' ? 'the Keel Gallery' : 'the promenade'})`, wantPlace === 'keel' ? /KEEL|GALLERY/.test(tubeLabel) : /PROMENADE/.test(tubeLabel), tubeLabel, wantPlace);
  await tap('e');
  await sleep(1500);
  s = await st(ap);
  check(`through the tube into the ${wantPlace === 'keel' ? 'Keel Gallery' : 'ring promenade'}`, String(s.place).startsWith(wantPlace), s.place, `${wantPlace}:${ap}`);
  await shot(`${ap}-5-concourse-arrival`, `arrived in the ${wantPlace === 'keel' ? 'Keel Gallery' : 'Ring Promenade'} by the tube from pad ${padN}`);
  // its counters: walked to each and used
  for (const kind of ['board', 'market', 'outfit', 'crew', 'bar']) {
    const got = await walkTo(async () => ev(([k]) => window.__mv.walkGoal && window.__mv.walkGoal(k), [kind]), 240000); // (on SwiftShader under load the walk runs at a third of real time: 30 m is a couple of minutes)
    const a = await actions();
    const want = { board: /CONTRACTS/, market: /MARKET/, outfit: /OUTFITTER/, crew: /CREW BOARD/, bar: /DRINK|COFFEE/ }[kind];
    const act = a.find((x) => want.test(x));
    check(`walked to the ${kind}: "${act || '?'}" offered`, !!act, `${got ? got.d : '?'} m; ${a.join(' | ')}`, String(want));
    if (!act) continue;
    await tap('e');
    await sleep(900);
    s = await st(ap);
    const l = await logNow();
    if (kind === 'bar') check('a drink at the bar: paid for, a rumor heard', l.some((x) => /You drink/.test(x)), l.filter((x) => /drink/i.test(x)).slice(-1)[0] || l.slice(-1)[0], 'You drink ...');
    else {
      check(`the ${kind} opened the services (${s.flying}, ${s.panel})`, s.panel === 'services', s.panel, 'services');
      if (kind === 'board') { await shot(`${ap}-6-board`, 'the contracts terminal on the concourse'); cur.data.board = await ev(() => { const P = window.__pilot.panel; return P ? { tab: P.tab, rows: (P.items || P.rows || []).length } : null; }); }
      for (let i = 0; i < 3 && (await st(ap)).panel; i++) { await tap('Escape'); await sleep(300); }
    }
  }
  await shot(`${ap}-7-concourse`, `the ${wantPlace === 'keel' ? 'Keel Gallery' : 'Ring Promenade'}`);
  // back to the gate and aboard
  await walkTo(async () => ev(() => window.__mv.walkGoal && window.__mv.walkGoal('gate')), 240000);
  let ga = await actions();
  // (once in a while the walker comes to rest just outside the gate's reach as the keys let go, at SwiftShader's frame rate: the path planned again from there and walked)
  if (!ga.some((x) => /BACK ABOARD/.test(x))) { note(`the gate not in reach at the first try (${JSON.stringify(await ev(() => { const w = window.__pilot.walkUI.here.walker; return [w.x, w.y]; }))}): walked again`); await walkTo(async () => ev(() => window.__mv.walkGoal && window.__mv.walkGoal('gate')), 60000); ga = await actions(); }
  check('back at the gate: "BACK ABOARD" offered', ga.some((x) => /BACK ABOARD/.test(x)), ga.join(' | '), 'BACK ABOARD (PAD n)');
  await tap('e');
  await sleep(1200);
  s = await st(ap);
  check('back aboard', s.place === 'ship', s.place, 'ship');
  // back to the helm (the decks between are the survey ship's own: the helm taken as the seat's E does)
  await ev(() => window.__pilot.takeHelm());
  await sleep(800);
  s = await st(ap);
  check('at the helm again', s.flying === 'ship', s.flying, 'ship');
}

/** The E actions offered where the walker stands. */
const actions = () => ev(() => { const w = window.__pilot.walkUI; try { return (window.__mv.acts ? window.__mv.acts() : []); } catch (e) { return [String(e.message)]; } void w; });

/** Walk by keys (W, the arrows) toward a goal the page names ({ x, y, room } in the walker's place); returns { d } when within reach. */
let yawSign = 0; // (which way ArrowRight turns the walker's yaw: found the first time)
async function walkTo(goalFn, ms) {
  const t0 = Date.now();
  await ev(() => { window.__mv.path = null; });
  let g = await goalFn(), last = null, n = 0;
  if (g && !yawSign) { await hold(['ArrowRight']); await sleep(250); await releaseAll(); const g2 = await goalFn(); yawSign = g2.yaw > g.yaw ? 1 : -1; g = g2; }
  while (g && Date.now() - t0 < ms) {
    if (g.d < (g.reach || 0.9)) { await releaseAll(); return g; }
    const k = [];
    if (Math.abs(g.turn) > 0.25) k.push(g.turn * yawSign > 0 ? 'ArrowRight' : 'ArrowLeft');
    if (Math.abs(g.turn) < 0.9) k.push('w');
    await hold(k);
    await sleep(Math.abs(g.turn) > 0.25 ? 120 : 200);
    last = g; g = await goalFn();
    if (VERBOSE && g && (n++ % 6 === 0)) console.log(`    walk ${g.x.toFixed(2)},${g.y.toFixed(2)} yaw ${g.yaw.toFixed(2)} turn ${g.turn.toFixed(2)} d ${g.d.toFixed(1)}${g.via ? ' via' : ''} keys ${k.join('+')}`);
  }
  await releaseAll();
  return g || last;
}

// (the sampling and lightning steps are below)
BODIES.sagan = () => aerostatStep('sagan');
BODIES.huygens = () => aerostatStep('huygens');
/** The concourse alone (for its pictures on the card, or to look again at a walk): placed down on pad 2 with the tube sealed, as the aerostat's own step leaves it. */
async function walkOnly(ap) {
  const info = await ev(async (ap) => { const A = await import('/src/flight/aerostat.js'), pl = window.__pilot, s = pl.session, sh = s.ship, sp = A.aerostatById(s.scene, ap), K = A.kindOf(sp), q = K.pads()[1];
    window.__mv.place(ap, q.x, q.y, K.padTop() + 12);
    sh.mode = 'landed'; sh.gear = true; sh.atSpire = q.n; sh.dockSpire = q.n; sh.spireId = sp.id; sh.tubeT = 0.99; sh.f = sp.f; sh.r = sp.r; sh.u = sp.u;
    return { name: sp.name, kind: sp.kind, pads: K.pads(), top: K.padTop(), r: K.padR(), concourse: K.concourse }; }, ap);
  await until(async () => { const q = await st(ap); return q.at ? q : null; }, 20000, 300);
  await walkAndServices(ap, info, 2);
}
BODIES['sagan-walk'] = () => walkOnly('sagan');
BODIES['huygens-walk'] = () => walkOnly('huygens');

BODIES.sampling = async () => {
  const done = [];
  const only = opt('--bands', '0,1,2').split(',').map(Number); // (--bands 1,2: only those of the three, as a run cut short is played again)
  for (const [i, band] of [[0, 'upper deck'], [1, 'storm deck'], [2, 'deep']].filter(([i]) => only.includes(i))) {
    console.log(` band ${band}`);
    // (the aerostat whose board has this band now: each board is fresh every four hours of the mission clock, three of its six rows air samples of a band drawn at random)
    // (neither board has it now: the mission clock moved on a board's period at a time, up to a day, as a pilot would wait for the next board; a placement, as the morning is)
    const ap = await ev(async (i) => {
      const M = await import('/src/flight/missions.js'), W = await import('/src/flight/world3d.js'), s = window.__pilot.session, want = M.AIR_BANDS[i].bar[0];
      for (let k = 0; k < 7; k++) {
        if (k) { s.mt0 += M.BOARD_S; W.advance(s.scene, s.mt0 + s.t); }
        for (const id of i === 1 ? ['huygens', 'sagan'] : ['sagan', 'huygens']) if (M.board(s.scene, { id: `spire:${id}` }, s.scene.mt).some((m) => m.kind === 'airsample' && m.target.bar[0] === want)) return id;
      }
      return null;
    }, i);
    if (!ap) { note(`${band}: neither aerostat's board has it at this hour (mission clock ${Math.round(await ev(() => window.__pilot.session.scene.mt))} s); a board turns over every four hours`); done.push({ band, none: true }); continue; }
    const r = await sampleBand(ap, i);
    done.push(r);
  }
  cur.data.bands = done;
};

/**
 * On the spire, from wherever the ship is to the outside of a pad's arm, the long way round (out past the pads' edges, a quarter of the way round at a time): never across the
 * tower, the ring deck or another pad's arm (as a pilot flies it; a straight line from one pad to the one across goes through the core and stops there). The carrier: nothing.
 */
async function roundTo(ap, info, pad, hz) {
  if (info.kind !== 'spire') return;
  const dl = Math.hypot(pad.x, pad.y), R = dl + 420, aT = Math.atan2(pad.y, pad.x);
  let s = await st(ap);
  let a = Math.atan2(s.loc[1], s.loc[0]);
  let d = aT - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
  if (Math.abs(d) < 0.2 && Math.hypot(s.loc[0], s.loc[1]) > dl * 0.7) return; // (already on that pad's side)
  const steps = Math.max(1, Math.ceil(Math.abs(d) / (Math.PI / 2)));
  for (let k = 0; k <= steps; k++) { const ak = a + (d * k) / steps; await flyTo(ap, [Math.cos(ak) * R, Math.sin(ak) * R, hz], { tol: 60, vtol: 8, vmax: 40 }); }
}
/** Take a sampling contract of band i from an aerostat's board (docked there), fly down to the band, the scoop out, held, back up and hand it in. */
async function sampleBand(ap, i) {
  const want = bandOf(i);
  // docked at the aerostat: placed on its pad gear down and cleared (the landing was played in its own step)
  await ev(async ([ap]) => {
    const A = await import('/src/flight/aerostat.js'), pl = window.__pilot, s = pl.session, sp = A.aerostatById(s.scene, ap), K = A.kindOf(sp), q = K.pads()[0];
    window.__mv.place(ap, q.x, q.y, K.padTop() + 60);
  }, [ap]);
  await sleep(800);
  await tap('b'); await sleep(500);
  let s = await st(ap);
  const info = await ev(async (ap) => { const A = await import('/src/flight/aerostat.js'), sp = A.aerostatById(window.__pilot.session.scene, ap), K = A.kindOf(sp); return { kind: sp.kind, pads: K.pads(), top: K.padTop() }; }, ap);
  const pad = info.pads.find((q) => q.n === s.dockSpire) || info.pads[0];
  await roundTo(ap, info, pad, info.top + 60);
  await flyTo(ap, [pad.x, pad.y, info.top + 60], { tol: 20, vtol: 3, vmax: 30 });
  await settle(ap);
  s = await setDown(ap, info.top, [pad.x, pad.y]);
  await until(async () => { const q = await st(ap); return q.at ? q : null; }, 20000, 300);
  s = await st(ap);
  const out = { ap, band: want.name, docked: !!s.at };
  if (!s.at) { check(`${want.name}: docked at ${ap} to take the contract`, false, `${s.mode} ${s.at}`, 'docked'); return out; }
  // the board: services (Enter), the MISSIONS tab, the rows; the one of this band taken (Enter on it)
  const pick = await ev(async ([i]) => {
    const pl = window.__pilot, s = pl.session, M = await import('/src/flight/missions.js');
    const port = { id: s.at, name: pl.portName ? pl.portName(s.at) : s.at };
    // every board period in reach until one has this band (the board changes with the mission clock: this only looks, the board's own keys take it)
    const rows = M.board(s.scene, { ...port, faction: null }, s.scene.mt);
    return { rows: rows.map((m) => ({ kind: m.kind, title: m.title, bar: m.target && m.target.bar })), want: M.AIR_BANDS[i] };
  }, [i]);
  out.board = pick.rows.map((r) => r.title);
  const idx = pick.rows.findIndex((r) => r.kind === 'airsample' && r.bar && r.bar[0] === pick.want.bar[0]);
  check(`${want.name}: the aerostat's board offers air samples (${pick.rows.filter((r) => r.kind === 'airsample').length} of ${pick.rows.length})`, pick.rows.some((r) => r.kind === 'airsample'), pick.rows.map((r) => r.title).join(' | ').slice(0, 300), 'some Sample: ...');
  const taken = await takeFromBoard(ap, (m) => m.kind === 'airsample' && m.bar && m.bar[0] === pick.want.bar[0], idx);
  out.taken = taken;
  if (!check(`${want.name}: a sampling contract for ${pick.want.bar[0]}-${pick.want.bar[1]} bar taken off the board`, taken && taken.ok, taken ? taken.title : 'none', 'taken')) return out;
  // off the pad, down to the band, the scoop out (Home), held, back up
  await shiftTap('l'); await sleep(1200); await hold([' ']); await sleep(2500); await releaseAll(); if ((await st(ap)).gear) await tap('l');
  s = await st(ap);
  // out from under the aerostat first, then the nose down, full throttle (W held) and C: a dive to near the band, level, then C and Space to hold it
  await flyTo(ap, [pad.x * 3 + 2500, pad.y * 3, info.top + 200], { tol: 200, vtol: 15, vmax: 60 });
  await tap('x');
  let t0 = Date.now(), mission = null, maxBar = 0, scoop = false, dive = true, prog = 0;
  const mid = (want.bar[0] + want.bar[1]) / 2;
  await pitchTo(-55);
  while (Date.now() - t0 < 900000) {
    s = await st(ap);
    if (!s.air) break;
    maxBar = Math.max(maxBar, s.air.bar);
    mission = await ev((id) => { const m = window.__pilot.profile.missions.find((x) => x.id === id); return m ? { filled: m.filled || 0, need: m.target && m.target.need, stage: m.stage, ready: m.ready || null } : null; }, taken.id);
    if (mission && (mission.stage === 'return' || mission.ready)) break;
    const bar = s.air.bar;
    if (VERBOSE && (prog++ % 15 === 0)) console.log(`    ${dive ? 'dive' : 'hold'} ${s.altKm.toFixed(2)} km ${bar.toFixed(3)} bar pitch ${s.pitchDeg.toFixed(0)} vz ${s.vz.toFixed(0)} m/s scoop ${s.hatch} filled ${mission ? mission.filled.toFixed(1) : '-'} hull ${s.hull}`);
    if (dive && bar > want.bar[0] * 0.6) { await releaseAll(); dive = false; await tap('x'); await pitchTo(0); await settleZ(ap); continue; }
    if (dive) { await hold(['w', 'c']); await sleep(400); continue; }
    if (bar >= want.bar[0] && bar <= want.bar[1] && !scoop) { await releaseAll(); await tap('Home'); scoop = true; await sleep(400); await shot(`sample-${i + 1}-in-band`, `${want.name} band: ${bar.toFixed(2)} bar, the scoop out, filling`); }
    // hold the band: C when above it (the pressure low), Space when below, else nothing (flight assist holds the height)
    const k = bar < mid * 0.95 ? ['c'] : bar > mid * 1.05 ? [' '] : [];
    await hold(k);
    const far = Math.abs(bar - mid) > (want.bar[1] - want.bar[0]) * 0.4;
    await sleep(far ? 300 : 120);
    if (!far) await releaseAll(); // (far from the band's middle the key stays held, so the ship keeps sinking or climbing at the thrusters' speed: let go each tick, flight assist stops it each time)
  }
  await releaseAll();
  out.maxBar = +maxBar.toFixed(2);
  out.mission = mission;
  out.hullAfter = (await st(ap)).hull;
  check(`${want.name}: the band reached and held with the scoop out, the sample filled`, mission && (mission.stage === 'return' || mission.ready), `${mission ? `${mission.filled.toFixed(1)}/${mission.need} s, ${mission.stage}` : 'none'}; deepest ${maxBar.toFixed(2)} bar, hull ${out.hullAfter}`, 'return');
  const l = await logNow();
  out.log = l.filter((x) => /sampl|Sample|Hull/i.test(x)).slice(-4);
  // the scoop in, the nose up, full throttle and Space: up out of it, level near the aerostat's height, then back to it
  if (scoop) await tap('Home');
  await pitchTo(55);
  t0 = Date.now();
  while (Date.now() - t0 < 900000) { s = await st(ap); if (!s.loc || s.loc[2] > info.top - 600) break; await hold(['w', ' ']); await sleep(400); }
  await releaseAll(); await tap('x'); await pitchTo(0); await settleZ(ap);
  await flyTo(ap, [pad.x, pad.y, info.top + 120], { tol: 30, vtol: 4, vmax: 60, faceGoal: true, ms: 900000 });
  await settle(ap);
  await tap('b'); await sleep(400);
  s = await st(ap);
  const pad2 = info.pads.find((q) => q.n === s.dockSpire) || pad;
  await roundTo(ap, info, pad2, info.top + 60);
  await flyTo(ap, [pad2.x, pad2.y, info.top + 60], { tol: 20, vtol: 3, vmax: 25 });
  await settle(ap);
  await setDown(ap, info.top, [pad2.x, pad2.y]);
  await until(async () => { const q = await st(ap); return q.at ? q : null; }, 20000, 300);
  const cr0 = (await st(ap)).credits;
  // hand in: the services' HAND IN tab (the board's own keys)
  const hand = await handIn(taken.id);
  const cr1 = (await st(ap)).credits;
  out.paid = cr1 - cr0;
  check(`${want.name}: handed in and paid`, hand && hand.ok && cr1 > cr0, `${hand ? hand.why : ''}; +${cr1 - cr0} cr`, '> 0 cr');
  return out;
}

/** The services panel as the keys left it: { kind, tab (its name), focus, sel }. */
const panelNow = () => ev(async () => { const P = window.__pilot.panel, T = (await import('/src/flight/panels.js')).TABS; return P ? { kind: P.kind, tab: T[P.tab], focus: P.focus, sel: P.sel } : null; });
/** Open the services (Enter at the helm, docked) and step to a tab by the keys (the arrows over the tab menu, Enter into its list). */
async function servicesTab(name) {
  let P = await panelNow();
  if (!P || P.kind !== 'services') { await tap('Enter'); await sleep(600); P = await panelNow(); }
  if (!P || P.kind !== 'services') return null;
  if (P.focus !== 'menu') { await tap('ArrowLeft'); await sleep(250); P = await panelNow(); }
  for (let i = 0; i < 16 && P.tab !== name; i++) { await tap('ArrowDown'); await sleep(200); P = await panelNow(); }
  if (P.tab !== name) return null;
  await tap('Enter'); await sleep(400);
  return panelNow();
}
async function closePanels() { for (let i = 0; i < 4 && (await panelNow()); i++) { await tap('Escape'); await sleep(300); } }
/** Take a mission off the board by the keys: the MISSIONS tab, ArrowDown to its row, Enter. The rows are the board's (missions.js board: its first six are the same with or without the flight's extras). */
async function takeFromBoard(ap, pred, idx) {
  if (idx < 0) return { ok: false, why: 'not on the board' };
  const P = await servicesTab('MISSIONS');
  if (!P) return { ok: false, why: 'no MISSIONS tab' };
  for (let i = 0; i < idx; i++) { await tap('ArrowDown'); await sleep(180); }
  const before = await ev(() => window.__pilot.profile.missions.map((m) => m.id));
  await tap('Enter'); await sleep(600);
  const got = await ev((before) => { const m = window.__pilot.profile.missions.find((x) => !before.includes(x.id)); return m ? { id: m.id, title: m.title, kind: m.kind, bar: m.target && m.target.bar, need: m.target && m.target.need, reward: m.reward } : null; }, before);
  await shot(`board-${ap}-taken`, 'the MISSIONS tab: a sampling contract taken');
  await closePanels();
  return got ? { ok: pred(got), ...got } : { ok: false, why: 'Enter took nothing', log: (await logNow()).slice(-2) };
}
/** Hand a mission in by the keys: the HAND IN tab, its row, Enter. */
async function handIn(id) {
  const ready = await ev((id) => { const s = window.__pilot.session, L = window.__pilot.profile.missions.filter((m) => m.ready && m.ready === s.at); return { idx: L.findIndex((m) => m.id === id), n: L.length, m: window.__pilot.profile.missions.find((m) => m.id === id) ? { stage: window.__pilot.profile.missions.find((m) => m.id === id).stage, ready: window.__pilot.profile.missions.find((m) => m.id === id).ready } : null }; }, id);
  if (ready.idx < 0) return { ok: false, why: `not ready here (${JSON.stringify(ready.m)})` };
  const P = await servicesTab('HAND IN');
  if (!P) return { ok: false, why: 'no HAND IN tab' };
  for (let i = 0; i < ready.idx; i++) { await tap('ArrowDown'); await sleep(180); }
  await tap('Enter'); await sleep(700);
  await shot('sample-hand-in', 'the HAND IN tab: the sample handed in');
  const gone = await ev((id) => !window.__pilot.profile.missions.some((m) => m.id === id), id);
  await closePanels();
  return { ok: gone, why: gone ? 'handed in' : 'still on the list' };
}

/** Lightning and its thunder: hung in the storm (the stormiest air the model has near the Huygens Carrier, a few km over the 1 bar level), the bolts counted as they're struck and their thunder as it's sent to the sound. */
BODIES.lightning = async () => {
  const spot = await ev(async () => {
    const W = await import('/src/flight/world3d.js'), At = await import('/src/flight/atmosphere.js'), V = W.v3, s = window.__pilot.session, b = window.__mv.body();
    let best = null;
    for (let lat = 0.05; lat < 0.7; lat += 0.025) for (let lon = 0; lon < 6.283; lon += 0.05) for (const alt of [2, 6]) {
      const n = W.atLatLon(b, lat, lon), a = At.airAt(b, V.mul(n, b.R + alt), s.scene.mt), k = Math.max(a.storm, a.clouds * 0.35);
      if (!best || k > best.k) best = { lat, lon, alt, k, storm: a.storm, clouds: a.clouds };
    }
    return best;
  });
  cur.data.spot = spot;
  check('a stormy spot found in the air (the strike chance goes with it)', spot && spot.k > 0.3, JSON.stringify(spot), 'storm > 0.3');
  await ev(([sp]) => window.__mv.placeHigh(sp.lat, sp.lon, sp.alt), [spot]);
  // the bolts and thunder counted: the renderer's spawn, the sound's thunder (each with its delay)
  await ev(() => {
    const pl = window.__pilot, R = pl.renderer, S = pl.sound, mv = window.__mv;
    mv.bolts = []; mv.thunder = [];
    const owner = (o, k) => { let q = o; while (q && !Object.prototype.hasOwnProperty.call(q, k)) q = Object.getPrototypeOf(q); return q; };
    const P = owner(R, 'spawnBolt');
    if (P && !P.__mvWrapped) { const f = P.spawnBolt; P.spawnBolt = function (...a) { window.__mv.bolts.push({ t: window.__pilot.session.t }); return f.apply(this, a); }; P.__mvWrapped = true; }
    const T = owner(S, 'thunder');
    if (T && !T.__mvWrapped) { const g = T.thunder; T.thunder = function (th, o) { window.__mv.thunder.push({ t: window.__pilot.session.t, delay: th && th.delay, dur: th && th.dur, loud: th && th.loud }); return g.call(this, th, o); }; T.__mvWrapped = true; }
    mv.wrapped = { bolt: !!P, thunder: !!T, rendererKind: R && R.constructor && R.constructor.name };
  });
  const wr = await ev(() => window.__mv.wrapped);
  cur.data.wrapped = wr;
  const t0 = Date.now(), g0 = (await ev(() => window.__pilot.session.t));
  let shots = 0, live = 0;
  while (Date.now() - t0 < (RENDERER === 'cpu' ? 70000 : 150000)) {
    const n = await ev(() => { const R = window.__pilot.renderer; return { bolts: (R.bolts || []).filter((q) => !q.over && !q.sheet).length, all: window.__mv.bolts.length }; });
    if (n.bolts > 0) live++;
    if (n.bolts > 0 && shots < 3) { shots++; await shot(`lightning-${shots}`, `a bolt in the storm (${spot.alt} km over the 1 bar level)`); }
    await sleep(120);
  }
  const g1 = await ev(() => window.__pilot.session.t);
  const got = await ev(() => ({ bolts: window.__mv.bolts, thunder: window.__mv.thunder }));
  cur.data.bolts = got.bolts.length; cur.data.thunder = got.thunder.slice(0, 12); cur.data.gameSecs = +(g1 - g0).toFixed(1);
  check(`bolts struck in the storm (${(g1 - g0).toFixed(0)} s of game time)`, got.bolts.length >= 2, got.bolts.length, '>= 2');
  check('a bolt seen on screen', live > 0 || shots > 0, `${shots} pictures`, '> 0');
  check('thunder sent to the sound for the bolts', got.thunder.length >= Math.max(1, got.bolts.length - 2), `${got.thunder.length} for ${got.bolts.length} bolts; delays ${got.thunder.slice(0, 6).map((x) => (x.delay || 0).toFixed(1)).join(', ')} s`, '>= bolts - 2');
  check('thunder comes after its bolt by the distance (0.9 km/s: under 30 s)', got.thunder.every((x) => x.delay > 0 && x.delay < 30), got.thunder.map((x) => (x.delay || 0).toFixed(1)).join(', '), '0 < delay < 30');
};

/** Where each step is played, for its morning (lat, lon rad): the lightning step keeps the clock as it is (a bolt shows best in the dark). */
const apAt = (id) => { const a = AEROSTATS.find((q) => q.id === id); return [a.lat, a.lon]; };
const DAYSPOT = { clouds: [0.2, 1.4], sagan: apAt('sagan'), huygens: apAt('huygens'), sampling: apAt('sagan') };
/**
 * A soak (not in the default steps): the page left in Mavis's air, the ship hung off the Huygens Carrier in its storm-deck air and turning slowly, for --soak-min minutes
 * (default 20), the page's JS heap and the browser's processes' memory read every 30 s: to see whether a long stay in the giant's air grows the page until it crashes, as
 * twice happened in the long runs ("Target crashed" after 25 and 45 minutes).
 */
let cp = null;
import('node:child_process').then((m) => { cp = m; });
/** The resident memory (MB) of the browser and every process under it. */
function browserRss() {
  if (process.platform === 'win32') return null; // (no ps -o on Windows: the heap reading from CDP still works)
  try {
    const root = process.pid; if (!cp) return null; // (every process under this tool's own: the browser it launched and its children)
    const rows = cp.execSync('ps -eo pid=,ppid=,rss=,args=').toString().trim().split('\n').map((l) => l.trim().split(/\s+/)).map((r) => ({ pid: +r[0], ppid: +r[1], rss: +r[2], type: (r.slice(3).join(' ').match(/--type=([a-z-]+)/) || [])[1] || 'browser' }));
    const mine = new Set([root]); let grew = true; while (grew) { grew = false; for (const r of rows) if (!mine.has(r.pid) && mine.has(r.ppid)) { mine.add(r.pid); grew = true; } }
    const by = {}; for (const r of rows) if (mine.has(r.pid)) by[r.type] = Math.round((by[r.type] || 0) + r.rss / 1024);
    return by;
  } catch { return null; }
}
BODIES.soak = async () => {
  const min = +opt('--soak-min', 20), t0 = Date.now(), rows = [];
  await ev(() => window.__mv.place('huygens', -3000, 800, -4000));
  await sleep(2000);
  while (Date.now() - t0 < min * 60000) {
    await hold(['ArrowLeft']); await sleep(400); await releaseAll();
    const m = await ev(() => ({ heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null, t: window.__pilot.session.t, bar: window.__pilot.session.ship.air ? window.__pilot.session.ship.air.bar : null }));
    const r = { min: +((Date.now() - t0) / 60000).toFixed(1), heapMB: m.heap, gameS: Math.round(m.t), bar: m.bar && +m.bar.toFixed(2), rssMB: browserRss() };
    rows.push(r); console.log('    soak', JSON.stringify(r));
    await sleep(29000);
  }
  cur.data.soak = rows;
  const h0 = rows[1] ? rows[1].heapMB : rows[0].heapMB, h1 = rows[rows.length - 1].heapMB;
  check(`the page's heap holds over ${min} minutes in the giant's air`, h1 < h0 * 1.5 + 50, `${h0} -> ${h1} MB`, '< 1.5x');
};

// ───────── the run ─────────
const t00 = Date.now();
try {
  for (const id of STEPS) {
    if (!BODIES[id]) { console.log('no such step:', id); continue; }
    console.log(`== ${id}`);
    seenLog = [];
    cur = results[id === 'sampling' && opt('--bands') ? `sampling-bands-${opt('--bands').replace(/,/g, '')}` : id] = { checks: [], notes: [], data: {}, t0: Date.now() }; // (some of the bands: kept beside the whole step's results)
    try {
      await openPage();
      audioWatch(true);
      const at = DAYSPOT[id.replace(/-walk$/, '')];
      if (!NIGHT && at) cur.data.sunDeg = +(await ev(([la, lo]) => window.__mv.dayAt(la, lo), at)).toFixed(1);
      await BODIES[id]();
    } catch (e) { check('the step ran to its end', false, String(e.stack || e).split('\n').slice(0, 3).join(' / '), 'no error'); }
    await audioReport();
    cur.secs = Math.round((Date.now() - cur.t0) / 1000);
    cur.errors = pageErrors.splice(0);
    check('no page errors', !cur.errors.length, cur.errors.slice(0, 3).join(' / '), 'none');
    delete cur.t0;
  }
} finally { await browser.close(); srv.close(); }
const F = path.join(OUT, 'playtest.json');
let was = {}; try { was = JSON.parse(fs.readFileSync(F, 'utf8')); } catch { /* none yet */ }
const steps = { ...(was.steps || {}), ...results };
fs.writeFileSync(F, JSON.stringify({ card: REAL ? 'real GPU' : 'SwiftShader (software)', renderer: RENDERER, system: MAVIS, steps, shots: [...(was.shots || []).filter((s) => !shots.some((t) => t.name === s.name)), ...shots] }, null, 1) + '\n');
const n = Object.values(results).flatMap((r) => r.checks), bad = n.filter((c) => !c.ok);
console.log(`\n${n.length - bad.length}/${n.length} checks passed in ${Math.round((Date.now() - t00) / 1000)} s; wrote ${path.relative(ROOT, F)}`);
for (const c of bad) console.log('  FAIL', c.name, JSON.stringify(c.value));
process.exitCode = bad.length ? 1 : 0;
