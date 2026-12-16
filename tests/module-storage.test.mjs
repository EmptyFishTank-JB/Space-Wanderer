// Module storage: a weapon or utility swapped out or taken off goes into storage at the station (it stays owned), fitting
// from storage is free, selling is its own act, storage is per station, the migration restores what it used to drop, and
// the record round-trips.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHIP_TYPES, typeOf, sellShip } from '../src/flight/shiptypes.js';
import { newProfile, saveProfile, loadProfile } from '../src/flight/career.js';
import { slotsOf, fitOf, ensureLoadout, migrateFleet, buyWeapon, fitStored, unfitWeapon, sellWeapon, FULL_STOCK, magsOf } from '../src/flight/loadout.js';
import { heldAt, awayCounts, adoptUnplaced, stow } from '../src/flight/storage.js';
import { buyUtility, fitStoredUtility, unfitUtility, sellStored, transferModule } from '../src/flight/modules.js';
import { newNav, levelOf, outfitNav, outfitDo, current } from '../src/flight/outfitmenu.js';
import { newGroup } from '../src/flight/firegroups.js';

const A = { system: 'sol', port: 'stn-a', name: 'Alpha Station' }, B = { system: 'tau', port: 'stn-b', name: 'Bravo Station' };
const L = slotsOf(SHIP_TYPES.linnet);
const ids = (p, at) => heldAt(p, at).map((m) => m.id);

test('a swap puts the old weapon into storage here, with no sale', () => {
  const p = newProfile(); p.credits = 20000;
  ensureLoadout(p, L, A);
  const msg = buyWeapon(p, L, 'hp_s_p', 'burst:small', null, A);
  assert.match(msg, /^Fitted: Small burst laser/); assert.match(msg, /in storage here/);
  assert.equal(p.credits, 20000 - weaponPrice('burst:small'), 'only the new one is paid for');
  assert.equal(fitOf(p.outfit, L).hp_s_p, 'burst:small');
  assert.deepEqual(ids(p, A), ['pulse:small'], 'the old one is kept, not sold');
  assert.deepEqual(ids(p, B), []);
});
const weaponPrice = (id) => Math.round(2400 * 1); // burst small: base 2400 at size price 1

test('fitting from storage is free, and the displaced weapon is stored in turn', () => {
  const p = newProfile(); p.credits = 20000;
  ensureLoadout(p, L, A);
  buyWeapon(p, L, 'hp_s_p', 'burst:small', null, A);
  const c = p.credits, uid = heldAt(p, A)[0].uid;
  assert.match(fitStored(p, L, 'hp_s_p', uid, A), /^Fitted: Small pulse laser, from storage/);
  assert.equal(p.credits, c, 'free');
  assert.deepEqual(ids(p, A), ['burst:small'], 'the burst laser went back into storage');
  assert.equal(fitStored(p, L, 'hp_s_p', uid, A), 'Not in storage');
  // a weapon too big for the hardpoint stays put
  stow(p, 'beam:large', A);
  assert.match(fitStored(p, L, 'hp_s_p', heldAt(p, A).find((m) => m.id === 'beam:large').uid, A), /does not fit a small/);
  assert.equal(heldAt(p, A).length, 2);
});

test('unfit stores; selling from the slot and from storage use the usual rates', () => {
  const p = newProfile(); p.credits = 0;
  ensureLoadout(p, L, A);
  buyWeapon(p, L, 'hp_s_p', 'burst:small', null, A); // (poor: it fails)
  p.credits = 10000; buyWeapon(p, L, 'hp_s_p', 'burst:small', null, A);
  assert.match(unfitWeapon(p, L, 'hp_s_p', A), /^Stored: Small burst laser/);
  assert.equal(fitOf(p.outfit, L).hp_s_p, null);
  const burst = heldAt(p, A).find((m) => m.id === 'burst:small'), c = p.credits;
  assert.match(sellStored(p, burst.uid, A), /^Sold: Small burst laser, from storage, 1,200 cr/);
  assert.equal(p.credits, c + 1200, 'half its price, as a trade-in always was');
  assert.equal(sellStored(p, burst.uid, A), 'Not in storage');
  // the standard pulse laser fetches nothing; selling from the slot is unchanged
  const pulse = heldAt(p, A).find((m) => m.id === 'pulse:small'), c2 = p.credits;
  sellStored(p, pulse.uid, A); assert.equal(p.credits, c2);
  const c3 = p.credits; buyWeapon(p, L, 'hp_s_p', 'beam:small', null, A);
  const c4 = p.credits; assert.match(sellWeapon(p, L, 'hp_s_p'), /^Sold: Small beam laser/);
  assert.equal(p.credits, c4 + 2600); assert.ok(c4 < c3);
});

test('storage is per station: what is stored at one is not at another, and a summary counts the others', () => {
  const p = newProfile(); p.credits = 50000;
  ensureLoadout(p, L, A);
  buyWeapon(p, L, 'hp_s_p', 'burst:small', null, A); // pulse stored at A
  buyWeapon(p, L, 'hp_s_s', 'beam:small', null, B);  // pulse stored at B
  buyWeapon(p, L, 'hp_s_s', 'burst:small', null, B); // beam stored at B
  assert.equal(heldAt(p, A).length, 1); assert.equal(heldAt(p, B).length, 2);
  const uid = heldAt(p, A)[0].uid;
  assert.equal(fitStored(p, L, 'hp_s_p', uid, B), 'Not stored here', 'it is at A');
  assert.equal(sellStored(p, uid, B), 'Not stored here');
  assert.deepEqual(awayCounts(p, A).map((a) => [a.name, a.count]), [['Bravo Station', 2]]);
  assert.deepEqual(awayCounts(p, B).map((a) => [a.name, a.count]), [['Alpha Station', 1]]);
  // sent for: a fee and a wait
  const c = p.credits, beam = heldAt(p, B).find((m) => m.id === 'beam:small');
  assert.match(transferModule(p, beam.uid, A, 4, 1000, 108), /^Transfer booked/);
  assert.ok(p.credits < c, 'a fee');
  assert.equal(heldAt(p, A).some((m) => m.id === 'beam:small'), false, 'not there yet');
  assert.equal(fitStored(p, L, 'hp_s_p', beam.uid, A), 'Not stored here');
});

test('utilities swap, store, fit from storage and sell the same way', () => {
  const p = newProfile(); p.credits = 20000;
  assert.match(buyUtility(p, 'util1', 'chaff', A), /^Fitted: Chaff launcher/);
  assert.match(buyUtility(p, 'util1', 'ecm', A), /chaff launcher is in storage here/);
  assert.equal(p.credits, 20000 - 4000 - 5500, 'no trade-in comes off');
  assert.deepEqual(ids(p, A), ['chaff']);
  const c = p.credits;
  assert.match(fitStoredUtility(p, 'util2', heldAt(p, A)[0].uid, A), /^Fitted: Chaff launcher, from storage/);
  assert.equal(p.credits, c); assert.equal(p.outfit.util2, 'chaff');
  assert.match(unfitUtility(p, 'util2', A), /^Stored/);
  assert.equal(p.outfit.util2, 'none'); assert.deepEqual(ids(p, A), ['chaff']);
  assert.match(sellStored(p, heldAt(p, A)[0].uid, A), /2,000 cr/);
  assert.equal(p.credits, c + 2000);
});

test('migration: the gun a mining laser displaced on a shipyard ship goes into storage at its station', () => {
  const p = newProfile();
  p.outfit = { laser: 'burst', mining: 'mining' };
  ensureLoadout(p, L, A);
  assert.deepEqual(fitOf(p.outfit, L), { hp_s_p: 'burst:small', hp_s_s: 'mining:small' });
  assert.deepEqual(ids(p, A), ['burst:small'], 'the displaced burst laser, not the pulse');
  ensureLoadout(p, L, A); assert.equal(heldAt(p, A).length, 1, 'once');
  // a ship with no hardpoint at all: the mining laser itself
  const q = newProfile(); q.outfit = { mining: 'mining' }; ensureLoadout(q, [], A);
  assert.deepEqual(ids(q, A), ['mining:small']);
  // the career's last port stands in where no port is given; with none, the module turns up at the first station visited
  const r = newProfile(); r.outfit = { laser: 'cannon', mining: 'mining' }; r.lastAt = B;
  ensureLoadout(r, slotsOf(SHIP_TYPES.kestrel));
  assert.deepEqual(ids(r, B), ['cannon:large']);
  const u = newProfile(); u.outfit = { laser: 'beam', mining: 'mining' }; ensureLoadout(u, L);
  assert.equal(heldAt(u, A).length, 0); assert.equal(adoptUnplaced(u, A), 1); assert.deepEqual(ids(u, A), ['beam:small']);
});

test('migration: a save the earlier version already made over has the displaced gun put back, once; stored ships by where they are', () => {
  const p = newProfile();
  p.outfit = { hp: { hp_m_p: 'pulse:medium', hp_m_s: 'pulse:medium', hp_s_p: 'pulse:small', hp_s_s: 'mining:small' }, shield: 'reinforced' }; // (as the earlier version left a Courser)
  p.fleet = [{ id: 'courser-2-1', type: 'courser', at: null }, { id: 'kestrel-3-1', type: 'kestrel', at: B, outfit: { hp: { hp_l_p: 'burst:large', hp_l_s: 'mining:small' } } }, { id: 'linnet-4-1', type: 'linnet', at: A, outfit: { hp: { hp_s_p: 'beam:small', hp_s_s: 'beam:small' } } }];
  p.shipId = 'courser-2-1'; p.lastAt = A;
  assert.equal(migrateFleet(p, typeOf), true);
  assert.deepEqual(ids(p, A).sort(), ['pulse:small'], 'the Courser\'s small pulse laser, at the port it is docked at; the untouched Linnet has none');
  assert.deepEqual(ids(p, B), ['pulse:large'], 'the stored Kestrel\'s, at its own port');
  assert.equal(migrateFleet(p, typeOf), false);
  assert.equal(heldAt(p, A).length + heldAt(p, B).length, 2, 'not again');
  // a ship that has a free hardpoint (the survey ship) had nothing displaced
  const s = newProfile(); s.outfit = { hp: { hp_large_p: 'mining:small', hp_large_s: null, hp_med_p: 'pulse:medium', hp_med_s: 'pulse:medium', hp_small_p: 'pulse:small', hp_small_s: 'pulse:small' } };
  s.fleet = [{ id: 'survey', type: 'survey', at: null }]; s.shipId = 'survey';
  migrateFleet(s, typeOf); assert.equal((s.storage || []).length, 0);
});

test('migration: the retired belly slot\'s mining laser displaces a gun into storage too', () => {
  const p = newProfile();
  p.outfit = { hp: { hp_s_p: 'beam:small', hp_s_s: 'beam:small', hp_belly: 'mining:small' }, sv: 1 };
  ensureLoadout(p, L, A);
  assert.deepEqual(fitOf(p.outfit, L), { hp_s_p: 'beam:small', hp_s_s: 'mining:small' });
  assert.deepEqual(ids(p, A), ['beam:small']);
});

test('a kinetic weapon keeps its rounds through storage', () => {
  const p = newProfile(); p.credits = 50000;
  ensureLoadout(p, L, A);
  buyWeapon(p, L, 'hp_s_p', 'multicannon:small', null, A);
  p.outfit.mags = { hp_s_p: 300 };
  unfitWeapon(p, L, 'hp_s_p', A);
  const m = heldAt(p, A).find((x) => x.id === 'multicannon:small');
  assert.equal(m.rounds, 300);
  fitStored(p, L, 'hp_s_s', m.uid, A);
  assert.equal(magsOf(p.outfit, L).hp_s_s, 300);
});

test('a hardpoint whose weapon goes to storage loses its trigger; fitting from storage starts at -', () => {
  const p = newProfile(); p.credits = 50000; p.shipId = 'x';
  p.fireGroups = [newGroup(), newGroup()]; p.fireGroups[0].hp = { 'x:hp_s_p': 'P', 'x:hp_s_s': 'S' };
  ensureLoadout(p, L, A);
  unfitWeapon(p, L, 'hp_s_p', A);
  assert.equal(p.fireGroups[0].hp['x:hp_s_p'], undefined); assert.equal(p.fireGroups[0].hp['x:hp_s_s'], 'S');
  p.fireGroups[0].hp['x:hp_s_p'] = 'P';
  fitStored(p, L, 'hp_s_p', heldAt(p, A)[0].uid, A);
  assert.equal(p.fireGroups[0].hp && p.fireGroups[0].hp['x:hp_s_p'], undefined);
});

test('selling a ship moves its fitted modules into storage at that port, nothing lost', () => {
  const p = newProfile(); p.credits = 0;
  p.fleet = [{ id: 'survey', type: 'survey', at: null }, { id: 'linnet-2-1', type: 'linnet', at: A, outfit: { hp: { hp_s_p: 'beam:small', hp_s_s: null }, util1: 'ecm', sv: 1 } }];
  p.shipId = 'survey';
  assert.match(sellShip(p, 'linnet-2-1', A), /Its 2 modules are in storage here/);
  assert.deepEqual(ids(p, A).sort(), ['beam:small', 'ecm']);
  assert.equal(p.fleet.length, 1);
});

test('the save and load round-trip keeps storage, with each item\'s identity', () => {
  const mem = new Map(), store = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const p = newProfile(); p.credits = 50000;
  ensureLoadout(p, L, A);
  buyWeapon(p, L, 'hp_s_p', 'cannon:small', null, A); p.outfit.mags = { hp_s_p: 40 };
  buyWeapon(p, L, 'hp_s_p', 'burst:small', null, B);
  buyUtility(p, 'util1', 'cells', A); buyUtility(p, 'util1', 'chaff', A);
  saveProfile(p, store);
  const back = loadProfile(store);
  assert.deepEqual(back.storage, p.storage);
  assert.deepEqual(heldAt(back, A).map((m) => [m.id, m.rounds]).sort(), [['cells', undefined], ['pulse:small', undefined]].sort());
  assert.equal(heldAt(back, B).length, 1);
  assert.equal(back.storage.find((m) => m.id === 'cannon:small').rounds, 40);
  const again = back.storage.length; stow(back, 'ecm', A);
  assert.equal(back.storage.length, again + 1); assert.equal(new Set(back.storage.map((m) => m.uid)).size, back.storage.length, 'unique ids');
});

test('the menu lists the stored modules that fit first, marked STORED and free; STORAGE lists everything here and a summary of the rest', () => {
  const p = newProfile(); p.credits = 50000;
  const slots = L;
  ensureLoadout(p, slots, A);
  buyWeapon(p, slots, 'hp_s_p', 'burst:small', null, A);
  stow(p, 'beam:large', A);        // too big: does not fit a small hardpoint, but it is in STORAGE
  stow(p, 'chaff', A);
  stow(p, 'cannon:small', B);
  const ctx = { profile: p, slots, stock: FULL_STOCK, mounts: 2, at: A, now: 0, lyTo: () => 5, sysName: (s) => s.toUpperCase(), transferSecs: (ly) => 60 + ly * 12 };
  const rows = levelOf(ctx, 'hp/hp_s_p').rows;
  assert.equal(rows[0].kind, 'back');
  assert.ok(rows[1].stored && rows[1].act.type === 'wfit' && /STORED/.test(rows[1].right) && /FREE/.test(rows[1].right), 'a stored one first');
  assert.equal(rows[1].label, 'SMALL PULSE LASER');
  const firstShop = rows.findIndex((r) => r.act && r.act.type === 'buy');
  assert.ok(rows.slice(1, firstShop).every((r) => r.stored), 'all stored ones before the shop');
  assert.ok(!rows.some((r) => r.stored && /BEAM/.test(r.label)), 'one that does not fit is not offered');
  assert.ok(!levelOf(ctx, 'util/1').rows.some((r) => r.stored && r.label === 'SMALL PULSE LASER'));
  assert.ok(levelOf(ctx, 'util/1').rows.some((r) => r.stored && r.label === 'CHAFF LAUNCHER'), 'the utility folder lists stored kit');
  // by the keys: fit from the stored row
  const c = p.credits; let nav = newNav();
  const top = levelOf(ctx).rows; assert.ok(top.some((r) => r.go === 'storage' && /^3 HERE · 1 ELSEWHERE$/.test(r.right)));
  const r = outfitNav({ path: ['hp', 'hp/hp_s_p'], stack: [0, 1] }, 'choose', ctx, 1);
  assert.equal(r.act.type, 'wfit'); assert.match(outfitDo(r.act, ctx), /^Fitted: Small pulse laser, from storage/); assert.equal(p.credits, c);
  // STORAGE
  const st = levelOf(ctx, 'storage').rows;
  const sells = st.filter((x) => x.act && x.act.type === 'sellStored');
  assert.equal(sells.length, 3, 'every module here can be sold');
  assert.deepEqual(st.filter((x) => x.kind === 'info' && /MODULE/.test(x.right)).map((x) => [x.label, x.right]), [['BRAVO STATION, TAU', '1 MODULE']], 'a summary of the others');
  const away = levelOf(ctx, 'storage/away').rows.filter((x) => x.act);
  assert.equal(away.length, 1); assert.equal(away[0].act.type, 'xfer');
  assert.match(outfitDo(away[0].act, ctx), /^Transfer booked/);
  assert.equal(levelOf(ctx, 'storage').rows.filter((x) => x.kind === 'info' && /ARRIVES/.test(x.right)).length, 1);
  nav = current(ctx, newNav()); assert.ok(nav.rows.length > 0);
});
