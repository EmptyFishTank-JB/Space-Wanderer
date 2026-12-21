// Renders each generated material (src/flight/gen/terrain-materials-glsl.js) as a tile in headless Chromium (SwiftShader, WebGL2, float targets) and compares it with Blender's own bake of the
// same tile (tools/blender/mat2glsl/bake_reference.py, Cycles): the mean and max absolute difference per channel, per material.
//   node tools/mat-check.mjs [--size 256] [--ref dir] [--out dir] [--json file] [--tol 0.02] [name ...]     (BPY_PYTHON names the python with bpy; --ref uses bakes already made)
// Writes the GLSL tiles to --out (same .f32 layout as the bakes) so tools/blender/mat2glsl/sheet.py can draw them. Exit 1 if a mean difference is over --tol.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadChromium, launchOptions } from './browser-launch.mjs';
import { bpyPython } from './mat2glsl.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CHANNELS = ['albedo r', 'albedo g', 'albedo b', 'height', 'roughness', 'emit r', 'emit g', 'emit b'];

/** The materials' tiles from their GLSL, in a page on the card: Float32Array size*size*8 a material, rows bottom-up, [albedo rgb, height, rough, emit rgb]. */
export async function renderTiles(page, mod, size, names) {
  const out = await page.evaluate(({ lib, funcs, size, items }) => {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const gl = c.getContext('webgl2');
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('no WebGL2 float targets');
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, size, size);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, size, size);
    const vs = '#version 300 es\nvoid main(){ vec2 v = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(v * 2.0 - 1.0, 0.0, 1.0); }';
    const res = {};
    for (const it of items) {
      const fsrc = `#version 300 es\nprecision highp float; precision highp int;\nout vec4 o; uniform int uMode;\n${lib}\n${funcs}\nvoid main(){ vec2 uv = gl_FragCoord.xy / ${size}.0; MatSample m = mat_${it.name}(vec3(uv * ${it.tile.toFixed(6)}, 0.0)); o = uMode == 0 ? vec4(m.albedo, m.height) : vec4(m.rough, m.emit); }`;
      const p = gl.createProgram();
      for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fsrc]]) { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(it.name + ': ' + gl.getShaderInfoLog(sh)); gl.attachShader(p, sh); }
      gl.linkProgram(p); gl.useProgram(p);
      const a = new Float32Array(size * size * 4), b = new Float32Array(size * size * 4);
      gl.uniform1i(gl.getUniformLocation(p, 'uMode'), 0); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, size, size, gl.RGBA, gl.FLOAT, a);
      gl.uniform1i(gl.getUniformLocation(p, 'uMode'), 1); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, size, size, gl.RGBA, gl.FLOAT, b);
      const o = new Float32Array(size * size * 8);
      for (let i = 0; i < size * size; i++) o.set([a[i * 4], a[i * 4 + 1], a[i * 4 + 2], a[i * 4 + 3], b[i * 4], b[i * 4 + 1], b[i * 4 + 2], b[i * 4 + 3]], i * 8);
      let s = ''; const u8 = new Uint8Array(o.buffer); for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192));
      res[it.name] = btoa(s);
      gl.deleteProgram(p);
    }
    return res;
  }, { lib: mod.MATERIAL_LIB, funcs: mod.MATERIAL_FUNCS, size, items: names.map((n) => ({ name: n, tile: mod.MATERIALS.find((m) => m.name === n).tile_m })) });
  const r = {};
  for (const [k, v] of Object.entries(out)) { const buf = Buffer.from(v, 'base64'); r[k] = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4); }
  return r;
}

export const FP = 8; // the fingerprint: the tile's block means, FP x FP blocks, per channel
export function blockMeans(a, size) {
  const n = size / FP, out = [];
  for (let by = 0; by < FP; by++) for (let bx = 0; bx < FP; bx++) for (let c = 0; c < 8; c++) { let s = 0; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) s += a[((by * n + y) * size + bx * n + x) * 8 + c]; out.push(+(s / (n * n)).toFixed(4)); }
  return out;
}
export function compare(a, b) {
  const n = a.length / 8, mean = new Array(8).fill(0), max = new Array(8).fill(0);
  for (let i = 0; i < n; i++) for (let c = 0; c < 8; c++) { const d = Math.abs(a[i * 8 + c] - b[i * 8 + c]); mean[c] += d; if (d > max[c]) max[c] = d; }
  return { mean: mean.map((x) => x / n), max };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
  const flags = new Set(['--size', '--ref', '--out', '--json', '--tol', '--fingerprint']);
  const want = args.filter((a, i) => !a.startsWith('--') && !flags.has(args[i - 1]));
  const size = Number(opt('--size', 256)), tol = Number(opt('--tol', 0.02));
  const mod = await import(pathToFileURL(path.join(ROOT, 'src/flight/gen/terrain-materials-glsl.js')).href);
  const names = mod.MATERIALS.map((m) => m.name).filter((n) => !want.length || want.includes(n));
  let ref = opt('--ref', '');
  const fpFile = opt('--fingerprint', path.join(ROOT, 'assets/materials/blender-fingerprint.json'));
  const haveBpy = !!ref || spawnSync(bpyPython(), ['-c', 'import bpy'], { encoding: 'utf8' }).status === 0;
  if (!haveBpy) {
    // no Blender here: the committed fingerprint of Blender's own bake (8 x 8 block means), against the same blocks of the card's tile
    const fp = JSON.parse(fs.readFileSync(fpFile, 'utf8')); const chromium0 = await loadChromium(); const br = await chromium0.launch(launchOptions(false)); const pg = await (await br.newContext()).newPage();
    const tl = await renderTiles(pg, mod, fp.size, names); await br.close();
    let bad0 = 0;
    for (const n of names) { const a = blockMeans(tl[n], fp.size), b = fp.mats[n]; let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]); d /= a.length; if (d > 0.01) bad0++; console.log(n.padEnd(14), 'block-mean difference', d.toFixed(5)); }
    console.log(bad0 ? `${bad0} over 0.01 (fingerprint)` : 'all within 0.01 (fingerprint: no Blender here)');
    process.exit(bad0 ? 1 : 0);
  }
  if (!ref) {
    ref = fs.mkdtempSync(path.join(os.tmpdir(), 'matref-'));
    const r = spawnSync(bpyPython(), [path.join(ROOT, 'tools/blender/mat2glsl/bake_reference.py'), path.join(ROOT, 'assets/materials/terrain-materials.blend'), ref, String(size), ...names], { encoding: 'utf8' });
    if (r.status) { console.error('the Blender bake failed:\n' + (r.stderr || r.stdout).slice(-1500)); process.exit(3); }
  }
  const chromium = await loadChromium();
  const browser = await chromium.launch(launchOptions(false));
  const page = await (await browser.newContext()).newPage();
  const tiles = await renderTiles(page, mod, size, names);
  await browser.close();
  const outDir = opt('--out', ''); if (outDir) { fs.mkdirSync(outDir, { recursive: true }); fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify({ size, mats: Object.fromEntries(names.map((n) => [n, { tile_m: mod.MATERIALS.find((m) => m.name === n).tile_m }])) })); }
  const report = {}; let bad = 0;
  console.log('material       albedo(mean/max)    height(mean/max)    rough(mean/max)     emit(mean)');
  for (const n of names) {
    const b = new Float32Array(new Uint8Array(fs.readFileSync(path.join(ref, n + '.f32'))).buffer);
    if (outDir) fs.writeFileSync(path.join(outDir, n + '.f32'), Buffer.from(tiles[n].buffer));
    const c = compare(tiles[n], b), avg = (i, j) => { let s = 0, m = 0; for (let k = i; k <= j; k++) { s += c.mean[k]; m = Math.max(m, c.max[k]); } return [s / (j - i + 1), m]; };
    const al = avg(0, 2), h = avg(3, 3), r = avg(4, 4), e = avg(5, 7);
    report[n] = { albedo: al, height: h, rough: r, emit: e };
    if (Math.max(al[0], h[0], r[0], e[0]) > tol) bad++;
    console.log(n.padEnd(14), [al, h, r].map((x) => `${x[0].toFixed(4)} / ${x[1].toFixed(3)}`.padEnd(19)).join(' '), e[0].toFixed(4));
  }
  if (args.includes('--write-fingerprint')) {
    const fp = { size, note: 'block means (8 x 8 blocks x 8 channels: albedo rgb, height, roughness, emission rgb) of Blender\'s own bake of each material tile; tools/mat-check.mjs --write-fingerprint', mats: {} };
    for (const n of names) fp.mats[n] = blockMeans(new Float32Array(new Uint8Array(fs.readFileSync(path.join(ref, n + '.f32'))).buffer), size);
    fs.writeFileSync(fpFile, JSON.stringify(fp));
  }
  if (opt('--json', '')) fs.writeFileSync(opt('--json', ''), JSON.stringify({ size, tol, materials: report }, null, 1));
  console.log(bad ? `${bad} material(s) over the tolerance ${tol}` : `all within ${tol}`);
  process.exit(bad ? 1 : 0);
}
