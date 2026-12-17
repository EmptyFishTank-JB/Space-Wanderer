import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { GROUPS, ENTRIES, entriesOf } from '../src/dev/audio-catalog.js';

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const flight = src('src/audio/flightsound.js'), synth = src('src/audio/synth.js'), engine = src('src/audio/engine.js');

test('the audio test page lists every sound FlightAudio.play can make', () => {
  const body = flight.slice(flight.indexOf('switch (name) {'), flight.indexOf('// ───────── the score'));
  const names = [...body.matchAll(/case '(\w+)':/g)].map((m) => m[1]);
  assert.ok(names.length >= 38, `found ${names.length} cases`);
  const listed = new Set(ENTRIES.filter((e) => e.how.type === 'fa').map((e) => e.how.name));
  for (const n of names) assert.ok(listed.has(n), `FlightAudio.play('${n}') is on the page`);
  for (const n of listed) assert.ok(names.includes(n), `'${n}' on the page is a real FlightAudio sound`);
  // and the other two ways in
  assert.ok(ENTRIES.some((e) => e.how.type === 'thunder') && ENTRIES.some((e) => e.how.type === 'ping'));
});

test('it lists every one-shot recipe in synth.js and every layer of the ship\'s bed in engine.js', () => {
  const recipes = [...synth.slice(synth.indexOf('export const SFX')).matchAll(/^  (\w+)\(ctx, out, when/gm)].map((m) => m[1]);
  assert.ok(recipes.length >= 20);
  const used = new Set(ENTRIES.filter((e) => e.how.type === 'sfx').map((e) => e.how.name));
  for (const r of recipes) assert.ok(used.has(r), `SFX.${r} is on the page`);
  for (const u of used) assert.ok(recipes.includes(u), `SFX.${u} exists`);
  // the continuous layers (the ones with sources of their own, not the shot-only buses)
  const build = engine.slice(engine.indexOf('buildLayers() {'), engine.indexOf("// ── shot-only buses"));
  const layers = [...build.matchAll(/this\.layer\('(\w+)'/g)].map((m) => m[1]).filter((n) => n !== 'music');
  assert.ok(layers.length >= 20);
  const bed = new Set(ENTRIES.filter((e) => e.how.type === 'bed').map((e) => e.how.layer));
  for (const l of layers) assert.ok(bed.has(l), `layer ${l} is on the page`);
  for (const b of bed) assert.ok(layers.includes(b), `layer ${b} exists`);
  // and the layers FlightAudio.update drives
  const flightLayers = ['engine', 'thrust', 'drone', 'streak', 'roar', 'whine', 'beam'];
  for (const l of flightLayers) assert.ok(new RegExp(`\\b${l}:`).test(flight), `FlightAudio has a ${l} layer`);
  assert.ok(ENTRIES.filter((e) => e.how.type === 'flight').length >= 10);
});

test('it lists every score: the game\'s three moods, Codex\'s ten and Cosmic Sirens', () => {
  const moods = [...flight.matchAll(/^  (explore|combat|station): \{ bpm/gm)].map((m) => m[1]);
  assert.deepEqual(moods.sort(), ['combat', 'explore', 'station']);
  for (const m of moods) assert.ok(ENTRIES.some((e) => e.how.type === 'mood' && e.how.mood === m), `mood ${m}`);
  const files = readdirSync(new URL('../src/audio/', import.meta.url)).filter((f) => /-score(-heavy)?\.js$/.test(f) && f !== 'sirens-score.js');
  assert.equal(files.length, 10);
  const keys = ENTRIES.filter((e) => e.how.type === 'score').map((e) => e.how.key);
  assert.equal(new Set(keys).size, 10);
  const page = src('src/dev/audiotest.js');
  for (const f of files) assert.ok(page.includes(`./audio/${f}`) || page.includes(`../audio/${f}`), `${f} is imported by the page`);
  for (const k of keys) assert.ok(new RegExp(`['"]?${k}['"]?:\\s*\\w+Score`).test(page), `${k} has a class on the page`);
  assert.ok(ENTRIES.some((e) => e.how.type === 'sirens') && ENTRIES.some((e) => e.how.type === 'wav'));
  assert.ok(ENTRIES.find((e) => e.id === 'score-giant').depth, 'Crush Depth has its depth slider');
  // the ten that are not wired in say so
  // (the music director now plays six of them in the game, tests/music-director.test.mjs: those say "In the game")
  const inGame = ['score-cosmic', 'score-planet', 'score-horizon', 'score-mining-rings', 'sirens'];
  for (const e of ENTRIES.filter((x) => x.how.type === 'score' || x.how.type === 'sirens')) assert.match(e.use, inGame.includes(e.id) ? /^In the game/ : /^Not in the game yet/, e.id);
});

test('every entry has a group, a unique id and a line on where it is used', () => {
  const groups = new Set(GROUPS.map((g) => g.id));
  assert.equal(groups.size, GROUPS.length);
  const ids = new Set();
  for (const e of ENTRIES) {
    assert.ok(!ids.has(e.id), `${e.id} is unique`); ids.add(e.id);
    assert.ok(groups.has(e.group), `${e.id} is in a real group`);
    assert.ok(e.title && e.use.length > 20, `${e.id} says where it is used`);
    assert.ok(e.how && e.how.type, `${e.id} says how to play it`);
    assert.ok(!/colour|centre|metre|grey|armour/i.test(`${e.title} ${e.use}`), `${e.id}: US spelling`);
  }
  for (const g of GROUPS) assert.ok(entriesOf(g.id).length > 0, `${g.id} has entries`);
  assert.equal(GROUPS.filter((g) => g.kind === 'music').length, 1); // one track at a time
  // the fauna calls are the ones dev/fauna-calls.html plays
  for (const n of ['rayCall', 'knock', 'hookClang', 'hookScrape', 'hookOff']) assert.ok(entriesOf('creatures').some((e) => e.how.name === n));
});

test('the page itself has what the script looks for', () => {
  const html = src('dev/audio.html'), js = src('src/dev/audiotest.js');
  assert.match(html, /<script type="module" src="\.\.\/src\/dev\/audiotest\.js">/);
  for (const id of ['volume', 'volume-out', 'stop-all', 'nav', 'groups', 'status', 'meter-bar']) assert.ok(html.includes(`id="${id}"`), `#${id}`);
  assert.match(html, /<title>Audio test/);
  assert.match(js, /localStorage/);
  assert.match(html, /color-scheme: dark/);
});
