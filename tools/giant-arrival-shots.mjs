// The arrival at a star, photographed in the real game (index.html in Chromium; SwiftShader here, the owner's card with --realgpu):
// for each star, the ship where a jump drops it (pilot.js's direct placement: continuum.js arrivalPlacement, arrivalDistance) and
// turned the way a flown trip leaves it (toward the star, ARRIVE_OFF degrees off the nose: the trip's drift), from the bridge and the
// chase view. Also each star's numbers: its radius and surface temperature, the arrival's distance (radii, km), its disc's size
// (degrees across) and the star's heat there (craft.js netStarHeat, starHeatIn) and the seconds before it heats a ship flying
// straight in at 30% (arrival.js coolSeconds). `--root` photographs another checkout (the before shots: a worktree of main), `--tag`
// names the files. Writes docs/continuum/giants/<tag>-<star>-<view>.png and <tag>.json.
//
//   node tools/giant-arrival-shots.mjs [--tag after] [--root <checkout>] [--out docs/continuum/giants] [--realgpu] [--only betelgeuse,rigel]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const ROOT = path.resolve(opt('--root', HERE)), TAG = opt('--tag', ROOT === HERE ? 'after' : 'before'), REAL = realGpu(args);
const OUT = path.resolve(opt('--out', path.join(HERE, 'docs', 'continuum', 'giants')));
const ARRIVE_OFF = 6; // degrees off the nose (a flown trip's drift is 3 to 9)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream' };

// the checkout photographed: its own modules for the numbers (the before shots' are main's)
const imp = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);
const { loadData } = await imp('tools/node-data.mjs');
const { systemScene } = await imp('src/flight/world3d.js');
const { neighbors } = await imp('src/space/galaxy.js');
const { getSystem } = await imp('src/space/system.js');
const { MW1_SEED } = await imp('src/space/world.js');
const C = await imp('src/flight/continuum.js');
const K = await imp('src/flight/craft.js');
const space = loadData().space;
/** A generated neutron star near Sol (the first the galaxy has within 300 ly of it, not a pulsar), for its id. */
const neutron = neighbors(MW1_SEED, [0, 0, 0], 300, space).find((s) => s.cls === 'N' && getSystem(MW1_SEED, s.id, space).star.type === 'N');
const STARS = [['betelgeuse', 'real:betelgeuse'], ['antares', 'real:antares'], ['rigel', 'real:rigel'], ['deneb', 'real:deneb'], ['aldebaran', 'real:aldebaran'], ['arcturus', 'real:arcturus'],
  ['sol', 'real:sol'], ['alpha-centauri', 'real:alpha-centauri'], ['proxima', 'real:proxima'], ['van-maanen', 'real:van-maanen'], ...(neutron ? [['neutron', neutron.id]] : [])];
const ONLY = opt('--only', null), list = ONLY ? STARS.filter(([k]) => ONLY.split(',').includes(k)) : STARS;

/** A star's numbers at the arrival, from the checkout's own rules (the before checkout: six radii and 200,000 km, its own heat). */
function numbers(id) {
  const sc = systemScene(MW1_SEED, id, space, 1e6), S = sc.star, R = S.R;
  const D = C.arrivalDistance ? C.arrivalDistance(sc) : R * 6 + 2e5, n = Math.hypot(D, Math.min(R * 0.4, C.arrivalDistance ? D * 0.1 : Infinity)) / R;
  const heat = K.netStarHeat ? K.netStarHeat(S, n) : null, coolS = C.coolSeconds ? C.coolSeconds(S, n) : null;
  return { id, name: sc.sys.name, label: S.b.label, radiusSun: +(R / 695700).toPrecision(4), tempK: S.b.tempK, arrivalKm: Math.round(D), arrivalRadii: +(D / R).toFixed(2), discDeg: +((2 * Math.asin(1 / n) * 180) / Math.PI).toFixed(2), netHeatPerS: heat == null ? null : +heat.toFixed(4), heatInPerS: K.starHeatIn ? +K.starHeatIn(S, n).toFixed(4) : null, coolS: coolS == null ? null : coolS === Infinity ? 'never' : +coolS.toFixed(1) };
}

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
const report = { tag: TAG, root: path.relative(HERE, ROOT) || '.', card: REAL ? 'real GPU' : 'SwiftShader (software)', offNose: ARRIVE_OFF, stars: {} };
try {
  for (const [key, id] of list) {
    const N = numbers(id), shots = {};
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => { errors.push(e.message); console.log('page error:', e.message); });
    await p.goto(`${base}/?skipmenu=1&system=${encodeURIComponent(id)}&renderer=gpu&gpuframe=1`);
    await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 180000 });
    await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 480000 }).catch(() => console.log('no card frame: the processor draws'));
    await p.evaluate(() => window.__pilot.takeHelm()); // (at the helm: the bridge view is the helm's)
    await p.waitForTimeout(1000);
    // turned the way a flown trip arrives: at the star, a few degrees off the nose; held still (throttle 0), the star targeted
    await p.evaluate((off) => {
      const P = window.__pilot, s = P.session, sh = s.ship, n = Math.hypot(...sh.p), d = sh.p.map((x) => -x / n);
      const z = [0, 0, 1], cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], nrm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
      const side = nrm(cr(d, z)), up0 = cr(side, d), a = (off * Math.PI) / 180;
      const f = nrm(d.map((v, i) => v * Math.cos(a) + (side[i] * 0.8 + up0[i] * 0.6) * Math.sin(a)));
      const r = nrm(cr(f, z)), u = cr(r, f);
      Object.assign(sh, { f, r, u, throttle: 0, v: [0, 0, 0] }); sh.sc = 30; s.target = 'star'; s.comms.length = 0;
    }, ARRIVE_OFF);
    for (const view of ['bridge', 'chase']) {
      await p.evaluate((v) => window.__pilot.dev.setView('ship', v), view);
      await p.waitForTimeout(REAL ? 1500 : 6000);
      const file = path.join(OUT, `${TAG}-${key}-${view}.png`);
      await p.screenshot({ path: file });
      shots[view] = path.relative(HERE, file);
    }
    N.heatAfter = await p.evaluate(() => +(window.__pilot.session.ship.heat || 0).toFixed(3)); // (the ship's heat after the shots' seconds at the arrival, held still)
    report.stars[key] = { ...N, shots, errors };
    console.log(key, JSON.stringify(report.stars[key]));
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }
const F = path.join(OUT, `${TAG}.json`);
let was = {}; try { was = JSON.parse(fs.readFileSync(F, 'utf8')); } catch { /* none yet */ }
fs.writeFileSync(F, JSON.stringify({ ...report, stars: { ...(was.stars || {}), ...report.stars } }, null, 1) + '\n');
console.log('wrote', path.relative(HERE, F));
