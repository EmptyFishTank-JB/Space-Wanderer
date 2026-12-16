// The racing career: what the racing hub (src/flight/racinghub.js) shows and what is kept in the save with the rest of the career (profile.racing), apart from the best times themselves,
// which stay where race.js recordBest has always put them (profile.raceBest[trackId] = { total, splits, lap, name }) so nothing that reads them has to change.
//   profile.racing = { v, entered, finished, wins, podiums, dnf, trials (time trials finished), earnings (prizes, cr), fees (entries paid, cr), distance (m raced to the line),
//                      points (license points), best: { circuit|p2p|built: { place, track, name } } (the best place per kind), craft: { [id]: races }, tracks: { [trackId]: TrackRecord } }
//   TrackRecord = { id, name, kind ('circuit' | 'p2p' | 'built' | 'tube'), discipline ('ground' | 'built' | 'tube' | ...), venue (the settlement's name), length (m), laps, hazard ('lava' | 'chasm' | null),
//                   runs, wins, podiums, medals: { gold, silver, bronze }, bestPlace, shape (src/flight/trackshape.js) }
// A career from before it (a profile with raceBest and no racing) is migrated once: every best time is a finished race on that track. Pure: no DOM.
import { shapeOf } from './trackshape.js';

export const RACING_V = 1;
/**
 * The racing license. Points come from the races you finish (not time trials): 1 for a finish, 3 for a podium, 4 for a win. Each level unlocks a harder kind of event; the board and the
 * racing hub both refuse an event above your level (pilot.js accept). Level 3 is held back for the coming disciplines (gas giant, water, orbital: the hub's DISCIPLINES page).
 */
export const LICENSES = [
  { level: 0, id: 'rookie', name: 'ROOKIE', points: 0, unlocks: 'CIRCUITS AND TIME TRIALS' },
  { level: 1, id: 'club', name: 'CLUB', points: 3, unlocks: 'POINT-TO-POINT RUNS' },
  { level: 2, id: 'pro', name: 'PRO', points: 10, unlocks: 'BUILT RACEWAYS' },
  { level: 3, id: 'elite', name: 'ELITE', points: 24, unlocks: 'THE COMING DISCIPLINES' },
];
export const POINTS = { finish: 1, podium: 3, win: 4 };
/** The disciplines and what event kinds they have (a `discipline` field on events and tracks: the hub's DISCIPLINES page lists the rest as coming). */
export const DISCIPLINE_OF = { circuit: 'ground', p2p: 'ground', trial: 'ground', built: 'built', tube: 'tube' };
/** Testing switch: every race open whatever the license, and no entry fee (the prizes still follow the event's own fee). Set false to bring licenses and fees back. */
export let RACES_OPEN = true;
/** Turn the testing switch (the rules' own tests turn it off). */
export const setRacesOpen = (v) => { RACES_OPEN = !!v; };
/** The entry an event charges now (0 while RACES_OPEN). */
export const entryFee = (m) => (RACES_OPEN ? 0 : (m && m.fee) || 0);
/** The license level an event kind asks for. */
export const LEVEL_OF = { circuit: 0, trial: 0, p2p: 1, built: 2, tube: 0 };

const newRacing = () => ({ v: RACING_V, entered: 0, finished: 0, wins: 0, podiums: 0, dnf: 0, trials: 0, earnings: 0, fees: 0, distance: 0, points: 0, best: {}, craft: {}, tracks: {} });

/** A track id's kind ('circuit:...', 'p2p:...', 'built:...'). */
export const kindOfId = (id) => { const k = String(id).split(':')[0]; return k === 'p2p' || k === 'built' || k === 'tube' ? k : 'circuit'; };
/** The kind of a live track. */
export const kindOfTrack = (tr) => (tr.built ? 'built' : tr.tube ? 'tube' : tr.kind === 'circuit' ? 'circuit' : 'p2p');

/** The license level for a number of points. */
export function levelFor(points) {
  let l = 0;
  for (const L of LICENSES) if (points >= L.points) l = L.level;
  return l;
}
/** Where you stand: { level, license, next (the license after, or null), toNext (points to it), points, into (0..1 of the way from this level to the next) }. */
export function licenseOf(profile) {
  const R = profile && profile.racing ? profile.racing : newRacing(), level = levelFor(R.points || 0), cur = LICENSES[level], next = LICENSES[level + 1] || null;
  return { level, license: cur, next, toNext: next ? next.points - (R.points || 0) : 0, points: R.points || 0, into: next ? (R.points - cur.points) / (next.points - cur.points) : 1 };
}
/** The license level an event asks for (its own `license` if it has one, else by its variant). */
export const levelOfEvent = (m) => (m && m.license != null ? m.license : LEVEL_OF[m && (m.variant || (m.track && m.track.kind))] ?? 0);
/** Why you may not enter an event, or null: the license it asks for. */
export function licenseWhy(profile, m) {
  const need = levelOfEvent(m), have = licenseOf(profile).level;
  return !RACES_OPEN && need > have ? `Needs a ${LICENSES[need].name} racing license` : null;
}

/**
 * The racing record on a profile, made if it isn't there, and kept whole: any best time in raceBest with no track record gets one (an older career, or a time kept by code that doesn't know the
 * record); on a new record the career's counts come from those times (each one a finished race). Idempotent.
 */
export function ensureRacing(profile) {
  const fresh = !profile.racing || typeof profile.racing !== 'object';
  const R = fresh ? (profile.racing = newRacing()) : profile.racing, migrating = fresh || !R.migrated;
  for (const k of Object.keys(newRacing())) if (R[k] == null) R[k] = newRacing()[k];
  for (const [id, b] of Object.entries(profile.raceBest || {})) {
    if (R.tracks[id]) continue;
    const kind = kindOfId(id);
    R.tracks[id] = { id, name: b.name || id, kind, discipline: DISCIPLINE_OF[kind] || 'ground', venue: null, length: null, laps: null, hazard: null, runs: migrating ? 1 : 0, wins: 0, podiums: 0, medals: { gold: 0, silver: 0, bronze: 0 }, bestPlace: null, shape: null };
    if (migrating) { R.finished += 1; R.entered += 1; R.points += POINTS.finish; }
  }
  R.migrated = true;
  R.points = Math.max(R.points, 0);
  return R;
}

/** The record of a track, made if it isn't there. */
function trackRecord(R, track, venue) {
  const kind = kindOfTrack(track);
  const t = R.tracks[track.id] || (R.tracks[track.id] = { id: track.id, name: track.name, kind, discipline: DISCIPLINE_OF[kind] || 'ground', venue: null, length: null, laps: null, hazard: null, runs: 0, wins: 0, podiums: 0, medals: { gold: 0, silver: 0, bronze: 0 }, bestPlace: null, shape: null });
  t.name = track.name || t.name; t.kind = kind; t.discipline = track.discipline || DISCIPLINE_OF[kind] || 'ground';
  if (venue) t.venue = venue;
  t.length = Math.round(track.length || t.length || 0); t.laps = track.laps || t.laps; t.hazard = track.hazardKind || t.hazard || null;
  if (!t.shape) { try { t.shape = shapeOf(track, 48); } catch { t.shape = null; } }
  return t;
}

/**
 * A race is over: count it. m: the mission (null for a developer's), race: the finished Race (race.js), res: { place, prize, dnf }. Time trials (practice) count as trials and as a run of the
 * track, not as an entry. Returns { points (earned), level (now), promoted (the new license, or null) }.
 */
export function noteRace(profile, m, race, res) {
  const R = ensureRacing(profile), was = licenseOf(profile).level;
  const practice = !!(m ? m.practice || m.variant === 'trial' : race.practice), tr = race.track;
  const t = trackRecord(R, tr, m && m.issuer ? m.issuer.name : null);
  const craft = race.player && race.player.craft;
  if (craft) R.craft[craft] = (R.craft[craft] || 0) + 1;
  let pts = 0;
  if (!res.dnf) {
    t.runs += 1;
    R.distance += Math.round((tr.length || 0) * (tr.kind === 'circuit' ? race.laps || tr.laps || 1 : 1));
    if (practice) R.trials += 1;
  }
  if (!practice) {
    R.entered += 1; R.fees += (m && (m.paid ?? m.fee)) || 0;
    if (res.dnf) R.dnf += 1;
    else {
      R.finished += 1; R.earnings += res.prize || 0;
      const place = res.place || 99;
      pts = POINTS.finish + (place <= 3 ? POINTS.podium - POINTS.finish : 0) + (place === 1 ? POINTS.win - POINTS.podium : 0);
      if (place === 1) { R.wins += 1; t.wins += 1; t.medals.gold += 1; } else if (place <= 3) { t.medals[place === 2 ? 'silver' : 'bronze'] += 1; }
      if (place <= 3) { R.podiums += 1; t.podiums += 1; }
      t.bestPlace = t.bestPlace == null ? place : Math.min(t.bestPlace, place);
      const b = R.best[t.kind];
      if (!b || place < b.place) R.best[t.kind] = { place, track: t.id, name: t.name };
      R.points += pts;
    }
  }
  const level = licenseOf(profile).level;
  return { points: pts, level, promoted: level > was ? LICENSES[level] : null };
}
/** Pulled out of a paid race: it was entered and not finished; the entry is gone. */
export function noteAbandon(profile, m) {
  if (!m || m.practice || m.variant === 'trial') return;
  const R = ensureRacing(profile);
  R.entered += 1; R.dnf += 1; R.fees += m.paid ?? m.fee ?? 0;
}

/** Whole career lines for the CAREER page: [[label, value]]. */
export function careerLines(profile) {
  const R = ensureRacing(profile), pct = R.entered ? Math.round((R.wins / R.entered) * 100) : 0;
  return [
    ['RACES ENTERED', String(R.entered)], ['FINISHED', String(R.finished)], ['WINS', `${R.wins}${R.entered ? ` (${pct}%)` : ''}`], ['PODIUMS', String(R.podiums)], ['DID NOT FINISH', String(R.dnf)],
    ['TIME TRIALS', String(R.trials)], ['PRIZE MONEY', `${R.earnings.toLocaleString('en-US')} CR`], ['ENTRY FEES', `${R.fees.toLocaleString('en-US')} CR`],
    ['DISTANCE RACED', `${(R.distance / 1000).toFixed(1)} KM`],
  ];
}
