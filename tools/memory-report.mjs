// Two memory runs side by side (tools/memory-run.mjs; docs/engine/memory.md): each step's JS heap, ArrayBuffers, the card's bytes by category and, on a real card,
// nvidia-smi, before and after, as a markdown table; then the peaks, the models' atlas rows and the leaks each run found.
//   node tools/memory-report.mjs <before.json> <after.json>   (or one run: its timeline alone)
import fs from 'node:fs';

const [a, b] = process.argv.slice(2).map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
if (!a) { console.log('node tools/memory-report.mjs <before.json> [after.json]'); process.exit(1); }
const key = (r) => `${r.round}.${r.step}`, B = new Map((b ? b.rows : []).map((r) => [key(r), r]));
const atlasRows = (r) => { const m = r.caches && r.caches.caches && r.caches.caches['models (gpu-models-draw.js)']; return m ? (m.atlasRowsOnCard || m.atlasSize || '') : ''; };
const cell = (x, y) => (y == null ? `${x}` : `${x} / ${y}`);
console.log(`${b ? 'before / after, ' : ''}MB: ${a.card}${b ? '' : ''}\n`);
console.log('| step | JS heap | ArrayBuffers | GL total | textures | targets | buffers | atlas rows on the card |' + (a.rows.some((r) => r.nvidiaMb != null) ? ' card (nvidia-smi) |' : ''));
console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |' + (a.rows.some((r) => r.nvidiaMb != null) ? ' ---: |' : ''));
for (const r of a.rows) {
  const s = B.get(key(r)), g = (x, f) => (x ? f(x) : null);
  console.log(`| ${key(r)}${r.where && /error/.test(r.where) ? ' (error)' : ''} | ${cell(r.heapMb, g(s, (x) => x.heapMb))} | ${cell(r.backingMb, g(s, (x) => x.backingMb))} | ${cell(r.gl.mb.total, g(s, (x) => x.gl.mb.total))} | ${cell(r.gl.cat.textures, g(s, (x) => x.gl.cat.textures))} | ${cell(r.gl.cat.targets, g(s, (x) => x.gl.cat.targets))} | ${cell(r.gl.cat.buffers, g(s, (x) => x.gl.cat.buffers))} | ${cell(atlasRows(r), g(s, atlasRows))} |` + (r.nvidiaMb != null ? ` ${cell(r.nvidiaMb, g(s, (x) => x.nvidiaMb))} |` : ''));
}
const peak = (R, f) => (R.length ? Math.max(...R.map(f)) : null), mean = (R, f) => (R.length ? +(R.reduce((x, r) => x + f(r), 0) / R.length).toFixed(1) : null);
for (const [name, run] of [['before', a], ['after', b]]) {
  if (!run) continue;
  const R = run.rows;
  console.log(`\n${b ? `${name}: ` : ''}peak GL ${peak(R, (r) => r.gl.mb.total)} MB (mean ${mean(R, (r) => r.gl.mb.total)}), peak JS heap ${peak(R, (r) => r.heapMb)} MB (mean ${mean(R, (r) => r.heapMb)}), peak ArrayBuffers ${peak(R, (r) => r.backingMb || 0)} MB; ${run.crashed ? `CRASHED: ${run.crashed}` : 'no crash'}; ${run.minutes} min`);
  console.log(run.leaks && run.leaks.length ? `  leaks: ${run.leaks.map((l) => `${l.series} +${l.growth} MB`).join('; ')}` : '  leaks: none (every series came back in the last round)');
  const L = R.at(-1);
  if (L && L.residency) console.log(`  residency at the end: ${L.residency.mb} MB registered (${Object.entries(L.residency.byCategory).map(([k, v]) => `${k} ${v.mb}`).join(', ')}), budgets ${JSON.stringify(L.residency.budgetMb)}, evictions ${L.residency.evictions}`);
}
