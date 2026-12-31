// Guards for the single-frame hitches taken out of normal play (docs/engine/hitches.md, tools/hitch-run.mjs): each fix keeps its result exactly and keeps its
// work out of one frame, so neither can creep back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { noiseBuffer, impulse } from '../src/audio/synth.js';
import { laneTree } from '../src/space/route.js';
import * as L from '../src/ships/latchwing.js';
import { hullsAhead, HULLS } from '../src/ships/index.js';
import { holoRaster } from '../src/flight/holo.js';
import { stationMesh, shipTypeMesh } from '../src/flight/models.js';
import { paceStats, eventStats, nameCause } from '../tools/hitch-lib.mjs';

const md5 = (x) => createHash('md5').update(x).digest('hex');
const fakeCtx = () => ({ sampleRate: 48000, made: 0, createBuffer(ch, n) { this.made++; const d = Array.from({ length: ch }, () => new Float32Array(n)); return { getChannelData: (c) => d[c], length: n, numberOfChannels: ch }; } });

test('audio: each noise and room is made once a context (the first sound was ~100 ms of them in one frame), and is still noise', () => {
  const a = fakeCtx(), b = fakeCtx();
  const w = noiseBuffer(a, 'white'), p = noiseBuffer(a, 'pink'), w2 = noiseBuffer(a, 'white'), s = noiseBuffer(a, 'white', 1);
  assert.equal(w, w2, 'the same white noise for the engine, the flight and the scores');
  assert.notEqual(w, s, 'another length is another buffer'); assert.notEqual(w, p);
  assert.notEqual(noiseBuffer(b, 'white'), w, 'another context makes its own');
  assert.equal(impulse(a, 1, 0.6), impulse(a, 1, 0.6), 'a room once a context');
  assert.equal(a.made, 4, 'white, pink, white 1 s, the room');
  // (still noise: zero mean, the white's spread as Math.random's was (uniform over ±0.5: variance 1/12))
  const d = w.getChannelData(0), n = d.length;
  let m = 0, v = 0; for (let i = 0; i < n; i++) m += d[i]; m /= n; for (let i = 0; i < n; i++) v += (d[i] - m) ** 2; v /= n;
  assert.ok(Math.abs(m) < 0.01 && Math.abs(v - 1 / 12) < 0.004, `mean ${m.toFixed(4)}, variance ${v.toFixed(4)}`);
  assert.equal(n, 48000 * 4);
});

/** The lanes as they were worked out before (route.js laneTree before the hitch work), the reference the faster one must match pair for pair. */
function lanesBefore(here, stars, { hop, fuel, jumpFuel, multi = true, maxNodes = 400 }) {
  const dist = (a, b) => Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]);
  if (!(hop > 0) || !(fuel > 0)) return [];
  const reach = multi ? hop * 16 : hop;
  const pts = stars.filter((s) => s.id !== here.id && dist(s, here) <= reach).sort((a, b) => dist(a, here) - dist(b, here)).slice(0, maxNodes);
  const nodes = [here, ...pts], n = nodes.length, left = new Float64Array(n).fill(-1), from = new Int32Array(n).fill(-1), done = new Uint8Array(n);
  left[0] = fuel;
  for (;;) {
    let i = -1;
    for (let j = 0; j < n; j++) if (!done[j] && left[j] >= 0 && (i < 0 || left[j] > left[i])) i = j;
    if (i < 0) break;
    done[i] = 1;
    if (!multi && i !== 0) continue;
    for (let j = 1; j < n; j++) {
      if (done[j]) continue;
      const d = dist(nodes[i], nodes[j]);
      if (d > hop) continue;
      const rest = left[i] - jumpFuel(d);
      if (rest >= 0 && rest > left[j]) { left[j] = rest; from[j] = i; }
    }
  }
  const out = [];
  for (let j = 1; j < n; j++) if (from[j] >= 0) out.push([nodes[from[j]], nodes[j]]);
  return out;
}

test('galaxy map: the jump lanes (worked out on the map\'s first frame) are the same as before, pair for pair, and cheaper', () => {
  let seed = 3; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  let ta = 0, tb = 0;
  for (let trial = 0; trial < 12; trial++) {
    const here = { id: 'h', pos: [rnd() * 40, rnd() * 40, rnd() * 8], here: true };
    const stars = Array.from({ length: 700 }, (_, i) => ({ id: `s${i}`, pos: [rnd() * 100 - 30, rnd() * 100 - 30, rnd() * 30 - 10] }));
    stars.push({ ...stars[5], id: 'twin' }); // (two at the same distance: the sort keeps their order)
    const o = { hop: 3 + rnd() * 15, fuel: 0.3 + rnd(), jumpFuel: (d) => 0.02 * (d / 10) ** 2.2, multi: trial % 3 !== 0 };
    let t = performance.now(); const a = lanesBefore(here, stars, o); ta += performance.now() - t;
    t = performance.now(); const b = laneTree(here, stars, o); tb += performance.now() - t;
    assert.deepEqual(b.map(([x, y]) => `${x.id}>${y.id}`), a.map(([x, y]) => `${x.id}>${y.id}`), `trial ${trial}`);
  }
  assert.ok(tb < ta, `the lanes in ${tb.toFixed(0)} ms, before ${ta.toFixed(0)} ms`);
});

test('ships: the Latchwing hull made a slice at a time is the hull made whole (a ~20 ms stall at its first sight), and made ahead it costs nothing then', () => {
  const g = L.hullMeshJob({ util1: 'chaff' }), times = [];
  let r;
  for (;;) { const t = performance.now(); r = g.next(); times.push(performance.now() - t); if (r.done) break; }
  assert.ok(times.length > 200, `${times.length} slices`);
  const sorted = [...times].sort((a, b) => a - b);
  assert.ok(sorted[Math.floor(sorted.length / 2)] < 3, `the median slice under 3 ms (${sorted[Math.floor(sorted.length / 2)].toFixed(2)} ms; ~0.1 on a machine to itself: the whole build is 20 to 300)`);
  assert.equal(md5(JSON.stringify(r.value)), '3591f822745074ab5cfb131af78ba066', 'the same faces as the whole build made before the slices (util1 chaff)');
  assert.equal(L.hullMesh({ util1: 'chaff' }), r.value, 'kept');
  // the traffic's (no fit): made by the ahead driver a millisecond a call, then the first sight is a lookup
  assert.ok('latchwing' in HULLS);
  let calls = 0;
  while (hullsAhead(performance.now() + 1)) { calls++; assert.ok(calls < 5000, 'the ahead driver finishes'); }
  assert.ok(L.hullMeshReady({}), 'made ahead');
  const t = performance.now(), m = L.hullMesh({});
  assert.ok(performance.now() - t < 1, 'its first sight a lookup');
  assert.equal(md5(JSON.stringify(m)), '9c0f9c79857bad09f1f318c5018a06b7', 'the same faces as before');
  assert.equal(hullsAhead(performance.now() + 1), false, 'nothing left to make');
});

test('ships: a hull begun ahead and needed before it is done is finished by hullMesh, the same', () => {
  const g = L.hullMeshJob({ util2: 'chaff' });
  for (let i = 0; i < 30; i++) g.next();
  assert.equal(L.hullMeshReady({ util2: 'chaff' }), false);
  const m = L.hullMesh({ util2: 'chaff' });
  assert.ok(L.hullMeshReady({ util2: 'chaff' }));
  assert.equal(m.length, L.hullMesh({ util2: 'chaff' }).length);
});

test('HUD: the target hologram\'s pixels are as they were (golden), drawn without per-sample garbage', () => {
  const holo = (mesh) => mesh.filter((q) => (q.kind === 'ext' || q.kind === 'glass') && !q.gear && !q.inner && !q.both && q.pts && q.pts.length >= 3).map((q) => q.pts);
  const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const basis = (f, u) => { f = norm(f); const r = norm(cross(f, u)); return { f, r, u: cross(r, f) }; };
  // (the hashes of the raster before the hitch work, at these views: a station's at the dashboard's two sizes, a small hull, the Latchwing)
  const GOLD = ['2f8915977c147b144e10be33957fdaf7', 'e58d819f58d6f9f7363202ebbde9557a', '9a4e7511c4755ad532e5c4cef28c369c', 'd820ae63eb5e57a92917e3ec74311dc1'];
  const cases = [[stationMesh('drum'), 60, 36, 0.3], [stationMesh('drum'), 180, 108, 1.9], [shipTypeMesh('kestrel'), 34, 26, 2.6], [shipTypeMesh('latchwing'), 120, 72, 4.1]];
  cases.forEach(([mesh, w, h, a], i) => {
    const r = holoRaster(holo(mesh), basis([Math.cos(a), Math.sin(a), 0.3], [0, 0, 1]), basis([0.4, Math.cos(a * 0.7), Math.sin(a * 0.7)], [0, 0, 1]), w, h, [255, 150, 60]);
    assert.equal(md5(Buffer.from(r.data.buffer)), GOLD[i], `case ${i}`);
  });
  // (the station's at the dashboard's size: ~10 ms a raster before on this container, ~3 after; a generous bound, it is drawn again every few degrees of an approach)
  const P = holo(stationMesh('drum')), ts = [];
  for (let k = 0; k < 9; k++) { const t = performance.now(); holoRaster(P, basis([Math.cos(k), Math.sin(k), 0.2], [0, 0, 1]), basis([0.3, 1, 0.2], [0, 0, 1]), 60, 36, [255, 150, 60]); ts.push(performance.now() - t); }
  ts.sort((a, b) => a - b);
  assert.ok(ts[4] < 15, `a station hologram in ${ts[4].toFixed(1)} ms (median)`);
});

test('the hitch tool: frame stats and a slow frame\'s named cause', () => {
  const s = paceStats([10, 12, 30, 15, 16.8, 9]);
  assert.equal(s.worst, 30); assert.equal(s.over16, 2); assert.equal(s.over25, 1); assert.equal(s.n, 6);
  const fr = [{ ms: 40, wait: 5, gap: 41, upBytes: 2 * 1048576, readbacks: 0, links: 1, at: 100, upMs: 6, up: [{ site: 'src/a.js:1', ms: 6, bytes: 2 * 1048576 }], saveMs: 2, saves: ['terrarium.pilot:900'], sec: { models: 20 } }, { ms: 8, gap: 9, at: 150 }];
  const e = eventStats(fr);
  assert.equal(e.cb.worst, 40); assert.equal(e.cpu.worst, 35); assert.equal(e.mb, 2); assert.equal(e.links, 1);
  const c = nameCause(fr[0]).causes.join(' | ');
  for (const w of ['1 shader link', 'uploads 6.0 ms', 'save 2.0 ms', 'waits on the card 5.0 ms', 'sections models 20.0']) assert.ok(c.includes(w), `${w} in: ${c}`);
});

test('shadows: a model\'s caster corners found once (the first shadow a Latchwing cast was ~23 ms of string keys), the same corners in the same order', async () => {
  const { castTris } = await import('../src/flight/render.js');
  const t = castTris({ mesh: 'latchwing' });
  assert.ok(t && t.length > 4000, `${t && t.length} triangles`);
  // (the old way: a string a corner)
  const at = new Map(), vs = [], ti = new Uint32Array(t.length * 3);
  t.forEach((tr, i) => tr.forEach((p, k) => { const key = `${p[0]},${p[1]},${p[2]}`; let j = at.get(key); if (j === undefined) { j = vs.length / 3; at.set(key, j); vs.push(p[0], p[1], p[2]); } ti[i * 3 + k] = j; }));
  assert.deepEqual([...t.vi], vs); assert.deepEqual([...t.ti], [...ti]);
  assert.equal(castTris({ mesh: 'latchwing' }), t, 'kept');
});
