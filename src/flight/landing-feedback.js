// Landing and transition feedback, the piece the pilot owns: one object per game that turns the craft's events into banners, keeps the mode chip's change clock, runs the
// ground check and the idle hint, and decorates the HUD options (`decorate`) with all of it, so the HUD styles only draw. The words and rules are in transitions.js,
// landing-scan.js and landing-guide.js (pure, tested); the drawing in landing-draw.js. pilot.js calls this in four places and keeps nothing of it.
import { v3 } from './world3d.js';
import { altitude, dirToWorld, scCeiling } from './craft.js';
import { headingTo } from './waypoint.js';
import { modeChip, transitionOf, BannerQueue } from './transitions.js';
import { LandingScanner } from './landing-scan.js';
import { markCue, approachPrompt, deployPrompt, idleHint, idleAfter, IdleHint } from './landing-guide.js';

/**
 * env: { K(id, fallback) (the key or button for a function: controls.js promptOf), log(who, text) (a line in the comms log, without a beep), hints() (the HINTS setting) }.
 */
export function createFeedback(env) {
  const K = env.K || ((id, f) => f);
  const queue = new BannerQueue(), idle = new IdleHint(), scanner = new LandingScanner();
  // (seen: what the HUD showed, for the golden run's asserts (tools/golden-run.mjs): banner ids as they came up, the chip's words as they changed, the cue, the prompts and ground-check states)
  const S = { queue, idle, scanner, lastT: null, chipWord: null, chipT: 99, seen: { banners: [], chips: [], cue: null, cues: [], prompts: [], scans: [], reset() { this.banners.length = this.chips.length = this.cues.length = this.prompts.length = this.scans.length = 0; this.cue = null; } } };
  const note = (a, v, n = 60) => { if (a[a.length - 1] !== v) { a.push(v); if (a.length > n) a.shift(); } };

  /** The mark the cue and the approach prompt point at: { label, d (km over the ground), bearing (deg) } or null. */
  function markOf(o, c) {
    if (o.wp && Number.isFinite(o.wp.bearing)) return { label: 'MARK', d: o.wp.d, bearing: o.wp.bearing };
    const tg = o.target, hz = o.horizon;
    if (tg && tg.p && hz && hz.body && hz.body.axis && tg.kind === 'base' && o.craftWorld) {
      const b = headingTo(hz.body.axis, hz.up, o.craftWorld, tg.p);
      if (b != null) return { label: String(tg.name || 'SITE'), d: v3.len(v3.sub(tg.p, o.craftWorld)), bearing: b };
    }
    return null;
  }
  const headingOfDir = (hz, d) => (hz && hz.body && hz.body.axis && d ? headingTo(hz.body.axis, hz.up, [0, 0, 0], d) : null);

  Object.assign(S, {
    /** A craft's `event` (craft.js), taken: its banner queued, its toast withheld when the banner says the same (the sentence kept in the comms log). x: { deployable (a Beetle can go out here), ceilMin (km), parked ({ body, system } the Beetle left out) }. */
    craftEvent(c, x = {}) {
      const ev = c.event;
      if (!ev) return null;
      c.event = null;
      const e = { ...ev };
      if (e.kind === 'landed') e.beetle = !!x.deployable;
      if (e.kind === 'liftoff') e.min = x.ceilMin;
      const b = transitionOf(e, K);
      if (c.msg && c.msgT > 0) { env.log('Ship', c.msg); if (b && b.supersedesToast) c.msgT = 0; }
      if (b) queue.push(b);
      if (e.kind === 'liftoff' && x.parked) queue.push(transitionOf({ kind: 'beetleParked', ...x.parked }, K));
      idle.poke();
      return b;
    },
    /** An event of the pilot's own (the Beetle out, back, lost; a module fitted; a waypoint set). ev.said: the sentence it said as a toast (kept in the log); hush(): withdraws that toast when the banner says the same. */
    push(ev, hush = null) {
      const b = transitionOf(ev, K);
      if (!b) return null;
      queue.push(b);
      if (ev.said) env.log('Ship', ev.said);
      if (b.supersedesToast && hush) hush();
      return b;
    },
    /** Any input from the player: the idle hint goes. */
    poke() { idle.poke(); },
    /** The approach prompt's lines (normal flight below the gravity drive line), or null: the old climb prompt stays. */
    approach(o, c, sc) {
      const al = sc && c.fr && c.fr.kind === 'spin' ? altitude(sc, c) : null;
      if (!al || !o.horizon) return null;
      const m = markOf(o, c), n = v3.norm(c.p), vt = v3.sub(c.v, v3.mul(n, v3.dot(c.v, n)));
      return approachPrompt({ vs: al.vs * 1000, gear: !!c.gear, hasMark: !!m, d: m ? m.d : 0, bearing: m ? m.bearing : NaN, heading: headingOfDir(o.horizon, (o.nose || o).f), altM: Math.max(0, al.alt * 1000), gspeed: v3.len(vt) * 1000, label: m ? m.label : 'MARK', K });
    },
    /** The deploy/recall prompt while landed, or null. b: { bay, out, why, recall }. */
    deploy(c, b) { return b ? deployPrompt({ landed: c.mode === 'landed', ...b, K }) : null; },
    /** The HUD options of this frame, decorated: the chip and its change clock, the banner, the glide cue, the ground check, the idle hint. */
    decorate(o, c, x = {}) {
      const t = x.t ?? 0, dt = S.lastT == null ? 0 : Math.max(0, Math.min(0.1, t - S.lastT));
      S.lastT = t;
      o.nearWorld = !!(o.horizon || (o.gauge && !o.gauge.star));
      const chip = modeChip(c, { ...o, beetleParked: !!x.beetleParked });
      if (S.chipWord == null) S.chipWord = chip.word; // (no flash on load)
      else if (chip.word !== S.chipWord) { S.chipWord = chip.word; S.chipT = 0; } else S.chipT += dt;
      o.chip = chip; o.chipT = S.chipT; note(S.seen.chips, chip.word);
      const critical = !!(o.hit || o.interdict || (o.glide && o.glide.breakIn != null) || (o.gauge && o.gauge.star && o.gauge.warn) || (c.hull != null && c.hull < 0.25));
      queue.tick(dt, { critical, paused: !!x.paused });
      o.banner = queue.view();
      if (o.banner) note(S.seen.banners, o.banner.b.id);
      // the cue under the compass: the mark's bearing and distance, kept from the glide through the approach
      o.glideCue = null;
      const sc = x.scene, ship = c.kind === 'ship';
      const ceil = ship && sc && o.craftWorld ? scCeiling(sc, o.craftWorld) : null;
      const approaching = ship && (c.mode === 'glide' || (c.mode === 'normal' && ceil && ceil.below));
      if (approaching && o.horizon) {
        const m = markOf(o, c);
        if (m) {
          const vW = c.mode === 'glide' && sc ? dirToWorld(sc, c.fr, c.v) : null;
          o.glideCue = markCue({ label: m.label, bearing: m.bearing, d: m.d, heading: headingOfDir(o.horizon, vW || (o.nose || o).f) });
        }
      }
      // the ground check: the last kilometer of a geared approach (the pad aid wins where there is one)
      o.groundScan = null;
      if (sc && (c.kind === 'ship' || c.kind === 'skiff') && c.gear && !o.padView) o.groundScan = scanner.step(t, sc, c);
      else scanner.reset();
      // the idle hint, behind its setting
      const word = chip.word, onKind = c.kind;
      const p = x.beetle || {};
      const hint = env.hints() && !x.suppressHint ? idleHint({
        word, kind: onKind, landed: c.mode === 'landed', docked: c.mode === 'docked', deployable: !!(p.bay && !p.out && !p.why), beetleOut: !!p.out, beetleText: p.text || null,
        belowCeiling: !!(ceil && ceil.below), hasMark: !!o.glideCue || !!o.wp, hasTarget: !!x.hasTarget, approach: x.approachText || null, throttle0: !(c.throttle > 0.02), nearLift: !!x.nearLift, K,
      }) : null;
      const busy = queue.showing || critical || !!x.panelOpen || !!o.interdict || (c.mode === 'glide') || !!o.help;
      idle.tick(dt, { busy, hint, T: idleAfter(word, onKind) });
      o.idle = busy ? null : idle.shown();
      S.seen.cue = o.glideCue ? o.glideCue.text : null;
      if (S.seen.cue) { const k = S.seen.cue.replace(/\d+/g, '9'); if (!S.seen.cues.includes(k) && S.seen.cues.length < 40) S.seen.cues.push(k); }
      for (const q of o.prompts || []) { const k = String(q).replace(/\d+/g, '9'); if (!S.seen.prompts.includes(k) && S.seen.prompts.length < 80) S.seen.prompts.push(k); } // (digits folded: one entry per kind of line)
      if (o.groundScan) note(S.seen.scans, o.groundScan.state);
      return o;
    },
  });
  return S;
}
