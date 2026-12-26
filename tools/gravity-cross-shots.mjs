// The gravity cross (src/flight/gravity-cross.js, docs/continuum/gravity-cross.md), flown in the real game (index.html in Chromium; SwiftShader
// here, the owner's card with --realgpu): from gravitational cruise near Earth, lined up on Alpha Centauri, J; then shots along the way: the climb
// out of Sol's wells, the departure (the system smearing out, the stars stretching), deep space, the stars stretching back in, the switch, the
// new star growing from a point to a disc on the way in, the drop into gravitational cruise. The trip's place is a pure function of its own
// clock, so the tool moves the clock on between shots (session.crossSkip) and holds it there (session.crossHold); the switch and the drop are
// the game's own. `stop`: a second run that stops in deep space (J), rests, saves (the save must be the pre-cross state) and goes on (J).
// Writes docs/continuum/gravity-cross/*.png and shots.json: each shot's state, the frame times (SwiftShader's here), the save's check.
//
//   node tools/gravity-cross-shots.mjs [--out docs/continuum/gravity-cross] [--realgpu] [--only cross,stop] [--view bridge|chase]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'continuum', 'gravity-cross'))), ONLY = opt('--only', 'cross,stop').split(','), REAL = realGpu(args), VIEW = opt('--view', 'bridge');
const TO = opt('--to', 'real:alpha-centauri');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await chromium.launch(launchOptions(REAL));
fs.mkdirSync(OUT, { recursive: true });
const report = { card: REAL ? 'real GPU' : 'SwiftShader (software)', view: VIEW, to: TO, runs: {} };

/**
 * The moments shot, each a time on the leg's own clock (s), by name: `at` a function of the leg's profile (tDep the departure, tArr the switch,
 * T the drop). `arrive`: through the switch, held that long into the new system's fade in. `after`: once the cross is done.
 */
const STOPS = [
  { name: 'climb-start', at: () => 1.5 },
  { name: 'climb', at: (P) => P.tDep * 0.55 },
  { name: 'departure-0', at: (P) => P.tDep - 0.3 },
  { name: 'departure-1', at: (P) => P.tDep + 0.5 },
  { name: 'departure-2', at: (P) => P.tDep + 1.4 },
  { name: 'deep', at: (P) => P.tDep + 6 },
  { name: 'deep-mid', at: (P) => (P.tDep + P.tArr) / 2 },
  { name: 'arrival-in', at: (P) => P.tArr - 0.8 },
  { name: 'switch', arrive: 0.25 },
  { name: 'switch-after', arrive: 1.2 },
  { name: 'in', at: (P) => P.tArr + (P.T - P.tArr) * 0.5 },
  { name: 'in-late', at: (P) => P.T - 3 },
  { name: 'dropped', after: 2.5 },
];
/** Where the live system's star is on the picture, from the ship's nose (px at 1X), and how far off the nose (degrees); its disc's width (px). */
const STAR_PIX = () => { const P = window.__pilot, s = P.session, sh = s.ship, R = P.renderer.R, n = Math.hypot(...sh.p), d = sh.p.map((x) => -x / n), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], z = dot(d, sh.f), W = R.w / (R.w / 320), H = R.h / (R.w / 320), F = R.focal / (R.w / 320); return { x: +(W / 2 + (F * dot(d, sh.r)) / z).toFixed(1), y: +(H / 2 - (F * dot(d, sh.u)) / z).toFixed(1), offNose: +((Math.acos(Math.min(1, z)) * 180) / Math.PI).toFixed(2), discPx: +((2 * F * s.scene.star.R) / n).toFixed(3), distAU: +(n / 1.495978707e8).toFixed(3), system: s.systemId }; };
/** The trip's state for the record. */
const STATE = () => {
  const P = window.__pilot, s = P.session, J = s.jump, sh = s.ship, A = s.arrival, L = J && J.leg;
  return {
    systemId: s.systemId, mode: sh.mode, cross: !!sh.cross, fuel: +(sh.fuel ?? 0).toFixed(5), sc: +(sh.sc || 0).toPrecision(4), throttle: sh.throttle,
    jump: J && { kind: J.kind, phase: J.phase, tau: +J.tau.toFixed(2), s: +J.s.toPrecision(6), sp: +J.sp.toPrecision(4), status: J.destinationStatus, waited: +J.waited.toFixed(2), legs: J.legs, leftLy: +((L.L - J.s) / 9.4607304725808e12).toFixed(4), T: +L.prof.T.toFixed(1), tDep: +L.prof.tDep.toFixed(1), tArr: +L.prof.tArr.toFixed(1), view: J.view && { k: +J.view.k.toFixed(5), u: +J.view.u.toFixed(3), sceneK: +J.view.sceneK.toFixed(3), stretchK: +J.view.stretchK.toFixed(3), speed: +J.view.speed.toFixed(3) } },
    arrival: A && { kind: A.kind, t: +A.t.toFixed(2) }, field: s.jumpField && { n: s.jumpField.nStars, full: s.jumpField.full, from: s.jumpField.fromId }, card: P.renderer.stats.jump || null,
    prep: s.destination && s.destination.stats && { slices: s.destination.stats.slices, worst: +s.destination.stats.worst.toFixed(2), ms: +s.destination.stats.ms.toFixed(1), ticks: s.destination.stats.ticks },
  };
};

async function open() {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => { errors.push(e.message); console.log('page error:', e.message); });
  p.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text().slice(0, 300)); });
  await p.goto(`${base}/?skipmenu=1&system=real:sol&renderer=gpu&gpuframe=1`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 120000 });
  await p.waitForFunction(() => window.__pilot.dev.frameOn() && window.__pilot.renderer.jumpReady && window.__pilot.renderer.jumpReady({ post: { gpu: true, frame: true } }), null, { timeout: 480000 }).catch(() => console.log('the card never got ready for the jump pass: the deep part draws the plain scene'));
  await p.waitForTimeout(1500);
  return { ctx, p, errors };
}
/** In gravitational cruise beyond Earth, nose on the target (its marker: the jump direction), the target set as a cross; then J. */
async function setOff(p) {
  await p.waitForFunction(() => window.__pilot.session.systemId === 'real:sol', null, { timeout: 120000 }); // (the developer's way to Sol, ?system=, done)
  await p.evaluate((view) => { const P = window.__pilot; if (P.flying !== 'ship') P.takeHelm(); const S = P.session; S.comms.length = 0; S.inside = false; S.at = null; S.noEncounters = true; P.dev.setView('ship', view); }, VIEW);
  return p.evaluate((to) => {
    const P = window.__pilot, S = P.session, sh = S.ship, earth = S.scene.byId.earth;
    // the target through the navigation list's own entry (Enter on it): the pilot's panel key, as a player picks it
    P.press('1'); // (the navigation panel)
    return new Promise((ok) => setTimeout(() => {
      Object.assign(sh, { fr: { kind: 'star' }, mode: 'gravity', dock: null, gear: false }); // (the list is the ship's: in gravitational cruise, away from the station)
      const panel = P.panel, list = (panel && panel.entries) || [], i = list.findIndex((e) => e.kind === 'system' && e.sysId === to);
      if (i < 0) { P.press('1'); return ok({ err: `no ${to} on the navigation list`, kinds: list.map((e) => e.kind) }); }
      panel.sel = i; P.press('Enter'); P.press('1');
      const jt = sh.jumpTo;
      if (!jt || !jt.cross) return ok({ err: 'no cross target set', jt });
      // in gravitational cruise beyond Earth (its day side, 30 radii out), turned onto the target's marker, gear up
      const n = [0.3, -0.95, 0.08], nl = Math.hypot(...n);
      sh.fr = { kind: 'star' }; sh.p = earth.c.map((c, k) => c + (n[k] / nl) * earth.R * 30); sh.v = [0, 0, 0];
      const f = jt.dir, u0 = Math.abs(f[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], r = [f[1] * u0[2] - f[2] * u0[1], f[2] * u0[0] - f[0] * u0[2], f[0] * u0[1] - f[1] * u0[0]], rl = Math.hypot(...r);
      const rr = r.map((x) => x / rl), uu = [rr[1] * f[2] - rr[2] * f[1], rr[2] * f[0] - rr[0] * f[2], rr[0] * f[1] - rr[1] * f[0]];
      Object.assign(sh, { f: f.slice(), r: rr, u: uu, mode: 'gravity', sc: 30, throttle: 0.5, gear: false, dock: null, jcharge: null, rot: [0, 0, 0] });
      setTimeout(() => { P.press('j'); setTimeout(() => ok({ jumpTo: { id: jt.id, name: jt.name, d: jt.d, fuel: jt.fuel }, cross: !!(S.jump && S.jump.kind === 'cross'), msg: sh.msg }), 400); }, 400);
    }, 400));
  }, TO);
}
const med = (a) => { const s = [...a].sort((x, y) => x - y); return a.length ? +s[Math.floor(s.length / 2)].toFixed(1) : null; };
const times = (p, ms) => p.evaluate((ms) => new Promise((ok) => { const t = []; let last = performance.now(); const t0 = performance.now(); const f = (n) => { t.push(n - last); last = n; if (t.length < 400 && performance.now() - t0 < ms) requestAnimationFrame(f); else ok(t); }; requestAnimationFrame(f); }), ms);

async function shot(p, name, R) {
  const st = await p.evaluate(STATE);
  st.star = await p.evaluate(STAR_PIX);
  const file = path.join(OUT, `${name}.png`);
  await p.screenshot({ path: file });
  R.frames.push(path.relative(ROOT, file)); R.stats.push({ name, ...st });
  console.log(path.relative(ROOT, file), JSON.stringify(st));
}
/** The trip's clock moved on to t and held there (or, past the switch, as far as it goes), then a moment for the picture to settle. */
async function goTo(p, t) {
  await p.evaluate((t) => { const S = window.__pilot.session; S.crossHold = t; S.crossSkip = t; }, t);
  await p.waitForFunction((t) => { const J = window.__pilot.session.jump; return !J || J.kind !== 'cross' || J.tau >= t - 1e-3 || J.phase === 'waiting'; }, t, { timeout: 240000 });
}

async function runCross() {
  const { ctx, p, errors } = await open();
  const R = { frames: [], stats: [], errors };
  const set = await setOff(p);
  console.log('set off:', JSON.stringify(set));
  if (!set.cross) throw new Error(`the cross did not start: ${JSON.stringify(set)}`);
  R.setOff = set;
  R.flightMs = null; R.deepMs = null;
  const prof = await p.evaluate(() => { const L = window.__pilot.session.jump.leg; return { T: L.prof.T, tDep: L.prof.tDep, tArr: L.prof.tArr, tPrep: L.prof.tPrep, L: L.L }; });
  R.profile = { T: +prof.T.toFixed(1), tDep: +prof.tDep.toFixed(1), tArr: +prof.tArr.toFixed(1), tPrep: +prof.tPrep.toFixed(1), ly: +(prof.L / 9.4607304725808e12).toFixed(3) };
  // the save mid-climb: the pre-cross state (the ship where it set off, the tank as it was)
  for (const S of STOPS) {
    if (S.at) {
      const t = S.at(prof);
      if (t >= prof.tArr) await p.evaluate(() => { window.__pilot.session.arrivalHold = null; });
      await goTo(p, t);
      if (S.name === 'climb') {
        R.climbMs = med(await times(p, 2500));
        R.saveMidCross = await p.evaluate(() => {
          const P = window.__pilot; P.saveGame();
          const k = Object.keys(localStorage).find((x) => /flight$/.test(x)), o = k && JSON.parse(localStorage.getItem(k)), sh = P.session.ship, J = P.session.jump;
          return o && { key: k, systemId: o.systemId, shipFromStar: +(Math.hypot(...o.ship.p) / 1.495978707e8).toFixed(4), liveFromStar: +(Math.hypot(...sh.p) / 1.495978707e8).toFixed(4), savedFuel: o.ship.fuel, liveFuel: sh.fuel, preFuel: J.preFuel, crossKeys: ['cross', 'crossGo', 'crossDeep'].filter((x) => x in o.ship), mode: o.ship.mode };
        });
        console.log('save mid-cross:', JSON.stringify(R.saveMidCross));
      }
      if (S.name === 'deep-mid') R.deepMs = med(await times(p, 2500));
      if (S.name === 'arrival-in') { // (the destination ready before the switch: shot with the stretch coming in)
        await p.waitForFunction(() => { const J = window.__pilot.session.jump; return J && (J.destinationStatus === 'ready' || J.phase === 'in'); }, null, { timeout: 240000 });
      }
    } else if (S.arrive != null) {
      await p.evaluate((t) => { const S2 = window.__pilot.session; S2.arrivalHold = t; S2.crossHold = null; }, S.arrive);
      await p.waitForFunction((t) => { const s = window.__pilot.session; return s.arrival && s.arrival.t >= t - 1e-6; }, S.arrive, { timeout: 240000 });
      await p.evaluate(() => { window.__pilot.session.crossHold = window.__pilot.session.jump ? window.__pilot.session.jump.tau : null; });
    } else if (S.after != null) {
      await p.evaluate(() => { const S2 = window.__pilot.session; S2.crossHold = null; S2.arrivalHold = null; });
      await p.waitForFunction(() => !window.__pilot.session.jump, null, { timeout: 240000 });
      await p.waitForTimeout(S.after * 1000);
      R.flightMs = med(await times(p, 2500));
    }
    await p.waitForTimeout(700);
    await shot(p, S.name, R);
  }
  R.log = await p.evaluate(() => window.__pilot.session.comms.slice(-12).map((c) => `${c.who || c.from}: ${c.text}`));
  await ctx.close();
  R.strip = strip('cross-strip.png', R.frames, 5);
  report.runs.cross = R;
}

async function runStop() {
  const { ctx, p, errors } = await open();
  const R = { frames: [], stats: [], errors };
  const set = await setOff(p);
  if (!set.cross) throw new Error(`the cross did not start: ${JSON.stringify(set)}`);
  const prof = await p.evaluate(() => { const L = window.__pilot.session.jump.leg; return { T: L.prof.T, tDep: L.prof.tDep, tArr: L.prof.tArr }; });
  await goTo(p, prof.tDep + (prof.tArr - prof.tDep) * 0.4);
  await p.evaluate(() => { window.__pilot.session.crossHold = null; window.__pilot.press('j'); }); // (stop: the coast to rest)
  await p.waitForFunction(() => { const J = window.__pilot.session.jump; return J && J.phase === 'stopped'; }, null, { timeout: 120000 });
  await p.waitForTimeout(1500);
  await shot(p, 'stopped', R);
  R.saveStopped = await p.evaluate(() => {
    const P = window.__pilot; P.saveGame();
    const k = Object.keys(localStorage).find((x) => /flight$/.test(x)), o = k && JSON.parse(localStorage.getItem(k));
    return o && { systemId: o.systemId, shipFromStarAU: +(Math.hypot(...o.ship.p) / 1.495978707e8).toFixed(4), mode: o.ship.mode, fuel: o.ship.fuel };
  });
  console.log('save while stopped:', JSON.stringify(R.saveStopped));
  await p.evaluate(() => window.__pilot.press('j')); // (on again)
  await p.waitForTimeout(3000);
  await shot(p, 'resumed', R);
  await ctx.close();
  report.runs.stop = R;
}
function strip(file, frames, cols) {
  try {
    execFileSync('python3', ['-c', `import sys
from PIL import Image
cols = int(sys.argv[2]); fs = sys.argv[3:]
ims = [Image.open(f).convert('RGB') for f in fs]
w, h = ims[0].size
rows = (len(ims) + cols - 1) // cols
s = Image.new('RGB', ((w // 2) * min(cols, len(ims)), (h // 2) * rows))
for i, im in enumerate(ims): s.paste(im.resize((w // 2, h // 2), Image.NEAREST), ((i % cols) * (w // 2), (i // cols) * (h // 2)))
s.save(sys.argv[1])`, path.join(OUT, file), String(cols), ...frames.map((f) => path.join(ROOT, f))]);
    return path.relative(ROOT, path.join(OUT, file));
  } catch (e) { console.log('no strip (python3 with PIL):', e.message.split('\n')[0]); return null; }
}
try {
  if (ONLY.includes('cross')) await runCross();
  if (ONLY.includes('stop')) await runStop();
} finally { await browser.close(); srv.close(); }
{ // (runs taken with --only are merged into what's there)
  const F = path.join(OUT, 'shots.json');
  let was = {}; try { was = JSON.parse(fs.readFileSync(F, 'utf8')); } catch { /* none yet */ }
  fs.writeFileSync(F, JSON.stringify({ ...report, runs: { ...(was.runs || {}), ...report.runs } }, null, 1) + '\n');
}
console.log(JSON.stringify(Object.fromEntries(Object.entries(report.runs).map(([k, r]) => [k, { climbMs: r.climbMs, deepMs: r.deepMs, flightMs: r.flightMs, errors: r.errors.length }]))));
