// What a gas giant's air costs the card, view by view: dev/giant-shots.html run in Chromium at render scale 1 (320 x 180, the target picture), the air's parts timed on their own:
//   march  the rays' steps (gpu-air-draw.js march: one draw a step layer over the grid of rays)
//   over   the pass that lays the air over the frame by its depth
//   setup  the processor's side (haze.js prepare: the tables, the slow settings on their grid, the eye's place)
// march and over are each bracketed by the card's own timer (EXT_disjoint_timer_query_webgl2, where the browser has it: a real card; read frames later, never waited on) and by a wall
// clock round a one-pixel read of the tool's own (SwiftShader has no timer; the wait is the measuring's, never the game's: the frame's own syncs and readbacks are printed as the game
// counts them). Plus the whole frame's time. Pictures are saved 1x.
//
//   node tools/giant-air-cost.mjs                              the default views (approach, upper air, low over the clouds) of Mavis 1102 and the generated giant
//   node tools/giant-air-cost.mjs mavis:inside gen:tops25       the views named (any part of the name)
//   --base DIR   another tree (e.g. `git worktree add /tmp/before bed159ed`) in a second page of the same browser, the two taken turn about each view, so what else runs on the machine
//                weighs on both alike; this tree's picture is compared to the base's (mean and worst change in levels of 255, share of pixels over 8 levels)
//   --ab 'X|Y'   two sets of the march's defines (comma-separated; empty is the game's: gpu-air-glsl.js marchFs) taken turn about in this tree, pictures compared the same way
//   --diff DIR   compare each picture to DIR's of the same name   --out DIR (default: a folder under the system's temp)   --reps 5 (frames timed, the median kept)
//   --post '{...}' settings over the shot's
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
const VALUED = ['--out', '--reps', '--diff', '--post', '--ab', '--base'];
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const outDir = path.resolve(opt('--out', path.join(os.tmpdir(), `giant-air-cost-${process.pid}`))), reps = +opt('--reps', 5), diffDir = opt('--diff', null), post = JSON.parse(opt('--post', '{}'));
const abArg = opt('--ab', null), baseDir = opt('--base', null);
const want = args.filter((a, i) => !a.startsWith('--') && !VALUED.includes(args[i - 1]));
export const DEFAULT_VIEWS = ['mavis:alt600', 'mavis:alt250', 'mavis:storm200', 'mavis:alt80', 'mavis:tops25', 'mavis:inside', 'mavis:speed', 'mavis:gap', 'mavis:dusk', 'gen:alt250', 'gen:tops25', 'gen:inside'];

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css' };
async function serve(root) {
  root = path.resolve(root);
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(root, u === '/' ? 'index.html' : u);
    if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(buf);
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  return srv;
}
const servers = [];
const chromium = await loadChromium(), real = realGpu(args);
const browser = await chromium.launch(launchOptions(real));
const errors = [];
let failed = false;
const med = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const f1 = (x) => (x == null ? '   -  ' : x.toFixed(2).padStart(6));

/** A page of the shots from a tree, its air's parts wrapped for timing. Returns { p, timer }. */
async function openPage(ctx, root) {
  const srv = await serve(root);
  servers.push(srv);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/dev/giant-shots.html?gpu=1`);
  await p.waitForFunction(() => window.giantShotsReady, null, { timeout: 240000 });
  const timer = await p.evaluate(async () => {
    const { GpuAir } = await import('/src/flight/gpu-air-draw.js');
    const { GraphicsRenderer } = await import('/src/flight/render-post.js');
    const { GiantAir } = await import('/src/flight/haze.js');
    const T = (window.airCost = { pending: [], frames: null, cur: null });
    // (a frame a row: the shot's renders, each starting one)
    const render = GraphicsRenderer.prototype.render;
    GraphicsRenderer.prototype.render = function (...a) { if (T.frames) { T.cur = {}; T.frames.push(T.cur); } return render.apply(this, a); };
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
      (window.__swReadbackQuiet || ((f) => f()))(() => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)); // (the tool's own wait: left out of the frame's readbacks, src/render/gpu/readback-watch.js)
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
    const prep = GiantAir.prototype.prepare;
    GiantAir.prototype.prepare = function (...a) { const t0 = performance.now(), r = prep.apply(this, a); if (T.cur) T.cur.setup = (T.cur.setup || 0) + performance.now() - t0; return r; };
    T.poll = () => {
      T.pending = T.pending.filter((e) => {
        const { gl, q } = e;
        if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) return true;
        if (e.row) e.row[`${e.name}Gpu`] = (e.row[`${e.name}Gpu`] || 0) + gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
        gl.deleteQuery(q);
        return false;
      });
    };
    const c = document.createElement('canvas').getContext('webgl2');
    return !!(c && c.getExtension('EXT_disjoint_timer_query_webgl2'));
  });
  return { p, timer };
}

try {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 600 } });
  const here = await openPage(ctx, ROOT), base = baseDir ? await openPage(ctx, baseDir) : null;
  // the variants: this tree alone; the base tree then this one (--base); or two sets of the march's defines in this tree (--ab)
  const variants = base ? [{ label: 'base', page: base, defs: post.airDefs || '' }, { label: 'this', page: here, defs: post.airDefs || '' }]
    : abArg != null ? abArg.split('|').map((d) => ({ label: d || 'game', page: here, defs: d }))
      : [{ label: '', page: here, defs: post.airDefs || '' }];
  variants.forEach((v, k) => { v.k = k; });
  const runOne = (n, v, warm, nreps) => v.page.p.evaluate(async ([n, warm, nreps, post]) => {
    const T = window.airCost, frames = (T.frames = []);
    const res = await window.giantShots.shot(n, { warm, reps: nreps, post });
    T.frames = null; T.cur = null;
    for (let k = 0; k < 30 && T.pending.length; k++) { T.poll(); await new Promise((ok) => setTimeout(ok, 20)); }
    return { ...res, rows: frames.slice(warm) };
  }, [n, warm, nreps, { ...post, airDefs: v.defs }]);
  const cmp = (a, b) => {
    let s = 0, worst = 0, over8 = 0;
    for (let k = 0; k < a.data.length; k += 4) {
      const d = Math.max(Math.abs(a.data[k] - b.data[k]), Math.abs(a.data[k + 1] - b.data[k + 1]), Math.abs(a.data[k + 2] - b.data[k + 2]));
      s += d; worst = Math.max(worst, d); if (d > 8) over8++;
    }
    const px = a.data.length / 4;
    return `mean ${(s / px).toFixed(2)} worst ${worst} over8 ${(100 * over8 / px).toFixed(2)}%`;
  };
  const names = await here.p.evaluate(() => window.giantShots.SHOTS);
  const list = want.length ? names.filter((n) => want.some((w) => n.includes(w))) : DEFAULT_VIEWS.filter((n) => names.includes(n));
  fs.mkdirSync(outDir, { recursive: true });
  console.log(`view                  frame   march  (card)   over  (card)  setup  rays     ${variants.length > 1 ? `picture against ${variants[0].label}'s` : `diff vs ${diffDir || '-'}`}`);
  const sums = variants.map(() => ({ march: 0, over: 0, frame: 0, n: 0 }));
  for (const n of list) {
    const got = variants.map(() => ({ rows: [], ms: [] }));
    let fail = null;
    if (variants.length === 1) {
      const r = await runOne(n, variants[0], 2, reps);
      if (r.error) fail = r.error; else Object.assign(got[0], { rows: r.rows, ms: [r.ms], last: r });
    } else {
      // (turn about, a frame of warming each time: the variant's own program and the view settle before its frame is timed)
      for (let i = 0; i < reps && !fail; i++) for (const v of variants) {
        const r = await runOne(n, v, 1, 1);
        if (r.error) { fail = r.error; break; }
        got[v.k].rows.push(...r.rows); got[v.k].ms.push(r.ms); got[v.k].last = r;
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
      const ms = med(g.ms), m = med(g.rows.map((x) => x.march)), mg = med(g.rows.map((x) => x.marchGpu)), o = med(g.rows.map((x) => x.over)), og = med(g.rows.map((x) => x.overGpu)), cpu = med(g.rows.map((x) => x.setup));
      const S = sums[k];
      S.march += mg ?? m ?? 0; S.over += og ?? o ?? 0; S.frame += ms; S.n++;
      const name = variants.length > 1 ? `${n} ${v.label}` : n;
      console.log(`${name.padEnd(20)} ${f1(ms)} ${f1(m)} ${f1(mg)} ${f1(o)} ${f1(og)} ${f1(cpu)}  ${r.air ? `${r.air.nbx}x${r.air.nby}` : '-'.padEnd(6)}  ${diff}  syncs [${(r.syncs || []).join(', ')}] readbacks ${r.readbacks}`);
    });
  }
  const timer = variants.every((v) => v.page.timer);
  variants.forEach((v, k) => {
    const S = sums[k];
    if (S.n) console.log(`${v.label ? `${v.label}: ` : ''}mean over ${S.n} views: frame ${(S.frame / S.n).toFixed(2)} ms, march ${(S.march / S.n).toFixed(2)} ms, over ${(S.over / S.n).toFixed(2)} ms (${timer ? 'the card\'s timer' : 'wall clock round a wait'})`);
  });
  console.log(`pictures in ${outDir}`);
  console.log(real ? 'real card' : 'SwiftShader (not a card: times are not the game\'s)');
} finally {
  await browser.close();
  for (const s of servers) s.close();
}
if (errors.length) console.log(`page errors:\n${[...new Set(errors)].slice(0, 20).join('\n')}`);
process.exit(failed ? 1 : 0);
