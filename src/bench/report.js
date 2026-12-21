// The benchmark's report (src/bench/): the JSON a run writes, its short plain-text summary and its file name. Pure.
// The format is documented key by key in REPORT_KEYS (and in the README, "Benchmark"): tools/bench-read.mjs prints and compares reports,
// and a report pasted to Claude is read from these names alone.
import { BENCH_VERSION, BENCH_SEED } from './scenes.js';
import { BUDGET_MS, SLACK_MS, frameStats, meanOf } from './stats.js';

export const REPORT_FORMAT = 'space-wanderer-benchmark';
/** The format's version: bump it when a key changes meaning or goes. */
export const REPORT_VERSION = 1;

/** Every key of a report and what it says (dotted paths; `scenes[]` is each scene's row). The test checks a built report has all of them. */
export const REPORT_KEYS = {
  format: 'always "space-wanderer-benchmark"',
  version: 'the report format\'s version (REPORT_VERSION)',
  tour: 'the tour\'s version (BENCH_VERSION: which scenes, paths and seeds); only reports with the same tour are comparable',
  seed: 'the world seed every scene was drawn in (the Milky Way\'s)',
  startedAt: 'when the run began, ISO 8601 UTC',
  durationS: 'seconds the run took, loading included',
  completed: 'true if every scene ran; false if it was cancelled (the scenes that ran are all there)',
  budgetMs: 'the frame budget a late frame is counted against (60 Hz: 16.7)',
  slackMs: 'how far over the budget a frame goes before it counts as late (vsync jitter)',
  'build.sha': 'the commit this build was made from (set by the Windows build; null for a checkout run from source)',
  'build.manifest': 'a hash of every file the game loads (precache-manifest.js version): two builds with the same hash are the same game',
  'build.version': 'the desktop shell\'s version, or null in a browser',
  'env.runtime': '"electron" (the desktop build) or "browser"',
  'env.os': 'the operating system, as the browser reports it',
  'env.userAgent': 'the full user agent string',
  'env.renderer': 'the graphics card, from WEBGL_debug_renderer_info (the unmasked name) where the browser allows it, else the plain renderer string',
  'env.vendor': 'the card\'s maker, the same way',
  'env.glVersion': 'the WebGL version string',
  'env.screen': '{ w, h, dpr }: the screen\'s size in CSS pixels and its pixel ratio',
  'env.canvas': '{ w, h }: the game\'s canvas in device pixels',
  'env.renderScale': 'the render scale in force (1 = the game\'s own 320x180 pixels; AUTO\'s pick shown as a number)',
  'env.fullscreen': 'whether the window was full screen',
  'env.hz': 'the screen\'s refresh rate as the game measured it (Hz), 0 if unknown',
  'env.gpuPath': '"gpu" if the graphics card drew the worlds, "software" if the processor did (a software card or the RENDERER setting)',
  'env.gpuTimer': 'true if EXT_disjoint_timer_query_webgl2 was there, so gpu rows hold the card\'s own milliseconds',
  'env.gpuDiag': 'the GPU diagnostics in short (src/render/gpu/diagnostics.js): { angleBackend, maxTextureSize, extensions (a count), atlas, programs, buildMs, slowest (the five slowest programs: label, fsChars, totalMs), warm (the warm-up steps, ms), skipped (the GPU passes left on the processor: [{ feature, why: slow|blocked|error|budget, ms, kept, early }]) }, or null when no card was made',
  'settings.preset': 'the graphics preset (LOW, MEDIUM, HIGH, ULTRA or CUSTOM)',
  'settings.all': 'every graphics setting by id (renderScale, aa, bloom, fog, shafts, ao, shadows, detail, clouds3d (CLOUDS: sheet, low, high), dof, upscale, sharpen, motionBlur, camLag, speedFx, film, palette, dither, fpsCap, renderer)',
  'summary.scenes': 'how many scenes ran',
  'summary.frames': 'frames measured in all',
  'summary.meanFrameMs': 'mean frame time over the whole tour, ms',
  'summary.fps': 'frames a second over the whole tour (1000 / meanFrameMs)',
  'summary.worstScene': 'the id of the scene with the highest 99th-percentile frame time',
  'summary.over16': 'late frames in all (the sum of each scene\'s frame.over16)',
  'summary.text': 'the same summary in plain text lines (also in summaryText())',
  'scenes[].id': 'the scene (src/bench/scenes.js): earth-orbit, handoff-300km, cloud-descent, city-night, drum-approach, drum-hangar, courser-close, galaxy-map, deep-space',
  'scenes[].name': 'its name as the game shows it',
  'scenes[].status': '"ok", "skipped" (it could not be built here: see reason) or "cancelled" (stopped part way: the frames so far are kept)',
  'scenes[].reason': 'why a scene was skipped, else null',
  'scenes[].seconds': 'how long it was measured (s)',
  'scenes[].firstFrameMs': 'the very first frame of the scene (shader builds and loads land here), ms; not in the statistics',
  'scenes[].frame': '{ n, mean, median, p95, p99, worst, over16, fps }: the gap between frames presented, ms (capped by the screen\'s refresh rate with vsync); over16 counts gaps over budgetMs + slackMs',
  'scenes[].cpu': 'the same statistics for the draw call\'s own time on the processor (the frame\'s cost before the screen\'s cap), ms',
  'scenes[].gpu': 'the same statistics for the card\'s time for the frame (timer queries), or null where the card has none',
  'scenes[].readbacks': 'the most frame-to-processor readbacks any frame of the scene did (0 where the frame stayed on the card)',
  'scenes[].passesMs': 'the mean of each renderer pass\'s own time (the processor\'s side of the pass: submitting its calls), by pass name',
  'scenes[].on': 'what drew: { gpuPath: whether the card drew the worlds, frame: whether the one GPU frame was on }',
};

const pad2 = (n) => String(n).padStart(2, '0');
/** The report's file name from a date, in the machine's local time: space-wanderer-benchmark-20261221-143005.json. */
export function reportFileName(date = new Date(), ext = 'json') {
  const d = date instanceof Date ? date : new Date(date);
  return `space-wanderer-benchmark-${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}.${ext}`;
}

/** One scene's row from what the runner collected: { id, name, seconds, status, reason, frames: [ms], cpu: [ms], gpu: [ms], firstFrameMs, readbacks, passes: { name: [ms] }, on }. */
export function sceneRow(r) {
  const passesMs = {};
  for (const [k, v] of Object.entries(r.passes || {})) { const m = meanOf(v); if (m != null) passesMs[k] = m; }
  return {
    id: r.id, name: r.name, status: r.status || 'ok', reason: r.reason || null, seconds: r.seconds,
    firstFrameMs: r.firstFrameMs != null ? Math.round(r.firstFrameMs * 100) / 100 : null,
    frame: frameStats(r.frames), cpu: frameStats(r.cpu),
    gpu: r.gpu && r.gpu.length ? frameStats(r.gpu) : null,
    readbacks: r.readbacks || 0, passesMs, on: r.on || { gpuPath: false, frame: false },
  };
}

/** The whole tour's numbers from its scene rows. */
export function summaryOf(rows) {
  const ran = rows.filter((r) => r.frame.n > 0);
  const frames = ran.reduce((a, r) => a + r.frame.n, 0), sumMs = ran.reduce((a, r) => a + r.frame.mean * r.frame.n, 0), mean = frames ? sumMs / frames : 0;
  const worst = ran.slice().sort((a, b) => b.frame.p99 - a.frame.p99)[0];
  return { scenes: ran.length, frames, meanFrameMs: Math.round(mean * 100) / 100, fps: mean > 0 ? Math.round((1000 / mean) * 100) / 100 : 0, worstScene: worst ? worst.id : null, over16: ran.reduce((a, r) => a + r.frame.over16, 0) };
}

/**
 * The report. info: { startedAt (Date), durationS, completed, scenes: [runner results], env, settings, build }. Every key of REPORT_KEYS is set
 * (null or 0 where the machine could not say).
 */
export function buildReport({ startedAt = new Date(), durationS = 0, completed = true, scenes = [], env = {}, settings = {}, build = {} } = {}) {
  const rows = scenes.map(sceneRow), summary = summaryOf(rows);
  const rep = {
    format: REPORT_FORMAT, version: REPORT_VERSION, tour: BENCH_VERSION, seed: BENCH_SEED,
    startedAt: (startedAt instanceof Date ? startedAt : new Date(startedAt)).toISOString(), durationS: Math.round(durationS * 10) / 10, completed: !!completed,
    budgetMs: BUDGET_MS, slackMs: SLACK_MS,
    build: { sha: build.sha || null, manifest: build.manifest || null, version: build.version || null },
    env: {
      runtime: env.runtime || 'browser', os: env.os || '', userAgent: env.userAgent || '', renderer: env.renderer || '', vendor: env.vendor || '', glVersion: env.glVersion || '',
      screen: env.screen || { w: 0, h: 0, dpr: 1 }, canvas: env.canvas || { w: 0, h: 0 }, renderScale: env.renderScale ?? 1, fullscreen: !!env.fullscreen, hz: env.hz || 0,
      gpuPath: env.gpuPath || 'software', gpuTimer: !!env.gpuTimer, gpuDiag: env.gpuDiag || null,
    },
    settings: { preset: settings.preset || 'CUSTOM', all: settings.all || {} },
    summary, scenes: rows,
  };
  rep.summary.text = summaryText(rep);
  return rep;
}

const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : '-');
/** The short plain-text summary (lines): the card and settings, then a row a scene. */
export function summaryText(rep) {
  const e = rep.env, s = rep.settings, lines = [];
  lines.push(`Space Wanderer benchmark (tour ${rep.tour}) ${rep.startedAt}${rep.completed ? '' : ' CANCELLED'}`);
  lines.push(`${e.renderer || 'unknown card'} | ${e.runtime} | ${e.screen.w}x${e.screen.h} @${e.hz || '?'}Hz | render scale ${e.renderScale} | preset ${s.preset} | clouds ${s.all.clouds3d ?? '?'} | gpu timer ${e.gpuTimer ? 'yes' : 'no'}`);
  lines.push(`build ${rep.build.sha ? rep.build.sha.slice(0, 7) : 'source'} (${rep.build.manifest || '?'})`);
  lines.push('scene              mean  med   p95   p99   worst  late  gpu');
  for (const r of rep.scenes) {
    const name = r.id.padEnd(18).slice(0, 18);
    lines.push(r.frame.n ? `${name} ${f1(r.frame.mean).padStart(5)} ${f1(r.frame.median).padStart(5)} ${f1(r.frame.p95).padStart(5)} ${f1(r.frame.p99).padStart(5)} ${f1(r.frame.worst).padStart(6)} ${String(r.frame.over16).padStart(5)} ${r.gpu ? f1(r.gpu.mean).padStart(5) : '    -'}${r.status === 'ok' ? '' : ' ' + r.status}` : `${name} ${r.status}${r.reason ? ': ' + r.reason : ''}`);
  }
  lines.push(`all: ${rep.summary.frames} frames, mean ${f1(rep.summary.meanFrameMs)} ms (${f1(rep.summary.fps)} fps), ${rep.summary.over16} late, slowest scene ${rep.summary.worstScene || '-'}`);
  return lines.join('\n');
}

/** Whether an object looks like a report of this format (for the reader tool and the tests). */
export const isReport = (x) => !!x && typeof x === 'object' && x.format === REPORT_FORMAT && Array.isArray(x.scenes);

/** The value at a dotted path of REPORT_KEYS in a report (`scenes[].x` reads the first scene's x): for the test that every documented key exists. */
export function keyValue(rep, path) {
  let cur = rep;
  for (const part of path.split('.')) {
    if (cur == null) return undefined;
    if (part.endsWith('[]')) { cur = cur[part.slice(0, -2)]; cur = Array.isArray(cur) ? cur[0] : undefined; } else cur = cur[part];
  }
  return cur;
}
