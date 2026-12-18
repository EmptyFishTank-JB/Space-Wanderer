// The galaxy map's modes: one at a time, each recolors every star by one category of its own (who holds it, what it lives
// by, how it is governed and policed, what state its ruling faction is in, what kind of star it is, whether you have been there), with its own legend. Each
// category can be switched off to hide those systems, and a mode's filter can be applied to the route planner, which then
// goes round the hidden systems. Kept with the pilot's record (profile.mapMode). Pure: no DOM.
import { factionName } from '../space/ports.js';
import { GOVERNMENT_LIST, ECONOMY_LIST, SECURITY_LIST, STATE_LIST } from '../space/atlas.js';
import { spectralOf } from './galview.js';

/** The modes, in the order the picker steps through them. */
export const MAP_MODES = [
  { id: 'default', label: 'Default' },
  { id: 'allegiance', label: 'Allegiance' },
  { id: 'economy', label: 'Economy' },
  { id: 'government', label: 'Government' },
  { id: 'security', label: 'Security' },
  { id: 'state', label: 'State' },
  { id: 'class', label: 'Star class' },
  { id: 'visited', label: 'Visited' },
];
export const MODE_IDS = MAP_MODES.map((m) => m.id);

const GRAY = [120, 120, 130];
/** Each mode's categories: [{ id, label, color }], in the order the legend lists them. */
const CATS = {
  allegiance: [
    ['none', 'None', GRAY], ['independent', 'Independent', [215, 200, 70]],
    ['meridian', factionName('meridian'), [120, 200, 255]], ['lantern', factionName('lantern'), [255, 205, 110]],
    ['hale', factionName('hale'), [160, 240, 160]], ['cobalt', factionName('cobalt'), [200, 150, 255]],
  ],
  economy: ECONOMY_LIST.map((n, i) => [n, n, [GRAY, [200, 140, 60], [240, 110, 50], [175, 180, 195], [110, 200, 90], [60, 190, 170], [90, 150, 255], [230, 220, 90], [240, 130, 200], [225, 60, 60], [180, 130, 230]][i]]),
  government: GOVERNMENT_LIST.map((n, i) => [n, n, [GRAY, [170, 90, 230], [250, 250, 245], [210, 230, 60], [110, 230, 60], [40, 220, 110], [40, 215, 160], [40, 210, 220], [50, 160, 240], [60, 100, 255], [110, 70, 250], [240, 90, 150], [230, 60, 240], [235, 60, 60], [240, 130, 40], [150, 150, 155], [140, 40, 40], [50, 130, 50], [255, 60, 110]][i]]),
  security: SECURITY_LIST.map((n, i) => [n, n, [[80, 210, 120], [230, 220, 80], [240, 150, 60], GRAY, [190, 120, 240], [230, 70, 170], [240, 50, 60]][i]]),
  // the state of the system's controlling minor faction (atlas.js STATE_LIST, in its order)
  state: STATE_LIST.map((n, i) => [n, n, [GRAY, [150, 120, 90], [240, 50, 50], [190, 120, 240], [250, 170, 60], [170, 20, 60], [90, 230, 110], [60, 200, 170], [160, 160, 40], [170, 240, 40], [200, 150, 60], [90, 150, 255], [230, 220, 90], [240, 240, 250], [255, 90, 170], [110, 130, 50], [200, 80, 30], [140, 150, 170], [215, 190, 120], [255, 40, 200], [120, 230, 255], [60, 90, 230]][i]]),
  class: [
    ['O', 'O-type stars', [90, 120, 255]], ['B', 'B-type stars', [110, 150, 255]], ['A', 'A-type stars', [200, 215, 255]], ['F', 'F-type stars', [248, 247, 225]],
    ['G', 'G-type stars', [255, 230, 120]], ['K', 'K-type stars', [255, 170, 80]], ['M', 'M-type stars', [235, 80, 60]],
    ['giant', 'Giants', [255, 160, 30]], ['super', 'Supergiants', [255, 70, 190]],
    ['L', 'Brown dwarfs (L)', [170, 80, 60]], ['T', 'Methane dwarfs (T)', [160, 70, 150]],
    ['D', 'White dwarfs', [150, 230, 240]], ['N', 'Neutron stars', [100, 255, 215]], ['BH', 'Black holes', [150, 90, 230]],
  ],
  visited: [['no', 'Not visited', [235, 70, 70]], ['yes', 'Visited', [60, 215, 225]]],
};
const CAT_LISTS = Object.fromEntries(Object.entries(CATS).map(([k, v]) => [k, v.map(([id, label, color]) => ({ id, label, color }))]));

/** A mode's categories: [{ id, label, color }] (none for the default look, whose filters are the filter panel's). */
export const modeCategories = (mode) => CAT_LISTS[mode] || [];
export const modeLabel = (mode) => (MAP_MODES.find((m) => m.id === mode) || MAP_MODES[0]).label;

/** The mode's setting made whole: { mode, hidden: { mode: [category ids off] }, route: { mode: bool } }. */
export function cleanMapMode(m) {
  const out = { mode: 'default', hidden: {}, route: {} };
  if (!m || typeof m !== 'object') return out;
  if (MODE_IDS.includes(m.mode)) out.mode = m.mode;
  for (const id of Object.keys(CAT_LISTS)) {
    const ids = new Set(CAT_LISTS[id].map((c) => c.id));
    const h = m.hidden && Array.isArray(m.hidden[id]) ? m.hidden[id].filter((x) => ids.has(x)) : [];
    if (h.length) out.hidden[id] = [...new Set(h)];
  }
  if (m.route && typeof m.route === 'object') for (const id of MODE_IDS) if (m.route[id] === true) out.route[id] = true;
  return out;
}

/**
 * The category of a star in a mode: rec { id, cls, raw?, inhabited, faction, frontier? }; ctx { profileOf(rec): the
 * system's profile (asked only of settled stars), visited(id) }. Settled stars only have a government, an economy and a
 * security; the rest are None (or Unpoliced).
 */
export function categoryOf(mode, rec, ctx) {
  switch (mode) {
    case 'allegiance': return rec.inhabited ? (rec.frontier ? 'independent' : rec.faction || 'none') : 'none';
    case 'economy': return rec.inhabited ? String(ctx.profileOf(rec).economy).split(' / ')[0] : 'None';
    case 'government': return rec.inhabited ? ctx.profileOf(rec).government : 'None';
    case 'security': return rec.inhabited ? ctx.profileOf(rec).security : 'Unpoliced';
    case 'state': { if (!rec.inhabited) return 'None'; const m = ctx.profileOf(rec).minor; return (m && m[0] && m[0].state) || 'None'; } // (the controlling faction's state)
    case 'visited': return ctx.visited(rec.id) ? 'yes' : 'no';
    case 'class': {
      if (['L', 'T', 'D', 'N', 'BH'].includes(rec.cls)) return rec.cls;
      const t = spectralOf(rec);
      return t.lum === 'super' ? 'super' : t.lum === 'giant' ? 'giant' : t.letter;
    }
    default: return null;
  }
}

/** A mode's color for a category, or null. */
export function categoryColor(mode, id) {
  const c = modeCategories(mode).find((x) => x.id === id);
  return c ? c.color : null;
}

/** A star's color in the current mode ([r, g, b]), or null in the default look. */
export function modeColor(mm, rec, ctx) {
  if (mm.mode === 'default') return null;
  return categoryColor(mm.mode, categoryOf(mm.mode, rec, ctx));
}
/** Whether the mode's own filter hides a star. */
export function modeHides(mm, rec, ctx) {
  const off = mm.hidden[mm.mode];
  if (!off || !off.length) return false;
  return off.includes(categoryOf(mm.mode, rec, ctx));
}
/** Whether the mode is hiding anything. */
export const modeFiltering = (mm) => !!(mm.hidden[mm.mode] && mm.hidden[mm.mode].length);
/** Whether the mode's filter is applied to the route planner. */
export const modeAppliesToRoute = (mm) => mm.route[mm.mode] === true;

/** Show a category or hide it (on: set to; none: flip, both ways: A on a legend row hides it and shows it again). */
export function setCategory(mm, id, on) {
  const off = new Set(mm.hidden[mm.mode] || []);
  const shown = !off.has(id);
  if (on == null || !on === shown) { if (shown) off.add(id); else off.delete(id); }
  if (off.size) mm.hidden[mm.mode] = [...off]; else delete mm.hidden[mm.mode];
  return mm;
}
/** Toggle all: all shown hides all; otherwise all are shown. */
export function toggleAll(mm) {
  const cats = modeCategories(mm.mode), off = mm.hidden[mm.mode] || [];
  if (!off.length) mm.hidden[mm.mode] = cats.map((c) => c.id); else delete mm.hidden[mm.mode];
  return mm;
}
/** The picker's step: the next mode (dir 1) or the one before (-1), wrapping. */
export function stepMode(mm, dir = 1) {
  mm.mode = MODE_IDS[(MODE_IDS.indexOf(mm.mode) + dir + MODE_IDS.length) % MODE_IDS.length];
  return mm;
}

/** The mode panel's rows: { id, label, kind ('cycle' | 'button' | 'check'), group, swatch? }, for the current mode. */
export function mapModeRows(mm) {
  const rows = [{ id: 'mmMode', label: 'Mode', kind: 'cycle', group: 'MAP MODE' }];
  const cats = modeCategories(mm.mode);
  if (cats.length) {
    rows.push({ id: 'mmAll', label: 'Toggle all', kind: 'button', group: 'LEGEND' });
    for (const c of cats) rows.push({ id: `mmCat:${c.id}`, label: c.label, kind: 'check', group: 'LEGEND', cat: c.id, swatch: c.color });
  }
  rows.push({ id: 'mmRoute', label: 'Apply filter to route', kind: 'check', group: 'ROUTE' });
  return rows;
}
/**
 * Whether a panel row has several values (or a slider), so the D-pad's left and right step it: the map mode picker, the stem
 * radius, the settled mark, the population sliders. Checks and buttons are not: they are A's (left and right do nothing there).
 */
export const isValueRow = (row) => !!row && (row.kind === 'slider' || row.kind === 'cycle');
/**
 * The DISPLAY page's three radius and mark rows (the stems' reach, the settled mark's picker with its Off, the mark's reach):
 * two sliders and a picker, all value rows (left and right step them; A does nothing on them).
 */
export const VIEW_RADIUS_ROWS = {
  stem: { id: 'galStemR', label: 'Stems out to', kind: 'slider', group: 'VIEW' },
  mark: { id: 'galMarker', label: 'Settled mark', kind: 'cycle', group: 'VIEW' },
  markR: { id: 'galMarkR', label: 'Mark out to', kind: 'slider', group: 'VIEW' },
};
/** A mode row's state for the panel: { on } or { text }. */
export function mapModeRowState(mm, row) {
  if (row.id === 'mmMode') return { text: modeLabel(mm.mode) };
  if (row.id === 'mmRoute') return { on: modeAppliesToRoute(mm) };
  if (row.cat != null) return { on: !(mm.hidden[mm.mode] || []).includes(row.cat) };
  return {};
}
/** Choose a mode row (dir: ±1 steps the picker; a check flips; a button acts). Returns the setting. */
export function chooseModeRow(mm, row, dir = 0) {
  if (row.id === 'mmMode') stepMode(mm, dir || 1);
  else if (row.id === 'mmAll') toggleAll(mm);
  else if (row.id === 'mmRoute') { if (dir) mm.route[mm.mode] = dir > 0; else mm.route[mm.mode] = !mm.route[mm.mode]; if (!mm.route[mm.mode]) delete mm.route[mm.mode]; }
  else if (row.cat != null) setCategory(mm, row.cat, dir ? dir > 0 : undefined);
  return mm;
}

/** The mode in a few words for the map's header ('' in the default look with nothing hidden). */
export function modeSummary(mm) {
  if (mm.mode === 'default') return '';
  const off = (mm.hidden[mm.mode] || []).length;
  return `${modeLabel(mm.mode)} mode${off ? `, ${off} hidden` : ''}`;
}

// ───────── the DISPLAY switches kept with the record (profile.galShow) ─────────
/** The switches kept in profile.galShow (all on until switched off). The names and the lanes keep their own (galNames, the route settings' lanes). */
export const SHOW_KEYS = ['grid', 'regionNames', 'sectors', 'sectorNames', 'constellations', 'navRoute', 'prevRoute', 'missions', 'ships', 'bookmarks'];
/** Whether a DISPLAY switch is on. */
export const showOn = (p, key) => !p.galShow || p.galShow[key] !== false;
/** Set a DISPLAY switch (`on` null: the other way); returns the record. */
export function setShowKey(p, key, on) {
  p.galShow = { ...(p.galShow || {}), [key]: on == null ? !showOn(p, key) : !!on };
  return p;
}

// ───────── the visited systems kept with the record (profile.visited) ─────────
/**
 * Fill in profile.visited from whatever the record already knows, for a save made before the map kept it (and, harmlessly,
 * for any other): the systems charted (profile.carto), the one you are in, the one the career began in, the route's start
 * and the stops up to where you are, and a jump log where one is kept (profile.jumpLog: ids, or { id } records). Returns
 * the record. `know`: { current, start, route (the plotted route: { from, stops }), at (the system's id on the route) }.
 */
export function backfillVisited(p, know = {}) {
  const v = p.visited && typeof p.visited === 'object' ? p.visited : (p.visited = {});
  const add = (id) => { if (typeof id === 'string' && id) v[id] = 1; };
  Object.keys(p.carto || {}).forEach(add);
  add(know.current); add(know.start);
  for (const e of Array.isArray(p.jumpLog) ? p.jumpLog : []) add(e && typeof e === 'object' ? e.id : e);
  const R = know.route;
  if (R) {
    if (R.from) add(R.from.id);
    const stops = R.stops || [], i = stops.findIndex((x) => x.id === know.current);
    for (let k = 0; k <= i; k++) add(stops[k].id);
  }
  return p;
}
