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
//   node tools/gpu-parity.mjs frame --frame-shots DIR     the pictures, CPU and GPU, at device scale 1 and 3, effects off and HIGH's on (docs/gpu-frame/: *_1x.png, *_high_3x.png, ...)
//   node tools/gpu-parity.mjs frame --z bytes             the frame holding depth as RGBA8 bytes (the fallback encoding) instead of floats
import fs from 'node:fs';
import path from 'node:path';

const fmt = (x, d = 1) => (x == null ? '-' : x.toFixed(d));

export async function runFrame({ browser, base, page, ready, want, reps, shotsDir, scales, zAsk }) {
  const passScale = scales[0] || 1;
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
    return [r.shot, `${r.s}`, r.fx, fmt(r.passes.le8, 2), fmt(r.frame.eqPct, 2), fmt(r.frame.le2, 2), fmt(r.frame.le8, 2), `${r.frame.max}`, fmt(r.frame.mae, 3), tf.tail == null ? '-' : tf.tail ? 'card' : 'cpu', `${tp.readPixels == null ? '-' : tp.readPixels / 2}/${tf.readbacks ?? '-'}`, `${tp.glUploads ?? '-'}/${tf.glUploads ?? '-'}`, `${tp.draws ?? '-'}/${tf.draws ?? '-'}`, `${tp.readPixels ?? '-'}/${tf.readPixels ?? '-'}`, fmt(r.ms.cpu), fmt(r.ms.passes), fmt(r.ms.frame)];
  });
  const wid = cols.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r) => r.map((v, i) => (i === 0 ? v.padEnd(wid[i]) : v.padStart(wid[i]))).join('  ');
  console.log(line(cols));
  for (const r of rows) console.log(line(r));
  console.log('  p/f: the card\'s passes each reading back (the stage before) / the one GPU frame. rb: readbacks a frame (a trip of colors and depths: two readPixels), up: texture and buffer uploads (GL calls), dc: draw calls and clears, rp: readPixels calls. tail: the frame ended on the card or the processor read it back once for the haze, shafts and depth of field.');
  // before (stage 5a's way: the post passes off, the haze, depth of field and the picture's effects the processor's) -> after (stage 5b), per frame with the effects on
  console.log('\nper frame with the effects on, stage 5a -> 5b: rb readbacks (a trip of colors and depths; +1 for the app\'s own read of the picture for bloom, FXAA, sharpening), up uploads (GL calls), dc draw calls and clears, rp readPixels calls, % within 8 levels of the processor');
  const bcols = ['shot', 's', 'fx', 'rb', 'up', 'dc', 'rp', '<=8%', 'tail'];
  const brows = out.results.filter((r) => r.trips.before).map((r) => {
    const b = r.trips.before, a = r.trips.frame, ap = r.appReads || {};
    const pair = (x, y) => `${x ?? '-'} -> ${y ?? '-'}`;
    return [r.shot, `${r.s}`, r.fx, pair((b.readbacks ?? 0) + (r.before.appReads || 0), a.readbacks), pair(b.glUploads, a.glUploads), pair(b.draws, a.draws), pair(b.readPixels, a.readPixels), pair(fmt(r.before.le8, 2), fmt(r.frame.le8, 2)), pair(r.before.tail ? 'card' : 'cpu', a.tail ? 'card' : 'cpu')];
  });
  const bw = bcols.map((h, i) => Math.max(h.length, ...brows.map((r) => r[i].length)));
  const bline = (r) => r.map((v, i) => (i === 0 ? v.padEnd(bw[i]) : v.padStart(bw[i]))).join('  ');
  console.log(bline(bcols));
  for (const r of brows) console.log(bline(r));
  for (const r of out.results) {
    const bad = r.verdicts.filter(([, ok]) => !ok).map(([n]) => n);
    if (bad.length) { failed = true; console.log(`FAIL ${r.shot} ${r.s}x effects ${r.fx}: ${bad.join('; ')}`); }
  }
  for (const r of out.results) if (r.trips.frame.syncs && r.trips.frame.syncs.length) console.log(`  readbacks in ${r.shot} ${r.s}x ${r.fx}: ${r.trips.frame.syncs.join(', ')}`);
  for (const r of out.results) if (r.frame.first) console.log(`  first >8 at ${r.shot} ${r.s}x ${r.fx}: pixel ${r.frame.first[0]},${r.frame.first[1]} cpu ${r.frame.first[2]} gpu ${r.frame.first[3]}`);
  // each effect's pass alone, and the depth snapshot and the film look
  const pp = await p.evaluate(([s]) => window.parityFrame.passParity(s), [passScale]);
  if (!pp.ok) { console.log(`FAIL the post passes: ${pp.why}`); failed = true; }
  else {
    console.log(`\neach post pass alone against post.js on the same picture and depth (render scale ${passScale}; share of pixels exactly the same, within 1, 2 and 8 levels; the largest difference; the share the pass changed; draw calls)`);
    const pc = ['picture', 'pass', 'same%', '<=1%', '<=2%', '<=8%', 'max', 'mae', 'changed%', 'dc'];
    const pr = pp.results.map((r) => [r.name, r.pass, fmt(r.eq, 2), fmt(r.le1, 2), fmt(r.le2, 2), fmt(r.le8, 2), `${r.max}`, fmt(r.mae, 3), fmt(r.changed, 1), `${r.draws}`]);
    const pw = pc.map((h, i) => Math.max(h.length, ...pr.map((r) => r[i].length)));
    const pl = (r) => r.map((v, i) => (i < 2 ? v.padEnd(pw[i]) : v.padStart(pw[i]))).join('  ');
    console.log(pl(pc));
    for (const r of pr) console.log(pl(r));
    for (const r of pp.results) if (r.le2 < 99 && r.changed > 0.5) { failed = true; console.log(`FAIL ${r.name} ${r.pass}: only ${fmt(r.le2, 2)}% within 2 levels of post.js`); }
  }
  for (const sc of [1, 2]) {
    const sp = await p.evaluate((k) => window.parityFrame.shadowParity(k), sc);
    if (!sp.ok) { console.log(`FAIL the ships' shadows: ${sp.why}`); failed = true; break; }
    const ok = sp.changedPct > 5 && sp.le1 >= 99.5;
    console.log(`${ok ? 'ok  ' : 'FAIL'} the ships' shadows on the card against the processor's (render scale ${sc}, two casts over a synthetic ground, ${fmt(sp.changedPct, 1)}% of the picture darkened): same ${fmt(sp.eq, 2)}%, <=1 ${fmt(sp.le1, 2)}%, <=8 ${fmt(sp.le8, 2)}%, max ${sp.max}`);
    failed ||= !ok;
  }
  const mbp = await p.evaluate(() => window.parityFrame.motionBlurParity());
  if (!mbp.ok) { console.log(`FAIL the motion blur: ${mbp.why}`); failed = true; }
  else {
    console.log("the motion blur's trail on the card against the app's canvas blend (two frames, then a cut):");
    for (const r of mbp.results) console.log(`  level ${r.level} ${r.frame.padEnd(8)} same ${fmt(r.eq, 2)}%  <=1 ${fmt(r.le1, 2)}%  <=2 ${fmt(r.le2, 2)}%  <=8 ${fmt(r.le8, 2)}%  max ${r.max}  mae ${fmt(r.mae, 3)}`);
    for (const r of mbp.results) if (r.le2 < 99) { failed = true; console.log(`FAIL motion blur level ${r.level} ${r.frame}: only ${fmt(r.le2, 2)}% within 2`); }
  }
  const ss = await p.evaluate(() => window.parityFrame.ssaaParity());
  if (!ss.ok) { console.log(`FAIL SSAA's downsample: ${ss.why}`); failed = true; }
  else {
    console.log("SSAA's downsample on the card against the browser's drawImage average (smoothing high):");
    for (const r of ss.results) console.log(`  ${r.name.padEnd(12)} ${r.from} -> ${r.to}  same ${fmt(r.eq, 2)}%  <=1 ${fmt(r.le1, 2)}%  <=2 ${fmt(r.le2, 2)}%  <=8 ${fmt(r.le8, 2)}%  max ${r.max}  mae ${fmt(r.mae, 3)}`);
    for (const r of ss.results) if (r.le8 < 97) { failed = true; console.log(`FAIL SSAA ${r.name} ${r.from} -> ${r.to}: only ${fmt(r.le8, 2)}% within 8`); }
  }
  const sn = await p.evaluate(() => window.parityFrame.snapshotCheck());
  console.log(`${sn.ok ? 'ok  ' : 'FAIL'} the world-depth snapshot: ${sn.ok ? `a copy made on the card, bit for bit the raster's depth (${sn.of} pixels, ${sn.readbacks} readbacks to make it)` : sn.why || `${sn.differ} of ${sn.of} depths differ`}`);
  failed ||= !sn.ok;
  const fp = await p.evaluate(() => window.parityFrame.filmParity());
  if (!fp.ok) { console.log(`FAIL the film look: ${fp.why}`); failed = true; }
  else {
    console.log('film look on the card against film.js drawPicture (the grain pinned to a constant), a screen of w x h, at each look and upscaling filter:');
    for (const r of fp.results) console.log(`  ${r.w}x${r.h} look ${r.look} ${r.filter.padEnd(6)} same ${fmt(r.eq, 2)}%  <=1 ${fmt(r.le1, 2)}%  <=2 ${fmt(r.le2, 2)}%  <=8 ${fmt(r.le8, 2)}%  max ${r.max}  mae ${fmt(r.mae, 3)}`);
    for (const r of fp.results) if (r.le8 < 97) { failed = true; console.log(`FAIL film look ${r.w}x${r.h} look ${r.look} ${r.filter}: only ${fmt(r.le8, 2)}% within 8`); }
  }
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
      // (the effects off, and the HIGH preset's on: the haze, light shafts, depth of field, bloom, FXAA, sharpening and a palette, the card's frame against the processor's)
      for (const [lv, tag] of [['off', ''], ['high', '_high']]) for (const n of todo) {
        const id = await q2.evaluate(([n, k, lv]) => window.parityFrame.pair(n, k, 1, lv), [n, k, lv]);
        await q2.locator(`#${id}`).screenshot({ path: path.join(shotsDir, `${n}${tag}_${k}x.png`) });
      }
      await ctx.close();
    }
    console.log(`pictures in ${shotsDir}`);
  }
  return failed;
}
