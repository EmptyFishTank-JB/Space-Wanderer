// Crew to hire: engineers, gunners and navigators looking for a berth, a few
// at each station's lounge each day, each with a skill, a fee to sign on and a
// share of what you earn after. Aboard, each does their job: an engineer mends
// the hull in flight (up to a point), a gunner lays the guns so they hit
// harder, a navigator resolves the scanner's signals faster and finds a little
// fuel on every jump. A ship takes as many as it has berths for (the survey
// ship three, the Courser one, in its cabin; the Kestrel none); the rest wait
// aboard the survey ship, and are still paid their share. Some are of the
// other peoples (src/aliens/): their own names and looks, their pitch in their
// own dialect. Pure: no DOM.
import { hash, strHash } from '../render/gfx.js';
import { alienOf, lookOf, SPECIES } from '../aliens/alien.js';
import { say } from '../aliens/speech.js';

export const CREW_ROLES = {
  engineer: { name: 'Engineer', text: 'Mends the hull in flight, a little at a time, up to most of it.' },
  gunner: { name: 'Gunner', text: 'Lays the guns: every shot hits harder.' },
  navigator: { name: 'Navigator', text: 'Works the scanner and plots the jumps: signals resolve faster, jumps take less fuel.' },
};
export const ROLE_IDS = Object.keys(CREW_ROLES);
export const SKILLS = ['Green', 'Able', 'Seasoned', 'Veteran'];
/** How many you can have signed on at once, and how many each ship has berths for. */
export const MAX_CREW = 3;
export const BERTHS = { survey: 3, courser: 1, kestrel: 0, linnet: 0 };
/** The board changes once a day (mission time, s). */
export const CREW_DAY = 86400;

const FIRST = ['Abel', 'Brin', 'Corra', 'Dane', 'Elin', 'Faro', 'Greta', 'Hal', 'Isa', 'Jory', 'Kesh', 'Lena', 'Milo', 'Nadia', 'Orrin', 'Petra', 'Quill', 'Rosa', 'Soren', 'Tamsin', 'Ulla', 'Vero'];
const LAST = ['Achterberg', 'Brandt', 'Castell', 'Dray', 'Ekwueme', 'Fairweather', 'Galloway', 'Hollis', 'Ivers', 'Kade', 'Lindgren', 'Moss', 'Navarro', 'Okafor', 'Pryce', 'Quintero', 'Rook', 'Sandoval', 'Thorne', 'Varga'];
const SKINS = [[236, 196, 164], [214, 170, 136], [190, 140, 104], [160, 112, 80], [124, 84, 58], [92, 62, 44]];
const HAIRS = [[30, 24, 20], [64, 46, 38], [120, 80, 50], [190, 150, 90], [150, 150, 150], [210, 200, 190]];
const COLORS = { engineer: [200, 130, 50], gunner: [150, 60, 56], navigator: [60, 110, 160] };
const PITCH = {
  engineer: ['I can keep a hull together with tape and swearing. Mostly the tape.', 'Give me a spanner and a quiet hour and your plates will thank you.'],
  gunner: ['Point us at something and I\'ll make it stop shooting.', 'I\'ve laid guns on worse ships than yours. Probably.'],
  navigator: ['I read a scanner like a book. A short one, but still.', 'Every jump I plot is a little shorter on fuel than yours would be.'],
};

/** What signing on costs, and the share (percent of what you earn) they take after: by skill (0..3). */
export const feeOf = (skill) => 2000 + skill * 3000;
export const shareOf = (skill) => 4 + skill * 2;

/** The day's crew board at a port: three looking for a berth, each { id, name, role, roleName, skill, skillName, fee, share, look, lines }. */
export function crewBoard(seed, portId, mt) {
  const day = Math.floor(mt / CREW_DAY), h0 = strHash(`${seed}:${portId}:crew:${day}`);
  return [0, 1, 2].map((i) => {
    const h = h0 + i * 104729, role = ROLE_IDS[(Math.floor(hash(h, 1) * 3) + i) % 3];
    const skill = Math.min(3, Math.floor(hash(h, 2) ** 1.6 * 4));
    const name = `${FIRST[Math.floor(hash(h, 3) * FIRST.length)]} ${LAST[Math.floor(hash(h, 4) * LAST.length)]}`;
    const fee = feeOf(skill), share = shareOf(skill), roleName = CREW_ROLES[role].name, skillName = SKILLS[skill];
    const lines = [...PITCH[role], `${skillName} ${roleName.toLowerCase()}. ${fee.toLocaleString('en-US')} cr to sign on, ${share}% of what you make after. The crew board's in the lounge.`];
    const c = {
      id: `crew-${h.toString(36)}`, name, role, roleName, skill, skillName, fee, share,
      look: { skin: SKINS[Math.floor(hash(h, 5) * SKINS.length)], hair: HAIRS[Math.floor(hash(h, 6) * HAIRS.length)], top: COLORS[role], bottom: [50, 52, 60], shoes: [40, 36, 32] },
      lines,
    };
    // four in ten of another people: their own name and look, and the pitch in their own dialect
    if (hash(h, 30) < 0.4) {
      const a = alienOf(strHash(`${h}:alien`), { role: 'crew' });
      Object.assign(c, { name: a.name, alien: a, person: a, look: lookOf(a), species: SPECIES[a.species].name, lines: lines.map((l, k) => say(a.dialect, l, a.seed, k)) });
    } else {
      // a person, with a profile as full as theirs
      const a = alienOf(strHash(`${h}:human`), { species: 'human', role: 'crew' });
      Object.assign(c, { name: a.name, person: a, look: lookOf(a), lines: lines.map((l, k) => say(a.dialect, l, a.seed, k)) });
    }
    return c;
  });
}

/** Sign someone on: paid for, and with you from now. A message. */
export function hire(p, cand) {
  p.crew = p.crew || [];
  if (p.crew.some((c) => c.id === cand.id)) return `${cand.name} is already with you`;
  if (p.crew.length >= MAX_CREW) return `A full crew already (${MAX_CREW}): let someone go first`;
  if (p.credits < cand.fee) return 'Not enough credits';
  p.credits -= cand.fee;
  const { lines, ...rec } = cand;
  p.crew.push({ ...rec, since: p.earned || 0 });
  return `Signed on: ${cand.name}, ${cand.skillName.toLowerCase()} ${cand.roleName.toLowerCase()}, for ${cand.fee.toLocaleString('en-US')} cr and ${cand.share}%`;
}
/** Let someone go. A message. */
export function dismiss(p, id) {
  const c = (p.crew || []).find((x) => x.id === id);
  if (!c) return 'Nobody by that name aboard';
  p.crew = p.crew.filter((x) => x !== c);
  return `${c.name} has left the crew`;
}
/** Who's aboard the ship of this type: as many as it has berths for, first signed first. */
export const aboard = (p, typeId) => (p.crew || []).slice(0, BERTHS[typeId] ?? 0);

/**
 * What a crew does for the ship: { mend (hull a second, in flight), mendTo (the hull it'll mend to),
 * dmg (× the guns' damage), scan (× how fast the scanner resolves), jumpFuel (× a jump's fuel) }.
 */
export function crewEffects(list = []) {
  const fx = { mend: 0, mendTo: 0, dmg: 1, scan: 1, jumpFuel: 1 };
  for (const c of list) {
    const s = c.skill || 0;
    if (c.role === 'engineer') { fx.mend += 0.0004 + 0.0003 * s; fx.mendTo = Math.max(fx.mendTo, 0.6 + 0.08 * s); }
    else if (c.role === 'gunner') fx.dmg *= 1.06 + 0.04 * s;
    else if (c.role === 'navigator') { fx.scan *= 1.15 + 0.15 * s; fx.jumpFuel *= 0.97 - 0.02 * s; }
  }
  return fx;
}
/** The crew's share of an amount earned: { cut, net } (every one signed on takes theirs, aboard or waiting). */
export function takeShare(list = [], cr) {
  if (!(cr > 0)) return { cut: 0, net: cr };
  const cut = Math.round((cr * list.reduce((a, c) => a + (c.share || 0), 0)) / 100);
  return { cut, net: cr - cut };
}
