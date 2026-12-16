// The models' part of tools/gpu-parity.mjs: dev/gpu-parity.html's models section (dev/gpu-models-parity.js) run in the
// page the tool opened, its table printed and judged, the pictures taken (CPU against GPU, at device scale 1 and at 3 with
// the picture drawn at render scale 3), and the card lost between frames. Returns true where anything failed.
//
//   node tools/gpu-parity.mjs models                       every shot at 1x, 2x and 3x
//   node tools/gpu-parity.mjs models dogfight hangar       the shots named (any part of the name)
//   node tools/gpu-parity.mjs models --model-shots DIR     the pictures, CPU and GPU, each at scale 1 and at scale 3 (docs/gpu-models/)
//                                         --model-diffs     with them, a picture of where the two differ (largest channel x 4)
import fs from 'node:fs';
import path from 'node:path';

const fmt = (x, d = 1) => (x == null ? '-' : x.toFixed(d));

export async function runModels({ browser, base, page, ready, want, scales, reps, shotsDir, diffs = false }) {
  let failed = false;
  const p = await page('/dev/gpu-parity.html');
  await ready(p);
  await p.waitForFunction(() => window.parityModelsReady, null, { timeout: 120000 });
  const names = await p.evaluate(() => window.parityModels.SHOTS);
  const own = want.filter((w) => w !== 'models');
  const only = own.length ? names.filter((n) => own.some((w) => n.toLowerCase().includes(w.toLowerCase()))) : null;
  const out = await p.evaluate((o) => window.parityModels.run(o), { scales, reps, only });
  console.log(`\nthe models on the card: ${out.renderer || '-'} (${out.decision.path}${out.decision.softwareGpu ? ', a software one' : ''})`);
  if (out.decision.path !== 'gpu') { console.log(`no GPU here: ${out.decision.reason}`); return true; }
  const cols = ['shot', 's', 'inst', 'polys', 'box%', 'same%', '<=2%', '<=8%', 'box<=8%', 'max', 'covXor%', 'zBad%', 'readbacks', 'before', 'uploads', 'things cpu', 'things gpu', 'pass ms', 'frame cpu', 'frame gpu'];
  const rows = out.results.map((r) => {
    const c = r.cmp, m = r.ms, t = r.trips, sc = r.scene;
    return [r.shot, `${r.s}`, sc ? `${sc.instances}` : '-', sc ? `${sc.polys}` : '-', sc ? fmt((100 * sc.px) / (r.w * r.h)) : '-', fmt(c.eqPct, 2), fmt(c.le2, 2), fmt(c.le8, 2), fmt(c.boxLe8, 2), `${c.max}`, fmt(c.covXorPct, 3), fmt(c.zBadPct, 2), `${t.readbacks}`, `${t.readbacksBefore}`, `${t.modelUploads}`, fmt(m.swThings), fmt(m.gpThings), fmt(m.pass), fmt(m.swFrame), fmt(m.gpFrame)];
  });
  const wid = cols.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r) => r.map((v, i) => (i === 0 ? v.padEnd(wid[i]) : v.padStart(wid[i]))).join('  ');
  console.log(line(cols));
  for (const r of rows) console.log(line(r));
  for (const r of out.results) {
    const bad = r.verdicts.filter(([, ok]) => !ok).map(([n]) => n);
    if (bad.length) { failed = true; console.log(`FAIL ${r.shot} ${r.s}x: ${bad.join('; ')}`); }
  }
  for (const r of out.results) if (r.cmp.first) console.log(`  first >8 at ${r.shot} ${r.s}x: pixel ${r.cmp.first[0]},${r.cmp.first[1]} cpu ${r.cmp.first[2]} gpu ${r.cmp.first[3]} z ${r.cmp.first[4]} vs ${r.cmp.first[5]}; alpha differs at ${r.cmp.alpha}`);
  const one = out.results.filter((r) => r.s === Math.min(...scales));
  if (one.length) console.log(`readbacks a frame, each shot (${fmt(Math.min(...scales), 0)}x): after (models in one pass) ${one.map((r) => `${r.shot} ${r.trips.readbacks}`).join(', ')}; before (models on the processor) ${one.map((r) => `${r.shot} ${r.trips.readbacksBefore}`).join(', ')}`);
  // the glass's gloss on the card alone: against the processor with the gloss off the card is brighter over the glass (and nowhere darker); against the processor with it on, they agree
  if (!own.length || own.some((w) => 'racercanopyclose'.includes(w.toLowerCase()) || 'racercanopy'.includes(w.toLowerCase()))) {
    const g = await p.evaluate(() => window.parityModels.glassOnly());
    const gOk = g.lifted > 100 && g.maxLift > 40 && g.onLe8 >= 98;
    console.log(`${gOk ? 'ok  ' : 'FAIL'} the glass's gloss on the card alone (racerCanopyClose, 1x): against the processor with it off ${fmt(g.offLe8, 2)}% within 8 levels, the card brighter on ${g.lifted} pixels (largest lift ${fmt(g.maxLift, 0)} levels), ${g.darker} of them not lifted on the processor with it on; against the processor with it on ${fmt(g.onLe8, 2)}% within 8`);
    failed ||= !gOk;
  }
  // the card lost between frames
  const lost = await p.evaluate(() => window.parityModels.lost());
  const lostOk = lost.before.ok && lost.next.identical && !lost.next.ok && lost.decisionLost.reason === 'lost' && lost.decisionRestored.path === 'gpu' && lost.after.ok && lost.after.le8 >= 98 && lost.after.covXorPct <= 0.1;
  console.log(`${lostOk ? 'ok  ' : 'FAIL'} the card lost between frames: it drew the models before (${lost.before.ok}), the next frame the processor's (same as SOFTWARE: ${lost.next.identical}, drawn on the card: ${lost.next.ok}), decision lost -> ${lost.decisionLost.reason}; restored: ${lost.decisionRestored.path}, the models on the card again (${lost.after.ok}, ${fmt(lost.after.le8, 2)}% within 8)`);
  failed ||= !lostOk;
  // nothing in the scene is the picture's size: the same frame at render scales 1 and 2 handed the card the same instances
  const at = await p.evaluate(() => window.parityModels.planAt('dogfight'));
  const resOk = at[1].scene && at[2].scene && at[1].scene.instances === at[2].scene.instances && at[1].scene.polys === at[2].scene.polys && at[2].w === 2 * at[1].w && at[2].focal === 2 * at[1].focal;
  console.log(`${resOk ? 'ok  ' : 'FAIL'} resolution: a frame at ${at[1].w}x${at[1].h} (focal ${fmt(at[1].focal, 0)}) and at ${at[2].w}x${at[2].h} (focal ${fmt(at[2].focal, 0)}) hands the card the same ${at[1].scene && at[1].scene.instances} instances and ${at[1].scene && at[1].scene.polys} polygons`);
  failed ||= !resOk;
  await p.context().close();

  if (shotsDir) {
    fs.mkdirSync(shotsDir, { recursive: true });
    // CPU and GPU of each shot: device scale 1 with the picture at render scale 1, and device scale 3 with the picture at render scale 3 (a pixel of it a device pixel)
    const todo = only || names;
    for (const k of [1, 3]) {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: k });
      const q = await ctx.newPage();
      await q.goto(`${base}/dev/gpu-parity.html`);
      await q.waitForFunction(() => window.parityModelsReady, null, { timeout: 120000 });
      for (const n of todo) for (const which of diffs ? ['sw', 'gp', 'diff'] : ['sw', 'gp']) {
        const id = await q.evaluate(([n, k, which]) => window.parityModels.picture(n, k, which, 1), [n, k, which]);
        const { w, h } = await q.evaluate((id) => window.parityModels.showAlone(id), id);
        await q.screenshot({ path: path.join(shotsDir, `${which === 'sw' ? 'cpu' : which === 'gp' ? 'gpu' : 'diff'}-${n}_${k}x.png`), clip: { x: 0, y: 0, width: w, height: h } });
      }
      await ctx.close();
    }
    console.log(`pictures in ${shotsDir}`);
  }
  return failed;
}
