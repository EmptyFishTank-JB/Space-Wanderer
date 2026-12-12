// Unbounded, improved (the original is src/audio/cosmic-score.js, untouched). Same mood and use: slow open fifths,
// long overlapping swells, sparse high harmonics, no beat and no cadence, for ordinary open-space exploration.
//
// What changed:
//  * a drone that never stops (55 Hz with its octave and twelfth), gliding to each new chord root, so there is always
//    sound under the swells: the original swung 14 LU between a swell and the gap after it, which in headphones
//    is "the volume wandering", and on a speaker the gaps are silence;
//  * the swells overlap on three independent clocks (9 to 14 s apart, not 15 to 20) and the chord path is drawn
//    from the root table without repeating its last three, so it does not come back round to the same bar;
//  * a slow melody in the middle of the range, one note every 5 to 9 seconds, 220 to 520 Hz: the line a small
//    speaker can carry, which the original left to its 2 kHz sparkles;
//  * the sparkles are struck bells with an echo, panned about, and a rising noise breath comes through once a minute.
import { Kit, mtof, pick } from './kit.js';

const ROOT = 55, SCALE = [0, 2, 5, 7, 9];
const ROOT_PATH = [0, 7, 2, 9, 5, -2, 4, 0, 9, 2, -3, 7];

export class CosmicScoreV2 extends Kit {
  constructor(ctx, out) {
    super(ctx, out, { level: 0.3, room: [7, 0.8], wet: 0.3, echo: { time: 1.37, feedback: 0.45, tone: 2200, wet: 0.35 }, fade: [2.5, 2.2], lookahead: 1 });
    this.tickMs = 200;
    // the drone: three sines, always on, their pitch following the chord root
    this.drone = [[1, 0.5], [2, 0.3], [3, 0.1]].map(([m, l]) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = ROOT * m; g.gain.value = 0; o.connect(g).connect(this.bus); o.start(); return { o, g, m, l }; });
    this.lfo = ctx.createOscillator(); this.lfo.frequency.value = 0.07; const lg = ctx.createGain(); lg.gain.value = 0.012; this.lfo.connect(lg);
    for (const d of this.drone) lg.connect(d.g.gain);
    this.lfo.start();
  }
  reset(now) {
    this.clocks = [now + 0.2, now + 4.5, now + 9]; this.spark = now + 3; this.line = now + 6; this.breath = now + 25 + Math.random() * 20;
    this.recent = []; this.n = 0; this.note0 = 0;
    for (const d of this.drone) { d.g.gain.cancelScheduledValues(now); d.g.gain.setTargetAtTime(d.l * 0.11, now, 3); }
  }
  stopped() { const now = this.ctx.currentTime; for (const d of this.drone) { d.g.gain.cancelScheduledValues(now); d.g.gain.setTargetAtTime(0, now, 1.5); } }

  nextRoot() {
    let r; do { r = pick(ROOT_PATH); } while (this.recent.includes(r));
    this.recent.push(r); if (this.recent.length > 3) this.recent.shift();
    return r;
  }
  schedule(horizon) {
    for (let k = 0; k < 3; k++) while (this.clocks[k] < horizon) { this.chord(this.clocks[k], k); this.clocks[k] += 9 + Math.random() * 5; }
    while (this.spark < horizon) { this.sparkle(this.spark); this.spark += 3 + Math.random() * 5; }
    while (this.line < horizon) { this.melody(this.line); this.line += 5 + Math.random() * 4; }
    while (this.breath < horizon) { this.swell(this.breath); this.breath += 45 + Math.random() * 30; }
  }
  chord(t, k) {
    const path = this.nextRoot(), color = pick(SCALE);
    this.note0 = path;
    for (const d of this.drone) d.o.frequency.setTargetAtTime(mtof(ROOT, path) * d.m * (d.m === 3 ? 1.0 : 1), t, 2.5);
    [24, 31, 36 + color, 43].forEach((semi, i) => {
      this.note(mtof(ROOT, path + semi + 12 - (k === 1 ? 12 : 0)), t, {
        parts: [[i === 2 ? 'sine' : 'triangle', 1, 1, i === 1 ? -5 : 4], ['sawtooth', 1, 0.25, -3]], peak: i === 0 ? 0.04 : 0.026,
        attack: 4 + i * 0.7, release: 11 + (i % 2) * 3, cutoff: 650 + i * 380, pan: (k - 1) * 0.5 + (i - 1.5) * 0.15,
      });
    });
    // a low swell with its octave, so the root is not only a 55 Hz sine
    if (this.n++ % 3 !== 1) this.note(mtof(ROOT, path), t, { parts: [['sine', 1, 1, 0], ['triangle', 2, 0.55, 0]], peak: 0.05, attack: 5, release: 14, cutoff: 400 });
  }
  sparkle(t) {
    const step = pick(SCALE), oct = pick([4, 4, 5]);
    this.bell(mtof(ROOT, this.note0 + step + oct * 12), t, { peak: 0.022, decay: 4, pan: Math.random() * 1.6 - 0.8, send: 0.7, bright: 0.8 });
  }
  melody(t) {
    const step = pick(SCALE), f = mtof(ROOT, this.note0 + step + 12 * pick([3, 3, 4]));
    this.note(f, t, { parts: [['sine', 1, 1, 0], ['triangle', 2, 0.3, 3]], peak: 0.045, attack: 1.2, release: 5, cutoff: 1800, pan: Math.random() * 0.6 - 0.3, send: 0.5 });
  }
  swell(t) { this.hit(t, { freq: 500, q: 1.2, type: 'bandpass', peak: 0.02, attack: 5, decay: 6, pan: Math.random() - 0.5, send: 0.3 }); }
}
