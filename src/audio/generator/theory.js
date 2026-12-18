// The music theory the generator needs: modes, chords built on a mode's degrees, voice leading, how rough a chord is.

export const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
/** Modes by name: semitones above the key, and how bright (+) or dark (-) the mode sounds. */
export const MODES = {
  lydian: { intervals: [0, 2, 4, 6, 7, 9, 11], color: 3 },
  ionian: { intervals: [0, 2, 4, 5, 7, 9, 11], color: 2 },
  mixolydian: { intervals: [0, 2, 4, 5, 7, 9, 10], color: 1 },
  dorian: { intervals: [0, 2, 3, 5, 7, 9, 10], color: 0 },
  aeolian: { intervals: [0, 2, 3, 5, 7, 8, 10], color: -1 },
  harmonicMinor: { intervals: [0, 2, 3, 5, 7, 8, 11], color: -1.5 },
  phrygian: { intervals: [0, 1, 3, 5, 7, 8, 10], color: -2.5 },
};
export const MODE_NAMES = Object.keys(MODES);
export const keyPc = (name) => { const i = NOTE_NAMES.indexOf(name); if (i >= 0) return i; const alt = { 'D#': 3, 'G#': 8, 'A#': 10, Db: 1, Gb: 6, Bb: 10 }[name]; return alt ?? 0; };
export const midiToHz = (m) => 440 * 2 ** ((m - 69) / 12);

/** Semitones above the key of scale degree d (0 = the key, 7 = the key an octave up, -1 = the leading note below). */
export const degreeSemi = (intervals, d) => intervals[((d % 7) + 7) % 7] + 12 * Math.floor(d / 7);

/** How rough an interval is (by its size in semitones, mod 12): 0 smooth .. 1 harsh. */
const ROUGH = [0, 1, 0.42, 0.15, 0.1, 0.05, 0.9, 0, 0.15, 0.1, 0.45, 0.8];
/** (a second spread over an octave or more, a ninth, is half as rough as one close together) */
export const intervalRoughness = (semis) => ROUGH[((Math.abs(semis) % 12) + 12) % 12] * (Math.abs(semis) >= 12 ? 0.5 : 1);
/** The mean roughness of all the pairs in a set of notes (midi or semitones). */
export function dissonanceOf(notes) {
  let sum = 0, n = 0;
  for (let i = 0; i < notes.length; i++) for (let j = i + 1; j < notes.length; j++) { sum += intervalRoughness(notes[j] - notes[i]); n++; }
  return n ? sum / n : 0;
}

/**
 * A chord on a degree of the mode. `tense` (0..1) and `cold` (0..1) shape it:
 *   calm: open and consonant: triads, suspended seconds and fourths, an added ninth;
 *   in between: sevenths and ninths;
 *   tense: sevenths with the flat ninth the mode gives, a second laid against the root (a cluster), a tritone from a diminished triad;
 *   cold: sometimes the third is left out (a hollow fifth).
 * Returns the chord's tones as semitones above the key (not octave-reduced) in stacking order, root first.
 */
export function buildChord(intervals, degree, r, { tense = 0.3, cold = 0.5 } = {}) {
  const st = (d) => degreeSemi(intervals, d);
  let degs = [degree, degree + 2, degree + 4];
  const perfectFifth = st(degree + 4) - st(degree) === 7;
  if (tense < 0.45 && perfectFifth && r() < 0.36 - 0.5 * tense) degs[1] = degree + (r() < 0.3 ? 1 : 3); // sus2 or sus4
  else if (r() < 0.2 + tense * 0.55) degs.push(degree + 6); // a seventh
  if (r() < 0.1 + 0.6 * tense * tense + (tense < 0.45 ? 0.08 : 0)) degs.push(degree + 8); // a ninth
  if (tense > 0.6 && r() < (tense - 0.45) * 1.2) degs.push(degree + 10); // the eleventh, a semitone or a tone from the third: a cluster
  if (cold > 0.5 && tense < 0.6 && perfectFifth && r() < (cold - 0.4) * 0.6) degs = degs.filter((d, i) => i !== 1); // hollow: no third
  const seen = new Set();
  const tones = [];
  for (const d of degs) { const s = st(d); if (!seen.has(s)) { seen.add(s); tones.push(s); } }
  return tones;
}

/** A name for a chord from its tones (above the key) and the key's pitch class: "Dm7", "Asus2", "F#dim", ... */
export function chordName(pc, tones) {
  const root = tones[0], set = new Set(tones.map((t) => (((t - root) % 12) + 12) % 12));
  let q = '';
  if (set.has(3) && set.has(6) && !set.has(7)) q = 'dim';
  else if (set.has(3)) q = 'm';
  else if (set.has(4)) q = '';
  else if (set.has(2)) q = 'sus2';
  else if (set.has(5)) q = 'sus4';
  else q = '5';
  if (set.has(10)) q += '7'; else if (set.has(11)) q += 'maj7';
  if (set.has(1) && !set.has(2)) q += 'b9'; else if (set.has(2) && (set.has(3) || set.has(4))) q += 'add9';
  return NOTE_NAMES[(pc + root) % 12] + q;
}

/**
 * Voice a chord: one octave for each tone so the notes land in [lo, hi] and move as little as possible from the
 * previous voicing (sorted midi notes); too-close low notes cost extra (mud). Returns the sorted midi notes.
 */
export function voiceChord(pc, tones, prev, lo, hi, smooth = 1) {
  const k = tones.length, base = tones.map((t) => 36 + pc + t);
  const options = base.map((b) => { const o = []; for (let m = b % 12 + 12; m <= 96; m += 12) if (m >= lo && m <= hi) o.push(m); return o.length ? o : [Math.min(hi, Math.max(lo, b))]; });
  let best = null, bestCost = Infinity;
  const cur = new Array(k);
  const walk = (i) => {
    if (i === k) {
      const s = cur.slice().sort((a, b) => a - b);
      let cost = 0;
      for (let j = 0; j < Math.min(s.length, prev.length); j++) cost += Math.abs(s[j] - prev[j]);
      cost += 0.6 * Math.abs(s.reduce((a, b) => a + b, 0) / k - prev.reduce((a, b) => a + b, 0) / prev.length);
      cost += smooth * 14 * dissonanceOf(s); // a calm chord is voiced so its seconds sit far apart
      if (smooth > 0.3) for (let j = 1; j < s.length; j++) if (s[j] - s[j - 1] < 3 && s[j - 1] < 55) cost += 8;
      cost += (s[k - 1] - s[0] > 21 ? (s[k - 1] - s[0] - 21) * 1.5 : 0);
      if (cost < bestCost) { bestCost = cost; best = s; }
      return;
    }
    for (const m of options[i]) { cur[i] = m; walk(i + 1); }
  };
  walk(0);
  return best;
}
