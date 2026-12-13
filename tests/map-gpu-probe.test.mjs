// The map GPU probe's pure parts (dev/map-gpu-probe.js), the card's bubbles shader held free of what Direct3D 11 makes slow, and the card's ray step
// (render/gpu/bubbles-gl.js: the processor's rule, driven by a measured time).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { analyzeHlsl, hlslLine, classifyProgram, summarizeFrames, median, formatReport, MAX_CHARS } from '../dev/map-gpu-probe.js';
import { BUBBLES_FS, BUBBLES_FS_SHADE, bubblesFragment } from '../src/render/gpu/bubbles-glsl.js';
import { gpuStepState, noteBubbleMs, resetGpuBubbles, setBubbleTimer, SYNC_EVERY } from '../src/render/gpu/bubbles-gl.js';
import { nextStep, BUBBLE_MS } from '../src/render/bubbles3d.js';

test('analyzeHlsl counts arrays, indexing by a variable, loop attributes, derivatives and fetches', () => {
  const hlsl = [
    'static float _ht[16] = { 0 };', 'static const float4 _w[4] = { 0 };', 'float f(int i) { return _ht[i] + _ht[3] + _w[2].x; }',
    '#define LOOP [loop]', 'LOOP', 'for (int i = 0; i < n; i++) { float4 v = t.Load(int3(i, 0, 0)); x0[i]; }',
    '[unroll] for (int j = 0; j < 4; j++) { v += t.SampleLevel(s, uv, 0); }', 'float a = ddx(uv.x) + ddy(uv.y);', '[flatten] if (a > 0) { }', 'float4 gl_Color;',
  ].join('\n');
  const a = analyzeHlsl(hlsl);
  assert.equal(a.target, 'hlsl');
  assert.equal(a.arrays, 2, 'the two arrays declared');
  assert.equal(a.staticArrays, 2);
  assert.equal(a.dynIndexed, 1, '_ht[i] is indexed by a variable; _ht[3] and _w[2] by literals');
  assert.equal(a.xTemps, 1);
  assert.equal(a.loop, 1, 'the LOOP macro (its #define line is not a use)');
  assert.equal(a.unroll, 1); assert.equal(a.flatten, 1); assert.equal(a.branch, 0);
  assert.equal(a.ddx, 1); assert.equal(a.ddy, 1);
  assert.equal(a.load, 1); assert.equal(a.sampleLevel, 1); assert.equal(a.sample, 0);
  assert.equal(a.forLoops, 2);
  assert.match(hlslLine('shade', a), /^hlsl shade: \d+ lines \| arrays 2 \(static 2\) indexed-by-variable 1 x0\[ 1 \| \[loop\] 1 \[unroll\] 1 \[flatten\] 1 \[branch\] 0 \| ddx 1 ddy 1 \|/);
  assert.match(hlslLine('shade', null), /not available/);
});

test('analyzeHlsl: a translation that is not HLSL says so; nothing in it, nothing counted', () => {
  assert.equal(analyzeHlsl('#version 450\nvoid main() {}').target, 'other');
  assert.match(hlslLine('shade', analyzeHlsl('#version 450\nvoid main() {}')), /not on Direct3D 11/);
  const none = analyzeHlsl('');
  assert.equal(none.lines, 0); assert.equal(none.arrays, 0); assert.equal(none.dynIndexed, 0);
});

test('classifyProgram: the bubbles\' shader, the blit and the geometry are told apart by their sources', () => {
  assert.equal(classifyProgram(BUBBLES_FS_SHADE), 'bubbles');
  assert.equal(classifyProgram(BUBBLES_FS), 'bubbles');
  assert.equal(classifyProgram('uniform sampler2D uTex; uniform vec2 uSize;'), 'blit');
  assert.equal(classifyProgram('in vec4 vA; out vec4 o;'), 'geo');
  assert.equal(classifyProgram(''), 'geo');
});

test('summarizeFrames: medians of the card\'s passes, the frame, the bubbles\' processor share; frames with no card time are not counted in it', () => {
  assert.equal(median([3, 1, 2]), 2); assert.equal(median([1, 2, 3, 4]), 2.5); assert.equal(median([]), null); assert.equal(median([null, 5]), 5);
  const g = (b, l, o) => ({ bubbles: b, blit: l, geo: o, clear: 0 });
  const s = summarizeFrames([{ wall: 10, prep: 2, gpu: g(5, 1, 2), step: 1, n: 100, walls: 3 }, { wall: 30, prep: 4, gpu: g(7, 1, 2), step: 1, n: 100, walls: 3 }, { wall: 20, prep: 3, gpu: null, step: 3, n: 100, walls: 3 }]);
  assert.equal(s.frames, 3); assert.equal(s.timed, 2);
  assert.equal(s.wall, 20); assert.equal(s.prep, 3);
  assert.equal(s.gpu.bubbles, 6); assert.equal(s.gpuTotal, 9);
  assert.equal(s.step, 1);
});

test('formatReport: short, paste-ready, the shader lines, every variant and the processor\'s reference', () => {
  const s = summarizeFrames([{ wall: 91, prep: 6, gpu: { bubbles: 80, blit: 0.1, geo: 1.2, clear: 0 }, step: 1, n: 975, walls: 58 }]);
  const text = formatReport({
    date: '2026-12-13 12:00', userAgent: 'Mozilla/5.0 Chrome/158', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Ti Direct3D11 vs_5_0 ps_5_0)', vendor: 'Google Inc. (NVIDIA)', timerQuery: true, debugShaders: true, disjoint: false, warm: 6, meas: 20,
    compile: { shade: { ok: true, compileMs: 12, linkMs: 340, drawMs: 80 }, march: { ok: false, log: 'ERROR: boom' } },
    hlsl: { shade: analyzeHlsl('static float a[4];\nfloat f(int i) { return a[i]; }\nfloat4 gl_Color;'), march: null },
    rows: [{ view: 'Sol bubbles', variant: 'full', label: 'full, step 1', s, extra: 'fill 51' }, { view: 'Sol bubbles', variant: 'nobub', label: 'bubbles off (geometry)', s: { ...s, gpu: { bubbles: 0, blit: 0, geo: 1, clear: 0 }, step: null } }],
    cpu: [{ view: 'Sol bubbles', step: 3, ms: 5.1, wall: 14 }], errors: ['x: failed'],
  });
  assert.ok(text.length < MAX_CHARS);
  for (const part of ['MAP GPU PROBE', 'RTX 3060 Ti', 'timer-query yes', 'shader shade: ok compile 12.0 ms link 340 ms first draw 80.0 ms', 'shader march: FAILED ERROR: boom', 'hlsl shade: ', 'hlsl march: not available', 'bub 80.0', 'wall 91.0 prep 6.00', 'full, step 1', 'bubbles off (geometry)', 'bubbles 5.10 ms at step 3', 'ERR x: failed']) assert.ok(text.includes(part), part);
  assert.ok(text.split('\n').every((l) => l.length < 400), 'no line longer than a few hundred characters');
  const long = formatReport({ rows: Array.from({ length: 400 }, (_, i) => ({ view: 'v', variant: 'v', label: `row ${i}`, s })) });
  assert.ok(long.length <= MAX_CHARS && long.endsWith('[truncated]'));
});

test('the dev page exists with its BACK TO GAME bar and the buttons the report needs', () => {
  const path = new URL('../dev/map-gpu-probe.html', import.meta.url);
  assert.ok(existsSync(path));
  const html = readFileSync(path, 'utf8');
  assert.match(html, /<script type="module" src="backbar\.js"><\/script>/);
  for (const id of ['run', 'stop', 'copy', 'saveHlsl', 'text', 'hlsl']) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(html, /EXT_disjoint_timer_query_webgl2/);
  assert.match(html, /WEBGL_debug_shaders/);
});

test('the shader keeps no array indexed by a variable where Direct3D 11 would make it an indexable temp (the default \'shade\' shader: none at all)', () => {
  // (what the preprocessor leaves of a build: #ifdef / #ifndef / #else / #endif worked out against the #defines at its head)
  const built = (src) => {
    const defs = new Set([...src.matchAll(/^#define (\w+)\s*$/gm)].map((m) => m[1])), out = [], stack = [];
    for (const line of src.split('\n')) {
      const t = line.trim(), on = stack.every((f) => f.on);
      let m;
      if ((m = /^#ifdef (\w+)/.exec(t))) stack.push({ on: defs.has(m[1]), was: defs.has(m[1]) });
      else if ((m = /^#ifndef (\w+)/.exec(t))) stack.push({ on: !defs.has(m[1]), was: !defs.has(m[1]) });
      else if (t === '#else') stack[stack.length - 1].on = !stack[stack.length - 1].was;
      else if (t === '#endif') stack.pop();
      else if (on) out.push(line);
    }
    return out.join('\n');
  };
  const arrays = (src) => [...src.matchAll(/^\s*(?:const\s+)?(?:float|int|bool|vec[234]|ivec[234])\s+\w+\s*\[[^\]]*\]/gm)].map((m) => m[0].trim());
  assert.deepEqual(arrays(built(BUBBLES_FS_SHADE)), [], 'no local or global array in the shader the game uses');
  assert.doesNotMatch(built(BUBBLES_FS_SHADE), /\bht\[|\bhk\[|\bhi\[|\bhv\[|\[\s*q\s*\]|\bd\[k\]|\blo\[k\]|\bup\[k\]/, 'the hits are registers; no axis picked by a loop counter');
  assert.match(built(BUBBLES_FS_SHADE), /\bvec3 H15 = /, 'the hit line is sixteen registers');
  assert.deepEqual(arrays(built(bubblesFragment({ shade: true, hitsArray: true }))), ['vec3 HA[MAXL]'], 'the array build keeps the hits in one array, for timing against the registers');
  // the exact-march shader still holds its group lists: arrays, found and kept to what they were (it is not the default: smoothMode 'march' only)
  assert.ok(arrays(BUBBLES_FS).length > 0);
  for (const src of [BUBBLES_FS, BUBBLES_FS_SHADE]) assert.equal([...src.matchAll(/\btexture\(/g)].length, 0, 'texelFetch and textureLod only: no implicit derivatives');
});

test('the card\'s ray step follows the processor\'s rule on a measured time, for the step in use only', () => {
  resetGpuBubbles();
  assert.equal(gpuStepState().step, 1);
  noteBubbleMs(1, BUBBLE_MS + 5, 'timer'); // over the budget at step 1: coarser
  assert.equal(gpuStepState().step, 2); assert.equal(gpuStepState().source, 'timer');
  noteBubbleMs(1, 1, 'timer'); // a late answer for a step no longer in use: noted, the step stays
  assert.equal(gpuStepState().step, 2);
  noteBubbleMs(2, 50, 'sync'); // (was BUBBLE_MS + 1: a step 2 picture is kept up to BUBBLE_HARD_MS, 40 ms, before step 3)
  assert.equal(gpuStepState().step, 3);
  noteBubbleMs(3, BUBBLE_MS * 5, 'sync'); // no step past 3
  assert.equal(gpuStepState().step, 3);
  noteBubbleMs(3, 1, 'sync'); // cheap again: finer
  assert.equal(gpuStepState().step, 2);
  for (const [step, ms] of [[1, 3], [1, 9], [2, 2], [2, 9], [3, 0.5], [3, 9]]) { resetGpuBubbles(); noteBubbleMs(1, 0, 't'); const st = nextStep(step, ms); resetGpuBubbles(); assert.ok([1, 2, 3].includes(st)); }
  assert.ok(SYNC_EVERY >= 2, 'the 1-pixel wait is taken now and then, never every picture');
  setBubbleTimer(true);
  resetGpuBubbles();
});
