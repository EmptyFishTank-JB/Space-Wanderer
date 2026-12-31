// A route across the stars for the galaxy map: from where you are to a picked
// star, a hop at a time within the drive's reach, found by a weighted A*
// search that backs out of dead ends and goes round the rifts. Two ways to
// plot it, as the pilot sets: FASTEST, the fewest jumps (each hop as long as
// the drive allows), or ECONOMICAL, shorter hops that sip fuel (a jump's fuel
// grows faster than its length, so two half hops cost less than one full one)
// for a few more jumps. Either way stars where you can scoop fuel cost a
// little less, so the route can carry you on. The fuel is followed along it:
// the hops the tank covers, and where it runs out (from there the route needs
// a scoop or a station). Pure: no DOM.
import { neighbors } from './galaxy.js';
import { inhabited, stationIn } from './ports.js';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The two ways to plot: how far each will plot a route, and what each says of itself. */
export const ROUTE_MODES = {
  economical: { label: 'Economical', maxLy: 1000, about: 'short jumps, less fuel' },
  fastest: { label: 'Fastest', maxLy: 5000, about: 'longest jumps, few stops' },
};
/** The way a route's plotted, as kept (an unknown one: economical). */
export const routeMode = (m) => (m === 'fastest' ? 'fastest' : 'economical');
// economical: a hop's cost is its fuel (a full-range hop's as one) and a little for the jump itself; the cheapest
// distance per ly comes at hops of about half the drive's reach (FUEL_EXP: the drive's fuel curve, as the ships have it)
const FUEL_EXP = 2.45, JUMP_COST = 0.25;
const ECON_X = (JUMP_COST / (FUEL_EXP - 1)) ** (1 / FUEL_EXP), ECON_PER_RANGE = (ECON_X ** FUEL_EXP + JUMP_COST) / ECON_X;
/** The hop the economical route favors, as a part of the drive's reach. */
export const ECON_HOP = ECON_X;

/**
 * Plot a route. from, to: { id, pos }. opts: { range (ly), fuel (the tank now, 0..1),
 * jumpFuel (ly -> tank), mode ('fastest' | 'economical', default fastest), maxJumps, avoid (a star -> true: a system to
 * go round, never the goal; the map's hidden ones) }. Returns { stops: [{ id, pos,
 * d (this hop, ly), fuel (it takes), fueled (the tank covers it), scoop, station }], ly, jumps, runsOutAt (the first
 * hop it can't cover, or -1), mode }, or { error } when there's no way on (a gap wider than the drive's reach), or
 * it's farther than the mode plots.
 */
export function plotRoute(seed, from, to, space, { range, fuel, jumpFuel, mode = 'fastest', maxJumps = 400, maxSearch = null, avoid = null }) {
  const classes = space.starClasses, econ = mode === 'economical', M = ROUTE_MODES[econ ? 'economical' : 'fastest'];
  const scoopOf = (s) => !!(classes[s.cls] && classes[s.cls].scoopable);
  const stationOf = (s) => !!(inhabited(seed, s) && stationIn(seed, s.id, space));
  const span = dist(from.pos, to.pos);
  if (span > M.maxLy) return { error: `${M.label} routes plot at most ${M.maxLy.toLocaleString('en-US')} ly: this is ${Math.round(span).toLocaleString('en-US')}${econ ? '. Fastest plots farther' : ''}` };
  const budget = maxSearch ?? Math.max(900, Math.ceil((span / range) * (econ ? 60 : 30)));
  // a weighted A* over the stars: each step costs a jump (economical: its fuel and a little for the jump), a little more
  // where there's no fuel to scoop, guided by the distance left in drive ranges; only the most promising stars are tried
  const W8 = 1.6, hop = (d) => (econ ? (Math.min(1, d / range) ** FUEL_EXP + JUMP_COST) : 1);
  const h = (rest) => (rest / range) * (econ ? ECON_PER_RANGE : 1) * W8;
  const cost = new Map([[from.id, 0]]), closed = new Set();
  const open = [{ id: from.id, pos: from.pos, cls: from.cls, g: 0, n: 0, f: h(span), parent: null }];
  let end = null, searched = 0;
  while (open.length && searched < budget) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
    const cur = open.splice(bi, 1)[0];
    if (cur.goal) { end = cur; break; }
    if (closed.has(cur.id)) continue;
    closed.add(cur.id); searched++;
    const left = dist(cur.pos, to.pos);
    // in reach of the goal: the last hop (economical: only once a shorter way in wouldn't be cheaper)
    if (left <= range && (!econ || left <= range * ECON_X * 1.6 || cur.n === 0 || open.length === 0)) { end = { id: to.id, pos: to.pos, cls: to.cls, g: cur.g + hop(left), parent: cur }; break; }
    if (cur.n >= maxJumps) continue;
    const near = neighbors(seed, cur.pos, range, space).filter((s) => !closed.has(s.id) && !(avoid && s.id !== to.id && avoid(s)))
      .map((s) => { const rest = dist(s.pos, to.pos), step = hop(s.dist) + (scoopOf(s) ? 0 : 0.15); return { s, rest, step, k: step + h(rest) }; })
      .sort((a, b) => a.k - b.k);
    if (econ && left <= range) near.unshift({ s: { ...to, dist: left }, rest: 0, step: hop(left), k: hop(left) });
    const tries = [...near.slice(0, 12), ...near.filter((x) => scoopOf(x.s)).slice(0, 3)];
    for (const { s, rest, step } of tries) {
      const g = cur.g + step;
      if (g >= (cost.get(s.id) ?? Infinity)) continue;
      cost.set(s.id, g);
      if (s.id === to.id) { open.push({ id: to.id, pos: to.pos, cls: to.cls, g, n: cur.n + 1, f: g, parent: cur, goal: true }); continue; }
      open.push({ id: s.id, pos: s.pos, cls: s.cls, g, n: cur.n + 1, f: g + h(rest), parent: cur });
    }
  }
  if (!end) return { error: searched >= budget ? 'Too far to plot from here: get nearer and plot again' : avoid ? 'No way there that keeps clear of the hidden systems' : 'No way there: a rift wider than the drive can cross' };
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
  return { stops, ly: stops.reduce((a, s) => a + s.d, 0), jumps: stops.length, runsOutAt, mode: econ ? 'economical' : 'fastest' };
}

/**
 * The jump lanes from where you are, as a route would run them: each system you can reach, joined to the one you'd
 * reach it from on the cheapest way in fuel, hop by hop (no hop longer than `hop`, ly) while the fuel lasts; with
 * `multi` false, only the first jumps (everything one hop out). here: { id, pos }; stars: [{ id, pos }] (pos in ly);
 * jumpFuel(d): the share of the tank a jump of d ly takes. Returns [[from, to]], each a star (here as given).
 */
export function laneTree(here, stars, { hop, fuel, jumpFuel, multi = true, maxNodes = 400 }) {
  if (!(hop > 0) || !(fuel > 0)) return [];
  const reach = multi ? hop * 16 : hop;
  // (the same search as ever, made cheaper for the galaxy map's first frame (docs/engine/hitches.md): each star's distance from here worked out once for the sort,
  // the positions in flat arrays, and a pair farther apart than the hop turned away on its squared length before Math.hypot is asked: the lanes are the same, bit for bit)
  const hp = here.pos, dHere = [], cand = [];
  for (const s of stars) { if (s.id === here.id) continue; const d = Math.hypot(s.pos[0] - hp[0], s.pos[1] - hp[1], s.pos[2] - hp[2]); if (d <= reach) { cand.push(s); dHere.push(d); } }
  const order = cand.map((_, i) => i).sort((a, b) => dHere[a] - dHere[b]).slice(0, maxNodes);
  const nodes = [here, ...order.map((i) => cand[i])], n = nodes.length, left = new Float64Array(n).fill(-1), from = new Int32Array(n).fill(-1), done = new Uint8Array(n);
  const X = new Float64Array(n), Y = new Float64Array(n), Z = new Float64Array(n);
  for (let i = 0; i < n; i++) { const p = nodes[i].pos; X[i] = p[0]; Y[i] = p[1]; Z[i] = p[2]; }
  const hop2 = hop * hop * (1 + 1e-9); // (a hair over: a pair right at the hop is left to Math.hypot to judge, as before)
  left[0] = fuel;
  // the most fuel left on arriving at each (the least spent getting there): a shortest-path search from here
  for (;;) {
    let i = -1;
    for (let j = 0; j < n; j++) if (!done[j] && left[j] >= 0 && (i < 0 || left[j] > left[i])) i = j;
    if (i < 0) break;
    done[i] = 1;
    if (!multi && i !== 0) continue;
    const xi = X[i], yi = Y[i], zi = Z[i], li = left[i];
    for (let j = 1; j < n; j++) {
      if (done[j]) continue;
      const dx = X[j] - xi, dy = Y[j] - yi, dz = Z[j] - zi;
      if (dx * dx + dy * dy + dz * dz > hop2) continue;
      const d = Math.hypot(dx, dy, dz);
      if (d > hop) continue;
      const rest = li - jumpFuel(d);
      if (rest >= 0 && rest > left[j]) { left[j] = rest; from[j] = i; }
    }
  }
  const out = [];
  for (let j = 1; j < n; j++) if (from[j] >= 0) out.push([nodes[from[j]], nodes[j]]);
  return out;
}

/**
 * A plotted route as far as it's been flown: `at`, the last stop reached (by the system you're in; -1 still at its
 * start); each stop done, or worked out again on the fuel aboard now (shares of a full tank): fueled while the tank
 * covers it, not from the first it won't (scoop on the way and they come back). left: jumps still to make;
 * runsOutAt: of those, the first the fuel won't cover (-1 none).
 */
export function routeProgress(route, hereId, fuel) {
  const at = route.stops.findIndex((x) => x.id === hereId);
  let tank = fuel, runsOutAt = -1;
  const stops = route.stops.map((x, i) => {
    if (i <= at) return { ...x, done: true, fueled: true };
    const ok = runsOutAt < 0 && tank >= x.fuel - 1e-9;
    if (ok) tank -= x.fuel; else if (runsOutAt < 0) runsOutAt = i - at - 1;
    return { ...x, fueled: ok };
  });
  return { ...route, stops, at, left: route.stops.length - 1 - at, runsOutAt };
}
