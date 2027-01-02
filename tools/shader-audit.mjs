// The static ranking of the warm-up's programs by what makes FXC (ANGLE's Direct3D 11 compiler) slow: tools/glsl-audit.mjs on each program's vertex and fragment source.
//   node tools/shader-audit.mjs [sources.json] [--top 30] [--loops] [--json out.json]
// sources.json: a list saved by tools/shader-build-times.mjs (<out>/sources-<angle>.json; default docs/engine/d3d-shaders/sources-swiftshader.json). --loops lists each program's countable loops.
// With a times file next to it (times-<angle>.json) the measured ms are put beside the estimates.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditGlsl } from './glsl-audit.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const file = path.resolve(args.find((a, i) => !a.startsWith('--') && !(i && args[i - 1].startsWith('--') && args[i - 1] !== '--loops')) || path.join(ROOT, 'docs/engine/d3d-shaders/sources-swiftshader.json'));
const TOP = Number(opt('--top', 30)), LOOPS = args.includes('--loops');
const col = JSON.parse(fs.readFileSync(file, 'utf8'));
const progs = col.progs.map((x, i) => ({ ...x, id: x.id || `${x.label}#${col.progs.slice(0, i).filter((y) => y.label === x.label).length + 1}` }));
const timesFile = file.replace(/sources-([\w-]+)\.json$/, 'times-$1.json');
const times = fs.existsSync(timesFile) && timesFile !== file ? Object.fromEntries(JSON.parse(fs.readFileSync(timesFile, 'utf8')).rows.map((r) => [r.id, r.ms])) : {};

const rows = progs.map((p) => {
  const v = auditGlsl(p.vs), f = auditGlsl(p.fs);
  return { id: p.id, file: p.file, chars: v.chars + f.chars, inlined: v.inlined + f.inlined, unrolled: v.unrolled + f.unrolled, countable: v.countable + f.countable, maxCount: Math.max(v.maxCount, f.maxCount),
    nested: v.nestedCountable + f.nestedCountable, tex: v.texInLoops.length + f.texInLoops.length, dyn: v.dynIndex.length + f.dynIndex.length, dynLocal: v.dynIndex.filter((d) => d.local).length + f.dynIndex.filter((d) => d.local).length,
    nestedBreak: v.nestedBreak || f.nestedBreak, loops: [...v.loops.map((l) => ({ ...l, stage: 'vs' })), ...f.loops.map((l) => ({ ...l, stage: 'fs' }))], ms: times[p.id] };
});
rows.sort((a, b) => b.unrolled - a.unrolled);
const k = (n) => (n / 1000).toFixed(1);
console.log('program'.padEnd(26), 'code k'.padStart(7), 'inlined k'.padStart(10), 'unrolled k'.padStart(11), 'cnt loops'.padStart(9), 'max n'.padStart(6), 'nested'.padStart(6), 'tex-in-loop'.padStart(11), 'dyn idx (local)'.padStart(16), 'measured ms'.padStart(12));
for (const r of rows.slice(0, TOP)) {
  console.log(r.id.padEnd(26), k(r.chars).padStart(7), k(r.inlined).padStart(10), k(r.unrolled).padStart(11), String(r.countable).padStart(9), String(r.maxCount).padStart(6), String(r.nested).padStart(6), String(r.tex).padStart(11), `${r.dyn} (${r.dynLocal})`.padStart(16), (r.ms === undefined ? '' : String(r.ms)).padStart(12));
  if (LOOPS) for (const l of r.loops.filter((x) => x.count !== null)) console.log(`    ${l.stage} ${l.fn}: ${l.kind} x${l.count} depth ${l.depth}  (${l.header})`);
}
const sum = (key) => rows.reduce((s, r) => s + r[key], 0);
console.log(`\n${rows.length} programs; code ${k(sum('chars'))}k, inlined ${k(sum('inlined'))}k, unrolled ${k(sum('unrolled'))}k characters`);
if (opt('--json')) fs.writeFileSync(path.resolve(opt('--json')), JSON.stringify(rows.map(({ loops, ...r }) => r), null, 1));
