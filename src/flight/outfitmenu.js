// The outfitting menu as folders. The top level lists the categories (the hardpoints, the utilities, the mounts, the
// shield, the capacitor, the fuel scoop, the pressure hull, and what's yours rather than the ship's); opening the
// hardpoints lists each with its size, where it is and what's on it; picking one lists the weapons the station has
// that fit it (price, numbers, what the old one fetches in trade-in), with sell, and a move to another free hardpoint it
// fits. The utilities work the same, a mount at a time. Back goes up a level. This is the model, and it's pure: the
// level's rows for what's fitted and what the port has (levelOf), a step through it from a key (outfitNav: 'up', 'down',
// 'back', 'choose'), and what a chosen row does (outfitDo). The services panel draws it (panels.js) and the controller,
// the keys and the mouse all come here as the same four keys. Pure: no DOM.
import { OUTFIT, SLOT_NAMES, fit } from './career.js';
import { PARLEY } from '../aliens/tongue.js';
import { footRows, newKit } from '../walk/fight.js';
import { weaponItem, fitOf, available, tradeIn, statLine, slotName, moveTargets, buyWeapon, sellWeapon, moveWeapon, moveUtility, sizeFits } from './loadout.js';

const GREEN = [150, 240, 190], AMBER = [240, 200, 120], DIM = [110, 150, 130], WHITE = [225, 235, 230], RED = [255, 110, 90];
const cr = (n) => `${Math.round(n).toLocaleString('en-US')} CR`;
/** The ship-wide choices that aren't guns or utilities, each its own folder of options, in the order they're listed. */
export const SLOT_FOLDERS = ['mount', 'shield', 'power', 'scoop', 'pressure'];
const FOLDER_NAMES = { mount: 'MOUNTS', shield: 'SHIELD', power: 'CAPACITOR', scoop: 'FUEL SCOOP', pressure: 'PRESSURE HULL' };

/** Where you start: the top, nothing opened. */
export const newNav = () => ({ path: [], stack: [] });
const back = () => ({ kind: 'back', label: '< BACK', right: '', text: '', col: DIM, enabled: true });

/**
 * The rows of a level. ctx: { profile, slots (loadout.js slotsOf), stock (loadout.js stockAt), mounts (utility mounts), foot (the
 * on-foot rows, from walk/fight.js, if the personal folder's wanted) }. level: a path entry: undefined for the top, 'hp',
 * 'hp/<hardpoint id>', 'util', 'util/<n>', 'slot/<name>', 'personal'. Returns { title (the crumbs' last), rows }; each row:
 * { kind: 'folder' (go: the level it opens) | 'action' (act: what it does) | 'info' | 'back', label, right, text (what to
 * show under the list while it's picked), col, enabled, why (when it isn't) }.
 */
export function levelOf(ctx, level) {
  const { profile, slots, stock, mounts = 4 } = ctx, outfit = profile.outfit || {}, fitted = fitOf(outfit, slots), credits = profile.credits ?? 0;
  const rows = [];
  if (!level) {
    const n = slots.filter((s) => fitted[s.id]).length;
    rows.push({ kind: 'folder', go: 'hp', label: 'HARDPOINTS', right: `${n}/${slots.length} FITTED`, text: 'The weapons, a hardpoint at a time: each its own size, each holds a weapon of its own, or its size or smaller.', col: WHITE, enabled: true });
    let u = 0;
    for (let i = 1; i <= mounts; i++) if (outfit[`util${i}`] && outfit[`util${i}`] !== 'none') u++;
    rows.push({ kind: 'folder', go: 'util', label: 'UTILITIES', right: `${u}/${mounts} FITTED`, text: 'The utility mounts, a mount at a time: heat sinks, chaff, shield cells, an ECM.', col: WHITE, enabled: true });
    for (const s of SLOT_FOLDERS) {
      const cur = OUTFIT[s].find((o) => o.id === outfit[s]) || OUTFIT[s][0];
      rows.push({ kind: 'folder', go: `slot/${s}`, label: FOLDER_NAMES[s], right: cur.name.toUpperCase(), text: `${SLOT_NAMES[s]}: ${cur.text}`, col: WHITE, enabled: true });
    }
    rows.push({ kind: 'folder', go: 'personal', label: 'PERSONAL AND ON FOOT', right: '', text: 'What\'s yours rather than the ship\'s: the translator, and what you carry on foot for a job inside.', col: WHITE, enabled: true });
    return { title: 'OUTFIT', rows };
  }
  rows.push(back());
  // ── the hardpoints ──
  if (level === 'hp') {
    for (const s of slots) {
      const it = weaponItem(fitted[s.id]);
      rows.push({ kind: 'folder', go: `hp/${s.id}`, label: slotName(s).toUpperCase(), right: it ? it.name.toUpperCase() : 'EMPTY', text: it ? `${it.name}. ${statLine(it)}. ${it.text}` : `Nothing fitted. A ${s.size} hardpoint takes a weapon of its size or smaller.`, col: it ? GREEN : DIM, enabled: true });
    }
    return { title: 'HARDPOINTS', rows };
  }
  if (level.startsWith('hp/')) {
    const s = slots.find((q) => q.id === level.slice(3));
    if (!s) return { title: 'HARDPOINT', rows };
    const cur = weaponItem(fitted[s.id]);
    // what the station has that fits, the one fitted marked; then, for what's on it, the moves and the sale (never the first thing under the cursor)
    for (const it of available(stock, s.size, s.miningOnly)) {
      const isCur = cur && cur.id === it.id, net = it.price - tradeIn(cur), afford = credits >= net;
      const price = it.price ? cr(it.price) : 'STOCK';
      rows.push({
        kind: 'action', act: { type: 'buy', slot: s.id, item: it.id }, label: it.name.toUpperCase(), cur: !!isCur,
        right: isCur ? 'FITTED' : net < 0 ? `+${cr(-net)}` : net === 0 ? 'FREE' : cr(net), col: isCur ? GREEN : afford ? WHITE : RED, enabled: !isCur && afford,
        why: isCur ? 'Already fitted' : 'Not enough credits',
        text: `${statLine(it)}. PRICE ${price}${cur ? ` · TRADE-IN ${cr(tradeIn(cur))} · ${net < 0 ? 'BACK' : 'NET'} ${cr(Math.abs(net))}` : ''}. ${it.text}`,
      });
    }
    if (cur) {
      for (const t of moveTargets(profile, slots, s.id)) {
        rows.push({ kind: 'action', act: { type: 'move', from: s.id, to: t.id, up: true }, label: `MOVE TO ${slotName(t).toUpperCase()}`, right: 'FREE', text: `Moves the ${cur.name.toLowerCase()} to the free ${t.size} hardpoint, ${t.where || 'the other'}. No charge.`, col: WHITE, enabled: true });
      }
      const back$ = tradeIn(cur);
      rows.push({ kind: 'action', act: { type: 'sell', slot: s.id }, label: `SELL ${cur.name.toUpperCase()}`, right: back$ ? `+${cr(back$)}` : 'NO REFUND', text: `${statLine(cur)}. Taken off for ${back$ ? cr(back$) : 'nothing: the pulse laser is standard issue'}.`, col: AMBER, enabled: true });
    }
    return { title: slotName(s).toUpperCase(), rows };
  }
  // ── the utilities ──
  if (level === 'util') {
    for (let i = 1; i <= mounts; i++) {
      const cur = OUTFIT[`util${i}`].find((o) => o.id === outfit[`util${i}`]) || OUTFIT.util1[0], none = cur.id === 'none';
      rows.push({ kind: 'folder', go: `util/${i}`, label: `UTILITY MOUNT ${i}`, right: none ? 'EMPTY' : cur.name.toUpperCase(), text: none ? 'Nothing fitted.' : cur.text, col: none ? DIM : GREEN, enabled: true });
    }
    return { title: 'UTILITIES', rows };
  }
  if (level.startsWith('util/')) {
    const i = +level.slice(5), slot = `util${i}`, opts = OUTFIT[slot] || [], cur = opts.find((o) => o.id === outfit[slot]) || opts[0];
    for (const o of opts) {
      if (o.id === 'none') continue;
      const isCur = cur && cur.id === o.id, net = o.price - Math.round((cur ? cur.price : 0) / 2), afford = credits >= net;
      rows.push({
        kind: 'action', act: { type: 'fit', slot, id: o.id }, label: o.name.toUpperCase(), cur: !!isCur, right: isCur ? 'FITTED' : net < 0 ? `+${cr(-net)}` : cr(net),
        col: isCur ? GREEN : afford ? WHITE : RED, enabled: !isCur && afford, why: isCur ? 'Already fitted' : 'Not enough credits',
        text: `PRICE ${cr(o.price)}${cur && cur.id !== 'none' ? ` · TRADE-IN ${cr(Math.round(cur.price / 2))}` : ''}. ${o.text}`,
      });
    }
    if (cur && cur.id !== 'none') {
      for (let j = 1; j <= mounts; j++) {
        const o = outfit[`util${j}`];
        if (j !== i && (!o || o === 'none')) rows.push({ kind: 'action', act: { type: 'moveUtil', from: i, to: j, up: true }, label: `MOVE TO UTILITY MOUNT ${j}`, right: 'FREE', text: `Moves the ${cur.name.toLowerCase()} to the empty mount ${j}. No charge.`, col: WHITE, enabled: true });
      }
      const b = Math.round(cur.price / 2);
      rows.push({ kind: 'action', act: { type: 'fit', slot, id: 'none' }, label: `SELL ${cur.name.toUpperCase()}`, right: `+${cr(b)}`, text: `Takes it off the mount for ${cr(b)} (half its price).`, col: AMBER, enabled: true });
    }
    return { title: `UTILITY MOUNT ${i}`, rows };
  }
  // ── the ship-wide choices ──
  if (level.startsWith('slot/')) {
    const slot = level.slice(5), opts = OUTFIT[slot] || [], cur = opts.find((o) => o.id === outfit[slot]) || opts[0];
    for (const o of opts) {
      const isCur = cur.id === o.id, net = o.price - Math.round(cur.price / 2), afford = credits >= net;
      rows.push({
        kind: 'action', act: { type: 'fit', slot, id: o.id }, label: o.name.toUpperCase(), cur: isCur, right: isCur ? 'FITTED' : o.price ? (net < 0 ? `+${cr(-net)}` : cr(net)) : 'STOCK',
        col: isCur ? GREEN : afford ? WHITE : RED, enabled: !isCur && afford, why: isCur ? 'Already fitted' : 'Not enough credits', text: o.text,
      });
    }
    return { title: FOLDER_NAMES[slot] || (SLOT_NAMES[slot] || slot).toUpperCase(), rows };
  }
  // ── what's yours ──
  if (level === 'personal') {
    const items = [{ slot: 'personal', ...PARLEY, fitted: !!profile.translator, personal: true }, ...footRows(profile.kit || newKit())];
    for (const it of items) {
      const own = it.fitted;
      rows.push({
        kind: 'action', act: { type: it.foot ? 'foot' : 'personal', row: it }, label: `${(it.slotName || SLOT_NAMES[it.slot] || 'Personal').toUpperCase()}: ${it.name.toUpperCase()}`,
        right: own ? (it.personal || it.foot ? (it.foot && it.foot.kind === 'ammo' ? 'FULL' : 'OWNED') : 'FITTED') : `${it.price ? cr(it.price) : 'STOCK'}${it.count != null ? ` · ${it.count}` : ''}`,
        col: own ? GREEN : WHITE, enabled: true, text: it.text || '',
      });
    }
    return { title: 'PERSONAL AND ON FOOT', rows };
  }
  return { title: '', rows };
}

/** Where the selection starts when a level's opened: on what's fitted, if it's listed, else its first row, not the way back. */
export const firstSel = (rows) => { const i = rows.findIndex((r) => r.cur); return i > 0 ? i : rows.length > 1 ? 1 : 0; };
/** The crumbs for a nav: "OUTFIT > HARDPOINTS > 2 MEDIUM, PORT WING". */
export function crumbs(ctx, nav) {
  const out = ['OUTFIT'];
  nav.path.forEach((p) => out.push(levelOf(ctx, p).title));
  return out.join(' > ');
}
/** The level a nav's at. */
export const current = (ctx, nav) => levelOf(ctx, nav.path[nav.path.length - 1]);

/**
 * A step through the menu. key: 'up', 'down', 'back' (B, the left arrow, Escape), 'choose' (A, Enter). sel: the picked row. Returns
 * { nav, sel, act (a row chosen that does something: hand it to outfitDo), note (why it can't), exit (back out of the
 * top: the services menu takes over) }.
 */
export function outfitNav(nav, key, ctx, sel = 0) {
  const lv = current(ctx, nav), n = lv.rows.length;
  sel = Math.max(0, Math.min(n - 1, sel));
  const pop = () => {
    if (!nav.path.length) return { nav, sel, exit: true };
    const path = nav.path.slice(0, -1), stack = nav.stack.slice(0, -1);
    return { nav: { path, stack }, sel: nav.stack[nav.stack.length - 1] ?? 0 };
  };
  if (key === 'up') return { nav, sel: Math.max(0, sel - 1) };
  if (key === 'down') return { nav, sel: Math.min(n - 1, sel + 1) };
  if (key === 'back') return pop();
  if (key === 'choose') {
    const row = lv.rows[sel];
    if (!row) return { nav, sel };
    if (row.kind === 'back') return pop();
    if (row.kind === 'folder') {
      const next = { path: [...nav.path, row.go], stack: [...nav.stack, sel] };
      return { nav: next, sel: firstSel(levelOf(ctx, row.go).rows) };
    }
    if (row.kind === 'action') return row.enabled ? { nav, sel, act: row.act } : { nav, sel, note: row.why || 'Not now' };
  }
  return { nav, sel };
}

/**
 * What a chosen row does, to the record (profile: credits and outfit): the message. ctx as levelOf's (the ship's
 * slots, the port's stock). The personal and on-foot rows are done by the game itself (they're the player's, not the ship's:
 * pass act.type 'personal' or 'foot' on to it).
 */
export function outfitDo(act, ctx) {
  const { profile, slots, stock, mounts = 4 } = ctx;
  if (act.type === 'buy') return buyWeapon(profile, slots, act.slot, act.item, stock);
  if (act.type === 'sell') return sellWeapon(profile, slots, act.slot);
  if (act.type === 'move') return moveWeapon(profile, slots, act.from, act.to);
  if (act.type === 'moveUtil') return moveUtility(profile, act.from, act.to, mounts);
  if (act.type === 'fit') {
    // a utility taken off (the 'nothing' option): sold, for half its price
    const was = (OUTFIT[act.slot] || []).find((o) => o.id === (profile.outfit || {})[act.slot]);
    const msg = fit(profile, act.slot, act.id);
    return act.id === 'none' && was && was.id !== 'none' && msg.startsWith('Fitted') ? `Sold: ${was.name}, ${Math.round(was.price / 2).toLocaleString('en-US')} cr back` : msg;
  }
  return null;
}
/** After a move, the level to leave (the weapon is no longer on this hardpoint): the nav one level up. */
export const afterAct = (nav, act, sel) => (act && act.up && nav.path.length ? { nav: { path: nav.path.slice(0, -1), stack: nav.stack.slice(0, -1) }, sel: nav.stack[nav.stack.length - 1] ?? 0 } : { nav, sel });
export { sizeFits };
