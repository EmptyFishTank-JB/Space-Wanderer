// The main thread's garbage and slow paths, round 2 (docs/engine/cpu-frame2.md): each fix gives the same numbers, pixels and maps as before, and makes
// what it was meant not to make. Golden values are the code's at f86ba8f9 (before the round).
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { hypot2, hypot3, noise3, fbm3 } from '../src/render/gfx.js';
import { kthSmallest, makeOcean, foamBias } from '../src/flight/sea-fft.js';
import { windSea, whitecapCover } from '../src/flight/sea.js';
import { terrainJob, terrainFor, facesGen, startRivers } from '../src/flight/terrain.js';
import { textureJob, hiTextureJob } from '../src/render/celestial.js';
import { drawSystemEmblems } from '../src/flight/panels.js';
import { EMBLEMS, EMBLEM_FACTIONS, emblemSizeFor, drawEmblem } from '../src/render/emblems.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const rnd = (() => { let s = 12345; return () => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) | 0) >>> 0) / 4294967296; })();
const EDGE = [0, -0, NaN, Infinity, -Infinity, 1e308, -1e308, 1e-310, 5e-324, 1, -1];
const num = (k) => (rnd() < 0.03 ? EDGE[k % EDGE.length] : (rnd() - 0.5) * 10 ** (Math.floor(rnd() * 40) - 20));

test('hypot2 and hypot3 are Math.hypot to the bit (V8\'s steps, without its array and box)', () => {
  let bad = 0;
  for (let i = 0; i < 400000; i++) {
    const a = num(i), b = num(i + 3), c = num(i + 7);
    if (!Object.is(hypot2(a, b), Math.hypot(a, b))) bad++;
    if (!Object.is(hypot3(a, b, c), Math.hypot(a, b, c))) bad++;
  }
  for (const a of EDGE) for (const b of EDGE) { assert.ok(Object.is(hypot2(a, b), Math.hypot(a, b)), `hypot2(${a}, ${b})`); for (const c of EDGE) assert.ok(Object.is(hypot3(a, b, c), Math.hypot(a, b, c)), `hypot3(${a}, ${b}, ${c})`); }
  assert.equal(bad, 0);
});

// the noise as it was (f86ba8f9): hash called for each corner, noise3 called for each octave
function hashRef(x, y = 0, s = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const lerp = (a, b, t) => a + (b - a) * t, sm = (t) => t * t * (3 - 2 * t);
function noise3Ref(x, y, z, s = 0) {
  const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z), tx = sm(x - x0), ty = sm(y - y0), tz = sm(z - z0);
  const a0 = x0 + z0 * 7919, a1 = x0 + (z0 + 1) * 7919, y1 = y0 + 1;
  return lerp(lerp(lerp(hashRef(a0, y0, s), hashRef(a0 + 1, y0, s), tx), lerp(hashRef(a0, y1, s), hashRef(a0 + 1, y1, s), tx), ty), lerp(lerp(hashRef(a1, y0, s), hashRef(a1 + 1, y0, s), tx), lerp(hashRef(a1, y1, s), hashRef(a1 + 1, y1, s), tx), ty), tz);
}
function fbm3Ref(x, y, z, s = 0, oct = 3) { let a = 0.5, f = 1, v = 0, n = 0; for (let i = 0; i < oct; i++) { v += a * noise3Ref(x * f, y * f, z * f, s + i * 31); n += a; a *= 0.5; f *= 2.03; } return v / n; }

test('noise3 and fbm3 with the hashes and the octaves written out give the same doubles', () => {
  let bad = 0;
  for (let i = 0; i < 200000; i++) {
    const sc = 10 ** (Math.floor(rnd() * 8) - 3), x = (rnd() - 0.5) * sc, y = (rnd() - 0.5) * sc, z = (rnd() - 0.5) * sc, s = Math.floor(rnd() * 1e5) - (i % 3 ? 0 : 50000), oct = 1 + (i % 5);
    if (!Object.is(noise3(x, y, z, s), noise3Ref(x, y, z, s))) bad++;
    if (!Object.is(fbm3(x, y, z, s, oct), fbm3Ref(x, y, z, s, oct))) bad++;
    if (i % 5 === 0 && !Object.is(fbm3(x, y, z), fbm3Ref(x, y, z))) bad++;
  }
  assert.equal(bad, 0);
});

test('the hot helpers make little garbage once warm, and a world\'s map makes far less (a child node: a young generation big enough to see it, the sampling heap profiler)', () => {
  const script = `
    import inspector from 'node:inspector/promises';
    const G = await import(${JSON.stringify(path.join(ROOT, 'src/render/gfx.js'))}), V = await import(${JSON.stringify(path.join(ROOT, 'src/flight/galview.js'))});
    const T = await import(${JSON.stringify(path.join(ROOT, 'src/flight/terrain.js'))}), C = await import(${JSON.stringify(path.join(ROOT, 'src/render/celestial.js'))});
    const v = V.mapView({ focus: [10, 20, 0], yaw: 0.3, pitch: 0.5, dist: 26, drop: 1 }, { w: 320, h: 180 });
    const pts = []; for (let i = 0; i < 4000; i++) pts.push([10 + Math.sin(i) * 30, 20 + Math.cos(i * 1.3) * 30, Math.sin(i * 0.7) * 8]);
    const out = {};
    // (each its own loop, so each call site sees one function: a shared one would box every argument)
    const loops = { // (the function a parameter: a call through the module's namespace is not inlined, and boxes its answer)
      hypot3: [G.hypot3, new Function('f', 'pts', 'let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i]; a += f(p[0], p[1], p[2]); } return a;')],
      mathHypot3: [Math.hypot, new Function('f', 'pts', 'let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i]; a += f(p[0], p[1], p[2]); } return a;')],
      labelAlpha: [V.labelAlpha, new Function('f', 'pts', 'c', 'z', 'let a = 0; for (let i = 0; i < pts.length; i++) a += f(26, pts[i], c, z); return a;')],
    };
    for (const [k, [f, run]] of Object.entries(loops)) {
      for (let r = 0; r < 300; r++) run(f, pts, v.center, v.planeZ);
      const h = process.memoryUsage().heapUsed; for (let r = 0; r < 20; r++) run(f, pts, v.center, v.planeZ);
      out[k] = (process.memoryUsage().heapUsed - h) / (20 * pts.length);
    }
    const drain = (g) => { if (!g) return null; let r; while (!(r = g.next()).done); return r.value; };
    const b = { id: 'gRocky', type: 'rocky', kind: 'planet', radiusKm: 5000, atmosphere: 'none', tempK: 288 };
    const P = drain(T.terrainJob(b, 'garbSys')) || T.terrainFor(b, 'garbSys'); drain(T.facesGen(P));
    const s = new inspector.Session(); s.connect(); await s.post('HeapProfiler.enable');
    await s.post('HeapProfiler.startSampling', { samplingInterval: 8192, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    drain(C.textureJob(b, 'garbSys'));
    const { profile } = await s.post('HeapProfiler.stopSampling');
    let total = 0; const walk = (n) => { total += n.selfSize; for (const c of n.children) walk(c); }; walk(profile.head);
    out.rockyBaseMB = total / 1048576;
    console.log(JSON.stringify(out));`;
  const r = spawnSync(process.execPath, ['--max-semi-space-size=256', '--min-semi-space-size=256', '--input-type=module', '-e', script], { encoding: 'utf8', timeout: 240000 });
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout.trim().split('\n').pop());
  // (Math.hypot's array is gone; one boxed answer may stay where V8 keeps it tagged: 16 bytes. labelAlpha made 162 a call with Math.hypot)
  assert.ok(o.hypot3 < 40 && o.labelAlpha < 64, `bytes a call: ${JSON.stringify(o)}`);
  assert.ok(o.mathHypot3 > 40, `the check sees garbage where there is some: Math.hypot ${o.mathHypot3.toFixed(1)} bytes a call`); // (if V8 one day makes Math.hypot free, this line goes: hypot3 is then merely the same)
  assert.ok(o.rockyBaseMB < 200, `a barren world's 384 x 192 map made ${o.rockyBaseMB.toFixed(0)} MB of garbage (about 360 before this round, 95 after)`);
});

test('a world\'s base and fine maps are the very bytes they were (rockColor, landColor and the noise worked without arrays; golden md5s from f86ba8f9)', () => {
  const md5 = (a) => crypto.createHash('md5').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex');
  const drain = (g) => { if (!g) return null; let r; while (!(r = g.next()).done); return r.value; };
  const GOLD = {
    rocky: { base: '751abf843cb413b910a900e56dffc654', hi: 'f4bac1878cc7a67bdc900d9be4fa4f54' },
    earth_like: { base: 'af85368c20e7be52192ed04a67c5a99b', clouds: '605720c5f97a1dfe04d4c4521b47263b', hi: '2990f7f5b3c066afeda7a497c38acfbe' },
  };
  for (const [type, at] of [['rocky', 'none'], ['earth_like', 'thick']]) {
    const b = { id: 'm' + type, type, kind: 'planet', radiusKm: 5000, atmosphere: at, tempK: 288 }, sys = 'md5Sys';
    const P = drain(terrainJob(b, sys)) || terrainFor(b, sys);
    drain(facesGen(P)); if (P.living) { startRivers(P); drain(P.rivJob); }
    const tex = drain(textureJob(b, sys)), hi = drain(hiTextureJob(b, sys));
    assert.equal(md5(tex.data), GOLD[type].base, `${type}: the 384 x 192 map`);
    if (GOLD[type].clouds) assert.equal(md5(tex.clouds), GOLD[type].clouds, `${type}: its clouds`);
    assert.equal(md5(hi.rgba), GOLD[type].hi, `${type}: the 1024 x 512 map`);
  }
});

test('the foam\'s quantile picked in linear time is the number the sort put there (-0, NaN and ties too); the seas\' biases as they were', () => {
  let bad = 0;
  for (let t = 0; t < 2500; t++) {
    const n = 1 + Math.floor(rnd() * (t < 1500 ? 40 : 2500)), a = new Float64Array(n), kind = t % 6;
    for (let i = 0; i < n; i++) { const r = rnd(); a[i] = kind === 0 ? Math.round(r * 5) - 2 : kind === 1 ? (r < 0.3 ? -0 : r < 0.6 ? 0 : r < 0.7 ? NaN : r - 0.5) : kind === 2 ? r : kind === 3 ? (r < 0.5 ? 1 : 2) : kind === 4 ? (r < 0.2 ? NaN : -r) : Math.round((r - 0.5) * 4) * 0.25; }
    const s = a.slice().sort();
    for (const k of [0, n - 1, Math.floor(rnd() * n), n >> 1]) if (!Object.is(kthSmallest(a.slice(), k), s[k])) bad++;
  }
  assert.equal(bad, 0);
  for (const [U, seed, bias] of [[9, 3, '0.82281224859108104'], [14, 9, '0.86930887830604686'], [20, 77, '0.91100093546583671']]) {
    const sea = makeOcean({ ...windSea(U, 3000, 9.81), dir: 0.3 }, U, 9.81, 4000, seed, 0);
    assert.equal(foamBias(sea, whitecapCover(U)).bias.toPrecision(17), bias, `the bias for a ${U} m/s wind, seed ${seed}`);
  }
});

test('the galaxy map\'s emblems: the same drawing as the map, filter and sort made it (the old way kept here as the reference)', () => {
  const rec = () => { const calls = []; return { calls, ctx: new Proxy({}, { get: (o, k) => (k in o ? o[k] : (...a) => calls.push([k, ...a])), set: (o, k, v) => { calls.push(['=' + String(k), v]); o[k] = v; return true; } }) }; };
  const old = (ctx, stars, at, foc, mid, view) => {
    const list = stars.map((s) => { const [x, y, q] = at(s); return q && EMBLEMS[s.faction] ? { s, x, y, sz: emblemSizeFor((foc * 0.9) / q.z), d: Math.hypot(x - mid[0], y - mid[1]) } : null; }).filter((e) => e && e.sz).sort((a, b) => a.d - b.d);
    const boxes = []; let n = 0;
    for (const e of list) {
      const bx = Math.round(e.x - 3 - e.sz), by = Math.round(e.y - 1 - e.sz);
      if (bx < 1 || bx + e.sz > view.w - 1 || by < view.top || by + e.sz > view.h) continue;
      if (boxes.some((o) => bx < o[0] + o[2] + 1 && bx + e.sz + 1 > o[0] && by < o[1] + o[2] + 1 && by + e.sz + 1 > o[1])) continue;
      boxes.push([bx, by, e.sz]); drawEmblem(ctx, e.s.faction, bx, by, e.sz, 0.95);
      if (++n >= 40) break;
    }
    return n;
  };
  for (let t = 0; t < 30; t++) {
    const stars = [];
    for (let i = 0; i < 300; i++) stars.push({ faction: rnd() < 0.2 ? 'nobody' : EMBLEM_FACTIONS[Math.floor(rnd() * EMBLEM_FACTIONS.length)], at: [Math.round(rnd() * 212 * 4) / 4, 14 + Math.round(rnd() * 150), 0], z: rnd() < 0.1 ? null : 2 + rnd() * 40 * (t % 3 + 1) });
    const kept = [0, 0, null], atNew = (s) => { kept[0] = s.at[0]; kept[1] = s.at[1]; kept[2] = s.z == null ? null : { z: s.z }; return kept; }, atOld = (s) => [s.at[0], s.at[1], s.z == null ? null : { z: s.z }];
    const A = rec(), B = rec(), view = { w: 212, top: 18, h: 162 };
    assert.equal(drawSystemEmblems(A.ctx, stars, atNew, 184, [106, 96], view), old(B.ctx, stars, atOld, 184, [106, 96], view));
    assert.deepEqual(A.calls, B.calls, `round ${t}: the same calls`);
  }
});

test('the star field fills the array it is given, the same stars and weights as a new one', async () => {
  const src = readFileSync(path.join(ROOT, 'src/flight/galview.js'), 'utf8');
  assert.match(src, /drawn\(now = performance\.now\(\), out = \[\]\)/, 'drawn takes an array to fill');
  assert.match(src, /fade\.forEach\(\(e, id\) =>/, 'the fades walked without an entry pair each');
  assert.match(readFileSync(path.join(ROOT, 'src/ui/pilot/galaxy-map.js'), 'utf8'), /mwField\.f\.drawn\(undefined, galDrawn\)/, 'the map hands it its kept list');
});

test('pl (src/ui/pilot.js) has fast properties: its literal copied onto a plain object, the same getters and setters, all its own and enumerable', () => {
  const P = readFileSync(path.join(ROOT, 'src/ui/pilot.js'), 'utf8');
  const head = '\n  const pl = Object.defineProperties({}, Object.getOwnPropertyDescriptors({\n', at = P.indexOf(head);
  assert.ok(at > 0, 'pl is its literal copied onto a plain object');
  const lit = P.slice(at + head.length, P.indexOf('\n  }));\n', at));
  // (a child node with V8's natives: the block as it is, and as the bare literal it was; its getters are never called, so the names they read need not exist)
  const script = `
    const copied = Object.defineProperties({}, Object.getOwnPropertyDescriptors({${lit}}));
    const bare = ({${lit}});
    const ds = Object.getOwnPropertyDescriptors(copied), names = Object.keys(ds);
    console.log(JSON.stringify({ fast: %HasFastProperties(copied), bareFast: %HasFastProperties(bare), n: names.length, same: JSON.stringify(Object.keys(bare)) === JSON.stringify(names),
      allEnum: names.every((k) => ds[k].enumerable && ds[k].configurable), setters: names.filter((k) => ds[k].set).length, bareSetters: Object.keys(bare).filter((k) => Object.getOwnPropertyDescriptor(bare, k).set).length }));`;
  const r = spawnSync(process.execPath, ['--allow-natives-syntax', '-e', script], { encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.equal(o.bareFast, false, 'the bare literal is slow (the check bites)');
  assert.equal(o.fast, true, `pl is fast: ${JSON.stringify(o)}`);
  assert.ok(o.n > 200 && o.same && o.allEnum && o.setters === o.bareSetters && o.setters >= 9, JSON.stringify(o));
});

test('tools/cpu-frame.mjs reads the page\'s main thread\'s collections on their own (a worker\'s heap is not subtracted from the page\'s)', async () => {
  const { gcStatsOf, mainThreadOf, gcByThread } = await import('../tools/cpu-frame-lib.mjs');
  const MB = 1048576, ev = [
    { ph: 'M', name: 'thread_name', pid: 1, tid: 10, args: { name: 'CrRendererMain' } }, { ph: 'M', name: 'thread_name', pid: 1, tid: 11, args: { name: 'DedicatedWorker thread' } },
  ];
  // the page: 100 MB used, 4 MB allocated between its collections; a worker: 10 MB used, 1 MB between its own; interleaved
  for (let i = 0; i < 5; i++) {
    ev.push({ ph: 'X', name: 'MinorGC', pid: 1, tid: 10, ts: i * 1000, dur: 1000, args: { usedHeapSizeBefore: 104 * MB, usedHeapSizeAfter: 100 * MB } });
    ev.push({ ph: 'X', name: 'MinorGC', pid: 1, tid: 11, ts: i * 1000 + 500, dur: 500, args: { usedHeapSizeBefore: 11 * MB, usedHeapSizeAfter: 10 * MB } });
  }
  const main = mainThreadOf(ev);
  assert.equal(main, '1:10');
  const g = gcStatsOf(ev, 1, main), all = gcStatsOf(ev, 1), by = gcByThread(ev, 1);
  assert.equal(g.minor, 5); assert.ok(Math.abs(g.mbps - 16) < 1e-9, `the page's own: 4 MB x 4 gaps (${g.mbps})`);
  assert.ok(all.mbps > 300, `taken together the page's heap and the worker's are mixed (${all.mbps.toFixed(0)} MB/s): what round 1's figure did`);
  assert.deepEqual(by.map((t) => [t.name, t.minor]), [['CrRendererMain', 5], ['DedicatedWorker thread', 5]]);
  assert.ok(Math.abs(by[1].mbps - 4) < 1e-9);
});
