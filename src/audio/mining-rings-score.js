// A roomy mining score for collecting ore and ice through rings or asteroid belts.
import { noiseBuffer, filter, gain, impulse } from './synth.js';

const BPM = 92;
const STEP = 60 / BPM / 2;
const ROOT = 46.25; // F#1, a little lower and slower than Ore Run
const BASS = [0, null, null, -5, 0, null, -7, null, 0, null, -5, null, 2, null, -7, null];
const GLINTS = [0, 7, 5, 2, -2, 5, 0, 9, 2, 7, -2, 5, 0, 9, 2, 7];
const hz = (semi) => ROOT * 2 ** (semi / 12);

export class MiningRingsScore {
  constructor(ctx, out) {
    this.ctx = ctx;
    this.bus = gain(ctx, 0);
    this.bus.connect(out);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = impulse(ctx, 3.8, 0.78);
    this.wet = gain(ctx, 0.16);
    this.bus.connect(this.reverb).connect(this.wet).connect(out);
    this.noise = noiseBuffer(ctx, 'white', 1.5);
    this.active = false;
    this.arrangementMode = false;
    this.arrangementTracks = [];
    this.arrangementTempo = BPM;
    this.timer = null;
    this.step = 0;
    this.next = 0;
  }

  setActive(active) {
    active = !!active;
    if (active === this.active) return;
    this.active = active;
    if (active) this.arrangementMode = false;
    const now = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(now);
    if (active) {
      this.step = 0;
      this.next = now + 0.06;
      this.bus.gain.setTargetAtTime(0.24, now, 1.1);
      if (!this.timer) this.timer = setInterval(() => this.schedule(), 70);
      this.schedule();
    } else {
      this.arrangementMode = false;
      this.bus.gain.setTargetAtTime(0, now, 0.9);
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
    }
  }

  tone(type, frequency, when, { peak = 0.03, attack = 0.01, decay = 0.2, cutoff = 1600, detune = 0 } = {}) {
    const osc = this.ctx.createOscillator();
    const lowpass = filter(this.ctx, 'lowpass', cutoff, 0.8);
    const amp = gain(this.ctx, 0);
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, when);
    osc.detune.value = detune;
    osc.connect(lowpass).connect(amp).connect(this.bus);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(peak, when + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + attack + decay);
    osc.start(when);
    osc.stop(when + attack + decay + 0.04);
  }

  thud(when, emphasis = 1) {
    const osc = this.ctx.createOscillator();
    const amp = gain(this.ctx, 0);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(86, when);
    osc.frequency.exponentialRampToValueAtTime(38, when + 0.28);
    osc.connect(amp).connect(this.bus);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(0.16 * emphasis, when + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + 0.38);
    osc.start(when);
    osc.stop(when + 0.42);
  }

  oreStrike(when, emphasis = 1) {
    // Inharmonic partials make the impact read as resonant fragments, not a snare.
    for (const [ratio, level, decay] of [[1, 0.026, 0.2], [2.41, 0.019, 0.32], [3.87, 0.011, 0.43]]) {
      this.tone('triangle', 196 * ratio * (0.985 + Math.random() * 0.03), when, {
        peak: level * emphasis, attack: 0.004, decay, cutoff: 3400,
      });
    }
  }

  grit(when, { frequency = 2100, peak = 0.004, decay = 0.16 } = {}) {
    const src = this.ctx.createBufferSource();
    const band = filter(this.ctx, 'bandpass', frequency, 0.8);
    const amp = gain(this.ctx, 0);
    src.buffer = this.noise;
    src.connect(band).connect(amp).connect(this.bus);
    amp.gain.setValueAtTime(peak, when);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    src.start(when, Math.random() * (this.noise.duration - decay));
    src.stop(when + decay + 0.02);
  }

  openChord(when, bar) {
    const root = [0, -5, -2, -7][bar % 4];
    [12, 19, 24].forEach((interval, i) => this.tone(i === 1 ? 'sine' : 'triangle', hz(root + interval), when, {
      peak: [0.025, 0.019, 0.012][i], attack: 0.45, decay: 5.2 + i * 0.7,
      cutoff: 720 + i * 300, detune: i === 0 ? -2 : i === 2 ? 3 : 0,
    }));
  }

  scheduleStep(when, index) {
    if (this.arrangementMode) { this.scheduleArrangementStep(when, index); return; }
    const pos = index % 16;
    const form = index % 128;
    const bar = Math.floor(index / 8);
    const open = (form >= 32 && form < 64) || (form >= 80 && form < 112);
    const drift = form >= 64 && form < 80;
    const bass = BASS[pos];

    if (!drift) {
      if (pos === 0 || pos === 8) this.thud(when, open ? 1.08 : 0.9);
      if (open && (pos === 4 || pos === 12)) this.thud(when, 0.32);
      if (pos === 3 || pos === 11) this.oreStrike(when, open ? 0.88 : 0.66);
      if ((pos === 7 || pos === 15) && bar % 2 === 1) this.oreStrike(when, 0.34);
      if (pos === 5 || pos === 13) this.grit(when, { frequency: 2400, peak: open ? 0.006 : 0.0035, decay: 0.12 });
    } else if (pos === 0) {
      this.thud(when, 0.48);
      this.grit(when, { frequency: 700, peak: 0.003, decay: 0.5 });
    }

    if (bass !== null && (!drift || pos % 4 === 0)) {
      this.tone('sawtooth', hz(bass - 12), when, { peak: open ? 0.032 : 0.029, attack: 0.008, decay: STEP * 2.5, cutoff: 330 });
      this.tone('triangle', hz(bass), when, { peak: 0.026, attack: 0.012, decay: STEP * 1.7, cutoff: 220 });
    }
    if ((pos === 2 || pos === 6) && !drift) {
      this.tone('sine', hz(GLINTS[(bar * 2 + pos / 2) % GLINTS.length] + 24), when + 0.02, {
        peak: open ? 0.021 : 0.016, attack: 0.08, decay: 0.7, cutoff: 2200, detune: pos === 6 ? 2 : -2,
      });
    }
    if (open && form % 32 === 0) this.openChord(when, Math.floor(form / 32));
    if (open && form % 32 === 0) this.openChord(when + STEP * 8, Math.floor(form / 32) + 1);
    if (form === 56 || form === 120) this.tone('sine', hz(31), when, { peak: 0.012, attack: 0.5, decay: 2.8, cutoff: 550 });
  }

  // Engine-rendered arrangement playback keeps the editable timeline's notes
  // and timing while using Ring Harvest's richer sound recipes.
  setArrangementActive(active, arrangement, startStep = 0) {
    if (!active) { this.arrangementMode = false; this.setActive(false); return; }
    this.arrangementMode = true;
    this.arrangementTracks = arrangement.tracks || [];
    this.arrangementTempo = Math.max(30, Math.min(220, Number(arrangement.tempo) || BPM));
    this.step = Math.max(0, Math.min(127, Math.floor(startStep)));
    const now = this.ctx.currentTime;
    this.active = true;
    this.next = now + 0.06;
    this.bus.gain.cancelScheduledValues(now);
    this.bus.gain.setTargetAtTime(0.24, now, 1.1);
    if (!this.timer) this.timer = setInterval(() => this.schedule(), 35);
    this.schedule();
  }

  scheduleArrangementStep(when, index) {
    const step = index % 128;
    const duration = 60 / this.arrangementTempo / 2;
    for (const track of this.arrangementTracks) {
      if (track.muted) continue;
      for (const note of track.events) {
        if (note.step !== step) continue;
        const gain = Math.max(0, Math.min(1.5, (track.volume ?? 0.7) * (note.volume ?? 0.5) / 0.35));
        if (gain === 0) continue;
        if (track.type === 'kick') this.thud(when, 0.35 + gain * 0.65);
        else if (track.type === 'metal') this.oreStrike(when, gain * (note.label === 'GLINT' ? 0.38 : 0.72));
        else if (track.type === 'noise') this.grit(when, { frequency: note.frequency || 2100, peak: 0.003 + gain * 0.003, decay: 0.14 });
        else if (track.id === 'bass') {
          this.tone(note.label === 'HULL' ? 'triangle' : (note.wave || 'sawtooth'), note.frequency, when, {
            peak: 0.014 + gain * 0.012, attack: note.attack ?? 0.012, decay: note.release ?? Math.max(0.18, duration * Math.min(note.duration || 2, 3)), cutoff: note.cutoff ?? 360, detune: note.detune || 0,
          });
        } else if (track.id === 'lead') {
          this.tone(note.wave || 'sine', note.frequency, when, { peak: 0.009 + gain * 0.01, attack: note.attack ?? 0.08, decay: note.release ?? 0.72, cutoff: note.cutoff ?? 2200, detune: note.detune || 0 });
        } else if (track.id.startsWith('pad-')) {
          this.tone(note.wave || 'triangle', note.frequency, when, { peak: 0.012 + gain * 0.009, attack: note.attack ?? 0.45, decay: note.release ?? 5.4, cutoff: note.cutoff ?? 1100, detune: note.detune || 0 });
        } else {
          this.tone(note.wave || 'sine', note.frequency, when, { peak: 0.009 + gain * 0.009, attack: note.attack ?? 0.03, decay: note.release ?? Math.max(0.2, duration * (note.duration || 1)), cutoff: note.cutoff ?? 1800, detune: note.detune || 0 });
        }
      }
    }
  }

  schedule() {
    if (!this.active) return;
    const horizon = this.ctx.currentTime + 0.32;
    while (this.next < horizon) {
      this.scheduleStep(this.next, this.step++);
      this.next += this.arrangementMode ? 60 / this.arrangementTempo / 2 : STEP;
    }
  }

  dispose() {
    this.setActive(false);
    try { this.bus.disconnect(); this.reverb.disconnect(); this.wet.disconnect(); } catch {}
  }
}

export const MINING_RINGS_SCORE = Object.freeze({ bpm: BPM, rootHz: ROOT, formSteps: 128 });
