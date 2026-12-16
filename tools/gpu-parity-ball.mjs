// The near world's ball on the card (GPU stage 4b): dev/gpu-parity.html's ball section (dev/gpu-ball-parity.js) run in the page the tool opened, its table printed and judged as PASS / FAIL
// lines, the pictures taken (the processor's, the card's before the ball moved and the card's with it, side by side), the ways back. The ball is the ground's own world's sphere (the world
// whose ground is a mesh: the sphere sits at the lowest the ground goes and the mesh covers it nearly everywhere); the scenes are a race at Mars, low flight at the terminator, 50 km and 270 km up,
// the seam where the last ring ends, and a moon seen from its surface.
//
//   node tools/gpu-parity.mjs ball                     every scene at 1x and 2x
//   node tools/gpu-parity.mjs ball ball50              the scenes named (any part of the name)
//   node tools/gpu-parity.mjs ball --ball-shots DIR    the pictures: DIR/<scene>.png (processor | card before | card now), and each alone
//   node tools/gpu-parity.mjs ball --ball-times FILE   the frame times of each scene (SwiftShader: the processor standing in for a card)
import fs from 'node:fs';
import path from 'node:path';
import { encodePng, decodePng } from './png.mjs';

const fmt = (x, d = 1) => (x == null ? '-' : x.toFixed(d));
const sy = (x) => (x ? JSON.stringify(x).replace(/"/g, '') : '[]');

export async function runBall({ browser, base, page, want, scales, reps, shotsDir, timesFile }) {
  let failed = false;
  const p = await page('/dev/gpu-parity.html?renderer=gpu&gpuground=1');
  await p.waitForFunction(() => window.parityBallReady, null, { timeout: 300000 });
  const names = await p.evaluate(() => window.parityBall.SHOTS);
  const own = want.filter((w) => w !== 'ball');
  const only = own.length ? names.filter((n) => own.some((w) => n.toLowerCase().includes(w.toLowerCase()))) : null;
  const out = await p.evaluate((o) => window.parityBall.run(o), { scales, reps, only });
  console.log(`\nthe near world's ball on the card: ${out.renderer || '-'} (${out.decision.path}${out.decision.softwareGpu ? ', a software one: the times are the processor standing in for a card' : ''})`);
  if (out.decision.path !== 'gpu') { console.log(`no GPU here: ${out.decision.reason}`); return true; }
  const cols = ['scene', 's', 'ball%', 'ball<=8%', 'seam px', 'seam<=8%', 'vs cpu<=8%', 'before<=8%', 'vs before<=8%', 'syncs before', 'syncs now', 'rb', 'cpu ms', 'before ms', 'now ms', 'ball cpu ms'];
  const rows = out.results.map((r) => [r.shot, `${r.s}`, fmt(r.ballPct), r.ballVsCpu ? fmt(r.ballVsCpu.le8, 2) : '-', `${r.seamN}`, r.seamN ? fmt(r.seamVsCpu.le8, 2) : '-', fmt(r.vsCpu.le8, 2), fmt(r.beforeVsCpu.le8, 2), fmt(r.vsBefore.le8, 3), sy(r.trips.before.syncs), sy(r.trips.after.syncs), `${r.trips.after.readbacks}`, fmt(r.ms.cpu), fmt(r.ms.before), fmt(r.ms.after), r.ballMs.before == null ? '-' : fmt(r.ballMs.before)]);
  const wid = cols.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r) => r.map((v, i) => (i === 0 || i === 9 || i === 10 ? v.padEnd(wid[i]) : v.padStart(wid[i]))).join('  ');
  console.log(line(cols)); for (const r of rows) console.log(line(r));
  console.log('  ball%: the share of the picture whose first hit is the ball (the processor\'s depth); ball<=8%: those pixels within 8 levels of the processor\'s; seam: pixels within 3 of the ball\'s edge; vs cpu / before: the whole frame within 8 levels of the processor\'s and of the card\'s frame with the processor\'s ball (before); vs before: the card now against the card before; syncs: what brought the frame back (stats.gpuFrame.syncs); rb: readbacks; ball cpu ms: the processor\'s own time in the ball, the card\'s frame before.');
  for (const r of out.results) for (const [n, ok] of r.verdicts) { console.log(`${ok ? 'PASS' : 'FAIL'} ${r.shot} ${r.s}x: ${n}`); failed ||= !ok; }
  // as the game would route it on this card (the worlds' own cost)
  for (const n of names.filter((x) => !only || only.includes(x))) {
    const q = await p.evaluate((n) => window.parityBall.routed(n), n);
    console.log(`     ${n}: routed by this card's own cost: ${q.sent ? 'sent' : 'kept on the processor'}${q.ball ? ' (the ball in the run)' : ''}; syncs before ${sy(q.syncs.before)}, now ${sy(q.syncs.after)}`);
  }
  // resolution: nothing in the run is the picture's size
  const at = await p.evaluate(() => window.parityBall.planAt(window.parityBall.SHOTS.includes('ball50') ? 'ball50' : window.parityBall.SHOTS[0]));
  const a1 = at[1].run, a2 = at[2].run, resOk = !!(a1 && a2 && a1.ball && a2.ball && a1.ok && a2.ok && a1.n === a2.n && at[2].w === 2 * at[1].w && Math.abs(at[2].focal - 2 * at[1].focal) < 1e-6);
  console.log(`${resOk ? 'PASS' : 'FAIL'} resolution: at ${at[1].w}x${at[1].h} and ${at[2].w}x${at[2].h} (focal ${fmt(at[1].focal, 0)} and ${fmt(at[2].focal, 0)}) the same run (${a1 && a1.n} entries, the ball in it and drawn: ${a1 && a1.ball && a1.ok} and ${a2 && a2.ball && a2.ok})`);
  failed ||= !resOk;
  // the ways back to the processor
  const lost = await p.evaluate(() => window.parityBall.lost());
  if (!lost.skipped) {
    const ok = lost.onCard && lost.whileLost.eqPct >= 99.9 && lost.restored.ball && lost.restored.le8 >= 98;
    console.log(`${ok ? 'PASS' : 'FAIL'} the card lost with the ball on it: it was on the card (${lost.onCard}), the frame asked for while it's gone is the processor's (${fmt(lost.whileLost.eqPct, 2)}% the same as SOFTWARE's); restored, the ball on the card again (${lost.restored.ball}, ${fmt(lost.restored.le8, 2)}% within 8)`);
    failed ||= !ok;
  }
  const fail = await p.evaluate(() => window.parityBall.failing());
  const fOk = !!(fail.failedRun && fail.failedRun.ball && !fail.failedRun.ok && fail.vsBefore.le8 >= 99.5 && fail.ok);
  console.log(`${fOk ? 'PASS' : 'FAIL'} a card that fails the ball's pass: the processor draws the ball (and the ground over it) the same frame: ${fmt(fail.vsBefore.le8, 3)}% within 8 of the frame the processor's ball always gave (syncs ${sy(fail.syncs)}); the next frame the card's again (${fail.ok})`);
  failed ||= !fOk;
  if (timesFile) {
    const head = `${out.renderer || '-'}: ${out.decision.softwareGpu ? 'a SOFTWARE card (SwiftShader): the processor standing in for a card, so the card\'s times say what the path costs to emulate, not what a real card would take' : 'a real card'}`;
    const cw = [14, 3, 9, 9, 9, 11];
    const row = (a) => a.map((v, i) => (i === 0 ? String(v).padEnd(cw[i]) : String(v).padStart(cw[i]))).join('  ');
    const lines = [`the near world's ball (render-post.js worlds(), gpu-worlds.js canDraw), headless Chromium, ${head}`, `medians of ${reps} frames (ms) at render scale 1 and 2, the picture 320 x 180 at 1x; frame = the whole draw of the flight renderer in the one GPU frame (the ground on the card): the ball the processor's (before) against the ball on the card (now)`, '', row(['scene', 's', 'cpu frame', 'before', 'now', 'ball on cpu'])];
    for (const r of out.results) lines.push(row([r.shot, r.s, fmt(r.ms.cpu), fmt(r.ms.before), fmt(r.ms.after), r.ballMs.before == null ? '-' : fmt(r.ballMs.before)]));
    fs.mkdirSync(path.dirname(path.resolve(timesFile)), { recursive: true });
    fs.writeFileSync(timesFile, `${lines.join('\n')}\n`);
    console.log(`times in ${timesFile}`);
  }
  await p.context().close();

  if (shotsDir) {
    fs.mkdirSync(shotsDir, { recursive: true });
    // the processor's, the card with the processor's ball and the card with the ball on it, each alone at render scale 3 (device scale 3), and side by side
    const todo = only || names;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 3 });
    const q = await ctx.newPage();
    await q.goto(`${base}/dev/gpu-parity.html?renderer=gpu&gpuground=1`);
    await q.waitForFunction(() => window.parityBallReady, null, { timeout: 300000 });
    for (const n of todo) {
      for (const which of ['cpu', 'before', 'after']) {
        const id = await q.evaluate(([n, which]) => window.parityBall.picture(n, 3, which, 1), [n, which]);
        const { w, h } = await q.evaluate((id) => window.parityBall.showAlone(id), id);
        await q.screenshot({ path: path.join(shotsDir, `${which === 'cpu' ? 'cpu' : which === 'before' ? 'gpu-before' : 'gpu'}-${n}.png`), clip: { x: 0, y: 0, width: w, height: h } });
      }
      const P = ['cpu', 'gpu-before', 'gpu'].map((k) => decodePng(fs.readFileSync(path.join(shotsDir, `${k}-${n}.png`)))), gap = 6, A = P[0], W = P.reduce((s, x) => s + x.w, 0) + gap * (P.length - 1), data = new Uint8Array(W * A.h * 4).fill(24);
      let x0 = 0;
      for (const B of P) { for (let y = 0; y < A.h; y++) data.set(B.data.subarray(y * B.w * 4, (y + 1) * B.w * 4), (y * W + x0) * 4); x0 += B.w + gap; }
      fs.writeFileSync(path.join(shotsDir, `${n}.png`), encodePng({ w: W, h: A.h, data }));
    }
    await ctx.close();
    console.log(`pictures in ${shotsDir}`);
  }
  return failed;
}
