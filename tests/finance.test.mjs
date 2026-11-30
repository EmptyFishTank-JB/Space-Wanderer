// The shipyard's payment plan: a fifth down, interest by the day, two weeks to pay; in default, the creditors take
// everything back and you start over in a Linnet. And the Linnet, and the shipyard's turning preview.
import test from 'node:test';
import assert from 'node:assert/strict';
import { quote, buyOnPlan, payPlan, accrue, planState, reminder, repossess, PLAN, DAY } from '../src/flight/finance.js';
import { SHIP_TYPES, FOR_SALE, activeShip, fleetOf, storedAt } from '../src/flight/shiptypes.js';
import { newProfile } from '../src/flight/career.js';
import { shipTypeMesh } from '../src/flight/models.js';
import { interiorLayout } from '../src/walk/shipint.js';
import { cockpitMesh } from '../src/flight/cockpit.js';
import { previewShip } from '../src/flight/preview.js';

const port = { system: 'sys-a', port: 'stn-a', name: 'Test Dock', faction: 'vance' };
const fresh = (cr) => { const p = newProfile(); p.credits = cr; fleetOf(p); return p; };

test('the terms: a fifth down, the rest owed, what it comes to unpaid at the due date', () => {
  const q = quote(SHIP_TYPES.kestrel);
  assert.equal(q.down + q.owed, SHIP_TYPES.kestrel.price);
  assert.equal(q.down, Math.ceil(SHIP_TYPES.kestrel.price * PLAN.down));
  assert.ok(q.ifLate > q.owed * 1.2 && q.ifLate < q.owed * 1.3, 'about a fifth more after two weeks at 1.5% a day');
  assert.equal(PLAN.term, 14 * DAY);
});

test('buying on the plan: the down payment taken, the ship flown, the debt recorded; one plan at a time', () => {
  const p = fresh(20000), t0 = 1e6;
  assert.match(buyOnPlan(p, 'kestrel', port, t0), /^Bought/);
  assert.equal(p.credits, 20000 - quote(SHIP_TYPES.kestrel).down);
  assert.equal(activeShip(p).type, 'kestrel');
  assert.equal(p.plan.owed, quote(SHIP_TYPES.kestrel).owed);
  assert.equal(p.plan.due, t0 + PLAN.term);
  assert.equal(storedAt(p, port).length, 1, 'the survey ship stored here');
  assert.match(buyOnPlan(p, 'courser', port, t0), /already have a plan/);
  assert.match(buyOnPlan(fresh(100), 'courser', port, t0), /Not enough for the down payment/);
});

test('interest by the whole day; paying toward it; paid off, the plan is gone', () => {
  const p = fresh(20000), t0 = 1e6;
  buyOnPlan(p, 'courser', port, t0);
  const owed0 = p.plan.owed;
  assert.equal(accrue(p.plan, t0 + DAY * 0.9), 0, 'not a whole day yet');
  accrue(p.plan, t0 + DAY * 3 + 10);
  assert.ok(p.plan.owed > owed0 * 1.045 && p.plan.owed < owed0 * 1.047, 'three days of 1.5%');
  p.credits = 1000;
  assert.match(payPlan(p, t0 + DAY * 3 + 10), /Paid 1,000 cr/);
  assert.equal(p.credits, 0);
  p.credits = 1e6;
  assert.match(payPlan(p, t0 + DAY * 3 + 20), /Paid off/);
  assert.equal(p.plan, null);
  assert.ok(p.credits < 1e6);
});

test('the reminders, once each, then default', () => {
  const p = fresh(20000), t0 = 1e6;
  buyOnPlan(p, 'courser', port, t0);
  assert.equal(reminder(p, t0 + DAY), null);
  assert.match(reminder(p, t0 + PLAN.term - 7 * DAY + 1), /due in 7 days/);
  assert.equal(reminder(p, t0 + PLAN.term - 7 * DAY + 2), null, 'only once');
  assert.equal(planState(p, t0 + PLAN.term - DAY / 2).state, 'soon');
  assert.equal(planState(p, t0 + PLAN.term + 1).state, 'overdue');
  assert.match(reminder(p, t0 + PLAN.term + 1), /overdue.*recovery team/);
});

test('repossessed: the plan\'s ship and the hold gone, a Linnet at the issuer\'s station, the debt cleared, the survey ship kept', () => {
  const p = fresh(20000), t0 = 1e6;
  buyOnPlan(p, 'courser', port, t0);
  p.cargo = [{ name: 'Grain', value: 100 }];
  const msg = repossess(p);
  assert.match(msg, /Repossessed/);
  assert.equal(p.plan, null);
  assert.equal(activeShip(p).type, 'linnet');
  assert.deepEqual(p.cargo, []);
  assert.ok(!p.fleet.some((s) => s.type === 'courser'), 'the Courser taken back');
  assert.ok(p.fleet.some((s) => s.type === 'survey'), 'the survey ship is the voyage\'s: never taken');
  assert.equal(p.credits, 20000 - quote(SHIP_TYPES.courser).down, 'credits left alone');
});

test('the Linnet: the cheapest ship there is, with a mesh, a cockpit and rooms of its own', () => {
  const L = SHIP_TYPES.linnet;
  assert.equal(FOR_SALE[0], L, 'the cheapest for sale');
  for (const t of FOR_SALE.slice(1)) assert.ok(L.price < t.price && L.armor < t.armor && L.jump.range < t.jump.range);
  assert.ok(shipTypeMesh('linnet').length > 20);
  assert.ok(cockpitMesh('linnet').length > 10);
  const I = interiorLayout(L);
  assert.ok(I.rooms.length === 2 && I.spots.seat && I.spots.outer);
});

test('the shipyard\'s preview: a ship drawn into a small picture, turning, its background clear', () => {
  const a = previewShip(shipTypeMesh('kestrel'), 96, 54, 0), b = previewShip(shipTypeMesh('kestrel'), 96, 54, 1.2);
  let shown = 0;
  for (let i = 3; i < a.length; i += 4) if (a[i]) shown++;
  assert.ok(shown > 400 && shown < 96 * 54 * 0.9, `${shown} pixels of ship`);
  assert.equal(a[3], 0, 'a clear corner');
  assert.notDeepEqual(a, b, 'it turns');
});

test('the Linnet flies about the stations too, and has a cockpit of its own: a bubble canopy over a small console', async () => {
  const { CLASSES } = await import('../src/flight/traffic.js');
  const { npcMesh } = await import('../src/flight/models.js');
  const cls = CLASSES.find((c) => c.id === 'linnet');
  assert.ok(cls);
  assert.equal(npcMesh(cls), shipTypeMesh('linnet'));
  const ck = cockpitMesh('linnet');
  assert.notDeepEqual(ck, cockpitMesh('kestrel'));
  assert.ok(ck.filter((q) => q.kind === 'glow').length >= 4 && ck.filter((q) => q.kind === 'frame').length >= 40);
});
