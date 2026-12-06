// Fire groups, as Elite's: up to ten, lettered A to J. In each, everything the ship has fitted to fire or launch goes
// on 1 (the primary trigger: the right trigger, the mouse's left button), 2 (the secondary: the left trigger) or
// neither: the weapons, the mining laser, and the utilities (the heat sink launcher, the chaff launcher, the shield
// cell bank, the ECM). A weapon fires while its trigger's held; a utility goes off once, as its trigger goes down.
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
/** A new group: the weapons on 1, the mining laser on 2, the utilities on neither. */
export const newGroup = () => ({ ...blank(), guns: 'P', mining: 'S' });
/** As they first were: A the weapons on 1 and the mining laser on 2; B the other way round. */
export const defaultGroups = () => [newGroup(), { ...blank(), guns: 'S', mining: 'P' }];

/** A saved list made whole: one to ten groups, each with every item set (an older save's groups had only the weapons). */
export function normalizeGroups(list) {
  const src = Array.isArray(list) && list.length ? list.slice(0, FG_MAX) : defaultGroups();
  return src.map((G) => { const out = blank(); for (const [k] of FG_ITEMS) if (G && ORDER.includes(G[k])) out[k] = G[k]; return out; });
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
