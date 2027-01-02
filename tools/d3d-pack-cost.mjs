// Where the packed passes' frame time goes (docs/engine/d3d-outputs.md "The frame cost"): the ocean rework's views (dev/ocean-pack.html, as tools/ocean-pack-shots.mjs rework times them: render
// then gl.finish, median of --reps frames) drawn with the packing forced on (?outpack=1) and off (?outpack=0), the Direct3D loop rule in both (?looprule=d3d), and for each:
//   wall     the frame's wall time (render + finish): median, p90, worst, frames over 16.7 ms
//   gpu      the card's own time of the same frames (EXT_disjoint_timer_query_webgl2, one query from one finish to the next: a real card; null on SwiftShader)
//   blocking every WebGL call of the frame that took 20 us or more (a call answered by the browser's GPU process: it waits for everything queued before it, so the page and the GPU thread stop
//            overlapping), per frame: how many, their ms, and the source lines that made them (a call's stack is taken only once it proved slow)
// wall minus gpu going up with the packing while gpu stays says the cost is the page's and the GPU thread's (calls that wait, state changes), not the card's drawing.
//
//   node tools/d3d-pack-cost.mjs [--realgpu] [--only calmDay,underwater,stormSea,coastReef] [--reps 30] [--modes 1,0] [--q "&x=1"]
//   on the owner's PC, Direct3D 11:  SW_ANGLE=d3d11 node tools/d3d-pack-cost.mjs --realgpu
// About a minute a view and mode on a real card (the page loads twice); SwiftShader's times are the processor's, for the blocking calls' counts only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { realGpu, loadChromium, launchOptions } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const REAL = realGpu(args), REPS = Math.max(3, Number(opt('--reps', REAL ? 30 : 4)) || 4);
const ONLY = opt('--only', 'calmDay,underwater,stormSea,coastReef').split(',').filter(Boolean);
const MODES = opt('--modes', '1,0').split(',').filter(Boolean);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.css': 'text/css', '.webp': 'image/webp', '.webmanifest': 'application/json', '.bin': 'application/octet-stream', '.wasm': 'application/wasm' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});

// (in the page before its code: the context's calls that can wait, timed on the prototype, under the game's own wrappers; and a timer query from one finish to the next)
const PROBE = () => {
  const P = (window.__packCost = { on: false, calls: [], queries: [], q: null, ext: new WeakMap() });
  const SLOW = 0.02; // ms
  const site = () => {
    const out = [];
    for (const l of (new Error().stack || '').split('\n')) { const m = l.match(/\/((?:src|dev)\/[^?#)\s]+?)(?:\?[^:]*)?:(\d+):\d+/); if (m) { out.push(`${m[1]}:${m[2]}`); if (out.length === 2) break; } }
    return out.join(' < ') || '?';
  };
  const names = ['getParameter', 'getError', 'isEnabled', 'checkFramebufferStatus', 'getProgramParameter', 'getShaderParameter', 'getUniformLocation', 'getAttribLocation', 'getQueryParameter',
    'getSyncParameter', 'clientWaitSync', 'readPixels', 'getBufferSubData', 'getFramebufferAttachmentParameter', 'getInternalformatParameter', 'getActiveUniform', 'getUniformBlockIndex',
    'getIndexedParameter', 'getTexParameter', 'getRenderbufferParameter', 'getVertexAttrib', 'getUniform', 'isContextLost', 'getContextAttributes', 'getSupportedExtensions', 'getExtension', 'fenceSync'];
  const proto = window.WebGL2RenderingContext && WebGL2RenderingContext.prototype;
  if (!proto) return;
  for (const n of names) {
    const o = proto[n];
    if (typeof o !== 'function') continue;
    proto[n] = function (...a) {
      if (!P.on) return o.apply(this, a);
      const t0 = performance.now(), r = o.apply(this, a), dt = performance.now() - t0;
      if (dt >= SLOW) P.calls.push({ what: n === 'getParameter' ? `getParameter(0x${Number(a[0]).toString(16)})` : n, ms: dt, at: site() });
      return r;
    };
  }
  const fin = proto.finish;
  proto.finish = function () {
    if (!P.on) return fin.call(this);
    let ext = P.ext.get(this);
    if (ext === undefined) { try { ext = this.getExtension('EXT_disjoint_timer_query_webgl2'); } catch { ext = null; } P.ext.set(this, ext); }
    if (ext && P.q) { this.endQuery(ext.TIME_ELAPSED_EXT); P.queries.push({ gl: this, ext, q: P.q }); P.q = null; }
    const r = fin.call(this);
    if (ext) { P.q = this.createQuery(); this.beginQuery(ext.TIME_ELAPSED_EXT, P.q); }
    return r;
  };
};

const stat = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), at = (q) => +s[Math.min(s.length - 1, Math.floor(q * s.length))].toFixed(2);
  return { ms: at(0.5), p90: at(0.9), worst: +s[s.length - 1].toFixed(2), over16: s.filter((x) => x > 16.7).length, n: s.length };
};

await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const chromium = await loadChromium(), browser = await chromium.launch(launchOptions(REAL));
const rows = [];
try {
  for (const mode of MODES) {
    const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
    page.on('pageerror', (e) => console.log('page error:', e.message));
    await page.addInitScript(PROBE);
    await page.goto(`http://127.0.0.1:${srv.address().port}/dev/ocean-pack.html?renderer=gpu&gpusea=1&gpuground=1&gpufx=1&looprule=d3d&outpack=${mode}${opt('--q', '')}`);
    await page.waitForFunction(() => window.oceanPackReady, null, { timeout: 600000 });
    const renderer = await page.evaluate(() => { try { const g = document.createElement('canvas').getContext('webgl2'); const e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER); } catch { return '?'; } });
    console.log(`outpack=${mode}  ${renderer}`);
    for (const name of ONLY) {
      await page.evaluate((n) => window.oceanPack.look(n), name); // (warm: its programs built, its first draws made)
      const t = await page.evaluate(([n, R]) => { const P = window.__packCost; P.calls = []; P.queries = []; P.on = true; try { return window.oceanPack.lookTime(n, { reps: R }); } finally { P.on = false; } }, [name, REPS]);
      await page.waitForTimeout(300);
      const gpu = await page.evaluate(() => {
        const P = window.__packCost, out = [];
        if (P.q) { try { const { gl, ext } = P.queries[0] || {}; if (gl) gl.endQuery(ext.TIME_ELAPSED_EXT); } catch { /* none open */ } P.q = null; }
        for (const { gl, ext, q } of P.queries) {
          if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) || gl.getParameter(ext.GPU_DISJOINT_EXT)) continue;
          out.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
          gl.deleteQuery(q);
        }
        return out.slice(2); // (the warm-up frames' left out, as lookTime's)
      });
      const calls = await page.evaluate(() => window.__packCost.calls);
      const frames = REPS + 2, by = new Map();
      for (const c of calls) { const k = `${c.what} @ ${c.at}`; const e = by.get(k) || { n: 0, ms: 0 }; e.n++; e.ms += c.ms; by.set(k, e); }
      const top = [...by].sort((a, b) => b[1].ms - a[1].ms).slice(0, 8).map(([k, e]) => `${(e.n / frames).toFixed(1)}/frame ${(e.ms / frames).toFixed(3)} ms  ${k}`);
      const row = { mode, name, wall: { ms: t.ms, p90: t.p90, worst: t.worst, over16: t.over16 }, gpu: stat(gpu), blocking: { perFrame: +(calls.length / frames).toFixed(1), msPerFrame: +(calls.reduce((s, c) => s + c.ms, 0) / frames).toFixed(3) }, readbacks: t.readbacks };
      rows.push(row);
      console.log(`  ${name.padEnd(11)} wall ${JSON.stringify(row.wall)} gpu ${JSON.stringify(row.gpu)} blocking ${JSON.stringify(row.blocking)} readbacks ${t.readbacks}`);
      for (const l of top) console.log(`      ${l}`);
    }
    await page.close();
  }
  if (MODES.length === 2) {
    console.log('\nD3D PACK COST (packed minus unpacked, median ms): view  wall  gpu  blocking calls/frame');
    for (const name of ONLY) {
      const [a, b] = MODES.map((m) => rows.find((r) => r.mode === m && r.name === name));
      if (!a || !b) continue;
      const d = (x, y) => (x == null || y == null ? 'n/a' : (x - y).toFixed(2));
      console.log(`  ${name.padEnd(11)} ${d(a.wall.ms, b.wall.ms).padStart(7)} ${d(a.gpu && a.gpu.ms, b.gpu && b.gpu.ms).padStart(7)} ${d(a.blocking.perFrame, b.blocking.perFrame).padStart(7)}`);
    }
  }
} finally {
  await browser.close();
  srv.close();
}
