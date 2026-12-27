// The galaxy map on the card, stage 4 (docs/galaxy-map/gpu-stage4.md): the processor's per-frame RECORDING of each view, measured. Per view and
// motion (orbit: the camera turning round its target; pan: the target sliding across the plane), on the card's path (and --cpu the processor's):
// the frame's ms, rec ms (drawGalaxy's processor time less the card's frame), card ms (the card's frame and the wait for it), the uploads a frame
// (buffers and typed-array textures, counts and kB) and the readbacks; with --profile, where the recording's time goes (a CDP sampling profile of the
// measured frames: the functions with the most self time, and the inclusive time of the map's own stages).
// It drives dev/galmap-stage3.html (the game's own drawGalaxy at the 1X picture, 320 x 180).
//
//   node tools/galmap-stage4.mjs [--realgpu] [--frames 20] [--cases a,b] [--motion orbit,pan] [--territory bubbles|haze] [--deck on|off] [--recs kept|fresh] [--cpu] [--profile] [--top 25] [--worst] [--json out.json]
//     ms max@i    the worst frame and which it was; a frame past twice the median (or 8 ms over it) is broken down on a line of its own: its
//                 recording and card ms, its uploads, program links (a shader built), texture and buffer allocations; --worst: always, with every frame's ms
//     --recs fresh each star's record made afresh every frame (the tool's way before 2026-12-27: every star a newcomer to the card's deck every
//                 frame); default kept, as the pilot keeps them (docs/galaxy-map/gpu-stage4.md section 5)
//     --deck off  stage 4's stars (recorded by the processor each frame), not stage 5's star deck on the card
//     --realgpu   the machine's Chrome on its real card (tools/browser-launch.mjs); default: Playwright's Chromium on SwiftShader, whose times
//                 are the processor's own and say nothing of a real card
// Prints one line a case, motion and path; exits 0 (it measures, it does not judge), 0 with 'skipped' where there is no Playwright.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { realGpu, loadChromium, launchOptions } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, flag = (n) => args.includes(n);
const REAL = realGpu(args), FRAMES = Number(opt('--frames', 20)), JSON_OUT = opt('--json', ''), CPU = flag('--cpu'), PROFILE = flag('--profile'), TOP = Number(opt('--top', 25)), WORST = flag('--worst');
const MOTIONS = opt('--motion', 'orbit,pan').split(','), KEEP = opt('--recs', 'kept') !== 'fresh', TERR = opt('--territory', 'bubbles'), DECK = opt('--deck', 'on') !== 'off';
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT)'); process.exit(0); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await chromium.launch(launchOptions(REAL));
const out = { real: REAL, frames: FRAMES, rows: [] };
// the map's own stages, whose inclusive time the profile reports (a frame counted once in a stage however deep it recurses)
const STAGES = ['drawGalaxy', 'drawMwLayer', 'drawMwStars', 'drawMwGrid', 'drawMwSectors', 'drawMwRegions', 'drawBubbles', 'drawHaze', 'renderBubblesGpu', 'buildScene', 'packScene', 'drawSystemEmblems', 'drawMwMarks', 'drawMwSectorNames', 'bubbleSpheres', 'bubbleItems', 'bubbleStars', 'present', 'flush', 'text', 'constellations'];
function summarize(profile) {
  const nodes = new Map(profile.nodes.map((n) => [n.id, n])), parent = new Map();
  for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const self = new Map(), incl = new Map(), dt = profile.timeDeltas, samples = profile.samples;
  let total = 0;
  for (let i = 0; i < samples.length; i++) {
    const ms = (dt[i + 1] ?? dt[i] ?? 0) / 1000, n = nodes.get(samples[i]), cf = n.callFrame;
    if (cf.functionName === '(idle)' || cf.functionName === '(program)') continue;
    total += ms;
    const key = `${cf.functionName || '(anon)'} ${path.basename(cf.url || '')}:${cf.lineNumber + 1}`;
    self.set(key, (self.get(key) || 0) + ms);
    const seen = new Set();
    for (let id = n.id; id != null; id = parent.get(id)) { const f = nodes.get(id).callFrame.functionName; if (STAGES.includes(f) && !seen.has(f)) { seen.add(f); incl.set(f, (incl.get(f) || 0) + ms); } }
  }
  return { total, self: [...self].sort((a, b) => b[1] - a[1]).slice(0, TOP), incl: [...incl].sort((a, b) => b[1] - a[1]) };
}
try {
  const ctx = await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  await p.goto(`${base}/dev/galmap-stage3.html?renderer=gpu`);
  await p.waitForFunction(() => window.stage3Ready, null, { timeout: 120000 });
  const renderer = await p.evaluate(() => { const c = document.createElement('canvas').getContext('webgl2'); if (!c) return 'no WebGL2'; const e = c.getExtension('WEBGL_debug_renderer_info'); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : c.getParameter(c.RENDERER); });
  out.renderer = renderer;
  console.log(`card: ${renderer}${REAL ? '' : ' (SwiftShader: the processor standing in for a card; its times are not a real card\'s)'}`);
  const cdp = PROFILE ? await ctx.newCDPSession(p) : null;
  if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 100 }); }
  const cases = opt('--cases', '') ? opt('--cases', '').split(',') : await p.evaluate(() => window.stage3.cases);
  console.log('case          motion path  ms med  ms max@i  rec ms  rec p90  card ms  stars  readPx pictures  tables n(kB)  buffers n(kB)  draws');
  for (const name of cases) for (const motion of MOTIONS) for (const gpu of CPU ? [true, false] : [true]) {
    await p.evaluate(([n, g, t, d, k]) => window.stage3.measure(n, { gpu: g, frames: 2, territory: t, deck: d, keepRecs: k }), [name, gpu, TERR, DECK, KEEP]); // (a warm-up)
    if (cdp && gpu) await cdp.send('Profiler.start');
    const r = await p.evaluate(([n, g, f, m, t, d, k]) => window.stage3.measure(n, { gpu: g, frames: f, motion: m, territory: t, deck: d, keepRecs: k, ...(m === 'pan' ? { fillSync: false } : {}) }), [name, gpu, FRAMES, motion, TERR, DECK, KEEP]); // (a pan: the fill the game's way, spread over frames, not worked out whole each frame)
    if (cdp && gpu) r.profile = summarize((await cdp.send('Profiler.stop')).profile);
    r.motion = motion;
    out.rows.push(r);
    console.log(`${name.padEnd(13)} ${motion.padEnd(6)} ${gpu ? 'card' : 'cpu '}  ${r.msMedian.toFixed(1).padStart(6)}  ${`${r.msMax.toFixed(1)}@${r.msMaxAt}`.padStart(8)}  ${r.recMs.toFixed(2).padStart(6)}  ${(r.recP90 ?? r.recMs).toFixed(2).padStart(7)}  ${r.cardMs.toFixed(1).padStart(7)}  ${String(r.drawnStars).padStart(5)}  ${String(r.readPixels).padStart(6)} ${String(r.pictures).padStart(8)}  ${`${r.tables}(${(r.tableBytes / 1024).toFixed(1)})`.padStart(12)}  ${`${r.buffers}(${(r.bufferBytes / 1024).toFixed(1)})`.padStart(13)}  ${String(r.draws).padStart(5)}`);
    if (WORST || r.msMax > Math.max(2 * r.msMedian, r.msMedian + 8)) console.log(`  worst frame ${r.msMaxAt}: ${r.msMax.toFixed(1)} ms (rec ${r.recMax.toFixed(1)}, card ${r.cardMax.toFixed(1)}, buffers ${r.maxBuffers}(${(r.maxBufferBytes / 1024).toFixed(1)} kB), tables ${r.maxTables}(${(r.maxTableBytes / 1024).toFixed(1)} kB), links ${r.worst.links}, allocations ${r.worst.texAllocs} textures ${r.worst.bufAllocs} buffers); p90 ${r.msP90.toFixed(1)}${WORST ? `; frames: ${r.perFrame.join(' ')}` : ''}`);
    if (r.profile) {
      const P = r.profile, per = (ms) => (ms / FRAMES).toFixed(2).padStart(6);
      console.log(`  profile: ${per(P.total)} ms a frame sampled; stages (inclusive, ms a frame): ${P.incl.map(([k, v]) => `${k} ${per(v).trim()}`).join(', ')}`);
      for (const [k, v] of P.self) console.log(`    ${per(v)}  ${k}`);
    }
  }
} finally { await browser.close(); srv.close(); }
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 1));
