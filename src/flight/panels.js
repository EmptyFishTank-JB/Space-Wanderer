// The panels you open while flying: the navigation list (every world, the
// station, the settlement, ships nearby and mission goals, by distance), the
// system map (an orrery seen from above, distances on a log scale so the
// inner worlds and the outer ones fit together, moons and ports beside their
// worlds), and a port's services (the missions board, your missions,
// refueling and repairs, your record, and launching). Drawn into the 320×180
// frame in the pixel font; the controller keeps the selection.
import { W, H, rect, text, textWidth, px, line, hex, css, mix, clamp01 } from '../render/gfx.js';
const W0 = W, H0 = H; // the panels' own size (320 × 180); the maps may be given the whole layer's
import { PARLEY } from '../aliens/tongue.js';
import { typePalette, drawBody } from '../render/celestial.js';
import { hash } from '../render/gfx.js';
import { backdrop } from '../render/ui.js';
import { shipSize } from './shiptypes.js';
import { v3, PAD_SIZES } from './world3d.js';
import { fmtDist } from './hud.js';
import { rankOf, standingWord, factionName, fuelCost, repairCost, MAX_MISSIONS, OUTFIT, SLOT_NAMES, CARGO_MAX } from './career.js';
import { footRows, newKit } from '../walk/fight.js';

const GREEN = [150, 240, 190], AMBER = [240, 200, 120], DIM = [110, 150, 130], WHITE = [225, 235, 230], BLUE = [140, 190, 255], RED = [255, 110, 90];
const panel = (ctx, x, y, w, h, a = 0.82) => { rect(ctx, [4, 8, 10], x, y, w, h, a); rect(ctx, DIM, x, y, w, 1, 0.6); rect(ctx, DIM, x, y + h - 1, w, 1, 0.6); rect(ctx, DIM, x, y, 1, h, 0.6); rect(ctx, DIM, x + w - 1, y, 1, h, 0.6); };
const cut = (s, n) => { s = String(s); return s.length > n ? `${s.slice(0, n - 1)}.` : s; };
/** A bookmark's color, and its mark: a little ribbon 3 wide and 4 tall, notched at the foot. */
export const BOOKMARK_C = [240, 130, 190];
export function ribbon(ctx, x, y, c = BOOKMARK_C, a = 1) {
  x = Math.round(x); y = Math.round(y);
  rect(ctx, c, x, y, 3, 3, a); px(ctx, c, x, y + 3, a); px(ctx, c, x + 2, y + 3, a);
}
/** Words into lines of at most n characters. */
export function wrap(s, n) {
  const out = [];
  let cur = '';
  for (const w of String(s).split(/\s+/)) { if ((cur ? cur.length + 1 : 0) + w.length > n) { if (cur) out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w; }
  if (cur) out.push(cur);
  return out;
}

// ───────── the cockpit's panels: the left (navigation and the rest), the right (the ship's systems) ─────────
export const LEFT_TABS = ['NAVIGATION', 'TRANSACTIONS', 'CONTACTS', 'TARGET'];
export const RIGHT_TABS = ['STATUS', 'MODULES', 'INVENTORY', 'FUNCTIONS'];
const PH = 16 + 15 * 7 + 12; // the panels' height
/** A panel's tabs along its top, the current one lit. */
function tabStrip(ctx, x, y, tabs, cur) {
  let xx = x;
  tabs.forEach((t, i) => { const tw = textWidth(t); if (i === cur) rect(ctx, [40, 70, 60], xx - 2, y - 1, tw + 3, 7, 0.95); text(ctx, t, xx, y, i === cur ? GREEN : DIM); xx += tw + 8; });
}
/** A scrolling list in a panel: rows drawn by `draw(row, yy, on)`, n at a time from y0, the selection kept in ui.sel. */
function listIn(ctx, x, y0, w, rows, ui, n, draw) {
  ui.sel = Math.max(0, Math.min(rows.length - 1, ui.sel || 0));
  const top = Math.max(0, Math.min(rows.length - n, ui.sel - Math.floor(n / 2)));
  for (let i = 0; i < n && top + i < rows.length; i++) {
    const yy = y0 + i * 7, on = top + i === ui.sel;
    if (on) rect(ctx, [40, 70, 60], x + 2, yy - 1, w - 4, 7, 0.9);
    draw(rows[top + i], yy, on);
  }
  if (rows.length > n) { const t = `${ui.sel + 1}/${rows.length}`; text(ctx, t, x + w - textWidth(t) - 4, y0 - 9, DIM); }
  return rows[ui.sel];
}
const pct = (v) => `${Math.round(Math.max(0, v) * 100)}%`;
const bar = (ctx, x, y, w, v, c) => { rect(ctx, c, x, y, w, 3, 0.18); rect(ctx, c, x, y, Math.round(w * Math.max(0, Math.min(1, v))), 3, 0.9); };

/**
 * The left panel. L: { nav (entries), target, credits, missions: [{ title, status, col, reward, left, text, id }],
 * contacts: [{ id, name, what, d, col }], tgt: { lines: [[text, color]], ship?: { shield, hull } } | null, hint };
 * ui: { tab, sel }.
 */
export function drawLeft(ctx, L, ui) {
  const t = ui.tab || 0;
  if (t === 0) return drawNav(ctx, L.nav, ui, L.target, L.credits, LEFT_TABS);
  const x = 4, y = 20, w = 214, h = PH;
  panel(ctx, x, y, w, h, 0.92);
  tabStrip(ctx, x + 4, y + 4, LEFT_TABS, t);
  if (t === 1) {
    text(ctx, `CR ${Math.round(L.credits).toLocaleString('en-US')}`, x + 4, y + 14, AMBER);
    const it = listIn(ctx, x, y + 24, w, L.missions, ui, 10, (m, yy, on) => {
      text(ctx, cut(m.title.toUpperCase(), 30), x + 4, yy, m.col || WHITE);
      text(ctx, cut(m.status.toUpperCase(), 13), x + w - 4 - 52, yy, on ? WHITE : DIM);
    });
    if (!L.missions.length) text(ctx, 'NO MISSIONS IN HAND, NOTHING OWED', x + 4, y + 24, DIM);
    if (it) {
      const info = [it.reward != null ? `${it.reward.toLocaleString('en-US')} CR` : '', it.left || '', it.from || ''].filter(Boolean).join(' · ');
      text(ctx, cut(info.toUpperCase(), 52), x + 4, y + h - 32, AMBER);
      if (it.text) wrap(it.text.toUpperCase(), 52).slice(0, 2).forEach((l, i) => text(ctx, l, x + 4, y + h - 25 + i * 7, DIM));
    }
  } else if (t === 2) {
    text(ctx, `${L.contacts.length} CONTACT${L.contacts.length === 1 ? '' : 'S'}`, x + 4, y + 14, DIM);
    listIn(ctx, x, y + 24, w, L.contacts, ui, 13, (e, yy, on) => {
      text(ctx, `${e.id === L.target ? '>' : ' '}${cut(e.name.toUpperCase(), 22)}`, x + 3, yy, e.id === L.target ? AMBER : e.col || [170, 200, 230]);
      text(ctx, cut(e.what.toUpperCase(), 13), x + 100, yy, DIM);
      const d = fmtDist(e.d);
      text(ctx, d, x + w - textWidth(d) - 4, yy, on ? WHITE : DIM);
    });
    if (!L.contacts.length) text(ctx, 'NO SHIPS ON THE SENSORS', x + 4, y + 24, DIM);
  } else {
    const T = L.tgt;
    if (!T) text(ctx, 'NO TARGET', x + 4, y + 16, DIM);
    else {
      let yy = y + 15;
      T.lines.forEach(([l, c], i) => { for (const s2 of wrap(l, 51)) { if (yy > y + h - 18) return; text(ctx, s2.toUpperCase(), x + 4, yy, c || (i === 0 ? AMBER : DIM)); yy += 7; } });
      if (T.ship) {
        yy += 2;
        text(ctx, 'SHIELDS', x + 4, yy, BLUE); bar(ctx, x + 40, yy + 1, 80, T.ship.shield, BLUE); text(ctx, pct(T.ship.shield), x + 126, yy, DIM); yy += 8;
        text(ctx, 'HULL', x + 4, yy, GREEN); bar(ctx, x + 40, yy + 1, 80, T.ship.hull, GREEN); text(ctx, pct(T.ship.hull), x + 126, yy, DIM);
      }
    }
  }
  text(ctx, L.hint || 'Q/E TABS  ENTER TARGET  1 CLOSE', x + 4, y + h - 9, DIM);
}

/**
 * The right panel, the ship's systems. R: { status: [[label, value, color?]...] (two columns), mods: [rows from shipModules],
 * power: { used, cap }, cargo: [{ name, value, mission? }], cargoMax, funcs: [{ label, value, on }], confirm, hint }; ui: { tab, sel }.
 */
export function drawRight(ctx, R, ui) {
  const t = ui.tab || 0, x = W - 4 - 214, y = 20, w = 214, h = PH;
  panel(ctx, x, y, w, h, 0.92);
  tabStrip(ctx, x + 4, y + 4, RIGHT_TABS, t);
  if (t === 0) {
    R.status.forEach((col, ci) => col.forEach(([l, v, c], i) => {
      const xx = x + 4 + ci * 106, yy = y + 15 + i * 7;
      if (v == null) { text(ctx, l, xx, yy, GREEN); return; }
      text(ctx, l, xx, yy, DIM); text(ctx, cut(String(v).toUpperCase(), 14), xx + 102 - textWidth(cut(String(v).toUpperCase(), 14)) - 4, yy, c || WHITE);
    }));
  } else if (t === 1) {
    const P = R.power, over = P.used > P.cap;
    text(ctx, `POWER ${P.used.toFixed(2)} / ${P.cap.toFixed(1)} MW`, x + 4, y + 14, over ? RED : AMBER);
    bar(ctx, x + 112, y + 15, 66, P.used / P.cap, over ? RED : AMBER);
    listIn(ctx, x, y + 24, w, R.mods, ui, 13, (m, yy) => {
      const c = !m.on ? DIM : m.health < 0.5 ? RED : m.health < 0.8 ? AMBER : WHITE;
      text(ctx, m.cls, x + 4, yy, DIM);
      text(ctx, cut(m.name.toUpperCase(), 24), x + 16, yy, c);
      text(ctx, m.power ? `${m.power.toFixed(2)}` : '-', x + 118, yy, DIM);
      text(ctx, pct(m.health), x + 146, yy, m.health < 0.8 ? AMBER : DIM);
      text(ctx, m.on ? 'ON' : 'OFF', x + 178, yy, m.on ? GREEN : RED);
      if (m.canSwitch) px(ctx, m.on ? GREEN : RED, x + 175, yy + 2);
    });
  } else if (t === 2) {
    const n = R.cargo.filter((c) => !c.mission).length;
    text(ctx, `CARGO ${n} / ${R.cargoMax} T`, x + 4, y + 14, AMBER);
    listIn(ctx, x, y + 24, w, R.cargo, ui, 12, (c, yy) => {
      text(ctx, cut(c.name.toUpperCase(), 32), x + 4, yy, c.mission ? [240, 170, 110] : WHITE);
      const v = c.mission ? 'MISSION' : `${c.value.toLocaleString('en-US')} CR`;
      text(ctx, v, x + w - textWidth(v) - 4, yy, DIM);
    });
    if (!R.cargo.length) text(ctx, 'THE HOLD IS EMPTY', x + 4, y + 24, DIM);
    if (R.confirm) text(ctx, R.confirm.toUpperCase(), x + 4, y + h - 17, RED);
  } else {
    listIn(ctx, x, y + 16, w, R.funcs, ui, 15, (f, yy, on) => {
      text(ctx, f.label.toUpperCase(), x + 4, yy, on ? WHITE : [190, 205, 200]);
      const v = String(f.value).toUpperCase();
      text(ctx, v, x + w - textWidth(v) - 4, yy, f.on === true ? GREEN : f.on === false ? DIM : AMBER);
    });
  }
  text(ctx, R.hint || 'Q/E TABS  ENTER CHOOSE  4 CLOSE', x + 4, y + h - 9, DIM);
}

// ───────── the navigation list ─────────
/** entries: [{ id, name, kind, d (km) }], sorted; ui: { sel }; target: the targeted id; tabs: the left panel's, when it's in it. */
export function drawNav(ctx, entries, ui, target, credits, tabs = null) {
  const x = 4, y = 20, w = 214, rows = 15, h = 16 + rows * 7 + 12;
  panel(ctx, x, y, w, h, tabs ? 0.92 : 0.82);
  if (tabs) tabStrip(ctx, x + 4, y + 4, tabs, ui.tab || 0);
  else {
    text(ctx, 'NAVIGATION', x + 4, y + 4, GREEN);
    const cr = `CR ${Math.round(credits).toLocaleString('en-US')}`;
    text(ctx, cr, x + w - textWidth(cr) - 4, y + 4, AMBER);
  }
  ui.sel = Math.max(0, Math.min(entries.length - 1, ui.sel || 0));
  const top = Math.max(0, Math.min(entries.length - rows, ui.sel - Math.floor(rows / 2)));
  for (let i = 0; i < rows && top + i < entries.length; i++) {
    const e = entries[top + i], yy = y + 14 + i * 7, on = top + i === ui.sel;
    if (on) rect(ctx, [40, 70, 60], x + 2, yy - 1, w - 4, 7, 0.9);
    const col = e.id === target ? AMBER : e.mission ? [240, 170, 110] : e.kind === 'ship' ? [170, 200, 230] : WHITE;
    text(ctx, `${e.id === target ? '>' : ' '}${cut(e.name.toUpperCase(), 21)}`, x + 3, yy, col);
    if (e.bm) ribbon(ctx, x + 90, yy);
    text(ctx, cut(e.kind.toUpperCase(), 10), x + 96, yy, DIM);
    const d = fmtDist(e.d);
    text(ctx, d, x + w - textWidth(d) - 4, yy, on ? WHITE : DIM);
  }
  if (!entries.length) text(ctx, 'NOTHING IN RANGE', x + 6, y + 16, DIM);
  text(ctx, ui.hint || 'UP/DOWN SELECT  ENTER TARGET  SHIFT+B MARK  1 CLOSE', x + 4, y + h - 9, DIM);
}

// ───────── the system map ─────────
/**
 * The system from above. map: { scene, ship (world p and f), marks: [{ p, label }], ports }
 * ui: { sel } (an index into the list this returns). Returns the list of items, for selection.
 */
export function drawMap(ctx, map, ui, target, size = null) {
  // (size: the whole UI layer's, in its units, so a smaller UI shows a bigger map rather than a smaller window; else the panel's 320 × 180)
  const W = size ? size.w : W0, H = size ? size.h : H0, SX = W - 320;
  const { scene } = map;
  if (size) rect(ctx, [2, 4, 8], 0, 0, W, H, 0.94); else backdrop(ctx, [2, 4, 8], 0.94);
  text(ctx, `SYSTEM MAP · ${scene.sys.name.toUpperCase()}`, 4, 3, GREEN);
  const cx = Math.round((W - 112) / 2), cy = Math.round(H / 2) + 6, Rmax = Math.round(Math.min(cx - 24, cy - 16));
  const planets = scene.bodies.filter((b) => b.kind === 'planet' || (b.kind !== 'star' && b.b.parent === 'star')).sort((a, b) => v3.len(a.c) - v3.len(b.c));
  const rFar = Math.max(1, ...planets.map((b) => v3.len(b.c))) * 1.12, r0 = scene.star.R * 3;
  const K = Rmax / Math.log10(1 + rFar / r0);
  const to = (p) => { const r = Math.hypot(p[0], p[1]), a = Math.atan2(p[1], p[0]), rs = K * Math.log10(1 + r / r0); return [cx + rs * Math.cos(a), cy - rs * Math.sin(a)]; };
  // the orbits
  for (const b of planets) {
    const rs = K * Math.log10(1 + v3.len(b.c) / r0);
    for (let a = 0; a < Math.PI * 2; a += 1.6 / Math.max(8, rs)) px(ctx, [40, 60, 70], cx + rs * Math.cos(a), cy - rs * Math.sin(a));
  }
  // the items: star, each planet then its moons, the station by its host, the settlement by its world
  const items = [];
  const starC = hex(scene.star.b.color || '#ffffff');
  items.push({ id: 'star', name: scene.star.name, b: scene.star, at: [cx, cy] });
  for (const b of planets) {
    const at = to(b.c);
    items.push({ id: b.id, name: b.name, b, at });
    const moons = scene.bodies.filter((m) => m.b && m.b.parent === b.id).sort((m1, m2) => v3.len(v3.sub(m1.c, b.c)) - v3.len(v3.sub(m2.c, b.c)));
    moons.forEach((m, i) => { const off = v3.sub(m.c, b.c), a = Math.atan2(off[1], off[0]), rr = 6 + i * 3; items.push({ id: m.id, name: m.name, b: m, at: [at[0] + rr * Math.cos(a), at[1] - rr * Math.sin(a)], moonOf: b }); });
    if (scene.station && scene.station.host === b.id) { const a = Math.atan2(scene.station.off[1], scene.station.off[0]); items.push({ id: 'station', name: scene.station.name, port: true, at: [at[0] + 4 * Math.cos(a), at[1] - 4 * Math.sin(a) - 1] }); }
    for (const base of scene.bases) if (base.bodyId === b.id) items.push({ id: base.id, name: base.name, port: true, base: true, at: [at[0], at[1] + 4] });
  }
  for (const base of scene.bases) if (!items.some((it) => it.id === base.id)) { const host = items.find((it) => it.id === base.bodyId); if (host) items.push({ id: base.id, name: base.name, port: true, base: true, at: [host.at[0], host.at[1] + 4] }); }
  // draw them
  ctx.globalCompositeOperation = 'lighter';
  for (let r = 4; r > 0; r--) rect(ctx, starC, cx - r, cy - r, r * 2 + 1, r * 2 + 1, 0.12);
  ctx.globalCompositeOperation = 'source-over';
  rect(ctx, mix(starC, [255, 255, 255], 0.5), cx - 1, cy - 1, 3, 3);
  for (const it of items) {
    if (it.id === 'star') continue;
    const [x, y] = it.at;
    if (it.port) { const c = it.base ? AMBER : WHITE; if (it.base) { px(ctx, c, x, y); px(ctx, c, x - 1, y + 1); px(ctx, c, x + 1, y + 1); } else rect(ctx, c, x - 1, y - 1, 2, 2); continue; }
    const pal = typePalette(it.b.b), col = pal.a || pal.ocean || pal.base || [200, 200, 200];
    const s = it.moonOf ? 1 : it.b.R > 40000 ? 3 : it.b.R > 15000 ? 2 : 2;
    rect(ctx, col, Math.round(x - s / 2), Math.round(y - s / 2), s, s);
    if (it.b.rings && !it.moonOf) { rect(ctx, [200, 185, 160], Math.round(x - 3), Math.round(y), 7, 1, 0.6); }
    if (!it.moonOf) { const lab = it.name.split(' ').slice(-1)[0].toUpperCase(); text(ctx, lab, x + 4, y - 2, [100, 130, 120]); }
  }
  // bookmarked, a ribbon over it
  if (map.bookmarked) for (const it of items) if (map.bookmarked.has(it.id)) ribbon(ctx, it.at[0] - 1, it.at[1] - 8);
  // mission goals and the ship
  for (const mk of map.marks || []) { const [x, y] = mk.at || to(mk.p); px(ctx, [240, 170, 110], x, y - 1); px(ctx, [240, 170, 110], x - 1, y); px(ctx, [240, 170, 110], x + 1, y); px(ctx, [240, 170, 110], x, y + 1); }
  const sh = map.shipAt || to(map.ship.p), hd = Math.atan2(map.ship.f[1], map.ship.f[0]);
  const tip = [sh[0] + Math.cos(hd) * 4, sh[1] - Math.sin(hd) * 4];
  line(ctx, GREEN, sh[0] + Math.cos(hd + 2.5) * 3, sh[1] - Math.sin(hd + 2.5) * 3, tip[0], tip[1]);
  line(ctx, GREEN, sh[0] + Math.cos(hd - 2.5) * 3, sh[1] - Math.sin(hd - 2.5) * 3, tip[0], tip[1]);
  // the selection and the target
  ui.sel = Math.max(0, Math.min(items.length - 1, ui.sel ?? 0));
  const sel = items[ui.sel], tgt = items.find((it) => it.id === target);
  if (tgt) { const [x, y] = tgt.at; for (const [dx, dy] of [[-4, 0], [4, 0], [0, -4], [0, 4]]) px(ctx, AMBER, x + dx, y + dy); line(ctx, [120, 110, 70], sh[0], sh[1], x, y, 0.4); }
  if (sel) { const [x, y] = sel.at; for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { rect(ctx, WHITE, x + dx * 5 - (dx > 0 ? 1 : 0), y + dy * 5, 2, 1); rect(ctx, WHITE, x + dx * 5, y + dy * 5 - (dy > 0 ? 1 : 0), 1, 2); } }
  // what's selected
  panel(ctx, 214 + SX, 14, 102, H - 30, 0.85);
  if (sel) {
    const lines = map.describe(sel);
    let yy = 18;
    lines.forEach((l, i) => { for (const s of wrap(l, 24)) { text(ctx, s.toUpperCase(), 218 + SX, yy, i === 0 ? AMBER : i === 1 ? WHITE : DIM); yy += 7; } if (i === 1) yy += 2; });
  }
  text(ctx, 'UP/DOWN SELECT  ENTER TARGET  B BOOKMARK  2 CLOSE  (LOG SCALE)', 4, H - 8, DIM);
  return items;
}

// ───────── the galaxy map: the stars round you, for a hyperspace jump ─────────
/**
 * gal: { here: { name, pos }, stars: [{ id, name, pos, color, d (ly), fuel (of a tank), reach, lines: [...] }], range (ly), fuel (of a tank) }
 * ui: { sel }. Seen from above the galactic plane; each star's height above or below it a stalk.
 */
/**
 * The galaxy map, in 3D over a plane: a grid through the point the camera
 * turns round (`ui.cam`: focus, yaw, pitch, dist in ly), every star on a stem
 * down to it (green above, red below), your drive's reach and your fuel's as
 * rings round you, the jump target, the picked star. Stars' screen points are
 * left on them (`s.at`) for picking.
 */
/** The major factions' colors, for their stars' auras and their regions on the map. */
export const FACTION_C = { meridian: [120, 200, 255], lantern: [255, 205, 110], hale: [160, 240, 160], cobalt: [200, 150, 255] };
export function drawGalaxy(ctx, gal, ui, jumpTo, hints = null, size = null) {
  // (size: the whole UI layer's, in its units: a smaller UI shows more of the galaxy, the zoom the same, the window the screen)
  const W = size ? size.w : W0, H = size ? size.h : H0, SX = W - 320;
  if (size) rect(ctx, [2, 3, 7], 0, 0, W, H, 0.95); else backdrop(ctx, [2, 3, 7], 0.95);
  const MW = W - 108, cx = Math.round(MW / 2), cy = Math.round(H / 2) + 6, FOC = 184;
  gal.center = [cx, cy]; // (where A picks)
  const cam = ui.cam, z0 = cam.focus[2];
  const o = [Math.cos(cam.pitch) * Math.sin(cam.yaw), -Math.cos(cam.pitch) * Math.cos(cam.yaw), Math.sin(cam.pitch)];
  const C = cam.focus.map((v, i) => v + o[i] * cam.dist), f = o.map((v) => -v);
  const r = (() => { const x = [f[1], -f[0], 0], l = Math.hypot(x[0], x[1]) || 1; return [x[0] / l, x[1] / l, 0]; })();
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const proj = (p) => { const d = [p[0] - C[0], p[1] - C[1], p[2] - C[2]], z = d[0] * f[0] + d[1] * f[1] + d[2] * f[2]; if (z < 0.3) return null; return { x: cx + (FOC * (d[0] * r[0] + d[1] * r[1] + d[2] * r[2])) / z, y: cy - (FOC * (d[0] * u[0] + d[1] * u[1] + d[2] * u[2])) / z, z }; };
  const seg = (a, b, c, al = 1) => { const p = proj(a), q = proj(b); if (p && q) line(ctx, c, p.x, p.y, q.x, q.y, al); };
  const path = (pts, c, al) => { for (let i = 0; i + 1 < pts.length; i++) seg(pts[i], pts[i + 1], c, al); };
  ctx.save(); ctx.beginPath(); ctx.rect(0, 18, MW, H - 36); ctx.clip();
  // the plane: a grid through the focus, its spacing to suit the zoom
  const g = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000].find((x) => x >= cam.dist / 7) || 2000, ext = Math.ceil((cam.dist * 1.7) / g) * g;
  const gx = Math.round(cam.focus[0] / g) * g, gy = Math.round(cam.focus[1] / g) * g;
  for (let k = -ext; k <= ext; k += g) {
    const al = Math.abs(k) < 1e-9 ? 0.5 : 0.28, c = [40, 80, 70], n = 16;
    path(Array.from({ length: n + 1 }, (_, i) => [gx + k, gy - ext + (2 * ext * i) / n, z0]), c, al);
    path(Array.from({ length: n + 1 }, (_, i) => [gx - ext + (2 * ext * i) / n, gy + k, z0]), c, al);
  }
  // zoomed far out: the stars' density as a haze over the plane, and the factions' settled regions
  if (gal.far) {
    for (const h of gal.haze || []) { const q = proj(h.p); if (q) rect(ctx, [90, 100, 140], Math.round(q.x) - 1, Math.round(q.y), 2, 1, Math.min(0.5, (h.k - 0.3) * 0.9)); }
    for (const r of gal.regions || []) {
      const q = proj(r.pos);
      if (!q) continue;
      const rr = (FOC * r.radius) / q.z, c = FACTION_C[r.faction] || [200, 200, 200];
      if (rr < 1 || q.x + rr < 0 || q.x - rr > MW || q.y + rr < 14 || q.y - rr > H) continue;
      ctx.fillStyle = css(c, 0.13); ctx.beginPath(); ctx.arc(q.x, q.y, rr, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = css(c, 0.45); ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(q.x, q.y, rr, 0, Math.PI * 2); ctx.stroke();
      if (rr > 6) text(ctx, r.name.toUpperCase().split(' ').slice(0, 2).join(' '), q.x - textWidth(r.name.toUpperCase().split(' ').slice(0, 2).join(' ')) / 2, q.y - 2, c, 0.9);
    }
  }
  // your reach and your fuel's, as rings round where you are, level with you
  const here = gal.here.pos;
  for (const [rad, c] of [[gal.range, [50, 110, 80]], [gal.fuelRange, [150, 120, 60]]]) if (rad > 0) path(Array.from({ length: 65 }, (_, i) => [here[0] + rad * Math.cos((i / 64) * Math.PI * 2), here[1] + rad * Math.sin((i / 64) * Math.PI * 2), here[2]]), c, 0.6);
  // the stars, each on its stem down (or up) to the plane
  const sel = gal.stars[ui.sel];
  if (gal.far) for (const s of gal.stars) s.at = null; // the stars aren't drawn this far out
  for (const s of gal.far ? [] : gal.stars) {
    s.at = null;
    if (s.hidden && s !== sel && !(jumpTo && s.id === jumpTo.id)) continue;
    const q = proj(s.pos);
    if (!q || q.x < -4 || q.x > MW + 4 || q.y < 14 || q.y > H) continue;
    s.at = [q.x, q.y];
    // fainter the farther from the camera, so the near ones read
    const fade = Math.max(0.08, Math.min(0.32, (0.32 * cam.dist) / q.z));
    seg(s.pos, [s.pos[0], s.pos[1], z0], s.pos[2] >= z0 ? [60, 140, 100] : [150, 70, 60], fade);
    const foot = proj([s.pos[0], s.pos[1], z0]);
    if (foot) px(ctx, s.pos[2] >= z0 ? [60, 140, 100] : [150, 70, 60], foot.x, foot.y, fade * 2);
    const big = s.inhabited ? 2 : 1, c = s.reach ? s.color : mix(s.color, [40, 40, 50], 0.6);
    rect(ctx, c, Math.round(q.x - (big > 1 ? 1 : 0)), Math.round(q.y - (big > 1 ? 1 : 0)), big, big);
    // an inhabited system: a ring of its faction's color turning round it
    if (s.inhabited) {
      const fc = FACTION_C[s.faction] || [200, 200, 200], rr = s.station ? 4 : 3, t0 = (gal.t || 0) * 0.8 + (s.pos[0] % 7);
      for (let k = 0; k < 6; k++) { const a = t0 + (k * Math.PI) / 3; px(ctx, fc, q.x + Math.cos(a) * rr, q.y + Math.sin(a) * rr * 0.8, s.reach ? 0.75 : 0.35); }
    }
  }
  // bookmarked systems: a ribbon over each (loaded or not, near or far)
  const marked = new Map((gal.marks || []).map((m) => [m.sys, m]));
  for (const s of gal.stars) s.mark = marked.has(s.id);
  for (const m of marked.values()) {
    const q = proj(m.pos);
    m.at = q && q.x > -4 && q.x < MW + 4 && q.y > 14 && q.y < H ? [q.x, q.y] : null;
    if (!m.at) continue;
    if (gal.far) rect(ctx, BOOKMARK_C, Math.round(q.x), Math.round(q.y), 1, 1);
    ribbon(ctx, q.x - 1, q.y - 8, BOOKMARK_C, m.own ? 1 : 0.6);
  }
  // the plotted route: solid where the tank covers it, dashed past where the fuel runs out; the stops, the scoopable ones marked
  if (gal.route) {
    let prev = here;
    gal.route.stops.forEach((st) => {
      if (st.fueled) seg(prev, st.pos, [240, 190, 90], 0.9);
      else for (let k = 0; k < 8; k += 2) seg(prev.map((v, i) => v + (st.pos[i] - v) * (k / 8)), prev.map((v, i) => v + (st.pos[i] - v) * ((k + 1) / 8)), [230, 120, 80], 0.85);
      const q = proj(st.pos);
      if (q) { rect(ctx, st.fueled ? [240, 190, 90] : [230, 120, 80], Math.round(q.x) - 1, Math.round(q.y) - 1, 3, 3, 0.9); if (st.scoop) px(ctx, [120, 220, 255], q.x, q.y + 3); }
      prev = st.pos;
    });
  }
  // where you are, the jump, the pick
  const hq = proj(here);
  if (hq) { rect(ctx, GREEN, hq.x - 1, hq.y - 1, 3, 3); for (const [dx, dy] of [[-3, 0], [3, 0], [0, -3], [0, 3]]) px(ctx, GREEN, hq.x + dx, hq.y + dy); text(ctx, 'YOU', hq.x + 4, hq.y + 2, GREEN); }
  const J = jumpTo && gal.stars.find((s) => s.id === jumpTo.id);
  if (J && J.at) { seg(here, J.pos, [140, 120, 70], 0.7); for (const [dx, dy] of [[-3, 0], [3, 0], [0, -3], [0, 3]]) px(ctx, AMBER, J.at[0] + dx, J.at[1] + dy); }
  // names: the pick and the jump first, then inhabited stars in reach nearest the middle, none over another
  const boxes = hq ? [[hq.x + 3, hq.y, 14, 7]] : [];
  const free = (b) => !boxes.some((o) => b[0] < o[0] + o[2] && b[0] + b[2] > o[0] && b[1] < o[1] + o[3] && b[1] + b[3] > o[1]);
  const named = gal.stars.filter((s) => s.at && s.name && (s === sel || s === J || s.reach || s.mark))
    .sort((a, b) => (b === sel) - (a === sel) || (b === J) - (a === J) || (b.mark - a.mark) || (b.inhabited - a.inhabited) || Math.hypot(a.at[0] - cx, a.at[1] - cy) - Math.hypot(b.at[0] - cx, b.at[1] - cy));
  let shown = 0;
  for (const s of named) {
    const isSel = s === sel, isJump = s === J, label = s.name.split(' ')[0].toUpperCase().slice(0, 8), b = [s.at[0] + 4, s.at[1] - 3, textWidth(label) + 1, 7];
    if (!isSel && !isJump && (shown >= 18 || !free(b))) continue;
    boxes.push(b); shown++;
    text(ctx, label, b[0], b[1] + 1, isSel ? WHITE : isJump ? AMBER : s.mark ? BOOKMARK_C : s.inhabited ? [110, 140, 125] : [80, 95, 90]);
  }
  // bookmarked systems with no star drawn for them (out of the loaded stars, or the map zoomed far out): their names by the ribbon
  const drawnIds = new Set(gal.stars.filter((s) => s.at).map((s) => s.id));
  for (const m of marked.values()) {
    if (!m.at || drawnIds.has(m.sys)) continue;
    const label = String(m.name).split(' ')[0].toUpperCase().slice(0, 8), b = [m.at[0] + 4, m.at[1] - 3, textWidth(label) + 1, 7];
    if (!free(b)) continue;
    boxes.push(b);
    text(ctx, label, b[0], b[1] + 1, BOOKMARK_C, 0.85);
  }
  if (sel && sel.at) for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { rect(ctx, WHITE, sel.at[0] + dx * 4 - (dx > 0 ? 1 : 0), sel.at[1] + dy * 4, 2, 1); rect(ctx, WHITE, sel.at[0] + dx * 4, sel.at[1] + dy * 4 - (dy > 0 ? 1 : 0), 1, 2); }
  // the middle, where A picks
  for (const [dx, dy] of [[-4, 0], [-3, 0], [3, 0], [4, 0], [0, -4], [0, -3], [0, 3], [0, 4]]) px(ctx, [120, 140, 130], cx + dx, cy + dy);
  ctx.restore();
  text(ctx, `GALAXY MAP · ${gal.here.name.toUpperCase()}`, 4, 3, GREEN);
  text(ctx, `${Math.round(cam.dist)} LY OUT · GRID ${g} LY · ${cam.focus.map((v) => Math.round(v)).join(', ')}${ui.vert ? ' · STICK: UP, DOWN' : ''}`, 4, 11, DIM);
  if (gal.route) {
    const R = gal.route, l = `ROUTE ${R.name.toUpperCase()}: ${R.jumps} JUMP${R.jumps === 1 ? '' : 'S'}, ${Math.round(R.ly)} LY, ${R.runsOutAt < 0 ? 'FUELED' : `FUEL FOR ${R.runsOutAt}`}`;
    text(ctx, cut(l, 52), 4, 19, AMBER);
    text(ctx, `${gal.clearKey || 'X'} CLEARS IT`, 4, 26, DIM);
  }
  if (gal.far) text(ctx, 'THE SETTLED REGIONS · ZOOM IN FOR STARS', 4, gal.route ? 33 : 19, DIM);
  panel(ctx, 214 + SX, 14, 102, H - 30, 0.85);
  if (gal.fp) drawFilters(ctx, gal.fp, gal.far ? null : gal.shown, SX, H);
  else if (gal.bm) drawBookmarks(ctx, gal.bm, SX, H);
  else if (sel && sel.lines) {
    let yy = 18;
    const last = gal.filter ? H - 45 : H - 24; // room at the foot for what the filter leaves out
    sel.lines.forEach((l, i) => { for (const w of wrap(l, 24)) { if (yy > last) return; text(ctx, w.toUpperCase(), 218 + SX, yy, i === 0 ? AMBER : i === 1 ? WHITE : !sel.reach && i === 3 ? RED : l.startsWith(' *') ? GREEN : DIM); yy += 7; } if (i === 1 || i === 3) yy += 2; });
  } else text(ctx, 'PICK A STAR', 218 + SX, 18, DIM);
  if (gal.filter && !gal.fp && !gal.bm) wrap(`FILTER: ${gal.filter}`.toUpperCase(), 24).slice(0, 3).forEach((l, i, a) => text(ctx, l, 218 + SX, H - 18 - (a.length - i) * 7, AMBER));
  if (!gal.stars.length) text(ctx, 'NO STARS HERE', 8, 24, DIM);
  const lines = hints || ['WASD MOVE  R/F UP, DOWN  Q/E T/G OR DRAG TURN  WHEEL ZOOM  TAB FILTER  B MARK', 'CLICK PICK  ENTER PLOT ROUTE  X CLEAR IT  2 ITS SYSTEM  H YOU  M MARKS  3 CLOSE'];
  lines.forEach((l, i) => text(ctx, l, 4, H - 15 + i * 7, DIM));
}

/**
 * The filter panel, in the galaxy map's: fp { rows (filterRows), states (rowState each), sel, colors (by class), hints }.
 * Each row's place is left in fp.boxes ({ i, y0, y1, track? }), for the mouse.
 */
function drawFilters(ctx, fp, shown, SX = 0, H = H0) {
  const x = 218 + SX, top = 28, lines = Math.max(16, Math.floor((H - 64) / 7));
  text(ctx, 'FILTERS', x, 18, GREEN);
  if (shown != null) { const t = `${shown} SHOWN`; text(ctx, t, 312 + SX - textWidth(t), 18, DIM); }
  // what's drawn: each group's name, then its rows (a slider takes two lines)
  const disp = [];
  let g = null, ln = 0;
  fp.rows.forEach((r, i) => {
    if (r.group !== g) { g = r.group; disp.push({ head: g, ln: ln++ }); }
    const h = r.kind === 'slider' ? 2 : 1;
    disp.push({ r, i, h, ln }); ln += h;
  });
  const selD = disp.find((d) => d.i === fp.sel) || disp[1];
  const first = Math.max(0, Math.min(ln - lines, selD.ln - Math.floor(lines / 2)));
  fp.boxes = [];
  for (const d of disp) {
    const l0 = d.ln - first;
    if (l0 < 0 || l0 + (d.h || 1) > lines) continue;
    const y = top + l0 * 7;
    if (d.head) { text(ctx, d.head, x, y, [150, 170, 160]); rect(ctx, DIM, x + textWidth(d.head) + 2, y + 2, 312 + SX - x - textWidth(d.head) - 2, 1, 0.35); continue; }
    const st = fp.states[d.i], on = d.i === fp.sel, r = d.r, box = { i: d.i, y0: y - 1, y1: y - 1 + d.h * 7 };
    if (on) rect(ctx, [40, 70, 60], 216 + SX, y - 1, 98, d.h * 7, 0.9);
    if (r.kind === 'check') {
      rect(ctx, on ? WHITE : DIM, x, y, 5, 5, 0.9); rect(ctx, [4, 8, 10], x + 1, y + 1, 3, 3);
      if (st.on) rect(ctx, GREEN, x + 1, y + 1, 3, 3);
      text(ctx, cut(r.label.toUpperCase(), r.cls ? 19 : 21), x + 8, y, st.on ? (on ? WHITE : [200, 215, 210]) : DIM);
      if (r.cls && fp.colors[r.cls]) rect(ctx, fp.colors[r.cls], 309 + SX, y + 1, 3, 3, st.on ? 1 : 0.35);
    } else if (r.kind === 'slider') {
      text(ctx, r.label.toUpperCase(), x, y, on ? WHITE : [200, 215, 210]);
      const v = st.text.toUpperCase();
      text(ctx, v, 312 + SX - textWidth(v), y, AMBER);
      // the track, a tick at each stop, the knob; lit on the side it lets through
      const x0 = x + 2, x1 = 310 + SX, ty = y + 9, kx = Math.round(x0 + (x1 - x0) * st.at);
      rect(ctx, DIM, x0, ty, x1 - x0 + 1, 1, 0.5);
      for (let k = 0; k <= 10; k++) px(ctx, DIM, Math.round(x0 + ((x1 - x0) * k) / 10), ty + 1, 0.8);
      if (r.id === 'popMin') rect(ctx, AMBER, kx, ty, x1 - kx + 1, 1, 0.8); else rect(ctx, AMBER, x0, ty, kx - x0 + 1, 1, 0.8);
      rect(ctx, on ? WHITE : AMBER, kx - 1, ty - 2, 3, 5);
      box.track = { x0, x1, y: ty };
    } else {
      text(ctx, `> ${r.label.toUpperCase()}`, x, y, on ? WHITE : AMBER);
    }
    fp.boxes.push(box);
  }
  (fp.hints || []).forEach((l, i) => text(ctx, l, x, H - 32 + i * 7, DIM));
}

// ───────── the full-spectrum scanner ─────────
/**
 * The scanner's view: F { sysName, honked, tune (0..1), prog (resolving, 0..1), signals: [{ at, c, h, level }],
 * focus: { b (the world's sim record), name, label, level } | null, resolved, total, value, hint, texSeed, t }.
 */
export function drawFss(ctx, F) {
  backdrop(ctx, [4, 8, 14], 0.96);
  text(ctx, `FULL-SPECTRUM SCAN · ${F.sysName.toUpperCase()}`, 4, 3, GREEN);
  const st = `${F.resolved}/${F.total} RESOLVED · ${F.value.toLocaleString('en-US')} CR OF DATA`;
  text(ctx, st, W - 4 - textWidth(st), 3, AMBER);
  // the viewer: what's under the tuner, static if nothing is
  const vx = 60, vy = 16, vw = 200, vh = 104;
  rect(ctx, [10, 18, 26], vx, vy, vw, vh, 1);
  for (let i = 0; i < 260; i++) { const k = hash(i, Math.floor(F.t * 12), 71); px(ctx, [60, 90, 110], vx + hash(i, 1, 72) * vw, vy + k * vh, 0.25); }
  if (!F.honked) {
    text(ctx, 'NO SIGNALS YET', vx + vw / 2 - textWidth('NO SIGNALS YET') / 2, vy + 42, DIM);
    text(ctx, 'SEND THE DISCOVERY SCAN', vx + vw / 2 - textWidth('SEND THE DISCOVERY SCAN') / 2, vy + 52, AMBER);
  } else if (F.focus) {
    const f = F.focus;
    if (f.level >= 1) drawBody(ctx, vx + vw / 2, vy + vh / 2 - 6, 30, f.b, [0.55, 0.45, 0.7], F.texSeed, F.t);
    else { for (let r = 22; r > 2; r -= 4) rect(ctx, [80, 130, 150], vx + vw / 2 - r, vy + vh / 2 - 6, r * 2, 1, 0.15 + (22 - r) / 60); text(ctx, '?', vx + vw / 2 - 1, vy + vh / 2 - 8, WHITE); }
    text(ctx, f.name.toUpperCase(), vx + 4, vy + vh - 16, f.level ? WHITE : DIM);
    if (f.label) text(ctx, `${f.label.toUpperCase()}${f.level >= 2 ? ' · MAPPED' : ''}`, vx + 4, vy + vh - 8, f.level >= 2 ? GREEN : DIM);
  } else text(ctx, 'TUNE TO A SIGNAL', vx + vw / 2 - textWidth('TUNE TO A SIGNAL') / 2, vy + 46, DIM);
  if (F.prog > 0) { rect(ctx, DIM, vx, vy + vh + 2, vw, 2, 0.3); rect(ctx, AMBER, vx, vy + vh + 2, vw * F.prog, 2, 0.9); }
  // the band: each world's signal along it, the tuner's needle
  const bx = 12, bw = W - 24, by = 150;
  rect(ctx, [20, 34, 44], bx, by - 18, bw, 22, 0.9);
  for (let k = 0; k <= 20; k++) rect(ctx, DIM, bx + (bw * k) / 20, by + 1, 1, k % 5 ? 2 : 4, 0.5);
  if (F.honked) for (const g of F.signals) {
    const x = Math.round(bx + g.at * bw);
    rect(ctx, g.level ? g.c : mix(g.c, [80, 90, 100], 0.5), x - 1, by - g.h, 3, g.h, g.level ? 1 : 0.8);
    if (g.level >= 2) px(ctx, GREEN, x, by - g.h - 2);
  }
  const nx = Math.round(bx + F.tune * bw);
  rect(ctx, WHITE, nx, by - 18, 1, 24, 0.9); rect(ctx, WHITE, nx - 2, by - 19, 5, 1);
  text(ctx, F.hint, 4, H - 9, DIM);
}

/** The bookmark list, in the galaxy map's panel: bm { list (from bookmarkList), sel, hints }. */
function drawBookmarks(ctx, bm, SX = 0, H = H0) {
  const x = 218 + SX, list = bm.list, rows = Math.max(7, Math.floor((H - 68) / 16));
  text(ctx, `BOOKMARKS ${list.length}`, x, 18, BOOKMARK_C);
  if (!list.length) {
    ['NONE YET.', '', 'B ON THE GALAXY MAP', 'MARKS THE PICKED STAR;', 'B ON A SYSTEM MAP', 'MARKS A WORLD OR PORT;', 'SHIFT+B ON THE', 'NAVIGATION LIST.'].forEach((l, i) => text(ctx, l, x, 29 + i * 7, DIM));
  }
  const sel = Math.max(0, Math.min(list.length - 1, bm.sel)), top = Math.max(0, Math.min(list.length - rows, sel - Math.floor(rows / 2)));
  for (let i = 0; i < rows && top + i < list.length; i++) {
    const b = list[top + i], y = 28 + i * 16, on = top + i === sel;
    if (on) rect(ctx, [60, 40, 55], 216 + SX, y - 1, 98, 15, 0.9);
    ribbon(ctx, x, y, BOOKMARK_C, b.id ? 0.6 : 1);
    text(ctx, cut(String(b.name).toUpperCase(), 22), x + 5, y, on ? WHITE : [210, 200, 205]);
    const where = b.id ? `${b.kind} · ${b.sysName}` : `${b.ly < 0.05 ? 'here' : `${b.ly.toFixed(1)} ly`}`;
    text(ctx, cut(where.toUpperCase(), b.id ? 23 : 23), x + 5, y + 7, DIM);
  }
  if (list.length > rows) text(ctx, `${sel + 1}/${list.length}`, 312 + SX - textWidth(`${sel + 1}/${list.length}`), 18, DIM);
  (bm.hints || ['ENTER GO  DEL TAKE OFF', 'M CLOSE']).forEach((l, i) => text(ctx, l, x, H - 32 + i * 7, DIM));
}

// ───────── a port's services ─────────
const PLAN_DAYS = 14; // (as src/flight/finance.js has it)
export const TABS = ['MISSIONS', 'HAND IN', 'ACTIVE', 'MARKET', 'CARTOGRAPHICS', 'OUTFIT', 'SHIPYARD', 'CREW', 'REFUEL', 'REPAIR', 'PILOT', 'CONCOURSE', 'LAUNCH'];
/** Every outfitting option, by slot, as rows. */
export function outfitRows(profile, mounts = 4) {
  // first, what's yours rather than the ship's: the translator
  const rows = [{ slot: 'personal', ...PARLEY, fitted: !!profile.translator, personal: true }];
  for (const [slot, opts] of Object.entries(OUTFIT)) {
    if (/^util(\d)$/.test(slot) && +slot.slice(4) > mounts) continue; // the ship's own number of utility mounts
    for (const o of opts) rows.push({ slot, ...o, fitted: ((profile.outfit || {})[slot] || opts[0].id) === o.id });
  }
  // and what you carry on foot, for a job inside (src/walk/fight.js)
  rows.push(...footRows(profile.kit || newKit()));
  return rows;
}
/** svc: { port, board, active, profile, note }; ui: { tab, sel, focus ('menu' | 'list') }. */
export function drawServices(ctx, svc, ui) {
  const { port, profile } = svc;
  backdrop(ctx, [3, 6, 9], 0.93);
  text(ctx, port.name.toUpperCase(), 4, 3, GREEN);
  text(ctx, `${factionName(port.faction).toUpperCase()} · ${standingWord(profile.standing[port.faction]).toUpperCase()}`, 4, 10, DIM);
  const cr = `CR ${Math.round(profile.credits).toLocaleString('en-US')}`;
  text(ctx, cr, W - textWidth(cr) - 4, 3, AMBER);
  const fh = `FUEL ${Math.round(profile.fuel * 100)}%  HULL ${Math.round(profile.hull * 100)}%`;
  text(ctx, fh, W - textWidth(fh) - 4, 10, profile.fuel < 0.25 || profile.hull < 0.5 ? RED : DIM);
  // the menu
  TABS.forEach((t, i) => {
    const y = 22 + i * 10, on = i === ui.tab;
    if (on) rect(ctx, ui.focus === 'menu' ? [50, 90, 70] : [30, 50, 42], 3, y - 2, 60, 9);
    text(ctx, t, 6, y, on ? WHITE : DIM);
  });
  panel(ctx, 66, 18, 250, 150, 0.6);
  const X = 70, Y = 22;
  const tab = TABS[ui.tab];
  const listRows = (items, fmt) => {
    ui.sel = Math.max(0, Math.min(items.length - 1, ui.sel || 0));
    // eight at a time, scrolling with the selection
    const top = Math.max(0, Math.min(items.length - 8, ui.sel - 4));
    if (items.length > 8) { const t = `${ui.sel + 1}/${items.length}`; text(ctx, t, X + 240 - textWidth(t), Y + 64, DIM); }
    items.slice(top, top + 8).forEach((it, i0) => {
      const i = i0, on = ui.focus === 'list' && top + i0 === ui.sel;
      if (on) rect(ctx, [40, 70, 60], X - 2, Y + i * 8 - 1, 244, 8, 0.9);
      const [l, r, col] = fmt(it);
      text(ctx, cut(l, 46), X, Y + i * 8, col || WHITE);
      if (r) text(ctx, r, X + 240 - textWidth(r), Y + i * 8, col || AMBER);
    });
    const it = items[ui.sel];
    return it;
  };
  if (tab === 'MISSIONS') {
    const taken = new Set(profile.missions.map((m) => m.id));
    const it = listRows(svc.board, (m) => [m.title.toUpperCase(), taken.has(m.id) ? 'TAKEN' : `${m.reward.toLocaleString('en-US')} CR`, taken.has(m.id) ? DIM : WHITE]);
    if (it) { wrap(it.text, 60).slice(0, 5).forEach((s, i) => text(ctx, s, X, Y + 72 + i * 7, DIM)); text(ctx, `${Math.round((it.deadline - svc.mt) / 3600)} H TO DO IT · +${it.stand} STANDING`, X, Y + 112, DIM); }
    text(ctx, ui.focus === 'list' ? `ENTER ACCEPT (${profile.missions.length}/${MAX_MISSIONS} IN HAND)` : 'ENTER OR RIGHT: THE BOARD', X, Y + 136, AMBER);
  } else if (tab === 'HAND IN') {
    // the missions finished here, to be paid for; and what the last one came to
    const h = svc.handed;
    if (h) {
      panel(ctx, X - 2, Y + 64, 244, 44, 0.95);
      text(ctx, 'MISSION COMPLETE', X + 4, Y + 68, GREEN);
      text(ctx, cut(h.title.toUpperCase(), 58), X + 4, Y + 77, WHITE);
      text(ctx, `+${h.reward.toLocaleString('en-US')} CR`, X + 4, Y + 87, AMBER);
      text(ctx, `BALANCE ${Math.round(h.credits).toLocaleString('en-US')} CR   +${h.stand} STANDING, ${factionName(h.faction).toUpperCase()}`, X + 4, Y + 97, DIM);
    }
    const it = listRows(svc.ready, (m) => [m.title.toUpperCase(), `+${m.reward.toLocaleString('en-US')} CR`, GREEN]);
    if (!svc.ready.length) {
      text(ctx, 'NOTHING TO HAND IN HERE', X, Y, DIM);
      const away = svc.active.filter((m) => !m.ready);
      if (away.length) text(ctx, `${away.length} UNDER WAY: SEE ACTIVE`, X, Y + 9, DIM);
    } else if (it && !h) { wrap(it.text, 60).slice(0, 3).forEach((s, i) => text(ctx, s, X, Y + 72 + i * 7, DIM)); text(ctx, `+${it.stand} STANDING · FROM ${it.issuer.name.toUpperCase()}`, X, Y + 96, DIM); }
    text(ctx, ui.focus === 'list' ? (svc.ready.length ? 'ENTER HAND IN AND BE PAID' : 'LEFT: BACK') : `ENTER OR RIGHT: ${svc.ready.length} TO HAND IN`, X, Y + 136, AMBER);
  } else if (tab === 'ACTIVE') {
    const away = (m) => (m.kind === 'delivery' ? m.dest.system !== svc.system : m.system !== svc.system);
    const it = listRows(svc.active, (m) => [m.title.toUpperCase(), away(m) ? (m.kind === 'delivery' ? `TO ${m.dest.sysName.toUpperCase()}` : 'ELSEWHERE') : m.ready ? 'READY: HAND IN' : m.stage === 'return' ? 'GO BACK' : m.kind === 'cz' ? `${m.kills}/${m.need} SHIPS` : 'UNDER WAY', m.ready ? GREEN : WHITE]);
    if (it) { wrap(it.text, 60).slice(0, 4).forEach((s, i) => text(ctx, s, X, Y + 72 + i * 7, DIM)); text(ctx, `${Math.max(0, Math.round((it.deadline - svc.mt) / 60))} MIN LEFT · ${it.reward.toLocaleString('en-US')} CR · FROM ${it.issuer.name.toUpperCase()}`, X, Y + 104, DIM); }
    if (!svc.active.length) text(ctx, 'NO MISSIONS IN HAND', X, Y, DIM);
    text(ctx, ui.focus === 'list' ? 'ENTER TARGET IT (ELSEWHERE: PLOT THE ROUTE)  DELETE ABANDON' : 'ENTER OR RIGHT: YOUR MISSIONS', X, Y + 136, AMBER);
  } else if (tab === 'OUTFIT') {
    const rows = outfitRows(profile, svc.utilMounts ?? 4);
    ui.sel = Math.max(0, Math.min(rows.length - 1, ui.sel || 0));
    const top = Math.max(0, Math.min(rows.length - 10, ui.sel - 5));
    rows.slice(top, top + 10).forEach((it, i) => {
      const on = ui.focus === 'list' && top + i === ui.sel, y = Y + i * 8;
      if (on) rect(ctx, [40, 70, 60], X - 2, y - 1, 244, 8, 0.9);
      text(ctx, `${(it.slotName || SLOT_NAMES[it.slot] || 'Personal').toUpperCase()}: ${it.name.toUpperCase()}`, X, y, it.fitted ? GREEN : WHITE);
      const r = it.fitted ? (it.personal || it.foot ? (it.foot && it.foot.kind === 'ammo' ? 'FULL' : 'OWNED') : 'FITTED') : `${it.price ? `${it.price.toLocaleString('en-US')} CR` : 'STOCK'}${it.count != null ? ` · ${it.count}` : ''}`;
      text(ctx, r, X + 240 - textWidth(r), y, it.fitted ? GREEN : AMBER);
    });
    const it = rows[ui.sel];
    if (it && ui.focus === 'list') wrap(it.text, 60).forEach((s, i) => text(ctx, s, X, Y + 92 + i * 7, DIM));
    text(ctx, ui.focus !== 'list' ? 'ENTER OR RIGHT: WHAT CAN BE FITTED HERE' : it && it.foot ? 'ENTER BUY IT (CARRIED ON FOOT, FOR A JOB INSIDE)' : it && it.personal ? (it.fitted ? 'YOURS: IT GOES WHEREVER YOU GO, WHATEVER YOU FLY' : 'ENTER BUY IT (YOURS, WHATEVER SHIP YOU FLY)') : 'ENTER FIT IT (HALF THE OLD ONE\'S PRICE BACK)', X, Y + 136, AMBER);
  } else if (tab === 'CARTOGRAPHICS') {
    if (!svc.carto) text(ctx, 'NO CARTOGRAPHERS AT A SETTLEMENT: A STATION HAS THEM', X, Y, DIM);
    else {
      const total = svc.carto.reduce((a, u) => a + u.value, 0);
      text(ctx, 'EXPLORATION DATA, SYSTEM BY SYSTEM', X, Y, DIM);
      svc.carto.slice(0, 10).forEach((u, i) => {
        text(ctx, cut(u.name.toUpperCase(), 30), X, Y + 10 + i * 8, WHITE);
        text(ctx, `${u.worlds} WORLD${u.worlds === 1 ? '' : 'S'}`, X + 130, Y + 10 + i * 8, DIM);
        const v = `${u.value.toLocaleString('en-US')} CR`; text(ctx, v, X + 240 - textWidth(v), Y + 10 + i * 8, AMBER);
      });
      if (!svc.carto.length) text(ctx, 'NOTHING UNSOLD. SCAN A SYSTEM (\') AND MAP ITS WORLDS', X, Y + 10, DIM);
      if (svc.carto.length > 10) text(ctx, `AND ${svc.carto.length - 10} MORE`, X, Y + 92, DIM);
      text(ctx, `IN ALL: ${total.toLocaleString('en-US')} CR`, X, Y + 104, GREEN);
      ['RARE WORLDS PAY MOST; A MAPPED ONE SEVERAL TIMES ITS SCAN.', 'FIRST TO CHART A SYSTEM NOBODY LIVES IN: HALF AGAIN.'].forEach((l, i) => text(ctx, l, X, Y + 116 + i * 7, DIM));
      text(ctx, total > 0 ? 'ENTER SELL IT ALL' : '', X, Y + 136, AMBER);
    }
  } else if (tab === 'MARKET') {
    const M = svc.market || [], held = svc.held || {};
    if (!M.length) text(ctx, 'NO MARKET: NOBODY HERE TO TRADE WITH', X, Y, DIM);
    else {
      const R = (s2, x, y, c) => text(ctx, s2, x - textWidth(s2), y, c);
      text(ctx, 'COMMODITY', X, Y, DIM); R('BUY', X + 150, Y, DIM); R('SELL', X + 186, Y, DIM); R('STOCK', X + 218, Y, DIM); R('HOLD', X + 242, Y, DIM);
      ui.sel = Math.max(0, Math.min(M.length - 1, ui.sel || 0));
      const n = 11, top = Math.max(0, Math.min(M.length - n, ui.sel - Math.floor(n / 2)));
      for (let i = 0; i < n && top + i < M.length; i++) {
        const c = M[top + i], y = Y + 9 + i * 8, on = ui.focus === 'list' && top + i === ui.sel;
        if (on) rect(ctx, [40, 70, 60], X - 2, y - 1, 244, 8, 0.9);
        const col = c.made ? GREEN : c.wanted ? AMBER : WHITE;
        text(ctx, cut(c.name.toUpperCase(), 26), X, y, col);
        R(c.buy != null ? c.buy.toLocaleString('en-US') : '-', X + 150, y, c.buy != null ? WHITE : DIM);
        R(c.sell.toLocaleString('en-US'), X + 186, y, c.wanted ? AMBER : WHITE);
        R(c.buy != null ? String(c.stock) : c.wanted ? 'WANTED' : '-', X + 218, y, DIM);
        R(held[c.name] ? String(held[c.name]) : '', X + 242, y, GREEN);
      }
      const it = M[ui.sel];
      if (it) {
        const mine = (profile.cargo || []).filter((x) => x.name === it.name && x.kind === 'commodity');
        const paid = mine.length ? Math.round(mine.reduce((a, x) => a + x.value, 0) / mine.length) : null;
        text(ctx, cut(`${it.cat} · ${it.made ? 'made here: cheap' : it.wanted ? 'wanted here: dear' : 'traded here'} · galactic average ${it.base.toLocaleString('en-US')} cr${paid ? ` · you paid ${paid.toLocaleString('en-US')}` : ''}`.toUpperCase(), 60), X, Y + 100, DIM);
      }
      text(ctx, `HOLD ${(profile.cargo || []).length} / ${svc.cargoMax} T`, X, Y + 112, WHITE);
      text(ctx, 'GREEN: MADE HERE, CHEAP  AMBER: WANTED HERE, DEAR', X, Y + 122, DIM);
      text(ctx, ui.focus === 'list' ? 'ENTER BUY 1 T  DEL (X) SELL 1 T' : 'ENTER OR RIGHT: THE MARKET', X, Y + 136, AMBER);
    }
  } else if (tab === 'SHIPYARD') {
    const Y2 = svc.yard ? svc.yard : null;
    if (!Y2) { text(ctx, 'NO SHIPYARD AT A SETTLEMENT: A STATION HAS ONE', X, Y, DIM); }
    else {
      const it = listRows(Y2.rows, (r) => [r.label.toUpperCase(), r.right.toUpperCase(), r.col]);
      text(ctx, `FLYING: ${Y2.flying.toUpperCase()}`, X, Y + 66, GREEN);
      // the ship itself, turning, in a window at the right
      const PX = X + 146, PY = Y + 70, PW = 96, PH = 54;
      rect(ctx, [10, 14, 18], PX - 1, PY - 1, PW + 2, PH + 2, 0.95); rect(ctx, [30, 44, 40], PX - 1, PY + PH, PW + 2, 1);
      if (Y2.preview) ctx.drawImage(Y2.preview, PX, PY);
      const T = it && it.type, P = Y2.plan;
      if (it && it.kind === 'pay' && P) {
        // the plan: who it's with, what's owed, how long is left
        const left = P.due - Y2.mt, days = left / 86400;
        const L = [[`OWED TO ${P.issuer.name.toUpperCase()}`, WHITE], [`${Math.round(P.owed).toLocaleString('en-US')} CR, ${left > 0 ? `DUE IN ${days < 1 ? `${Math.max(1, Math.ceil(left / 3600))} H` : `${Math.ceil(days)} D`}` : 'OVERDUE'}`, left > 86400 ? AMBER : RED], [`PAID SO FAR ${Math.round(P.paid).toLocaleString('en-US')} CR`, DIM], ['INTEREST 1.5% A DAY ON WHAT IS OWED', DIM], [left > 0 ? 'UNPAID AT THE DUE DATE, THEY' : 'RECOVERY AGENTS ARE AFTER YOU:', left > 0 ? DIM : RED], [left > 0 ? 'SEND RECOVERY AGENTS AFTER YOU' : 'DOCK AND PAY, OR LOSE IT ALL', left > 0 ? DIM : RED]];
        L.forEach(([l, c], i) => text(ctx, cut(l, 36), X, Y + 76 + i * 7, c));
      } else if (T) {
        const sp = T.spec, guns = T.hardpoints ? `${T.hardpoints.length} ${[...new Set(T.hardpoints.map((h) => h.size))].join('/')}` : '4 + MINING';
        const L = it.kind === 'plan'
          ? [`${it.q.down.toLocaleString('en-US')} CR DOWN (A FIFTH)`, `${it.q.owed.toLocaleString('en-US')} CR OWED, 1.5% A DAY`, `${PLAN_DAYS} DAYS TO PAY IT ALL OFF`, `AT THE DUE DATE: ${it.q.ifLate.toLocaleString('en-US')} CR`, 'PAY AT ANY STATION\'S SHIPYARD', 'IN DEFAULT: RECOVERY AGENTS']
          : [`TOP SPEED ${Math.round(sp.vmax * 1000)}  BOOST ${Math.round(sp.boost * 1000)} M/S`, `PITCH ${Math.round((sp.rates[0] * 180) / Math.PI)}  ROLL ${Math.round((sp.rates[2] * 180) / Math.PI)} DEG/S`, `ARMOR X${T.armor.toFixed(1)}  SHIELDS X${T.shieldK.toFixed(1)}`, `GUNS ${guns.toUpperCase()}`, `HOLD ${T.cargo} T  TANK ${T.tank} T`, `JUMP ${T.jump.range} LY  UTILITY ${T.utility}  PAD ${PAD_SIZES[shipSize(T)].name.toUpperCase()}`];
        L.forEach((l, i) => text(ctx, cut(l, 36), X, Y + 76 + i * 7, it.kind === 'plan' && i === 5 ? AMBER : WHITE));
        wrap(T.text, 36).slice(0, 2).forEach((l, i) => text(ctx, l.toUpperCase(), X, Y + 119 + i * 7, DIM));
      }
      const hint = !it ? '' : it.kind === 'buy' ? 'ENTER BUY IT OUTRIGHT (AGAIN TO BE SURE)' : it.kind === 'plan' ? 'ENTER BUY IT ON THE PLAN (AGAIN TO BE SURE)' : it.kind === 'pay' ? 'ENTER PAY ALL YOU CAN (AGAIN TO BE SURE)' : T && T.id === 'survey' ? 'ENTER FLY IT INSTEAD' : 'ENTER FLY IT INSTEAD  DEL SELL IT (80%)';
      text(ctx, ui.focus === 'list' ? hint : 'ENTER OR RIGHT: THE SHIPYARD', X, Y + 136, AMBER);
    }
  } else if (tab === 'CREW') {
    // svc.crew: { rows: [{ kind: 'mine' | 'hire', rec, label, right, col }], berths, aboard }; null at a settlement
    const C = svc.crew;
    if (!C) { text(ctx, 'NO CREW LOUNGE AT A SETTLEMENT: A STATION HAS ONE', X, Y, DIM); }
    else {
      const it = listRows(C.rows, (r) => [r.label.toUpperCase(), r.right.toUpperCase(), r.col]);
      if (!C.rows.length) text(ctx, 'NOBODY LOOKING FOR A BERTH TODAY', X, Y, DIM);
      text(ctx, `CREW ${C.mine} / ${C.max}  BERTHS ON THIS SHIP: ${C.berths}${C.mine > C.berths ? `  (${C.mine - C.berths} WAITING ON THE SURVEY SHIP)` : ''}`, X, Y + 66, GREEN);
      text(ctx, `THEIR SHARE OF WHAT YOU EARN: ${C.share}%`, X, Y + 74, C.share ? AMBER : DIM);
      const R = it && it.rec;
      if (R) {
        text(ctx, `${R.name.toUpperCase()}: ${R.skillName.toUpperCase()} ${R.roleName.toUpperCase()}`, X, Y + 86, WHITE);
        wrap(it.text, 60).slice(0, 2).forEach((l, i) => text(ctx, l.toUpperCase(), X, Y + 94 + i * 7, DIM));
        text(ctx, it.kind === 'hire' ? `SIGNS ON FOR ${R.fee.toLocaleString('en-US')} CR, THEN TAKES ${R.share}%` : `TAKES ${R.share}% OF WHAT YOU EARN`, X, Y + 112, WHITE);
      }
      const hint = !it ? '' : it.kind === 'hire' ? 'ENTER SIGN THEM ON (AGAIN TO BE SURE)' : 'DEL LET THEM GO (AGAIN TO BE SURE)';
      text(ctx, ui.focus === 'list' ? hint : 'ENTER OR RIGHT: THE CREW LOUNGE', X, Y + 136, AMBER);
    }
  } else if (tab === 'REFUEL') {
    const c = fuelCost(profile, svc.fuelK);
    text(ctx, `FUEL ${Math.round(profile.fuel * 100)}%`, X, Y, WHITE);
    rect(ctx, DIM, X, Y + 10, 100, 4, 0.4); rect(ctx, profile.fuel < 0.25 ? RED : GREEN, X, Y + 10, 100 * profile.fuel, 4);
    text(ctx, c > 0 ? `FILL THE TANK: ${c.toLocaleString('en-US')} CR` : 'THE TANK IS FULL', X, Y + 22, AMBER);
    text(ctx, 'SUPERCRUISE BURNS FUEL; THE THRUSTERS DO NOT.', X, Y + 40, DIM);
    text(ctx, 'ENTER REFUEL', X, Y + 136, AMBER);
  } else if (tab === 'REPAIR') {
    const c = repairCost(profile, svc.repairK);
    text(ctx, `HULL ${Math.round(profile.hull * 100)}%`, X, Y, WHITE);
    rect(ctx, DIM, X, Y + 10, 100, 4, 0.4); rect(ctx, profile.hull < 0.5 ? RED : GREEN, X, Y + 10, 100 * profile.hull, 4);
    text(ctx, c > 0 ? `REPAIR THE HULL: ${c.toLocaleString('en-US')} CR` : 'THE HULL IS SOUND', X, Y + 22, AMBER);
    text(ctx, 'KNOCKS ON THE STATION AND HARD LANDINGS DAMAGE IT.', X, Y + 40, DIM);
    text(ctx, 'ENTER REPAIR', X, Y + 136, AMBER);
  } else if (tab === 'PILOT') {
    const rk = rankOf(profile.earned);
    const lines = [[`RANK: ${rk.name.toUpperCase()}`, WHITE], [rk.next ? `${rk.toNext.toLocaleString('en-US')} CR MORE TO ${rk.next.toUpperCase()}` : 'THE TOP RANK', DIM], [`CREDITS ${Math.round(profile.credits).toLocaleString('en-US')}  EARNED ${Math.round(profile.earned).toLocaleString('en-US')}`, DIM], [`MISSIONS DONE ${profile.done}  FAILED ${profile.failed}`, DIM], [`KILLS ${profile.kills || 0}  NOTORIETY ${profile.notoriety || 0}/10  JUMPS ${profile.jumps || 0}`, (profile.notoriety || 0) > 3 ? RED : DIM], [`BOUNTIES TO CLAIM: ${(profile.vouchers || []).reduce((a, v) => a + v.amount, 0).toLocaleString('en-US')} CR`, DIM], [`CARGO ${(profile.cargo || []).length}/${svc.cargoMax ?? CARGO_MAX}: ${(profile.cargo || []).reduce((a, v) => a + v.value, 0).toLocaleString('en-US')} CR OF SALVAGE`, DIM], [`CREW ${(profile.crew || []).length}  PAID IN SHARES ${Math.round(profile.crewPaid || 0).toLocaleString('en-US')} CR`, DIM], [profile.plan ? `PAYMENT PLAN: ${Math.round(profile.plan.owed).toLocaleString('en-US')} CR OWED ON THE ${profile.plan.name.toUpperCase()}` : 'NO PAYMENT PLAN', profile.plan ? AMBER : DIM], ['', DIM], ['STANDING', GREEN]];
    for (const [f, v] of Object.entries(profile.standing)) lines.push([`${factionName(f).toUpperCase()}: ${standingWord(v).toUpperCase()} (${v > 0 ? '+' : ''}${v})`, DIM]);
    if (!Object.keys(profile.standing).length) lines.push(['NO ONE KNOWS YOU YET', DIM]);
    lines.forEach(([s, c], i) => text(ctx, s, X, Y + i * 8, c));
  } else if (tab === 'CONCOURSE') {
    if (port.kind !== 'station') text(ctx, 'NO CONCOURSE AT A SETTLEMENT: A STATION HAS ONE', X, Y, DIM);
    else {
      text(ctx, 'ENTER: UP FROM THE HELM AND DOWN THE GANGWAY', X, Y, AMBER);
      text(ctx, 'ONTO THE CONCOURSE: THE CONTRACTS OFFICE, THE', X, Y + 16, DIM);
      text(ctx, 'OUTFITTER, THE MARKET, THE BAR AND THE LOUNGE.', X, Y + 24, DIM);
      text(ctx, 'THE GANGWAY AT THE PAD GATE BRINGS YOU BACK.', X, Y + 40, DIM);
    }
  } else if (tab === 'LAUNCH') {
    text(ctx, port.kind === 'station' ? 'ENTER LAUNCH: UP OFF THE PAD, OUT THROUGH THE SLOT' : 'ENTER LAUNCH: LIFT OFF THE PAD', X, Y, AMBER);
  }
  if (svc.note) { const s = svc.note.toUpperCase(), w = textWidth(s); rect(ctx, [0, 0, 0], W / 2 - w / 2 - 3, H - 11, w + 6, 9, 0.8); text(ctx, s, W / 2 - w / 2, H - 9, WHITE); }
  else text(ctx, 'UP/DOWN  RIGHT/ENTER  LEFT BACK  ESC CLOSE', 4, H - 8, DIM);
}

export { clamp01, css };

/**
 * The options: the UI's size (a slider), invert Y on foot and flying, and back. o: { sel, size (asked, 0..1),
 * shown (what this screen can draw), invertWalk, invertFly }. Returns each row's box (the slider's with its track's ends).
 */
export function drawOptions(ctx, o) {
  backdrop(ctx, [0, 0, 0], 0.55);
  const w = 220, h = 92, x = Math.round((W - w) / 2), y = Math.round((H - h) / 2);
  panel(ctx, x, y, w, h, 0.94);
  text(ctx, 'OPTIONS', x + 8, y + 7, GREEN);
  const rows = [['UI SIZE', null], ['INVERT Y ON FOOT', o.invertWalk ? 'ON' : 'OFF'], ['INVERT Y FLYING', o.invertFly ? 'ON' : 'OFF'], ['BACK', null]];
  const boxes = rows.map(([label, v], i) => {
    const yy = y + 22 + i * 14, box = [x + 4, yy - 3, w - 8, 12], on = i === o.sel;
    if (on) rect(ctx, [36, 70, 58], ...box, 0.9);
    text(ctx, label, x + 10, yy, on ? WHITE : GREEN);
    if (i === 0) {
      // the slider: its track, its fill, the knob, the size it's at (and what this screen can draw of it)
      const t0 = x + 64, t1 = x + w - 52, k = (o.size - 0.4) / 0.6, kx = Math.round(t0 + k * (t1 - t0));
      rect(ctx, [30, 44, 40], t0, yy + 1, t1 - t0, 3); rect(ctx, on ? [120, 230, 170] : [80, 150, 120], t0, yy + 1, kx - t0, 3);
      rect(ctx, on ? WHITE : [180, 220, 200], kx - 1, yy - 1, 3, 7);
      const pct = `${Math.round(o.size * 100)}%`;
      text(ctx, pct, x + w - 10 - textWidth(pct), yy, on ? WHITE : AMBER);
      box.slider = [t0, t1];
    } else if (v) text(ctx, v, x + w - 10 - textWidth(v), yy, on ? WHITE : AMBER);
    return box;
  });
  const note = Math.abs(o.shown - o.size) > 0.02 ? `THIS SCREEN DRAWS IT AT ${Math.round(o.shown * 100)}% (WHOLE PIXELS)` : 'LEFT/RIGHT ADJUST  ENTER TOGGLE  ESC BACK';
  text(ctx, note, x + 8, y + h - 9, DIM);
  return boxes;
}

/** The pause screen over the game: where you are, that it's saved, and what next. Returns each item's box, for a tap. */
export function drawPause(ctx, o) {
  backdrop(ctx, [0, 0, 0], 0.55);
  const w = 196, h = 30 + o.lines.length * 9 + o.items.length * 12, x = Math.round((W - w) / 2), y = Math.round((H - h) / 2);
  panel(ctx, x, y, w, h, 0.92);
  text(ctx, o.title || 'PAUSED', x + 8, y + 7, GREEN);
  o.lines.forEach((l, i) => text(ctx, cut(l, 46), x + 8, y + 18 + i * 9, i === 0 ? WHITE : DIM));
  const y0 = y + 22 + o.lines.length * 9;
  return o.items.map((it, i) => {
    const yy = y0 + i * 12, box = [x + 4, yy - 3, w - 8, 11];
    if (i === o.sel) rect(ctx, [36, 70, 58], ...box, 0.9);
    text(ctx, it, x + 10, yy, i === o.sel ? WHITE : GREEN);
    return box;
  });
}
