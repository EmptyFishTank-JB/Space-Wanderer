// Timeline arrangements rendered through each score's existing voice recipes.
const sessions = new WeakMap();

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

function rawTone(score, note, when, { peak, attack, decay, cutoff, detune = 0 } = {}) {
  const ctx = score.ctx, osc = ctx.createOscillator(), filter = ctx.createBiquadFilter(), amp = ctx.createGain();
  osc.type = note.wave || 'triangle'; osc.frequency.setValueAtTime(note.frequency, when); osc.detune.value = detune;
  filter.type = 'lowpass'; filter.frequency.value = cutoff; filter.Q.value = 0.7;
  osc.connect(filter).connect(amp).connect(score.bus);
  amp.gain.setValueAtTime(0.0001, when); amp.gain.linearRampToValueAtTime(peak, when + attack);
  amp.gain.exponentialRampToValueAtTime(0.0001, when + attack + decay);
  osc.start(when); osc.stop(when + attack + decay + 0.05);
}

function rawNoise(score, note, when, peak, decay, type = 'bandpass') {
  const ctx = score.ctx, src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), amp = ctx.createGain();
  if (!score.noise) return;
  src.buffer = score.noise; filter.type = type; filter.frequency.value = clamp(note.frequency || 1800, 100, 9000); filter.Q.value = 1;
  src.connect(filter).connect(amp).connect(score.bus);
  amp.gain.setValueAtTime(peak, when); amp.gain.exponentialRampToValueAtTime(0.0001, when + decay);
  src.start(when, Math.random() * Math.max(0.01, src.buffer.duration - decay)); src.stop(when + decay + 0.03);
}

function playEvent(score, scoreId, track, note, when, stepSeconds) {
  const level = clamp((track.volume ?? 0.7) * (note.volume ?? 0.5), 0, 1);
  if (!level) return;
  const duration = Math.max(0.1, stepSeconds * Math.max(1, note.duration || 1));
  if (scoreId === 'cosmic-elegy') {
    if (track.id === 'breath') score.breathSweep(when, { peak: 0.005 + level * 0.025, duration: Math.min(8, duration * 0.6) });
    else if (track.id === 'bell') score.bell(note.frequency, when, 0.004 + level * 0.03);
    else score.pad(note.frequency, when, {
      peak: level * (track.id === 'drone' ? 0.09 : 0.07),
      attack: note.attack ?? (track.id === 'drone' ? 7.5 : 5.5),
      release: note.release ?? Math.min(22, duration * 1.8),
      cutoff: note.cutoff ?? (track.id === 'drone' ? 185 : 1700),
      shape: track.id === 'drone' ? 'sine' : 'triangle',
    });
    return;
  }
  if (scoreId === 'combat-epic') {
    const shared = { peak: level * (track.id === 'choir' ? 0.12 : track.id === 'brass' ? 0.095 : 0.065), attack: note.attack, decay: Math.min(8, duration), cutoff: note.cutoff, detune: note.detune };
    if (track.id === 'timpani') score.timpani(when, note.frequency || 52, 0.12 + level * 0.24);
    else if (track.id === 'cymbal') score.cymbal(when, { peak: 0.014 + level * 0.065, decay: Math.min(4, duration), frequency: note.frequency || 6800 });
    else if (track.id === 'choir') score.choir(note.frequency, when, shared);
    else if (track.id === 'brass') score.brass(note.frequency, when, shared);
    else score.strings(note.frequency, when, shared);
    return;
  }
  const giant = scoreId === 'giant';
  if (giant && track.type === 'kick' && score.impact) { score.impact(when, 0.25 + level * 1.4); return; }
  if (giant && track.type === 'metal' && score.groan) { score.groan(when, 0.35 + level); return; }
  if (giant && track.type === 'noise') { rawNoise(score, note, when, 0.004 + level * 0.009, 0.3 + duration * 0.2, 'bandpass'); return; }

  if (track.type === 'kick') {
    if (scoreId === 'mining-heavy' && score.kick) score.kick(when, 0.35 + level * 1.5);
    else if (scoreId === 'combat' && score.kick) score.kick(when, 0.3 + level * 1.2);
    else if (scoreId === 'mining-rings' && score.thud) score.thud(when, 0.3 + level * 2.2);
    else if (scoreId === 'mining' && score.tone) {
      score.tone('sine', note.frequency || 86, when, { peak: 0.02 + level * 0.2, attack: 0.006, decay: 0.22, cutoff: 260 });
    } else if (scoreId === 'giant' && score.impact) score.impact(when);
    else if (score.tone) score.tone(note.wave || 'sine', note.frequency || 90, when, { peak: 0.012 + level * 0.12, attack: 0.006, decay: 0.22, cutoff: 260 });
    return;
  }
  if (track.type === 'metal') {
    if (score.clank) score.clank(when, 0.22 + level * 2.1);
    else if (score.oreStrike) score.oreStrike(when, 0.22 + level * 2.3);
    else if (score.noiseHit) score.noiseHit(when, { frequency: note.frequency || 1800, peak: 0.008 + level * 0.045, decay: 0.16 });
    else rawTone(score, note, when, { peak: 0.008 + level * 0.04, attack: 0.004, decay: 0.35, cutoff: note.cutoff || 3500 });
    return;
  }
  if (track.type === 'noise') {
    if (scoreId === 'combat' && score.noiseHit) score.noiseHit(when, { frequency: note.frequency || 2400, peak: 0.004 + level * 0.025, decay: 0.1, type: 'highpass' });
    else if (score.tick) score.tick(when, { frequency: note.frequency || 4000, peak: 0.003 + level * 0.035, decay: 0.07 });
    else if (score.grit) score.grit(when, { frequency: note.frequency || 2200, peak: 0.002 + level * 0.012, decay: 0.14 });
    else rawNoise(score, note, when, 0.003 + level * 0.02, 0.12, 'highpass');
    return;
  }

  const ambient = ['cosmic', 'planet', 'horizon'].includes(scoreId);
  const harmony = track.id === 'harmony' || track.id.startsWith('pad-') || note.label?.includes('CHORD') || note.label?.includes('OPEN FIFTH');
  const pulse = track.id === 'pulse' || track.id === 'anchor42' || track.id === 'anchor38';
  if (scoreId === 'horizon' && (track.id === 'anchor42' || track.id === 'anchor38')) return;
  const attack = note.attack ?? (ambient ? (harmony ? 4.2 : pulse ? 1.8 : 1.1) : 0.012);
  const release = note.release ?? (ambient ? (harmony ? 15 : pulse ? 5.5 : 7.5) : duration * (track.id === 'bass' ? 1.3 : 1));
  const cutoff = note.cutoff || (track.id === 'bass' ? 360 : track.id === 'lead' || track.id === 'shimmer' ? 2200 : harmony ? 1100 : 1800);
  const peak = ambient ? level * (harmony ? 0.12 : pulse ? 0.11 : 0.085) : level * (track.id === 'bass' ? 0.11 : track.id === 'lead' ? 0.14 : 0.12);
  const options = { peak, attack, release, decay: release, cutoff, detune: note.detune || 0 };
  if (score.voice) score.voice(note.wave || 'triangle', note.frequency, when, options);
  else if (score.tone) score.tone(note.wave || 'triangle', note.frequency, when, options);
  else rawTone(score, note, when, options);
}

export function startScoreArrangement(score, scoreId, arrangement, startStep = 0, onStep = () => {}) {
  stopScoreArrangement(score);
  const ctx = score.ctx, tempo = clamp(Number(arrangement.tempo) || 72, 30, 220), stepSeconds = 60 / tempo / 2;
  const now = ctx.currentTime, state = { timer: null, next: now + 0.06, step: clamp(Math.floor(startStep), 0, 127), stepSeconds };
  sessions.set(score, state); score.active = true;
  score.bus.gain.cancelScheduledValues(now);
  score.bus.gain.setTargetAtTime(scoreId === 'giant' ? 0.3 : scoreId === 'cosmic' ? 0.28 : 0.27, now, 1.2);
  if (score.drone?.gain) score.drone.gain.setTargetAtTime(0.08 + (score.depth || 0.45) * 0.11, now, 1.5);
  if (score.updateShepard) { score.shepardStart = now - state.step * stepSeconds; score.updateShepard(); }
  const schedule = () => {
    if (sessions.get(score) !== state) return;
    if (score.updateShepard) score.updateShepard();
    const horizon = ctx.currentTime + 0.16;
    while (state.next < horizon) {
      const step = state.step % 128;
      onStep(step);
      for (const track of arrangement.tracks || []) {
        if (track.muted) continue;
        for (const note of track.events || []) if (note.step === step) playEvent(score, scoreId, track, note, state.next, stepSeconds);
      }
      state.next += stepSeconds; state.step = (step + 1) % 128;
    }
  };
  state.timer = setInterval(schedule, 25); schedule();
}

export function stopScoreArrangement(score) {
  const state = sessions.get(score);
  if (state) { clearInterval(state.timer); sessions.delete(score); }
  if (score.active) score.setActive(false);
}
