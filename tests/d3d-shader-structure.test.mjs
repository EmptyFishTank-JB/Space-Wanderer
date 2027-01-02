// The near sea's programs as Direct3D's compiler (FXC, under ANGLE's D3D11 backend) sees them, kept small (docs/engine/d3d-shaders.md, "Round 2"): the clouds' noise from its lattice texture, no
// loop nested deeper than two once calls are put in place, one call site for each heavy function of the weather, the nodes without the cloud stack, the fogs out of the march; the loop rule by the
// card's backend; the near sea's passes kicked first. tools/fxc-wine.mjs times the same programs with the real ANGLE and FXC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { seaSources, SEA_GROUPS } from '../src/flight/gpu-sea-draw.js';
import { WX_LIB } from '../src/flight/gpu-cloud-wx-glsl.js';
import { WXN_SIDE, wxHash, wxNoiseTable, wxLattice, wxNoise, toHalf, fromHalf } from '../src/flight/wx-noise.js';
import { wxN as cpuWxN } from '../src/flight/wx-here.js';
import { noUnroll, loopRuleOf } from '../src/render/gpu/frame.js';
import { auditGlsl, codeOf, functionsOf } from '../tools/glsl-audit.mjs';

const ALL = [...SEA_GROUPS.core, ...SEA_GROUPS.clouds, ...SEA_GROUPS.lazy];
const fsOf = (name) => seaSources([name])[1];
const calls = (code, fn) => Math.max(0, (code.match(new RegExp(`\\b${fn}\\s*\\(`, 'g')) || []).length - 1); // (the definition's own name taken off)

test('the noise lattice: the hash on 128 cells a side, rounded to a half, the table and the processor\'s twin read the same', () => {
  assert.equal(WXN_SIDE, 128);
  const t = wxNoiseTable();
  assert.equal(t.length, 128 ** 3);
  for (const [x, y, z] of [[0, 0, 0], [5, 17, 99], [127, 127, 127], [64, 3, 120]]) {
    assert.equal(fromHalf(t[(z * 128 + y) * 128 + x]), fromHalf(toHalf(wxHash(x, y, z))));
    assert.equal(wxLattice(x, y, z), wxLattice(x - 128, y + 256, z - 384), 'it repeats every 128 cells');
  }
  assert.ok(Math.abs(fromHalf(toHalf(0.7)) - 0.7) < 3e-4);
  assert.equal(cpuWxN, wxNoise, 'the rain the eye stands in falls from the shafts the card draws');
  for (const p of [[0.5, 0.5, 0.5], [130.25, -7.75, 3.1], [-1000.4, 2.2, 55.9]]) { const n = wxNoise(...p); assert.ok(n >= 0 && n < 1); }
  assert.equal(wxNoise(3, 4, 5), wxLattice(3, 4, 5), 'at a lattice point the lattice\'s value');
});

test('the clouds\' noise is one filtered fetch of the lattice texture, its coordinate wrapped first; the hash stays for the cells', () => {
  const b = WX_LIB.slice(WX_LIB.indexOf('float wxN(vec3 p) {'), WX_LIB.indexOf('\n}', WX_LIB.indexOf('float wxN(vec3 p) {')));
  assert.ok(/uniform highp sampler3D uWxN;/.test(WX_LIB));
  assert.ok(/textureLod\(uWxN, \(mod\(i, 128\.0\)/.test(b), 'no derivative, the coordinate small');
  assert.ok(!/wxH\(/.test(b), 'no hashing in the noise');
  assert.ok(/float wxH\(ivec3 c\)/.test(WX_LIB) && /vec4 wxWor\(vec3 p, int s\)/.test(WX_LIB));
});

test('no loop nested deeper than two in the near sea\'s fragment shaders (three in a vertex shader), with every call put in place (FXC builds nested loops many times slower)', () => {
  for (const n of ALL) {
    for (const [k, src] of [['vertex', seaSources([n])[0]], ['fragment', fsOf(n)]]) {
      const a = auditGlsl(src), most = k === 'vertex' ? 3 : 2; // (the mesh's vertex shader keeps the wind's and the swell's loops in their geomorph loop: flattened they drew slower and built no faster)
      assert.ok(a.loopDepth <= most, `${n} ${k}: loops ${a.loopDepth} deep (${a.loopChain.join(' > ')})`);
    }
  }
});

test('one call site for each heavy function of the weather in each program as built (each call is a copy in FXC\'s build)', () => {
  for (const n of ALL) {
    const code = codeOf(fsOf(n)), have = new Set(functionsOf(code).map((f) => f.name));
    for (const fn of ['wxDens', 'wxFine', 'shade3dAt', 'c3SunLitG', 'wxWind', 'wxSeaAt', 'cuCellStep', 'sWindStep', 'nearClouds']) if (have.has(fn)) assert.ok(calls(code, fn) <= 1, `${n}: ${fn} called at ${calls(code, fn)} places`);
    if (have.has('wxBroad')) assert.ok(calls(code, 'wxBroad') <= (n === 'cloud fog' ? 2 : 1), `${n}: wxBroad called at ${calls(code, 'wxBroad')} places`);
    if (have.has('cbCellStep')) assert.ok(calls(code, 'cbCellStep') <= 2, `${n}: cbCellStep (wxFine's and wxAnvil's flat loops)`);
    if (have.has('wxWor')) assert.ok(calls(code, 'wxWor') <= 3, `${n}: wxWor (the three cell genera)`);
  }
});

test('the nodes read the volume\'s shade from the shade pass; the fogs are a pass of their own before the march', () => {
  const nodes = codeOf(fsOf('nodes')), fog = codeOf(fsOf('cloud fog')), march = codeOf(fsOf('cloud layers')), shade = codeOf(fsOf('shade px'));
  assert.ok(!/\bwxDens\s*\(/.test(nodes) && !/\bc3SunLitG\s*\(/.test(nodes) && /texelFetch\(uNodeSh,/.test(nodes));
  assert.ok(/uNodeMode == 1/.test(shade) && calls(shade, 'shade3dAt') <= 1);
  assert.ok(!/\bwxPool\s*\(/.test(march) && !/\bwxCanyon\s*\(/.test(march) && ((/texelFetch\(uFogC,/.test(march) && /texelFetch\(uFogT,/.test(march)) || /texelFetch\(uFogP,/.test(march))); // (uFogP: the fogs' pass packed in one target on Direct3D, docs/engine/d3d-outputs.md)
  assert.ok(/\bwxPool\s*\(o, v,/.test(fog) && /\bwxCanyon\s*\(o, v,/.test(fog) && /oDepth = vec4\(pT0, pHalf, 0\.0, 0\.0\)/.test(fog));
  assert.ok(auditGlsl(fsOf('nodes')).inlined < 70000, 'the nodes without the cloud stack');
});

test('which loops are hidden from the compiler, by the card\'s backend', () => {
  assert.equal(loopRuleOf('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Ti (0x00002489) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'd3d');
  assert.equal(loopRuleOf('ANGLE (Intel, Intel(R) UHD Graphics Direct3D9Ex vs_3_0 ps_3_0, igdumdim64.dll)'), 'd3d');
  assert.equal(loopRuleOf(''), 'd3d', 'a card whose name is not known: the safe build');
  assert.equal(loopRuleOf('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Ti/PCIe/SSE2, OpenGL 4.5.0)'), 'gl');
  assert.equal(loopRuleOf('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)'), 'gl');
  const vs = '#version 300 es\nvoid main() { for (int i = 0; i < 4; i++) {} for (int j = 3; j >= 0; j--) {} gl_Position = vec4(0.0); }';
  const fs = '#version 300 es\nprecision highp float;\nout vec4 o;\nvoid main() { for (int i = 0; i < 4; i++) {} for (int j = 3; j >= 0; j--) {} o = vec4(0.0); }';
  assert.ok(/i < \(4\) \+ uNoUnroll/.test(noUnroll(vs, 'd3d')) && /j >= \(0\) - uNoUnroll/.test(noUnroll(vs, 'd3d')), 'Direct3D: vertex shaders and down-counts too');
  assert.equal(noUnroll(vs, 'gl'), vs, 'elsewhere a vertex shader\'s loops are the driver\'s to unroll, as before the Direct3D work');
  assert.ok(/i < \(4\) \+ uNoUnroll/.test(noUnroll(fs, 'gl')) && !/uNoUnroll;\) j--/.test(noUnroll(fs, 'gl')) && /j >= 0; j--/.test(noUnroll(fs, 'gl')));
  assert.equal(noUnroll(fs, 'none'), fs);
});

test('the warm-up kicks the passes whose programs it knows (the near sea\'s) at its first step, the biggest program first', () => {
  const src = readFileSync(new URL('../src/render/gpu/context.js', import.meta.url), 'utf8');
  const a = src.indexOf('function prefetchStep(d) {'), body = src.slice(a, src.indexOf('\n}\n', a));
  assert.ok(/known\.sort\(\(a, b\) => biggest\(b\[1\]\) - biggest\(a\[1\]\)\)/.test(body) && /bySize\(pairs\)/.test(body) && /kicked at the start/.test(body));
  assert.ok(body.indexOf('known.sort') < body.indexOf('while (warm.preQ.length)'), 'before the one-a-step captures');
  assert.ok(/setLoopRule\(d\.rendererTrue\)/.test(src));
});

// every program as built compiles (glslangValidator, where it is installed: it caught a redeclared name in a flattened loop that the browser would have refused); skipped elsewhere
test('the near sea\'s programs compile as GLSL ES 3.00 (glslangValidator, where installed)', async (t) => {
  const { spawnSync } = await import('node:child_process');
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  if (spawnSync('glslangValidator', ['--version']).status !== 0) { t.skip('no glslangValidator here'); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd3dss-'));
  try {
    for (const n of ALL) {
      const [vs, fs_] = seaSources([n]);
      for (const [ext, src] of [['vert', vs], ['frag', fs_]]) {
        const f = path.join(dir, `${n.replace(/\W/g, '_')}.${ext}`);
        fs.writeFileSync(f, src);
        const r = spawnSync('glslangValidator', [f], { encoding: 'utf8' });
        assert.equal(r.status, 0, `${n} ${ext}: ${(r.stdout || '').split('\n').filter((l) => /ERROR/.test(l)).slice(0, 3).join(' | ')}`);
      }
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
