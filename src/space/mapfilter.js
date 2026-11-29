// The galaxy map's filters: which stars it shows. Each kind of star can be
// shown or not; inhabited and uninhabited systems, and each allegiance; only
// those with a station, fuel to scoop or in jump range; and a population
// range, set on two sliders stepping by powers of ten. Kept with the pilot's
// record. Pure: no DOM.

/** The star classes, in the order the panel lists them. */
export const STAR_CLASSES = ['O', 'B', 'A', 'F', 'G', 'K', 'M', 'L', 'T', 'D', 'N', 'BH'];
export const FACTIONS = ['meridian', 'lantern', 'hale', 'cobalt'];
/** The population sliders' stops: none, then a thousand to a hundred billion, then no limit. */
export const POP_STEPS = [0, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, Infinity];

/** Everything shown. */
export function defaultFilter() {
  return {
    cls: Object.fromEntries(STAR_CLASSES.map((c) => [c, true])),
    inhabited: true, uninhabited: true,
    faction: Object.fromEntries(FACTIONS.map((f) => [f, true])),
    station: false, scoop: false, reach: false,
    popMin: 0, popMax: POP_STEPS.length - 1, // indices into POP_STEPS
  };
}
/** A saved filter made whole again (an older or damaged one filled from the default). */
export function cleanFilter(f) {
  const d = defaultFilter();
  if (!f || typeof f !== 'object') return d;
  const out = { ...d, ...f, cls: { ...d.cls, ...(f.cls || {}) }, faction: { ...d.faction, ...(f.faction || {}) } };
  const idx = (v, def) => (Number.isInteger(v) && v >= 0 && v < POP_STEPS.length ? v : def);
  out.popMin = idx(out.popMin, 0); out.popMax = idx(out.popMax, POP_STEPS.length - 1);
  if (out.popMin > out.popMax) out.popMin = out.popMax;
  return out;
}

/** Whether the population sliders are doing anything. */
export const popActive = (f) => f.popMin > 0 || f.popMax < POP_STEPS.length - 1;
/** Whether anything is filtered out at all. */
export function isFiltering(f) {
  return STAR_CLASSES.some((c) => !f.cls[c]) || !f.inhabited || !f.uninhabited || FACTIONS.some((x) => !f.faction[x]) || f.station || f.scoop || f.reach || popActive(f);
}

/**
 * Whether the map shows a star. s: { cls, inhabited, faction, station, scoop, reach };
 * pop(s): its population, asked for only when the sliders are set.
 */
export function passes(f, s, pop) {
  if (f.cls[s.cls] === false) return false;
  if (s.inhabited ? !f.inhabited : !f.uninhabited) return false;
  if (s.inhabited && s.faction && f.faction[s.faction] === false) return false;
  if ((f.station && !s.station) || (f.scoop && !s.scoop) || (f.reach && !s.reach)) return false;
  if (popActive(f)) {
    const n = s.inhabited ? pop(s) : 0;
    if (n < POP_STEPS[f.popMin] || n > POP_STEPS[f.popMax]) return false;
  }
  return true;
}

/** A slider's stop as it's written: ANY, NONE, 1 THOUSAND, 10 MILLION, NO LIMIT. */
export function popLabel(i, isMax = false) {
  const v = POP_STEPS[i];
  if (v === Infinity) return 'no limit';
  if (v === 0) return isMax ? 'none' : 'any';
  if (v < 1e6) return `${v / 1e3} thousand`;
  if (v < 1e9) return `${v / 1e6} million`;
  return `${v / 1e9} billion`;
}

/**
 * The panel's rows: { id, label, kind ('check' | 'slider' | 'button'), group, cls?, faction? }.
 * labels: { cls: { O: 'blue giant', ... }, faction: { meridian: 'Meridian ...', ... } }.
 */
export function filterRows(labels = {}) {
  const rows = [];
  for (const c of STAR_CLASSES) rows.push({ id: `cls:${c}`, label: `${c} ${(labels.cls && labels.cls[c]) || ''}`.trim(), kind: 'check', group: 'STARS', cls: c });
  rows.push({ id: 'popMin', label: 'At least', kind: 'slider', group: 'POPULATION' }, { id: 'popMax', label: 'At most', kind: 'slider', group: 'POPULATION' });
  rows.push({ id: 'inhabited', label: 'Inhabited', kind: 'check', group: 'SYSTEMS' }, { id: 'uninhabited', label: 'Uninhabited', kind: 'check', group: 'SYSTEMS' });
  for (const x of FACTIONS) rows.push({ id: `fac:${x}`, label: (labels.faction && labels.faction[x]) || x, kind: 'check', group: 'ALLEGIANCE', faction: x });
  rows.push({ id: 'station', label: 'Only with a station', kind: 'check', group: 'ONLY' }, { id: 'scoop', label: 'Only with fuel to scoop', kind: 'check', group: 'ONLY' }, { id: 'reach', label: 'Only in jump range', kind: 'check', group: 'ONLY' });
  rows.push({ id: 'starsOnly', label: 'All stars, nothing else', kind: 'button', group: 'QUICK' }, { id: 'reset', label: 'Show everything', kind: 'button', group: 'QUICK' });
  return rows;
}

/** A row's state for the panel: { on } for a check, { text } for a slider. */
export function rowState(f, row) {
  if (row.kind === 'check') return { on: row.cls ? f.cls[row.cls] !== false : row.faction ? f.faction[row.faction] !== false : !!f[row.id] };
  if (row.kind === 'slider') return { text: popLabel(f[row.id], row.id === 'popMax'), at: f[row.id] / (POP_STEPS.length - 1) };
  return {};
}

/** Choose a row: a check flips, a button acts; a slider steps up. Returns the filter (changed in place). */
export function toggleRow(f, row) {
  if (row.kind === 'slider') return stepRow(f, row, 1);
  if (row.cls) f.cls[row.cls] = f.cls[row.cls] === false;
  else if (row.faction) f.faction[row.faction] = f.faction[row.faction] === false;
  else if (row.id === 'reset') Object.assign(f, defaultFilter());
  else if (row.id === 'starsOnly') { const d = defaultFilter(); Object.assign(f, { ...d, cls: f.cls }); } // keeps the star kinds, clears the rest
  else f[row.id] = !f[row.id];
  return f;
}
/** Move a slider one stop (dir ±1); the two can't cross. A check row: left turns it off, right on. */
export function stepRow(f, row, dir) {
  if (row.kind === 'slider') {
    const top = POP_STEPS.length - 1;
    f[row.id] = Math.max(0, Math.min(top, f[row.id] + dir));
    if (row.id === 'popMin' && f.popMin > f.popMax) f.popMax = f.popMin;
    if (row.id === 'popMax' && f.popMax < f.popMin) f.popMin = f.popMax;
  } else if (row.kind === 'check') {
    const on = dir > 0;
    if (row.cls) f.cls[row.cls] = on; else if (row.faction) f.faction[row.faction] = on; else f[row.id] = on;
  }
  return f;
}

/** What the filter leaves out, in a few words for the map's header ('' when it shows everything). */
export function filterSummary(f) {
  if (!isFiltering(f)) return '';
  const parts = [];
  const off = STAR_CLASSES.filter((c) => f.cls[c] === false);
  if (off.length) parts.push(off.length > STAR_CLASSES.length / 2 ? `${STAR_CLASSES.filter((c) => f.cls[c] !== false).join(' ') || 'no'} stars` : `no ${off.join(' ')}`);
  if (!f.inhabited) parts.push('uninhabited');
  if (!f.uninhabited) parts.push('inhabited');
  if (popActive(f)) parts.push(`pop ${popLabel(f.popMin)} to ${popLabel(f.popMax, true)}`);
  const foff = FACTIONS.filter((x) => f.faction[x] === false).length;
  if (foff) parts.push(`${FACTIONS.length - foff} of ${FACTIONS.length} allegiances`);
  if (f.station) parts.push('station');
  if (f.scoop) parts.push('scoopable');
  if (f.reach) parts.push('in range');
  return parts.join(', ');
}
