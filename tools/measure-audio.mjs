// Measures every music track: renders it through an OfflineAudioContext in Chromium (Playwright, already installed:
// nothing is installed here) with the page's timers on a virtual clock, so the scores' schedulers run exactly as
// they do live, then analyzes the PCM in node (tools/loudness.mjs).
//
//   node tools/measure-audio.mjs [--mode raw|final] [--ids a,b] [--seconds 90] [--out file.json] [--calibrate]
//
//   raw      the score straight to the output, no levels, no bass reinforcement, no limiter: what the code makes
//   final    through the levels (src/audio/levels.js) as the audio test page and the game play it
//   --calibrate  (final) after measuring, rewrites each gain in the TRACKS table of src/audio/levels.js by the
//            error against the target, then run again until "within" says it is done
// The results go to data/audio-levels-measured.json (merged by mode), and a table is printed.
import http from 'node:http';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createRequire } from 'node:module';
import { analyze } from './loudness.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const mode = opt('mode', 'raw'), only = opt('ids', null), explicitSecs = opt('seconds', null) !== null, secs = Number(opt('seconds', 90)), calibrate = !!opt('calibrate', false);
const outFile = opt('out', path.join(root, 'data/audio-levels-measured.json'));

const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.html': 'text/html' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/__blank.html') { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>measure</title>'); return; }
  const f = path.join(root, u);
  if (!f.startsWith(root) || !existsSync(f)) { res.statusCode = 404; res.end('nope'); return; }
  res.setHeader('content-type', MIME[path.extname(f)] || 'application/octet-stream'); res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const errors = [];
const WORKERS = Number(opt('workers', 3));
const pages = [];
for (let i = 0; i < WORKERS; i++) {
  const pg = await browser.newPage();
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  pages.push(pg);
}

// virtual timers and a seeded Math.random, before anything is imported
const initScript = () => {
  const vt = { now: 0, id: 1, list: new Map() };
  window.__vt = vt;
  window.setInterval = (fn, ms = 0, ...a) => { const id = vt.id++; vt.list.set(id, { fn: () => fn(...a), ms: Math.max(1, ms), next: vt.now + Math.max(1, ms), repeat: true }); return id; };
  window.setTimeout = (fn, ms = 0, ...a) => { const id = vt.id++; vt.list.set(id, { fn: () => fn(...a), ms, next: vt.now + ms, repeat: false }); return id; };
  window.clearInterval = window.clearTimeout = (id) => { vt.list.delete(id); };
  vt.advance = (to) => {
    for (;;) {
      let best = null, bid = 0;
      for (const [id, t] of vt.list) if (t.next <= to && (!best || t.next < best.next)) { best = t; bid = id; }
      if (!best) break;
      vt.now = best.next;
      if (best.repeat) best.next += best.ms; else vt.list.delete(bid);
      best.fn();
    }
    vt.now = to;
  };
  performance.now = () => vt.now + 1000;
  window.__seed = (s) => { let a = s >>> 0; Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
};
for (const pg of pages) { await pg.addInitScript(initScript); await pg.goto(`${base}/__blank.html`); }

// what each track is: how the page builds it (ids are the audio test page's entry ids)
const scores = JSON.parse(readFileSync(path.join(root, 'dev/scores.json'), 'utf8'));
const TRACKS = [
  ...['explore', 'combat', 'station'].map((m) => ({ id: `mood-${m}`, kind: 'mood', mood: m })),
  ...[['cosmic', 'cosmic-score', 'CosmicScore'], ['planet', 'planet-score', 'PlanetScore'], ['horizon', 'horizon-score', 'HorizonScore'], ['mining', 'mining-score', 'MiningScore'],
    ['mining-heavy', 'mining-score-heavy', 'MiningScoreHeavy'], ['mining-rings', 'mining-rings-score', 'MiningRingsScore'], ['giant', 'giant-score', 'GiantScore'],
    ['combat', 'combat-score', 'CombatScore'], ['last-stand', 'last-stand-score', 'LastStandScore'], ['far-shore', 'far-shore-score', 'FarShoreScore']]
    .map(([key, file, cls]) => ({ id: `score-${key}`, kind: 'score', module: `src/audio/${file}.js`, cls, ramp: key === 'giant' })),
  { id: 'sirens', kind: 'sirens', seconds: 195 },
  ...scores.map((s) => ({ id: `delivered-${s.id}`, kind: 'delivered', module: s.module })),
];
// the improved versions (src/audio/improved/index.js lists them)
if (existsSync(path.join(root, 'src/audio/improved/index.js'))) {
  const { IMPROVED } = await import(path.join(root, 'src/audio/improved/index.js'));
  for (const t of IMPROVED) TRACKS.push({ id: t.id, kind: 'improved', module: `src/audio/improved/${t.module}`, cls: t.cls });
}

const todo = TRACKS.filter((t) => !only || only.split(',').includes(t.id));

async function render(t, page) {
  const seconds = explicitSecs ? secs : (t.seconds || secs);
  const pcm = await page.evaluate(async ({ t, seconds, mode, base }) => {
    const FS = 48000, vt = window.__vt;
    vt.list.clear(); vt.now = 0;
    window.__seed(12345);
    const ctx = new OfflineAudioContext(2, FS * seconds, FS);
    const imp = (p) => import(`${base}/${p}`);
    const levels = await imp('src/audio/levels.js');
    const RAW = { table: Object.fromEntries(Object.keys(levels.TRACKS).map((k) => [k, { gain: 1, bass: 0 }])), limiter: false };
    const dest = ctx.destination;
    let start, depthAt = null;
    const bus = (id) => mode === 'raw' ? levels.createMusicBus(ctx, dest, id, RAW) : levels.createMusicBus(ctx, dest, id);
    if (t.kind === 'mood') {
      const { FlightAudio } = await imp('src/audio/flightsound.js');
      const fa = new FlightAudio(mode === 'raw' ? { musicTable: RAW.table, musicLimiter: false } : {});
      fa.attach(ctx, dest);
      const tick = () => fa.update({ active: true, mood: t.mood, mode: 'normal' }, 0.05);
      start = () => { tick(); vt.list.set(-1, { fn: tick, ms: 100, next: 100, repeat: true }); };
    } else if (t.kind === 'sirens') {
      const m = await imp('src/audio/sirens-score.js');
      const b = bus(t.id); const s = new m.SirensScore(ctx, b.input, m.defaultArrangement());
      start = () => s.setActive(true);
    } else {
      let Cls;
      if (t.kind === 'score') Cls = (await imp(t.module))[t.cls];
      else { const mod = await imp(t.module); Cls = t.cls ? mod[t.cls] : Object.values(mod).find((v) => typeof v === 'function' && v.prototype && typeof v.prototype.setActive === 'function'); }
      const b = bus(t.id); const s = new Cls(ctx, b.input);
      if (t.ramp) depthAt = (sec) => s.setDepth(Math.min(1, sec / seconds));
      start = () => { if (depthAt) depthAt(0); s.setActive(true); };
    }
    start();
    const step = 0.03;
    for (let sec = step; sec < seconds - 0.1; sec += step) {
      ctx.suspend(sec).then(() => { vt.advance(ctx.currentTime * 1000); if (depthAt) depthAt(ctx.currentTime); ctx.resume(); });
    }
    const buf = await ctx.startRendering();
    const enc = (a) => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
    return [enc(buf.getChannelData(0)), enc(buf.getChannelData(1))];
  }, { t, seconds, mode, base });
  return pcm.map((b64) => { const b = Buffer.from(b64, 'base64'); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); });
}

const results = existsSync(outFile) ? JSON.parse(readFileSync(outFile, 'utf8')) : {};
results[mode] ||= {};
const fmt = (v, n = 1) => (Number.isFinite(v) ? v.toFixed(n) : '-inf').padStart(7);
console.log(`mode ${mode}, ${secs} s (first 4 s skipped)`);
console.log('track'.padEnd(26), '   LUFS  HP60 HP150   peak  <100Hz 100-300  swing');
const queue = [...todo], rows = new Map();
const keep = opt('keep', null);
await Promise.all(pages.map(async (page) => {
  for (let t; (t = queue.shift());) {
    const t0 = Date.now();
    const ch = await render(t, page);
    if (keep) writeFileSync(path.join(keep, `${mode}-${t.id}.f32`), Buffer.concat(ch.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength))));
    const a = analyze(ch);
    results[mode][t.id] = Object.fromEntries(Object.entries(a).map(([k, v]) => [k, Math.round(v * 1000) / 1000]));
    rows.set(t.id, `${t.id.padEnd(26)} ${fmt(a.lufs)} ${fmt(a.lufs60)} ${fmt(a.lufs150)} ${fmt(a.peakDb)} ${fmt(a.below100 * 100, 0)}% ${fmt(a.mid100_300 * 100, 0)}% ${fmt(a.swing)}  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
}));
for (const t of todo) console.log(rows.get(t.id));
await browser.close(); server.close();
if (errors.length) console.log('page errors:', [...new Set(errors)].slice(0, 5));
writeFileSync(outFile, JSON.stringify(results, null, 1) + '\n');

if (calibrate) {
  const lv = path.join(root, 'src/audio/levels.js');
  const mod = await import(`${path.join(root, 'src/audio/levels.js')}?${Date.now()}`);
  let src = readFileSync(lv, 'utf8');
  for (const t of todo) {
    const m = results.final[t.id]; if (!m) continue;
    const cur = mod.TRACKS[t.id].gain, next = cur * 10 ** (1.5 * (mod.TARGET_LUFS - m.lufs) / 20);
    const gap150 = m.lufs - m.lufs150, cb = mod.TRACKS[t.id].bass;
    const nb = gap150 > 8 ? Math.min(1.5, cb * 1.4 + 0.05) : gap150 < 5.5 ? cb * 0.8 : cb; // the small-speaker rule: HP150 within 8 LU
    src = src.replace(new RegExp(`(\\n  '${t.id}': \\{ gain: )[\\d.]+(, bass: )[\\d.]+`), `$1${next.toFixed(3)}$2${nb.toFixed(2)}`);
    console.log(`${t.id}: ${m.lufs.toFixed(2)} -> gain ${cur} -> ${next.toFixed(3)}`);
  }
  writeFileSync(lv, src);
}
