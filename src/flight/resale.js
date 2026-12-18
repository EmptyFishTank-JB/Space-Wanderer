// What a module fetches when it's sold: a fraction of its price that depends on where you sell it. Half is the base (a place
// that has nothing to say about it, or none given), and the place moves it up or down:
//   its economy (the market's: market.js economiesOf; a mixed one is read the way the market reads it, any of its economies
//   counts, so the best pays): Military pays more for weapons, High Tech for beams and advanced kit (the ECM), Industrial for
//   kinetics, Extraction and Refinery for mining lasers; Agriculture, Tourism and Service pay less for weapons;
//   its station: an outpost pays less, a big station more (stationtypes.js reach), a settlement a little less;
//   its state (the controlling faction's: war raises the price of weapons, a boom lifts everything, a bust lowers it);
//   its security (lawless space is armed to the teeth and pays more for weapons, a well policed system a little less);
//   whether its outfitter stocks the module itself (a little more);
//   and a small variation from the port's id, the same every visit, as stockAt's.
// Clamped to 30..85 percent and rounded to a whole percent (the menu shows it, and the credits are the price times exactly that).
// Standard issue (the pulse laser, the empty mount) is worth nothing anywhere. Pure: no DOM.
import { hash, strHash } from '../render/gfx.js';
import { STATION_TYPES } from './stationtypes.js';
import { economiesOf } from './market.js';

export const RESALE_BASE = 0.5, RESALE_MIN = 0.3, RESALE_MAX = 0.85;
const SIZES = ['small', 'medium', 'large', 'huge'];
const WEAPON_KINDS = { pulse: 'laser', burst: 'laser', beam: 'beam', multicannon: 'kinetic', cannon: 'kinetic', mining: 'mining' };
const WEAPONS = ['laser', 'beam', 'kinetic'];
const CORE_SLOTS = ['mount', 'shield', 'power', 'scoop', 'pressure']; // (career.js OUTFIT's ship-wide slots: power is the capacitor, pressure the pressure hull)

/** A module's class for the place's tastes: laser, beam, kinetic, mining, ecm (advanced kit) or util; or null for what isn't for sale. */
export function classOf(module) {
  if (!module) return null;
  const id = typeof module === 'string' ? module : module.id || '';
  if (!id || id === 'none') return null;
  const kind = (module.kind || id.split(':')[0]);
  if (WEAPON_KINDS[kind]) return WEAPON_KINDS[kind];
  if (typeof module === 'object' && CORE_SLOTS.includes(module.slot)) return 'core'; // (the ship-wide choices: mounts, shield, capacitor, scoop, hull)
  return id === 'ecm' || id === 'cells' ? 'ecm' : 'util';
}
const isWeapon = (c) => WEAPONS.includes(c) || c === 'mining';

// [economy, the classes it cares about, the change, what the menu calls them]
const ECON = [
  ['Military', ['laser', 'beam', 'kinetic'], 0.12, 'weapons'], ['Military', ['util'], 0.03, 'utilities'], ['Military', ['ecm'], 0.06, 'advanced utilities'],
  ['High Tech', ['beam'], 0.12, 'beams'], ['High Tech', ['laser', 'kinetic'], 0.03, 'weapons'], ['High Tech', ['ecm'], 0.12, 'advanced utilities'], ['High Tech', ['util'], 0.04, 'utilities'],
  ['Industrial', ['kinetic'], 0.12, 'kinetic weapons'], ['Industrial', ['mining'], 0.04, 'mining lasers'], ['Industrial', ['util'], 0.03, 'utilities'],
  ['Extraction', ['mining'], 0.14, 'mining lasers'], ['Extraction', ['kinetic'], 0.04, 'kinetic weapons'],
  ['Refinery', ['mining'], 0.12, 'mining lasers'],
  ['Terraforming', ['mining'], 0.05, 'mining lasers'], ['Terraforming', ['util'], 0.02, 'utilities'],
  ['Colony', ['kinetic'], 0.03, 'kinetic weapons'],
  ['Agriculture', ['laser', 'beam', 'kinetic'], -0.08, 'weapons'],
  ['Tourism', ['laser', 'beam', 'kinetic'], -0.09, 'weapons'], ['Tourism', ['util', 'ecm'], -0.02, 'utilities'],
  ['Service', ['laser', 'beam', 'kinetic'], -0.06, 'weapons'],
  ['Military', ['core'], 0.08, 'ship systems'], ['High Tech', ['core'], 0.06, 'ship systems'], ['Industrial', ['core'], 0.05, 'ship systems'],
  ['Tourism', ['core'], -0.03, 'ship systems'], ['Agriculture', ['core'], -0.02, 'ship systems'],
];
// the controlling faction's state: [weapons, everything else]
export const STATE_EFFECTS = { War: [0.08, 0], Lockdown: [0.03, 0], 'Civil Unrest': [0.03, -0.02], 'Civil War': [0.07, -0.03], Incursion: [0.04, 0], Counterstrike: [0.05, 0], Outbreak: [-0.01, -0.03], Blight: [-0.02, -0.02], Drought: [-0.02, -0.02], 'Natural Disaster': [-0.02, -0.03], 'Infrastructure Failure': [-0.01, -0.03], 'Terrorist Attack': [0.02, -0.01], Boom: [0.03, 0.03], Expansion: [0.02, 0.02], Investment: [0.02, 0.02], Bust: [-0.04, -0.04], Famine: [-0.02, -0.02], Retreat: [-0.02, -0.02] };
const LAWLESS = (s) => /Criminal$/.test(s) || s === 'Unpoliced';
const KIND_DELTA = { outpost: -0.06, base: -0.03, orbital: 0, spire: 0.01 };
const KIND_WHY = { outpost: 'Outposts pay less', base: 'A settlement pays a little less' };

const whyEcon = (eco, d, what) => `${eco} economy pays ${d > 0 ? 'more' : 'less'} for ${what}`;

/**
 * The place a sale happens, from what the game knows of it. profile: the system's profile (atlas.js systemProfile: economy,
 * security, minor[0].state), portId: the port's id (what stockAt and the market are seeded from), stn: the station or settlement
 * record if there's one (outpost, type), stock: the outfitter's stock (loadout.js stockAt).
 */
export function resalePlace({ profile = null, portId = null, stn = null, stock = null } = {}) {
  const id = portId ? String(portId) : '';
  const kind = /^spire:/.test(id) ? 'spire' : /^base/.test(id) || (stn && stn.kind === 'base') ? 'base' : stn && stn.outpost ? 'outpost' : 'orbital';
  const lead = profile && Array.isArray(profile.minor) ? profile.minor.find((m) => m.controlling) || profile.minor[0] : null;
  return { id, economies: economiesOf(profile), security: profile ? profile.security : null, state: lead ? lead.state : null, kind, type: stn && stn.type ? stn.type : null, stock };
}

/** Whether a stock (loadout.js stockAt: { kinds, maxSize }) has a module itself; every station has the whole utility kit. */
function stocks(place, module, cls) {
  if (!isWeapon(cls)) return true;
  const st = place.stock;
  if (!st || !st.kinds) return false;
  const kind = module.kind || String(module.id || module).split(':')[0], size = module.size || String(module.id || module).split(':')[1];
  return st.kinds.has(kind) && (kind === 'mining' || SIZES.indexOf(size) <= SIZES.indexOf(st.maxSize));
}

/**
 * The reasons a place pays what it does for a module: { rate (0..1, a whole percent), factors: [{ key, delta, why }] } or
 * { rate: 0, factors: [] } for what's standard issue. module: a weapon item, a utility option, a stored item or an id.
 * place: resalePlace's, or none: the base.
 */
export function resaleOf(module, place = null) {
  const cls = classOf(module);
  const base = typeof module === 'object' && module && module.resale != null ? module.resale : RESALE_BASE;
  if (!cls || cls === 'laser' && /^pulse/.test(module.id || module) || !base || (typeof module === 'object' && module.price === 0)) return { rate: 0, factors: [] };
  const factors = [];
  if (place) {
    const as = cls === 'ecm' ? ['ecm', 'util'] : [cls];
    // the economies: the best that pays, else the worst that doesn't (the market's way: any economy of the system counts)
    const rows = ECON.filter(([eco, cs]) => (place.economies || []).includes(eco) && cs.some((c) => as.includes(c)));
    const up = rows.filter((r) => r[2] > 0).sort((a, b) => b[2] - a[2])[0], down = rows.filter((r) => r[2] < 0).sort((a, b) => a[2] - b[2])[0], e = up || down;
    if (e) factors.push({ key: `economy:${e[0]}`, delta: e[2], why: whyEcon(e[0], e[2], e[3]) });
    const kd = KIND_DELTA[place.kind] || 0, st = place.type && STATION_TYPES[place.type], rd = st ? (st.reach - 2.4) * 0.012 : 0, sd = Math.round((kd + rd) * 1000) / 1000;
    if (sd) factors.push({ key: 'station', delta: sd, why: kd && Math.abs(kd) >= Math.abs(rd) ? KIND_WHY[place.kind] || 'A big station pays more' : sd > 0 ? 'A big station pays more' : 'A small station pays less' });
    const S = STATE_EFFECTS[place.state];
    if (S) { const d = isWeapon(cls) ? S[0] : S[1]; if (d) factors.push({ key: `state:${place.state}`, delta: d, why: place.state === 'War' ? 'War raises weapon prices' : `${place.state} ${d > 0 ? 'lifts' : 'lowers'} prices` }); }
    if (isWeapon(cls) && place.security) { const d = LAWLESS(place.security) ? 0.04 : place.security === 'High' ? -0.02 : 0; if (d) factors.push({ key: 'security', delta: d, why: d > 0 ? 'Lawless space pays more for weapons' : 'A well policed system pays less for weapons' }); }
    if (stocks(place, module, cls)) factors.push({ key: 'stock', delta: 0.03, why: 'The outfitter stocks it itself' });
    if (place.id) factors.push({ key: 'variation', delta: Math.round((hash(strHash(`${place.id}:resale`), 1, 53) - 0.5) * 60) / 1000, why: 'This station\'s own ways' });
  }
  const sum = factors.reduce((a, f) => a + f.delta, 0);
  const rate = Math.round(Math.max(RESALE_MIN, Math.min(RESALE_MAX, base + sum)) * 100) / 100;
  return { rate, factors };
}
/** A fraction of a module's price: what it fetches in a place (0 for standard issue). */
export const resaleRate = (module, place = null) => resaleOf(module, place).rate;
/** What a module (a weapon item or a utility option, with its price) fetches in a place, in credits: exactly what selling it pays. */
export const resaleValue = (item, place = null) => (item ? Math.round(item.price * resaleRate(item, place)) : 0);
/** The percentage for the menu: 62 for 0.62. */
export const resalePercent = (item, place = null) => Math.round(resaleRate(item, place) * 100);

/**
 * The line that says why a place pays what it does, for a folder's or STORAGE's header: the factor that moves the modules in
 * question the most (the sum of its changes, ignoring the station's small variation), "Military economy pays more for weapons",
 * or '' when nothing does.
 */
export function resaleNote(modules, place = null) {
  const by = new Map();
  if (!modules.length) return '';
  for (const m of modules) for (const f of resaleOf(m, place).factors) {
    if (f.key === 'variation' || f.key === 'stock') continue;
    const e = by.get(f.key) || { f, sum: 0 };
    e.sum += f.delta; by.set(f.key, e);
  }
  let best = null;
  for (const e of by.values()) if (Math.abs(e.sum) / modules.length >= 0.02 && (!best || Math.abs(e.sum) > Math.abs(best.sum))) best = e;
  return best ? best.f.why : '';
}
