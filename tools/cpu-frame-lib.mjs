// The pure parts of tools/cpu-frame.mjs (no browser): frame-time statistics, the garbage collector's events from a CDP trace, the top functions by self time from a
// V8 .cpuprofile (the frame callback only, the card-waiting calls left out), and the top allocation sites from a HeapProfiler sampling profile.

const q = (s, k) => (s.length ? s[Math.min(s.length - 1, Math.floor(k * s.length))] : 0);

/** JS ms per frame -> { n, median, p90, p99, worst, mean, over16, fps } (at: each frame's start, ms, for the rate). */
export function frameStatsOf(js, at = []) {
  const s = [...js].sort((a, b) => a - b), n = s.length;
  const fps = at.length > 1 ? (at.length - 1) / ((at[at.length - 1] - at[0]) / 1000) : 0;
  return { n, median: q(s, 0.5), p90: q(s, 0.9), p99: q(s, 0.99), worst: n ? s[n - 1] : 0, mean: n ? s.reduce((a, b) => a + b, 0) / n : 0, over16: s.filter((x) => x > 16.7).length, fps };
}

/**
 * The collector's work from trace events (devtools.timeline's MinorGC and MajorGC, each with its duration and the heap used before and after):
 * { minor, major, pauseMs, worstMs, mbps (bytes the program allocated between collections, per second), seconds }.
 */
export function gcStatsOf(events, seconds) {
  const gcs = events.filter((e) => (e.name === 'MinorGC' || e.name === 'MajorGC') && (e.ph === 'X' || e.ph === 'B' || e.ph === 'E')).sort((a, b) => a.ts - b.ts);
  let minor = 0, major = 0, pause = 0, worst = 0, allocated = 0, prevAfter = null;
  const open = new Map();
  for (const e of gcs) {
    let dur = null, a = e.args || {};
    if (e.ph === 'X') dur = (e.dur || 0) / 1000;
    else if (e.ph === 'B') { open.set(e.name + e.tid, e); continue; }
    else { const b = open.get(e.name + e.tid); if (!b) continue; open.delete(e.name + e.tid); dur = (e.ts - b.ts) / 1000; a = { ...(b.args || {}), ...a }; }
    if (e.name === 'MinorGC') minor++; else major++;
    pause += dur; worst = Math.max(worst, dur);
    const before = a.usedHeapSizeBefore, after = a.usedHeapSizeAfter;
    if (before != null && prevAfter != null && before > prevAfter) allocated += before - prevAfter;
    if (after != null) prevAfter = after;
  }
  return { minor, major, pauseMs: pause, worstMs: worst, mbps: seconds > 0 ? allocated / 1048576 / seconds : 0, seconds };
}

const WAIT = /^(drawImage|getError|finish|readPixels|getImageData|getSyncParameter|clientWaitSync|\(program\)|\(idle\)|\(garbage collector\))$/;
const keyOf = (c) => `${c.functionName || '(anon)'} ${c.url.replace(/^.*\/src\//, 'src/').replace(/^https?:\/\/[^/]+\//, '')}:${c.lineNumber + 1}`;

/** The top functions by self time inside the game's frame callback (src/render/app.js frame()), the card-waiting calls left out; also the collector's own share. */
export function selfTop(p, top = 30) {
  const byId = new Map(p.nodes.map((n) => [n.id, n])), parent = new Map();
  for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const inFrame = new Map();
  const isIn = (id) => {
    if (inFrame.has(id)) return inFrame.get(id);
    const n = byId.get(id), c = n.callFrame;
    const v = (c.functionName === 'frame' && /render\/app\.js/.test(c.url)) || (parent.has(id) ? isIn(parent.get(id)) : false);
    inFrame.set(id, v); return v;
  };
  const self = new Map(); let total = 0, gc = 0;
  for (let i = 0; i < p.samples.length; i++) {
    const n = byId.get(p.samples[i]), dt = p.timeDeltas[i] || 0, f = n.callFrame.functionName;
    if (f === '(garbage collector)') { gc += dt; continue; }
    if (WAIT.test(f) || !isIn(n.id)) continue;
    total += dt; const k = keyOf(n.callFrame); self.set(k, (self.get(k) || 0) + dt);
  }
  return { totalMs: total / 1000, gcMs: gc / 1000, top: [...self].sort((a, b) => b[1] - a[1]).slice(0, top).map(([key, us]) => ({ key, ms: us / 1000, pct: total ? (100 * us) / total : 0 })) };
}

/** The top allocation sites (self bytes, the function that allocated) of a sampling heap profile, per second: { mbps, top: [{ key, kbps }] }. */
export function allocTop(heap, seconds, top = 15) {
  const by = new Map(); let total = 0;
  const walk = (n) => { const b = n.selfSize || 0; if (b) { total += b; const k = keyOf(n.callFrame); by.set(k, (by.get(k) || 0) + b); } for (const c of n.children || []) walk(c); };
  if (heap && heap.head) walk(heap.head);
  const s = seconds > 0 ? seconds : 1;
  return { mbps: total / 1048576 / s, top: [...by].sort((a, b) => b[1] - a[1]).slice(0, top).map(([key, b]) => ({ key, kbps: b / 1024 / s })) };
}
