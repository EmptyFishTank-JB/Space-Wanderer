// The ship's guns: where each hardpoint's barrels end (its muzzle), in the
// ship's own frame (meters: x fore, y starboard, z up, from amidships on the
// main deck), exactly as the 3D layout places its turrets and the hull draws
// them; and what each carries (src/flight/loadout.js: each hardpoint its own weapon, a mining laser included). A save
// from before that had the lasers on the four forward hardpoints (the dorsal pair and the bow pair), the mining laser on
// the port ventral one.
// Each fires straight ahead along the ship's nose, from its own muzzle. Pure.
import { v3 } from './world3d.js';

/** Where the ship's turrets are (from ship3d.json), if it isn't to hand. */
const FALLBACK = [
  { id: 'hp_large_p', size: 'large', mount: 'belly', x: 6, y: -8, z: [-7.53, -6.38], r: 1.5 },
  { id: 'hp_large_s', size: 'large', mount: 'belly', x: 6, y: 8, z: [-7.53, -6.38], r: 1.5 },
  { id: 'hp_med_p', size: 'medium', mount: 'top', x: 31, y: -10, z: [3.83, 4.66], r: 1.05 },
  { id: 'hp_med_s', size: 'medium', mount: 'top', x: 31, y: 10, z: [3.83, 4.66], r: 1.05 },
  { id: 'hp_small_p', size: 'small', mount: 'top', x: 44, y: -5, z: [2.95, 3.54], r: 0.7 },
  { id: 'hp_small_s', size: 'small', mount: 'top', x: 44, y: 5, z: [2.95, 3.54], r: 0.7 },
];

/** Every hardpoint: { id, size, mount, miningOnly, muzzle: [x, y, z] (m, the barrels' tips, between the pair) }. Matches hull3d's turret. */
export function hardpoints(ship3d) {
  const mods = ship3d && Array.isArray(ship3d.modules) ? ship3d.modules.filter((m) => m.shape === 'turret') : [];
  return (mods.length ? mods : FALLBACK).map((m) => {
    const up = m.mount === 'top' ? 1 : -1, base = up > 0 ? m.z[0] : m.z[1], h = m.z[1] - m.z[0];
    // where it sits ("port ventral"); stock: one of the four forward guns the ship was built with (the loadout's damage is
    // reckoned against them); a hardpoint is just a hardpoint (an optional miningOnly: true in the layout would restrict one)
    const where = `${m.y < 0 ? 'port' : 'starboard'} ${m.mount === 'belly' ? 'ventral' : m.x > 40 ? 'bow' : 'dorsal'}`;
    return { id: m.id, size: m.size, mount: m.mount, where, stock: STOCK_GUNS.includes(m.id), miningOnly: !!m.miningOnly, muzzle: [m.x + m.r * 3, m.y, base + up * h * 0.7] };
  });
}
const STOCK_GUNS = ['hp_med_p', 'hp_med_s', 'hp_small_p', 'hp_small_s'];

/** What an older save had on them: { lasers: [hardpoint], mining: hardpoint | null } (the loadout, src/flight/loadout.js, is per hardpoint now). */
export function armament(hps, { mining = false } = {}) {
  const byId = Object.fromEntries(hps.map((h) => [h.id, h]));
  const lasers = ['hp_med_p', 'hp_med_s', 'hp_small_p', 'hp_small_s'].map((id) => byId[id]).filter(Boolean);
  return { lasers: lasers.length ? lasers : hps.slice(0, 2), mining: mining ? byId.hp_large_p || hps[0] : null };
}

/** A muzzle in the world (km), for a craft at w ({ p, f, r, u }). */
export function muzzleAt(w, muzzle) {
  return v3.add(w.p, v3.mul(v3.add(v3.add(v3.mul(w.f, muzzle[0]), v3.mul(w.r, muzzle[1])), v3.mul(w.u, muzzle[2])), 0.001));
}
