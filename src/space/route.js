// A route across the stars for the galaxy map: from where you are to a picked
// star, a hop at a time within the drive's reach, found by a weighted A*
// search that backs out of dead ends and goes round the rifts. Stars where you
// can scoop fuel cost a little less, so the route can carry you on. The fuel
// is followed along it: the hops the tank covers, and where it runs out (from
// there the route needs a scoop or a station). Pure: no DOM.
import { neighbors } from './galaxy.js';
import { inhabited, stationIn } from './ports.js';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Plot a route. from, to: { id, pos }. opts: { range (ly), fuel (the tank now, 0..1),
 * jumpFuel (ly -> tank), maxJumps }. Returns { stops: [{ id, pos, d (this hop, ly), fuel (it takes),
 * fueled (the tank covers it), scoop, station }], ly, jumps, runsOutAt (the first hop it can't
 * cover, or -1) }, or { error } when there's no way on (a gap wider than the drive's reach).
 */
export function plotRoute(seed, from, to, space, { range, fuel, jumpFuel, maxJumps = 120, maxSearch = 900 }) {
  const classes = space.starClasses;
  const scoopOf = (s) => !!(classes[s.cls] && classes[s.cls].scoopable);
  const stationOf = (s) => !!(inhabited(seed, s) && stationIn(seed, s.id, space));
  // a weighted A* over the stars: each step costs a jump (a little more where there's no fuel to scoop),
  // guided by the distance left in drive ranges; only the stars that make the most headway are tried
  const W8 = 1.6, cost = new Map([[from.id, 0]]), closed = new Set();
  const open = [{ id: from.id, pos: from.pos, cls: from.cls, g: 0, f: (dist(from.pos, to.pos) / range) * W8, parent: null }];
  let end = null, searched = 0;
  while (open.length && searched < maxSearch) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
    const cur = open.splice(bi, 1)[0];
    if (closed.has(cur.id)) continue;
    closed.add(cur.id); searched++;
    const left = dist(cur.pos, to.pos);
    if (left <= range) { end = { id: to.id, pos: to.pos, cls: to.cls, g: cur.g + 1, parent: cur }; break; }
    if (cur.g >= maxJumps) continue;
    const near = neighbors(seed, cur.pos, range, space).filter((s) => !closed.has(s.id)).map((s) => ({ s, rest: dist(s.pos, to.pos) })).sort((a, b) => a.rest - b.rest);
    const tries = [...near.slice(0, 12), ...near.filter((x) => scoopOf(x.s)).slice(0, 3)];
    for (const { s, rest } of tries) {
      const g = cur.g + 1 + (scoopOf(s) ? 0 : 0.15);
      if (g >= (cost.get(s.id) ?? Infinity)) continue;
      cost.set(s.id, g);
      open.push({ id: s.id, pos: s.pos, cls: s.cls, g, f: g + (rest / range) * W8, parent: cur });
    }
  }
  if (!end) return { error: searched >= maxSearch ? 'Too far to plot from here: get nearer and plot again' : 'No way there: a rift wider than the drive can cross' };
  const stops = [];
  for (let n = end; n && n.parent; n = n.parent) stops.unshift({ id: n.id, pos: n.pos, d: dist(n.parent.pos, n.pos), cls: n.cls });
  // the fuel, followed along the route (no scooping or refueling assumed)
  let tank = fuel, runsOutAt = -1;
  stops.forEach((s, i) => {
    s.fuel = jumpFuel(s.d);
    s.fueled = tank >= s.fuel;
    if (s.fueled) tank -= s.fuel; else if (runsOutAt < 0) runsOutAt = i;
    if (!s.fueled) tank = 0;
    s.scoop = scoopOf(s);
    s.station = stationOf(s);
  });
  return { stops, ly: stops.reduce((a, s) => a + s.d, 0), jumps: stops.length, runsOutAt };
}
