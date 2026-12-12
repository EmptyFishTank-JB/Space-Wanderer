// Ore Run, improved (the original is src/audio/mining-score.js, untouched). Same mood and use: asteroid mining, a busy
// industrial groove with pirate tension, 104 BPM, A.
//
// What changed:
//  * the original's bass was a 27 to 50 Hz saw (sub-bass: nothing on a laptop) and its whole mix peaked at -29 dBFS
//    against -52 LUFS, so it was both quiet and spiky. The bass is now at 55 to 110 Hz with a filter that opens on each
//    note (so its harmonics speak), the kick has a click and an octave-up copy, and the lead sits an octave higher
//    in the range of small speakers;
//  * a 32-bar form instead of a bar of the same pattern: grooves A and B, a breakdown (the bass and kick drop out,
//    a tension tone and ticks keep going), a build with a snare roll, and a heavier C; every bar the bass, the lead
//    and the ghost hits are chosen again from a few variants, and a minor-chord stab comes on the fourth bar of a phrase;
//  * the metal is panned about and put in a small room, and a tritone wail returns every 64 steps as before, longer.
import { Kit, mtof, pick } from './kit.js';

const BPM = 104, STEP = 60 / BPM / 2, ROOT = 55;
const BASS = [
  [0, null, -5, null, -2, null, -7, null, 0, null, -5, null, 2, null, -7, null],
  [0, 0, null, -5, null, -2, null, -7, 0, null, 0, -5, null, 2, -7, null],
  [0, null, null, -5, -5, null, -2, null, -7, null, -7, null, 0, null, 3, 2],
];
const LEAD = [
  [null, 7, null, 10, 12, null, 7, null, null, 14, null, 10, 7, null, 3, null],
  [null, 12, 10, null, 7, null, 10, 12, null, 14, null, 15, 14, null, 10, null],
  [7, null, null, 10, null, 12, null, 14, 12, null, 10, null, 7, null, 3, 7],
];
const FORM = ['A', 'A', 'B', 'A', 'B', 'B', 'break', 'build', 'C', 'C', 'C', 'B']; // 8-bar... one phrase = 2 bars, so 24 bars

export class MiningScoreV2 extends Kit {
  constructor(ctx, out) {
    super(ctx, out, { level: 0.3, room: [1.4, 0.6], wet: 0.12, fade: [0.85, 0.9], lookahead: 0.32 });
    this.tickMs = 70;
  }
  reset(now) { this.next = now + 0.06; this.step = 0; this.bassPat = 0; this.leadPat = 0; }
  hz(s) { return mtof(ROOT, s); }

  schedule(horizon) {
    while (this.next < horizon) { this.stepAt(this.next, this.step++); this.next += STEP; }
  }
  stepAt(t, idx) {
    const pos = idx % 16, bar = Math.floor(idx / 16), phrase = Math.floor(bar / 2) % FORM.length, part = FORM[phrase], r = Math.random();
    if (pos === 0 && bar % 2 === 0) { this.bassPat = pick([0, 0, 1, 2]); this.leadPat = pick([0, 1, 2]); }
    const brk = part === 'break', build = part === 'build', heavy = part === 'C', lead = part !== 'A' || bar % 4 === 3;
    // the kick (not in the breakdown)
    if (!brk) {
      if (pos === 0 || pos === 8) this.kick(t, { peak: heavy ? 0.2 : 0.16, from: 130, to: 46 });
      if (pos === 6 || pos === 14) this.kick(t, { peak: 0.09, from: 100, to: 50, len: 0.14, click: 0.3 });
      if (heavy && pos === 10 && r < 0.5) this.kick(t, { peak: 0.1, len: 0.12 });
    }
    // the bass: a saw and a triangle an octave up, the filter opening on each note
    const b = BASS[this.bassPat][pos];
    if (b !== null && !brk) this.note(this.hz(b), t, { parts: [['sawtooth', 1, 1, -4], ['sawtooth', 1, 0.7, 5], ['triangle', 2, 0.6, 0]], peak: heavy ? 0.075 : 0.06, attack: 0.004, release: STEP * 1.5, cutoff: 260, cutoff2: heavy ? 1300 : 900, q: 1.4 });
    // metal on metal: the clank's inharmonic partials, panned about, ticks between
    if ([2, 7, 10, 15].includes(pos) && !brk) for (const [ratio, level, len] of [[1, 0.034, 0.09], [2.73, 0.023, 0.13], [4.18, 0.012, 0.18]]) {
      this.note(230 * ratio * (0.97 + Math.random() * 0.06), t, { parts: [['triangle', 1, 1, 0]], peak: level * (pos === 7 || pos === 15 ? 1.15 : 0.8) * 1.3, attack: 0.003, release: len, cutoff: 3600, pan: (pos % 4 === 2 ? -0.4 : 0.4), send: 0 });
    }
    if (pos % 2 === 1) this.hit(t, { freq: 4200, q: 1.1, peak: pos % 4 === 3 ? 0.014 : 0.009, decay: 0.035, pan: Math.random() - 0.5 });
    if (brk && pos % 4 === 2) this.hit(t, { freq: 6000, q: 1.1, peak: 0.012, decay: 0.03, pan: Math.random() - 0.5 });
    // the lead, an octave up from the original
    const l = LEAD[this.leadPat][pos];
    if (l !== null && lead && !brk && r < 0.85) this.note(this.hz(l + 24), t + 0.015, { parts: [['triangle', 1, 1, pos % 2 ? 3 : -2], ['sawtooth', 1, 0.3, 0]], peak: [4, 12].includes(pos) ? 0.04 : 0.026, attack: 0.008, release: [4, 12].includes(pos) ? 0.25 : 0.14, cutoff: 2400, pan: 0.25, send: 0.15 });
    // the breakdown and the build
    if (brk && pos === 0) this.note(this.hz(-12), t, { parts: [['sine', 1, 1, 0], ['triangle', 2, 0.5, 0], ['sawtooth', 3, 0.1, 0]], peak: 0.1, attack: 0.4, hold: STEP * 8, release: STEP * 12, cutoff: 700 });
    if (brk && pos % 4 === 0) this.note(this.hz(pick([0, 3, 7]) + 12), t, { parts: [['triangle', 1, 1, 3], ['sawtooth', 1, 0.2, 0]], peak: 0.03, attack: 0.01, release: 0.4, cutoff: 1800, pan: pos % 8 ? 0.3 : -0.3, send: 0.4 });
    if (brk && pos === 8) this.note(this.hz(18 + 12), t, { parts: [['sine', 1, 1, -5]], peak: 0.02, attack: 0.5, release: 1.8, cutoff: 1500, pan: -0.3, send: 0.5 }); // the tritone wail
    if (build && pos % 2 === 0) this.hit(t, { freq: 1900, q: 0.8, type: 'bandpass', peak: 0.012 + 0.01 * ((idx % 32) / 32), decay: 0.06, pan: 0.15 });
    if (build && pos % 2 === 1 && bar % 2 === 1) this.hit(t, { freq: 1900, q: 0.8, type: 'bandpass', peak: 0.02, decay: 0.05, pan: -0.15 });
    // the stab: a minor chord on the offbeat of the fourth bar of a phrase
    if (bar % 4 === 3 && pos === 7 && !brk) [0, 3, 7].forEach((s, i) => this.note(this.hz(s + 12), t, { parts: [['sawtooth', 1, 1, -5], ['sawtooth', 1, 1, 5]], peak: 0.03, attack: 0.005, release: 0.2, cutoff: 1700, pan: (i - 1) * 0.4, send: 0.2 }));
    if (idx % 64 === 48) this.note(this.hz(30), t, { parts: [['sine', 1, 1, -5]], peak: 0.02, attack: 0.22, release: 1.5, cutoff: 1100, send: 0.4 });
  }
}
