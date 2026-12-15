// The ship's systems, for its right-hand panel: the modules fitted (the core
// ones every ship has, and what you've bought at outfitting), each with its
// class, the power it draws and its integrity, and which can be switched off;
// and the power plant's output against what's switched on. A module's wear
// follows the hull's (some feel a knock more than others), and repairs put
// both right. Pure: no DOM.
import { OUTFIT } from './career.js';
import { UTIL } from './kit.js';
import { slotsOf, gunsOf, minersOf } from './loadout.js';

/** The power plant's output, MW. */
export const POWER_CAP = 19.2;

// what each outfitting choice is as a module: its class and rating, and its draw (MW)
const FITTED = {
  shield: { standard: ['4D', 2.4], reinforced: ['4B', 3.1], prismatic: ['4A', 3.9] },
  power: { standard: ['3D', 0.56], charged: ['3A', 0.92] },
  scoop: { standard: ['3D', 0.38], wide: ['3A', 0.62] },
};
const fitted = (profile, slot) => (OUTFIT[slot].find((o) => o.id === (profile.outfit || {})[slot]) || OUTFIT[slot][0]);

/**
 * The ship's modules: [{ id, name, cls, power (MW), on, canSwitch, health (0..1), group ('core' | 'optional' | 'hardpoint') }].
 * c: the ship (its hull and what's been switched off, c.off), profile: what's fitted (hardpointSlots: the ship's hardpoints, loadout.js
 * slotsOf; its type's if none are given).
 */
export function shipModules(profile, c, type = null, hardpointSlots = null) {
  const hull = c.hull ?? 1, off = c.off || {};
  // a shipyard ship: its own drive and plant classes, tank, hold and number of guns (the survey ship's when none is given)
  const T = type && type.id !== 'survey' ? type : null, small = T && T.id === 'kestrel' ? '3A' : '4A';
  const wear = (w) => Math.max(0, Math.min(1, 1 - (1 - hull) * w));
  const out = [
    { id: 'plant', name: 'Power plant', cls: T ? small : '5A', power: 0, group: 'core', w: 0.4 },
    { id: 'thrusters', name: 'Thrusters', cls: T ? small : '4A', power: T ? 3.1 : 4.08, group: 'core', w: 0.7 },
    { id: 'fsd', name: 'Frame-shift drive', cls: T ? small : '4A', power: T ? 2.9 : 4.2, group: 'core', w: 0.55 },
    { id: 'life', name: 'Life support', cls: '3D', power: 0.32, group: 'core', w: 0.3 },
    { id: 'distributor', name: 'Power distributor', cls: '4A', power: 0.73, group: 'core', w: 0.5 },
    { id: 'sensors', name: 'Sensors', cls: '3D', power: 0.31, group: 'core', w: 0.45 },
    { id: 'tank', name: `Fuel tank (${T ? T.tank : 64} t)`, cls: T ? (T.tank > 20 ? '5C' : '4C') : '6C', power: 0, group: 'core', w: 0.2 },
  ];
  // the weapons, hardpoint by hardpoint (loadout.js): what each draws is its kind's and its size's
  const slots = hardpointSlots || slotsOf(T), guns = gunsOf(profile.outfit, slots), miners = minersOf(profile.outfit, slots);
  const kinds = [...new Set(guns.map((g) => g.item.id))], best = guns.reduce((b, g) => (!b || g.item.w > b.item.w ? g : b), null);
  out.push({
    id: 'weapons', group: 'hardpoint', w: 0.8, canSwitch: true, power: guns.reduce((a, g) => a + g.item.draw, 0), cls: best ? best.item.rating : '0A',
    name: !guns.length ? 'Weapons (none fitted)' : kinds.length === 1 ? `${best.item.name}${guns.length > 1 ? ` (${guns.length})` : ''}` : `Weapons (${guns.length}, mixed)`,
  });
  if (miners.length) out.push({ id: 'mining', name: miners.length > 1 ? `Mining lasers (${miners.length})` : 'Mining laser', cls: miners[0].item.rating, power: miners.reduce((a, g) => a + g.item.draw, 0), group: 'hardpoint', w: 0.6, canSwitch: true });
  for (const slot of ['shield', 'power', 'scoop']) {
    const o = fitted(profile, slot), [cl, pw] = FITTED[slot][o.id];
    out.push({ id: slot, name: o.name, cls: cl, power: pw, group: 'optional', w: slot === 'shield' ? 0.35 : 0.5, canSwitch: slot !== 'power' });
  }
  // the utility mounts, what's on each
  const mounts = (type && type.utility) || 4;
  for (let i = 1; i <= mounts; i++) {
    const u = (profile.outfit || {})[`util${i}`], U = u && UTIL[u];
    out.push({ id: `util${i}`, name: U ? U.name : 'Utility mount (empty)', cls: '0A', power: U ? 0.3 : 0, group: 'utility', w: 0.4 });
  }
  out.push({ id: 'cargo', name: `Cargo rack (${T ? T.cargo : 8} t)`, cls: T && T.cargo > 8 ? '5E' : '3E', power: 0, group: 'optional', w: 0.2 });
  out.push({ id: 'dockpc', name: 'Docking computer', cls: '1E', power: 0.39, group: 'optional', w: 0.3, canSwitch: true });
  out.push({ id: 'hatch', name: 'Cargo scoop', cls: '1E', power: 0.6, group: 'optional', w: 0.5 });
  return out.map(({ w, ...m }) => ({ ...m, canSwitch: !!m.canSwitch, on: m.id === 'dockpc' ? profile.dockComputer !== false : !off[m.id], health: wear(w) }));
}

/** What the switched-on modules draw against the plant's output. */
export function powerUse(mods, cap = POWER_CAP) {
  return { used: mods.reduce((a, m) => a + (m.on ? m.power : 0), 0), cap };
}
