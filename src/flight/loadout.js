// The ship's guns, hardpoint by hardpoint. Each hardpoint (a ship type's own, shiptypes.js; the survey ship's from its
// 3D layout, hardpoints.js) has a size, small, medium, large or huge, and holds a weapon of its own: a ship can mix
// pulse lasers, a beam, a multi-cannon and a mining laser across its hardpoints. A weapon fits a hardpoint its own size
// or larger (a medium weapon on a medium or a large one, never a small one), and its numbers grow with its size. How it's
// mounted (fixed, gimballed, turreted) is still the ship's, as outfitting has always had it (weapons.js MOUNTS).
// Kept in the record as outfit.hp ({ hardpoint id: 'kind:size' }) and, for a kinetic weapon's rounds left,
// outfit.mags ({ hardpoint id: rounds }, none kept: a full magazine). A record from before, with one outfit.laser for the
// whole ship (and outfit.mining), is made over on first use: that laser on every hardpoint it had guns on, at the
// hardpoint's own size, and the mining laser where it was (ensureLoadout). Nothing that migration (or a swap, or taking a
// weapon off) displaces is lost: it goes into storage at the station (storage.js), still the player's. Pure: no DOM.
import { WEAPONS } from './weapons.js';
import { hardpoints } from './hardpoints.js';
import { clearAssign, moveAssign, hasLegacy, adoptLegacy, clearLegacy } from './firegroups.js';
import { stow, findStored, takeStored, heldAt } from './storage.js';
import { resaleValue } from './resale.js';

export const SIZES = ['small', 'medium', 'large', 'huge'];
/** What a size does: w (its damage and draw on the capacitor, against a small one's), price, rounds carried, and the power it draws, each against a small one's. */
export const SIZE = {
  small: { w: 1, price: 1, ammo: 1, power: 0.64 },
  medium: { w: 2, price: 2.5, ammo: 1.5, power: 1 },
  large: { w: 4, price: 6, ammo: 2.2, power: 2.2 },
  huge: { w: 8, price: 14, ammo: 3.2, power: 4 },
};
export const sizeRank = (s) => SIZES.indexOf(s);
/** Whether a weapon of a size fits a hardpoint of another: its own size or larger. */
export const sizeFits = (slotSize, weaponSize) => sizeRank(weaponSize) >= 0 && sizeRank(weaponSize) <= sizeRank(slotSize);
/** Whether a weapon fits a hardpoint (a slot): by size, and a mining-only one (a design's choice, none yet) takes a mining laser only. */
export const slotTakes = (slot, it) => !!it && sizeFits(slot.size, it.size) && (!slot.miningOnly || it.cls === 'mining');

/**
 * The kinds of weapon. cls: 'laser' (a beam at once), 'kinetic' (rounds in flight, weapons.js), 'mining' (rock, not ships).
 * dmg, drain: against a pulse laser's, for a weapon of any size (the size scales both). draw: its power, MW, in a medium
 * size. base: the price of the small one (pulse: its own, by size; the small pulse is what a ship comes with).
 * resale: how much of the price comes back when it's traded in (the pulse laser, standard issue, nothing).
 */
export const KINDS = {
  pulse: { cls: 'laser', name: 'pulse laser', dmg: 1, drain: 1, draw: 0.78, rating: 'F', prices: { small: 0, medium: 2400, large: 7500, huge: 21000 }, resale: 0, text: 'The laser a ship comes with: steady, cheap on the capacitor.' },
  burst: { cls: 'laser', name: 'burst laser', dmg: 1.35, drain: 1.2, draw: 1.02, rating: 'E', base: 2400, resale: 0.5, text: 'Harder hits for a little more draw on the capacitor.' },
  beam: { cls: 'laser', name: 'beam laser', dmg: 1.8, drain: 1.75, draw: 1.46, rating: 'C', base: 5200, resale: 0.5, text: 'A steady beam that cuts through shields, and through your capacitor.' },
  multicannon: { cls: 'kinetic', name: 'multi-cannon', dmg: 1.15, drain: 0.3, draw: 0.6, rating: 'E', base: 3600, resale: 0.5, text: 'Kinetic: a fast stream of rounds you can watch fly, out to 4 km. Lead the target. Hard on a hull, soft on a shield.' },
  cannon: { cls: 'kinetic', name: 'cannon', dmg: 1.4, drain: 0.4, draw: 0.8, rating: 'D', base: 6400, resale: 0.5, text: 'Kinetic: slow heavy shells, one every two seconds, out to 3 km. Lead the target well. Very hard on a hull.' },
  mining: { cls: 'mining', name: 'mining laser', dmg: 0, drain: 0, draw: 0.5, rating: 'D', base: 6800, resale: 0.5, sizes: ['small'], text: 'Breaks ore off the rocks in a ring (the mining fire group). Scoop the fragments and sell them at a port. Fits any hardpoint.' },
};
export const KIND_IDS = Object.keys(KINDS);
const round50 = (n) => Math.round(n / 50) * 50;

const ITEMS = new Map();
/** A weapon by its id ('pulse:medium'), or null: { id, kind, size, name, short, cls, price, resale, dmg, drain, w, ammo, draw, cls letter, text }. */
export function weaponItem(id) {
  if (ITEMS.has(id)) return ITEMS.get(id);
  const [kind, size] = String(id).split(':'), K = KINDS[kind];
  let it = null;
  if (K && SIZE[size] && (K.sizes || SIZES).includes(size)) {
    const S = SIZE[size], kin = K.cls === 'kinetic' ? WEAPONS[kind] : null;
    const name = K.cls === 'mining' ? 'Mining laser' : `${size[0].toUpperCase()}${size.slice(1)} ${K.name}`;
    it = {
      id, kind, size, name, short: kin ? kin.short : K.cls === 'mining' ? 'MN' : kind === 'pulse' ? 'PL' : kind === 'burst' ? 'BL' : 'BM',
      cls: K.cls, price: K.prices ? K.prices[size] : round50(K.base * S.price), resale: K.resale, dmg: K.dmg, drain: K.drain, w: S.w,
      rounds: kin ? Math.round(kin.ammo * S.ammo) : null, rearm: kin ? kin.rearm : 0,
      draw: K.draw * S.power, rating: `${sizeRank(size) + 1}${K.rating}`, text: K.text,
    };
  }
  ITEMS.set(id, it);
  return it;
}
/** The id of a weapon kind at a size. */
export const itemId = (kind, size) => `${kind}:${size}`;
/** What it fetches on trade-in at a place (resale.js: the base half, moved by the economy, the station and so on; none given: the base). */
export const tradeIn = (it, place = null) => resaleValue(it, place);
/** A weapon's numbers, as the outfitter reads them: its damage and draw against a small pulse laser's, and its rounds. */
export function statLine(it) {
  if (!it) return '';
  if (it.cls === 'mining') return `BREAKS ORE · ${it.draw.toFixed(1)} MW`;
  const parts = [`DMG ${(it.w * it.dmg).toFixed(1)}`, `DRAW ${(it.w * it.drain).toFixed(1)}`];
  if (it.rounds) parts.push(`${it.rounds.toLocaleString('en-US')} RNDS`);
  parts.push(`${it.draw.toFixed(1)} MW`);
  return parts.join(' · ');
}

// ───────── what a station sells ─────────
/** Everything, for somewhere with no stock to speak of (the tests', a dev page's). */
export const FULL_STOCK = { kinds: new Set(KIND_IDS), maxSize: 'huge' };
/**
 * What a port's outfitter has on the shelf: the pulse, burst and mining lasers everywhere; the beam, multi-cannon and
 * cannon at some; as large as it goes (medium to huge). From the port's id, so it's the same each visit.
 */
export function stockAt(key) {
  if (!key) return FULL_STOCK;
  let h = 2166136261;
  for (const ch of String(key)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  h >>>= 0;
  const kinds = new Set(['pulse', 'burst', 'mining']);
  if ((h >>> 4) % 3 !== 0) kinds.add('beam');
  if ((h >>> 7) % 2 === 0) kinds.add('multicannon');
  if ((h >>> 9) % 5 < 2) kinds.add('cannon');
  return { kinds, maxSize: ['medium', 'large', 'large', 'huge'][(h >>> 12) % 4] };
}
/** Whether the stock has this weapon. */
export const inStock = (stock, it) => !!it && (!stock || (stock.kinds.has(it.kind) && (it.cls === 'mining' || sizeRank(it.size) <= sizeRank(stock.maxSize))));
/** The weapons a stock has that fit a hardpoint of a size: the biggest kinds first, each from its largest size down. */
export function available(stock, slotSize, miningOnly = false) {
  const out = [];
  for (const kind of KIND_IDS) for (const size of [...SIZES].reverse()) { const it = weaponItem(itemId(kind, size)); if (it && sizeFits(slotSize, size) && inStock(stock, it) && (!miningOnly || it.cls === 'mining')) out.push(it); }
  return out;
}

// ───────── a ship's hardpoints ─────────
/**
 * The hardpoints of a ship type, in the order they're listed: [{ id, n (its number, 1 up), size, where, muzzle (m, the
 * ship's frame), mount ('top', 'belly' or null), stock (one of the guns it was built with), miningOnly (takes a mining laser
 * and nothing else: a design may ask for it, no ship does) }]. The survey ship's come from its 3D layout (hp:
 * hardpoints(ship3d)); a shipyard ship's are its own. A mining laser is a weapon like the rest, on any of them.
 */
export function slotsOf(type, hp = hardpoints(null)) {
  let list;
  if (type && type.hardpoints) {
    list = type.hardpoints.map((h) => ({ id: h.id, size: h.size, where: h.where || '', muzzle: h.muzzle, mount: h.mount || null, stock: h.stock !== false, miningOnly: !!h.miningOnly }));
  } else list = hp.map((h) => ({ id: h.id, size: h.size, where: h.where || '', muzzle: h.muzzle, mount: h.mount || null, stock: !!h.stock, miningOnly: !!h.miningOnly }));
  return list.map((s, i) => ({ ...s, n: i + 1 }));
}
/** A hardpoint as the menu names it: "2 MEDIUM, port wing". */
export const slotName = (s) => `${s.n} ${s.size.toUpperCase()}${s.where ? `, ${s.where}` : ''}`;

/** Where an older record's mining laser goes: a free hardpoint (a mining-only one first), or else the last one. Returns the slot, or null. */
function miningHome(fit, slots) {
  return slots.find((s) => s.miningOnly && !fit[s.id]) || slots.find((s) => !fit[s.id]) || slots[slots.length - 1] || null;
}
/**
 * What an older record fitted: its one laser on every hardpoint that had a gun, and the mining laser on a free hardpoint (the
 * survey ship's ventral port one; a shipyard ship has none free, so the last one takes it).
 */
export function legacyFit(outfit = {}, slots, lost = null) {
  const kind = outfit.laser && KINDS[outfit.laser] && KINDS[outfit.laser].cls !== 'mining' ? outfit.laser : 'pulse';
  const out = {};
  for (const s of slots) out[s.id] = s.stock && !s.miningOnly ? itemId(kind, s.size) : null;
  if (outfit.mining === 'mining') {
    const home = miningHome(out, slots);
    if (home) { if (out[home.id] && lost) lost.push(out[home.id]); out[home.id] = 'mining:small'; } // (the gun it displaces: `lost`, for storage)
    else if (lost) lost.push('mining:small'); // (a ship with no hardpoints: the mining laser itself goes to storage)
  }
  return out;
}
/** The small ventral hardpoint a shipyard ship's mining laser sat on in the version before this one (no longer one of its hardpoints). */
const RETIRED_MINE = 'hp_belly';
/** A record fitted when that hardpoint existed: its mining laser moved onto a real one the same way (the weapon it replaces, if none's free, goes into storage). Returns whether it changed. */
function rehomeMining(profile, o, slots, where) {
  if (!o.hp || !(RETIRED_MINE in o.hp) || slots.some((s) => s.id === RETIRED_MINE)) return false;
  const it = weaponItem(o.hp[RETIRED_MINE]);
  delete o.hp[RETIRED_MINE]; if (o.mags) delete o.mags[RETIRED_MINE];
  if (it && it.cls === 'mining') {
    const home = miningHome(fitOf(o, slots), slots);
    if (home) { const cur = weaponItem(o.hp[home.id]); if (cur) putAway(profile, o, home.id, cur, where); o.hp[home.id] = it.id; clearMag(o, home.id); } else stow(profile, it.id, where);
  } else if (it) stow(profile, it.id, where);
  return true;
}
/**
 * A save the version before storage made over put a mining laser on a shipyard ship's last hardpoint and discarded the gun that
 * was there. Where that shows (every hardpoint one it was built with, and the last holding a mining laser: nothing was free), that
 * gun, a pulse laser at the hardpoint's size (what its record said it was is gone), goes into storage. Returns whether it did.
 */
function restoreDisplaced(profile, o, slots, where) {
  const last = slots[slots.length - 1];
  if (!last || !slots.every((s) => s.stock && !s.miningOnly) || o.hp[last.id] !== 'mining:small') return false;
  stow(profile, itemId('pulse', last.size), where);
  return true;
}
/** Weapons the record has on a hardpoint the ship hasn't, or one they don't fit (the ship's layout changed): into storage, not forgotten. */
function sweepOrphans(profile, o, slots, where) {
  for (const [id, wid] of Object.entries(o.hp)) {
    const it = weaponItem(wid), s = slots.find((q) => q.id === id);
    if (!wid || (s && it && slotTakes(s, it))) continue;
    if (it) putAway(profile, o, id, it, where);
    if (s) o.hp[id] = null; else { delete o.hp[id]; clearMag(o, id); }
  }
}
/** What's on each hardpoint (id: weapon id or null): the record's, or what an older record's laser comes to. Doesn't change the record. */
export function fitOf(outfit, slots) {
  const o = outfit || {};
  if (!o.hp) return legacyFit(o, slots);
  const out = {};
  for (const s of slots) { const it = weaponItem(o.hp[s.id]); out[s.id] = it && slotTakes(s, it) ? it.id : null; }
  return out;
}
/** Where a module taken off goes if no port's given: the career's last port, else nowhere (it turns up at the first port visited). */
const whereOf = (profile, at) => at || profile.lastAt || null;
/** A fitted weapon taken off a hardpoint into storage at a port (with its rounds, if a kinetic one's magazine was part empty). */
function putAway(profile, o, slotId, it, at) {
  const left = (o.mags || {})[slotId];
  return stow(profile, it.id, whereOf(profile, at), it.rounds && left != null && left < it.rounds ? left : null);
}
/** One ship's outfit made over (see ensureLoadout); `host` holds the older magazine total (profile.mag), if there is one. */
function makeOver(profile, o, slots, where, host) {
  if (!o.hp) {
    const lost = [];
    o.hp = legacyFit(o, slots, lost);
    const kin = slots.filter((s) => { const it = weaponItem(o.hp[s.id]); return it && it.cls === 'kinetic'; });
    if (typeof host.mag === 'number' && kin.length) {
      const total = kin.reduce((a, s) => a + weaponItem(o.hp[s.id]).rounds, 0);
      o.mags = Object.fromEntries(kin.map((s) => [s.id, Math.round((host.mag * weaponItem(o.hp[s.id]).rounds) / total)]));
    }
    for (const id of lost) stow(profile, id, where); // (the gun the mining laser took the hardpoint of: still the player's)
    delete o.laser; delete o.mining; delete host.mag;
  } else {
    const rehomed = rehomeMining(profile, o, slots, where);
    if (!rehomed && !o.sv) restoreDisplaced(profile, o, slots, where);
    if (slots.length) sweepOrphans(profile, o, slots, where);
  }
  o.sv = 1; // (storage's kept: nothing here is dropped any more)
}
/** A stored ship's outfit made over, as it'd be when flown (what that displaces goes into storage at `at`). */
export const overhaulOutfit = (profile, o, slots, at = null) => makeOver(profile, o, slots, whereOf(profile, at), {});
/**
 * The record made over for this ship's hardpoints, once: an older record's laser (and mining laser) become
 * outfit.hp, the rounds left in a kinetic weapon's magazines spread over the guns (profile.mag, a total). A gun the mining
 * laser displaces (or a weapon on a hardpoint the ship hasn't) goes into storage at `at` (a port: { system, port, name }; none:
 * the career's last port, else wherever the pilot next opens the outfitter). Returns the fitted weapons ({ id: weapon id | null }).
 * A record already made over is left as it is.
 */
export function ensureLoadout(profile, slots, at = null) {
  const o = profile.outfit || (profile.outfit = {});
  if (!o.hp || !o.sv) makeOver(profile, o, slots, whereOf(profile, at), profile);
  else if (RETIRED_MINE in o.hp) rehomeMining(profile, o, slots, whereOf(profile, at));
  return fitOf(o, slots);
}
/** Every ship of a record made over: the one flown (stored at `at`, else the last port), and each stored one (their outfit, by their type's hardpoints, their own port). */
export function migrateFleet(profile, typeOf, hp = hardpoints(null), at = null) {
  const was = profile.outfit && profile.outfit.hp && profile.outfit.sv, snap = () => JSON.stringify([profile.outfit, (profile.fleet || []).map((s) => s.outfit), profile.storage]);
  const before = snap();
  const flown = (profile.fleet || []).find((s) => s.id === profile.shipId);
  ensureLoadout(profile, slotsOf(typeOf(flown ? flown.type : 'survey'), hp), at);
  for (const s of profile.fleet || []) {
    if (s.id === profile.shipId || !s.outfit) continue;
    makeOver(profile, s.outfit, slotsOf(typeOf(s.type), hp), whereOf(profile, s.at && s.at.port != null ? s.at : at), {}); // (a stored ship's: made over, its mining laser moved off the retired slot; what that displaces is stored where the ship is)
  }
  return !was || before !== snap();
}

/** The weapons on the hardpoints that fire at ships: [{ slot, item }], in the hardpoints' order. */
export function gunsOf(outfit, slots) {
  const f = fitOf(outfit, slots), out = [];
  for (const s of slots) { const it = weaponItem(f[s.id]); if (it && it.cls !== 'mining') out.push({ slot: s, item: it }); }
  return out;
}
/** The mining lasers: [{ slot, item }]. */
export function minersOf(outfit, slots) {
  const f = fitOf(outfit, slots), out = [];
  for (const s of slots) { const it = weaponItem(f[s.id]); if (it && it.cls === 'mining') out.push({ slot: s, item: it }); }
  return out;
}
/** What a ship's damage and draw are reckoned against: the weight of its stock guns together, and how many. A full set of guns the size of their hardpoints is a whole. */
export function reference(slots) {
  const st = slots.filter((s) => s.stock);
  return { w: Math.max(1, st.reduce((a, s) => a + SIZE[s.size].w, 0)), n: Math.max(1, st.length) };
}
/**
 * Each gun's numbers: its share of the ship's damage (a hit's whole, from every stock gun at its hardpoint's size, is 1),
 * its draw on the capacitor (the same), and the heat it puts out (a stock gun's, 1), for a weapon of its own size and kind.
 */
export function gunNumbers(item, slots) {
  const R = reference(slots);
  return { share: (item.w * item.dmg) / R.w, drain: (item.w * item.drain) / R.w, heat: (item.w * item.drain * R.n) / R.w };
}
/** The power a ship's weapons draw (MW): each fitted one's, by its kind and its size. */
export const weaponPower = (outfit, slots) => [...gunsOf(outfit, slots), ...minersOf(outfit, slots)].reduce((a, g) => a + g.item.draw, 0);

/** Rounds a hardpoint holds full (null: not a kinetic weapon). */
export const fullRounds = (item) => (item && item.rounds ? item.rounds : null);
/** The rounds left in each kinetic weapon's magazine (id: rounds), a full one where none's kept. */
export function magsOf(outfit, slots) {
  const f = fitOf(outfit, slots), kept = (outfit && outfit.mags) || {}, out = {};
  for (const s of slots) { const it = weaponItem(f[s.id]); if (it && it.rounds) out[s.id] = Math.max(0, Math.min(it.rounds, kept[s.id] ?? it.rounds)); }
  return out;
}

// ───────── buying, selling and moving ─────────
const cr = (n) => `${Math.round(n).toLocaleString('en-US')} cr`;
const slotById = (slots, id) => slots.find((s) => s.id === id);
const clearMag = (o, id) => { if (o.mags) delete o.mags[id]; };
/**
 * Buy a weapon and fit it on a hardpoint, paying its price. What was there isn't sold: it goes into storage at `at` (a port), the
 * player's still. stock: what the port has (none: anything). Returns the message ('Fitted: ...' when it's done).
 */
export function buyWeapon(profile, slots, slotId, id, stock = null, at = null) {
  const s = slotById(slots, slotId), it = weaponItem(id);
  if (!s || !it) return 'Not on offer';
  if (!slotTakes(s, it)) return s.miningOnly && it.cls !== 'mining' ? 'That hardpoint takes a mining laser only' : `${it.name} does not fit a ${s.size} hardpoint`;
  if (!inStock(stock, it)) return 'Not in stock here';
  const f = ensureLoadout(profile, slots, at), o = profile.outfit, cur = weaponItem(f[slotId]);
  if (cur && cur.id === it.id) return 'Already fitted';
  if (profile.credits < it.price) return 'Not enough credits';
  profile.credits -= it.price;
  if (cur) putAway(profile, o, slotId, cur, at);
  o.hp[slotId] = it.id; clearMag(o, slotId); clearAssign(profile, slotId); // (a new weapon starts on neither trigger)
  return `Fitted: ${it.name}${it.price ? `, ${cr(it.price)}` : ''}${cur ? `. The ${cur.name.toLowerCase()} is in storage here` : ''}`;
}
/** Fit a weapon from storage here (free). What was on the hardpoint goes into storage in its place. Returns the message. */
export function fitStored(profile, slots, slotId, uid, at = null) {
  const s = slotById(slots, slotId), m = findStored(profile, uid), it = m && weaponItem(m.id);
  if (!s) return 'No such hardpoint';
  if (!m || !it) return 'Not in storage';
  if (!heldAt(profile, at).includes(m)) return 'Not stored here';
  if (!slotTakes(s, it)) return s.miningOnly && it.cls !== 'mining' ? 'That hardpoint takes a mining laser only' : `${it.name} does not fit a ${s.size} hardpoint`;
  const f = ensureLoadout(profile, slots, at), o = profile.outfit, cur = weaponItem(f[slotId]);
  takeStored(profile, uid);
  if (cur) putAway(profile, o, slotId, cur, at);
  o.hp[slotId] = it.id; clearMag(o, slotId); clearAssign(profile, slotId); // (it starts on neither trigger, as a new one does)
  if (m.rounds != null) (o.mags || (o.mags = {}))[slotId] = m.rounds;
  return `Fitted: ${it.name}, from storage${cur ? `. The ${cur.name.toLowerCase()} is in storage here` : ''}`;
}
/** Take a weapon off a hardpoint into storage here, no sale. */
export function unfitWeapon(profile, slots, slotId, at = null) {
  const s = slotById(slots, slotId);
  if (!s) return 'No such hardpoint';
  const f = ensureLoadout(profile, slots, at), cur = weaponItem(f[slotId]);
  if (!cur) return 'Nothing fitted there';
  putAway(profile, profile.outfit, slotId, cur, at);
  profile.outfit.hp[slotId] = null; clearMag(profile.outfit, slotId); clearAssign(profile, slotId);
  return `Stored: ${cur.name}, here`;
}
/** Sell the weapon on a hardpoint, for its trade-in at this place (resale.js resalePlace). */
export function sellWeapon(profile, slots, slotId, place = null) {
  const s = slotById(slots, slotId);
  if (!s) return 'No such hardpoint';
  const f = ensureLoadout(profile, slots), cur = weaponItem(f[slotId]);
  if (!cur) return 'Nothing fitted there';
  const back = tradeIn(cur, place);
  profile.credits += back;
  profile.outfit.hp[slotId] = null; clearMag(profile.outfit, slotId); clearAssign(profile, slotId);
  return `Sold: ${cur.name}${back ? `, ${cr(back)}` : ''}`;
}
/** The free hardpoints a fitted weapon could move to (ones it fits, with nothing on them). */
export function moveTargets(profile, slots, fromId) {
  const f = fitOf(profile.outfit, slots), cur = weaponItem(f[fromId]);
  if (!cur) return [];
  return slots.filter((s) => s.id !== fromId && !f[s.id] && slotTakes(s, cur));
}
/** Move a weapon to another, free hardpoint it fits (no charge). */
export function moveWeapon(profile, slots, fromId, toId) {
  const f = ensureLoadout(profile, slots), cur = weaponItem(f[fromId]), to = slotById(slots, toId);
  if (!cur) return 'Nothing fitted there';
  if (!to || fromId === toId) return 'No such hardpoint';
  if (f[toId]) return 'That hardpoint is taken';
  if (!slotTakes(to, cur)) return to.miningOnly && cur.cls !== 'mining' ? 'That hardpoint takes a mining laser only' : `${cur.name} does not fit a ${to.size} hardpoint`;
  const o = profile.outfit, left = (o.mags || {})[fromId];
  o.hp[toId] = cur.id; o.hp[fromId] = null; clearMag(o, fromId); moveAssign(profile, fromId, toId); // (its trigger goes with it)
  if (left != null) { o.mags = o.mags || {}; o.mags[toId] = left; }
  return `Moved: ${cur.name} to the ${slotName(to).toLowerCase()} hardpoint`;
}

/** The utility mounts' own move: the kit on one to another that's empty (no charge). Returns the message. */
export function moveUtility(profile, from, to, mounts = 4) {
  const o = profile.outfit || (profile.outfit = {}), a = `util${from}`, b = `util${to}`;
  if (from === to || from < 1 || to < 1 || from > mounts || to > mounts) return 'No such mount';
  if (!o[a] || o[a] === 'none') return 'Nothing fitted there';
  if (o[b] && o[b] !== 'none') return 'That mount is taken';
  o[b] = o[a]; o[a] = 'none';
  return `Moved to utility mount ${to}`;
}

/**
 * An older save's fire groups (a trigger for the weapons as a class, one for the mining laser) made over into a setting for each
 * hardpoint of each ship the career has, the flown one and the stored ones, by what each carries. Once: the class settings are
 * cleared. A save with nothing set has nothing to carry over. Returns whether there was something.
 */
export function adoptFireGroups(profile, typeOf, hp = hardpoints(null)) {
  const groups = profile.fireGroups;
  if (!Array.isArray(groups) || !hasLegacy(groups)) return false;
  const fleet = profile.fleet || [], flown = fleet.find((s) => s.id === profile.shipId);
  const ships = [{ id: profile.shipId, outfit: profile.outfit, type: flown ? flown.type : 'survey' }, ...fleet.filter((s) => s.id !== profile.shipId && s.outfit).map((s) => ({ id: s.id, outfit: s.outfit, type: s.type }))];
  for (const sh of ships) {
    const slots = slotsOf(typeOf(sh.type), hp), f = fitOf(sh.outfit, slots);
    adoptLegacy(groups, sh.id, slots.map((slot) => ({ slot, item: weaponItem(f[slot.id]) })));
  }
  clearLegacy(groups);
  return true;
}
