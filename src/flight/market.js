// The commodity market at each port: what it sells and what it wants, at
// prices its system's economy sets. A port makes cheap what its economy
// produces and pays well for what its economy uses up; the prices drift from
// day to day, and each port is a little dearer or cheaper than its neighbor.
// Its stock of what it makes runs down as you buy and fills again the next
// day. The ores from the rings are commodities here too. Pure: no DOM.
import { hash, strHash } from '../render/gfx.js';

/** Every commodity: name, category, galactic average price (cr/t), the economies that make it and those that use it. */
export const COMMODITIES = [
  ['Grain', 'Foods', 220, ['Agriculture'], ['Industrial', 'Extraction', 'High Tech', 'Refinery', 'Service', 'Military', 'Colony']],
  ['Fruit and Vegetables', 'Foods', 380, ['Agriculture'], ['Extraction', 'Industrial', 'Tourism']],
  ['Algae', 'Foods', 140, ['Agriculture', 'Colony'], ['Refinery', 'Extraction', 'Terraforming']],
  ['Liquor', 'Foods', 700, ['Agriculture'], ['Tourism', 'Service', 'Extraction']],
  ['Basic Medicines', 'Medicines', 420, ['High Tech', 'Industrial'], ['Extraction', 'Agriculture', 'Colony', 'Military']],
  ['Advanced Medicines', 'Medicines', 1300, ['High Tech'], ['Colony', 'Extraction', 'Service']],
  ['Mining Equipment', 'Machinery', 760, ['Industrial'], ['Extraction', 'Terraforming']],
  ['Agricultural Machinery', 'Machinery', 640, ['Industrial'], ['Agriculture', 'Terraforming']],
  ['Water Purifiers', 'Industrial', 330, ['Industrial'], ['Agriculture', 'Extraction', 'Colony', 'Terraforming']],
  ['Polymers', 'Industrial', 280, ['Refinery'], ['Industrial', 'High Tech']],
  ['Superconductors', 'Industrial', 1100, ['Refinery'], ['High Tech', 'Industrial', 'Military']],
  ['Computer Components', 'Technology', 560, ['Industrial', 'High Tech'], ['Service', 'Tourism', 'Refinery', 'Military']],
  ['Robotics', 'Technology', 1900, ['High Tech'], ['Industrial', 'Extraction', 'Military', 'Terraforming']],
  ['Consumer Technology', 'Technology', 2400, ['High Tech'], ['Tourism', 'Service', 'Agriculture']],
  ['Clothing', 'Consumer', 340, ['Industrial'], ['Extraction', 'Tourism', 'Colony']],
  ['Hydrogen Fuel', 'Chemicals', 110, ['Refinery', 'Extraction'], ['Industrial', 'High Tech', 'Service', 'Colony', 'Military', 'Terraforming']],
  ['Aluminum', 'Metals', 340, ['Refinery'], ['Industrial']],
  ['Titanium', 'Metals', 1100, ['Refinery'], ['Industrial', 'High Tech', 'Military']],
  // the new economies' goods: what the arsenals, the world-makers and the settlements make and need
  ['Munitions', 'Military', 900, ['Military'], ['Extraction', 'Service']],
  ['Armor Plating', 'Military', 1250, ['Military'], ['Industrial', 'Service']],
  ['Atmospheric Processors', 'Machinery', 1500, ['Terraforming'], ['Colony', 'Agriculture']],
  ['Soil Cultures', 'Foods', 260, ['Terraforming'], ['Agriculture', 'Colony']],
  ['Prefab Habitats', 'Industrial', 820, ['Industrial'], ['Colony', 'Terraforming', 'Extraction']],
  ['Handicrafts', 'Consumer', 480, ['Colony'], ['Tourism', 'Service']],
  // the ores the rings give up (mining.js), raw from the extraction economies, wanted by the refineries and the makers
  ['Bauxite', 'Minerals', 140, ['Extraction'], ['Refinery']],
  ['Bertrandite', 'Minerals', 1700, ['Extraction'], ['Refinery', 'Industrial']],
  ['Gallite', 'Minerals', 1650, ['Extraction'], ['Refinery', 'Industrial']],
  ['Indite', 'Minerals', 1900, ['Extraction'], ['Refinery', 'High Tech']],
  ['Silver', 'Metals', 3700, ['Extraction'], ['Industrial', 'Tourism', 'High Tech']],
  ['Gold', 'Metals', 4400, ['Extraction'], ['Tourism', 'High Tech', 'Service']],
  ['Palladium', 'Metals', 5100, ['Extraction'], ['High Tech', 'Industrial']],
  ['Osmium', 'Metals', 4800, ['Extraction'], ['Industrial', 'High Tech']],
  ['Platinum', 'Metals', 7300, ['Extraction'], ['High Tech', 'Industrial', 'Refinery']],
  ['Painite', 'Minerals', 6400, ['Extraction'], ['Tourism', 'High Tech']],
].map(([name, cat, base, makes, uses]) => ({ name, cat, base, makes, uses }));
const BY_NAME = Object.fromEntries(COMMODITIES.map((c) => [c.name, c]));
export const isCommodity = (name) => !!BY_NAME[name];
export const commodity = (name) => BY_NAME[name] || null;
const DAY = 86400;

/** The economies of a system, from its profile ('Extraction / Industrial' → ['Extraction', 'Industrial']). */
export const economiesOf = (profile) => (profile && profile.economy && profile.economy !== 'None' ? profile.economy.split(' / ') : []);

/**
 * A port's market at mission time mt: [{ name, cat, base, buy (what you pay, or null: not sold here), sell (what it pays),
 * stock (t it has), demand ('high' | 'low' | null), made (it's made here), wanted (it's used up here) }].
 * bought: { name: tonnes bought here today } (the stock it's lost). An uninhabited port has no market.
 */
export function marketAt(portId, economies, mt, bought = {}) {
  if (!economies.length) return [];
  const day = Math.floor(mt / DAY), h = strHash(`${portId}:market`);
  return COMMODITIES.map((c, i) => {
    const made = c.makes.some((e) => economies.includes(e)), wanted = c.uses.some((e) => economies.includes(e));
    const drift = 0.92 + 0.16 * hash(h, i * 7 + day, 31), port = 0.95 + 0.1 * hash(h, i, 37);
    const k = made && !wanted ? 0.68 : wanted && !made ? 1.32 : made && wanted ? 0.95 : 1.06;
    const mid = c.base * k * drift * port;
    const full = made ? Math.round(80 + 220 * hash(h, i, 41)) : wanted ? 0 : Math.round(4 + 16 * hash(h, i, 43));
    const stock = Math.max(0, full - (bought[c.name] || 0));
    return { ...c, made, wanted, buy: full > 0 ? Math.round(mid * 1.04) : null, sell: Math.round(mid * (made ? 0.9 : 0.97)), stock, demand: wanted ? 'high' : made ? null : 'low' };
  });
}

/** What a system trades, for the galaxy map: { exports: [names], imports: [names] }, the three most made and most wanted. */
export function tradeSummary(economies) {
  const ex = COMMODITIES.filter((c) => c.makes.some((e) => economies.includes(e)) && !c.uses.some((e) => economies.includes(e))).sort((a, b) => b.base - a.base);
  const im = COMMODITIES.filter((c) => c.uses.some((e) => economies.includes(e)) && !c.makes.some((e) => economies.includes(e))).sort((a, b) => b.base - a.base);
  return { exports: ex.slice(0, 3).map((c) => c.name), imports: im.slice(0, 3).map((c) => c.name) };
}

/** Buy a tonne: paid for, into the hold. Returns a message. cargo: the hold (one entry a tonne), max its size. */
export function buyOne(p, row, max) {
  if (!row || row.buy == null) return 'Not sold here';
  if (row.stock <= 0) return 'Sold out here today';
  if ((p.cargo || []).length >= max) return 'The hold is full';
  if (p.credits < row.buy) return 'Not enough credits';
  p.credits -= row.buy;
  (p.cargo = p.cargo || []).push({ name: row.name, value: row.buy, kind: 'commodity' });
  return `Bought 1 t of ${row.name} for ${row.buy.toLocaleString('en-US')} cr`;
}
/** Sell a tonne from the hold: the oldest bought of it. Returns { msg, profit }. */
export function sellOne(p, row) {
  const i = (p.cargo || []).findIndex((x) => x.name === row.name && x.kind !== 'mission'); // a mission's cargo isn't yours to sell
  if (i < 0) return { msg: `No ${row.name} in the hold` };
  const [item] = p.cargo.splice(i, 1);
  p.credits += row.sell;
  if (row.sell > 0) p.earned = (p.earned || 0) + Math.max(0, row.sell - (item.kind === 'commodity' ? item.value : 0));
  const profit = row.sell - (item.kind === 'commodity' ? item.value : 0);
  return { msg: `Sold 1 t of ${row.name} for ${row.sell.toLocaleString('en-US')} cr${item.kind === 'commodity' ? ` (${profit >= 0 ? '+' : ''}${profit.toLocaleString('en-US')})` : ''}`, profit };
}
