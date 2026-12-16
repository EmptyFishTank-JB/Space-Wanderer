// The last processor-drawn parts of the flight frame part of tools/gpu-parity.mjs (GPU stage 5g): dev/gpu-parity.html's `last` section (dev/gpu-last-parity.js), its table printed and judged as PASS / FAIL lines, the gate and its
// fallback (o.post.last false and a part left out by name: the frame before's own), the card lost under a frame, and the pictures (the processor's on the left, the frame before in the middle, the card's on the right).
// Returns true where anything failed.
//
//   node tools/gpu-parity.mjs last                           every scene at 1x and 2x
//   node tools/gpu-parity.mjs last lastBoom lastRover        the scenes named (any part of the name)
//   node tools/gpu-parity.mjs last --last-shots DIR          the pictures: DIR/<scene>.png at render scale 3 (device scale 3)
import fs from 'node:fs';
import path from 'node:path';
import { encodePng, decodePng } from './png.mjs';

const fmt = (x, d = 1) => (x == null ? '-' : x.toFixed(d));

export async function runLast({ browser, base, page, want, scales, reps, shotsDir }) {
  let failed = false;
  const p = await page('/dev/gpu-parity.html');
  await p.waitForFunction(() => window.parityLastReady, null, { timeout: 240000 });
  const names = await p.evaluate(() => window.parityLast.SHOTS);
  const own = want.filter((w) => w !== 'last');
  const only = own.length ? names.filter((n) => own.some((w) => n.toLowerCase().includes(w.toLowerCase()))) : null;
  const out = await p.evaluate((o) => window.parityLast.run(o), { scales, reps, only });
  console.log(`\nthe flight frame's last parts on the card: ${out.renderer || '-'} (${out.decision.path}${out.decision.softwareGpu ? ', a software one: the times are the processor standing in for a card' : ''})`);
  if (out.decision.path !== 'gpu') { console.log(`no GPU here: ${out.decision.reason}`); return true; }
  const cols = ['scene', 's', 'vs cpu <=8%', 'cpu5f <=8%', 'vs 5f <=8%', 'syncs 5f', 'syncs now', 'rb', 'rp', 'KB 5f', 'KB now', 'proc ms 5f', 'proc ms now', 'ms cpu', 'ms 5f', 'ms now'];
  const rows = out.results.map((r) => { const b = r.trips.before, a = r.trips.after; return [r.shot, `${r.s}`, fmt(r.vsCpu.le8, 2), fmt(r.beforeVsCpu.le8, 2), fmt(r.vsBefore.le8, 2), `${b.syncs.length}`, `${a.syncs.length}`, `${a.readbacks}`, `${a.readPixels ?? '-'}`, fmt(r.kb.before), fmt(r.kb.after), fmt(r.proc.before, 2), fmt(r.proc.after, 2), fmt(r.ms.cpu), fmt(r.ms.before), fmt(r.ms.after)]; });
  const wid = cols.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r) => r.map((v, i) => (i === 0 ? v.padEnd(wid[i]) : v.padStart(wid[i]))).join('  ');
  console.log(line(cols));
  for (const r of rows) console.log(line(r));
  console.log('  5f: this stage\'s parts left to the processor (the frame before: the canvases, the blend list, the opaque layer, the 2D art after the frame); KB: bytes sent to the card in a frame (texImage, texSubImage, bufferData); proc ms: the processor\'s own time in the layers and the overlays\' records or canvases; ms: the whole frame (SwiftShader: the processor standing in for a card)');
  for (const r of out.results) {
    const a = r.trips.after, b = r.trips.before;
    console.log(`  ${r.shot} ${r.s}x syncs 5f: [${b.syncs.join(', ')}]  now: [${a.syncs.join(', ')}]  leftovers: ${JSON.stringify(a.leftovers)}  overlays: ${JSON.stringify(a.overlays)} (canvases 5f: ${b.overlays && b.overlays.canvases})  scene: ${a.scene ? `${a.scene.instances} instances` : '-'}  cab on the card: ${a.cabinDrawn}`);
    for (const [n, ok] of r.verdicts) { console.log(`${ok ? 'PASS' : 'FAIL'} ${r.shot} ${r.s}x: ${n}`); if (!ok) failed = true; }
  }
  // the gate and its fallback
  for (const n of (only || names).filter((x) => ['lastBoom', 'lastLens', 'lastSpecks', 'lastHerd', 'lastKestrel', 'lastVisor', 'lastRover'].includes(x))) {
    const g = await p.evaluate((n) => window.parityLast.gate(n, 1), n);
    const ok = g.offSame >= 94 && (g.leftSame == null || g.leftSame >= 94);
    console.log(`${ok ? 'PASS' : 'FAIL'} gate ${n}: with o.post.last false the frame is the frame before's (${fmt(g.offSame, 3)}% within 8 levels: a thruster's trail has its own history)${g.leftSame != null ? `; the one part left out by name alone is the processor's way as well (${fmt(g.leftSame, 3)}% within 8 of the frame before's, ${fmt(g.leftVsAfter, 3)}% of the card's)` : ''}`);
    failed ||= !ok;
  }
  const lost = await p.evaluate(() => window.parityLast.lost());
  if (lost.skipped) console.log(`skipped: the card lost under a frame (${lost.skipped})`);
  else {
    const ok = lost.whileLost.eqPct >= 99.9 && lost.restored.le8 >= 90 && lost.restored.cockpit >= 1;
    console.log(`${ok ? 'PASS' : 'FAIL'} lost: the frame asked for while the card is gone is the processor's (${fmt(lost.whileLost.eqPct, 2)}% the same as SOFTWARE's); restored, the cockpit on the card again (${fmt(lost.restored.le8, 2)}% within 8, ${lost.restored.cockpit} cockpit instances)`);
    failed ||= !ok;
  }
  await p.context().close();
  if (shotsDir) {
    fs.mkdirSync(shotsDir, { recursive: true });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 3 });
    const q = await ctx.newPage();
    await q.goto(`${base}/dev/gpu-parity.html`);
    await q.waitForFunction(() => window.parityLastReady, null, { timeout: 240000 });
    for (const n of only || names) {
      const imgs = [];
      for (const which of ['cpu', 'before', 'gpu']) {
        const id = await q.evaluate(([n, which]) => window.parityLast.picture(n, 3, which, 1), [n, which]);
        const { w, h } = await q.evaluate((id) => window.parityLast.showAlone(id), id);
        const f = path.join(shotsDir, `${which}-${n}.png`);
        await q.screenshot({ path: f, clip: { x: 0, y: 0, width: w, height: h } });
        imgs.push(decodePng(fs.readFileSync(f)));
        fs.unlinkSync(f);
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
