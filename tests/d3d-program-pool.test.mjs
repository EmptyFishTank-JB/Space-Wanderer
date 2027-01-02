// The programs the warm-up kicks are the ones the passes use, and nothing the browser is still building is asked about or deleted (docs/engine/d3d-shaders.md, round 3).
//   - Every program is built through shader-build.js buildProgram: it takes the warm-up's kicked program with the same sources (built by then) instead of compiling and linking them again. Before,
//     every pass compiled its sources a second time and counted on the browser's program cache, which is small; where it missed, the page waited on a whole Direct3D build again, a pass at a time
//     (the owner's RTX 3060 Ti, D3D11: 98 s on the loading screen for programs that build in 31 s side by side).
//   - A program given up while it builds is deleted only once the browser has built it (retireProgram, sweepRetired): ANGLE waits for a link to finish before it deletes the program, on the browser's
//     GPU thread, so deleting the near sea's programs 60 s into a build of minutes stopped every page's drawing until Windows reset the driver (the owner's freeze at RETRY SKIPPED GPU, on main).
//   - The source scan: no other file links, compiles, asks a compile status or deletes a program, so no pass can build around the pool or delete a program mid-build.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kickAll, buildProgram, takeKicked, dropPrograms, retireProgram, sweepRetired, retiredCount, pooledCount, buildStats, resetBuildStatsForTest, COMPLETION_STATUS_KHR } from '../src/render/gpu/shader-build.js';
import { captureSources } from '../src/render/gpu/shader-capture.js';
import { instrumentGl, diag } from '../src/render/gpu/diagnostics.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** A stand-in card: a program says it is built after `polls` polls of COMPLETION_STATUS_KHR; every call is logged. */
function card({ polls = 2, parallel = true } = {}) {
  const log = [], src = new Map(), att = new Map(), done = new Map(), live = new Set(), bound = new Map();
  let id = 1;
  const gl = {
    VERTEX_SHADER: 0x8b31, FRAGMENT_SHADER: 0x8b30, LINK_STATUS: 0x8b82, COMPILE_STATUS: 0x8b81, log, live,
    getExtension: (n) => (parallel && n === 'KHR_parallel_shader_compile' ? {} : null), isContextLost: () => false,
    createProgram: () => { const p = { id: id++ }; live.add(p); return p; }, createShader: (t) => ({ id: id++, t }),
    shaderSource: (s, t) => src.set(s, t), compileShader: () => log.push('compile'), attachShader: (p, s) => { const l = att.get(p) || []; l.push(s); att.set(p, l); },
    bindAttribLocation: (p, i, n) => { const l = bound.get(p) || []; l[i] = n; bound.set(p, l); },
    linkProgram: (p) => { log.push(`link ${(att.get(p) || []).map((s) => src.get(s)).join('+')}${bound.get(p) ? ' @' + bound.get(p).join(',') : ''}`); done.set(p, 0); },
    getProgramParameter: (p, k) => { if (k === COMPLETION_STATUS_KHR) { const n = (done.get(p) || 0) + 1; done.set(p, n); return n > polls; } log.push('LINK_STATUS'); return true; },
    getAttachedShaders: (p) => att.get(p) || [], getShaderInfoLog: () => '', getProgramInfoLog: () => '', getShaderParameter: () => true,
    deleteProgram: (p) => { log.push(`delete ${p.id} after ${done.get(p) || 0} polls`); live.delete(p); }, deleteShader: () => {},
  };
  return gl;
}

test('a kicked program is adopted: no second compile or link, and dropPrograms leaves it to its taker', () => {
  resetBuildStatsForTest();
  const gl = card({ polls: 0 });
  const k = kickAll(gl, [['vs', 'fsA'], ['vs', 'fsB']]);
  assert.equal(gl.log.filter((l) => l.startsWith('link')).length, 2);
  const p = buildProgram(gl, 'vs', 'fsA', 'A');
  assert.equal(p, k.programs[0], 'the kicked program itself');
  assert.equal(gl.log.filter((l) => l.startsWith('link')).length, 2, 'nothing linked again');
  assert.deepEqual([buildStats.adopted, buildStats.cold], [1, 0]);
  const other = k.programs[1];
  dropPrograms(gl, k);
  assert.ok(gl.live.has(p), 'the adopted program is the pass\'s: not deleted');
  assert.ok(!gl.live.has(other), 'the one nobody took is deleted (built: at once)');
  assert.equal(pooledCount(gl), 0, 'the pool is empty');
  // (not kicked: built cold, and counted)
  buildProgram(gl, 'vs', 'fsC', 'C');
  assert.equal(buildStats.cold, 1);
  assert.equal(gl.log.filter((l) => l === 'link vs+fsC').length, 1);
});

test('the same sources kicked twice give two programs, taken oldest first; other attributes are another program', () => {
  const gl = card({ polls: 0 });
  const a = kickAll(gl, [['v', 'f']]), b = kickAll(gl, [['v', 'f']]), c = kickAll(gl, [['v', 'f', ['aPos', 'aUv']]]);
  assert.equal(takeKicked(gl, 'v', 'f'), a.programs[0]);
  assert.equal(takeKicked(gl, 'v', 'f'), b.programs[0]);
  assert.equal(takeKicked(gl, 'v', 'f'), null);
  assert.equal(takeKicked(gl, 'v', 'f', ['aPos', 'aUv']), c.programs[0]);
  assert.ok(gl.log.includes('link v+f @aPos,aUv'), 'the attributes bound before the link');
});

test('a program still building is deleted only once the browser says it is built', () => {
  const gl = card({ polls: 3 });
  const k = kickAll(gl, [['v', 'slow']]);
  dropPrograms(gl, k); // (given up while it builds)
  assert.equal(gl.log.some((l) => l.startsWith('delete')), false, 'not deleted while building');
  assert.equal(retiredCount() >= 1, true);
  let frames = 0;
  while (sweepRetired() > 0 && frames < 10) frames++;
  const del = gl.log.find((l) => l.startsWith('delete'));
  assert.ok(del, 'deleted in the end');
  assert.ok(/after (\d+) polls/.exec(del)[1] > 3, `only after it was built: ${del}`);
  // (a card that cannot say: at once, as before)
  const old = card({ parallel: false });
  retireProgram(old, old.createProgram());
  assert.ok(old.log.some((l) => l.startsWith('delete')));
});

test('the capture records bound attributes, so the kicked program is the one the pass links', () => {
  const pairs = captureSources({ gl: null }, (d) => { const g = d.gl, p = g.createProgram(); const v = g.createShader(g.VERTEX_SHADER), f = g.createShader(g.FRAGMENT_SHADER); g.shaderSource(v, 'v'); g.shaderSource(f, 'f'); g.attachShader(p, v); g.attachShader(p, f); g.bindAttribLocation(p, 0, 'aPos'); g.linkProgram(p); });
  assert.deepEqual(pairs, [['v', 'f', ['aPos']]]);
});

test('the diagnostics count a status query asked before the browser said the program was built', () => {
  const gl = instrumentGl(card({ polls: 1 }));
  const before = diag.blind;
  const p = gl.createProgram(); gl.linkProgram(p);
  gl.getProgramParameter(p, gl.LINK_STATUS); // (blind: never polled)
  assert.equal(diag.blind, before + 1);
  const q = gl.createProgram(); gl.linkProgram(q);
  while (!gl.getProgramParameter(q, COMPLETION_STATUS_KHR)) { /* poll */ }
  gl.getProgramParameter(q, gl.LINK_STATUS);
  assert.equal(diag.blind, before + 1, 'asked after it was built: not counted');
});

test('the source scan: programs are linked, compiled, asked about and deleted in shader-build.js only', () => {
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith('.js')) files.push(p); } };
  walk(path.join(ROOT, 'src'));
  // (shader-capture.js is the stand-in context that records them; diagnostics.js wraps them to time them; galdisk-gl.js deletes its own programs, built through buildProgram, when the map drops it)
  const allowed = { 'src/render/gpu/shader-build.js': /./, 'src/render/gpu/shader-capture.js': /./, 'src/render/gpu/diagnostics.js': /./, 'src/render/gpu/galdisk-gl.js': /deleteProgram/ };
  const bad = [];
  for (const f of files) {
    const rel = path.relative(ROOT, f).split(path.sep).join('/');
    const text = fs.readFileSync(f, 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n');
    for (const call of ['linkProgram(', 'compileShader(', 'getShaderParameter(', 'deleteProgram(']) {
      if (!text.includes(`.${call}`)) continue;
      if (allowed[rel] && allowed[rel].test(call)) continue;
      bad.push(`${rel}: ${call}`);
    }
  }
  assert.deepEqual(bad, [], 'build through buildProgram (shader-build.js), delete kicked programs through retireProgram');
});
