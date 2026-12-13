// The whole frame's part of tools/gpu-parity.mjs: dev/gpu-parity.html's frame section (dev/gpu-frame-parity.js) run in the page the
// tool opened: each case (a station approach, Saturn with its rings, Earth from orbit, a feeding black hole, the hangar, a dogfight)
// drawn by the processor, by the card's passes each reading their box back, and as the one GPU frame, with the post effects off and
// all on, at render scales 1 and 2; the match against the processor's frame, what each way does to the card (draw calls, uploads,
// readbacks) and the times; the palette and dither alone, exact against the processor's pass; the card lost under a frame.
// Returns true where anything failed.
//
//   node tools/gpu-parity.mjs frame                       every case at 1x and 2x, effects off and on
//   node tools/gpu-parity.mjs frame hangar dogfight       the cases named (any part of the name)
//   node tools/gpu-parity.mjs frame --frame-scales 1,2    the scales (1,2)
//   node tools/gpu-parity.mjs frame --frame-shots DIR     the pictures, CPU and GPU, at device scale 1 and 3 (docs/gpu-frame/)
//   node tools/gpu-parity.mjs frame --z bytes             the frame holding depth as RGBA8 bytes (the fallback encoding) instead of floats
import fs from 'node:fs';
import path from 'node:path';

const fmt = (x, d = 1) => (x == null ? '-' : x.toFixed(d));

export async function runFrame({ browser, base, page, ready, want, reps, shotsDir, scales, zAsk }) {
  let failed = false;
  const p = await page(`/dev/gpu-parity.html${zAsk ? `?gpuz=${zAsk}` : ''}`);
  await ready(p);
  await p.waitForFunction(() => window.parityFrameReady, null, { timeout: 120000 });
  const names = await p.evaluate(() => window.parityFrame.SHOTS);
  const own = want.filter((w) => w !== 'frame');
  const only = own.length ? names.filter((n) => own.some((w) => n.toLowerCase().includes(w.toLowerCase()))) : null;
  const out = await p.evaluate((o) => window.parityFrame.run(o), { scales, reps, only });
  console.log(`\nthe whole frame on the card: ${out.renderer || '-'} (${out.decision.path}${out.decision.softwareGpu ? ', a software one' : ''}), depth held as ${out.zMode}`);
  if (out.decision.path !== 'gpu') { console.log(`no GPU here: ${out.decision.reason}`); return true; }
  const cols = ['shot', 's', 'fx', 'passes<=8%', 'frame same%', '<=2%', '<=8%', 'max', 'mae', 'tail', 'rb p/f', 'up p/f', 'dc p/f', 'rp p/f', 'ms cpu', 'ms passes', 'ms frame'];
  const rows = out.results.map((r) => {
    const tp = r.trips.passes, tf = r.trips.frame;
    return [r.shot, `${r.s}`, r.on ? 'on' : 'off', fmt(r.passes.le8, 2), fmt(r.frame.eqPct, 2), fmt(r.frame.le2, 2), fmt(r.frame.le8, 2), `${r.frame.max}`, fmt(r.frame.mae, 3), tf.tail == null ? '-' : tf.tail ? 'card' : 'cpu', `${tp.readPixels == null ? '-' : tp.readPixels / 2}/${tf.readbacks ?? '-'}`, `${tp.glUploads ?? '-'}/${tf.glUploads ?? '-'}`, `${tp.draws ?? '-'}/${tf.draws ?? '-'}`, `${tp.readPixels ?? '-'}/${tf.readPixels ?? '-'}`, fmt(r.ms.cpu), fmt(r.ms.passes), fmt(r.ms.frame)];
  });
  const wid = cols.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r) => r.map((v, i) => (i === 0 ? v.padEnd(wid[i]) : v.padStart(wid[i]))).join('  ');
  console.log(line(cols));
  for (const r of rows) console.log(line(r));
  console.log('  p/f: the card\'s passes each reading back (the stage before) / the one GPU frame. rb: readbacks a frame (a trip of colors and depths: two readPixels), up: texture and buffer uploads (GL calls), dc: draw calls and clears, rp: readPixels calls. tail: the frame ended on the card or the processor read it back once for the haze, shafts and depth of field.');
  for (const r of out.results) {
    const bad = r.verdicts.filter(([, ok]) => !ok).map(([n]) => n);
    if (bad.length) { failed = true; console.log(`FAIL ${r.shot} ${r.s}x ${r.on ? 'effects on' : 'effects off'}: ${bad.join('; ')}`); }
  }
  for (const r of out.results) if (r.trips.frame.syncs && r.trips.frame.syncs.length) console.log(`  readbacks in ${r.shot} ${r.s}x ${r.on ? 'on' : 'off'}: ${r.trips.frame.syncs.join(', ')}`);
  for (const r of out.results) if (r.frame.first) console.log(`  first >8 at ${r.shot} ${r.s}x ${r.on ? 'on' : 'off'}: pixel ${r.frame.first[0]},${r.frame.first[1]} cpu ${r.frame.first[2]} gpu ${r.frame.first[3]}`);
  // the palette and the dither, alone
  const q = await p.evaluate(() => window.parityFrame.quantExact());
  const worst = q.results ? q.results.reduce((m, r) => Math.max(m, r.differ), 0) : -1;
  console.log(`${q.ok ? 'ok  ' : 'FAIL'} the palette and dither on the card against the processor's pass, ${q.results ? q.results.length : 0} palette and dither pairs over a picture of every shade: ${q.results ? `${worst} pixel bytes differ at most (of ${q.results[0].of})` : q.why}`);
  failed ||= !q.ok;
  const lost = await p.evaluate(() => window.parityFrame.lost());
  if (lost.skipped) console.log(`skipped: the card lost under a frame (${lost.skipped})`);
  else {
    const lostOk = lost.whileLost.eqPct >= 99.9 && lost.restored.le8 >= 98 && lost.restored.tail === true;
    console.log(`${lostOk ? 'ok  ' : 'FAIL'} the card lost: the frame asked for while it's gone is the processor's (${fmt(lost.whileLost.eqPct, 2)}% the same as SOFTWARE's); restored, the one GPU frame again (${fmt(lost.restored.le8, 2)}% within 8, ended on the card: ${lost.restored.tail}, readbacks ${lost.restored.readbacks})`);
    failed ||= !lostOk;
  }
  await p.context().close();

  if (shotsDir) {
    fs.mkdirSync(shotsDir, { recursive: true });
    // CPU and GPU of each shot: device scale 1 with the picture at render scale 1, and device scale 3 with the picture at render scale 3 (a pixel of it a device pixel)
    const todo = (only || ['stationApproach', 'saturnRings', 'earthOrbit']).filter((n) => names.includes(n));
    for (const k of [1, 3]) {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: k });
      const q2 = await ctx.newPage();
      await q2.goto(`${base}/dev/gpu-parity.html${zAsk ? `?gpuz=${zAsk}` : ''}`);
      await q2.waitForFunction(() => window.parityFrameReady, null, { timeout: 120000 });
      for (const n of todo) {
        const id = await q2.evaluate(([n, k]) => window.parityFrame.pair(n, k, 1, false), [n, k]);
        await q2.locator(`#${id}`).screenshot({ path: path.join(shotsDir, `${n}_${k}x.png`) });
      }
      await ctx.close();
    }
    console.log(`pictures in ${shotsDir}`);
  }
  return failed;
}
