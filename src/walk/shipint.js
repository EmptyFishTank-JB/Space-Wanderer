// The inside of a shipyard ship, in the 3D layout's own form so the walk can
// walk it: only the rooms a pilot alone needs. The Kestrel, a fighter: the
// cockpit, a short passage, a suit locker and airlock, and a small hold. The
// Courser: the cockpit, a passage down its middle, a cabin (a bunk, a table,
// a basin), the airlock, a hold, and the bay where the rover rides. One deck;
// the seat at the front of the cockpit, where you take the helm. Pure: no DOM.

import { hullOf } from '../ships/index.js';

const room = (id, x, y, axis, origin, name, info, role) => ({ id, deck: 'deck', x, y, axis, origin, name, info, role, new: true });
const door = (a, b, at) => ({ between: [a, b], at });

/**
 * A ship's interior, by its type: { name, decks, rooms, doors, ..., spots: { seat, lock, roverbay } }.
 * Each spot: { room, x, y, yaw } (m, in the layout's frame: x fore, y port to starboard... as the walk has it).
 */
export function interiorLayout(type) {
  // a hull built from its own parts: its own cabin, walked as it's built (src/ships/)
  const built = type.cabin && hullOf(type.cabin);
  if (built) return built.cabin();
  let rooms, doors, spots;
  if (type.id === 'kestrel') {
    rooms = [
      room('kx_cockpit', [8, 12.5], [-2, 2], '+y', -2, 'Cockpit', 'The pilot\'s seat under the canopy, the console wrapped round it. Sit down to take the helm.', 'sensor'),
      room('kx_passage', [2, 8], [-1.1, 1.1], '+x', 2, 'Passage', 'A narrow way back from the cockpit, cable runs overhead.', 'passage'),
      room('kx_lock', [2.4, 6.4], [-4.4, -1.1], '-y', -1.1, 'Suit locker and airlock', 'A suit on its rack and the outer hatch, to the pad or the ground.', 'security'),
      room('kx_hold', [-4, 2], [-2.6, 2.6], '+y', -2.6, 'Hold', 'Four tonnes of cargo racks, and the ammunition feeds for the big guns.', 'service'),
    ];
    doors = [door('kx_cockpit', 'kx_passage', [8, 0, 0]), door('kx_passage', 'kx_lock', [4.4, -1.1, 0]), door('kx_passage', 'kx_hold', [2, 0, 0])];
    spots = { seat: { room: 'kx_cockpit', x: 11.2, y: 0, yaw: 0 }, lock: { room: 'kx_lock', x: 4.4, y: -3.6, yaw: Math.PI / 2 }, outer: { room: 'kx_lock', x: 4.4, y: -4 } };
  } else if (type.id === 'linnet') {
    // the Linnet: the cockpit, and behind it the airlock with a suit and a locker; nothing else
    rooms = [
      room('lx_cockpit', [1.5, 5.5], [-1.6, 1.6], '+y', -1.6, 'Cockpit', 'A seat, a console and the canopy, close enough to touch all three.', 'sensor'),
      room('lx_lock', [-2.5, 1.5], [-1.6, 1.6], '+y', -1.6, 'Airlock and locker', 'A suit on its rack, a locker, and the outer hatch.', 'security'),
    ];
    doors = [door('lx_cockpit', 'lx_lock', [1.5, 0, 0])];
    spots = { seat: { room: 'lx_cockpit', x: 4.2, y: 0, yaw: 0 }, lock: { room: 'lx_lock', x: -0.6, y: -0.6, yaw: -Math.PI / 2 }, outer: { room: 'lx_lock', x: -0.6, y: -1 } };
  } else {
    rooms = [
      room('cx_cockpit', [7, 11.5], [-2.6, 2.6], '+y', -2.6, 'Cockpit', 'The broad windscreen and the console under it. Sit down to take the helm.', 'sensor'),
      room('cx_passage', [-4, 7], [-1.1, 1.1], '+x', -4, 'Passage', 'The way down the middle of the ship, doors off it to either side.', 'passage'),
      room('cx_cabin', [0.5, 6.5], [1.1, 5], '-x', 6.5, 'Cabin', 'A bunk, a fold-down table and a basin: home, on the long runs.', 'hab'),
      room('cx_lock', [1, 4.4], [-4.4, -1.1], '-y', -1.1, 'Suit locker and airlock', 'A suit on its rack and the outer hatch, to the pad or the ground.', 'security'),
      room('cx_roverbay', [-4, 1], [-5.6, -1.1], '-y', -1.1, 'Rover bay', 'The rover rides here on its lift, ready to go down to the ground.', 'service'),
      room('cx_hold', [-11, -4], [-4.2, 4.2], '+y', -4.2, 'Hold', 'Twenty-four tonnes of racks and tie-downs.', 'service'),
    ];
    doors = [door('cx_cockpit', 'cx_passage', [7, 0, 0]), door('cx_passage', 'cx_cabin', [3.5, 1.1, 0]), door('cx_passage', 'cx_lock', [2.7, -1.1, 0]),
      door('cx_passage', 'cx_roverbay', [-1.5, -1.1, 0]), door('cx_passage', 'cx_hold', [-4, 0, 0])];
    spots = { seat: { room: 'cx_cockpit', x: 10.2, y: 0, yaw: 0 }, lock: { room: 'cx_lock', x: 2.7, y: -3.6, yaw: Math.PI / 2 }, outer: { room: 'cx_lock', x: 2.7, y: -4 }, roverbay: { room: 'cx_roverbay', x: -1.5, y: -4.4, yaw: Math.PI / 2 } };
  }
  return { name: `the ${type.name}`, decks: [{ id: 'deck', name: 'Deck', z: [0, 2.5] }], rooms, doors, hatches: [], shafts: [], ducts: [], windows: [], modules: [], hull: { parts: [] }, npcs: [], spots };
}
