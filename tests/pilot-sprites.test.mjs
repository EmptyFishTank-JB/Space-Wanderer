// The racing pilots on foot (assets/sprites/pilot-m/ and pilot-f/, space-wanderer-sprite-char v1; src/render/spritechar.js; src/walk/pilots.js): the sets load (manifest, four sheets each) with idle, walk, run and talk,
// the frames animate at their fps and differ by action, the figure is drawn through the walk's raster; and the racing venues' people use them: racers and pit crew standing and walking at the concourse and the moon pool,
// some of the crew hurrying (the run), the talk sheet when somebody speaks to them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { data, fresh } from './helpers.mjs';
import { decodePng } from '../tools/png.mjs';
import { Raster } from '../src/walk/raster.js';
import { parseManifest, SpriteSet, frameAt, pickFrame, drawSpriteChar, registerSpriteSet, spriteSetOf } from '../src/render/spritechar.js';
import { setFor, pilotPerson, pilotWalkers, PILOT_SETS } from '../src/walk/pilots.js';
import { concourseLayout } from '../src/walk/concourse.js';
import { moonpoolLayout } from '../src/walk/moonpool.js';
import { buildWorld, walkable, roomAt } from '../src/walk/world.js';
import { walkerAt } from '../src/walk/crowd.js';
import { neighbors } from '../src/space/galaxy.js';
import { basesIn } from '../src/space/ports.js';
import { systemScene } from '../src/flight/world3d.js';

const DIR = (id) => new URL(`../assets/sprites/${id}/`, import.meta.url);
const load = (id) => {
  const manifest = parseManifest(fs.readFileSync(new URL('manifest.json', DIR(id)), 'utf8'));
  const sheets = manifest.sheets.map((s) => { const p = decodePng(fs.readFileSync(new URL(s.color, DIR(id)))); assert.equal(p.w, s.w); assert.equal(p.h, s.h); return { w: p.w, h: p.h, data: new Uint32Array(p.data.buffer.slice(p.data.byteOffset, p.data.byteOffset + p.data.byteLength)) }; });
  return new SpriteSet(manifest, sheets);
};
const SETS = Object.fromEntries(PILOT_SETS.map((id) => [id, load(id)]));
const opaque = (tex) => { let n = 0; for (const p of tex.data) if (p >>> 24) n++; return n; };

test('both pilot sets load: the manifest, four sheets, eight yaws at five heights, and idle, walk, run and talk', () => {
  assert.deepEqual(PILOT_SETS, ['pilot-m', 'pilot-f']);
  for (const [id, set] of Object.entries(SETS)) {
    const m = set.m;
    assert.equal(m.id, id); assert.equal(m.yaws, 8); assert.equal(m.yawsRendered, 8); assert.equal(m.symmetric, false); assert.deepEqual(m.elevations, [-25, 0, 30, 60, 85]);
    assert.equal(m.ppm, 48); assert.ok(m.height > 1.6 && m.height < 2.0); assert.equal(m.sheets.length, 4);
    for (const a of ['idle', 'walk', 'run', 'talk']) { assert.ok(set.has(a), `${id} ${a}`); assert.ok(m.actions[a].loop && m.actions[a].frames >= 8 && m.actions[a].fps > 0); }
    assert.equal(set.resolve('shoot'), 'idle', 'an action it lacks falls back to idle');
  }
  assert.ok(SETS['pilot-m'].m.height !== SETS['pilot-f'].m.height, 'two different figures');
});

test('every frame of every action is a figure: pixels in it, the feet on the anchor, the top a height above it', () => {
  for (const [id, set] of Object.entries(SETS)) {
    const m = set.m;
    for (const [name, a] of Object.entries(m.actions)) for (let f = 0; f < a.frames; f++) for (const yaw of [0, 3, 6]) {
      const { tex } = set.frame(name, 1, yaw, f), n = opaque(tex);
      assert.ok(n > 600, `${id} ${name} frame ${f} yaw ${yaw}: ${n} pixels`);
    }
    const { tex } = set.frame('idle', 1, 0, 0);
    let low = -1, top = tex.h;
    for (let y = 0; y < tex.h; y++) for (let x = 0; x < tex.w; x++) if (tex.data[y * tex.w + x] >>> 24) { low = Math.max(low, y); top = Math.min(top, y); }
    assert.ok(Math.abs(low + 1 - m.anchor.y) <= 2, `${id}: feet at row ${low + 1}, anchor ${m.anchor.y}`);
    assert.ok(Math.abs((m.anchor.y - top) / m.ppm - m.height) < 0.12, `${id}: head ${(m.anchor.y - top) / m.ppm} m up`);
  }
});

test('the sets animate: the frame follows the time at the action\'s fps and wraps, and idle, walk, run and talk are pictures of their own', () => {
  for (const [id, set] of Object.entries(SETS)) {
    const at = [0, 0, 0], eye = [4, 0, 0.9];
    const f = (action, t) => pickFrame(set, { action, t, facing: Math.PI, at, eye });
    for (const a of ['idle', 'walk', 'run', 'talk']) {
      const A = set.m.actions[a], seen = new Set();
      for (let k = 0; k < A.frames * 2; k++) seen.add(f(a, (k + 0.5) / A.fps).frame);
      assert.equal(seen.size, A.frames, `${id} ${a}: every frame is shown`);
      assert.equal(f(a, 0).frame, 0); assert.equal(f(a, A.frames / A.fps + 0.001).frame, 0, 'and it wraps');
      assert.equal(f(a, 1.5 / A.fps).frame, 1);
      // (consecutive frames are different pictures)
      assert.notDeepEqual(f(a, 0.5 / A.fps).tex.data, f(a, 1.5 / A.fps).tex.data, `${id} ${a} moves`);
    }
    // each action is its own: the same frame number of two actions is not the same picture, and the run's stride is quicker than the walk's
    const pics = ['idle', 'walk', 'run', 'talk'].map((a) => f(a, 0.5 / set.m.actions[a].fps).tex.data);
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) assert.notDeepEqual(pics[i], pics[j]);
    assert.ok(set.m.actions.run.fps > set.m.actions.walk.fps && set.m.actions.walk.fps > set.m.actions.idle.fps);
    assert.equal(frameAt(set.m.actions.talk, 100), frameAt(set.m.actions.talk, 100 + set.m.actions.talk.frames / set.m.actions.talk.fps));
  }
});

test('a pilot is drawn through the walk raster, turned to the eye, and a registered set is what the walk finds by id', () => {
  for (const [id, set] of Object.entries(SETS)) {
    const R = new Raster(), eye = [-4, 0, 1.2], at = [0, 0, 0], camR = [0, 1];
    R.begin({ at: eye, yaw: 0, pitch: -0.05 });
    const pick = drawSpriteChar(R, set, { action: 'run', t: 0.2, facing: Math.PI, at, eye, camR, tag: 3 });
    assert.ok(pick && pick.yaw === 0 && pick.action === 'run', `${id}: the front, at a run`);
    let n = 0; for (const c of R.color) if (c) n++;
    assert.ok(n > 600, `${id}: ${n} pixels on the screen`);
    registerSpriteSet(set); assert.equal(spriteSetOf(id), set);
  }
  // (the walk draws them from the registry, by the id an NPC carries: render.js alienCard picks 'talk' when they are spoken to, 'run' for a hurrying crew, 'walk' on the move, else 'idle')
  const src = fs.readFileSync(new URL('../src/walk/render.js', import.meta.url), 'utf8');
  assert.match(src, /q\.talk \? 'talk' : stride == null \? 'idle' : q\.runs && set\.has\('run'\) \? 'run' : 'walk'/);
});

test('the racing venue\'s people on foot: racers and pit crew with a set each, both pilots seen, standing where they can stand, with a line to say', () => {
  const sets = new Set(), kinds = new Set();
  for (const [name, seed] of [['Ibarra Station', 7], ['Corvo Port', 3], ['Dunmore Yard', 11], ['Halloran Dock', 5]]) {
    const st = { id: `stn-${name}`, name, faction: 'meridian' }, L = concourseLayout(st, seed), w = buildWorld(L, data);
    assert.deepEqual(w.problems, []);
    const pilots = L.npcs.filter((q) => q.sprites);
    assert.ok(pilots.length >= 6, `${name}: ${pilots.length} pilots`);
    for (const q of pilots) {
      assert.ok(PILOT_SETS.includes(q.sprites), q.name); sets.add(q.sprites); kinds.add(q.role);
      assert.ok(q.lines.length > 0 && q.name.includes(' ') && q.person && q.look && q.look.skin, `${q.name}: a name, lines, and the old way's look until the sheets have loaded`);
      if (!q.route) { assert.ok(walkable(w, 'concourse', q.at[0], q.at[1]), `${q.name} stands in a wall`); assert.equal(roomAt(w, 'concourse', q.at[0], q.at[1]).id, q.room, q.name); }
    }
    // (the people walking are as many as ever, two of them the crew on their rounds, one at a run)
    assert.equal(L.npcs.filter((q) => q.route).length, 8);
    const crew = L.npcs.filter((q) => q.route && q.sprites);
    assert.equal(crew.length, 2); assert.equal(crew.filter((q) => q.runs).length, 1);
    for (const q of crew) {
      const a = walkerAt(q, 20), b = walkerAt(q, 21);
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 0 || !a.moving, `${q.name} walks its loop`);
      let mv = 0, st2 = 0; for (let t = 0; t < q.cycle; t += 0.5) (walkerAt(q, t).moving ? mv++ : st2++); assert.ok(mv > 0 && st2 > 0);
    }
    const runner = crew.find((q) => q.runs), walker = crew.find((q) => !q.runs);
    assert.ok(runner.speed > 2 * walker.speed * 0.9 && runner.speed > 2.4, `a run: ${runner.speed} m/s against ${walker.speed.toFixed(2)}`);
    // the same venue, the same people
    assert.deepEqual(concourseLayout(st, seed).npcs.filter((q) => q.sprites).map((q) => [q.name, q.sprites]), pilots.map((q) => [q.name, q.sprites]));
  }
  assert.deepEqual([...sets].sort(), ['pilot-f', 'pilot-m'], 'both pilots turn up');
  assert.ok(kinds.has('racer') && kinds.has('pit crew') && kinds.has('walker'));
  // the sheets match the name: a pilot-f has a woman's name
  const f = pilotPerson('x', 'racer', 0, 'V', { room: 'cc_bar', at: [1, 1] });
  assert.ok(['pilot-m', 'pilot-f'].includes(f.sprites) && f.role === 'racer' && f.sub === 'Racer · V');
  assert.equal(setFor('a', 1), setFor('a', 1));
  const walkers = pilotWalkers({ id: 's', name: 'S' }, 9, 2); assert.equal(walkers.length, 2); assert.ok(walkers.every((q) => q.route && q.legs.length && q.sprites));
});

test('the moon pool: racers by the race terminal and the bar, a crew in the pad lobby', () => {
  const s = fresh('pilot-sprites-moonpool');
  let found = null;
  for (const c of neighbors(s.space.galaxySeed, s.space.pos, 400, data.space)) if (basesIn(s.space.galaxySeed, c.id, data.space).some((x) => x.ocean)) { found = { id: c.id, seed: s.space.galaxySeed }; break; }
  const scene = systemScene(found.seed, found.id, data.space, 3e6), base = scene.bases.find((b) => b.ocean);
  const L = moonpoolLayout(base, 7), w = buildWorld(L, data);
  assert.deepEqual(w.problems, []);
  const pilots = L.npcs.filter((q) => q.sprites);
  assert.equal(pilots.length, 6); assert.deepEqual(pilots.map((q) => q.role), ['walker', 'walker', 'racer', 'racer', 'pit crew', 'pit crew']);
  for (const q of pilots) {
    assert.ok(q.lines.length && PILOT_SETS.includes(q.sprites));
    if (q.route) continue; // (the crew on their rounds of the quay: the walk's own walkers, 4 of the 6 are people as before)
    assert.ok(walkable(w, 'deck', q.at[0], q.at[1]), `${q.name} stands in a wall`); assert.equal(roomAt(w, 'deck', q.at[0], q.at[1]).id, q.room, q.name);
  }
  const crew = pilots.filter((q) => q.route);
  assert.equal(L.npcs.filter((q) => q.route).length, 6, 'as many walkers as ever');
  assert.deepEqual(crew.map((q) => !!q.runs), [false, true]); assert.ok(crew[1].speed > 2.4 && crew[0].speed < 1.5);
  for (const q of crew) { let mv = 0; for (let t = 0; t < q.cycle; t += 0.5) if (walkerAt(q, t).moving) mv++; assert.ok(mv > 0, `${q.name} walks`); }
  assert.deepEqual(moonpoolLayout(base, 7).npcs.filter((q) => q.sprites).map((q) => q.name), pilots.map((q) => q.name));
});

test('somebody who speaks sets the talk sheet: the pilot\'s TALK action puts a talk on the person, and the walk draws a talking pilot from the talk action', () => {
  const src = ['pilot.js', 'pilot/onfoot.js'].map((f) => fs.readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8')).join('\n'); // (the pilot.js split: the code this reads is in src/ui/pilot/onfoot.js too)
  assert.match(src, /q\.talk = q\.talk && q\.talk\.until > t \? \{ \.\.\.q\.talk, until: t \+ 6 \} : \{ start: t, until: t \+ 6 \}/);
  const set = SETS['pilot-m'], at = [0, 0, 0], eye = [4, 0, 0.9];
  const talking = pickFrame(set, { action: 'talk', t: 0.7, facing: Math.PI, at, eye }), standing = pickFrame(set, { action: 'idle', t: 0.7, facing: Math.PI, at, eye });
  assert.equal(talking.action, 'talk'); assert.equal(standing.action, 'idle'); assert.notDeepEqual(talking.tex.data, standing.tex.data);
});
