// The ship's utility mounts and the kit they carry: heat sink launchers,
// chaff launchers, shield cell banks and an electronic countermeasure, as the
// pilot's controls have them (LS with A, Y, B and X). How many mounts a ship
// has is its type's; what's on them is fitted at outfitting. The launchers
// and banks carry a few rounds each, made up again at a port for a price; the
// ECM only needs time to recharge. And heat: what the guns, the boost and a
// shield cell put into the ship, which silent running keeps in. Pure: no DOM.

/** The kit: what each does, how many it carries, what a round costs to replace. */
export const UTIL = {
  heatsink: { name: 'Heat sink launcher', ammo: 3, rearm: 160, text: 'Throws out a sink that takes the ship\'s heat with it, and keeps it cool a while.' },
  chaff: { name: 'Chaff launcher', ammo: 5, rearm: 80, text: 'A cloud of chaff that spoils the aim of the ships shooting at you for eight seconds.' },
  cells: { name: 'Shield cell bank', ammo: 2, rearm: 450, text: 'Pours a cell into the shields over four seconds: most of a shield back, and a lot of heat.' },
  ecm: { name: 'Electronic countermeasure', ammo: null, cool: 12, text: 'A pulse that breaks the lock of the hostiles near you, and an interdictor\'s pull in gravitational cruise.' },
};
export const UTIL_IDS = Object.keys(UTIL);
/** Heat (of the scale where 1 is critical): a second of each gun firing, a boost's kick, a shield cell's whole dose. */
export const HEAT = { gun: 0.014, boost: 0.1, cell: 0.38 };
export const CHAFF_S = 8, CELL_S = 4, SINK_S = 6, ECM_RANGE = 3, ECM_LOST_S = 5;

/** What's on the mounts (outfit util1..utilN): { heatsink: n, chaff: n, cells: n, ecm: n }. */
export function utilitiesOf(outfit = {}, mounts = 4) {
  const out = Object.fromEntries(UTIL_IDS.map((k) => [k, 0]));
  for (let i = 1; i <= mounts; i++) { const u = outfit[`util${i}`]; if (u && out[u] != null) out[u]++; }
  return out;
}
/** A full load for what's fitted: { heatsink, chaff, cells } rounds. */
export function fullLoad(fitted) {
  return { heatsink: fitted.heatsink * UTIL.heatsink.ammo, chaff: fitted.chaff * UTIL.chaff.ammo, cells: fitted.cells * UTIL.cells.ammo };
}
/** What making the load up again costs, and the load made up. */
export function rearm(ammo, fitted) {
  const full = fullLoad(fitted);
  let cost = 0;
  for (const k of ['heatsink', 'chaff', 'cells']) cost += Math.max(0, full[k] - (ammo[k] || 0)) * UTIL[k].rearm;
  return { cost, ammo: full };
}
/** Use a round of something: true if there was one. */
export function useRound(ammo, k) {
  if (!ammo || !(ammo[k] > 0)) return false;
  ammo[k]--;
  return true;
}
