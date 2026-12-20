// The benchmark's own screen (src/bench/): a small panel over the scene while it runs (which scene, how far, the frame time now, how to cancel)
// and, when the tour is over, the table of results in the game's UI style: the pixel font, the panel, the HUD's colors. Drawn on the UI layer
// (the pilot wraps it in onPanel), controller first: the buttons it names are the pad's.
import { panel } from '../flight/panels.js';
import { W, H, rect, text, textWidth, heading, cutPx } from '../render/gfx.js';

const GREEN = [150, 240, 190], WHITE = [225, 235, 230], DIM = [110, 150, 130], AMBER = [240, 200, 120], BAD = [240, 120, 100];
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : '-');
/** The text of a number right-aligned to x. */
/** A card's name for the table, from the renderer string ("ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 (0x00002484) Direct3D11 vs_5_0 ps_5_0, D3D11)" -> "NVIDIA GeForce RTX 3070"); a software card is said so. */
export function cardName(s) {
  let t = String(s || '').trim();
  if (/swiftshader|llvmpipe|software/i.test(t)) return 'SOFTWARE RENDERER';
  const m = /^ANGLE \((.*)\)$/.exec(t);
  if (m) { const parts = m[1].split(','); t = (parts.length > 1 ? parts[1] : parts[0]).trim(); }
  t = t.replace(/\(0x[0-9a-f]+\)/gi, '').replace(/\s*(Direct3D\d*|OpenGL|Vulkan)\b.*$/i, '').replace(/\s+/g, ' ').trim();
  return t || 'UNKNOWN CARD';
}
const right = (ctx, s, x, y, c) => text(ctx, s, x - textWidth(s), y, c);
/** The short name of a scene on the table (the pixel font has no lower case: ids in capitals, a hyphen kept). */
export const rowName = (id) => String(id).toUpperCase();

/** The state the screen draws, from the live run: { phase, index, count, name, why, progress, ms, fps, report, saved, canFolder, error }. */
export function screenState(b) {
  const r = b.runner, spec = r.scene;
  return { phase: r.phase, index: r.index, count: r.count, name: spec ? spec.name : '', why: spec ? spec.why : '', progress: r.progress(performance.now()), ms: b.fps ? 1000 / b.fps : 0, fps: b.fps, report: b.report, saved: b.saved, canFolder: b.canShowFolder, error: b.error };
}

/** The running screen: a panel at the top left; the scene shows through everywhere else. */
export function drawRunning(ctx, s) {
  const w = 150, h = 50, x = 6, y = 6;
  panel(ctx, x, y, w, h, 0.78);
  heading(ctx, `BENCHMARK ${Math.min(s.count, s.index + 1)} OF ${s.count}`, x + 6, y + 5, GREEN);
  text(ctx, cutPx(s.name, w - 12), x + 6, y + 16, WHITE);
  const bw = w - 12;
  rect(ctx, [30, 50, 44], x + 6, y + 26, bw, 3, 1);
  rect(ctx, GREEN, x + 6, y + 26, Math.round(bw * Math.max(0, Math.min(1, s.progress))), 3, 1);
  const phase = s.phase === 'building' ? 'LOADING' : s.phase === 'warmup' ? 'WARMING UP' : s.phase === 'draining' ? 'FINISHING' : `${s.fps ? f1(s.ms) : '-'} MS  ${s.fps ? Math.round(s.fps) : '-'} FPS`;
  text(ctx, phase, x + 6, y + 32, AMBER);
  text(ctx, 'B OR START: CANCEL', x + 6, y + 40, DIM);
}

/** The loading screen of a scene being built: black with its name. */
export function drawLoading(ctx, s) {
  rect(ctx, [0, 0, 0], 0, 0, W, H, 1);
  text(ctx, cutPx(`LOADING ${s.name}`, W - 20), 10, H / 2 - 3, DIM);
}

/** The end: the table, one row a scene (mean, 95th and 99th percentile, worst, late frames, the card's own mean), the card, the file. */
export function drawResults(ctx, s) {
  rect(ctx, [0, 0, 0], 0, 0, W, H, 0.9);
  const rep = s.report, w = 308, x = Math.round((W - w) / 2);
  const rows = rep ? rep.scenes : [], h = 52 + rows.length * 8 + 24, y = Math.max(2, Math.round((H - h) / 2));
  panel(ctx, x, y, w, h, 0.95);
  heading(ctx, rep && rep.completed ? 'BENCHMARK RESULTS' : 'BENCHMARK CANCELLED', x + 8, y + 6, GREEN);
  if (rep) {
    const e = rep.env, card = cutPx(cardName(e.renderer).toUpperCase(), w - 16);
    text(ctx, card, x + 8, y + 17, WHITE);
    const sub = `${e.screen.w}X${e.screen.h}  SCALE ${e.renderScale}  ${rep.settings.preset}  CLOUDS ${String(rep.settings.all.clouds3d || '?').toUpperCase()}`;
    text(ctx, cutPx(sub, w - 16), x + 8, y + 25, DIM);
    const cols = { name: x + 8, mean: x + 134, p95: x + 164, p99: x + 194, worst: x + 226, late: x + 252, gpu: x + w - 8 };
    const hy = y + 35;
    text(ctx, 'SCENE', cols.name, hy, DIM); for (const [k, l] of [['mean', 'MEAN'], ['p95', 'P95'], ['p99', 'P99'], ['worst', 'WORST'], ['late', 'LATE'], ['gpu', 'GPU']]) right(ctx, l, cols[k], hy, DIM);
    rect(ctx, DIM, x + 6, hy + 7, w - 12, 1, 0.4);
    rows.forEach((r, i) => {
      const yy = hy + 10 + i * 8, ok = r.frame.n > 0, c = !ok ? DIM : r.frame.p99 > 33.4 ? BAD : r.frame.p99 > 17.7 ? AMBER : WHITE;
      text(ctx, cutPx(rowName(r.id), 120), cols.name, yy, ok ? GREEN : DIM);
      if (!ok) { text(ctx, (r.status || 'SKIPPED').toUpperCase(), cols.mean - 20, yy, DIM); return; }
      right(ctx, f1(r.frame.mean), cols.mean, yy, c); right(ctx, f1(r.frame.p95), cols.p95, yy, c); right(ctx, f1(r.frame.p99), cols.p99, yy, c); right(ctx, f1(r.frame.worst), cols.worst, yy, c);
      right(ctx, String(r.frame.over16), cols.late, yy, r.frame.over16 ? AMBER : DIM); right(ctx, r.gpu ? f1(r.gpu.mean) : '-', cols.gpu, yy, DIM);
    });
    const fy = hy + 12 + rows.length * 8;
    right(ctx, `ALL: ${f1(rep.summary.meanFrameMs)} MS  ${Math.round(rep.summary.fps)} FPS  ${rep.summary.over16} LATE`, x + w - 8, fy, WHITE);
    const where = s.saved ? (s.saved.ok ? (s.saved.where === 'file' ? 'SAVED: ' + s.saved.path : 'SAVED AS A DOWNLOAD: ' + s.saved.name) : 'COULD NOT SAVE THE REPORT') : rep.completed ? 'SAVING...' : 'NOT SAVED (CANCELLED)';
    text(ctx, cutPx(where.toUpperCase(), w - 16), x + 8, fy + 8, s.saved && !s.saved.ok ? BAD : DIM);
  }
  text(ctx, s.canFolder ? 'A: OPEN THE FOLDER    B OR START: DONE' : 'B OR START: DONE', x + 8, y + h - 9, AMBER);
}

/** The screen as it stands: the loading screen, the running panel, or the results. */
export function drawBench(ctx, s) {
  if (s.phase === 'done' || s.phase === 'cancelled') return drawResults(ctx, s);
  if (s.phase === 'building') drawLoading(ctx, s);
  return drawRunning(ctx, s);
}
