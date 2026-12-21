// Landing guidance, the words (pure, no DOM): the steer-to-mark cue kept under the compass, the approach prompts that replace "climb above 11 km" once there is a mark to
// come down to, the Beetle's deploy/recall prompts, and the idle next-action hint with its pacing. Spec sections 3, 5.1 and 6 of
// claude_review/Space-Wanderer_Grok_Bot_Landing_and_Transition_Feedback_Spec_2026-12-21.md. K(id, fallback) names a key or button (controls.js promptOf).
import { fitSub } from './transitions.js';

export const wrap180 = (d) => ((((d + 180) % 360) + 360) % 360) - 180;
const b3 = (d) => String(Math.round(((d % 360) + 360) % 360) % 360).padStart(3, '0');
const km = (k) => (k < 1 ? `${Math.round(k * 1000)} M` : `${k < 100 ? k.toFixed(1) : Math.round(k)} KM`);

/** How the nose or track lies to the mark: { word, cls } for rel degrees (positive: the mark is to the right). */
export function steer(rel) {
  const a = Math.abs(rel);
  if (a <= 5) return { word: 'ON COURSE', cls: 'ok' };
  const n = Math.round(a);
  if (a <= 45) return { word: `STEER ${rel < 0 ? '<' : '>'} ${n}°`, cls: 'warn' };
  return { word: `TURN ${rel < 0 ? '<' : '>'} ${n}°`, cls: 'alert' };
}

/**
 * The cue under the compass: "MARK 042° · 12.3 KM · ON COURSE". a: { label ('MARK' or a site's name), bearing (deg to it), heading (deg, the ground track in a glide, the nose else), d (km over the ground) }.
 * { text, parts: [{ s, cls }] } (the steer part colored), or null without a bearing.
 */
export function markCue(a) {
  if (!a || !Number.isFinite(a.bearing) || !(a.d >= 0)) return null;
  const st = Number.isFinite(a.heading) ? steer(wrap180(a.bearing - a.heading)) : null;
  const head = `${String(a.label || 'MARK').toUpperCase().slice(0, 12)} ${b3(a.bearing)}° · ${km(a.d)}`;
  const parts = [{ s: head, cls: 'plain' }];
  if (st) parts.push({ s: ` · ${st.word}`, cls: st.cls });
  return { text: parts.map((p) => p.s).join(''), parts };
}

/**
 * The approach prompt, normal flight below the gravity drive line (replacing "climb above 11 km"): the lines for the prompt box, or null to keep today's climb prompt.
 * a: { vs (m/s, positive up), gear, hasMark, d (km to it over the ground), bearing, heading, altM (over the ground), gspeed (m/s), label, K }
 */
export function approachPrompt(a) {
  const K = a.K || ((id, f) => f);
  if (a.vs > 5) return null; // (climbing: the climb prompt is the right one)
  if (!a.hasMark) {
    if (a.altM > 1500 || a.vs > -1) return null; // (high or level with nowhere to go: the old prompt)
    const out = [`NO MARK: ${K('ship.sysmap', '2')} MAP TO MARK A SPOT`];
    if (!a.gear && a.altM < 1000) out.push(`GEAR ${K('ship.gear', 'L')}`);
    return out;
  }
  const d = a.d, lab = String(a.label || 'MARK').toUpperCase().slice(0, 12);
  if (d > 2) {
    const st = Number.isFinite(a.heading) && Number.isFinite(a.bearing) ? ` · ${steer(wrap180(a.bearing - a.heading)).word}` : '';
    return [`${lab} ${km(d)} ${b3(a.bearing)}°${st}`];
  }
  if (d >= 0.3) {
    return [`SLOW: ${km(d)} · ALT ${Math.round(a.altM)} M`]; // (amber in the box when tooFast)
  }
  return [a.gear ? `OVER THE ${lab}: SET DOWN` : `OVER THE ${lab} · GEAR ${K('ship.gear', 'L')}`];
}

/** Whether the approach is too fast for how close it is (the prompt's amber): ground speed over a limit that falls with the distance. */
export const tooFast = (dKm, gspeed) => gspeed > Math.max(20, Math.min(250, (dKm * 1000) / 15));

/**
 * The Beetle's prompt while the ship is landed, or null: deploy, recall (parked near), or why not.
 * a: { landed, bay (the ship carries one), out (a Beetle is out), nearM (its distance from the ship when out, m, else null), why (roverBlocked or deployWhy text, or null), recall (recallWhy null: can be called), K }
 */
export function deployPrompt(a) {
  const K = a.K || ((id, f) => f);
  if (!a.landed || !a.bay) return null;
  if (a.out) return a.recall ? `${K('ship.rover', 'SHIFT+B')} RECALL THE BEETLE` : null;
  if (a.why) return fitSub(`BEETLE: ${String(a.why).replace(/^[^:]*: /, '')}`, 36).replace(/\.$/, '');
  return `${K('ship.rover', 'SHIFT+B')} DEPLOY THE BEETLE`;
}

/**
 * What to say when nothing has happened for a while (first match), or null: { text, ctx } (ctx names the situation: the pacing is per situation).
 * s: { word (the chip's), kind ('ship'|'rover'|'skiff'), landed, docked, deployable, beetleOut, beetleNear, beetleText, belowCeiling, hasMark, hasTarget, approach (the approach line), throttle0, nearLift, K }
 */
export function idleHint(s) {
  const K = s.K || ((id, f) => f);
  const ctx = `${s.word}|${s.hasTarget ? 'target' : 'none'}|${s.beetleOut ? 'out' : 'in'}`;
  let text = null;
  if (s.docked) return null;
  if (s.kind === 'rover') text = s.nearLift ? `NEXT: STOW ${K('rover.stow', 'B')}` : !s.hasTarget ? `NEXT: MARK A SPOT ${K('rover.sysmap', '2')}` : null;
  else if (s.landed) text = s.deployable ? `NEXT: DEPLOY THE BEETLE ${K('ship.rover', 'SHIFT+B')}` : s.beetleOut && s.beetleText ? `NEXT: ${s.beetleText} · OR LIFT OFF ${K('ship.launch', 'SHIFT+L')}` : `NEXT: LIFT OFF ${K('ship.launch', 'SHIFT+L')}`;
  else if (s.word === 'GRAVITY CRUISE') text = !s.hasTarget ? `NEXT: PICK A TARGET ${K('ship.ahead', 'T')} OR ${K('ship.sysmap', '2')} MAP` : s.throttle0 ? `NEXT: THROTTLE UP ${K('ship.thrUp', 'W')}` : null;
  else if (s.word === 'FLIGHT' || s.word === 'NORMAL SPACE') {
    if (s.belowCeiling) text = s.hasMark && s.approach ? `NEXT: ${s.approach}` : `NEXT: MARK A SPOT ${K('ship.sysmap', '2')}`;
    else text = s.hasTarget ? `NEXT: GRAVITY DRIVE ${K('ship.drive', 'J')}` : `NEXT: PICK A TARGET ${K('ship.ahead', 'T')} OR ${K('ship.sysmap', '2')} MAP`;
  }
  return text ? { text: fitSub(text, 44), ctx } : null;
}

/** How long it stays quiet before a hint (s), by where the player is. */
export const idleAfter = (word, kind) => (kind === 'rover' || word === 'LANDED' || word === 'DOCKED' ? 8 : 12);

/**
 * The hint's pacing: idle for T seconds (8 landed or in the Beetle, 12 in flight), nothing busy; any input hides it and the next one in the same situation waits twice as long
 * (8, 16, 32 s); after 3 in one situation it stops until the situation changes. Driven by tick(dt, { busy, hint }), poke() on any input; shown() is what to draw.
 */
export class IdleHint {
  constructor() { this.quiet = 0; this.ctx = null; this.count = 0; this.on = null; }
  poke() { this.quiet = 0; if (this.on) { this.on = null; } }
  /** hint: idleHint()'s answer or null; busy: a banner, a red line, a panel, an alert is up; T: the situation's quiet time. */
  tick(dt, { busy = false, hint = null, T = 12 } = {}) {
    const ctx = hint ? hint.ctx : null;
    if (ctx !== this.ctx) { this.ctx = ctx; this.count = 0; this.quiet = 0; this.on = null; }
    if (busy || !hint) { this.quiet = 0; this.on = null; return; }
    if (this.on) { this.on.age += dt; this.on.text = hint.text; return; }
    this.quiet += dt;
    if (this.count < 3 && this.quiet >= T * 2 ** this.count) { this.count++; this.on = { text: hint.text, age: 0 }; this.quiet = 0; }
  }
  /** { text, age (s since it came up) } or null. */
  shown() { return this.on; }
}
