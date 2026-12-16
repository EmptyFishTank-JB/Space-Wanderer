#!/usr/bin/env node
// Who gets the overcharges in a tube race, headless: seeded races of eight (the player drives with the rival driver, so that he is a racer like the rest), counted by the place the racer
// had when he took each power-up. Before the catch-up (shared power-ups, the same for all) the leader took most of them; now they go by place and gap (tubephys.js powerGrant).
//
//   node tools/tube-power.mjs                     6 seeded races on each track, laps 1: overcharges (and refills) taken by place at the time of taking
//   node tools/tube-power.mjs --seeds 10 --laps 2 --json out.json
import fs from 'node:fs';
import { loadData } from './node-data.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { newTubeRace, stepTubeRace } from '../src/flight/tuberace.js';
import { tubeInput } from '../src/flight/tubedriver.js';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const SEEDS = +opt('--seeds', 6), LAPS = +opt('--laps', 1), jsonOut = opt('--json', null);
const data = loadData(), sys = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt), base = scene.bases[0];
const NOODLE = JSON.parse(fs.readFileSync(new URL('../assets/models/lava-noodle/track.json', import.meta.url), 'utf8'));
const TRACKS = { generated: trackFromSpec(scene, { kind: 'tube', seed: 't1', baseId: base.id }), 'lava-noodle': trackFromSpec(scene, { kind: 'tube', seed: 'x', baseId: base.id, file: NOODLE }) };

/** One seeded race of eight: { over: [by place 1..8], boost: [...], t, finished }. */
export function distribution(track, seed, laps = 1) {
  const r = newTubeRace(track, { craft: 'hover-racer', laps, env: { g: 3.7 }, seed, rivals: 7 });
  const over = Array(8).fill(0), boost = Array(8).fill(0), secs = [];
  for (let i = 0; i < 60 * 600 && r.phase !== 'done'; i++) {
    const evs = stepTubeRace(r, 1 / 60, tubeInput(r, r.player, 1 / 60));
    for (const e of evs) if (e.type === 'power') {
      const who = r.racers.find((x) => (e.by ? x.id === e.by : x.player)), pl = who.place - 1;
      if (e.kind === 'over') { over[pl]++; secs.push(e.time || 4.5); } else boost[pl]++;
    }
  }
  return { over, boost, t: r.t, finished: r.finishOrder.length, secs };
}

const out = {};
for (const [name, tr] of Object.entries(TRACKS)) {
  const tot = { over: Array(8).fill(0), boost: Array(8).fill(0) }, rows = [];
  for (let s = 0; s < SEEDS; s++) {
    const d = distribution(tr, `pw${s}`, LAPS); rows.push(d);
    d.over.forEach((n, i) => { tot.over[i] += n; }); d.boost.forEach((n, i) => { tot.boost[i] += n; });
  }
  const sum = (a) => a.reduce((x, y) => x + y, 0), top = (a, k) => sum(a.slice(0, k)), n = sum(tot.over);
  console.log(`${name}: ${SEEDS} races of 8, ${LAPS} lap(s)`);
  console.log(`  place         ${[1, 2, 3, 4, 5, 6, 7, 8].map((p) => String(p).padStart(4)).join('')}`);
  console.log(`  overcharges   ${tot.over.map((v) => String(v).padStart(4)).join('')}   total ${n}; places 1-2 took ${n ? Math.round((100 * top(tot.over, 2)) / n) : 0}%, places 5-8 ${n ? Math.round((100 * (n - top(tot.over, 4))) / n) : 0}%`);
  console.log(`  refills       ${tot.boost.map((v) => String(v).padStart(4)).join('')}`);
  out[name] = { overcharges: tot.over, refills: tot.boost, races: rows.map((d) => ({ t: +d.t.toFixed(1), finished: d.finished, secs: d.secs.map((x) => +x.toFixed(2)) })) };
}
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(out));
