// The score generator's planner: a seed and some settings in, an arrangement plan out (pure data, JSON-serializable, the
// same plan for the same seed and settings on every machine). GeneratedScore (score.js) plays a plan; a preset is only
// { name, seed, settings } and its plan is generated again from that.
//
// WHAT THE SETTINGS DO (all five axes run 0..1; the name is the right-hand end):
//   tense   calm -> tense.   Harmony: calm builds open, consonant chords (triads, suspended seconds and fourths, an added
//                            ninth) and walks to chords that settle; tense builds sevenths with the flat ninths the mode
//                            gives, a cluster, tritones from diminished chords, leans on the leading note and the flat
//                            second, and hangs on chords that do not resolve. Rhythm: the notes come faster (melody, arpeggio,
//                            hats move from long values to sixteenths), chords change every bar, chromatic neighbor notes
//                            appear in the melody. Tempo: the tempo range is read from its low end (calm) to its high end.
//                            Melody leaps grow wider. A darker mode is more likely.
//   cold    warm -> cold.    Timbre: warm is detuned saws and triangles under a low filter; cold swaps them for hollow
//                            square and glassy partials with a higher resonance, and a thinner low-mid. Mode: warm leans to
//                            lydian, ionian and mixolydian, cold to aeolian, harmonic minor and phrygian. Chords: cold
//                            leaves the third out now and then (hollow fifths). Percussion: warm adds shakers, cold ticks.
//   dense   sparse -> dense. How many layers play in each section (arpeggio, counter-line, bells, kit pieces appear one by
//                            one as it rises), how often the melody rests, how busy the hats and the bass are.
//   bright  dark -> bright.  Every filter's cutoff (from 0.45x to 2.2x), the melody's register (up to 8 semitones higher),
//                            the hats' and bells' brightness, the sparkle layer of high bells, and a brighter mode.
//   vast    grounded -> vast. Note lengths (melody, arpeggio and bass notes run 0.8x to 2.4x as long), the room (1.8 to 8 s)
//                            and how much of it is heard (wet 0.1 to 0.42), the echo, the pad's register and spread, a slow
//                            harmonic rhythm (a chord every two bars, or four), and a longer attack on the pads.
// drive: drone (long notes, toms and risers instead of a kit), pulse (a steady bass and a four-on-the-floor or half-time kit),
//   groove (syncopated bass, kick and snare patterns, ghost notes and a little swing).
//
// FORM: sections (2..8, with a name each: A, B, C, A2 ...) of `barsPerSection` bars, 4/4, 16 steps a bar. The roles (intro,
//   lift, peak, return, bridge, outro) set each one's dynamics and which layers play: the piece builds from a quiet intro
//   to a peak and comes back down so the last section leads into the first with the same pad underneath (the pad's
//   last chord is picked so it resolves into the first chord, the loop's seam is a chord change like any other). The
//   progression, melody motif, bass and drum patterns vary by section; the returns bring the first motif back, varied.
//
// LOUDNESS: planLoudness() gives each plan a gain from its density and layer count, so every piece sits near the music
//   target; see the numbers in the README and tests/score-generator.test.mjs.
import { rngFor, clamp, lerp, pick, pickWeighted } from './rng.js';
import { MODES, MODE_NAMES, NOTE_NAMES, keyPc, degreeSemi, buildChord, chordName, voiceChord, dissonanceOf } from './theory.js';

export const GEN_VERSION = 1;
export const STEPS_PER_BAR = 16;
export const DRIVES = ['drone', 'pulse', 'groove'];
export const AXES = ['tense', 'cold', 'dense', 'bright', 'vast'];
export const PALETTE_KEYS = ['pads', 'plucked', 'bells', 'strings', 'percussion'];
export const DEFAULT_SETTINGS = Object.freeze({
  tense: 0.3, cold: 0.35, dense: 0.5, bright: 0.5, vast: 0.5,
  drive: 'pulse', tempo: [70, 110], key: 'seed', scale: 'seed',
  palette: { pads: 0.9, plucked: 0.7, bells: 0.6, strings: 0.6, percussion: 0.7 },
  barsPerSection: 8, sections: 4,
});

/** Settings with every missing or out-of-range value filled in. */
export function normalizeSettings(s = {}) {
  const d = DEFAULT_SETTINGS, o = { ...d, palette: { ...d.palette } };
  for (const k of AXES) o[k] = clamp(Number.isFinite(+s[k]) && s[k] !== null && s[k] !== undefined ? +s[k] : d[k]);
  o.drive = DRIVES.includes(s.drive) ? s.drive : d.drive;
  let [lo, hi] = Array.isArray(s.tempo) ? s.tempo.map(Number) : d.tempo;
  if (!(lo > 0) || !(hi > 0)) [lo, hi] = d.tempo;
  lo = clamp(Math.round(lo), 40, 200); hi = clamp(Math.round(hi), 40, 200);
  o.tempo = lo <= hi ? [lo, hi] : [hi, lo];
  o.key = s.key && NOTE_NAMES.includes(s.key) ? s.key : 'seed';
  o.scale = s.scale && MODES[s.scale] ? s.scale : 'seed';
  for (const k of PALETTE_KEYS) { const v = s.palette?.[k]; o.palette[k] = clamp(Number.isFinite(+v) && v !== null && v !== undefined ? +v : d.palette[k]); }
  o.barsPerSection = clamp(Math.round(+s.barsPerSection || d.barsPerSection), 2, 32);
  o.sections = clamp(Math.round(+s.sections || d.sections), 2, 8);
  return o;
}

const ROLES = {
  2: ['intro', 'peak'], 3: ['intro', 'peak', 'return'], 4: ['intro', 'lift', 'peak', 'return'], 5: ['intro', 'lift', 'peak', 'bridge', 'return'],
  6: ['intro', 'lift', 'return', 'peak', 'bridge', 'outro'], 7: ['intro', 'lift', 'return', 'peak', 'bridge', 'lift', 'outro'],
  8: ['intro', 'lift', 'return', 'peak', 'bridge', 'lift', 'peak', 'outro'],
};
// the dynamics 0..1 and the layer levels of a role (before the density and the palette scale them)
const DYN = { intro: 0.4, lift: 0.66, peak: 1, return: 0.56, bridge: 0.3, outro: 0.42 };
const BASE = {
  intro: { pad: 0.9, bass: 0.55, arp: 0.2, melody: 0.55, strings: 0.3, bells: 0.4, kick: 0.3, snare: 0, hat: 0.25, perc: 0.3 },
  lift: { pad: 0.9, bass: 0.8, arp: 0.65, melody: 0.8, strings: 0.55, bells: 0.5, kick: 0.7, snare: 0.5, hat: 0.6, perc: 0.55 },
  peak: { pad: 1, bass: 1, arp: 0.85, melody: 0.95, strings: 0.9, bells: 0.7, kick: 0.95, snare: 0.9, hat: 0.9, perc: 0.8 },
  return: { pad: 0.9, bass: 0.7, arp: 0.5, melody: 0.7, strings: 0.45, bells: 0.55, kick: 0.5, snare: 0.35, hat: 0.4, perc: 0.4 },
  bridge: { pad: 1, bass: 0.35, arp: 0.3, melody: 0.4, strings: 0.6, bells: 0.65, kick: 0, snare: 0, hat: 0, perc: 0.35 },
  outro: { pad: 0.9, bass: 0.5, arp: 0.25, melody: 0.45, strings: 0.35, bells: 0.5, kick: 0.25, snare: 0, hat: 0.2, perc: 0.3 },
};
// how much each layer adds to the loudness (see planLoudness)
const LAYER_WEIGHT = { pad: 1, bass: 0.9, arp: 0.45, melody: 0.55, strings: 0.5, bells: 0.2, kick: 0.8, snare: 0.35, hat: 0.12, perc: 0.3 };

const NEXT = {
  0: [[3, 3], [4, 2], [5, 3], [6, 1], [2, 2], [1, 1]], 1: [[4, 3], [6, 2], [3, 2], [0, 1]], 2: [[5, 3], [3, 3], [1, 1], [0, 1]],
  3: [[0, 3], [4, 3], [6, 2], [1, 2], [5, 1]], 4: [[0, 4], [5, 3], [2, 1], [3, 1]], 5: [[3, 3], [1, 2], [4, 2], [2, 1], [0, 1]], 6: [[0, 3], [2, 2], [5, 2]],
};
const walkNext = (r, from, tense, avoid) => pickWeighted(r, NEXT[from].filter(([d]) => d !== avoid).map(([d, w]) => [d,
  w * (d === 6 ? 1 + 3 * tense : d === 1 ? 1 + 2 * tense : (d === 3 || d === 5) ? 1.6 - tense : d === 0 && from === 4 ? 1 - 0.6 * tense : 1)]));

const rhythmRate = (S) => 0.55 * S.dense + 0.45 * S.tense; // how fast the notes move

function chooseMode(S, r) {
  if (S.scale !== 'seed') return S.scale;
  const target = (0.5 - S.cold) * 5 + (S.bright - 0.5) * 2 - (S.tense - 0.5) * 1.6;
  return pickWeighted(r, MODE_NAMES.map((m) => [m, Math.exp(-((MODES[m].color - target) ** 2) / 1.5)]));
}

/** The plan for a seed and settings. */
export function generatePlan(seed, settings = {}) {
  const S = normalizeSettings(settings);
  const R = (label) => rngFor(seed, label);
  const rm = R('form');
  const mode = chooseMode(S, R('mode'));
  const intervals = MODES[mode].intervals;
  const pc = S.key === 'seed' ? pick(R('key'), [2, 4, 5, 7, 9, 0, 3, 10, 11, 1]) : keyPc(S.key);
  const t = clamp(0.45 * S.tense + 0.3 * S.dense + 0.25 * R('tempo')());
  const bpm = Math.round(lerp(S.tempo[0], S.tempo[1], t));
  const stepSec = 60 / bpm / 4, barSec = stepSec * STEPS_PER_BAR;
  const n = S.sections, roles = ROLES[n], bars = S.barsPerSection;
  const rate = rhythmRate(S);
  const durMul = lerp(0.8, 2.4, S.vast);

  // sections and their progressions
  const secs = [];
  let letterCount = {};
  roles.forEach((role, i) => {
    const letter = 'ABCDEFGH'[Math.min(i, 7)];
    const base = role === 'return' || role === 'outro' ? 'A' : letter;
    letterCount[base] = (letterCount[base] || 0) + 1;
    secs.push({ id: letterCount[base] > 1 ? `${base}${letterCount[base]}` : base, role, startBar: i * bars, bars, dyn: DYN[role] });
  });
  const hrScore = 0.5 * S.vast + 0.3 * (1 - S.tense) + 0.2 * (1 - S.dense);
  const hr = hrScore > 0.8 && bars % 8 === 0 && bars >= 16 ? 4 : hrScore > 0.5 && bars % 2 === 0 ? 2 : 1;
  const rp = R('harmony');
  const progsCache = []; // each section's chord degrees; a return plays the first section's with a new ending
  secs.forEach((sec, i) => {
    const intro = i > 0 && (sec.role === 'return' || sec.role === 'outro');
    const last = i === n - 1, count = Math.max(1, Math.floor(bars / hr));
    let degs;
    if (intro) {
      degs = progsCache[0].slice();
      degs[count - 1] = pick(rp, last ? [3, 4, 6, 5] : [3, 4, 5]);
      if (count > 3 && rp() < 0.6) degs[count - 2] = walkNext(rp, degs[count - 3], S.tense, degs[count - 1]);
    } else {
      let d = i === 0 ? 0 : pick(rp, sec.role === 'bridge' ? [5, 2, 1] : sec.role === 'peak' ? [3, 5, 4] : [5, 3, 1, 4]);
      degs = [d];
      for (let k = 1; k < count; k++) { d = walkNext(rp, d, S.tense, d); degs.push(d); }
      if (i === 0 || last) degs[count - 1] = pick(rp, last ? [3, 4, 6, 5] : [4, 3, 5]);
      else if (S.tense > 0.55 && rp() < S.tense) degs[count - 1] = pick(rp, [4, 6, 1]);
    }
    progsCache.push(degs);
  });
  // chords: the same degree is the same chord inside a section family (a return plays the first section's chords)
  const rc = R('chords'), chordFor = new Map();
  const flat = [];
  secs.forEach((sec, i) => {
    sec.chords = progsCache[i].map((degree, k) => {
      const key = `${sec.role === 'return' || sec.role === 'outro' ? 'A' : sec.id}:${k}:${degree}`;
      if (!chordFor.has(key)) chordFor.set(key, buildChord(intervals, degree, rc, S));
      const tones = chordFor.get(key), count = progsCache[i].length;
      const len = k === count - 1 ? bars - hr * (count - 1) : hr;
      const c = { bar: sec.startBar + k * hr, bars: len, s: (sec.startBar + k * hr) * STEPS_PER_BAR, steps: len * STEPS_PER_BAR, degree, tones, name: chordName(pc, tones) };
      flat.push(c);
      return c;
    });
  });
  // voice leading, round the loop: the first chord is voiced against the last
  const lo = 50 + Math.round(3 * S.vast + 2 * (S.bright - 0.5)), hi = lo + 17 + Math.round(6 * S.vast);
  const center = [lo + 3, lo + 8, lo + 12];
  let prev = center;
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < flat.length; i++) { flat[i].voicing = voiceChord(pc, flat[i].tones, i === 0 && pass === 1 ? flat[flat.length - 1].voicing : prev, lo, hi, 1 - S.tense); prev = flat[i].voicing; }
  for (const c of flat) c.bass = 28 + ((pc + c.tones[0] - 28) % 12 + 12) % 12;
  const chordAtBar = (bar) => flat.find((c) => bar >= c.bar && bar < c.bar + c.bars) || flat[flat.length - 1];

  // layers: the role's levels, scaled by the density and the palette, off under a floor
  const P = S.palette, drum = S.drive === 'drone' ? 0 : 1;
  const palMul = { pad: 0.25 + 0.75 * P.pads, bass: 1, arp: P.plucked, melody: Math.max(P.plucked, P.bells, P.strings), strings: P.strings, bells: P.bells,
    kick: P.percussion * drum, snare: P.percussion * drum, hat: P.percussion * drum, perc: P.percussion };
  for (const sec of secs) {
    sec.layers = {};
    for (const k of Object.keys(BASE[sec.role])) {
      let l = BASE[sec.role][k] * lerp(0.55, 1.45, S.dense) * palMul[k];
      if (k === 'snare' && S.drive === 'pulse') l *= 0.8;
      l = clamp(l);
      sec.layers[k] = l < 0.17 ? 0 : Math.round(l * 100) / 100;
    }
  }

  // the events
  const ev = { melody: [], bass: [], arp: [], strings: [], bells: [], drums: [], fx: [] };
  const mr = R('melody');
  const motifA = makeMotif(mr, S, rate, 16), motifB = makeMotif(mr, S, rate, 16);
  const timbres = [['pluck', P.plucked], ['bell', P.bells], ['string', P.strings]];
  const tA = pickWeighted(mr, timbres.map(([k, w]) => [k, w + 0.001])), tB = pickWeighted(mr, timbres.filter(([k]) => k !== tA).map(([k, w]) => [k, w + 0.001]));
  const keyMidi = 36 + pc;
  const absMidi = (deg) => keyMidi + degreeSemi(intervals, deg);
  const loM = 62 + Math.round(8 * (S.bright - 0.5)), span = 17;
  const fit = (m, extra = 0) => { const low = loM + extra; while (m > low + span) m -= 12; while (m < low) m += 12; return m; };

  secs.forEach((sec, si) => {
    const L = sec.layers, s0 = sec.startBar * STEPS_PER_BAR, end = s0 + bars * STEPS_PER_BAR;
    const nextDyn = secs[(si + 1) % n].dyn, rising = nextDyn > sec.dyn + 0.1;
    // melody: two-bar units. Intro/return use motif A, lift/bridge motif B, peak both with the higher register.
    if (L.melody > 0) {
      const motif = sec.role === 'lift' || sec.role === 'bridge' ? motifB : motifA, tim = sec.role === 'lift' || sec.role === 'bridge' ? tB : tA;
      const peak = sec.role === 'peak' ? 5 : 0;
      for (let u = 0; u < Math.floor(bars / 2); u++) {
        const ub = sec.startBar + u * 2;
        if (mr() > 0.4 + 0.6 * L.melody && !(u === Math.floor(bars / 2) - 1)) continue; // rests: sparse pieces leave some units empty
        if (si === 0 && u === 0 && S.dense < 0.6) continue; // the piece opens on the pad alone
        // a two-bar unit is a statement and an answer: the motif, then a sequence of it, an inversion, a shifted or a closing one
        const plans = (S.vast > 0.6 && u % 2 === 0) ? [['aug']] : UNIT_PLANS[(u + si) % UNIT_PLANS.length];
        const two = plans.length > 1 && (u % 2 === 1 || L.melody > 0.7 || S.dense > 0.5);
        for (let k = 0; k < (two ? 2 : 1); k++) {
          const m = transform(motif, plans[k], mr, S, motif === motifA ? motifB : motifA), bar = ub + k, c = chordAtBar(bar), stepBase = bar * STEPS_PER_BAR;
          const set = chordDegreeSet(c, intervals);
          const rootDeg = c.degree + 7 * 2 + (k === 1 ? pick(mr, [0, 2, -2]) : 0);
          for (const nt of m.notes) {
            if (nt.deg === null) continue;
            let deg = rootDeg + nt.deg;
            const strong = nt.s % 8 === 0 || nt.d >= 4;
            if (strong && !(S.tense > 0.5 && mr() < (S.tense - 0.4) * 0.5)) deg = snapDegree(deg, set);
            if (plans[k] === 'tail' && nt === m.notes[m.notes.length - 1]) deg = snapDegree(c.degree + 14, set);
            let midi = fit(absMidi(deg), peak);
            if (nt.chrom && !strong) midi += nt.chrom;
            const st = stepBase + nt.s;
            if (st >= end) continue;
            ev.melody.push({ s: st, d: Math.max(1, Math.round(nt.d * durMul * (tim === 'string' ? 1 : 0.8))), n: midi, v: round2(0.62 + 0.3 * sec.dyn + (strong ? 0.08 : 0)), t: tim, sec: si });
          }
        }
      }
    }
    // bass
    if (L.bass > 0) genBass(sec, si, ev.bass, S, R(`bass${si}`), chordAtBar, durMul, intervals, pc, rate);
    // the pad is played from the chords; the strings double its top note high, one long note a chord
    if (L.strings > 0) for (const c of flat) if (c.bar >= sec.startBar && c.bar < sec.startBar + bars) {
      const top = c.voicing[c.voicing.length - 1], n1 = top + 12 <= 96 ? top + 12 : top;
      ev.strings.push({ s: c.s, d: c.steps, n: n1, v: round2(0.5 + 0.3 * L.strings), sec: si });
      if (L.strings > 0.7 && c.voicing.length > 2) ev.strings.push({ s: c.s, d: c.steps, n: c.voicing[1] + 12, v: round2(0.4 + 0.2 * L.strings), sec: si });
    }
    // arpeggio
    if (L.arp > 0) {
      const ra = R(`arp${si}`), fast = rate > 0.62 || (rate > 0.5 && sec.role === 'peak'), g = fast ? 1 : rate > 0.3 ? 2 : 4;
      const pat = pick(ra, [[0, 1, 2, 1], [0, 2, 1, 3], [0, 1, 2, 3, 2, 1], [2, 0, 1, 0]]);
      for (let bar = sec.startBar; bar < sec.startBar + bars; bar++) {
        if ((bar - sec.startBar) % 4 === 3 && ra() < 0.5) continue; // a bar of air every four
        const c = chordAtBar(bar), tones = c.voicing.map((m) => m + 12 * (S.bright > 0.5 ? 2 : 1));
        for (let st = 0, i = 0; st < STEPS_PER_BAR; st += g, i++) {
          if (ra() < 0.12 * (1 - S.dense)) continue;
          ev.arp.push({ s: bar * STEPS_PER_BAR + st, d: Math.max(1, Math.round(g * durMul * 0.9)), n: tones[pat[i % pat.length] % tones.length], v: round2((st % 4 === 0 ? 0.62 : 0.44) * (0.5 + 0.5 * L.arp)), sec: si });
        }
      }
    }
    // bells: chord tones, off the beat, more when bright
    if (L.bells > 0) {
      const rb = R(`bells${si}`);
      for (let bar = sec.startBar; bar < sec.startBar + bars; bar++) {
        const c = chordAtBar(bar), count = Math.round(L.bells * (1 + 2.2 * S.bright) * (0.4 + rb()));
        for (let k = 0; k < count; k++) ev.bells.push({ s: bar * STEPS_PER_BAR + pick(rb, [3, 6, 7, 10, 11, 14]), d: 8, n: pick(rb, c.voicing) + 12 * (S.bright > 0.45 ? 2 : 1), v: round2(0.4 + 0.3 * rb()), sec: si });
      }
    }
    // the kit
    genDrums(sec, si, ev.drums, S, R(`drums${si}`), rate, chordAtBar, rising, si === n - 1);
    // fx: a riser into a louder section, an impact on its first beat
    if (nextDyn > sec.dyn + 0.1 && sec.bars >= 2) ev.fx.push({ s: end - Math.min(bars, 2) * STEPS_PER_BAR, k: 'riser', d: Math.min(bars, 2) * STEPS_PER_BAR, v: round2(0.4 + 0.5 * nextDyn), sec: si });
    if (si > 0 && sec.dyn > secs[si - 1].dyn + 0.1) ev.fx.push({ s: s0, k: 'crash', d: 16, v: round2(0.5 + 0.4 * sec.dyn), sec: si }, { s: s0, k: 'boom', d: 16, v: round2(0.5 + 0.4 * sec.dyn), sec: si });
  });
  for (const k of Object.keys(ev)) ev[k].sort((a, b) => a.s - b.s);

  // space and timbre
  const space = { room: round2(lerp(1.8, 8, S.vast)), damp: round2(lerp(0.5, 0.9, 1 - S.bright)), wet: round2(lerp(0.1, 0.42, S.vast)), echoBeats: S.vast > 0.5 ? 0.75 : 0.5, echoFeedback: round2(lerp(0.2, 0.5, S.vast)), echoWet: round2(lerp(0.1, 0.34, S.vast)) };
  const timbre = { cold: S.cold, cutoffMul: round2(0.45 * (2.2 / 0.45) ** S.bright), padAttack: round2(lerp(0.5, 2.6, S.vast) * clamp(60 / bpm * 1.1, 0.7, 1.4)), q: round2(lerp(0.6, 2.2, S.cold)), swing: S.drive === 'groove' ? round2(0.05 + 0.06 * (1 - S.tense)) : 0 };

  const loopBars = n * bars, loopSteps = loopBars * STEPS_PER_BAR;
  const plan = {
    v: GEN_VERSION, seed, settings: S,
    key: { pc, name: NOTE_NAMES[pc], mode, intervals }, bpm, stepSec: round6(stepSec), barSec: round6(barSec), hr,
    sections: secs.map((s) => ({ id: s.id, role: s.role, startBar: s.startBar, bars: s.bars, dyn: s.dyn, layers: s.layers, chords: s.chords.map((c) => c.name) })),
    chords: flat, events: ev, space, timbre,
    loopBars, loopSteps, loopSeconds: round6(loopBars * barSec),
  };
  plan.stats = planStats(plan);
  plan.level = planLoudness(plan);
  return plan;
}

const round2 = (x) => Math.round(x * 100) / 100;
const round6 = (x) => Math.round(x * 1e6) / 1e6;

// ─── melody ───
function chordDegreeSet(c, intervals) {
  // the degrees (mod 7) a chord's tones sit on
  const set = new Set();
  for (const t of c.tones) { const i = intervals.findIndex((v) => v === ((t % 12) + 12) % 12); if (i >= 0) set.add(i); }
  return set;
}
function snapDegree(deg, set) {
  for (let k = 0; k < 4; k++) for (const sgn of [1, -1]) { const d = deg + sgn * k; if (set.has(((d % 7) + 7) % 7)) return d; }
  return deg;
}
/** A motif: notes { s (step), d (steps long), deg (scale steps from the anchor, or null for a rest), chrom }, `span` steps long. */
function makeMotif(r, S, rate, span) {
  const pool = rate < 0.35 ? [4, 4, 6, 8] : rate < 0.65 ? [2, 2, 4, 4, 6] : [1, 2, 2, 2, 3, 4];
  const notes = [];
  let s = r() < 0.5 ? 0 : 2, deg = pick(r, [0, 2, 4]);
  const leap = lerp(1, 3.4, S.tense);
  while (s < span - 1) {
    const d = Math.min(pick(r, pool), span - s);
    const rest = notes.length > 0 && r() < 0.14 * (1 - S.dense * 0.5);
    notes.push({ s, d, deg: rest ? null : deg, chrom: !rest && S.tense > 0.45 && d <= 2 && r() < (S.tense - 0.35) * 0.5 ? (r() < 0.5 ? 1 : -1) : 0 });
    const move = Math.round((r() * 2 - 1) * leap + (r() < 0.25 ? (deg > 4 ? -1 : 1) : 0));
    deg = clamp(deg + move, -2, 7);
    s += d;
  }
  return { span, notes };
}
const UNIT_PLANS = [['orig', 'seq'], ['alt', 'inv'], ['shift', 'seq'], ['orig', 'tail'], ['alt', 'seq']];
function transform(m, kind, r, S, other) {
  // 'alt': this motif's pitches in the other motif's rhythm
  if (kind === 'alt' && other) return { span: other.span, notes: other.notes.map((n, i) => ({ ...n, deg: n.deg === null ? null : m.notes[i % m.notes.length].deg ?? 0 })) };
  const copy = (f) => ({ span: m.span, notes: m.notes.map(f) });
  if (kind === 'seq') { const sh = pick(r, [1, 2, -1]); return copy((n) => ({ ...n, deg: n.deg === null ? null : n.deg + sh })); }
  if (kind === 'aug') return { span: m.span * 2, notes: m.notes.map((n) => ({ ...n, s: n.s * 2, d: n.d * 2 })) };
  if (kind === 'shift') return { span: m.span, notes: m.notes.map((n) => ({ ...n, s: n.s + 2 })).filter((n) => n.s < m.span) };
  if (kind === 'inv') return copy((n) => ({ ...n, deg: n.deg === null ? null : 4 - n.deg }));
  if (kind === 'tail') { const out = copy((n) => ({ ...n })); const last = out.notes[out.notes.length - 1]; last.deg = 0; last.d = Math.min(8, m.span - last.s + 4); return { span: m.span, notes: out.notes.slice(0, Math.max(2, Math.ceil(out.notes.length * 0.8))) }; }
  return copy((n) => ({ ...n }));
}

// ─── bass ───
const PULSES = [[0, 0, 12, 0, 0, 0, 7, 0], [0, 0, 0, 12, 0, 0, 0, 7], [0, 7, 0, 12, 0, 7, 0, 10], [0, 0, 7, 0, 12, 0, 7, 0]];
const GROOVES = [
  [0, null, null, 0, null, null, 0, null, 0, null, 12, null, 7, null, 10, null],
  [0, null, 0, null, null, 7, null, null, 0, null, null, 0, null, 12, null, 7],
  [0, null, null, null, 0, null, 12, null, null, 0, null, 7, null, null, 10, 12],
  [0, 0, null, null, null, 0, null, 7, 0, null, null, null, 12, null, 7, null],
];
function genBass(sec, si, out, S, r, chordAtBar, durMul, intervals, pc, rate) {
  const L = sec.layers.bass, drive = S.drive, groove = pick(r, GROOVES), pulse = pick(r, PULSES), pulse2 = pick(r, PULSES);
  for (let bar = sec.startBar; bar < sec.startBar + sec.bars; bar++) {
    const c = chordAtBar(bar), nextC = chordAtBar(bar + 1), s0 = bar * STEPS_PER_BAR, first = bar === c.bar, lastOfChord = bar === c.bar + c.bars - 1;
    if (drive === 'drone') {
      if (first) out.push({ s: c.s, d: Math.round(c.steps * 0.98), n: c.bass, v: round2(0.55 + 0.3 * L), sec: si });
      if (bar === c.bar + Math.floor(c.bars / 2) && c.bars > 1 && L > 0.6 && S.vast > 0.35) out.push({ s: s0, d: Math.round(c.steps / 2 * 0.95), n: c.bass + 7, v: round2(0.4 * L), sec: si });
    } else if (drive === 'pulse') {
      const pat = (bar - sec.startBar) % 4 === 3 ? pulse2 : pulse;
      for (let st = 0; st < STEPS_PER_BAR; st += 2) {
        if (L < 0.5 && st % 4 === 2) continue;
        let n = c.bass + (L > 0.6 || st % 4 === 0 ? pat[st / 2] : 0);
        if (st === 14 && lastOfChord) n = approach(nextC, c, intervals);
        out.push({ s: s0 + st, d: Math.max(1, Math.round(1.7 * (st % 4 ? 0.75 : 1) * Math.min(durMul, 1.6))), n, v: round2((st % 4 === 0 ? 0.7 : 0.5) * (0.6 + 0.4 * L)), sec: si });
      }
    } else {
      for (let st = 0; st < STEPS_PER_BAR; st++) {
        const g = groove[st];
        if (g === null) continue;
        if (st > 9 && L < 0.6 && r() < 0.5) continue;
        let n = c.bass + g;
        if (st >= 14 && lastOfChord && g !== null) n = approach(nextC, c, intervals);
        out.push({ s: s0 + st, d: Math.max(1, Math.round((st % 4 === 0 ? 2.2 : 1.3) * Math.min(durMul, 1.8))), n, v: round2((st % 8 === 0 ? 0.78 : 0.55) * (0.6 + 0.4 * L)), sec: si });
      }
    }
  }
}
const approach = (to, from, intervals) => { const m = to.bass; return m > from.bass ? m - 1 : m < from.bass ? m + 1 : m + 7; };

// ─── drums ───
const KICKS = [[0, 6, 10], [0, 3, 10, 13], [0, 7, 8, 14], [0, 10, 11]];
function genDrums(sec, si, out, S, r, rate, chordAtBar, rising, lastSection) {
  const L = sec.layers, drive = S.drive;
  const kickPat = drive === 'groove' ? pick(r, KICKS) : (L.kick > 0.6 && S.dense > 0.4 ? [0, 4, 8, 12] : [0, 8]);
  const hat16 = rate > 0.55;
  const add = (s, k, v, extra = {}) => out.push({ s, k, v: round2(v), sec: si, ...extra });
  for (let b = 0; b < sec.bars; b++) {
    const bar = sec.startBar + b, s0 = bar * STEPS_PER_BAR, endBar = b === sec.bars - 1, phraseEnd = b % 4 === 3;
    const c = chordAtBar(bar);
    if (drive === 'drone') {
      // toms where the chord changes, a rolling run into a louder section
      if (L.perc > 0 && bar === c.bar) add(s0, 'tom', 0.55 + 0.3 * L.perc, { p: 0 });
      if (L.perc > 0.45 && bar === c.bar + Math.floor(c.bars / 2) && c.bars > 1) add(s0, 'tom', 0.4, { p: 1 });
      if (L.perc > 0.3 && endBar && rising) for (let k = 0; k < 4; k++) add(s0 + 8 + k * 2, 'tom', 0.4 + 0.12 * k, { p: k % 2 });
      if (L.hat > 0) for (let st = 2; st < 16; st += 4) if (r() < 0.6 * L.hat) add(s0 + st, 'hat', 0.18 * L.hat);
      continue;
    }
    if (L.kick > 0 && !(endBar && sec.role === 'bridge')) {
      for (const st of kickPat) if (!(endBar && lastSection && st > 10)) add(s0 + st, 'kick', (st === 0 ? 0.85 : 0.6) * (0.6 + 0.4 * L.kick));
      if (drive === 'groove' && L.kick > 0.8 && phraseEnd && r() < 0.6) add(s0 + 15, 'kick', 0.45);
    }
    if (L.snare > 0) {
      const sn = drive === 'pulse' && L.snare < 0.55 ? [12] : [4, 12];
      for (const st of sn) add(s0 + st, 'snare', 0.6 + 0.3 * L.snare);
      if (drive === 'groove' && r() < 0.5 * L.snare) add(s0 + pick(r, [7, 9, 15]), 'snare', 0.2 + 0.1 * r());
    }
    if (L.hat > 0) {
      for (let st = 0; st < 16; st += hat16 ? 1 : 2) {
        const accent = st % 4 === 0 ? 1 : st % 2 === 0 ? 0.7 : 0.4;
        if (r() < (hat16 ? 0.1 : 0.03) * (1 - L.hat)) continue;
        add(s0 + st, 'hat', (0.16 + 0.22 * accent) * (0.5 + 0.5 * L.hat));
      }
      if (L.hat > 0.55 && r() < 0.5) add(s0 + 14, 'ohat', 0.3);
    }
    if (L.perc > 0) {
      const cold = S.cold > 0.5;
      for (const st of cold ? [3, 6, 11, 14] : [2, 5, 10, 13]) if (r() < 0.5 + 0.4 * L.perc) add(s0 + st, cold ? 'tick' : 'shaker', 0.25 + 0.2 * L.perc);
    }
    // fills: the last bar of a phrase or a section
    const fill = (endBar && (L.snare > 0 || L.kick > 0) && (rising || r() < 0.5)) || (phraseEnd && !endBar && L.snare > 0.5 && r() < 0.35 * S.dense);
    if (fill) {
      for (let k = 0; k < 6; k++) add(s0 + 10 + k, k % 2 ? 'tom' : 'snare', 0.3 + 0.1 * k, k % 2 ? { p: 1 } : {});
    }
  }
}

// ─── stats and loudness ───
/** What a plan holds, for the dev page, the loudness model and the tests. */
export function planStats(plan) {
  const ev = plan.events, bars = plan.loopBars;
  const all = ['melody', 'bass', 'arp', 'strings', 'bells', 'drums'];
  const notes = all.flatMap((k) => ev[k]);
  const pitched = ['melody', 'bass', 'arp'].flatMap((k) => ev[k]);
  const perBar = notes.length / bars;
  const layerCount = plan.sections.reduce((s, sec) => s + Object.values(sec.layers).filter((v) => v > 0).length * sec.bars, 0) / bars;
  const meanDur = pitched.length ? pitched.reduce((s, e) => s + e.d, 0) / pitched.length : 0;
  const meloDur = ev.melody.length ? ev.melody.reduce((s, e) => s + e.d, 0) / ev.melody.length : 0;
  const meanPitch = ev.melody.length ? ev.melody.reduce((s, e) => s + e.n, 0) / ev.melody.length : 0;
  const diss = plan.chords.reduce((s, c) => s + dissonanceOf(c.voicing), 0) / plan.chords.length;
  const melodyDiss = ev.melody.length ? ev.melody.reduce((s, e) => { const c = plan.chords.find((c) => e.s >= c.s && e.s < c.s + c.steps) || plan.chords[0]; return s + dissonanceOf([...c.voicing.slice(0, 3), e.n]); }, 0) / ev.melody.length : 0;
  return { eventsPerBar: round2(perBar), layerCount: round2(layerCount), meanDur: round2(meanDur), melodyDur: round2(meloDur), meanPitch: round2(meanPitch), chordDissonance: round6(diss), melodyDissonance: round6(melodyDiss), events: notes.length };
}

// The loudness model. The plan's layers are summed into one number F (each layer's level squared, weighted, times how much
// of the loop it sounds, times the section's dynamics). Rendered offline through the music bus at a fixed gain
// (`refGainDb`), a piece measured about `a + s * 10 log10 F` LUFS: a weak slope, because the voices' own velocities and
// the bus's glue compressor keep thin and thick pieces close. The bus adds about 0.6 dB of loudness per dB of gain near the
// target (`busSlope`), so the piece's gain is the reference gain plus the missing loudness over that slope. The constants
// were fitted on 16 renders of random settings (node tools/score-render.mjs --fit 16 --gain 17: residual 0.9 LU rms);
// (`vastDb`: a very vast piece, its long swells and big room, measured about 1.4 LU under the line, so it gets up to 1.6 dB more.)
// Each preset's own measurement is kept in data/score-presets.json and tests/score-generator.test.mjs checks it.
export const LOUDNESS_MODEL = { a: -19.19, s: 0.315, refGainDb: 17, busSlope: 0.6, targetLufs: -17, vastDb: 3.5 };
export function planLoudness(plan, model = LOUDNESS_MODEL) {
  let F = 0;
  for (const sec of plan.sections) {
    const w = sec.bars / plan.loopBars;
    for (const [k, l] of Object.entries(sec.layers)) F += w * (LAYER_WEIGHT[k] || 0.3) * l * l * (0.4 + 0.6 * sec.dyn);
  }
  const atRef = model.a + model.s * 10 * Math.log10(Math.max(F, 1e-3)); // LUFS at the reference gain
  return { feature: round6(F), estLufs: round2(atRef), gainDb: round2(model.refGainDb + (model.targetLufs - atRef) / model.busSlope + model.vastDb * Math.max(0, plan.settings.vast - 0.5)) };
}

/** A few text lines for the dev page: key, tempo, sections, chords. */
export function describePlan(plan) {
  const k = plan.key;
  const lines = [`${k.name} ${k.mode}, ${plan.bpm} BPM, ${plan.loopBars} bars = ${plan.loopSeconds.toFixed(1)} s loop, chord every ${plan.hr} bar${plan.hr > 1 ? 's' : ''}`];
  for (const s of plan.sections) {
    const layers = Object.entries(s.layers).filter(([, v]) => v > 0).map(([n]) => n).join(' ');
    lines.push(`${s.id} ${s.role} (bars ${s.startBar + 1}-${s.startBar + s.bars}, dynamics ${s.dyn}): ${s.chords.join(' | ')}  [${layers}]`);
  }
  return lines;
}
