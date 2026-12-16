// The flight frame's leftovers part of tools/gpu-parity.mjs (GPU stage 5c): dev/gpu-parity.html's leftovers section (dev/gpu-leftovers-parity.js), its table printed and judged as
// PASS / FAIL lines, the card lost under a frame, and the pictures (the processor's on the left, the card's on the right). Returns true where anything failed.
//
//   node tools/gpu-parity.mjs leftovers                          every scene at 1x and 2x (the faded creature at 3x)
//   node tools/gpu-parity.mjs leftovers beltRocks jets           the scenes named (any part of the name)
//   node tools/gpu-parity.mjs leftovers --leftover-shots DIR     the pictures: DIR/<scene>.png (processor | card) at render scale 3 (device scale 3)
import fs from 'node:fs';
import path from 'node:path';
import { encodePng, decodePng } from './png.mjs';

const fmt = (x, d = 1) => (x == null ? '-' : x.toFixed(d));

export async function runLeftovers({ browser, base, page, want, scales, reps, shotsDir }) {
  let failed = false;
  const p = await page('/dev/gpu-parity.html');
  await p.waitForFunction(() => window.parityLeftoversReady, null, { timeout: 180000 });
  const names = await p.evaluate(() => window.parityLeftovers.SHOTS);
  const own = want.filter((w) => w !== 'leftovers');
  const only = own.length ? names.filter((n) => own.some((w) => n.toLowerCase().includes(w.toLowerCase()))) : null;
  const out = await p.evaluate((o) => window.parityLeftovers.run(o), { scales, reps, only });
  console.log(`\nthe flight frame's leftovers on the card: ${out.renderer || '-'} (${out.decision.path}${out.decision.softwareGpu ? ', a software one: the times are the processor standing in for a card' : ''})`);
  if (out.decision.path !== 'gpu') { console.log(`no GPU here: ${out.decision.reason}`); return true; }
  const cols = ['scene', 's', 'vs 5b same%', '<=2%', '<=8%', 'max', 'vs cpu <=8%', '5b vs cpu <=8%', 'syncs 5b', 'syncs now', 'rb 5b', 'rb now', 'rp 5b', 'rp now', 'ms cpu', 'ms 5b', 'ms now'];
  const rows = out.results.map((r) => { const b = r.trips.before, a = r.trips.after; return [r.shot, `${r.s}`, fmt(r.vsBefore.eqPct, 2), fmt(r.vsBefore.le2, 2), fmt(r.vsBefore.le8, 3), `${r.vsBefore.max}`, fmt(r.vsCpu.le8, 2), fmt(r.beforeVsCpu.le8, 2), `${b.syncs.length}`, `${a.syncs.length}`, `${b.readbacks}`, `${a.readbacks}`, `${b.readPixels ?? '-'}`, `${a.readPixels ?? '-'}`, fmt(r.ms.cpu), fmt(r.ms.before), fmt(r.ms.after)]; });
  const wid = cols.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r) => r.map((v, i) => (i === 0 ? v.padEnd(wid[i]) : v.padStart(wid[i]))).join('  ');
  console.log(line(cols));
  for (const r of rows) console.log(line(r));
  console.log('  vs 5b: the card\'s leftover frame against the same frame with the leftover on the processor (stage 5b); syncs: what brought the frame back (stats.gpuFrame.syncs), rb: readbacks, rp: readPixels calls');
  for (const r of out.results) {
    console.log(`  ${r.shot} ${r.s}x syncs before: [${r.trips.before.syncs.join(', ')}]  now: [${r.trips.after.syncs.join(', ')}]  on the card: ${JSON.stringify(r.trips.after.leftovers)}`);
    for (const [n, ok] of r.verdicts) { console.log(`${ok ? 'PASS' : 'FAIL'} ${r.shot} ${r.s}x: ${n}`); if (!ok) failed = true; }
  }
  const lost = await p.evaluate(() => window.parityLeftovers.lost());
  if (lost.skipped) console.log(`skipped: the card lost under a frame (${lost.skipped})`);
  else {
    const ok = lost.whileLost.eqPct >= 99.9 && lost.restored.le8 >= 97 && lost.restored.belt === 1;
    console.log(`${ok ? 'PASS' : 'FAIL'} lost: the frame asked for while the card is gone is the processor's (${fmt(lost.whileLost.eqPct, 2)}% the same as SOFTWARE's); restored, the haze on the card again (${fmt(lost.restored.le8, 2)}% within 8)`);
    failed ||= !ok;
  }
  await p.context().close();
  if (shotsDir) {
    fs.mkdirSync(shotsDir, { recursive: true });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 3 });
    const q = await ctx.newPage();
    await q.goto(`${base}/dev/gpu-parity.html`);
    await q.waitForFunction(() => window.parityLeftoversReady, null, { timeout: 180000 });
    for (const n of only || names) {
      for (const which of ['cpu', 'gpu']) {
        const id = await q.evaluate(([n, which]) => window.parityLeftovers.picture(n, 3, which, 1), [n, which]);
        const { w, h } = await q.evaluate((id) => window.parityLeftovers.showAlone(id), id);
        await q.screenshot({ path: path.join(shotsDir, `${which}-${n}.png`), clip: { x: 0, y: 0, width: w, height: h } });
      }
      const A = decodePng(fs.readFileSync(path.join(shotsDir, `cpu-${n}.png`))), B = decodePng(fs.readFileSync(path.join(shotsDir, `gpu-${n}.png`))), gap = 6, W = A.w + gap + B.w, data = new Uint8Array(W * A.h * 4).fill(24);
      for (let y = 0; y < A.h; y++) { data.set(A.data.subarray(y * A.w * 4, (y + 1) * A.w * 4), y * W * 4); data.set(B.data.subarray(y * B.w * 4, (y + 1) * B.w * 4), (y * W + A.w + gap) * 4); }
      fs.writeFileSync(path.join(shotsDir, `${n}.png`), encodePng({ w: W, h: A.h, data }));
    }
    await ctx.close();
    console.log(`pictures in ${shotsDir}`);
  }
  return failed;
}
