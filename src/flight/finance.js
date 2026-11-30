// A ship on a payment plan: a fifth down at the shipyard, the rest owed to the
// station that sold it, with interest on what's owed each day, and two weeks
// to pay it all: two real weeks, by the calendar, whether you play or not (the
// times here are whatever clock the caller keeps; the game passes real
// seconds). Pay toward it at
// any station's shipyard, as much as you like, as often as you like. Past the
// due date the station's creditors send recovery agents after you, wherever
// you are (only a station's pads are safe from them); and if they catch you,
// they take back what you owe for: the ship on the plan, the one you're in,
// what's in its hold. You start over in a Linnet at the station that sold it,
// the debt cleared. Only one plan at a time. Pure: no DOM.
import { SHIP_TYPES, buyShip, startOver, shipName, fleetOf } from './shiptypes.js';

export const DAY = 86400;
/** The terms: the share paid down, the interest a day on what's owed, how long you have (s, real time). */
export const PLAN = { down: 0.2, rate: 0.015, term: 14 * DAY };
/** Reminders from the creditors, so long before the due date (s). */
export const REMINDERS = [7 * DAY, 3 * DAY, DAY];

/** What a ship costs on the plan: { price, down, owed, rate, term, ifLate (owed with interest at the due date) }. */
export function quote(type) {
  const down = Math.ceil(type.price * PLAN.down), owed = type.price - down;
  return { price: type.price, down, owed, rate: PLAN.rate, term: PLAN.term, ifLate: Math.ceil(owed * (1 + PLAN.rate) ** (PLAN.term / DAY)) };
}

/**
 * Buy a ship on the plan at a port (at: { system, port, name, faction }) at time now (s). A message; on
 * success the ship is flown and p.plan is { shipId, typeId, name, issuer, owed, paid, opened, due, accrued, warned }.
 */
export function buyOnPlan(p, typeId, at, now) {
  const t = SHIP_TYPES[typeId];
  if (!t || !t.sold) return 'Not for sale here';
  if (p.plan) return `You already have a plan with ${p.plan.issuer.name}: pay it off first`;
  const q = quote(t);
  if (p.credits < q.down) return `Not enough for the down payment: ${q.down.toLocaleString('en-US')} cr`;
  const msg = buyShip(p, typeId, { system: at.system, port: at.port }, q.down);
  if (!msg.startsWith('Bought')) return msg;
  const rec = fleetOf(p).find((s) => s.id === p.shipId);
  p.plan = { shipId: rec.id, typeId, name: shipName(rec), issuer: { ...at }, owed: q.owed, paid: q.down, opened: now, due: now + PLAN.term, accrued: now, warned: [] };
  return `${msg}. ${q.owed.toLocaleString('en-US')} cr owed to ${at.name}, at ${(PLAN.rate * 100).toFixed(1)}% a day: pay it off within ${PLAN.term / DAY} days`;
}

/** Interest on what's owed, for each whole day since it was last added. Returns what was added. */
export function accrue(plan, now) {
  let added = 0;
  while (now - plan.accrued >= DAY) { const i = Math.ceil(plan.owed * PLAN.rate); plan.owed += i; added += i; plan.accrued += DAY; }
  return added;
}

/** Pay toward the plan: as much as asked (all of it, by default), as much as you have. A message; a plan paid off is cleared. */
export function payPlan(p, now, amount = Infinity) {
  const plan = p.plan;
  if (!plan) return 'No payment plan to pay';
  accrue(plan, now);
  const pay = Math.floor(Math.min(amount, p.credits, plan.owed));
  if (pay <= 0) return 'Nothing to pay with';
  p.credits -= pay; plan.owed -= pay; plan.paid += pay;
  if (plan.owed <= 0) { p.plan = null; return `Paid off: the ${plan.name} is yours outright (${plan.paid.toLocaleString('en-US')} cr in all)`; }
  return `Paid ${pay.toLocaleString('en-US')} cr to ${plan.issuer.name}. ${plan.owed.toLocaleString('en-US')} cr still owed`;
}

/** Where the plan stands: { state: 'none' | 'ok' | 'soon' (under a day to go) | 'overdue', left (s to the due date), owed }. */
export function planState(p, now) {
  const plan = p.plan;
  if (!plan) return { state: 'none', left: 0, owed: 0 };
  const left = plan.due - now;
  return { state: left <= 0 ? 'overdue' : left <= DAY ? 'soon' : 'ok', left, owed: plan.owed };
}

/** The reminder due now, if one is (each is sent once): a line from the creditors, or null. */
export function reminder(p, now) {
  const plan = p.plan;
  if (!plan) return null;
  const left = plan.due - now;
  if (left <= 0) {
    if (plan.warned.includes('overdue')) return null;
    plan.warned.push('overdue');
    return `Your payment plan on the ${plan.name} is overdue: ${plan.owed.toLocaleString('en-US')} cr. A recovery team has been dispatched. Dock and pay, or they will take it back.`;
  }
  for (const r of REMINDERS) {
    if (left <= r && !plan.warned.includes(r)) {
      plan.warned.push(r);
      return `A reminder: ${plan.owed.toLocaleString('en-US')} cr owed on the ${plan.name}, due in ${Math.ceil(left / DAY)} day${Math.ceil(left / DAY) > 1 ? 's' : ''}. Pay at any station's shipyard.`;
    }
  }
  return null;
}

/** Caught by the recovery agents: the plan's ship and the one flown taken, the hold emptied, a Linnet at the issuer's station. A message. */
export function repossess(p) {
  const plan = p.plan;
  if (!plan) return null;
  const rec = startOver(p, { system: plan.issuer.system, port: plan.issuer.port }, [plan.shipId]);
  p.plan = null;
  return `Repossessed: the ${plan.name} is ${plan.issuer.name}'s again, and so is everything you had aboard. You come round at ${plan.issuer.name}, in a ${SHIP_TYPES[rec.type].name}, the debt cleared`;
}
