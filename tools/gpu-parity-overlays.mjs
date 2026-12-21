// The flight frame's remaining overlays part of tools/gpu-parity.mjs (GPU stage 5e): dev/gpu-parity.html's overlays section (dev/gpu-overlays-parity.js), its table printed and judged as PASS / FAIL lines, the depth check
// of a hidden streak, the card lost under a frame, and the pictures (the processor's on the left, the frame before in the middle, the card's on the right). Returns true where anything failed.
//
//   node tools/gpu-parity.mjs overlays                          every scene at 1x and 2x
//   node tools/gpu-parity.mjs overlays ovStreaks ovBeams        the scenes named (any part of the name)
//   node tools/gpu-parity.mjs overlays --overlay-shots DIR      the pictures: DIR/<scene>.png at render scale 3 (device scale 3)
import fs from 'node:fs';
import path from 'node:path';
import { encodePng, decodePng } from './png.mjs';

const fmt = (x, d = 1) => (x == null ? '-' : x.toFixed(d));

export async function runOverlays({ browser, base, page, want, scales, reps, shotsDir }) {
  let failed = false;
  const p = await page('/dev/gpu-parity.html');
  await p.waitForFunction(() => window.parityOverlaysReady, null, { timeout: 180000 });
  const names = await p.evaluate(() => window.parityOverlays.SHOTS);
  const own = want.filter((w) => w !== 'overlays');
  const only = own.length ? names.filter((n) => own.some((w) => n.toLowerCase().includes(w.toLowerCase()))) : null;
  const out = await p.evaluate((o) => window.parityOverlays.run(o), { scales, reps, only });
  console.log(`\nthe flight frame's overlays on the card: ${out.renderer || '-'} (${out.decision.path}${out.decision.softwareGpu ? ', a software one: the times are the processor standing in for a card' : ''})`);
  if (out.decision.path !== 'gpu') { console.log(`no GPU here: ${out.decision.reason}`); return true; }
  const cols = ['scene', 's', 'vs cpu <=8%', 'cpu5d <=8%', 'vs 5d <=8%', 'max', 'syncs 5d', 'syncs now', 'rb', 'rp', 'KB 5d', 'KB now', 'proc ms 5d', 'proc ms now', 'ms cpu', 'ms 5d', 'ms now'];
  const rows = out.results.map((r) => { const b = r.trips.before, a = r.trips.after; return [r.shot, `${r.s}`, fmt(r.vsCpu.le8, 2), fmt(r.beforeVsCpu.le8, 2), fmt(r.vsBefore.le8, 2), `${r.vsBefore.max}`, `${b.syncs.length}`, `${a.syncs.length}`, `${a.readbacks}`, `${a.readPixels ?? '-'}`, fmt(r.kb.before), fmt(r.kb.after), fmt(r.proc.before, 2), fmt(r.proc.after, 2), fmt(r.ms.cpu), fmt(r.ms.before), fmt(r.ms.after)]; });
  const wid = cols.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r) => r.map((v, i) => (i === 0 ? v.padEnd(wid[i]) : v.padStart(wid[i]))).join('  ');
  console.log(line(cols));
  for (const r of rows) console.log(line(r));
  console.log('  KB: bytes sent to the card in a frame (texImage, texSubImage, bufferData); proc ms: the processor\'s own time in the layers (opaque, blend, particle records) and the overlays (canvases, records); ms: the whole frame (SwiftShader: the processor standing in for a card)');
  for (const r of out.results) {
    console.log(`  ${r.shot} ${r.s}x syncs 5d: [${r.trips.before.syncs.join(', ')}]  now: [${r.trips.after.syncs.join(', ')}]  overlays: ${JSON.stringify(r.trips.after.overlays)}  fx: ${JSON.stringify(r.trips.after.fx)}  fauna: ${r.trips.after.leftovers && r.trips.after.leftovers.fauna}  canvases 5d: ${r.trips.before.overlays && r.trips.before.overlays.canvases}`);
    for (const [n, ok] of r.verdicts) { console.log(`${ok ? 'PASS' : 'FAIL'} ${r.shot} ${r.s}x: ${n}`); if (!ok) failed = true; }
  }
  const hid = await p.evaluate(() => window.parityOverlays.hiddenStreak(1));
  if (hid.skipped) console.log(`skipped: the hidden streak (${hid.skipped})`);
  else { const ok = hid.behind <= 3 && hid.beside > 12; console.log(`${ok ? 'PASS' : 'FAIL'} depth: a ship in gravitational cruise 400 km behind the station's hull at (${hid.at}) shows ${hid.behind.toFixed(0)} pixels of streak over it; the same ship beside the hull shows ${hid.beside.toFixed(0)}`); failed ||= !ok; }
  const lost = await p.evaluate(() => window.parityOverlays.lost());
  if (lost.skipped) console.log(`skipped: the card lost under a frame (${lost.skipped})`);
  else {
    const ok = lost.whileLost.eqPct >= 99.9 && lost.restored.le8 >= 90 && lost.restored.streaks >= 8;
    console.log(`${ok ? 'PASS' : 'FAIL'} lost: the frame asked for while the card is gone is the processor's (${fmt(lost.whileLost.eqPct, 2)}% the same as SOFTWARE's); restored, the streaks on the card again (${fmt(lost.restored.le8, 2)}% within 8, ${lost.restored.streaks} streaks)`);
    failed ||= !ok;
  }
  await p.context().close();
  if (shotsDir) {
    fs.mkdirSync(shotsDir, { recursive: true });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 3 });
    const q = await ctx.newPage();
    await q.goto(`${base}/dev/gpu-parity.html`);
    await q.waitForFunction(() => window.parityOverlaysReady, null, { timeout: 180000 });
    for (const n of only || names) {
      const imgs = [];
      for (const which of ['cpu', 'before', 'gpu']) {
        const id = await q.evaluate(([n, which]) => window.parityOverlays.picture(n, 3, which, 1), [n, which]);
        const { w, h } = await q.evaluate((id) => window.parityOverlays.showAlone(id), id);
        const f = path.join(shotsDir, `${which}-${n}.png`);
        await q.screenshot({ path: f, clip: { x: 0, y: 0, width: w, height: h } });
        imgs.push(decodePng(fs.readFileSync(f)));
      }
      const gap = 6, A = imgs[0], W = A.w * 3 + gap * 2, data = new Uint8Array(W * A.h * 4).fill(24);
      imgs.forEach((B, k) => { for (let y = 0; y < A.h; y++) data.set(B.data.subarray(y * B.w * 4, (y + 1) * B.w * 4), (y * W + k * (A.w + gap)) * 4); });
      fs.writeFileSync(path.join(shotsDir, `${n}.png`), encodePng({ w: W, h: A.h, data }));
    }
    await ctx.close();
    console.log(`pictures in ${shotsDir}`);
  }
  return failed;
}
