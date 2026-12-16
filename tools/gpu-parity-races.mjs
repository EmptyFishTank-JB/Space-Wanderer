// The races' part of tools/gpu-parity.mjs: dev/gpu-parity.html's races section (dev/gpu-races-parity.js) run in the page the tool opened, its table printed and judged as
// PASS / FAIL lines, the pictures taken (CPU against GPU side by side), and the card lost under a frame. Returns true where anything failed.
//
//   node tools/gpu-parity.mjs races                       every scene at 1x and 2x
//   node tools/gpu-parity.mjs races tubeFloor waterRace   the scenes named (any part of the name)
//   node tools/gpu-parity.mjs races --race-shots DIR      the pictures: DIR/<scene>.png, the processor's (left) and the card's (right) side by side, and each alone (cpu-<scene>.png, gpu-<scene>.png)
import fs from 'node:fs';
import path from 'node:path';
import { encodePng, decodePng } from './png.mjs';

const fmt = (x, d = 1) => (x == null ? '-' : x.toFixed(d));

export async function runRaces({ browser, base, page, want, scales, reps, shotsDir }) {
  let failed = false;
  const p = await page('/dev/gpu-parity.html');
  await p.waitForFunction(() => window.parityRacesReady, null, { timeout: 180000 });
  const names = await p.evaluate(() => window.parityRaces.SHOTS);
  const own = want.filter((w) => w !== 'races');
  const only = own.length ? names.filter((n) => own.some((w) => n.toLowerCase().includes(w.toLowerCase()))) : null;
  const out = await p.evaluate((o) => window.parityRaces.run(o), { scales, reps, only });
  console.log(`\nthe races' track on the card: ${out.renderer || '-'} (${out.decision.path}${out.decision.softwareGpu ? ', a software one: the times are the processor standing in for a card' : ''})`);
  if (out.decision.path !== 'gpu') { console.log(`no GPU here: ${out.decision.reason}`); return true; }
  const cols = ['scene', 's', 'chunks', 'cone', 'view', 'drawn', 'draws', 'tris', 'box%', 'same%', '<=8%', 'max', 'covXor%', 'zBad%', 'first up KB', 'steady up KB', 'cpu ms', 'gpu ms', 'pass ms'];
  const rows = out.results.map((r) => {
    const c = r.cmp, m = r.ms, st = r.steady || {}, cd = r.cold || {};
    return [r.shot, `${r.s}`, `${st.chunks ?? '-'}`, `${st.cone ?? '-'}`, `${st.view ?? '-'}`, `${st.drawn ?? '-'}`, `${st.draws ?? '-'}`, `${st.tris ?? '-'}`, r.scene ? fmt((100 * r.scene.px) / (r.w * r.h)) : '-', fmt(c.eqPct, 2), fmt(c.le8, 2), `${c.max}`, fmt(c.covXorPct, 3), fmt(c.zBadPct, 2), cd.bytesUp != null ? fmt(cd.bytesUp / 1024, 0) : '-', st.bytesUp != null ? fmt(st.bytesUp / 1024, 0) : '-', fmt(m.swFrame), fmt(m.gpFrame), fmt(m.pass)];
  });
  const wid = cols.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r) => r.map((v, i) => (i === 0 ? v.padEnd(wid[i]) : v.padStart(wid[i]))).join('  ');
  console.log(line(cols));
  for (const r of rows) console.log(line(r));
  console.log('  chunks: the track\'s chunks; cone/view: dropped by the cheap forward test / by the screen box (off-screen); drawn: chunks drawn; draws: the pass\'s draw calls (all models); tris: the track\'s triangles drawn; up KB: mesh bytes sent (the first frame of the race, then a steady one)');
  for (const r of out.results) {
    for (const [n, ok] of r.verdicts) console.log(`${ok ? 'PASS' : 'FAIL'} ${r.shot} ${r.s}x: ${n}`);
    if (r.verdicts.some(([, ok]) => !ok)) { failed = true; if (r.cmp.first) console.log(`  first >8 at ${r.shot} ${r.s}x: pixel ${r.cmp.first[0]},${r.cmp.first[1]} cpu ${r.cmp.first[2]} gpu ${r.cmp.first[3]} z ${r.cmp.first[4]} vs ${r.cmp.first[5]}`); }
  }
  // the card's own reach and budget (not made equal to the processor's): what the game draws there
  for (const r of out.results.filter((x) => x.s === Math.min(...scales))) if (r.own) console.log(`  ${r.shot}: with the card's own reach and budget: ${r.own.drawn ?? '-'} chunks, ${r.own.tris ?? '-'} triangles, ${r.own.draws} draw calls (the processor's levels: ${r.steady && r.steady.drawn != null ? `${r.steady.drawn} chunks, ${r.steady.tris} triangles` : 'no chunks: its pieces are models'})`);
  // the card lost
  const lost = await p.evaluate(() => window.parityRaces.lost());
  const idem = (x) => x.diff === 0;
  const ok1 = lost.before.ok, ok2 = idem(lost.under) && !lost.under.ok, ok3 = idem(lost.between) && !lost.between.ok && lost.decisionLost.reason === 'lost', ok4 = lost.decisionRestored.path === 'gpu' && lost.after.ok && lost.after.le8 >= 98;
  console.log(`${ok1 ? 'PASS' : 'FAIL'} lost: the card drew the track before it was lost (${lost.before.ok})`);
  console.log(`${ok2 ? 'PASS' : 'FAIL'} lost: the card lost UNDER a frame that had handed it the track: the processor drew that frame, the same bytes as SOFTWARE (${lost.under.diff} bytes differ; ${fmt(lost.under.le8, 2)}% within 8), nothing on the card (${lost.under.ok})`);
  console.log(`${ok3 ? 'PASS' : 'FAIL'} lost: the card lost between frames: the decision falls to the processor (${lost.decisionLost.reason}), the frame the same bytes as SOFTWARE (${lost.between.diff} differ)`);
  console.log(`${ok4 ? 'PASS' : 'FAIL'} lost: restored (${lost.decisionRestored.path}), the track on the card again (${lost.after.ok}, ${fmt(lost.after.le8, 2)}% within 8)`);
  failed ||= !(ok1 && ok2 && ok3 && ok4);
  // nothing in the scene is the picture's size
  const at = await p.evaluate(() => window.parityRaces.planAt('tubeFloor'));
  const a1 = at[1].cost, a2 = at[2].cost, resOk = a1 && a2 && a1.drawn === a2.drawn && a1.tris === a2.tris && at[2].w === 2 * at[1].w && at[2].focal === 2 * at[1].focal;
  console.log(`${resOk ? 'PASS' : 'FAIL'} resolution: tubeFloor at ${at[1].w}x${at[1].h} (focal ${fmt(at[1].focal, 0)}) and at ${at[2].w}x${at[2].h} (focal ${fmt(at[2].focal, 0)}) hands the card the same ${a1 && a1.drawn} chunks and ${a1 && a1.tris} triangles`);
  failed ||= !resOk;
  await p.context().close();

  if (shotsDir) {
    fs.mkdirSync(shotsDir, { recursive: true });
    // CPU and GPU of each scene at render scale 3 (device scale 3, a pixel of the picture a device pixel), alone, and side by side
    const todo = only || names;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 3 });
    const q = await ctx.newPage();
    await q.goto(`${base}/dev/gpu-parity.html`);
    await q.waitForFunction(() => window.parityRacesReady, null, { timeout: 180000 });
    for (const n of todo) {
      for (const which of ['sw', 'gp']) {
        const id = await q.evaluate(([n, which]) => window.parityRaces.picture(n, 3, which, 1), [n, which]);
        const { w, h } = await q.evaluate((id) => window.parityRaces.showAlone(id), id);
        await q.screenshot({ path: path.join(shotsDir, `${which === 'sw' ? 'cpu' : 'gpu'}-${n}.png`), clip: { x: 0, y: 0, width: w, height: h } });
      }
      // (side by side: the processor's on the left, the card's on the right, a 6-pixel gap; <scene>.png)
      const A = decodePng(fs.readFileSync(path.join(shotsDir, `cpu-${n}.png`))), B = decodePng(fs.readFileSync(path.join(shotsDir, `gpu-${n}.png`))), gap = 6, W = A.w + gap + B.w, data = new Uint8Array(W * A.h * 4).fill(24);
      for (let y = 0; y < A.h; y++) { data.set(A.data.subarray(y * A.w * 4, (y + 1) * A.w * 4), y * W * 4); data.set(B.data.subarray(y * B.w * 4, (y + 1) * B.w * 4), (y * W + A.w + gap) * 4); }
      fs.writeFileSync(path.join(shotsDir, `${n}.png`), encodePng({ w: W, h: A.h, data }));
    }
    await ctx.close();
    console.log(`pictures in ${shotsDir}`);
  }
  return failed;
}
