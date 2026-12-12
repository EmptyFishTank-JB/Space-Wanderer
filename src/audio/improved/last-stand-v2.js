// Last Stand, improved (the original is src/audio/last-stand-score.js, untouched). Same mood and use: the biggest
// fights, an orchestral alternative to Contact. Choir, strings, brass, timpani, cymbal swells, D minor, 116 BPM.
//
// What changed:
//  * the original had 97% of its energy under 100 Hz (a 37 Hz string, a 50 Hz drum) and nearly nothing a laptop
//    speaker can play. Basses now sit at D2 (73 Hz) with the octave above them, the timpani have a beater click and a
//    head tone at twice the pitch, the ostinato strings are an octave higher with a bowed attack, and the brass open
//    their filter as they swell: the same scoring, put where small speakers and headphones both hear it;
//  * every lap of the sixteen bars is different: the chord roots are drawn from four progressions, the motif is
//    transposed and shortened, snare rolls and an extra choir pedal come and go, and the finale is bigger each time
//    round (the laps climb in intensity for four laps, then drop to a march again), so it does not loop;
//  * the voices are spread across the stereo field (strings left and right in alternation, brass in the middle, the
//    choir wide) and the choir has a vowel that opens and closes.
import { Kit, mtof, pick } from './kit.js';

const BPM = 116, STEP = 60 / BPM / 2, ROOT = 73.416;
const OSTINATO = [0, 0, 7, 12, 7, 3, 7, 10, 0, 0, 7, 12, 10, 7, 3, 7];
const MOTIF = [0, 3, 7, 10, 12, 10, 7, 3, 1, 7, 10, 12, 15, 12, 10, 7];
const PROGRESSIONS = [[0, -1, -5, -7], [0, -2, -5, -7], [0, -4, -5, -7], [0, -1, -3, -5]];
const FORMANTS = [[720, 1150, 1850, 2600], [520, 1000, 2400, 3000]]; // 'ah' and 'oh'

export class LastStandScoreV2 extends Kit {
  constructor(ctx, out) {
    super(ctx, out, { level: 0.3, room: [4.1, 0.62], wet: 0.34, fade: [0.55, 0.22], lookahead: 0.18 });
    this.tickMs = 30;
  }
  reset(now) { this.next = now + 0.045; this.step = 0; this.lap = 0; this.roots = PROGRESSIONS[0]; this.motif = MOTIF; }
  hz(n) { return mtof(ROOT, n); }

  timpani(t, f = 52, peak = 0.2) {
    const c = this.ctx;
    for (const [mul, lvl, len] of [[1, 0.6, 0.4], [2.02, 0.8, 0.22]]) { // the body, and the head's tone twice as high
      const o = c.createOscillator(), a = c.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(f * 1.6 * mul, t); o.frequency.exponentialRampToValueAtTime(f * 0.82 * mul, t + 0.3);
      o.connect(a); a.gain.setValueAtTime(0.0001, t); a.gain.linearRampToValueAtTime(peak * lvl, t + 0.01); a.gain.setTargetAtTime(0.0001, t + 0.01, len);
      this.route(a); o.start(t); o.stop(t + 2.1);
    }
    this.hit(t, { freq: 1500, q: 0.9, type: 'bandpass', peak: peak * 0.45, decay: 0.03 }); // the beater
  }
  string(semi, t, { peak = 0.04, decay = 0.35, cutoff = 3200, pan = 0 } = {}) {
    this.note(this.hz(semi), t, { parts: [['sawtooth', 1, 1, -6], ['sawtooth', 1, 1, 7], ['triangle', 2, 0.35, 0]], peak, attack: 0.03, release: decay, cutoff, cutoff2: cutoff * 0.55, pan });
  }
  brass(semi, t, { peak = 0.07, decay = 0.7 } = {}) {
    this.note(this.hz(semi), t, { parts: [['sawtooth', 1, 1, -5], ['sawtooth', 1, 1, 6], ['square', 1, 0.3, 0]], peak, attack: 0.09, release: decay, cutoff: 500, cutoff2: 2600 });
  }
  choir(semi, t, { peak = 0.1, len = STEP * 14, vowel = 0 } = {}) {
    const c = this.ctx, F = FORMANTS[vowel], from = FORMANTS[0], to = FORMANTS[1];
    F.forEach((fr, i) => {
      const o = c.createOscillator(), o2 = c.createOscillator(), bp = c.createBiquadFilter(), a = gain0(c);
      o.type = 'sawtooth'; o2.type = 'triangle'; o.detune.value = [-7, -2, 3, 8][i]; o2.detune.value = [4, -5, 6, -3][i];
      o.frequency.value = o2.frequency.value = this.hz(semi);
      bp.type = 'bandpass'; bp.Q.value = 2.2;
      bp.frequency.setValueAtTime(from[i], t); bp.frequency.linearRampToValueAtTime(to[i], t + len * 0.8);
      o.connect(bp); o2.connect(bp); bp.connect(a);
      const part = peak / 4 * (i === 1 ? 1.25 : 1);
      a.gain.setValueAtTime(0.0001, t); a.gain.linearRampToValueAtTime(part, t + 0.3); a.gain.setTargetAtTime(0.0001, t + 0.3, len / 4);
      this.route(a, { pan: [-0.5, 0.5, -0.2, 0.2][i] });
      o.start(t); o2.start(t); o.stop(t + 0.3 + len * 1.8); o2.stop(t + 0.3 + len * 1.8);
    });
  }

  schedule(horizon) {
    while (this.next < horizon) {
      const p = this.step % 128, bar = Math.floor(p / 8), cell = p % 8, t = this.next;
      if (p === 0) { this.lap = Math.floor(this.step / 128); this.roots = PROGRESSIONS[(this.lap * 3 + (this.lap >> 2)) % PROGRESSIONS.length]; this.motif = this.lap % 3 === 2 ? MOTIF.slice().reverse() : MOTIF; }
      const power = this.lap % 4; // 0 .. 3: each lap a little bigger, then back to a march
      const section = bar < 4 ? 'march' : bar < 8 ? 'surge' : bar < 10 ? 'void' : bar < 14 ? 'battle' : 'finale';
      const root = this.roots[Math.floor(bar / 4)];
      if (cell % 2 === 0) {
        const hush = section === 'void'; // (the hush keeps the ostinato going, softer, and the drum only on the downbeat)
        if (!hush ? (cell === 0 || cell === 4 || (section !== 'march' && cell === 6)) : cell === 0) this.timpani(t, cell === 0 ? 49 : 62, hush ? 0.12 : (section === 'finale' ? 0.3 : 0.22) * (0.85 + 0.1 * power));
        const semi = OSTINATO[(cell + (bar % 2) * 4) % OSTINATO.length] + root;
        this.string(semi + 12, t, { peak: (cell === 0 ? 0.05 : 0.032) * (hush ? 0.7 : 1), decay: STEP * 1.45, pan: (cell % 4 === 0 ? -1 : 1) * 0.35 });
        this.string(root, t, { peak: cell === 0 ? 0.06 : 0.036, cutoff: 800, decay: STEP * 1.8 }); // basses at D2, not D1
        this.string(root + 12, t, { peak: cell === 0 ? 0.03 : 0.018, cutoff: 1400, decay: STEP * 1.6, pan: 0.15 });
        if (power >= 2 && cell % 4 === 2) this.string(semi + 24, t, { peak: 0.018, cutoff: 3800, decay: STEP, pan: (cell % 4 === 2 ? 1 : -1) * 0.5 });
      }
      if (section === 'void') { // a hush, not a gap: held strings and a swell under the choir pedal
        if (cell === 0 && bar === 8) this.hit(t, { freq: 5200, q: 0.45, type: 'highpass', peak: 0.03, attack: STEP * 14, decay: STEP * 2, pan: 0.2 });
        if (cell % 4 === 0) this.string(root + 12 + (cell === 4 ? 7 : 0), t, { peak: 0.03 + 0.004 * bar, decay: STEP * 4.5, cutoff: 1800, pan: cell === 4 ? 0.3 : -0.3 });
        if (cell === 0) this.string(root, t, { peak: 0.05, cutoff: 700, decay: STEP * 7 });
      }
      if (section === 'march' && power >= 1 && cell >= 5) this.hit(t, { freq: 1900, q: 0.8, type: 'bandpass', peak: 0.03, decay: 0.05, pan: -0.2 }); // a snare roll under the march
      if ((section === 'surge' && power >= 2 && cell % 2 === 1) || (section === 'battle' && cell % 2 === 1)) this.hit(t, { freq: 1900, q: 0.8, type: 'bandpass', peak: 0.02 + 0.006 * power, decay: 0.05, pan: 0.2 });
      if ((cell === 0 && [4, 8, 10, 14].includes(bar)) || (cell === 7 && [3, 7, 13, 15].includes(bar))) this.cymbal(t, section === 'finale' ? 2.4 : 1.6, section === 'finale' ? 0.065 : 0.04);
      if (section === 'surge' || section === 'battle' || section === 'finale') {
        if (cell === 0 || cell === 4) [0, 7, 12, 15].forEach((n, i) => this.choir(root + n + 12, t, { peak: [0.105, 0.075, 0.072, 0.05][i], vowel: bar % 2 }));
        if (cell === 0 || (section !== 'surge' && cell === 6)) this.brass(root + (bar % 4 === 3 ? 10 : 0) + 24, t, { peak: 0.07 + 0.01 * power });
        if (cell === 2 || cell === 6) this.string(root + this.motif[(bar * 2 + cell / 2) % 16] + 24, t, { peak: section === 'finale' ? 0.055 : 0.04, cutoff: 3600, decay: STEP * 2.2, pan: 0.4 });
      }
      if ((bar === 8 || bar === 9) && cell === 0) this.choir(root, t, { peak: 0.13, len: STEP * 20, vowel: 1 }); this.choir(root + 7, t, { peak: 0.08, len: STEP * 20, vowel: 1 });
      if (power === 3 && section === 'finale' && cell === 0) this.brass(root + 12, t, { peak: 0.06, decay: 1.2 }); // the big laps double the brass an octave down
      this.step++; this.next += STEP;
    }
  }
  cymbal(t, decay, peak) {
    this.hit(t, { freq: 6800, q: 0.45, type: 'highpass', peak, attack: Math.min(0.65, decay * 0.35), decay: decay * 0.8, pan: Math.random() - 0.5 });
  }
}
const gain0 = (c) => { const g = c.createGain(); g.gain.value = 0; return g; };
