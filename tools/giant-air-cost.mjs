// What a gas giant's air costs the card, view by view: dev/giant-shots.html run in Chromium at render scale 1 (320 x 180, the target picture), the air's two parts timed on their own:
//   march  the rays' steps (gpu-air-draw.js march: one draw a step layer over the grid of rays)
//   over   the pass that lays the air over the frame by its depth
//   setup  the processor's side (haze.js prepare: the tables, the slow settings on their grid, the eye's place)
// each bracketed by the card's own timer (EXT_disjoint_timer_query_webgl2, where the browser has it: a real card) and by a wall clock round a one-pixel read of the tool's own (SwiftShader, which has no
// timer; the wait is the measuring's, never the game's: the game's frame reads nothing back, and the frame's syncs and readbacks are its own count), plus the whole frame's time. Pictures are saved 1x, and with --diff DIR each is compared to DIR's
// picture of the same name (mean and worst change in levels of 255, share of pixels over 8 levels).
//
//   node tools/giant-air-cost.mjs                              the default views (approach, upper air, low over the clouds) of Mavis 1102 and the generated giant
//   node tools/giant-air-cost.mjs mavis:inside gen:tops25       the views named (any part of the name)
//   --out DIR (default: a folder under the system's temp)  --reps 5 (frames timed, the median kept)  --diff DIR (compare the pictures)  --post '{"airHalf":false}' (settings over the shot's)
//   --ref  the stage 5 march (the march's AIR_REF define) and the game's taken turn about, each view: times side by side, and the game's picture against the stage 5 one
//   --ab 'X|Y'  the same for two sets of the march's defines (comma-separated; empty is the game's)
//   --realgpu (or SW_REAL_GPU=1): the machine's own card (tools/browser-launch.mjs); else SwiftShader, whose times say only how the work is spread.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, decodePng } from './png.mjs';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const VALUED = ['--out', '--reps', '--diff', '--post', '--ab'];
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const outDir = path.resolve(opt('--out', path.join(os.tmpdir(), `giant-air-cost-${process.pid}`))), reps = +opt('--reps', 5), diffDir = opt('--diff', null), post = JSON.parse(opt('--post', '{}'));
const abArg = args.includes('--ref') ? 'AIR_REF|' : opt('--ab', null);
const want = args.filter((a, i) => !a.startsWith('--') && !VALUED.includes(args[i - 1]));
export const DEFAULT_VIEWS = ['mavis:alt600', 'mavis:alt250', 'mavis:alt80', 'mavis:tops25', 'mavis:inside', 'mavis:speed', 'mavis:gap', 'mavis:dusk', 'gen:alt250', 'gen:tops25', 'gen:inside'];

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(buf);
  });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const chromium = await loadChromium(), real = realGpu(args);
const browser = await chromium.launch(launchOptions(real));
const errors = [];
let failed = false;
const med = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const f1 = (x) => (x == null ? '   -  ' : x.toFixed(2).padStart(6));
try {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 600 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/dev/giant-shots.html?gpu=1`);
  await p.waitForFunction(() => window.giantShotsReady, null, { timeout: 240000 });
  // the air's drawer wrapped: each part timed on the card (a timer query, read back frames later, never waited on in the frame) and by a wall clock round a wait
  const timer = await p.evaluate(async () => {
    const { GpuAir } = await import('/src/flight/gpu-air-draw.js');
    const T = (window.airCost = { rows: [], pending: [] });
    // (the wait: one pixel read from a 1 x 1 target of the tool's own, which waits for everything sent before it; gl.finish() alone does not wait in every browser)
    const px = new Uint8Array(4);
    const wait = (gl) => {
      if (!T.fb || T.gl !== gl) {
        T.gl = gl; T.fb = gl.createFramebuffer();
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
        gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      }
      const was = gl.getParameter(gl.FRAMEBUFFER_BINDING), rb = gl.getParameter(gl.READ_BUFFER);
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb); gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, was);
      if (was) gl.readBuffer(rb);
    };
    const wrap = (name) => {
      const f = GpuAir.prototype[name];
      GpuAir.prototype[name] = function (...a) {
        const gl = this.gl, X = this.timerExt === undefined ? (this.timerExt = gl.getExtension('EXT_disjoint_timer_query_webgl2')) : this.timerExt;
        wait(gl);
        const t0 = performance.now(), q = X ? gl.createQuery() : null;
        if (q) gl.beginQuery(X.TIME_ELAPSED_EXT, q);
        const r = f.apply(this, a);
        if (q) { gl.endQuery(X.TIME_ELAPSED_EXT); T.pending.push({ gl, q, name, row: T.cur }); }
        wait(gl);
        if (T.cur) T.cur[name] = (T.cur[name] || 0) + performance.now() - t0;
        return r;
      };
    };
    wrap('march'); wrap('over');
    // (and the processor's side: the frame's tables and slow settings, haze.js prepare)
    const { GiantAir } = await import('/src/flight/haze.js'), prep = GiantAir.prototype.prepare;
    GiantAir.prototype.prepare = function (...a) { const t0 = performance.now(), r = prep.apply(this, a); if (T.cur) T.cur.setup = (T.cur.setup || 0) + performance.now() - t0; return r; };
    T.poll = () => {
      T.pending = T.pending.filter((e) => {
        const { gl, q } = e;
        if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) return true;
        e.row[`${e.name}Gpu`] = (e.row[`${e.name}Gpu`] || 0) + gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
        gl.deleteQuery(q);
        return false;
      });
    };
    const c = document.createElement('canvas').getContext('webgl2');
    return !!(c && c.getExtension('EXT_disjoint_timer_query_webgl2'));
  });
  const names = await p.evaluate(() => window.giantShots.SHOTS);
  const list = want.length ? names.filter((n) => want.some((w) => n.includes(w))) : DEFAULT_VIEWS.filter((n) => names.includes(n));
  fs.mkdirSync(outDir, { recursive: true });
  // the variants: the game's alone, or two taken turn about (--ref: the stage 5 march, then the game's; --ab 'X|Y': two sets of the march's defines), so what else runs on the machine weighs on both alike
  const variants = abArg != null ? abArg.split('|').map((d, k) => ({ label: d || 'game', defs: d, k })) : [{ label: '', defs: post.airDefs || '', k: 0 }];
  const runOne = (n, v, warm, reps) => p.evaluate(async ([n, warm, reps, post]) => {
    const T = window.airCost, S = window.giantShots, frames = [];
    // (the shot's own frames, each a row: the wrapped parts write into T.cur)
    S.onFrame = (i) => { T.cur = { i }; frames.push(T.cur); };
    const res = await S.shot(n, { warm, reps, post });
    S.onFrame = null;
    for (let k = 0; k < 30 && T.pending.length; k++) { T.poll(); await new Promise((ok) => setTimeout(ok, 20)); }
    T.cur = null;
    return { ...res, rows: frames.slice(warm) };
  }, [n, warm, reps, { ...post, airDefs: v.defs }]);
  const cmp = (a, b) => {
    let s = 0, worst = 0, over8 = 0;
    for (let k = 0; k < a.data.length; k += 4) {
      const d = Math.max(Math.abs(a.data[k] - b.data[k]), Math.abs(a.data[k + 1] - b.data[k + 1]), Math.abs(a.data[k + 2] - b.data[k + 2]));
      s += d; worst = Math.max(worst, d); if (d > 8) over8++;
    }
    const px = a.data.length / 4;
    return `mean ${(s / px).toFixed(2)} worst ${worst} over8 ${(100 * over8 / px).toFixed(2)}%`;
  };
  console.log(`view            frame   march  (card)   over  (card)  setup   rays     ${variants.length > 1 ? 'picture against the first variant\'s' : `diff vs ${diffDir || '-'}`}`);
  const sums = variants.map(() => ({ march: 0, over: 0, frame: 0, n: 0 }));
  for (const n of list) {
    const got = variants.map(() => ({ rows: [], ms: [], cpu: [] }));
    let fail = null;
    if (variants.length === 1) {
      const r = await runOne(n, variants[0], 2, reps);
      if (r.error) fail = r.error; else Object.assign(got[0], { rows: r.rows, ms: [r.ms], cpu: r.rows.map((x) => x.setup), last: r });
    } else {
      // (turn about, a frame of warming each time: the variant's own program and the view settle before its frame is timed)
      for (let i = 0; i < reps && !fail; i++) for (const v of variants) {
        const r = await runOne(n, v, 1, 1);
        if (r.error) { fail = r.error; break; }
        got[v.k].rows.push(...r.rows); got[v.k].ms.push(r.ms); got[v.k].cpu.push(...r.rows.map((x) => x.setup)); got[v.k].last = r;
      }
    }
    if (fail) { console.log(`no card: ${fail}`); failed = true; break; }
    const imgs = got.map((g) => decodePng(Buffer.from(g.last.url.split(',')[1], 'base64')));
    variants.forEach((v, k) => {
      const g = got[k], r = g.last, img = imgs[k];
      fs.writeFileSync(path.join(outDir, `${n.replace(':', '-')}${v.label ? `-${v.label.replace(/[^A-Za-z0-9_]+/g, '_')}` : ''}.png`), encodePng(img));
      let diff = '';
      if (k > 0) diff = cmp(img, imgs[0]);
      else if (diffDir && variants.length === 1) {
        const other = path.join(diffDir, `${n.replace(':', '-')}.png`);
        diff = fs.existsSync(other) ? cmp(img, decodePng(fs.readFileSync(other))) : 'no picture to compare';
      }
      const ms = med(g.ms), m = med(g.rows.map((x) => x.march)), mg = med(g.rows.map((x) => x.marchGpu)), o = med(g.rows.map((x) => x.over)), og = med(g.rows.map((x) => x.overGpu));
      const S = sums[k];
      S.march += mg ?? m ?? 0; S.over += og ?? o ?? 0; S.frame += ms; S.n++;
      const name = variants.length > 1 ? `${n} ${v.label}` : n;
      const cpu = med(g.cpu);
      console.log(`${name.padEnd(14)} ${f1(ms)} ${f1(m)} ${f1(mg)} ${f1(o)} ${f1(og)} ${f1(cpu)}   ${r.air ? `${r.air.nbx}x${r.air.nby}` : '-'.padEnd(7)}  ${diff}  syncs [${(r.syncs || []).join(', ')}] readbacks ${r.readbacks}`);
    });
  }
  variants.forEach((v, k) => {
    const S = sums[k];
    if (S.n) console.log(`${v.label ? `${v.label}: ` : ''}mean over ${S.n} views: frame ${(S.frame / S.n).toFixed(2)} ms, march ${(S.march / S.n).toFixed(2)} ms, over ${(S.over / S.n).toFixed(2)} ms (${timer ? 'the card\'s timer' : 'wall clock round a wait'})`);
  });
  console.log(`pictures in ${outDir}`);
  console.log(real ? 'real card' : 'SwiftShader (not a card: times are not the game\'s)');
} finally {
  await browser.close();
  srv.close();
}
if (errors.length) console.log(`page errors:\n${[...new Set(errors)].slice(0, 20).join('\n')}`);
process.exit(failed ? 1 : 0);
