// A gas giant's air and its lightning on the card (GPU stage 5d), the giantair part of tools/gpu-parity.mjs: dev/gpu-parity.html's giantair section (dev/gpu-giantair-parity.js), its
// table printed and judged as PASS / FAIL lines, the card lost under a frame in the air, and the pictures (the processor's on the left, the card's on the right). Returns true where anything failed.
//
//   node tools/gpu-parity.mjs giantair                          every scene at 1x and 2x
//   node tools/gpu-parity.mjs giantair airFlash airShip         the scenes named (any part of the name)
//   node tools/gpu-parity.mjs giantair --giantair-shots DIR     the pictures: DIR/<scene>.png (processor | card) at render scale 3 (device scale 3)
// The frame times are SwiftShader's (the processor standing in for a card): they say how the work is spread, not how a real card does.
import fs from 'node:fs';
import path from 'node:path';
import { encodePng, decodePng } from './png.mjs';

const f2 = (x) => x.toFixed(1);
const fmt = (x, d = 1) => (x == null ? '-' : x.toFixed(d));

export async function runGiantAir({ browser, base, page, want, scales, reps, shotsDir }) {
  let failed = false;
  const p = await page('/dev/gpu-parity.html');
  await p.waitForFunction(() => window.parityGiantAirReady, null, { timeout: 240000 });
  const names = await p.evaluate(() => window.parityGiantAir.SHOTS);
  const own = want.filter((w) => w !== 'giantair');
  const only = own.length ? names.filter((n) => own.some((w) => n.toLowerCase().includes(w.toLowerCase()))) : null;
  const out = await p.evaluate((o) => window.parityGiantAir.run(o), { scales, reps, only });
  console.log(`\na gas giant's air and its lightning on the card: ${out.renderer || '-'} (${out.decision.path}${out.decision.softwareGpu ? ', a software one: the times are the processor standing in for a card' : ''})`);
  if (out.decision.path !== 'gpu') { console.log(`no GPU here: ${out.decision.reason}`); return true; }
  const cols = ['scene', 's', 'same%', '<=2%', '<=8%', '<=24%', 'max', 'mean cpu', 'mean card', 'syncs 5c', 'syncs now', 'rb 5c', 'rb now', 'rp now', 'ms cpu', 'ms 5c', 'ms now'];
  const rows = out.results.map((r) => { const b = r.trips.before, a = r.trips.after; return [r.shot, `${r.s}`, fmt(r.vsCpu.eqPct, 1), fmt(r.vsCpu.le2, 1), fmt(r.vsCpu.le8, 2), fmt(r.vsCpu.le24, 2), `${r.vsCpu.max}`, r.vsCpu.meanA.map(Math.round).join(','), r.vsCpu.meanB.map(Math.round).join(','), `${b.syncs.length}${b.tail ? '' : '*'}`, `${a.syncs.length}`, `${b.readbacks}`, `${a.readbacks}`, `${a.readPixels}`, fmt(r.ms.cpu), fmt(r.ms.before), fmt(r.ms.after)]; });
  const wid = cols.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r) => r.map((v, i) => (i === 0 ? v.padEnd(wid[i]) : v.padStart(wid[i]))).join('  ');
  console.log(line(cols));
  for (const r of rows) console.log(line(r));
  // (GPU stage 5f: the hulls lit by the air pixel by pixel, against stage 5e's frame (the air on the card, one sample a hull))
  const hr = out.results.filter((r) => r.hull);
  if (hr.length) {
    console.log('\nthe hulls lit by the air pixel by pixel (GPU stage 5f), against the same frame with one sample a hull (post.airLight false); the models pass in ms (SwiftShader: a processor standing in for a card)');
    for (const r of hr) {
      const h = r.hull, f = (x, d = 3) => (x == null ? '-' : x.toFixed(d));
      if (h.px < 20) { console.log(`  ${r.shot} ${r.s}x: no hull found (${h.px} px)`); continue; }
      console.log(`  ${r.shot} ${r.s}x: hull ${h.px} px in ${h.box}; ratio to one sample: mean ${f(h.ratioMean)} sd ${f(h.ratioSd)} p10 ${f(h.ratioP10, 2)} p90 ${f(h.ratioP90, 2)}; top third ${f(h.top)} bottom ${f(h.bottom)} left ${f(h.left)} right ${f(h.right)}; differs from the one-sample frame in ${f(r.vsPre.differPct, 2)}% of the picture (max ${r.vsPre.max}); models pass ${f(r.ms.preModels, 1)} ms -> ${f(r.ms.afterModels, 1)} ms; frame ${f(r.ms.pre, 1)} -> ${f(r.ms.after, 1)} ms`);
      if (h.flash) console.log(`    flash on the hull: +${f(h.flash.mean, 1)} levels in all over ${h.flash.changedPx} pixels (up to +${f(h.flash.max, 0)}); the per-pixel light adds ${f(h.flash.extra, 1)} to the one sample's, the half toward the bolt ${f(h.flash.extraLeft, 1)}, the other ${f(h.flash.extraRight, 1)}`);
    }
    const fo = await p.evaluate(() => window.parityGiantAir.falloff(1));
    console.log(`  the flash's falloff on the hull (airHullFlash, ${fo.px} px, the bolt struck at a distance of its own; the light it adds to the hull, in levels of luma): ` + fo.rows.map((r) => `${r.dist} km: per pixel +${f2(r.after)} / one sample +${f2(r.pre)}`).join('; '));
    const dec = fo.rows.every((r, i) => !i || fo.rows[i - 1].after - r.after > -0.3) && fo.rows[0].after > fo.rows[fo.rows.length - 1].after + 1;
    console.log(`${dec ? 'PASS' : 'FAIL'} the flash on the hull falls with the bolt's distance (per pixel ${fo.rows.map((r) => f2(r.after)).join(' > ')})`);
    failed ||= !dec;
  }
  console.log('  vs cpu: the card\'s frame against the processor\'s own, level by level (the card marches the same volume; the rays\' first-step jitter and the pixel\'s own rays differ); syncs 5c / now: what brought the frame back (stats.gpuFrame.syncs;');
  console.log('  * the frame never reached the card at all before the air: it ended on the processor, so no sync is counted); rb: readbacks, rp: readPixels calls');
  for (const r of out.results) {
    console.log(`  ${r.shot} ${r.s}x syncs before: [${r.trips.before.syncs.join(', ')}] (tail on the card: ${r.trips.before.tail})  now: [${r.trips.after.syncs.join(', ')}]  on the card: ${JSON.stringify(r.trips.after.leftovers)}`);
    for (const [n, ok] of r.verdicts) { console.log(`${ok ? 'PASS' : 'FAIL'} ${r.shot} ${r.s}x: ${n}`); if (!ok) failed = true; }
  }
  const lost = await p.evaluate(() => window.parityGiantAir.lost());
  if (lost.skipped) console.log(`skipped: the card lost under a frame (${lost.skipped})`);
  else {
    const ok = lost.whileLost.eqPct >= 99.9 && lost.restored.le24 >= 90 && lost.restored.airCard;
    console.log(`${ok ? 'PASS' : 'FAIL'} lost: the frame asked for while the card is gone is the processor's (${fmt(lost.whileLost.eqPct, 2)}% the same as SOFTWARE's); restored, the air on the card again (${fmt(lost.restored.le24, 2)}% within 24)`);
    failed ||= !ok;
  }
  await p.context().close();
  if (shotsDir) {
    fs.mkdirSync(shotsDir, { recursive: true });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 3 });
    const q = await ctx.newPage();
    await q.goto(`${base}/dev/gpu-parity.html`);
    await q.waitForFunction(() => window.parityGiantAirReady, null, { timeout: 240000 });
    for (const n of only || names) {
      for (const which of ['cpu', 'pre', 'gpu']) {
        const id = await q.evaluate(([n, which]) => window.parityGiantAir.picture(n, 3, which, 1), [n, which]);
        const { w, h } = await q.evaluate((id) => window.parityGiantAir.showAlone(id), id);
        await q.screenshot({ path: path.join(shotsDir, `${which}-${n}.png`), clip: { x: 0, y: 0, width: w, height: h } });
      }
      const A = decodePng(fs.readFileSync(path.join(shotsDir, `cpu-${n}.png`))), B = decodePng(fs.readFileSync(path.join(shotsDir, `gpu-${n}.png`))), gap = 6, W = A.w + gap + B.w, data = new Uint8Array(W * A.h * 4).fill(24);
      for (let y = 0; y < A.h; y++) { data.set(A.data.subarray(y * A.w * 4, (y + 1) * A.w * 4), y * W * 4); data.set(B.data.subarray(y * B.w * 4, (y + 1) * B.w * 4), (y * W + A.w + gap) * 4); }
      fs.writeFileSync(path.join(shotsDir, `${n}.png`), encodePng({ w: W, h: A.h, data }));
      // (and the card's frame before the per-pixel light (stage 5e's) beside the card's after it)
      const Pp = decodePng(fs.readFileSync(path.join(shotsDir, `pre-${n}.png`))), W2 = Pp.w + gap + B.w, d2 = new Uint8Array(W2 * Pp.h * 4).fill(24);
      for (let y = 0; y < Pp.h; y++) { d2.set(Pp.data.subarray(y * Pp.w * 4, (y + 1) * Pp.w * 4), y * W2 * 4); d2.set(B.data.subarray(y * B.w * 4, (y + 1) * B.w * 4), (y * W2 + Pp.w + gap) * 4); }
      fs.writeFileSync(path.join(shotsDir, `before-after-${n}.png`), encodePng({ w: W2, h: Pp.h, data: d2 }));
    }
    await ctx.close();
    console.log(`pictures in ${shotsDir}`);
  }
  return failed;
}
