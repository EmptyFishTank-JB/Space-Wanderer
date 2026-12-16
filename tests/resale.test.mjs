// Resale: what a module fetches depends on where it's sold (resale.js): the economy, the station, the state and security, whether
// the outfitter stocks it, a small steady variation; clamped; standard issue worth nothing; the menu shows the value and the rate
// and selling pays exactly that.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resaleRate, resaleOf, resaleValue, resaleNote, resalePlace, RESALE_MIN, RESALE_MAX } from '../src/flight/resale.js';
import { weaponItem, slotsOf, ensureLoadout, buyWeapon, sellWeapon, tradeIn, FULL_STOCK } from '../src/flight/loadout.js';
import { UTILITY_KIT, sellUtility, sellStored, utilityItem } from '../src/flight/modules.js';
import { stow, heldAt } from '../src/flight/storage.js';
import { SHIP_TYPES } from '../src/flight/shiptypes.js';
import { newProfile } from '../src/flight/career.js';
import { levelOf, outfitDo, outfitNav, newNav } from '../src/flight/outfitmenu.js';

// a plain place: a mid-size drum station, nothing in its economy or state to speak of (a stand-in 'Colony' economy touches only kinetics)
const mk = (o = {}) => resalePlace({ portId: 'stn:t:1', profile: { economy: 'Colony', security: 'Medium', minor: [{ state: 'None', controlling: true }], ...o.profile }, stn: { type: 'drum', ...o.stn }, stock: o.stock === undefined ? { kinds: new Set(), maxSize: 'small' } : o.stock });
const noVar = (p) => ({ ...p, id: '' }); // (no per-station variation: for comparing one factor at a time)
const BURST = weaponItem('burst:medium'), BEAM = weaponItem('beam:medium'), CANNON = weaponItem('cannon:medium'), MINER = weaponItem('mining:small'), ECM = utilityItem('ecm'), CHAFF = utilityItem('chaff');
const eco = (economy, extra = {}) => noVar(mk({ profile: { economy, ...extra } }));

test('no place is the base half, and the same place gives the same rate every time', () => {
  assert.equal(resaleRate(BURST), 0.5); assert.equal(resaleRate(CHAFF, null), 0.5);
  const a = mk(), b = mk();
  assert.equal(resaleRate(BEAM, a), resaleRate(BEAM, b));
  assert.deepEqual(resaleOf(BEAM, a), resaleOf(BEAM, b));
  // a port id varies the rate a little, and stays the same on every visit
  const rates = new Set(Array.from({ length: 40 }, (_, i) => resaleRate(BURST, resalePlace({ portId: `stn:x:${i}`, profile: { economy: 'Colony', minor: [] } }))));
  assert.ok(rates.size > 3, 'ports differ');
  assert.ok(Math.max(...rates) - Math.min(...rates) <= 0.07, 'but only a little');
});

test('the economy moves the rate the right way for each kind of module', () => {
  const r = (m, e) => resaleRate(m, eco(e));
  const base = (m) => resaleRate(m, eco('Colony'));
  assert.ok(r(BURST, 'Military') > base(BURST) && r(CANNON, 'Military') > base(CANNON), 'Military pays more for weapons');
  assert.ok(r(BEAM, 'High Tech') > r(BEAM, 'Industrial') && r(ECM, 'High Tech') > r(ECM, 'Industrial'), 'High Tech: beams and advanced utilities');
  assert.ok(r(CANNON, 'Industrial') > base(CANNON) + 0.05 && r(CANNON, 'Industrial') > r(BURST, 'Industrial'), 'Industrial: kinetics');
  for (const e of ['Extraction', 'Refinery']) assert.ok(r(MINER, e) > r(MINER, 'Tourism') && r(MINER, e) > base(MINER), `${e} pays more for mining lasers`);
  for (const e of ['Agriculture', 'Tourism', 'Service']) assert.ok(r(BURST, e) < base(BURST) && r(BURST, 'Military') > r(BURST, e), `${e} pays less for weapons`);
  assert.ok(r(CHAFF, 'Tourism') < base(CHAFF));
  // a mixed economy reads as the market does: any of its economies counts
  assert.equal(r(BURST, 'Agriculture / Military'), r(BURST, 'Military'));
  assert.equal(r(MINER, 'Military / Extraction'), r(MINER, 'Extraction'));
});

test('station, state, security and stock each move it', () => {
  const o = { profile: {}, stn: {} };
  const rate = (m, ch) => resaleRate(m, noVar(mk({ profile: { ...o.profile, ...(ch.profile || {}) }, stn: { ...o.stn, ...(ch.stn || {}) }, ...(ch.stock !== undefined ? { stock: ch.stock } : {}) })));
  assert.ok(rate(BURST, { stn: { type: 'cylinder' } }) > rate(BURST, {}) && rate(BURST, {}) > rate(BURST, { stn: { outpost: true, type: 'patchwork' } }), 'big pays more, outposts less');
  assert.ok(rate(BURST, { profile: { minor: [{ state: 'War', controlling: true }] } }) > rate(BURST, {}), 'war raises weapons');
  assert.equal(rate(CHAFF, { profile: { minor: [{ state: 'War', controlling: true }] } }), rate(CHAFF, {}), 'but not utilities');
  assert.ok(rate(CHAFF, { profile: { minor: [{ state: 'Boom', controlling: true }] } }) > rate(CHAFF, {}), 'a boom lifts them');
  assert.ok(rate(BURST, { profile: { security: 'High Criminal' } }) > rate(BURST, {}) && rate(BURST, { profile: { security: 'High' } }) < rate(BURST, {}));
  assert.ok(rate(BURST, { stock: { kinds: new Set(['burst']), maxSize: 'large' } }) > rate(BURST, {}), 'a station that stocks it pays more');
  assert.ok(rate(BURST, { stock: { kinds: new Set(['burst']), maxSize: 'small' } }) === rate(BURST, {}), 'but not one whose shelf is too small for it');
});

test('the rate is clamped to 30-85 percent and a whole percent', () => {
  let lo = 1, hi = 0;
  const econs = ['Military', 'High Tech', 'Industrial', 'Extraction', 'Refinery', 'Agriculture', 'Tourism', 'Service', 'Terraforming', 'Colony', 'Military / High Tech'];
  const states = ['War', 'Boom', 'Bust', 'None', 'Lockdown'], secs = ['High', 'Unpoliced', 'High Criminal'];
  for (const e of econs) for (const s of states) for (const sec of secs) for (const type of ['cylinder', 'patchwork']) for (const outpost of [false, true]) for (let i = 0; i < 6; i++) for (const m of [BURST, BEAM, CANNON, MINER, ECM, CHAFF]) {
    const r = resaleRate(m, resalePlace({ portId: `stn:c:${i}`, profile: { economy: e, security: sec, minor: [{ state: s, controlling: true }] }, stn: { type, outpost }, stock: FULL_STOCK }));
    lo = Math.min(lo, r); hi = Math.max(hi, r);
    assert.equal(Math.round(r * 100) / 100, r, 'a whole percent');
  }
  assert.ok(lo >= RESALE_MIN && hi <= RESALE_MAX, `${lo}..${hi}`);
  assert.ok(lo < 0.45 && hi > 0.7, `the band is used: ${lo}..${hi}`);
  // pushed past either end it stops at the end
  const big = { id: 'zzz', economies: ['Military', 'High Tech'], state: 'War', security: 'High Criminal', kind: 'spire', type: 'cylinder', stock: FULL_STOCK };
  assert.ok(resaleRate(BEAM, big) <= RESALE_MAX);
  assert.equal(resaleRate({ id: 'x', kind: 'burst', price: 100, resale: 0.2 }, { id: 'a', economies: ['Tourism'], state: 'Bust', kind: 'outpost', type: 'patchwork' }), RESALE_MIN, 'a low base is lifted to the floor');
});

test('standard issue stays at zero everywhere', () => {
  const p = mk({ profile: { economy: 'Military', minor: [{ state: 'War', controlling: true }] }, stock: FULL_STOCK });
  for (const id of ['pulse:small', 'pulse:medium', 'pulse:large', 'pulse:huge']) { assert.equal(resaleRate(weaponItem(id), p), 0, id); assert.equal(tradeIn(weaponItem(id), p), 0); assert.equal(resaleRate(id, p), 0); }
  assert.equal(resaleRate('none', p), 0);
  assert.equal(resaleValue({ id: 'none', price: 0 }, p), 0);
  assert.deepEqual(resaleOf(weaponItem('pulse:small'), p).factors, []);
});

const L = slotsOf(SHIP_TYPES.linnet);
const HERE = { system: 'sol', port: 'stn:a:1', name: 'Alpha' };
const MIL = resalePlace({ portId: 'stn:a:1', profile: { economy: 'Military', security: 'Low', minor: [{ state: 'War', controlling: true }] }, stn: { type: 'wheel' }, stock: FULL_STOCK });
const AGR = resalePlace({ portId: 'stn:b:2', profile: { economy: 'Agriculture', security: 'High', minor: [{ state: 'None', controlling: true }] }, stn: { type: 'patchwork', outpost: true }, stock: { kinds: new Set(['pulse']), maxSize: 'small' } });

test('selling pays exactly the amount the place gives: from a slot, a mount and storage', () => {
  const p = newProfile(); p.credits = 50000; ensureLoadout(p, L, HERE);
  buyWeapon(p, L, 'hp_s_p', 'burst:small', null, HERE);
  const w = weaponItem('burst:small'), want = Math.round(w.price * resaleRate(w, MIL));
  assert.equal(want, resaleValue(w, MIL)); assert.ok(want > w.price / 2);
  let c = p.credits; assert.match(sellWeapon(p, L, 'hp_s_p', MIL), /^Sold: Small burst laser/); assert.equal(p.credits - c, want);
  // the same module somewhere else
  buyWeapon(p, L, 'hp_s_p', 'burst:small', null, HERE);
  c = p.credits; sellWeapon(p, L, 'hp_s_p', AGR); assert.equal(p.credits - c, Math.round(w.price * resaleRate(w, AGR))); assert.ok(p.credits - c < w.price / 2);
  // a utility on a mount
  p.outfit.util1 = 'ecm'; c = p.credits; sellUtility(p, 'util1', MIL); assert.equal(p.credits - c, Math.round(ECM.price * resaleRate(ECM, MIL)));
  // and out of storage
  const u = stow(p, 'chaff', HERE), s = stow(p, 'cannon:medium', HERE), f = stow(p, 'pulse:small', HERE);
  c = p.credits; sellStored(p, u.uid, HERE, MIL); assert.equal(p.credits - c, Math.round(CHAFF.price * resaleRate(CHAFF, MIL)));
  c = p.credits; sellStored(p, s.uid, HERE, AGR); assert.equal(p.credits - c, Math.round(CANNON.price * resaleRate(CANNON, AGR)));
  c = p.credits; assert.match(sellStored(p, f.uid, HERE, MIL), /^Sold: Small pulse laser, from storage$/); assert.equal(p.credits, c, 'free: nothing');
  assert.ok(![u.uid, s.uid, f.uid].some((x) => heldAt(p, HERE).some((m) => m.uid === x)), 'all three gone');
});

test('the menu shows each SELL row with its value and percentage, and doing it credits that amount', () => {
  const p = newProfile(); p.credits = 50000; ensureLoadout(p, L, HERE);
  buyWeapon(p, L, 'hp_s_p', 'burst:small', null, HERE); p.outfit.util1 = 'chaff';
  stow(p, 'beam:medium', HERE); stow(p, 'ecm', HERE); stow(p, 'pulse:small', HERE);
  const ctx = (place) => ({ profile: p, slots: L, stock: FULL_STOCK, mounts: 2, at: HERE, now: 0, place });
  const pct = (m, pl) => Math.round(resaleRate(m, pl) * 100), cr = (n) => `${n.toLocaleString('en-US')} CR`;
  for (const pl of [MIL, AGR]) {
    const hp = levelOf(ctx(pl), 'hp/hp_s_p').rows.find((r) => r.act && r.act.type === 'sell'), w = weaponItem('burst:small');
    assert.equal(hp.right, `+${cr(resaleValue(w, pl))} (${pct(w, pl)}%)`);
    const ut = levelOf(ctx(pl), 'util/1').rows.find((r) => r.act && r.act.type === 'usell');
    assert.equal(ut.right, `+${cr(resaleValue(CHAFF, pl))} (${pct(CHAFF, pl)}%)`);
    const st = levelOf(ctx(pl), 'storage').rows.filter((r) => r.act && r.act.type === 'sellStored');
    assert.deepEqual(st.slice(-3).map((r) => r.right), [`SELL ${cr(resaleValue(BEAM, pl))} (${pct(BEAM, pl)}%)`, `SELL ${cr(resaleValue(ECM, pl))} (${pct(ECM, pl)}%)`, 'SELL: NO REFUND']);
  }
  assert.notEqual(levelOf(ctx(MIL), 'storage').rows.at(-3).right, levelOf(ctx(AGR), 'storage').rows.at(-3).right, 'different stations, different rates');
  // pressing the row credits what it showed
  const lv = levelOf(ctx(MIL), 'storage'), i = lv.rows.findIndex((r) => r.label === 'BEAM LASER' || /^MEDIUM BEAM/.test(r.label));
  const shown = +/([\d,]+) CR/.exec(lv.rows[i].right)[1].replace(/,/g, ''), c = p.credits;
  const r = outfitNav({ path: ['storage'], stack: [0] }, 'choose', ctx(MIL), i);
  assert.match(outfitDo(r.act, ctx(MIL)), /^Sold: Medium beam laser, from storage/); assert.equal(p.credits - c, shown);
  const c2 = p.credits, u = levelOf(ctx(AGR), 'util/1').rows.find((x) => x.act && x.act.type === 'usell'), shownU = +/([\d,]+) CR/.exec(u.right)[1].replace(/,/g, '');
  outfitDo(u.act, ctx(AGR)); assert.equal(p.credits - c2, shownU);
});

test('a header line says why, from the dominant factor', () => {
  const p = newProfile(); ensureLoadout(p, L, HERE);
  buyWeapon(p, L, 'hp_s_p', 'burst:small', FULL_STOCK, HERE); p.credits = 50000; buyWeapon(p, L, 'hp_s_p', 'burst:small', null, HERE);
  const mil = resalePlace({ portId: 'stn:m', profile: { economy: 'Military', minor: [] }, stn: { type: 'drum' }, stock: null });
  const ctx = (place) => ({ profile: p, slots: L, stock: FULL_STOCK, mounts: 2, at: HERE, now: 0, place });
  stow(p, 'beam:small', HERE);
  assert.equal(levelOf(ctx(mil), 'hp/hp_s_p').note, 'Military economy pays more for weapons');
  assert.equal(levelOf(ctx(mil), 'storage').note, 'Military economy pays more for weapons');
  const agr = resalePlace({ portId: 'stn:g', profile: { economy: 'Agriculture', minor: [] }, stn: { type: 'drum' }, stock: null });
  assert.equal(levelOf(ctx(agr), 'storage').note, 'Agriculture economy pays less for weapons');
  const out = resalePlace({ portId: 'stn:o', profile: { economy: 'Colony', minor: [] }, stn: { type: 'patchwork', outpost: true }, stock: null });
  assert.equal(levelOf(ctx(out), 'hp/hp_s_p').note, 'Outposts pay less');
  assert.equal(levelOf(ctx(null), 'hp/hp_s_p').note, '', 'nothing to say with no place');
  assert.equal(resaleNote([], mil), '');
});
