// Work on offer at a port, and what doing it takes. Each port's board changes
// every few hours and is the same for anyone looking at the same hour, so it's
// a pure function of the system, the port and the mission time. Kinds:
//   courier    a sealed data core to the other port in the system
//   passenger  someone who needs passage there
//   survey     pass low over a world, then bring the readings back
//   salvage    a lost cargo canister drifting off a world: find it, scoop it, bring it back
//   sample     a core sample from the ground on a world, by rover, skiff or ship; bring it back
// and, given what the flight knows of the system and its neighbors (board's ctx):
//   mining     bring N t of an ore here, mined from a ring or bought
//   bounty     a named pirate at a signal off a world: destroy it, come back for the reward
//   cz         fight for one side of the system's war: destroy N of the other side's ships, report back
//   delivery   N t of a commodity, loaded into your hold here, to a port in another system
// and, where there's another port in the system, now and then a job inside it, on foot:
//   infiltrate get into its restricted decks (or the compound under a settlement) and rescue someone, eliminate the
//              director, steal from the vault, copy the servers' data or plant a virus, or sabotage the reactor
//              (src/walk/site.js); out again, then back here
// and now and then a derelict drifting off a world, gone quiet, with something nesting aboard:
//   derelict   stop alongside it, board it from your ship's hatch, pull its flight recorder off the bridge, bring it back
// and at a settlement on solid ground (its speeder venue), races for hired surface speeders (src/flight/race.js):
//   race       a circuit round the settlement, a run to another settlement (or a relay mast), or a free time trial; an entry
//              fee, prizes for first, second and third, paid when the race is over (src/flight/racemission.js)
// Pure: no DOM.
import { aerostatsOf, kindOf } from './aerostat.js';
import { STATION_TYPES } from './stationtypes.js';
import { v3, atLatLon, solid, relief, fromBody } from './world3d.js';
import { hash, strHash } from '../render/gfx.js';
import { OPS, OP_IDS, ITEMS } from '../walk/site.js';
import { p2pPairs, circuitLengthFor, rngOf } from './racetrack.js';
import { prizesFor } from './race.js';
import { lavaWorld } from './builttrack.js';
import { tubeFileIds } from './tubetrack.js';
import { waterFileIds, waterFileInfo } from './watertrack.js';
import { seaState, beaufortOf } from './sea.js';
import { cloudWork } from './cloudtrack.js';

const BOARD_S = 4 * 3600; // a fresh board every four hours
const FIRST = ['Ada', 'Bram', 'Cass', 'Dov', 'Esme', 'Fen', 'Gil', 'Hana', 'Ivo', 'Juno', 'Kit', 'Lior', 'Mara', 'Nils', 'Oona', 'Pell', 'Rafe', 'Sana', 'Teo', 'Vesna'];
const LAST = ['Okonkwo', 'Bergstrom', 'Ilyas', 'Marsh', 'Delacroix', 'Nakashima', 'Ferro', 'Quist', 'Adeyemi', 'Hollis', 'Varela', 'Sundqvist'];
const JOBS = ['a hydrologist', 'a medic', 'a surveyor', 'a reactor tech', 'a teacher', 'an auditor', 'a botanist', 'a cartographer'];
const CARGO = ['medical stores', 'seed stock', 'machine parts', 'water filters', 'survey drones', 'mail'];
const PREY = ['Varn the Lesser', 'Mother Kettle', 'Silas Thorne', 'the Widow Ashe', 'Jory Halloran', 'Cutter Vane', 'Red Imre', 'Old Saltbone'];

/** The ports in a scene: the station and the settlement. Each { id, name, faction, kind, label }. */
export function ports(scene) {
  const out = [];
  for (const st of scene.stations || (scene.station ? [scene.station] : [])) out.push({ id: st.id, name: st.name, faction: st.faction, kind: 'station', ...(st.frontier ? { frontier: true } : {}), label: `${(STATION_TYPES[st.type] || STATION_TYPES.drum).name.toLowerCase()}, orbiting ${scene.byId[st.host].name}` });
  for (const b of scene.bases) out.push({ id: b.id, name: b.name, faction: b.faction, kind: 'base', label: `on ${scene.byId[b.bodyId].name}` });
  // an aerostat in a giant's air: a port of its own, of the faction that holds the world's station (or the first port's)
  for (const sp of aerostatsOf(scene)) { const host = (scene.stations || []).find((st) => st.host === sp.body.id) || (scene.stations || [])[0] || scene.bases[0]; out.push({ id: `spire:${sp.id}`, name: sp.name, faction: host ? host.faction : 'independent', kind: 'base', label: `${kindOf(sp).label} over ${sp.body.name}'s clouds` }); }
  return out;
}

/** A world worth work: any but the star, the small bodies (Sol's moonlets, asteroids and comets: b.minor) and the frontier worlds set by hand (b.noPorts: their work is authored). */
const major = (b) => b.kind !== 'star' && !(b.b && (b.b.minor || (b.b.generated ? b.b.generated.noPorts : b.b.noPorts)));
/**
 * The boards are rolled on the worlds as they were generated: the ice giant beside Mavis 1102 was remade from a generated world (authored.js ICE_GIANT,
 * its old record kept as `generated`), so it stays in the lists as what it was and every other job is as it was; a job that falls on it is made for
 * it as it is now (a survey of its cloud tops, a canister off it), but for a ground sample, which is not offered.
 */
const remade = (b) => !!(b && b.b && b.b.generated);
const wasSolid = (b) => (remade(b) ? !['gas_giant', 'ice_giant'].includes(b.b.generated.type) : solid(b));
/** The ports a board sends work to from `port`: every other, but not a frontier station set by hand (so the boards are as they were before it). */
const elsewhere = (scene, port) => ports(scene).filter((p) => p.id !== port.id && !p.frontier);

/**
 * The board at a port at mission time mt. ctx (from the flight, optional): { ores: [{ name, value }], war: { a, b } | null,
 * nearby: [{ id (system), name, portId, portName, d (ly) }], goods: [commodity names made here], hold (t) }; with it, more kinds.
 */
export function board(scene, port, mt, ctx = null) {
  const period = Math.floor(mt / BOARD_S);
  const h = strHash(`${scene.sys.id}:${port.id}:board:${period}`);
  const others = elsewhere(scene, port);
  const worlds = scene.bodies.filter(major);
  const ground = worlds.filter((b) => wasSolid(b) && (remade(b) || b.relief > 0));
  const giants = worlds.filter((b) => !wasSolid(b) && b.kind === 'planet' && b.kind !== 'star');
  const aero = String(port.id).startsWith('spire:'); // (an aerostat's board: mostly the air below it)
  const out = [];
  for (let i = 0; i < 6; i++) {
    const r = (k) => hash(h, i * 17 + k);
    const kinds = aero && giants.length ? ['airsample', 'airsample', 'airsample', 'survey', ...(others.length ? ['courier'] : [])] : [...(others.length ? ['courier', 'passenger'] : []), 'survey', 'salvage', ...(ground.length ? ['sample'] : []), ...(giants.length ? ['airsample'] : [])];
    const kind = kinds[Math.floor(r(1) * kinds.length)];
    const id = `${port.id}:${period}:${i}`;
    const deadline = mt + (2 + Math.floor(r(2) * 5)) * 3600;
    const m = { id, kind, system: scene.sys.id, issuer: { id: port.id, name: port.name, faction: port.faction }, deadline, stage: 'go', stand: 2 + Math.floor(r(3) * 5) };
    if (kind === 'courier' || kind === 'passenger') {
      const dest = others[Math.floor(r(4) * others.length)];
      m.dest = { id: dest.id, name: dest.name };
      if (kind === 'courier') {
        const what = CARGO[Math.floor(r(5) * CARGO.length)];
        m.title = `Courier: ${what} to ${dest.name}`;
        m.text = `Sealed ${what} for ${dest.name} (${dest.label}). Dock there to deliver.`;
        m.reward = 1200 + Math.round(r(6) * 26) * 100;
      } else {
        const who = `${FIRST[Math.floor(r(5) * FIRST.length)]} ${LAST[Math.floor(r(7) * LAST.length)]}`;
        m.title = `Passage: ${who} to ${dest.name}`;
        m.text = `${who}, ${JOBS[Math.floor(r(8) * JOBS.length)]}, needs passage to ${dest.name} (${dest.label}).`;
        m.reward = 1800 + Math.round(r(6) * 30) * 100;
      }
    } else if (kind === 'survey') {
      const b = worlds[Math.floor(r(4) * worlds.length)];
      const within = solid(b) ? Math.max(20, Math.round(b.R * 0.05)) : Math.round(b.R * 0.3);
      m.target = { bodyId: b.id, within };
      m.title = `Survey: ${b.name}`;
      m.text = `Pass within ${within.toLocaleString('en-US')} km of ${b.name}'s ${solid(b) ? 'surface' : 'cloud tops'}, then bring the readings back here.`;
      m.reward = 2000 + Math.round(r(6) * 40) * 100;
    } else if (kind === 'airsample') {
      // the air of a giant: down to a pressure band and held there with the scoop out, a sample of the deep gas
      const b = aero ? giants.find((g) => g.b && g.b.authored) || giants[0] : giants[Math.floor(r(4) * giants.length)];
      const band = AIR_BANDS[Math.floor(r(5) * AIR_BANDS.length)];
      m.target = { bodyId: b.id, bar: band.bar, need: band.need };
      m.filled = 0;
      m.title = `Sample: ${band.name} gas, ${b.name}`;
      m.text = `Take a sample of ${b.name}'s ${band.name} gas: down to ${band.bar[0]}-${band.bar[1]} bar, the cargo scoop out, and hold there ${band.need} seconds. Mind the hull's rating. Then bring it back.`;
      m.reward = band.reward + Math.round(r(6) * 20) * 100;
    } else if (kind === 'salvage') {
      const b = worlds[Math.floor(r(4) * worlds.length)];
      const az = r(5) * Math.PI * 2, el = (r(7) - 0.5) * 0.5, d = b.R * (1.4 + r(8) * 1.2) + 800;
      m.target = { bodyId: b.id, off: [Math.cos(el) * Math.cos(az) * d, Math.cos(el) * Math.sin(az) * d, Math.sin(el) * d] };
      const what = CARGO[Math.floor(r(9) * CARGO.length)];
      m.title = `Salvage: a canister off ${b.name}`;
      m.text = `A canister of ${what} came loose off ${b.name}. Its beacon still calls. Drop out at the signal, scoop it up (slow, within 80 m), bring it back.`;
      m.reward = 3000 + Math.round(r(6) * 40) * 100;
    } else {
      const base = scene.bases[0];
      const b = base && ground.includes(scene.byId[base.bodyId]) && r(9) < 0.6 ? scene.byId[base.bodyId] : ground[Math.floor(r(4) * ground.length)];
      let lat, lon;
      if (base && base.bodyId === b.id) { const k = (3 + r(5) * 5) / b.R; lat = base.lat + Math.cos(r(7) * 6.283) * k; lon = base.lon + Math.sin(r(7) * 6.283) * k / Math.max(0.2, Math.cos(base.lat)); }
      else { lat = (r(5) - 0.5) * 1.4; lon = r(7) * Math.PI * 2; }
      m.target = { bodyId: b.id, lat, lon };
      m.title = `Sample: ground cores on ${b.name}`;
      m.text = `Take a core sample at a marked spot on ${b.name}${base && base.bodyId === b.id ? `, a few km from ${base.name}` : ''}. Get within 30 m of the marker (the rover is best), then bring it back.`;
      m.reward = 2500 + Math.round(r(6) * 40) * 100;
    }
    out.push(m);
  }
  if (ctx) out.push(...moreWork(scene, port, mt, ctx, period));
  out.push(...raceWork(scene, port, mt, period));
  return out.filter((m) => !(m.kind === 'sample' && m.target && remade(scene.byId[m.target.bodyId]))); // (no ground to take cores from on a world remade as a giant since; its other jobs are made for it as it is)
}

/** Whether a settlement offers the built raceway: an ore-rich or volcanic world's, and about two in five of the others (by the settlement's own hash, so it is the same every visit). */
export function builtVenue(base, body) {
  const b = body.b || body;
  return (b.ore || 0) >= 0.5 || !!b.volcanism || strHash(`${base.id}:built`) % 100 < 40;
}

/** Where the Lava Noodle (a Blender-made TUBE track: assets/models/lava-noodle/, src/tracks/data/lava-noodle.js) is raced: at every venue on a lava world (a volcanic or hot one), and at Tranquility Base, a fixed place to find it. */
export const NOODLE_VENUE = 'base:real:sol:luna';
export const noodleVenue = (base, body) => tubeFileIds().includes('lava-noodle') && (lavaWorld(body) || base.id === NOODLE_VENUE); // (only once the game has loaded the track: main.js)

/** Where the Plunge tracks (assets/models/the-plunge*, long: 27.4 km, one lap by default; short: 13.8 km) are raced: Tranquility Base, and a venue in four (the long) or in three (the short) by the settlement's own hash. */
/** Where the Grand Circuit (assets/models/grand-circuit, 41.5 km a lap over rolling hills, 2 laps, about 7 to 8 minutes) is raced: Tranquility Base, and a venue in five by its hash. */
export const grandVenue = (base) => tubeFileIds().includes('grand-circuit') && (base.id === NOODLE_VENUE || strHash(`${base.id}:grand-circuit`) % 100 < 20);
export const plungeVenue = (id, base) => tubeFileIds().includes(id) && (base.id === NOODLE_VENUE || strHash(`${base.id}:${id}`) % 100 < (id === 'the-plunge' ? 25 : 33));

/** Whether a port is a settlement on solid ground with relief: where speeders are hired and raced. */
export function hasVenue(scene, port) {
  if (!port || port.kind !== 'base') return false;
  const base = scene.bases.find((b) => b.id === port.id), body = base && scene.byId[base.bodyId];
  if (base && base.ocean) return true; // (an ocean station: the WATER SURFACE races on the sea round it)
  return !!body && solid(body) && body.relief > 0 && body.type !== 'water_world';
}

/**
 * The races at a settlement's venue: a circuit, a run (to the nearest other settlement on its world within 10 to 60 km, else out to
 * a relay mast), and always a free time trial on the circuit. The tracks themselves are the settlement's own (seeded by it, not by the
 * board's hour), so the best times kept for one stay for it; what changes with the board is the fee, the field and the hour it closes.
 */
export function raceWork(scene, port, mt, period) {
  if (String(port.id).startsWith('spire:')) return cloudWork(scene, port, mt, period); // (an aerostat's board: GAS GIANT CLOUD RACING round it, cloudtrack.js)
  if (!hasVenue(scene, port)) return [];
  const base = scene.bases.find((b) => b.id === port.id), body = scene.byId[base.bodyId];
  if (base.ocean) return waterWork(scene, port, base, body, mt, period);
  const h = strHash(`${scene.sys.id}:${port.id}:race:${period}`), r = (k) => hash(h, k), out = [];
  const circuit = { kind: 'circuit', seed: `${base.id}:circuit`, baseId: base.id };
  const lenKm = circuitLengthFor(circuit.seed) / 1000, issuer = { id: port.id, name: port.name, faction: port.faction };
  const mk = (variant, extra) => ({ kind: 'race', variant, system: scene.sys.id, issuer, deadline: mt + (8 + Math.floor(r(variant.length) * 8)) * 3600, stage: 'go', stand: 2 + Math.floor(r(3) * 3), ...extra });
  const feeOf = (km) => Math.round((100 + km * 36) / 10) * 10;
  const mkRace = (variant, track, km, title, text) => {
    const fee = feeOf(km), prizes = prizesFor(fee);
    return mk(variant, { id: `${port.id}:${period}:race-${variant}`, venue: `${port.id}:${variant}`, track, fee, prizes, reward: prizes[0], rivals: 3 + Math.floor(r(9) * 3), title, text: `${text} Entry ${fee.toLocaleString('en-US')} CR; prizes ${prizes.map((v) => v.toLocaleString('en-US')).join(' / ')} CR for first, second and third. A hired speeder waits on the grid.` });
  };
  const laps = lenKm < 6.5 ? 3 : 2;
  out.push(mkRace('circuit', circuit, lenKm * laps, `Race: the ${port.name} circuit`, `${laps} laps of a ${lenKm.toFixed(1)} km circuit round ${port.name} on ${body.name}.`));
  const pairs = p2pPairs(scene).filter((p) => p.a.id === base.id || p.b.id === base.id).sort((a, b) => a.km - b.km);
  if (pairs.length) {
    const q = pairs[0], other = q.a.id === base.id ? q.b : q.a;
    out.push(mkRace('p2p', { kind: 'p2p', seed: `${base.id}:${other.id}`, baseId: base.id, partnerId: other.id }, q.km, `Race: ${port.name} to ${other.name}`, `A run of ${q.km.toFixed(0)} km over the open ground from ${port.name} to ${other.name}, one lap.`));
  } else {
    const km = 12 + rngOf(`${base.id}:p2p:relay`)() * 26;
    out.push(mkRace('p2p', { kind: 'p2p', seed: `${base.id}:relay`, baseId: base.id }, km, `Race: ${port.name} to the relay mast`, `A run of about ${km.toFixed(0)} km over the open ground out to ${port.name}'s relay mast, one lap, the valleys the quick way.`));
  }
  out.push({ ...mk('trial', { id: `${port.id}:trial`, track: circuit, fee: 0, prizes: [0, 0, 0], reward: 0, practice: true, rivals: 0, title: `Time trial: ${port.name} circuit`, text: `Free practice on the ${port.name} circuit: a hired speeder, the track to yourself, no entry and no prize. Your best time is kept.` }), deadline: mt + 1e9 });
  // a BUILT track (an elevated deck on pylons: src/flight/builttrack.js) at the industrial settlements: where ore is rich or the ground is volcanic, and at about two in five of the rest
  if (builtVenue(base, body)) {
    const spec = { kind: 'built', seed: `${base.id}:built`, baseId: base.id }, laps = 3;
    out.push(mkRace('built', spec, 5.6 * laps, `Race: the ${port.name} BUILT raceway`, `${laps} laps of a BUILT track: a raised deck 54 m wide on pylons, banked turns, a ramp jump over a ${lavaWorld(body) ? 'lava channel' : 'chasm'}, a fork between the high deck and a ground shortcut, guard rails on the curves and open edges you can fly off (a fall puts you back at the last gate, held 4 s).`));
  }
  // a TUBE time trial (src/flight/tubetrack.js): a closed circuit of tubes, half-pipes and troughs over the settlement's ground; free, alone on the line, the best time kept
  out.push({ ...mk('tube', { id: `${port.id}:tube`, venue: `${port.id}:tube`, track: { kind: 'tube', seed: `${base.id}:tube`, baseId: base.id }, fee: 0, prizes: [0, 0, 0], reward: 0, practice: true, rivals: 0, discipline: 'tube', title: `Time trial: ${port.name} TUBE`, text: `A TUBE track laid over the ground near ${port.name}: closed tubes, half-pipes and open troughs, a loop, a corkscrew and a pinch, glass sections, power-ups floating on the line. The walls and the ceiling are the floor. You have it to yourself, no entry and no prize. Your best time is kept.` }), deadline: mt + 1e9 });
  // the Lava Noodle: the Blender-made TUBE track (10.9 km, drops of 250 m, the tower and a loop), at the lava worlds' venues and at Tranquility Base
  if (noodleVenue(base, body)) out.push({ ...mk('tube', { id: `${port.id}:tube-lava-noodle`, venue: `${port.id}:tube-lava-noodle`, track: { kind: 'tube', seed: `${base.id}:lava-noodle`, baseId: base.id, file: 'lava-noodle' }, fee: 0, prizes: [0, 0, 0], reward: 0, practice: true, rivals: 0, discipline: 'tube', title: 'Time trial: Lava Noodle', text: `The LAVA NOODLE, a long TUBE track from the track builders, laid over the ground near ${port.name}: 10.9 km of tube that dives, climbs, loops and stands on end, with drops that speed a craft up and climbs that slow it. You have it to yourself, no entry and no prize. Your best time is kept.` }), deadline: mt + 1e9 });
  // TUBE RACES: the same tracks with a field of rivals on the grid of eight (src/flight/tuberace.js): an entry, a purse for the first three, the best time kept and the license points, as the ground races
  // (the generated tube at every land venue, and the Lava Noodle where it is offered). The time trials above stay first on the board.
  const tubeRace = (id, track, km, laps, title, text) => {
    const fee = Math.round((feeOf(km * laps) * 1.25) / 10) * 10, prizes = prizesFor(fee);
    return mk('tube', { id: `${port.id}:${period}:${id}`, venue: `${port.id}:${id}`, track, fee, prizes, reward: prizes[0], rivals: 5 + Math.floor(r(11) * 3), discipline: 'tube', license: 2, title, text: `${text} Entry ${fee.toLocaleString('en-US')} CR; prizes ${prizes.map((v) => v.toLocaleString('en-US')).join(' / ')} CR for first, second and third. A hired speeder waits on the grid of eight.` });
  };
  out.push(tubeRace('race-tube', { kind: 'tube', seed: `${base.id}:tube`, baseId: base.id }, 8.8, 2, `Race: the ${port.name} TUBE`, `A TUBE race, 2 laps of about 9 km of tubes, half-pipes and open troughs laid over the ground near ${port.name}, with a loop, a corkscrew and power-ups on the line. The walls and the ceiling are the floor: the pack uses all of them, and the outside wall is the fast way round a bend.`));
  if (noodleVenue(base, body)) out.push(tubeRace('race-tube-lava-noodle', { kind: 'tube', seed: `${base.id}:lava-noodle`, baseId: base.id, file: 'lava-noodle' }, 10.9, 2, 'Race: the Lava Noodle', `The LAVA NOODLE as a race: 2 laps of 10.9 km of tube that dives, climbs, loops and stands on end, drops that speed a craft up and climbs that slow it, over the ground near ${port.name}.`));
  for (const [id, name, km, laps, long] of [['the-plunge', 'the Plunge', 27.4, 1, true], ['the-plunge-short', 'the Plunge Short', 13.8, 2, false]]) {
    if (plungeVenue(id, base)) out.push(tubeRace(`race-tube-${id}`, { kind: 'tube', seed: `${base.id}:${id}`, baseId: base.id, file: id }, km, laps, `Race: ${name}`, `${name.toUpperCase()} as a race: ${laps === 1 ? 'one lap' : `${laps} laps`} of ${km} km of tube with a long climb and ${long ? 'one great drop of 2,400 m' : 'a drop of 1,200 m'}, on tall pylons, over the ground near ${port.name}. You can set the laps on the racing board.`));
  }
  if (grandVenue(base)) out.push(tubeRace('race-tube-grand-circuit', { kind: 'tube', seed: `${base.id}:grand-circuit`, baseId: base.id, file: 'grand-circuit' }, 41.5, 2, 'Race: the Grand Circuit', `THE GRAND CIRCUIT as a race: 2 laps of 41.5 km of fast tube over rolling hills near ${port.name}, about 7 to 8 minutes: a great banked bowl, a flyover that climbs round over its own way in, esses, two corkscrews, two hairpins, a ridge and a dip.`));
  return out;
}

/**
 * Whether the sea at an ocean station is up: the wind there (sea.js seaState) at force 6 or more, the world's own weather, or (on one board in four) the fronts that
 * come through anyway. The STORM race is on the board then: the rogue swells run through its course.
 */
export function stormAt(scene, base, period) {
  const body = scene.byId[base.bodyId], bft = beaufortOf(seaState(body, base.nb).U ?? 0);
  return bft >= 6 || strHash(`${base.id}:storm:${period}`) % 4 === 0;
}
/** The nominal length of a water circuit from its seed (km; the course's own is a little different: watertrack.js). */
const waterKm = (seed) => 3.3 + rngOf(`${seed}:wcircuit:len`)() * 2.3;
/**
 * The WATER SURFACE races at an ocean station: a regatta on a circuit round the station, a run out to sea and in to the drilling rig, a STORM regatta when the sea is up,
 * and a free time trial on the regatta's circuit. The courses are the station's own (seeded by it), so the best times kept for one stay for it.
 */
function waterWork(scene, port, base, body, mt, period) {
  const h = strHash(`${scene.sys.id}:${port.id}:wrace:${period}`), r = (k) => hash(h, k), out = [], issuer = { id: port.id, name: port.name, faction: port.faction };
  const circuit = { kind: 'water', shape: 'circuit', seed: `${base.id}:regatta`, baseId: base.id }, run = { kind: 'water', shape: 'p2p', seed: `${base.id}:run`, baseId: base.id };
  const mk = (variant, extra) => ({ kind: 'race', variant, discipline: 'water', system: scene.sys.id, issuer, deadline: mt + (8 + Math.floor(r(variant.length) * 8)) * 3600, stage: 'go', stand: 2 + Math.floor(r(3) * 3), ...extra });
  const feeOf = (km, k = 1) => Math.round(((100 + km * 36) * k) / 10) * 10;
  const mkRace = (variant, track, km, k, title, text) => {
    const fee = feeOf(km, k), prizes = prizesFor(fee);
    return mk(variant, { id: `${port.id}:${period}:wrace-${track.storm ? 'storm' : variant}`, venue: `${port.id}:water:${track.storm ? 'storm' : variant}`, track, fee, prizes, reward: prizes[0], rivals: 3 + Math.floor(r(9) * 3), title, text: `${text} Entry ${fee.toLocaleString('en-US')} CR; prizes ${prizes.map((p) => p.toLocaleString('en-US')).join(', ')}.` });
  };
  const km = waterKm(circuit.seed), laps = km < 4.6 ? 3 : 2, sea = beaufortOf(seaState(body, base.nb).U ?? 0);
  out.push(mkRace('circuit', circuit, km * laps, 1, `Water race: the ${port.name} regatta`, `${laps} laps of a ${km.toFixed(1)} km course on the open sea round ${port.name}: floating ring gates and arches on pontoons, lit buoys, the swell (force ${sea}) and the rig's columns.`));
  out.push(mkRace('p2p', run, 4.4, 1.1, `Water race: ${port.name} to the rig`, `A run of about 4.4 km from the pontoon grid out to sea and back in a long bend to the drilling rig, the finish between its columns. One lap.`));
  if (stormAt(scene, base, period)) {
    const storm = { ...circuit, seed: `${base.id}:storm:${period}`, storm: true }, kmS = waterKm(storm.seed);
    out.push(mkRace('circuit', storm, kmS * 3, 1.5, `Water race: the ${port.name} STORM regatta`, `A regatta with the sea up: rogue swells run through the course, big crests that throw a craft into the air and bury it. ${3} laps of ${kmS.toFixed(1)} km. A dearer entry, a tougher field.`));
  }
  // a course made from a file (the trackside kit: Harbor Run), once the game has loaded it (main.js): a race with a field, and a free time trial on it
  for (const file of waterFileIds()) {
    const I = waterFileInfo(file), track = { kind: 'water', shape: 'circuit', seed: `${base.id}:${file}`, baseId: base.id, file }, fee = feeOf(I.km * I.laps, 1.3), prizes = prizesFor(fee);
    out.push(mk('circuit', { id: `${port.id}:${period}:wrace-${file}`, venue: `${port.id}:water:${file}`, track, fee, prizes, reward: prizes[0], rivals: 3 + Math.floor(r(11) * 3), title: `Water race: ${I.name}`, text: `${I.laps} laps of ${I.name}, ${I.km.toFixed(1)} km on the open sea round ${port.name}, laid out with gantries, tubes, covers and floating walls. Entry ${fee.toLocaleString('en-US')} CR; prizes ${prizes.map((p) => p.toLocaleString('en-US')).join(', ')}.` }));
    out.push({ ...mk('trial', { id: `${port.id}:wtrial-${file}`, track, fee: 0, prizes: [0, 0, 0], reward: 0, practice: true, rivals: 0, title: `Time trial: ${I.name}`, text: `Free practice on ${I.name} at ${port.name}: a hired speeder, the sea to yourself. Your best time is kept.` }), deadline: mt + 1e9 });
  }
  out.push({ ...mk('trial', { id: `${port.id}:wtrial`, track: circuit, fee: 0, prizes: [0, 0, 0], reward: 0, practice: true, rivals: 0, title: `Time trial: ${port.name} regatta course`, text: `Free practice on the ${port.name} regatta course: a hired speeder, the sea to yourself, no entry and no prize. Your best time is kept.` }), deadline: mt + 1e9 });
  return out;
}

/** The work the market, the rings, the war and the neighbors bring: three more on the board, from a hash of their own. */
function moreWork(scene, port, mt, ctx, period) {
  const h = strHash(`${scene.sys.id}:${port.id}:more:${period}`), out = [];
  const worlds = scene.bodies.filter(major);
  const kinds = [...(ctx.ores && ctx.ores.length ? ['mining'] : []), ...(worlds.length ? ['bounty'] : []), ...(ctx.war ? ['cz', 'cz'] : []), ...(ctx.nearby && ctx.nearby.length && ctx.goods && ctx.goods.length ? ['delivery', 'delivery'] : [])];
  inside(scene, port, mt, period, h, out);
  derelict(scene, port, mt, period, h, out);
  if (!kinds.length) return out;
  for (let i = 0; i < 3; i++) {
    const r = (k) => hash(h, i * 23 + k);
    const kind = kinds[Math.floor(r(1) * kinds.length)];
    const m = { id: `${port.id}:${period}:x${i}`, kind, system: scene.sys.id, issuer: { id: port.id, name: port.name, faction: port.faction }, deadline: mt + (3 + Math.floor(r(2) * 6)) * 3600, stage: 'go', stand: 3 + Math.floor(r(3) * 5) };
    if (kind === 'mining') {
      const ore = ctx.ores[Math.floor(r(4) * ctx.ores.length)], qty = 2 + Math.floor(r(5) * 5);
      Object.assign(m, { ore: ore.name, qty, reward: Math.round((ore.value * qty * 1.5) / 100) * 100, title: `Mining: ${qty} t of ${ore.name}`,
        text: `${port.name} needs ${qty} t of ${ore.name.toLowerCase()}. Mine it from a ring (or buy it, where it's sold) and bring it here.` });
    } else if (kind === 'bounty') {
      const b = worlds[Math.floor(r(4) * worlds.length)], az = r(5) * Math.PI * 2, el = (r(6) - 0.5) * 0.5, d = b.R * (1.6 + r(7)) + 900;
      const prey = PREY[Math.floor(r(8) * PREY.length)];
      Object.assign(m, { target: { bodyId: b.id, off: [Math.cos(el) * Math.cos(az) * d, Math.cos(el) * Math.sin(az) * d, Math.sin(el) * d] }, prey: { name: prey, bounty: 9000 + Math.round(r(9) * 30) * 500 },
        reward: 25000 + Math.round(r(10) * 40) * 1000, title: `Bounty: ${prey}`, text: `${prey}, wanted for piracy, was last seen off ${b.name}. Find the signal, destroy the ship, and come back for the reward.` });
    } else if (kind === 'cz') {
      const side = r(4) < 0.5 ? 'a' : 'b', need = 3 + Math.floor(r(5) * 4);
      Object.assign(m, { side: ctx.war[side], enemy: ctx.war[side === 'a' ? 'b' : 'a'], need, kills: 0, reward: need * 4500 + 8000, title: `War: ${need} ${ctx.war[side === 'a' ? 'b' : 'a']} ships`,
        text: `${ctx.war[side]} is at war with ${ctx.war[side === 'a' ? 'b' : 'a']}. Fight for it in a combat zone here (choose its side on the ship's panel) and destroy ${need} of the enemy's ships, then report back.` });
    } else {
      const d = ctx.nearby[Math.floor(r(4) * ctx.nearby.length)], good = ctx.goods[Math.floor(r(5) * ctx.goods.length)];
      const qty = 2 + Math.floor(r(6) * Math.max(1, Math.min(10, (ctx.hold || 8) - 2)));
      Object.assign(m, { dest: { id: d.portId, name: d.portName, system: d.id, sysName: d.name, d: d.d }, commodity: good, qty, deadline: mt + (8 + Math.floor(r(7) * 16)) * 3600,
        reward: Math.round((2500 + d.d * 600 + qty * 250) / 100) * 100, title: `Delivery: ${qty} t of ${good} to ${d.name}`,
        text: `${qty} t of ${good.toLowerCase()} for ${d.portName} in ${d.name}, ${d.d.toFixed(1)} ly away. It's loaded into your hold when you accept; plot the route on the galaxy map.` });
    }
    out.push(m);
  }
  return out;
}

/** Now and then, a job inside the system's other port, on foot (a hash of the board's own, so the other kinds are as they were). */
function inside(scene, port, mt, period, h, out) {
  const others = elsewhere(scene, port), r = (k) => hash(h, 400 + k);
  if (!others.length || r(0) > 0.6) return;
  const dest = others[Math.floor(r(1) * others.length)], op = OP_IDS[Math.floor(r(2) * OP_IDS.length)], level = 1 + Math.floor(r(3) * 3);
  const base = dest.kind === 'base', where = base ? `the compound under ${dest.name}` : `the restricted decks of ${dest.name}`;
  const who = `${FIRST[Math.floor(r(4) * FIRST.length)]} ${LAST[Math.floor(r(5) * LAST.length)]}`, what = ITEMS[Math.floor(r(6) * ITEMS.length)];
  const way = base ? `The service tunnel comes up from the landing pads: land there and go in from your ship.` : `The service lock is off its concourse, between the bar and the lounge.`;
  const job = {
    rescue: `${who} is held in detention in ${where}. Get in, get them out with you, and bring them here.`,
    eliminate: `${who} runs ${where} and works late in an office off the far corridor. They mustn't leave it.`,
    steal: `${what[0].toUpperCase()}${what.slice(1)} is in the vault of ${where}. Take it and bring it here.`,
    data: `The server room in ${where} holds files we want. Spike its terminal and bring the copy back.`,
    virus: `Put the virus on this spike into the server room's terminal in ${where}. Nobody need know you were there.`,
    sabotage: `Plant a charge at the reactor in ${where} and be well clear when it goes.`,
  }[op];
  const guards = ['a light watch', 'a full watch', 'a heavy watch, well armed'][level - 1];
  out.push({
    id: `${port.id}:${period}:in`, kind: 'infiltrate', op, level, who, what, system: scene.sys.id, issuer: { id: port.id, name: port.name, faction: port.faction },
    dest: { id: dest.id, name: dest.name, kind: dest.kind, faction: dest.faction }, deadline: mt + (5 + Math.floor(r(7) * 8)) * 3600, stage: 'go', stand: 4 + Math.floor(r(8) * 4),
    reward: (10000 + level * 9000 + Math.round(r(9) * 20) * 500), title: `${OPS[op].name}: ${dest.name}`,
    text: `${job} ${way} Expect ${guards}. A weapon and a lock bypass from an outfitter help. Unseen, it pays a quarter more.`,
  });
}

const HULKS = [['mule', 'hauler'], ['heron', 'liner'], ['barrow', 'mining ship']];
const HULK_NAMES = ['Patient Ledger', 'Quiet Harvest', 'Late Kettle', 'Lucky Errand', 'Gray Orchard', 'Long Promise', 'Small Lantern', 'Far Harbor', 'Honest Margin', 'Slow Compass'];
/** Now and then, a derelict off one of the system's worlds, and someone who wants its flight recorder. */
function derelict(scene, port, mt, period, h, out) {
  const worlds = scene.bodies.filter(major), r = (k) => hash(h, 600 + k);
  if (!worlds.length || r(0) > 0.35) return;
  const b = worlds[Math.floor(r(1) * worlds.length)], az = r(2) * Math.PI * 2, el = (r(3) - 0.5) * 0.5, d = b.R * (1.5 + r(4)) + 1000;
  const [cls, what] = HULKS[Math.floor(r(5) * HULKS.length)], name = HULK_NAMES[Math.floor(r(6) * HULK_NAMES.length)], level = 1 + Math.floor(r(7) * 3);
  out.push({
    id: `${port.id}:${period}:dr`, kind: 'derelict', level, hulk: { name, cls, what }, target: { bodyId: b.id, off: [Math.cos(el) * Math.cos(az) * d, Math.cos(el) * Math.sin(az) * d, Math.sin(el) * d] },
    system: scene.sys.id, issuer: { id: port.id, name: port.name, faction: port.faction }, deadline: mt + (6 + Math.floor(r(8) * 8)) * 3600, stage: 'go', stand: 3 + Math.floor(r(9) * 4),
    reward: 14000 + level * 8000 + Math.round(r(10) * 20) * 500, title: `Derelict: the ${name}`,
    text: `The ${what} ${name} went quiet off ${b.name} and drifts there still, its beacon calling. Drop out at the signal, stop alongside (within a kilometer, and still), board it from your ship's hatch, and pull the flight recorder off its bridge. Its crew don't answer. Something does. Bring the recorder here.`,
  });
}

/** The bands of a giant's air an air sample's taken from: its pressure (bar), how long it takes, what it pays. */
export const AIR_BANDS = [
  { name: 'upper deck', bar: [0.8, 1.5], need: 20, reward: 3500 },
  { name: 'storm deck', bar: [2, 4], need: 25, reward: 6500 },
  { name: 'deep', bar: [5, 8], need: 30, reward: 12000 },
];
/** Where a mission's goal is right now (world km), or null when it's a port. */
export function goalPoint(scene, m) {
  const tg = m.target, b = tg && scene.byId[tg.bodyId];
  if (!b) return null;
  if (m.kind === 'salvage' || m.kind === 'bounty' || m.kind === 'derelict') return v3.add(b.c, tg.off);
  if (m.kind === 'sample') { const n = atLatLon(b, tg.lat, tg.lon); return groundPoint(scene, b, n); }
  if (m.kind === 'survey' || m.kind === 'airsample') return b.c;
  return null;
}
/** A body-fixed direction's point on the ground, in the world (turned with the world). */
export function groundPoint(scene, b, n) {
  return v3.add(b.c, v3.mul(fromBody(b, n), b.R + relief(b, n)));
}

/**
 * What a mission's next step needs, as a target the HUD can point at:
 * { name, p, R?, kindLabel } — the place to go, or the port to go back to.
 */
export function nextStep(scene, m, portPoint) {
  if (m.kind === 'race') return { name: m.issuer.name, p: portPoint(m.issuer.id), kindLabel: 'race: at the venue', port: m.issuer.id };
  if (m.kind === 'mining' && m.stage === 'go') return { name: m.issuer.name, p: portPoint(m.issuer.id), kindLabel: `mission: bring ${m.qty} t of ${m.ore} here`, port: m.issuer.id };
  if (m.kind === 'cz' && m.stage === 'go') return { name: `War: ${m.kills}/${m.need}`, p: null, kindLabel: `mission: fight for ${m.side}` };
  if (m.kind === 'bounty' && m.stage === 'go') { const b = scene.byId[m.target.bodyId]; return { name: `${m.prey.name}'s signal`, p: goalPoint(scene, m), kindLabel: `mission: off ${b.name}`, signal: true }; }
  if (m.kind === 'derelict' && m.stage === 'go') return { name: `The ${m.hulk.name}`, p: goalPoint(scene, m), kindLabel: 'mission: stop alongside, board from the hatch', signal: true };
  if (m.kind === 'infiltrate' && m.stage === 'go') return { name: m.dest.name, p: portPoint(m.dest.id), kindLabel: m.dest.kind === 'base' ? 'mission: in by the service tunnel' : 'mission: in by the service lock', port: m.dest.id };
  if (m.stage === 'return' || m.kind === 'courier' || m.kind === 'passenger' || m.kind === 'delivery') {
    const id = m.stage === 'return' ? m.issuer.id : m.dest.id, name = m.stage === 'return' ? m.issuer.name : m.dest.name;
    return { name, p: portPoint(id), kindLabel: m.stage === 'return' ? 'mission: hand in here' : 'mission: deliver here', port: id };
  }
  const p = goalPoint(scene, m);
  const b = scene.byId[m.target.bodyId];
  if (m.kind === 'survey') return { name: `Survey ${b.name}`, p, R: b.R, kindLabel: `mission: within ${m.target.within.toLocaleString('en-US')} km` };
  if (m.kind === 'airsample') return { name: `Sample ${b.name}'s air`, p, R: b.R, kindLabel: `mission: ${m.target.bar[0]}-${m.target.bar[1]} bar, scoop out: ${Math.floor(m.filled || 0)}/${m.target.need} s` };
  if (m.kind === 'salvage') return { name: 'Canister signal', p, kindLabel: `mission: off ${b.name}`, signal: true };
  return { name: 'Core sample marker', p, kindLabel: `mission: on ${b.name}` };
}

/**
 * Has a mission moved on? crafts: [{ c (craft), w (world point) }] flown or
 * parked; at: the port the ship is docked or landed at (id) or null.
 * Returns 'collected' | 'surveyed' | 'complete' | 'expired' | null, and moves the stage on.
 */
export function check(scene, m, crafts, at, mt, ctx = {}) {
  if (m.ready) return null; // done, waiting to be handed in (it doesn't run out)
  if (mt > m.deadline) return 'expired';
  if (m.kind === 'race') return null; // (run and paid at once by the flight: src/flight/racemission.js)
  // the new kinds (ctx: { hold: { name: t }, system: where you are })
  if (m.kind === 'mining') return at === m.issuer.id && ((ctx.hold || {})[m.ore] || 0) >= m.qty ? 'complete' : null;
  if (m.kind === 'delivery') return at === m.dest.id && ctx.system === m.dest.system ? 'complete' : null;
  if (m.kind === 'bounty' && m.stage === 'go') { if (m.killed) { m.stage = 'return'; return 'killed'; } return null; }
  if (m.kind === 'cz' && m.stage === 'go') { if (m.kills >= m.need) { m.stage = 'return'; return 'fought'; } return null; }
  if (m.kind === 'infiltrate' && m.stage === 'go') { if (m.done) { m.stage = 'return'; return 'infiltrated'; } return null; }
  if (m.kind === 'derelict' && m.stage === 'go') { if (m.done) { m.stage = 'return'; return 'recovered'; } return null; }
  if (m.stage === 'return' || m.kind === 'courier' || m.kind === 'passenger') {
    const want = m.stage === 'return' ? m.issuer.id : m.dest.id;
    return at === want ? 'complete' : null;
  }
  const b = scene.byId[m.target.bodyId];
  if (m.kind === 'survey') {
    for (const { w } of crafts) if (v3.len(v3.sub(w, b.c)) - b.R < m.target.within) { m.stage = 'return'; return 'surveyed'; }
    return null;
  }
  if (m.kind === 'airsample') {
    // held in the band, the scoop out: the sample fills (by the mission clock: a second's gap or so at most counted)
    const inBand = crafts.some(({ c }) => c.air && c.air.body === b.id && c.hatch && c.air.bar >= m.target.bar[0] && c.air.bar <= m.target.bar[1]);
    const gap = m.lastMt != null ? Math.max(0, Math.min(1, mt - m.lastMt)) : 0;
    m.lastMt = mt;
    if (inBand) m.filled = (m.filled || 0) + gap;
    if ((m.filled || 0) >= m.target.need) { m.stage = 'return'; return 'sampled'; }
    return null;
  }
  const g = goalPoint(scene, m);
  const reach = m.kind === 'salvage' ? 0.08 : 0.03;
  for (const { c, w, v } of crafts) {
    if (v3.len(v3.sub(w, g)) < reach && (v === undefined || v < (m.kind === 'salvage' ? 0.03 : 0.006)) && c.mode !== 'gravity') { m.stage = 'return'; return 'collected'; }
  }
  return null;
}

export { BOARD_S };
