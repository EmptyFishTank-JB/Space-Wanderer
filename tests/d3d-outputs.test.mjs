// One color output a program on Direct3D 11 (docs/engine/d3d-outputs.md). ANGLE's D3D11 backend compiles a program's pixel shader at link time for its lowest output alone; a draw into more than
// one enabled color target builds another pixel shader with FXC inside the draw, on the browser's GPU thread, alone (the owner's loading screen: 48 s, some 30 of them these builds; a pass first
// drawn in play hitched there, the sea's mesh and the clouds' march by many seconds). The frame passes are built packed on Direct3D (frame-pack.js: one RGBA32UI output, unpacked into the slot by two
// one-output programs), the depth-alone draws and the sea's nodes by one-output halves (keepOnly). Checked here:
//  - the transforms: their shape, and that they refuse what they cannot pack;
//  - every packed frame shader, the halves, the unpacks and the near sea's programs as built on Direct3D compile (glslangValidator, both depth modes; skipped where it is not installed);
//  - every source file that declares a second output is either packed where it is drawn (its draw file uses frame-pack.js) or listed here with why it keeps two or more outputs; a new one fails
//    until it is looked at;
//  - the real loading screen with the packing on (SwiftShader, ?outpack=1; skipped where Playwright is not installed): no program of more than 8,000 characters is drawn with a layout other than
//    its link's but the air's march, rays' settings and aerial perspective, which its warm-up draws there on purpose (their second build is the loading screen's, not the flight's); tools/d3d-variants.mjs's instrument.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Z_PLACEHOLDER, zGlsl, noUnroll, setLoopRule } from '../src/render/gpu/frame.js';
import { packFrameOut, packTwoFs, keepOnly, zOnlyFs, colorOnlyFs, framePassFs, unpackSources, packOn, setPackRule, PACK_OUT, UNPACK_FS } from '../src/render/gpu/frame-pack.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let GLSLANG = null;
try { execFileSync('glslangValidator', ['--version'], { stdio: 'ignore' }); GLSLANG = 'glslangValidator'; } catch { GLSLANG = null; }
const outs = (fs_) => [...fs_.matchAll(/layout\s*\(\s*location\s*=\s*(\d+)\s*\)\s*out\s+(?:highp\s+)?(\w+)\s+(\w+)/g)].map((m) => [Number(m[1]), m[2], m[3]]);
const FRAME = `#version 300 es
precision highp float;
/*Z_GLSL*/
uniform float uK;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
void main() { if (uK < 0.0) discard; oColor = vec4(uK); oDepth = zEncode(uK * 2.0); }`;

test('the frame pass packed: one RGBA32UI output written after the pass\'s own main, the two outputs plain variables', () => {
  const p = packFrameOut(FRAME);
  assert.deepEqual(outs(p), [[0, 'uvec4', PACK_OUT]]);
  assert.ok(/void framePassMain\(\)/.test(p) && /\bvec4 oColor;/.test(p) && /\bvec4 oDepth;/.test(p));
  assert.ok(/framePassMain\(\);[^]*oFramePack = uvec4\(frameHalf2\(oColor\.rg\), frameHalf2\(oColor\.ba\), zb,/.test(p), 'the color as half floats, the depth\'s bits, the color as bytes');
  assert.ok(/floatBitsToUint\(zDecode\(oDepth\)\)/.test(p), 'the depth exact, in either depth mode');
  assert.throws(() => packFrameOut(FRAME.replace('layout(location = 1) out vec4 oDepth;', 'vec4 oDepth;')), /no color and depth/);
  assert.throws(() => packFrameOut(FRAME.replace('layout(location = 1) out vec4 oDepth;', 'layout(location = 1) out vec4 oDepth;\nlayout(location = 2) out vec4 oX;')), /other than/);
  assert.equal(framePassFs(FRAME, false), FRAME, 'off: the shader as it is');
  assert.ok(/ZZ/.test(packTwoFs(FRAME, '// ZZ $C $Z')) && /\/\/ ZZ oColor oDepth/.test(packTwoFs(FRAME, '// ZZ $C $Z')));
});

test('one output of two: the other made a variable, the kept one at its own location (its link\'s layout is the draw\'s)', () => {
  assert.deepEqual(outs(colorOnlyFs(FRAME)), [[0, 'vec4', 'oColor']]);
  assert.deepEqual(outs(zOnlyFs(FRAME)), [[1, 'vec4', 'oDepth']]);
  assert.deepEqual(outs(keepOnly(UNPACK_FS, 1)), [[1, 'vec4', 'oDepth']]);
  assert.throws(() => keepOnly(FRAME, 3), /no output at location 3/);
  const [[, c], [, z]] = unpackSources('float');
  assert.deepEqual(outs(c).map((o) => o[0]), [0]); assert.deepEqual(outs(z).map((o) => o[0]), [1]);
  assert.ok(/t\.z == 4294967295u\) discard/.test(c), 'a texel the pass did not write is left alone');
});

test('the packing follows the loop rule (Direct3D) as the context is made, unless the page asks (?outpack=)', () => {
  assert.equal(packOn(), false, 'no context made: off (a test\'s stand-in draws the passes as they were)');
  setLoopRule('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Ti Direct3D11 vs_5_0 ps_5_0, D3D11)'); setPackRule();
  assert.equal(packOn(), true);
  setLoopRule('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Ti/PCIe/SSE2, OpenGL 4.5.0)'); setPackRule();
  assert.equal(packOn(), false, 'the OpenGL backend draws both targets as before');
  setLoopRule(null); setPackRule(null);
  assert.ok(/setLoopRule\(d\.rendererTrue\);[^]*setPackRule\(\);/.test(fs.readFileSync(path.join(ROOT, 'src/render/gpu/context.js'), 'utf8')), 'context.js sets it after the loop rule');
});

function compileAll(items) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-pack-')), bad = [];
  try {
    items.forEach((it, i) => {
      const f = path.join(dir, `${i}.${/\bgl_Position\b/.test(it.src) ? 'vert' : 'frag'}`);
      fs.writeFileSync(f, it.src);
      try { execFileSync(GLSLANG, [f], { stdio: 'pipe' }); } catch (e) { bad.push(`${it.name}: ${String((e.stdout || '') + (e.stderr || '')).split('\n').filter((l) => /ERROR/.test(l)).slice(0, 2).join(' | ')}`); }
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  return bad;
}

test('every frame shader packed, the halves, the unpacks and the near sea as built on Direct3D compile (glslang)', { skip: !GLSLANG && 'no glslangValidator' }, async () => {
  const items = [];
  const files = ['src/flight', 'src/render/gpu', 'src/walk'].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => /\.js$/.test(f)).map((f) => `${d}/${f}`));
  let packed = 0;
  for (const f of files) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    if (!/location\s*=\s*1\s*\)\s*out/.test(src) && !/Z_GLSL/.test(src)) continue;
    let M; try { M = await import(pathToFileURL(path.join(ROOT, f)).href); } catch { continue; }
    const cands = [];
    for (const [k, v] of Object.entries(M)) {
      if (typeof v === 'string') cands.push([k, v]);
      else if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k2, v2] of Object.entries(v)) if (typeof v2 === 'string') cands.push([`${k}.${k2}`, v2]);
    }
    for (const [k, v] of cands) {
      if (!/void main\s*\(/.test(v) || !/^#version 300 es/.test(v.trimStart()) || /\bgl_Position\b/.test(v) || !v.includes(Z_PLACEHOLDER)) continue;
      const o = outs(v);
      if (o.length !== 2 || o[0][0] !== 0 || o[1][0] !== 1) continue;
      packed++;
      for (const mode of ['float', 'bytes']) for (const [tag, t] of [['packed', packFrameOut(v)], ['depth alone', zOnlyFs(v)]]) items.push({ name: `${f} ${k} ${tag} [${mode}]`, src: noUnroll(t.split(Z_PLACEHOLDER).join(zGlsl(mode)), 'd3d') });
    }
  }
  assert.ok(packed >= 30, `frame shaders packed: ${packed}`);
  for (const mode of ['float', 'bytes']) for (const [vs, fs_] of unpackSources(mode)) items.push({ name: `unpack [${mode}]`, src: fs_ }, { name: `unpack vs [${mode}]`, src: vs });
  const { seaSources, withDepthProgs, SEA_GROUPS } = await import('../src/flight/gpu-sea-draw.js');
  setLoopRule('ANGLE (NVIDIA, Direct3D11)'); setPackRule();
  const names = withDepthProgs([...SEA_GROUPS.core, ...SEA_GROUPS.clouds]);
  assert.ok(names.includes('nodes far') && names.includes('cloud unpack depth') && names.includes('top depth'), 'the sea\'s one-output programs go with their groups');
  const sea = seaSources(names);
  sea.forEach((src, i) => items.push({ name: `sea ${names[i >> 1]} ${i & 1 ? 'fs' : 'vs'}`, src }));
  // (two outputs kept, drawn with their link's own layout: the shade pass into its one target; the sheet's, the volume's and the upsample's color draws and the veil into the color alone; the FFT
  // into its own two targets, drawn in the loading screen)
  const TWO_OK = new Set(['shade px', 'top', 'cloud3d', 'cloud upsample', 'cockpit veil', 'wave spectrum', 'wave fft', 'wave foam', 'wave assemble']);
  for (let i = 1; i < sea.length; i += 2) if (!TWO_OK.has(names[i >> 1])) assert.ok(outs(sea[i]).length <= 1, `sea ${names[i >> 1]}: one output on Direct3D`);
  setLoopRule(null); setPackRule(null);
  const bad = compileAll(items);
  assert.deepEqual(bad, [], bad.join('\n'));
});

// Every file in src/ that declares a fragment output past location 0: packed (its draw files build it through frame-pack.js and draw it packed or by halves) or kept, with why.
const PACKED = {
  'src/flight/gpu-giant-glsl.js': ['src/flight/gpu-giant-draw.js'], 'src/flight/gpu-hole-glsl.js': ['src/flight/gpu-hole-draw.js'], 'src/flight/gpu-worlds-glsl.js': ['src/flight/gpu-worlds-draw.js'],
  'src/flight/gpu-rings-glsl.js': ['src/flight/gpu-rings-draw.js'], 'src/flight/gpu-ocean-glsl.js': ['src/flight/gpu-ocean-draw.js'], 'src/flight/gpu-under-glsl.js': ['src/flight/gpu-under-draw.js'],
  'src/flight/gpu-lakes-glsl.js': ['src/flight/gpu-lakes-draw.js'], 'src/flight/gpu-ground-glsl.js': ['src/flight/gpu-ground-draw.js'], 'src/flight/gpu-rock-pool-glsl.js': ['src/flight/gpu-ground-draw.js'],
  'src/flight/gpu-flora-glsl.js': ['src/flight/gpu-flora.js', 'src/flight/gpu-ground-draw.js'], 'src/flight/gpu-models-glsl.js': ['src/flight/gpu-models-draw.js'], 'src/flight/gpu-cloud-layers-glsl.js': ['src/flight/gpu-sea-draw.js'],
  'src/flight/gpu-sea-draw.js': ['src/flight/gpu-sea-draw.js'], 'src/flight/gpu-props-draw.js': ['src/flight/gpu-props-draw.js'], 'src/flight/gpu-street-draw.js': ['src/flight/gpu-street-draw.js'],
  'src/flight/gpu-city-draw.js': ['src/flight/gpu-city-draw.js'], 'src/flight/gpu-city-life-draw.js': ['src/flight/gpu-city-life-draw.js'], 'src/flight/gpu-sky.js': ['src/flight/gpu-sky.js'],
  'src/flight/gpu-terrain-glsl.js': ['src/flight/gpu-terrain-draw.js'], 'src/flight/gpu-air-glsl.js': ['src/flight/gpu-air-draw.js'], 'src/flight/gpu-air-hd-glsl.js': ['src/flight/gpu-air-hd.js'],
  'src/flight/gpu-grid-glsl.js': ['src/flight/gpu-grid-draw.js'], 'src/flight/gpu-lights-glsl.js': ['src/flight/gpu-lights-draw.js'], 'src/render/gpu/compose-gl.js': ['src/render/gpu/compose-gl.js'],
  'src/render/gpu/post-gl.js': ['src/render/gpu/post-gl.js'], 'src/flight/gpu-ring-rocks-glsl.js': ['src/flight/gpu-ring-rocks-draw.js'],
};
const KEPT = {
  'src/render/gpu/frame-pack.js': 'the unpack\'s source: built as two one-output programs (keepOnly)',
  'src/flight/gpu-air-glsl.js': 'besides the over pass (packed): the march (six float targets), the rays\' settings (six) and the aerial perspective (three) are too many to pack; each is drawn once into its own framebuffer in the air\'s warm-up (gpu-air-draw.js warm), so its second build is the loading screen\'s',
  'src/flight/gpu-flora-glsl.js': 'besides the frame programs (packed): the impostors\' bake writes two targets of its own (a few hundred characters)',
  'src/flight/gpu-terrain-glsl.js': 'besides the patches (packed): version 3\'s height pass (heights and slopes) is built cold at the first version 3 world anyway; its halves would be two cold builds',
  'src/flight/gpu-fx-glsl.js': 'the smoke\'s density: added (blended) into two half-float targets, which an integer target cannot be; 4,000 characters, drawn in the loading screen',
  'src/flight/gpu-jump-glsl.js': 'the jump\'s mix (3,300 characters): drawn in the loading screen, its second build there (tens of milliseconds)',
  'src/flight/gpu-last-glsl.js': 'the cabin\'s last pieces (under 1,300 characters each): drawn in the loading screen',
  'src/flight/gpu-lightning-glsl.js': 'the flash: drawn into the color alone ([ATTACHMENT0, NONE]), its link\'s own layout',
  'src/flight/gpu-sea-fft-glsl.js': 'the wind\'s FFT: its own two targets, drawn in the loading screen (the warm-up\'s transform), under 1,500 characters',
  'src/flight/gpu-terrain-materials.js': 'the materials\' bake: its own two targets, small, once a material',
  'src/render/gpu/haze-gl.js': 'the territory haze\'s accumulation: its own two targets, blended, under 1,000 characters',
  'src/walk/interior-gl.js': 'the walk\'s interior (1,800 characters): drawn in the loading screen',
  'src/render/gpu/taa-gl.js': 'the temporal AA (new with the 2027-01-02 merge): its resolve writes three targets (color, depth, history: 8,000 characters), its sharpen two (900); built ahead in the loading screen but not drawn there: a TODO to draw them once in its warm-up (docs/TODO.md)',
};
test('every shader file with a second output is packed where it is drawn, or kept with its reason', () => {
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) { const p = `${d}/${e.name}`; if (e.isDirectory()) walk(p); else if (/\.js$/.test(e.name)) files.push(p); } };
  walk('src');
  const multi = files.filter((f) => /layout\s*\(\s*location\s*=\s*[1-7]\s*\)\s*out/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  const unknown = multi.filter((f) => !PACKED[f] && !KEPT[f]);
  assert.deepEqual(unknown, [], `new files with a second output: pack them where they are drawn (frame-pack.js) or list them in KEPT with why: ${unknown.join(', ')}`);
  for (const [f, draws] of Object.entries(PACKED)) {
    const s = draws.map((d) => fs.readFileSync(path.join(ROOT, d), 'utf8')).join('\n'); // (built in one, drawn in another: the flora's programs in the ground's pass)
    assert.ok(/frame-pack\.js/.test(s) && /\b(framePassFs|packFrameOut|packTwoFs|keepOnly|zOnlyFs|colorOnlyFs)\(/.test(s) && /\b(packBegin|zBegin)\(|colorOnlyFs|zOnlyFs/.test(s), `${draws.join(', ')} (drawing ${f}) build and draw packed`);
  }
  assert.ok(/warm\(\)[^]*this\.raySet_[^]*this\.apRay_/.test(fs.readFileSync(path.join(ROOT, 'src/flight/gpu-air-draw.js'), 'utf8')), 'the air\'s kept programs are drawn in its warm-up');
});

test('the loading screen with the packing on: no big program is drawn into more targets than its link built it for (SwiftShader)', { timeout: 1_500_000 }, (t) => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sw-d3dout-')), 'v.json');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/d3d-variants.mjs'), '--q', '&outpack=1', '--json', out], { cwd: ROOT, encoding: 'utf8', timeout: 1_400_000 });
  if (/skipped: no Playwright/.test(r.stdout || '')) { t.skip('no Playwright'); return; }
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  const rows = JSON.parse(fs.readFileSync(out, 'utf8')), bad = rows.filter((x) => x.extraBuilds && x.fsChars > 8000 && !(x.label === 'air' && [3, 6].includes(x.outs.split(',').length))); // (the air's kept three: drawn here by its warm-up on purpose)
  assert.ok(rows.filter((x) => x.drawn).length > 30, 'the loading screen drew its passes');
  assert.deepEqual(bad.map((x) => `${x.label} ${x.fsChars} ${x.extra}`), [], 'a big program drawn into a layout its link did not build: a second FXC build in its first draw on Direct3D 11');
});
