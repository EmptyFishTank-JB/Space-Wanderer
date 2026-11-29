// People and life: the concourse's walkers and its market, crew to hire, and a settlement's people out on its apron.
import test from 'node:test';
import assert from 'node:assert/strict';
import { concourseLayout } from '../src/walk/concourse.js';
import { walkersFor, walkerAt, roomAt } from '../src/walk/crowd.js';
import { crewBoard, hire, dismiss, aboard, crewEffects, takeShare, MAX_CREW, BERTHS, CREW_DAY, feeOf, shareOf } from '../src/flight/crew.js';
import { settlersOf, settlerAt } from '../src/flight/settlers.js';
import { newProfile } from '../src/flight/career.js';

const station = { id: 'stn-test', name: 'Test Port', faction: 'vance' };

test('the concourse has a market with a stallholder, and people walking it', () => {
  const L = concourseLayout(station, 7);
  const market = L.rooms.find((r) => r.id === 'cc_market');
  assert.ok(market, 'a market');
  assert.ok(L.doors.some((d) => d.between.includes('cc_market') && d.between.includes('cc_hall')), 'off the hall');
  assert.ok(L.npcs.some((q) => q.role === 'stallholder' && q.room === 'cc_market'), 'someone at the stall');
  const walkers = L.npcs.filter((q) => q.route);
  assert.equal(walkers.length, 8);
  assert.deepEqual(concourseLayout(station, 7).npcs.filter((q) => q.route).map((q) => q.name), walkers.map((q) => q.name), 'the same faces');
  // they move, and stop a while
  const q = walkers[0], a = walkerAt(q, 10), b = walkerAt(q, 14);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 0 || !a.moving || !b.moving);
  let moving = 0, still = 0;
  for (let t = 0; t < q.cycle; t += 1) (walkerAt(q, t).moving ? moving++ : still++);
  assert.ok(moving > 0 && still > 0, 'walking and waiting');
});

test('the walkers stay in the rooms and go from one to another only through the doors', () => {
  const L = concourseLayout(station, 3);
  for (const q of L.npcs.filter((x) => x.route)) {
    let prev = null;
    for (let t = 0; t < q.cycle; t += 0.05) {
      const w = walkerAt(q, t), here = roomAt(L.rooms, w.x, w.y);
      assert.ok(here, `${q.name} out of every room at ${w.x.toFixed(2)}, ${w.y.toFixed(2)}`);
      if (prev && prev.room !== here) {
        const door = L.doors.find((d) => d.between.includes(prev.room) && d.between.includes(here) && Math.hypot(d.at[0] - w.x, d.at[1] - w.y) < 0.9);
        // (a point on the wall itself counts for either room, so only a change that isn't at a door's wall matters)
        assert.ok(door || roomAt(L.rooms.filter((r) => r.id === prev.room), w.x, w.y), `${q.name} through a wall from ${prev.room} to ${here}`);
      }
      prev = { room: here };
    }
  }
});

test('crew for hire: the day\'s board, signing on, berths, letting go', () => {
  const b = crewBoard(1, 'stn-a', 1000);
  assert.equal(b.length, 3);
  assert.deepEqual(crewBoard(1, 'stn-a', 2000).map((c) => c.id), b.map((c) => c.id), 'the same all day');
  assert.notDeepEqual(crewBoard(1, 'stn-a', 1000 + CREW_DAY).map((c) => c.id), b.map((c) => c.id), 'new faces the next day');
  for (const c of b) { assert.equal(c.fee, feeOf(c.skill)); assert.equal(c.share, shareOf(c.skill)); }
  const p = newProfile();
  p.credits = 1000;
  assert.equal(hire(p, b[0]), 'Not enough credits');
  p.credits = 100000;
  assert.match(hire(p, b[0]), /^Signed on/);
  assert.equal(p.credits, 100000 - b[0].fee);
  assert.match(hire(p, b[0]), /already with you/);
  const more = [...b.slice(1), ...crewBoard(1, 'stn-b', 0)];
  for (const c of more) hire(p, c);
  assert.equal(p.crew.length, MAX_CREW, 'no more than a full crew');
  assert.equal(aboard(p, 'survey').length, BERTHS.survey);
  assert.equal(aboard(p, 'courser').length, 1, 'the Courser\'s one berth');
  assert.equal(aboard(p, 'kestrel').length, 0);
  assert.match(dismiss(p, p.crew[0].id), /has left/);
  assert.equal(p.crew.length, MAX_CREW - 1);
});

test('what crew do, and what they take', () => {
  const none = crewEffects([]);
  assert.deepEqual(none, { mend: 0, mendTo: 0, dmg: 1, scan: 1, jumpFuel: 1 });
  const fx = crewEffects([{ role: 'engineer', skill: 3 }, { role: 'gunner', skill: 0 }, { role: 'navigator', skill: 2 }]);
  assert.ok(fx.mend > 0 && fx.mendTo > 0.6 && fx.mendTo < 1, 'mends, but not all the way');
  assert.ok(fx.dmg > 1 && fx.scan > 1 && fx.jumpFuel < 1);
  assert.deepEqual(takeShare([], 1000), { cut: 0, net: 1000 });
  assert.deepEqual(takeShare([{ share: 4 }, { share: 6 }], 1000), { cut: 100, net: 900 });
  assert.equal(takeShare([{ share: 10 }], -50).cut, 0, 'nothing out of a loss');
});

test('a settlement\'s people walk its apron by the road, never through its buildings', () => {
  const base = { id: 'base-test' };
  const folk = settlersOf(base);
  assert.equal(folk.length, 10);
  const domes = [[150, -260, 70], [210, 0, 90], [150, 260, 70]], blocks = [[60, 120, -170, -90], [60, 120, 90, 170], [260, 330, -120, -40], [260, 330, 40, 120]];
  for (const q of folk) {
    for (let t = 0; t < q.cycle; t += 0.5) {
      const w = settlerAt(q, t);
      assert.ok(w.x > -300 && w.x < 340 && Math.abs(w.y) < 470, 'on the settlement');
      for (const [cx, cy, R] of domes) assert.ok(Math.hypot(w.x - cx, w.y - cy) > R, 'not inside a dome');
      for (const [x0, x1, y0, y1] of blocks) assert.ok(!(w.x > x0 && w.x < x1 && w.y > y0 && w.y < y1), 'not inside a block');
    }
  }
  assert.deepEqual(settlersOf(base).map((q) => q.phase), folk.map((q) => q.phase), 'the same people out at the same time');
});
