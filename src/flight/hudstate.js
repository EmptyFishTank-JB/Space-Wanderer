// What the HUD styles draw from: one plain object read off the game's own state (the options hudOpts builds in src/ui/pilot.js: the craft, the target, the
// contacts, the comms...). Nothing is invented here: an item the game has no data for is null, and a style hides it.
import { v3 } from './world3d.js';
import { clamp01 } from '../render/gfx.js';
import { speedZone, massLocked, flagList, fmtRate, fmtAlt } from './hud.js';
import { altitude, dirToWorld, HYPER_S, JUMP_CHARGE_S, CHARGE_S, BOOST_COOL, DROP_KM, SAFE_DROP_KMS } from './craft.js';

/** The mode's words: what the drive is doing, and its color class ('super' blue, 'warn' amber, else 'ok'). */
export function modeWords(c, o) {
  const t = c.mode;
  const line = t === 'hyper' ? `HYPERSPACE ${Math.max(0, HYPER_S - (c.hyperT || 0)).toFixed(0)}` : c.jcharge != null ? `JUMP CHARGE ${Math.max(0, JUMP_CHARGE_S - c.jcharge).toFixed(1)}` : t === 'super' ? 'SUPERCRUISE' : t === 'glide' ? 'GLIDE' : t === 'charging' ? `FRAME SHIFT ${Math.max(0, CHARGE_S - c.charge).toFixed(1)}` : t === 'docked' ? `DOCKED: PAD ${c.dock || ''}` : t === 'landed' ? 'LANDED' : 'NORMAL SPACE';
  const cls = t === 'super' || t === 'glide' ? 'super' : t === 'charging' ? 'warn' : 'ok';
  return { line, cls, breaking: t === 'glide' && o.glide && o.glide.breakIn != null };
}
/** Flag lines the lamps and plates of a style stand for (a style passes the ones it shows itself, so they are not written twice). */
export const FLAG_LAMPS = { lights: /^LIGHTS ON$/, fa: /^FLIGHT ASSIST OFF$/, wanted: /^WANTED HERE$/, hard: /^HARDPOINTS /, dockpc: /^DOCK COMPUTER: / };

/** The state. o: drawHud's options. */
export function hudState(o) {
  const { scene, craft: c, cam, t } = o, W0 = o.craftWorld, tg = o.target || null;
  const sc = c.mode === 'super', speed = sc ? c.sc || 0 : v3.len(c.v || [0, 0, 0]);
  const glide = c.mode === 'glide' && c.glide;
  const fwd = sc ? clamp01((c.sc || 0) / Math.max(1e-6, c.scLim || c.sc || 1)) : glide ? clamp01(v3.len(c.v) / Math.max(1e-6, c.glide.v0 || 1)) : c.spec && c.spec.vmax ? v3.dot(c.v, c.f) / c.spec.vmax : 0;
  const S = { o, c, t, cam, W0, mode: c.mode, super: sc, glide: !!glide, speed, fwd, throttle: c.throttle || 0, zone: speedZone(c, tg, W0) };
  const m = modeWords(c, o); S.modeLine = m.line; S.modeCls = m.cls; S.modeBreaking = m.breaking;
  S.where = String(c.fr.kind === 'station' ? scene.station.name : c.fr.kind === 'spin' || c.fr.kind === 'body' ? `NEAR ${scene.byId[c.fr.id].name}` : scene.sys.name).toUpperCase().slice(0, 40);
  S.boostOn = c.boostT > 0; S.boostFill = c.boostCD > 0 ? 1 - c.boostCD / BOOST_COOL : null;
  S.pips = c.pips || null;
  S.shielded = c.shield !== undefined; S.shield = c.off && c.off.shield ? 0 : clamp01(c.shield ?? 1); S.hull = clamp01(c.hull ?? 1);
  S.fuel = clamp01(c.fuel ?? 1); S.fuelRate = o.fuelUse != null && o.fuelUse > 0 ? fmtRate(o.fuelUse) : null;
  S.heat = clamp01(c.heat || 0); S.cap = c.cap < 0.999 ? clamp01(c.cap) : 1;
  S.mass = o.massLocked ?? massLocked(c, scene, W0); S.gear = !!c.gear; S.scoop = !!c.hatch; S.lights = !!c.lights; S.faOff = !!(c.faOff && c.mode === 'normal');
  S.hardpoints = o.hardpoints || null; S.fireGroup = o.fireGroup || null; S.kit = o.kit || null; S.groups = o.hpGroups || null; S.wanted = !!o.wanted;
  S.shieldsOff = !!(c.off && c.off.shield);
  // the target, and how it is closing
  if (tg) {
    const toT = v3.norm(v3.sub(tg.p, W0)), d = tg.surf ? tg.surf.d : v3.len(v3.sub(tg.p, W0)); // (a waypoint near its world: the way over the ground)
    const vel = sc ? v3.mul((o.nose || cam).f, c.sc || 0) : c.v && c.fr ? dirToWorld(scene, c.fr, c.v) : [0, 0, 0];
    const closing = c.mode === 'docked' || c.mode === 'landed' || v3.len(vel) < 0.001 ? null : v3.dot(vel, toT);
    S.target = { ...tg, d, closing, eta: closing !== null && closing > 1e-9 ? d / closing : null, dir: v3.norm(v3.sub(tg.p, cam.p)) };
  } else S.target = null;
  // altitude over a world, and the safe drop at a port
  const al = altitude(scene, c); S.alt = al && al.alt < 200 ? al : null;
  S.altText = S.alt ? [fmtAlt(S.alt.alt, S.alt.body), `V/S ${Math.round(S.alt.vs * 1000)} M/S`] : null;
  S.safeDrop = !!(tg && sc && tg.kind === 'station' && S.target.d < DROP_KM && c.sc < SAFE_DROP_KMS);
  S.flags = flagList(o, c, true, t);
  S.comms = (o.comms || []).slice(-4).map((m) => ({ who: m.who, text: m.text, age: m.age })).filter((m) => m.age < 14 * 1.4);
  S.toast = c.msgT > 0 && c.msg ? c.msg : o.toast || null; S.msgAlpha = c.msgT > 0 ? clamp01(c.msgT * 2) : 1;
  S.prompts = (o.prompts || []).slice(0, 3);
  S.help = o.help || null;
  // the new items: each only when the game has the data, else null (hidden)
  S.mission = o.mission || null; S.cargo = o.cargo || null; S.modules = o.modules && o.modules.length ? o.modules : null;
  S.fsd = o.fsd || null; // { cool: s left, charge: s left } of the frame-shift drive, when it is doing something
  S.gravity = S.alt ? S.alt.body.g / 9.81 : null;
  S.route = o.route || null; S.jumpTo = c.jumpTo || null;
  // who is behind you, and who aims at you: hostile ships close by, in the nose's frame
  const A = o.nose && o.nose.f ? o.nose : c;
  S.threats = []; S.hostiles = 0;
  for (const b of o.blips || []) {
    if (!b.hostile || b.kind !== 'ship') continue;
    const d = v3.sub(b.p, W0), dist = v3.len(d);
    if (dist > 8) continue;
    S.hostiles++;
    const v = { x: v3.dot(d, A.r), y: v3.dot(d, A.u), z: v3.dot(d, A.f) };
    const aiming = b.f && dist < 3 && v3.dot(b.f, v3.mul(d, -1 / (dist || 1))) > 0.9;
    const behind = v.z < 0 && dist < 3;
    if (aiming || behind) S.threats.push({ v, dist, kind: aiming ? 'ON YOU' : 'BEHIND', name: 'HOSTILE' });
  }
  S.threats.sort((a, b) => a.dist - b.dist);
  // how loud the situation is, 0 (calm) to 1 (act now): the styles that fade with danger read it
  S.alert = clamp01(Math.max(S.hostiles ? 0.55 : 0, S.threats.length ? 0.9 : 0, S.shielded && S.shield < 0.4 ? 0.8 : 0, S.hull < 0.4 ? 1 : 0, S.heat > 0.75 ? 0.7 : 0, o.hit ? 1 : 0, o.interdict ? 1 : 0, S.wanted ? 0.45 : 0));
  return S;
}
