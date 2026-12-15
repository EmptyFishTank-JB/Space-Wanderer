#!/usr/bin/env node
// The rivals' pace against an EXPERT REFERENCE driver, headless (no browser): how far behind a skilled player's lap each rival tier and each difficulty is, on ground circuits,
// point to point runs and BUILT raceways, in each of the four crafts.
//
// The expert is the racing-line driver of src/flight/driver.js at skill 1 standing in for a strong player (near-optimal line, braking points from the craft's own brake and grip,
// the boost out of bends and on straights and before a jump, the shortcut where it pays; the drift is tried and does not pay in any craft, see README), no slips, no rubber band.
// It is the same code the rivals drive with at lower skills, so the gap is the skill's alone.
//
//   node tools/race-gap.mjs                      both tables (a few minutes)
//   node tools/race-gap.mjs --only solo          the pace of each tier alone against the expert (time trials: no rubber band, no slips, no traffic)
//   node tools/race-gap.mjs --only field         races: the expert among a field, at EASY / NORMAL / HARD (the rubber band, the slips and the traffic included)
//   node tools/race-gap.mjs --seeds 6 --crafts hover-racer,hover-sphere --json out.json
//   node tools/race-gap.mjs --difficulties hard  only some of the three (to run them side by side)
//   node tools/race-gap.mjs --kinds water        only the water courses (--water-system <id>: where; 'off': none)
//   node tools/race-gap.mjs --label before       a label for the report's heading (the table is the same code, run on the code as it stands)
import fs from 'node:fs';
import { loadData } from './node-data.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import * as RACE from '../src/flight/race.js';
import { driverOf, drive, bestRoute as bestWay, EXPERT } from '../src/flight/driver.js';
import { handlingOf } from '../src/flight/speeder.js';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const only = opt('--only', null), SEEDS = +opt('--seeds', 5), label = opt('--label', ''), jsonOut = opt('--json', null);
const CRAFTS = opt('--crafts', 'placeholder,hover-racer,hover-saucer,hover-sphere').split(',');
const { newRace, stepRace, rivalInput } = RACE;
const TIERS = RACE.TIERS || [{ id: 'old low', name: 'OLD 0.90', s: 0.9 }, { id: 'old mid', name: 'OLD 0.96', s: 0.96 }, { id: 'old high', name: 'OLD 1.02', s: 1.02 }]; // (the old rivals' skills: a multiplier on the speeds, 0.9 to 1.02)

/** The expert reference: the driver at EXPERT skill, taking the quicker way at a fork each lap, driven by this tool and not by the race (so it is the same whatever the rivals are). */
const DX = driverOf(EXPERT);
const bestRoute = (tr, craft) => bestWay(tr, handlingOf(craft), DX);
function expertInput(race, r) { if (race.track.routes && r.dvLap !== r.lap) { r.dvLap = r.lap; r.route = bestRoute(race.track, r.craft); } return drive(race, r, 1 / 60, DX); }

const data = loadData(), sys = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
const luna = scene.bases.find((b) => b.bodyId === 'luna'), mars = scene.bases.find((b) => b.bodyId === 'mars');
// the tracks: two of each kind (the Moon's and Mars's gravity), the same every run
const SETS = {
  circuit: [['circuit', 'a', luna], ['circuit', 'b', mars]],
  p2p: [['p2p', 'a', luna], ['p2p', 'c', mars]],
  built: [['built', 't1', luna], ['built', 'm2', mars]],
};
const tracks = {};
for (const [kind, list] of Object.entries(SETS)) tracks[kind] = list.map(([k, seed, b]) => ({ tr: trackFromSpec(scene, { kind: k, seed, baseId: b.id }), body: scene.byId[b.bodyId], seed }));
// the sea: an ocean station's regatta circuit and its run to the rig (WATER SURFACE: src/flight/watertrack.js), in a system with a water world and a port (--water-system, 'off' for none)
const WATER_SYS = opt('--water-system', 'mw1:-1.-1.-1.0');
if (WATER_SYS !== 'off') {
  const ws = systemScene(MW1_SEED, WATER_SYS, data.space, 3e6), ob = ws.bases.find((b) => b.ocean);
  if (ob) { SETS.water = []; tracks.water = [['circuit', 'a'], ['circuit', 'b'], ['p2p', 'c'], ['p2p', 'd']].map(([shape, seed]) => ({ tr: trackFromSpec(ws, { kind: 'water', shape, seed, baseId: ob.id }), body: ws.byId[ob.bodyId], seed })); }
}
const KINDS = opt('--kinds', null), kindsOf = () => Object.keys(SETS).filter((k) => !KINDS || KINDS.split(',').includes(k));
/** What it costs to enter (the board's fee: 100 CR and 36 CR a km of the whole race). */
const feeOfRace = (tr) => Math.round((100 + (tr.length * (tr.laps || 1)) / 1000 * 36) / 10) * 10;

const mean = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1);
const pct = (v) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`;

/** A time trial: one speeder driven at skill s by the racing-line driver (a player, so no band, no slips), its time (s) and whether it crashed. */
function solo(tr, body, craft, s, isExpert = false) {
  const race = newRace(tr, { seed: 1, rivals: 0, practice: true, craft, env: { g: body.g } });
  race.player.skill = s;
  const expert = isExpert; // (the expert itself: this tool's own driver; the others: the race's own rival driver, a player's, so no band and no slips)
  race.player.route = bestRoute(tr, craft);
  while (race.phase !== 'done' && race.t < 1500) stepRace(race, 1 / 60, expert ? expertInput(race, race.player) : rivalInput(race, race.player, 1 / 60));
  return { t: race.player.finished, resp: race.player.respawns };
}

/** A race: the expert (as the player) among a field. Returns the rivals' times and the expert's. */
function field(tr, body, craft, difficulty, seed) {
  const race = newRace(tr, { seed, rivals: 4, craft, difficulty, fee: feeOfRace(tr), env: { g: body.g } });
  const expert = race.player;
  const cap = 1.6;
  let tExpert = null;
  while (race.t < 1500) {
    stepRace(race, 1 / 60, expertInput(race, expert));
    if (expert.finished != null && tExpert == null) tExpert = expert.finished;
    if (tExpert != null && (race.racers.every((r) => r.finished != null) || race.t > tExpert * cap)) break;
  }
  const riv = race.racers.filter((r) => !r.player).map((r) => ({ t: r.finished, skill: r.skill, craft: r.craft, resp: r.respawns, slips: r.slips || 0 }));
  return { tExpert, riv, field: race.field };
}

const out = { label, solo: [], field: [] };
const lines = [];
const P = (s = '') => { lines.push(s); console.log(s); };
P(`# Rival pace against the expert reference driver${label ? ` (${label})` : ''}`);
P('');

if (!only || only === 'solo') {
  P('## Pace of each tier alone (time trials on the same craft; the gap is the time over the expert\'s, + slower)');
  P('');
  const skills = RACE.TIERS ? [...TIERS.map((t) => [t.name, t.s]), ['CHAMPION', 1.1]] : TIERS.map((t) => [t.name, t.s]);
  P(`| track | craft | expert (s) | ${skills.map(([n, s]) => `${n} (${s})`).join(' | ')} |`);
  P(`|---|---|---|${skills.map(() => '---').join('|')}|`);
  const byKind = {};
  for (const kind of kindsOf()) for (const craft of CRAFTS) {
    const rows = tracks[kind].map(({ tr, body }) => { const e = solo(tr, body, craft, EXPERT, true), rs = skills.map(([, s]) => solo(tr, body, craft, s)); return { e: e.t, g: rs.map((r) => r.t / e.t - 1), resp: e.resp, rs: rs.map((r) => r.resp) }; });
    const gap = skills.map((_, i) => mean(rows.map((r) => r.g[i])));
    P(`| ${kind} | ${craft} | ${mean(rows.map((r) => r.e)).toFixed(1)}${rows.some((r) => r.resp) ? ' (respawn!)' : ''} | ${gap.map((g, i) => pct(g) + (rows.some((r) => r.rs[i]) ? '*' : '')).join(' | ')} |`);
    out.solo.push({ kind, craft, expert: mean(rows.map((r) => r.e)), gaps: Object.fromEntries(skills.map(([n], i) => [n, gap[i]])) });
    (byKind[kind] = byKind[kind] || []).push(gap);
  }
  P('');
  P('(* a run with a crash or a fall in it: its respawn is in the time)');
  P('Mean over the crafts: ' + Object.entries(byKind).map(([k, g]) => `${k}: ${skills.map(([n], i) => `${n} ${pct(mean(g.map((x) => x[i])))}`).join(', ')}`).join('; '));
  P('');
}

if (!only || only === 'field') {
  P(`## Races: the expert among a field of 4 rivals (the entry fee is the board's; ${SEEDS} seeds on each of two tracks per kind; the rubber band, the slips and the traffic are in)`);
  P('');
  P('best: the best rival\'s time over the expert\'s; mean: the rivals\' mean; spread: the slowest finisher over the best (the field\'s own spread); beat: the share of races a rival finishes ahead of the expert.');
  P('');
  P('| difficulty | track | craft | best | mean | spread | beat | slips/rival | crashes |');
  P('|---|---|---|---|---|---|---|---|---|');
  const total = {};
  for (const difficulty of (RACE.DIFFICULTIES || ['normal']).filter((d) => !opt('--difficulties', null) || opt('--difficulties', '').split(',').includes(d))) for (const kind of kindsOf()) for (const craft of CRAFTS) {
    const best = [], meanG = [], spread = [], beat = [], slips = [], crashes = [];
    for (const { tr, body } of tracks[kind]) for (let k = 0; k < SEEDS; k++) {
      const r = field(tr, body, craft, difficulty, `${k}`);
      const ts = r.riv.map((x) => (x.t == null ? r.tExpert * 1.6 : x.t)), g = ts.map((t) => t / r.tExpert - 1);
      best.push(Math.min(...g)); meanG.push(mean(g)); spread.push(Math.max(...ts) / Math.min(...ts) - 1); beat.push(Math.min(...g) < 0 ? 1 : 0);
      slips.push(mean(r.riv.map((x) => x.slips))); crashes.push(mean(r.riv.map((x) => x.resp)));
    }
    P(`| ${difficulty} | ${kind} | ${craft} | ${pct(mean(best))} | ${pct(mean(meanG))} | ${pct(mean(spread))} | ${(mean(beat) * 100).toFixed(0)}% | ${mean(slips).toFixed(2)} | ${mean(crashes).toFixed(2)} |`);
    out.field.push({ difficulty, kind, craft, best: mean(best), mean: mean(meanG), spread: mean(spread), beat: mean(beat), slips: mean(slips), crashes: mean(crashes) });
    const key = `${difficulty}/${kind}`; (total[key] = total[key] || []).push([mean(best), mean(meanG), mean(spread), mean(beat)]);
  }
  P('');
  P('Means over the crafts (best / mean / spread / beat the expert):');
  for (const [k, v] of Object.entries(total)) P(`- ${k}: ${pct(mean(v.map((x) => x[0])))} / ${pct(mean(v.map((x) => x[1])))} / ${pct(mean(v.map((x) => x[2])))} / ${(mean(v.map((x) => x[3])) * 100).toFixed(0)}%`);
  P('');
}
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(out, null, 1));
