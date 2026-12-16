// The near ground's part of tools/gpu-parity.mjs: dev/gpu-parity.html's ground section (dev/gpu-ground-parity.js) run in the page the tool opened, its table printed and judged as PASS / FAIL
// lines, the pictures taken (the processor's against the card's, side by side), and the ways back to the processor. Returns true where anything failed.
//
//   node tools/gpu-parity.mjs ground                     every scene at 1x and 2x
//   node tools/gpu-parity.mjs ground groundRace          the scenes named (any part of the name)
//   node tools/gpu-parity.mjs ground --ground-shots DIR  the pictures: DIR/<scene>.png, the processor's (left) and the card's (right) side by side, and each alone (cpu-<scene>.png, gpu-<scene>.png)
//   node tools/gpu-parity.mjs ground --ground-times FILE the frame times of each scene, the processor's against the card's
import fs from 'node:fs';
import path from 'node:path';
import { encodePng, decodePng } from './png.mjs';

const fmt = (x, d = 1) => (x == null ? '-' : x.toFixed(d));

export async function runGround({ browser, base, page, want, scales, reps, shotsDir, timesFile }) {
  let failed = false;
  const p = await page('/dev/gpu-parity.html?renderer=gpu&gpuground=1');
  await p.waitForFunction(() => window.parityGroundReady, null, { timeout: 240000 });
  const names = await p.evaluate(() => window.parityGround.SHOTS);
  const own = want.filter((w) => w !== 'ground');
  const only = own.length ? names.filter((n) => own.some((w) => n.toLowerCase().includes(w.toLowerCase()))) : null;
  const out = await p.evaluate((o) => window.parityGround.run(o), { scales, reps, only });
  console.log(`\nthe near ground on the card: ${out.renderer || '-'} (${out.decision.path}${out.decision.softwareGpu ? ', a software one: the times are the processor standing in for a card' : ''})`);
  if (out.decision.path !== 'gpu') { console.log(`no GPU here: ${out.decision.reason}`); return true; }
  const cols = ['scene', 's', 'rings', 'tris', 'rocks', 'plants', 'draws', 'up KB', 'cov%', 'same%', '<=8%', '<=24%', 'mean', 'tiles%', 'zBad%', 'cpu frame', 'gpu frame', 'cpu ground', 'gpu ground'];
  const rows = out.results.map((r) => {
    const c = r.cmp, m = r.ms, g = r.ground || {};
    return [r.shot, `${r.s}`, `${g.grids ?? '-'}`, `${g.tris ?? '-'}`, `${g.rocks ?? '-'}`, `${g.plants ?? '-'}`, `${g.draws ?? '-'}`, g.bytes != null ? fmt(g.bytes / 1024, 0) : '-', fmt(c.covXorPct, 2), fmt(c.eqPct, 1), fmt(c.le8, 1), fmt(c.le24, 1), fmt(c.mean, 2), fmt(c.tileOk, 1), fmt(c.zBadPct, 1), fmt(m.swFrame), fmt(m.gpFrame), fmt(m.swGround), fmt(m.gpGround)];
  });
  const wid = cols.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r) => r.map((v, i) => (i === 0 ? v.padEnd(wid[i]) : v.padStart(wid[i]))).join('  ');
  console.log(line(cols));
  for (const r of rows) console.log(line(r));
  console.log('  rings/tris/rocks/plants: the card\'s rings, triangles drawn, boulders and stones, plants; draws: its draw calls (the rings\' one instanced call, the rocks\', the plants\'); up KB: bytes sent a frame (the rings\' records, the instances, the block; the rings\' static tables only the first frame they are drawn); cov%: pixels drawn in only one of the two pictures; same%, <=8%, <=24%: the pixels within 0, 8 and 24 levels; mean: the mean error in levels of 255; tiles%: the 8 x 8 tiles whose mean color is within 6 levels; zBad%: depths of covered pixels off by 0.5%; times in ms, medians; cpu ground / gpu ground: the ground\'s own part (the processor\'s ground(), the card\'s pass as the page sees it).');
  for (const r of out.results) {
    for (const [n, ok] of r.verdicts) console.log(`${ok ? 'PASS' : 'FAIL'} ${r.shot} ${r.s}x: ${n}`);
    // (the same triangles: the card draws the processor's own rings, the same count)
    if (r.kind !== 'coast') { const ok = !!r.ground && r.ground.tris === r.cpuTris; console.log(`${ok ? 'PASS' : 'FAIL'} ${r.shot} ${r.s}x: the same triangles (${r.ground && r.ground.tris} on the card, ${r.cpuTris} on the processor)`); failed ||= !ok; }
    if (r.verdicts.some(([, ok]) => !ok)) { failed = true; if (r.ground && r.ground.reason) console.log(`  the card said: ${r.ground.reason}`); if (r.cmp.first) console.log(`  first >24 at ${r.shot} ${r.s}x: pixel ${r.cmp.first[0]},${r.cmp.first[1]} cpu ${r.cmp.first[2]} gpu ${r.cmp.first[3]} z ${r.cmp.first[4]} vs ${r.cmp.first[5]}`); }
  }
  if (timesFile) {
    // the frame times, the processor's against the card's, per scene: honest about what the card here is
    const head = `${out.renderer || '-'}: ${out.decision.softwareGpu ? 'a SOFTWARE card (SwiftShader): the processor standing in for a card, so the card\'s times say what the path costs to emulate and what it sends, not what a real card would take' : 'a real card'}`;
    const lines = [`the near ground on the processor (render.js ground() and detail()) and on the card (gpu-ground.js), headless Chromium, ${head}`, `medians of ${reps} frames (ms) at render scale 1 and 2, the picture 320 x 180 at 1x; frame = the whole draw of the flight renderer (sky, ground, models, cues); ground = the ground's own part (the processor's ground(): the rings' triangles rasterized and its rocks and plants; the card's: the frame's records and instances sent + the passes, as the page sees them, which on a software card runs on the processor too)`, ''];
    const cw = [14, 3, 6, 7, 6, 7, 6, 6, 9, 9, 10, 10];
    const row = (a) => a.map((v, i) => (i === 0 ? String(v).padEnd(cw[i]) : String(v).padStart(cw[i]))).join('  ');
    lines.push(row(['scene', 's', 'rings', 'tris', 'rocks', 'plants', 'draws', 'up KB', 'cpu frame', 'gpu frame', 'cpu ground', 'gpu ground']));
    for (const r of out.results) { const g = r.ground || {}; lines.push(row([r.shot, r.s, g.grids ?? '-', g.tris ?? '-', g.rocks ?? '-', g.plants ?? '-', g.draws ?? '-', g.bytes != null ? fmt(g.bytes / 1024, 0) : '-', fmt(r.ms.swFrame), fmt(r.ms.gpFrame), fmt(r.ms.swGround), fmt(r.ms.gpGround)])); }
    lines.push('', 'rings: the nested grids of 16 x 16 cells (each twice the cell of the one inside, ground.js); draws: the ground\'s draw calls (one instanced call for every ring, one for the rocks, one for the plants); up KB: bytes sent a frame (a record of three texels a triangle for the grain\'s phase and which triangles are drawn, the rocks\' and plants\' instances, the uniform block); the rings\' triangles and the rocks\' shapes go up once, as the grids are made.');
    fs.mkdirSync(path.dirname(path.resolve(timesFile)), { recursive: true });
    fs.writeFileSync(timesFile, `${lines.join('\n')}\n`);
    console.log(`times in ${timesFile}`);
  }
  // the ways back
  const lost = await p.evaluate(() => window.parityGround.lost());
  const idem = (x) => x.diff === 0;
  const ok1 = lost.before.ok, ok2 = idem(lost.notAsked) && !lost.notAsked.ok, ok3 = idem(lost.under) && !lost.under.ok, ok4 = idem(lost.between) && !lost.between.ok && lost.decisionLost.reason === 'lost', ok5 = lost.decisionRestored.path === 'gpu' && lost.after.ok && lost.after.le8 >= 98;
  console.log(`${ok1 ? 'PASS' : 'FAIL'} lost: the card drew the near ground before it was lost (${lost.before.ok})`);
  console.log(`${ok2 ? 'PASS' : 'FAIL'} gating: the near ground not asked for (no ?gpuground=1 on a software card: gpuGroundWanted ${JSON.stringify(lost.wanted)}): the frame is the processor's, the same bytes as SOFTWARE (${lost.notAsked.diff} differ)`);
  console.log(`${ok3 ? 'PASS' : 'FAIL'} lost: the card lost UNDER a frame that asked for the near ground: the processor drew that frame, the same bytes as SOFTWARE (${lost.under.diff} bytes differ)`);
  console.log(`${ok4 ? 'PASS' : 'FAIL'} lost: the card lost between frames: the decision falls to the processor (${lost.decisionLost.reason}), the frame the same bytes as SOFTWARE (${lost.between.diff} differ)`);
  console.log(`${ok5 ? 'PASS' : 'FAIL'} lost: restored (${lost.decisionRestored.path}), the near ground on the card again (${lost.after.ok}, ${fmt(lost.after.le8, 1)}% within 8)`);
  failed ||= !(ok1 && ok2 && ok3 && ok4 && ok5);
  // nothing in the scene is the picture's size
  const at = await p.evaluate(() => window.parityGround.planAt('groundRover'));
  const a1 = at[1].ground, a2 = at[2].ground, resOk = a1 && a2 && a1.ok && a2.ok && a1.grids === a2.grids && a1.tris === a2.tris && a1.rocks === a2.rocks && at[2].w === 2 * at[1].w && at[2].focal === 2 * at[1].focal;
  console.log(`${resOk ? 'PASS' : 'FAIL'} resolution: groundRover at ${at[1].w}x${at[1].h} (focal ${fmt(at[1].focal, 0)}) and at ${at[2].w}x${at[2].h} (focal ${fmt(at[2].focal, 0)}) hands the card the same rings, triangles and rocks (${a1 && a1.grids} rings, ${a1 && a1.tris} triangles, ${a1 && a1.rocks} rocks)`);
  failed ||= !resOk;
  // the near ground in the one GPU frame
  for (const n of ['groundRover', 'groundRace']) {
    const one = await p.evaluate((n) => window.parityGround.oneFrame(n), n);
    // (the ball past the horizon is the processor's: the frame is brought back once for it at most, before the ground; the ground itself brings nothing back)
    const oneOk = one.ok && one.alone && one.captured && one.le8 >= 98 && one.frame && one.frame.readbacks <= 1 && (one.frame.syncs || []).every((x) => !/ground/.test(x));
    console.log(`${oneOk ? 'PASS' : 'FAIL'} one GPU frame (${n}): the near ground drawn in the frame kept on the card (on the card ${one.ok}); the frame's end read back by capture(): ${fmt(one.le8, 2)}% within 8 of the pass drawn alone; the frame's trips: ${one.frame ? `${one.frame.uploads} upload(s), ${one.frame.readbacks} readback(s), ${one.frame.passes} pass(es), syncs ${JSON.stringify(one.frame.syncs)}` : '-'}`);
    failed ||= !oneOk;
  }
  // the handover to the world's ball
  const h = await p.evaluate(() => window.parityGround.handoff());
  if (h) {
    // (the processor's own step there, from its mesh to the ball, is the bar: the card's is no worse, and it draws the mesh at the same distance: the same rings, the same triangles)
    const hOk = !!(h.near && h.near.ok && !h.far && h.nearVsFar.tileOk >= h.cpuNearVsFar.tileOk - 2 && h.nearVsFar.mean <= h.cpuNearVsFar.mean + 1 && h.nearVsCpu.le8 >= 98 && h.farVsCpu.eqPct === 100);
    console.log(`${hOk ? 'PASS' : 'FAIL'} handover: Mars 270 km up (the mesh's rings on the card: ${h.near && h.near.ok}, ${h.near && h.near.grids} rings) and 272 km up (past the ${fmt(h.limit, 1)} km where the ground's own world becomes a ball: no mesh, the ball alone, the processor's own): ${fmt(h.nearVsFar.tileOk, 1)}% of the 8 x 8 tiles within 6 levels, mean error ${fmt(h.nearVsFar.mean, 1)} levels (the processor's own step: ${fmt(h.cpuNearVsFar.tileOk, 1)}%, mean ${fmt(h.cpuNearVsFar.mean, 1)}); the card's 270 km against the processor's: ${fmt(h.nearVsCpu.le8, 1)}% within 8, mean ${fmt(h.nearVsCpu.mean, 2)}`);
    failed ||= !hOk;
  }
  await p.context().close();

  if (shotsDir) {
    fs.mkdirSync(shotsDir, { recursive: true });
    // CPU and GPU of each scene at render scale 3 (device scale 3), alone, and side by side
    const todo = only || names;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 3 });
    const q = await ctx.newPage();
    await q.goto(`${base}/dev/gpu-parity.html?renderer=gpu&gpuground=1`);
    await q.waitForFunction(() => window.parityGroundReady, null, { timeout: 240000 });
    for (const n of todo) {
      for (const which of ['sw', 'gp']) {
        const id = await q.evaluate(([n, which]) => window.parityGround.picture(n, 3, which, 1), [n, which]);
        const { w, h } = await q.evaluate((id) => window.parityGround.showAlone(id), id);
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
