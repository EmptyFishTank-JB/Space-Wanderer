// The ships a pilot can own: the long-range survey ship the voyage began in,
// three smaller ones a shipyard sells, flown from a cockpit with no one else
// aboard. The Linnet is the cheapest way into the black: two small guns, a
// little hold, a short jump (and what you're given to start over in when a
// payment plan's creditors take back what you owe them for). The Latchwing is a recovery tender, walkable end
// to end (src/ships/latchwing.js). The Kestrel is a fighter: two large guns, heavy armor and shields,
// quick on the stick, short legs and little room. The Courser does a bit of
// everything: fast, four guns, a good hold, a rover bay, a fair jump. Each
// type is its handling (the spec the flight model reads), its build (armor,
// shields, guns, hold, tank and drive), its hardpoints (m, in its own frame:
// x fore, y starboard, z up; each with its size (small, medium, large, huge) and where it sits; any of them may hold a mining laser, and a
// design may mark one `miningOnly`, which takes nothing else (none does yet)), its cockpit and its price. ratedBar: the pressure its hull takes (bar) before it gives
// way, in a giant's air; outfitting's pressure hull raises it (career.js OUTFIT.pressure). spec.water: the float rating on a sea (float.js): reserve (share of lift to spare when sealed: 0 or less
// sinks), seaCode (the worst WMO sea state it rides without shipping water), flood (seconds to fill past its reserve with water over the deck).
//
// The fleet is kept with the pilot's record: one ship flown, the rest stored
// at the ports where they were left, each with its own fuel, hull, outfit and
// cargo. Buying or switching is done at a port. Pure: no DOM.
import { sizeOf } from './world3d.js';
import { SPEC } from './craft.js';
import { stowOutfit } from './storage.js';
import { slotsOf, overhaulOutfit } from './loadout.js';

export const SHIP_TYPES = {
  survey: {
    id: 'survey', name: 'Survey ship', maker: 'the voyage', role: 'Explorer', price: 0, sold: false,
    spec: SPEC.ship, ratedBar: 10, armor: 1, shieldK: 1, dmgK: 1, cargo: 8, tank: 64, jump: { range: 36, maxFuel: 8 },
    interior: true, skiff: true, rover: true, cockpit: null, mesh: 'ship', len: 138, plant: 19.2, utility: 4,
    text: 'The long-range survey ship the voyage began in: walkable decks, a skiff and a rover, the longest jump of the three, and a traveler of its own.',
  },
  linnet: {
    id: 'linnet', name: 'Linnet', maker: 'Halvard Yards', role: 'Starter', price: 9000, sold: true,
    spec: { water: { reserve: 0.1, seaCode: 4, flood: 90 }, vmax: 0.22, boost: 0.34, rev: 0.1, accel: 0.06, lat: 0.08, rates: [1.2, 0.75, 2.0], sc: true, box: [9.85, 8.4, 2.3], boxC: [-0.85, 0, 0.5], clear: 0.003, name: 'the Linnet', fuelK: 0.8 },
    ratedBar: 6, armor: 0.7, shieldK: 0.7, dmgK: 0.8, cargo: 4, tank: 8, jump: { range: 14, maxFuel: 1.6 },
    interior: false, skiff: false, rover: false, cockpit: 'linnet', mesh: 'linnet', len: 18, plant: 10, utility: 1, hatch: [-1, -6, -1.4],
    hardpoints: [{ id: 'hp_s_p', size: 'small', where: 'port nose', muzzle: [8.5, -2.6, -0.4] }, { id: 'hp_s_s', size: 'small', where: 'starboard nose', muzzle: [8.5, 2.6, -0.4] }],
    seat: [4.2, 0, 1.0],
    text: 'The cheapest way into the black: two small guns, a hold for four tonnes and a short jump. Nobody\'s dream ship, and nearly everybody\'s first.',
  },
  kestrel: {
    id: 'kestrel', name: 'Kestrel', maker: 'Halvard Yards', role: 'Combat', price: 62000, sold: true,
    spec: { water: { reserve: -0.2, seaCode: 3, flood: 30 }, vmax: 0.21, boost: 0.36, rev: 0.12, accel: 0.07, lat: 0.095, rates: [1.35, 0.85, 2.3], sc: true, box: [19.8, 17.2, 4.6], boxC: [-0.8, 0, 1.0], clear: 0.004, name: 'the Kestrel', fuelK: 1.6 },
    ratedBar: 12, armor: 1.8, shieldK: 1.6, dmgK: 1.8, cargo: 4, tank: 16, jump: { range: 19, maxFuel: 3.2 },
    interior: false, skiff: false, rover: false, cockpit: 'kestrel', mesh: 'kestrel', len: 38, plant: 17.5, utility: 4, hatch: [2, -18, -2],
    hardpoints: [{ id: 'hp_l_p', size: 'large', where: 'port wing', muzzle: [17, -7.5, 3.4] }, { id: 'hp_l_s', size: 'large', where: 'starboard wing', muzzle: [17, 7.5, 3.4] }],
    seat: [11.2, 0, 2.3],
    text: 'A heavy fighter built round two large hardpoints and a pilot who means it. Armored and shielded far past its size and quick in a turn, but short-legged, with a hold for four tonnes.',
  },
  latchwing: {
    id: 'latchwing', name: 'Latchwing', maker: 'Codex Pattern Works', role: 'Salvage', price: 21000, sold: true,
    // its box: the hull's whole envelope, gear down (its feet at z -1.51 m), half each way, about its middle
    spec: { water: { reserve: 0.3, seaCode: 5, flood: 240 }, vmax: 0.24, boost: 0.36, rev: 0.09, accel: 0.05, lat: 0.075, rates: [1.0, 0.65, 1.7], sc: true, box: [8.825, 4.945, 2.845], boxC: [0.345, -0.515, 1.336], clear: 0.00151, name: 'the Latchwing', fuelK: 0.9 },
    ratedBar: 9, armor: 0.9, shieldK: 0.8, dmgK: 0.75, cargo: 12, tank: 12, jump: { range: 18, maxFuel: 2.2 },
    interior: false, cabin: 'latchwing', skiff: false, rover: false, cockpit: 'latchwing', mesh: 'latchwing', len: 18, plant: 12, utility: 2,
    hatch: [-7.125, 0.25, 1.075], lamp: [7.91, 0, -0.6],
    hardpoints: [{ id: 'hp_s_p', size: 'small', where: 'port rail', muzzle: [4.74, -1.17, -1.13] }, { id: 'hp_s_s', size: 'small', where: 'starboard rail', muzzle: [4.74, 1.17, -1.13] }],
    seat: [6.05, 0, 1.55],
    text: 'A recovery tender: a blister bridge, a pressure spine you can walk end to end, a recovery jaw for its scoop and a gantry in its bay. Two small lasers on its rails, two utility mounts, a twelve-tonne hold. Built to bring things home.',
  },
  courser: {
    id: 'courser', name: 'Courser', maker: 'Meridian Drive Works', role: 'Multi-role', price: 38000, sold: true,
    spec: { water: { reserve: 0.15, seaCode: 5, flood: 200 }, vmax: 0.31, boost: 0.52, rev: 0.1, accel: 0.056, lat: 0.07, rates: [0.95, 0.55, 1.6], sc: true, box: [14.85, 19.2, 3.6], boxC: [-0.85, 0, 0.6], clear: 0.004, name: 'the Courser', fuelK: 1.1 },
    ratedBar: 8, armor: 1.05, shieldK: 1.05, dmgK: 1.15, cargo: 24, tank: 32, jump: { range: 28, maxFuel: 6 },
    interior: false, skiff: false, rover: true, cockpit: 'courser', mesh: 'courser', len: 28, plant: 16, utility: 2, hatch: [0, -20, -1.5], roverAt: [-2, -12, -4.4],
    hardpoints: [{ id: 'hp_m_p', size: 'medium', where: 'port wing', muzzle: [9, -9, 0.4] }, { id: 'hp_m_s', size: 'medium', where: 'starboard wing', muzzle: [9, 9, 0.4] }, { id: 'hp_s_p', size: 'small', where: 'port nose', muzzle: [13, -3.2, -1.1] }, { id: 'hp_s_s', size: 'small', where: 'starboard nose', muzzle: [13, 3.2, -1.1] }],
    seat: [9.4, 0, 1.25],
    text: 'Fast, roomy and honest: four guns, a twenty-four tonne hold, a bay for the rover and a fair jump. Not the best at anything, good at everything.',
  },
};
/** The ships a shipyard sells, cheapest first. */
/** A ship type's size class (the pads it can use: 'S', 'M', 'L'), from its hull's footprint. */
export const shipSize = (type) => sizeOf(type.spec.box[0] * 2, type.spec.box[1] * 2);
export const FOR_SALE = Object.values(SHIP_TYPES).filter((t) => t.sold).sort((a, b) => a.price - b.price);
export const typeOf = (id) => SHIP_TYPES[id] || SHIP_TYPES.survey;

/** Fuel (of a tank) a hyperspace jump of d ly takes in a ship of this type: its drive's curve, its tank. */
export const jumpFuelFor = (type, d) => (type.jump.maxFuel * Math.min(1, d / type.jump.range) ** 2.45) / type.tank;
/** What a refill and a full repair cost in a ship of this type, beside the survey ship's (a bigger tank costs more to fill). */
export const fuelPriceK = (type) => type.tank / 64;
export const repairPriceK = (type) => (type.id === 'survey' ? 1 : 0.3 + type.price / 120000);
/** Rebuy: what the insurer asks when one is lost (the survey ship's as it was). */
export const rebuyOf = (type, base = 5000) => (type.id === 'survey' ? base : Math.round(type.price * 0.06 + 1500));

/** The fleet as kept, made whole (a record from before there was a fleet has only the survey ship, flown). */
export function fleetOf(p) {
  if (!Array.isArray(p.fleet) || !p.fleet.length) { p.fleet = [{ id: 'survey', type: 'survey', at: null }]; p.shipId = 'survey'; }
  if (!p.fleet.some((s) => s.id === p.shipId)) p.shipId = p.fleet[0].id;
  return p.fleet;
}
export const activeShip = (p) => fleetOf(p).find((s) => s.id === p.shipId);
/** The ships stored at a port ({ system, port }). */
export const storedAt = (p, at) => fleetOf(p).filter((s) => s.id !== p.shipId && s.at && !s.at.arrives && s.at.system === at.system && s.at.port === at.port);
/**
 * A ship stored in another port, sent for (as Elite's transfers): what it costs (cr) and how long it takes (s) to
 * bring it `ly` light years. The survey ship, priced at nothing (it's the voyage's), is valued as a big explorer.
 */
export const transferCost = (type, ly) => Math.round(250 + ly * (10 + Math.max(type.price, 45000) / 15000));
export const transferTime = (ly) => Math.round(60 + ly * 12);
/** Send for a ship of yours stored elsewhere, to `at` (a port: { system, port, name }), `ly` away: paid for now, it's there at `now` + its time. Returns a message. */
export function transferShip(p, shipId, at, ly, now) {
  const s = fleetOf(p).find((x) => x.id === shipId);
  if (!s || s.id === p.shipId || !s.at) return 'You are flying that one';
  if (s.at.system === at.system && s.at.port === at.port) return s.at.arrives ? 'It is on its way here already' : 'It is stored here already';
  const cost = transferCost(typeOf(s.type), ly), t = transferTime(ly);
  if (p.credits < cost) return `Not enough credits: bringing it here costs ${cost.toLocaleString('en-US')} cr`;
  p.credits -= cost;
  s.at = { ...at, arrives: now + t };
  return `Transfer booked: the ${shipName(s)} is here in ${Math.ceil(t / 60)} min, for ${cost.toLocaleString('en-US')} cr`;
}
/** Ships sent for that have come in by `now`: stored where they were sent. Returns those that have. */
export function settleTransfers(p, now) {
  const came = [];
  for (const s of fleetOf(p)) if (s.at && s.at.arrives && s.at.arrives <= now) { delete s.at.arrives; came.push(s); }
  return came;
}

// what of the record belongs to the ship flown (and goes with it into storage)
const OWN = ['fuel', 'hull', 'outfit', 'cargo'];
const fresh = () => ({ fuel: 1, hull: 1, outfit: {}, cargo: [] });

/** Put the ship flown away at `at`, and take `next` (a fleet record) out to fly. */
function swap(p, next, at) {
  const cur = activeShip(p);
  for (const k of OWN) cur[k] = JSON.parse(JSON.stringify(p[k] ?? fresh()[k]));
  cur.at = { ...at };
  for (const k of OWN) p[k] = JSON.parse(JSON.stringify(next[k] ?? fresh()[k]));
  for (const k of OWN) delete next[k];
  next.at = null;
  p.shipId = next.id;
}

/** Buy a ship at a port: paid for (price: what's paid now, if not all of it), the one you flew in stored there. Returns a message; on success the new one is flown. */
export function buyShip(p, typeId, at, price = null) {
  const t = SHIP_TYPES[typeId];
  if (!t || !t.sold) return 'Not for sale here';
  const pay = price ?? t.price;
  if (p.credits < pay) return 'Not enough credits';
  fleetOf(p);
  const prev = activeShip(p);
  p.credits -= pay;
  const n = p.fleet.filter((s) => s.type === typeId).length + 1;
  const rec = { id: `${typeId}-${p.fleet.length + 1}-${n}`, type: typeId, name: `${t.name}${n > 1 ? ` ${n}` : ''}`, ...fresh(), at: null };
  p.fleet.push(rec);
  swap(p, rec, at);
  return `Bought: the ${rec.name}, for ${pay.toLocaleString('en-US')} cr${pay < t.price ? ' down' : ''}. The ${shipName(prev).toLowerCase()} is stored here`;
}
/**
 * Lost: the ship flown (and any of `take`, ship ids, wherever they're stored) gone from the fleet, and a new
 * Linnet to fly, at `at`: a fresh start, with nothing in its hold. The survey ship is never lost: it's the voyage's,
 * so if it went with you it's put back, stored at `at`. Returns the new ship's record.
 */
export function startOver(p, at, take = []) {
  fleetOf(p);
  const cur = activeShip(p);
  const gone = new Set(take);
  if (cur.type !== 'survey') gone.add(cur.id);
  else { for (const k of OWN) cur[k] = fresh()[k]; cur.fuel = 1; cur.at = { ...at }; } // towed in, and stored
  p.fleet = p.fleet.filter((s) => !gone.has(s.id) || s.type === 'survey');
  const n = p.fleet.filter((s) => s.type === 'linnet').length + 1;
  const rec = { id: `linnet-${p.fleet.length + 1}-${n}-${Math.floor(Math.random() * 1e6).toString(36)}`, type: 'linnet', name: `Linnet${n > 1 ? ` ${n}` : ''}`, at: null };
  p.fleet.push(rec);
  p.shipId = rec.id;
  const f = fresh();
  for (const k of OWN) p[k] = f[k];
  return rec;
}
/** Fly a ship stored at this port instead (the one you came in stored in its place). */
export function switchShip(p, shipId, at) {
  const next = storedAt(p, at).find((s) => s.id === shipId);
  if (!next) return 'That ship is not stored here';
  swap(p, next, at);
  return `Now flying: the ${shipName(next)}`;
}
/** Sell a ship stored at this port, for most of what it cost (never the survey ship: it's the voyage's). The weapons and utilities fitted to it aren't sold with it: they go into storage at this port, still yours (storage.js). */
export function sellShip(p, shipId, at) {
  const s = storedAt(p, at).find((x) => x.id === shipId);
  if (!s) return 'That ship is not stored here';
  const t = typeOf(s.type);
  if (t.id === 'survey') return 'The survey ship is not yours to sell';
  const price = Math.round(t.price * 0.8);
  p.credits += price;
  if (s.outfit) overhaulOutfit(p, s.outfit, slotsOf(t), at); // (an older record's laser made over first, so it's the modules it really had)
  const n = stowOutfit(p, s.outfit, at);
  p.fleet = p.fleet.filter((x) => x !== s);
  return `Sold: the ${shipName(s)}, for ${price.toLocaleString('en-US')} cr${n ? `. Its ${n} module${n === 1 ? '' : 's'} are in storage here` : ''}`;
}
export const shipName = (s) => s.name || typeOf(s.type).name;
