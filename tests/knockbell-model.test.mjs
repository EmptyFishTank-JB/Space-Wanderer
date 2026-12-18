// The user's Blender Knockbell (assets/fauna/knockbell/, src/fauna/, KNOCKBELL_HANDOVER.md) in the game: the importer's data (both levels, the bone chain, the morphs), the
// pose (morphs in rest space, then the chain: scale along a Seg, not carried down), the motion (the snaps' timings, the second knock about a second after the first, the
// repeat at 1.8 s), the height (a jellyfish's: about 1.4 m a pair and 2.5 m a repeated pair), the knock's sound at the two snaps, the card path (posed into the models' dynamic
// stream, the glow's brightness in its color), and the archived procedural Knockbell still there behind ?knockbell=procedural.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { data, fresh } from './helpers.mjs';
import { MODEL } from '../src/fauna/data/knockbell.js';
import { rigOf, pose, restState, boneMats, BONES, BONE_COUNT, SEG_BONE, NODE_BONE, posedPolys, polys as restPolys, normalOf } from '../src/fauna/knockbell-pose.js';
import * as K from '../src/fauna/knockbell-motion.js';
import { KNOCKBELL, membersOf, faunaMesh, FLAP_FRAMES, SPECIES } from '../src/flight/fauna.js';
import { knockbellMesh, knockbellOpen } from '../src/flight/fauna/archive/knockbell-procedural.js';
import { ModelStore, bakeDynamic, planScene, GROUPS, ROW, PT, VERT, recordAt } from '../src/flight/gpu-models.js';
import { skinEntry, skinLod, LOD0_PX, LOD0_MAX, rowPolys, SKIN } from '../src/flight/gpu-skin.js';
import { importFauna } from '../tools/fauna-import.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { mavisAt } from '../src/space/authored.js';
import { aerostatsOf } from '../src/flight/aerostat.js';
import { modelShots } from '../dev/gpu-models-shots.js';
import { SpaceRenderer } from '../src/flight/render.js';

const dir = new URL('../assets/fauna/knockbell/', import.meta.url);
const sha = (f) => crypto.createHash('sha1').update(fs.readFileSync(new URL(f, dir))).digest('hex');
const extent = (P, n, axis) => { let a = 1e9, b = -1e9; for (let i = 0; i < n; i++) { a = Math.min(a, P[i * 3 + axis]); b = Math.max(b, P[i * 3 + axis]); } return [a, b]; };

// ── the import ──
test('the import has both levels, the 15 bones of the chain and the eight morphs, and is not behind the exports', () => {
  assert.equal(MODEL.lods.length, 2);
  assert.deepEqual(MODEL.lods.map((l) => l.lod), [0, 1]);
  const tris = (l) => l.parts.reduce((n, p) => n + p.faces.reduce((m, f) => m + f.length - 1 - 2, 0), 0);
  assert.ok(Math.abs(tris(MODEL.lods[0]) - 12500) < 200 && Math.abs(tris(MODEL.lods[1]) - 5000) < 100, `${tris(MODEL.lods[0])} / ${tris(MODEL.lods[1])} triangles`);
  assert.deepEqual(BONES, ['Crown', 'Seg_0', 'Node_1', 'Seg_1', 'Node_2', 'Seg_2', 'Node_3', 'Seg_3', 'Node_4', 'Seg_4', 'Node_5', 'Seg_5', 'Node_6', 'Seg_6', 'Weight']);
  MODEL.bones.forEach((b, i) => { if (i) assert.equal(b.parent, MODEL.bones[i - 1].name, `${b.name} hangs from the one above`); assert.equal(b.stretches, b.name.startsWith('Seg_')); });
  for (const l of MODEL.lods) {
    assert.deepEqual(l.morphs.map((m) => m.name), ['shut_T1', 'shut_T2', 'shut_T3', 'shut_T4', 'shut_T5', 'shut_T6', 'wave90', 'waveflip']);
    assert.deepEqual(l.parts.map((p) => p.name).sort(), [...BONES].sort(), 'each part is one bone\'s');
  }
  assert.equal(MODEL.matNames.length, 10);
  assert.ok(MODEL.materials.glow.emissive && MODEL.materials.glow.tag === 'glow');
  assert.ok(BONE_COUNT <= GROUPS, 'the bones fit the card\'s moving groups');
  // (not behind: the module carries the SHA-1 of each export it was made from; and the importer makes exactly it)
  for (const f of ['geometry.json', 'geometry-lod1.json', 'materials.json']) assert.equal(MODEL.source[f], sha(f), `${f}: run node tools/model-import.mjs knockbell`);
  assert.equal(importFauna('knockbell', dir.pathname).src, fs.readFileSync(new URL('../src/fauna/data/knockbell.js', import.meta.url), 'utf8'), 'src/fauna/data/knockbell.js is what the importer makes');
});

test('the importer checks what it is given: another id, a vehicle\'s assetType, a bone chain that does not meet', () => {
  assert.throws(() => importFauna('nope', dir.pathname), /says it is knockbell/);
  const tmp = fs.mkdtempSync(new URL('file:///tmp/kb-').pathname);
  try {
    for (const f of ['geometry.json', 'geometry-lod1.json', 'materials.json']) fs.copyFileSync(new URL(f, dir), `${tmp}/${f}`);
    const g = JSON.parse(fs.readFileSync(`${tmp}/geometry.json`, 'utf8'));
    g.assetType = 'vehicle'; fs.writeFileSync(`${tmp}/geometry.json`, JSON.stringify(g));
    assert.throws(() => importFauna('knockbell', tmp), /not "fauna"/);
    g.assetType = 'fauna'; g.fauna.bones[3].head[2] += 0.5; fs.writeFileSync(`${tmp}/geometry.json`, JSON.stringify(g));
    assert.throws(() => importFauna("knockbell", tmp), /other bones than/); // (the light level no longer agrees)
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('a level unpacks into typed arrays: corners, polygons, sparse morphs', () => {
  for (const [lod, tris] of [[0, 12490], [1, 5004]]) {
    const rig = rigOf(lod);
    assert.equal(rig.tris, tris);
    assert.equal(rig.rest.length, rig.nC * 3);
    assert.ok(rig.faces.every((f) => f.corners.length >= 3));
    for (const m of Object.values(rig.morphs)) assert.equal(m.d.length, m.idx.length * 3);
    assert.ok(rig.morphs.wave90.idx.length > 1000 && rig.morphs.shut_T1.idx.length > 100);
  }
  assert.ok(restPolys(0).length === rigOf(0).faces.length);
});

// ── the pose ──
test('the open model stands as the Blender file has it, shut it is a bud 0.8 m across, both 4.4 m long', () => {
  const rig = rigOf(0), n = rig.nC;
  const open = pose(rig, restState(1)).slice(), L = Math.max(...extent(open, n, 2).map(Math.abs));
  let md = 0; for (let i = 0; i < n * 3; i++) md = Math.max(md, Math.abs(open[i] - rig.rest[i]));
  assert.equal(md, 0, 'no morph, no turn: the rest pose exactly');
  const wOpen = extent(open, n, 1), shut = pose(rig, restState(0)).slice(), wShut = extent(shut, n, 1);
  assert.ok(wOpen[1] - wOpen[0] > 2.0, `${wOpen} open`);
  assert.ok(wShut[1] - wShut[0] < 0.95 && wShut[1] - wShut[0] > 0.6, `${wShut} shut`);
  assert.ok(Math.abs(2 * L - 4.39) < 0.02, `${2 * L} m long`);
  const hOpen = extent(open, n, 2), hShut = extent(shut, n, 2);
  assert.ok(Math.abs(hShut[1] - hShut[0] - 4.39) < 0.02 && Math.abs(hOpen[1] - hOpen[0] - 4.39) < 0.02, 'the morphs do not change its length');
});

test('a Seg scales along its own axis and the tiers under it follow but are not scaled', () => {
  const rig = rigOf(0), st = restState(1), tier = (k) => { const P = pose(rig, st); let a = 1e9, b = -1e9, w = 0; for (let c = 0; c < rig.nC; c++) if (rig.part[c] === NODE_BONE[k]) { a = Math.min(a, P[c * 3 + 2]); b = Math.max(b, P[c * 3 + 2]); w = Math.max(w, Math.abs(P[c * 3 + 1])); } return { mid: (a + b) / 2, h: b - a, w }; };
  const before = [0, 1, 2, 3, 4, 5].map(tier);
  st.seg[2].s = 0.6; // (Seg_2, between tiers 3 and 4's: tiers 1, 2 above it, 3.. under)
  const after = [0, 1, 2, 3, 4, 5].map(tier);
  const b = MODEL.bones.find((x) => x.name === 'Seg_2'), len = b.head[2] - b.tail[2], shift = len * 0.4;
  for (let k = 0; k < 6; k++) {
    assert.ok(Math.abs(after[k].h - before[k].h) < 1e-6 && Math.abs(after[k].w - before[k].w) < 1e-6, `tier ${k + 1} keeps its size`);
    // Seg_2 is below Node_2 (index 1) and above Node_3 (index 2): tiers 3.. (index >= 2) rise by the stem's shortening
    assert.ok(Math.abs(after[k].mid - before[k].mid - (k >= 2 ? shift : 0)) < 1e-6, `tier ${k + 1} moved ${after[k].mid - before[k].mid}`);
  }
  // a turn carries everything under it
  const st2 = restState(1); st2.seg[3].ax = 0.2;
  const P2 = pose(rig, st2).slice(), Q = pose(rig, restState(1)).slice(); // (pose() gives its own buffer: kept by a copy)
  const weight = (P) => { let s = [0, 0, 0], n = 0; for (let c = 0; c < rig.nC; c++) if (rig.part[c] === BONES.indexOf('Weight')) { for (let i = 0; i < 3; i++) s[i] += P[c * 3 + i]; n++; } return s.map((x) => x / n); };
  const wa = weight(P2), wb = weight(Q);
  assert.ok(Math.hypot(wa[0] - wb[0], wa[1] - wb[1], wa[2] - wb[2]) > 0.2, 'the weight swings with the turn above it');
});

test('the shut morphs go tier by tier, the wave only on the open side, in rest space', () => {
  const rig = rigOf(0), n = rig.nC;
  const st = restState(1); st.shut[0] = 1;
  const P = pose(rig, st);
  let moved = new Set();
  for (let c = 0; c < n; c++) if (Math.hypot(P[c * 3] - rig.rest[c * 3], P[c * 3 + 1] - rig.rest[c * 3 + 1], P[c * 3 + 2] - rig.rest[c * 3 + 2]) > 1e-6) moved.add(rig.part[c]);
  assert.deepEqual([...moved], [NODE_BONE[0]], 'only tier 1 folds');
  // wave: the rim moves when open, and not when shut (wave amount 0)
  const w = restState(1); w.wave = Array(6).fill(1); w.phase = 0.7;
  const Pw = pose(rig, w); let d = 0; for (let i = 0; i < n * 3; i++) d = Math.max(d, Math.abs(Pw[i] - rig.rest[i]));
  assert.ok(d > 0.01, `the rim waves (${d} m)`);
  const s = restState(0); s.wave = Array(6).fill(0); s.phase = 0.7;
  const A = pose(rig, s).slice(), B = pose(rig, { ...s, phase: 2.1 });
  for (let i = 0; i < n * 3; i++) assert.equal(A[i], B[i], 'shut: no wave');
  // the overshoot past open (weight -0.08) is a little wider than open
  const o1 = restState(1); o1.shut = Array(6).fill(-0.08);
  const wide = extent(pose(rig, o1), n, 1), plain = extent(pose(rig, restState(1)), n, 1);
  assert.ok(wide[1] > plain[1], 'past open is wider');
});

// ── the motion ──
test('the snaps: shut in 0.12 s, a second of coasting, open in 0.12 s to 1.08, settled over 0.6 s', () => {
  const M = K.MOTION.knock;
  assert.equal(K.pairOpen(-1), 1);
  assert.equal(K.pairOpen(0), 1);
  assert.ok(K.pairOpen(0.06) > 0.3 && K.pairOpen(0.06) < 0.7, 'half way through the snap');
  assert.ok(K.pairOpen(M.snap_s) <= M.shut_flutter, `shut at ${M.snap_s} s`);
  assert.ok(K.pairOpen(0.6) <= M.shut_flutter + 1e-9 && K.pairOpen(0.6) >= 0, 'shut, a slight flutter');
  assert.equal(K.KNOCK2_AT, M.snap_s + M.hold_s);
  assert.ok(Math.abs(K.KNOCK2_AT - 1.12) < 1e-9, 'the second knock 1.12 s after the first begins (a coast of 1.0 s after the first snap)');
  assert.ok(K.pairOpen(K.KNOCK2_AT + 0.01) < 0.3, 'about to snap open');
  assert.ok(Math.abs(K.pairOpen(K.KNOCK2_AT + M.snap_s) - 1.08) < 1e-9, 'overshooting to 1.08');
  assert.ok(Math.abs(K.pairOpen(K.KNOCK2_AT + M.snap_s + M.settle_s) - 1) < 1e-9 && K.pairOpen(K.KNOCK2_AT + M.snap_s + M.settle_s / 2) > 1 && K.pairOpen(K.KNOCK2_AT + M.snap_s + M.settle_s / 2) < 1.08, 'settled to open over 0.6 s');
  assert.equal(K.pairOpen(5), 1);
});

test('the tiers follow by 0.025 s, the top first', () => {
  const pairs = [10];
  for (let k = 1; k <= 6; k++) assert.equal(K.tierOpen(pairs, 10.07, k), K.openAt(pairs, 10.07 - 0.025 * (k - 1)));
  assert.ok(K.tierOpen(pairs, 10.07, 1) < K.tierOpen(pairs, 10.07, 6), 'the top tier is further along its snap shut');
  const s = K.knockbellState(1, 0);
  assert.equal(s.shut.length, 6);
});

test('a pair is two knocks about a second apart, sometimes repeated 1.8 s after the first, with drifts of different lengths between', () => {
  let singles = 0, doubles = 0; const gaps = [], starts = [];
  for (let n = 0; n < 400; n++) {
    const p = K.pairsIn(21, n);
    starts.push(p[0]);
    if (p.length === 2) { doubles++; assert.ok(Math.abs(p[1] - p[0] - 1.8) < 1e-9, 'repeated 1.8 s after'); } else singles++;
    assert.ok(p[0] >= n * K.SLOT_S && p[0] < n * K.SLOT_S + K.JITTER_S);
  }
  assert.ok(doubles > 80 && doubles < 200 && singles > 200, `${doubles} repeated, ${singles} single`);
  for (let i = 1; i < starts.length; i++) gaps.push(starts[i] - starts[i - 1]);
  assert.ok(Math.max(...gaps) - Math.min(...gaps) > 3, 'the drift between pairs differs each time');
  assert.ok(Math.min(...gaps) > K.PAIR_S + 1.8 + 0.3, 'a pair is over before the next begins');
  // the snaps heard: one per snap, shut then open, 1.12 s apart
  const snaps = [];
  for (let t = 0; t < 200; t += 1 / 60) { const k = K.knockbellState(21, t).knock; if (k && (!snaps.length || snaps[snaps.length - 1].key !== k.key)) snaps.push({ key: k.key, kind: k.kind, t }); }
  assert.ok(snaps.length >= 30);
  for (let i = 0; i < snaps.length; i++) if (snaps[i].kind === 2) { assert.equal(snaps[i - 1].kind, 1, 'open follows shut'); assert.ok(Math.abs(snaps[i].t - snaps[i - 1].t - 1.12) < 0.05, `${snaps[i].t - snaps[i - 1].t} s apart`); }
});

test('the spine squeezes at knock 1 and stretches at knock 2, never under 0.45, and the glow follows the formula', () => {
  // (a seed's own pair, found by its slots)
  const t1 = K.pairsAt(3, 40).find((x) => x > 30), tt = (k, dt) => K.knockbellState(3, t1 + dt + 0.035 * k).seg[k].s;
  for (let k = 0; k < 7; k++) { let m = 9, M = 0; for (let dt = 0; dt < 1; dt += 0.01) m = Math.min(m, tt(k, dt)); for (let dt = K.KNOCK2_AT; dt < K.KNOCK2_AT + 0.8; dt += 0.01) M = Math.max(M, tt(k, dt)); assert.ok(m < 0.85 && m >= 0.45, `Seg_${k} squeezed to ${m}`); assert.ok(M > 1.05, `Seg_${k} stretched to ${M}`); }
  // the glow
  const st = K.knockbellState(3, 7.3), o = Math.max(0, Math.min(1, st.open));
  assert.ok(Math.abs(st.glow - (1.5 + 3.5 * o + 1.2 * o * Math.sin((2 * Math.PI * 7.3) / 2.5))) < 1e-9);
  assert.ok(K.knockbellState(3, t1 + 0.6).glow < 2.0, 'dim while shut');
});

// ── the height ──
test('a pair climbs about 1.4 m, a repeated pair about 2.5 m (the handover\'s formula, stepped)', () => {
  const T = 9, rise = (pairs) => K.riseTable(pairs, 0).z, none = rise([]), one = rise([1]), two = rise([1, 2.8]);
  const peak = (z) => Math.max(...z);
  assert.ok(peak(one) > 1.0 && peak(one) < 1.6, `one pair: up ${peak(one).toFixed(2)} m`);
  assert.ok(peak(two) > 2.2 && peak(two) < 3.0, `two pairs: up ${peak(two).toFixed(2)} m`);
  assert.ok(peak(two) > peak(one) * 1.9, 'the repeated pair climbs about twice as high');
  // and it sinks slowly while open, with no pair
  assert.ok(none[none.length - 1] < -1 && none[none.length - 1] > -3, `drifting: ${none[none.length - 1]} m in ${T} s`);
  // the response is the formula: at knock 1 vz jumps 2.3, at knock 2 it drops 0.35 (a step of the table across them)
  const dz = (z, i) => (z[i + 1] - z[i]) * 30;
  const i1 = Math.round(1 * 30);
  assert.ok(dz(one, i1 + 1) - dz(one, i1 - 1) > 1.5, 'knock 1 jets it up');
  const i2 = Math.round((1 + K.KNOCK2_AT) * 30);
  assert.ok(dz(one, i2 + 1) < dz(one, i2 - 2) + 0.01, 'knock 2 checks its rise');
});

test('heights are continuous across the slots and bounded: it stays among its own few meters', () => {
  let was = K.heightAt(8, 0), maxJump = 0, lo = 9, hi = -9;
  for (let t = 1 / 30; t < 300; t += 1 / 30) { const z = K.heightAt(8, t); maxJump = Math.max(maxJump, Math.abs(z - was)); was = z; lo = Math.min(lo, z); hi = Math.max(hi, z); }
  assert.ok(maxJump < 0.12, `a step of 1/30 s moves at most ${maxJump} m`);
  assert.ok(lo > -2.5 && hi < 3.5, `${lo}..${hi}`);
  assert.equal(K.heightAt(8, 123.456), K.heightAt(8, 123.456), 'a pure function of the time');
});

// ── in the world ──
const setup = () => { const s = fresh('knockbell-model'), seed = s.space.galaxySeed, at = mavisAt(seed, data.space); const sc = systemScene(seed, at.systemId, data.space, 0); return { sc, mavis: aerostatsOf(sc)[0].body }; };
test('the world\'s Knockbells carry the pose, knock at the snaps only, and the archive switch brings the old ones back', () => {
  const { mavis } = setup(), g = { id: 'knockbell:t', sp: 'knockbell', n: [1, 0, 0], altKm: -100, size: 3, seed: 99 };
  assert.equal(KNOCKBELL.procedural, false);
  const keys = new Map();
  for (let t = 0; t < 120; t += 1 / 20) for (const m of membersOf(mavis, g, t)) {
    assert.ok(m.kb && m.kb.shut.length === 6 && m.kb.seg.length === 7, 'the pose rides on the member');
    assert.equal(!!m.calling, !!m.knock, 'it knocks at a snap and at no other time');
    if (m.knock) keys.set(`${m.id}:${m.callAt}`, m.knock.kind);
  }
  assert.ok(keys.size >= 3 * 2 * 10, `${keys.size} snaps in 120 s by three creatures`);
  const kinds = [...keys.values()], ones = kinds.filter((k) => k === 1).length, twos = kinds.filter((k) => k === 2).length;
  assert.ok(Math.abs(ones - twos) <= 3, `${ones} shut, ${twos} open`);
  assert.ok(faunaMesh('knockbell', 5).length > 2000 && faunaMesh('knockbell', 5)[0].pts, 'the processor\'s mesh is the Blender model (its light level)');
  KNOCKBELL.procedural = true;
  try {
    const old = membersOf(mavis, g, 10);
    assert.ok(old.every((m) => m.sp === 'knockbell' && !m.kb && 'calling' in m), 'the old creatures: no pose, a `calling`');
    assert.equal(faunaMesh('knockbell', 3), knockbellMesh(3), 'the archived mesh');
    assert.ok(knockbellOpen(0.12) < 0.02 && knockbellOpen(0.26) > 0.3, 'and its old double snap');
    assert.ok(faunaMesh('knockbell', 3).length < 600, 'about as many polygons as it ever had');
  } finally { KNOCKBELL.procedural = false; }
  assert.notEqual(faunaMesh('knockbell', 3), knockbellMesh(3));
});

test('the archive module is self-contained and says how to switch it on', () => {
  const src = fs.readFileSync(new URL('../src/flight/fauna/archive/knockbell-procedural.js', import.meta.url), 'utf8');
  assert.match(src, /\?knockbell=procedural/);
  assert.ok(!fs.existsSync(new URL('../src/flight/fauna/knockbell.js', import.meta.url)), 'moved, not copied');
  assert.match(fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8'), /\?knockbell=procedural/, 'the README says how');
});

test('the knock sound is one thump a snap (the old pair only for the archived one)', () => {
  const src = fs.readFileSync(new URL('../src/audio/flightsound.js', import.meta.url), 'utf8');
  assert.match(src, /case 'knock': for \(const \[w, g\] of snap \?/);
  assert.ok(!/calling/.test(fs.readFileSync(new URL('../src/fauna/knockbell-motion.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '')), 'no separate call in the motion');
});

// ── the card ──
const SHOT = (await modelShots(data)).find((s) => s.name === 'stationApproach');
const M = { faunaMesh };
function planBells(bells, store = new ModelStore()) {
  const r = new SpaceRenderer(); r.use(1);
  const o = SHOT.opts(SHOT.t), cam = o.cam;
  const models = bells.map(([f, rr, u, kb], i) => ({ id: `fauna:${i}`, mesh: 'fauna', sp: 'knockbell', p: v3.add(cam.p, v3.mul(v3.add(v3.add(v3.mul(cam.f, f), v3.mul(cam.r, rr)), v3.mul(cam.u, u)), 0.001)), f: cam.r, r: v3.mul(cam.f, -1), u: cam.u, frame: 0, kb, amb: 0.35 }));
  const plan = planScene(store, { ...o, models, rocks: [], scene: { ...o.scene, stations: [], station: null } }, { view: { W: r.R.w, H: r.R.h, FOCAL: r.R.focal }, AF: null, stations: [], models, M, rockShapes: SpaceRenderer.shapes(), fauna: true });
  return { plan, store, view: { FOCAL: r.R.focal } };
}
test('on the card a Knockbell is posed into the dynamic stream: its rest mesh kept once, the near ones the full level, no draw of its own', (t) => {
  SKIN.gpu = false; // (this is the processor's stream, kept as the legacy way: the card's own skin is tests/fauna-skin.test.mjs's)
  t.after(() => { SKIN.gpu = true; });
  const kb = restState(1), far = 60 + 40 * 8;
  const { plan, store } = planBells([[8, 0, 0, kb], [12, 3, 0, kb], [16, -3, 1, kb], [20, 5, 2, kb], [24, -5, 1, kb]]);
  assert.ok(plan, 'planned');
  assert.equal(plan.draws.length, 0, 'none is a static draw');
  assert.equal(plan.dyn.length, 5);
  assert.equal(plan.on.length, 5, 'all five are the card\'s');
  assert.equal(plan.cpu.length, 0);
  const lods = plan.dyn.map((d) => d.skin.entry.id);
  assert.deepEqual(lods, ['knockbell:0', 'knockbell:0', 'knockbell:1', 'knockbell:1', 'knockbell:1'], 'the two nearest at the full level, the rest the light one');
  assert.equal(skinLod(LOD0_PX, LOD0_MAX - 1), 0); assert.equal(skinLod(LOD0_PX - 1, 0), 1); assert.equal(skinLod(1000, LOD0_MAX), 1);
  assert.equal(store.meshes.size, 2, 'two rest meshes, baked once');
  const before = store.bakes; planBells([[8, 0, 0, kb]], store); assert.equal(store.bakes, before, 'and not again');
  void far;
  // the instance slots are the dyn items' own
  assert.deepEqual(plan.dyn.map((d) => d.slot), [0, 1, 2, 3, 4]);
});

test('the stream: a block of records and vertices a creature, normals and cull points redone from the pose, the glow in its color, the slot on every vertex', () => {
  const store = new ModelStore(), e0 = skinEntry(store, 0), e1 = skinEntry(store, 1);
  assert.equal(e0.nPolys, 6156); assert.equal(e0.tris, 12490); assert.equal(e1.tris, 5004);
  const open = restState(1), shut = restState(0), per = rowPolys();
  assert.equal(per, Math.floor(ROW / PT));
  const B = bakeDynamic([{ skin: { entry: e0, state: open }, slot: 3 }, { skin: { entry: e1, state: shut }, slot: 5 }], store.env);
  const base1 = Math.ceil(e0.nPolys / per) * per;
  assert.equal(B.nPolys, base1 + e1.nPolys);
  assert.equal(B.nVerts, e0.nVerts + e1.nVerts);
  assert.equal(B.verts.length, B.nVerts * VERT);
  // vertices: the slot, the polygon number (offset by the block's start), positions finite
  for (let v = 0; v < B.nVerts; v += 97) { const o = v * VERT; assert.ok([3, 5].includes(B.verts[o + 6])); assert.ok(B.verts[o + 6] === (v < e0.nVerts ? 3 : 5)); assert.ok(Number.isFinite(B.verts[o]) && Number.isFinite(B.verts[o + 2])); const poly = B.verts[o + 5]; assert.ok(v < e0.nVerts ? poly < e0.nPolys : poly >= base1 && poly < base1 + e1.nPolys); }
  // records: the open creature's normals are the rest mesh's; the shut one's (light level) are not, and are unit
  const rec = (i, k) => B.table.slice(recordAt(i) + k, recordAt(i) + k + 3);
  let same = 0, turned = 0;
  for (let j = 0; j < e0.nPolys; j += 7) { const n = rec(j, 0), r = e0.polys[j].n; if (Math.hypot(n[0] - r[0], n[1] - r[1], n[2] - r[2]) < 1e-5) same++; }
  assert.ok(same > e0.nPolys / 7 * 0.99, 'open: as modeled');
  for (let j = 0; j < e1.nPolys; j += 7) { const n = rec(base1 + j, 0), r = e1.polys[j].n; assert.ok(Math.abs(Math.hypot(...n) - 1) < 1e-4); if (Math.hypot(n[0] - r[0], n[1] - r[1], n[2] - r[2]) > 0.05) turned++; }
  assert.ok(turned > e1.nPolys / 7 * 0.3, `shut: the normals turned with the pose (${turned})`);
  // the glow: dim shut, bright open; the polygons are lamps
  const gi = e0.polys.findIndex((p) => p.glow), gj = e1.polys.findIndex((p) => p.glow);
  assert.ok(gi >= 0 && e0.polys[gi].kind === 'lamp' && !e0.polys[gi].tag, 'a lamp with no tag: the card\'s own pulse does not run on it');
  const lit = (i) => B.table[recordAt(i) + 9];
  assert.ok(lit(base1 + gj) < lit(gi) * 0.5, `shut glow ${lit(base1 + gj)} against open ${lit(gi)}`);
  assert.ok(Math.abs(lit(gi) - Math.min(255, e0.polys[gi].c[1] * open.glowK)) < 1e-3);
  // the cilia are strips seen from both sides
  const cil = e0.polys.findIndex((p) => p.two); assert.ok(cil >= 0 && e0.polys[cil].noCull);
});

test('the posing costs a few milliseconds a frame for a group and allocates nothing per polygon', () => {
  const store = new ModelStore(), e0 = skinEntry(store, 0), e1 = skinEntry(store, 1);
  const mk = (n) => Array.from({ length: n }, (_, i) => ({ skin: { entry: i < LOD0_MAX ? e0 : e1, state: K.knockbellState(i + 3, 20 + i) }, slot: i }));
  for (let i = 0; i < 20; i++) bakeDynamic(mk(5), store.env);
  const a = bakeDynamic(mk(5), store.env), b = bakeDynamic(mk(5), store.env);
  assert.equal(a.verts.buffer, b.verts.buffer, 'the stream\'s arrays are kept between frames');
  const t0 = performance.now(); for (let i = 0; i < 60; i++) bakeDynamic(mk(5), store.env);
  const ms = (performance.now() - t0) / 60;
  assert.ok(ms < 40, `${ms.toFixed(1)} ms for two full and three light creatures`); // (about 5 ms on a desktop; a generous bound for a loaded runner)
  assert.equal(rigOf(0).tris + rigOf(1).tris, 12490 + 5004);
});

test('only the two kinds of drawing: no other fauna is posed on the card, the species table is as it was', () => {
  assert.equal(SPECIES.knockbell.drawKm, 3); assert.equal(SPECIES.knockbell.seenKm, 4);
  assert.equal(FLAP_FRAMES, 24);
  const polys = posedPolys(1, restState(0.5));
  assert.ok(polys.some((p) => p.tag === 'glow' && p.node != null), 'the processor\'s polygons carry their tier for the light');
  assert.ok(normalOf(rigOf(0).rest, rigOf(0).faces[0].corners));
  assert.ok(boneMats(restState(1)).length === BONE_COUNT * 12 && SEG_BONE.length === 7);
});
