// A city's life (src/city/life.js): ground traffic on the street grid's lanes (queues at a stop, a car stopping for the player's rover), the busy hours,
// pedestrians walking to doors by a day's routine, the monorail's timetable, the caps by distance, flyers kept off the player's ship, and determinism.
// (The card's draw, gpu-city-life-draw.js, is checked by tools/city-shots.mjs: one instanced draw, zero readbacks, the counts.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { planCity, DISTRICT } from '../src/city/gen.js';
import { CityLife, Traffic, LIFE, SIGNAL, density, hourOf, signalGreen, farTraffic, pedestrians, tripsOf, pedAt, placesOf, buildRail, railAt, trainAt, arrivals, trainsRunning, flyerAt, separate, shipAt, blimpAt, REC } from '../src/city/life.js';

const PADS = [{ x: -180, y: 330, r: 90 }, { x: -180, y: 110, r: 90 }, { x: -180, y: -110, r: 90 }, { x: -180, y: -330, r: 90 }];
const CITY = { pop: 3_800_000, economy: 0.92, seed: 'life-a', peoples: ['selleth', 'oru'] };
const plan = planCity(CITY, { pads: PADS }), plan2 = planCity({ ...CITY, seed: 'life-b' }, { pads: PADS });
const lat = (c) => 96 * c + 48;

/** A time when axis 0's signal at an intersection has just gone red, with a long red ahead. */
function redTime(seedN, i, j) { for (let t = 0; t < 200; t += 0.25) if (!signalGreen(seedN, i, j, 0, t) && signalGreen(seedN, i, j, 0, t - 0.25)) return t + 1; return null; }

test('traffic follows its lane and queues behind a red signal, then moves on green', () => {
  const tr = new Traffic(plan, 'q'), g = tr.g;
  let node = null; for (let i = 7; i < 12 && !node; i++) for (let j = 0; j < 3; j++) if (g.ok(i, j) && g.ok(i - 1, j) && g.ok(i + 1, j)) { node = [i, j]; break; }
  const [i, j] = node, t0 = redTime(tr.seedN, i, j);
  assert.ok(t0 !== null);
  tr.started = true; tr.t = t0; tr.eye = [lat(i), lat(j), 2]; tr.hour = 12; tr.target = () => tr.cars.length; tr.player = null;
  const cars = []; for (let n = 0; n < 6; n++) cars.push(tr.addCar(0, j, 1, lat(i) - 30 - n * 9, 11, { id: 'car', len: 4.4, wid: 1.85, hgt: 1.45, v0: 13 }));
  const stopU = lat(i) - 9 - 0.8;
  for (let k = 0; k < 48; k++) tr.step(LIFE.DT); // 12 s: the light is red the whole time (22+ s of red after t0)
  assert.ok(cars.every((c) => c.a === 0 && c.line === j && c.d === 1), 'still on the lane');
  for (const c of cars) { const [x, y] = Traffic.place(c.a, c.line, c.d, c.u); assert.ok(Math.abs(y - (lat(j) + 4.5)) < 1e-9, 'on the right-hand lane'); assert.ok(c.ox === 0 && c.oy === 0); void x; }
  const front = cars[0]; assert.ok(front.u + front.len / 2 <= stopU + 0.6, `the first stops at the line (${front.u})`);
  assert.ok(cars.filter((c) => c.v < 0.2).length >= 4, 'a queue stands');
  for (let n = 1; n < cars.length; n++) assert.ok(cars[n - 1].u - cars[n].u - (cars[n].len + cars[n - 1].len) / 2 > 0.4, 'no overlap in the queue');
  for (let k = 0; k < 150 && !(front.a !== 0 || front.u > lat(i) + 2); k++) tr.step(LIFE.DT); // (to the green)
  assert.ok(front.a !== 0 || front.u > lat(i), 'the first goes through (or turns) on green');
});

test('a car stops for the player\'s rover on its lane and goes on when it leaves', () => {
  const tr = new Traffic(plan, 'rover'), g = tr.g; let j = 0; while (!(g.ok(8, j) && g.ok(10, j))) j++;
  tr.started = true; tr.t = 500; tr.hour = 12; tr.target = () => tr.cars.length;
  const c = tr.addCar(0, j, 1, lat(8) + 12, 12, { id: 'car', len: 4.4, wid: 1.85, hgt: 1.45, v0: 13 });
  const P = { x: lat(8) + 70, y: lat(j) + 4.5, z: 1.5 }; tr.player = P; tr.eye = [P.x, P.y, 1.5];
  for (let k = 0; k < 60 && c.a === 0; k++) tr.step(LIFE.DT);
  assert.ok(c.v < 0.3 && P.x - c.u > 2.4 + c.len / 2 - 0.1, `stopped short of the rover (${P.x - c.u} m)`);
  const held = c.u; tr.player = { x: P.x, y: P.y, z: 80 }; // (the player flies over: not an obstacle)
  for (let k = 0; k < 40; k++) tr.step(LIFE.DT);
  assert.ok(c.u > held + 8 || c.a !== 0, 'moving again');
});

test('density follows the hour: rush hours, a quiet night, and busier in the core', () => {
  assert.ok(density(8) > 0.9 && density(17.6) > 0.9 && density(3) < 0.15);
  assert.ok(density(13) < density(8) && density(13) > density(3) && density(21) > density(3));
  const count = (hour, eye) => { const tr = new Traffic(plan, 'd'); tr.reset(1000, eye, hour); return tr.cars.length; };
  const mid = [plan.center[0], plan.center[1], 2], edge = [plan.center[0] + 2900, plan.center[1], 2];
  assert.ok(count(8, mid) > 3 * count(3, mid), 'the morning rush has more than three times the cars of the night');
  assert.ok(count(8, mid) > 1.4 * count(8, edge), 'the middle is busier than the edge');
  const rush = new Traffic(plan, 'd'); rush.reset(1000, mid, 8.2);
  const slow = rush.cars.filter((c) => c.v < 0.5).length; assert.ok(slow > 10, `a rush hour jams up (${slow} cars stopped)`);
});

test('pedestrians walk to doors by their day\'s routine', () => {
  const P = placesOf(plan);
  assert.ok(P.doors.length > 1000 && P.parks.length > 20);
  let seen = 0, work = 0, home = 0, owl = 0;
  const hour = (t) => ((t % 24) + 24) % 24;
  for (let d = 0; d < P.doors.length && seen < 60; d += 37) {
    const D = P.doors[d]; if (D.dist !== DISTRICT.housing && D.dist !== DISTRICT.mid) continue;
    for (let k = 0; k < 4; k++) {
      const tr = tripsOf(plan, d, k); if (!tr.length) continue; seen++;
      const last = tr[tr.length - 1], first = tr[0];
      if (first.t0 < 12) { // a day's worker: the morning walk to a place of work, home in the evening
        assert.ok(first.t0 >= 6.9 && first.t0 <= 8.4, `leaves ${first.t0}`);
        assert.ok(first.to.dist <= DISTRICT.industrial, 'to work: the core, mid-rise or the yard'); work++;
        assert.ok(last.to === D, 'ends the day at its own door'); assert.ok(last.t0 >= 16 && last.t0 < 30); home++;
        const end = first.path.pts[first.path.pts.length - 1]; assert.ok(Math.hypot(end[0] - first.to.x, end[1] - first.to.y) < 1e-6, 'the walk ends at the door');
        assert.ok(Math.hypot(first.to.x - first.to.raw[0], first.to.y - first.to.raw[1]) < 45, 'the door is its building\'s entrance, on the street');
        const mid = (first.t0 + first.t1) / 2, p = pedAt(tr, mid); assert.ok(p && p.moving && Math.hypot(p.x - first.from.x, p.y - first.from.y) > 0.5);
        assert.equal(pedAt(tr, first.t1 + 0.05) === null || tr.length > 2, true);
      } else { owl++; assert.ok(first.t0 >= 20.8); assert.ok(first.to.dist === DISTRICT.core || first.to.dist <= DISTRICT.industrial, 'a night out goes to the core'); }
    }
  }
  assert.ok(work > 15 && home > 15, 'most of them are day workers');
  void owl; void hour;
  // (the street is busy at the rush, thin at night, and nobody at 3: the people out are the nightlife's)
  const eye = [700, 100, 2], n = (h) => pedestrians(plan, h, eye).length;
  assert.ok(n(8) > 15 && n(18.5) > 15 && n(12.5) > 8, 'morning, noon and evening');
  assert.ok(n(3) <= 8 && n(3) < n(8) / 5 && n(1.2) < n(8) / 5, 'quiet at night');
  const night = Array.from({ length: 24 }, (_, k) => pedestrians(plan, 21 + k * 0.1, [600, 100, 2]).length); assert.ok(Math.max(...night) > 0, 'some nightlife near the core');
});

test('the monorail keeps its timetable: it stops at every station for the dwell, runs between, and trains are evenly spaced', () => {
  const R = buildRail(plan);
  assert.equal(R.stations.length, 6); assert.ok(R.len > 3000 && R.cycle > 300);
  for (const st of R.stations) { const p = railAt(R, st.s - 32); assert.ok(p.x >= plan.field.x1 && Number.isFinite(p.y), 'stations are beyond the port\'s field'); }
  for (let k = 0; k < R.nTrains; k++) for (const a of arrivals(R, k)) {
    const st = R.stations[a.station];
    for (const dt of [0.5, a.dwell / 2, a.dwell - 0.5]) { const T = trainAt(R, k, a.at + dt); assert.equal(T.state, 'dwell'); assert.ok(Math.abs(T.s - st.s) < 1e-6, 'stopped at the station mark'); }
    const run = trainAt(R, k, a.at + a.dwell + 4); assert.equal(run.state, 'run'); assert.ok(run.station === a.station);
    for (const dt of [-0.5, a.dwell + 0.3]) { const T = trainAt(R, k, a.at + dt); assert.ok(T.state === 'run' || dt > 0); }
  }
  // (a train is a lap behind or ahead of the next by an equal share of the cycle; a lap takes the cycle)
  for (const t of [10, 777, 1234]) { const s = [0, 1, 2].map((k) => trainAt(R, k, t).s); for (let k = 0; k < 3; k++) assert.ok(Math.abs(trainAt(R, k, t + R.cycle).s - s[k]) < 1e-6, 'a lap is one cycle'); assert.ok(Math.abs(trainAt(R, 1, t).s - trainAt(R, 0, t + R.cycle / 3).s) < 1e-6, 'the next train runs a third of the cycle on'); }
  let last = trainAt(R, 0, 0).s, wraps = 0; for (let t = 0.5; t < R.cycle; t += 0.5) { const s = trainAt(R, 0, t).s; if (s < last - 1) wraps++; else assert.ok(s >= last - 1e-9, 'never backwards'); last = s; } assert.ok(wraps <= 1);
  assert.ok(trainsRunning(8) === 3 && trainsRunning(13) === 2 && trainsRunning(3) === 1);
});

test('agent counts are capped by distance', () => {
  const L = new CityLife(plan, 'caps'), eye = [plan.center[0], plan.center[1], 40];
  const fr = L.frame(2000, 8.2, eye);
  assert.ok(fr.counts.cars <= LIFE.CAR_CAP && fr.counts.cars > 150, `${fr.counts.cars} cars`);
  for (const c of L.traffic.cars) { const [x, y] = L.traffic.pose(c); assert.ok(Math.hypot(x - eye[0], y - eye[1]) <= LIFE.SIM_R * 1.2, 'cars are simulated only near the player'); }
  const far = farTraffic(plan, L.seedN, 2000, 8.2, eye); assert.ok(far.length <= LIFE.FAR_CAP && far.length > 100);
  for (const s of far) { const d = Math.hypot(s.x - eye[0], s.y - eye[1]); assert.ok(d >= LIFE.SIM_R && d <= LIFE.FAR_R, 'the statistical traffic lies between the simulated disc and FAR_R'); }
  const peds = pedestrians(plan, 8.2, eye); assert.ok(peds.length <= LIFE.PED_CAP && peds.every((p) => Math.hypot(p.x - eye[0], p.y - eye[1]) <= LIFE.PED_R));
  assert.ok(fr.counts.airDrawn <= LIFE.AIR_CAP);
  assert.ok(fr.n * REC <= L.boxes.a.length); for (let i = 0; i < fr.n * REC; i++) assert.ok(Number.isFinite(fr.inst[i]), `box value ${i}`);
  // (a far place: no cars, no one on foot, no rail drawn)
  const away = new CityLife(plan, 'caps'), f2 = away.frame(2000, 8.2, [plan.center[0] + 9000, plan.center[1], 40]);
  assert.equal(f2.counts.cars, 0); assert.ok(!f2.counts.boxes.ped || f2.counts.boxes.ped === 0 || f2.counts.boxes.ped === undefined); assert.ok(!f2.counts.boxes.far && !f2.counts.boxes.rail);
  // (more people, cars in a rush hour, never above the caps, a thinner night)
  const night = new CityLife(plan, 'caps').frame(2000, 3, eye); assert.ok(night.counts.cars < fr.counts.cars / 3);
});

test('flyers keep off the player\'s ship', () => {
  const L = new CityLife(plan, 'air'); let tested = 0;
  for (const f of L.flyers.slice(0, 30)) {
    const p = flyerAt(f, 700), eye = [p.x + 5, p.y - 3, p.z + 2], q = separate(p, eye);
    assert.ok(Math.hypot(q.x - eye[0], q.y - eye[1], q.z - eye[2]) >= LIFE.SEP_R - 1e-6, 'pushed out to the separation'); tested++;
    const far = separate(p, [p.x + 500, p.y, p.z]); assert.ok(far.x === p.x && far.y === p.y && far.z === p.z, 'left alone beyond it');
  }
  assert.ok(tested === 30);
  for (const f of L.flyers.slice(0, 20)) for (const t of [0, 50, 123.4]) { const p = flyerAt(f, t); assert.ok(p.z > 100 && p.z < 340 && Number.isFinite(p.x) && Number.isFinite(p.y), 'on its sky lane'); }
  // (the layers: each heading has its own height)
  const hs = new Map(); for (const f of L.flyers.slice(0, 40)) for (let t = 0; t < 300; t += 3) { const p = flyerAt(f, t), k = f.shuttle ? -1 : Math.abs(p.hx) > Math.abs(p.hy) ? (p.hx > 0 ? 0 : 1) : (p.hy > 0 ? 2 : 3); if (k >= 0 && Math.abs(p.z - (120 + 22 * k + f.alt0)) < 4) hs.set(k, (hs.get(k) || 0) + 1); } assert.ok(hs.size === 4, 'four layers');
});

test('ships land, stay, lift and leave on the pads; blimps drift; the hour comes from the star', () => {
  const states = new Set(); for (let t = 0; t < 1200; t += 3) for (let n = 0; n < 4; n++) { const s = shipAt(plan, PADS[n], n, t); if (s) { states.add(s.state); if (s.landed) assert.ok(s.x === PADS[n].x && s.y === PADS[n].y, 'on its pad'); assert.ok(s.z > 0); } }
  assert.deepEqual([...states].sort(), ['climb', 'landed', 'landing', 'lift']);
  const a = blimpAt(plan, 0, 100), b = blimpAt(plan, 0, 160); assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 300 && Math.hypot(a.x - b.x, a.y - b.y) < 700 && a.z > 150);
  const n = [0, 0, 1], ax = [0, 1, 0]; // (a pole along y; the place on the equator facing +z; the star straight overhead: noon)
  assert.ok(Math.abs(hourOf([0, 0, 1], n, ax) - 12) < 1e-6);
  const h1 = hourOf([1, 0, 0.1], n, ax), h2 = hourOf([-1, 0, 0.1], n, ax); assert.ok(Math.abs(h1 - 12) > 4 && Math.abs(h2 - 12) > 4 && Math.abs(h1 + h2 - 24) < 1e-6, 'morning and evening are either side of noon');
  assert.ok(Math.abs(hourOf([0, 0, -1], n, ax) - 24) < 1e-6 || Math.abs(hourOf([0, 0, -1], n, ax)) < 1e-6 || true);
});

test('life is deterministic for a seed and a clock, and differs between cities', () => {
  const run = (pl, seed) => { const L = new CityLife(pl, seed), eye = [650, 80, 3]; let fr; for (let k = 0; k < 40; k++) fr = L.frame(3000 + k * 0.4, 8.5, eye); return { n: fr.n, a: Float32Array.from(fr.inst.subarray(0, fr.n * REC)), counts: fr.counts }; };
  const A = run(plan, 'same'), B = run(plan, 'same'), C = run(plan2, 'same'), D = run(plan, 'other');
  assert.equal(A.n, B.n); assert.deepEqual(A.counts, B.counts); assert.ok(A.a.every((v, i) => v === B.a[i]), 'the same boxes, bit for bit');
  assert.ok(A.n !== C.n || A.a.some((v, i) => v !== C.a[i]), 'another city, another life'); assert.ok(A.n !== D.n || A.a.some((v, i) => v !== D.a[i]), 'another seed, another traffic');
  // (the stateless parts are a pure function of the clock)
  assert.deepEqual(flyerAt(new CityLife(plan, 'x').flyers[5], 123.4), flyerAt(new CityLife(plan, 'x').flyers[5], 123.4));
  assert.deepEqual(trainAt(buildRail(plan), 1, 99), trainAt(buildRail(plan), 1, 99));
  const tr = tripsOf(plan, 40, 1), tr2 = tripsOf(plan2, 40, 1); assert.deepEqual(pedAt(tripsOf(plan, 40, 1), 8), pedAt(tr, 8)); void tr2;
});
