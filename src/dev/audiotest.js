// The AUDIO TEST page (dev/audio.html): every music track and every sound in the game, each with a
// play/stop control and a line on where it is used (src/dev/audio-catalog.js is the list). One thing
// plays at a time in each group; Stop all stops everything; the master volume is the page's own.
// Cosmic Sirens has its own panel: its sections and parts as switches, kept in localStorage and
// exported/imported as a JSON file; and the original recording can be picked from disk to compare.
import { GROUPS, ENTRIES, entriesOf, DELIVERED_GROUP, deliveredEntries } from './audio-catalog.js';
import { FlightAudio } from '../audio/flightsound.js';
import { createMusicBus } from '../audio/levels.js';
import { AudioEngine } from '../audio/engine.js';
import { SFX, gain } from '../audio/synth.js';
import { hiddenThunder } from '../flight/lightning.js';
import { newHullVoice, hullVoiceStep } from '../audio/hull-voice.js';
import { CosmicScore } from '../audio/cosmic-score.js';
import { PlanetScore } from '../audio/planet-score.js';
import { HorizonScore } from '../audio/horizon-score.js';
import { MiningScore } from '../audio/mining-score.js';
import { MiningScoreHeavy } from '../audio/mining-score-heavy.js';
import { MiningRingsScore } from '../audio/mining-rings-score.js';
import { GiantScore } from '../audio/giant-score.js';
import { CombatScore } from '../audio/combat-score.js';
import { LastStandScore } from '../audio/last-stand-score.js';
import { FarShoreScore } from '../audio/far-shore-score.js';
import {
  SirensScore, defaultArrangement, importArrangement, exportArrangement, isDefault, validateArrangement, PARTS, PART_ORDER,
  loopLength, setSectionEnabled, setPartEnabled, setPartLevel, setPartEverywhere, setVoiceEnabled, moveSection,
  removeSection, duplicateSection, setMaster, setTone, sectionStart, summarize,
} from '../audio/sirens-score.js';

const SCORES = {
  cosmic: CosmicScore, planet: PlanetScore, horizon: HorizonScore, mining: MiningScore, 'mining-heavy': MiningScoreHeavy,
  'mining-rings': MiningRingsScore, giant: GiantScore, combat: CombatScore, 'last-stand': LastStandScore, 'far-shore': FarShoreScore,
};
const KEY_ARR = 'space-wanderer.sirens.arrangement';
const KEY_VOL = 'space-wanderer.audiotest.volume';
const store = {
  get(k) { try { return globalThis.localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { globalThis.localStorage.setItem(k, v); } catch { /* private mode: fine */ } },
  del(k) { try { globalThis.localStorage.removeItem(k); } catch { /* fine */ } },
};

// ───────────────────────── the audio graph ─────────────────────────
let ctx = null, master, analyzer, buf;
const stuff = {}; // lazily made: fa (FlightAudio for the sounds and the score), fl (for the flight layers), eng (the ship's bed), scores, sirens, wav

/** The bus a music track plays through (levels.js: its gain from the table, bass reinforcement, limiter), one per track, into the master. */
function musicBus(id) { return ((stuff.buses ||= {})[id] ||= createMusicBus(ensureAudio(), master, id)); }

function ensureAudio() {
  if (ctx) return ctx;
  ctx = new AudioContext();
  master = gain(ctx, volume());
  const limiter = ctx.createDynamicsCompressor(); // (a safety: some scores are loud)
  limiter.threshold.value = -6; limiter.ratio.value = 12; limiter.attack.value = 0.003; limiter.release.value = 0.2;
  master.connect(limiter).connect(ctx.destination);
  analyzer = ctx.createAnalyser(); analyzer.fftSize = 1024; buf = new Float32Array(analyzer.fftSize);
  limiter.connect(analyzer);
  return ctx;
}
const volume = () => { const v = Number(store.get(KEY_VOL)); return Number.isFinite(v) && store.get(KEY_VOL) !== null ? Math.max(0, Math.min(1, v)) : 0.6; };
export const level = () => { if (!analyzer) return 0; analyzer.getFloatTimeDomainData(buf); let s = 0; for (const x of buf) s += x * x; return Math.sqrt(s / buf.length); };

/** The game's FlightAudio on this page's graph; kept as if flying, so it does not quiet itself when nobody is. */
function flightAudio(name) {
  if (stuff[name]) return stuff[name];
  const c = ensureAudio(), a = new FlightAudio(), bus = gain(c, 1);
  bus.connect(master);
  a.attach(c, bus);
  const keep = () => { a.seen = performance.now(); a.out.gain.setTargetAtTime(1, c.currentTime, 0.02); };
  keep(); setInterval(keep, 200);
  if (name === 'fa') return (stuff.fa = a);
  return (stuff[name] = a);
}
const fa = () => flightAudio('fa');

/** The ship's bed: the real AudioEngine, built on this page's context, its output sent to the master. */
function engine() {
  if (stuff.eng) return stuff.eng;
  const c = ensureAudio();
  const eng = new AudioEngine({ data: { ship: { hatches: [] }, roomIds: [] }, cameras: {} });
  const Native = globalThis.AudioContext;
  globalThis.AudioContext = function SharedContext() { return c; };
  try { eng.build(); } finally { globalThis.AudioContext = Native; }
  eng.analyzer.disconnect(); eng.analyzer.connect(master);
  eng.master.gain.value = 0.9;
  eng.L.music.amp.gain.value = 0;
  return (stuff.eng = eng);
}

/** A bus for one play of a sound: stopping it fades it out and lets go of it. */
function playBus() {
  const c = ensureAudio(), bus = gain(c, 1);
  bus.connect(master);
  let done = false;
  const release = (ms = 0) => { setTimeout(() => { try { bus.disconnect(); } catch { /* gone */ } }, ms); };
  return {
    bus,
    stop() { if (done) return; done = true; bus.gain.cancelScheduledValues(c.currentTime); bus.gain.setTargetAtTime(0, c.currentTime, 0.015); release(300); },
    release,
  };
}
/** Run a FlightAudio call with its sound bus swapped for this play's own (its nodes are made inside the call). */
function viaBus(a, b, fn) { const was = a.sfx; b.bus.disconnect(); b.bus.connect(a.out); a.sfx = b.bus; try { fn(); } finally { a.sfx = was; } }

// ───────────────────────── playing an entry ─────────────────────────
const START = {
  mood(e) {
    const a = fa();
    a.music.setMood(e.how.mood);
    return { stop: () => a.music.setMood(null) };
  },
  score(e) {
    const c = ensureAudio();
    const slot = (stuff.scores ||= {});
    if (!slot[e.how.key]) {
      const out = gain(c, 0); out.connect(musicBus(e.id).input); // (levels.js: this track's gain, bass reinforcement, limiter)
      slot[e.how.key] = { out, score: new SCORES[e.how.key](c, out) };
    }
    const { out, score } = slot[e.how.key];
    out.gain.cancelScheduledValues(c.currentTime); out.gain.setTargetAtTime(1, c.currentTime, 0.03);
    if (e.depth && score.setDepth) score.setDepth(Number(document.getElementById('depth-slider').value) / 100);
    score.setActive(true);
    return { stop() { score.setActive(false); out.gain.cancelScheduledValues(c.currentTime); out.gain.setTargetAtTime(0, c.currentTime, 0.05); } };
  },
  delivered(e) {
    const c = ensureAudio(), slot = (stuff.delivered ||= {}), Cls = delivery.classes[e.id];
    if (!Cls) throw new Error('its score.js has no score class');
    if (!slot[e.id]) { const out = gain(c, 0); out.connect(musicBus(e.id).input); slot[e.id] = { out, score: new Cls(c, out) }; }
    const { out, score } = slot[e.id];
    for (const i of e.how.inputs) if (typeof score[i.method] === 'function') score[i.method](delivery.values[e.id][i.id]);
    out.gain.cancelScheduledValues(c.currentTime); out.gain.setTargetAtTime(1, c.currentTime, 0.03);
    score.setActive(true);
    return { stop() { score.setActive(false); out.gain.cancelScheduledValues(c.currentTime); out.gain.setTargetAtTime(0, c.currentTime, 0.05); } };
  },
  improved(e) {
    const c = ensureAudio(), slot = (stuff.improved ||= {}), Cls = delivery.improved[e.id];
    if (!Cls) throw new Error('its module has no score class');
    if (!slot[e.id]) { const out = gain(c, 0); out.connect(musicBus(e.id).input); slot[e.id] = { out, score: new Cls(c, out) }; }
    const { out, score } = slot[e.id];
    out.gain.cancelScheduledValues(c.currentTime); out.gain.setTargetAtTime(1, c.currentTime, 0.03);
    if (e.depth && score.setDepth) score.setDepth(Number(document.getElementById('depth-slider').value) / 100);
    score.setActive(true);
    return { stop() { score.setActive(false); out.gain.cancelScheduledValues(c.currentTime); out.gain.setTargetAtTime(0, c.currentTime, 0.05); } };
  },
  sirens() { return sirensPlay(); },
  wav() { return wavPlay(); },
  speaker(e) {
    const eng = engine(), c = ctx, music = eng.L.music.amp.gain;
    music.cancelScheduledValues(c.currentTime); music.setTargetAtTime(0.35, c.currentTime, 0.03);
    if (e.how.practice !== undefined) eng.speaker.practice(e.how.practice); else eng.speaker.play(e.how.track);
    return { stop() { eng.speaker.stop(); music.cancelScheduledValues(c.currentTime); music.setTargetAtTime(0, c.currentTime, 0.03); } };
  },
  fa(e) {
    const a = fa(), b = playBus();
    viaBus(a, b, () => a.play(e.how.name, { k: e.how.k ?? 1, size: e.how.size ?? 60, snap: e.how.snap ?? 0 }));
    return b;
  },
  thunder(e) {
    const a = fa(), b = playBus();
    const th = hiddenThunder(e.how.distKm > 5 ? 11 : 3, e.how.distKm, e.how.spanKm);
    viaBus(a, b, () => a.thunder(th, { inside: e.how.inside }));
    return b;
  },
  ping(e) {
    const a = fa(), b = playBus();
    viaBus(a, b, () => a.ping(e.how.pan, e.how.k, e.how.near));
    return b;
  },
  sfx(e) {
    const c = ensureAudio(), b = playBus();
    SFX[e.how.name](c, b.bus, c.currentTime + 0.02, e.how.opts);
    return b;
  },
  bed(e) {
    const eng = engine(), c = ctx, L = eng.L[e.how.layer];
    L.lp.frequency.setTargetAtTime(e.how.lp, c.currentTime, 0.05);
    L.amp.gain.setTargetAtTime(e.how.gain, c.currentTime, 0.08);
    return { stop() { L.amp.gain.setTargetAtTime(0, c.currentTime, 0.05); } };
  },
  flight(e) {
    const a = flightAudio('fl'), st = { active: true, throttle: 0, boost: false, sc: 1, ...e.how.state };
    // (hull: the hull's voice over it, src/audio/hull-voice.js on this page's clock, as the pilot plays it (src/ui/pilot/redline.js: k x 0.8): held at `bar` of `rated`,
    // or a dive from `bar` after 3 s at `dive.rate` bar a second down to `dive.to`, then held (the pops, then the ticks))
    const H = e.how.hull, hv = H ? newHullVoice(7) : null, t0 = a.ctx.currentTime;
    const hull = () => {
      if (!hv) return;
      const t = a.ctx.currentTime - t0, bar = H.dive ? Math.min(H.dive.to, H.bar + H.dive.rate * Math.max(0, t - 3)) : H.bar;
      for (const x of hullVoiceStep(hv, { t: 100 + t, bar, rated: H.rated })) a.play(x.name, { k: x.k * 0.8, pitch: x.pitch });
    };
    const tick = () => { a.update(st, 0.05); hull(); };
    tick();
    const timer = setInterval(tick, 50);
    return { stop() { clearInterval(timer); a.update({ active: false }, 0.05); } };
  },
};

// the page's state: what plays, per group
// the delivered scores (dev/scores.json): each one's class (loaded when first played) and its inputs' values
const delivery = { classes: {}, values: {}, improved: {} };
async function loadImproved(e) {
  if (delivery.improved[e.id] !== undefined) return;
  const mod = await import(new URL(`../audio/improved/${e.how.module}`, import.meta.url).href);
  delivery.improved[e.id] = mod[e.how.cls] || null;
}
async function loadDelivered(e) {
  if (delivery.classes[e.id] !== undefined) return;
  const mod = await import(new URL(`../../${e.how.module}`, import.meta.url).href);
  delivery.classes[e.id] = Object.values(mod).find((v) => typeof v === 'function' && v.prototype && typeof v.prototype.setActive === 'function') || null;
}

const runs = new Map(); // entry id -> { handle, timer }
const buttons = new Map(); // entry id -> button

function setRunning(id, on) {
  const b = buttons.get(id);
  if (!b) return;
  b.textContent = on ? '■' : '▶';
  b.setAttribute('aria-pressed', on ? 'true' : 'false');
  b.setAttribute('aria-label', `${on ? 'Stop' : 'Play'} ${b.dataset.title}`);
  b.closest('li').classList.toggle('on', on);
}

export function stop(id) {
  const r = runs.get(id);
  if (!r) return;
  runs.delete(id);
  clearTimeout(r.timer);
  try { r.handle.stop(); } catch (err) { console.warn('stop failed', id, err); }
  setRunning(id, false);
}
export function stopGroup(group) { for (const e of entriesOf(group)) stop(e.id); }
export function stopAll() { for (const id of [...runs.keys()]) stop(id); }

export async function play(id) {
  const e = ENTRIES.find((x) => x.id === id);
  if (!e) throw new Error(`no entry ${id}`);
  const c = ensureAudio();
  if (c.state !== 'running') await c.resume();
  if (e.how.type === 'improved') { try { await loadImproved(e); } catch (err) { console.error('load failed', id, err); setStatus(`${e.title}: ${err.message}`, true); return; } }
  if (e.how.type === 'delivered') { try { await loadDelivered(e); } catch (err) { console.error('load failed', id, err); setStatus(`${e.title}: ${err.message}`, true); return; } }
  stopGroup(e.group); // one thing at a time in a group
  let handle;
  try { handle = START[e.how.type](e); } catch (err) { console.error('play failed', id, err); setStatus(`${e.title}: ${err.message}`, true); return; }
  const run = { handle, timer: null };
  runs.set(id, run);
  setRunning(id, true);
  if (e.dur) run.timer = setTimeout(() => { if (runs.get(id) === run) { runs.delete(id); try { handle.release ? handle.release(500) : handle.stop(); } catch { /* done */ } setRunning(id, false); } }, e.dur * 1000 + 400);
}
const toggle = (id) => (runs.has(id) ? stop(id) : play(id));

// ───────────────────────── the page ─────────────────────────
const $ = (id) => document.getElementById(id);
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
function setStatus(text, bad = false) { const s = $('status'); s.textContent = text; s.classList.toggle('bad', bad); }

function row(e) {
  const b = h('button', { class: 'play', type: 'button', 'data-id': e.id, 'data-title': e.title, 'aria-pressed': 'false', 'aria-label': `Play ${e.title}`, onclick: () => toggle(e.id) }, '▶');
  buttons.set(e.id, b);
  const li = h('li', { id: `e-${e.id}`, class: 'entry' },
    b,
    h('div', { class: 'what' }, h('b', { text: e.title }), h('span', { class: 'use', text: e.use })));
  if (e.depth) {
    li.querySelector('.what').append(h('label', { class: 'slider' }, 'Depth ',
      h('input', { id: 'depth-slider', type: 'range', min: 0, max: 100, value: 45, 'aria-label': 'Gas giant descent depth',
        oninput: (ev) => { const s = stuff.scores && stuff.scores.giant; if (s) s.score.setDepth(Number(ev.target.value) / 100); $('depth-out').textContent = `${ev.target.value}%`; } }),
      h('output', { id: 'depth-out', text: '45%' }), ' (0 at the cloud tops, 100 at the bottom)'));
  }
  if (e.how.type === 'delivered') {
    delivery.values[e.id] = Object.fromEntries(e.how.inputs.map((i) => [i.id, i.value]));
    for (const i of e.how.inputs) {
      li.querySelector('.what').append(h('label', { class: 'slider' }, `${i.label} `,
        h('input', { type: 'range', min: i.min, max: i.max, step: (i.max - i.min) / 100, value: i.value, 'data-input': i.id, 'aria-label': `${e.title}: ${i.label}`,
          oninput: (ev) => { const v = Number(ev.target.value); delivery.values[e.id][i.id] = v; ev.target.nextElementSibling.textContent = String(Math.round(v * 100) / 100); const run = stuff.delivered && stuff.delivered[e.id]; if (run && typeof run.score[i.method] === 'function') run.score[i.method](v); } }),
        h('output', { text: String(i.value) }), h('span', { class: 'dim', text: ` (${i.method}, ${i.min} to ${i.max})` })));
    }
  }
  if (e.panel === 'sirens') li.append(h('div', { id: 'sirens-panel', class: 'panel' }));
  if (e.panel === 'wav') li.append(wavPanel());
  return li;
}

async function addDelivered() {
  try {
    const res = await fetch(new URL('../../dev/scores.json', import.meta.url));
    if (!res.ok) throw new Error(`dev/scores.json: HTTP ${res.status}`);
    const list = deliveredEntries(await res.json());
    if (!list.length) return;
    ENTRIES.push(...list); GROUPS.push(DELIVERED_GROUP);
  } catch (err) { console.warn('no delivered scores', err); }
}

function build() {
  const nav = $('nav'), main = $('groups');
  for (const g of GROUPS) {
    const list = entriesOf(g.id);
    nav.append(h('a', { href: `#g-${g.id}`, text: g.title }));
    main.append(h('section', { id: `g-${g.id}`, class: `group ${g.kind}` },
      h('h2', {}, g.title, h('span', { class: 'count', text: ` ${list.length}` }), h('button', { class: 'stopgroup', type: 'button', onclick: () => stopGroup(g.id), text: 'stop' })),
      h('p', { class: 'note', text: g.note }),
      h('ul', { class: 'entries' }, list.map(row))));
  }
  const vol = $('volume');
  vol.value = Math.round(volume() * 100);
  $('volume-out').textContent = `${vol.value}%`;
  vol.addEventListener('input', () => {
    store.set(KEY_VOL, String(vol.value / 100));
    $('volume-out').textContent = `${vol.value}%`;
    if (master) master.gain.setTargetAtTime(vol.value / 100, ctx.currentTime, 0.02);
  });
  $('stop-all').addEventListener('click', stopAll);
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') stopAll(); });
  const bar = $('meter-bar');
  const draw = () => { const l = level(), db = l > 1e-5 ? 20 * Math.log10(l) : -100; bar.style.width = `${Math.max(0, Math.min(100, (db + 60) / 60 * 100))}%`; bar.classList.toggle('hot', db > -6); requestAnimationFrame(draw); };
  requestAnimationFrame(draw);
  buildSirensPanel();
  setStatus('Press any ▶. The page makes no sound until you do.');
}

// ───────────────────────── the original recording ─────────────────────────
const wav = { file: null, buffer: null, loop: true, src: null, out: null };

function wavPanel() {
  return h('div', { class: 'panel', id: 'wav-panel' },
    h('label', { class: 'file' }, 'WAV file ', h('input', { id: 'wav-file', type: 'file', accept: '.wav,audio/wav,audio/x-wav,audio/*', onchange: onWavFile })),
    h('label', { class: 'check' }, h('input', { id: 'wav-loop', type: 'checkbox', checked: true, onchange: (ev) => { wav.loop = ev.target.checked; if (wav.src) wav.src.loop = wav.loop; } }), ' loop'),
    h('span', { id: 'wav-info', class: 'info', text: 'No file chosen. It is played from your disk and never stored.' }));
}
function onWavFile(ev) {
  wav.file = ev.target.files[0] || null; wav.buffer = null;
  $('wav-info').textContent = wav.file ? `${wav.file.name} (${(wav.file.size / 1048576).toFixed(1)} MB), ready` : 'No file chosen.';
  refreshCompare();
}
async function wavBuffer() {
  if (wav.buffer) return wav.buffer;
  if (!wav.file) throw new Error('pick the WAV file first');
  $('wav-info').textContent = `${wav.file.name}: reading…`;
  const data = await wav.file.arrayBuffer();
  wav.buffer = await ensureAudio().decodeAudioData(data);
  $('wav-info').textContent = `${wav.file.name}: ${Math.floor(wav.buffer.duration / 60)}:${String(Math.round(wav.buffer.duration % 60)).padStart(2, '0')}, ${wav.buffer.numberOfChannels} channels, ${wav.buffer.sampleRate} Hz`;
  return wav.buffer;
}
/** Start the recording at a context time; returns its handle. */
function wavStart(when, out) {
  const c = ctx, s = c.createBufferSource();
  s.buffer = wav.buffer; s.loop = wav.loop; s.connect(out); s.start(when);
  return s;
}
function wavPlay() {
  const c = ensureAudio();
  if (!wav.file) { setStatus('Pick the WAV file first (the file box under "The original recording").', true); throw new Error('pick the WAV file first'); }
  const out = gain(c, 1); out.connect(master);
  let stopped = false, src = null;
  wavBuffer().then(() => { if (stopped) return; src = wavStart(c.currentTime + 0.05, out); wav.src = src; }).catch((err) => setStatus(`The WAV could not be read: ${err.message}`, true));
  return { stop() { stopped = true; out.gain.setTargetAtTime(0, c.currentTime, 0.05); if (src) { try { src.stop(c.currentTime + 0.3); } catch { /* ended */ } } wav.src = null; setTimeout(() => out.disconnect(), 500); } };
}

// ───────────────────────── Cosmic Sirens ─────────────────────────
const sirens = { arr: null, score: null, out: null, ab: 'rebuild', origOut: null, origSrc: null, msg: '' };
function loadArr() {
  const saved = store.get(KEY_ARR);
  if (saved) { const r = importArrangement(saved); if (r.ok) return r.arrangement; store.del(KEY_ARR); }
  return defaultArrangement();
}
function sirensScore() {
  if (sirens.score) return sirens.score;
  const c = ensureAudio();
  sirens.out = gain(c, 1); sirens.out.connect(musicBus('sirens').input);
  sirens.score = new SirensScore(c, sirens.out, sirens.arr);
  return sirens.score;
}
function sirensPlay() {
  const s = sirensScore(), c = ctx;
  let stopped = false, orig = null;
  const go = (withOriginal) => {
    if (stopped) return;
    const when = c.currentTime + 0.05; // (the original starts on the same tick: they run in step, for A/B)
    sirens.out.gain.cancelScheduledValues(c.currentTime); sirens.out.gain.setTargetAtTime(sirens.ab === 'rebuild' ? 1 : 0, c.currentTime, 0.03);
    if (withOriginal) {
      const out = gain(c, sirens.ab === 'original' ? 1 : 0); out.connect(master);
      orig = { out, src: wavStart(when, out) }; sirens.origOut = out;
    }
    s.setActive(true, when);
  };
  if (wav.file) wavBuffer().then(() => go(true)).catch((err) => { setStatus(`The WAV could not be read: ${err.message}`, true); go(false); });
  else go(false);
  return {
    stop() {
      stopped = true; s.setActive(false);
      if (orig) { const o = orig; try { o.src.stop(c.currentTime + 0.3); } catch { /* ended */ } o.out.gain.setTargetAtTime(0, c.currentTime, 0.05); setTimeout(() => o.out.disconnect(), 500); orig = null; sirens.origOut = null; }
    },
  };
}
function applySirens(arr, { rerender = true } = {}) {
  const v = validateArrangement(arr);
  if (!v.ok) { sirens.msg = `Not applied: ${v.errors[0]}`; renderSirens(); return; }
  sirens.arr = arr; sirens.msg = '';
  if (isDefault(arr)) store.del(KEY_ARR); else store.set(KEY_ARR, JSON.stringify(arr));
  if (sirens.score) sirens.score.setArrangement(arr);
  if (rerender) renderSirens(); else updateSirensInfo();
}
function updateSirensInfo() {
  const el = $('sirens-info');
  if (!el) return;
  const a = sirens.arr, info = summarize(a);
  el.textContent = `loop ${fmt(loopLength(a))}, ${info.sectionsOn} of ${info.sections} sections on${isDefault(a) ? '' : ', edited (kept in this browser)'}`;
}
function refreshCompare() { const sel = $('sirens-ab'); if (sel) sel.querySelector('option[value=original]').disabled = !wav.file; }

const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const secs = (n) => `${Math.round(n * 10) / 10} s`;

function buildSirensPanel() {
  sirens.arr = loadArr();
  renderSirens();
  setInterval(updateSirensLive, 250);
}

function slider(label, value, min, max, step, onInput, fmtv = (x) => x) {
  const out = h('output', { text: fmtv(value) });
  return h('label', { class: 'slider' }, label, ' ', h('input', { type: 'range', min, max, step, value, 'aria-label': label, oninput: (ev) => { out.textContent = fmtv(Number(ev.target.value)); onInput(Number(ev.target.value)); } }), out);
}

function renderSirens() {
  const root = $('sirens-panel');
  if (!root) return;
  const open = new Set([...root.querySelectorAll('details[open]')].map((d) => d.dataset.key));
  const a = sirens.arr, info = summarize(a);
  const apply = (next) => applySirens(next);
  const kinds = h('div', { class: 'kinds' }, h('b', { text: 'Everywhere: ' }),
    PART_ORDER.map((id) => {
      const st = info.parts[id];
      return h('label', { class: 'check', title: PARTS[id].about }, h('input', { type: 'checkbox', 'data-kind': id, checked: st.on > 0, onchange: (ev) => apply(setPartEverywhere(sirens.arr, id, ev.target.checked)) }), ` ${PARTS[id].label} `, h('span', { class: 'dim', text: `${st.on}/${st.total}` }));
    }));
  const sections = h('ol', { class: 'sections' }, a.sections.map((s, i) => {
    const start = sectionStart(a, s.id);
    const key = `s:${s.id}`;
    const parts = s.parts.map((p) => {
      const isDrone = p.id === 'drone', n = isDrone ? p.steps.length : p.voices.length;
      const tones = isDrone ? null : h('details', { class: 'tones', 'data-key': `${key}/${p.id}` }, h('summary', { text: `${n} tone${n === 1 ? '' : 's'}` }),
        h('div', { class: 'chips' }, p.voices.map((vc, k) => h('label', { class: `chip${vc.off ? ' off' : ''}`, title: `${vc.note} at ${vc.at} s, ${secs(vc.dur)} long, level ${vc.amp}` },
          h('input', { type: 'checkbox', checked: !vc.off, onchange: (ev) => apply(setVoiceEnabled(sirens.arr, s.id, p.id, k, ev.target.checked)) }), ` ${vc.note} +${vc.at}`))));
      return h('li', { class: `part${p.enabled ? '' : ' off'}`, 'data-part': p.id },
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: p.enabled, 'aria-label': `${PARTS[p.id] ? PARTS[p.id].label : p.id} in ${s.name}`, onchange: (ev) => apply(setPartEnabled(sirens.arr, s.id, p.id, ev.target.checked)) }), ` ${PARTS[p.id] ? PARTS[p.id].label : p.id}`),
        isDrone ? h('span', { class: 'dim', text: Object.keys(Object.assign({}, ...p.steps.map((x) => x.levels))).join(' ') }) : tones,
        slider('level', p.level, 0, 2, 0.05, (x) => { clearTimeout(slider.t); slider.t = setTimeout(() => applySirens(setPartLevel(sirens.arr, s.id, p.id, x), { rerender: false }), 160); }, (x) => x.toFixed(2)));
    });
    return h('li', { class: `section${s.enabled ? '' : ' off'}`, 'data-id': s.id },
      h('details', { 'data-key': key, open: open.has(key) },
        h('summary', {},
          h('label', { class: 'check', onclick: (ev) => ev.stopPropagation() }, h('input', { type: 'checkbox', checked: s.enabled, 'aria-label': `Play ${s.name}`, onchange: (ev) => apply(setSectionEnabled(sirens.arr, s.id, ev.target.checked)) })),
          h('span', { class: 'sname', text: s.name }),
          h('span', { class: 'when', text: s.enabled ? `${fmt(start)} in the loop, ${secs(s.length)} (recording ${fmt(s.from)})` : `off (recording ${fmt(s.from)})` })),
        h('p', { class: 'about', text: s.about }),
        h('ul', { class: 'parts' }, parts),
        h('div', { class: 'sbuttons' },
          h('button', { type: 'button', disabled: i === 0, onclick: () => apply(moveSection(sirens.arr, s.id, i - 1)), text: '▲ earlier' }),
          h('button', { type: 'button', disabled: i === a.sections.length - 1, onclick: () => apply(moveSection(sirens.arr, s.id, i + 1)), text: '▼ later' }),
          h('button', { type: 'button', onclick: () => apply(duplicateSection(sirens.arr, s.id)), text: 'repeat it' }),
          h('button', { type: 'button', disabled: a.sections.length < 2, onclick: () => apply(removeSection(sirens.arr, s.id)), text: 'remove' }),
          h('button', { type: 'button', disabled: !s.enabled, onclick: () => playFrom(s.id), text: '▶ from here' }))));
  }));
  root.replaceChildren(
    h('div', { class: 'srow' }, h('b', { id: 'sirens-pos', text: 'stopped' }), h('span', { id: 'sirens-stats', class: 'dim' }), h('span', { id: 'sirens-info', class: 'dim' })),
    h('div', { class: 'srow' },
      slider('level', a.master, 0, 1.2, 0.01, (x) => applySirens(setMaster(sirens.arr, x), { rerender: false }), (x) => x.toFixed(2)),
      slider('darkness (Hz)', a.tone.lowpassHz, 400, 8000, 50, (x) => applySirens(setTone(sirens.arr, 'lowpassHz', x), { rerender: false }), (x) => `${x}`),
      slider('room', a.tone.reverb, 0, 0.6, 0.01, (x) => applySirens(setTone(sirens.arr, 'reverb', x), { rerender: false }), (x) => x.toFixed(2)),
      slider('bass lift', a.tone.bassLift, 0, 1, 0.05, (x) => applySirens(setTone(sirens.arr, 'bassLift', x), { rerender: false }), (x) => x.toFixed(2))),
    h('div', { class: 'srow' }, h('label', { class: 'slider' }, 'Hear ', h('select', { id: 'sirens-ab', 'aria-label': 'Which to hear', onchange: onAB }, h('option', { value: 'rebuild', text: 'the rebuild' }), h('option', { value: 'original', text: 'the original recording (in step)', disabled: !wav.file }))),
      h('span', { class: 'dim', text: 'Start the rebuild with the WAV chosen (below) and the original runs silently in step, so you can switch while it plays.' })),
    kinds,
    h('div', { class: 'srow' },
      h('button', { type: 'button', onclick: () => applySirens(defaultArrangement()), text: 'Reset to the original arrangement' }),
      h('button', { id: 'sirens-export', type: 'button', onclick: exportSirens, text: 'Export JSON' }),
      h('label', { class: 'file' }, 'Import JSON ', h('input', { id: 'sirens-import', type: 'file', accept: '.json,application/json', onchange: importSirens })),
      h('span', { id: 'sirens-msg', class: `msg${sirens.msg ? ' bad' : ''}`, text: sirens.msg })),
    sections);
  const ab = $('sirens-ab'); if (ab) { ab.value = sirens.ab; refreshCompare(); }
  for (const d of root.querySelectorAll('details')) d.open = open.has(d.dataset.key);
  updateSirensInfo();
  updateSirensLive();
}

function onAB(ev) {
  sirens.ab = ev.target.value;
  const c = ctx;
  if (!c) return;
  if (sirens.out) sirens.out.gain.setTargetAtTime(sirens.ab === 'rebuild' ? 1 : 0, c.currentTime, 0.05);
  if (sirens.origOut) sirens.origOut.gain.setTargetAtTime(sirens.ab === 'original' ? 1 : 0, c.currentTime, 0.05);
}
async function playFrom(id) {
  const eid = 'sirens';
  if (!runs.has(eid)) await play(eid);
  if (sirens.score && sirens.score.active) sirens.score.restartAt(sectionStart(sirens.arr, id));
}
function exportSirens() {
  const blob = new Blob([exportArrangement(sirens.arr)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: 'cosmic-sirens-arrangement.json' });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  sirens.msg = ''; setStatus('Exported cosmic-sirens-arrangement.json. Hand it back to make it the default.');
}
async function importSirens(ev) {
  const file = ev.target.files[0];
  if (!file) return;
  const r = importArrangement(await file.text());
  if (!r.ok) { sirens.msg = `Not imported: ${r.errors.slice(0, 3).join('; ')}`; renderSirens(); return; }
  applySirens(r.arrangement);
  setStatus(`Imported ${file.name}.`);
}
function updateSirensLive() {
  const pos = $('sirens-pos'), st = $('sirens-stats');
  if (!pos) return;
  const s = sirens.score, p = s && s.position();
  if (p) {
    const sec = sirens.arr.sections.find((x) => x.id === p.id);
    pos.textContent = `${sec ? sec.name : p.id}: ${fmt(p.offset)} in, lap ${p.lap + 1}`;
    st.textContent = `scheduled so far: ${Object.entries(s.stats.byPart).map(([k, v]) => `${k} ${v}`).join(', ') || 'drone only'}`;
  } else { pos.textContent = 'stopped'; st.textContent = ''; }
  for (const li of document.querySelectorAll('#sirens-panel .section')) li.classList.toggle('now', !!p && li.dataset.id === p.id);
}

// for the QA scripts
globalThis.audioTest = {
  play, stop, stopAll, level, entries: ENTRIES, runs: () => [...runs.keys()],
  ctx: () => ctx, sirens: () => sirens, wav: () => wav,
};
addDelivered().then(build);
