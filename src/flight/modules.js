// What a stored module is worth and what can be done with it: the utilities' own buying, fitting, taking off and selling
// (a utility swapped out goes into storage, as a weapon does, loadout.js), selling out of storage, and sending for modules
// stored at another station (a fee and a wait, as a ship's transfer is, shiptypes.js). The storage itself is storage.js.
// Rules: buying a module costs its price; fitting one from storage is free; swapping or taking off stores the old one, no
// sale; selling is its own act, from the slot or from storage, at the usual rate (at the rate the place pays (resale.js).
// Pure: no DOM.
import { OUTFIT } from './career.js';
import { weaponItem, tradeIn } from './loadout.js';
import { stow, findStored, takeStored, heldAt, heldAway, portKey } from './storage.js';
import { resaleValue, resalePercent } from './resale.js';

const cr = (n) => `${Math.round(n).toLocaleString('en-US')} cr`;
/** The utility kit on offer (the same on every mount), without the empty option. */
export const UTILITY_KIT = OUTFIT.util1.filter((o) => o.id !== 'none');
export const utilityItem = (id) => UTILITY_KIT.find((o) => o.id === id) || null;

/** A stored module as the menu reads it: { item (the record), weapon (weapon item | null), util (kit option | null), name, price, back (what selling it fetches at the place), pct } or null if it's neither. */
export function describe(item, place = null) {
  const weapon = weaponItem(item.id), util = weapon ? null : utilityItem(item.id);
  if (weapon) return { item, weapon, util: null, name: weapon.name, price: weapon.price, back: tradeIn(weapon, place), pct: resalePercent(weapon, place) };
  if (util) return { item, weapon: null, util, name: util.name, price: util.price, back: resaleValue(util, place), pct: resalePercent(util, place) };
  return null;
}

// ───────── the utility mounts ─────────
const mountOf = (profile, slot) => (profile.outfit || {})[slot];
const hasKit = (v) => v && v !== 'none';
/** Buy a utility for a mount (`util1`..): its price; the one that was there goes into storage at `at`. */
export function buyUtility(profile, slot, id, at = null) {
  const opt = utilityItem(id);
  if (!/^util\d+$/.test(slot) || !opt) return 'Not on offer';
  const o = profile.outfit || (profile.outfit = {}), cur = o[slot];
  if (cur === id) return 'Already fitted';
  if (profile.credits < opt.price) return 'Not enough credits';
  profile.credits -= opt.price;
  const old = hasKit(cur) ? utilityItem(cur) : null;
  if (old) stow(profile, old.id, at || profile.lastAt || null);
  o[slot] = id;
  return `Fitted: ${opt.name}, ${cr(opt.price)}${old ? `. The ${old.name.toLowerCase()} is in storage here` : ''}`;
}
/** Fit a utility from storage here (free); the one that was on the mount goes into storage in its place. */
export function fitStoredUtility(profile, slot, uid, at = null) {
  const m = findStored(profile, uid), opt = m && utilityItem(m.id);
  if (!/^util\d+$/.test(slot)) return 'No such mount';
  if (!m || !opt) return 'Not in storage';
  if (!heldAt(profile, at).includes(m)) return 'Not stored here';
  const o = profile.outfit || (profile.outfit = {}), old = hasKit(o[slot]) ? utilityItem(o[slot]) : null;
  takeStored(profile, uid);
  if (old) stow(profile, old.id, at || profile.lastAt || null);
  o[slot] = opt.id;
  return `Fitted: ${opt.name}, from storage${old ? `. The ${old.name.toLowerCase()} is in storage here` : ''}`;
}
/** Take a utility off its mount into storage here, no sale. */
export function unfitUtility(profile, slot, at = null) {
  const o = profile.outfit || (profile.outfit = {}), cur = hasKit(o[slot]) ? utilityItem(o[slot]) : null;
  if (!cur) return 'Nothing fitted there';
  stow(profile, cur.id, at || profile.lastAt || null);
  o[slot] = 'none';
  return `Stored: ${cur.name}, here`;
}
/** Sell the utility on a mount, at the rate this place pays (resale.js). */
export function sellUtility(profile, slot, place = null) {
  const o = profile.outfit || (profile.outfit = {}), cur = hasKit(o[slot]) ? utilityItem(o[slot]) : null;
  if (!cur) return 'Nothing fitted there';
  const back = resaleValue(cur, place);
  profile.credits += back; o[slot] = 'none';
  return `Sold: ${cur.name}, ${cr(back)} back`;
}

// ───────── what's in storage ─────────
/** Sell a module out of storage here, at the rate this place pays (resale.js). */
export function sellStored(profile, uid, at = null, place = null) {
  const m = findStored(profile, uid), d = m && describe(m, place);
  if (!m || !d) return 'Not in storage';
  if (!heldAt(profile, at).includes(m)) return 'Not stored here';
  takeStored(profile, uid);
  profile.credits += d.back;
  return `Sold: ${d.name}, from storage${d.back ? `, ${cr(d.back)}` : ''}`;
}
/** What it costs to bring a stored module from `ly` light years away: much less than a ship's. */
export const moduleFee = (item, ly) => { const d = describe(item); return Math.round(60 + ly * (3 + (d ? d.price : 0) / 6000)); };
/** Send for a module stored at another port, to `at` (a port: { system, port, name }): paid now, there in `secs` (the ship transfer's time, shiptypes.js transferTime), at `now` + that. Returns a message. */
export function transferModule(profile, uid, at, ly, now, secs) {
  const m = findStored(profile, uid), d = m && describe(m);
  if (!m || !d) return 'Not in storage';
  if (m.at.arrives) return 'It is on its way already';
  if (portKey(m.at) === portKey(at)) return 'It is stored here already';
  const fee = moduleFee(m, ly);
  if (profile.credits < fee) return `Not enough credits: bringing it here costs ${fee.toLocaleString('en-US')} cr`;
  profile.credits -= fee;
  m.at = { system: at.system, port: at.port, name: at.name || String(at.port), arrives: now + secs };
  return `Transfer booked: the ${d.name.toLowerCase()} is here in ${Math.ceil(secs / 60)} min, for ${fee.toLocaleString('en-US')} cr`;
}
export { heldAway };
