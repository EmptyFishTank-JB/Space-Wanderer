// The sense of speed, on purpose. Speed is not felt from the number: it is felt from the field of view opening up, the
// camera hanging low and close and being pulled back as it accelerates, the view shaking at a stride's rate on rough
// ground, the horizon rolling with the bank, the edges of the picture smearing and splitting into colors, the ground
// and the air full of things going past, the sound of wind and engine, and a kick when the boost lights. Each of
// those is one line here, driven by the speeder's speed, its acceleration, the ground's roughness and the boost,
// and each is scaled by the SPEED EFFECTS setting (LOW, MEDIUM, HIGH; the graphics screen's row, default MEDIUM) for
// players who find the motion too much. The existing settings are respected where they overlap: the film look
// (off: no fringes from here), the motion blur (on: the radial blur is eased so the two don't pile up), the camera lag.
// Pure: no DOM.
import { SPEEDER } from './speeder.js';

export const SPEED_LEVELS = [0, 1, 2];
export const SPEED_NAMES = ['LOW', 'MEDIUM', 'HIGH'];
export const SPEED_DEFAULT = 1;

/** The tunables: the numbers each effect has at its strongest at MEDIUM, and by what each level scales it. */
export const FX = {
  fov: { base: 70, top: 95, boost: 7, kick: 5, tauUp: 0.38, tauDown: 0.22 }, // degrees: wider with speed (95 at the top speed), more on the boost, a punch as it lights
  cam: { back: 12.5, up: 3.6, close: { back: 7.5, up: 2.0 }, accel: 1.7, brake: 1.3, speedIn: 1.0, upLow: 0.55, tau: 0.28, ahead: 22 }, // meters: low and close behind; pulled back with the pull, pushed in braking
  shake: { rest: 0.012, speed: 0.07, rough: 0.12, boost: 0.08, knock: 0.35, rot: 0.0012, hz: [21, 37, 53] }, // meters of shake, from the stride's hum up
  roll: 0.5, // the camera rolls this share of the speeder's bank
  blur: { from: 0.35, span: 0.8, boost: 0.25, withMotionBlur: 0.6 }, // the radial blur: from this share of top speed, over this much more; eased when the motion blur is on
  ca: { top: 2.2, boost: 0.5 }, // the film's fringes times (1 + this * the share of top speed)
  vig: { top: 0.08, pulse: 0.3 }, // dark corners added at the top speed, and a boost's pulse
  flash: 1, // a boost's pale wash at the edges
  streaks: { from: 0.25, count: 90 }, // lines in the air, from this share of the top speed
  flecks: { count: 150, cell: 7 }, // specks of the ground going by, and how far apart they lie
  over: { fov: 9, streaks: 0.6, blur: 0.3, shake: 0.06, ca: 0.6, tau: 0.25 }, // an overcharge (a tube's power-up: o.over, tubephys.js): the field wider, more streaks, more blur and fringes, a harder shake, eased in and out
};
/** What each level multiplies: LOW (for the motion-sensitive: much calmer), MEDIUM, HIGH. */
export const LEVEL = [
  { fov: 0.4, cam: 0.5, shake: 0.2, roll: 0.3, blur: 0.25, ca: 0.4, vig: 0.5, flash: 0.3, streaks: 0.35, flecks: 0.6, dust: 0.7 },
  { fov: 1, cam: 1, shake: 1, roll: 1, blur: 1, ca: 1, vig: 1, flash: 1, streaks: 1, flecks: 1, dust: 1 },
  { fov: 1.12, cam: 1.25, shake: 1.5, roll: 1.2, blur: 1.4, ca: 1.7, vig: 1.4, flash: 1.3, streaks: 1.5, flecks: 1.2, dust: 1.2 },
];
export const levelOf = (v) => LEVEL[SPEED_LEVELS.includes(v) ? v : SPEED_DEFAULT];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

/** How much of the shake each camera takes: the cockpit only a tenth (the user: the inside view was far too turbulent to drive from), the hood a little less than the chase. */
export const VIEW_SHAKE = { cockpit: 0.1, hood: 0.7 };
/** The state the effects keep between frames (eased values, the boost's kick, the knocks' shake). */
export function newFx() {
  return { fov: FX.fov.base, back: FX.cam.back, up: FX.cam.up, boostK: 0, overK: 0, kick: 9, impulse: 0, acc: 0, hitSeen: -9, t: 0, out: null, wasBoost: false, landed: 0 };
}

/**
 * One frame of effects. fx: the state (newFx); s: the speeder; dt: the frame's time (s); o: { level (0..2), view ('chase', 'close',
 * 'hood'), motionBlur (the setting, 0..2), over (an overcharge is on: a tube's power-up), boosting, lookYaw (rad: the look-around's turn off the line, src/flight/racelook.js; 0 straight on) and
 * lookOff (0..1: how far off the line, from offAxis) }. Looking off-axis, the forward effects ease: the radial blur and the fringes, the pull-back, and the roll turns
 * with the view (looking back, a bank to the right leans the horizon the other way). Fills and returns fx.out:
 *   fov (deg), back and up (m behind and over the speeder), ahead (m: where the camera looks), shake: [x, y, z] (m) and rot (rad),
 *   roll (rad), blur (0..1), caK, vig, flash, streaks (0..1), flecks (0..1), dust (0..1), and for the sound: speed (share of top), wind, engine (pitch), kick.
 */
export function stepFx(fx, s, dt, o = {}) {
  const L = levelOf(o.level), view = o.view || 'chase';
  dt = clamp(dt, 0, 0.1);
  fx.t += dt;
  const HP = s.P || SPEEDER; // (the craft's own handling: its top speed and pull are what the effects scale by)
  const u = s.speed / HP.top; // the share of the craft's top speed (1.43 at the boost's)
  const boosting = !!s.boosting;
  if (boosting && !fx.wasBoost) fx.kick = 0;
  fx.wasBoost = boosting;
  fx.kick += dt;
  fx.boostK += ((boosting ? 1 : 0) - fx.boostK) * (1 - Math.exp(-dt / (boosting ? 0.18 : 0.45)));
  fx.overK += ((o.over ? 1 : 0) - fx.overK) * (1 - Math.exp(-dt / FX.over.tau)); // (an overcharge, on top of the boost's)
  const OV = fx.overK;
  const kickE = Math.exp(-fx.kick / 0.28) * (fx.kick < 1.5 ? 1 : 0), kickUp = fx.kick < 0.12 ? fx.kick / 0.12 : 1;
  // the field of view: wider with speed, a little more on the boost, a punch as it lights; eased
  const F = FX.fov, widen = (F.top - F.base) * L.fov, fovT = F.base + widen * Math.pow(clamp(u, 0, 1), 0.85) + F.boost * L.fov * fx.boostK + F.kick * L.fov * kickE * kickUp + FX.over.fov * L.fov * OV;
  fx.fov += (fovT - fx.fov) * (1 - Math.exp(-dt / (fovT > fx.fov ? F.tauUp : F.tauDown)));
  // the camera: low and close; the pull draws it back, the brake pushes it in, speed lowers it
  const C = FX.cam, cl = view === 'close' ? C.close : { back: C.back, up: C.up };
  fx.acc += (clamp(s.accel / HP.thrust, -2, 2.2) - fx.acc) * (1 - Math.exp(-dt / C.tau));
  const off = clamp(o.lookOff || 0, 0, 1), lookCos = Math.cos(o.lookYaw || 0); // (looking round: the forward effects eased)
  const pullBack = (fx.acc > 0 ? C.accel * Math.min(fx.acc, 1.8) : C.brake * Math.max(fx.acc, -1)) * L.cam * (1 - 0.5 * off);
  const back = cl.back + pullBack - C.speedIn * clamp(u, 0, 1) * L.cam + (view === 'hood' ? 0 : 0);
  const up = cl.up - C.upLow * clamp(u, 0, 1) * L.cam * (view === 'close' ? 0.4 : 1);
  // the shake: a hum that grows with speed, bumpy ground and the boost, and a jolt from a knock or a hard landing
  if (s.hit && s.hit.t !== fx.hitSeen) { fx.hitSeen = s.hit.t; fx.impulse = Math.max(fx.impulse, clamp(s.hit.impact / 55, 0.2, 1.3)); }
  if (s.landed > 6) { fx.impulse = Math.max(fx.impulse, clamp(s.landed / 40, 0.15, 0.8)); }
  s.landed = 0;
  fx.impulse *= Math.exp(-dt / 0.45);
  const Sh = FX.shake;
  const amp = (Sh.rest + Sh.speed * Math.pow(clamp(u, 0, 1.4), 1.6) + Sh.rough * clamp(s.rough * 0.6, 0, 1) * clamp(u * 1.4, 0, 1) + Sh.boost * fx.boostK + Sh.knock * fx.impulse + FX.over.shake * OV) * L.shake * (VIEW_SHAKE[view] ?? 1);
  const [h1, h2, h3] = Sh.hz, t = fx.t, T = 6.2832;
  const shake = [amp * (Math.sin(T * h1 * t) * 0.6 + Math.sin(T * h2 * t + 1.3) * 0.4), amp * (Math.sin(T * h2 * t + 0.4) * 0.5 + Math.sin(T * h3 * t + 2.1) * 0.5), amp * (Math.sin(T * h1 * t + 2.2) * 0.5 + Math.sin(T * h3 * t) * 0.5)];
  // the lens
  const B = FX.blur, bu = smooth((u - B.from) / B.span);
  let blur = (0.78 * bu + B.boost * fx.boostK + FX.over.blur * OV) * L.blur;
  if (o.motionBlur) blur *= B.withMotionBlur; // (the trail blur is on: the two aren't piled up)
  blur *= 1 - 0.85 * off; // (a smear out from the middle of the picture is for looking where you go)
  const caK = 1 + (FX.ca.top * Math.pow(clamp(u, 0, 1.2), 1.2) + FX.ca.boost * fx.boostK + FX.over.ca * OV) * L.ca * (1 - 0.5 * off);
  const vig = (FX.vig.top * clamp(u, 0, 1.2) + FX.vig.pulse * kickE * kickUp) * L.vig;
  const flash = FX.flash * kickE * kickUp * L.flash;
  fx.out = {
    fov: fx.fov, back, up, ahead: C.ahead, shake, rot: Sh.rot * amp / Math.max(0.01, Sh.rest) * 0.12 * (Math.sin(T * h2 * t) ), roll: (s.bank * FX.roll * L.roll + (s.slip || 0) * 0.25 * L.roll * clamp(u, 0, 1)) * lookCos,
    blur: clamp(blur, 0, 1), caK, vig: clamp(vig, 0, 0.5), flash: clamp(flash, 0, 1),
    streaks: (clamp((u - FX.streaks.from) / (1 - FX.streaks.from), 0, 1) + FX.over.streaks * OV) * L.streaks, overK: OV, flecks: clamp(u * 1.6, 0, 1) * L.flecks,
    dust: clamp(s.speed / 55, 0, 1) * (1 - smooth((s.alt - 2.5) / 6)) * L.dust * (s.drifting ? 1.5 : 1),
    speed: u, wind: Math.pow(clamp(u, 0, 1.4), 1.4), engine: 0.55 + 0.75 * clamp(u, 0, 1.4) + 0.25 * fx.boostK, kick: kickE * kickUp, boostK: fx.boostK, boosting, impulse: fx.impulse,
  };
  return fx.out;
}

/** The same effects with nothing going on (the camera at rest): for a still frame, a screenshot, a test. */
export function restFx(level = SPEED_DEFAULT, view = 'chase') {
  const fx = newFx();
  return stepFx(fx, { speed: 0, accel: 0, bank: 0, slip: 0, rough: 0, alt: 1.6, boosting: false, drifting: false }, 0.016, { level, view });
}

/** The field of view (deg) at a speed share u of the top speed after it has settled, at a level: for the docs and the tests. */
export const fovAt = (u, level = SPEED_DEFAULT, boost = false) => { const L = levelOf(level), F = FX.fov; return F.base + (F.top - F.base) * L.fov * Math.pow(clamp(u, 0, 1), 0.85) + (boost ? F.boost * L.fov : 0); };
