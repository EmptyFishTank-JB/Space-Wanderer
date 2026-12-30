// The controller's rumble, as a mixer. The game says what is going on (an engine at this throttle, a hit this hard) and
// this decides what the motors do, so that every effect lives in one table (EFFECTS, below) and can be tuned there, or
// live on dev/haptics.html.
//
//   CONTINUOUS LAYERS (engine, speed buzz, drift, ...): the game calls layer(id, x) each frame with a strength 0..1. A
//     layer eases toward it (its own attack and release), may be gritty (random from slice to slice) or wobble (a slow
//     pulse), and is dropped by itself if the game stops saying so (layerTtl): a forgotten layer cannot buzz forever.
//   ONE-SHOTS (a gate's tick, a landing, a gun's round): fire(id, scale) starts an impulse with an envelope (attack, hold,
//     decay), summed on top of the layers. Each has a priority; a loud one DUCKS the layers (and quieter shots) while it rings, so an
//     impact cuts through the engine rather than adding to it. Everything is summed and clamped to 1 per motor.
//   MOTORS: low = the strong motor (weight, impacts, the engine), high = the weak motor (texture, buzz, detail), lt and
//     rt = the triggers' own motors (throttle, boost, brake), only where the pad has them (Xbox pads, Chromium on
//     Windows) and TRIGGER RUMBLE is on.
//
// Sending: the Gamepad API plays an effect for a duration, and a new effect replaces the one before. So a slice is
// sent (sliceMs, short: if the game stalls it ends by itself) and refreshed every refreshMs, or at once when the mix
// jumps or a one-shot starts; nothing is sent while there is nothing to play. The backend is platform.rumble
// (src/platform.js: dual-rumble, trigger-rumble, or Firefox's pulse; an Electron or Steam Input build swaps its own).
//
// Stopping: stopAll() at once, and by itself on blur, a hidden tab, the pad going away; hold(true) is the pause and the
// menus (nothing plays, but the TEST RUMBLE's own forced effects). The setting (OFF, LOW, MEDIUM, HIGH) scales the whole mix.
import { platform } from '../platform.js';

/** The settings' words and what each multiplies the mix by (after the clamp: HIGH is the effects as tuned, full). */
export const LEVELS = ['OFF', 'LOW', 'MEDIUM', 'HIGH'];
export const LEVEL_SCALE = [0, 0.45, 0.75, 1];
export const DEFAULT_LEVEL = 2;

/** Timing and shaping: all of it tunable (the dev page's sliders move the first three). */
export const TUNE = {
  sliceMs: 80, // how long each effect sent plays if nothing replaces it (the stall's failsafe)
  refreshMs: 40, // a slice is sent again at least this often while anything plays
  minGapMs: 16, // and never twice within this (a frame), whatever jumps
  jump: 0.1, // a change of this much in any motor sends at once
  layerTtl: 0.15, // s a layer holds after the game last set it
  maxShots: 10, // one-shots at once: past this the weakest, lowest priority one is dropped
  priorityDuck: 0.6, // a shot is ducked by this much per ten steps of priority below the loudest ringing one
  ringing: 0.3, // a shot rings (ducks the others) while its envelope is above this
  motor: { // each motor's dead zone (below it: off) and the lowest it should be sent at (a pad's motors do nothing small)
    low: { cut: 0.02, floor: 0.14 }, high: { cut: 0.02, floor: 0.1 }, trig: { cut: 0.02, floor: 0.06 },
  },
};

/**
 * Every effect, by id. A LAYER ('layer'): low, high, lt, rt are each a gain at x = 1, or [gain, curve] (the motor is
 * gain * x^curve); up and down (s) are how fast it eases up and off; grit (0..1) the random dips slice to slice; wobble
 * [hz, depth] a pulse (rate can be passed to layer() to speed it). A ONE-SHOT ('shot'): low, high, lt, rt are peaks;
 * attack, hold, decay (s) and curve (the decay's power: 2 is punchy); priority 0..9; duck 0..1 (how much it pulls the
 * layers down while it rings); cooldown (s) between starts; then [[after s, scale], ...] repeats it; group 'foot' and
 * 'ui' are the optional ones (extras).
 */
export const EFFECTS = {
  // ── racing: the layers (src/flight/racehaptics.js drives them) ──
  racerEngine: { kind: 'layer', low: [0.42, 1.1], high: [0.07, 1], rt: [0.22, 1.6], up: 0.06, down: 0.1, desc: 'The speeder\'s engine: x is throttle and speed together (RPM-like). Low hum, a trace of buzz, the right trigger a little.' },
  speedBuzz: { kind: 'layer', high: [0.5, 1.7], low: [0.05, 1], up: 0.08, down: 0.12, desc: 'The buzz of speed in the weak motor, rising with x (the share of the top speed), steeply near the top.' },
  rough: { kind: 'layer', high: [0.45, 1], low: [0.18, 1], grit: 0.55, up: 0.05, down: 0.08, desc: 'Ground texture: rough terrain at speed (x = roughness times speed), gritty.' },
  boostRumble: { kind: 'layer', low: 0.62, high: 0.28, rt: 0.6, wobble: [22, 0.14], up: 0.05, down: 0.25, desc: 'The boost burning: a sustained rumble with a fast flutter, and the right trigger.' },
  overcharge: { kind: 'layer', low: [0.35, 1], high: [0.5, 1.2], rt: 0.7, wobble: [31, 0.2], up: 0.04, down: 0.3, desc: 'An overcharge (a tube track\'s power-up): a deep rumble with a fast, hard flutter in both motors and the right trigger, on top of the boost\'s.' },
  drift: { kind: 'layer', high: [0.5, 1], low: 0.1, grit: 0.65, up: 0.06, down: 0.1, desc: 'Sliding: gritty texture in the weak motor.' },
  brake: { kind: 'layer', lt: [0.55, 1], low: 0.12, high: 0.1, up: 0.05, down: 0.08, desc: 'The brake: resistance in the left trigger (and a trace in the motors where there is no trigger motor).' },
  // ── the ship, the rover ──
  engine: { kind: 'layer', low: [0.3, 1.2], high: 0.03, rt: [0.1, 1.5], up: 0.12, down: 0.15, desc: 'The ship\'s engine and thrust hum: x is the throttle.' },
  gravityDrive: { kind: 'layer', low: [0.28, 1], high: [0.1, 1], wobble: [7, 0.25], up: 0.4, down: 0.3, desc: 'Gravity drive: a deep drone with a slow pulse.' },
  charge: { kind: 'layer', high: [0.55, 1.5], low: [0.12, 1], up: 0.1, down: 0.15, desc: 'The drive charging for gravity drive or a jump: a whine rising with x.' },
  hyper: { kind: 'layer', low: 0.5, high: 0.35, wobble: [11, 0.3], up: 0.3, down: 0.2, desc: 'In hyperspace: a steady shudder.' },
  beam: { kind: 'layer', high: 0.3, low: 0.04, up: 0.02, down: 0.05, desc: 'A beam laser held on: a fine buzz.' },
  glide: { kind: 'layer', low: [0.25, 1.2], high: [0.18, 1], grit: 0.4, up: 0.2, down: 0.2, desc: 'A glide down through the air: buffeting with x (the speed).' },
  scoop: { kind: 'layer', low: [0.2, 1], high: [0.4, 1.2], grit: 0.5, up: 0.1, down: 0.2, desc: 'Scooping a star\'s corona: heat and roar.' },
  shake: { kind: 'layer', low: [0.75, 1], high: [0.35, 1], up: 0.01, down: 0.2, desc: 'The hull shaking (a hit, a hook, a jump): x is the ship\'s own shake.' },
  tug: { kind: 'layer', low: [0.8, 1], high: 0.1, wobble: [2.6, 0.7], up: 0.1, down: 0.2, desc: 'An interdiction pulling the ship out of gravitational cruise: heavy pulls.' },
  roverTerrain: { kind: 'layer', low: [0.35, 1], high: [0.3, 1], grit: 0.5, up: 0.04, down: 0.1, desc: 'The rover over rough ground: bumps through the wheels (x = roughness times speed).' },
  // the Redline Burn (src/ui/pilot/redline.js): the drive straining, the air's push on one grip or the other (which way the ship is being shoved), the tumble
  redline: { kind: 'layer', low: [0.55, 1], high: [0.3, 1.2], rt: [0.5, 1], grit: 0.35, wobble: [17, 0.2], up: 0.08, down: 0.3, desc: 'The Redline Burn: the drive past its limit, a heavy uneven rumble rising with x (how far into its duration).' },
  redlinePushL: { kind: 'layer', low: [0.5, 1], lt: [0.35, 1], up: 0.06, down: 0.12, desc: 'The air shoving a burning ship to port: the strong motor (the left grip) and the left trigger.' },
  redlinePushR: { kind: 'layer', high: [0.55, 1], rt: [0.35, 1], up: 0.06, down: 0.12, desc: 'The air shoving a burning ship to starboard: the weak motor (the right grip) and the right trigger.' },
  tumble: { kind: 'layer', low: [0.8, 1], high: [0.5, 1], wobble: [3, 0.8], up: 0.1, down: 0.3, desc: 'Tumbling out of control: heavy pulses at the spin\'s beat (x is the spin).' },
  roverEngine: { kind: 'layer', low: [0.2, 1], high: 0.03, up: 0.1, down: 0.15, desc: 'The rover\'s motor.' },
  // ── racing: the one-shots ──
  gateTick: { kind: 'shot', high: 0.75, low: 0.18, attack: 0.002, decay: 0.04, priority: 3, duck: 0.35, desc: 'Through a gate: a crisp short tick.' },
  pylonPass: { kind: 'shot', high: 0.28, low: 0.1, attack: 0.02, decay: 0.2, priority: 1, desc: 'A pylon going by close: a soft whoosh.' },
  waveSlap: { kind: 'shot', high: 0.14, low: 0.5, attack: 0.004, decay: 0.085, priority: 0, cooldown: 0.16, desc: 'A swell under the hull: a slap as the surface turns from falling to rising, once a wave, in the rhythm of the sea (water races).' },
  seam: { kind: 'shot', high: 0.26, low: 0.1, attack: 0.001, decay: 0.022, priority: 0, cooldown: 0.035, desc: 'A deck panel\'s joint under the speeder: a click, faster as it goes faster.' },
  powerUp: { kind: 'shot', high: 0.9, low: 0.6, rt: 0.5, attack: 0.002, hold: 0.04, decay: 0.3, priority: 6, duck: 0.5, then: [[0.11, 0.7]], desc: 'A power-up taken: a bright double snap (the overcharge\'s rumble follows as its layer).' },
  boostKick: { kind: 'shot', low: 1, high: 0.55, rt: 0.9, attack: 0.004, hold: 0.05, decay: 0.38, priority: 6, duck: 0.7, desc: 'The boost lighting: a strong kick (the sustained rumble follows as the boostRumble layer).' },
  miniBoost: { kind: 'shot', high: 0.85, low: 0.45, rt: 0.4, attack: 0.002, decay: 0.14, priority: 5, duck: 0.4, desc: 'A drift\'s mini-boost: a snap.' },
  knock: { kind: 'shot', low: 0.95, high: 0.6, attack: 0.002, hold: 0.02, decay: 0.26, priority: 7, duck: 0.85, desc: 'Knocked by a rock, a wall: scaled by the impact.' },
  bump: { kind: 'shot', low: 0.5, high: 0.35, attack: 0.002, decay: 0.12, priority: 4, duck: 0.3, desc: 'Bumped by a rival.' },
  landing: { kind: 'shot', low: 1, high: 0.25, attack: 0.003, hold: 0.03, decay: 0.32, priority: 6, duck: 0.8, desc: 'Landing from a jump: a thump scaled by the impact.' },
  crash: { kind: 'shot', low: 1, high: 1, lt: 0.6, rt: 0.6, attack: 0.002, hold: 0.14, decay: 1, curve: 1.4, priority: 9, duck: 1, desc: 'A crash: everything, then a long heavy decay.' },
  countTick: { kind: 'shot', low: 0.3, high: 0.6, attack: 0.003, decay: 0.08, priority: 4, desc: 'The lights: 3, 2, 1.' },
  go: { kind: 'shot', low: 0.85, high: 0.8, lt: 0.5, rt: 0.5, attack: 0.004, hold: 0.08, decay: 0.42, priority: 6, desc: 'The start: GO, a big pulse on everything.' },
  rivalPassL: { kind: 'shot', low: 0.22, lt: 0.25, attack: 0.01, decay: 0.14, priority: 1, desc: 'A rival passing close on the left: biased to the strong motor (the left grip) and the left trigger. Faint on purpose.' },
  rivalPassR: { kind: 'shot', high: 0.3, rt: 0.25, attack: 0.01, decay: 0.14, priority: 1, desc: 'A rival passing close on the right: biased to the weak motor (the right grip) and the right trigger. Faint on purpose.' },
  lap: { kind: 'shot', high: 0.8, low: 0.3, attack: 0.002, decay: 0.09, priority: 4, then: [[0.13, 0.8]], desc: 'A lap done: a double tick.' },
  finish: { kind: 'shot', low: 0.9, high: 0.7, attack: 0.01, hold: 0.1, decay: 0.8, priority: 6, then: [[0.32, 0.8]], desc: 'The finish line.' },
  fell: { kind: 'shot', low: 0.8, high: 0.2, attack: 0.05, decay: 1, priority: 6, desc: 'Off the deck: a long falling rumble.' },
  respawn: { kind: 'shot', low: 0.3, high: 0.3, attack: 0.003, decay: 0.15, priority: 3, desc: 'Back on the line.' },
  missed: { kind: 'shot', low: 0.35, high: 0.5, attack: 0.003, decay: 0.2, priority: 3, desc: 'A gate missed.' },
  // ── the ship ──
  boostShip: { kind: 'shot', low: 0.95, high: 0.45, rt: 0.7, attack: 0.01, hold: 0.05, decay: 0.5, priority: 5, desc: 'The ship\'s boost.' },
  scIn: { kind: 'shot', low: 0.8, high: 0.3, attack: 0.35, decay: 1.1, priority: 5, desc: 'Gravity drive engaging: a swell.' },
  drop: { kind: 'shot', low: 1, high: 0.4, attack: 0.005, decay: 0.8, priority: 6, duck: 0.6, desc: 'Dropping out of gravitational cruise: a thump.' },
  jump: { kind: 'shot', low: 0.9, high: 0.8, attack: 0.7, hold: 0.1, decay: 1.3, curve: 1, priority: 7, duck: 0.8, desc: 'The hyperspace jump: a long build and a burst.' },
  arrive: { kind: 'shot', low: 1, high: 0.6, attack: 0.004, decay: 1.1, priority: 7, duck: 0.8, desc: 'Arriving from hyperspace.' },
  zap: { kind: 'shot', high: 0.32, low: 0.05, attack: 0.001, decay: 0.035, priority: 2, cooldown: 0.04, desc: 'A pulse laser: a fine buzz a shot.' },
  burst: { kind: 'shot', high: 0.45, low: 0.1, attack: 0.001, decay: 0.06, priority: 2, cooldown: 0.05, desc: 'A burst laser.' },
  mc: { kind: 'shot', low: 0.48, high: 0.3, attack: 0.001, decay: 0.04, priority: 2, cooldown: 0.035, desc: 'A multi-cannon: a punch a round.' },
  cannon: { kind: 'shot', low: 1, high: 0.5, attack: 0.002, decay: 0.24, priority: 5, duck: 0.5, desc: 'A cannon: a heavy recoil.' },
  slug: { kind: 'shot', low: 0.95, high: 0.35, attack: 0.002, decay: 0.22, priority: 5, duck: 0.5, desc: 'A slug gun on foot: a heavy recoil.' },
  needle: { kind: 'shot', high: 0.22, low: 0.05, attack: 0.001, decay: 0.03, priority: 2, cooldown: 0.04, desc: 'A needle gun: a light tick.' },
  arcshot: { kind: 'shot', high: 0.55, low: 0.1, attack: 0.001, decay: 0.07, priority: 3, desc: 'An arc gun: a sharp crackle.' },
  stunshot: { kind: 'shot', low: 0.35, high: 0.4, attack: 0.004, decay: 0.16, priority: 3, desc: 'A stun gun: a soft thud.' },
  shieldHit: { kind: 'shot', high: 0.85, low: 0.28, attack: 0.002, decay: 0.13, priority: 5, duck: 0.5, desc: 'A hit on the shield: a crackle, mostly in the weak motor.' },
  hullHit: { kind: 'shot', low: 1, high: 0.5, attack: 0.002, decay: 0.32, priority: 7, duck: 0.8, desc: 'A hit on the hull: a heavy blow, mostly in the strong motor.' },
  boom: { kind: 'shot', low: 1, high: 0.75, attack: 0.004, hold: 0.06, decay: 1, priority: 8, duck: 0.9, desc: 'An explosion: scaled by its size and distance.' },
  clamp: { kind: 'shot', low: 0.9, high: 0.25, attack: 0.002, decay: 0.14, priority: 5, duck: 0.4, then: [[0.25, 0.85]], desc: 'Docking clamps: two clanks.' },
  gear: { kind: 'shot', low: 0.6, high: 0.12, attack: 0.02, decay: 0.4, priority: 4, desc: 'The landing gear touching down.' },
  hookClang: { kind: 'shot', low: 0.8, high: 0.5, attack: 0.002, decay: 0.25, priority: 5, desc: 'A Keelhook taking hold.' },
  hookOff: { kind: 'shot', high: 0.7, low: 0.2, attack: 0.01, decay: 0.3, priority: 4, desc: 'A Keelhook torn off.' },
  hookScrape: { kind: 'shot', low: 0.3, high: 0.5, attack: 0.12, decay: 0.55, priority: 2, desc: 'A Keelhook scraping the hull.' },
  creatureKnock: { kind: 'shot', low: 0.35, high: 0.05, attack: 0.004, decay: 0.2, priority: 2, desc: 'One snap of a Knockbell\'s vanes (its knock is two, shut then open), through the hull.' }, // (no `then`: each snap is its own knock now)
  rockBump: { kind: 'shot', low: 0.6, high: 0.4, attack: 0.002, decay: 0.1, priority: 3, cooldown: 0.05, desc: 'A wheel climbing a rock: a bump through the wheels, scaled by its size and the speed (a pebble is a tick; a medium rock a thump).' },
  thud: { kind: 'shot', low: 0.25, attack: 0.004, decay: 0.12, priority: 1, desc: 'Something heavy falling nearby.' },
  redlineKick: { kind: 'shot', low: 1, high: 0.7, rt: 1, attack: 0.004, hold: 0.12, decay: 0.7, priority: 7, duck: 0.6, desc: 'The Redline Burn lighting: a hard kick.' },
  hullGroan: { kind: 'shot', low: 0.55, high: 0.12, attack: 0.25, hold: 0.4, decay: 1.2, curve: 1.2, priority: 4, cooldown: 1, desc: 'The hull groaning under the pressure deep in a giant or a sea: a slow, low swell (src/audio/hull-voice.js).' },
  redlineVent: { kind: 'shot', low: 0.6, high: 0.8, attack: 0.02, hold: 0.3, decay: 1.4, curve: 1.2, priority: 6, desc: 'The emergency vent: a long hissing shudder.' },
  // ── on foot ──
  hurt: { kind: 'shot', low: 0.8, high: 0.55, attack: 0.002, decay: 0.22, priority: 6, duck: 0.6, desc: 'Damage taken on foot.' },
  claw: { kind: 'shot', high: 0.5, low: 0.3, attack: 0.002, decay: 0.12, priority: 4, desc: 'A creature\'s claws.' },
  reload: { kind: 'shot', high: 0.18, low: 0.1, attack: 0.002, decay: 0.05, priority: 1, desc: 'Reloading.' },
  click: { kind: 'shot', high: 0.15, attack: 0.001, decay: 0.018, priority: 1, desc: 'An empty click.' },
  step: { kind: 'shot', low: 0.1, high: 0.07, attack: 0.002, decay: 0.045, priority: 0, cooldown: 0.12, group: 'foot', desc: 'A footstep: very subtle (an extra, on by default).' },
  ui: { kind: 'shot', high: 0.14, attack: 0.001, decay: 0.018, priority: 0, cooldown: 0.03, group: 'ui', desc: 'A menu tick: very subtle (an extra, off by default).' },
  // ── the test (TEST RUMBLE and the dev page): forced, so they play in the options screen too ──
  testLow: { kind: 'shot', low: 0.9, attack: 0.05, hold: 0.25, decay: 0.2, priority: 9, force: true, desc: 'The strong motor alone.' },
  testHigh: { kind: 'shot', high: 0.9, attack: 0.05, hold: 0.25, decay: 0.2, priority: 9, force: true, desc: 'The weak motor alone.' },
  testBoth: { kind: 'shot', low: 0.9, high: 0.9, attack: 0.02, hold: 0.2, decay: 0.3, priority: 9, force: true, desc: 'Both motors.' },
  preview: { kind: 'shot', low: 0.6, high: 0.6, attack: 0.005, hold: 0.08, decay: 0.15, priority: 9, force: true, desc: 'The short bump that follows a change of the setting, so it can be felt at once.' },
  testTrig: { kind: 'shot', lt: 0.9, rt: 0.9, attack: 0.02, hold: 0.25, decay: 0.2, priority: 9, force: true, desc: 'Both triggers (an Xbox pad on Windows in Chrome or Edge).' },
};

/**
 * Which sound the game plays is which effect, and how hard (the sound's own k and size say how near, how big). Not here: the race's own
 * sounds (src/flight/racehaptics.js reads the race), and the pulse and burst lasers (src/ui/shiphaptics.js times them itself, so they
 * are felt with no audio running).
 */
export const SOUND_FX = {
  mc: 'mc', cannon: 'cannon', slug: 'slug', needle: 'needle', arcshot: 'arcshot', stunshot: 'stunshot',
  shieldHit: 'shieldHit', hullHit: 'hullHit', boom: 'boom', clamp: 'clamp', gear: 'gear', boost: 'boostShip', scIn: 'scIn', drop: 'drop', jump: 'jump', arrive: 'arrive',
  hookClang: 'hookClang', hookOff: 'hookOff', hookScrape: 'hookScrape', knock: 'creatureKnock', thud: 'thud', hurt: 'hurt', claw: 'claw', reload: 'reload', click: 'click', step: 'step', ui: 'ui',
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const MOTORS = ['low', 'high', 'lt', 'rt'];
const pair = (v) => (Array.isArray(v) ? v : [v, 1]);

/** A one-shot's definition with its defaults filled in. */
const shotDef = (d) => ({ attack: 0.003, hold: 0, decay: 0.1, curve: 2, priority: 1, duck: 0, ...d });
/** The envelope at t seconds from the start: 0..1. */
export function envAt(d, t) {
  const a = d.attack ?? 0.003, h = d.hold ?? 0, dec = Math.max(1e-4, d.decay ?? 0.1);
  if (t < 0 || t >= a + h + dec) return 0;
  if (t < a) return t / a;
  if (t < a + h) return 1;
  return Math.pow(1 - (t - a - h) / dec, d.curve ?? 2);
}
/** The highest the envelope gets between t0 and t1 (a frame's worth: a short tick is not missed between two samples). */
export function envPeak(d, t0, t1) {
  t0 = Math.max(0, t0);
  if (t1 < t0) return 0;
  let m = Math.max(envAt(d, t0), envAt(d, t1));
  const a = d.attack ?? 0.003;
  if (a > t0 && a < t1) m = Math.max(m, envAt(d, a));
  return m;
}
/** A motor's level 0..1 as the pad should be asked: nothing under its dead zone, else from its floor up. */
export function shape(v, m) {
  if (v < m.cut) return 0;
  return clamp(m.floor + (1 - m.floor) * v, 0, 1);
}

/**
 * A mixer. backend: the rumble to play on, or a function that gives it (default: the platform's, looked up each time, so
 * usePlatform swaps it); rng: 0..1 (a test passes a fixed one).
 */
export function createHaptics({ backend = () => platform.rumble, rng = Math.random } = {}) {
  const be = () => { try { return (typeof backend === 'function' ? backend() : backend) || null; } catch { return null; } };
  const S = {
    level: DEFAULT_LEVEL, triggers: true, extras: { foot: true, ui: false },
    clock: 0, layers: new Map(), shots: [], lastFired: new Map(), held: false, away: false,
    last: { low: 0, high: 0, lt: 0, rt: 0 }, lastSend: -1e9, urgent: false, caps: null, capsAt: -1e9, noPad: false,
    raw: { low: 0, high: 0, lt: 0, rt: 0 }, scaled: { low: 0, high: 0, lt: 0, rt: 0 }, out: { low: 0, high: 0, lt: 0, rt: 0 },
    stats: { sent: 0, busy: 0, none: 0, stops: 0 }, dirty: false,
  };
  const live = () => !S.held && !S.away && S.level > 0;

  const H = {
    state: S,
    /** The setting: an index into LEVELS or its word. */
    setLevel(l) { const i = typeof l === 'string' ? LEVELS.indexOf(l.toUpperCase()) : Number(l); S.level = Number.isInteger(i) && i >= 0 && i < LEVELS.length ? i : DEFAULT_LEVEL; if (S.level === 0) H.stopAll(); },
    setTriggers(on) { S.triggers = !!on; },
    /** { level, triggers, footsteps, ui }: any of them. */
    configure(o = {}) {
      if (o.level != null) H.setLevel(o.level);
      if (o.triggers != null) H.setTriggers(o.triggers);
      if (o.footsteps != null) S.extras.foot = !!o.footsteps;
      if (o.ui != null) S.extras.ui = !!o.ui;
    },
    get level() { return S.level; },
    get scale() { return LEVEL_SCALE[S.level]; },
    get triggers() { return S.triggers; },
    /** What the backend says the pad can do (looked at again at most every half second). */
    caps() {
      if (S.clock - S.capsAt > 0.5 || !S.caps) {
        const b = be(); let c = null;
        try { c = b && b.caps ? b.caps() : null; } catch { c = null; }
        S.caps = c || { available: false, mode: 'none', dual: false, trigger: false, pulse: false, id: '' }; S.capsAt = S.clock;
      }
      return S.caps;
    },
    /** A line for the settings: what the rumble is doing for this pad. */
    status() {
      const c = H.caps();
      if (S.level === 0) return 'OFF';
      if (!c.available) return 'NO PAD';
      return c.mode === 'trigger' ? 'READY, TRIGGERS' : c.mode === 'pulse' ? 'READY, BASIC' : 'READY';
    },
    /** Pause and the menus: nothing plays but the forced test effects. */
    hold(on) { on = !!on; if (on && !S.held) H.stopAll({ keepForced: true }); S.held = on; },
    /** The window lost focus, or the tab is hidden: stopped, and nothing starts until it is back. */
    away(on) { on = !!on; if (on && !S.away) H.stopAll(); S.away = on; },

    /** Set a continuous layer this frame: x 0..1 (rate: wobble speed times). Unknown ids and a held or silent mixer are ignored. */
    layer(id, x, { rate = 1 } = {}) {
      const d = EFFECTS[id];
      if (!d || d.kind !== 'layer' || !live()) return;
      let L = S.layers.get(id);
      if (!L) S.layers.set(id, (L = { v: 0, target: 0, until: 0, phase: 0, rate: 1 }));
      L.target = clamp(Number(x) || 0, 0, 1); L.until = S.clock + TUNE.layerTtl; L.rate = rate;
    },
    /**
     * Start a one-shot. scale 0..1.5 (how hard: an impact's share, how near); opts: { delay (s), force }. Answers whether it was taken.
     */
    fire(id, scale = 1, opts = {}) {
      const d = EFFECTS[id];
      if (!d || d.kind !== 'shot') return false;
      const force = !!(opts.force || d.force);
      if (S.away || S.level === 0 || (S.held && !force)) return false;
      if (d.group === 'foot' && !S.extras.foot) return false;
      if (d.group === 'ui' && !S.extras.ui) return false;
      scale = clamp(Number(scale) || 0, 0, 1.5);
      if (scale < 0.02) return false;
      const last = S.lastFired.get(id);
      if (d.cooldown && last != null && S.clock - last < d.cooldown && !opts.delay) return false;
      S.lastFired.set(id, S.clock);
      const def = shotDef(d), add = (sc, delay) => {
        S.shots.push({ id, def, scale: sc, age: -delay, force, total: def.attack + def.hold + def.decay });
        if (S.shots.length > TUNE.maxShots) { // the weakest, lowest priority one goes
          let w = 0, ws = Infinity;
          S.shots.forEach((s, i) => { const k = s.def.priority * 10 + s.scale * Math.max(0, 1 - Math.max(0, s.age) / s.total); if (k < ws) { ws = k; w = i; } });
          S.shots.splice(w, 1);
        }
      };
      add(scale, opts.delay || 0);
      for (const [after, k] of d.then || []) add(scale * k, (opts.delay || 0) + after);
      if (!opts.delay) S.urgent = true;
      return true;
    },
    /** A sound the game plays, felt: through SOUND_FX (k: how near and loud, 0..1; size: an explosion's). Answers whether there is an effect for it. */
    cueSound(name, { k = 1, size = 60 } = {}) {
      const id = SOUND_FX[name];
      if (!id) return false;
      if (k <= 0.03) return true;
      return H.fire(id, id === 'boom' ? clamp((0.4 + size / 220) * k, 0.1, 1.2) : k);
    },
    /** Everything off now: layers, shots, and the motors told to stop. */
    stopAll({ keepForced = false } = {}) {
      S.layers.clear();
      S.shots = keepForced ? S.shots.filter((s) => s.force) : [];
      S.urgent = false;
      for (const m of MOTORS) { S.raw[m] = S.scaled[m] = S.out[m] = 0; }
      const b = be();
      if ((!keepForced || !S.shots.length) && S.dirty) { try { if (b && b.stop) b.stop(); } catch { /* a pad that went */ } S.stats.stops++; S.dirty = false; S.last = { low: 0, high: 0, lt: 0, rt: 0 }; S.lastSend = -1e9; }
    },
    /** The pad's motors tested in turn: the strong, the weak, both, then the triggers (where it has them). Answers { ok, why }. */
    test() {
      if (S.level === 0) return { ok: false, why: 'off' };
      const c = H.caps();
      if (!c.available) return { ok: false, why: 'no pad' };
      S.away = false;
      H.fire('testLow', 1, { force: true });
      H.fire('testHigh', 1, { force: true, delay: 0.6 });
      H.fire('testBoth', 1, { force: true, delay: 1.2 });
      if (c.trigger && S.triggers) H.fire('testTrig', 1, { force: true, delay: 1.9 });
      return { ok: true, why: c.mode };
    },
    /** One frame: the layers eased, the shots aged, everything summed and clamped, the level applied, and a slice sent if it is due. Answers what was asked of the motors. */
    step(dt) {
      dt = clamp(Number(dt) || 0, 0, 0.1);
      S.clock += dt;
      const sum = { low: 0, high: 0, lt: 0, rt: 0 }, shots = { low: 0, high: 0, lt: 0, rt: 0 };
      // the shots first: how loud each rings, and the loudest priority ringing
      const act = [];
      let pmax = -1, duck = 0;
      for (const s of S.shots) {
        const t0 = s.age, t1 = s.age + dt;
        if (t1 < 0) continue;
        const env = envPeak(s.def, t0, t1);
        act.push([s, env]);
        if (env > TUNE.ringing) { pmax = Math.max(pmax, s.def.priority); }
        duck = Math.max(duck, s.def.duck * env * Math.min(1, s.scale));
      }
      for (const [s, env] of act) {
        const f = 1 - clamp(TUNE.priorityDuck * Math.max(0, pmax - s.def.priority) / 10, 0, 0.9);
        for (const m of MOTORS) if (s.def[m]) shots[m] += s.def[m] * s.scale * env * f;
      }
      for (const s of S.shots) s.age += dt;
      S.shots = S.shots.filter((s) => s.age < s.total);
      // the layers
      for (const [id, L] of S.layers) {
        const d = EFFECTS[id], tgt = S.clock <= L.until ? L.target : 0;
        const tau = Math.max(0.001, tgt > L.v ? d.up ?? 0.05 : d.down ?? 0.1);
        L.v += (tgt - L.v) * (1 - Math.exp(-dt / tau));
        if (tgt === 0 && L.v < 0.003) { S.layers.delete(id); continue; }
        let f = 1;
        if (d.wobble) { L.phase += d.wobble[0] * L.rate * dt; f *= 1 - d.wobble[1] + d.wobble[1] * (0.5 + 0.5 * Math.sin(L.phase * 6.283185)); }
        if (d.grit) f *= 1 - d.grit * rng();
        for (const m of MOTORS) if (d[m]) { const [g, c] = pair(d[m]); sum[m] += g * Math.pow(L.v, c) * f; }
      }
      const raw = {};
      for (const m of MOTORS) raw[m] = clamp(sum[m] * (1 - clamp(duck, 0, 1)) + shots[m], 0, 1);
      S.raw = raw;
      const caps = H.caps(), useTrig = S.triggers && !!caps.trigger, k = LEVEL_SCALE[S.level];
      const sc = { low: raw.low * k, high: raw.high * k, lt: useTrig ? raw.lt * k : 0, rt: useTrig ? raw.rt * k : 0 };
      S.scaled = sc;
      const M = TUNE.motor, out = { low: shape(sc.low, M.low), high: shape(sc.high, M.high), lt: shape(sc.lt, M.trig), rt: shape(sc.rt, M.trig) };
      S.out = out;
      send(out, useTrig);
      return out;
    },
    /** What is playing now, for the dev page: the layers by id and the number of shots. */
    active() { return { layers: [...S.layers].map(([id, L]) => ({ id, v: L.v })), shots: S.shots.length }; },
    /** Listen for the page going away: blur, a hidden tab, leaving, a pad unplugged: all stop at once. Answers the function that stops listening. */
    attach(win = globalThis) {
      const doc = win.document, on = [];
      const add = (t, ev, fn) => { if (t && t.addEventListener) { t.addEventListener(ev, fn); on.push([t, ev, fn]); } };
      add(win, 'blur', () => H.away(true));
      add(win, 'focus', () => { if (!doc || !doc.hidden) H.away(false); });
      add(win, 'pagehide', () => H.away(true));
      add(win, 'gamepaddisconnected', () => H.stopAll());
      add(doc, 'visibilitychange', () => H.away(!!doc.hidden));
      return () => { for (const [t, ev, fn] of on) t.removeEventListener(ev, fn); };
    },
  };

  /** Send a slice when it is due: on the refresh, or at once for a jump in the mix or a new shot; a stop when it all goes quiet. */
  function send(out, useTrig) {
    const L = S.last, any = MOTORS.some((m) => out[m] > 0), was = MOTORS.some((m) => L[m] > 0);
    if (!any && !was) { S.urgent = false; return; }
    const since = (S.clock - S.lastSend) * 1000, diff = Math.max(...MOTORS.map((m) => Math.abs(out[m] - L[m])));
    const due = since >= TUNE.refreshMs || ((diff >= TUNE.jump || S.urgent) && since >= TUNE.minGapMs) || (!any && since >= TUNE.minGapMs);
    if (!due) return;
    const b = be();
    let ms = TUNE.sliceMs;
    if (!any) ms = 20;
    else if (!S.layers.size) { // only shots: end with the longest of them
      let rem = 0; for (const s of S.shots) rem = Math.max(rem, s.total - s.age);
      ms = clamp(rem * 1000 + TUNE.refreshMs, 30, TUNE.sliceMs);
    }
    let r = 'none';
    try { r = b && b.play ? b.play({ strong: out.low, weak: out.high, lt: useTrig ? out.lt : undefined, rt: useTrig ? out.rt : undefined, duration: ms }) : 'none'; } catch { r = 'none'; }
    if (r === 'busy') { S.stats.busy++; return; }
    S.lastSend = S.clock; S.urgent = false; S.dirty = true;
    if (r === 'ok') { S.stats.sent++; S.last = { ...out }; S.noPad = false; } else { S.stats.none++; S.last = { low: 0, high: 0, lt: 0, rt: 0 }; S.noPad = true; }
  }
  return H;
}

/** The game's one mixer, on the platform's rumble. */
export const haptics = createHaptics();
