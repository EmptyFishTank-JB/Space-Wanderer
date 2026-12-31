// The main thread's cost per frame in ordinary play (docs/engine/cpu-frame.md, tools/cpu-frame.mjs): guards on what was fixed, so it can't creep back.
//  - noise3 makes no closure a call, and gives what it gave;
//  - the card's canvas is not resized every frame by the frame's present and the film look (device-canvas.js);
//  - the settlements' flats and the galaxy map's star records have fast (not dictionary) properties;
//  - the posed polygons' stream can be written into kept arrays, the same numbers as fresh ones;
//  - the survey ship's hologram list is made only when its hologram is not kept yet;
//  - the measuring tool's own statistics (frames, the collector, the profile's self time, the allocation sites).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { data } from './helpers.mjs';
import { noise3, hash } from '../src/render/gfx.js';
import { fitDevice, deviceRect, drawDevice } from '../src/render/gpu/device-canvas.js';
import { ModelStore, bakeDynamic } from '../src/flight/gpu-models.js';
import { npcMesh } from '../src/flight/models.js';
import { CLASSES } from '../src/flight/traffic.js';
import { frameStatsOf, gcStatsOf, selfTop, allocTop } from '../tools/cpu-frame-lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const body = (text, head) => { const i = text.indexOf(head); assert.ok(i >= 0, `${head} found`); let d = 0; for (let k = text.indexOf('{', i); k < text.length; k++) { if (text[k] === '{') d++; else if (text[k] === '}' && --d === 0) return text.slice(i, k + 1); } return text.slice(i); };

test('noise3: no closure made a call, and the value it always gave', () => {
  const lerp = (a, b, t) => a + (b - a) * t, sm = (t) => t * t * (3 - 2 * t);
  const ref = (x, y, z, s = 0) => { // (the old form, with its closure)
    const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z), tx = sm(x - x0), ty = sm(y - y0), tz = sm(z - z0), h = (i, j, k) => hash(x0 + i + (z0 + k) * 7919, y0 + j, s);
    return lerp(lerp(lerp(h(0, 0, 0), h(1, 0, 0), tx), lerp(h(0, 1, 0), h(1, 1, 0), tx), ty), lerp(lerp(h(0, 0, 1), h(1, 0, 1), tx), lerp(h(0, 1, 1), h(1, 1, 1), tx), ty), tz);
  };
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 20000; i++) {
    const sc = 10 ** (rnd() * 8 - 2), x = (rnd() - 0.5) * sc, y = (rnd() - 0.5) * sc, z = (rnd() - 0.5) * sc, s = Math.floor(rnd() * 1e6);
    assert.ok(Object.is(noise3(x, y, z, s), ref(x, y, z, s)), `noise3(${x}, ${y}, ${z}, ${s})`);
  }
  assert.ok(!noise3.toString().includes('=>'), 'no arrow function inside noise3 (a closure a call was the biggest allocation in flight)');
});

test('the card\'s canvas: grown to the biggest size asked, never set again as the frame\'s present and the film look take turns', () => {
  let sets = 0;
  const c = { w: 300, h: 150, get width() { return this.w; }, set width(v) { sets++; this.w = v; }, get height() { return this.h; }, set height(v) { sets++; this.h = v; } };
  let first = 0;
  for (let f = 0; f < 10; f++) { fitDevice(c, 320, 180); assert.deepEqual(deviceRect(c), [0, c.height - 180, 320, 180]); fitDevice(c, 480, 270); assert.deepEqual(deviceRect(c), [0, 0, 480, 270]); if (!f) first = sets; }
  assert.ok(first > 0, 'grown on the first frame');
  assert.equal(sets, first, 'never set again after it (it was set four times a frame)');
  assert.deepEqual([c.width, c.height], [480, 270]);
  fitDevice(c, 960, 540, true); fitDevice(c, 640, 360, true); // (exact: the film look drawn smoothed)
  assert.deepEqual([c.width, c.height], [640, 360]);
  const calls = [], ctx = { drawImage: (...a) => calls.push(a) };
  fitDevice(c, 320, 180); drawDevice(ctx, c); drawDevice(ctx, c, 0, 0, 1280, 720);
  assert.deepEqual(calls.map((a) => a.slice(1)), [[0, 180, 320, 180, 0, 0, 320, 180], [0, 180, 320, 180, 0, 0, 1280, 720]], 'the bottom-left corner, as the viewport drew it');
  // (the passes size it only through fitDevice, and those who put it on a page take its corner)
  for (const [f, head] of [['src/render/gpu/compose-gl.js', '  present(F) {'], ['src/render/gpu/post-gl.js', '  filmLook(src, p) {']]) {
    const b = body(src(f), head);
    assert.match(b, /fitDevice\(c, /, `${f}: fitDevice`);
    assert.doesNotMatch(b, /\bc\.(width|height)\s*=/, `${f}: no size set by hand`);
  }
  assert.match(src('src/render/app.js'), /drawDevice\(ctx, c, 0, 0, w, h\)/);
  assert.equal((src('src/flight/render-post.js').match(/drawDevice\((ctx|t), cv\)/g) || []).length, 2);
});

test('the settlements\' flats and the galaxy map\'s star records have fast properties (not literals with getters of their own)', () => {
  // (a child node with V8's natives, for %HasFastProperties: an object literal with a getter of its own is made with dictionary properties)
  const script = `
    import { data } from ${JSON.stringify(path.join(ROOT, 'tests/helpers.mjs'))};
    import { systemScene, relief } from ${JSON.stringify(path.join(ROOT, 'src/flight/world3d.js'))};
    import { getSystem } from ${JSON.stringify(path.join(ROOT, 'src/space/system.js'))};
    import { MW1_SEED } from ${JSON.stringify(path.join(ROOT, 'src/space/world.js'))};
    const sol = getSystem(MW1_SEED, 'real:sol', data.space), S = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt);
    const b = S.bodies.find((x) => x.flats && x.flats.length);
    const fl = b.flats[0], h = fl.h; relief(b, fl.n);
    console.log(JSON.stringify({ n: b.flats.length, fast: b.flats.every((f) => %HasFastProperties(f)), h: typeof h, city: b.flats.some((f) => f.city === true) }));`;
  const r = spawnSync(process.execPath, ['--allow-natives-syntax', '--input-type=module', '-e', script], { encoding: 'utf8', timeout: 240000 });
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.ok(o.n > 0 && o.fast, `flats fast: ${JSON.stringify(o)}`);
  assert.equal(o.h, 'number', 'a flat\'s height is still worked out when read');
  // (the galaxy map's record is a class inside the map's module: its station a getter on the prototype, mwRec making one with new)
  const gm = src('src/ui/pilot/galaxy-map.js');
  assert.match(gm, /class MwRec \{[\s\S]*?get station\(\)/);
  assert.match(body(gm, '  function mwRec(s) {'), /new MwRec\(/);
  assert.doesNotMatch(body(gm, '  function mwRec(s) {'), /get station\(\)/);
});

test('the posed polygons\' stream in kept arrays: the same numbers as fresh ones, and the same buffer frame after frame', () => {
  const S = new ModelStore(), lw = CLASSES.find((c) => c.id === 'latchwing') || CLASSES[0], mesh = npcMesh(lw);
  S.mesh('lw', mesh);
  const list = mesh.slice(0, 300).map((p, i) => ({ p, slot: 1 + (i % 4) }));
  const fresh = bakeDynamic(list, S.env), a = bakeDynamic(list, S.env, { scratch: true });
  assert.deepEqual(Array.from(a.verts), Array.from(fresh.verts));
  assert.deepEqual(Array.from(a.table), Array.from(fresh.table));
  const small = bakeDynamic(list.slice(0, 40), S.env, { scratch: true }), again = bakeDynamic(list.slice(0, 40), S.env);
  assert.deepEqual(Array.from(small.table), Array.from(again.table), 'a shorter stream after a longer one: no numbers left over in its rows');
  const b = bakeDynamic(list, S.env, { scratch: true });
  assert.equal(b.verts.buffer, a.verts.buffer, 'kept between frames');
  assert.notEqual(bakeDynamic(list, S.env).verts.buffer, bakeDynamic(list, S.env).verts.buffer, 'a caller without scratch still gets its own arrays');
  assert.match(src('src/flight/gpu-models-draw.js'), /bakeDynamic\(plan\.dyn, S\.env, \{ scratch: true \}\)/);
});

test('the survey ship\'s hologram list is made only when the hologram is not kept yet', () => {
  const h = src('src/ui/pilot/hud.js');
  assert.match(h, /holoOf\('own:ship', \(\) => M && M\.tris\.filter/);
  assert.match(body(h, '  function holoOf(id, mesh, lamps = false) {'), /typeof mesh === 'function'/);
});

test('the measuring tool\'s statistics', () => {
  const f = frameStatsOf([5, 10, 20, 8, 30, 6, 7, 9, 11, 12], [0, 100, 200, 300, 400, 500, 600, 700, 800, 900]);
  assert.equal(f.n, 10); assert.equal(f.worst, 30); assert.equal(f.over16, 2); assert.equal(f.median, 10); assert.ok(Math.abs(f.fps - 10) < 1e-9);
  const ev = [
    { name: 'MinorGC', ph: 'X', ts: 1000, dur: 2000, args: { usedHeapSizeBefore: 10e6, usedHeapSizeAfter: 4e6 } },
    { name: 'MinorGC', ph: 'X', ts: 5000, dur: 1000, args: { usedHeapSizeBefore: 9e6, usedHeapSizeAfter: 4e6 } },
    { name: 'MajorGC', ph: 'B', ts: 9000, tid: 1, args: { usedHeapSizeBefore: 8e6 } }, { name: 'MajorGC', ph: 'E', ts: 19000, tid: 1, args: { usedHeapSizeAfter: 2e6 } },
  ];
  const g = gcStatsOf(ev, 2);
  assert.deepEqual([g.minor, g.major], [2, 1]); assert.equal(g.pauseMs, 13); assert.equal(g.worstMs, 10);
  assert.ok(Math.abs(g.mbps - (5e6 + 4e6) / 1048576 / 2) < 1e-9, 'allocated between collections, per second');
  const prof = { nodes: [
    { id: 1, callFrame: { functionName: '(root)', url: '', lineNumber: 0 }, children: [2, 5] },
    { id: 2, callFrame: { functionName: 'frame', url: 'http://x/src/render/app.js', lineNumber: 237 }, children: [3, 4] },
    { id: 3, callFrame: { functionName: 'hot', url: 'http://x/src/flight/a.js', lineNumber: 9 }, children: [] },
    { id: 4, callFrame: { functionName: 'drawImage', url: '', lineNumber: -1 }, children: [] },
    { id: 5, callFrame: { functionName: '(garbage collector)', url: '', lineNumber: -1 }, children: [] },
  ], samples: [3, 3, 4, 5, 2], timeDeltas: [1000, 1000, 1000, 1000, 1000] };
  const s = selfTop(prof, 5);
  assert.equal(s.totalMs, 3, 'the waiting call and the collector left out'); assert.equal(s.gcMs, 1);
  assert.equal(s.top[0].key, 'hot src/flight/a.js:10'); assert.equal(s.top[0].ms, 2);
  const heap = { head: { selfSize: 0, callFrame: { functionName: '(root)', url: '', lineNumber: 0 }, children: [{ selfSize: 2097152, callFrame: { functionName: 'make', url: 'http://x/src/b.js', lineNumber: 4 }, children: [] }] } };
  const at = allocTop(heap, 2, 5);
  assert.equal(at.mbps, 1); assert.equal(at.top[0].key, 'make src/b.js:5'); assert.equal(at.top[0].kbps, 1024);
});

test('the tool: its scenes, --realgpu, and the timing kept apart from the allocation sampler', () => {
  const t = src('tools/cpu-frame.mjs');
  for (const id of ['onfoot', 'concourse', 'station', 'hangar', 'cruise', 'combat', 'rocky', 'galaxy', 'sysmap']) assert.match(t, new RegExp(`\\b${id}: \\{`), id);
  assert.match(t, /realGpu\(args\)/);
  const m = body(t, 'async function measure(p, cdp, id) {'), tr = m.indexOf("cdp.send('Tracing.end')"), hp = m.indexOf("'HeapProfiler.startSampling'");
  assert.ok(tr > 0 && hp > tr, 'the allocation sampler starts only after the timed seconds and their trace');
  assert.ok(data.space, 'data loads');
});
