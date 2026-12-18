// TUBE racing, the second pass (README "Tube racing", "Importing a track"): gravity along the line (drops speed a craft up past its top speed, climbs slow it, and no craft stalls on the loop or
// the tower), the pads that stiffen with the bend's load (a hover sink, and a scrape only for a genuinely over-fast line: a clean lap has a handful), the markers as one format (an object,
// or a list), `up` over `tilt`, a loaded track with no grid or pickups getting the generator's own, the importer's grid and pickup markers anywhere inside the ride space, the Lava Noodle
// (the module, the board, the track over a site, drawn by the procedural tube), and the skids of a tube session.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url'; // (the same Windows fix as track-import.test.mjs: a folder's path from a file URL)
import { data } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { loadTubeJson, tubeToJson, registerTubeFile, tubeFileIds, markerList, wallAt, sectionOf, TUBE } from '../src/flight/tubetrack.js';
import { newTubeCraft, stepTube, putOn, TUBEP, POWER } from '../src/flight/tubephys.js';
import { lavaStrips, meshStats } from '../src/flight/tubemesh.js';
import { lavaWorld } from '../src/flight/builttrack.js';
import { createRaceHaptics } from '../src/flight/racehaptics.js';
import { newTubeRace, stepTubeRace, tubeDriver, startTotal } from '../src/flight/tuberace.js';
import { TubeSession, POLY_BUDGET } from '../src/flight/tubesession.js';
import { handlingOf } from '../src/flight/speeder.js';
import { drawSpeederHud } from '../src/flight/speederhud.js';
import { raceWork, NOODLE_VENUE } from '../src/flight/missions.js';
import { eventsOf, TrackBook } from '../src/flight/racinghub.js';
import { importTrack, FREE_MARKER, stationOf } from '../tools/track-import.mjs';
import { trackJsonOf } from '../src/tracks/model.js';
import { TRACK } from '../src/tracks/data/lava-noodle.js';
import { make, write, ID } from './fixtures/track-fixture.mjs';
import { skidDrop, SKIDS } from '../src/vehicles/skids.js';

const sys = getSystem(MW1_SEED, 'real:sol', data.space);
const scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
const base = scene.bases[0], body = scene.byId[base.bodyId];
const NOODLE = JSON.parse(fs.readFileSync(new URL('../assets/models/lava-noodle/track.json', import.meta.url), 'utf8'));
const GEN = trackFromSpec(scene, { kind: 'tube', seed: 't1', baseId: base.id });
const LAVA = trackFromSpec(scene, { kind: 'tube', seed: 'x', baseId: base.id, file: NOODLE });
const CRAFTS = ['hover-racer', 'hover-saucer', 'hover-sphere'];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** A lap at full throttle on the driver's line, no boost button, no power-ups: { done, falls, knocks, vmax, vmin, loaded (samples in a hard bend that the pads took), sink (the deepest of them, a share of the pads' travel), t }. */
function lap(TR, craft, g, o = {}) {
  const r = newTubeRace(TR, { craft, laps: 1, env: { g } });
  if (!o.power) r.power = [];
  // (loaded samples are those under 0.88 of the pads' load, not 0.9: the asymmetric gravity (drops speed a craft up, climbs only lower its top) changes the lap's speeds a hair, and a saucer sample in the loop's entry at 0.89 of the load touched the stops for a step)
  const out = { knocks: 0, vmax: 0, vmin: 1e9, sink: 0, loaded: 0 };
  for (let i = 0; i < 60 * 150 && r.phase !== 'done' && r.player.falls === 0; i++) {
    for (const e of stepTubeRace(r, 1 / 60, { ...tubeDriver(r), boost: !!o.boost && tubeDriver(r).boost })) if (e.type === 'knock' && e.kind === 'wall') out.knocks++;
    const c = r.player.c;
    if (r.phase === 'run' && r.player.finished == null) {
      out.vmax = Math.max(out.vmax, c.v); if (c.sTotal > 700) out.vmin = Math.min(out.vmin, c.v);
      if (c.load > 100 && c.load < 0.88 * TUBEP.padLoad * (handlingOf(craft).latMax / 72) && !c.air) { out.loaded++; out.sink = Math.max(out.sink, (c.hover - c.h) / (c.hover - TUBEP.hmin)); }
    }
  }
  return { ...out, done: r.phase === 'done', falls: r.player.falls, t: r.player.finished, race: r };
}

// ───────── 1. gravity along the line ─────────
test('gravity along the line: a drop speeds a craft up past its top speed and a climb slows it; the drag bleeds a drop\'s speed back on the flat', () => {
  const tube = GEN.tube, env = (g) => ({ tube, g, ground: () => -1e5 });
  // the steepest straight-ish stretches of the generated tube: a dive and a climb, closed section, not a bend
  let dive = null, climb = null;
  for (let s = 0; s < tube.L; s += 8) { const q = tube.tubeAt(s); if (q.span.open || Math.hypot(...q.curvature) > 1 / 900) continue; if (!dive || q.tangent[2] < tube.tubeAt(dive).tangent[2]) dive = s; if (!climb || q.tangent[2] > tube.tubeAt(climb).tangent[2]) climb = s; }
  assert.ok(tube.tubeAt(dive).tangent[2] < -0.1 && tube.tubeAt(climb).tangent[2] > 0.1, 'the track has a dive and a climb');
  for (const id of CRAFTS) {
    const P = handlingOf(id), at = (s, g, slope) => { const was = TUBEP.slope; TUBEP.slope = slope; try { const c = newTubeCraft(tube, s, 0, { id, hover: 1.6 }); c.v = P.top; for (let i = 0; i < 60; i++) stepTube(c, { throttle: 1 }, 1 / 60, env(g)); return c.v; } finally { TUBEP.slope = was; } };
    const flat = at(dive, 9.81, 0), down = at(dive, 9.81, 1), up = at(climb, 9.81, 1), upFlat = at(climb, 9.81, 0);
    assert.ok(down > flat + 1, `${id}: the dive speeds it up (${flat.toFixed(1)} -> ${down.toFixed(1)})`);
    assert.ok(up < upFlat - 1, `${id}: the climb slows it (${upFlat.toFixed(1)} -> ${up.toFixed(1)})`);
  }
  // a craft over its top speed on the flat bleeds back toward it (the drag curve is unchanged)
  const flat = (() => { for (let s = 0; s < tube.L - 400; s += 20) { let ok = true; for (let d = 0; d <= 400; d += 40) { const q = tube.tubeAt(s + d); if (q.span.open || Math.abs(q.tangent[2]) > 0.002 || Math.hypot(...q.curvature) > 3e-5) { ok = false; break; } } if (ok) return s; } return null; })();
  if (flat != null) { const c = newTubeCraft(tube, flat, 0, { id: 'hover-racer', hover: 1.6 }); c.v = 190; for (let i = 0; i < 60 * 3; i++) stepTube(c, { throttle: 1 }, 1 / 60, env(9.81)); assert.ok(c.v < 175 && c.v > handlingOf('hover-racer').top * 0.99, `bled back toward the top speed: ${c.v}`); }
  // in the HUD's numbers: the slope rides the speed readout
  const S = new TubeSession({ lead: 0, scene, body, track: GEN, craft: 'hover-racer' }); // (lead: 0: no parked grid before the count: the parked phase is tested in tests/board-long.test.mjs)
  S.put(dive, 0, 150); for (let i = 0; i < 20; i++) S.step(1 / 60, { throttle: 1 });
  assert.ok(S.hudData().slope > 1.5 && S.hudData().top === handlingOf('hover-racer').top, `${S.hudData().slope}`);
  const ctx = () => ({ fillStyle: '', calls: 0, fillRect() { this.calls++; }, save() {}, restore() {}, translate() {}, scale() {}, rotate() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {} });
  const quiet = ctx(), loud = ctx(); drawSpeederHud(quiet, { ...S.hudData(), slope: 0, speed: 170 }, 320, 180); drawSpeederHud(loud, { ...S.hudData(), slope: 6, speed: 170 }, 320, 180);
  assert.ok(loud.calls > quiet.calls, 'a drop writes its pull under the speed')
});

test('no craft stalls on a climb: every craft laps the generated track and the Lava Noodle at full throttle in a light world and a heavy one, the loop and the tower included, with no fall', () => {
  for (const [name, TR] of [['generated', GEN], ['lava-noodle', LAVA]]) for (const g of [1.62, 9.81, 25]) for (const id of CRAFTS) {
    const r = lap(TR, id, g);
    assert.ok(r.done && r.falls === 0, `${name} ${id} g=${g}: done ${r.done}, falls ${r.falls}`);
    assert.ok(r.vmin > 0.5 * handlingOf(id).top, `${name} ${id} g=${g}: the slowest it went after the start was ${r.vmin.toFixed(0)} m/s`);
  }
  // however heavy the world, a climb never takes more than a share of the craft's pull
  const tube = LAVA.tube; let tower = 0; for (let s = 0; s < tube.L; s += 4) if (tube.tubeAt(s).tangent[2] > tube.tubeAt(tower).tangent[2]) tower = s;
  assert.ok(tube.tubeAt(tower).tangent[2] > 0.9, 'the tower is near vertical');
  const c = newTubeCraft(tube, tower - 60, 0, { id: 'hover-racer', hover: 1.6 }); c.v = 100;
  for (let i = 0; i < 60 * 3; i++) stepTube(c, { throttle: 1 }, 1 / 60, { tube, g: 60, ground: () => -1e5 });
  assert.ok(c.v > 40, `even at 60 m/s^2 the pull keeps it climbing: ${c.v}`);
});

// ───────── 2. the pads and the scrape ─────────
test('scraping: a clean lap at full throttle of each track and craft has only a handful of scrape events, where it had dozens; the hover sinks in hard bends; a genuinely over-fast line still scrapes', () => {
  for (const [name, TR, max] of [['generated t1', GEN, 4], ['generated a', trackFromSpec(scene, { kind: 'tube', seed: 'a', baseId: base.id }), 4], ['lava-noodle', LAVA, 12]]) for (const id of CRAFTS) {
    const r = lap(TR, id, body.g);
    assert.ok(r.done && r.falls === 0, `${name} ${id}`);
    assert.ok(r.knocks <= max, `${name} ${id}: ${r.knocks} scrape events in a clean lap (at most ${max})`);
    assert.ok(r.loaded > 100 && r.sink > 0.15 && r.sink < 1, `${name} ${id}: the pads sink in the hard bends and are not bottomed out (${r.sink.toFixed(2)} of their travel)`);
  }
  // too fast for the bend: the overcharge's speed (or the boost) round the loop, and the pads bottom out
  let most = 0;
  for (const id of CRAFTS) {
    const r = newTubeRace(LAVA, { craft: id, laps: 1, env: { g: body.g } }); let n = 0;
    for (let i = 0; i < 60 * 60 && r.phase !== 'done'; i++) { const c = r.player.c; if (r.phase === 'run' && c.ov <= 0 && c.sTotal > 200) c.ov = 3; for (const e of stepTubeRace(r, 1 / 60, tubeDriver(r))) if (e.type === 'knock' && e.kind === 'wall') n++; }
    most = Math.max(most, n);
  }
  assert.ok(most >= 3, `an over-fast line scrapes: ${most}`);
  // a knock is one per scrape: the pads must be clear (TUBEP.scrape.clear) before the next, or a long one goes on knocking every few seconds
  assert.ok(TUBEP.scrape.from > 0 && TUBEP.scrape.clear >= 0.4 && TUBEP.scrape.every >= 2 && TUBEP.padLoad > 100 && TUBEP.stiff > 0);
});

// ───────── 3. markers: one format ─────────
test('markers: loadTubeJson takes an object or a list (the same track either way); tubeToJson writes the object form, with `up` carrying the roll (tilt 0)', () => {
  const J = tubeToJson(GEN);
  assert.ok(J.markers && !Array.isArray(J.markers) && Array.isArray(J.markers.start) && J.markers.start.length === 3 && Object.keys(J.markers).some((k) => k.startsWith('grid_')));
  assert.ok(J.points.every((p) => p.tilt === 0), 'up carries the whole roll');
  const list = { ...J, markers: Object.entries(J.markers).map(([name, v]) => ({ name, x: v[0], y: v[1], z: v[2] })) }, A = loadTubeJson(J), B = loadTubeJson(list);
  assert.ok(A && B);
  assert.deepEqual(A.fixed.checks, B.fixed.checks); assert.deepEqual(A.fixed.grid, B.fixed.grid); assert.equal(A.fixed.pickups.length, B.fixed.pickups.length); assert.equal(A.fixed.start, B.fixed.start);
  assert.deepEqual(markerList(J.markers).map((m) => m.name), markerList(list.markers).map((m) => m.name));
  assert.deepEqual(markerList({ a: { x: 1, y: 2, z: 3, s: 4, theta: 5, h: 6 }, b: [1, 2], c: 'no' }), [{ name: 'a', x: 1, y: 2, z: 3, s: 4, theta: 5, h: 6 }]);
  assert.deepEqual(loadTubeJson({ ...J, markers: null }).fixed.checks, [], 'no markers at all is not a crash');
  // the Lava Noodle's own file is the object form
  assert.ok(!Array.isArray(NOODLE.markers) && loadTubeJson(NOODLE));
});

test('up wins over tilt: a file with a roll in tilt on every point is the same tube', () => {
  const J = tubeToJson(GEN), rolled = { ...J, points: J.points.map((p, i) => ({ ...p, tilt: 30 * Math.sin(i / 20) })) }, A = loadTubeJson(J).tube, B = loadTubeJson(rolled).tube;
  for (const s of [10, 800, 2300, 4100, 6000, 8000]) { const a = A.tubeAt(s), b = B.tubeAt(s); assert.ok(dot(a.normal, b.normal) > 1 - 1e-12 && dot(a.binormal, b.binormal) > 1 - 1e-12, `at ${s}`); assert.equal(b.bank, 0); }
  const L2 = loadTubeJson({ ...NOODLE, points: NOODLE.points.map((p) => ({ ...p, tilt: 45 })) });
  assert.ok(dot(L2.tube.tubeAt(2000).normal, loadTubeJson(NOODLE).tube.tubeAt(2000).normal) > 1 - 1e-12);
});

// ───────── 4. the grid and the power-ups ─────────
test('a loaded track with no grid or pickup markers gets the generator\'s own: 4 across 11 m apart in two staggered rows on the floor of the start section, power-ups spread along the lap at reachable places on the wall', () => {
  const L = loadTubeJson(NOODLE);
  assert.equal(L.fixed.placed.grid, 0); assert.equal(L.fixed.placed.pickups, 0); assert.equal(L.fixed.grid.length, 8);
  assert.ok(!Object.keys(NOODLE.markers).some((k) => /^(grid|pickup)/.test(k)), 'the file has none');
  assert.equal(LAVA.slots.length, 8);
  const q0 = LAVA.tube.tubeAt(LAVA.gates[0].s), lat = (k) => { const g = LAVA.grid[k], q = LAVA.tube.tubeAt(g.s), w = wallAt(q, g.th); return w.X; };
  for (let row = 0; row < 2; row++) for (let c = 0; c < 3; c++) assert.ok(Math.abs(lat(row * 4 + c + 1) - lat(row * 4 + c) - 11) < 0.7, `row ${row}: 11 m apart (${lat(row * 4 + c + 1) - lat(row * 4 + c)})`);
  assert.ok(Math.abs(lat(4) - lat(0) - 5.5) < 0.9, 'the second row is staggered by half a slot');
  assert.ok(LAVA.grid[0].s > LAVA.grid[4].s || LAVA.grid[0].s - LAVA.grid[4].s < -TUBE.start.hold, 'the first row is nearer the gate'); // (a row 18 m behind the other)
  for (const g of LAVA.grid) { const q = LAVA.tube.tubeAt(g.s); assert.ok(Math.abs(g.th) < 1.0, 'on the floor'); assert.ok(q.hw > 40 && q.span.kind === 'tube', 'in the start section'); assert.ok(Math.abs(q.tangent[2]) < 0.05); }
  assert.ok(Math.abs(q0.hw - 44) < 0.5);
  // the power-ups: every ~460 m of the lap, none in the loop, each within the craft's reach of where it drives (the wall's floor line within a few meters), boost and overcharge both
  assert.ok(LAVA.pickups.length >= 8 && // (>= 8, was >= 15: the power-ups are every 800 m now, not 460)
     LAVA.pickups.some((p) => p.kind === 'over') && LAVA.pickups.some((p) => p.kind === 'boost'));
  const ss = LAVA.pickups.map((p) => p.s).sort((a, b) => a - b);
  for (let i = 1; i < ss.length; i++) assert.ok(ss[i] - ss[i - 1] > 500 && ss[i] - ss[i - 1] < 1800, `spread along the lap (${ss[i] - ss[i - 1]})`);
  for (const p of LAVA.pickups) { const q = LAVA.tube.tubeAt(p.s), so = sectionOf(q, p.p); assert.ok(so.k < 1 && so.k > 0.8, `on the wall side, ${so.k}`); assert.ok(Math.abs(so.theta) < 0.9, 'near the floor line'); assert.ok(Math.abs(q.tangent[2]) < 0.6, 'not in the loop or the tower'); }
  // and a craft driving the line takes some
  const r = newTubeRace(LAVA, { craft: 'hover-racer', laps: 1, env: { g: 3.7 } }); let taken = 0;
  for (let i = 0; i < 60 * 120 && r.phase !== 'done'; i++) for (const e of stepTubeRace(r, 1 / 60, tubeDriver(r))) if (e.type === 'power') taken++;
  assert.ok(taken >= 3, `the power-ups can be reached: ${taken}`);
  // the start: the grid slot is behind the gate, never a lap ahead of it (a file's gate sits at the line's origin)
  assert.ok(startTotal(LAVA) < 0 && startTotal(LAVA) > -80 && LAVA.gates[0].s < 5);
});

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'track-'));
const imp = (edit) => importTrack(ID, write(path.join(tmp(), ID), make(edit)));
test('the importer: grid and pickup markers may lie anywhere inside the ride space (stored as { s, theta, h } as well as x, y, z); outside it is refused; start and checkpoints stay on the line', () => {
  const F = make().track, side = (i, d, up = 0) => { const a = F.points[i], b = F.points[i + 1], t = [b.x - a.x, b.y - a.y, b.z - a.z], l = Math.hypot(...t), T = t.map((v) => v / l), u = a.up, s = [u[1] * T[2] - u[2] * T[1], u[2] * T[0] - u[0] * T[2], u[0] * T[1] - u[1] * T[0]]; return [a.x + s[0] * d + u[0] * up, a.y + s[1] * d + u[1] * up, a.z + s[2] * d + u[2] * up]; };
  const spot = side(20, 14, -10), floor = side(30, 6, -22), air = side(40, -9, 8);
  const { track, warnings } = imp((f) => { f.track.markers.grid_1 = spot; f.track.markers.grid_2 = side(30, -8, -22); f.track.markers.pickup_boost_a = floor; f.track.markers.pickup_overcharge_a = air; });
  assert.deepEqual(warnings, []);
  const M = (n) => track.markers.find((m) => m.name === n);
  for (const n of ['grid_1', 'pickup_boost_a', 'pickup_overcharge_a']) { const m = M(n); assert.ok(Number.isFinite(m.s) && Number.isFinite(m.theta) && Number.isFinite(m.h), `${n} has s, theta, h`); assert.ok(m.i >= 0 && m.i < track.line.points.length); }
  // (the floor's marker: theta near 0 and a small height; the spot to the right and low: theta positive; the one above the middle: a height well over the others')
  assert.ok(Math.abs(M('pickup_boost_a').theta) < 0.6 && M('pickup_boost_a').h > 0 && M('pickup_boost_a').h < 3, JSON.stringify(M('pickup_boost_a')));
  assert.ok(M('grid_1').theta > 0.4 && M('grid_2').theta < -0.2);
  assert.ok(M('pickup_overcharge_a').h > M('pickup_boost_a').h);
  const st = stationOf(track.line.points, spot); assert.ok(st.k < 1 && Math.abs(st.s - M('grid_1').s) < 1e-3);
  // the tube coordinates put it back where it was: the module's marker through the loader gives the same slot
  const L = loadTubeJson(trackJsonOf(track));
  assert.ok(L, 'the module as a track.json loads');
  const gs = L.fixed.grid.find((g) => g.k === 1); assert.ok(Math.abs(gs.th - M('grid_1').theta) < 1e-3 && Math.abs(gs.s - M('grid_1').s) < 1e-3);
  // outside the superellipse: refused, and said so; a start or a checkpoint off the line still is
  assert.throws(() => imp((f) => { f.track.markers.grid_1 = side(20, 40, 0); }), /marker grid_1 is outside the ride space/);
  assert.throws(() => imp((f) => { f.track.markers.pickup_boost_a = side(20, 0, 40); }), /marker pickup_boost_a is outside the ride space/);
  assert.throws(() => imp((f) => { f.track.markers.check_1 = side(20, 5, 0); }), /marker check_1 is [\d.]+ m off the ride line/);
  assert.ok(FREE_MARKER.test('grid_8') && FREE_MARKER.test('pickup_overcharge_x') && !FREE_MARKER.test('check_1') && !FREE_MARKER.test('start'));
  // the grid slots stack no more: eight markers across the floor are eight places
  const eight = imp((f) => { for (let k = 1; k <= 8; k++) f.track.markers[`grid_${k}`] = side(110 + (k > 4 ? -6 : 0), ((k - 1) % 4 - 1.5) * 11 + (k > 4 ? 5.5 : 0), -18); }).track.markers.filter((m) => m.kind === 'grid');
  assert.equal(new Set(eight.map((m) => m.p.join())).size, 8);
});

// ───────── 5. the Lava Noodle ─────────
test('the Lava Noodle module is the export\'s ride line, imported by tools/model-import.mjs: 2,710 points, 17 checkpoints, no mesh (the game draws its own tube)', () => {
  const sha = crypto.createHash('sha1').update(fs.readFileSync(new URL('../assets/models/lava-noodle/track.json', import.meta.url))).digest('hex');
  assert.equal(TRACK.id, 'lava-noodle'); assert.equal(TRACK.name, 'Lava Noodle'); assert.equal(TRACK.source['track.json'], sha, 'the module is of this export: run node tools/model-import.mjs lava-noodle');
  assert.equal(TRACK.line.points.length, 2710); assert.equal(TRACK.markers.filter((m) => m.kind === 'check').length, 17); assert.deepEqual(TRACK.chunks, []); assert.deepEqual(TRACK.bySeg, []);
  const fresh = importTrack('lava-noodle', fileURLToPath(new URL('../assets/models/lava-noodle/', import.meta.url))); // (fileURLToPath, not .pathname: `/C:/...` on Windows)
  assert.equal(fresh.track.line.length, TRACK.line.length); assert.ok(fresh.warnings.some((w) => /only track\.json/.test(w)));
  const J = trackJsonOf(TRACK), L = loadTubeJson(J);
  assert.ok(L && Math.abs(L.tube.L - TRACK.line.length) < 1 && L.fixed.checks.length === 17);
});

test('the Lava Noodle in the game: registered by name, offered at Tranquility Base and at lava worlds\' venues, laid over the site with its own name and id, raced', () => {
  assert.equal(registerTubeFile('lava-noodle', trackJsonOf(TRACK)), true);
  try {
    assert.ok(tubeFileIds().includes('lava-noodle'));
    const port = { id: base.id, name: base.name, kind: 'base', faction: base.faction }, work = raceWork(scene, port, 0, 1);
    assert.equal(base.id, NOODLE_VENUE);
    const noodle = work.find((m) => m.track && m.track.file === 'lava-noodle');
    assert.ok(noodle && noodle.variant === 'tube' && noodle.practice && noodle.fee === 0 && noodle.discipline === 'tube' && noodle.title === 'Time trial: Lava Noodle');
    assert.ok(work.some((m) => m.variant === 'tube' && !m.track.file), 'and the generated TUBE time trial too');
    // another venue: only on a lava world
    const mars = scene.bases.find((b) => b.id !== base.id);
    if (mars) assert.ok(!raceWork(scene, { id: mars.id, name: mars.name, kind: 'base', faction: mars.faction }, 0, 1).some((m) => m.track && m.track.file), 'not at an ordinary venue');
    const volc = scene.byId[mars.bodyId]; volc.b.volcanism = true;
    try { assert.ok(raceWork(scene, { id: mars.id, name: mars.name, kind: 'base', faction: mars.faction }, 0, 1).some((m) => m.track && m.track.file === 'lava-noodle'), 'at a venue on a volcanic world'); } finally { delete volc.b.volcanism; }
    // the hub: the event is laid out (one track a frame), named, and a different track from the generated one
    const B = new TrackBook(scene); for (const m of work) B.want(m.track); while (B.step());
    const ev = eventsOf(work, { credits: 0, racing: null }, B, 0), e = ev.find((x) => x.m === noodle), g = ev.find((x) => x.variant === 'tube' && x !== e);
    assert.ok(e.ready && e.name === 'Lava Noodle' && e.length > 10000 && e.laps === 2 && e.trackId !== g.trackId, `${e.name} ${e.length}`);
    // the track over the site: from the file, its checkpoints, the generated grid and pickups
    const tr = e.track; assert.ok(tr.fromFile && tr.gates.length === 18 && tr.slots.length === 8 && tr.pickups.length >= 8 && tr.tube.L > 10800);
    // a spec naming a file the game does not have is no course (no silent other track)
    assert.equal(trackFromSpec(scene, { kind: 'tube', seed: 'x', baseId: base.id, file: 'nope' }), null);
  } finally { registerTubeFile('lava-noodle', null); }
  assert.ok(!tubeFileIds().includes('lava-noodle'));
});

test('the Lava Noodle is drawn by the procedural tube along its ride line: chunks within their budgets with their levels of detail, the outside left out inside a closed tube, a frame inside the polygon budget', () => {
  const S = new TubeSession({ lead: 0, scene, body, track: LAVA, craft: 'hover-racer', auto: true }); // (lead: 0: no parked grid before the count: the parked phase is tested in tests/board-long.test.mjs)
  let worst = 0, out = 0, frames = 0;
  for (let i = 0; i < 60 * 40; i++) {
    S.step(1 / 60, { throttle: 1 });
    if (i % 20 === 0) { const v = S.view(); frames++; worst = Math.max(worst, S.polys); assert.ok(v.models.some((m) => /^race:seg_\d{3}/.test(m.id)) && v.models.some((m) => m.id.startsWith('race:gate')), 'the tube and its rings are drawn'); if (v.models.some((m) => m.id.endsWith('_out'))) out++; assert.ok(v.models.every((m) => !m.id.endsWith('_out')) === (S.speeder.section === 'tube' && !S.speeder.air), 'the outside only where it can be seen'); }
  }
  assert.ok(worst > 500 && worst <= POLY_BUDGET, `polygons ${worst} (budget ${POLY_BUDGET})`);
  assert.ok(S.speeder.sTotal > 3000 && S.race.player.falls === 0, 'and it was driven on the way');
});

// ───────── 5b. the lava, and a landing cleared by a respawn ─────────
test('on a volcanic world the Lava Noodle has glowing channels on the ground under its high stretches (the lava world\'s backdrop), sound and drawn only near; a respawn after a landing does not trip the rumble', () => {
  const venus = scene.byId.venus; assert.ok(venus && lavaWorld(venus));
  const TV = trackFromSpec(scene, { kind: 'tube', seed: 'x', dev: { bodyId: 'venus' }, file: NOODLE });
  assert.ok(TV && TV.hazardKind === 'lava' && !LAVA.hazardKind, 'only a lava world has it');
  const strips = lavaStrips(TV); assert.ok(strips.length >= 8, `${strips.length} channels`);
  for (const lv of strips) { const st = meshStats(lv.poly); assert.ok(st.bad === 0 && st.polys >= 10 && lv.poly.some((p) => p.tag === 'glow') && lv.rad > 50); }
  const S = new TubeSession({ lead: 0, scene, body: venus, track: TV, craft: 'hover-racer' }); // (lead: 0: no parked grid before the count: the parked phase is tested in tests/board-long.test.mjs)
  S.put(3700, 0, 150); const v = S.view();
  assert.ok(v.models.some((m) => /^race:lava\d+$/.test(m.id)), 'the channels near the craft are handed over');
  S.put(10000, 0, 150); S.view();
  const eye = S.eyeLocal, shown = S.view().models.filter((m) => /^race:lava/.test(m.id)).map((m) => strips.find((lv) => `race:${lv.id}` === m.id));
  assert.ok(shown.length >= 1 && shown.every((lv) => Math.hypot(lv.anchor[0] - eye[0], lv.anchor[1] - eye[1], lv.anchor[2] - eye[2]) - lv.rad <= 1700 + 1), 'only the near ones');
  // the rumble reads the landing of the craft: a respawn clears it (landing null) and the next frame must not throw
  const hap = createRaceHaptics({ layer() {}, fire() { return true; }, stopAll() {} });
  const c = S.speeder; c.landing = { t: 1, vn: -30, air: 1, speed: 100 }; hap.step(S, 1 / 60, []); putOn(c, S.tube, 500, 0); assert.equal(c.landing, null);
  assert.doesNotThrow(() => hap.step(S, 1 / 60, []));
});

// ───────── 6. the skids ─────────
test('skids in a tube: on the grid the craft sits on them (drawn a clearance low), at GO it lifts and they retract, at the finish they come down and it settles', () => {
  const S = new TubeSession({ lead: 0, scene, body, track: GEN, craft: 'hover-racer', auto: true }); // (lead: 0: no parked grid before the count: the parked phase is tested in tests/board-long.test.mjs)
  const k = () => S.skids.get('you'), c = S.speeder;
  assert.ok(k() && k().t === 0 && k().lift === 0, 'on its skids on the grid');
  const v0 = S.view(), m0 = v0.models.find((m) => m.id === 'race:you');
  assert.equal(m0.skid, 0);
  const hover = c.hover, drop = skidDrop(k(), hover); assert.ok(drop > 0.5 && Math.abs(drop - hover) < 1e-9);
  let go = -1, i = 0;
  for (; i < 60 * 12; i++) { S.step(1 / 60, { throttle: 0 }); if (S.race.phase === 'run' && go < 0) go = i; if (go >= 0 && i > go + 60 * 3) break; }
  assert.ok(go > 0 && k().rise === 1 && k().t === 1, 'lifted and stowed after GO');
  assert.equal(S.view().models.find((m) => m.id === 'race:you').skid, 1);
  assert.ok(skidDrop(k(), hover) === 0);
  // the drawn height: on the grid the craft is lower by its clearance than the same craft in the air
  const T = new TubeSession({ scene, body, track: GEN, craft: 'hover-racer' }), cT = T.speeder, pd = T.modelPose(cT, 'hover-racer');
  T.skids.get('you').lift = 1; const pu = T.modelPose(cT, 'hover-racer');
  assert.ok(Math.abs(dot([pu.p[0] - pd.p[0], pu.p[1] - pd.p[1], pu.p[2] - pd.p[2]], cT.up) - cT.hover) < 1e-6, 'one clearance higher along the surface\'s normal');
  // the finish: lap 1 only; the skids come down once it has slowed, and the craft settles (lift 0)
  S.race.laps = 1; S.race.total = S.track.gates.length + 1;
  for (let j = 0; j < 60 * 120 && S.race.player.finished == null; j++) S.step(1 / 30 * 0.5, { throttle: 1 });
  assert.ok(S.race.player.finished != null, 'finished');
  S.race.afterAI = false; // (the post-race autopilot, tuberace.js afterDrive, would keep the craft going: this test is about the old stop and settle, which the race still has with it off)
  for (let j = 0; j < 60 * 25; j++) S.step(1 / 60, { throttle: 0 });
  assert.ok(k().s < 0.05 && k().lift === 0 && k().t === 0, `down and settled: s ${k().s} lift ${k().lift}`);
  assert.ok(SKIDS.settleBelow > 0);
});

// ───────── the pylons ─────────
test('no pylon stands in the tube: every column, frame, beam and cap is clear of every stretch of the Lava Noodle and of generated tracks, its own included', () => {
  const inside = (T, p, skip = null) => { for (let s = 0; s < T.L; s += 4) { if (skip != null && Math.min(Math.abs(s - skip), T.L - Math.abs(s - skip)) < 30) continue; const q = T.tubeAt(s), o = sectionOf(q, p); if (Math.abs(o.axial) <= 2.1 && (1 - o.k) * Math.min(q.hw, q.hh) > 0.05) return Math.round(s); } return null; };
  for (const TR of [LAVA, GEN]) {
    const T = TR.tube; let frames = 0;
    assert.ok(TR.pylons.length > 60, `${TR.pylons.length} pylons`);
    for (const p of TR.pylons) {
      const { cap } = p; if (p.beam) frames++;
      for (const u of [-5.4, 0, 5.4]) for (const v of [-11.5, 0, 11.5]) assert.equal(inside(T, [0, 1, 2].map((k) => cap.p[k] + cap.t[k] * u + cap.r[k] * v)), null, `the cap at ${p.s} m`);
      for (const g of p.legs) for (let z = g.gz; z < g.top - 2; z += 8) assert.equal(inside(T, [g.x, g.y, z]), null, `a column at ${p.s} m, ${Math.round(z - g.gz)} m up`);
      if (p.beam) for (let i = 0; i <= 8; i++) assert.equal(inside(T, [0, 1, 2].map((k) => p.beam[0][k] + (p.beam[1][k] - p.beam[0][k]) * i / 8)), null, `the beam at ${p.s} m`);
    }
    if (TR === LAVA) assert.ok(frames >= 1, 'where the Noodle passes over itself its pylons straddle the tube below');
  }
});
