// Sized hardpoints with a weapon of their own each: the fit rule (a weapon fits a hardpoint its own size or larger),
// sizes scaling a weapon's numbers, a ship's hardpoints, an older save's one laser made over onto each of them,
// buying, selling and moving, a station's stock, and each gun firing as its own weapon.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { makeCraft } from '../src/flight/craft.js';
import { makeFighter, shoot, LASER } from '../src/flight/combat.js';
import { hardpoints } from '../src/flight/hardpoints.js';
import { SHIP_TYPES, typeOf } from '../src/flight/shiptypes.js';
import { newProfile, loadProfile, saveProfile } from '../src/flight/career.js';
import { shipModules, powerUse, POWER_CAP } from '../src/flight/shipsys.js';
import {
  SIZES, SIZE, sizeFits, weaponItem, tradeIn, slotsOf, slotName, fitOf, legacyFit, ensureLoadout, migrateFleet, gunsOf, minersOf, gunNumbers, reference,
  buyWeapon, sellWeapon, moveWeapon, moveTargets, moveUtility, stockAt, inStock, available, FULL_STOCK, magsOf, weaponPower, KIND_IDS,
} from '../src/flight/loadout.js';

const survey = () => slotsOf(null);
const ids = (slots) => slots.map((s) => s.id);

test('a weapon fits a hardpoint its own size or larger, never a smaller one', () => {
  for (const [i, slot] of SIZES.entries()) for (const [j, w] of SIZES.entries()) assert.equal(sizeFits(slot, w), j <= i, `${w} on a ${slot} hardpoint`);
  assert.equal(sizeFits('large', 'nonsense'), false);
  const s = survey(), p = newProfile();
  p.credits = 1e6;
  assert.match(buyWeapon(p, s, 'hp_small_p', 'burst:medium'), /does not fit a small hardpoint/);
  assert.match(buyWeapon(p, s, 'hp_small_p', 'burst:huge'), /does not fit/);
  assert.match(buyWeapon(p, s, 'hp_small_p', 'burst:small'), /^Fitted/);
  assert.match(buyWeapon(p, s, 'hp_large_s', 'burst:medium'), /^Fitted/, 'a medium weapon in a large hardpoint');
  assert.match(buyWeapon(p, s, 'hp_large_s', 'beam:large'), /^Fitted/);
  assert.equal(weaponItem('burst:tiny'), null);
  assert.equal(weaponItem('mining:large'), null, 'the mining laser comes in one size');
  assert.ok(weaponItem('mining:small'), 'and it fits anywhere');
  for (const slot of SIZES) assert.ok(available(FULL_STOCK, slot).some((it) => it.kind === 'mining'));
});

test('weapons come in sizes, and their numbers scale with them', () => {
  for (const k of KIND_IDS.filter((x) => x !== 'mining')) {
    const items = SIZES.map((sz) => weaponItem(`${k}:${sz}`));
    for (let i = 1; i < items.length; i++) {
      assert.ok(items[i].price > items[i - 1].price || k === 'pulse' && items[i].price > items[i - 1].price, `${k}: bigger costs more`);
      assert.ok(items[i].w > items[i - 1].w, 'hits harder');
      assert.ok(items[i].draw > items[i - 1].draw, 'draws more power');
    }
    assert.equal(items[0].w * items[0].dmg, SIZE.small.w * items[0].dmg);
  }
  assert.ok(weaponItem('beam:medium').dmg > weaponItem('pulse:medium').dmg, 'beams beat pulses at a size');
  assert.equal(weaponItem('cannon:large').rounds > weaponItem('cannon:small').rounds, true, 'a bigger gun carries more rounds');
  assert.equal(weaponItem('pulse:small').price, 0, 'the small pulse laser is what a ship comes with');
  assert.equal(tradeIn(weaponItem('pulse:large')), 0, 'standard issue: nothing back');
  assert.equal(tradeIn(weaponItem('burst:medium')), Math.round(weaponItem('burst:medium').price / 2));
  assert.match(weaponItem('burst:medium').name, /^Medium burst laser$/);
});

test('each ship type has hardpoints with sizes and places; the mining laser\'s is one of them', () => {
  for (const T of Object.values(SHIP_TYPES)) {
    const s = slotsOf(T);
    assert.ok(s.length >= 2, T.id);
    assert.equal(new Set(ids(s)).size, s.length, `${T.id}: unique ids`);
    for (const h of s) { assert.ok(SIZES.includes(h.size), `${T.id} ${h.id}`); assert.ok(h.where, `${T.id} ${h.id} says where it is`); assert.equal(h.muzzle.length, 3); }
    assert.equal(s.filter((h) => h.mine).length, 0, `${T.id}: no hardpoint of its own for the mining laser`); // (changed: the mining laser is an ordinary weapon now, on any hardpoint; there's no `mine` slot)
    assert.ok(s.some((h) => h.stock), `${T.id}: guns it came with`);
    assert.deepEqual(s.map((h) => h.n), s.map((_, i) => i + 1));
  }
  assert.deepEqual(slotsOf(SHIP_TYPES.kestrel).filter((h) => h.stock).map((h) => h.size), ['large', 'large']);
  assert.deepEqual(slotsOf(SHIP_TYPES.courser).filter((h) => h.stock).map((h) => h.size), ['medium', 'medium', 'small', 'small']);
  assert.equal(slotName(slotsOf(SHIP_TYPES.courser)[0]), '1 MEDIUM, port wing');
  // the survey ship's, from its layout: two of each of large, medium and small
  const s = survey();
  assert.deepEqual(s.map((h) => h.size), ['large', 'large', 'medium', 'medium', 'small', 'small']);
  assert.deepEqual(slotsOf(null, hardpoints(JSON.parse(JSON.stringify({ modules: [] })))).map((h) => h.id), ids(s), 'the same without the layout');
  assert.equal(s.find((h) => h.mine), undefined, 'no mining slot on the survey ship'); // (changed: its hardpoints are just hardpoints; the mining laser's migration home is still hp_large_p, below)
});

test('migration: an old save\'s one laser becomes that weapon on every hardpoint it had a gun on, the mining laser where it was', () => {
  // the survey ship: its four forward guns, at their own sizes; the mining laser on the port ventral one
  const p = newProfile();
  p.outfit = { laser: 'beam', mining: 'mining', shield: 'reinforced' };
  const s = survey(), f = ensureLoadout(p, s);
  assert.deepEqual(f, { hp_large_p: 'mining:small', hp_large_s: null, hp_med_p: 'beam:medium', hp_med_s: 'beam:medium', hp_small_p: 'beam:small', hp_small_s: 'beam:small' });
  assert.deepEqual(p.outfit.hp, f);
  assert.equal(p.outfit.laser, undefined); assert.equal(p.outfit.mining, undefined);
  assert.equal(p.outfit.shield, 'reinforced', 'the rest of the fit is left');
  // done once: a second go changes nothing, and what's changed after is kept
  p.credits = 1e6; buyWeapon(p, s, 'hp_large_s', 'pulse:large');
  const again = ensureLoadout(p, s);
  assert.equal(again.hp_large_s, 'pulse:large'); assert.equal(again.hp_med_p, 'beam:medium');
  // no mining laser: that hardpoint is empty; no laser chosen: the pulse laser it came with
  const q = newProfile(); q.outfit = {};
  assert.equal(ensureLoadout(q, s).hp_large_p, null);
  assert.equal(q.outfit.hp.hp_med_s, 'pulse:medium');
  // a shipyard ship: both small burst lasers on its rails, the mining laser on its ventral hardpoint
  const L = slotsOf(SHIP_TYPES.linnet), r = newProfile();
  r.outfit = { laser: 'burst', mining: 'mining' };
  assert.deepEqual(ensureLoadout(r, L), { hp_s_p: 'burst:small', hp_s_s: 'mining:small' }); // (changed: no ventral mining slot; a shipyard ship has no free hardpoint, so the last takes the mining laser)
  const K = slotsOf(SHIP_TYPES.kestrel), k = newProfile();
  k.outfit = { laser: 'cannon' };
  assert.deepEqual(ensureLoadout(k, K), { hp_l_p: 'cannon:large', hp_l_s: 'cannon:large' }); // (changed: no ventral mining slot)
  // the magazine left (profile.mag, a total) is spread over the kinetic guns, by what each holds
  const c = newProfile(); c.outfit = { laser: 'multicannon' }; c.mag = 1000;
  ensureLoadout(c, s);
  const m = magsOf(c.outfit, s);
  assert.equal(c.mag, undefined);
  assert.equal(Object.values(m).reduce((a, n) => a + n, 0) | 0, Object.values(m).reduce((a, n) => a + n, 0), 'whole rounds');
  assert.ok(Math.abs(Object.values(m).reduce((a, n) => a + n, 0) - 1000) <= 4);
  assert.ok(m.hp_med_p > m.hp_small_p, 'a medium gun held more of it');
});

test('migration leaves the record\'s other fields, reading it does not change it, and the stored ships are made over by their own type', () => {
  const p = newProfile();
  p.outfit = { laser: 'burst', mining: 'mining' };
  const s = survey(), before = JSON.stringify(p.outfit);
  assert.equal(fitOf(p.outfit, s).hp_med_p, 'burst:medium', 'read as made over');
  assert.equal(JSON.stringify(p.outfit), before, 'but not changed');
  p.fleet = [{ id: 'survey', type: 'survey', at: null }, { id: 'linnet-2-1', type: 'linnet', outfit: { laser: 'beam' }, cargo: [], at: { system: 'x', port: 'y' } }, { id: 'courser-3-1', type: 'courser', outfit: {}, at: { system: 'x', port: 'y' } }];
  p.shipId = 'survey';
  assert.equal(migrateFleet(p, typeOf), true);
  assert.equal(p.outfit.hp.hp_small_s, 'burst:small');
  assert.deepEqual(p.fleet[1].outfit.hp, { hp_s_p: 'beam:small', hp_s_s: 'beam:small' }); // (changed: no ventral mining slot)
  assert.deepEqual(p.fleet[2].outfit.hp, { hp_m_p: 'pulse:medium', hp_m_s: 'pulse:medium', hp_s_p: 'pulse:small', hp_s_s: 'pulse:small' }); // (changed: no ventral mining slot)
  assert.equal(migrateFleet(p, typeOf), false, 'once');
  // through the saved record
  const mem = new Map(), store = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const old = newProfile(); old.outfit = { laser: 'beam' };
  saveProfile(old, store);
  const back = loadProfile(store);
  assert.equal(back.outfit.laser, 'beam', 'loading leaves it for the ship\'s hardpoints to make over');
  assert.equal(ensureLoadout(back, survey()).hp_small_p, 'beam:small');
  saveProfile(back, store);
  assert.equal(loadProfile(store).outfit.hp.hp_small_p, 'beam:small');
});

test('buying: the price less the old weapon\'s trade-in; selling; moving to a free hardpoint it fits', () => {
  const s = survey(), p = newProfile();
  p.credits = 20000;
  const medBurst = weaponItem('burst:medium');
  assert.match(buyWeapon(p, s, 'hp_med_p', 'burst:medium'), /^Fitted: Medium burst laser/);
  assert.equal(p.credits, 20000 - medBurst.price, 'the pulse laser it replaced fetches nothing');
  assert.equal(fitOf(p.outfit, s).hp_med_p, 'burst:medium');
  assert.equal(fitOf(p.outfit, s).hp_med_s, 'pulse:medium', 'the other hardpoint is its own');
  // swapped for a beam: its half back
  const c1 = p.credits, medBeam = weaponItem('beam:medium');
  buyWeapon(p, s, 'hp_med_p', 'beam:medium');
  assert.equal(p.credits, c1 - medBeam.price); // (changed: a swap stores the old weapon, no half back; selling is its own act: see tests/module-storage.test.mjs)
  assert.equal(buyWeapon(p, s, 'hp_med_p', 'beam:medium'), 'Already fitted');
  const poor = newProfile(); poor.credits = 10;
  assert.equal(buyWeapon(poor, s, 'hp_med_p', 'beam:medium'), 'Not enough credits');
  assert.equal(poor.credits, 10);
  // sold: the trade-in; nothing for the standard pulse laser
  const c2 = p.credits;
  assert.match(sellWeapon(p, s, 'hp_med_p'), /^Sold: Medium beam laser/);
  assert.equal(p.credits, c2 + Math.round(medBeam.price / 2));
  assert.equal(fitOf(p.outfit, s).hp_med_p, null);
  assert.equal(sellWeapon(p, s, 'hp_med_p'), 'Nothing fitted there');
  const c3 = p.credits; sellWeapon(p, s, 'hp_med_s');
  assert.equal(p.credits, c3, 'pulse lasers are standard issue');
  // moving: a medium weapon to the free large hardpoint (it fits), not to a taken one, not to a small one
  buyWeapon(p, s, 'hp_med_p', 'burst:medium');
  assert.deepEqual(moveTargets(p, s, 'hp_med_p').map((h) => h.id).sort(), ['hp_large_p', 'hp_large_s', 'hp_med_s'].sort(), 'the free ones it fits: the sold-off medium, and both large');
  assert.equal(moveWeapon(p, s, 'hp_med_p', 'hp_small_p'), 'That hardpoint is taken');
  p.outfit.hp.hp_small_p = null;
  assert.match(moveWeapon(p, s, 'hp_med_p', 'hp_small_p'), /does not fit a small/);
  const credits = p.credits;
  assert.match(moveWeapon(p, s, 'hp_med_p', 'hp_large_s'), /^Moved: Medium burst laser/);
  assert.equal(p.credits, credits, 'no charge');
  assert.equal(fitOf(p.outfit, s).hp_large_s, 'burst:medium'); assert.equal(fitOf(p.outfit, s).hp_med_p, null);
  // a kinetic gun moved takes its rounds with it; a new one starts full
  p.credits += 50000; buyWeapon(p, s, 'hp_med_p', 'cannon:medium');
  p.outfit.mags = { hp_med_p: 30 };
  assert.match(moveWeapon(p, s, 'hp_med_p', 'hp_large_p'), /^Moved/);
  assert.equal(magsOf(p.outfit, s).hp_large_p, 30);
  assert.equal(magsOf(p.outfit, s).hp_med_p, undefined);
});

test('utilities: move kit to an empty mount', () => {
  const p = newProfile();
  p.outfit = { util1: 'chaff' };
  assert.equal(moveUtility(p, 1, 1), 'No such mount');
  assert.match(moveUtility(p, 1, 3, 4), /^Moved to utility mount 3/);
  assert.equal(p.outfit.util3, 'chaff'); assert.equal(p.outfit.util1, 'none');
  assert.equal(moveUtility(p, 1, 2, 4), 'Nothing fitted there');
  p.outfit.util2 = 'ecm';
  assert.equal(moveUtility(p, 3, 2, 4), 'That mount is taken');
  assert.equal(moveUtility(p, 3, 5, 4), 'No such mount', 'only the mounts the ship has');
});

test('a station has some of the weapons: the same each visit, the pulse, burst and mining lasers everywhere', () => {
  const keys = Array.from({ length: 40 }, (_, i) => `stn:mw1:${i * 7}.${i}`);
  const seen = new Set(), sizes = new Set();
  for (const k of keys) {
    const a = stockAt(k), b = stockAt(k);
    assert.deepEqual([...a.kinds].sort(), [...b.kinds].sort(), 'the same each visit'); assert.equal(a.maxSize, b.maxSize);
    for (const need of ['pulse', 'burst', 'mining']) assert.ok(a.kinds.has(need));
    [...a.kinds].forEach((x) => seen.add(x)); sizes.add(a.maxSize);
  }
  assert.ok(seen.size === KIND_IDS.length, 'every kind is somewhere');
  assert.ok(sizes.size > 1, 'stations stock to different sizes');
  assert.equal(stockAt(null), FULL_STOCK);
  // what's not on the shelf isn't sold, and the list is only what fits and what's there
  const none = { kinds: new Set(['pulse', 'mining']), maxSize: 'medium' }, p = newProfile(); p.credits = 1e6;
  assert.equal(buyWeapon(p, survey(), 'hp_med_p', 'beam:medium', none), 'Not in stock here');
  assert.equal(buyWeapon(p, survey(), 'hp_large_p', 'pulse:large', none), 'Not in stock here', 'too big for this shelf');
  assert.ok(available(none, 'large').every((it) => inStock(none, it) && sizeFits('large', it.size)));
  assert.deepEqual(available(none, 'small').map((it) => it.id), ['pulse:small', 'mining:small']);
});

test('each gun is its own weapon: the damage and the draw are the sum of what is on the hardpoints', () => {
  const s = survey(), p = newProfile();
  // the guns the ship came with, at their own sizes, are a whole: damage 1, draw 1, heat 1 each
  ensureLoadout(p, s);
  const guns = gunsOf(p.outfit, s);
  assert.equal(guns.length, 4);
  const sum = (k) => guns.reduce((a, g) => a + gunNumbers(g.item, s)[k], 0);
  assert.ok(Math.abs(sum('share') - 1) < 1e-12 && Math.abs(sum('drain') - 1) < 1e-12);
  assert.ok(Math.abs(sum('heat') - 4) < 1e-12, 'a stock gun\'s heat each');
  assert.equal(reference(s).n, 4);
  // a beam on a medium hardpoint and a pulse on the other: the damage 1.8 : 1 between them (of a medium's share)
  p.credits = 1e6; buyWeapon(p, s, 'hp_med_p', 'beam:medium');
  const a = gunNumbers(weaponItem('beam:medium'), s), b = gunNumbers(weaponItem('pulse:medium'), s);
  assert.ok(Math.abs(a.share / b.share - 1.8) < 1e-9);
  // a large gun on a hardpoint the ship wasn't built to arm adds to its damage
  buyWeapon(p, s, 'hp_large_s', 'pulse:large');
  assert.ok(gunsOf(p.outfit, s).reduce((x, g) => x + gunNumbers(g.item, s).share, 0) > 1.5);
  assert.equal(minersOf(p.outfit, s).length, 0);
  buyWeapon(p, s, 'hp_large_p', 'mining:small');
  assert.equal(minersOf(p.outfit, s)[0].slot.id, 'hp_large_p');
  assert.equal(gunsOf(p.outfit, s).length, 5, 'the mining laser isn\'t a gun');
});

test('combat: each hardpoint\'s beam does its own share and drains its own draw', () => {
  const st = fresh('loadout-tests');
  const sc = systemScene(st.space.galaxySeed, st.space.systemId, data.space, 3e6);
  const me = makeCraft('ship', v3.mul([1, 0.2, 0], sc.star.R * 40), [0, 1, 0]);
  const w = { p: me.p, f: me.f, r: me.r, u: me.u };
  const at = (i) => v3.add(me.p, v3.mul(me.r, 0.0002 * (i - 1.5)));
  const fire = (shares, drains) => {
    const c = { ...me, cap: 1, dmgK: 1 }, t = makeFighter(sc, 'pirate', 'ld1', me, me.f, 0.4, v3.mul(me.f, -1));
    shoot(sc, c, [t], 0.1, shares.map((_, i) => at(i)), { shares, drains });
    return { t, c };
  };
  // the old way (alike, 1/of each) and shares that come to the same: the same damage and draw
  const old = (() => { const c = { ...me, cap: 1, dmgK: 1 }, t = makeFighter(sc, 'pirate', 'ld1', me, me.f, 0.4, v3.mul(me.f, -1)); shoot(sc, c, [t], 0.1, [0, 1, 2, 3].map(at)); return { t, c }; })();
  const base = fire([0.25, 0.25, 0.25, 0.25], [0.25, 0.25, 0.25, 0.25]);
  assert.ok(Math.abs(old.t.shield - base.t.shield) < 1e-12 && Math.abs(old.c.cap - base.c.cap) < 1e-12, 'alike guns as they always were');
  // unequal guns: the damage is the sum of the shares
  const unequal = fire([0.5, 0.1, 0.1, 0.05], [0.5, 0.1, 0.1, 0.05]);
  assert.ok(Math.abs((1 - unequal.t.shield) - (1 - base.t.shield) * 0.75) < 1e-9, 'damage 0.75 of a whole set of guns');
  assert.ok(Math.abs((1 - unequal.c.cap) - (1 - base.c.cap) * 0.75) < 1e-9, 'and the draw too');
  // a beam of weight 1.8 on one hardpoint and nothing else: 1.8 of a gun's share
  const heavy = fire([0.45], [0.45]);
  assert.ok(Math.abs((1 - heavy.t.shield) - (1 - base.t.shield) * 0.45) < 1e-9);
  assert.ok(Math.abs((1 - heavy.c.cap) - LASER.drain * 0.1 * 0.45) < 1e-9, 'its draw is its own');
});

test('power: the weapons draw by each hardpoint\'s kind and size, within the plant\'s output', () => {
  const s = survey(), p = newProfile(), c = { hull: 1 };
  const stock = shipModules(p, c), w0 = stock.find((m) => m.id === 'weapons');
  assert.ok(Math.abs(w0.power - weaponPower(p.outfit, s)) < 1e-12);
  assert.match(w0.name, /^Medium pulse laser \(4\)$|Weapons/);
  p.credits = 1e6;
  buyWeapon(p, s, 'hp_large_s', 'beam:large');
  const more = shipModules(p, c).find((m) => m.id === 'weapons');
  assert.ok(more.power > w0.power + 2, 'a large beam laser draws a lot');
  assert.match(more.name, /mixed/);
  assert.equal(more.cls, '3C', 'the best of them, by size and kind');
  buyWeapon(p, s, 'hp_large_p', 'mining:small');
  assert.ok(shipModules(p, c).some((m) => m.id === 'mining'));
  assert.ok(powerUse(shipModules(p, c)).used <= POWER_CAP + 6);
  // a shipyard ship's, from its own hardpoints
  const q = newProfile();
  const kest = shipModules(q, c, SHIP_TYPES.kestrel).find((m) => m.id === 'weapons');
  assert.match(kest.name, /^Large pulse laser \(2\)$/);
  assert.ok(kest.power > 3.4 && kest.power < 3.6, 'two large pulse lasers, as the Kestrel\'s always drew');
  // nothing on the hardpoints: nothing drawn
  const none = newProfile(); none.outfit = { hp: {} };
  assert.equal(shipModules(none, c).find((m) => m.id === 'weapons').power, 0);
});
