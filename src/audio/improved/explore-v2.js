// The game's "explore" mood, improved (the original is class Score's 'explore' in src/audio/flightsound.js, untouched
// and still the one the game plays). Same mood and use: Lydian, 62 BPM, A, open, wondering, for flying anywhere.
//
// What changed:
//  * the pad is a progression that walks (a table of which chords may follow which) instead of the same four, with
//    two detuned saws a voice, a filter that opens and closes with the piece's long arc, and a sub note that
//    carries an octave-up copy, so a laptop speaker has the chord's root;
//  * the sparse high arpeggio became a melody: a four- or five-note motif that comes back transposed, inverted,
//    shortened or not at all, in the 400 to 1600 Hz range where small speakers are at their best, with an echo;
//  * an arc 60 and 97 seconds long (two slow sines) sets how dense, how bright and how loud the layers are, so it
//    swells and thins over minutes instead of repeating every two bars;
//  * the pad is always sounding (chords overlap), which keeps the loudness steady where the original dipped.
import { Kit, mtof, pick, wander } from './kit.js';

const BPM = 62, EIGHTH = 60 / BPM / 2, ROOT = 110;
const SCALE = [0, 2, 4, 6, 7, 9, 11]; // lydian
const NEXT = { 0: [3, 4, 1, 5], 1: [0, 4, 5], 3: [0, 4, 5, 1], 4: [0, 3, 5], 5: [3, 0, 1, 4], 2: [0, 3] };
const MOTIFS = [[0, 2, 4, 2, 6], [4, 6, 4, 2, 0], [0, 4, 2, 6, 4], [2, 4, 6, 7]];

export class ExploreScoreV2 extends Kit {
  constructor(ctx, out) {
    super(ctx, out, { level: 0.3, room: [4.2, 0.72], wet: 0.28, echo: { time: EIGHTH * 3, feedback: 0.38, tone: 2400, wet: 0.3 }, fade: [1.5, 1.5], lookahead: 0.8 });
    this.tickMs = 100;
  }
  reset(now) {
    this.next = now + 0.1; this.step = 0; this.chord = 0; this.motif = pick(MOTIFS); this.t0 = now;
    this.ph = [Math.random() * 6.28, Math.random() * 6.28];
  }
  /** 0..1: how much is going on (density, brightness), over minutes. */
  arc(t) { return wander(t - this.t0, 61, 97, this.ph[0], this.ph[1]); }
  deg(d, oct = 0) { const n = SCALE.length, i = ((d % n) + n) % n; return mtof(ROOT, SCALE[i] + 12 * (Math.floor(d / n) + oct)); }

  schedule(horizon) {
    while (this.next < horizon) {
      const t = this.next, st = this.step, bar = Math.floor(st / 8), pos = st % 8, A = this.arc(t), r = Math.random();
      if (pos === 0 && bar % 2 === 0) this.padChord(t, A);
      // the melody: one phrase per two bars, if the arc says so
      if (bar % 2 === 1 && pos === 0 && r < 0.25 + 0.65 * A) this.phrase(t, A);
      // sparse bells from the chord, more of them when the arc is high
      if (r < 0.08 + 0.2 * A && pos % 2 === 1) this.bell(this.deg(this.chord + pick([0, 2, 4, 6]), 2), t, { peak: 0.022 + 0.012 * A, decay: 2.4, pan: Math.random() * 1.2 - 0.6, send: 0.5 });
      this.step++; this.next += EIGHTH;
    }
  }

  padChord(t, A) {
    this.chord = pick(NEXT[this.chord] || [0], Math.random);
    const d0 = this.chord, len = EIGHTH * 8 * 1.5;
    const cutoff = 700 + 1500 * A;
    [d0, d0 + 2, d0 + 4, d0 + (Math.random() < 0.35 ? 8 : 6)].forEach((dg, i) => {
      this.note(this.deg(dg, 1), t + i * 0.05, { parts: [['sawtooth', 1, 1, -9], ['sawtooth', 1, 1, 8], ['triangle', 1, 0.8, 0]], peak: 0.034 - i * 0.003, attack: 2.4 + i * 0.3, hold: 5.4, release: len * 0.55, cutoff, cutoff2: cutoff * 1.5, pan: (i - 1.5) * 0.35 });
    });
    // the root: a sine, with a triangle an octave up and a soft saw on top so it speaks on a laptop speaker
    this.note(this.deg(d0, -1), t, { parts: [['sine', 1, 1, 0], ['triangle', 2, 0.7, 0], ['sawtooth', 4, 0.12, 4]], peak: 0.075, attack: 1.4, hold: 4, release: len * 0.5, cutoff: 700 });
  }

  phrase(t, A) {
    const v = Math.floor(Math.random() * 5);
    let m = this.motif.slice();
    if (v === 1) m = m.map((d) => 8 - d); // inverted
    else if (v === 2) m = m.slice(2); // the tail
    else if (v === 3) m = m.reverse();
    else if (v === 4 && Math.random() < 0.5) this.motif = pick(MOTIFS); // a new idea
    const base = this.chord + pick([0, 0, 2, -2]);
    m.forEach((d, i) => {
      const when = t + i * EIGHTH * (Math.random() < 0.3 + 0.2 * A ? 1.5 : 2) + (Math.random() - 0.5) * 0.02;
      this.note(this.deg(base + d, 2), when, { parts: [['triangle', 1, 1, 0], ['sine', 2, 0.35, 0]], peak: 0.05 + 0.02 * A, attack: 0.012, release: 1.7, cutoff: 3200, pan: 0.25 * (i % 2 ? 1 : -1), send: 0.55 });
    });
  }
}
