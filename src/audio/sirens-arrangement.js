// "Cosmic Sirens", the arrangement as data, and every bit of logic that reads
// or edits it. No Web Audio in here (src/audio/sirens-score.js plays it), so
// it is tested in Node and can be hand-edited, exported and imported as JSON.
//
// The track is a rebuild of a 3 min 15 s recording (cosmic_sirens_loopable.wav).
// Its sections, the times of every call, the pitches and the levels below were
// measured from that recording: a sub-bass drone that moves D1 (36.7 Hz) -> F1
// -> C1 -> G0, and over it the sirens: single pure tones (G4, D5, E4 ...) that
// swell in about a second and fade away in six to ten, a call every 12 to 15
// seconds, thin glass tones (A4 with its 2nd and 3rd partials), quiet long
// hums, clusters of dissonant tones piled up, a pulsing wail, and at the
// end the great call that is the release.
//
// SHAPE
//   arrangement = { format, version, name, master, tone, sections: [section] }
//   section     = { id, name, about, from, length, enabled, parts: [part] }
//                  from: where it began in the recording (s); length: how long it plays (s)
//   part        = { id, enabled, level, steps }  for a drone    (the held sub-bass chord)
//               | { id, enabled, level, voices } for everything else
//   step        = { at, over, levels: { D1: 0.19, A1: 0.16 } }
//                  at section-relative seconds, ramping over `over` seconds to those levels.
//                  The FIRST step of a section lists the whole chord (a note it leaves out
//                  fades to nothing); later steps change only the notes they list.
//   voice       = { note, at, attack, dur, amp, harm?, pulse?, glide?, pan?, off? }
//                  one tone: rises for `attack` seconds, falls in a straight line over the
//                  rest of `dur`; harm: [[multiple, ratio]] extra partials; pulse: {rate, depth}
//                  makes it beat; glide: {to, at, dur} slides it to another note;
//                  off: true switches this one voice off.
// Sections play in list order, one after the other, then the loop starts over;
// switching a section off, removing it or moving it changes the order and the
// length of the loop. A voice's `at` is relative to its section's start and may
// ring on past the section's end.

export const FORMAT = 'cosmic-sirens-arrangement';
export const VERSION = 1;

/** The kinds of part, what a listener hears in each, and the order they are listed in. */
export const PARTS = {
  drone: { label: 'Low drone', about: 'The sub-bass chord that everything floats on: D1, then F1 and A1, later C1 and G0.' },
  calls: { label: 'Siren calls', about: 'Single pure tones that swell in about a second and fade over six to ten: G4, D5, E4.' },
  glass: { label: 'Glass tones', about: 'A thin, high chord (A4, A5, E6) that hangs a few seconds and goes.' },
  murmur: { label: 'Murmur', about: 'Quiet, very long hums (A3, C4, F4) that rise and fade slowly under the rest.' },
  swarm: { label: 'Swarm', about: 'Dissonant tones piling up into a cluster of sirens.' },
  wail: { label: 'The wail', about: 'A G4 that pulses about every 0.8 s, with the F4 that leads into it.' },
  release: { label: 'The release', about: 'The last and loudest call, with the tones that open out around it.' },
};
export const PART_ORDER = Object.keys(PARTS);

// ───────────────────────── notes ─────────────────────────
const SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** 'G4' -> 392; 'A#2' or 'Bb2' -> 116.54; a number is taken as Hz. Throws on anything else. */
export function noteHz(note) {
  if (typeof note === 'number') {
    if (!(note > 0 && note < 22050)) throw new Error(`bad frequency ${note}`);
    return note;
  }
  const m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(String(note).trim());
  if (!m) throw new Error(`bad note "${note}"`);
  const n = SEMI[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12 * (Number(m[3]) + 1);
  return 440 * 2 ** ((n - 69) / 12);
}
export const isNote = (note) => { try { noteHz(note); return true; } catch { return false; } };

// ───────────────────────── the default arrangement ─────────────────────────
// A tone at a glance: [note, at, attack, dur, amp]. The levels are the recording's own,
// per channel, so 0.22 is as strong as the recording's loudest sirens; `master` sets the whole.
const v = (note, at, attack, dur, amp, extra = {}) => ({ note, at, attack, dur, amp, ...extra });
const sirenHarm = { harm: [[2, 0.085]] };

const DEFAULT = {
  format: FORMAT,
  version: VERSION,
  name: 'Cosmic Sirens',
  // master: the whole level; tone.lowpassHz: how dark it is; tone.reverb: the wet level of its long dark room;
  // tone.bassLift: how much of an octave-up partial the notes under 45 Hz get, so small speakers hear them (0 = pure sines)
  master: 0.55,
  tone: { lowpassHz: 3200, reverb: 0.16, bassLift: 0.3 },
  sections: [
    {
      id: 'intro', name: 'Low drone', from: 0, length: 8, enabled: true,
      about: 'The recording opens on D1 alone, swelling in. In the loop the drone never stops: this swell is the lap starting over.',
      parts: [
        { id: 'drone', enabled: true, level: 1, steps: [{ at: 0, over: 5, levels: { D1: 0.27, A1: 0.015 } }] },
      ],
    },
    {
      id: 'far-glass', name: 'A far glass tone', from: 8, length: 8, enabled: true,
      about: 'The first thing above the drone: a thin A4 chord, high and quiet, hanging for seven seconds.',
      parts: [
        { id: 'drone', enabled: true, level: 1, steps: [{ at: 0, over: 8, levels: { D1: 0.19, A1: 0.012 } }] },
        { id: 'glass', enabled: true, level: 1, voices: [v('A4', 0.1, 1.2, 7.4, 0.058), v('A5', 0.1, 1.3, 7.3, 0.019), v('E6', 0.1, 1.4, 7.6, 0.025)] },
      ],
    },
    {
      id: 'first-call', name: 'The first call', from: 16, length: 16, enabled: true,
      about: 'A1 joins the D1 (a fifth, open) and the first real siren swells: a G4.',
      parts: [
        { id: 'drone', enabled: true, level: 1, steps: [
          { at: 0, over: 2.5, levels: { D1: 0.19, A1: 0.15 } },
          { at: 3, over: 2, levels: { A1: 0.22 } },
          { at: 6, over: 8, levels: { A1: 0.15 } },
        ] },
        { id: 'calls', enabled: true, level: 1, voices: [v('G4', 4.1, 1.2, 6.1, 0.22, sirenHarm)] },
      ],
    },
    {
      id: 'second-call', name: 'The second call', from: 32, length: 16, enabled: true,
      about: 'A D5 call. F1 comes in under it and the drone is a full D minor chord, the heaviest the sub-bass gets; a hum of A3 starts rising.',
      parts: [
        { id: 'drone', enabled: true, level: 1, steps: [
          { at: 0, over: 2, levels: { D1: 0.19, A1: 0.16 } },
          { at: 2, over: 8, levels: { F1: 0.2 } },
          { at: 10, over: 9, levels: { F1: 0.155 } },
          { at: 12.5, over: 5.5, levels: { D1: 0 } },
        ] },
        { id: 'calls', enabled: true, level: 1, voices: [v('D5', 0.1, 1.2, 8.7, 0.119, { harm: [[2, 0.08]] })] },
        { id: 'murmur', enabled: true, level: 1, voices: [v('A3', 7.4, 6.1, 30.5, 0.025), v('D4', 10.6, 2.4, 6.1, 0.055)] },
      ],
    },
    {
      id: 'hollow-fifth', name: 'Glass over the F drone', from: 48, length: 9, enabled: true,
      about: 'The D drops out. F1 and A1 hold, the A4 glass chord returns, then A1 fades.',
      parts: [
        { id: 'drone', enabled: true, level: 1, steps: [
          { at: 0, over: 2, levels: { F1: 0.155, A1: 0.16, C2: 0.009 } },
          { at: 6, over: 5, levels: { A1: 0 } },
        ] },
        { id: 'glass', enabled: true, level: 1, voices: [v('A4', 0.1, 1.2, 10, 0.064), v('A5', 0.1, 1.3, 9.9, 0.0203), v('E6', 0.1, 1.4, 10.1, 0.027)] },
        { id: 'murmur', enabled: true, level: 1, voices: [v('C4', 7.9, 5.9, 29.1, 0.027)] },
      ],
    },
    {
      id: 'lament-f', name: 'Lament in F', from: 57, length: 15, enabled: true,
      about: 'The drone is F alone. A C5 and then a loud E4 call over a held F4: the most plaintive stretch.',
      parts: [
        { id: 'drone', enabled: true, level: 1, steps: [{ at: 0, over: 2, levels: { F1: 0.157, C2: 0.008 } }] },
        { id: 'calls', enabled: true, level: 1, voices: [v('C5', 0.9, 0.7, 9.7, 0.05), v('E4', 5.1, 1.2, 7, 0.092, { harm: [[2, 0.13]] })] },
        { id: 'murmur', enabled: true, level: 1, voices: [v('F4', 0.1, 0.9, 24.2, 0.057)] },
      ],
    },
    {
      id: 'd-returns', name: 'D returns', from: 72, length: 18, enabled: true,
      about: 'D1 swells back and F fades out; a Bb2 colors the drone darker. A D5 call.',
      parts: [
        { id: 'drone', enabled: true, level: 1, steps: [
          { at: 0, over: 3, levels: { D1: 0.25, A1: 0.012, F1: 0.157, C2: 0.008 } },
          { at: 3, over: 9, levels: { D1: 0.18 } },
          { at: 5.5, over: 8, levels: { F1: 0, C2: 0 } },
          { at: 8, over: 6, levels: { Bb2: 0.015 } },
        ] },
        { id: 'calls', enabled: true, level: 1, voices: [v('D5', 3.1, 1.2, 10.6, 0.116, { harm: [[2, 0.08]] })] },
      ],
    },
    {
      id: 'great-call', name: 'The great call', from: 90, length: 15, enabled: true,
      about: 'The first of the very loud calls, a G4, and under its tail a first cluster of dissonant tones gathers.',
      parts: [
        { id: 'drone', enabled: true, level: 1, steps: [{ at: 0, over: 2, levels: { D1: 0.18, A1: 0.01, Bb2: 0.016 } }] },
        { id: 'calls', enabled: true, level: 1, voices: [v('G4', 0.1, 1.4, 9.7, 0.241, { harm: [[2, 0.1]] })] },
        { id: 'swarm', enabled: true, level: 1, voices: [
          v('C4', 5.5, 3.1, 9.5, 0.0325), v('G#4', 5.7, 3.1, 8.9, 0.0309), v('D5', 6.7, 1.3, 6.3, 0.019),
          v('A#4', 7.2, 2.7, 4.5, 0.014), v('F#5', 9.6, 1.4, 9, 0.0191), v('D5', 12.1, 1.6, 7.8, 0.0214),
        ] },
        { id: 'wail', enabled: true, level: 1, voices: [v('F4', 14.1, 2.2, 10.4, 0.0449)] },
      ],
    },
    {
      id: 'wail', name: 'The wail', from: 105, length: 15, enabled: true,
      about: 'A G4 that beats about every 0.8 s, for half a minute. C1 slides under the D drone and the Bb fades.',
      parts: [
        { id: 'drone', enabled: true, level: 1, steps: [
          { at: 0, over: 2, levels: { D1: 0.18, A1: 0.01, Bb2: 0.016 } },
          { at: 5, over: 7, levels: { Bb2: 0 } },
          { at: 5.5, over: 4, levels: { C1: 0.17 } },
        ] },
        { id: 'wail', enabled: true, level: 1, voices: [v('G4', 0, 6.8, 34.6, 0.061, { pulse: { rate: 1.25, depth: 0.35 } })] },
        { id: 'swarm', enabled: true, level: 1, voices: [v('G3', 1.7, 4.5, 7.7, 0.0175), v('C4', 2.3, 2.6, 5.7, 0.0149), v('G#3', 6.9, 0.3, 4.3, 0.0434), v('G3', 14.3, 4.8, 11.2, 0.0313)] },
      ],
    },
    {
      id: 'swarm', name: 'The swarm', from: 120, length: 15.5, enabled: true,
      about: 'The glass chord and a whole cluster of sirens at once, the brightest and most crowded moment. D1 fades out and C1 takes over the drone.',
      parts: [
        { id: 'drone', enabled: true, level: 1, steps: [
          { at: 0, over: 2, levels: { D1: 0.175, C1: 0.165, A1: 0.01 } },
          { at: 3, over: 7, levels: { D1: 0, C1: 0.145, A1: 0 } },
        ] },
        { id: 'glass', enabled: true, level: 1, voices: [v('A4', 0.1, 1.2, 11.6, 0.0717), v('A5', 0.1, 1.4, 11.5, 0.0228), v('E6', 0.1, 1.4, 11.8, 0.0292)] },
        { id: 'swarm', enabled: true, level: 1, voices: [
          v('E4', 0.7, 2.6, 11.9, 0.0553), v('C4', 0, 3.5, 18.8, 0.0324), v('F4', 0.9, 4.6, 7.4, 0.0577), v('G#3', 1.1, 2.8, 7.5, 0.0223),
          v('G#4', 1.4, 2.5, 9, 0.025), v('D4', 1.5, 3.6, 5.9, 0.0522), v('C#5', 3.6, 3.9, 10.4, 0.0224), v('D5', 4, 5, 11.5, 0.0255),
          v('G3', 8.9, 1.5, 4.7, 0.0165), v('G3', 13.8, 2, 4.1, 0.0166),
        ] },
        { id: 'murmur', enabled: true, level: 1, voices: [v('A3', 10.5, 29.5, 55.8, 0.0548)] },
      ],
    },
    {
      id: 'open-void', name: 'The open void', from: 135.5, length: 11.5, enabled: true,
      about: 'Everything clears but the C drone and one slow D5 call.',
      parts: [
        { id: 'drone', enabled: true, level: 1, steps: [{ at: 0, over: 3, levels: { C1: 0.143 } }] },
        { id: 'calls', enabled: true, level: 1, voices: [v('D5', 0.1, 3.8, 11.9, 0.11, { harm: [[2, 0.08]] })] },
        { id: 'swarm', enabled: true, level: 1, voices: [v('C4', 9.4, 0.3, 3.9, 0.0287)] },
      ],
    },
    {
      id: 'abyss', name: 'The abyss', from: 147, length: 8, enabled: true,
      about: 'G0 sinks in, deeper than D1: the floor drops away. A few low hums.',
      parts: [
        { id: 'drone', enabled: true, level: 1, steps: [
          { at: 0, over: 3.5, levels: { C1: 0.14, G0: 0.18 } },
          { at: 3.5, over: 8, levels: { G0: 0.134 } },
          { at: 6, over: 6.5, levels: { C1: 0 } },
        ] },
        { id: 'swarm', enabled: true, level: 1, voices: [v('C4', 3, 4.1, 10.8, 0.0228), v('G#3', 3.4, 2.5, 4.4, 0.0152), v('G3', 3.5, 2.9, 6.2, 0.0213)] },
      ],
    },
    {
      id: 'release', name: 'Release', from: 155, length: 9, enabled: true,
      about: 'The loudest siren of all, a G4, with a D5 and a G#4 opening out around it, over the G0 floor. The sorrow lets go.',
      parts: [
        { id: 'drone', enabled: true, level: 1, steps: [{ at: 0, over: 4, levels: { G0: 0.14 } }] },
        { id: 'release', enabled: true, level: 1, voices: [
          v('G4', 0.1, 1.3, 8.5, 0.2564, sirenHarm), v('D5', 2.2, 3.3, 5.1, 0.024), v('G#4', 1.3, 1.7, 5.7, 0.02), v('C4', 5.4, 1.4, 2.7, 0.02),
        ] },
      ],
    },
    {
      id: 'surrender', name: 'Surrender', from: 164, length: 7, enabled: true,
      about: 'Nothing left but the G0 floor, quiet: the stillest stretch.',
      parts: [
        { id: 'drone', enabled: true, level: 1, steps: [{ at: 0, over: 2, levels: { G0: 0.133 } }] },
      ],
    },
    {
      id: 'return', name: 'The return', from: 171, length: 24, enabled: true,
      about: 'D1 comes back with a swell, the glass chord, a last cluster and a few slow calls fading; G0 sinks away so the lap can begin again with no gap.',
      parts: [
        { id: 'drone', enabled: true, level: 1, steps: [
          { at: 0, over: 3, levels: { D1: 0.23, A1: 0.012, G0: 0.133 } },
          { at: 6, over: 9, levels: { D1: 0.17 } },
          { at: 14, over: 8, levels: { G0: 0 } },
        ] },
        { id: 'glass', enabled: true, level: 1, voices: [v('E6', 0.3, 2.1, 13.4, 0.0277), v('A4', 1.1, 1.3, 12.7, 0.0659), v('A5', 1.1, 1.3, 17.2, 0.0309)] },
        { id: 'murmur', enabled: true, level: 1, voices: [
          v('E4', 2.1, 2.3, 12.1, 0.0443), v('C4', 4.8, 2.9, 16, 0.0405), v('G3', 5.8, 1.3, 7.1, 0.0363),
          v('D4', 6.9, 3.4, 6.1, 0.0385), v('A3', 14.8, 2.7, 6, 0.0445),
        ] },
        { id: 'swarm', enabled: true, level: 1, voices: [
          v('G4', 4.1, 4.5, 9.1, 0.0233), v('G#4', 4.2, 3.6, 9.5, 0.0335), v('F4', 4.6, 3.1, 7.2, 0.0267), v('A#4', 4.9, 4.1, 6.9, 0.0201),
          v('D5', 5.8, 1.5, 7.1, 0.0252), v('D#5', 6.3, 1.5, 4.5, 0.0322), v('F#5', 8.2, 1.8, 5.6, 0.0256), v('D5', 11.1, 1.9, 7.9, 0.0238),
          v('B5', 13.5, 1.7, 5.8, 0.0228),
        ] },
      ],
    },
  ],
};

const clone = (o) => JSON.parse(JSON.stringify(o));
/** A fresh copy of the default arrangement, free to edit. */
export const defaultArrangement = () => clone(DEFAULT);
/** What the loop is, in the recording's own times: used to label the sections on the page. */
export const ORIGINAL_SECONDS = 195;

// ───────────────────────── reading it ─────────────────────────
const isDrone = (p) => p.id === 'drone';

/** The sections that play, in order, each with its start and end in loop time. */
export function timeline(arr) {
  const out = [];
  let t = 0;
  for (const s of arr.sections) {
    if (!s.enabled) continue;
    out.push({ section: s, id: s.id, start: t, end: t + s.length });
    t += s.length;
  }
  return out;
}

/** How long one lap is (s): the lengths of the sections that are on. */
export const loopLength = (arr) => timeline(arr).reduce((a, b) => a + (b.end - b.start), 0);

/** Where a loop time falls: { id, index, offset } (wrapping around the lap), or null when nothing plays. */
export function locate(arr, t) {
  const tl = timeline(arr), L = tl.length ? tl[tl.length - 1].end : 0;
  if (!(L > 0)) return null;
  const u = ((t % L) + L) % L;
  for (let i = 0; i < tl.length; i++) if (u < tl[i].end) return { id: tl[i].id, index: i, offset: u - tl[i].start, time: u };
  return { id: tl[tl.length - 1].id, index: tl.length - 1, offset: u - tl[tl.length - 1].start, time: u };
}

/** Where a section starts in loop time, or null if it isn't playing. */
export function sectionStart(arr, id) {
  const e = timeline(arr).find((x) => x.id === id);
  return e ? e.start : null;
}

/** A tone's amplitude breakpoints: up to its peak in `attack` seconds, then straight down to nothing at `dur`. */
export function voiceEnvelope(voice) {
  const dur = Math.max(0.05, voice.dur), attack = Math.min(Math.max(0.01, voice.attack), dur * 0.95);
  return [[0, 0], [attack, voice.amp], [dur, 0]];
}

/** The same envelope picked up `skip` seconds in (for a tone already under way when the music starts or is re-planned). */
export function envelopeFrom(points, skip) {
  if (skip <= 0) return points.map((p) => p.slice());
  let prev = points[0];
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    if (skip < p[0]) {
      const k = (skip - prev[0]) / (p[0] - prev[0]);
      return [[0, prev[1] + (p[1] - prev[1]) * k], ...points.slice(i).map((q) => [q[0] - skip, q[1]])];
    }
    prev = p;
  }
  return [[0, 0]];
}

/** A tone's steady stereo place (-1..1): its own if it has one, else scattered by pitch and time. Never extreme: it must sum to mono. */
export function autoPan(voice) {
  if (typeof voice.pan === 'number') return Math.max(-1, Math.min(1, voice.pan));
  return 0.35 * Math.sin(noteHz(voice.note) * 0.0137 + voice.at * 0.71);
}

// ───────────────────────── the drone ─────────────────────────
function levelOf(knots, t) {
  if (!knots || !knots.length) return 0;
  if (t <= knots[0][0]) return knots[0][1];
  for (let i = 1; i < knots.length; i++) {
    if (t <= knots[i][0]) {
      const a = knots[i - 1], b = knots[i];
      return b[0] === a[0] ? b[1] : a[1] + (b[1] - a[1]) * ((t - a[0]) / (b[0] - a[0]));
    }
  }
  return knots[knots.length - 1][1];
}

/**
 * The drone's notes as straight-line knots [time, level] over one lap, the lap in steady state (what it
 * is part-way through the loop: the end of the last section already leads into the first). A section's
 * first step lists its whole chord; a later step changes the notes it lists; a step that starts while an
 * earlier ramp is still going takes over from where that ramp has got to. A section whose drone is off
 * lets every note go; a section with no drone part at all leaves them as they are.
 * Returns { length, notes: { D1: [[0, .17], [3, .2] ...] } }.
 */
export function droneKnots(arr) {
  const tl = timeline(arr), L = tl.length ? tl[tl.length - 1].end : 0;
  const names = new Set();
  for (const s of arr.sections) for (const p of s.parts) if (isDrone(p)) for (const st of p.steps) for (const k of Object.keys(st.levels)) names.add(k);
  const knots = {};
  for (const n of names) knots[n] = [[0, 0]];
  if (!(L > 0)) return { length: 0, notes: Object.fromEntries([...names].map((n) => [n, [[0, 0]]])) };
  const set = (note, t, over, target) => {
    const k = knots[note], start = levelOf(k, t);
    while (k.length && k[k.length - 1][0] > t) k.pop();
    if (start === target && k.length && k[k.length - 1][1] === start) return; // already flat there: nothing to ramp
    if (!k.length || k[k.length - 1][0] < t || k[k.length - 1][1] !== start) k.push([t, start]);
    k.push([t + Math.max(0.01, over), target]);
  };
  // three laps, so the steady state is the third
  for (let lap = 0; lap < 3; lap++) {
    for (const e of tl) {
      const base = lap * L + e.start, part = e.section.parts.find(isDrone);
      if (!part) continue; // no drone in this section: whatever was held, is held
      if (!part.enabled || !part.steps.length) { for (const n of names) set(n, base, 2, 0); continue; }
      const level = part.level;
      part.steps.forEach((st, i) => {
        const t = base + Math.max(0, Math.min(st.at, e.section.length));
        const listed = new Set(Object.keys(st.levels));
        for (const n of names) {
          if (listed.has(n)) set(n, t, st.over, Math.max(0, st.levels[n]) * level);
          else if (i === 0) set(n, t, st.over, 0);
        }
      });
    }
  }
  const out = {};
  for (const n of names) {
    const k = knots[n], from = 2 * L, pts = [[0, levelOf(k, from)]];
    for (const [t, lv] of k) if (t > from && t < 3 * L) pts.push([t - from, lv]);
    pts.push([L, levelOf(k, 3 * L)]);
    out[n] = pts;
  }
  return { length: L, notes: out };
}

/** The drone's note levels at a loop time (wrapped). */
export function droneLevelsAt(arr, t, knots = droneKnots(arr)) {
  const L = knots.length;
  if (!(L > 0)) return {};
  const u = ((t % L) + L) % L, out = {};
  for (const [n, k] of Object.entries(knots.notes)) out[n] = levelOf(k, u);
  return out;
}

// ───────────────────────── the tones ─────────────────────────
/** Every tone of one lap that is on (its section, its part and the tone itself), in loop time, in onset order. */
export function lapVoices(arr) {
  const out = [];
  for (const e of timeline(arr)) {
    for (const p of e.section.parts) {
      if (isDrone(p) || !p.enabled || !p.level) continue;
      p.voices.forEach((vc, i) => {
        if (vc.off) return;
        const env = voiceEnvelope(vc);
        out.push({
          key: `${e.id}/${p.id}/${i}`, section: e.id, part: p.id, index: i, voice: vc,
          hz: noteHz(vc.note), t0: e.start + vc.at, t1: e.start + vc.at + env[env.length - 1][0],
          peak: vc.amp * p.level, pan: autoPan(vc),
        });
      });
    }
  }
  return out.sort((a, b) => a.t0 - b.t0 || a.hz - b.hz);
}

/**
 * The tones that sound at some time in the loop-time window [from, to), the loop repeating forever:
 * each with an absolute onset `t0` (and end `t1`), its lap, and `started` if it was already under way
 * at `from`. `lap` + `key` name a tone uniquely, for a scheduler that is asked again and again.
 */
export function voicesBetween(arr, from, to, lapList = lapVoices(arr), L = loopLength(arr)) {
  if (!(L > 0) || !(to > from)) return [];
  const maxEnd = lapList.reduce((m, e) => Math.max(m, e.t1), 0);
  const out = [];
  const lo = Math.floor((from - maxEnd) / L), hi = Math.floor(to / L);
  for (let lap = lo; lap <= hi; lap++) {
    for (const e of lapList) {
      const t0 = lap * L + e.t0, t1 = lap * L + e.t1;
      if (t0 < to && t1 > from) out.push({ ...e, lap, t0, t1, started: t0 < from, id: `${lap}:${e.key}` });
    }
  }
  return out.sort((a, b) => a.t0 - b.t0);
}

// ───────────────────────── what is in it ─────────────────────────
/** Counts for the page and the tests: how many tones each part has (on) and in total, per part id, and the lap length. */
export function summarize(arr) {
  const parts = {};
  for (const id of PART_ORDER) parts[id] = { on: 0, total: 0 };
  for (const s of arr.sections) {
    for (const p of s.parts) {
      const c = (parts[p.id] ||= { on: 0, total: 0 });
      const n = isDrone(p) ? p.steps.length : p.voices.length;
      const live = isDrone(p) ? p.steps.length : p.voices.filter((x) => !x.off).length;
      c.total += n;
      if (s.enabled && p.enabled && p.level > 0) c.on += live;
    }
  }
  return { length: loopLength(arr), sections: arr.sections.length, sectionsOn: arr.sections.filter((s) => s.enabled).length, parts };
}

// ───────────────────────── editing it (each returns a new arrangement) ─────────────────────────
function edit(arr, fn) { const a = clone(arr); fn(a); return a; }
const sec = (a, id) => { const s = a.sections.find((x) => x.id === id); if (!s) throw new Error(`no section "${id}"`); return s; };
const part = (a, sid, pid) => { const p = sec(a, sid).parts.find((x) => x.id === pid); if (!p) throw new Error(`no part "${pid}" in "${sid}"`); return p; };

export const setSectionEnabled = (arr, id, on) => edit(arr, (a) => { sec(a, id).enabled = !!on; });
export const setPartEnabled = (arr, sid, pid, on) => edit(arr, (a) => { part(a, sid, pid).enabled = !!on; });
export const setPartLevel = (arr, sid, pid, level) => edit(arr, (a) => { part(a, sid, pid).level = clampNum(level, 0, 2, 1); });
/** Switch one kind of part off (or on) in every section at once: "no wail anywhere". */
export const setPartEverywhere = (arr, pid, on) => edit(arr, (a) => { for (const s of a.sections) for (const p of s.parts) if (p.id === pid) p.enabled = !!on; });
export const setVoiceEnabled = (arr, sid, pid, index, on) => edit(arr, (a) => {
  const p = part(a, sid, pid);
  if (!p.voices || !p.voices[index]) throw new Error(`no tone ${index} in "${sid}/${pid}"`);
  if (on) delete p.voices[index].off; else p.voices[index].off = true;
});
export const setMaster = (arr, level) => edit(arr, (a) => { a.master = clampNum(level, 0, 1.5, 0.55); });
export const setTone = (arr, key, value) => edit(arr, (a) => {
  const R = { lowpassHz: [300, 12000], reverb: [0, 1], bassLift: [0, 1] };
  if (!R[key]) throw new Error(`no tone setting "${key}"`);
  a.tone[key] = clampNum(value, R[key][0], R[key][1], DEFAULT.tone[key]);
});
export const setSectionLength = (arr, id, length) => edit(arr, (a) => { sec(a, id).length = clampNum(length, 1, 300, 8); });
/** Move a section to a new place in the list (0 = first). */
export const moveSection = (arr, id, toIndex) => edit(arr, (a) => {
  const i = a.sections.findIndex((s) => s.id === id);
  if (i < 0) throw new Error(`no section "${id}"`);
  const [s] = a.sections.splice(i, 1);
  a.sections.splice(Math.max(0, Math.min(a.sections.length, toIndex)), 0, s);
});
export const removeSection = (arr, id) => edit(arr, (a) => { sec(a, id); a.sections = a.sections.filter((s) => s.id !== id); });
export const removePart = (arr, sid, pid) => edit(arr, (a) => { part(a, sid, pid); const s = sec(a, sid); s.parts = s.parts.filter((p) => p.id !== pid); });
/** A copy of a section right after it (for repeating a call), with a fresh id. */
export const duplicateSection = (arr, id) => edit(arr, (a) => {
  const i = a.sections.findIndex((s) => s.id === id);
  if (i < 0) throw new Error(`no section "${id}"`);
  let n = 2;
  while (a.sections.some((s) => s.id === `${id}-${n}`)) n++;
  const c = clone(a.sections[i]);
  c.id = `${id}-${n}`; c.name = `${c.name} (again)`;
  a.sections.splice(i + 1, 0, c);
});

// ───────────────────────── checking, saving, loading ─────────────────────────
const clampNum = (x, lo, hi, dflt) => { x = Number(x); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : dflt; };
const isObj = (o) => o && typeof o === 'object' && !Array.isArray(o);

/** Is this a usable arrangement? { ok, errors: [string] }. Never throws. */
export function validateArrangement(a) {
  const errors = [];
  const bad = (m) => errors.push(m);
  if (!isObj(a)) return { ok: false, errors: ['not an object'] };
  if (a.format !== FORMAT) bad(`format is not "${FORMAT}"`);
  if (a.version !== VERSION) bad(`version ${a.version} is not ${VERSION}`);
  if (!Number.isFinite(a.master) || a.master < 0 || a.master > 1.5) bad('master must be 0 to 1.5');
  if (!isObj(a.tone)) bad('tone is missing');
  else for (const k of ['lowpassHz', 'reverb', 'bassLift']) if (!Number.isFinite(a.tone[k])) bad(`tone.${k} must be a number`);
  if (!Array.isArray(a.sections) || !a.sections.length) { bad('sections must be a list with something in it'); return { ok: false, errors }; }
  const ids = new Set();
  a.sections.forEach((s, i) => {
    const w = `sections[${i}]`;
    if (!isObj(s)) return bad(`${w} is not an object`);
    if (typeof s.id !== 'string' || !s.id) bad(`${w} has no id`);
    else if (ids.has(s.id)) bad(`${w}: id "${s.id}" is used twice`);
    ids.add(s.id);
    if (!(s.length > 0 && s.length <= 300)) bad(`${w} (${s.id}): length must be 1 to 300 seconds`);
    if (typeof s.enabled !== 'boolean') bad(`${w} (${s.id}): enabled must be true or false`);
    if (!Array.isArray(s.parts)) return bad(`${w} (${s.id}): parts must be a list`);
    const seen = new Set();
    s.parts.forEach((p, j) => {
      const pw = `${w}.parts[${j}]`;
      if (!isObj(p) || typeof p.id !== 'string') return bad(`${pw} has no id`);
      if (seen.has(p.id)) bad(`${pw}: part "${p.id}" appears twice in ${s.id}`);
      seen.add(p.id);
      if (typeof p.enabled !== 'boolean') bad(`${pw}: enabled must be true or false`);
      if (!(p.level >= 0 && p.level <= 2)) bad(`${pw}: level must be 0 to 2`);
      if (isDrone(p)) {
        if (!Array.isArray(p.steps)) return bad(`${pw}: a drone needs steps`);
        p.steps.forEach((st, k) => {
          if (!isObj(st) || !(st.at >= 0) || !(st.over >= 0) || !isObj(st.levels)) return bad(`${pw}.steps[${k}] needs at, over and levels`);
          for (const [n, lv] of Object.entries(st.levels)) {
            if (!isNote(n)) bad(`${pw}.steps[${k}]: "${n}" is not a note`);
            if (!(lv >= 0 && lv <= 1)) bad(`${pw}.steps[${k}]: level of ${n} must be 0 to 1`);
          }
        });
      } else {
        if (!Array.isArray(p.voices)) return bad(`${pw}: ${p.id} needs voices`);
        p.voices.forEach((vc, k) => {
          const vw = `${pw}.voices[${k}]`;
          if (!isObj(vc)) return bad(`${vw} is not an object`);
          if (!isNote(vc.note)) bad(`${vw}: "${vc.note}" is not a note`);
          if (!(vc.at >= 0 && vc.at <= 300)) bad(`${vw}: at must be 0 to 300`);
          if (!(vc.attack > 0)) bad(`${vw}: attack must be above 0`);
          if (!(vc.dur > 0 && vc.dur <= 300)) bad(`${vw}: dur must be above 0 and at most 300`);
          if (!(vc.amp >= 0 && vc.amp <= 1)) bad(`${vw}: amp must be 0 to 1`);
          if (vc.harm !== undefined && (!Array.isArray(vc.harm) || vc.harm.some((h) => !Array.isArray(h) || !(h[0] > 0 && h[0] <= 16) || !(h[1] >= 0 && h[1] <= 1)))) bad(`${vw}: harm must be [[multiple, ratio]]`);
          if (vc.pulse !== undefined && (!isObj(vc.pulse) || !(vc.pulse.rate > 0 && vc.pulse.rate <= 20) || !(vc.pulse.depth >= 0 && vc.pulse.depth <= 1))) bad(`${vw}: pulse must be {rate, depth}`);
          if (vc.glide !== undefined && (!isObj(vc.glide) || !isNote(vc.glide.to) || !(vc.glide.at >= 0) || !(vc.glide.dur > 0))) bad(`${vw}: glide must be {to, at, dur}`);
        });
      }
    });
  });
  return { ok: errors.length === 0, errors };
}

/** The arrangement as the file the player saves (pretty JSON). */
export const exportArrangement = (arr) => `${JSON.stringify(arr, null, 2)}\n`;

/** Read a saved arrangement (JSON text or an object): { ok, arrangement } or { ok: false, errors }. */
export function importArrangement(input) {
  let obj = input;
  if (typeof input === 'string') {
    try { obj = JSON.parse(input); } catch (e) { return { ok: false, errors: [`not JSON: ${e.message}`] }; }
  }
  const r = validateArrangement(obj);
  return r.ok ? { ok: true, arrangement: clone(obj) } : { ok: false, errors: r.errors };
}

/** Does an arrangement equal the default (for "edited" marks)? */
export const isDefault = (arr) => JSON.stringify(arr) === JSON.stringify(DEFAULT);
