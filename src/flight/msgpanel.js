// The message panel: the one place on the HUD where its words go (the owner's direction, 2026-12-24: "all the text that gets displayed out across the
// screen needs be isolated to a panel"). A box of lines, newest at the foot: the messages (src/flight/msglog.js: toasts, the craft's own lines, the comms,
// the transition banners, the live warnings), each with its severity's color down its left edge; under a rule, what is live now: the steer-to-mark cue,
// the prompts (what the buttons do here), the idle hint. With the help up, its lines head the box. Every HUD style draws it, each where its layout keeps
// room (classic and CONSOLE bottom left over the dashboard, HALO bottom left of the radar, VISOR and CLUSTER over the foot's middle); the walk draws it
// at its foot's right. What must stay on the view because it points at something (brackets, markers and their labels, the compass, the gauges) stays.
// docs/hud/message-panel/README.md.
import { rect, text, textWidth, wrapPx, cutPx, sep } from '../render/gfx.js';
import { v3 } from './world3d.js';
import { DROP_KM, SAFE_DROP_KMS } from './craft.js';
import { MessageLog, PANEL_CAP } from './msglog.js';

const GREEN = [150, 240, 190], AMBER = [240, 200, 120], BLUE = [140, 190, 255], RED = [255, 110, 90], DIM = [110, 150, 130], WHITE = [230, 240, 235];
/** A banner's class to its color and severity (landing-draw.js CLS). */
const CLS = { ok: GREEN, gravity: BLUE, warn: AMBER, alert: RED, plain: WHITE };
const CLS_SEV = { alert: 'danger', warn: 'warn' };
/** The look of the panel: the classic HUD's; a style passes its own (its ink, its backing, its accent). */
export const SKIN = { back: [0, 0, 0], backA: 0.5, rule: DIM, edge: null, info: WHITE, comms: [180, 210, 230], you: GREEN, warn: AMBER, danger: RED, prompt: AMBER, hint: DIM, help: [200, 220, 210] };
/** A row's height, the box's padding (units). */
export const ROW = 7, PAD_X = 4, PAD_Y = 2;
/** At most so many rows a message (the log has the rest), so many prompts (as the HUD had), so many rows a prompt. */
export const MSG_ROWS = 4, PROMPTS = 3, PROMPT_ROWS = 2;
/** The time (s) a live warning stays after its condition last held. */
export const LIVE_TTL = 0.6;

/** The prompt shown at a port's safe drop (it was flashed under the reticle). */
export const SAFE_DROP = 'SAFE DROP: J';
/** Whether a safe drop at the port targeted is open (gravity drive, near it, slow enough): hudstate.js's rule. */
export function safeDropOpen(o) {
  const c = o.craft, tg = o.target;
  if (!c || !tg || c.mode !== 'gravity' || tg.kind !== 'station' || !tg.p || !o.craftWorld) return false;
  const d = tg.surf ? tg.surf.d : v3.len(v3.sub(tg.p, o.craftWorld));
  return d < DROP_KM && (c.sc || 0) < SAFE_DROP_KMS;
}

/**
 * The warnings held while a condition is true (each was flashed in the middle of the view): the ground check's word under 60 m, the glide about to break,
 * a star too close. [{ key, text, sev }].
 */
export function liveWarnings(o) {
  const out = [], gs = o.groundScan;
  if (gs && gs.rank >= 1 && gs.agl < 60 && gs.word) out.push({ key: 'live:ground', text: gs.word, sev: gs.cls === 'alert' ? 'danger' : 'warn' });
  if (o.glide && o.glide.breakIn != null) out.push({ key: 'live:glide', text: `NOSE DOWN: THE GLIDE BREAKS IN ${o.glide.breakIn.toFixed(1)} S`, sev: 'danger' });
  if (o.gauge && o.gauge.star && o.gauge.warn) out.push({ key: 'live:star', text: 'STAR CLOSE: PULL UP OR DROP', sev: 'danger' });
  return out;
}
/** A banner as a line: its title and sub-line, its class's color and severity. */
export function bannerLine(b) {
  return { text: `${b.title}${b.sub ? `: ${b.sub}` : ''}`, sev: CLS_SEV[b.cls] || 'info', col: CLS[b.cls] || GREEN };
}

/**
 * Each frame the HUD is built (src/ui/pilot/hud.js hudOpts, after the feedback's decorate): the banner that came up is said into the log, the live
 * warnings are said (and so held), and the lines showing are returned for o.msgs. The walk's lines are its own and stay out of the flight's panel.
 */
export function syncLive(log, o, t = log.clock()) {
  const bv = o.banner;
  if (bv && bv.b && bv.b !== log.seen.banner) { log.seen.banner = bv.b; const L = bannerLine(bv.b); log.push(L.text, { src: 'banner', sev: L.sev, col: L.col, t }); }
  if (!bv) log.seen.banner = null;
  for (const w of liveWarnings(o)) log.push(w.text, { src: 'live', key: w.key, sev: w.sev, ttl: LIVE_TTL, t });
  return log.live({ t, cap: PANEL_CAP, only: (s) => s !== 'walk' });
}

/** The lines from the HUD options alone, where no log feeds them (the tests' and the shot tools' options): the same rules, read off o. */
export function linesFromOpts(o) {
  const L = new MessageLog({ clock: () => 0 }), c = o.craft || {};
  for (const m of o.comms || []) L.comm(m.who, m.text, { t: -(m.age || 0) });
  const msg = c.msgT > 0 && c.msg ? c.msg : o.toast;
  if (msg) L.push(msg, { src: 'ship', t: 0 });
  if (o.banner && o.banner.b) { const B = bannerLine(o.banner.b); L.push(B.text, { src: 'banner', sev: B.sev, col: B.col, t: 0 }); }
  for (const w of liveWarnings(o)) L.push(w.text, { src: 'live', key: w.key, sev: w.sev, ttl: LIVE_TTL, t: 0 });
  return L.live({ t: 0 });
}

/** What the panel shows: { msgs (lines, oldest first), cue ({ text, parts }), prompts ([{ s, col }]), hint, help ([s]) }. opt.hold: a button held (a style's hold menu is up: its prompts give way, as they did). */
export function panelModel(o, opt = {}) {
  const prompts = [];
  if (safeDropOpen(o)) prompts.push({ s: SAFE_DROP, col: BLUE });
  for (const s of (o.prompts || []).slice(0, PROMPTS)) prompts.push({ s: String(s), col: null });
  return {
    msgs: opt.noMsgs ? [] : o.msgs || linesFromOpts(o),
    cue: o.glideCue || null,
    prompts: opt.hold ? [] : prompts.slice(0, PROMPTS + 1),
    hint: o.idle && o.idle.text && !o.help ? o.idle.text : null,
    help: o.help && !o.holdWheel ? o.help : null,
  };
}

/** A message's color: a banner's own class color, the comms' (yours green), else its severity's. */
export function lineColor(m, K = SKIN) {
  if (m.sev === 'danger') return K.danger;
  if (m.col) return m.col;
  if (m.src === 'comms') return /^you$/i.test(m.who || '') ? K.you : m.sev === 'warn' ? K.warn : K.comms;
  return m.sev === 'warn' ? K.warn : K.info;
}
const sevBar = (m, K) => (m.sev === 'danger' ? K.danger : m.sev === 'warn' ? K.warn : m.col || K.rule);

/**
 * The panel laid out at most maxW wide and maxH high (units): { w, h, rows: [{ kind, s, col, a, bar, parts, k, y }] }, or null with nothing to show.
 * The oldest messages give way first when it is too high; the live part (cue, prompts, hint) always shows.
 */
export function layoutPanel(M, maxW, maxH = Infinity, K = SKIN) {
  const inner = Math.max(24, Math.floor(maxW) - PAD_X - 3);
  const wrap = (s, n) => { const ls = wrapPx(s, inner).map((l) => (textWidth(l) > inner ? cutPx(l, inner) : l)); return ls.length > n ? [...ls.slice(0, n - 1), cutPx(ls.slice(n - 1).join(' '), inner)] : ls; }; // (a word wider than the box is cut, never drawn past it)
  const head = [], now = [];
  for (const h of M.help || []) for (const l of wrapPx(sep(h), inner)) head.push({ kind: 'help', s: l, col: K.help });
  if (M.cue && textWidth(M.cue.text) <= inner) now.push({ kind: 'cue', s: M.cue.text, parts: M.cue.parts || null, col: K.info });
  else if (M.cue) wrap(M.cue.text, 2).forEach((l, i) => now.push({ kind: 'cue', s: i ? ` ${l}` : l, col: K.info })); // (too wide for its parts' colors on one row: wrapped, plain)
  // the prompts: on one line where they fit it (the owner's "one prompt line"), set apart by dots; else a row each, a long one wrapped once
  const ps = (M.prompts || []).map((p) => ({ s: String(p.s).toUpperCase(), col: p.col || K.prompt }));
  const one = ps.map((p) => p.s).join(' · ');
  if (ps.length > 1 && textWidth(one) <= inner) now.push({ kind: 'prompt', s: one, parts: ps.flatMap((p, i) => [...(i ? [{ s: ' · ', col: K.rule }] : []), { s: p.s, col: p.col }]), col: K.prompt });
  else for (const p of ps) wrap(p.s, PROMPT_ROWS).forEach((l, i) => now.push({ kind: 'prompt', s: i ? ` ${l}` : l, col: p.col }));
  if (M.hint) wrap(String(M.hint).toUpperCase(), PROMPT_ROWS).forEach((l) => now.push({ kind: 'hint', s: l, col: K.hint }));
  // the messages, newest last, each wrapped; as many of the newest as fit
  const fixed = (head.length + now.length) * ROW + (now.length && (M.msgs || []).length ? 3 : 0) + PAD_Y * 2;
  let room = Math.max((M.msgs || []).length ? 1 : 0, Math.floor((maxH - fixed) / ROW)); // (the newest message shows, at least its first row, however tight the room)
  const groups = [];
  for (let i = (M.msgs || []).length - 1; i >= 0 && room > 0; i--) {
    const m = M.msgs[i], col = lineColor(m, K), ls = wrap(String(m.text).toUpperCase(), Math.min(MSG_ROWS, room));
    // (a new line wipes open from its left in three steps, its words on the last, as the banners did)
    const k = m.fresh != null && m.fresh < 0.12 ? [1 / 3, 2 / 3, 1][Math.min(2, Math.floor(m.fresh / 0.04))] : 1;
    groups.unshift(ls.map((l, j) => ({ kind: 'msg', s: j ? ` ${l}` : l, col, a: m.alpha ?? 1, bar: sevBar(m, K), sev: m.sev, k, first: j === 0, last: j === ls.length - 1 })));
    room -= ls.length;
  }
  const msgs = groups.flat();
  const rows = [...head, ...msgs, ...(msgs.length && now.length ? [{ kind: 'rule' }] : []), ...now];
  if (!rows.length) return null;
  let y = PAD_Y;
  for (const r of rows) { r.y = y; y += r.kind === 'rule' ? 3 : ROW; }
  const w = Math.min(Math.floor(maxW), Math.max(...rows.filter((r) => r.s).map((r) => textWidth(r.s))) + PAD_X + 3);
  return { w, h: y + PAD_Y - 1, rows };
}

/** Draw a laid-out panel P with its top left at x, y. t: the clock (a danger line's edge blinks). */
export function drawPanel(ctx, P, x, y, t = 0, K = SKIN) {
  if (!P) return;
  rect(ctx, K.back, x, y, P.w, P.h, K.backA);
  if (K.edge) rect(ctx, K.edge, x, y, P.w, 1, 0.8);
  const blink = Math.sin(t * 8) > -0.2;
  for (const r of P.rows) {
    const ry = y + r.y;
    if (r.kind === 'rule') { rect(ctx, K.rule, x + 2, ry + 1, P.w - 4, 1, 0.5); continue; }
    if (r.kind === 'msg') {
      if (r.k < 1) { rect(ctx, K.back, x, ry - 1, Math.max(2, Math.round(P.w * r.k)), ROW, 0.4); continue; } // (the wipe's box; the words on its last step)
      rect(ctx, r.sev === 'danger' && !blink ? K.rule : r.bar, x + 1, ry - (r.first ? 0 : 1), 1, ROW - (r.last ? 1 : 0), 0.9 * r.a);
      text(ctx, r.s, x + PAD_X, ry, r.col, r.a);
      continue;
    }
    if (r.parts) { let cx = x + PAD_X; for (const p of r.parts) { text(ctx, p.s, cx, ry, p.col || CLS[p.cls] || K.info); cx += textWidth(p.s); } continue; }
    text(ctx, r.s, x + PAD_X, ry, r.col);
  }
}

/**
 * The panel as a tile of a style's layout (src/flight/hudtiles.js): S the style's state (S.o the options), at the anchor given ('bl', 'bc'...), at most
 * maxW by maxH; null with nothing to show. Placed before the opt tiles, so they give way to it.
 */
export function panelTile(S, { anchor = 'bl', maxW = 140, maxH = 70, skin = SKIN, id = 'msgpanel', helpW = null } = {}) {
  const M = panelModel(S.o, { hold: !!S.o.holdWheel });
  const P = layoutPanel(M, widthFor(M, maxW, helpW), maxH, skin);
  if (!P) return null;
  return { id, anchor, w: P.w, h: P.h, panel: P, draw: (ctx, r) => drawPanel(ctx, P, r.x, r.y, S.t || 0, skin) };
}
/** The width to lay the panel out at: maxW, or with the help up as wide as its lines want, up to helpW (the help, asked for, widens it for its while). */
export const widthFor = (M, maxW, helpW = null) => (M.help && helpW ? Math.min(helpW, Math.max(maxW, ...M.help.map((h) => textWidth(sep(h)) + PAD_X + 4))) : maxW);
/** The panel's widest on a layer W wide: under half of it, clear of the reticle's column (its hardpoint arcs reach 24 units out). */
export const panelMaxW = (W, H = 180) => Math.max(116, Math.min(Math.round(W * 0.42), Math.round(W / 2 - 26), 220));
