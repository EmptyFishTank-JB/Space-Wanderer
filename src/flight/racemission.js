// The race mission's life, apart from the flying: the board's entry, paying to enter, the result, the purse, the best
// times, and what happens to an entry that is never raced. Pure (a profile in, a profile changed): src/ui/pilot-race.js
// calls these, and the tests do. A race mission on a board (src/flight/missions.js raceWork) is { kind: 'race', variant:
// 'circuit' | 'p2p' | 'trial', fee, prizes: [1st, 2nd, 3rd], track: the spec trackFromSpec turns into a track }.
import { pay, spend, adjustStanding, MAX_MISSIONS } from './career.js';
import { prizeFor, recordBest } from './race.js';
import { ensureRacing, noteRace, noteAbandon, entryFee } from './racecareer.js';
import { noteStanding } from './racestandings.js';

/** Why a race can't be entered now, or null. */
export function whyNot(profile, m) {
  if (m.practice || m.variant === 'trial') return null;
  if ((profile.missions || []).some((x) => x.kind === 'race' && x.stage === 'racing')) return 'You are in a race already';
  if ((profile.missions || []).length >= MAX_MISSIONS) return `You can carry ${MAX_MISSIONS} at a time`;
  if (profile.credits < entryFee(m)) return `The entry is ${entryFee(m).toLocaleString('en-US')} CR: not enough credits`;
  return null;
}
/**
 * Enter a race: the fee paid, the mission kept while it is run (stage 'racing'; a time trial is free and keeps nothing).
 * Returns { ok, why?, mission? }.
 */
export function enterRace(profile, m) {
  const why = whyNot(profile, m);
  if (why) return { ok: false, why };
  if (m.practice || m.variant === 'trial') return { ok: true, mission: null };
  spend(profile, entryFee(m));
  const mission = { ...m, stage: 'racing', paid: entryFee(m) };
  (profile.missions = profile.missions || []).push(mission);
  return { ok: true, mission };
}
/**
 * The race is over: the place, the purse paid at once (first, second and third place win), the standing with the venue's
 * faction moved a little, the best time kept, the entry taken off the board. race: the finished Race (race.js).
 * Returns { place, prize, record, lapRecord, dnf }.
 */
export function finishRace(profile, m, race) {
  const res = race.result || {};
  const practice = !!(m ? m.practice || m.variant === 'trial' : race.practice);
  const place = res.place || race.player.place, dnf = !!res.dnf;
  const prize = !dnf && m && !practice ? prizeFor(place, m.fee, false) : 0;
  let rec = { record: false, lapRecord: false };
  ensureRacing(profile); // (the best times kept so far become track records before this one is kept: an older career's are counted once)
  if (!dnf) rec = recordBest(profile, race);
  if (prize > 0) { pay(profile, prize); profile.done = (profile.done || 0) + 1; }
  if (m && !practice && m.issuer && prize > 0) adjustStanding(profile, m.issuer.faction, m.stand || 2);
  if (m) profile.missions = (profile.missions || []).filter((x) => x.id !== m.id);
  const car = noteRace(profile, m, race, { place, prize, dnf }); // (the racing career: src/flight/racecareer.js, shown on the racing hub's CAREER page)
  if (m && m.issuer) noteStanding(profile, m.issuer.faction, { place, dnf }, practice); // (the venue's faction's league: src/flight/racestandings.js)
  race.result = { ...res, place, prize, record: rec.record, lapRecord: rec.lapRecord, dnf, license: car.promoted ? car.promoted.name : null };
  return race.result;
}
/** Pulled out of a race: the entry fee is gone, the entry off the board. */
export function abandonRace(profile, m) {
  noteAbandon(profile, m);
  if (m) profile.missions = (profile.missions || []).filter((x) => x.id !== m.id);
  return { forfeit: m ? m.paid || 0 : 0 };
}
/** A race entry still on the books with no race running (the game closed in the middle of it): given back, its fee too. Returns the credits refunded. */
export function refundStale(profile) {
  let back = 0;
  for (const m of [...(profile.missions || [])]) if (m.kind === 'race' && m.stage === 'racing') { back += m.paid || 0; profile.missions = profile.missions.filter((x) => x !== m); }
  if (back > 0) pay(profile, back), (profile.earned -= back); // (money back, not money earned)
  return back;
}
