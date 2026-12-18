// The coasts' part of tools/gpu-parity.mjs (GPU stage 3b, job 1): dev/gpu-parity.html's coast section (dev/gpu-coast-parity.js) run in the page the tool opened, its table printed and judged as
// PASS / FAIL lines, the pictures taken (the processor's against the card's, side by side), the frame times. Returns true where anything failed.
//
//   node tools/gpu-parity.mjs coast                      every scene at 1x and 2x
//   node tools/gpu-parity.mjs coast coastReef            the scenes named (any part of the name)
//   node tools/gpu-parity.mjs coast --coast-shots DIR    the pictures: DIR/<scene>.png (processor left, card right) and each alone (cpu-<scene>.png, gpu-<scene>.png)
//   node tools/gpu-parity.mjs coast --coast-times FILE   the frame times of each scene, the processor's against the card's, and the one GPU frame's trips
import fs from 'node:fs';
import path from 'node:path';
import { encodePng, decodePng } from './png.mjs';

const fmt = (x, d = 1) => (x == null ? '-' : x.toFixed(d));

export async function runCoast({ browser, base, page, want, scales, reps, shotsDir, timesFile }) {
  let failed = false;
  const p = await page('/dev/gpu-parity.html?renderer=gpu&gpuground=1&gpusea=1');
  await p.waitForFunction(() => window.parityCoastReady, null, { timeout: 300000 });
  const names = await p.evaluate(() => window.parityCoast.SHOTS);
  const own = want.filter((w) => w !== 'coast');
  const only = own.length ? names.filter((n) => own.some((w) => n.toLowerCase().includes(w.toLowerCase()))) : null;
  const out = await p.evaluate((o) => window.parityCoast.run(o), { scales, reps, only });
  console.log(`\nthe coasts on the card: ${out.renderer || '-'} (${out.decision.path}${out.decision.softwareGpu ? ', a software one: the times are the processor standing in for a card' : ''})`);
  if (out.decision.path !== 'gpu') { console.log(`no GPU here: ${out.decision.reason}`); return true; }
  const cols = ['scene', 's', 'tris', 'levels', 'cov%', '<=8%', '<=24%', 'mean', 'tiles%', 'syncs', 'readbk', 'up KB', 'cpu ground', 'cpu sea', 'cpu frame', 'gpu frame', '1-frame'];
  const rows = out.results.map((r) => {
    const c = r.cmp, m = r.ms, f = r.frame || {}, g = r.oneGround || {}, se = r.oneSea || {};
    return [r.shot, `${r.s}`, `${g.tris ?? '-'}`, `${se.levels ?? '-'}`, fmt(c.covXorPct, 2), fmt(c.le8, 1), fmt(c.le24, 1), fmt(c.mean, 2), fmt(c.tileOk, 1), `${(f.syncs || []).length ? `[${f.syncs.join(',')}]` : '[]'}`, `${f.readbacks ?? '-'}`, fmt(((g.bytes || 0) + (se.bytes || 0)) / 1024, 0), fmt(r.cpuMs.ground), fmt(r.cpuMs.sea), fmt(m.swFrame), fmt(m.gpFrame), fmt(m.oneFrame)];
  });
  const wid = cols.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r) => r.map((v, i) => (i === 0 ? v.padEnd(wid[i]) : v.padStart(wid[i]))).join('  ');
  console.log(line(cols));
  for (const r of rows) console.log(line(r));
  console.log('  tris: the ground triangles drawn; levels: the sea mesh\'s clipmap levels; cov/<=8/<=24/mean/tiles: the card against the processor (the card\'s water look is its own where a river or the wet sand is); syncs/readbk: the one GPU frame\'s trips; up KB: bytes sent a frame (ground + sea); cpu ground/sea: the processor\'s own ms of each (Node/Chromium ms); frames in ms, SwiftShader (a software card: the card\'s times say what the path costs to emulate, not what a real card takes)');
  for (const r of out.results) {
    for (const [n, ok] of r.verdicts) console.log(`${ok ? 'PASS' : 'FAIL'} ${r.shot} ${r.s}x: ${n}`);
    if (r.verdicts.some(([, ok]) => !ok)) { failed = true; for (const k of ['ground', 'sea', 'oneGround', 'oneSea']) if (r[k] && r[k].reason) console.log(`  ${k}: ${r[k].reason}`); if (r.frame) console.log(`  frame: ${JSON.stringify(r.frame)}`); }
  }
  if (timesFile) {
    const head = `${out.renderer || '-'}: ${out.decision.softwareGpu ? 'a SOFTWARE card (SwiftShader), not a real card: the card\'s times say what the path costs to emulate and what it sends' : 'a real card'}`;
    const lines = [`the coasts on the processor (render.js ground(), SeaPass) and on the card (gpu-ground.js, gpu-sea.js), headless Chromium, ${head}`, `medians of ${reps} frames (ms), 320 x 180 at 1x`];
    for (const r of out.results) lines.push(`${r.shot.padEnd(14)} ${r.s}x  cpu frame ${fmt(r.ms.swFrame)}  cpu ground ${fmt(r.cpuMs.ground)}  cpu sea ${fmt(r.cpuMs.sea)}  gpu frame ${fmt(r.ms.gpFrame)}  one GPU frame ${fmt(r.ms.oneFrame)}  gpu ground ${fmt(r.ms.gpGround)}  gpu sea ${fmt(r.ms.gpSea)}  syncs ${JSON.stringify((r.frame || {}).syncs)}  readbacks ${(r.frame || {}).readbacks}  up KB ${fmt((((r.oneGround || {}).bytes || 0) + ((r.oneSea || {}).bytes || 0)) / 1024, 0)}`);
    fs.mkdirSync(path.dirname(path.resolve(timesFile)), { recursive: true });
    fs.writeFileSync(timesFile, `${lines.join('\n')}\n`);
    console.log(`times in ${timesFile}`);
  }
  await p.context().close();
  if (shotsDir) {
    fs.mkdirSync(shotsDir, { recursive: true });
    const todo = only || names;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 3 });
    const q = await ctx.newPage();
    await q.goto(`${base}/dev/gpu-parity.html?renderer=gpu&gpuground=1&gpusea=1`);
    await q.waitForFunction(() => window.parityCoastReady, null, { timeout: 300000 });
    for (const n of todo) {
      for (const which of ['sw', 'gp']) {
        const id = await q.evaluate(([n, which]) => window.parityCoast.picture(n, 3, which, 1), [n, which]);
        const { w, h } = await q.evaluate((id) => window.parityCoast.showAlone(id), id);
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
