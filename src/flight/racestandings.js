// Race standings per faction (docs/TODO.md, the racing hub's follow-ups: "standings per faction"): each faction keeps a league of the pilots who race at its
// venues, scored as the racing license scores a race (racecareer.js POINTS: 1 for a finish, 3 for a podium, 4 for a win). Your own line is what you have won at
// that faction's venues (profile.racing.factions[faction] = { races, wins, podiums, points }, kept by racemission.js finishRace for every race with a field,
// any discipline); the faction's own pilots are seeded by the faction (the same names every time) and race on as you do: each one's points are its start of
// the season and a share of a race's points for every race you have run there. Pure: no DOM.
import { POINTS, ensureRacing } from './racecareer.js';
import { strHash } from '../render/gfx.js';

const FIRST = ['Ilse', 'Corwin', 'Mae', 'Tobiah', 'Rhea', 'Anselm', 'Petra', 'Okon', 'Lio', 'Wren', 'Hadley', 'Suvi', 'Bram', 'Ines', 'Calder', 'Noor'];
const LAST = ['Vantongeren', 'Achebe', 'Lindqvist', 'Moreau', 'Halvorsen', 'Iwu', 'Castell', 'Brennan', 'Sato', 'Okonkwo', 'Ferreira', 'Dahl', 'Kovacs', 'Ruiz', 'Abara', 'Pryce'];
/** How many of a faction's own pilots its league lists. */
export const LEAGUE_N = 7;

const rng = (seed) => { let a = strHash(String(seed)) || 1; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

/** The points a result is worth (a DNF none). */
export const pointsFor = (place, dnf = false) => (dnf ? 0 : POINTS.finish + (place <= 3 ? POINTS.podium - POINTS.finish : 0) + (place === 1 ? POINTS.win - POINTS.podium : 0));

/** Your record with a faction's league, made if it isn't there. */
export function factionRecord(profile, faction) {
  const R = ensureRacing(profile);
  R.factions = R.factions || {};
  return R.factions[faction] || (R.factions[faction] = { races: 0, wins: 0, podiums: 0, points: 0 });
}

/** A race with a field is over at a faction's venue: counted in its league. res: { place, dnf }. Practice and a race with no faction count for nothing. Returns the points. */
export function noteStanding(profile, faction, res, practice = false) {
  if (!faction || practice) return 0;
  const F = factionRecord(profile, faction), pts = pointsFor(res.place, res.dnf);
  F.races += 1; F.points += pts;
  if (!res.dnf && res.place === 1) F.wins += 1;
  if (!res.dnf && res.place <= 3) F.podiums += 1;
  return pts;
}

/** A faction's own pilots: { name, base (points at the season's start), rate (points a race of yours) }, the same every time. */
export function factionPilots(faction) {
  const r = rng(`league:${faction}`), out = [], used = new Set();
  for (let i = 0; out.length < LEAGUE_N && i < 60; i++) {
    const n = `${FIRST[Math.floor(r() * FIRST.length)]} ${LAST[Math.floor(r() * LAST.length)]}`;
    if (used.has(n)) continue;
    used.add(n);
    out.push({ name: n, base: Math.round(2 + r() * 26), rate: 0.6 + r() * 2.4 });
  }
  return out;
}

/** The league table of a faction: rows sorted by points (most first) { pos, name, points, you }, your line among them; name: what the table is called. */
export function leagueOf(profile, faction, name = faction) {
  const F = profile ? factionRecord(profile, faction) : { races: 0, points: 0 };
  const rows = factionPilots(faction).map((p) => ({ name: p.name, points: p.base + Math.floor(p.rate * F.races), you: false }));
  rows.push({ name: 'YOU', points: F.points, you: true });
  rows.sort((a, b) => b.points - a.points || (a.you ? -1 : b.you ? 1 : 0));
  rows.forEach((q, i) => { q.pos = i + 1; });
  return { name: String(name).toUpperCase(), faction, rows, you: rows.find((q) => q.you), record: F };
}
/** Your place in a faction's league as a short line (e.g. "P3 OF 8, 14 PTS"). */
export const leagueLine = (L) => `P${L.you.pos} OF ${L.rows.length}, ${L.you.points} PTS`;
