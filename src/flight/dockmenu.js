// The menu on the console while the ship's docked: it comes up by itself on a station's pad, a settlement's or an
// aerostat's, and goes with a quick fade when you look round in free look, open a panel, launch or disembark. Along
// its top a row of tiles for what the port does to the ship (refuel, repair, restock, and the hangar's lift back to
// the surface, for when the stations have hangars), each with what it costs or that there's nothing to do; under them
// the station's services, launch, and disembark. A terminal of the game's own: the panels' dark glass and green
// type, the pad and the port on its frame. Pure: the pilot (src/ui/pilot.js) hands it the ship's state and its own
// actions, the same ones the services panel uses, and draws it on the UI layer over the dashboard.
import { rect, text, textWidth, clamp01, sep } from '../render/gfx.js';

/** The tiles, left to right, then the list under them, top to bottom: the selection runs through them in this order. */
export const TILES = ['refuel', 'repair', 'restock', 'hangar'];
export const ROWS = ['services', 'launch', 'disembark'];
export const DOCK_ITEMS = [...TILES, ...ROWS];
/** Where a settlement with a speeder venue adds its RACING row: right after the services (s.racing in dockItems; the menu is a row taller there). */
export const RACING_ROW = 'racing';
/** Where the selection starts each time the menu comes up at a port: the station's services. */
export const DOCK_FIRST = DOCK_ITEMS.indexOf('services');
/** How long it takes to come up, and to go (s). */
export const FADE_IN = 0.25, FADE_OUT = 0.18;

const GREEN = [150, 240, 190], AMBER = [240, 200, 120], DIM = [110, 150, 130], WHITE = [225, 235, 230], RED = [255, 110, 90];
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const pct = (v) => `${Math.round(clamp01(v ?? 1) * 100)}%`;

/** Credits short enough for a tile: 640 CR, 3.2K CR, 12K CR. */
export function crShort(n) {
  n = Math.max(0, Math.round(n));
  if (n < 1000) return `${n} CR`;
  const k = n / 1000;
  return k < 9.95 ? `${k.toFixed(1)}K CR` : `${Math.round(k)}K CR`;
}

/**
 * The menu's items, from where you are. s: { fuel, hull (0..1), credits, fuelCost, repairCost (cr: what filling the
 * tank and mending the hull come to here, as the services panel prices them), restock: { cost (all of it), min (the
 * cheapest part: the rounds or the launchers, made up one without the other) }, hangar (null: no hangar here yet; or
 * { why }: the lift to it, when there is one), port: { kind ('station', 'base', 'spire') }, ready (missions to hand in
 * here), walk (where disembarking takes you: 'CONCOURSE', 'PROMENADE', 'KEEL GALLERY'; null where there's nowhere),
 * computer (the docking computer flies you out), launchKey (launch's own key or button, to show beside it), racing ({ right }: the
 * racing hub's row, where races are offered; none elsewhere) }.
 * Each: { id, label, tile, value (a tile's: its cost or that nothing's needed), right (a row's, at its right),
 * enabled, need (something to do), col, why (the line under the tiles while it's picked) }.
 */
export function dockItems(s) {
  const cr = s.credits ?? 0, port = s.port || {};
  // a tile that buys something: its cost (0: nothing to do), what it says when there's nothing, and what it does
  const buy = (id, label, cost, min, done, doing) => {
    const need = cost > 0, afford = cr >= (min || cost);
    return {
      id, label, tile: true, need, enabled: need && afford, value: need ? crShort(cost) : done.value, col: !need ? GREEN : afford ? AMBER : RED,
      why: !need ? done.why : !afford ? `${fmt(cost)} CR: NOT ENOUGH CREDITS` : cr < cost ? `ENTER ${doing} WHAT YOU CAN` : `ENTER ${doing}: ${fmt(cost)} CR`,
    };
  };
  const R = s.restock || { cost: 0, min: 0 };
  const items = [
    buy('refuel', 'REFUEL', Math.max(0, s.fuelCost || 0), 0, { value: 'FULL', why: 'THE TANK IS FULL' }, `REFUEL FROM ${pct(s.fuel)}`),
    buy('repair', 'REPAIR', Math.max(0, s.repairCost || 0), 0, { value: '100%', why: 'THE HULL IS SOUND' }, `REPAIR FROM ${pct(s.hull)}`),
    buy('restock', 'RESTOCK', Math.max(0, R.cost || 0), R.min || 0, { value: 'FULL', why: 'ALL STOCKED' }, 'RESTOCK'),
    // the hangar's lift: the tile's there now, off until the stations have hangars to take the ship down to (s.hangar)
    s.hangar
      ? { id: 'hangar', label: 'HANGAR', tile: true, need: true, enabled: true, value: 'GO', col: AMBER, why: s.hangar.why || 'ENTER RETURN TO SURFACE' }
      : { id: 'hangar', label: 'HANGAR', tile: true, need: false, enabled: false, value: 'NONE', col: DIM, why: 'TO SURFACE: COMES WITH HANGARS' },
    {
      id: 'services', label: port.kind === 'base' ? 'PORT SERVICES' : 'STATION SERVICES', enabled: true, need: s.ready > 0, col: GREEN,
      right: s.ready > 0 ? `${s.ready} TO HAND IN` : '', why: s.ready > 0 ? `ENTER: ${s.ready} MISSION${s.ready > 1 ? 'S' : ''} TO HAND IN` : 'ENTER: MISSIONS, MARKET, OUTFIT',
    },
    // the racing hub (src/flight/racinghub.js), where races are offered: a settlement's venue
    ...(s.racing ? [{ id: RACING_ROW, label: 'RACING', enabled: true, need: false, col: AMBER, right: s.racing.right || '', why: 'ENTER: EVENTS, TRACKS, GARAGE' }] : []),
    {
      id: 'launch', label: 'LAUNCH', enabled: true, need: false, col: DIM, right: s.launchKey || '',
      why: port.kind === 'station' ? (s.computer ? 'ENTER LAUNCH (COMPUTER FLIES)' : 'ENTER LAUNCH: YOU FLY HER OUT') : 'ENTER LIFT OFF THE PAD',
    },
    {
      id: 'disembark', label: 'DISEMBARK', enabled: !!s.walk, need: false, col: DIM, right: s.walk || 'NONE HERE',
      why: s.walk ? `ENTER DISEMBARK: ${s.walk}` : 'NO CONCOURSE AT A SETTLEMENT',
    },
  ];
  return items;
}

/**
 * A step through the menu (key: 'up', 'down', 'left', 'right'): along the tiles left and right, down from them to the
 * list, down and up it, and up off its top back to the tile you came down from. m: { sel, col (that tile) }; count: how many items
 * the menu has (a row more with the racing hub's).
 */
export function dockNav(m, key, count = DOCK_ITEMS.length) {
  const nT = TILES.length, last = count - 1;
  let sel = Math.max(0, Math.min(last, m.sel ?? DOCK_FIRST)), col = Math.max(0, Math.min(nT - 1, m.col ?? 0));
  if (sel < nT) {
    if (key === 'left') sel = Math.max(0, sel - 1);
    else if (key === 'right') sel = Math.min(nT - 1, sel + 1);
    else if (key === 'down') { col = sel; sel = nT; }
  } else if (key === 'up') sel = sel === nT ? col : sel - 1;
  else if (key === 'down') sel = Math.min(last, sel + 1);
  if (sel < nT) col = sel;
  return { sel, col };
}

/**
 * The picked item chosen: its action (act: { refuel, repair, restock, hangar, services, launch, disembark }, the
 * game's own), if it can be done; if not, why. Returns { ok, id, note } (note: what the action said, or why not).
 */
export function dockChoose(items, sel, act) {
  const it = items[sel];
  if (!it) return { ok: false, id: null, note: null };
  if (!it.enabled) return { ok: false, id: it.id, note: it.why };
  const r = act && act[it.id] ? act[it.id]() : null;
  return { ok: true, id: it.id, note: typeof r === 'string' ? r : null };
}

/**
 * Whether the menu's wanted: at the helm (h.helm), the ship down on a port's pad (h.at: the port; h.mode 'docked' or
 * 'landed'), and nothing in its way: a panel up (the services, the maps), the help, free look (h.look), lifting off.
 */
export const dockWanted = (h) => !!(h.helm && h.at && (h.mode === 'docked' || h.mode === 'landed') && !h.panel && !h.look && !h.help && !h.leaving);
/** The menu's opacity a frame on: up to 1 over FADE_IN while it's wanted, down to 0 over FADE_OUT while it isn't. */
export const fadeStep = (a, on, dt) => clamp01((a || 0) + (on ? dt / FADE_IN : -dt / FADE_OUT));

// ───────── its look ─────────
export const TILE_W = 30, TILE_H = 22, GAP = 3, PAD = 4, INFO_H = 9, ROW_H = 10;
export const MENU_W = PAD * 2 + TILES.length * TILE_W + (TILES.length - 1) * GAP;
export const MENU_H = PAD + TILE_H + 2 + INFO_H + ROWS.length * ROW_H + 3;
/** The menu's height with this many rows in its list (3 by default; 4 with the racing hub's). */
export const menuHeight = (rows = ROWS.length) => MENU_H + (rows - ROWS.length) * ROW_H;
/** How far above the layer's foot the menu's foot is: clear of the dashboard (its console 52 up, the speed's label 44). */
export const DOCK_LIFT = 56;
/** Where the menu sits on a UI layer W × H: in the middle, its foot just above the dashboard (its frame's label 3 above y). */
export function dockRect(W, H, rows = ROWS.length) {
  const h = menuHeight(rows);
  return { x: Math.round(W / 2 - MENU_W / 2), y: H - DOCK_LIFT - h, w: MENU_W, h };
}

/** Each tile's mark, 11 × 11: a drop of fuel, a wrench, a round, and an arrow up in a ring (the lift up to the surface). */
export const ICONS = {
  refuel: ['00000100000', '00001110000', '00011111000', '00111111100', '01111111110', '01111111110', '11011111111', '11011111111', '11101111111', '01111111110', '00111111100'],
  repair: ['00000001110', '00000011100', '00000011001', '00000011111', '00000111110', '00001110000', '00011100000', '00111000000', '01110000000', '11100000000', '11000000000'],
  restock: ['00000100000', '00001110000', '00011111000', '00011111000', '00011111000', '00000000000', '00111111100', '00110111100', '00110111100', '00111111100', '01111111110'],
  hangar: ['00011111000', '00100000100', '01000100010', '10001110001', '10011111001', '10000100001', '10000100001', '10000100001', '01000000010', '00100000100', '00011111000'],
};
function icon(ctx, rows, x, y, c, a) {
  rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === '1') rect(ctx, c, x + i, y + j, 1, 1, a); });
}
/** A string cut to fit w units of the pixel font. */
function fit(s, w) {
  s = String(s);
  while (s.length > 1 && textWidth(s) > w) s = s.slice(0, -1);
  return s;
}

/**
 * The menu on a UI layer W × H. m: { items (dockItems), sel, a (its opacity, 0..1), header (on its frame), info (a
 * line to show in place of the pick's: what an action just did) }. Returns each item's box [x, y, w, h], in the
 * layer's units, for the pointer (none while it's all but gone).
 */
export function drawDockMenu(ctx, m, W, H) {
  const a = clamp01(m.a ?? 1);
  if (a <= 0.02) return [];
  const items = m.items || [], rows = items.filter((q) => !q.tile), R = dockRect(W, H, rows.length || ROWS.length), x = R.x, y = R.y + Math.round((1 - a) * 5), w = R.w, h = R.h; // (it rises a little as it comes up)
  // the glass, its edge, and a bracket at each corner
  rect(ctx, [4, 8, 10], x, y, w, h, 0.9 * a);
  rect(ctx, DIM, x, y, w, 1, 0.55 * a); rect(ctx, DIM, x, y + h - 1, w, 1, 0.55 * a); rect(ctx, DIM, x, y, 1, h, 0.55 * a); rect(ctx, DIM, x + w - 1, y, 1, h, 0.55 * a);
  for (const [cx, cy, dx, dy] of [[x, y, 1, 1], [x + w - 1, y, -1, 1], [x, y + h - 1, 1, -1], [x + w - 1, y + h - 1, -1, -1]]) { rect(ctx, GREEN, Math.min(cx, cx + dx * 4), cy, 5, 1, 0.9 * a); rect(ctx, GREEN, cx, Math.min(cy, cy + dy * 4), 1, 5, 0.9 * a); }
  // the pad and the port, on the frame
  if (m.header) {
    const s = fit(String(m.header).toUpperCase(), w - 20), tw = textWidth(s);
    rect(ctx, [4, 8, 10], x + 7, y - 3, tw + 6, 7, 0.95 * a);
    text(ctx, s, x + 10, y - 2, GREEN, a);
  }
  const boxes = [];
  // the tiles: a mark, and under it what it costs or that it's not needed
  TILES.forEach((id, i) => {
    const it = items.find((q) => q.id === id) || { value: '', col: DIM, enabled: false };
    const tx = x + PAD + i * (TILE_W + GAP), ty = y + PAD, on = m.sel === i, ok = it.enabled;
    rect(ctx, on ? [36, 70, 58] : [10, 18, 18], tx, ty, TILE_W, TILE_H, (on ? 0.95 : 0.7) * a);
    const fc = on ? GREEN : DIM, fa = (on ? 0.95 : 0.4) * a;
    rect(ctx, fc, tx, ty, TILE_W, 1, fa); rect(ctx, fc, tx, ty + TILE_H - 1, TILE_W, 1, fa); rect(ctx, fc, tx, ty, 1, TILE_H, fa); rect(ctx, fc, tx + TILE_W - 1, ty, 1, TILE_H, fa);
    // (something to be done here: a lit notch in its corner)
    if (it.need && ok) rect(ctx, AMBER, tx + TILE_W - 4, ty + 2, 2, 2, a);
    icon(ctx, ICONS[id], tx + Math.floor((TILE_W - 11) / 2), ty + 2, ok ? (on ? WHITE : [200, 220, 210]) : DIM, (ok ? 1 : 0.55) * a);
    const v = fit(it.value, TILE_W - 3);
    text(ctx, v, tx + Math.round((TILE_W - textWidth(v)) / 2), ty + 15, it.col || DIM, (ok || !it.need ? 1 : 0.85) * a);
    boxes[i] = [tx, ty, TILE_W, TILE_H];
  });
  // what the pick does (or what was just done)
  const pick = items[m.sel];
  const iy = y + PAD + TILE_H + 2, info = m.info || (pick ? pick.why : '');
  rect(ctx, DIM, x + PAD, iy, w - PAD * 2, 1, 0.25 * a);
  if (info) { const s = fit(sep(String(info).toUpperCase()), w - PAD * 2); text(ctx, s, x + PAD, iy + 2, m.info ? WHITE : pick && pick.enabled ? AMBER : DIM, a); }
  // the list: the services, launch, disembark
  (rows.length ? rows.map((q) => q.id) : ROWS).forEach((id, k) => {
    const i = TILES.length + k, it = items.find((q) => q.id === id) || { label: id.toUpperCase(), enabled: false };
    const ry = iy + INFO_H + k * ROW_H, on = m.sel === i, rx = x + 3, rw = w - 6;
    if (on) { rect(ctx, [36, 70, 58], rx, ry, rw, ROW_H - 1, 0.95 * a); rect(ctx, GREEN, rx, ry, 1, ROW_H - 1, a); }
    text(ctx, it.label, rx + 4, ry + 2, it.enabled ? (on ? WHITE : GREEN) : DIM, (it.enabled ? 1 : 0.6) * a);
    if (it.right) { const r = fit(it.right, rw - textWidth(it.label) - 14); text(ctx, r, rx + rw - 3 - textWidth(r), ry + 2, it.need ? GREEN : DIM, (it.enabled ? 0.9 : 0.5) * a); }
    boxes[i] = [rx, ry, rw, ROW_H - 1];
  });
  return boxes;
}
