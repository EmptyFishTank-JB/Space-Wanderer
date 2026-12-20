// Reads the in-game benchmark's report (src/bench/report.js; the file the game writes: space-wanderer-benchmark-<date>-<time>.json).
//   node tools/bench-read.mjs report.json            print it: the machine, the settings, a table, each scene's detail
//   node tools/bench-read.mjs a.json b.json          compare two: per scene the change in mean, 99th percentile, late frames and the card's time (b against a)
//   node tools/bench-read.mjs --json report.json     the compact numbers as JSON (for a script)
// The keys of a report are documented in src/bench/report.js (REPORT_KEYS) and the README's "Benchmark".
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isReport, summaryText } from '../src/bench/report.js';

export function readReport(file) {
  const rep = JSON.parse(readFileSync(file, 'utf8'));
  if (!isReport(rep)) throw new Error(`${file}: not a Space Wanderer benchmark report`);
  return rep;
}
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : '-');
const pct = (a, b) => (a > 0 ? `${b >= a ? '+' : ''}${(((b - a) / a) * 100).toFixed(0)}%` : '-');
const sgn = (a, b) => `${b >= a ? '+' : ''}${(b - a).toFixed(1)}`;

/** A full print of a report: the summary, then each scene's frame, processor and card statistics and its passes. */
export function formatReport(rep) {
  const out = [summaryText(rep), '', `settings: ${JSON.stringify(rep.settings.all)}`, `os: ${rep.env.os} | ${rep.env.userAgent}`, `gl: ${rep.env.vendor} | ${rep.env.glVersion}`, ''];
  for (const r of rep.scenes) {
    out.push(`${r.id}: ${r.status}${r.reason ? ' (' + r.reason + ')' : ''} first frame ${f1(r.firstFrameMs)} ms, readbacks ${r.readbacks}, drew on ${r.on.gpuPath ? 'the card' : 'the processor'}${r.on.frame ? ' (one GPU frame)' : ''}`);
    if (!r.frame.n) continue;
    out.push(`  frame gaps  n=${r.frame.n} mean ${f1(r.frame.mean)} median ${f1(r.frame.median)} p95 ${f1(r.frame.p95)} p99 ${f1(r.frame.p99)} worst ${f1(r.frame.worst)} late ${r.frame.over16} (${f1(r.frame.fps)} fps)`);
    out.push(`  draw call   mean ${f1(r.cpu.mean)} median ${f1(r.cpu.median)} p95 ${f1(r.cpu.p95)} p99 ${f1(r.cpu.p99)} worst ${f1(r.cpu.worst)}`);
    if (r.gpu) out.push(`  card timer  n=${r.gpu.n} mean ${f1(r.gpu.mean)} median ${f1(r.gpu.median)} p95 ${f1(r.gpu.p95)} p99 ${f1(r.gpu.p99)} worst ${f1(r.gpu.worst)}`);
    const passes = Object.entries(r.passesMs).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} ${f1(v)}`);
    if (passes.length) out.push(`  passes (ms, processor side): ${passes.join(', ')}`);
  }
  return out.join('\n');
}

/** What differs between two reports' machines and settings (lines), and whether they are comparable (same tour). */
export function differences(a, b) {
  const lines = [];
  if (a.tour !== b.tour) lines.push(`WARNING: different tours (${a.tour} against ${b.tour}): scenes may not match`);
  if (a.env.renderer !== b.env.renderer) lines.push(`card: ${a.env.renderer} -> ${b.env.renderer}`);
  if (a.env.runtime !== b.env.runtime) lines.push(`runtime: ${a.env.runtime} -> ${b.env.runtime}`);
  if (a.env.hz !== b.env.hz) lines.push(`screen rate: ${a.env.hz} -> ${b.env.hz} Hz (frame gaps are capped by it)`);
  if (a.env.renderScale !== b.env.renderScale) lines.push(`render scale: ${a.env.renderScale} -> ${b.env.renderScale}`);
  const keys = new Set([...Object.keys(a.settings.all), ...Object.keys(b.settings.all)]);
  for (const k of keys) if (JSON.stringify(a.settings.all[k]) !== JSON.stringify(b.settings.all[k])) lines.push(`setting ${k}: ${JSON.stringify(a.settings.all[k])} -> ${JSON.stringify(b.settings.all[k])}`);
  if (a.build.sha !== b.build.sha || a.build.manifest !== b.build.manifest) lines.push(`build: ${(a.build.sha || a.build.manifest || '?').toString().slice(0, 12)} -> ${(b.build.sha || b.build.manifest || '?').toString().slice(0, 12)}`);
  return lines;
}

/** Two reports side by side: b against a. Returns the lines. */
export function compareReports(a, b) {
  const out = [`a: ${a.startedAt} ${a.env.renderer}`, `b: ${b.startedAt} ${b.env.renderer}`, ...differences(a, b), '', 'scene              mean a>b        p99 a>b          late a>b   card a>b'];
  const ids = [...new Set([...a.scenes.map((s) => s.id), ...b.scenes.map((s) => s.id)])];
  for (const id of ids) {
    const x = a.scenes.find((s) => s.id === id), y = b.scenes.find((s) => s.id === id), name = id.padEnd(18).slice(0, 18);
    if (!x || !y || !x.frame.n || !y.frame.n) { out.push(`${name} ${!x ? 'only in b' : !y ? 'only in a' : 'not run in one'}`); continue; }
    const gpu = x.gpu && y.gpu ? `${f1(x.gpu.mean)}>${f1(y.gpu.mean)} (${pct(x.gpu.mean, y.gpu.mean)})` : '-';
    out.push(`${name} ${f1(x.frame.mean)}>${f1(y.frame.mean)} (${pct(x.frame.mean, y.frame.mean)})`.padEnd(40) + `${f1(x.frame.p99)}>${f1(y.frame.p99)} (${pct(x.frame.p99, y.frame.p99)})`.padEnd(24) + `${x.frame.over16}>${y.frame.over16} (${sgn(x.frame.over16, y.frame.over16)})`.padEnd(14) + gpu);
  }
  out.push('', `all: mean ${f1(a.summary.meanFrameMs)}>${f1(b.summary.meanFrameMs)} ms (${pct(a.summary.meanFrameMs, b.summary.meanFrameMs)}), late ${a.summary.over16}>${b.summary.over16}`);
  return out;
}

/** The compact numbers of a report: one object a script can read. */
export function compact(rep) {
  return { tour: rep.tour, startedAt: rep.startedAt, card: rep.env.renderer, runtime: rep.env.runtime, hz: rep.env.hz, preset: rep.settings.preset, clouds: rep.settings.all.clouds3d, renderScale: rep.env.renderScale, completed: rep.completed, summary: { meanFrameMs: rep.summary.meanFrameMs, fps: rep.summary.fps, over16: rep.summary.over16 },
    scenes: Object.fromEntries(rep.scenes.map((s) => [s.id, { status: s.status, mean: s.frame.mean, p95: s.frame.p95, p99: s.frame.p99, worst: s.frame.worst, late: s.frame.over16, cpuMean: s.cpu.mean, gpuMean: s.gpu ? s.gpu.mean : null }])) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2), json = args.includes('--json'), files = args.filter((a) => !a.startsWith('--'));
  if (!files.length || files.length > 2) { console.error('usage: node tools/bench-read.mjs report.json [other.json] [--json]'); process.exit(2); }
  try {
    const reps = files.map(readReport);
    if (json) console.log(JSON.stringify(reps.length === 1 ? compact(reps[0]) : { a: compact(reps[0]), b: compact(reps[1]) }, null, 1));
    else console.log((reps.length === 1 ? formatReport(reps[0]) : compareReports(reps[0], reps[1]).join('\n')));
  } catch (e) { console.error(String(e.message || e)); process.exit(1); }
}
