import { impulse } from '../../src/audio/synth.js';

const BARS = 16;
const CELLS_PER_BAR = 8; // eighth-note grid; beat labels appear every two cells
const TOTAL = BARS * CELLS_PER_BAR;
const CELL_PX = 24;
const WAVES = ['sine', 'triangle', 'sawtooth', 'square'];
let nextId = 1;

const ev = (step, frequency, { duration = 1, volume = 0.5, wave = 'triangle', label = '' } = {}) => ({
  id: `e${nextId++}`, step, duration, frequency, volume, wave, label,
});
const lane = (id, name, color, { volume = 0.8, muted = false, type = 'tone', events = [] } = {}) => ({
  id, name, color, volume, muted, type, events,
});

function buildMining(heavy = false) {
  const tracks = [
    lane('kick', 'Kick', '#ef8b54', { type: 'kick', volume: 0.9 }),
    lane('metal', 'Metal backbeat', '#e0b95e', { type: 'metal', volume: 0.75 }),
    lane('hats', 'High ticks', '#83c7cb', { type: 'noise', volume: 0.45 }),
    lane('bass', 'Bass riff', '#86a9ee', { type: 'tone', volume: 0.78 }),
    lane('lead', 'Lead / response', '#c193e5', { type: 'tone', volume: 0.62 }),
    lane('pad-root', 'Chorus · root', '#e4a5bc', { type: 'tone', volume: 0.42 }),
    lane('pad-fifth', 'Chorus · fifth', '#dda2bd', { type: 'tone', volume: 0.38 }),
    lane('pad-octave', 'Chorus · octave', '#cc9dd2', { type: 'tone', volume: 0.33 }),
    lane('tension', 'Belt tension', '#ee887f', { type: 'tone', volume: 0.42 }),
  ];
  const [kick, metal, hats, bass, lead, padRoot, padFifth, padOctave, tension] = tracks;
  const baseBass = [0, null, -5, null, -2, null, -7, null, 0, null, -5, null, 2, null, -7, null];
  const chorusBass = [0, null, null, -5, -2, null, -7, -5, 0, null, null, 2, -5, null, -2, -7];
  const baseLead = [null, 7, null, 10, 12, null, 7, null, null, 14, null, 10, 7, null, 3, null];
  const chorusLead = [12, null, 10, 7, null, 3, 7, null, 12, null, 14, 12, 10, null, 7, 3];
  const semitone = (n) => 55 * 2 ** (n / 12);
  const padRoots = [0, -5, -2, -7];

  for (let bar = 0; bar < BARS; bar++) {
    const section = bar < 4 ? 'verse' : bar < 8 ? 'chorus' : bar < 10 ? 'break' : bar < 14 ? 'chorus' : 'turn';
    for (let beatCell = 0; beatCell < CELLS_PER_BAR; beatCell++) {
      const step = bar * CELLS_PER_BAR + beatCell;
      const pos = (bar % 2) * 8 + beatCell;
      const on = (arr) => arr.includes(pos);
      if (section !== 'break') {
        if (on([0, 4, 8, 12])) kick.events.push(ev(step, 105, { wave: 'sine', volume: on([0, 8]) ? 0.92 : 0.76, label: 'KICK' }));
        if (heavy && on([7, 15]) && [3, 7, 11, 15].includes(bar)) kick.events.push(ev(step, 82, { wave: 'sine', volume: 0.5, label: 'PICKUP' }));
        if (heavy ? on([2, 6, 10, 14]) : on([2, 7, 10, 15])) {
          metal.events.push(ev(step, 230, { wave: 'triangle', duration: 1, volume: (heavy && section === 'chorus' ? 0.74 : 0.65), label: 'CLANK' }));
        }
        if (beatCell % 2 === 1) hats.events.push(ev(step, 4100, { wave: 'sine', duration: 1, volume: section === 'chorus' ? 0.15 : 0.1, label: 'TICK' }));
      } else if ([0, 4].includes(beatCell)) {
        kick.events.push(ev(step, 105, { wave: 'sine', volume: 0.62, label: 'BREAK KICK' }));
      }

      const bassPattern = heavy && section === 'chorus' ? chorusBass : baseBass;
      const bassSemi = bassPattern[pos];
      if (bassSemi !== null && bassSemi !== undefined) {
        bass.events.push(ev(step, semitone(bassSemi - 12), { wave: 'sawtooth', duration: 2, volume: section === 'chorus' ? 0.76 : 0.62, label: 'BASS' }));
        bass.events.push(ev(step, semitone(bassSemi), { wave: 'triangle', duration: 2, volume: section === 'chorus' ? 0.45 : 0.34, label: 'BODY' }));
      }
      const leadPattern = heavy && section === 'chorus' ? chorusLead : baseLead;
      const leadSemi = leadPattern[pos];
      if (leadSemi !== null && leadSemi !== undefined && (heavy || (step % 3 !== 1))) {
        lead.events.push(ev(step, semitone(leadSemi + 12), { wave: 'triangle', duration: section === 'chorus' ? 3 : 2, volume: section === 'chorus' ? 0.65 : 0.44, label: 'LEAD' }));
      }
    }
    if (heavy && (bar === 4 || bar === 5 || bar === 10 || bar === 11)) {
      const root = padRoots[(bar === 4 ? 0 : bar === 5 ? 1 : bar === 10 ? 2 : 3) % padRoots.length];
      [padRoot, padFifth, padOctave].forEach((t, i) => t.events.push(ev(bar * CELLS_PER_BAR, semitone(root + [12, 19, 24][i]), {
        duration: 8, volume: [0.48, 0.39, 0.31][i], wave: i === 1 ? 'sine' : 'triangle', label: 'CHORUS',
      })));
    }
    if (heavy && (bar === 6 || bar === 14)) tension.events.push(ev(bar * CELLS_PER_BAR, semitone(30), { duration: 8, volume: 0.26, wave: 'sine', label: 'TENSION' }));
  }
  return tracks;
}

function buildMiningRings() {
  const tracks = [
    lane('kick', 'Haul pulse', '#ef8b54', { type: 'kick', volume: 0.8 }),
    lane('metal', 'Ore resonance', '#e0b95e', { type: 'metal', volume: 0.55 }),
    lane('hats', 'Dust / ice grit', '#83c7cb', { type: 'noise', volume: 0.28 }),
    lane('bass', 'Tug line', '#86a9ee', { type: 'tone', volume: 0.72 }),
    lane('lead', 'Rock glints', '#c193e5', { type: 'tone', volume: 0.48 }),
    lane('pad-root', 'Open fifth · root', '#e4a5bc', { type: 'tone', volume: 0.4 }),
    lane('pad-fifth', 'Open fifth · upper', '#dda2bd', { type: 'tone', volume: 0.32 }),
    lane('tension', 'Belt drift', '#ee887f', { type: 'tone', volume: 0.28 }),
  ];
  const [kick, metal, hats, bass, lead, padRoot, padFifth, tension] = tracks;
  const bassPattern = [0, null, null, -5, 0, null, -7, null, 0, null, -5, null, 2, null, -7, null];
  const notes = [0, 7, 5, 2, -2, 5, 0, 9, 2, 7, -2, 5, 0, 9, 2, 7];
  const openFifthRoots = new Map([[4, -5], [5, -2], [12, -7], [13, 0]]);
  const hz = (n) => 46.25 * 2 ** (n / 12);
  for (let bar = 0; bar < BARS; bar++) {
    const section = bar < 4 ? 'work' : bar < 8 ? 'open' : bar < 10 ? 'drift' : bar < 14 ? 'open' : 'return';
    for (let cell = 0; cell < CELLS_PER_BAR; cell++) {
      const step = bar * CELLS_PER_BAR + cell;
      const pos = (bar % 2) * CELLS_PER_BAR + cell;
      if (section !== 'drift') {
        if ([0, 8].includes(pos)) kick.events.push(ev(step, 86, { wave: 'sine', volume: 0.84, label: 'HAUL' }));
        if (section === 'open' && [4, 12].includes(pos)) kick.events.push(ev(step, 68, { wave: 'sine', volume: 0.36, label: 'PUSH' }));
        if ([3, 11].includes(pos)) metal.events.push(ev(step, 196, { wave: 'triangle', duration: 2, volume: section === 'open' ? 0.72 : 0.55, label: 'ORE' }));
        if ([7, 15].includes(pos) && bar % 2 === 1) metal.events.push(ev(step, 293.66, { wave: 'triangle', duration: 1, volume: 0.28, label: 'GLINT' }));
        if (cell === 3 || cell === 7) hats.events.push(ev(step, 2200, { wave: 'sine', duration: 1, volume: 0.12, label: 'GRIT' }));
      } else if (cell === 0 || cell === 4) {
        kick.events.push(ev(step, 86, { wave: 'sine', volume: 0.45, label: 'DISTANT HAUL' }));
      }
      const bassSemi = bassPattern[pos];
      if (bassSemi !== null && bassSemi !== undefined && !(section === 'drift' && cell % 4 !== 0)) {
        bass.events.push(ev(step, hz(bassSemi - 12), { wave: 'sawtooth', duration: 3, volume: 0.54, label: 'TUG' }));
        bass.events.push(ev(step, hz(bassSemi), { wave: 'triangle', duration: 2, volume: 0.32, label: 'HULL' }));
      }
      if ([2, 6].includes(cell) && section !== 'drift') {
        const semi = notes[(bar * 2 + cell / 2) % notes.length];
        lead.events.push(ev(step, hz(semi + 24), { wave: 'sine', duration: 3, volume: 0.3, label: 'GLINT' }));
      }
    }
    // Keep these chord markers on the same phrase bars as MiningRingsScore:
    // bars 5–6 and 13–14, with the same four root shifts.
    if (openFifthRoots.has(bar)) {
      const root = openFifthRoots.get(bar);
      padRoot.events.push(ev(bar * CELLS_PER_BAR, hz(root + 12), { duration: 8, wave: 'triangle', volume: 0.34, label: 'OPEN FIFTH' }));
      padFifth.events.push(ev(bar * CELLS_PER_BAR, hz(root + 19), { duration: 8, wave: 'sine', volume: 0.29, label: 'OPEN FIFTH' }));
    }
    if (bar === 7 || bar === 15) tension.events.push(ev(bar * CELLS_PER_BAR, hz(31), { duration: 8, wave: 'sine', volume: 0.2, label: 'BELT DRIFT' }));
  }
  return tracks;
}

function buildAmbient(id) {
  const harmonies = lane('harmony', 'Harmony bed', '#89afe7', { volume: 0.7 });
  const shimmer = lane('shimmer', 'Distant tones', '#b5a2ed', { volume: 0.48 });
  const pulse = lane('pulse', id === 'planet' ? 'Low rolling pulse' : 'Low movement', '#8ec6c4', { volume: 0.56 });
  const semitone = (root, n) => root * 2 ** (n / 12);
  const root = id === 'planet' ? 73.416 : id === 'horizon' ? 51.913 : 55;
  const tracks = [];
  if (id === 'horizon') {
    tracks.push(lane('anchor42', '42 Hz anchor', '#72c9c6', { volume: 0.78, events: [ev(0, 42, { duration: TOTAL, wave: 'sine', volume: 0.42, label: '42 Hz' })] }));
    tracks.push(lane('anchor38', '38 Hz anchor', '#6b9bc9', { volume: 0.82, events: [ev(0, 38, { duration: TOTAL, wave: 'sine', volume: 0.48, label: '38 Hz' })] }));
  }
  const path = [0, 7, 2, 9, 5, -2, 4, 0, 9, 2, -3, 7, 0, 10, 5, 2];
  for (let bar = 0; bar < BARS; bar++) {
    const chordRoot = path[Math.floor(bar / 2) % path.length];
    if (bar % 2 === 0) {
      [0, 7, 12].forEach((n, i) => harmonies.events.push(ev(bar * CELLS_PER_BAR, semitone(root, chordRoot + n + 24), {
        duration: 16, wave: i === 1 ? 'sine' : 'triangle', volume: [0.3, 0.23, 0.18][i], label: 'CHORD',
      })));
    }
    if (id === 'planet' || id === 'mining' || id === 'contact') {
      for (const b of [0, 4]) pulse.events.push(ev(bar * CELLS_PER_BAR + b, semitone(root, -12), { duration: 2, wave: 'sine', volume: 0.36, label: 'PULSE' }));
    }
    if (bar % 2 === 1) {
      const note = path[(bar * 3) % path.length] + 48;
      shimmer.events.push(ev(bar * CELLS_PER_BAR + 3, semitone(root, note), { duration: 3, wave: bar % 4 ? 'triangle' : 'sine', volume: 0.26, label: 'LIGHT' }));
    }
  }
  if (id === 'planet') tracks.push(pulse);
  tracks.push(harmonies, shimmer);
  if (id !== 'planet') tracks.push(pulse);
  if (id === 'giant') tracks.push(lane('pressure', 'Pressure drone', '#d18385', { volume: 0.52, events: [ev(0, 38, { duration: TOTAL, wave: 'sine', volume: 0.4, label: 'DRONE' })] }));
  if (id === 'combat') tracks.push(lane('impact', 'Impact accents', '#ed8c6f', { type: 'kick', volume: 0.72,
    events: Array.from({ length: 16 }, (_, i) => ev(i * 8, 92, { wave: 'sine', volume: i % 4 === 0 ? 0.68 : 0.42, label: 'HIT' })) }));
  return tracks;
}

function buildLastStand() {
  const tracks = [
    lane('timpani', 'Timpani / battle drums', '#df825f', { type: 'kick', volume: 0.92 }),
    lane('cymbal', 'Cymbal swells', '#e0b95e', { type: 'noise', volume: 0.62 }),
    lane('bass', 'Low strings', '#7893bd', { type: 'tone', volume: 0.9 }),
    lane('strings', 'String ostinato', '#9aa8dc', { type: 'tone', volume: 0.78 }),
    lane('choir', 'Choir', '#d19abd', { type: 'tone', volume: 0.82 }),
    lane('brass', 'Brass calls', '#df9c62', { type: 'tone', volume: 0.72 }),
    lane('melody', 'High strings / voice', '#e7d28b', { type: 'tone', volume: 0.56 }),
  ];
  const [drums, cymbal, bass, strings, choir, brass, melody] = tracks;
  const hz = (n) => 73.416 * 2 ** (n / 12); // D2 foundation
  const roots = [0, -1, -5, -7]; // D, Eb, G, A; original minor/Phrygian palette
  const ostinato = [0, 0, 7, 12, 7, 3, 7, 10, 0, 0, 7, 12, 10, 7, 3, 7];
  const motif = [0, 3, 7, 10, 12, 10, 7, 3, 1, 7, 10, 12, 15, 12, 10, 7];
  for (let bar = 0; bar < BARS; bar++) {
    const section = bar < 4 ? 'march' : bar < 8 ? 'surge' : bar < 10 ? 'void' : bar < 14 ? 'battle' : 'finale';
    const root = roots[Math.floor(bar / 4)];
    for (let cell = 0; cell < CELLS_PER_BAR; cell++) {
      const step = bar * CELLS_PER_BAR + cell;
      const beat = cell % 2 === 0;
      if (section !== 'void' && beat && (cell === 0 || cell === 4 || (section !== 'march' && cell === 6))) {
        drums.events.push(ev(step, cell === 0 ? 48 : 62, { duration: 3, volume: cell === 0 ? 0.95 : 0.68, label: 'TIMPANI' }));
      }
      if ((cell === 0 && [4, 8, 10, 14].includes(bar)) || (cell === 7 && [3, 7, 13, 15].includes(bar))) {
        cymbal.events.push(ev(step, 5200, { duration: section === 'finale' ? 12 : 8, volume: section === 'finale' ? 0.7 : 0.5, label: 'CYMBAL SWELL' }));
      }
      if (section !== 'void' && cell % 2 === 0) {
        const semi = ostinato[(cell + (bar % 2) * 4) % ostinato.length] + root;
        strings.events.push(ev(step, hz(semi + 12), { duration: 1, volume: cell === 0 ? 0.76 : 0.48, label: 'BOWED OSTINATO' }));
        bass.events.push(ev(step, hz(root - 12), { duration: 2, volume: cell === 0 ? 0.78 : 0.38, label: 'CELLI' }));
      }
      if (section === 'surge' || section === 'battle' || section === 'finale') {
        if ([0, 4].includes(cell)) {
          const chord = [0, 7, 12, 15];
          chord.forEach((n, i) => choir.events.push(ev(step, hz(root + n + 12), { duration: 12, volume: [0.68, 0.43, 0.4, 0.29][i], label: section === 'finale' ? 'FULL CHOIR' : 'CHOIR' })));
        }
        if (cell === 0 || (section !== 'surge' && cell === 6)) brass.events.push(ev(step, hz(root + (bar % 4 === 3 ? 10 : 0) + 24), { duration: 3, volume: 0.68, label: 'BRASS CALL' }));
        const semi = motif[(bar * 2 + cell / 2) % motif.length];
        if (beat && (cell === 2 || cell === 6)) melody.events.push(ev(step, hz(root + semi + 24), { duration: 2, volume: section === 'finale' ? 0.62 : 0.42, label: 'HIGH LINE' }));
      }
    }
    if (bar === 8 || bar === 9) bass.events.push(ev(bar * CELLS_PER_BAR, hz(root - 24), { duration: 8, volume: 0.58, label: 'LOW DRONE' }));
  }
  return tracks;
}

function buildFarShore() {
  const tracks = [
    lane('drone', 'Low anchor / surrender', '#7186a9', { volume: 0.84 }),
    lane('harmony', 'Distant choir / strings', '#988abd', { volume: 0.76 }),
    lane('bell', 'Falling star motif', '#c3b28c', { volume: 0.58 }),
    lane('breath', 'Nebula breath', '#78aaa9', { type: 'noise', volume: 0.42 }),
  ];
  const [drone, harmony, bell, breath] = tracks;
  const hz = (n) => 73.416 * 2 ** (n / 12);
  const roots = [0, -2, -5, -7, -3, -5, -10, -7];
  const motif = [14, 12, 10, 7, 5, 3, 2, 0];
  for (let bar = 0; bar < BARS; bar++) {
    const root = roots[Math.floor(bar / 2) % roots.length];
    const step = bar * CELLS_PER_BAR;
    if (bar % 2 === 0) {
      [0, 7, 14, 17].forEach((n, i) => harmony.events.push(ev(step, hz(root + n + 12), {
        duration: 16, wave: i === 1 ? 'sine' : 'triangle', volume: [0.38, 0.28, 0.23, 0.17][i], label: 'OPEN ELEGY',
        attack: 5.5 + i * 0.6, release: 16 + (i % 2) * 3, cutoff: 760 + i * 420,
      })));
      if (bar % 4 === 0) drone.events.push(ev(step, hz(root - 12), { duration: 32, wave: 'sine', volume: 0.52, label: 'LOW SURRENDER', attack: 7.5, release: 19, cutoff: 185 }));
    }
    if (bar % 2 === 1) {
      [2, 6].forEach((cell, i) => bell.events.push(ev(step + cell, hz(root + motif[(bar + i * 2) % motif.length] + 36), {
        duration: 8, wave: 'sine', volume: 0.32, label: 'FALLING STAR', attack: 0.035, release: 5.5, cutoff: 3600,
      })));
    }
    if ([3, 7, 11, 15].includes(bar)) breath.events.push(ev(step, 950, { duration: 14, wave: 'sine', volume: bar === 15 ? 0.5 : 0.32, label: 'NEBULA BREATH' }));
  }
  return tracks;
}

function makeArrangements() {
  const mining = buildMining(false);
  return {
    cosmic: buildAmbient('cosmic'),
    planet: buildAmbient('planet'),
    horizon: buildAmbient('horizon'),
    mining,
    'mining-heavy': buildMining(true),
    'mining-rings': buildMiningRings(),
    giant: buildAmbient('giant'),
    combat: buildAmbient('combat'),
    'combat-epic': buildLastStand(),
    'cosmic-elegy': buildFarShore(),
  };
}

export class TimelineEditor {
  constructor(root) {
    this.root = root;
    this.arrangements = makeArrangements();
    this.scoreId = 'cosmic';
    this.tracks = this.arrangements[this.scoreId];
    this.tempo = 72;
    this.selectedTrackId = this.tracks[0].id;
    this.selectedEventId = null;
    this.cursor = 0;
    this.ctx = null;
    this.active = false;
    this.following = false;
    this.followTimer = null;
    this.timer = null;
    this.nextStepTime = 0;
    this.playStep = 0;
    this.activeVoices = new Set();
    this.undoStack = []; this.redoStack = [];
    this.onAuditionChange = null;
    this.bind();
    this.render();
  }

  bind() {
    this.root.innerHTML = `
      <div class="timeline-top"><div><div class="tag">ARRANGEMENT EDITOR · 16 BARS</div><h2 id="timelineTitle">Unbounded</h2><p class="timeline-note">One editable arrangement view for the selected score. Click a grid cell to place the cursor; select a block to edit its tone.</p></div>
        <label class="tempo-control">TEMPO <input id="tempoInput" type="number" min="30" max="220" value="104"> BPM</label></div>
      <div class="timeline-actions"><button type="button" id="timelinePlay">▶ Play timeline</button><button type="button" id="timelineFromBeginning">▶ Play from beginning</button><button type="button" id="enginePlay">▶ Play with score engine</button><button type="button" id="engineFromBeginning">▶ Engine from beginning</button><button type="button" id="timelineStop" class="quiet">■ Stop</button><button type="button" id="undoEdit" class="quiet" disabled>↶ Undo</button><button type="button" id="redoEdit" class="quiet" disabled>↷ Redo</button><button type="button" id="addTone">＋ Add tone</button><button type="button" id="addLane" class="quiet">＋ Add part</button><button type="button" id="exportJson" class="quiet">⇩ Export JSON</button><button type="button" id="copyJson" class="quiet">Copy JSON</button><span id="exportStatus" role="status"></span></div>
      <div class="timeline-workspace"><div class="timeline-labels" id="timelineLabels"></div><div class="timeline-scroll"><div class="ruler" id="timelineRuler"></div><div id="timelineRows"></div></div></div>
      <div class="timeline-inspector" id="timelineInspector"><strong>Select a tone block</strong><span>Then edit its waveform, pitch, length, and volume.</span></div>`;
    this.root.querySelector('#timelinePlay').addEventListener('click', () => this.setActive(true));
    this.root.querySelector('#timelineFromBeginning').addEventListener('click', () => {
      if (this.active) this.setActive(false, false);
      this.cursor = 0; this.updateCursor(0); this.setActive(true);
    });
    this.root.querySelector('#enginePlay').addEventListener('click', () => this.onEnginePlay?.(!this.engineActive, this.exportData(), this.cursor));
    this.root.querySelector('#engineFromBeginning').addEventListener('click', () => this.onEnginePlay?.(true, this.exportData(), 0));
    this.root.querySelector('#timelineStop').addEventListener('click', () => {
      if (this.engineActive) this.onEnginePlay?.(false, this.exportData(), this.cursor);
      else this.setActive(false, false);
    });
    this.root.querySelector('#undoEdit').addEventListener('click', () => this.undo());
    this.root.querySelector('#redoEdit').addEventListener('click', () => this.redo());
    this.root.querySelector('#addTone').addEventListener('click', () => this.addEvent());
    this.root.querySelector('#addLane').addEventListener('click', () => this.addTrack());
    this.root.querySelector('#exportJson').addEventListener('click', () => this.export());
    this.root.querySelector('#copyJson').addEventListener('click', () => this.copy());
    this.root.addEventListener('focusin', (e) => { if (e.target.matches('input, select')) this.recordUndo(); });
    this.root.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) { e.preventDefault(); this.redo(); }
      else if (e.key.toLowerCase() === 'z') { e.preventDefault(); this.undo(); }
    });
    this.root.querySelector('#tempoInput').addEventListener('input', (e) => { this.tempo = clamp(Number(e.target.value) || 72, 30, 220); });
    this.root.querySelector('#timelineLabels').addEventListener('click', (e) => {
      const control = e.target.closest('[data-track-action]');
      const row = e.target.closest('[data-track-id]');
      if (!row) return;
      const t = this.track(row.dataset.trackId);
      if (control?.dataset.trackAction === 'mute') { this.recordUndo(); t.muted = !t.muted; this.render(); return; }
      this.selectedTrackId = t.id; this.selectedEventId = null; this.renderInspector();
    });
    this.root.querySelector('#timelineLabels').addEventListener('input', (e) => {
      if (e.target.matches('[data-volume]')) {
        const t = this.track(e.target.dataset.volume);
        if (t) { t.volume = Number(e.target.value); e.target.nextElementSibling.textContent = `${Math.round(t.volume * 100)}%`; }
      }
    });
    const rows = this.root.querySelector('#timelineRows');
    rows.addEventListener('click', (e) => {
      const clip = e.target.closest('[data-event-id]');
      if (clip) { this.selectedEventId = clip.dataset.eventId; this.selectedTrackId = clip.closest('[data-lane-id]').dataset.laneId; this.render(); return; }
      const laneEl = e.target.closest('[data-lane-id]');
      if (laneEl) { const rect = laneEl.getBoundingClientRect(); this.cursor = clamp(Math.floor((e.clientX - rect.left) / CELL_PX), 0, TOTAL - 1); this.selectedTrackId = laneEl.dataset.laneId; this.selectedEventId = null; this.render(); }
    });
    rows.addEventListener('pointerdown', (e) => {
      const clip = e.target.closest('[data-event-id]');
      if (!clip) return;
      const id = clip.dataset.eventId;
      const event = this.findEvent(id);
      if (!event) return;
      this.drag = { id, clip, startX: e.clientX, grabOffset: e.clientX - clip.getBoundingClientRect().left, origStep: event.step, origDuration: event.duration, resize: !!e.target.closest('.resize-grip'), moved: false, before: this.snapshot() };
      clip.setPointerCapture(e.pointerId);
    });
    rows.addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      if (Math.abs(e.clientX - this.drag.startX) > 4) this.drag.moved = true;
      if (this.drag.resize && this.drag.moved) {
        const cells = Math.round((e.clientX - this.drag.startX) / CELL_PX);
        this.drag.clip.style.width = `${Math.max(1, this.drag.origDuration + cells) * CELL_PX - 4}px`;
      } else if (this.drag.moved) {
        this.drag.clip.style.left = `${Math.max(0, this.drag.origStep * CELL_PX + e.clientX - this.drag.startX + 1)}px`;
      }
    });
    rows.addEventListener('pointerup', (e) => {
      if (!this.drag) return;
      const d = this.drag; this.drag = null;
      if (!d.moved) { this.selectedEventId = d.id; this.selectedTrackId = d.clip.closest('[data-lane-id]').dataset.laneId; this.render(); return; }
      this.recordUndo(d.before);
      const event = this.findEvent(d.id);
      if (event && d.resize) {
        event.duration = clamp(d.origDuration + Math.round((e.clientX - d.startX) / CELL_PX), 1, TOTAL - event.step);
      } else if (event) {
        const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-lane-id]');
        const laneRect = target?.getBoundingClientRect();
        const newTrackId = target?.dataset.laneId;
        if (newTrackId && newTrackId !== d.clip.closest('[data-lane-id]').dataset.laneId) {
          const source = this.track(d.clip.closest('[data-lane-id]').dataset.laneId);
          const destination = this.track(newTrackId);
          source.events = source.events.filter((x) => x.id !== d.id);
          destination.events.push(event); this.selectedTrackId = newTrackId;
        }
        if (laneRect) event.step = clamp(Math.round((e.clientX - d.grabOffset - laneRect.left) / CELL_PX), 0, TOTAL - 1);
      }
      this.render();
    });
    this.root.querySelector('#timelineInspector').addEventListener('input', (e) => this.changeInspector(e));
    this.root.querySelector('#timelineInspector').addEventListener('change', (e) => this.changeInspector(e));
    this.root.querySelector('#timelineInspector').addEventListener('click', (e) => {
      if (e.target.id === 'copyEvent' && this.selectedEventId) { this.copyEvent(); return; }
      if (e.target.id === 'deleteEvent' && this.selectedEventId) {
        this.recordUndo();
        const t = this.tracks.find((x) => x.events.some((y) => y.id === this.selectedEventId));
        if (t) t.events = t.events.filter((x) => x.id !== this.selectedEventId);
        this.selectedEventId = null; this.render();
      }
    });
  }

  get current() { return { tempo: this.tempo, tracks: this.tracks }; }
  snapshot() { return JSON.stringify({ tempo: this.tempo, tracks: this.tracks }); }
  recordUndo(state = this.snapshot()) {
    if (this.undoStack.at(-1) !== state) this.undoStack.push(state);
    if (this.undoStack.length > 80) this.undoStack.shift();
    this.redoStack.length = 0; this.updateHistoryButtons();
  }
  restore(state) {
    const data = JSON.parse(state); this.tempo = data.tempo; this.tracks = data.tracks;
    this.root.querySelector('#tempoInput').value = this.tempo;
    this.arrangements[this.scoreId] = this.tracks;
    this.selectedEventId = null; this.updateHistoryButtons(); this.render();
  }
  undo() { if (!this.undoStack.length) return; this.redoStack.push(this.snapshot()); this.restore(this.undoStack.pop()); }
  redo() { if (!this.redoStack.length) return; this.undoStack.push(this.snapshot()); this.restore(this.redoStack.pop()); }
  updateHistoryButtons() {
    const undo = this.root.querySelector('#undoEdit'), redo = this.root.querySelector('#redoEdit');
    if (undo) undo.disabled = !this.undoStack.length;
    if (redo) redo.disabled = !this.redoStack.length;
  }
  copyEvent() {
    const source = this.findEvent(this.selectedEventId); if (!source) return;
    this.recordUndo();
    const step = Math.min(TOTAL - 1, source.step + CELLS_PER_BAR);
    const clone = { ...source, id: `e${nextId++}`, step, duration: Math.min(source.duration, TOTAL - step), label: `${source.label || 'TONE'} COPY`.slice(0, 24) };
    const t = this.tracks.find((track) => track.events.includes(source)); t.events.push(clone);
    this.selectedEventId = clone.id; this.render();
  }
  track(id) { return this.tracks.find((t) => t.id === id); }
  findEvent(id) { for (const t of this.tracks) { const e = t.events.find((x) => x.id === id); if (e) return e; } return null; }
  setContext(ctx) {
    this.ctx = ctx;
    this.outputBus = ctx.createGain(); this.outputBus.gain.value = 0.25; this.outputBus.connect(ctx.destination);
    this.reverb = ctx.createConvolver(); this.reverb.buffer = impulse(ctx, 2.8, 0.7);
    this.wet = ctx.createGain(); this.wet.gain.value = 0.12;
    this.outputBus.connect(this.reverb).connect(this.wet).connect(ctx.destination);
  }
  selectScore(id, title) {
    if (!this.arrangements[id]) return;
    if (this.active) this.setActive(false, false);
    this.scoreId = id; this.tracks = this.arrangements[id]; this.tempo = id === 'mining' || id === 'mining-heavy' ? 104 : id === 'mining-rings' ? 92 : id === 'combat' ? 122 : id === 'combat-epic' ? 116 : id === 'cosmic-elegy' ? 60 : 72;
    this.root.querySelector('#tempoInput').value = this.tempo;
    this.selectedTrackId = this.tracks[0]?.id; this.selectedEventId = null; this.cursor = 0;
    this.root.classList.add('visible');
    this.root.querySelector('#timelineTitle').textContent = `${title} · parts`;
    this.render();
  }
  addEvent() {
    const t = this.track(this.selectedTrackId) || this.tracks[0]; if (!t) return;
    this.recordUndo();
    const pitch = t.id.includes('bass') ? 110 : t.id.includes('kick') ? 90 : 440;
    const item = ev(this.cursor, pitch, { duration: 2, volume: 0.5, wave: 'sine', label: 'NEW TONE' });
    t.events.push(item); this.selectedEventId = item.id; this.render();
  }
  addTrack() {
    this.recordUndo();
    const id = `extra-${Date.now()}`;
    this.tracks.push(lane(id, `Extra part ${this.tracks.filter((x) => x.id.startsWith('extra-')).length + 1}`, '#b5c3e5'));
    this.selectedTrackId = id; this.selectedEventId = null; this.render();
  }
  followComposition(bpm, startStep = 0) {
    if (!this.ctx) return;
    this.stopFollowing();
    this.following = true;
    this.followStartedAt = this.ctx.currentTime;
    this.followBpm = clamp(Number(bpm) || this.tempo, 30, 220);
    this.root.querySelector('#timelinePlay').disabled = true;
    this.followStartStep = clamp(Math.floor(startStep), 0, TOTAL - 1);
    this.cursor = this.followStartStep;
    this.renderRows();
    this.followTimer = setInterval(() => {
      if (!this.following || !this.ctx) return;
      const elapsed = this.ctx.currentTime - this.followStartedAt;
      this.updateCursor((this.followStartStep + Math.floor(elapsed / (60 / this.followBpm / 2))) % TOTAL);
    }, 25);
  }
  stopFollowing() {
    this.following = false;
    clearInterval(this.followTimer);
    this.followTimer = null;
    const playButton = this.root.querySelector('#timelinePlay');
    if (playButton) playButton.disabled = false;
  }
  changeInspector(e) {
    const item = this.findEvent(this.selectedEventId);
    if (!item) return;
    if (e.target.dataset.prop === 'frequency') item.frequency = clamp(Number(e.target.value) || 20, 20, 12000);
    if (e.target.dataset.prop === 'volume') item.volume = clamp(Number(e.target.value), 0, 1);
    if (e.target.dataset.prop === 'duration') item.duration = clamp(Math.round(Number(e.target.value) || 1), 1, TOTAL - item.step);
    if (e.target.dataset.prop === 'wave') item.wave = WAVES.includes(e.target.value) ? e.target.value : 'sine';
    if (e.target.dataset.prop === 'label') item.label = e.target.value.slice(0, 24);
    if (e.target.dataset.prop === 'attack') item.attack = clamp(Number(e.target.value), 0.001, 10);
    if (e.target.dataset.prop === 'release') item.release = clamp(Number(e.target.value), 0.01, 24);
    if (e.target.dataset.prop === 'cutoff') item.cutoff = clamp(Number(e.target.value), 80, 12000);
    if (e.target.dataset.prop === 'detune') item.detune = clamp(Number(e.target.value), -1200, 1200);
    this.renderRows();
    const value = e.target.type === 'range' ? `${Math.round(Number(e.target.value) * 100)}%` : e.target.value;
    if (e.target.nextElementSibling?.matches('output')) e.target.nextElementSibling.textContent = value;
  }
  setActive(active, resumeSource = true) {
    active = !!active;
    if (active === this.active) return;
    this.active = active;
    if (!this.ctx) { this.root.querySelector('#exportStatus').textContent = 'Choose a score to initialize audio first.'; this.active = false; return; }
    if (active) {
      this.stopFollowing();
      this.ctx.resume(); this.playStep = clamp(this.cursor, 0, TOTAL - 1); this.nextStepTime = this.ctx.currentTime + 0.05;
      this.root.querySelector('#timelinePlay').textContent = '▶ Playing timeline';
      if (this.onAuditionChange) this.onAuditionChange(true);
      this.timer = setInterval(() => this.schedule(), 25);
    } else {
      clearInterval(this.timer); this.timer = null;
      this.stopVoices(); this.renderRows();
      this.root.querySelector('#timelinePlay').textContent = '▶ Play timeline';
      if (this.onAuditionChange) this.onAuditionChange(false);
    }
  }
  schedule() {
    const stepSeconds = 60 / this.tempo / 2;
    const horizon = this.ctx.currentTime + 0.12;
    while (this.nextStepTime < horizon) {
      const step = this.playStep % TOTAL;
      this.updateCursor(step);
      for (const track of this.tracks) {
        if (track.muted) continue;
        for (const note of track.events) if (note.step === step) this.sound(track, note, this.nextStepTime, stepSeconds);
      }
      this.nextStepTime += stepSeconds; this.playStep++;
    }
  }
  updateCursor(step) {
    this.cursor = step;
    this.root.querySelectorAll('.play-cursor').forEach((marker) => { marker.style.left = `${step * CELL_PX}px`; });
    const timeline = this.root.querySelector('.timeline-scroll');
    if (!timeline) return;
    const markerX = step * CELL_PX;
    if (markerX > timeline.scrollLeft + timeline.clientWidth - CELL_PX * 2) timeline.scrollLeft = markerX - timeline.clientWidth + CELL_PX * 4;
  }
  stopVoices() {
    const now = this.ctx?.currentTime || 0;
    for (const voice of this.activeVoices) {
      try {
        voice.amp.gain.cancelScheduledValues(now);
        voice.amp.gain.setTargetAtTime(0.0001, now, 0.008);
        for (const source of voice.sources) source.stop(now + 0.04);
      } catch {}
    }
    this.activeVoices.clear();
  }
  sound(track, note, when, stepSeconds) {
    const length = Math.max(0.04, Math.min(18, note.duration * stepSeconds));
    const attack = clamp(note.attack ?? 0.012, 0.001, 10), release = clamp(note.release ?? 0.08, 0.01, 24);
    const amp = this.ctx.createGain();
    const voice = { amp, sources: [], pending: 0 };
    this.activeVoices.add(voice);
    const bus = this.ctx.createGain();
    bus.gain.value = 1;
    bus.connect(this.outputBus || this.ctx.destination);
    amp.connect(bus);
    const finish = () => { voice.pending--; if (voice.pending <= 0) { this.activeVoices.delete(voice); try { bus.disconnect(); } catch {} } };
    const addSource = (source) => { voice.pending++; voice.sources.push(source); source.onended = finish; };
    const level = clamp(note.volume * track.volume * 0.1, 0, 0.12);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(level, when + Math.min(length * 0.9, track.type === 'kick' ? Math.min(attack, 0.006) : attack));
    amp.gain.setValueAtTime(level, when + length);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + length + release);
    if (track.type === 'noise') {
      const buffer = this.ctx.createBuffer(1, Math.ceil(this.ctx.sampleRate * Math.min(length, 1)), this.ctx.sampleRate);
      const data = buffer.getChannelData(0); for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      const src = this.ctx.createBufferSource(); const filterNode = this.ctx.createBiquadFilter();
      src.buffer = buffer; filterNode.type = 'highpass'; filterNode.frequency.value = clamp(note.frequency, 100, 10000);
      src.connect(filterNode).connect(amp).connect(bus); addSource(src); src.start(when); src.stop(when + length); return;
    }
    if (track.type === 'metal') {
      const base = clamp(note.frequency, 80, 2000);
      for (const [ratio, partial, decay] of [[1, 0.034, 0.09], [2.73, 0.023, 0.13], [4.18, 0.012, 0.18]]) {
        const osc = this.ctx.createOscillator(); const partialAmp = this.ctx.createGain(); const lowpass = this.ctx.createBiquadFilter();
        const start = when + Math.random() * 0.003;
        osc.type = 'triangle'; osc.frequency.setValueAtTime(base * ratio * (0.97 + Math.random() * 0.06), start);
        lowpass.type = 'lowpass'; lowpass.frequency.value = 3600;
        partialAmp.gain.setValueAtTime(0.0001, start);
        partialAmp.gain.linearRampToValueAtTime(partial / 0.034, start + 0.003);
        partialAmp.gain.exponentialRampToValueAtTime(0.0001, start + decay);
        osc.connect(lowpass).connect(partialAmp).connect(amp); addSource(osc); osc.start(start); osc.stop(start + decay + 0.025);
      }
      return;
    }
    const osc = this.ctx.createOscillator();
    const isKick = track.type === 'kick';
    const isBass = track.id === 'bass';
    const isBody = isBass && note.label === 'BODY';
    const isLead = track.id === 'lead';
    const isPad = track.id.startsWith('pad-');
    const peak = isKick ? 0.19 * track.volume * note.volume : isBass ? (isBody ? 0.047 * note.volume / 0.34 : 0.04 * note.volume / 0.62) * track.volume : isLead ? 0.055 * track.volume * note.volume : isPad ? 0.12 * track.volume * note.volume : 0.09 * track.volume * note.volume;
    amp.gain.cancelScheduledValues(when);
    amp.gain.setValueAtTime(0.0001, when);
    const toneAttack = Math.min(length * 0.9, isKick ? 0.006 : attack);
    const holdUntil = Math.max(toneAttack, isBass ? Math.min(length, stepSeconds * 1.6) : length);
    amp.gain.linearRampToValueAtTime(peak, when + toneAttack);
    amp.gain.setValueAtTime(peak, when + holdUntil);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + holdUntil + release);
    osc.type = WAVES.includes(note.wave) ? note.wave : 'triangle';
    osc.frequency.setValueAtTime(clamp(note.frequency, 20, 12000), when);
    if (isKick) osc.frequency.exponentialRampToValueAtTime(43, when + 0.19);
    const filterNode = this.ctx.createBiquadFilter(); filterNode.type = 'lowpass'; filterNode.frequency.value = clamp(note.cutoff ?? (isBass ? (isBody ? 260 : 430) : isLead ? 2100 : isPad ? 1200 : 5200), 80, 12000);
    osc.detune.value = clamp(note.detune ?? 0, -1200, 1200);
    osc.connect(filterNode).connect(amp); addSource(osc); osc.start(when); osc.stop(when + length + release + 0.03);
    if (isKick) {
      const body = this.ctx.createOscillator(); const bodyAmp = this.ctx.createGain();
      body.type = 'triangle'; body.frequency.setValueAtTime(82, when);
      bodyAmp.gain.setValueAtTime(0.0001, when); bodyAmp.gain.linearRampToValueAtTime(0.045 * track.volume * note.volume, when + 0.006); bodyAmp.gain.exponentialRampToValueAtTime(0.0001, when + 0.13);
      body.connect(bodyAmp).connect(amp); addSource(body); body.start(when); body.stop(when + 0.16);
    }
  }
  render() { this.renderLabels(); this.renderRuler(); this.renderRows(); this.renderInspector(); }
  renderLabels() {
    const labels = this.root.querySelector('#timelineLabels');
    labels.innerHTML = `<div class="track-head">PART / LEVEL</div>` + this.tracks.map((t) => `<div class="track-label ${t.muted ? 'muted' : ''}" data-track-id="${t.id}"><div class="track-name"><i style="background:${t.color}"></i><span>${esc(t.name)}</span><button type="button" data-track-action="mute" aria-label="${t.muted ? 'Unmute' : 'Mute'} ${esc(t.name)}">${t.muted ? 'M' : '◖'}</button></div><label class="track-gain">VOL <input type="range" min="0" max="1" step="0.01" value="${t.volume}" data-volume="${t.id}"><output>${Math.round(t.volume * 100)}%</output></label></div>`).join('');
  }
  renderRuler() {
    const ruler = this.root.querySelector('#timelineRuler');
    ruler.innerHTML = `<div class="bar-ruler">${Array.from({ length: BARS }, (_, i) => `<span>BAR ${String(i + 1).padStart(2, '0')}</span>`).join('')}</div><div class="beat-ruler">${Array.from({ length: TOTAL }, (_, i) => `<span class="${i % 8 === 0 ? 'bar-start' : i % 2 === 0 ? 'beat-start' : ''}">${i % 2 === 0 ? ((i % 8) / 2) + 1 : '·'}</span>`).join('')}</div>`;
  }
  renderRows() {
    const rows = this.root.querySelector('#timelineRows');
    rows.innerHTML = this.tracks.map((t) => `<div class="timeline-lane ${t.muted ? 'muted' : ''}" data-lane-id="${t.id}" style="--lane-color:${t.color}">${t.events.slice().sort((a, b) => a.step - b.step).map((item) => `<button type="button" class="clip ${item.id === this.selectedEventId ? 'selected' : ''}" data-event-id="${item.id}" style="left:${item.step * CELL_PX + 1}px;width:${Math.max(1, item.duration) * CELL_PX - 3}px" title="${esc(item.label || t.name)} · ${item.frequency} Hz · step ${item.step + 1}"><span>${esc(item.label || `${Math.round(item.frequency)} Hz`)}</span><i class="resize-grip" aria-hidden="true"></i></button>`).join('')}${this.cursor >= 0 ? `<i class="play-cursor" style="left:${this.cursor * CELL_PX}px"></i>` : ''}</div>`).join('');
  }
  renderInspector() {
    const root = this.root.querySelector('#timelineInspector');
    const item = this.findEvent(this.selectedEventId);
    if (!item) { root.innerHTML = `<strong>${this.track(this.selectedTrackId)?.name || 'No part selected'}</strong><span>Click a block to edit its tone, or click a grid cell and use “Add tone”.</span><button type="button" id="deleteEvent" disabled>Delete tone</button>`; return; }
    const track = this.track(this.selectedTrackId);
    const defaultCutoff = track?.id === 'bass' ? (item.label === 'HULL' || item.label === 'BODY' ? 260 : 430) : track?.id === 'lead' ? 2100 : track?.id.startsWith('pad-') ? 1200 : 5200;
    root.innerHTML = `<strong>Selected tone · ${esc(track?.name || '')}</strong><label>LABEL<input data-prop="label" value="${esc(item.label)}" maxlength="24"></label><label>WAVEFORM<select data-prop="wave">${WAVES.map((w) => `<option ${item.wave === w ? 'selected' : ''}>${w}</option>`).join('')}</select></label><label>PITCH<input type="number" min="20" max="12000" step="1" data-prop="frequency" value="${Math.round(item.frequency)}"> Hz</label><label>LENGTH<input type="number" min="1" max="128" data-prop="duration" value="${item.duration}"> grid steps</label><label>LEVEL<input type="range" min="0" max="1" step="0.01" data-prop="volume" value="${item.volume}"><output>${Math.round(item.volume * 100)}%</output></label><label>ATTACK<input type="number" min="0.001" max="10" step="0.01" data-prop="attack" value="${item.attack ?? 0.012}"> sec</label><label>RELEASE<input type="number" min="0.01" max="24" step="0.01" data-prop="release" value="${item.release ?? 0.08}"> sec</label><label>FILTER CUTOFF<input type="number" min="80" max="12000" step="10" data-prop="cutoff" value="${item.cutoff ?? defaultCutoff}"> Hz</label><label>DETUNE<input type="number" min="-1200" max="1200" step="1" data-prop="detune" value="${item.detune ?? 0}"> cents</label><button type="button" id="copyEvent" class="quiet">Copy tone</button><button type="button" id="deleteEvent" class="quiet">Delete tone</button>`;
  }
  exportData() { return { format: 'space-wanderer-arrangement-v1', score: this.scoreId, title: this.root.querySelector('#timelineTitle').textContent, tempo: this.tempo, bars: BARS, grid: '8 eighth-note steps per bar', tracks: this.tracks.map((t) => ({ ...t, events: t.events.map((x) => ({ ...x })) })) }; }
  export() {
    const json = JSON.stringify(this.exportData(), null, 2); const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `${this.scoreId}-arrangement.json`; a.click(); URL.revokeObjectURL(url);
    this.root.querySelector('#exportStatus').textContent = 'Arrangement downloaded.';
  }
  async copy() {
    try { await navigator.clipboard.writeText(JSON.stringify(this.exportData(), null, 2)); this.root.querySelector('#exportStatus').textContent = 'Arrangement copied as JSON.'; }
    catch { this.root.querySelector('#exportStatus').textContent = 'Clipboard unavailable; use Export JSON.'; }
  }
}

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
