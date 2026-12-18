// Renders the city's sound (src/audio/city-sound.js) as scenes, offline, in headless Chromium (Playwright is installed; nothing is fetched), measures them and writes them as WAV files.
//
//   node tools/city-sound-render.mjs [--scenes descent,market,core,club,yard] [--seconds 20] [--out docs/cities/sound] [--no-wav] [--check]
//
// Each scene is Port Merrow's city plan (the same generator, the same simulation: cars with signals and jams, the buses' timetables, the monorail, the sky lanes, the people) with the ear placed on
// the sim's own places (a market street with an open stall, a core street at a bus stop with a bus due, a club's door, the yard) at an hour of the day; an OfflineAudioContext is stepped at 20 Hz
// (suspend/resume) and CitySound.update is given the frame exactly as the game gives it (render-post.js cityEar). The scenes are rendered at 44.1 kHz stereo, measured there, and written as
// 22.05 kHz mono WAV (under a megabyte each). --check exits nonzero when a scene clips, has a DC offset, a click, a single tone ruling it, or a level out of its range.
import http from 'node:http';
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createRequire } from 'node:module';
import { levels, spectrum, tonality, bandShare, clicks, envelopeDb, mono, decimate, wavBytes } from '../src/audio/city-sound-metrics.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const KEYS = ['roar', 'traffic', 'crowd', 'hum', 'yard', 'room', 'tv', 'bleed', 'rain', 'wind', 'car', 'ped', 'bus', 'rail', 'air', 'club', 'fixed', 'amb'];
const SECS = Number(opt('seconds', 20)), outDir = path.resolve(root, opt('out', 'docs/cities/sound')), only = opt('scenes', null), wantWav = !opt('no-wav', false), wantPng = !opt('no-png', false) && !opt('no-wav', false), check = !!opt('check', false), LEVELS = JSON.parse(opt('levels', '{}') === true ? '{}' : opt('levels', '{}')), solo = opt('solo', null);
if (solo && solo !== true) for (const k of KEYS) if (!String(solo).split(',').includes(k)) LEVELS[k] = 0; // (--solo roar,car: only those layers sound)

/** The scenes: where the ear is (resolved in the page from the plan), the hour of the day, what to look for in the numbers (rms: dBFS range of the render). */
export const SCENES = [
  { id: 'descent', title: 'A descent from 3 km to the street, over the core, midday', place: 'descent', hour: 13.2, rms: [-52, -20] },
  { id: 'market', title: 'A market street at lunch, beside an open stall', place: 'market', hour: 12.8, rms: [-38, -14] },
  { id: 'core', title: 'A core street at the morning rush hour, a bus pulling into the stop', place: 'bus', hour: 8.2, rms: [-38, -14] },
  { id: 'club', title: 'A street at night, walking toward a club\'s door', place: 'club', hour: 23.4, rms: [-44, -14] },
  { id: 'housing', title: 'The stacks in the evening: TVs through the walls, a dog, far traffic', place: 'housing', hour: 21.3, rms: [-52, -18] },
  { id: 'rain', title: 'The market street in the rain, mid-afternoon', place: 'market', hour: 15.2, rain: 0.8, rms: [-44, -14] },
  { id: 'storm', title: 'The market street in a thunderstorm, afternoon: heavy rain, gusts, thunder', place: 'market', hour: 15.2, rain: 1, wind: 0.8, storm: 0.9, rms: [-44, -8] },
  { id: 'yard', title: 'The industrial yard by day', place: 'yard', hour: 11.0, rms: [-44, -14] },
];

const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.html': 'text/html' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/__blank.html') { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>city sound</title>'); return; }
  const f = path.join(root, u);
  if (!f.startsWith(root) || !existsSync(f) || statSync(f).isDirectory()) { res.statusCode = 404; res.end('nope'); return; }
  res.setHeader('content-type', MIME[path.extname(f)] || 'application/octet-stream'); res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const errors = [];

/** The page's work (self-contained: it runs in the browser): one scene to a pair of Float32 channels, base64. */
async function pageRender({ scene, secs, base, levels }) {
  const [gen, life, streets, people, sound, ear] = await Promise.all(['city/gen.js', 'city/life.js', 'city/streets.js', 'city/people.js', 'audio/city-sound.js', 'audio/city-ear.js'].map((f) => import(`${base}/src/${f}`)));
  const { planCity, DISTRICT } = gen, { lifeOf, density, hourOf } = life, { cellOf, cellsNear, routesOf, lat, busAt } = streets;
  let seed = 12345; const rnd = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  Math.random = rnd; // (the noise buffers: the same every render)
  const PADS = [{ x: -180, y: 330, r: 90 }, { x: -180, y: 110, r: 90 }, { x: -180, y: -110, r: 90 }, { x: -180, y: -330, r: 90 }];
  const plan = planCity({ pop: 3_800_000, economy: 0.92, seed: 'port-merrow', peoples: ['selleth', 'oru'] }, { pads: PADS }), [cx, cy] = plan.center;
  const blk = new Map(); for (const r of plan.recs) { const k = `${Math.round(r.x / 96)},${Math.round(r.y / 96)}`; const b = blk.get(k); if (!b || r.dist < b.dist) blk.set(k, { p: Math.round(r.x / 96), q: Math.round(r.y / 96), dist: r.dist }); }
  const ofDist = (d) => [...blk.values()].filter((b) => b.dist === d).sort((a, b) => Math.hypot(96 * a.p - cx, 96 * a.q - cy) - Math.hypot(96 * b.p - cx, 96 * b.q - cy));
  const cellsOf = (list) => { const out = []; for (const b of list) for (const [i, j] of [[b.p, b.q], [b.p - 1, b.q], [b.p, b.q - 1]]) out.push({ i, j }); return out; };
  const Z = [0, 0, 1], cross = (u, f) => [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]];
  let t0 = 1000 + 7.3, path, note = '';
  const walk = (x0, y0, dx, dy, v) => (t) => ({ e: [x0 + dx * v * t, y0 + dy * v * t, 1.7], f: [dx, dy, 0] });
  if (scene.place === 'descent') {
    const core = ofDist(DISTRICT.core)[2] || ofDist(DISTRICT.core)[0], x = 96 * core.p + 2, y = lat(core.q) + 6;
    path = (t) => { const k = Math.min(1, t / 17), s = k * k * (3 - 2 * k), z = Math.exp(Math.log(3000) * (1 - s) + Math.log(1.7) * s); return { e: [x - 220 * (1 - s), y, z], f: [Math.cos(0.35 * (1 - s)), Math.sin(0.35 * (1 - s)), 0] }; };
    note = `core block ${core.p},${core.q}`;
  } else if (scene.place === 'market') {
    let spot = null;
    for (const { i, j } of cellsOf(ofDist(DISTRICT.mid))) { const c = cellOf(plan, i, j); const s = c.slots.find((q) => q.k === 'stall'); if (s) { spot = s; break; } }
    const s = spot; const sx = s.a === 0 ? s.x - 18 : s.x, sy = s.a === 0 ? s.y : s.y - 18, ax = s.a === 0 ? 1 : 0, ay = s.a === 0 ? 0 : 1;
    path = walk(sx, sy, ax, ay, 1.2); note = `stall ${s.id}`;
  } else if (scene.place === 'bus') {
    let best = null;
    for (const { i, j } of cellsOf([...ofDist(DISTRICT.core), ...ofDist(DISTRICT.mid)])) { const c = cellOf(plan, i, j); for (const s of c.slots) if (s.k === 'stop') { const d = Math.hypot(96 * i - cx, 96 * j - cy); if (!best || d < best.d) best = { s, d }; } }
    const s = best.s, route = routesOf(plan)[s.route], leg = s.d > 0 ? 0 : 1, e = route.ev.find((q) => q.stop === s.m && q.leg === leg);
    // (the bus k=0 arrives at the stop when tau = e.t0: t = e.t0 - phase (+ n T)); the clip begins 9 s before it
    let arr = e.t0 - route.phase; while (arr < 1010) arr += route.T; t0 = arr - 9;
    path = () => ({ e: [s.x + (s.a === 0 ? 0 : 2.2), s.y + (s.a === 0 ? 2.2 : 0), 1.7], f: [s.a === 0 ? 1 : 0, s.a === 0 ? 0 : 1, 0] }); note = `stop ${s.id} bus arrives at t=${(arr - t0).toFixed(1)}s`;
  } else if (scene.place === 'club') {
    let best = null;
    for (const { i, j } of cellsOf([...ofDist(DISTRICT.core), ...ofDist(DISTRICT.mid)])) { const c = cellOf(plan, i, j); for (const s of c.slots) if (s.k === 'door' && s.club) { const d = Math.hypot(s.x - cx, s.y - cy); if (!best || d < best.d) best = { s, d }; } }
    const s = best.s, ax = s.a === 0 ? 1 : 0, ay = s.a === 0 ? 0 : 1, off = 7.2 * (s.side || 1);
    path = (t) => { const along = -26 + 1.4 * t, px = s.x + ax * along + (s.a === 0 ? 0 : off), py = s.y + ay * along + (s.a === 0 ? off : 0); return { e: [px, py, 1.7], f: [ax, ay, 0] }; };
    note = `club door ${s.id}`;
  } else if (scene.place === 'housing') {
    const b = ofDist(DISTRICT.housing)[40] || ofDist(DISTRICT.housing)[0], x = 96 * b.p, y = lat(b.q) + 6.5;
    path = walk(x - 10, y, 1, 0, 1.0); note = `housing block ${b.p},${b.q}`;
  } else if (scene.place === 'yard') {
    const b = ofDist(DISTRICT.industrial)[1] || ofDist(DISTRICT.industrial)[0], x = 96 * b.p, y = lat(b.q) + 6.5;
    path = walk(x - 10, y, 1, 0, 1.1); note = `yard block ${b.p},${b.q}`;
  }
  const sr = 44100, N = Math.floor(secs * sr), ctx = new OfflineAudioContext(2, N, sr), lf = lifeOf(plan);
  const city = new sound.CitySound(ctx, ctx.destination, { rnd, levels });
  const STEP = 2176, infos = []; let nextAt = 0;
  const frame = (tt) => {
    const t = t0 + tt, p = path(tt), f = (() => { const n = Math.hypot(...p.f) || 1; return p.f.map((v) => v / n); })(), r = cross(Z, f), u = cross(f, r);
    lf.frame(t, scene.hour, p.e, { rover: false });
    return { t, hour: scene.hour, e: p.e, f, r, u, plan, life: lf, air: 1, rain: scene.rain || 0, wind: scene.wind || 0, storm: scene.storm || 0, gust: 0.5 + 0.5 * Math.sin(t * 0.4), cond: scene.storm ? { seed: 4242, storm: scene.storm } : null, cabin: false };
  };
  const ms = []; const tick = () => { const tt = nextAt / sr, f = frame(tt), p0 = performance.now(); city.update(f, STEP / sr); ms.push(performance.now() - p0); const i = city.info; if (infos.length < 200) infos.push({ t: +tt.toFixed(2), voices: i.voices, by: i.byKind, duck: +(i.duck || 0).toFixed(2), shots: i.shots, wet: i.canyon ? +i.canyon.wet.toFixed(2) : 0, roar: i.beds ? +i.beds.roar.toFixed(2) : 0, traffic: i.beds ? +i.beds.traffic.toFixed(2) : 0, crowd: i.beds ? +i.beds.crowd.toFixed(2) : 0, bleed: i.beds ? +i.beds.bleed.toFixed(2) : 0, yard: i.beds ? +i.beds.yard.toFixed(2) : 0 }); };
  tick();
  const schedule = () => { nextAt += STEP; if (nextAt >= N - STEP) return; ctx.suspend(nextAt / sr).then(() => { tick(); schedule(); ctx.resume(); }); };
  schedule();
  const buf = await ctx.startRendering();
  const enc = (a) => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  ms.sort((a, b) => a - b); return { updateMs: { avg: +(ms.reduce((a, b) => a + b, 0) / ms.length).toFixed(2), p95: +ms[Math.floor(ms.length * 0.95)].toFixed(2), max: +ms[ms.length - 1].toFixed(2) }, L: enc(buf.getChannelData(0)), R: enc(buf.getChannelData(1)), sr, infos, note, hour: scene.hour };
}

const dec = (s) => { const b = Buffer.from(s, 'base64'); return new Float32Array(b.buffer, b.byteOffset, b.length / 4); };
const results = [];
mkdirSync(outDir, { recursive: true });
for (const scene of SCENES) {
  if (only && !String(only).split(',').includes(scene.id)) continue;
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(`${scene.id}: ${e}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`${scene.id}: ${m.text()}`); });
  await page.goto(`${base}/__blank.html`);
  const t0 = Date.now();
  const out = await page.evaluate(pageRender, { scene, secs: SECS, base, levels: LEVELS });
  const L = dec(out.L), R = dec(out.R), m = mono(L, R), lv = levels(m), P = spectrum(m), tn = tonality(P, out.sr), ck = clicks(m, 25, 0.1), env = envelopeDb(m, out.sr, 2);
  const bands = { sub: bandShare(P, out.sr, 20, 120), low: bandShare(P, out.sr, 120, 500), mid: bandShare(P, out.sr, 500, 2500), high: bandShare(P, out.sr, 2500, 20000) };
  const seg = (a, b) => { const x = m.subarray(Math.floor(a * out.sr), Math.floor(b * out.sr)), q = spectrum(x); return { rmsDb: +levels(x).rmsDb.toFixed(1), sub: Math.round(100 * bandShare(q, out.sr, 20, 120)), low: Math.round(100 * bandShare(q, out.sr, 120, 500)), mid: Math.round(100 * bandShare(q, out.sr, 500, 2500)), high: Math.round(100 * bandShare(q, out.sr, 2500, 20000)) }; };
  const first = seg(0.5, 4), last = seg(SECS - 4, SECS);
  let corr = 0, el = 0, er = 0; for (let i = 0; i < L.length; i++) { corr += L[i] * R[i]; el += L[i] * L[i]; er += R[i] * R[i]; }
  const mx = Math.max(...out.infos.map((i) => i.voices)), stereo = corr / Math.sqrt(el * er + 1e-20);
  const res = { id: scene.id, title: scene.title, note: out.note, hour: out.hour, rmsDb: +lv.rmsDb.toFixed(1), peakDb: +lv.peakDb.toFixed(1), dc: +lv.dc.toExponential(1), clipped: lv.clipped, tonalityDb: +tn.db.toFixed(1), tonalityHz: Math.round(tn.hz), clicks: ck.count, clickWorst: +ck.worst.toFixed(0), bands: Object.fromEntries(Object.entries(bands).map(([k, v]) => [k, +(100 * v).toFixed(0)])), first, last, updateMs: out.updateMs, maxVoices: mx, stereoCorr: +stereo.toFixed(2), env: env.map((v) => +v.toFixed(0)), seconds: +((Date.now() - t0) / 1000).toFixed(0) };
  const fails = [];
  if (lv.clipped > 0) fails.push('clips'); if (lv.peak > 0.98) fails.push('peak over 0.98'); if (Math.abs(lv.dc) > 0.002) fails.push('DC offset');
  if (tn.db > 30) fails.push(`a single tone rules (${tn.db.toFixed(0)} dB at ${Math.round(tn.hz)} Hz)`);
  if (ck.count > 6) fails.push(`${ck.count} clicks`);
  if (lv.rmsDb < scene.rms[0] || lv.rmsDb > scene.rms[1]) fails.push(`level ${lv.rmsDb.toFixed(1)} dBFS outside ${scene.rms}`);
  if (mx > 24) fails.push(`voices ${mx} over the cap`);
  res.fails = fails; results.push(res);
  if (wantPng) {
    const d2 = decimate(m, 2), q = await browser.newPage(); await q.setViewportSize({ width: 960, height: 360 });
    await q.setContent('<body style="margin:0;background:#0b0e14"><canvas id=c width=960 height=360></canvas>');
    await q.evaluate(({ x, sr, title }) => {
      const N = 1024, c = document.getElementById('c'), g = c.getContext('2d'), W = c.width, Hh = 330, cols = W - 50, hop = Math.floor((x.length - N) / cols), re = new Float64Array(N), im = new Float64Array(N);
      const fft = (re, im) => { const n = re.length; for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } } for (let len = 2; len <= n; len <<= 1) { const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang); for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr; re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr; } } } };
      g.fillStyle = '#0b0e14'; g.fillRect(0, 0, W, 360);
      const fmin = 30, fmax = sr / 2;
      for (let col = 0; col < cols; col++) {
        for (let i = 0; i < N; i++) { re[i] = x[col * hop + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1))); im[i] = 0; } fft(re, im);
        for (let row = 0; row < Hh; row++) {
          const f0 = fmin * Math.pow(fmax / fmin, row / Hh), f1 = fmin * Math.pow(fmax / fmin, (row + 1) / Hh), k0 = Math.max(1, Math.floor(f0 * N / sr)), k1 = Math.max(k0 + 1, Math.ceil(f1 * N / sr));
          let p = 0; for (let k = k0; k < k1 && k < N / 2; k++) p = Math.max(p, re[k] * re[k] + im[k] * im[k]); const db = 10 * Math.log10(p / (N * N) + 1e-14), v = Math.max(0, Math.min(1, (db + 105) / 70));
          g.fillStyle = `hsl(${250 - 230 * v},85%,${8 + 52 * v}%)`; g.fillRect(48 + col, Hh - row - 1, 1, 1);
        }
      }
      g.fillStyle = '#c8d0e0'; g.font = '11px monospace'; for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) { const row = Math.log(f / fmin) / Math.log(fmax / fmin) * Hh; g.fillText(f >= 1000 ? f / 1000 + 'k' : f, 4, Hh - row + 4); g.fillRect(44, Hh - row, 3, 1); }
      g.fillText(title + ' (time ->, 20 s; frequency, log)', 52, 352);
    }, { x: Array.from(d2), sr: out.sr / 2, title: scene.title });
    const f = path.join(outDir, `${scene.id}.png`); await q.locator('canvas').screenshot({ path: f }); await q.close(); res.png = path.relative(root, f);
  }
  if (wantWav) { const d = decimate(m, 2), f = path.join(outDir, `${scene.id}.wav`); writeFileSync(f, wavBytes(d, out.sr / 2)); res.wav = path.relative(root, f); res.bytes = statSync(f).size; }
  console.log(JSON.stringify(res));
  await page.close();
}
await browser.close(); server.close();
if (errors.length) console.log('page errors:\n' + [...new Set(errors)].slice(0, 12).join('\n'));
writeFileSync(path.join(outDir, 'measures.json'), JSON.stringify(results, null, 1));
const bad = results.filter((r) => r.fails.length);
console.log(bad.length ? `FAILED: ${bad.map((r) => `${r.id}: ${r.fails.join('; ')}`).join(' | ')}` : 'all scenes within bounds');
if (check && (bad.length || errors.length)) process.exit(1);
