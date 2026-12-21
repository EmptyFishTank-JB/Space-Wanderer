// Regenerates src/flight/gen/terrain-materials-glsl.js from assets/materials/terrain-materials.blend with tools/blender/mat2glsl (Python in bpy).
//   node tools/mat2glsl.mjs [--blend file.blend] [--out file.js]       (BPY_PYTHON names the python that has bpy; else `python3`)
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
export const bpyPython = () => process.env.BPY_PYTHON || 'python3';
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = spawnSync(bpyPython(), [path.join(ROOT, 'tools/blender/mat2glsl/mat2glsl.py'), opt('--blend', path.join(ROOT, 'assets/materials/terrain-materials.blend')), opt('--out', path.join(ROOT, 'src/flight/gen/terrain-materials-glsl.js'))], { encoding: 'utf8' });
  process.stdout.write((r.stdout || '').split('\n').filter((l) => l.startsWith('mat2glsl')).join('\n') + '\n');
  if (r.status) { process.stderr.write((r.stderr || '').split('\n').filter((l) => /mat2glsl|Error|error/.test(l)).join('\n') + '\n'); process.exit(r.status); }
}
