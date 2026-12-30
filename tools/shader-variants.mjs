// Which part of a slow program Direct3D's compiler spends its time on (docs/engine/d3d-shaders.md): the near sea's slowest programs as this checkout builds them (seaSources), each also with
// one suspect taken out (its function's body made a stub, then the program cut again to what main() reaches: glsl-strip.js), written as a sources file tools/shader-build-times.mjs can time:
//   node tools/shader-variants.mjs [--out docs/engine/d3d-shaders/variants.json]
//   node tools/shader-build-times.mjs --realgpu --angle d3d11 --sources docs/engine/d3d-shaders/variants.json --out docs/engine/d3d-shaders/variants
// A variant's picture is wrong (that is the point): it is for timing only. Each base and variant is also measured by tools/glsl-audit.mjs here (inlined size), so the build time can be set beside it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { seaSources } from '../src/flight/gpu-sea-draw.js';
import { stripGlsl } from '../src/render/gpu/glsl-strip.js';
import { auditGlsl } from './glsl-audit.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(ROOT, opt('--out', 'docs/engine/d3d-shaders/variants.json'));

/** src with the body of every top-level function called `name` replaced by `body` (returns null if there is none). */
export function stubFunction(src, name, body) {
  const re = new RegExp(`(^|\\n)([ \\t]*[A-Za-z_][\\w ]*?\\b${name}\\s*\\([^;{}]*\\)\\s*)\\{`, 'g');
  let out = '', last = 0, m, n = 0;
  while ((m = re.exec(src))) {
    const open = m.index + m[0].length - 1;
    let d = 0, j = open;
    for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; }
    out += src.slice(last, open) + `{ ${body} }`; last = j + 1; n++;
    re.lastIndex = j + 1;
  }
  return n ? out + src.slice(last) : null;
}
/** Every `vec[expr]` dynamic component pick (`uS[A][i & 3]`, `vec3(...)[k]`) made a constant .x: the variant without ANGLE's dyn_index switch helpers. */
const noDynIndex = (src) => src.replace(/(\])\s*\[([^\]\[]*[a-z_][^\]\[]*)\]/g, (m, a, e) => (/^\s*[A-Z_0-9]+\s*$/.test(e) ? m : `${a}.x`));

const VARIANTS = [
  ['base', (s) => s],
  ['no 3d shade', (s) => stubFunction(s, 'c3SunLitX', 'return 1.0;')],
  ['no near clouds', (s) => stubFunction(s, 'nearClouds', 'return vec4(1.0, 0.0, 0.0, 0.0);')],
  ['no density', (s) => stubFunction(s, 'wxDens', 'return vec4(0.0);')],
  ['cheap noise', (s) => stubFunction(s, 'wxN', 'return wxH(ivec3(floor(p)));')],
  ['no dyn index', noDynIndex],
  ['one density (no light taps)', (s) => stubFunction(s, 'wxShade', 'return cc;')], // (the cloud layers' march with its light taps' copy of the density gone: what one shared call site would leave)
];
const PROGRAMS = ['far', 'nodes', 'shade px', 'mesh', 'cloud layers'];

const progs = [];
for (const name of PROGRAMS) {
  const [vs, fs0] = seaSources([name]);
  for (const [tag, make] of VARIANTS) {
    let fs = make(fs0);
    if (!fs || (tag !== 'base' && fs === fs0)) continue; // (the suspect is not in this program)
    if (tag !== 'base') fs = stripGlsl(fs);
    const a = auditGlsl(fs);
    progs.push({ vs, fs, label: `${name} ${tag}`, file: 'tools/shader-variants.mjs', inlined: a.inlined });
    console.log(`${(name + ' ' + tag).padEnd(28)} fs ${(fs.length / 1000).toFixed(1)}k  inlined ${(a.inlined / 1000).toFixed(1)}k`);
  }
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ progs, warmUp: null, skipped: [], renderer: 'variants' }));
console.log(`${progs.length} programs: ${path.relative(ROOT, OUT)}`);
