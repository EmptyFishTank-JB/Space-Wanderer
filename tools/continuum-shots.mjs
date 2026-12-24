// Continuum's jump, photographed in the real game (index.html in Chromium; SwiftShader here, the owner's card with --realgpu): a strip of six
// frames through a jump from Sol to Alpha Centauri from the cockpit, the same from the chase view, and one to a generated system, the trip held
// at each share of it (window.__pilot.continuum.hold). Also the frame times in the tunnel against normal flight just before it, what the
// card's jump pass drew (renderer.stats.jump), and where the new star lands on the picture (the owner, 2026-12-23: no turn on arrival).
// `seq`: the departure and the arrival as frame sequences (the stretch out past the frame, the stretch back in and the snap), from the
// cockpit, leaving from near Jupiter so a world is in view. Writes docs/continuum/*.png and docs/continuum/shots.json.
//
//   node tools/continuum-shots.mjs [--out docs/continuum] [--realgpu] [--only acen,chase,gen,seq]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { loadData } from './node-data.mjs';
import { neighbors } from '../src/space/galaxy.js';
import { MW1_SEED } from '../src/space/world.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'continuum'))), ONLY = opt('--only', 'acen,chase,gen,seq').split(','), REAL = realGpu(args);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
// the generated system: the nearest star to Sol that is not in the catalog
const GEN = neighbors(MW1_SEED, [0, 0, 0], 40, loadData().space).find((s) => !s.real);
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await chromium.launch(launchOptions(REAL));
fs.mkdirSync(OUT, { recursive: true });
const report = { card: REAL ? 'real GPU' : 'SwiftShader (software)', generated: GEN && { id: GEN.id, cls: GEN.cls, ly: +GEN.dist.toFixed(2) }, runs: {} };
/** The six shares of the trip each strip is taken at: the departure's stretch, the trip, its end shrinking in, the new system streaming in after the switch. */
const STOPS = [{ u: 0.06 }, { u: 0.13 }, { u: 0.4 }, { u: 0.7 }, { u: 0.95 }, { arrive: 0.25 }];
/** The sequences (seq): the departure, a frame every 0.2 to 0.5 s of the trip, and the arrival through the switch. */
const SEQ = [{ u: 0 }, { u: 0.02 }, { u: 0.04 }, { u: 0.06 }, { u: 0.08 }, { u: 0.1 }, { u: 0.13 }, { u: 0.17 }, { u: 0.22 }, { u: 0.86 }, { u: 0.92 }, { u: 0.96 }, { u: 0.985 }, { arrive: 0 }, { arrive: 0.12 }, { arrive: 0.25 }, { arrive: 0.45 }, { arrive: 0.8 }];
/** Where the system's star is on the picture now, from the ship's nose (px, the ship's axes and the picture's lens), and how far off the nose (degrees). */
const STAR_PIX = () => { const P = window.__pilot, s = P.session, sh = s.ship, R = P.renderer.R, n = Math.hypot(...sh.p), d = sh.p.map((x) => -x / n), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], z = dot(d, sh.f), W = R.w / (R.w / 320), H = R.h / (R.w / 320), F = R.focal / (R.w / 320); return { x: +(W / 2 + (F * dot(d, sh.r)) / z).toFixed(1), y: +(H / 2 - (F * dot(d, sh.u)) / z).toFixed(1), offNose: +((Math.acos(Math.min(1, z)) * 180) / Math.PI).toFixed(2), system: s.systemId }; };

async function run(name, to, view, stops = STOPS, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => { errors.push(e.message); console.log('page error:', e.message); });
  p.on('console', (m) => { if (m.type() === 'error' || /jump/i.test(m.text())) console.log('console:', m.text().slice(0, 300)); });
  await p.goto(`${base}/?skipmenu=1&system=real:sol&renderer=gpu&gpuframe=1`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 120000 });
  await p.waitForFunction(() => window.__pilot.dev.frameOn() && window.__pilot.renderer.jumpReady && window.__pilot.renderer.jumpReady({ post: { gpu: true, frame: true } }), null, { timeout: 480000 }).catch(() => console.log('the card never got ready for the jump: the old tunnel draws'));
  await p.waitForTimeout(1500);
  const R = { frames: [], tunnelMs: null, flightMs: null, stats: [] };
  const times = (ms) => p.evaluate((ms) => new Promise((ok) => { const t = []; let last = performance.now(); const f = (n) => { t.push(n - last); last = n; if (t.length < 400 && performance.now() - t0 < ms) requestAnimationFrame(f); else ok(t); }; const t0 = performance.now(); requestAnimationFrame(f); }), ms);
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return +s[Math.floor(s.length / 2)].toFixed(1); };
  const ok = await p.evaluate(([id, view, nearWorld]) => {
    const P = window.__pilot; P.session.comms.length = 0; P.continuum.hold(0); const r = P.continuum.go(id); P.dev.setView('ship', view);
    const b = nearWorld && P.session.scene.byId[nearWorld], sh = P.session.ship;
    if (r && b) { // (leaving from near a world, a little off the line ahead, so the departure has a world in view: eleven of its radii back from it)
      const f = sh.f, side = [f[1], -f[0], 0], sl = Math.hypot(...side) || 1, D = b.R * 11;
      sh.p = b.c.map((c, i) => c - f[i] * D + (side[i] / sl) * D * 0.18 + sh.u[i] * D * 0.08); sh.fr = { kind: 'star' };
    }
    return r;
  }, [to, view, opts.nearWorld || null]);
  if (!ok) throw new Error(`no system ${to}`);
  await p.waitForTimeout(800);
  // the no-cut check: the same moment drawn with the raster's sky alone (the live scene's, sceneK 1) and with the card's alone (sceneK 0)
  const noCut = async (wait) => {
    const pic = async (k) => { await p.evaluate((k) => window.__pilot.continuum.sceneK(k), k); await p.waitForTimeout(wait); return p.evaluate(() => window.__pilot.continuum.picture()); };
    const A = await pic(1), B = await pic(0);
    await p.evaluate(() => window.__pilot.continuum.sceneK(null));
    if (!A || !B || A.w !== B.w) return null;
    if (process.env.CONTINUUM_DUMP) for (const [k, X] of [['raster', A], ['card', B]]) fs.writeFileSync(path.join(process.env.CONTINUUM_DUMP, `${name}-${wait}-${k}.rgba`), Buffer.from(Uint8Array.from(X.px))); // (the two pictures, raw, for a look)
    // the sky above the cockpit's frame (the top 40%): of the stars the card draws there (pixels at 60 or more), how many the raster has
    // within 48 levels, and the other way (its stars at 100 or more: the nebulae and the star's corona are the live scene's own, fading with
    // it, so fainter ones are left out); at the arrival, away from the new star (its disc and corona cross-fade with the card's glow of it by
    // design): beyond 35% of the picture's width from it (the star wherever the trip's drift left it: STAR_PIX)
    const star = wait > 1000 ? await p.evaluate(STAR_PIX) : null, sk = A.w / 320, mask = star ? { x: star.x * sk, y: star.y * sk, r: 0.35 * A.w } : null;
    const H4 = Math.floor(A.h * 0.4), x0 = 0, cmp = (X, Y, lo) => { let n = 0, ok = 0, sum = 0; for (let y = 0; y < H4; y++) for (let x = x0; x < A.w; x++) { if (mask && Math.hypot(x - mask.x, y - mask.y) < mask.r) continue; const o = (y * A.w + x) * 4, a = Math.max(X.px[o], X.px[o + 1], X.px[o + 2]); if (a < lo) continue; n++; const d = Math.max(Math.abs(X.px[o] - Y.px[o]), Math.abs(X.px[o + 1] - Y.px[o + 1]), Math.abs(X.px[o + 2] - Y.px[o + 2])); sum += d; if (d <= 48) ok++; } return { n, match: +(ok / Math.max(1, n)).toFixed(3), meanDiff: +(sum / Math.max(1, n)).toFixed(1) }; };
    const out = { cardStars: cmp(B, A, 60), rasterStars: cmp(A, B, 100), mask };
    try { // (the two side by side, the raster's above the card's: docs/continuum/nocut-*.png)
      const raw = (X, k) => { const f = path.join(OUT, `.nocut-${k}.rgba`); fs.writeFileSync(f, Buffer.from(Uint8Array.from(X.px))); return f; };
      const fa = raw(A, 'a'), fb = raw(B, 'b'), dst = path.join(OUT, `nocut-${wait > 1000 ? 'arrival' : 'departure'}.png`);
      execFileSync('python3', ['-c', `import sys
from PIL import Image
w, h = int(sys.argv[4]), int(sys.argv[5])
a = Image.frombytes('RGBA', (w, h), open(sys.argv[1], 'rb').read()).convert('RGB').crop((0, 0, w, int(h * 0.4)))
b = Image.frombytes('RGBA', (w, h), open(sys.argv[2], 'rb').read()).convert('RGB').crop((0, 0, w, int(h * 0.4)))
s = Image.new('RGB', (w, a.size[1] * 2 + 2), (90, 90, 90)); s.paste(a, (0, 0)); s.paste(b, (0, a.size[1] + 2))
s.resize((s.size[0] * 3, s.size[1] * 3), Image.NEAREST).save(sys.argv[3])`, fa, fb, dst, String(A.w), String(A.h)]);
      fs.unlinkSync(fa); fs.unlinkSync(fb); out.picture = path.relative(ROOT, dst);
    } catch (e) { console.log('no no-cut picture:', e.message.split('\n')[0]); }
    return out;
  };
  if (name === 'sol-to-alpha-centauri') { R.noCutDeparture = await noCut(900); console.log('no-cut, departure:', JSON.stringify(R.noCutDeparture)); }
  for (let i = 0; i < stops.length; i++) {
    const S = stops[i];
    if (S.u != null) {
      await p.evaluate((u) => window.__pilot.continuum.hold(u), S.u);
      await p.waitForFunction((u) => { const s = window.__pilot.continuum.state; return s.jump && s.jump.u >= u - 1e-6; }, S.u, { timeout: 120000 });
      if (S.u === 0.4) R.tunnelMs = med(await times(2500)); // (frame times deep in the trip, the card drawing the trip's sky)
    } else {
      if (name === 'sol-to-alpha-centauri') {
        await p.evaluate(() => { window.__pilot.continuum.holdArrival(0); window.__pilot.continuum.hold(null); });
        await p.waitForFunction(() => window.__pilot.continuum.state.arrival, null, { timeout: 180000 });
        R.noCutArrival = await noCut(1600); console.log('no-cut, arrival:', JSON.stringify(R.noCutArrival));
      }
      await p.evaluate((t) => { window.__pilot.continuum.holdArrival(t); window.__pilot.continuum.hold(null); }, S.arrive);
      await p.waitForFunction((t) => { const s = window.__pilot.continuum.state; return s.arrival && s.arrival.t >= t - 1e-6; }, S.arrive, { timeout: 180000 });
    }
    await p.waitForTimeout(S.u === 0 || S.u === 0.02 ? 1200 : 700); // (the white flash going into the tunnel cleared first: it fades over 0.8 s)
    const st = await p.evaluate(() => { const s = window.__pilot.continuum.state; return { jump: s.jump, arrival: s.arrival, systemId: s.systemId, field: s.field, stats: s.stats, sceneK: s.view && +s.view.sceneK.toFixed(3), k: s.view && +s.view.k.toFixed(4), prep: s.prep && { slices: s.prep.slices, worst: +s.prep.worst.toFixed(2), ms: +s.prep.ms.toFixed(1), ticks: s.prep.ticks, worstAt: s.prep.worstAt } }; });
    if (S.arrive != null) st.star = await p.evaluate(STAR_PIX);
    const file = path.join(OUT, `${name}-${i + 1}.png`);
    await p.screenshot({ path: file });
    R.frames.push(path.relative(ROOT, file)); R.stats.push(st);
    console.log(path.relative(ROOT, file), JSON.stringify(st));
  }
  await p.evaluate(() => window.__pilot.continuum.holdArrival(null));
  await p.waitForTimeout(2500);
  R.flightMs = med(await times(2500)); // (normal flight in the new system, the jump done)
  const file = path.join(OUT, `${name}-after.png`);
  await p.screenshot({ path: file }); R.after = path.relative(ROOT, file);
  R.starAfter = await p.evaluate(STAR_PIX); // (where the new star sits on the picture once the arrival's over: where the trip's drift left it)
  console.log(name, 'the star after the arrival:', JSON.stringify(R.starAfter));
  R.errors = errors;
  await ctx.close();
  // the strip: the frames side by side, at half size (a sequence: in rows of six, the departure's and the arrival's apart)
  const strip = (file, frames, cols) => {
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
  };
  try {
    if (opts.seq) {
      const nd = stops.findIndex((S) => S.u != null && S.u > 0.5);
      R.strips = { departure: strip(`${name}-departure.png`, R.frames.slice(0, nd), 5), arrival: strip(`${name}-arrival.png`, R.frames.slice(nd), 5) };
    } else R.strip = strip(`${name}-strip.png`, R.frames, R.frames.length);
  } catch (e) { console.log('no strip (python3 with PIL):', e.message.split('\n')[0]); }
  report.runs[name] = R;
}
try {
  if (ONLY.includes('acen')) await run('sol-to-alpha-centauri', 'real:alpha-centauri', 'bridge');
  if (ONLY.includes('chase')) await run('sol-to-alpha-centauri-chase', 'real:alpha-centauri', 'chase');
  if (ONLY.includes('gen') && GEN) await run('sol-to-generated', GEN.id, 'bridge');
  if (ONLY.includes('seq')) await run('seq', 'real:alpha-centauri', 'bridge', SEQ, { seq: true, nearWorld: 'jupiter' });
} finally { await browser.close(); srv.close(); }
{ // (runs taken with --only are merged into what's there)
  const F = path.join(OUT, 'shots.json');
  let was = {}; try { was = JSON.parse(fs.readFileSync(F, 'utf8')); } catch { /* none yet */ }
  fs.writeFileSync(F, JSON.stringify({ ...report, runs: { ...(was.runs || {}), ...report.runs } }, null, 1) + '\n');
}
console.log(JSON.stringify(Object.fromEntries(Object.entries(report.runs).map(([k, r]) => [k, { tunnelMs: r.tunnelMs, flightMs: r.flightMs, starAfter: r.starAfter, errors: r.errors.length }]))));
