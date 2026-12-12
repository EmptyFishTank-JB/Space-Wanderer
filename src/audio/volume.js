// The volume settings, as pure logic (no Web Audio here: engine.js and flightsound.js apply the numbers to the graph).
// Four levels, 0 to 100 in steps of 5, 100 being the gains the game has always had (so a level of 100 changes
// nothing): MASTER over everything, MUSIC (the score, the in-room speaker), EFFECTS (the one-shot sounds: guns,
// hits, explosions, clamps, beeps, the menus' clicks, the creatures' calls, the comms and the PA), and AMBIENCE
// (what sounds on its own: the ship's hum, the drive, the wind, the corona's roar). Muting is separate (the M key
// and the SND button, src/ui/sound.js) and silences all four without touching them.

export const CHANNELS = [
  { id: 'master', label: 'MASTER', note: 'EVERYTHING AT ONCE' },
  { id: 'music', label: 'MUSIC', note: 'THE SCORE AND THE CABIN SPEAKER' },
  { id: 'effects', label: 'EFFECTS', note: 'GUNS, HITS, CLAMPS, BEEPS, CALLS AND CLICKS' },
  { id: 'ambience', label: 'AMBIENCE', note: 'THE SHIP\'S HUM, THE DRIVE, THE WIND' },
];
export const CHANNEL_IDS = CHANNELS.map((c) => c.id);
/** The least, the most, and the step of a level (percent). */
export const LEVEL_MIN = 0, LEVEL_MAX = 100, LEVEL_STEP = 5, LEVEL_DEFAULT = 100;
/** Where the levels are kept (this viewer's browser only, as the mute is). */
export const VOLUME_KEY = 'space-wanderer.volume';

/** Every level at its default. */
export const defaultLevels = () => Object.fromEntries(CHANNEL_IDS.map((id) => [id, LEVEL_DEFAULT]));

/** A level made a whole step in range (NaN and the like: the default). */
export function snapLevel(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return LEVEL_DEFAULT;
  return Math.max(LEVEL_MIN, Math.min(LEVEL_MAX, Math.round(n / LEVEL_STEP) * LEVEL_STEP));
}
/** A level one step (or more) up (dir > 0) or down, held at the ends (no wrapping). */
export function stepLevel(level, dir = 1, steps = 1) {
  return snapLevel(snapLevel(level) + Math.sign(dir) * steps * LEVEL_STEP);
}
/** The level a point on a slider's track stands for (0 at its left end, 1 at its right). */
export function levelAt(fraction) { return snapLevel(Math.max(0, Math.min(1, Number(fraction) || 0)) * LEVEL_MAX); }
/** Where a level sits on a slider's track, 0..1. */
export function fractionOf(level) { return (snapLevel(level) - LEVEL_MIN) / (LEVEL_MAX - LEVEL_MIN); }

/**
 * The gain a level asks for: 1 at 100, 0 at 0, and a squared taper between (half the slider is a quarter of the
 * amplitude, 12 dB down: the ear hears loudness on a curve, so a straight line makes the top half of a slider do
 * nothing much).
 */
export function gainOf(level) { const k = snapLevel(level) / LEVEL_MAX; return k * k; }

/**
 * The levels as stored, made good: a stored value that's missing, not a number or off a step is its default or the
 * nearest step; keys it doesn't know are dropped.
 */
export function cleanLevels(raw) {
  const out = defaultLevels();
  if (raw && typeof raw === 'object') for (const id of CHANNEL_IDS) if (raw[id] != null && Number.isFinite(Number(raw[id]))) out[id] = snapLevel(raw[id]);
  return out;
}
/** The stored levels (store: a localStorage; any failure is the defaults). */
export function loadLevels(store) {
  try { return cleanLevels(JSON.parse(store.getItem(VOLUME_KEY))); } catch { return defaultLevels(); }
}
/** Keep them (a private window that won't: the levels last the visit). */
export function saveLevels(store, levels) {
  try { store.setItem(VOLUME_KEY, JSON.stringify(cleanLevels(levels))); return true; } catch { return false; }
}

/**
 * Which channel each of the engine's layers (src/audio/engine.js layer()) feeds. The one-shot buses and the comms are
 * effects, the in-room speaker is music, and everything else in the ship's graph is ambience.
 */
const EFFECT_LAYERS = new Set(['foley', 'suit', 'pa', 'drive', 'chirps', 'pumpRattle', 'lsRattle', 'arc', 'hullGroan', 'crackle', 'bubbles', 'creak', 'airlock', 'comms']);
export function channelOfLayer(name) { return name === 'music' ? 'music' : EFFECT_LAYERS.has(name) ? 'effects' : 'ambience'; }

/** The master's gain at the output: the mix's own (0.9, or 0 muted: mix.js) times the master level. */
export function masterGain(mixMaster, levels) { return mixMaster * gainOf(levels.master); }

/** A change of a level or of the mute, for a menu's row: what the row shows. */
export const levelText = (level) => `${snapLevel(level)}%`;

// ── the AUDIO screen (src/ui/pilot.js draws it with the options' panel and carries out what its keys return) ──
/** Its rows, in order: the four sliders, the mute, back. */
export const AUDIO_ROWS = [...CHANNELS.map((c) => ({ id: c.id, label: c.label })), { id: 'mute', label: 'MUTE' }, { id: 'back', label: 'BACK' }];
/** What a row's pick says at the screen's foot. */
export function audioNote(id, muted = false) {
  const c = CHANNELS.find((x) => x.id === id);
  if (c) return muted ? `${c.note}: MUTED, M OR MUTE UNMUTES` : `${c.note}. LEFT/RIGHT ${LEVEL_STEP}%`;
  if (id === 'mute') return 'ALL SOUND OFF: THE M KEY AND THE SND BUTTON DO THE SAME';
  return 'ESC BACK';
}
/**
 * A key on the AUDIO screen: sel the picked row, k the key (as the other option screens take them: ArrowUp and
 * ArrowDown step, wrapping; ArrowLeft and ArrowRight change a slider a step, held at its ends, and toggle the mute;
 * Enter, Space and E toggle the mute and leave on BACK; Escape and Backspace leave), state: { levels }. Returns { sel,
 * set: [channel, level] | null, mute: true when the mute is to flip, back: true when the screen is to close }.
 */
export function audioKey(sel, k, state) {
  const N = AUDIO_ROWS.length, out = { sel: Math.max(0, Math.min(N - 1, sel)), set: null, mute: false, back: false };
  const id = AUDIO_ROWS[out.sel].id;
  if (k === 'ArrowUp') out.sel = (out.sel + N - 1) % N;
  else if (k === 'ArrowDown') out.sel = (out.sel + 1) % N;
  else if (k === 'Escape' || k === 'p' || k === 'Backspace') out.back = true;
  else if (k === 'ArrowLeft' || k === 'ArrowRight') {
    if (CHANNEL_IDS.includes(id)) { const to = stepLevel(state.levels[id], k === 'ArrowLeft' ? -1 : 1); if (to !== state.levels[id]) out.set = [id, to]; }
    else if (id === 'mute') out.mute = true;
  } else if (k === 'Enter' || k === 'e' || k === ' ') {
    if (id === 'mute') out.mute = true;
    else if (id === 'back') out.back = true;
  }
  return out;
}
