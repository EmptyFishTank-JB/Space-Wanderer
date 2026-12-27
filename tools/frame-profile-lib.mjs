// The processor's share of a settled frame, measured: a CPU profile of the page's main thread (Chrome's DevTools protocol) over a few frames, its self time summed by function. For the shot tools'
// --profile (planet-shots.mjs, terrain-river-shots.mjs). The card's own work runs in the GPU process and is not in it: what is left is the game's JavaScript a frame.
/**
 * Profile n frames of a Playwright page: { frames, jsMsPerFrame (samples' time in the page's scripts, a frame), top: [{ fn, ms (a frame) }], callers (focus, a regular expression of files: the call
 * chains into them, from the frame's own callback to the first function of theirs, by time: [{ chain, ms }]) }.
 */
export async function profileFrames(page, n = 4, top = 15, focus = null) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
  await cdp.send('Profiler.start');
  const t0 = await page.evaluate((n) => new Promise((ok) => { let k = 0; const t = performance.now(); const tick = () => { if (++k >= n) ok(performance.now() - t); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); }), n);
  const { profile } = await cdp.send('Profiler.stop');
  await cdp.detach().catch(() => {});
  const byId = new Map(profile.nodes.map((q) => [q.id, q])), self = new Map();
  const dts = profile.timeDeltas;
  profile.samples.forEach((id, i) => { const dt = (dts[i + 1] ?? dts[i] ?? 0) / 1000; self.set(id, (self.get(id) || 0) + dt); });
  const fns = new Map();
  let js = 0;
  for (const [id, ms] of self) {
    const q = byId.get(id), cf = q.callFrame, url = cf.url || '';
    if (!url || /^(\(|chrome|extensions)/.test(cf.functionName) && !url) continue;
    js += ms;
    const key = `${cf.functionName || '(anonymous)'} ${url.replace(/^https?:\/\/[^/]+\//, '')}:${cf.lineNumber + 1}`;
    fns.set(key, (fns.get(key) || 0) + ms);
  }
  let callers;
  if (focus) {
    const parent = new Map(); for (const q of profile.nodes) for (const c of q.children || []) parent.set(c, q.id);
    const chains = new Map(), name = (q) => `${q.callFrame.functionName || '(anonymous)'} ${(q.callFrame.url || '').replace(/^https?:\/\/[^/]+\//, '')}:${q.callFrame.lineNumber + 1}`;
    for (const [id, ms] of self) {
      const st = []; for (let c = id; c !== undefined; c = parent.get(c)) st.push(byId.get(c));
      const i = st.findLastIndex((q) => focus.test(q.callFrame.url || ''));
      if (i < 0) continue;
      const chain = st.slice(i, i + 9).filter((q) => q.callFrame.url).map(name).reverse().join(' > ');
      chains.set(chain, (chains.get(chain) || 0) + ms);
    }
    callers = [...chains].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([chain, ms]) => ({ chain, ms: +(ms / n).toFixed(2) }));
  }
  return { callers, frames: n, wallMs: +(t0 / n).toFixed(1), jsMsPerFrame: +(js / n).toFixed(2), top: [...fns].sort((a, b) => b[1] - a[1]).slice(0, top).map(([k, ms]) => ({ fn: k, ms: +(ms / n).toFixed(2) })) };
}
