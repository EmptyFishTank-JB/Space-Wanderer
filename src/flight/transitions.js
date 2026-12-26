// Landing and transition feedback, the pure part (no DOM, no game state): the mode chip's words, the transition banners' table, and the banner queue with its
// stepped timings. Spec: claude_review/Space-Wanderer_Grok_Bot_Landing_and_Transition_Feedback_Spec_2026-12-21.md (sections 1 and 2), as answered in
// ..._Claude_Answers_to_Grok_Bot_Specs_Batch2_2026-12-22.md. The craft sets `c.event` (craft.js `event`) at each transition, the pilot pushes the Beetle's, and
// src/flight/landing-feedback.js feeds them here. docs/hud/landing-feedback/README.md says what each looks like.
import { HYPER_S, JUMP_CHARGE_S, CHARGE_S } from './craft.js';

/** A world is near within this many radii: FLIGHT there, NORMAL SPACE elsewhere (the altitude gauge's own range, pilot.js hudOpts). */
export const NEAR_WORLD_R = 3;
/** The widest a banner is, in glyphs (4 px each at 320 x 180: 44 glyphs, 176 px, plus the margin). */
export const BANNER_GLYPHS = 44;
/** Names inside a banner are cut at this. */
export const NAME_GLYPHS = 16;
/** The where-line under the chip: at most this many glyphs while the compass is drawn (the compass tape starts at x = 98; the box ends at 96). */
export const WHERE_GLYPHS = 22;

/** Classes of color: the HUD's own (hud.js GREEN, BLUE, AMBER, RED). */
export const CHIP_CLASSES = ['ok', 'gravity', 'warn', 'alert'];

/**
 * The mode chip: the one word for what the ship is doing, always on. { word, count (text after it, or ''), cls, line (word and count), breaking (the glide's nose past its limit: flashes) }.
 * c: the craft; o: the HUD's options (o.nearWorld: within NEAR_WORLD_R radii of a world; o.glide: the glide's instruments; o.beetleLost).
 */
export function modeChip(c, o = {}) {
  const t = c.mode, pre = c.kind === 'skiff' ? 'SKIFF · ' : '';
  let word, count = '', cls = 'ok';
  if (c.kind === 'rover') word = 'BEETLE';
  else if (c.kind === 'suit') word = 'ON FOOT';
  else if (t === 'hyper') { word = 'HYPERSPACE'; count = Math.max(0, HYPER_S - (c.hyperT || 0)).toFixed(0); cls = 'gravity'; }
  else if (c.jcharge != null) { word = 'JUMP CHARGE'; count = Math.max(0, JUMP_CHARGE_S - c.jcharge).toFixed(1); cls = o.beetleParked ? 'alert' : 'warn'; }
  else if (t === 'charging') { word = 'CHARGING'; count = Math.max(0, CHARGE_S - c.charge).toFixed(1); cls = 'warn'; }
  else if (c.cross) { word = c.crossDeep ? 'DEEP SPACE' : 'GRAVITY CROSS'; cls = 'gravity'; } // (a gravity cross under way, gravity-cross.js; between the stars, deep space)
  else if (t === 'gravity') { word = 'GRAVITY CRUISE'; cls = 'gravity'; }
  else if (t === 'glide') { word = 'GLIDE'; cls = 'gravity'; }
  else if (t === 'docked') { word = 'DOCKED'; count = c.dock ? `PAD ${c.dock}` : ''; }
  else if (t === 'landed') word = 'LANDED';
  else word = o.nearWorld || (c.fr && c.fr.kind === 'spin') ? 'FLIGHT' : 'NORMAL SPACE';
  const line = `${pre}${word}${count ? ` ${count}` : ''}`;
  return { word, count, cls, line, breaking: t === 'glide' && !!(o.glide && o.glide.breakIn != null) };
}

/** The where-line, cut to the chip's room (the compass drawn: WHERE_GLYPHS; else the old 40). */
export const whereLine = (s, compass) => String(s).toUpperCase().slice(0, compass ? WHERE_GLYPHS : 40);

// ───────── the table ─────────
const up = (s) => String(s == null ? '' : s).toUpperCase();
const nm = (s) => up(s).slice(0, NAME_GLYPHS);
const km1 = (km) => (km < 1 ? `${Math.round(km * 1000)} M` : `${km < 100 ? km.toFixed(1) : Math.round(km)} KM`);

/**
 * A sub-line cut to fit: the last `·`-separated part dropped first, then words from the end; never mid-word, no ellipsis.
 */
export function fitSub(sub, max = BANNER_GLYPHS) {
  let s = up(sub);
  if (s.length <= max) return s;
  const parts = s.split(' · ');
  while (parts.length > 1 && parts.join(' · ').length > max) parts.pop();
  s = parts.join(' · ');
  if (s.length <= max) return s;
  const words = s.split(' ');
  while (words.length > 1 && words.join(' ').length > max) words.pop();
  return words.join(' ').slice(0, max);
}

/**
 * A banner for an event, or null: { id, title, sub, cls, prio, hold (s), supersedesToast }. K(id, fallback) names a key or button (controls.js promptOf).
 * ev: { kind, ...facts } as craft.js `event` and the pilot make them. prio: 0 a blocking confirm, 1 an alert, 2 a transition, 3 minor.
 */
export function transitionOf(ev, K = (id, f) => f) {
  if (!ev || !ev.kind) return null;
  const B = (id, title, sub, cls, prio, hold, extra) => ({ id, title: up(title).slice(0, BANNER_GLYPHS), sub: fitSub(sub || ''), cls, prio, hold, supersedesToast: prio >= 2, ...extra });
  switch (ev.kind) {
    case 'launch': return B('launch', 'LAUNCHING', `${ev.pad ? `PAD ${ev.pad} · ` : ''}OUT THROUGH THE SLOT`, 'ok', 2, 1.6);
    case 'clear': return B('clear', `CLEAR OF ${nm(ev.name)}`, `FLIGHT · GRAVITY DRIVE: ${K('ship.drive', 'J')}`, 'ok', 2, 1.6);
    case 'docked': return B('docked', 'DOCKED', `PAD ${ev.pad} · ${nm(ev.name)}`, 'ok', 2, 2.0);
    case 'gravity': return B('gravity', 'GRAVITY CRUISE', `THROTTLE SETS SPEED · ${K('ship.drive', 'J')} DROPS OUT`, 'gravity', 2, 1.6);
    case 'dropped': return B('dropped', 'DROPPED OUT', ev.station ? `${nm(ev.station)} ${km1(ev.km)} · REQUEST DOCKING ${K('ship.dock', 'B')}` : 'GRAVITY CRUISE OFF · FLIGHT', 'ok', 2, 1.6);
    case 'emergency': return B('emergency', 'EMERGENCY DROP', ev.why ? String(ev.why) : 'THE DRIVE LET GO', 'alert', 1, 2.4);
    case 'cross': return B('cross', 'GRAVITY CROSS', `TO ${nm(ev.name)} · ${K('ship.drive', 'J')} STOPS`, 'gravity', 2, 2.0);
    case 'crossIn': return B('crossIn', nm(ev.name), 'GRAVITY CROSS · INTO THE SYSTEM', 'gravity', 2, 2.4);
    case 'crossDone': return B('crossDone', 'GRAVITY CROSS COMPLETE', ev.why ? `DROPPED SHORT OF ${nm(ev.why)}` : `GRAVITY CRUISE · ${nm(ev.name)}`, 'ok', 2, 2.4);
    case 'crossStop': return B('crossStop', 'DEEP SPACE', `${ev.ly != null ? `${ev.ly.toFixed(2)} LY TO ${nm(ev.name)} · ` : ''}${K('ship.drive', 'J')} GOES ON`, 'warn', 2, 3.0);
    case 'glide': return B('glide', 'GLIDE', `TO ${nm(ev.name)} · ${km1(ev.km || 0)} · ${ev.site ? 'THE SITE' : 'NOSE 5-60° DOWN'}`, 'gravity', 2, 2.0);
    case 'glideDone': return B('glideDone', 'GLIDE COMPLETE', ev.name ? `STEER TO MARK · ${km1(ev.km || 0)} · GEAR ${K('ship.gear', 'L')}` : 'NO MARK SET', 'ok', 2, 2.4);
    case 'glideEnded': return B('glideEnded', 'GLIDE ENDED', ev.changed ? 'TARGET CHANGED' : 'NO TARGET', 'warn', 2, 2.0, { supersedesToast: false });
    case 'glideBroken': return B('glideBroken', 'GLIDE BROKEN', `${ev.hull != null ? `HULL ${Math.round(ev.hull * 100)}% · ` : ''}DRIVE COOLS 10 S`, 'alert', 1, 2.4);
    case 'gearDown': return B('gear', 'GEAR DOWN', `LEGS OUT · ${K('ship.gear', 'L')} RAISES THEM`, 'ok', 3, 1.2);
    case 'gearUp': return B('gear', 'GEAR UP', `LEGS IN · ${K('ship.gear', 'L')} LOWERS THEM`, 'ok', 3, 1.2);
    case 'landed':
      if (ev.spire) return B('landed', 'LANDED', ev.cleared ? `${nm(ev.spire)} PAD ${ev.pad} · TUBE COMING` : `UNCLEARED: REQUEST DOCKING ${K('ship.dock', 'B')} · ${nm(ev.spire)} PAD ${ev.pad}`, ev.cleared ? 'ok' : 'warn', 2, 2.0);
      if (ev.base) return B('landed', 'LANDED', `${nm(ev.base)} · PAD ${ev.pad}`, 'ok', 2, 2.0);
      return B('landed', 'LANDED', `${nm(ev.body)}${ev.beetle ? ` · DEPLOY THE BEETLE ${K('ship.rover', 'SHIFT+B')}` : ''}`, 'ok', 2, 2.0);
    case 'liftoff': return B('liftoff', 'LIFT OFF', `GEAR UP ${K('ship.gear', 'L')} · CLIMB ABOVE ${ev.min != null ? km1(ev.min) : '11 KM'}`, 'ok', 2, 1.6);
    case 'beetleParked': return B('beetleParked', 'BEETLE PARKED', `ON ${nm(ev.body)} · IT STAYS WHILE YOU ARE IN ${nm(ev.system) || 'THE SYSTEM'}`, 'warn', 2, 2.4);
    case 'beetleDeployed': return B('beetleDeployed', 'BEETLE DEPLOYED', `${nm(ev.kit)} · ${K('rover.stow', 'B')} AT THE LIFT STOWS`, 'ok', 2, 2.0);
    case 'beetleRecalled': return B('beetleRecalled', 'BEETLE RECALLED', 'DRIVING ITSELF TO THE LIFT', 'ok', 3, 1.6);
    case 'beetleStowed': return B('beetleStowed', 'BEETLE STOWED', ev.helm ? 'BACK AT THE HELM' : 'BACK UP ITS LIFT', 'ok', 3, 1.6);
    case 'beetleLost': return B('beetleLost', 'BEETLE LOST', 'BUY A NEW ONE AT A STATION OR SETTLEMENT', 'warn', 2, 3.0);
    case 'moduleFitted': return B('moduleFitted', 'MODULE FITTED', ev.text ? up(ev.text).replace(/^FITTED:? /, '') : 'THE SHIP TAKES IT', 'ok', 2, 2.0);
    case 'waypointSet': return B('waypointSet', 'WAYPOINT SET', `${nm(ev.name)}${ev.coords ? ` · ${up(ev.coords)}` : ''}`, 'ok', 3, 1.6);
    default: return null;
  }
}

// ───────── the queue ─────────
/** The wipe-in's length and steps, the hold (from the banner), the fade-out's length and steps (s). */
export const IN_S = 0.12, OUT_S = 0.36, MIN_SHOWN_S = 0.5, MAX_QUEUE = 3;

/**
 * One banner on screen at a time, a short queue behind it, stepped timings (no smooth ramps): in over 0.12 s (the box wipes open from the
 * middle at 33%, 66%, 100%), the hold, out over 0.36 s (alpha 1, 0.66, 0.33). A strictly higher priority replaces the current one at once;
 * the same priority replaces it once it has shown 0.5 s, else waits; lower waits. The same id coalesces (restarts the hold, takes the new text).
 * Driven by `tick(dt, { critical, paused })`, so the tests step it at exact times; `view()` is what to draw.
 */
export class BannerQueue {
  constructor() { this.cur = null; this.queue = []; this.log = []; }
  /** Add a banner (the output of transitionOf). */
  push(b) {
    if (!b) return;
    const cur = this.cur;
    if (cur && cur.b.id === b.id) { cur.b = b; if (cur.age > IN_S) cur.age = IN_S; return; } // (a second of the same: its hold restarts, with the new words)
    const q = this.queue.findIndex((x) => x.id === b.id);
    if (q >= 0) { this.queue[q] = b; return; }
    if (!cur) { this._show(b, false); return; }
    if (b.prio < cur.b.prio) { this._show(b, true); return; } // (strictly higher: at once, no wipe-in)
    this.queue.push(b);
    this.queue.sort((a, c) => a.prio - c.prio); // (stable: the older first among equals)
    while (this.queue.length > MAX_QUEUE) this.queue.shift(); // (the oldest dropped)
  }
  _show(b, now) { this.cur = { b, age: now ? IN_S : 0 }; this.log.push(b.id); }
  /** Time passes dt s. critical: a red line is up (held back for prio 2 and 3). paused: a full-screen map is up (the hold does not run). */
  tick(dt, { critical = false, paused = false } = {}) {
    this.critical = critical;
    if (paused) return;
    const cur = this.cur;
    if (cur) {
      cur.age += dt;
      const head = this.queue[0];
      // the same priority, waiting, replaces it once it has shown 0.5 s (a red line up holds the prio 2 and 3 ones back)
      if (head && head.prio <= cur.b.prio && cur.age >= MIN_SHOWN_S && !(critical && head.prio >= 2)) this.cur = null;
      else if (cur.age >= IN_S + cur.b.hold + OUT_S) this.cur = null;
    }
    if (!this.cur && this.queue.length) {
      const i = critical ? this.queue.findIndex((x) => x.prio <= 1) : 0;
      if (i >= 0) { const [b] = this.queue.splice(i, 1); this._show(b, false); }
    }
  }
  /** What to draw: { b, k (the box's width, 0..1, in steps), alpha (0..1, in steps), text (the words show: only on the last in-step) }, or null. */
  view() {
    const cur = this.cur;
    if (!cur) return null;
    const a = cur.age, h = cur.b.hold;
    let k = 1, alpha = 1;
    if (a < IN_S) k = Math.floor(a / (IN_S / 3) + 1e-9) / 3 + 1 / 3;
    else if (a >= IN_S + h) { alpha = [1, 0.66, 0.33][Math.min(2, Math.floor((a - IN_S - h) / (OUT_S / 3) + 1e-9))]; }
    if (this.critical && cur.b.prio >= 2) alpha *= 0.66;
    return { b: cur.b, k: Math.min(1, k), alpha, text: a >= IN_S - 1e-9 || k >= 1 };
  }
  /** Whether a banner is up (the idle hint waits for none). */
  get showing() { return !!this.cur; }
  clear() { this.cur = null; this.queue.length = 0; }
}
