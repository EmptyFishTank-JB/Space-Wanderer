// The score generator's dev page (dev/score-generator.html): the controls, the plan as text, play through the game's music
// bus, A/B against any track of the audio test page, and presets (data/score-presets.json). The generator itself is
// src/audio/generator/ (pure); this file is only the page.
import { generatePlan, GeneratedScore, GENERATED_TABLE, GENERATED_LEVEL_ID, describePlan, normalizeSettings, DEFAULT_SETTINGS, NOTE_NAMES, MODE_NAMES, PALETTE_KEYS } from '../audio/generator/index.js';
import { createMusicBus } from '../audio/levels.js';
import { gainOf, levelAt } from '../audio/volume.js';
import { gain } from '../audio/synth.js';
import { ENTRIES } from './audio-catalog.js';

const $ = (id) => document.getElementById(id);
const store = {
  get(k) { try { return globalThis.localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { globalThis.localStorage.setItem(k, v); } catch { /* fine */ } },
};
const KEY = 'space-wanderer.scoregen.state';
const AXES = [['tense', 'calm', 'tense'], ['cold', 'warm', 'cold'], ['dense', 'sparse', 'dense'], ['bright', 'dark', 'bright'], ['vast', 'grounded', 'vast']];

let ctx = null, master = null, plan = null, genBus = null, score = null, other = null, playing = null; // playing: 'gen' | 'ab' | null
const setStatus = (t, bad = false) => { $('status').textContent = t; $('status').classList.toggle('bad', bad); };

// ─── building the controls ───
for (const [k, lo, hi] of AXES) {
  const row = document.createElement('div'); row.className = 'axis';
  row.innerHTML = `<span class="l">${lo}</span><input type="range" id="ax-${k}" min="0" max="100" value="${DEFAULT_SETTINGS[k] * 100}" aria-label="${lo} to ${hi}"><span class="r">${hi}</span><output id="ax-${k}-out"></output>`;
  $('axes').append(row);
}
$('key').innerHTML = ['<option value="seed">seed picks</option>', ...NOTE_NAMES.map((n) => `<option>${n}</option>`)].join('');
$('scale').innerHTML = ['<option value="seed">seed picks</option>', ...MODE_NAMES.map((n) => `<option>${n}</option>`)].join('');
for (const k of PALETTE_KEYS) {
  const l = document.createElement('label'); l.className = 'pal';
  l.innerHTML = `${k} <input type="range" id="pal-${k}" min="0" max="100" value="${DEFAULT_SETTINGS.palette[k] * 100}" aria-label="${k}"><output id="pal-${k}-out"></output>`;
  $('palette').append(l);
}

function readSettings() {
  const s = { drive: $('drive').value, tempo: [+$('tempoLo').value, +$('tempoHi').value], key: $('key').value, scale: $('scale').value, barsPerSection: +$('bars').value, sections: +$('sections').value, palette: {} };
  for (const [k] of AXES) s[k] = +$(`ax-${k}`).value / 100;
  for (const k of PALETTE_KEYS) s.palette[k] = +$(`pal-${k}`).value / 100;
  return normalizeSettings(s);
}
function writeSettings(raw) {
  const s = normalizeSettings(raw);
  for (const [k] of AXES) $(`ax-${k}`).value = Math.round(s[k] * 100);
  for (const k of PALETTE_KEYS) $(`pal-${k}`).value = Math.round(s.palette[k] * 100);
  $('drive').value = s.drive; $('tempoLo').value = s.tempo[0]; $('tempoHi').value = s.tempo[1]; $('key').value = s.key; $('scale').value = s.scale; $('bars').value = s.barsPerSection; $('sections').value = s.sections;
  outputs();
}
function outputs() {
  for (const [k] of AXES) $(`ax-${k}-out`).textContent = `${$(`ax-${k}`).value}%`;
  for (const k of PALETTE_KEYS) $(`pal-${k}-out`).textContent = `${$(`pal-${k}`).value}%`;
  $('intensity-out').textContent = `${$('intensity').value}%`;
}
const seedValue = () => { const t = $('seed').value.trim() || '1'; return /^-?\d+$/.test(t) ? +t : t; };
const randomSeed = () => `${['dusk', 'ember', 'tide', 'frost', 'glass', 'moss', 'iron', 'halo'][Math.floor(Math.random() * 8)]}-${Math.floor(Math.random() * 9000 + 100)}`;
const remember = () => store.set(KEY, JSON.stringify({ seed: $('seed').value, settings: readSettings() }));

// ─── the plan ───
function generate() {
  plan = generatePlan(seedValue(), readSettings());
  $('stale').textContent = '';
  const st = plan.stats;
  $('plan').textContent = [...describePlan(plan), '',
    `${st.events} events (${st.eventsPerBar}/bar), ${st.layerCount} layers on average, mean note ${st.meanDur} steps, chord roughness ${st.chordDissonance.toFixed(3)}`,
    `loudness: the plan's own gain is ${plan.level.gainDb >= 0 ? '+' : ''}${plan.level.gainDb} dB (modeled ${plan.level.estLufs} LUFS before it, aiming at -17 through the music bus)`].join('\n');
  $('sections-bar').innerHTML = plan.sections.map((s, i) => `<span class="sec" data-i="${i}">${s.id} · ${s.role} · ${s.bars} bars</span>`).join('');
  remember();
  return plan;
}
for (const el of document.querySelectorAll('input, select')) el.addEventListener('input', () => { outputs(); if (el.id === 'intensity') { score?.setIntensity(+el.value / 100); return; } if (el.id === 'volume' || el.id === 'ab' || el.id === 'pname') return; $('stale').textContent = '(settings changed: Generate to hear them)'; });

// ─── audio ───
function ensureAudio() {
  if (ctx) return ctx;
  ctx = new AudioContext();
  master = gain(ctx, gainOf(+$('volume').value));
  master.connect(ctx.destination);
  return ctx;
}
function stopAll() {
  if (score) { score.setActive(false); const s = score; setTimeout(() => s.dispose(), 4000); score = null; }
  if (other) { other.score.setActive(false); const o = other; setTimeout(() => { o.score.dispose?.(); o.bus.disconnect(); }, 4000); other = null; }
  playing = null;
}
function playGenerated() {
  stopAll();
  const c = ensureAudio(); c.resume?.();
  if (!plan || $('stale').textContent) generate();
  genBus ||= createMusicBus(c, master, GENERATED_LEVEL_ID, { table: GENERATED_TABLE });
  score = new GeneratedScore(c, genBus.input, { plan, intensity: +$('intensity').value / 100 });
  score.setActive(true); playing = 'gen';
  setStatus(`Playing ${plan.key.name} ${plan.key.mode}, ${plan.bpm} BPM, seed ${plan.seed}.`);
}
const AB = {
  cosmic: ['cosmic-score', 'CosmicScore'], planet: ['planet-score', 'PlanetScore'], horizon: ['horizon-score', 'HorizonScore'], mining: ['mining-score', 'MiningScore'],
  'mining-heavy': ['mining-score-heavy', 'MiningScoreHeavy'], 'mining-rings': ['mining-rings-score', 'MiningRingsScore'], giant: ['giant-score', 'GiantScore'], combat: ['combat-score', 'CombatScore'],
  'last-stand': ['last-stand-score', 'LastStandScore'], 'far-shore': ['far-shore-score', 'FarShoreScore'],
};
const abEntries = ENTRIES.filter((e) => e.group === 'music' && ['score', 'improved', 'sirens'].includes(e.how.type));
$('ab').innerHTML = abEntries.map((e) => `<option value="${e.id}">${e.title}</option>`).join('');
async function playOther() {
  const e = abEntries.find((x) => x.id === $('ab').value);
  try {
    let Cls, mod;
    if (e.how.type === 'score') { const [f, n] = AB[e.how.key]; Cls = (await import(`../audio/${f}.js`))[n]; }
    else if (e.how.type === 'improved') { mod = await import(`../audio/improved/${e.how.module}`); Cls = mod[e.how.cls]; }
    else { mod = await import('../audio/sirens-score.js'); }
    stopAll();
    const c = ensureAudio(); c.resume?.();
    const bus = createMusicBus(c, master, e.id);
    const s = e.how.type === 'sirens' ? new mod.SirensScore(c, bus.input, mod.defaultArrangement()) : new Cls(c, bus.input);
    s.setActive(true); other = { score: s, bus }; playing = 'ab';
    setStatus(`Playing ${e.title} (from the audio test page's list), at its own calibrated loudness.`);
  } catch (err) { console.error(err); setStatus(`${e.title}: ${err.message}`, true); }
}

// ─── the readout ───
setInterval(() => {
  const el = $('pos');
  if (!score || playing !== 'gen') { el.textContent = playing === 'ab' ? 'playing a game track' : 'stopped'; document.querySelectorAll('.sec').forEach((e) => e.classList.remove('now')); return; }
  const p = score.position();
  el.textContent = `lap ${p.lap + 1} · section ${p.section} · bar ${p.barInSection + 1}/${score.plan.sections[p.sectionIndex].bars} (${p.bar + 1}/${score.plan.loopBars} in the loop)`;
  document.querySelectorAll('.sec').forEach((e) => e.classList.toggle('now', +e.dataset.i === p.sectionIndex));
}, 150);

// ─── presets ───
function presetJson() { return { id: $('pname').value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'preset', name: $('pname').value.trim() || 'Preset', seed: seedValue(), settings: readSettings() }; }
function load(p) { $('seed').value = p.seed; $('pname').value = p.name; writeSettings(p.settings); generate(); setStatus(`Loaded "${p.name}".`); }
async function loadPresets() {
  try {
    const data = await (await fetch(new URL('../../data/score-presets.json', import.meta.url))).json();
    $('presets').innerHTML = '';
    for (const p of data.presets) {
      const li = document.createElement('li'); li.className = 'preset';
      li.innerHTML = `<b>${p.name}</b><span>${p.note || ''}${p.measured ? ` (measured ${p.measured.lufs} LUFS)` : ''}</span>`;
      const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Load'; b.addEventListener('click', () => load(p)); li.append(b);
      const b2 = document.createElement('button'); b2.type = 'button'; b2.textContent = 'Load + play'; b2.addEventListener('click', () => { load(p); playGenerated(); }); li.append(b2);
      $('presets').append(li);
    }
  } catch (err) { $('presets').textContent = `The presets file could not be read (${err.message}).`; }
}
$('save').addEventListener('click', () => {
  const p = presetJson(), a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(p, null, 2) + '\n'], { type: 'application/json' })); a.download = `${p.id}.score-preset.json`; a.click();
  setStatus(`Saved ${a.download}; add it to data/score-presets.json to keep it.`);
});
$('copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(JSON.stringify(presetJson(), null, 2)); setStatus('Preset JSON copied.'); } catch (err) { setStatus(`Could not copy: ${err.message}`, true); } });

// ─── wiring ───
$('generate').addEventListener('click', () => { generate(); if (playing === 'gen') playGenerated(); });
$('random').addEventListener('click', () => { $('seed').value = randomSeed(); generate(); });
$('regenerate').addEventListener('click', () => { $('seed').value = randomSeed(); generate(); if (playing === 'gen') playGenerated(); });
$('play').addEventListener('click', playGenerated);
$('stop').addEventListener('click', () => { stopAll(); setStatus('Stopped.'); });
$('ab-play').addEventListener('click', playOther);
$('ab-back').addEventListener('click', playGenerated);
$('volume').addEventListener('input', () => { if (master) master.gain.setTargetAtTime(gainOf(+$('volume').value), ctx.currentTime, 0.03); store.set('space-wanderer.audiotest.volume', String(+$('volume').value / 100)); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { stopAll(); setStatus('Stopped.'); } });
void levelAt;

try { const saved = JSON.parse(store.get(KEY) || 'null'); if (saved) { $('seed').value = saved.seed; writeSettings(saved.settings); } } catch { /* first visit */ }
outputs(); generate(); loadPresets();
window.scoreGenerator = { generate, readSettings, writeSettings, playGenerated, get plan() { return plan; }, get score() { return score; } };
