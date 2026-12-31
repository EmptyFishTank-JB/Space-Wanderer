// The Redline Burn, as the pilot has it (src/flight/redline.js is the burn itself; docs/redline/): the two keys (REDLINE BURN:
// light or cut; REDLINE VENT: dump the heat, which cuts the burn), the HUD's data and prompts, the one-time explainer the first
// time it is lit (profile.redlineTold, saved with the career), and how it is heard and felt each step (the drive's strain, the
// cues, the rumble that says which way the air is shoving the ship). Made by redlineOps(pl); pl is the pilot's shared object
// (src/ui/pilot.js).
import { redlineView, redlineReset, burnSpec } from '../../flight/redline.js';
import { v3 } from '../../flight/world3d.js';
import { dirToWorld } from '../../flight/craft.js';
import { haptics } from '../haptics.js';
import { promptOf } from '../controls.js';
import { newHullVoice, hullVoiceStep } from '../../audio/hull-voice.js';

/** The pressure (bar) under which the ship counts as down in a giant's clouds, for the optional prompt (the ammonia deck's tops are near 0.75 bar). */
export const CLOUD_BAR = 0.75;
/** The climb (m/s) that says the pilot is climbing out, for the optional prompt. */
export const CLIMBING_MS = 20;
/** The one-time explainer, the first time the burn is lit (K: a function's prompt label, as hud.js's). */
export const explainerText = (K) => `REDLINE BURN: the main drive pushed past its limit, a fast climb out of a giant's air. It costs fuel and heat, and past the red line its parts take damage. ${K('R', 'ship.redline')} cuts it; ${K('SHIFT+R', 'ship.redlineAbort')} vents the heat (and cuts it)`;

export function redlineOps(pl) {
  const { sound } = pl;
  /** Said once in a career, the first time the burn lights (pl.profile.redlineTold; saved with it). */
  function explainOnce() {
    const P = pl.profile;
    if (!P || P.redlineTold) return false;
    P.redlineTold = true;
    pl.say(explainerText((key, id) => promptOf(id, key)), 9);
    if (pl.save) try { pl.save(); } catch { /* a sandbox flight: fine */ }
    return true;
  }
  /** The keys: 'redline' (on, off) and 'redlineAbort' (the vent), handed to the ship's next flight step. */
  function redlineCmd(cmd) {
    const s = pl.session;
    if (!s) return;
    const c = pl.flying && s[pl.flying];
    if (!c || c !== s.ship) { if (c && c.kind !== 'suit') pl.say('No redline burn: this craft\'s drive can\'t take it', 2); return; }
    c.rlAsk = cmd === 'redlineAbort' ? 'abort' : 'toggle';
  }
  let hv = null;
  /**
   * The hull's own voice under pressure (src/audio/hull-voice.js): the flown craft in a giant's air creaking and groaning by its pressure against its rating, popping in a fast
   * descent, ticking as it settles; held while the burn is lit and just after one of its own hull sounds (rl). The groans rumble.
   */
  function hullVoice(rl) {
    const s = pl.session, c = s && (pl.flying ? s[pl.flying] : s.ship); // (walking about aboard, flying null: the ship's hull is heard round you all the more)
    if (!c || !c.air || !(c.air.rated > 0)) { if (hv) hv.t = null; return; }
    hv = hv || newHullVoice(Math.floor((s.t || 0) * 1000) ^ 0x5a17);
    for (const e of hullVoiceStep(hv, { t: s.t, bar: c.air.bar, rated: c.air.rated, burn: !!(c.redline && c.redline.on), redline: rl })) {
      sound.play(e.name, { k: e.k * 0.8, pitch: e.pitch });
      if (e.name === 'hullGroan') haptics.fire('hullGroan', e.rumble);
    }
  }
  /** Each step (after the flight's): the cues heard and felt, the drive's strain, the rumble's push; a ship mended or replaced (the insurer, a tow) starts whole. */
  function redlineTick(dt) {
    const s = pl.session, sh = s && s.ship, r = sh && sh.redline;
    hullVoice(!!(r && r.events && r.events.some((e) => e === 'creak' || e === 'groan' || e === 'breakup')));
    if (!r) { if (sound.redline) sound.redline(null, dt); return; }
    // (the hull put right in one go, as the insurer's new ship or a tow's patch-up does: the burn's damage goes with the old one)
    if ((sh.hull ?? 1) > (r.hullSeen ?? sh.hull ?? 1) + 0.5) redlineReset(sh);
    const R = sh.redline;
    R.hullSeen = sh.hull ?? 1;
    for (const ev of (R.events || []).splice(0)) {
      sound.play({ ignite: 'redlineOn', cut: 'redlineOff', clear: 'redlineOff', vent: 'redlineVent', tumble: 'redlineAlarm', recover: 'beep', groan: 'hullGroan', creak: 'hullCreak', fail: 'redlineFail', breakup: 'hullGroan' }[ev] || 'beep');
      if (ev === 'ignite') { haptics.fire('redlineKick'); explainOnce(); }
      else if (ev === 'vent') haptics.fire('redlineVent');
      else if (ev === 'groan' || ev === 'breakup' || ev === 'fail') haptics.fire('hullHit');
    }
    const ship = pl.flying === 'ship', on = !!R.on && ship, k = on ? Math.min(1, 0.35 + 0.65 * Math.min(1, R.t / ((burnSpec(sh) || { holdS: 20 }).holdS))) : 0;
    if (sound.redline) sound.redline(ship ? { on, k, heat: sh.heat || 0, tumble: R.tumble ? Math.hypot(...R.tumble.w) : 0 } : null, dt);
    // the rumble: the drive straining, and the air's shove on the grip it pushes toward (the strong motor the left, the weak one the right)
    haptics.layer('redline', on ? k : 0);
    const push = on ? (R.dist || [0, 0])[1] : 0;
    haptics.layer('redlinePushL', Math.min(1, Math.max(0, -push) * 1.2));
    haptics.layer('redlinePushR', Math.min(1, Math.max(0, push) * 1.2));
    haptics.layer('tumble', R.tumble && ship ? Math.min(1, Math.hypot(...R.tumble.w) / 3) : 0);
  }
  /**
   * The HUD's data for a craft (hudOpts: o.redline), or null: redline.js redlineView, with the escape vector as a direction
   * in the world (dir, for the HUD's cue) and the prompts (K: hud.js's key label for a binding).
   */
  function redlineHud(c, K) {
    const s = pl.session;
    if (!s || !c || c !== s.ship) return null;
    const v = redlineView(c, s.t);
    if (!v) {
      // (idle out of danger, down in a giant's clouds and climbing: the burn offered, calmly, as the fast way up; nothing drawn)
      const x = c.redline && c.redline.ctx, air = c.air;
      if (c.mode === 'normal' && !c.gear && air && x && x.t > s.t - 0.5 && air.bar >= CLOUD_BAR && c.p && c.v && v3.dot(c.v, v3.norm(c.p)) * 1000 > CLIMBING_MS) return { idle: true, prompts: [`${K('R', 'ship.redline')} REDLINE BURN: FAST CLIMB (OPTIONAL)`] };
      return null;
    }
    v.dir = v.e ? dirToWorld(s.scene, c.fr, v.e) : null;
    v.prompts = redlinePrompts(v, c.mode, K);
    return v;
  }
  return { redlineCmd, redlineTick, redlineHud, explainOnce };
}

/**
 * The prompts for the burn's state (v: redlineView's, mode: the craft's flight mode, K(key, id): a function's prompt label):
 * each names its full binding (B+Y, B+X on the pad; R, SHIFT+R on the keys) and what it does, the burn and the vent apart.
 */
export function redlinePrompts(v, mode, K) {
  const P = [], burn = K('R', 'ship.redline'), vent = K('SHIFT+R', 'ship.redlineAbort');
  if (mode !== 'normal' || !v) return P;
  if (v.on) P.push(`${burn} CUT THE REDLINE BURN`, `${vent} REDLINE VENT: DUMP HEAT`);
  else if (v.tumble) P.push('COUNTER-STEER AGAINST THE SPIN', `${vent} REDLINE VENT: DUMP HEAT`);
  else if (v.vent > 0) P.push(`VENTING: THRUSTERS BACK IN ${Math.ceil(v.vent)} S`);
  else if (v.cool > 0) P.push(`REDLINE COOLING: ${Math.ceil(v.cool)} S`);
  else if (v.zone) P.push(`${burn} LIGHT THE REDLINE BURN: CLIMB OUT`);
  return P;
}
