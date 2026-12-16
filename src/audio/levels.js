// The level of every music track, in one table, and the bus every track plays through.
//
// The tracks were written one at a time and they were not made to match: measured offline (tools/measure-audio.mjs,
// tools/loudness.mjs: BS.1770 K-weighted loudness, in "LUFS-eq", since no file is ever played) they ranged over
// more than 15 LU, which is what "in headphones they vary in volume" was. So every track has a gain here that brings
// it to the same TARGET_LUFS, and everything that plays music (the audio test page, the game's own score) plays it
// through createMusicBus(), which applies that gain, reinforces the bass so it can be heard on a small speaker, and
// limits the peaks.
//
// Why -17: a game's music sits under its effects (guns, alarms, comms), which are what the player must hear, so it
// is quieter than streaming music (-14 to -16) but not so quiet that a laptop speaker loses it (below about -20 the
// small-speaker loudness, which reads 5 to 10 LU less, falls under the fan and the room). -17 is the middle of the
// -16 to -18 asked for, with 17 dB of headroom to the 0 dBFS the limiter guards, enough for a track whose peaks are
// 12 to 14 dB over its average.
//
// The gains are measured, not guessed: `node tools/measure-audio.mjs --mode final --calibrate` renders each track
// through this bus, compares its loudness with the target and rewrites the gains below (repeat until it says nothing
// changes); the measured numbers are kept in data/audio-levels-measured.json, which tests/levels.test.mjs checks.
import { filter, gain } from './synth.js';

export const TARGET_LUFS = -17;
/** How far a measured track may sit from the target before the table is stale (LU). */
export const TOLERANCE_LU = 1;
/** The limiter: it starts working this far below full scale (dB), and nothing gets past CEILING (linear). */
export const LIMITER = Object.freeze({ thresholdDb: -3, knee: 6, ratio: 20, attack: 0.004, release: 0.18, ceiling: 0.97 });
/**
 * The glue stage ahead of the limiter: a slow 3:1 compressor from -26 dB up. Several tracks are mostly quiet with a few
 * sharp hits 20 dB over their average (a kick or a bell in a pad); brought to the same loudness as the rest, those hits
 * would be 6 dB past full scale, so they are taken down a little first. (Chromium and Firefox add the compressor's
 * makeup gain themselves; the calibration measures through it, so the table's gains already include it.)
 */
export const GLUE = Object.freeze({ thresholdDb: -26, knee: 12, ratio: 3, attack: 0.012, release: 0.3 });
/** The bass reinforcement: below this the low band is taken, saturated and sent up as harmonics above HARMONIC_FROM (Hz). */
export const BASS = Object.freeze({ lowHz: 120, harmonicFrom: 150, drive: 6, bias: 0.25 });

// id: the audio test page's entry id (src/dev/audio-catalog.js); gain: linear, on top of what the code makes;
// bass: how much of the harmonics of the bass to add (0 none .. about 0.5), for tracks whose weight is below 120 Hz.
// (tools/measure-audio.mjs --calibrate rewrites the numbers after `gain:`.)
export const TRACKS = {
  'mood-explore': { gain: 5.253, bass: 0.02 },
  'mood-combat': { gain: 15.849, bass: 0.08 },
  'mood-station': { gain: 5.911, bass: 0.02 },
  'score-cosmic': { gain: 6.490, bass: 0.02 },
  'score-planet': { gain: 8.323, bass: 0.02 },
  'score-horizon': { gain: 6.228, bass: 0.02 },
  'score-mining': { gain: 80.008, bass: 0.02 },
  'score-mining-heavy': { gain: 26.791, bass: 0.20 },
  'score-mining-rings': { gain: 25.510, bass: 0.20 },
  'score-giant': { gain: 1.862, bass: 0.02 },
  'score-combat': { gain: 44.681, bass: 0.02 },
  'score-last-stand': { gain: 3.447, bass: 0.76 },
  'score-far-shore': { gain: 14.701, bass: 0.02 },
  'sirens': { gain: 0.845, bass: 1.50 },
  'improved-mood-explore': { gain: 8.493, bass: 0.03 },
  'improved-score-cosmic': { gain: 3.612, bass: 0.10 },
  'improved-score-last-stand': { gain: 3.816, bass: 0.10 },
  'improved-score-mining': { gain: 40.906, bass: 0.03 },
  'delivered-far-shore': { gain: 7.987, bass: 0.20 },
  'delivered-station-concourse': { gain: 3.043, bass: 0.02 },
  'delivered-cinderline-riot': { gain: 2.177, bass: 0.76 },
  'delivered-ion-wake': { gain: 1.889, bass: 0.51 },
  'delivered-redline-orbit': { gain: 1.679, bass: 1.11 },
};

const DEFAULT = Object.freeze({ gain: 1, bass: 0 });
/** The entry for a track (an unknown id plays at unity with no reinforcement: nothing breaks, the test fails). */
export const levelOf = (id, table = TRACKS) => table[id] || DEFAULT;
/** The track's gain in dB. */
export const gainDb = (id, table = TRACKS) => 20 * Math.log10(levelOf(id, table).gain);
/** What a measured raw loudness (LUFS-eq) becomes through the table's gain (the bass reinforcement and the limiter's makeup add a little: the "final" measurement is the truth). */
export const predictedLufs = (rawLufs, id, table = TRACKS) => rawLufs + gainDb(id, table);

/** A DynamicsCompressorNode set from { thresholdDb, knee, ratio, attack, release } (a param a stand-in lacks is skipped). */
function compressor(ctx, o) {
  const c = ctx.createDynamicsCompressor();
  for (const [k, v] of [['threshold', o.thresholdDb], ['knee', o.knee], ['ratio', o.ratio], ['attack', o.attack], ['release', o.release]]) if (c[k]) c[k].value = v;
  return c;
}

/** A soft ceiling: unity up to 0.8, then a smooth bend that never passes `ceiling`. */
export function softClipCurve(n = 2048, ceiling = LIMITER.ceiling) {
  const c = new Float32Array(n), knee = 0.8, span = ceiling - knee;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x);
    c[i] = Math.sign(x) * (a <= knee ? a : knee + span * Math.tanh((a - knee) / span));
  }
  return c;
}
/** The bass saturator: tanh with a little bias, so the harmonics are odd and even (3rd, 2nd, 5th ...). */
export function bassCurve(n = 2048, drive = BASS.drive, bias = BASS.bias) {
  const c = new Float32Array(n), off = Math.tanh(bias);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(drive * x + bias) - off; }
  return c;
}

/**
 * The bus a music track plays through: `input` -> track gain -> (dry + harmonics of the bass) -> glue compressor ->
 * limiter -> soft ceiling -> out. `setTrack(id, seconds)` changes the gain and the bass for another track (the game's score changes
 * mood on one bus); `bus.trackId` is the current one.
 *   { table, limiter: false } is for measuring what a track makes untouched.
 */
export function createMusicBus(ctx, out, id, { table = TRACKS, limiter = true } = {}) {
  const input = gain(ctx, levelOf(id, table).gain);
  const sum = gain(ctx, 1);
  input.connect(sum);
  // the bass: a low band, saturated, then only its harmonics (above the band), mixed back in
  const low = filter(ctx, 'lowpass', BASS.lowHz, 0.7);
  const shaper = ctx.createWaveShaper(); shaper.curve = bassCurve(); shaper.oversample = '2x';
  const hp1 = filter(ctx, 'highpass', BASS.harmonicFrom, 0.7), hp2 = filter(ctx, 'highpass', BASS.harmonicFrom, 0.7);
  const tame = filter(ctx, 'lowpass', 1500, 0.5);
  const amount = gain(ctx, levelOf(id, table).bass);
  input.connect(low).connect(shaper).connect(hp1).connect(hp2).connect(tame).connect(amount).connect(sum);
  let tail = sum, glue = null, comp = null, clip = null;
  if (limiter) {
    glue = compressor(ctx, GLUE);
    comp = compressor(ctx, LIMITER);
    clip = ctx.createWaveShaper(); clip.curve = softClipCurve();
    sum.connect(glue).connect(comp).connect(clip);
    tail = clip;
  }
  tail.connect(out);
  const bus = {
    input, amount, glue, comp, trackId: id,
    setTrack(next, seconds = 0.3) {
      const L = levelOf(next, table), now = ctx.currentTime;
      bus.trackId = next;
      for (const [p, v] of [[input.gain, L.gain], [amount.gain, L.bass]]) { p.cancelScheduledValues(now); p.setTargetAtTime(v, now, Math.max(0.001, seconds / 3)); }
    },
    disconnect() { try { tail.disconnect(); } catch { /* gone */ } },
  };
  return bus;
}
