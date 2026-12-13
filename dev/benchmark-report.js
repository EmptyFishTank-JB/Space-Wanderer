// The benchmark's numbers and its report (dev/benchmark.html): the statistics of a run's frames, the machine's header,
// and the compact text block the page copies (one line a case, under MAX_CHARS so it pastes into a chat) and the JSON it
// downloads. Pure: no browser, no engine.
import { caseById } from './benchmark-cases.js';

export const REPORT_VERSION = 1;
export const MAX_CHARS = 4000;

const finite = (a) => a.filter((x) => typeof x === 'number' && Number.isFinite(x));
/** The median of the numbers in a list (null for none). */
export function median(a) {
  const s = finite(a).sort((x, y) => x - y);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
/** The p-th share (0..1) of a list, the nearest rank (null for none). */
export function percentile(a, p) {
  const s = finite(a).sort((x, y) => x - y);
  return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : null;
}
const r2 = (x) => (x == null ? null : Math.round(x * 100) / 100);
/** A run's frame times (ms) as { frames, median, p95, max } (rounded to 0.01 ms). */
export function summarize(ms) {
  const a = finite(ms);
  return { frames: a.length, median: r2(median(a)), p95: r2(percentile(a, 0.95)), max: r2(a.length ? Math.max(...a) : null) };
}
/** Each named list of numbers (a stat per frame, null where a frame had none) as its median, those with none left out. */
export function breakdown(series) {
  const out = {};
  for (const [k, v] of Object.entries(series || {})) { const m = median(v || []); if (m != null) out[k] = r2(m); }
  return out;
}
/** How many times quicker the card was: the processor's median over the card's (null where either is missing or zero). */
export const speedup = (cpu, gpu) => (cpu && gpu && cpu.median > 0 && gpu.median > 0 ? Math.round((cpu.median / gpu.median) * 100) / 100 : null);

/** The report object (the JSON that is downloaded): the machine, the settings, and each row's result. */
export function buildReport({ info, options, rows, startedAt, seconds }) {
  return { version: REPORT_VERSION, startedAt, seconds: seconds == null ? null : Math.round(seconds), info, options, results: rows };
}

const ms1 = (x) => (x == null ? '-' : x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2));
const pair = (s) => (s && s.median != null ? `${ms1(s.median)}/${ms1(s.p95)}` : '-');
/** Short labels of the stats breakdown (render stats and the map's), in the order they print. */
const BK = [['gas', 'gas'], ['gpuWorlds', 'gw'], ['gpuHole', 'gh'], ['gpuModels', 'gm'], ['readbacks', 'rb'], ['bubbles', 'bub'], ['haze', 'hz'], ['geometry', 'geo'], ['gpuTimer', 'tq'], ['composites', 'cmp'], ['readPixels', 'rp'], ['uploads', 'up'], ['upKB', 'kb'], ['links', 'lk'], ['syncs', 'sy'], ['glMs', 'gl'], ['draws', 'dc']];
/** The breakdown's counts (a map frame's card canvas drawImage calls, readPixels, uploads and draw calls a frame): whole numbers, not ms. */
export const COUNT_KEYS = new Set(['composites', 'readPixels', 'uploads', 'draws', 'readbacks', 'upKB', 'links', 'syncs']);
export const bkNum = (k, v) => (COUNT_KEYS.has(k) ? String(Math.round(v)) : ms1(v));
const bkText = (b) => BK.filter(([k]) => b && b[k] != null).map(([k, l]) => `${l}${bkNum(k, b[k])}`).join(' ');
const clip = (s, n) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}~` : s; };

/** One row's line: case, scale, cpu median/p95, gpu median/p95, the speedup, the timing method, the card's share, and the breakdowns. */
export function rowLine(r, withBreakdown = true, errMax = 60) {
  const c = caseById(r.id), name = clip(c ? c.short : r.id, 18).padEnd(18);
  const head = `${name} ${r.scale}x`;
  if (r.error && !r.cpu && !r.gpu) return `${head} ERROR ${clip(r.error, 70)}`;
  const gpu = r.gpu && r.gpu.median != null ? `${pair(r.gpu)} ${r.gpu.method === 'timer' ? 'T' : 'R'}${r.gpu.cardPct != null && r.gpu.cardPct < 100 ? ` card${r.gpu.cardPct}%` : ''}` : r.gpuNote ? `(${clip(r.gpuNote, 22)})` : '-';
  let s = `${head} | cpu ${pair(r.cpu)} | gpu ${gpu} | x${r.speedup == null ? '-' : r.speedup.toFixed(2)}`;
  if (withBreakdown) {
    const bc = bkText(r.cpu && r.cpu.breakdown), bg = bkText(r.gpu && r.gpu.breakdown);
    if (bc || bg) s += ` | ${bc ? `c:${bc}` : ''}${bc && bg ? ' ' : ''}${bg ? `g:${bg}` : ''}`;
  }
  if (r.error) s += ` | ERR ${clip(r.error, errMax)}`;
  return s;
}
/** The machine's header lines. */
export function headerLines(info, options = {}, uaMax = 200) {
  const i = info || {}, d = i.decision || {}, yn = (v) => (v == null ? '?' : v ? 'yes' : 'no');
  return [
    `SPACE WANDERER BENCHMARK v${REPORT_VERSION} ${i.date || ''} game ${clip(i.version || 'unavailable', 40)}`,
    `UA ${clip(i.userAgent, uaMax)}`,
    `GL ${clip(i.renderer || 'hidden', 90)} | vendor ${clip(i.vendor || 'hidden', 40)}`,
    `maxTex ${i.maxTextureSize ?? '?'} floatCB ${yn(i.floatColorBuffers)} dpr ${i.devicePixelRatio ?? '?'} screen ${i.screen || '?'} cores ${i.hardwareConcurrency ?? '?'}`,
    `path ${d.path || '?'} (${d.reason || '?'}) software-card ${yn(i.softwareCard)} timer-query ${yn(i.timerQuery)} force-sw ${yn(options.force)} warm ${options.warmMs ?? '?'} meas ${options.measureMs ?? '?'}ms`,
    'ms/frame median/p95; gpu: T=GPU timer query, R=1px readPixels sync; x=cpu/gpu; gw/gh/gm/gas/bub/geo/tq=breakdown medians (tq: the card\'s own time, a timer query round each command); rb=card readbacks a frame; cmp/rp/up/kb/lk/sy/gl/dc=map frame: drawImage, readPixels, uploads, KB up, links, card waits, ms in them, draws',
  ];
}
/**
 * The copied text: the header, then one line per row (the whole draw's median/p95 in ms, cpu then gpu, and the
 * speedup). Kept under max characters: the breakdowns go first, then the user agent is cut, then the errors, then the lines' tails.
 */
export function compactReport(report, max = MAX_CHARS) {
  const rows = report.results || [];
  const build = (withBreakdown, uaMax, errMax = 60) => [...headerLines(report.info, report.options, uaMax), ...rows.map((r) => rowLine(r, withBreakdown, errMax))].join('\n');
  let text = build(true, 200);
  if (text.length > max) text = build(false, 200);
  if (text.length > max) text = build(false, 80);
  if (text.length > max) text = build(false, 80, 24); // (the errors cut short: every row stays, now that the suite has the haze's rows too)
  if (text.length > max) text = `${text.slice(0, max - 12)}\n[truncated]`;
  return text;
}
