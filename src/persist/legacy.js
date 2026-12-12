// A career from the old galaxy (removed: the Milky Way is the game's only galaxy) moved into the Milky Way. The pilot's
// record keeps what is the pilot's (credits, ships and their fit, cargo, rank and progress, the settings) and loses what
// pointed at the old galaxy's stars (their bookmarks, charts, visited marks, bounties, bonds and vouchers, and the
// missions that led there); the ship is docked at the Milky Way's own starting station. Pure but for the stores it's given.
import { newProfile } from '../flight/career.js';
import { stationIn, mw1Start } from '../space/ports.js';
import { MW1, MW1_SEED, WORLD_KEY } from '../space/world.js';

export const MOVED_NOTICE = 'Your career moved to the Milky Way';
const PILOT = 'terrarium.pilot', FLIGHT = 'terrarium.flight';
/** Whether a system id is the Milky Way's ('real:sol', 'mw1:cx.cy.cz.n'): the old galaxy's were 'cx.cy.cz.n' alone. */
export const isMwId = (id) => typeof id === 'string' && /^(real|mw1):/.test(id);

/** The port a moved career starts at: { system, port, name }, the Milky Way's starting station (ports.js mw1Start). */
export function startPort(space) {
  const star = mw1Start(MW1_SEED, space), stn = star && stationIn(MW1_SEED, star.id, space);
  return star && stn ? { system: star.id, port: stn.id, name: stn.name } : null;
}

/** The system ids a mission refers to: where it was signed, where it goes, where a bounty began. */
const missionSystems = (m) => [m.system, m.dest && m.dest.system, m.from && m.from.starId, m.to && m.to.starId].filter((x) => x !== undefined && x !== null);

/**
 * A record made whole in the Milky Way: everything keyed by, or pointing at, a system that isn't the Milky Way's dropped,
 * a ship stored at such a port (or a payment plan's issuer) put at `start` ({ system, port, name }, or a function that
 * gives it) instead. Idempotent: a record with nothing of the old galaxy's is left exactly as it is. Returns whether
 * anything was moved.
 */
export function moveProfile(p, start) {
  let moved = false;
  const keepKeys = (o) => { if (!o || typeof o !== 'object') return o; for (const k of Object.keys(o)) if (!isMwId(k)) { delete o[k]; moved = true; } return o; };
  const keepList = (a, id) => { if (!Array.isArray(a)) return a; const out = a.filter((x) => isMwId(id(x))); if (out.length !== a.length) moved = true; return out; };
  let at = null;
  const home = () => at || (at = typeof start === 'function' ? start() : start);
  if (p.visited) { keepKeys(p.visited); if (!Object.keys(p.visited).length) delete p.visited; } // (gone: filled in again from where the pilot is)
  if (p.carto) keepKeys(p.carto);
  if (p.wanted) keepKeys(p.wanted);
  if (p.bookmarks) p.bookmarks = keepList(p.bookmarks, (b) => b.sys);
  if (p.vouchers) p.vouchers = keepList(p.vouchers, (v) => v.system);
  if (p.bonds) p.bonds = keepList(p.bonds, (v) => v.system);
  if (Array.isArray(p.jumpLog)) p.jumpLog = keepList(p.jumpLog, (e) => (e && typeof e === 'object' ? e.id : e));
  if (p.missions) {
    // (a mission whose systems are all the Milky Way's carries on; the others go, and the cargo that was loaded for them)
    const gone = new Set(p.missions.filter((m) => !missionSystems(m).every(isMwId)).map((m) => m.id));
    if (gone.size) {
      moved = true;
      p.missions = p.missions.filter((m) => !gone.has(m.id));
      if (Array.isArray(p.cargo)) p.cargo = p.cargo.filter((c) => !gone.has(c.mission));
    }
  }
  if (Array.isArray(p.fleet)) {
    for (const s of p.fleet) if (s.at && !isMwId(s.at.system) && home()) { s.at = { ...home() }; moved = true; }
  }
  if (p.plan && p.plan.issuer && !isMwId(p.plan.issuer.system) && home()) { p.plan.issuer = { ...p.plan.issuer, ...home() }; moved = true; }
  return moved;
}

/**
 * Before the game loads: a career saved in the old galaxy (its keys unprefixed, 'terrarium.pilot' and 'terrarium.flight',
 * with no world key or 'legacy') is written under the Milky Way's keys, moved (moveProfile), with no flight, so it starts
 * docked at the starting station; the old keys are removed and the world key says the Milky Way. A Milky Way career is left
 * exactly as it is (a Milky Way one already there, with the world key unset, is kept and the old one left to be). Returns
 * whether a career was moved. `root`: the whole local store; `space`: data.space.
 */
export function moveLegacyCareer(root, space) {
  let world, oldPilot, oldFlight, mwPilot;
  try { world = root.getItem(WORLD_KEY); oldPilot = root.getItem(PILOT); oldFlight = root.getItem(FLIGHT); mwPilot = root.getItem('terrarium.mw1.pilot'); } catch { return false; }
  if (world === MW1 || (!oldPilot && !oldFlight)) { if (world === 'legacy') { try { root.setItem(WORLD_KEY, MW1); } catch { /* private window */ } } return false; }
  if (mwPilot && world !== 'legacy') return false; // (a Milky Way career, and the old one not the one in play: nothing is moved over it)
  try {
    if (mwPilot) { // (the old galaxy was the one in play: the Milky Way career it replaces is kept aside under its own keys)
      root.setItem('terrarium.mw1.pilot.replaced', mwPilot);
      const f = root.getItem('terrarium.mw1.flight'); if (f) root.setItem('terrarium.mw1.flight.replaced', f);
    }
    const old = {};
    try { Object.assign(old, JSON.parse(oldPilot)); } catch { /* no record to carry: a new pilot's */ }
    const profile = { ...newProfile(), ...(old.v === 1 ? old : {}) };
    moveProfile(profile, () => startPort(space));
    root.setItem('terrarium.mw1.pilot', JSON.stringify(profile));
    root.removeItem('terrarium.mw1.flight'); // (no flight carries: the ship starts docked at the Milky Way's station)
    root.removeItem(PILOT); root.removeItem(FLIGHT);
    root.setItem(WORLD_KEY, MW1);
    return true;
  } catch { return false; }
}

