// Fire groups per hardpoint (firegroups.js) and the mining laser as an ordinary weapon (loadout.js): no slot of its own, any
// hardpoint it fits by size, the retired ventral slot's laser moved onto a real hardpoint, each hardpoint on 1, 2 or neither
// per group, the menu's keys and the bumpers, the triggers firing exactly what's assigned, and an older save's groups kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHIP_TYPES, typeOf } from '../src/flight/shiptypes.js';
import { newProfile } from '../src/flight/career.js';
import {
  slotsOf, ensureLoadout, migrateFleet, fitOf, weaponItem, buyWeapon, sellWeapon, moveWeapon, moveTargets, minersOf, gunsOf, available, FULL_STOCK, SIZES,
} from '../src/flight/loadout.js';
import {
  defaultGroups, newGroup, normalizeGroups, slotTrigger, cycleSlot, slotsOn, clearAssign, moveAssign, stepGroup, menuRows, menuKey, describeSlots, FG_MAX,
} from '../src/flight/firegroups.js';

const survey = () => slotsOf(null);
const fittedOf = (p, slots) => { const f = fitOf(p.outfit, slots); return slots.map((slot) => ({ slot, item: weaponItem(f[slot.id]) })); };

// ───────── the mining laser: a weapon like the rest ─────────
test('no ship has a hardpoint of its own for the mining laser, and it fits any hardpoint, several at once', () => {
  for (const T of Object.values(SHIP_TYPES)) {
    const s = slotsOf(T);
    assert.ok(!s.some((h) => h.mine || h.id === 'hp_belly'), `${T.id}: no mining slot`);
    assert.ok(!s.some((h) => h.miningOnly), `${T.id}: none is mining-only`);
    const p = newProfile(); p.credits = 1e7; p.outfit = {};
    ensureLoadout(p, s);
    for (const h of s) assert.match(buyWeapon(p, s, h.id, 'mining:small'), /^Fitted/, `${T.id} ${h.id}`);
    assert.equal(minersOf(p.outfit, s).length, s.length, `${T.id}: a mining laser on every hardpoint`);
    assert.equal(gunsOf(p.outfit, s).length, 0);
  }
  assert.equal(slotsOf(SHIP_TYPES.linnet).length, 2, 'the shipyard ships lost the extra ventral hardpoint');
  assert.equal(slotsOf(SHIP_TYPES.courser).length, 4);
});

test('a hardpoint a design marks mining-only takes a mining laser and nothing else; no ship does', () => {
  const T = { hardpoints: [{ id: 'a', size: 'large', where: 'x', muzzle: [0, 0, 0] }, { id: 'b', size: 'large', where: 'y', muzzle: [0, 0, 0], miningOnly: true }] };
  const s = slotsOf(T);
  assert.deepEqual(s.map((h) => h.miningOnly), [false, true]);
  const p = newProfile(); p.credits = 1e7; p.outfit = {};
  ensureLoadout(p, s);
  assert.match(buyWeapon(p, s, 'b', 'beam:large'), /mining laser only/);
  assert.match(buyWeapon(p, s, 'b', 'mining:small'), /^Fitted/);
  assert.match(buyWeapon(p, s, 'a', 'beam:large'), /^Fitted/);
  assert.ok(available(FULL_STOCK, 'large', true).every((it) => it.cls === 'mining') && available(FULL_STOCK, 'large', true).length === 1);
  assert.ok(available(FULL_STOCK, 'large', false).length > 1);
  assert.deepEqual(moveTargets(p, s, 'a'), [], 'nothing but a mining laser goes on it');
  assert.match(moveWeapon(p, s, 'b', 'a'), /^That hardpoint is taken|Nothing/);
  // an older record's mining laser is homed on the mining-only hardpoint first
  const q = newProfile(); q.outfit = { laser: 'burst', mining: 'mining' };
  const fit = ensureLoadout(q, s);
  assert.equal(fit.b, 'mining:small');
});

// ───────── migration ─────────
test('an old save\'s mining laser: the survey ship\'s large ventral port hardpoint; a shipyard ship\'s free one, or else the last', () => {
  const p = newProfile(); p.outfit = { laser: 'beam', mining: 'mining' };
  assert.equal(ensureLoadout(p, survey()).hp_large_p, 'mining:small');
  // a ship with a hardpoint no gun sits on takes it there
  const free = slotsOf({ hardpoints: [{ id: 'g1', size: 'small', where: 'a', muzzle: [0, 0, 0] }, { id: 'g2', size: 'small', where: 'b', muzzle: [0, 0, 0], stock: false }, { id: 'g3', size: 'small', where: 'c', muzzle: [0, 0, 0] }] });
  const q = newProfile(); q.outfit = { laser: 'pulse', mining: 'mining' };
  assert.deepEqual(ensureLoadout(q, free), { g1: 'pulse:small', g2: 'mining:small', g3: 'pulse:small' });
  // none free: the last
  const r = newProfile(); r.outfit = { laser: 'pulse', mining: 'mining' };
  const K = slotsOf(SHIP_TYPES.courser);
  const f = ensureLoadout(r, K);
  assert.equal(f.hp_s_s, 'mining:small');
  assert.equal(minersOf(r.outfit, K).length, 1);
  assert.equal(gunsOf(r.outfit, K).length, 3);
  // no mining laser in the old record: none appears
  const n = newProfile(); n.outfit = { laser: 'pulse' };
  assert.equal(minersOf(n.outfit, K).length, 0);
});

test('a save the last version already made over, with its mining laser on the ventral slot, has it moved onto a real hardpoint', () => {
  const L = slotsOf(SHIP_TYPES.linnet);
  const p = newProfile(); p.outfit = { hp: { hp_s_p: 'burst:small', hp_s_s: 'burst:small', hp_belly: 'mining:small' }, mags: { hp_belly: 5 } };
  const f = ensureLoadout(p, L);
  assert.deepEqual(f, { hp_s_p: 'burst:small', hp_s_s: 'mining:small' }, 'no free hardpoint: the last takes it');
  assert.ok(!('hp_belly' in p.outfit.hp) && !p.outfit.mags.hp_belly);
  // a free hardpoint (a gun sold off) takes it first
  const q = newProfile(); q.outfit = { hp: { hp_s_p: null, hp_s_s: 'beam:small', hp_belly: 'mining:small' } };
  assert.deepEqual(ensureLoadout(q, L), { hp_s_p: 'mining:small', hp_s_s: 'beam:small' });
  // an empty ventral slot is just dropped
  const r = newProfile(); r.outfit = { hp: { hp_s_p: 'pulse:small', hp_s_s: 'pulse:small', hp_belly: null } };
  assert.deepEqual(ensureLoadout(r, L), { hp_s_p: 'pulse:small', hp_s_s: 'pulse:small' });
  assert.ok(!('hp_belly' in r.outfit.hp));
  // a second go changes nothing
  const again = JSON.stringify(p.outfit);
  ensureLoadout(p, L);
  assert.equal(JSON.stringify(p.outfit), again);
});

test('the stored ships of a save are moved the same way', () => {
  const p = newProfile();
  p.shipId = 'survey'; p.outfit = { hp: { hp_large_p: 'mining:small', hp_large_s: null, hp_med_p: 'pulse:medium', hp_med_s: 'pulse:medium', hp_small_p: 'pulse:small', hp_small_s: 'pulse:small' } };
  p.fleet = [{ id: 'survey', type: 'survey' }, { id: 'k-1', type: 'kestrel', outfit: { hp: { hp_l_p: 'cannon:large', hp_l_s: null, hp_belly: 'mining:small' } } }];
  assert.equal(migrateFleet(p, typeOf), true);
  assert.deepEqual(p.fleet[1].outfit.hp, { hp_l_p: 'cannon:large', hp_l_s: 'mining:small' });
  assert.equal(p.outfit.hp.hp_large_p, 'mining:small', 'the survey ship\'s is left where it is');
  assert.equal(migrateFleet(p, typeOf), false, 'once');
});

// ───────── fire groups per hardpoint ─────────
test('each hardpoint is on 1, 2 or neither in a group; a new ship\'s A has the combat weapons on 1 and the mining lasers on 2, B the mining lasers on 1', () => {
  const s = survey(), p = newProfile(); p.credits = 1e7; p.outfit = { hp: { hp_large_p: 'mining:small', hp_large_s: 'mining:small', hp_med_p: 'pulse:medium', hp_med_s: 'beam:medium', hp_small_p: 'multicannon:small', hp_small_s: null } };
  const fit = fittedOf(p, s), [A, B] = defaultGroups();
  const on = (G, t) => slotsOn(G, 'survey', fit, t).map((f) => f.slot.n);
  assert.deepEqual(on(A, 'P'), [3, 4, 5], 'the combat weapons: lasers and the kinetic gun');
  assert.deepEqual(on(A, 'S'), [1, 2], 'the mining lasers');
  assert.deepEqual(on(B, 'P'), [1, 2]);
  assert.deepEqual(on(B, 'S'), []);
  assert.equal(slotTrigger(B, 'survey', s[2], fit[2].item), '-', 'the rest on neither');
  assert.equal(newGroup().guns, 'P'); assert.equal(newGroup().mining, 'S');
  // an empty hardpoint has no setting, and can't be cycled
  assert.equal(slotTrigger(A, 'survey', s[5], null), null);
  assert.equal(cycleSlot(A, 'survey', s[5], null), null);
  assert.equal(A.hp, undefined, 'and nothing was kept for it');
});

test('a hardpoint cycles 1, 2, neither, in either direction, for its own group and ship only', () => {
  const s = survey(), item = weaponItem('beam:medium'), [A, B] = defaultGroups();
  assert.equal(slotTrigger(A, 'survey', s[3], item), 'P');
  assert.equal(cycleSlot(A, 'survey', s[3], item), 'S');
  assert.equal(cycleSlot(A, 'survey', s[3], item), '-');
  assert.equal(cycleSlot(A, 'survey', s[3], item), 'P');
  assert.equal(cycleSlot(A, 'survey', s[3], item, -1), '-');
  assert.equal(cycleSlot(A, 'survey', s[3], item, -1), 'S');
  assert.equal(slotTrigger(B, 'survey', s[3], item), '-', 'group B is its own');
  assert.equal(slotTrigger(A, 'courser-2-1', s[3], item), 'P', 'another ship\'s hardpoint of the same id is its own too');
  assert.equal(slotTrigger(A, 'survey', s[2], weaponItem('pulse:medium')), 'P', 'the others went on as they were');
  // a new weapon on it, or a move, takes the group's default or carries the setting
  const prof = { shipId: 'survey', fireGroups: [A, B] };
  moveAssign(prof, s[3].id, s[4].id);
  assert.equal(slotTrigger(A, 'survey', s[4], item), 'S');
  assert.equal(slotTrigger(A, 'survey', s[3], item), 'P');
  clearAssign(prof, s[4].id);
  assert.equal(slotTrigger(A, 'survey', s[4], item), 'P');
  assert.equal(A.hp, undefined, 'a group with none of its own keeps none');
});

test('buying, selling and moving a weapon resets or carries its setting', () => {
  const s = survey(), p = newProfile(); p.credits = 1e7; p.shipId = 'survey'; p.outfit = {};
  ensureLoadout(p, s);
  p.fireGroups = defaultGroups();
  const A = p.fireGroups[0], fit = () => fittedOf(p, s);
  cycleSlot(A, 'survey', s[3], fit()[3].item); // med_s: 2
  assert.equal(slotTrigger(A, 'survey', s[3], fit()[3].item), 'S');
  buyWeapon(p, s, 'hp_med_s', 'beam:medium');
  assert.equal(slotTrigger(A, 'survey', s[3], fit()[3].item), 'P', 'a new weapon takes its group\'s default');
  buyWeapon(p, s, 'hp_large_s', 'mining:small');
  assert.equal(slotTrigger(A, 'survey', s[1], fit()[1].item), 'S', 'a mining laser: the group\'s mining default');
  cycleSlot(A, 'survey', s[1], fit()[1].item); // 2 to neither
  moveWeapon(p, s, 'hp_large_s', 'hp_large_p');
  assert.equal(slotTrigger(A, 'survey', s[0], fit()[0].item), '-', 'it takes its setting with it');
  sellWeapon(p, s, 'hp_large_p');
  assert.equal(A.hp && A.hp['survey:hp_large_p'], undefined);
});

test('the triggers fire exactly the hardpoints assigned to them, across weapon kinds, in the group selected', () => {
  const s = survey(), p = newProfile(); p.outfit = { hp: { hp_large_p: 'mining:small', hp_large_s: 'mining:small', hp_med_p: 'burst:medium', hp_med_s: 'beam:medium', hp_small_p: 'cannon:small', hp_small_s: 'multicannon:small' } };
  const fit = fittedOf(p, s), [A, B] = defaultGroups(), C = newGroup();
  const ids = (G, t) => slotsOn(G, 's', fit, t).map((f) => f.slot.id);
  assert.deepEqual(ids(A, 'P'), ['hp_med_p', 'hp_med_s', 'hp_small_p', 'hp_small_s']);
  assert.deepEqual(ids(A, 'S'), ['hp_large_p', 'hp_large_s']);
  assert.deepEqual(ids(B, 'P'), ['hp_large_p', 'hp_large_s']);
  // a mixed set: a beam and a cannon and one mining laser on the right trigger, the other mining laser and a burst laser on the left
  for (const [i, set] of [['hp_med_p', 'S'], ['hp_small_s', '-'], ['hp_large_s', 'P'], ['hp_large_p', 'S']]) {
    const f = fit.find((q) => q.slot.id === i);
    while (slotTrigger(C, 's', f.slot, f.item) !== set) cycleSlot(C, 's', f.slot, f.item);
  }
  assert.deepEqual(ids(C, 'P'), ['hp_large_s', 'hp_med_s', 'hp_small_p']);
  assert.deepEqual(ids(C, 'S'), ['hp_large_p', 'hp_med_p']);
  const all = [...ids(C, 'P'), ...ids(C, 'S')];
  assert.equal(new Set(all).size, all.length, 'none on both');
  assert.equal(all.length, 5, 'the sixth is on neither');
  assert.equal(describeSlots(C, 's', fit), '1: hardpoints 2, 4, 5 · 2: hardpoints 1, 3');
  assert.equal(describeSlots(B, 's', fit), '1: hardpoints 1, 2 · 2: nothing');
  assert.equal(describeSlots(A, 's', fit, () => true), '1: hardpoints 3, 4, 5, 6 · 2: hardpoints 1, 2');
  // utilities ride along on a trigger, not as hardpoints
  const G = newGroup(); G.chaff = 'S';
  assert.equal(describeSlots(G, 's', fit, (k) => k === 'chaff'), '1: hardpoints 3, 4, 5, 6 · 2: hardpoints 1, 2, chaff launcher');
});

test('a hardpoint with nothing on it shows as empty, has no setting, and no trigger fires it', () => {
  const s = survey(), p = newProfile(); p.outfit = { hp: { hp_med_p: 'pulse:medium', hp_med_s: null } };
  const fit = fittedOf(p, s), G = newGroup();
  const rows = menuRows(G, 's', fit, () => false, 3);
  const hp = rows.filter((r) => r.kind === 'hp');
  assert.equal(hp.length, 6);
  assert.deepEqual(hp.map((r) => r.weapon), [null, null, 'Medium pulse laser', null, null, null]);
  assert.deepEqual(hp.map((r) => r.set), [null, null, 'P', null, null, null]);
  assert.equal(rows.at(-1).kind, 'count');
  assert.deepEqual(slotsOn(G, 's', fit, 'P').map((f) => f.slot.id), ['hp_med_p']);
  assert.deepEqual(slotsOn(G, 's', fit, 'S'), []);
});

test('the menu: up and down pick a row, left, right and Enter change it, and a hardpoint with nothing on it is left alone', () => {
  const s = survey(), p = newProfile(); p.outfit = { hp: { hp_large_p: 'mining:small', hp_med_p: 'pulse:medium' } };
  const groups = defaultGroups(), env = { groups, shipId: 's', fitted: fittedOf(p, s), kit: (k) => k === 'chaff' };
  let st = { sel: 0, fg: 0 }, r;
  r = menuKey(st, 'Enter', env); assert.equal(r.did, 'set'); assert.equal(r.value, '-', 'the mining laser: 2 to neither');
  r = menuKey(r.st, 'ArrowRight', env); assert.equal(r.value, 'P'); assert.equal(r.row.weapon, 'Mining laser');
  r = menuKey(r.st, 'ArrowLeft', env); assert.equal(r.value, '-');
  r = menuKey(r.st, 'ArrowLeft', env); assert.equal(r.value, 'S');
  r = menuKey(r.st, 'ArrowDown', env); assert.equal(r.st.sel, 1);
  r = menuKey(r.st, 'Enter', env); assert.equal(r.did, 'empty', 'hardpoint 2 has nothing on it'); assert.equal(groups[0].hp && groups[0].hp['s:hp_large_s'], undefined);
  r = menuKey({ sel: 99, fg: 0 }, 'ArrowUp', env); assert.equal(r.st.sel, 6, 'kept in range (6 hardpoints, the chaff launcher, the count: 8 rows)');
  r = menuKey({ sel: 0, fg: 0 }, 'ArrowUp', env); assert.equal(r.st.sel, 0);
  // a utility row, and the count row
  r = menuKey({ sel: 6, fg: 0 }, 'Enter', env); assert.equal(r.did, 'set'); assert.equal(r.row.key, 'chaff'); assert.equal(groups[0].chaff, 'P');
  r = menuKey({ sel: 7, fg: 1 }, 'ArrowRight', env); assert.equal(r.did, 'count'); assert.equal(groups.length, 3); assert.equal(r.value, 3);
  r = menuKey({ sel: 7, fg: 2 }, 'ArrowLeft', env); assert.equal(groups.length, 2); assert.equal(r.st.fg, 1, 'the group selected stays in range');
  r = menuKey({ sel: 7, fg: 0 }, 'ArrowLeft', env); r = menuKey(r.st, 'ArrowLeft', env); assert.equal(groups.length, 1, 'down to one, not none');
  while (groups.length < FG_MAX) menuKey({ sel: 7, fg: 0 }, 'ArrowRight', env);
  assert.equal(groups.length, FG_MAX);
  assert.equal(menuKey({ sel: 7, fg: 0 }, 'ArrowRight', env).value, FG_MAX, 'ten at most');
  assert.equal(menuKey({ sel: 7, fg: 0 }, 'Enter', env).value, 1, 'Enter wraps round');
  assert.equal(menuKey({ sel: 0, fg: 0 }, 'Escape', env).did, 'back');
});

test('the bumpers cycle through the fire groups, round both ways, and the rows show the group they\'re in', () => {
  const s = survey(), p = newProfile(); p.outfit = { hp: { hp_large_p: 'mining:small', hp_med_p: 'pulse:medium' } };
  const groups = defaultGroups(); groups.push(newGroup());
  const env = { groups, shipId: 's', fitted: fittedOf(p, s), kit: () => false };
  assert.equal(stepGroup(0, 3, 1), 1); assert.equal(stepGroup(2, 3, 1), 0); assert.equal(stepGroup(0, 3, -1), 2); assert.equal(stepGroup(0, 1, 1), 0);
  let r = menuKey({ sel: 2, fg: 0 }, 'tabNext', env);
  assert.deepEqual([r.did, r.st.fg, r.st.sel], ['group', 1, 2], 'the row stays where it was');
  r = menuKey(r.st, 'tabNext', env); assert.equal(r.st.fg, 2);
  r = menuKey(r.st, 'tabNext', env); assert.equal(r.st.fg, 0, 'RB from the last goes to the first');
  r = menuKey(r.st, 'tabPrev', env); assert.equal(r.st.fg, 2, 'LB from the first goes to the last');
  // each group's rows are its own: group B has the mining laser on 1, A on 2
  const row = (fg) => menuRows(groups[fg], 's', env.fitted, () => false, 3).find((q) => q.n === 1).set;
  assert.deepEqual([row(0), row(1), row(2)], ['S', 'P', 'S']);
  // setting one in B leaves A alone
  menuKey({ sel: 0, fg: 1 }, 'Enter', env);
  assert.deepEqual([row(0), row(1)], ['S', 'S']);
});

// ───────── an older save's groups ─────────
test('an older save\'s groups are kept as they were: each combat weapon and mining laser on the trigger its group gave its kind', () => {
  const old = [{ guns: 'S', mining: 'P', chaff: 'P' }, { guns: 'P', mining: '-' }];
  const L = normalizeGroups(old);
  assert.equal(L.length, 2);
  assert.equal(L[0].hp, undefined, 'no per-hardpoint settings made up');
  const s = survey(), p = newProfile(); p.outfit = { hp: { hp_large_p: 'mining:small', hp_med_p: 'beam:medium', hp_small_s: 'cannon:small' } };
  const fit = fittedOf(p, s);
  const on = (G, t) => slotsOn(G, 'survey', fit, t).map((f) => f.slot.n);
  assert.deepEqual([on(L[0], 'P'), on(L[0], 'S')], [[1], [3, 6]]);
  assert.deepEqual([on(L[1], 'P'), on(L[1], 'S')], [[3, 6], []]);
  assert.equal(L[0].chaff, 'P', 'the utilities too');
  // hardpoint settings of a group survive a save and load; nonsense does not
  const G = newGroup(); cycleSlot(G, 'survey', s[2], weaponItem('beam:medium'));
  const back = normalizeGroups(JSON.parse(JSON.stringify([G, { guns: 'P', hp: { a: 'X', b: 'S', c: 3 } }])));
  assert.deepEqual(back[0].hp, { 'survey:hp_med_p': 'S' });
  assert.deepEqual(back[1].hp, { b: 'S' });
  assert.equal(normalizeGroups(null).length, 2);
  assert.deepEqual(normalizeGroups(null).map((G2) => [G2.guns, G2.mining]), [['P', 'S'], ['-', 'P']], 'a new career: B is the mining lasers on 1, the rest on neither');
});

test('the sizes still bound what goes where: a mining laser is small and fits all of them', () => {
  for (const sz of SIZES) assert.ok(available(FULL_STOCK, sz).some((it) => it.kind === 'mining'));
});
