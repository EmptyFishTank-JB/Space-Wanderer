// The job workers in a real browser (src/jobs/pool.js, docs/engine/workers.md): whether the page is cross-origin isolated (SharedArrayBuffer for the cancel
// flags), how big the pool is, that a running job cancels, and for each world job kind (src/jobs/world-jobs.js) that the worker's result is the same bytes as
// the main thread's own build (SHA-256 of every buffer), with the worker's time, the main thread's time for the same build, and the main thread's time to take
// the result in (the message's reading and the adopt: what the workers leave on the main thread).
//
//   node tools/jobs-check.mjs [--realgpu] [--coi | --no-coi] [--root <checkout>] [--json out.json]
//     --coi      serve the page with COOP/COEP (as electron/main.js and sw.js serve the game's page; the default), --no-coi without (transfers only, no shared flags)
//     --realgpu  the machine's own Chrome (tools/browser-launch.mjs); the card isn't used here, only its processor and V8
// About 1 to 2 minutes here (SwiftShader isn't involved: no drawing). Exit 1 if any result differs.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const ROOT = path.resolve(opt('--root', path.join(path.dirname(fileURLToPath(import.meta.url)), '..')));
const COI = !args.includes('--no-coi'), JSON_OUT = opt('--json', null);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };

const PAGE = `<!doctype html><meta charset="utf-8"><title>jobs-check</title><script type="module">
import * as pool from '/src/jobs/pool.js';
import { terrainFor, facesGen, settleRivers } from '/src/flight/terrain.js';
import { bodyTexture, hiTextureJob, plainTextureJob, forgetTexture } from '/src/render/celestial.js';
import { defaultVersion } from '/src/flight/terrain-version.js';
const sha = async (a) => { if (!a) return 'null'; const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(a.buffer, a.byteOffset, a.byteLength))); return [...d.slice(0, 8)].map((x) => x.toString(16).padStart(2, '0')).join(''); };
const now = () => performance.now();
window.__jobs = async () => {
  const out = { isolated: !!self.crossOriginIsolated, shared: pool.sharedOk(), size: pool.poolSize(), cores: navigator.hardwareConcurrency, cases: [] };
  // a running job cancelled: its promise rejects at once; with shared flags the worker stops at its next step (the next job starts soon after)
  { const h = pool.submit('spin', { n: 3e8 }); await new Promise((r) => setTimeout(r, 100)); const t0 = now(); h.cancel(); let c = false; try { await h.promise; } catch (e) { c = !!(e && e.cancelled); }
    const t1 = now(), h2 = pool.submit('spin', { n: 10 }, { affinity: 'x' }); await h2.promise; out.cancel = { rejected: c, rejectMs: t1 - t0, nextJobMs: now() - t1 }; }
  const tv = defaultVersion();
  const bodies = [{ id: 'g1', type: 'earth_like', kind: 'planet', radiusKm: 6371, atmosphere: 'thick', tempK: 288 }, { id: 'r1', type: 'rocky', kind: 'planet', radiusKm: 3400, atmosphere: 'thin', tempK: 210 }, { id: 'm1', type: 'rocky', kind: 'moon', radiusKm: 900 }];
  for (const b of bodies) {
    const sysSeed = 'jobsCheck', a = { b, sysSeed, tv }, rec = { id: b.id, type: b.type };
    pool.resetJobStats();
    const t0 = now();
    if (b.radiusKm >= 1500) {
      const [wb, wh] = await Promise.all([pool.submit('world-base', a, { affinity: b.id }).promise, pool.submit('world-hi', a, { affinity: b.id }).promise]);
      rec.workerWallMs = now() - t0; rec.recvMs = pool.jobStats.recvMs; rec.recvWorst = pool.jobStats.recvWorst;
      const m0 = now(); const P = terrainFor(b, sysSeed); for (const _ of facesGen(P)); settleRivers(P); const t = bodyTexture(b, sysSeed); const g = hiTextureJob(b, sysSeed); if (g) for (const _ of g); rec.mainMs = now() - m0;
      const pairs = { grid: [wb.P.grid, P.grid], river: [wb.P.riv && wb.P.riv.r, P.riv && P.riv.r], valley: [wb.P.riv && wb.P.riv.vl, P.riv && P.riv.vl], map: [wb.t.data, t.data], clouds: [wb.t.clouds, t.clouds], sea: [wb.t.sea, t.sea], fine: [wh && wh.rgba, t.hi && t.hi.rgba] };
      rec.same = {}; for (const [k, [x, y]] of Object.entries(pairs)) rec.same[k] = (await sha(x)) === (await sha(y));
    } else {
      const wt = await pool.submit('plain-tex', a).promise; rec.workerWallMs = now() - t0; rec.recvMs = pool.jobStats.recvMs; rec.recvWorst = pool.jobStats.recvWorst;
      const m0 = now(); const g = plainTextureJob(b, sysSeed); let t = null; if (g) { let r; while (!(r = g.next()).done); t = r.value; } rec.mainMs = now() - m0; forgetTexture(b, sysSeed);
      rec.same = { map: (await sha(wt.data)) === (await sha(t.data)), clouds: (await sha(wt.clouds)) === (await sha(t.clouds)) };
    }
    out.cases.push(rec);
  }
  out.jobStats = JSON.parse(JSON.stringify(pool.jobStats));
  return out;
};
window.__ready = true;
</script>`;

const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const iso = (page) => (COI ? (page ? { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' } : { 'cross-origin-resource-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' }) : {});
  if (u === '/__jobs.html') { res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store', ...iso(true) }); return res.end(PAGE); }
  const file = path.join(ROOT, u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store', ...iso(false) }); res.end(buf);
  });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const chromium = await loadChromium().catch(() => null);
if (!chromium) { console.log('jobs-check: skipped (no Playwright)'); srv.close(); process.exit(0); }
const browser = await chromium.launch(launchOptions(realGpu(args)));
let out;
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.goto(`http://127.0.0.1:${srv.address().port}/__jobs.html`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  out = await page.evaluate(() => window.__jobs());
} finally { await browser.close(); srv.close(); }
const f = (v) => (v == null ? '-' : v.toFixed(1));
console.log(`isolated ${out.isolated} | shared flags ${out.shared} | cores ${out.cores} -> pool ${out.size} | cancel: rejected ${out.cancel.rejected} in ${f(out.cancel.rejectMs)} ms, the worker free again after ${f(out.cancel.nextJobMs)} ms`);
let bad = 0;
for (const c of out.cases) {
  const diff = Object.entries(c.same).filter(([, v]) => !v).map(([k]) => k);
  bad += diff.length;
  console.log(`${c.id} (${c.type}): worker ${f(c.workerWallMs)} ms wall | main-thread build ${f(c.mainMs)} ms | main thread taking it in ${f(c.recvMs)} ms (worst message ${f(c.recvWorst)}) | ${diff.length ? 'DIFFERS: ' + diff.join(', ') : 'same bytes: ' + Object.keys(c.same).join(', ')}`);
}
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 2));
process.exit(bad ? 1 : 0);
