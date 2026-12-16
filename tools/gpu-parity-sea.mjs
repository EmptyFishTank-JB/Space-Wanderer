// The near sea's part of tools/gpu-parity.mjs: dev/gpu-parity.html's sea section (dev/gpu-sea-parity.js) run in the page the tool opened, its table printed and judged as PASS / FAIL
// lines, the pictures taken (the processor's against the card's, side by side), and the ways back to the processor. Returns true where anything failed.
//
//   node tools/gpu-parity.mjs sea                     every scene at 1x and 2x
//   node tools/gpu-parity.mjs sea seaDay seaRace      the scenes named (any part of the name)
//   node tools/gpu-parity.mjs sea --sea-shots DIR     the pictures: DIR/<scene>.png, the processor's (left) and the card's (right) side by side, and each alone (cpu-<scene>.png, gpu-<scene>.png)
import fs from 'node:fs';
import path from 'node:path';
import { encodePng, decodePng } from './png.mjs';

const fmt = (x, d = 1) => (x == null ? '-' : x.toFixed(d));

export async function runSea({ browser, base, page, want, scales, reps, shotsDir, timesFile }) {
  let failed = false;
  const p = await page('/dev/gpu-parity.html?renderer=gpu&gpusea=1');
  await p.waitForFunction(() => window.paritySeaReady, null, { timeout: 240000 });
  const names = await p.evaluate(() => window.paritySea.SHOTS);
  const own = want.filter((w) => w !== 'sea');
  const only = own.length ? names.filter((n) => own.some((w) => n.toLowerCase().includes(w.toLowerCase()))) : null;
  const out = await p.evaluate((o) => window.paritySea.run(o), { scales, reps, only });
  console.log(`\nthe near sea on the card: ${out.renderer || '-'} (${out.decision.path}${out.decision.softwareGpu ? ', a software one: the times are the processor standing in for a card' : ''})`);
  if (out.decision.path !== 'gpu') { console.log(`no GPU here: ${out.decision.reason}`); return true; }
  const cols = ['scene', 's', 'levels', 'quads', 'draws', 'up KB', 'cov%', 'same%', '<=8%', '<=24%', 'mean', 'tiles%', 'tileMax', 'zBad%', 'cpu frame', 'gpu frame', 'cpu sea', 'gpu sea'];
  const rows = out.results.map((r) => {
    const c = r.cmp, m = r.ms, se = r.sea || {};
    return [r.shot, `${r.s}`, `${se.levels ?? '-'}`, `${se.quads ?? '-'}`, `${se.draws ?? '-'}`, se.bytes != null ? fmt(se.bytes / 1024, 0) : '-', fmt(c.covXorPct, 2), fmt(c.eqPct, 1), fmt(c.le8, 1), fmt(c.le24, 1), fmt(c.mean, 1), fmt(c.tileOk, 1), fmt(c.tileMax, 0), fmt(c.zBadPct, 1), fmt(m.swFrame), fmt(m.gpFrame), fmt(m.swSea), fmt(m.gpSea)];
  });
  const wid = cols.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r) => r.map((v, i) => (i === 0 ? v.padEnd(wid[i]) : v.padStart(wid[i]))).join('  ');
  console.log(line(cols));
  for (const r of rows) console.log(line(r));
  console.log('  levels/quads: the clipmap\'s rings and quads; draws: the sea\'s draw calls (the nodes\' pass, the mesh, the far sea, the sky); up KB: bytes sent a frame (the wind grids\' textures and the two blocks); cov%: pixels drawn in only one of the two pictures; same%, <=8%, <=24%: the pixels within 0, 8 and 24 levels; mean: the mean error in levels of 255; tiles%: the 8 x 8 tiles whose mean color is within 6 levels (the water\'s own texture averaged out); zBad%: depths of covered pixels off by 0.5%; times in ms, medians; cpu sea / gpu sea: the sea\'s own part (the processor\'s SeaPass, the card\'s pass).');
  for (const r of out.results) {
    for (const [n, ok] of r.verdicts) console.log(`${ok ? 'PASS' : 'FAIL'} ${r.shot} ${r.s}x: ${n}`);
    if (r.verdicts.some(([, ok]) => !ok)) { failed = true; if (r.sea && r.sea.reason) console.log(`  the card said: ${r.sea.reason}`); if (r.cmp.first) console.log(`  first >24 at ${r.shot} ${r.s}x: pixel ${r.cmp.first[0]},${r.cmp.first[1]} cpu ${r.cmp.first[2]} gpu ${r.cmp.first[3]} z ${r.cmp.first[4]} vs ${r.cmp.first[5]}`); }
  }
  if (timesFile) {
    // the frame times, the processor's against the card's, per scene: honest about what the card here is
    const head = `${out.renderer || '-'}: ${out.decision.softwareGpu ? 'a SOFTWARE card (SwiftShader): the processor standing in for a card, so the card\'s times say what the path costs to emulate and what it sends, not what a real card would take' : 'a real card'}`;
    const lines = [`the near sea on the processor (sea-draw.js SeaPass) and on the card (gpu-sea.js), headless Chromium, ${head}`, `medians of ${reps} frames (ms) at render scale 1 and 2, the picture 320 x 180 at 1x; frame = the whole draw of the flight renderer (sky, ground, sea, models, cues); sea = the sea's own part (the processor's SeaPass: setup, march and shade; the card's: wind grids' FFT on the processor + upload + the passes, as the page sees them, which on a software card runs on the processor too)`, ''];
    const cw = [10, 3, 8, 8, 6, 7, 9, 9, 8, 8];
    const row = (a) => a.map((v, i) => (i === 0 ? String(v).padEnd(cw[i]) : String(v).padStart(cw[i]))).join('  ');
    lines.push(row(['scene', 's', 'patches', 'rings', 'draws', 'up KB', 'cpu frame', 'gpu frame', 'cpu sea', 'gpu sea']));
    for (const r of out.results) { const se = r.sea || {}; lines.push(row([r.shot, r.s, se.patches ?? '-', se.levels ?? '-', se.draws ?? '-', se.bytes != null ? fmt(se.bytes / 1024, 0) : '-', fmt(r.ms.swFrame), fmt(r.ms.gpFrame), fmt(r.ms.swSea), fmt(r.ms.gpSea)])); }
    lines.push('', 'rings: the clipmap\'s rings (the first a 96 x 96 grid of 1 m cells, each next twice the cell); draws: the sea\'s draw calls (the nodes\' pass, the mesh\'s one instanced call, the far sea, the sky\'s clouds); up KB: bytes sent a frame (the two wind grids\' mips of each patch as float textures, the two uniform blocks); nothing else is sent, and nothing comes back.');
    fs.mkdirSync(path.dirname(path.resolve(timesFile)), { recursive: true });
    fs.writeFileSync(timesFile, `${lines.join('\n')}\n`);
    console.log(`times in ${timesFile}`);
  }
  // the ways back
  const lost = await p.evaluate(() => window.paritySea.lost());
  const idem = (x) => x.diff === 0;
  const ok1 = lost.before.ok, ok2 = idem(lost.notAsked) && !lost.notAsked.ok, ok3 = idem(lost.under) && !lost.under.ok, ok4 = idem(lost.between) && !lost.between.ok && lost.decisionLost.reason === 'lost', ok5 = lost.decisionRestored.path === 'gpu' && lost.after.ok && lost.after.le8 >= 70;
  console.log(`${ok1 ? 'PASS' : 'FAIL'} lost: the card drew the near sea before it was lost (${lost.before.ok})`);
  console.log(`${ok2 ? 'PASS' : 'FAIL'} gating: the near sea not asked for (no ?gpusea=1 on a software card: gpuSeaWanted ${JSON.stringify(lost.wanted)}): the frame is the processor's, the same bytes as SOFTWARE (${lost.notAsked.diff} differ)`);
  console.log(`${ok3 ? 'PASS' : 'FAIL'} lost: the card lost UNDER a frame that asked for the near sea: the processor drew that frame, the same bytes as SOFTWARE (${lost.under.diff} bytes differ)`);
  console.log(`${ok4 ? 'PASS' : 'FAIL'} lost: the card lost between frames: the decision falls to the processor (${lost.decisionLost.reason}), the frame the same bytes as SOFTWARE (${lost.between.diff} differ)`);
  console.log(`${ok5 ? 'PASS' : 'FAIL'} lost: restored (${lost.decisionRestored.path}), the near sea on the card again (${lost.after.ok}, ${fmt(lost.after.le8, 1)}% within 8)`);
  failed ||= !(ok1 && ok2 && ok3 && ok4 && ok5);
  // nothing in the scene is the picture's size
  const at = await p.evaluate(() => window.paritySea.planAt('seaDay'));
  const a1 = at[1].sea, a2 = at[2].sea, resOk = a1 && a2 && a1.ok && a2.ok && a1.levels === a2.levels && a1.quads === a2.quads && at[2].w === 2 * at[1].w && at[2].focal === 2 * at[1].focal;
  console.log(`${resOk ? 'PASS' : 'FAIL'} resolution: seaDay at ${at[1].w}x${at[1].h} (focal ${fmt(at[1].focal, 0)}) and at ${at[2].w}x${at[2].h} (focal ${fmt(at[2].focal, 0)}) hands the card the same clipmap (${a1 && a1.levels} rings, ${a1 && a1.quads} quads)`);
  failed ||= !resOk;
  // the near sea in the one GPU frame
  const one = await p.evaluate(() => window.paritySea.oneFrame('seaDay'));
  // (the ground is the processor's: the frame comes back once for it, at the worlds' step, before the sea's pass; the sea itself brings nothing back)
  const oneOk = one.ok && one.alone && one.captured && one.le8 >= 98 && one.frame && one.frame.readbacks <= 1 && (one.frame.syncs || []).every((x) => /^world/.test(x));
  console.log(`${oneOk ? 'PASS' : 'FAIL'} one GPU frame: the near sea drawn in the frame kept on the card (sea on the card ${one.ok}); the frame's end read back by capture(): ${fmt(one.le8, 2)}% within 8 of the pass drawn alone; the frame's trips: ${one.frame ? `${one.frame.uploads} upload(s), ${one.frame.readbacks} readback(s), ${one.frame.passes} pass(es), syncs ${JSON.stringify(one.frame.syncs)}` : '-'}`);
  failed ||= !oneOk;
  // the handoff to the far ocean
  const h = await p.evaluate(() => window.paritySea.handoff());
  if (h) {
    // (the processor's own step there, from its ground to the far ocean, is the bar: the card's is no worse)
    const hOk = !!(h.near && h.near.ok && h.far && h.far.ok && h.nearVsFar.tileOk >= h.cpuNearVsFar.tileOk - 2 && h.nearVsFar.mean <= h.cpuNearVsFar.mean + 1);
    console.log(`${hOk ? 'PASS' : 'FAIL'} handoff: Earth 299 km up (the near sea's pass on the card: ${h.near && h.near.ok}) and 301 km up (the far ocean's: ${h.far && h.far.ok}): ${fmt(h.nearVsFar.tileOk, 1)}% of the 8 x 8 tiles within 6 levels, mean error ${fmt(h.nearVsFar.mean, 1)} levels, tile max ${fmt(h.nearVsFar.tileMax, 0)} (the processor's 299 km against the far ocean: ${fmt(h.cpuNearVsFar.tileOk, 1)}%, mean ${fmt(h.cpuNearVsFar.mean, 1)}; the card's 299 km against the processor's: ${fmt(h.nearVsCpu.tileOk, 1)}%, mean ${fmt(h.nearVsCpu.mean, 1)})`);
    failed ||= !hOk;
  }
  await p.context().close();

  if (shotsDir) {
    fs.mkdirSync(shotsDir, { recursive: true });
    // CPU and GPU of each scene at render scale 3 (device scale 3), alone, and side by side
    const todo = only || names;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 3 });
    const q = await ctx.newPage();
    await q.goto(`${base}/dev/gpu-parity.html?renderer=gpu&gpusea=1`);
    await q.waitForFunction(() => window.paritySeaReady, null, { timeout: 240000 });
    for (const n of todo) {
      for (const which of ['sw', 'gp']) {
        const id = await q.evaluate(([n, which]) => window.paritySea.picture(n, 3, which, 1), [n, which]);
        const { w, h } = await q.evaluate((id) => window.paritySea.showAlone(id), id);
        await q.screenshot({ path: path.join(shotsDir, `${which === 'sw' ? 'cpu' : 'gpu'}-${n}.png`), clip: { x: 0, y: 0, width: w, height: h } });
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
