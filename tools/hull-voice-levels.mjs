// How loud the hull's voice (src/audio/hull-voice.js) is against the engines it plays over (2026-12-31: the owner heard no creak or groan in the ice
// giant). Renders the game's own FlightAudio (src/audio/flightsound.js) in an OfflineAudioContext in Chromium: the flight bed alone (normal flight at a
// throttle, no music), each hull sound alone at the loudness and pitch the pilot asks for at a pressure (src/ui/pilot/redline.js: loudOf x 0.8, pitchOf),
// and the two together; then measures in node (K-weighted momentary loudness, 400 ms windows, tools/loudness.mjs).
//
//   node tools/hull-voice-levels.mjs [--throttle 0.4] [--rated 10] [--json out.json] [--realgpu]
//
// Prints for each sound and depth: its momentary peak alone against the bed's mean (S/B, LU) and its sample peak (dBFS). The targets (HULL_GAIN in
// flightsound.js is set by them): a creak -4 LU at the cloud tops to about +1 past the rating (it sits above the engines' band, so it is heard under them);
// a groan about -3 to +1 (it shares the engines' band); the short ones read low in a 400 ms window: a pop about -6 (some +2 over its own length), a tick -12. --realgpu runs the installed Chrome (the
// audio is the same; the flag is there as in every tool).
import http from 'node:http';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { kWeight } from './loudness.mjs';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { loudOf, pitchOf } from '../src/audio/hull-voice.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : args[i + 1]; };
const THROTTLE = Number(opt('throttle', 0.4)), RATED = Number(opt('rated', 10)), PILOT_K = 0.8;
const FS = 48000;

/** The depths the hull-voice note names in the ice giant (bar), against the rating. */
export const DEPTHS = [['tops', 1], ['NH4SH deck', 2.7], ['water deck', 5.7], ['past the rating', RATED * 1.15]];
const SOUNDS = ['hullCreak', 'hullGroan', 'hullPop', 'hullTick'];

/** Momentary loudness (LUFS, K-weighted, 400 ms windows hopped 50 ms) of stereo channels, from `from` to `to` seconds: { mean (power), max }. */
export function momentary(ch, from, to) {
  const k = ch.map((c) => kWeight(c)), w = Math.round(0.4 * FS), h = Math.round(0.05 * FS), a = Math.round(from * FS), b = Math.min(ch[0].length, Math.round(to * FS));
  const P = k.map((c) => { const p = new Float64Array(c.length + 1); for (let i = 0; i < c.length; i++) p[i + 1] = p[i] + c[i] * c[i]; return p; });
  let max = 0, sum = 0, n = 0;
  for (let s = a; s + w <= b; s += h) { let v = 0; for (const p of P) v += (p[s + w] - p[s]) / w; max = Math.max(max, v); sum += v; n++; }
  const L = (p) => (p > 0 ? -0.691 + 10 * Math.log10(p) : -Infinity);
  let pk = 0; for (const c of ch) for (let i = a; i < b; i++) pk = Math.max(pk, Math.abs(c[i]));
  return { mean: L(n ? sum / n : 0), max: L(max), peakDb: 20 * Math.log10(Math.max(pk, 1e-9)) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split('?')[0]);
    if (u === '/__blank.html') { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>hull</title>'); return; }
    const f = path.join(root, u);
    if (!f.startsWith(root) || !existsSync(f)) { res.statusCode = 404; res.end('nope'); return; }
    res.setHeader('content-type', MIME[path.extname(f)] || 'application/octet-stream'); res.end(readFileSync(f));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const chromium = await loadChromium(), lo = launchOptions(realGpu(args));
  const browser = await chromium.launch({ ...lo, args: [...lo.args, '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/__blank.html`);

  /** Render `secs` of FlightAudio: the bed at `throttle` (0: the engines off) and the one-shots [{ at, name, k, pitch }]. */
  const render = async (secs, throttle, shots) => {
    const pcm = await page.evaluate(async ({ secs, throttle, shots, base, FS }) => {
      const { FlightAudio } = await import(`${base}/src/audio/flightsound.js`);
      const ctx = new OfflineAudioContext(2, FS * secs, FS), fa = new FlightAudio();
      fa.attach(ctx, ctx.destination); clearInterval(fa.idle);
      const st = { active: true, mode: throttle > 0 ? 'normal' : 'docked', throttle, mood: null, sc: 1 };
      fa.update(st, 0.05);
      for (let t = 0.05; t < secs - 0.05; t += 0.05) ctx.suspend(Math.round(t * 1000) / 1000).then(() => { fa.update(st, 0.05); for (const s of shots) if (!s.done && s.at <= ctx.currentTime + 1e-6) { s.done = true; fa.lastPlay = {}; fa.play(s.name, { k: s.k, pitch: s.pitch }); } ctx.resume(); });
      const buf = await ctx.startRendering();
      const enc = (a) => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
      return [enc(buf.getChannelData(0)), enc(buf.getChannelData(1))];
    }, { secs, throttle, shots, base, FS });
    return pcm.map((b64) => { const b = Buffer.from(b64, 'base64'); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); });
  };

  const bed = momentary(await render(6, THROTTLE, []), 2, 6);
  console.log(`hull voice against the flight bed: throttle ${THROTTLE}, hull rated ${RATED} bar; bed ${bed.mean.toFixed(1)} LUFS (momentary mean). SwiftShader's Chromium (audio is the same on any card).`);
  console.log('sound'.padEnd(11), 'depth'.padEnd(17), '  bar    f     k   S/B LU  peak dBFS');
  const rows = [];
  for (const name of SOUNDS) for (const [where, bar] of DEPTHS) {
    const f = bar / RATED, shot = { at: 2, name, k: loudOf(name, f) * PILOT_K, pitch: pitchOf(f) };
    const alone = momentary(await render(5, 0, [{ ...shot }]), 1.9, 5);
    const r = { name, where, bar, f, k: shot.k, sb: alone.max - bed.mean, peakDb: alone.peakDb };
    rows.push(r);
    console.log(name.padEnd(11), where.padEnd(17), bar.toFixed(1).padStart(5), f.toFixed(2).padStart(5), r.k.toFixed(2).padStart(5), r.sb.toFixed(1).padStart(8), r.peakDb.toFixed(1).padStart(9));
  }
  if (opt('json', null)) writeFileSync(opt('json'), JSON.stringify({ throttle: THROTTLE, rated: RATED, bed: bed.mean, rows }, null, 1) + '\n');
  if (errors.length) console.log('page errors:', errors.slice(0, 3));
  await browser.close(); server.close();
}
