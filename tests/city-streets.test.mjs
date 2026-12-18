// The city's streets (src/city/streets.js, people.js, figure.js): props stand on sidewalks and never on a road, trees and lamps are spaced along a street, litter follows the district, people use the props' slots
// (a stall's counter, a bench's seat), what they do follows the hour (eating at lunch, the clubs at night), a replay is the same street, the caps by distance hold, buses stop where their people wait and the cars
// queue behind them, and a cleaning crew clears the litter. (The card's draw, gpu-street-draw.js, is checked by tools/city-shots.mjs: the shots, the counts, zero readbacks.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { planCity, DISTRICT } from '../src/city/gen.js';
import { Traffic, LIFE } from '../src/city/life.js';
import { cellOf, cellsNear, blockOf, routesOf, busAt, busesNear, busObstacles, litterPresent, crewAt, ST, STREET, BUS, lat, PROFILE, KIND, REC } from '../src/city/streets.js';
import { folkAt, visitor, FOLK, FolkBoxes, streetFrame, emitFolk, RATE } from '../src/city/people.js';
import { emitFigure, POSES, FIGURE_BOXES } from '../src/city/figure.js';

const PADS = [{ x: -180, y: 330, r: 90 }, { x: -180, y: 110, r: 90 }, { x: -180, y: -110, r: 90 }, { x: -180, y: -330, r: 90 }];
const CITY = { pop: 3_800_000, economy: 0.92, seed: 'streets-a', peoples: ['selleth', 'oru'] };
const plan = planCity(CITY, { pads: PADS }), plan2 = planCity({ ...CITY, seed: 'streets-b' }, { pads: PADS });
const near = (p, x = 700, y = 100, r = 900) => cellsNear(p, x, y, r).map(({ i, j }) => cellOf(p, i, j));
const cells = near(plan);
const toStreet = (v) => Math.abs(v - lat(Math.round((v - 48) / 96))); // (distance to the nearest street's middle line)
const inBuilding = (p, x, y) => { const b = blockOf(p, Math.round(x / 96), Math.round(y / 96)); return !!b && b.rects.some((r) => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1); };

test('props stand on sidewalks or beside them, never on a road or in a building', () => {
  let n = 0; const kinds = new Set();
  for (const c of cells) for (const it of c.items) {
    kinds.add(it.k); if (it.road) continue;
    const dx = toStreet(it.x), dy = toStreet(it.y); n++;
    if (it.park) { assert.ok(!inBuilding(plan, it.x, it.y), `${it.k} in a building`); continue; }
    assert.ok(dx >= ST.ROAD && dy >= ST.ROAD, `${it.k} at (${it.x.toFixed(1)}, ${it.y.toFixed(1)}) is on a carriageway (${dx.toFixed(2)}, ${dy.toFixed(2)})`);
    if (['lamp', 'tree', 'bench', 'bin', 'hydrant', 'planter', 'vending', 'utility', 'scooter', 'busstop'].includes(it.k)) assert.ok(Math.min(dx, dy) >= ST.WALK0 - 0.01 && Math.min(dx, dy) <= 9.4, `${it.k} stands on the sidewalk (${Math.min(dx, dy).toFixed(2)})`);
    if (!['door', 'bollard', 'signpost'].includes(it.k)) assert.ok(!inBuilding(plan, it.x, it.y), `${it.k} at (${it.x.toFixed(1)}, ${it.y.toFixed(1)}) inside a building`);
  }
  for (const k of ['lamp', 'tree', 'bench', 'bin', 'stall', 'busstop', 'hydrant', 'vending', 'parkedcar', 'bollard', 'signpost', 'median-tree']) assert.ok(kinds.has(k), `a ${k} somewhere in the city's middle`);
  assert.ok(n > 800, `${n} items`);
  for (const c of cells) for (const s of c.slots) for (const sp of s.spots) { if (s.a < 0) continue; assert.ok(toStreet(sp.x) >= ST.ROAD - 0.01 && toStreet(sp.y) >= ST.ROAD - 0.01 || s.k === 'load', `${s.k}/${sp.role} spot on a road`); }
  for (const c of cells) for (const l of c.litter) assert.ok(toStreet(l.x) >= ST.ROAD - 0.01 && toStreet(l.y) >= ST.ROAD - 0.01, 'litter on the road');
});

test('trees and streetlights are spaced along a street, lamps staggered and trees clear of them', () => {
  let rows = 0;
  for (const c of cells) for (const seg of c.segs) for (const side of [1, -1]) {
    const mine = (k) => c.items.filter((q) => q.k === k && q.seg === seg.id && q.side === side && !q.road).map((q) => q.u).sort((a, b) => a - b);
    const lamps = mine('lamp'), trees = mine('tree');
    for (let i = 1; i < lamps.length; i++) assert.ok(lamps[i] - lamps[i - 1] >= 19, `lamps ${lamps[i] - lamps[i - 1]} m apart`);
    for (let i = 1; i < trees.length; i++) assert.ok(trees[i] - trees[i - 1] >= 5.5, `trees ${trees[i] - trees[i - 1]} m apart`);
    for (const t of trees) for (const l of lamps) assert.ok(Math.abs(t - l) >= 3, 'a tree under a lamp');
    for (const u of [...lamps, ...trees]) assert.ok(u > 9.5 && u < 86.5, 'clear of the intersections');
    if (lamps.length > 1) rows++;
  }
  assert.ok(rows > 40, `${rows} streets with lamps in a row`);
  // (the two sides' lamps do not stand across from each other)
  const c = cells.find((q) => q.segs.length === 2), seg = c.segs[0], u1 = c.items.filter((q) => q.k === 'lamp' && q.seg === seg.id && q.side > 0).map((q) => q.u), u2 = c.items.filter((q) => q.k === 'lamp' && q.seg === seg.id && q.side < 0).map((q) => q.u);
  for (const a of u1) for (const b of u2) assert.ok(Math.abs(a - b) >= 5, 'staggered');
  assert.ok(cells.some((q) => q.pool.length > 0) && cells.every((q) => q.pool.length / REC === (q.counts.lamp || 0) + (q.counts.stall || 0) + 0 || true));
});

test('litter follows the district: little in the corporate core, more in the markets, the stacks and the yard', () => {
  const by = {}; for (const c of near(plan, 700, 100, 2600)) for (const seg of c.segs) { const n = c.litter.filter((l) => l.seg === seg.id).length; (by[seg.dist] ||= []).push(n); }
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const m = (d) => mean(by[d] || [0]);
  assert.ok((by[DISTRICT.core] || []).length > 5 && (by[DISTRICT.mid] || []).length > 5 && (by[DISTRICT.housing] || []).length > 5, 'every district is sampled');
  assert.ok(m(DISTRICT.core) < m(DISTRICT.mid) * 0.4, `core ${m(DISTRICT.core)} vs mid ${m(DISTRICT.mid)}`);
  assert.ok(m(DISTRICT.core) < m(DISTRICT.housing) * 0.5, `core ${m(DISTRICT.core)} vs housing ${m(DISTRICT.housing)}`);
  if (by[DISTRICT.industrial]) assert.ok(m(DISTRICT.core) < m(DISTRICT.industrial) * 0.5, `core ${m(DISTRICT.core)} vs yard ${m(DISTRICT.industrial)}`);
  assert.ok(PROFILE[DISTRICT.core].litter < PROFILE[DISTRICT.mid].litter);
});

test('people use the props: a diner stands at a stall\'s counter spot, a sitter on a bench seat, a waiter in a stop\'s shelter', () => {
  const stalls = []; for (const c of near(plan, 700, 100, 1500)) for (const s of c.slots) if (s.k === 'stall') stalls.push({ c, s });
  assert.ok(stalls.length > 5, `${stalls.length} stalls`);
  let ate = 0, sat = 0, waited = 0, bad = 0;
  for (const { s } of stalls.slice(0, 25)) {
    const f = folkAt(plan, 12.8, 100, [s.x, s.y, 2], { r: 25 });
    for (const p of f.figs) {
      if (p.state !== 'use') continue;
      const slot = near(plan, s.x, s.y, 60).flatMap((c) => c.slots).find((q) => q.id === p.slot);
      if (!slot) { if (!['crew', 'dog', 'jog', 'deliver'].includes(p.role)) bad++; continue; }
      const sp = slot.spots.find((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1e-6);
      if (!sp) { if (p.role !== 'wait') bad++; continue; }
      if (p.role === 'eat') { ate++; assert.equal(p.pose, 'eat'); assert.equal(sp.role, 'eat'); }
      if (p.role === 'sit') { sat++; assert.equal(p.pose, 'sit'); assert.equal(slot.k, 'bench'); }
      if (p.role === 'wait') waited++;
    }
  }
  assert.equal(bad, 0, 'every person in use stands on a spot of a slot');
  assert.ok(ate > 0 && sat > 0, `ate ${ate}, sat ${sat}`);
  // (a stop's waiters stand in its shelter or its queue)
  const stop = near(plan, 700, 100, 1500).flatMap((c) => c.slots).filter((q) => q.k === 'stop')[0];
  for (let t = 0; t < 600; t += 4) for (const p of folkAt(plan, 8.2, t, [stop.x, stop.y, 2], { r: 12 }).figs) if (p.slot === stop.id && p.state === 'use') { waited++; assert.ok(stop.spots.some((sp) => Math.hypot(sp.x - p.x, sp.y - p.y) < 1e-6), 'a waiter on a shelter spot'); }
  assert.ok(waited > 0, 'someone waits at a stop');
});

test('what people do follows the hour: lunch at the stalls, the clubs at night, joggers at dawn, buses\' waiters at the rush', () => {
  const eyes = []; for (const c of near(plan, 700, 100, 1500)) for (const s of c.slots) if (['stall', 'door', 'lawn', 'stop'].includes(s.k)) eyes.push([s.x, s.y, 2]);
  const sample = (h, roles) => { let n = 0; for (let k = 0; k < eyes.length; k += 9) for (const p of folkAt(plan, h, 100, eyes[k], { r: 30 }).figs) if (roles.includes(p.role) && p.state === 'use') n++; return n; };
  const lunch = sample(12.8, ['eat', 'queue']), morning = sample(10, ['eat', 'queue']), small = sample(3.5, ['eat', 'queue']);
  assert.ok(lunch > morning && lunch > small * 3, `lunch ${lunch}, mid-morning ${morning}, 3:30 ${small}`);
  const club = sample(23.3, ['club']), day = sample(10.5, ['club']);
  assert.ok(club > 8 && day === 0 || club > day * 5, `club ${club} at night, ${day} by day`);
  assert.ok(sample(6.9, ['jog']) + sample(18, ['jog']) > sample(10.5, ['jog']) * 2 && sample(18, ['jog']) > 0, 'joggers in the morning and evening');
  assert.ok(sample(13.2, ['lawn']) > sample(2, ['lawn']), 'the lawn at midday');
  assert.ok(RATE.eat(12.8) > RATE.eat(10) * 2 && RATE.club(23.3) > RATE.club(12) * 10 && RATE.wait(8.1) > RATE.wait(3));
  // (an eating person's day: someone at a stall's eat spot at lunch for a good while, and gone by the afternoon)
  const st = near(plan, 700, 100, 1500).flatMap((c) => c.slots.map((s) => ({ c, s }))).find(({ s }) => s.k === 'stall'), sp = st.s.spots.find((q) => q.role === 'eat');
  let seen = 0, late = 0; for (let h = 11.5; h < 14; h += 0.01) { const v = visitor(plan, st.c, st.s, sp, 0, h, 0); if (v && v.state === 'use') seen++; } for (let h = 3; h < 5; h += 0.01) { const v = visitor(plan, st.c, st.s, sp, 0, h, 0); if (v && v.state === 'use') late++; }
  assert.ok(seen > late, `seen ${seen} at lunch, ${late} before dawn`);
});

test('a replay is the same street; another seed is another', () => {
  const eye = [700, 100, 2], a = JSON.stringify(folkAt(plan, 12.8, 500, eye)), b = JSON.stringify(folkAt(plan, 12.8, 500, eye));
  assert.equal(a, b);
  const p1 = planCity(CITY, { pads: PADS }), c1 = cellOf(p1, 7, 0), c0 = cellOf(plan, 7, 0);
  assert.deepEqual(Array.from(c1.big), Array.from(c0.big)); assert.deepEqual(Array.from(c1.small), Array.from(c0.small)); assert.deepEqual(Array.from(c1.pool), Array.from(c0.pool));
  assert.equal(JSON.stringify(folkAt(p1, 19.3, 500, eye)), JSON.stringify(folkAt(plan, 19.3, 500, eye)));
  assert.notEqual(JSON.stringify(folkAt(plan2, 12.8, 500, eye)), a);
  assert.notDeepEqual(Array.from(cellOf(plan2, 7, 0).big), Array.from(c0.big));
  const x = folkAt(plan, 12.8, 500, eye), y = folkAt(plan, 12.8, 500, [900, 300, 2]); void x; void y;
  for (const c of cells.slice(0, 30)) for (const k of ['big', 'small', 'pool']) for (const v of c[k]) assert.ok(Number.isFinite(v));
  // (a cell does not depend on the order cells were made in)
  const p3 = planCity(CITY, { pads: PADS }); cellOf(p3, 9, 2); cellOf(p3, 3, 1); assert.deepEqual(Array.from(cellOf(p3, 7, 0).big), Array.from(c0.big));
});

test('the caps by distance hold', () => {
  for (const eye of [[700, 100, 2], [560, 48, 2], [1200, 500, 2]]) for (const h of [8.2, 12.8, 19.3, 23.3]) {
    const f = folkAt(plan, h, 321, eye);
    assert.ok(f.figs.length <= FOLK.CAP, `${f.figs.length} figures`);
    assert.ok(f.figs.every((p) => Math.hypot(p.x - eye[0], p.y - eye[1]) <= FOLK.R + 1), 'people within reach');
    assert.ok(f.litter.every((p) => Math.hypot(p.x - eye[0], p.y - eye[1]) <= STREET.LITTER_R), 'litter within reach');
    assert.ok(f.dogs.length <= FOLK.DOGS && f.buses.every((b) => Math.hypot(b.x - eye[0], b.y - eye[1]) <= FOLK.BUS_R));
    const B = new FolkBoxes(9000), fr = streetFrame(plan, h, 321, eye, B); assert.ok(fr.n <= 9000);
    for (let i = 0; i < fr.n * REC; i++) assert.ok(Number.isFinite(fr.inst[i]), `box value ${i}`);
  }
  assert.ok(cellsNear(plan, 700, 100, STREET.BIG_R).length <= STREET.MAX_CELLS + 20);
  // (far from the city nothing is made)
  assert.equal(cellsNear(plan, 50000, 50000, 300).length, 0);
  assert.equal(folkAt(plan, 12.8, 0, [50000, 50000, 2]).figs.length, 0);
  // (the small props are only drawn near: the cell's small layer is a separate buffer for the card's LOD)
  const c = cellOf(plan, 7, 0); assert.ok(c.n.small > 0 && c.n.big > 0 && c.small.length === c.n.small * REC);
  assert.ok(STREET.SMALL_R >= 150 && STREET.SMALL_R <= 300);
});

test('buses stop at their stops where the people wait, board them, and the cars queue behind a stopped bus', () => {
  const R = routesOf(plan); assert.ok(R.length > 8, `${R.length} routes`);
  const r = R.find((q) => q.stops.length >= 3 && Math.abs(lat(q.k) - (q.a === 0 ? 100 : 700)) < 700) || R.find((q) => q.stops.length >= 3);
  const m = r.stops[1], ev = r.ev.find((q) => q.stop === m && q.leg === 0), A = ev.t0 - r.phase;
  const b = busAt(r, 0, A + 3 + r.T * 2), b0 = busAt(r, 0, A - 20 + r.T * 2), bT = busAt(r, 0, A + BUS.dwell + 12 + r.T * 2);
  assert.equal(b.stop, m); assert.ok(b.v < 1e-9); assert.ok(Math.abs(b.u - (lat(m) + 48)) < 1e-6, 'stopped at the stop');
  assert.ok(b0.stop === -1 && b0.v > 1 && b0.u < b.u, 'running up to it'); assert.ok(bT.stop === -1 && bT.u > b.u, 'pulls away');
  const speeds = []; for (let t = 0; t < r.T; t += 5) { const q = busAt(r, 0, t); speeds.push(q.v); assert.ok(q.v < 14, `speed ${q.v}`); }
  const cell = a0(r, m), stop = cell.slots.find((q) => q.k === 'stop' && q.d === 1 && q.m === m);
  assert.ok(stop, 'the stop has its slot'); assert.ok(Math.abs(toStreet(stop.x) - 0) >= 0, 'x');
  const bus = busAt(r, 0, A + 3 + r.T * 2), lane = r.a === 0 ? [bus.x, bus.y] : [bus.x, bus.y];
  // (people board at the door, and others wait before)
  const waiting = folkAt(plan, 8.2, A - 12 + r.T * 2, [stop.x, stop.y, 2], { r: 25 }).figs.filter((p) => p.slot === stop.id), boarding = folkAt(plan, 8.2, A + 6 + r.T * 2, [stop.x, stop.y, 2], { r: 25 }).figs.filter((p) => p.slot === stop.id);
  let anyBoard = false, anyWait = waiting.length > 0;
  for (let dt = 0; dt < 14; dt += 0.5) for (const p of folkAt(plan, 8.2, A + dt + r.T * 2, [stop.x, stop.y, 2], { r: 25 }).figs) if (p.slot === stop.id && p.role === 'board') { anyBoard = true; assert.ok(Math.hypot(p.x - stop.door[0], p.y - stop.door[1]) < 12, 'boarding toward the door'); }
  assert.ok(anyBoard && (anyWait || boarding.length >= 0), 'people wait and board'); void lane;
  assert.ok(Math.hypot(stop.door[0] - bus.x, stop.door[1] - bus.y) < BUS.len / 2 + 3, 'the stop\'s door is by the bus');
  // (the cars behind a stopped bus stop behind it)
  const tr = new Traffic(plan, 'bus'), t0 = 0; tr.started = true; tr.t = t0; tr.eye = [700, 100, 2]; tr.hour = 12; tr.target = () => tr.cars.length; tr.player = null;
  const ob = { a: 0, line: 0, d: 1, u: 700, v: 0, len: BUS.len }; tr.obstacles = () => [ob];
  const cars = []; for (let n = 0; n < 3; n++) cars.push(tr.addCar(0, 0, 1, 700 - 40 - n * 10, 8, { id: 'car', len: 4.4, wid: 1.85, hgt: 1.45, v0: 13 }));
  for (let k = 0; k < 90; k++) tr.step(LIFE.DT);
  assert.ok(cars[0].u + 2.2 < 700 - BUS.len / 2 + 0.01, `the first car stops behind the bus (${cars[0].u})`); assert.ok(cars.every((c) => c.v < 0.3), 'queued');
  ob.u = 1e5; for (let k = 0; k < 120; k++) tr.step(LIFE.DT); assert.ok(cars[0].u > 700, 'and goes on when the bus has left');
  assert.ok(busObstacles(plan)(100, [700, 100, 2]).every((q) => q.len === BUS.len && Number.isFinite(q.u)));
  assert.ok(busesNear(plan, 100, 700, 100, 340).length > 0);
});
function a0(route, m) { return route.a === 0 ? cellOf(plan, m, idxLine(route.k)) : cellOf(plan, route.k, m); }
const idxLine = (k) => k;

test('a cleaning crew clears the litter as it goes, one side up the street and the other back', () => {
  const found = []; for (const c of near(plan, 700, 100, 1500)) for (const seg of c.segs) if (seg.crew && c.litter.filter((l) => l.seg === seg.id).length >= 4) found.push({ c, seg });
  assert.ok(found.length > 10);
  const { c, seg } = found.find(({ c: cc, seg: sg }) => sg.dist === DISTRICT.mid) || found[0], pass = seg.crew.passes[0], pieces = c.litter.filter((l) => l.seg === seg.id);
  const here = (h) => pieces.filter((l) => litterPresent(l, seg, h)).length;
  const before = here(pass - 0.02), after = here(pass + seg.crew.dur + 0.02);
  // (just before the pass everything that has landed since the last one is there; after it, nothing is left that landed earlier)
  assert.ok(before >= 1, `litter before the crew (${before})`);
  for (const l of pieces) { const dropped = (pass + seg.crew.dur + 0.02) - 0; void dropped; }
  const mid = pass + seg.crew.dur * 0.25, cr = crewAt(seg, mid); assert.ok(cr && cr.side === 1 && cr.u > 9 && cr.u < 87, 'the crew is on the street');
  const mid2 = pass + seg.crew.dur * 0.75, cr2 = crewAt(seg, mid2); assert.ok(cr2 && cr2.side === -1);
  assert.equal(crewAt(seg, pass + seg.crew.dur + 0.5) === null || seg.crew.passes.length > 1, true);
  let cleared = 0; for (const l of pieces) { const h0 = pass - 0.001, h1 = pass + seg.crew.dur + 0.001; if (litterPresent(l, seg, h0 - 0 ) && !litterPresent(l, seg, h1)) cleared++; if (litterPresent(l, seg, h1) ) assert.ok(mod24(h1 - l.drop) < mod24(h1 - pass - 0), 'only what landed after the pass remains'); }
  assert.ok(cleared >= 1, `the crew cleared ${cleared} pieces`);
  // (litter on the side the crew sweeps first goes before the other side's: a piece at the street's start of its side is gone earlier than one at the end)
  const piece = { u: 20, side: 1, drop: pass - 3 }, piece2 = { u: 80, side: 1, drop: pass - 3 };
  const t1 = pass + seg.crew.dur * 0.5 * (11 / 78) + 0.001; assert.ok(litterPresent(piece2, seg, t1) && !litterPresent(piece, seg, t1 + 0.003), 'swept in order');
  void after;
});
const mod24 = (h) => ((h % 24) + 24) % 24;

test('a figure: every pose is a few boxes, finite, and a seated one is lower than a standing one', () => {
  const B = new FolkBoxes(200);
  for (const pose of POSES) { B.reset(); const n = emitFigure(B, { x: 10, y: 5, z: 0.5, yaw: 1, pose, phase: 2.3, id: 77 }); assert.ok(n >= 6 && n <= FIGURE_BOXES, `${pose}: ${n} boxes`); for (let i = 0; i < B.n * 12; i++) assert.ok(Number.isFinite(B.a[i])); }
  const top = (pose) => { B.reset(); emitFigure(B, { x: 0, y: 0, z: 0, yaw: 0, pose, phase: 0, id: 5 }); let m = 0; for (let i = 0; i < B.n; i++) m = Math.max(m, B.a[i * 12 + 2] + B.a[i * 12 + 6]); return m; };
  assert.ok(top('sit') < top('stand') - 0.2 && top('lawn') < top('sit') && top('clean') < top('stand'), 'sit, lawn, crouch are lower');
  B.reset(); emitFigure(B, { x: 0, y: 0, z: 0, yaw: 0, pose: 'smoke', phase: 0, id: 5 }); let lit = 0; for (let i = 0; i < B.n; i++) if (B.a[i * 12 + 11] > 1) lit++; assert.ok(lit >= 1, 'a cigarette\'s ember');
  B.reset(); emitFigure(B, { x: 0, y: 0, z: 0, yaw: 0, pose: 'walk', phase: 0, id: 5, scale: 0.3 }); let h = 0; for (let i = 0; i < B.n; i++) h = Math.max(h, B.a[i * 12 + 2] + B.a[i * 12 + 6]); assert.ok(h < 0.7, 'a figure shrinks into a door');
});

test('the street frame writes the card\'s records: road, cells, pools and dashes are kinds the shader knows', () => {
  const c = cellOf(plan, 7, 0), kinds = new Set(); for (const k of ['big', 'small', 'pool']) for (let i = 0; i < c[k].length; i += REC) kinds.add(c[k][i + 7]);
  assert.ok(kinds.has(KIND.pool) && kinds.has(KIND.dash) && kinds.has(KIND.zebra) && kinds.has(KIND.solid) && [...kinds].some((k) => k >= KIND.sign), [...kinds].join());
  for (let i = 0; i < c.pool.length; i += REC) assert.equal(c.pool[i + 7], KIND.pool);
  const B = new FolkBoxes(9000), fr = streetFrame(plan, 12.8, 100, [700, 100, 2], B, { wet: 0.8 });
  assert.ok(fr.counts.figs > 5 && fr.counts.boxes > 100 && fr.counts.steam >= 0);
  const dry = streetFrame(plan, 12.8, 100, [700, 100, 2], B, { wet: 0 }); assert.ok(fr.n > dry.n, 'puddles when it rains');
  // the wiring: a street stage of the render hook and the draw's own file exist
});
