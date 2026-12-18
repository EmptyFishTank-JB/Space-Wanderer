#!/usr/bin/env node
// The tube rivals' pace, headless (no browser): the lap time of each skill tier alone on a tube track, in each craft, against the EXPERT (the same driver at EXPERT_SKILL, the balance expert), on the generated tube and the Lava Noodle.
// Alone means no rubber band and no traffic; the power-ups are on the line (the drivers choose which to take). The table is the tube counterpart of tools/race-gap.mjs's.
//
//   node tools/tube-gap.mjs                      the table: lap times (s), the share over the expert's, wall knocks (scrapes) and falls, per tier, craft and track
//   node tools/tube-gap.mjs --crafts hover-racer --g 9.81 --json out.json
//   node tools/tube-gap.mjs --field              also a race of eight on each track, the expert's craft among seven rivals at EASY, NORMAL and HARD: where it finishes (the field's pace and the bumps)
import fs from 'node:fs';
import { loadData } from './node-data.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { newTubeRace, stepTubeRace } from '../src/flight/tuberace.js';
import { tubeInput, EXPERT_SKILL } from '../src/flight/tubedriver.js';
import { TIERS } from '../src/flight/race.js';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const CRAFTS = opt('--crafts', 'hover-racer,hover-saucer,hover-sphere').split(','), G = +opt('--g', 3.7), jsonOut = opt('--json', null), FIELD = args.includes('--field');
const data = loadData(), sys = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt), base = scene.bases[0];
const NOODLE = JSON.parse(fs.readFileSync(new URL('../assets/models/lava-noodle/track.json', import.meta.url), 'utf8'));
const TRACKS = { generated: trackFromSpec(scene, { kind: 'tube', seed: 't1', baseId: base.id }), 'lava-noodle': trackFromSpec(scene, { kind: 'tube', seed: 'x', baseId: base.id, file: NOODLE }) };

/** A lap alone (from the start line to the line again) at a skill: { t, knocks, falls }. */
function lap(track, craft, skill) {
  const r = newTubeRace(track, { craft, laps: 1, env: { g: G }, seed: 0 });
  r.player.skill = skill;
  let knocks = 0;
  for (let i = 0; i < 60 * 400 && r.phase !== 'done'; i++) for (const e of stepTubeRace(r, 1 / 60, tubeInput(r, r.player, 1 / 60))) if (e.type === 'knock' && e.kind === 'wall') knocks++;
  return { t: r.player.bestLap, knocks, falls: r.player.falls };
}

const out = { g: G, solo: {}, field: {} };
console.log(`TUBE rivals' pace alone (g ${G} m/s2): lap time in s, share over the expert (EXPERT_SKILL), wall knocks and falls\n`);
for (const [name, tr] of Object.entries(TRACKS)) {
  console.log(`${name} (${(tr.length / 1000).toFixed(1)} km)`);
  console.log(`  ${'craft'.padEnd(13)}${'EXPERT'.padEnd(16)}${TIERS.map((t) => `${t.name} ${t.s}`.padEnd(24)).join('')}`);
  for (const craft of CRAFTS) {
    const e = lap(tr, craft, EXPERT_SKILL), row = [`${e.t.toFixed(1)} s`.padEnd(16)];
    out.solo[`${name}:${craft}`] = { expert: e, tiers: {} };
    for (const T of TIERS) { const l = lap(tr, craft, T.s); out.solo[`${name}:${craft}`].tiers[T.id] = l; row.push(`${l.t.toFixed(1)} s +${((l.t / e.t - 1) * 100).toFixed(1)}% k${l.knocks} f${l.falls}`.padEnd(24)); }
    console.log(`  ${craft.padEnd(13)}${row.join('')}`);
  }
}
if (FIELD) {
  console.log('\nA race of eight (the expert in the racer among seven rivals; one lap): its place and finish time, the winner\'s time, the bumps it had');
  for (const [name, tr] of Object.entries(TRACKS)) for (const difficulty of ['easy', 'normal', 'hard']) {
    const row = [];
    for (let seed = 0; seed < 3; seed++) {
      const r = newTubeRace(tr, { craft: 'hover-racer', laps: 1, env: { g: G }, rivals: 7, seed: `f${seed}`, difficulty });
      r.player.skill = EXPERT_SKILL;
      let bumps = 0;
      for (let i = 0; i < 60 * 400 && r.phase !== 'done'; i++) for (const e of stepTubeRace(r, 1 / 60, tubeInput(r, r.player, 1 / 60))) if (e.type === 'bump') bumps++;
      const w = r.finishOrder[0];
      row.push(`P${r.player.place} ${r.player.finished == null ? 'DNF' : r.player.finished.toFixed(1)} (winner ${w ? w.finished.toFixed(1) : '-'}) b${bumps}`);
    }
    out.field[`${name}:${difficulty}`] = row;
    console.log(`  ${name.padEnd(12)}${difficulty.padEnd(7)}${row.join(' | ')}`);
  }
}
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(out, null, 1));
