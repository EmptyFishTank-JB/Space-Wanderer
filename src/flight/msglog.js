// The message log: every transient line the game says (the pilot's toasts, a craft's own messages, the comms, the transition banners, the live warnings
// such as the ground check's word or the glide about to break), kept in one list the HUD's message panel draws from (src/flight/msgpanel.js) and the
// comms panel's LOG tab lists in full. Pure: no drawing, no DOM; the clock is passed in (or read from `clock`).
//
// The rules (docs/hud/message-panel/README.md):
// - a line has a severity: info, warn or danger (said by its source, or read off its words by classify());
// - a repeat refreshes its line instead of stacking another: the same source and the same words with the digits folded ("Wading: 1.2 m" and
//   "Wading: 1.4 m" are one line, showing the newest), counted (n) for the log;
// - a line shows for its time to live (at least its severity's), then fades out in three steps;
// - the log keeps the last LOG_KEEP lines, oldest first.

/** The severities, mildest first. */
export const SEVERITIES = ['info', 'warn', 'danger'];
/** How long a line of each severity stays on the panel at least (s). */
export const TTL = { info: 6, warn: 8, danger: 10 };
/** The fade at the end of a line's time, in three steps (s). */
export const FADE_S = 0.75;
/** A repeat within this long of a line's last showing refreshes it rather than adding a line (s). */
export const REPEAT_S = 15;
/** How long a line of the comms stays (s): as long as the HUD's comms rows did (full for 5.6 s, gone by 19.6). */
export const COMMS_TTL = 14;
/** How many lines the log keeps. */
export const LOG_KEEP = 200;
/** How many messages the panel shows at most (newest kept). */
export const PANEL_CAP = 4;

const rank = (s) => Math.max(0, SEVERITIES.indexOf(s));
/** The milder or the worse of two severities. */
export const worse = (a, b) => (rank(a) >= rank(b) ? a : b);

// (what a line's words say about it: the danger words first, then the warnings; the rest are news)
const DANGER = /\b(collision|heat critical|hull (stress|is giving)|emergency|too deep|into the water|water over the deck|hard landing|interdict(ed|ion!)|destroyed|recovery agents|alarm[.!]|overdue|breaks in|star close|pull up|lifeboat|abandon|lost the line|came between)/i;
const WARN = /\b(thin ice|too steep|steep|mass locked|not enough|can't|cannot|won't|will not|no jump|no route|nothing there|not while|not in|first\b|too (low|far|close|high)|cancel(l)?ed|abort(ed)?|in the way|hanging|off level|wading|rock under|is full|full\b|out of range|refused|denied|locked|sealed|wanted|hostile|pirates|low fuel|fuel low|warning|careful|slope|rock\b|water\b)/i;
/** A line's severity, read off its words (a source that knows better says it). */
export function classify(text) {
  const s = String(text || '');
  if (DANGER.test(s)) return 'danger';
  if (WARN.test(s)) return 'warn';
  return 'info';
}
/** A line's repeat key: its words lowercased, the numbers folded to 9, the spaces single. */
export const foldKey = (s) => String(s || '').toLowerCase().replace(/[-+]?\d+(?:[.,]\d+)?/g, '9').replace(/\s+/g, ' ').trim();

let nextId = 1;
export class MessageLog {
  /** o: { keep (lines kept), clock () => s (the time when push is given none) }. */
  constructor(o = {}) {
    this.keep = o.keep ?? LOG_KEEP;
    this.clock = o.clock || (() => (globalThis.performance ? performance.now() / 1000 : Date.now() / 1000));
    /** The ship's clock (s of the system's day), for the log's times: set by the pilot. */
    this.mtClock = o.mtClock || null;
    this.lines = [];
    this.seen = { banner: null }; // (the sync's own: the banner last taken; msgpanel.js syncLive)
  }
  /**
   * Say a line. o: { sev, src ('ship' the pilot, 'craft' the craft, 'comms', 'banner', 'live' a warning held while true, 'walk'), who, key, t, ttl, col, mt }.
   * Returns the line (a new one, or the one it refreshed).
   */
  push(text, o = {}) {
    const s = String(text ?? '').trim();
    if (!s) return null;
    const t = o.t ?? this.clock(), sev = SEVERITIES.includes(o.sev) ? o.sev : classify(s), src = o.src || 'ship';
    const ttl = Math.max(o.ttl ?? 0, o.src === 'live' ? 0 : TTL[sev]);
    const key = o.key || `${src === 'craft' || src === 'ship' ? 'msg' : src}:${foldKey(s)}`;
    const mt = o.mt ?? (this.mtClock ? this.mtClock() : null);
    // a repeat: the line it repeats, if still showing or said lately
    for (let i = this.lines.length - 1; i >= 0; i--) {
      const e = this.lines[i];
      if (e.key !== key) continue;
      if (t > e.until + FADE_S && t - e.t >= REPEAT_S) break; // (gone and not said lately: a new line)
      e.text = o.keepText ? e.text : s; e.t = t; e.n++; e.sev = worse(e.sev, sev); e.until = Math.max(e.until, t + ttl); e.mt = mt ?? e.mt;
      if (o.col) e.col = o.col;
      if (i !== this.lines.length - 1) { this.lines.splice(i, 1); this.lines.push(e); }
      return e;
    }
    const e = { id: nextId++, text: s, sev, src, who: o.who || null, key, t0: t, t, until: t + ttl, n: 1, col: o.col || null, mt };
    this.lines.push(e);
    if (this.lines.length > this.keep) this.lines.splice(0, this.lines.length - this.keep);
    return e;
  }
  /** A line of the comms: "WHO: TEXT". The ship's own lines share their key with the toasts (the same sentence said and logged is one line). */
  comm(who, text, o = {}) {
    const w = String(who || ''), ship = /^ship$/i.test(w);
    return this.push(`${w}: ${text}`, { src: 'comms', who: w, key: ship ? `msg:${foldKey(text)}` : `comms:${foldKey(`${w}: ${text}`)}`, sev: o.sev || (ship ? classify(text) : 'info'), keepText: ship, ttl: COMMS_TTL, ...o });
  }
  /** Forget the lines matching f (all, without one). */
  clear(f = null) { this.lines = f ? this.lines.filter((e) => !f(e)) : []; }
  /** Every line kept, oldest first (copies). */
  history() { return this.lines.map((e) => ({ ...e })); }
  /**
   * The lines showing now, oldest first: each { ...line, age (s since its last showing), alpha (1, then the fade's steps), fresh (s since it first came) }.
   * o: { t, cap (the newest so many), only (src => bool) }.
   */
  live(o = {}) {
    const t = o.t ?? this.clock(), cap = o.cap ?? PANEL_CAP, out = [];
    for (const e of this.lines) {
      if (o.only && !o.only(e.src)) continue;
      const over = t - e.until;
      if (over >= FADE_S || e.t > t + 1e-6) continue;
      const alpha = over <= 0 ? 1 : [0.75, 0.5, 0.25][Math.min(2, Math.floor((over / FADE_S) * 3))]; // (stepped, as the HUD's fades are)
      out.push({ ...e, age: t - e.t, alpha, fresh: t - e.t0 });
    }
    return out.slice(-cap);
  }
}

/** The game's own log (one a page): the pilot, the walk and the HUD all use it. */
export const gameLog = new MessageLog();
