// The in-game benchmark's statistics (src/bench/): frame-time summaries. Pure (no DOM, no engine), so the report's
// numbers are testable and the same on every machine.
//
// A "frame time" is the wall-clock gap between two frames the game presented (milliseconds). On a screen with vsync it
// is capped by the screen's rate, so the report also keeps the frame's own cost (the draw call's time on the processor)
// and, where the card has timer queries, the card's time for the frame: those say how much room there is under the cap.

/** The budget a 60 Hz frame has (ms), and the slack a frame may overshoot it by before it counts as late (vsync jitter: a 60 Hz screen's gaps wander by a fraction of a millisecond). */
export const BUDGET_MS = 16.7, SLACK_MS = 1.0;

const r2 = (x) => Math.round(x * 100) / 100;

/** The p-th percentile (0..100) of an ascending list, nearest-rank: the smallest value with at least p percent of the list at or below it. Empty list: 0. */
export function percentile(sorted, p) {
  const n = sorted.length;
  if (!n) return 0;
  const k = Math.min(n, Math.max(1, Math.ceil((p / 100) * n)));
  return sorted[k - 1];
}

/**
 * Summary of a list of times (ms): { n, mean, median, p95, p99, worst, over16, fps }. over16: how many are over BUDGET_MS plus
 * the slack (`budget` and `slack` set them). fps: 1000 over the mean. All rounded to 0.01. Non-finite entries are left out.
 */
export function frameStats(times, { budget = BUDGET_MS, slack = SLACK_MS } = {}) {
  const t = Array.from(times || [], Number).filter((x) => Number.isFinite(x) && x >= 0).sort((a, b) => a - b), n = t.length;
  if (!n) return { n: 0, mean: 0, median: 0, p95: 0, p99: 0, worst: 0, over16: 0, fps: 0 };
  let sum = 0, over = 0;
  for (const x of t) { sum += x; if (x > budget + slack) over++; }
  const mean = sum / n, med = n % 2 ? t[(n - 1) / 2] : (t[n / 2 - 1] + t[n / 2]) / 2;
  return { n, mean: r2(mean), median: r2(med), p95: r2(percentile(t, 95)), p99: r2(percentile(t, 99)), worst: r2(t[n - 1]), over16: over, fps: mean > 0 ? r2(1000 / mean) : 0 };
}

/** The mean of the numbers in a list (null where there are none): the card's timings come back for some frames and not others. */
export function meanOf(list) {
  const t = Array.from(list || [], Number).filter(Number.isFinite);
  return t.length ? r2(t.reduce((a, b) => a + b, 0) / t.length) : null;
}
