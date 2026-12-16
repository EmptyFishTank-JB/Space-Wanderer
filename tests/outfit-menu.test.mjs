// The outfitting menu as folders: its levels (categories, hardpoints, one hardpoint's weapons, the utility mounts), the
// way through them from the four keys the controller, the keyboard and the mouse all come down to, and what a row does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHIP_TYPES } from '../src/flight/shiptypes.js';
import { newProfile, OUTFIT } from '../src/flight/career.js';
import { slotsOf, fitOf, stockAt, weaponItem, FULL_STOCK } from '../src/flight/loadout.js';
import { newNav, levelOf, outfitNav, outfitDo, afterAct, crumbs, current, firstSel, SLOT_FOLDERS } from '../src/flight/outfitmenu.js';

const ctxFor = (type = null, profile = newProfile(), stock = FULL_STOCK) => ({ profile, slots: slotsOf(type), stock, mounts: type ? type.utility : 4 });
/** Press keys, as the panel does: each key a step; returns the state. */
function press(ctx, keys, state = { nav: newNav(), sel: 0 }) {
  let { nav, sel } = state, last = {};
  for (const k of keys) { last = outfitNav(nav, k, ctx, sel); nav = last.nav; sel = last.sel; }
  return { nav, sel, last };
}
const labels = (ctx, nav) => current(ctx, nav).rows.map((r) => r.label);

test('the top level lists the categories: hardpoints and utilities first, then the rest of the slots', () => {
  const ctx = ctxFor();
  const top = levelOf(ctx).rows;
  assert.deepEqual(top.slice(0, 2).map((r) => r.label), ['HARDPOINTS', 'UTILITIES']);
  for (const s of SLOT_FOLDERS) assert.ok(top.some((r) => r.go === `slot/${s}`), s);
  assert.ok(top.some((r) => r.go === 'personal'));
  assert.ok(top.every((r) => r.kind === 'folder'), 'all folders, no long list of options');
  assert.equal(top.length, 2 + SLOT_FOLDERS.length + 2); // (changed: the STORAGE folder, before PERSONAL)
  assert.match(top[0].right, /^4\/6 FITTED$/, 'what\'s fitted, at a glance');
  assert.match(top[1].right, /^0\/4 FITTED$/);
});

test('opening the hardpoints lists each with its size, where it is and what is on it', () => {
  const ctx = ctxFor();
  const { nav, sel } = press(ctx, ['choose']);
  assert.equal(crumbs(ctx, nav), 'OUTFIT > HARDPOINTS');
  assert.deepEqual(labels(ctx, nav), ['< BACK', '1 LARGE, PORT VENTRAL', '2 LARGE, STARBOARD VENTRAL', '3 MEDIUM, PORT DORSAL', '4 MEDIUM, STARBOARD DORSAL', '5 SMALL, PORT BOW', '6 SMALL, STARBOARD BOW']);
  assert.deepEqual(current(ctx, nav).rows.map((r) => r.right), ['', 'EMPTY', 'EMPTY', 'MEDIUM PULSE LASER', 'MEDIUM PULSE LASER', 'SMALL PULSE LASER', 'SMALL PULSE LASER']);
  assert.equal(sel, 1, 'the first hardpoint is picked, not the way back');
  // a shipyard ship's own
  const c2 = ctxFor(SHIP_TYPES.courser), n2 = press(c2, ['choose']).nav;
  assert.deepEqual(labels(c2, n2).slice(1, 3), ['1 MEDIUM, PORT WING', '2 MEDIUM, STARBOARD WING']);
});

test('picking a hardpoint lists the weapons the station has that fit it, with price and the trade-in of what is there', () => {
  const p = newProfile(); p.credits = 30000;
  const stock = { kinds: new Set(['pulse', 'burst', 'beam', 'mining']), maxSize: 'large' };
  const ctx = ctxFor(null, p, stock);
  // the hardpoint 3: medium
  const { nav } = press(ctx, ['choose', 'down', 'down', 'choose']);
  assert.equal(crumbs(ctx, nav), 'OUTFIT > HARDPOINTS > 3 MEDIUM, PORT DORSAL');
  const rows = current(ctx, nav).rows;
  const buys = rows.filter((r) => r.act && r.act.type === 'buy');
  assert.ok(buys.length > 0);
  for (const r of buys) { const it = weaponItem(r.act.item); assert.ok(['small', 'medium'].includes(it.size), `${it.name} fits a medium hardpoint`); assert.ok(stock.kinds.has(it.kind), 'and the station has it'); }
  assert.ok(!buys.some((r) => /CANNON|MULTI/.test(r.label)), 'not what it does not stock');
  assert.ok(!buys.some((r) => /LARGE|HUGE/.test(r.label)), 'not what is too big');
  const burst = buys.find((r) => r.act.item === 'burst:medium');
  assert.equal(burst.right, '6,000 CR', 'the price less nothing: the pulse laser fetches nothing');
  assert.match(burst.text, /DMG 2\.7/); assert.match(burst.text, /PRICE 6,000 CR/);
  assert.equal(rows.find((r) => r.act && r.act.item === 'pulse:medium').right, 'FITTED');
  assert.ok(rows.some((r) => r.act && r.act.type === 'sell'), 'sell what is there');
  // the trade-in shows once something with a price is on it
  const done = outfitDo({ type: 'buy', slot: 'hp_med_p', item: 'burst:medium' }, ctx);
  assert.match(done, /^Fitted/);
  const after = levelOf(ctx, 'hp/hp_med_p').rows;
  const beam = after.find((r) => r.act && r.act.item === 'beam:medium');
  assert.equal(beam.right, '13,000 CR', 'the beam laser, full price'); // (changed: a swap stores the old weapon, no trade-in comes off)
  assert.match(beam.text, /GOES INTO STORAGE HERE/); // (changed: was the trade-in)
  assert.equal(after.find((r) => r.act && r.act.item === 'burst:medium').right, 'FITTED');
  // (changed: SELL rows now show the rate the place pays: no place is the base 50%)
  assert.equal(after.find((r) => r.act && r.act.type === 'sell').right, '+3,000 CR (50%)');
  assert.deepEqual(fitOf(p.outfit, ctx.slots).hp_med_p, 'burst:medium');
});

test('moving a weapon: the free hardpoints it fits are offered, and the move leaves the level it came from', () => {
  const p = newProfile();
  const ctx = ctxFor(null, p);
  const lv = levelOf(ctx, 'hp/hp_med_p');
  const moves = lv.rows.filter((r) => r.act && r.act.type === 'move');
  assert.deepEqual(moves.map((r) => r.act.to), ['hp_large_p', 'hp_large_s'], 'the two empty large ones, not the small ones (taken, and too small)');
  assert.match(moves[0].label, /^MOVE TO 1 LARGE, PORT VENTRAL$/);
  // go there and do it
  let st = press(ctx, ['choose', 'down', 'down', 'choose']);
  const i = current(ctx, st.nav).rows.findIndex((r) => r.act && r.act.type === 'move');
  st = press(ctx, Array(i - st.sel).fill('down'), st);
  const r = outfitNav(st.nav, 'choose', ctx, st.sel);
  assert.equal(r.act.type, 'move');
  assert.match(outfitDo(r.act, ctx), /^Moved: Medium pulse laser/);
  assert.equal(fitOf(p.outfit, ctx.slots).hp_large_p, 'pulse:medium');
  const up = afterAct(st.nav, r.act, st.sel);
  assert.equal(crumbs(ctx, up.nav), 'OUTFIT > HARDPOINTS', 'back up to the list');
  assert.equal(up.sel, 3, 'with the hardpoint it came from picked');
});

test('opening a hardpoint puts the selection on the weapon fitted there, not on the sale', () => {
  const ctx = ctxFor();
  const st = press(ctx, ['choose', 'down', 'down', 'choose']);
  const rows = current(ctx, st.nav).rows;
  assert.equal(rows[st.sel].right, 'FITTED');
  assert.ok(rows.findIndex((r) => r.act && r.act.type === 'sell') > st.sel, 'the sale and the moves are below the weapons on offer');
  // an empty one starts on its first weapon
  const e = press(ctx, ['choose', 'choose']);
  assert.equal(e.sel, 1);
  assert.equal(current(ctx, e.nav).rows[1].act.type, 'buy');
});

test('a row you cannot afford says so and does nothing', () => {
  const p = newProfile(); p.credits = 100;
  const ctx = ctxFor(null, p);
  const st = press(ctx, ['choose', 'down', 'down', 'choose']);
  const rows = current(ctx, st.nav).rows, j = rows.findIndex((r) => r.act && r.act.item === 'beam:medium');
  assert.equal(rows[j].enabled, false);
  const r = outfitNav(st.nav, 'choose', ctx, j);
  assert.equal(r.act, undefined); assert.equal(r.note, 'Not enough credits');
  const fitted = outfitNav(st.nav, 'choose', ctx, rows.findIndex((x) => x.right === 'FITTED'));
  assert.equal(fitted.note, 'Already fitted');
});

test('utilities work the same: the mounts, then what goes on one', () => {
  const p = newProfile(); p.credits = 20000;
  const ctx = ctxFor(SHIP_TYPES.kestrel, p);
  let st = press(ctx, ['down', 'choose']);
  assert.equal(crumbs(ctx, st.nav), 'OUTFIT > UTILITIES');
  assert.deepEqual(labels(ctx, st.nav), ['< BACK', 'UTILITY MOUNT 1', 'UTILITY MOUNT 2', 'UTILITY MOUNT 3', 'UTILITY MOUNT 4']);
  assert.ok(current(ctx, st.nav).rows.slice(1).every((r) => r.right === 'EMPTY'));
  // a Linnet has the one mount
  assert.equal(labels(ctxFor(SHIP_TYPES.linnet), press(ctxFor(SHIP_TYPES.linnet), ['down', 'choose']).nav).length, 2);
  // mount 2
  st = press(ctx, ['down', 'choose'], st);
  assert.equal(st.sel, 1);
  st = press(ctx, ['down', 'choose'], st);
  assert.equal(crumbs(ctx, st.nav), 'OUTFIT > UTILITIES > UTILITY MOUNT 2');
  const opts = current(ctx, st.nav).rows.filter((r) => r.act && r.act.type === 'ubuy'); // (changed: utilities have their own acts, storing the old kit)
  assert.deepEqual(opts.map((r) => r.act.id), ['heatsink', 'chaff', 'cells', 'ecm'], 'nothing is not listed: it is the empty mount');
  const chaff = opts.find((r) => r.act.id === 'chaff');
  assert.equal(chaff.right, '4,000 CR');
  assert.match(outfitDo(chaff.act, ctx), /^Fitted: Chaff launcher/);
  assert.equal(p.outfit.util2, 'chaff');
  // now it can be sold or moved
  const rows = levelOf(ctx, 'util/2').rows;
  assert.equal(rows.find((r) => r.act && r.act.type === 'usell').right, '+2,000 CR (50%)'); // (changed: sell is its own act; and it shows the rate, 50% with no place)
  assert.deepEqual(rows.filter((r) => r.act && r.act.type === 'moveUtil').map((r) => r.act.to), [1, 3, 4]);
  assert.equal(rows.find((r) => r.act && r.act.id === 'ecm').right, '5,500 CR', 'full price: the old kit goes into storage'); // (changed: no trade-in comes off)
  assert.match(outfitDo({ type: 'moveUtil', from: 2, to: 4, up: true }, ctx), /^Moved to utility mount 4/);
  assert.equal(p.outfit.util4, 'chaff');
  const credits = p.credits;
  assert.match(outfitDo({ type: 'usell', slot: 'util4' }, ctx) /* (changed: sell is its own act) */, /^Sold: Chaff launcher, 2,000 cr back/);
  assert.equal(p.credits, credits + 2000);
});

test('back goes up a level, to where you were; at the top it leaves the menu', () => {
  const ctx = ctxFor();
  let st = press(ctx, ['down', 'down', 'choose']); // down to the mounts folder (third), open it
  assert.equal(crumbs(ctx, st.nav), 'OUTFIT > MOUNTS');
  st = press(ctx, ['back'], st);
  assert.deepEqual([st.nav.path.length, st.sel], [0, 2], 'the top, with the folder you came from picked');
  st = press(ctx, ['choose', 'choose', 'down', 'choose'], { nav: newNav(), sel: 0 });
  assert.equal(st.nav.path.length, 2);
  st = press(ctx, ['back', 'back'], st);
  assert.equal(st.nav.path.length, 0);
  assert.equal(outfitNav(st.nav, 'back', ctx, st.sel).exit, true, 'B at the top: out to the services menu');
  // the < BACK row does the same, for the mouse
  st = press(ctx, ['choose']);
  const r = outfitNav(st.nav, 'choose', ctx, 0);
  assert.equal(r.nav.path.length, 0);
  // up and down stop at the ends
  assert.equal(outfitNav(newNav(), 'up', ctx, 0).sel, 0);
  assert.equal(outfitNav(newNav(), 'down', ctx, 99).sel, levelOf(ctx).rows.length - 1);
});

test('the other slots are folders of their options, and the personal rows are theirs', () => {
  const p = newProfile(); p.credits = 30000;
  const ctx = ctxFor(null, p);
  const sh = levelOf(ctx, 'slot/shield');
  assert.deepEqual(sh.rows.slice(1).map((r) => r.act.id), OUTFIT.shield.map((o) => o.id));
  assert.equal(sh.rows[1].right, 'FITTED');
  assert.match(outfitDo(sh.rows[3].act, ctx), /^Fitted: Prismatic shield/);
  assert.equal(p.outfit.shield, 'prismatic');
  assert.ok(levelOf(ctx, 'slot/mount').rows.some((r) => r.act && r.act.id === 'turret'));
  assert.ok(!SLOT_FOLDERS.includes('laser') && !SLOT_FOLDERS.includes('mining'), 'the weapons are per hardpoint, not a slot');
  const per = levelOf(ctx, 'personal').rows;
  assert.equal(per[1].act.type, 'personal');
  assert.ok(per.length > 2 && per.some((r) => r.act && r.act.type === 'foot'));
  assert.equal(firstSel(per), 1);
});

test('a station\'s stock decides what a hardpoint is offered', () => {
  const a = stockAt('stn:mw1:1.2.3'), b = stockAt('stn:mw1:9.9.9'), p = newProfile();
  const list = (stock) => levelOf({ profile: p, slots: slotsOf(null), stock, mounts: 4 }, 'hp/hp_large_p').rows.filter((r) => r.act && r.act.type === 'buy').map((r) => r.act.item).sort();
  assert.deepEqual(list(a), list(a), 'the same each visit');
  const sets = new Set(Array.from({ length: 30 }, (_, i) => list(stockAt(`stn:mw1:${i}`)).join()));
  assert.ok(sets.size > 2, 'ports differ');
  assert.ok(list(FULL_STOCK).includes('cannon:large') && list(FULL_STOCK).includes('pulse:small'));
  assert.ok(list(b).every((id) => weaponItem(id)));
});
