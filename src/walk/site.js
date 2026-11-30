// An infiltration site: the restricted decks behind a station's concourse, or
// the compound dug in under a settlement, as a walkable layout in the 3D
// layout's own form (as the concourse is). A service lock where you come in;
// two long corridors joined at both ends, so there's always another way round;
// rooms off both, a few of them through-rooms between the two; and in one of
// the far rooms what the job is about: someone held in detention, a director
// at a desk, a case in the vault, the server room's terminal, the reactor.
// Doors are locked at two levels (a keycard or a lock bypass opens them); the
// guards walk their rounds or stand their posts, some carrying keycards; the
// security office has the alarm and a locker with a level-2 card in it; the
// armory and the stores have a little to pick up. The same job always makes
// the same site. Pure: no DOM.
import { hash, strHash } from '../render/gfx.js';
import { alienOf, describe, lookOf, speciesMix, fromMix } from '../aliens/alien.js';

/** What a job is about, where it is, and the lock on its door. */
export const OPS = {
  rescue: { name: 'Rescue', room: 'cells', lock: 2, goal: 'captive', brief: 'Someone is held in detention. Get them out, and out with you.' },
  eliminate: { name: 'Eliminate', room: 'command', lock: 1, goal: 'target', brief: 'The director works late in an office off the far corridor. They mustn\'t leave it.' },
  steal: { name: 'Steal', room: 'vault', lock: 2, goal: 'item', brief: 'A case in the vault. Take it, and get it out.' },
  data: { name: 'Recover data', room: 'servers', lock: 2, goal: 'terminal', brief: 'Spike the server room\'s terminal and copy what\'s on it.' },
  virus: { name: 'Plant a virus', room: 'servers', lock: 2, goal: 'terminal', brief: 'Put the virus on the spike into the server room\'s terminal.' },
  sabotage: { name: 'Sabotage', room: 'reactor', lock: 1, goal: 'reactor', brief: 'Plant the charge at the reactor and be well clear when it goes.' },
  // a derelict's: its flight recorder, on the bridge, with something nesting aboard
  recorder: { name: 'Recover the recorder', room: 'bridge', lock: 0, goal: 'terminal', brief: 'Something nests in it now. Pull the flight recorder off the bridge and get back to your ship.' },
};
/** The jobs inside a port (a derelict's is its own). */
export const OP_IDS = ['rescue', 'eliminate', 'steal', 'data', 'virus', 'sabotage'];

// the rooms a site has: a name, the role its colors come from (src/render/rooms.js), a line about it
const KINDS = {
  lock: { name: 'Service lock', role: 'dock', info: 'A narrow lock, suit lockers and a bench. The way in, and the way out.' },
  corridor: { name: 'Corridor', role: 'passage', info: 'Bare plating, conduit overhead, a door every few meters.' },
  security: { name: 'Security office', role: 'security', info: 'A screen for every door, a locker of keycards, and the alarm.' },
  barracks: { name: 'Barracks', role: 'hab', info: 'Bunks two high and lockers between them. The off shift sleeps here.' },
  mess: { name: 'Mess', role: 'service', info: 'Tables, benches, and the smell of the last meal.' },
  store: { name: 'Stores', role: 'service', info: 'Crates and shelving, stencilled and numbered.' },
  workshop: { name: 'Workshop', role: 'workshop', info: 'A tool wall and a bench, and something half taken apart on it.' },
  lab: { name: 'Laboratory', role: 'science', info: 'Benches and screens, and samples in racks.' },
  comms: { name: 'Comms room', role: 'sensor', info: 'Consoles and a rack of transmitters, humming.' },
  power: { name: 'Power room', role: 'power', info: 'Switchgear and a console showing the load.' },
  medbay: { name: 'Medbay', role: 'medical', info: 'Two beds and a cabinet of everything.' },
  armory: { name: 'Armory', role: 'security', info: 'Racks of carbines, most of them signed out. Ammunition in the cabinet.' },
  cells: { name: 'Detention', role: 'security', info: 'Cells with bunks, a bare light, and a door with no handle inside.' },
  command: { name: 'Director\'s office', role: 'office', info: 'A desk, shelves of binders, and a view of the corridor on a screen.' },
  vault: { name: 'Vault', role: 'security', info: 'Shelves of sealed cases, each with a tag.' },
  servers: { name: 'Server room', role: 'sensor', info: 'Racks floor to ceiling, cold air, a terminal at the end.' },
  reactor: { name: 'Reactor room', role: 'power', info: 'The reactor\'s housing, tanks of coolant, a console of dials.' },
  // a derelict ship's
  collar: { name: 'Docking collar', role: 'dock', info: 'Your ship\'s collar, clamped to its hull. The way in, and the way back.' },
  quarters: { name: 'Crew quarters', role: 'hab', info: 'Bunks, lockers hanging open, a boot in the doorway.' },
  galley: { name: 'Galley', role: 'service', info: 'Tables, a meal left on one of them, long since cold.' },
  hold: { name: 'Cargo hold', role: 'service', info: 'Crates broken open, and something like resin on the walls.' },
  engine: { name: 'Engine room', role: 'power', info: 'The drive\'s housing, cold, its tanks ticking.' },
  bridge: { name: 'Bridge', role: 'sensor', info: 'The helm, dark screens, and the recorder\'s housing under the console.' },
};
const WRECK_FILLERS = ['quarters', 'galley', 'hold', 'workshop', 'medbay', 'power', 'engine', 'comms', 'hold', 'quarters'];
const FILLERS = ['barracks', 'mess', 'store', 'workshop', 'lab', 'comms', 'power', 'medbay', 'store', 'barracks'];
export const ITEMS = ['a prototype drive governor', 'a sealed case of survey charts', 'the founders\' registry cylinder', 'a crate of gene-stock vials', 'a navigation key for the deep lanes', 'a ledger core'];
const CAPTIVES = ['a reactor tech who saw too much', 'a journalist', 'a defector from the security staff', 'a ship\'s captain held for a debt', 'an envoy taken off a liner', 'a cartographer with the wrong charts'];

const H = 3.2; // the site's ceilings (m)
const CW = 3; // a corridor's width (m)

/** A point in a room laid out here: u along it from its origin, d out from its back wall. */
function spot(r, u, d) {
  const A = { '+x': [1, 0], '-x': [-1, 0], '+y': [0, 1], '-y': [0, -1] }[r.axis];
  const back = { '+x': [r.y[0], 1], '-x': [r.y[1], -1], '+y': [r.x[1], -1], '-y': [r.x[0], 1] }[r.axis]; // the back wall's line, and the way in from it
  return A[0] !== 0 ? [r.origin + A[0] * u, back[0] + back[1] * d] : [back[0] + back[1] * d, r.origin + A[1] * u];
}
const lenOf = (r) => (r.axis.endsWith('x') ? r.x[1] - r.x[0] : r.y[1] - r.y[0]);
const depthOf = (r) => (r.axis.endsWith('x') ? r.y[1] - r.y[0] : r.x[1] - r.x[0]);
const mid = (r) => [(r.x[0] + r.x[1]) / 2, (r.y[0] + r.y[1]) / 2];

/**
 * A site to infiltrate, as a layout: { name, decks, rooms, doors (each with its lock: 0, 1 or 2), npcs, ...,
 * site: { op, entry, exit, goal, guards, lockers, consoles, caches } }.
 * opts: { seed, port: { id, name, faction, kind: 'station' | 'base' }, op, level (1 to 3: how many guards, how well armed), id (the job's) }.
 */
export function siteLayout({ seed = 0, port, op = 'data', level = 2, id = '', who: whoName = null, what: whatName = null }) {
  const h = strHash(`${seed}:${port.id}:site:${op}:${id}`), r = (k) => hash(h, k);
  const O = OPS[op] || OPS.data, base = port.kind === 'base', wreck = port.kind === 'derelict';
  const L = 40 + Math.floor(r(1) * 4) * 4; // the corridors' length
  const rooms = [], doors = [];
  const room = (rid, kind, x, y, axis, origin, extra = {}) => {
    const K = KINDS[kind];
    const rm = { id: rid, kind, deck: 'site', x, y, axis, origin, name: extra.name || K.name, info: extra.info || K.info, role: K.role, new: true };
    rooms.push(rm);
    return rm;
  };
  const door = (a, b, x, y, lock = 0) => doors.push({ between: [a.id, b.id], at: [x, y, 0], lock });
  // the lock, the two corridors and the cross corridors at each end: a loop
  const lock = room('st_lock', 'lock', [-9, -3], [6, 12], '-y', 12, wreck ? { name: KINDS.collar.name, info: KINDS.collar.info } : base ? { name: 'Tunnel hatch', info: 'Where the service tunnel from the pads comes in under the settlement: suit lockers and a bench.' } : {});
  const west = room('st_west', 'corridor', [-3, 0], [0, 18], '-y', 18, { name: 'West corridor' });
  const A = room('st_south', 'corridor', [0, L], [0, CW], '+x', 0, { name: 'South corridor' });
  const B = room('st_north', 'corridor', [0, L], [18 - CW, 18], '+x', 0, { name: 'North corridor' });
  const east = room('st_east', 'corridor', [L, L + CW], [0, 18], '+y', 0, { name: 'East corridor' });
  door(lock, west, -3, 9);
  door(west, A, 0, 1.5); door(west, B, 0, 16.5); door(A, east, L, 1.5); door(B, east, L, 16.5);
  // the rows of rooms: south of the south corridor, two rows between the corridors (some rooms through both), north of the north one
  const chunks = (k0) => {
    const out = [];
    let x = 0, i = 0;
    while (L - x > 20) { const w = [8, 10, 12][Math.floor(r(k0 + i++) * 3)]; out.push([x, x + w]); x += w; }
    const rest = L - x; // (between 8 and 20 m: one room, or two of at least 6)
    if (rest > 12) out.push([x, x + rest / 2], [x + rest / 2, L]); else out.push([x, L]);
    return out;
  };
  const rows = { S: chunks(10), M: chunks(30), N: chunks(50) };
  // what goes where: the job's room at the north row's far end (only from the north corridor), security in the south row's near half
  const goalAt = rows.N.length - 1 - Math.floor(r(70) * Math.min(2, rows.N.length - 1));
  const secAt = Math.floor(r(71) * Math.max(1, Math.floor(rows.S.length / 2)));
  const armAt = rows.S.length > 2 ? rows.S.length - 1 - Math.floor(r(72) * 2) : -1;
  const used = {};
  const nameOf = (kind) => { used[kind] = (used[kind] || 0) + 1; return used[kind] === 1 && ['security', 'armory', ...Object.values(OPS).map((o) => o.room)].includes(kind) ? `st_${kind}` : `st_${kind}_${used[kind]}`; };
  let fill = 0;
  const pool = wreck ? WRECK_FILLERS : FILLERS;
  const filler = () => pool[(Math.floor(r(80) * pool.length) + fill++ * 3) % pool.length];
  // a derelict has no security office and no armory, and its doors are dead, not locked
  const SEC = wreck ? 'quarters' : 'security', ARM = wreck ? 'galley' : 'armory', locked = (n) => (wreck ? 0 : n);
  const doorX = (c, k) => c[0] + 1.4 + r(k) * (c[1] - c[0] - 2.8);
  const placed = { S: [], M: [], N: [] };
  rows.S.forEach((c, i) => {
    const kind = i === secAt ? SEC : i === armAt ? ARM : filler();
    if (i !== secAt && i !== armAt && r(100 + i) < 0.15 && rows.S.length - placed.S.length > 2) return; // solid: no room here
    const rm = room(nameOf(kind), kind, c, [-9, 0], '+x', c[0]);
    door(rm, A, doorX(c, 110 + i), 0, locked(kind === 'security' || kind === 'armory' ? 1 : 0));
    placed.S.push(rm);
  });
  rows.M.forEach((c, i) => {
    if (r(130 + i) < 0.32) {
      // a through-room, one door on each corridor: another way between them
      const kind = (wreck ? ['galley', 'hold', 'workshop'] : ['mess', 'store', 'workshop'])[Math.floor(r(140 + i) * 3)];
      const rm = room(nameOf(kind), kind, c, [CW, 18 - CW], '-x', c[1]);
      door(rm, A, doorX(c, 150 + i), CW); door(rm, B, doorX(c, 160 + i), 18 - CW, locked(r(165 + i) < 0.3 ? 1 : 0));
      placed.M.push(rm);
      return;
    }
    const k1 = filler(), k2 = filler();
    const lo = room(nameOf(k1), k1, c, [CW, 9], '-x', c[1]);
    const hi = room(nameOf(k2), k2, c, [9, 18 - CW], '+x', c[0]);
    door(lo, A, doorX(c, 170 + i), CW); door(hi, B, doorX(c, 180 + i), 18 - CW, locked(r(185 + i) < 0.25 ? 1 : 0));
    if (r(190 + i) < 0.4) door(lo, hi, doorX(c, 195 + i), 9);
    placed.M.push(lo, hi);
  });
  let goal = null;
  rows.N.forEach((c, i) => {
    const kind = i === goalAt ? O.room : filler();
    if (i !== goalAt && r(200 + i) < 0.15 && rows.N.length - placed.N.length > 2) return;
    const rm = room(nameOf(kind), kind, c, [18, 27], '-x', c[1]);
    door(rm, B, doorX(c, 210 + i), 18, locked(i === goalAt ? O.lock : r(215 + i) < 0.2 ? 1 : 0));
    placed.N.push(rm);
    if (i === goalAt) goal = rm;
  });
  const sec = rooms.find((q) => q.kind === SEC), arm = rooms.find((q) => q.kind === 'armory');

  // the people: guards of the port's owners (most of them human, in its colors; a few hired from the other peoples)
  const mix = speciesMix(h), guards = [];
  const nGuards = wreck ? 3 + level * 2 : 3 + level + Math.floor(r(300) * 2);
  /** One of the Ossuar's brood: drones, stalkers, a warden (bigger, harder to put down). They have no guns: they come for you. */
  const beast = (k, extra = {}) => {
    const ind = alienOf(strHash(`${h}:ossuar:${k}`), { species: 'ossuar', role: extra.caste || ['drone', 'drone', 'stalker', 'stalker', 'drone'][Math.floor(r(k + 1) * 5)] });
    const d = describe(ind);
    return { id: `g${guards.length}`, person: ind, look: lookOf(ind), name: `Ossuar ${ind.role}`, sub: `${d.sub.split(' · ')[1]}, nesting in the hulk`, weapon: null, melee: true, hp: { drone: 70, stalker: 110, warden: 200 }[ind.role] || 90, shield: 0, card: 0, route: [], post: null, ...extra };
  };
  const armed0 = (k, extra = {}) => (wreck ? beast(k, extra) : armed(k, extra));
  const armed = (k, extra = {}) => {
    const alien = r(k + 1) < 0.22;
    const ind = alien ? alienOf(strHash(`${h}:guard:${k}`), { species: fromMix(mix, r(k + 2)), role: 'mercenary' }) : alienOf(strHash(`${h}:guard:${k}`), { species: 'human', faction: port.faction, role: 'guard' });
    ind.clothing = 'armor'; ind.gear = ['carbine', 'belt', ...(alien ? [] : ['headset'])];
    const weapon = level >= 3 || r(k + 3) < 0.45 ? 'arc' : 'tack', d = describe(ind).sub.split(' · ');
    return { id: `g${guards.length}`, person: ind, look: lookOf(ind), name: ind.name, sub: alien ? `Hired gun · ${d[0]}` : `Security${extra.officer ? ' officer' : ''} · ${d[1]}`, weapon, hp: 60 + level * 10, shield: port.kind === 'base' && level < 2 ? 0 : 30 + level * 10, card: 0, route: [], post: null, ...extra };
  };
  const at = (rm, u, d, wait = 0) => { const p = spot(rm, u, d); return { room: rm.id, x: p[0], y: p[1], wait }; };
  const corridorEnds = (c) => (c.axis === '+x' ? [at(c, 1.2, CW / 2), at(c, lenOf(c) - 1.2, CW / 2)] : [at(c, 1.5, CW / 2), at(c, lenOf(c) - 1.5, CW / 2)]);
  // a post at the job's room, inside its door
  const gd = doors.find((d) => d.between[0] === goal.id);
  const post = (rm, p, yaw) => ({ room: rm.id, x: p[0], y: p[1], yaw });
  const gp = [gd.at[0] + (gd.at[0] > mid(goal)[0] ? -1.3 : 1.3), 19.7];
  guards.push(armed0(400, { post: post(goal, gp, Math.atan2(gd.at[1] - gp[1], gd.at[0] - gp[0])), officer: !wreck && op !== 'eliminate' }));
  if (guards[0].officer) guards[0].card = 2;
  // the security office's watch, at the screens (a derelict's: its warden, in the hold where the brood nests, or the quarters)
  const nest = rooms.find((q) => q.kind === 'hold') || sec;
  guards.push(wreck ? beast(410, { caste: 'warden', post: post(nest, mid(nest), -Math.PI / 2) }) : armed(410, { post: post(sec, spot(sec, lenOf(sec) * 0.5, 1.6), -Math.PI / 2 + 0.3), card: 1 }));
  // the rounds: the loop, each corridor, a corridor and the rooms off it
  const rounds = [
    () => [...corridorEnds(A), at(east, 9, 1.5, 2), ...corridorEnds(B).reverse(), at(west, 9, 1.5, 2)],
    () => { const [a, b] = corridorEnds(A); return [{ ...a, wait: 3 }, { ...b, wait: 3 }]; },
    () => { const [a, b] = corridorEnds(B); return [{ ...b, wait: 3 }, { ...a, wait: 3 }]; },
    () => { const rs = [...placed.S, ...placed.M].filter((q) => q.kind !== 'security'); const pick = [rs[Math.floor(r(500) * rs.length)], rs[Math.floor(r(501) * rs.length)]].filter((q, j, a) => a.indexOf(q) === j); return [...pick.map((q) => ({ room: q.id, x: mid(q)[0], y: mid(q)[1], wait: 4 })), corridorEnds(A)[0]]; },
    () => { const rs = placed.N.filter((q) => q !== goal); const q = rs[Math.floor(r(502) * rs.length)] || B; return [{ room: q.id, x: mid(q)[0], y: mid(q)[1], wait: 5 }, corridorEnds(B)[1]]; },
  ];
  for (let i = 0; guards.length < nGuards; i++) {
    const g = armed0(420 + i * 7, { card: wreck ? 0 : r(600 + i) < 0.5 ? 1 : 0 });
    g.route = rounds[i % rounds.length]();
    guards.push(g);
  }
  // the job's own: who's held, who's the target, what's to take, the terminal, the reactor
  const g0 = spot(goal, lenOf(goal) * 0.5, depthOf(goal) * 0.45);
  const site = {
    op, level, name: wreck ? `the derelict ${port.name}` : base ? `the compound under ${port.name}` : `the restricted decks of ${port.name}`, owner: port.faction, L, dark: wreck,
    entry: { room: lock.id, x: -5.2, y: 9, yaw: 0 }, exit: { room: lock.id, x: -8.2, y: 9 },
    goal: { kind: O.goal, room: goal.id, at: g0, name: '' },
    // against the rooms' end walls (the furniture is along their back walls)
    guards, lockers: wreck ? [] : [{ room: sec.id, at: spot(sec, lenOf(sec) - 0.3, depthOf(sec) * 0.5), card: 2, name: 'Keycard locker' }],
    consoles: wreck ? [] : [{ room: sec.id, at: spot(sec, 0.3, depthOf(sec) * 0.5), kind: 'alarm', name: 'Alarm panel' }],
    caches: [],
  };
  // a derelict's crew left their rounds in the quarters' lockers
  if (wreck) site.caches.push({ room: sec.id, at: spot(sec, 0.45, depthOf(sec) * 0.45), what: 'ammo', name: 'The crew\'s lockers' });
  if (arm) site.caches.push({ room: arm.id, at: spot(arm, 0.45, depthOf(arm) * 0.45), what: 'ammo', name: 'Ammunition cabinet' }, { room: arm.id, at: spot(arm, lenOf(arm) - 0.45, depthOf(arm) * 0.45), what: 'frag', name: 'Grenade crate' });
  const med = rooms.find((q) => q.kind === 'medbay');
  if (med) site.caches.push({ room: med.id, at: spot(med, 0.25, depthOf(med) * 0.5), what: 'medkit', name: 'Medkit' });
  const npcs = [];
  if (O.goal === 'captive') {
    const who = alienOf(strHash(`${h}:captive`), { species: r(700) < 0.7 || whoName ? 'human' : fromMix(mix, r(701)), role: 'traveler' });
    if (whoName) who.name = whoName; // (the job's name for them)
    site.goal.name = who.name; site.goal.what = CAPTIVES[Math.floor(r(702) * CAPTIVES.length)];
    npcs.push({ id: 'captive', role: 'captive', room: goal.id, at: [g0[0], g0[1] + 0.8, 0], facing: 1, name: who.name, sub: `Held here · ${site.goal.what}`, info: describe(who).info, lines: [], look: lookOf(who), person: who, alien: who.species === 'human' ? null : who });
  } else if (O.goal === 'target') {
    const who = alienOf(strHash(`${h}:target`), { species: 'human', faction: port.faction, role: 'clerk' });
    who.clothing = 'coat'; who.gear = ['pad'];
    if (whoName) who.name = whoName;
    site.goal.name = who.name;
    guards.push({ id: 'target', person: who, look: lookOf(who), name: who.name, sub: `The director · ${describe(who).sub.split(' · ')[1]}`, weapon: null, hp: 60, shield: 30, card: 2, route: [], post: post(goal, [g0[0], g0[1] + 0.2], Math.PI / 2), target: true });
  } else if (O.goal === 'item') {
    site.goal.name = whatName || ITEMS[Math.floor(r(703) * ITEMS.length)];
  } else site.goal.name = O.goal === 'reactor' ? 'The reactor\'s control housing' : wreck ? 'The flight recorder' : 'The server room\'s terminal';
  // the same faces on every visit: the guards as npcs for the walk to draw (their places move as they do: src/walk/fight.js)
  for (const g of guards) {
    const p = g.post || g.route[0];
    npcs.push({ id: g.id, role: g.target ? 'target' : 'guard', guard: g.id, room: p.room, at: [p.x, p.y, 0], yaw: g.post ? g.post.yaw : 0, facing: 1, name: g.name, sub: g.sub, info: describe(g.person).info, lines: [], look: g.look, person: g.person, alien: g.person.species === 'human' ? null : g.person });
  }
  return { name: site.name, decks: [{ id: 'site', name: wreck ? `Derelict ${port.name}` : base ? 'Compound' : 'Restricted decks', z: [0, H] }], doorH: 2.4, rooms, doors, panes: [], hatches: [], shafts: [], ducts: [], windows: [], modules: [], hull: { parts: [] }, npcs, site };
}

/** After the world is built: each layout door's lock on the walk's own door, and the goal and the lockers as things standing in their rooms. */
export function armSite(world, layout) {
  layout.doors.forEach((d, i) => {
    const wd = world.doors.find((q) => q.id.startsWith(`door:${i}:`));
    if (wd) { wd.lock = d.lock || 0; wd.locked = wd.lock > 0; }
  });
  const S = layout.site, props = [];
  const prop = (o, kind, size, color) => { props.push({ ...o, kind, size, color }); const rm = world.rooms[o.room]; if (rm) rm.blocks.push({ x: [o.at[0] - size[0] / 2, o.at[0] + size[0] / 2], y: [o.at[1] - size[1] / 2, o.at[1] + size[1] / 2], what: o }); };
  const g = S.goal;
  if (g.kind === 'item') prop({ id: 'goal', room: g.room, at: g.at, name: g.name, info: 'On a stand of its own, under a lamp, tagged and sealed.' }, 'case', [0.7, 0.5, 1.15], [190, 160, 70]);
  if (g.kind === 'terminal') prop({ id: 'goal', room: g.room, at: g.at, name: g.name, info: S.dark ? 'The recorder\'s housing, armored orange, its release under a cover.' : 'The racks\' own terminal: a port for a spike under the screen.' }, 'terminal', [0.8, 0.5, 1.3], S.dark ? [200, 110, 40] : [70, 170, 200]);
  if (g.kind === 'reactor') prop({ id: 'goal', room: g.room, at: g.at, name: g.name, info: 'The reactor\'s control housing: break it here and it all comes down.' }, 'reactor', [1.2, 0.8, 2.0], [200, 110, 60]);
  // (the rest stand against an end wall: thin across the room's length)
  for (const l of S.lockers) prop({ id: 'locker', ...l, info: 'A wall locker of keycards. One is still in it.' }, 'locker', [0.4, 0.7, 1.9], [90, 110, 140]);
  for (const c of S.consoles) prop({ id: 'alarm', ...c, info: 'The site\'s alarm, and the switch to silence it.' }, 'console', [0.45, 0.8, 1.25], [180, 60, 50]);
  S.caches.forEach((c, i) => prop({ id: `cache${i}`, ...c, info: c.what === 'ammo' ? 'Rounds and charge cells.' : c.what === 'frag' ? 'Frag grenades, in a crate.' : 'A medkit on the wall.' }, c.what === 'medkit' ? 'medkit' : 'crate', c.what === 'medkit' ? [0.3, 0.5, 1.4] : [0.8, 0.8, 0.7], c.what === 'medkit' ? [220, 220, 220] : [96, 104, 86]));
  world.props = props;
  world.doorH = layout.doorH;
  world.dark = !!S.dark; // (a derelict: its emergency lights, and those not all working)
  world.site = S;
  return world;
}
