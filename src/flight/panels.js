// The panels you open while flying: the navigation list (every world, the
// station, the settlement, ships nearby and mission goals, by distance), the
// system map (an orrery seen from above, distances on a log scale so the
// inner worlds and the outer ones fit together, moons and ports beside their
// worlds), and a port's services (the missions board, your missions,
// refueling and repairs, your record, and launching). Drawn into the 320×180
// frame in the pixel font; the controller keeps the selection.
import { W, H, rect, text, textWidth, px, line, hex, css, mix, clamp01 } from '../render/gfx.js';
import { typePalette } from '../render/celestial.js';
import { v3 } from './world3d.js';
import { fmtDist } from './hud.js';
import { rankOf, standingWord, factionName, fuelCost, repairCost, MAX_MISSIONS, OUTFIT, SLOT_NAMES, CARGO_MAX } from './career.js';

const GREEN = [150, 240, 190], AMBER = [240, 200, 120], DIM = [110, 150, 130], WHITE = [225, 235, 230], BLUE = [140, 190, 255], RED = [255, 110, 90];
const panel = (ctx, x, y, w, h, a = 0.82) => { rect(ctx, [4, 8, 10], x, y, w, h, a); rect(ctx, DIM, x, y, w, 1, 0.6); rect(ctx, DIM, x, y + h - 1, w, 1, 0.6); rect(ctx, DIM, x, y, 1, h, 0.6); rect(ctx, DIM, x + w - 1, y, 1, h, 0.6); };
const cut = (s, n) => { s = String(s); return s.length > n ? `${s.slice(0, n - 1)}.` : s; };
/** Words into lines of at most n characters. */
export function wrap(s, n) {
  const out = [];
  let cur = '';
  for (const w of String(s).split(/\s+/)) { if ((cur ? cur.length + 1 : 0) + w.length > n) { if (cur) out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w; }
  if (cur) out.push(cur);
  return out;
}

// ───────── the navigation list ─────────
/** entries: [{ id, name, kind, d (km) }], sorted; ui: { sel }; target: the targeted id. */
export function drawNav(ctx, entries, ui, target, credits) {
  const x = 4, y = 20, w = 214, rows = 15, h = 16 + rows * 7 + 12;
  panel(ctx, x, y, w, h);
  text(ctx, 'NAVIGATION', x + 4, y + 4, GREEN);
  const cr = `CR ${Math.round(credits).toLocaleString('en-US')}`;
  text(ctx, cr, x + w - textWidth(cr) - 4, y + 4, AMBER);
  ui.sel = Math.max(0, Math.min(entries.length - 1, ui.sel || 0));
  const top = Math.max(0, Math.min(entries.length - rows, ui.sel - Math.floor(rows / 2)));
  for (let i = 0; i < rows && top + i < entries.length; i++) {
    const e = entries[top + i], yy = y + 14 + i * 7, on = top + i === ui.sel;
    if (on) rect(ctx, [40, 70, 60], x + 2, yy - 1, w - 4, 7, 0.9);
    const col = e.id === target ? AMBER : e.mission ? [240, 170, 110] : e.kind === 'ship' ? [170, 200, 230] : WHITE;
    text(ctx, `${e.id === target ? '>' : ' '}${cut(e.name.toUpperCase(), 21)}`, x + 3, yy, col);
    text(ctx, cut(e.kind.toUpperCase(), 10), x + 96, yy, DIM);
    const d = fmtDist(e.d);
    text(ctx, d, x + w - textWidth(d) - 4, yy, on ? WHITE : DIM);
  }
  if (!entries.length) text(ctx, 'NOTHING IN RANGE', x + 6, y + 16, DIM);
  text(ctx, 'UP/DOWN SELECT  ENTER TARGET  1 CLOSE', x + 4, y + h - 9, DIM);
}

// ───────── the system map ─────────
/**
 * The system from above. map: { scene, ship (world p and f), marks: [{ p, label }], ports }
 * ui: { sel } (an index into the list this returns). Returns the list of items, for selection.
 */
export function drawMap(ctx, map, ui, target) {
  const { scene } = map;
  rect(ctx, [2, 4, 8], 0, 0, W, H, 0.94);
  text(ctx, `SYSTEM MAP · ${scene.sys.name.toUpperCase()}`, 4, 3, GREEN);
  const cx = 104, cy = 96, Rmax = 80;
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
  panel(ctx, 214, 14, 102, 150, 0.85);
  if (sel) {
    const lines = map.describe(sel);
    let yy = 18;
    lines.forEach((l, i) => { for (const s of wrap(l, 24)) { text(ctx, s.toUpperCase(), 218, yy, i === 0 ? AMBER : i === 1 ? WHITE : DIM); yy += 7; } if (i === 1) yy += 2; });
  }
  text(ctx, 'UP/DOWN SELECT  ENTER TARGET  2 CLOSE  (LOG SCALE)', 4, H - 8, DIM);
  return items;
}

// ───────── the galaxy map: the stars round you, for a hyperspace jump ─────────
/**
 * gal: { here: { name, pos }, stars: [{ id, name, pos, color, d (ly), fuel (of a tank), reach, lines: [...] }], range (ly), fuel (of a tank) }
 * ui: { sel }. Seen from above the galactic plane; each star's height above or below it a stalk.
 */
export function drawGalaxy(ctx, gal, ui, jumpTo) {
  rect(ctx, [2, 3, 7], 0, 0, W, H, 0.95);
  text(ctx, `GALAXY MAP · ${gal.here.name.toUpperCase()}`, 4, 3, GREEN);
  const cx = 104, cy = 94, K = 80 / gal.view;
  ctx.save(); ctx.beginPath(); ctx.rect(0, 18, 212, H - 28); ctx.clip();
  const at = (p) => { const dx = p[0] - gal.here.pos[0], dy = p[1] - gal.here.pos[1], dz = p[2] - gal.here.pos[2]; return { x: cx + dx * K, y: cy - dy * K - dz * K * 0.5, by: cy - dy * K }; };
  // the drive's range, and how far the fuel in the tank will take you
  for (const [r, c, step] of [[gal.range, [50, 90, 70], 0.04], [gal.fuelRange, [120, 100, 50], 0.07]]) {
    if (!(r > 0)) continue;
    for (let a = 0; a < Math.PI * 2; a += step) px(ctx, c, cx + Math.cos(a) * r * K, cy + Math.sin(a) * r * K * 0.9);
  }
  rect(ctx, GREEN, cx - 1, cy - 1, 3, 3);
  ui.sel = Math.max(0, Math.min(gal.stars.length - 1, ui.sel || 0));
  gal.stars.forEach((s, i) => {
    const q = at(s.pos);
    s.at = [q.x, q.y];
    if (q.x < 0 || q.x >= 212 || q.y < 10 || q.y >= H - 10) return;
    line(ctx, [40, 50, 60], q.x, q.by, q.x, q.y, 0.6);
    const c = s.reach ? s.color : mix(s.color, [40, 40, 50], 0.6);
    rect(ctx, c, Math.round(q.x), Math.round(q.y), s.inhabited ? 2 : 1, s.inhabited ? 2 : 1);
    const isJump = s.id === (jumpTo && jumpTo.id);
    if (isJump) { for (const [dx, dy] of [[-3, 0], [3, 0], [0, -3], [0, 3]]) px(ctx, AMBER, q.x + dx, q.y + dy); line(ctx, [120, 110, 70], cx, cy, q.x, q.y, 0.5); }
    if (i === ui.sel) for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { rect(ctx, WHITE, q.x + dx * 4 - (dx > 0 ? 1 : 0), q.y + dy * 4, 2, 1); rect(ctx, WHITE, q.x + dx * 4, q.y + dy * 4 - (dy > 0 ? 1 : 0), 1, 2); }
    if (i === ui.sel || isJump || (s.inhabited && s.reach)) text(ctx, s.name.split(' ')[0].toUpperCase().slice(0, 8), q.x + 4, q.y - 2, i === ui.sel ? WHITE : isJump ? AMBER : [90, 110, 100]);
  });
  ctx.restore();
  panel(ctx, 214, 14, 102, 150, 0.85);
  const s = gal.stars[ui.sel];
  if (s) {
    let yy = 18;
    s.lines.forEach((l, i) => { for (const w of wrap(l, 24)) { text(ctx, w.toUpperCase(), 218, yy, i === 0 ? AMBER : i === 1 ? WHITE : !s.reach && i === 2 ? RED : DIM); yy += 7; } if (i === 1) yy += 2; });
  }
  if (!gal.stars.length) text(ctx, 'NO STARS IN RANGE', 8, 20, DIM);
  text(ctx, `${Math.round(gal.view)} LY ACROSS · + - ZOOM`, 4, 11, DIM);
  text(ctx, 'UP/DOWN SELECT  ENTER SET JUMP  K JUMP  3 CLOSE', 4, H - 8, DIM);
}

// ───────── a port's services ─────────
export const TABS = ['MISSIONS', 'ACTIVE', 'OUTFIT', 'REFUEL', 'REPAIR', 'PILOT', 'LAUNCH'];
/** Every outfitting option, by slot, as rows. */
export function outfitRows(profile) {
  const rows = [];
  for (const [slot, opts] of Object.entries(OUTFIT)) for (const o of opts) rows.push({ slot, ...o, fitted: ((profile.outfit || {})[slot] || opts[0].id) === o.id });
  return rows;
}
/** svc: { port, board, active, profile, note }; ui: { tab, sel, focus ('menu' | 'list') }. */
export function drawServices(ctx, svc, ui) {
  const { port, profile } = svc;
  rect(ctx, [3, 6, 9], 0, 0, W, H, 0.93);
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
    items.slice(0, 8).forEach((it, i) => {
      const on = ui.focus === 'list' && i === ui.sel;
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
  } else if (tab === 'ACTIVE') {
    const it = listRows(svc.active, (m) => [m.title.toUpperCase(), m.system !== svc.system ? 'ELSEWHERE' : m.stage === 'return' ? 'HAND IN' : 'UNDER WAY', m.stage === 'return' ? GREEN : WHITE]);
    if (it) { wrap(it.text, 60).slice(0, 4).forEach((s, i) => text(ctx, s, X, Y + 72 + i * 7, DIM)); text(ctx, `${Math.max(0, Math.round((it.deadline - svc.mt) / 60))} MIN LEFT · ${it.reward.toLocaleString('en-US')} CR · FROM ${it.issuer.name.toUpperCase()}`, X, Y + 104, DIM); }
    if (!svc.active.length) text(ctx, 'NO MISSIONS IN HAND', X, Y, DIM);
    text(ctx, ui.focus === 'list' ? 'ENTER SET AS TARGET  DELETE ABANDON' : 'ENTER OR RIGHT: YOUR MISSIONS', X, Y + 136, AMBER);
  } else if (tab === 'OUTFIT') {
    const rows = outfitRows(profile);
    ui.sel = Math.max(0, Math.min(rows.length - 1, ui.sel || 0));
    const top = Math.max(0, Math.min(rows.length - 10, ui.sel - 5));
    rows.slice(top, top + 10).forEach((it, i) => {
      const on = ui.focus === 'list' && top + i === ui.sel, y = Y + i * 8;
      if (on) rect(ctx, [40, 70, 60], X - 2, y - 1, 244, 8, 0.9);
      text(ctx, `${SLOT_NAMES[it.slot].toUpperCase()}: ${it.name.toUpperCase()}`, X, y, it.fitted ? GREEN : WHITE);
      const r = it.fitted ? 'FITTED' : it.price ? `${it.price.toLocaleString('en-US')} CR` : 'STOCK';
      text(ctx, r, X + 240 - textWidth(r), y, it.fitted ? GREEN : AMBER);
    });
    const it = rows[ui.sel];
    if (it && ui.focus === 'list') wrap(it.text, 60).forEach((s, i) => text(ctx, s, X, Y + 92 + i * 7, DIM));
    text(ctx, ui.focus === 'list' ? 'ENTER FIT IT (HALF THE OLD ONE\'S PRICE BACK)' : 'ENTER OR RIGHT: WHAT CAN BE FITTED HERE', X, Y + 136, AMBER);
  } else if (tab === 'REFUEL') {
    const c = fuelCost(profile);
    text(ctx, `FUEL ${Math.round(profile.fuel * 100)}%`, X, Y, WHITE);
    rect(ctx, DIM, X, Y + 10, 100, 4, 0.4); rect(ctx, profile.fuel < 0.25 ? RED : GREEN, X, Y + 10, 100 * profile.fuel, 4);
    text(ctx, c > 0 ? `FILL THE TANK: ${c.toLocaleString('en-US')} CR` : 'THE TANK IS FULL', X, Y + 22, AMBER);
    text(ctx, 'SUPERCRUISE BURNS FUEL; THE THRUSTERS DO NOT.', X, Y + 40, DIM);
    text(ctx, 'ENTER REFUEL', X, Y + 136, AMBER);
  } else if (tab === 'REPAIR') {
    const c = repairCost(profile);
    text(ctx, `HULL ${Math.round(profile.hull * 100)}%`, X, Y, WHITE);
    rect(ctx, DIM, X, Y + 10, 100, 4, 0.4); rect(ctx, profile.hull < 0.5 ? RED : GREEN, X, Y + 10, 100 * profile.hull, 4);
    text(ctx, c > 0 ? `REPAIR THE HULL: ${c.toLocaleString('en-US')} CR` : 'THE HULL IS SOUND', X, Y + 22, AMBER);
    text(ctx, 'KNOCKS ON THE STATION AND HARD LANDINGS DAMAGE IT.', X, Y + 40, DIM);
    text(ctx, 'ENTER REPAIR', X, Y + 136, AMBER);
  } else if (tab === 'PILOT') {
    const rk = rankOf(profile.earned);
    const lines = [[`RANK: ${rk.name.toUpperCase()}`, WHITE], [rk.next ? `${rk.toNext.toLocaleString('en-US')} CR MORE TO ${rk.next.toUpperCase()}` : 'THE TOP RANK', DIM], [`CREDITS ${Math.round(profile.credits).toLocaleString('en-US')}  EARNED ${Math.round(profile.earned).toLocaleString('en-US')}`, DIM], [`MISSIONS DONE ${profile.done}  FAILED ${profile.failed}`, DIM], [`KILLS ${profile.kills || 0}  NOTORIETY ${profile.notoriety || 0}/10  JUMPS ${profile.jumps || 0}`, (profile.notoriety || 0) > 3 ? RED : DIM], [`BOUNTIES TO CLAIM: ${(profile.vouchers || []).reduce((a, v) => a + v.amount, 0).toLocaleString('en-US')} CR`, DIM], [`CARGO ${(profile.cargo || []).length}/${CARGO_MAX}: ${(profile.cargo || []).reduce((a, v) => a + v.value, 0).toLocaleString('en-US')} CR OF SALVAGE`, DIM], ['', DIM], ['STANDING', GREEN]];
    for (const [f, v] of Object.entries(profile.standing)) lines.push([`${factionName(f).toUpperCase()}: ${standingWord(v).toUpperCase()} (${v > 0 ? '+' : ''}${v})`, DIM]);
    if (!Object.keys(profile.standing).length) lines.push(['NO ONE KNOWS YOU YET', DIM]);
    lines.forEach(([s, c], i) => text(ctx, s, X, Y + i * 8, c));
  } else if (tab === 'LAUNCH') {
    text(ctx, port.kind === 'station' ? 'ENTER LAUNCH: UP OFF THE PAD, OUT THROUGH THE SLOT' : 'ENTER LAUNCH: LIFT OFF THE PAD', X, Y, AMBER);
  }
  if (svc.note) { const s = svc.note.toUpperCase(), w = textWidth(s); rect(ctx, [0, 0, 0], W / 2 - w / 2 - 3, H - 11, w + 6, 9, 0.8); text(ctx, s, W / 2 - w / 2, H - 9, WHITE); }
  else text(ctx, 'UP/DOWN  RIGHT/ENTER  LEFT BACK  ESC CLOSE', 4, H - 8, DIM);
}

export { clamp01, css };

/** The pause screen over the game: where you are, that it's saved, and what next. Returns each item's box, for a tap. */
export function drawPause(ctx, o) {
  rect(ctx, [0, 0, 0], 0, 0, W, H, 0.55);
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
