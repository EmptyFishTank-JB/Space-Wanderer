// A station's concourse, in the 3D layout's own form so the walk can walk it:
// the pad gate where the gangway from your pad comes in, the long concourse
// hall, the contracts office with its terminals, the outfitter, the market
// with its stall, a bar, and a lounge, all on one deck. Its people: a
// bartender, a clerk, the outfitter, the stallholder and travelers waiting on
// their ships stand about, each with a line or two (some of them not human:
// each station sees two or three of the other peoples most, src/aliens/);
// others walk the hall and
// go in and out of its rooms (src/walk/crowd.js); and in the lounge, crew
// looking for a berth (whoever the day's crew board has: src/flight/crew.js).
// The same station always has the same names on the doors and the same faces.
// Pure: no DOM.
import { hash, strHash } from '../render/gfx.js';
import { factionName } from '../space/ports.js';
import { walkersFor } from './crowd.js';
import { alienOf, describe, speciesMix, fromMix, lookOf, SPECIES } from '../aliens/alien.js';
import { say } from '../aliens/speech.js';
import { pilotPerson, pilotWalkers } from './pilots.js';

const SKINS = [[236, 196, 164], [214, 170, 136], [190, 140, 104], [160, 112, 80], [124, 84, 58], [92, 62, 44]];
const HAIRS = [[30, 24, 20], [64, 46, 38], [120, 80, 50], [190, 150, 90], [150, 150, 150], [210, 200, 190], [140, 50, 40]];
const TOPS = [[170, 60, 60], [60, 110, 170], [200, 170, 70], [90, 150, 100], [140, 90, 160], [210, 210, 210], [60, 60, 70], [190, 110, 60], [90, 130, 140]];
const BOTTOMS = [[50, 52, 60], [70, 60, 50], [40, 60, 90], [90, 90, 96], [30, 30, 34], [110, 96, 70]];
const FIRST = ['Ada', 'Bram', 'Cass', 'Dov', 'Esme', 'Fen', 'Gil', 'Hana', 'Ivo', 'Juno', 'Kit', 'Lior', 'Mara', 'Nils', 'Oona', 'Pell', 'Rafe', 'Sana', 'Teo', 'Vesna', 'Wim', 'Yara'];
const BARS = ['The Slow Orbit', 'The Long Drop', 'The Lantern Room', 'The Dry Dock', 'The Second Sun', 'The Last Light'];
const LINES = {
  bartender: ['What\'ll it be? The house brew is algae, but it\'s honest algae.', 'Pilots come through here from all over. Most of them don\'t tip.', 'If you want work, the contracts office is across the hall.'],
  clerk: ['The board changes every few hours. Take what pays.', 'Couriers do best between here and the settlement. Short hops, steady money.', 'Bounties are paid at any port in the system where you earned them.'],
  outfitter: ['A wider fuel scoop pays for itself on the long runs.', 'Beam lasers are lovely until your capacitor runs dry. Mind it.', 'A prismatic shield has saved more pilots than I can count.'],
  stallholder: ['Buy where it\'s made, sell where it\'s wanted. That\'s the whole trade.', 'The stall\'s got the station\'s whole market behind it. Have a look.', 'Prices move every day. Today\'s are on the board.'],
  medic: ['Sit down, let me look at you. Hm. Space suits you less than you think.', 'Most of what I patch is pilots who tried to land without the computer.', 'If you\'re going somewhere rough, take a medkit. I\'ve a few to spare.'],
  traveler: ['Waiting on a berth out. Three days now.', 'They say the pirates are bolder past the inhabited stars.', 'I came for the view of the gas giant. It did not disappoint.', 'My ship\'s on pad two. Or it was this morning.', 'Ever skimmed a star? The heat stays with you.', 'The docking computer flies better than I do, and I don\'t mind saying so.'],
};

/**
 * The concourse of a station, as a layout: { name, decks, rooms, doors, npcs, ... }.
 * crew: who's looking for a berth today ([{ id, name, role, skill, look, lines }], from the crew board), in the lounge.
 */
export function concourseLayout(station, seed = 0, { crew = [] } = {}) {
  const h = strHash(`${seed}:${station.id}:concourse`);
  const r = (k) => hash(h, k);
  const bar = BARS[Math.floor(r(1) * BARS.length)];
  const owner = factionName(station.faction);
  const room = (id, x, y, axis, origin, name, info, role = 'station') => ({ id, deck: 'concourse', x, y, axis, origin, name, info, role, new: true });
  const rooms = [
    room('cc_gate', [0, 8], [0, 6], '-y', 6, 'Pad gate', `Where the gangway from the pads comes in. A screen lists the ships on the pads of ${station.name}.`, 'dock'),
    room('cc_hall', [8, 56], [-2, 8], '+x', 8, `${station.name} concourse`, `The long hall of ${station.name}, run by the ${owner}. Benches, screens, and people waiting on their ships.`, 'concourse'),
    room('cc_board', [14, 24], [8, 15], '-x', 24, 'Contracts office', 'Terminals with the station\'s work on them: couriers, passages, surveys, salvage, samples.', 'office'),
    room('cc_outfit', [30, 40], [8, 15], '-x', 40, 'Outfitter', 'Weapons, shields, capacitors and fuel scoops, fitted while you wait.', 'workshop'),
    room('cc_market', [44, 54], [8, 15], '-x', 54, 'Market', `A stall with the station's market behind it: what ${station.name} makes, what it wants, and the day's prices.`, 'office'),
    room('cc_bar', [14, 28], [-11, -2], '+x', 14, bar, 'Low lights, a long counter, and a window onto nothing in particular.', 'bar'),
    room('cc_lounge', [32, 54], [-11, -2], '+x', 32, 'Travelers\' lounge', 'Tables and benches for those with time to kill between ships.', 'lounge'),
    room('cc_view', [56, 68], [-6, 12], '-y', 12, 'Bay gallery', `A gallery of glass high on the hangar's back wall: the docking bay below and all round, pads on every face of it, the ships coming in down the tunnel.`, 'gallery'),
    room('cc_med', [24, 30], [8, 15], '-x', 30, 'Infirmary', 'Two beds, a cabinet of everything, and a medic who has seen worse.', 'medical'),
    room('cc_service', [28, 32], [-11, -2], '+x', 28, 'Service lock', 'A plain door marked STAFF ONLY, and past it a narrow lock into the station\'s restricted decks.', 'service'),
  ];
  // the gallery's far wall is glass, looking down the hangar (pilot.js puts the concourse behind its back wall, half way up)
  const panes = [{ id: 'cc_bay_glass', room: 'cc_view', side: 'x1', s: [0.6, 17.4], z: [0.5, 4.0], rail: true, name: 'The bay window', info: `The docking bay of ${station.name}, from its back wall: every face of it a floor, pads all round.` }];
  const doors = [[['cc_gate', 'cc_hall'], [8, 3, 0]], [['cc_board', 'cc_hall'], [19, 8, 0]], [['cc_outfit', 'cc_hall'], [35, 8, 0]], [['cc_market', 'cc_hall'], [49, 8, 0]], [['cc_bar', 'cc_hall'], [21, -2, 0]], [['cc_lounge', 'cc_hall'], [43, -2, 0]], [['cc_view', 'cc_hall'], [56, 3, 0]], [['cc_med', 'cc_hall'], [27, 8, 0]], [['cc_service', 'cc_hall'], [30, -2, 0]]].map(([between, at]) => ({ between, at }));
  // the people, each in a place of their own
  let n = 0;
  // the peoples this station sees most, and how many of its people aren't human
  const mix = speciesMix(h), alienShare = 0.3 + r(90) * 0.25;
  const STAFF = { bartender: 'trader', clerk: 'broker', outfitter: 'engineer', stallholder: 'trader', medic: 'medic' };
  /** One of the other peoples in a part: their own lines, or the part's in their own dialect. */
  const alienAs = (role, rm, x, y, facing, k) => {
    const ind = alienOf(strHash(`${h}:alien:${k}`), { species: fromMix(mix, r(k + 5)), role: STAFF[role] || null }), d = describe(ind), staff = role !== 'traveler';
    return { role, room: rm, at: [x, y, 0], facing, name: staff ? `${ind.name}, the ${role}` : ind.name, sub: staff ? `${role[0].toUpperCase()}${role.slice(1)} · ${SPECIES[ind.species].name}` : d.sub, info: staff ? d.info.replace(/^[^·]+· /, '') : d.info, lines: staff ? LINES[role].map((l, i) => say(ind.dialect, l, ind.seed, i)) : ind.lines, look: lookOf(ind), alien: ind, person: ind };
  };
  const HUMAN_STAFF = { bartender: 'trader', clerk: 'clerk', outfitter: 'mechanic', stallholder: 'trader', medic: 'medic' };
  /** A person in a part: of the station's owners (in its colors) if they work here, their own faction if they're passing through. */
  const humanAs = (role, rm, x, y, facing, k) => {
    const staff = role !== 'traveler', ind = alienOf(strHash(`${h}:human:${k}`), { species: 'human', faction: staff ? station.faction : null, role: staff ? HUMAN_STAFF[role] : 'traveler' }), d = describe(ind);
    return { role, room: rm, at: [x, y, 0], facing, name: staff ? `${ind.name.split(' ')[0]}, the ${role}` : ind.name, sub: staff ? `${role[0].toUpperCase()}${role.slice(1)} · ${owner}` : d.sub, info: staff ? d.info.replace(/^[^·]+· /, '') : d.info, lines: staff ? LINES[role].map((l, i) => say(ind.dialect, l, ind.seed, i)) : ind.lines, look: lookOf(ind), person: ind };
  };
  const person = (role, rm, x, y, facing = 1) => {
    const k = 20 + n++ * 7;
    if (r(k + 6) < (role === 'traveler' ? alienShare : alienShare * 0.6)) return alienAs(role, rm, x, y, facing, k);
    return humanAs(role, rm, x, y, facing, k);
  };
  // a look and a name from a hash, for the walkers (who are drawn as people: see the callback below)
  const walkerLook = (k) => ({ skin: SKINS[Math.floor(hash(k, 1) * SKINS.length)], hair: HAIRS[Math.floor(hash(k, 2) * HAIRS.length)], top: TOPS[Math.floor(hash(k, 3) * TOPS.length)], bottom: BOTTOMS[Math.floor(hash(k, 4) * BOTTOMS.length)], shoes: [40, 36, 32] });
  const nameOf = (k) => FIRST[Math.floor(hash(k, 11) * FIRST.length)];
  const npcs = [
    person('bartender', 'cc_bar', 21, -9.4, 1),
    person('traveler', 'cc_bar', 17, -5, 1),
    person('traveler', 'cc_bar', 25, -6.5, -1),
    person('clerk', 'cc_board', 15.2, 11.5, 1),
    person('outfitter', 'cc_outfit', 39, 11.5, -1),
    person('stallholder', 'cc_market', 45.6, 13.4, 1),
    person('traveler', 'cc_hall', 13 + r(3) * 10, 4.5, 1),
    person('traveler', 'cc_hall', 30 + r(4) * 8, 1.5, -1),
    person('traveler', 'cc_hall', 47 + r(5) * 6, 5.5, 1),
    person('traveler', 'cc_lounge', 37, -6, 1),
    person('traveler', 'cc_lounge', 48, -8, -1),
    person('medic', 'cc_med', 27, 13.6, 1),
    person('traveler', 'cc_view', 63, 2, 1),
    // the crew looking for a berth, about the lounge's far end
    ...crew.slice(0, 4).map((c, i) => ({ role: 'crew', crewId: c.id, room: 'cc_lounge', at: [[34.5, -4.2], [36.5, -8.6], [52.4, -4.6], [41, -9]][i].concat(0), facing: i % 2 ? -1 : 1, name: c.name, sub: `Crew for hire · ${c.roleName} (${c.skillName})${c.alien ? ` · ${SPECIES[c.alien.species].name}` : ''}`, info: c.alien ? describe(c.alien).info : '', lines: c.lines, look: c.alien ? lookOf(c.alien) : c.person ? lookOf(c.person) : c.look, alien: c.alien || null, person: c.person || c.alien || null })),
    // and people walking about, some of them the other peoples
    ...walkersFor(station, seed, 8, walkerLook, nameOf, (k) => {
      const a = hash(k, 90) < alienShare ? alienOf(strHash(`${h}:walker:${k}`), { species: fromMix(mix, hash(k, 91)) }) : alienOf(strHash(`${h}:walker-h:${k}`), { species: 'human', role: ['traveler', 'pilot', 'dockhand', 'trader'][Math.floor(hash(k, 92) * 4)] });
      return { ...a, look: lookOf(a) };
    }),
  ];
  // the racers and the pit crew of the venue, drawn from the Blender-made pilot sprites (src/walk/pilots.js): two racers in the bar and the lounge, a crew by the pad gate and in the hall, and two more crew hurrying on their rounds (below)
  const pk = `${seed}:${station.id}`, fac = station.faction;
  npcs.push(
    pilotPerson(pk, 'racer', 0, station.name, { room: 'cc_bar', at: [24, -5.4], facing: -1, faction: fac }), pilotPerson(pk, 'racer', 1, station.name, { room: 'cc_lounge', at: [45.5, -5.2], facing: 1, faction: fac }),
    pilotPerson(pk, 'crew', 0, station.name, { room: 'cc_gate', at: [4.2, 3.4], facing: 1, faction: fac }), pilotPerson(pk, 'crew', 1, station.name, { room: 'cc_hall', at: [10.6, 5.2], facing: 1, faction: fac }),
  );
  // (two of the eight walkers are the pit crew on their rounds: the hall has as many people walking as it had)
  const walking = npcs.map((q, i) => (q.route ? i : -1)).filter((i) => i >= 0);
  pilotWalkers(station, seed, 2).forEach((q, i) => { npcs[walking[walking.length - 1 - i]] = q; });
  return { name: station.name, decks: [{ id: 'concourse', name: 'Concourse', z: [0, 4.2] }], doorH: 3.0, rooms, doors, panes, hatches: [], shafts: [], ducts: [], windows: [], modules: [], hull: { parts: [] }, npcs };
}
