// A race's effects on the card (stage 4 of the races on the GPU): dev/gpu-parity.html's fx section (dev/gpu-fx-parity.js) run in the page the tool opened, its table printed and judged as PASS / FAIL
// lines, the pictures taken (the processor's on the left, the card's with the effects on the right), the ways back. The effects are the card's only, so besides the cheap comparison of the card's frame with
// the effects off against the processor's (it catches card bugs in everything but the effects) each effect is checked on its own: the same scene with that effect left out, the pixels it changes counted,
// and the frame's trips (syncs, readbacks) read.
//
//   node tools/gpu-parity.mjs fx                    every scene at 1x and 2x
//   node tools/gpu-parity.mjs fx fxWater            the scenes named (any part of the name)
//   node tools/gpu-parity.mjs fx --fx-shots DIR     the pictures: DIR/<scene>.png, the processor's (left) and the card's (right) side by side, and each alone (cpu-<scene>.png, gpu-<scene>.png)
//   node tools/gpu-parity.mjs fx --fx-times FILE    the frame times of each scene (SwiftShader: the processor standing in for a card)
import fs from 'node:fs';
import path from 'node:path';
import { encodePng, decodePng } from './png.mjs';

const fmt = (x, d = 1) => (x == null ? '-' : x.toFixed(d));
/** The pixels an effect must change at render scale s (the scenes are 320 x 180 at 1x): a few hundred a scale squared, a cut-down share of what they showed when the verdicts were written. */
const MIN = { particles: 800, shadows: 300, lamps: 1500, clouds: 2000 };

export async function runFx({ browser, base, page, want, scales, reps, shotsDir, timesFile }) {
  let failed = false;
  const p = await page(`/dev/gpu-parity.html?renderer=gpu${process.env.SMOKE_OLD ? '&smokeold=1' : ''}`) /* (SMOKE_OLD=1: the stage before's additive puffs, for the before pictures) */;
  await p.waitForFunction(() => window.parityFxReady, null, { timeout: 300000 });
  const names = await p.evaluate(() => window.parityFx.SCENES);
  const own = want.filter((w) => w !== 'fx');
  const only = own.length ? names.filter((n) => own.some((w) => n.toLowerCase().includes(w.toLowerCase()))) : null;
  const out = await p.evaluate((o) => window.parityFx.run(o), { scales, reps, only });
  console.log(`\na race's effects on the card: ${out.renderer || '-'} (${out.decision.path}${out.decision.softwareGpu ? ', a software one: the times are the processor standing in for a card' : ''})`);
  if (out.decision.path !== 'gpu') { console.log(`no GPU here: ${out.decision.reason}`); return true; }
  const cols = ['scene', 's', 'cpu~off <=8%', 'particles', 'lines', 'draws', 'syncs off', 'syncs on', 'rb off', 'rb on', 'parts (pixels each changes)', 'cpu ms', 'off ms', 'on ms'];
  const rows = out.results.map((r) => {
    const f = r.on.frame || {}, o = r.off.frame || {}, x = r.on.fx || {};
    return [r.scene, `${r.s}`, fmt(r.cpuVsOff.le8), `${x.discs ?? '-'}`, `${x.lines ?? '-'}`, `${x.draws ?? '-'}`, JSON.stringify(o.syncs || []).replace(/"/g, ''), JSON.stringify(f.syncs || []), `${o.readbacks ?? '-'}`, `${f.readbacks ?? '-'}`, Object.entries(r.parts).map(([k, v]) => `${k} ${v.changed}`).join(', '), fmt(r.ms.cpu), fmt(r.ms.off), fmt(r.ms.on)];
  });
  const wid = cols.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r) => r.map((v, i) => (i === 0 || i === 10 ? v.padEnd(wid[i]) : v.padStart(wid[i]))).join('  ');
  console.log(line(cols)); for (const r of rows) console.log(line(r));
  console.log('  cpu~off <=8%: the processor\'s frame against the card\'s with the effects off (the cheap parity: card bugs show here); particles/lines: what the card drew (a burn\'s trail and glow, the cues\' puffs and streaks); syncs/rb: the frame\'s trips to the processor with the effects off (the stage before) and on; parts: the pixels each effect changes on its own (the frame with only it left out, against the full one).');
  for (const r of out.results) {
    const v = [];
    const f = r.on.frame, k = r.s * r.s;
    v.push(['the frame is the card\'s to its end (no readback, syncs empty)', !!f && f.tail && f.readbacks === 0 && (f.syncs || []).length === 0]);
    v.push([`the card's frame without the effects is the processor's within 8 levels (${fmt(r.cpuVsOff.le8)}%)`, r.cpuVsOff.le8 >= (r.kind === 'water' || r.kind === 'smoke' ? 70 : 98)]);
    for (const [part, c] of Object.entries(r.parts)) v.push([`${part}: ${c.changed} pixels changed on their own (at least ${Math.round(MIN[part] * k / 4 + 1)}), the frame still with no trip back`, c.changed >= (MIN[part] * k) / 4 && c.frame.readbacks === 0 && c.frame.syncs.length === 0]);
    if (r.kind === 'clouds') v.push([`the ground's shaded by the cloud field (flags ${r.cloudFx})`, (r.cloudFx & 2) === 2]);
    if (r.kind === 'night') v.push([`the lamps' pools are per pixel (flags ${r.on.ground && r.on.ground.fx})`, !!r.on.ground && (r.on.ground.fx & 1) === 1]);
    for (const [n, ok] of v) { console.log(`${ok ? 'PASS' : 'FAIL'} ${r.scene} ${r.s}x: ${n}`); failed ||= !ok; }
  }
  // resolution: each effect's pixels grow with the picture's area (nothing in them is 320 x 180)
  for (const n of names.filter((x) => !only || only.includes(x))) {
    const a = out.results.find((r) => r.scene === n && r.s === 1), b = out.results.find((r) => r.scene === n && r.s === 2);
    if (!a || !b) continue;
    const ok = Object.keys(a.parts).every((k) => b.parts[k].changed > 3.2 * a.parts[k].changed && b.parts[k].changed < (a.kind === 'smoke' ? 7 : 4.8) * a.parts[k].changed);
    console.log(`${ok ? 'PASS' : 'FAIL'} ${n} resolution: each effect's pixels at 2x are four times its 1x (${Object.keys(a.parts).map((k) => `${k} ${a.parts[k].changed} -> ${b.parts[k].changed}`).join(', ')})`);
    failed ||= !ok;
  }
  // the particles' place and depth, and the belt haze's arithmetic, on frames of known depth
  const d = await p.evaluate(() => window.parityFx.depthCheck());
  const dOk = !!d && d.ok && d.near === 0 && d.far > 100 && d.brightFar > 100 && d.darkNear <= 21;
  console.log(`${dOk ? 'PASS' : 'FAIL'} depth: a disc and a line behind a near wall and in front of a far one: lit on the far side only (${d && d.far} pixels), none on the near side (${d && d.near}), the disc's middle at the camera axis' pixel`);
  failed ||= !dOk;
  const sm = await p.evaluate(() => window.parityFx.smokeCheck());
  const smOk = !!sm && sm.ok && sm.darkened > 20 && sm.thinMax <= 10 + 24 && sm.nearChanged === 0 && sm.checkerHaze < 0.7 * sm.checkerPlain;
  console.log(`${smOk ? 'PASS' : 'FAIL'} smoke: a dark puff darkens a bright picture by ${sm && sm.darkened} (alpha, not additive), thin smoke leaves a dark picture at most ${sm && sm.thinMax} (from 10), the near wall's half is untouched (${sm && sm.nearChanged} changed), thick haze snaps a one-pixel checker to blocks (neighbors differing ${sm && sm.checkerPlain} -> ${sm && sm.checkerHaze}), ${sm && sm.last && sm.last.smoke} puffs, ${sm && sm.last && sm.last.smokeBytes} bytes`);
  failed ||= !smOk;
  const b = await p.evaluate(() => window.parityFx.beltCheck());
  const bOk = !!b && b.bad === 0 && b.changed > 1000;
  console.log(`${bOk ? 'PASS' : 'FAIL'} belt haze: the card's pass against the processor's loop on a ramp of depths: ${b && b.changed} pixels hazed, ${b && b.bad} off by more than a level (largest ${b && b.maxd})`);
  failed ||= !bOk;
  // the ways back
  const lost = await p.evaluate(() => window.parityFx.lost());
  const ok1 = lost.before.onCard, ok2 = lost.under.diff === 0 && !lost.under.onCard, ok3 = lost.between.diff === 0 && lost.decisionLost.reason === 'lost', ok4 = lost.decisionRestored.path === 'gpu' && lost.after.onCard;
  console.log(`${ok1 ? 'PASS' : 'FAIL'} lost: the card drew the frame with the effects before it was lost (${lost.before.onCard})`);
  console.log(`${ok2 ? 'PASS' : 'FAIL'} lost: the card lost UNDER a frame that asked for the effects: the processor drew it, the same bytes as SOFTWARE (${lost.under.diff} differ)`);
  console.log(`${ok3 ? 'PASS' : 'FAIL'} lost: the card lost between frames: the decision falls to the processor (${lost.decisionLost.reason}), the frame the same bytes as SOFTWARE (${lost.between.diff} differ)`);
  console.log(`${ok4 ? 'PASS' : 'FAIL'} lost: restored (${lost.decisionRestored.path}), the effects on the card again (${lost.after.onCard})`);
  const w = lost.wanted, okw = w.real && !w.software && w.softwareAsked && !w.onSoftware;
  console.log(`${okw ? 'PASS' : 'FAIL'} gating: gpuFxWanted ${JSON.stringify(w)} (a real card yes, a software one only with ?gpufx=1, never on SOFTWARE)`);
  failed ||= !(ok1 && ok2 && ok3 && ok4 && okw);
  if (timesFile) {
    const head = `${out.renderer || '-'}: ${out.decision.softwareGpu ? 'a SOFTWARE card (SwiftShader): the processor standing in for a card, so the card\'s times say what the path costs to emulate and what it sends, not what a real card would take' : 'a real card'}`;
    const lines = [`a race's effects on the card (gpu-fx*.js), headless Chromium, ${head}`, `medians of ${reps} frames (ms) at render scale 1 and 2, the picture 320 x 180 at 1x; the whole flight renderer's draw`, '', ['scene'.padEnd(10), 's', 'cpu ms'.padStart(8), 'off ms'.padStart(8), 'on ms'.padStart(8), 'discs'.padStart(6), 'lines'.padStart(6), 'up KB'.padStart(6), 'smoke'.padStart(6), 'smoke KB'.padStart(8), 'syncs off'.padEnd(18), 'syncs on', 'rb off/on'].join('  ')];
    for (const r of out.results) lines.push([r.scene.padEnd(10), String(r.s), fmt(r.ms.cpu).padStart(8), fmt(r.ms.off).padStart(8), fmt(r.ms.on).padStart(8), String(r.on.fx ? r.on.fx.discs : '-').padStart(6), String(r.on.fx ? r.on.fx.lines : '-').padStart(6), (r.on.fx ? fmt(r.on.fx.bytes / 1024, 0) : '-').padStart(6), String(r.on.fx ? r.on.fx.smoke : '-').padStart(6), (r.on.fx ? fmt(r.on.fx.smokeBytes / 1024, 1) : '-').padStart(8), JSON.stringify(r.off.frame.syncs).replace(/"/g, '').padEnd(18), JSON.stringify(r.on.frame.syncs), `${r.off.frame.readbacks}/${r.on.frame.readbacks}`].join('  '));
    lines.push('', 'off: the card\'s one frame with the effects off (the stage before: the burns and cues through the blend list, the processor\'s belt haze and shadows over water, which bring the frame back); on: the effects on the card. cpu: RENDERER on SOFTWARE (none of the effects).');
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
    await q.goto(`${base}/dev/gpu-parity.html?renderer=gpu`);
    await q.waitForFunction(() => window.parityFxReady, null, { timeout: 300000 });
    for (const n of todo) {
      for (const which of ['sw', 'gp']) {
        const id = await q.evaluate(([n, which]) => window.parityFx.picture(n, 3, which, 1), [n, which]);
        const { w, h } = await q.evaluate((id) => window.parityFx.showAlone(id), id);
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
