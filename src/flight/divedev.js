// The developer's way onto a dive (?underwater=racer on the game's address, main.js): the submersible racer (src/flight/subdive.js, the Pill sealed for the water) afloat at a dive
// site, by day. The site: Damian 1020 (the Mavis system's water world), 12.4 km east of its coast's middle over the shelf's slope, 255 m of water under it, heading west back up the
// slope toward Tideglass reef; the marks (a wreck, a vent field, a rock garden, a beacon) on the floor ahead (divesession.js MARKS), a buoy over each.
// o: { system (another system's id: its first water world), world (a body id), dist (m out from the coast's middle: the depth goes with it), day ('0' leaves the clock alone),
// view, craft, step (s: a fixed step of the dive's own each frame, for the test drive's repeatable runs) }. Returns why not, or null.
import { v3, advance, toBody } from './world3d.js';
import { coastToBody, hasCoast } from './coast.js';
import { floorAt } from './world3d.js';
import { makeFrame } from './racetrack.js';

/** Damian 1020's system (src/space/authored.js mavisAt: the Mavis system in the Milky Way's seed) and the authored world in it. */
export const DAMIAN_SYSTEM = 'mw1:-1.0.0.11';
/** The site's distance east of the coast's middle (m): 255 m of water there. */
export const SITE_DIST = 12400;

/** The site on a world: { nb (the start's body-fixed direction), ahead (unit [x, y] in the start's frame: back toward the coast, up the slope), floor (m) }. */
export function diveSite(body, dist = SITE_DIST) {
  if (hasCoast(body)) {
    const nb = coastToBody(body, dist, 0), home = coastToBody(body, 0, 0), F = makeFrame(body, nb);
    const d = v3.sub(home, nb), ax = v3.dot(d, F.e1), ay = v3.dot(d, F.e2), l = Math.hypot(ax, ay) || 1;
    return { nb, ahead: [ax / l, ay / l], floor: floorAt(body, nb) * 1000 };
  }
  // (a world with no authored coast: the first spot of open sea near its equator found, heading north)
  const nb = v3.norm(body.basis ? body.basis[0] : [1, 0, 0]);
  return { nb, ahead: [0, 1], floor: floorAt(body, nb) * 1000 };
}

/** The star's height (its sine) over a body-fixed direction at the scene's present moment. */
export const sunUp = (body, nb) => v3.dot(nb, toBody(body, v3.norm(v3.mul(body.c, -1))));

/**
 * The session's clock moved on (never back) to the next morning at the site: the star a little past 35 degrees up and climbing, so a test drive has hours of day. Returns the seconds moved.
 */
export function morningAt(session, body, nb, stepS = 240, maxS = 6 * 86400) {
  const sc = session.scene, t0 = session.t;
  let best = null;
  for (let dt = 0, prev = null; dt <= maxS; dt += stepS) {
    advance(sc, session.mt0 + t0 + dt);
    const e = sunUp(body, nb);
    if (prev != null && e > 0.58 && e > prev) { best = dt; break; }
    prev = e;
  }
  if (best == null) best = 0;
  session.t = t0 + best; sc.t = session.t;
  advance(sc, session.mt0 + session.t);
  return best;
}

export function startDive(pilot, o = {}) {
  if (!pilot || !pilot.session) return 'no flight';
  const sys = o.system || DAMIAN_SYSTEM;
  if (sys !== pilot.session.systemId) pilot.devOcean({ system: sys }); // (the jump there: devOcean's own, the ship out flying)
  const session = pilot.session, sc = session.scene;
  const body = (o.world && sc.byId[o.world]) || sc.bodies.find((b) => b.b && b.b.authored === 'damian') || sc.bodies.find((b) => b.seas && b.type === 'water_world') || sc.bodies.find((b) => b.seas);
  if (!body) return 'no world with a sea in this system';
  const site = diveSite(body, Number(o.dist) || SITE_DIST);
  if (o.day !== '0') morningAt(session, body, site.nb);
  const m = { id: 'dev:dive', kind: 'race', variant: 'dive', practice: true, fee: 0, prizes: [0, 0, 0], rivals: 0, issuer: { id: 'dive', name: 'Dive Control', faction: null }, title: 'Dive test',
    track: { kind: 'dive', bodyId: body.id, site, name: `${body.name}: the shelf east of Tideglass reef` } };
  const why = pilot.race.start(m, { dev: true, view: o.view || undefined, craft: o.craft || undefined });
  if (!why && o.step && pilot.race.race) pilot.race.race.fixedDt = Math.max(0.005, Math.min(0.1, Number(o.step)));
  return why;
}
