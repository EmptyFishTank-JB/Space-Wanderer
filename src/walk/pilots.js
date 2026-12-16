// RACING PILOTS ON FOOT: the people of a racing venue who are drawn from the Blender-made sprite sets assets/sprites/pilot-m/ and pilot-f/ (src/render/spritechar.js: idle, walk, run and talk, eight yaws,
// five height bands) rather than the walk's built-from-parts people: racers standing about the bar and the lounge, a pit crew by the pad gate and the hall, and a few of that crew hurrying through the
// concourse on their rounds (a walker on a loop, src/walk/crowd.js; one at a run). They are people like the others (a name, a line or two, `person` and `look` for the walk's old way until the set has
// loaded), with `sprites: <set id>` for the walk renderer (src/walk/render.js alienCard), `runs` for a crew hurrying, and `talk` set by the pilot's TALK action when somebody speaks to them: the talk sheet.
// The same venue has the same racers (seeded). Pure: no DOM.
import { strHash } from '../render/gfx.js';
import { alienOf, describe, lookOf } from '../aliens/alien.js';
import { walkersFor, timing } from './crowd.js';

/** The sprite sets: the male and the female racing pilot. */
export const PILOT_SETS = ['pilot-m', 'pilot-f'];
/** The faces' names, to match the figure drawn (the set's own: the person's `look` is only the walk's old way, until the sheets are loaded). */
const NAMES = {
  'pilot-m': ['Dov', 'Kit', 'Teo', 'Rafe', 'Bram', 'Pell', 'Ivo', 'Nils', 'Wim', 'Gil'],
  'pilot-f': ['Vesna', 'Mara', 'Juno', 'Sana', 'Esme', 'Oona', 'Hana', 'Yara', 'Cass', 'Lior'],
};
const SURNAMES = ['Okafor', 'Marsh', 'Sundqvist', 'Quist', 'Ferro', 'Adeyemi', 'Hollis', 'Varela', 'Brandt', 'Osei', 'Lindqvist', 'Moreau'];
const LINES = {
  racer: [
    'The line through the second bend is wider than it looks. Everybody finds that out once.',
    'I don\'t drink before a race. After, I drink for everybody who didn\'t finish.',
    'The boost is for the straights. The skids are for the grid. The rest is nerve.',
    'You can feel a tube in your stomach before you see it. The walls become the floor.',
    'Watch the rival who is quiet on the grid. That one has a plan.',
    'Ever driven the Noodle? I came out of the corkscrew and forgot which way was up.',
  ],
  crew: [
    'Skids down, pads checked, nacelles dried. She\'s ready, whoever drives her.',
    'Salt, dust, tube grease. Three kinds of dirt and I clean all of them.',
    'Don\'t stand under a racer on its skids. They sit low, but they are not light.',
    'The boost leaves a smell. After a few years you can tell a good run by it.',
    'Whoever finishes, the crew gets the bill for the hull plates.',
    'We run the pads between heats. If the lights go red, get off the apron.',
  ],
};

/** The set a seed draws: 'pilot-m' or 'pilot-f'. */
export const setFor = (seed, k = 0) => PILOT_SETS[strHash(`${seed}:pilot:${k}`) % PILOT_SETS.length];

/**
 * A person of the racing venue on foot, as an NPC record of the walk (the stand-about kind: room, at, facing, yaw). role: 'racer' or 'crew'. venue: the place's name. opts: { room, at: [x, y], facing, yaw, faction,
 * id (a seed's key) }. Their face (`look`, `person`) is the walk's own people's, for the moment before the sheets are loaded; `sprites` is the set.
 */
export function pilotPerson(seed, role, k, venue, opts) {
  const set = setFor(seed, k), h = strHash(`${seed}:${role}:${k}`);
  const ind = alienOf(h, { species: 'human', faction: opts.faction || null, role: role === 'racer' ? 'pilot' : 'mechanic' });
  const first = NAMES[set][h % NAMES[set].length], last = SURNAMES[(h >>> 4) % SURNAMES.length], d = describe(ind);
  const lines = LINES[role === 'racer' ? 'racer' : 'crew'];
  return {
    id: `${role}-${k}`, role: role === 'racer' ? 'racer' : 'pit crew', room: opts.room, at: [opts.at[0], opts.at[1], 0], facing: opts.facing || 1, ...(opts.yaw != null ? { yaw: opts.yaw } : {}),
    name: `${first} ${last}`, sub: role === 'racer' ? `Racer · ${venue}` : `Pit crew · ${venue}`, info: d.info.replace(/^[^·]+· /, ''),
    lines: [lines[h % lines.length], lines[(h >>> 3) % lines.length]].filter((x, i, a) => a.indexOf(x) === i), look: lookOf(ind), person: ind, sprites: set,
  };
}

/**
 * The crew who walk the concourse hurrying about: n pit crew on loops of their own through the hall (crowd.js's walkers, their own speed: one in two at a run), as NPC records with their sprite set.
 */
export function pilotWalkers(station, seed, n = 2) {
  const out = walkersFor(station, `${seed}:pit`, n, (k) => lookOf(alienOf(strHash(`${seed}:pitlook:${k}`), { species: 'human' })), (k) => `${NAMES['pilot-m'][k % 10]}`, (k) => {
    const a = alienOf(strHash(`${seed}:${station.id}:pitcrew:${k}`), { species: 'human', role: 'mechanic' });
    return { ...a, look: lookOf(a) };
  });
  return out.map((q, i) => asPilotCrew({ ...q, id: `pit-${i}`, role: 'walker' }, `${seed}:${station.id}`, i, station.name));
}

/**
 * A walker already on a loop of its own (crowd.js's, or the moon pool's round the quay) made one of the venue's pit crew: its set, its name and lines, its pace (`runs`: a crew hurrying, at a run) and the loop's
 * timing made again for that pace. Returns the walker. k: which of the venue's crew it is.
 */
export function asPilotCrew(q, seed, k, venue, runs = k % 2 === 1) {
  const set = setFor(seed, 20 + k), h = strHash(`${seed}:pit:${k}`);
  const first = NAMES[set][h % NAMES[set].length], last = SURNAMES[(h >>> 4) % SURNAMES.length], speed = runs ? 2.7 : q.speed, legs = timing(q.route, speed);
  return Object.assign(q, { name: `${first} ${last}`, sub: `Pit crew · ${venue}`, lines: [LINES.crew[h % LINES.crew.length], LINES.crew[(h >>> 3) % LINES.crew.length]], speed, legs, cycle: legs.length ? legs[legs.length - 1].t1 : 1, sprites: set, runs, alien: null });
}

/** Whether a person is drawn from a sprite set (and which). */
export const spriteOf = (q) => (q && q.sprites) || null;
