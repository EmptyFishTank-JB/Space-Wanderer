// First-use stalls, before and after the loading screen (src/ui/loading.js): the game from a COLD start (a fresh browser each time, so no program cache carries over), made
// playable, then put in each scene in turn through the in-game benchmark's own scenes (src/bench/scenes.js: the galaxy map, a rocky world (Mars from orbit to the ground),
// a giant's air (Jupiter's upper air), a station (the drum)), and the first frames of each timed: each frame's own time (the requestAnimationFrame callback), the programs
// linked while it starts (every context: the worlds' card and the galaxy map's), the ms spent in the calls that wait for a build, and the bytes uploaded.
//   before: ?loading=0 (the card's warm-up only, as the game was), the scenes entered once it is done
//   after:  ?loading=1, the scenes entered once the loading screen has handed over
//   node tools/first-use-probe.mjs [--modes before,after] [--scenes galaxy-map,terrain-descent-dry,giant-air,drum-approach] [--frames 6] [--seconds 2] [--json out.json] [--realgpu]
// Here: SwiftShader with ?gpureal=1 (every pass of a real card), so the times are SwiftShader's; --realgpu runs the machine's installed Chrome on its card (tools/browser-launch.mjs).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const MODES = opt('--modes', 'before,after').split(','), SCENES = opt('--scenes', 'galaxy-map,terrain-descent-dry,giant-air,drum-approach').split(','), FRAMES = Number(opt('--frames', 6)), SECONDS = Number(opt('--seconds', 2)), JSON_OUT = opt('--json', ''), REAL = realGpu(args);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));

/** In the page before the game: each frame's time with the scene and phase it was in, and the builds and uploads by the scene they happened in. */
function instrument() {
  const P = (window.__probe = { frames: [], tags: {}, tag: 'boot' });
  const T = (k) => (P.tags[P.tag] ||= { links: 0, waitMs: 0, compileMs: 0, bytes: 0 })[k];
  const add = (k, v) => { const o = (P.tags[P.tag] ||= { links: 0, waitMs: 0, compileMs: 0, bytes: 0 }); o[k] += v; };
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((ts) => { const t0 = performance.now(); try { cb(ts); } finally { const b = window.__pilot && window.__pilot.bench, r = b && b.runner; P.frames.push({ tag: P.tag, phase: r ? r.phase : '', ms: performance.now() - t0, at: t0 }); } });
  for (const proto of [WebGL2RenderingContext.prototype]) {
    const wrap = (name, f) => { const o = proto[name]; proto[name] = function (...a) { return f.call(this, o, a); }; };
    wrap('linkProgram', function (o, a) { add('links', 1); const t = performance.now(); try { return o.apply(this, a); } finally { add('compileMs', performance.now() - t); } });
    wrap('compileShader', function (o, a) { const t = performance.now(); try { return o.apply(this, a); } finally { add('compileMs', performance.now() - t); } });
    wrap('getProgramParameter', function (o, a) { if (a[1] !== this.LINK_STATUS) return o.apply(this, a); const t = performance.now(); try { return o.apply(this, a); } finally { add('waitMs', performance.now() - t); } });
    wrap('getShaderParameter', function (o, a) { if (a[1] !== this.COMPILE_STATUS) return o.apply(this, a); const t = performance.now(); try { return o.apply(this, a); } finally { add('waitMs', performance.now() - t); } });
    // (a call's own bytes: a chunk of a big array (src/render/gpu/upload-queue.js: a source offset, a length) is its rows, not the whole array)
    const CH = { 0x1908: 4, 0x1907: 3, 0x8227: 2, 0x1903: 1, 0x8d99: 4, 0x8d98: 3, 0x8228: 2, 0x8d94: 1 };
    const own = (n, a, v) => { const b = v.BYTES_PER_ELEMENT || 1; if (n === 'bufferSubData') return (typeof a[4] === 'number' ? a[4] : v.length - (a[3] || 0)) * b; const d = n === 'texSubImage2D' ? [a[4], a[5], 1, a[6]] : n === 'texSubImage3D' ? [a[5], a[6], a[7], a[8]] : n === 'texImage2D' ? [a[3], a[4], 1, a[6]] : n === 'texImage3D' ? [a[3], a[4], a[5], a[7]] : null; return d && d[0] > 0 ? Math.min(v.byteLength, d[0] * d[1] * d[2] * (CH[d[3]] || 4) * b) : v.byteLength; };
    for (const n of ['texImage2D', 'texImage3D', 'texSubImage2D', 'texSubImage3D', 'bufferData', 'bufferSubData']) wrap(n, function (o, a) { const v = a.find((x) => x && x.byteLength !== undefined); if (v) add('bytes', own(n, a, v)); return o.apply(this, a); });
  }
  void T;
}

const out = { real: REAL, modes: {} };
for (const mode of MODES) {
  const browser = await chromium.launch(launchOptions(REAL)); // (a fresh browser: a cold start, no program cache from the run before)
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(() => { try { localStorage.clear(); localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
  await ctx.addInitScript(instrument);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  const t0 = Date.now();
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&hudshot=1&renderer=gpu${REAL ? '' : '&gpureal=1'}&loading=${mode === 'after' ? 1 : 0}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session, null, { timeout: 300000 });
  if (mode === 'after') await p.waitForFunction(() => window.__loading && !window.__loading.shown, null, { timeout: 600000, polling: 250 });
  else await p.waitForFunction(() => { const c = window.__swGpuContext; const s = c && c.warm().state; return s === 'ready' || s === 'failed' || s === 'slow'; }, null, { timeout: 600000, polling: 250 });
  const boot = { playableS: +((Date.now() - t0) / 1000).toFixed(1), loading: mode === 'after' ? await p.evaluate(() => window.__loading.report()) : null };
  const scenes = {};
  for (const id of SCENES) {
    await p.evaluate(async ([id, sec]) => {
      const S = await import('/src/bench/scenes.js');
      if (!window.__allScenes) window.__allScenes = [...S.BENCH_SCENES, ...(S.EXTRA_SCENES || []), ...(S.PROBE_SCENES || [])];
      S.BENCH_SCENES.splice(0, S.BENCH_SCENES.length, ...window.__allScenes.filter((s) => s.id === id).map((s) => ({ ...s, seconds: sec })));
      window.__probe.tag = id;
      window.__pilot.runBenchmark();
    }, [id, SECONDS]);
    await p.waitForFunction(() => window.__pilot.bench && window.__pilot.bench.report, null, { timeout: 600000, polling: 250 }).catch(() => console.log(`${id}: no report`));
    const r = await p.evaluate(([id, n]) => {
      const P = window.__probe, fr = P.frames.filter((f) => f.tag === id && f.phase && f.phase !== 'build' && f.phase !== 'loading'), rep = window.__pilot.bench && window.__pilot.bench.report, s = rep && rep.scenes[0];
      window.__probe.tag = 'between'; try { window.__pilot.bench.close && window.__pilot.bench.close(); } catch { /* fine */ }
      return { status: s ? s.status : 'none', first: fr.slice(0, n).map((f) => +f.ms.toFixed(1)), worstFirst: +Math.max(0, ...fr.slice(0, n).map((f) => f.ms)).toFixed(1), medianLater: (() => { const l = fr.slice(n).map((f) => f.ms).sort((a, b) => a - b); return l.length ? +l[Math.floor(l.length / 2)].toFixed(1) : null; })(), ...P.tags[id] };
    }, [id, FRAMES]);
    for (const k of ['waitMs', 'compileMs']) if (r[k] != null) r[k] = +r[k].toFixed(1);
    scenes[id] = r;
    console.log(JSON.stringify({ mode, scene: id, ...r }));
    await p.keyboard.press('Escape').catch(() => {}); await p.waitForTimeout(800);
    await p.evaluate(() => { const b = window.__pilot.bench; if (b && b.report && b.dismiss) b.dismiss(); }).catch(() => {});
  }
  out.modes[mode] = { boot, scenes, bootTags: await p.evaluate(() => window.__probe.tags.boot) };
  console.log(JSON.stringify({ mode, boot: { playableS: boot.playableS, loadingShownMs: boot.loading && boot.loading.shownMs }, bootTags: out.modes[mode].bootTags }));
  await browser.close();
}
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 1));
srv.close();
