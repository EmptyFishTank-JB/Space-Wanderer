// The loading screen (src/ui/loading.js), seen from a cold start: the game opened with ?loading=1 in headless Chromium (SwiftShader, with ?gpureal=1 so every pass of a
// real card is warmed; --software for the processor's path), screenshots of the screen part way through at render scale 1 and 2, the station's box on the picture, how
// the bar moved, and the screen's own report (how long it was up, each warmed item's time and result).
//   node tools/loading-shots.mjs [--out docs/loading] [--scales 1,2] [--software] [--realgpu] [--viewport 960x540] [--at 0.35]
//   --realgpu   the machine's installed Chrome on its real card (tools/browser-launch.mjs; SW_BROWSER, SW_ANGLE); without ?gpureal (a real card is a real card)
//   --q '&looprule=d3d'   more of the page's address (round 3: the Direct3D loop rule forced on SwiftShader, so every warm-up program is compiled as Direct3D gets it)
//   --twice     a second start in the same browser after the first (its record kept, the browser's program cache warm): whether the skip is offered, and how long the warm-up takes then
//   --fake-parallel   SwiftShader has no KHR_parallel_shader_compile: pretend it has (every build reported done at once), so the capture path (shader-capture.js: a pass's programs
//               found on a stand-in, kicked, then built for real) runs on every warmer and item; prints how many programs were linked twice with the same sources (the kick, then the
//               real build: what the browser's program cache serves) and the passes left on the processor (none expected)
// Frame times here are SwiftShader's.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { decodePng } from './png.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, flag = (n) => args.includes(n);
const EXTRA_Q = opt('--q', ''), FAKE = flag('--fake-parallel'), TWICE = flag('--twice'), OUT = opt('--out', 'docs/loading'), SCALES = opt('--scales', '1,2').split(',').map(Number), SOFT = flag('--software'), REAL = realGpu(args), VP = opt('--viewport', '960x540').split('x').map(Number), AT = Number(opt('--at', 0.35));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));
fs.mkdirSync(path.resolve(ROOT, OUT), { recursive: true });

/** The station's box on a screenshot: the lit pixels in the picture's top 52% (above the name), in 320 x 180 picture pixels. */
function stationBox(png, w, h) {
  const { data } = decodePng(png), sx = w / 320, sy = h / 180;
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let y = 0; y < Math.floor(h * 0.52); y++) for (let x = 0; x < w; x++) { const k = (y * w + x) * 4; if (data[k] + data[k + 1] + data[k + 2] > 60) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  return x1 < 0 ? null : { x: +(x0 / sx).toFixed(1), y: +(y0 / sy).toFixed(1), w: +((x1 - x0 + 1) / sx).toFixed(1), h: +((y1 - y0 + 1) / sy).toFixed(1) };
}

const summary = [];
for (const scale of SCALES) {
  const ctx = await browser.newContext({ viewport: { width: VP[0], height: VP[1] } });
  await ctx.addInitScript((s) => { try { if (sessionStorage.getItem('loadingShotsCleared')) return; sessionStorage.setItem('loadingShotsCleared', '1'); localStorage.clear(); localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.renderScale', String(s)); } catch { /* fine */ } }, scale);
  if (FAKE) await ctx.addInitScript(() => {
    const P = WebGL2RenderingContext.prototype, ge = P.getExtension, gp = P.getProgramParameter, link = P.linkProgram, src = P.shaderSource, att = P.attachShader;
    const S = new WeakMap(), A = new WeakMap(), seen = new Map(); window.__cap = { links: 0, repeat: 0, distinct: 0, repeatWhat: [] };
    P.getExtension = function (n) { return n === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: 0x91b1 } : ge.call(this, n); };
    P.getProgramParameter = function (p, k) { return k === 0x91b1 ? true : gp.call(this, p, k); };
    P.shaderSource = function (sh, t) { S.set(sh, t); return src.call(this, sh, t); };
    P.attachShader = function (p, sh) { if (!A.has(p)) A.set(p, []); A.get(p).push(sh); return att.call(this, p, sh); };
    P.linkProgram = function (p) { const k = (A.get(p) || []).map((x) => S.get(x)).join('\u0000'), n = (seen.get(k) || 0) + 1; seen.set(k, n); window.__cap.links++; if (n === 2) { window.__cap.repeat++; if (window.__cap.repeatWhat.length < 20) window.__cap.repeatWhat.push(`${k.length} chars: ${(/void main\(\)[^]{0,60}/.exec(k.split('\u0000')[1] || '') || [''])[0].replace(/\s+/g, ' ')}`); } window.__cap.distinct = seen.size; return link.call(this, p); };
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  const warns = []; p.on('console', (m) => { if (/would not build|left on the processor|threw/i.test(m.text())) warns.push(m.text().slice(0, 200)); });
  const q = SOFT ? '&renderer=cpu' : `&renderer=gpu${REAL ? '' : '&gpureal=1'}`;
  const t0 = Date.now();
  await p.goto(`http://127.0.0.1:${srv.address().port}/?loading=1${q}${EXTRA_Q}`);
  await p.waitForFunction(() => window.__loading && window.__loading.frames > 1, null, { timeout: 180000 });
  const track = [];
  let shot = false, done = false;
  for (let i = 0; i < 6000 && !done; i++) {
    const st = await p.evaluate(() => { const L = window.__loading; return { f: L.plan.fraction, shown: L.shown, units: L.plan.units, done: L.plan.unitsDone, label: L.label, onCard: false }; });
    track.push({ s: +((Date.now() - t0) / 1000).toFixed(1), f: +st.f.toFixed(3), label: st.label });
    if (!shot && (st.f >= AT || !st.shown)) {
      shot = true;
      const file = path.resolve(ROOT, OUT, `loading-${SOFT ? 'software' : 'gpu'}-${scale}x.png`);
      const png = await p.screenshot({ path: file, timeout: 240000 });
      summary.push({ scale, shot: path.relative(ROOT, file), at: st.f, station: stationBox(png, VP[0], VP[1]) });
    }
    if (!st.shown) done = true; else await p.waitForTimeout(100);
  }
  const rep = await p.evaluate(() => window.__loading.report());
  // (how the programs were come by, round 3 of docs/engine/d3d-shaders.md: adopted = the warm-up's kicked program taken, no second build; waited = taken before the browser said it was built;
  // cold = nothing kicked for it, built and asked at once; blind = LINK_STATUS asked of a program the browser had not said was built (the page waited there). The warm-up's own log, with ms)
  const builds = await p.evaluate(async () => {
    const B = await import('/src/render/gpu/shader-build.js'), D = await import('/src/render/gpu/diagnostics.js');
    return { ...B.buildStats, blind: D.diag.blind, blindWhat: D.diag.blindWhat, warmMs: Math.round(D.diag.warmMs), slowWaits: D.diag.programs.filter((x) => x.waitMs > 30).map((x) => `${x.label}@${x.at}:${Math.round(x.waitMs)}ms`),
      slices: D.diag.slices.slice().sort((a, b) => b.ms - a.ms).slice(0, 12).map((s) => `${s.label}:${Math.round(s.ms)}ms/${s.steps}`), events: D.diag.events.map((e) => `${e.at} ${e.text}`) };
  });
  console.log(JSON.stringify({ builds }));
  console.log(JSON.stringify({ warnings: warns })); if (FAKE) console.log(JSON.stringify({ capture: await p.evaluate(() => window.__cap), skipped: await p.evaluate(() => { const c = window.__swGpuContext && window.__swGpuContext.choice(); return (c && c.skipped) || []; }) }));
  console.log(JSON.stringify({ scale, software: SOFT, real: REAL, wallS: +((Date.now() - t0) / 1000).toFixed(1), report: rep, track: track.filter((_, i) => i % 10 === 0) }));
  if (TWICE) {
    await p.reload();
    await p.waitForFunction(() => window.__loading && window.__loading.frames > 1, null, { timeout: 180000 });
    await p.waitForFunction(() => window.__loading && !window.__loading.shown, null, { timeout: 600000, polling: 200 });
    const r2 = await p.evaluate(() => window.__loading.report());
    console.log(JSON.stringify({ second: { canSkip: r2.canSkip, shownMs: r2.shownMs, finishedMs: r2.finishedMs, items: r2.items.map((x) => `${x.id}:${x.ms}`).join(' ') } }));
  }
  await ctx.close();
}
console.log(JSON.stringify({ shots: summary }));
await browser.close(); srv.close();
