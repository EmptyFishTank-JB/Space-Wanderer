// Fire groups, as Elite's: up to ten, lettered A to J. In each, every hardpoint (and each utility the ship has fitted
// to launch: the heat sink launcher, the chaff launcher, the shield cell bank, the ECM) goes on 1 (the primary trigger:
// the right trigger, the mouse's left button), 2 (the secondary: the left trigger) or neither ('-'). A weapon fires while
// its trigger's held, whatever it is (a pulse laser, a beam, a kinetic gun, a mining laser: they're all hardpoints); a
// utility goes off once, as its trigger goes down.
// A hardpoint's own setting is kept per ship in the group (hp: { 'ship id:hardpoint id': 'P' | 'S' | '-' }). Every group
// starts clear: a new ship, a bought one, a new weapon, all on '-' until the player sets them. An older save's groups
// had a setting for the weapons as a class (`guns`) and the mining laser (`mining`): adoptLegacy turns those into a
// setting for each hardpoint of each ship the save has, once, so what a player set up is kept.
// Kept with the career (profile.fireGroups). Pure: no DOM.

export const FG_MAX = 10;
export const FG_LETTERS = 'ABCDEFGHIJ';
/** What a group can put on a trigger: [key, name]. The weapons first (they fire while held), then the utilities. */
export const FG_ITEMS = [['guns', 'Weapons'], ['mining', 'Mining laser'], ['heatsink', 'Heat sink launcher'], ['chaff', 'Chaff launcher'], ['cells', 'Shield cell bank'], ['ecm', 'ECM']];
export const FG_KIT = ['heatsink', 'chaff', 'cells', 'ecm'];
/** How each setting reads. */
export const FG_TRIGGER = { P: '1 (right trigger)', S: '2 (left trigger)', '-': 'none' };
const ORDER = ['P', 'S', '-'];

const blank = () => Object.fromEntries(FG_ITEMS.map(([k]) => [k, '-']));
/** A new group: clear, every hardpoint and utility on neither trigger. */
export const newGroup = () => blank();
/** A new career's: groups A and B, both clear. */
export const defaultGroups = () => [newGroup(), newGroup()];

/**
 * A saved list made whole: one to ten groups, each with every item set (an older save's groups had only the weapons, and
 * none had a setting for each hardpoint: its group's default for its kind stands in, so they fire as they always did).
 */
export function normalizeGroups(list) {
  const src = Array.isArray(list) && list.length ? list.slice(0, FG_MAX) : defaultGroups();
  return src.map((G) => {
    const out = blank();
    for (const [k] of FG_ITEMS) if (G && ORDER.includes(G[k])) out[k] = G[k];
    const hp = G && G.hp && typeof G.hp === 'object' ? Object.entries(G.hp).filter(([k, v]) => typeof k === 'string' && ORDER.includes(v)) : [];
    if (hp.length) out.hp = Object.fromEntries(hp);
    return out;
  });
}

// ───────── each hardpoint on a trigger ─────────
const hpKey = (shipId, slotId) => `${shipId || 'ship'}:${slotId}`;
/** Where a hardpoint stands in a group: its own setting, else '-' (or, for an older save not yet adopted, its class's setting); null where it holds nothing (item: the weapon, loadout.js weaponItem, or null). */
export function slotTrigger(G, shipId, slot, item) {
  if (!G || !slot || !item) return null;
  const own = G.hp && G.hp[hpKey(shipId, slot.id)];
  return ORDER.includes(own) ? own : (item.cls === 'mining' ? G.mining : G.guns) || '-';
}
/** A hardpoint on to the next setting round (1, 2, neither), or back. Returns its new setting; null (and nothing changes) where it holds nothing. */
export function cycleSlot(G, shipId, slot, item, d = 1) {
  const cur = slotTrigger(G, shipId, slot, item);
  if (!cur) return null;
  const next = ORDER[(ORDER.indexOf(cur) + (d < 0 ? ORDER.length - 1 : 1)) % ORDER.length];
  (G.hp || (G.hp = {}))[hpKey(shipId, slot.id)] = next;
  return next;
}
/** The hardpoints on a trigger ('P' or 'S') in a group: [{ slot, item }] of `fitted` ([{ slot, item }] for every hardpoint, item null where it's empty). */
export const slotsOn = (G, shipId, fitted, t) => fitted.filter((f) => f.item && slotTrigger(G, shipId, f.slot, f.item) === t);
/** A hardpoint whose weapon was changed, sold or moved goes back to its group's default (a record has the ship it's the career's flown one). */
export function clearAssign(profile, slotId) {
  const key = hpKey(profile.shipId, slotId);
  for (const G of Array.isArray(profile.fireGroups) ? profile.fireGroups : []) if (G && G.hp) { delete G.hp[key]; if (!Object.keys(G.hp).length) delete G.hp; }
}
/** A weapon moved from one hardpoint to another takes its setting with it, in every group. */
export function moveAssign(profile, fromId, toId) {
  const a = hpKey(profile.shipId, fromId), b = hpKey(profile.shipId, toId);
  for (const G of Array.isArray(profile.fireGroups) ? profile.fireGroups : []) {
    if (!G || !G.hp) continue;
    delete G.hp[b];
    if (a in G.hp) { G.hp[b] = G.hp[a]; delete G.hp[a]; }
    if (!Object.keys(G.hp).length) delete G.hp;
  }
}

/** Groups to n (1..10): new ones added as newGroup's, the last ones dropped. Returns the list (changed in place). */
export function setGroupCount(groups, n) {
  n = Math.max(1, Math.min(FG_MAX, Math.round(n)));
  while (groups.length < n) groups.push(newGroup());
  groups.length = n;
  return groups;
}

/** An item in a group to the next setting round (1, 2, neither), or back. Returns its new setting. */
export function cycleItem(G, item, d = 1) {
  const i = ORDER.indexOf(G[item] || '-');
  return (G[item] = ORDER[(i + (d < 0 ? ORDER.length - 1 : 1)) % ORDER.length]);
}

/** The weapon a trigger ('P' or 'S') fires in a group: 0 the weapons, 1 the mining laser, null neither (the weapons first, where both are on it). */
export const weaponOn = (G, t) => (!G ? null : G.guns === t ? 0 : G.mining === t ? 1 : null);
/** The utilities a trigger sets off in a group, as the ship's commands name them ('heatsink', 'chaff', 'cell', 'ecm'). */
export const kitOn = (G, t) => (!G ? [] : FG_KIT.filter((k) => G[k] === t).map((k) => (k === 'cells' ? 'cell' : k)));

/** What's on each trigger, in words: "1: weapons, chaff · 2: mining laser". `fitted(key)` leaves out what isn't. */
export function describeGroup(G, fitted = () => true) {
  const on = (t) => FG_ITEMS.filter(([k]) => G[k] === t && fitted(k)).map(([, n]) => n.toLowerCase()).join(', ') || 'nothing';
  return `1: ${on('P')} · 2: ${on('S')}`;
}
/** The same by hardpoint, as the flight reads it out: "1: hardpoints 1, 2, 3, chaff · 2: hardpoint 4". `fitted`: as slotsOn's; `kit(key)`: whether a utility's fitted. */
export function describeSlots(G, shipId, fitted, kit = () => true) {
  const on = (t) => {
    const hp = slotsOn(G, shipId, fitted, t).map((f) => f.slot.n), ut = FG_KIT.filter((k) => G[k] === t && kit(k)).map((k) => FG_ITEMS.find((x) => x[0] === k)[1].toLowerCase());
    return [hp.length ? `hardpoint${hp.length > 1 ? 's' : ''} ${hp.join(', ')}` : null, ...ut].filter(Boolean).join(', ') || 'nothing';
  };
  return `1: ${on('P')} · 2: ${on('S')}`;
}

// ───────── the fire groups menu (the ship panel's), as a state machine ─────────
/** A group a step on or back round n (the bumpers; the flight's own button). */
export const stepGroup = (i, n, d) => (((i + d) % n) + n) % n;
/**
 * The menu's rows for the group G: a row for every hardpoint (fitted: [{ slot, item }], item null where it's empty; an empty one has
 * no setting), then each utility fitted (kit(key)), then the count of groups (count, FG_MAX).
 */
export function menuRows(G, shipId, fitted, kit = () => true, count = 1) {
  return [
    ...fitted.map(({ slot, item }) => ({ kind: 'hp', n: slot.n, id: slot.id, size: slot.size, where: slot.where || '', weapon: item ? item.name : null, set: slotTrigger(G, shipId, slot, item) })),
    ...FG_KIT.filter((k) => kit(k)).map((k) => ({ kind: 'kit', key: k, name: FG_ITEMS.find((x) => x[0] === k)[1], set: G[k] || '-' })),
    { kind: 'count', count, max: FG_MAX },
  ];
}
/**
 * A key in the menu. st: { sel (the row), fg (the group) }; env: { groups (the list, changed in place), shipId, fitted, kit }. Up and
 * down pick a row; left, right and Enter change it (a hardpoint or a utility: 1, 2, neither; the count row: add or remove a group,
 * Enter adding one and wrapping at the most); the bumpers (tabPrev, tabNext) another group; Escape goes back. Returns { st, did, row, value }:
 * did is 'group', 'row', 'set' (value: the new setting), 'empty' (a hardpoint with nothing on it: nothing changes), 'count', 'back' or null.
 */
export function menuKey(st, k, env) {
  const out = { st: { sel: st.sel || 0, fg: st.fg || 0 }, did: null, row: null, value: null }, groups = env.groups;
  out.st.fg = Math.min(out.st.fg, groups.length - 1);
  const rows = menuRows(groups[out.st.fg], env.shipId, env.fitted, env.kit, groups.length);
  out.st.sel = Math.max(0, Math.min(rows.length - 1, out.st.sel));
  const row = rows[out.st.sel];
  if (k === 'tabNext' || k === 'tabPrev') { out.st.fg = stepGroup(out.st.fg, groups.length, k === 'tabNext' ? 1 : -1); out.did = 'group'; return out; }
  if (k === 'ArrowUp' || k === 'ArrowDown') { out.st.sel = Math.max(0, Math.min(rows.length - 1, out.st.sel + (k === 'ArrowUp' ? -1 : 1))); out.did = 'row'; return out; }
  if (k === 'Escape') { out.did = 'back'; return out; }
  if (k !== 'ArrowLeft' && k !== 'ArrowRight' && k !== 'Enter') return out;
  const d = k === 'ArrowLeft' ? -1 : 1;
  out.row = row;
  if (row.kind === 'count') { setGroupCount(groups, k === 'Enter' ? (groups.length % FG_MAX) + 1 : groups.length + d); out.st.fg = Math.min(out.st.fg, groups.length - 1); out.did = 'count'; out.value = groups.length; }
  else if (row.kind === 'kit') { out.value = cycleItem(groups[out.st.fg], row.key, d); out.did = 'set'; }
  else {
    const f = env.fitted.find((q) => q.slot.id === row.id), v = f && f.item ? cycleSlot(groups[out.st.fg], env.shipId, f.slot, f.item, d) : null;
    if (v) { out.value = v; out.did = 'set'; } else out.did = 'empty';
  }
  return out;
}

/** Whether a list of groups still has the older, class-wide settings for the weapons or the mining laser. */
export const hasLegacy = (groups) => groups.some((G) => G && (G.guns !== '-' || G.mining !== '-'));
/**
 * An older save's class-wide settings made over for one ship: each fitted hardpoint gets the trigger its group gave its kind
 * (fitted: [{ slot, item }]). Call it for every ship, then clearLegacy. Returns whether it set anything.
 */
export function adoptLegacy(groups, shipId, fitted) {
  let n = 0;
  for (const G of groups) for (const { slot, item } of fitted) {
    if (!item) continue;
    const t = item.cls === 'mining' ? G.mining : G.guns;
    if (t && t !== '-') { (G.hp || (G.hp = {}))[hpKey(shipId, slot.id)] = t; n++; }
  }
  return n > 0;
}
/** The class-wide settings dropped, once every ship has adopted them. */
export function clearLegacy(groups) { for (const G of groups) { G.guns = '-'; G.mining = '-'; } }
