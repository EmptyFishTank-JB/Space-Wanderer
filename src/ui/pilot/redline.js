// The Redline Burn, as the pilot has it (src/flight/redline.js is the burn itself; docs/redline/): the two keys (the burn on
// and off, and the emergency vent), the HUD's data and prompts, and how it is heard and felt each step (the drive's strain,
// the cues, the rumble that says which way the air is shoving the ship). Made by redlineOps(pl); pl is the pilot's shared
// object (src/ui/pilot.js).
import { redlineView, redlineReset, burnSpec } from '../../flight/redline.js';
import { dirToWorld } from '../../flight/craft.js';
import { haptics } from '../haptics.js';

export function redlineOps(pl) {
  const { sound } = pl;
  /** The keys: 'redline' (on, off) and 'redlineAbort' (the vent), handed to the ship's next flight step. */
  function redlineCmd(cmd) {
    const s = pl.session;
    if (!s) return;
    const c = pl.flying && s[pl.flying];
    if (!c || c !== s.ship) { if (c && c.kind !== 'suit') pl.say('No redline burn: this craft\'s drive can\'t take it', 2); return; }
    c.rlAsk = cmd === 'redlineAbort' ? 'abort' : 'toggle';
  }
  /** Each step (after the flight's): the cues heard and felt, the drive's strain, the rumble's push; a ship mended or replaced (the insurer, a tow) starts whole. */
  function redlineTick(dt) {
    const s = pl.session, sh = s && s.ship, r = sh && sh.redline;
    if (!r) { if (sound.redline) sound.redline(null, dt); return; }
    // (the hull put right in one go, as the insurer's new ship or a tow's patch-up does: the burn's damage goes with the old one)
    if ((sh.hull ?? 1) > (r.hullSeen ?? sh.hull ?? 1) + 0.5) redlineReset(sh);
    const R = sh.redline;
    R.hullSeen = sh.hull ?? 1;
    for (const ev of (R.events || []).splice(0)) {
      sound.play({ ignite: 'redlineOn', cut: 'redlineOff', clear: 'redlineOff', vent: 'redlineVent', tumble: 'redlineAlarm', recover: 'beep', groan: 'hullGroan', creak: 'hullCreak', fail: 'redlineFail', breakup: 'hullGroan' }[ev] || 'beep');
      if (ev === 'ignite') haptics.fire('redlineKick');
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
    if (!v) return null;
    v.dir = v.e ? dirToWorld(s.scene, c.fr, v.e) : null;
    v.prompts = [];
    if (c.mode === 'normal') {
      if (v.on) v.prompts.push(`${K('R', 'ship.redline')} CUT THE BURN`, `${K('SHIFT+R', 'ship.redlineAbort')} EMERGENCY VENT`);
      else if (v.tumble) v.prompts.push('COUNTER-STEER AGAINST THE SPIN', `${K('SHIFT+R', 'ship.redlineAbort')} EMERGENCY VENT`);
      else if (v.vent > 0) v.prompts.push(`VENTING: THRUSTERS BACK IN ${Math.ceil(v.vent)} S`);
      else if (v.cool > 0) v.prompts.push(`REDLINE COOLING: ${Math.ceil(v.cool)} S`);
      else if (v.zone) v.prompts.push(`${K('R', 'ship.redline')} REDLINE BURN`);
    }
    return v;
  }
  return { redlineCmd, redlineTick, redlineHud };
}
