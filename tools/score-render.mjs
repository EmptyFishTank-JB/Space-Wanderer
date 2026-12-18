// Renders a generated score offline, in Chromium (Playwright, as tools/measure-audio.mjs does: the score's own scheduler
// runs on a virtual clock into an OfflineAudioContext, through the same music bus the game plays through), writes a
// WAV, and reports its loudness (tools/loudness.mjs) and whether the loop's seam is clean. The score is Web Audio
// code, so Node alone cannot play it (there is no Web Audio in Node and the repo's stand-ins only record calls).
//
//   node tools/score-render.mjs <preset name | --seed N [--settings '{"tense":0.8}']> out.wav [--laps 2] [--raw]
//   node tools/score-render.mjs --all outdir        every preset in data/score-presets.json, one WAV each, a table
//   node tools/score-render.mjs --measure [--only id]  renders every preset (or one) and writes its measurement into data/score-presets.json
//   node tools/score-render.mjs --fit 12 [--gain 17]  renders 12 seeded random settings (at a fixed gain, in dB) and prints the loudness model's inputs, to refit it
//
// The seam check renders two laps and compares the loop point with the rest: the largest sample-to-sample step within
// 5 ms of the seam against the 99.9th percentile of that step elsewhere (a click shows as a ratio well over 1), and the
// RMS jump between the 250 ms before and after the seam against the typical jump between neighboring windows.
import http from 'node:http';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createRequire } from 'node:module';
import { analyze, dB } from './loudness.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (k) => args.includes(`--${k}`);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const positional = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && !['all', 'measure', 'raw'].includes(args[i - 1].slice(2))));
const presetsFile = path.join(root, 'data/score-presets.json');
const laps = Number(opt('laps', 2)), raw = flag('raw'), forceGain = opt('gain', null) === null ? null : Number(opt('gain'));

const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.html': 'text/html' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/__blank.html') { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>render</title>'); return; }
  const f = path.join(root, u);
  if (!f.startsWith(root) || !existsSync(f)) { res.statusCode = 404; res.end('nope'); return; }
  res.setHeader('content-type', MIME[path.extname(f)] || 'application/octet-stream'); res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.addInitScript(() => { // virtual timers, so the scheduler runs exactly as it does live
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
  // the noise the kit uses (and the room's impulse) draw on Math.random: seed it so a render is repeatable
  let a = 12345;
  Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
});
await page.goto(`${base}/__blank.html`);

/** Renders { seed, settings } for `laps` laps; returns { channels: [Float32Array x2], plan summary, seamAt }. */
async function render(job) {
  const out = await page.evaluate(async ({ job, base, laps, raw, forceGain }) => {
    const FS = 48000, vt = window.__vt;
    vt.list.clear(); vt.now = 0;
    const { generatePlan, GeneratedScore, GENERATED_TABLE, GENERATED_LEVEL_ID } = await import(`${base}/src/audio/generator/index.js`);
    const { createMusicBus } = await import(`${base}/src/audio/levels.js`);
    const plan = generatePlan(job.seed, job.settings);
    const seconds = plan.loopSeconds * laps + 0.4;
    const ctx = new OfflineAudioContext(2, Math.ceil(FS * seconds), FS);
    const bus = createMusicBus(ctx, ctx.destination, GENERATED_LEVEL_ID, { table: GENERATED_TABLE });
    const s = new GeneratedScore(ctx, bus.input, { plan, trimDb: raw ? -plan.level.gainDb : forceGain === null ? 0 : forceGain - plan.level.gainDb });
    s.setActive(true);
    for (let sec = 0.1; sec < seconds - 0.2; sec += 0.1) ctx.suspend(sec).then(() => { vt.advance(ctx.currentTime * 1000); ctx.resume(); });
    const buf = await ctx.startRendering();
    const enc = (a) => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let t = ''; for (let i = 0; i < u.length; i += 0x8000) t += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(t); };
    return { pcm: [enc(buf.getChannelData(0)), enc(buf.getChannelData(1))], seamAt: s.origin + plan.loopSeconds, plan: { loopSeconds: plan.loopSeconds, level: plan.level, bpm: plan.bpm, key: plan.key.name + ' ' + plan.key.mode, stats: plan.stats } };
  }, { job, base, laps, raw, forceGain });
  const channels = out.pcm.map((b64) => { const b = Buffer.from(b64, 'base64'); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); });
  return { channels, seamAt: out.seamAt, plan: out.plan };
}

/** The loop seam: a click ratio and the level jump across it, against the rest of the render. */
export function seamCheck(ch, seamAt, fs = 48000) {
  const mono = ch[0].map((v, i) => (v + ch[1][i]) / 2), at = Math.round(seamAt * fs), w = Math.round(0.005 * fs);
  const step = new Float32Array(mono.length); for (let i = 1; i < mono.length; i++) step[i] = Math.abs(mono[i] - mono[i - 1]);
  const near = Math.max(...step.subarray(at - w, at + w));
  const rest = Array.from(step.subarray(Math.round(4 * fs), at - fs)).sort((a, b) => a - b);
  const p999 = rest[Math.floor(rest.length * 0.999)] || 1e-9;
  const win = Math.round(2 * fs), rms = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += mono[i] * mono[i]; return Math.sqrt(s / (b - a)); };
  const jump = Math.abs(dB(rms(at, at + win)) - dB(rms(at - win, at)));
  const jumps = []; for (let p = Math.round(4 * fs); p + 2 * win < at - fs; p += win / 2) jumps.push(Math.abs(dB(rms(p + win, p + 2 * win)) - dB(rms(p, p + win))));
  jumps.sort((a, b) => a - b);
  return { clickRatio: near / p999, levelJumpDb: jump, typicalJumpDb: jumps[Math.floor(jumps.length * 0.95)] };
}

function writeWav(file, ch, fs = 48000) {
  const n = ch[0].length, buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(fs, 24); buf.writeUInt32LE(fs * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, ch[c][i])) * 32767), 44 + i * 4 + c * 2);
  writeFileSync(file, buf);
}

const presets = existsSync(presetsFile) ? JSON.parse(readFileSync(presetsFile, 'utf8')) : { presets: [] };
const f1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : '-inf');
async function one(job, outFile) {
  const r = await render(job), a = analyze(r.channels), seam = seamCheck(r.channels, r.seamAt);
  if (outFile) writeWav(outFile, r.channels);
  return { ...r, a, seam };
}
const line = (name, r) => `${name.padEnd(22)} ${String(r.plan.bpm).padStart(3)} BPM ${r.plan.key.padEnd(18)} ${f1(r.plan.loopSeconds).padStart(6)} s  ${f1(r.a.lufs).padStart(6)} LUFS  peak ${f1(r.a.peakDb).padStart(5)}  seam click x${r.seam.clickRatio.toFixed(2)}  level jump ${r.seam.levelJumpDb.toFixed(2)} dB (typical ${r.seam.typicalJumpDb.toFixed(2)})`;

try {
  if (flag('fit')) {
    const n = Number(opt('fit', 12)), rnd = (() => { let a = 99; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
    for (let i = 0; i < n; i++) {
      const settings = { tense: rnd(), cold: rnd(), dense: rnd(), bright: rnd(), vast: rnd(), drive: ['drone', 'pulse', 'groove'][Math.floor(rnd() * 3)], sections: 2 + Math.floor(rnd() * 2), barsPerSection: 4 };
      const r = await one({ seed: 1000 + i, settings }, null);
      const { generatePlan } = await import(path.join(root, 'src/audio/generator/plan.js'));
      const p = generatePlan(1000 + i, settings);
      console.log(JSON.stringify({ seed: 1000 + i, feature: p.level.feature, estLufs: p.level.estLufs, gainDb: forceGain ?? p.level.gainDb, lufs: r.a.lufs, peakDb: r.a.peakDb, drive: settings.drive }));
    }
  } else if (flag('all') || flag('measure')) {
    const dir = opt('all', null);
    if (dir && dir !== true) mkdirSync(dir, { recursive: true });
    for (const p of presets.presets.filter((q) => opt('only', null) === null || q.id === opt('only'))) {
      const r = await one({ seed: p.seed, settings: p.settings }, dir && dir !== true ? path.join(dir, `${p.id}.wav`) : null);
      console.log(line(p.id, r));
      if (flag('measure')) p.measured = { lufs: Math.round(r.a.lufs * 100) / 100, peakDb: Math.round(r.a.peakDb * 10) / 10, gainDb: r.plan.level.gainDb, genVersion: (await import(path.join(root, 'src/audio/generator/plan.js'))).GEN_VERSION, seamClickRatio: Math.round(r.seam.clickRatio * 100) / 100, seamLevelJumpDb: Math.round(r.seam.levelJumpDb * 100) / 100 };
    }
    if (flag('measure')) writeFileSync(presetsFile, JSON.stringify(presets, null, 2) + '\n');
  } else {
    const out = positional[1] || positional[0];
    let job;
    if (opt('seed', null) !== null) job = { seed: Number.isNaN(+opt('seed')) ? opt('seed') : +opt('seed'), settings: JSON.parse(opt('settings', '{}')) };
    else { const p = presets.presets.find((x) => x.id === positional[0] || x.name === positional[0]); if (!p) throw new Error(`no preset "${positional[0]}" in data/score-presets.json (and no --seed)`); job = { seed: p.seed, settings: p.settings }; }
    const r = await one(job, out);
    console.log(line(opt('seed', null) !== null ? `seed ${job.seed}` : positional[0], r), `-> ${out}`);
  }
} finally {
  await browser.close(); server.close();
  if (errors.length) console.log('page errors:', [...new Set(errors)].slice(0, 5));
}
