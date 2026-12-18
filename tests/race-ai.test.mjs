// The rivals' driving (src/flight/driver.js, race.js): the same seed gives the same race; the skill tiers are ordered by pace (and each is its own distance behind an expert reference driver); the
// difficulties land where they are meant to against the expert (EASY a few percent slower than it, NORMAL a percent or two, HARD level with it); the slips scale with skill; the rubber band is
// small and kept to a gap; a higher fee is a tougher field; each craft's own strengths show in what the driver asks of it; the RACE DIFFICULTY option is kept. Kept fast: a few seeded tracks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { newRace, stepRace, rivalInput, bandOf, slipChance, slipFor, ratingFor, fieldTop, fieldSkills, fieldLabel, tierOf, TIERS, DIFFICULTY, DIFFICULTIES, RACE } from '../src/flight/race.js';
import { driverOf, drive, planOf, bestRoute, EXPERT } from '../src/flight/driver.js';
import { handlingOf } from '../src/flight/speeder.js';
import { OPTION_ROWS } from '../src/flight/panels.js';
import { controls, loadControls, saveControls } from '../src/ui/controls.js';
import { board, ports } from '../src/flight/missions.js';

const sys = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
const luna = scene.bases.find((b) => b.bodyId === 'luna'), body = scene.byId.luna;
const circuit = trackFromSpec(scene, { kind: 'circuit', seed: 'a', baseId: luna.id });
const built = trackFromSpec(scene, { kind: 'built', seed: 't1', baseId: luna.id });
const fee = (tr) => Math.round((100 + ((tr.length * (tr.laps || 1)) / 1000) * 36) / 10) * 10; // (the board's fee)
const DX = driverOf(EXPERT);
const bestWay = (tr, craft) => bestRoute(tr, handlingOf(craft), DX);
/** The expert's own input (the reference driver), taking the quicker way at a fork. */
function expertInput(race, r) { if (race.track.routes && r.dvLap !== r.lap) { r.dvLap = r.lap; r.route = bestWay(race.track, r.craft); } return drive(race, r, 1 / 60, DX); }
/** A time trial at a skill (the race's own driver as a player's: no band, no slips). */
function solo(tr, craft, skill) {
  const race = newRace(tr, { seed: 1, rivals: 0, practice: true, craft, env: { g: body.g } });
  race.player.skill = skill; race.player.route = bestWay(tr, craft);
  while (race.phase !== 'done' && race.t < 900) stepRace(race, 1 / 60, rivalInput(race, race.player, 1 / 60));
  return { t: race.player.finished, resp: race.player.respawns };
}
/** A race: the expert among a field; the best rival's gap to its time, and who beat it. */
function field(tr, craft, difficulty, seed) {
  const race = newRace(tr, { seed, rivals: 4, craft, difficulty, fee: fee(tr), env: { g: body.g } }), ex = race.player;
  let te = null;
  while (race.t < 900) {
    stepRace(race, 1 / 60, expertInput(race, ex));
    if (ex.finished != null && te == null) te = ex.finished;
    if (te != null && (race.racers.every((r) => r.finished != null) || race.t > te * 1.5)) break;
  }
  const ts = race.racers.filter((r) => !r.player).map((r) => (r.finished == null ? te * 1.5 : r.finished));
  return { te, best: Math.min(...ts) / te - 1, worst: Math.max(...ts) / te - 1, resp: ex.respawns };
}
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

test('the same seed gives the same race: the rivals\' skills, lanes, routes, slips and every position a few seconds in; another seed another field', () => {
  const run = (seed) => {
    const race = newRace(built, { seed, rivals: 4, craft: 'hover-racer', difficulty: 'normal', fee: 800, env: { g: body.g } });
    for (let i = 0; i < 60 * 25; i++) stepRace(race, 1 / 60, rivalInput(race, race.player, 1 / 60));
    return { skills: race.racers.map((r) => r.skill), at: race.racers.map((r) => [r.c.x, r.c.y, r.c.speed, r.gatesDone, r.route]), slips: race.racers.map((r) => JSON.stringify(r.mistake)) };
  };
  const a = run('x1'), b = run('x1'), c = run('x2');
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.skills, c.skills);
  // (a rival's slip and route for a lap are the same for the same seed, with the race stepped or not)
  const race = newRace(circuit, { seed: 'det', rivals: 3, env: { g: body.g } }), r = race.racers[1];
  r.lap = 2; r.skill = 0.2; const s1 = JSON.stringify(slipFor(race, r)), s2 = JSON.stringify(slipFor(race, r));
  assert.equal(s1, s2);
});

test('the tiers are ordered by pace: each tier a time over the expert\'s, rookie over pro over ace over the expert over the champion, in gaps that make a difference; on a circuit and on a built track', () => {
  assert.deepEqual(TIERS.map((t) => t.id), ['rookie', 'pro', 'ace']);
  for (const [tr, craft] of [[circuit, 'hover-saucer'], [built, 'hover-sphere']]) {
    const t = Object.fromEntries([['rookie', TIERS[0].s], ['pro', TIERS[1].s], ['ace', TIERS[2].s], ['expert', EXPERT], ['champion', 1.1]].map(([k, s]) => [k, solo(tr, craft, s)]));
    for (const k of Object.keys(t)) assert.equal(t[k].resp, 0, `${tr.kind} ${craft} ${k} clean`);
    assert.ok(t.rookie.t > t.pro.t && t.pro.t > t.ace.t && t.ace.t > t.expert.t && t.expert.t > t.champion.t, JSON.stringify(t));
    const gap = (k) => t[k].t / t.expert.t - 1;
    assert.ok(gap('rookie') > 0.08 && gap('rookie') < 0.25, `rookie ${gap('rookie')}`);
    assert.ok(gap('pro') > 0.03 && gap('pro') < 0.11, `pro ${gap('pro')}`);
    assert.ok(gap('ace') > 0.004 && gap('ace') < 0.03, `ace ${gap('ace')}`);
    assert.ok(gap('champion') < -0.003 && gap('champion') > -0.03, `champion ${gap('champion')}`);
  }
  // (and a skill finds the tier it is in)
  assert.equal(tierOf(0.2).id, 'rookie'); assert.equal(tierOf(0.6).id, 'pro'); assert.equal(tierOf(0.95).id, 'ace'); assert.equal(tierOf(1.1).id, 'ace');
  // (the driver is the expert's at EXPERT, and every number is on the craft's own limits: no craft is asked for more than its pads hold)
  assert.equal(driverOf(EXPERT).s, 1);
  for (const id of ['placeholder', 'hover-racer', 'hover-saucer', 'hover-sphere']) { const P = handlingOf(id); for (const q of planOf(circuit, 0, P, driverOf(1.2)).line) assert.ok(q.vmax * q.vmax * Math.abs(q.k) <= P.latMax * 1.02 + 1e-6 || Math.abs(q.k) < 1e-5, `${id}: ${q.vmax} at ${q.k}`); }
});

test('the difficulties land against the expert: EASY a few percent slower than it, NORMAL within a percent or two, HARD level with it and sometimes ahead', () => {
  const R = { easy: [], normal: [], hard: [] };
  for (const [tr, craft, seeds] of [[circuit, 'hover-saucer', ['a', 'b']], [built, 'placeholder', ['a']]]) for (const d of DIFFICULTIES) for (const s of seeds) R[d].push(field(tr, craft, d, `${tr.kind}${s}`));
  const best = (d) => R[d].map((x) => x.best), m = (d) => mean(best(d));
  for (const d of DIFFICULTIES) for (const x of R[d]) assert.equal(x.resp, 0, 'the expert drives clean');
  assert.ok(m('easy') > 0.04 && m('easy') < 0.115, `EASY: the best rival ${(m('easy') * 100).toFixed(1)}% over the expert`);
  assert.ok(m('normal') > 0.005 && m('normal') < 0.045, `NORMAL: ${(m('normal') * 100).toFixed(1)}%`);
  assert.ok(m('hard') > -0.02 && m('hard') < 0.015, `HARD: ${(m('hard') * 100).toFixed(1)}%`);
  assert.ok(m('easy') > m('normal') && m('normal') > m('hard'), 'each softer than the next');
  assert.ok(best('hard').some((g) => g < 0.004), `on HARD the best rival is level with the expert: ${best('hard').map((g) => (g * 100).toFixed(1))}`);
  assert.ok(fieldTop(ratingFor(900, 'v'), 'hard') > 0.97, 'and its skill is the expert\'s or a little over (tools/race-gap.mjs: it beats the expert in about half the races), where the champion tier of tiers\' test is quicker');
  assert.ok(best('normal').every((g) => g > -0.012), 'on NORMAL it is rarely beaten');
  // the field is spread out, not a pack: the slowest rival well behind the best
  const spread = mean(R.normal.map((x) => x.worst - x.best));
  assert.ok(spread > 0.02 && spread < 0.2, `a spread field: ${spread}`);
});

test('the slip rate scales with skill: a rookie slips on a good share of laps, a pro less, an ace rarely, the best almost never; and a slip is put on a bend or an open stretch of the deck', () => {
  assert.ok(slipChance(0.1) > slipChance(0.3) && slipChance(0.3) > slipChance(0.6) && slipChance(0.6) > slipChance(0.9) && slipChance(0.9) > slipChance(1.1));
  assert.ok(slipChance(TIERS[0].s) > 0.25 && slipChance(TIERS[1].s) < 0.25 && slipChance(TIERS[1].s) > 0.08 && slipChance(TIERS[2].s) < 0.05 && slipChance(1.1) < 0.01);
  for (const tr of [circuit, built]) {
    const race = newRace(tr, { seed: 'slips', rivals: 1, env: { g: body.g } }), r = race.racers[1], rate = {};
    for (const [name, s] of [['rookie', 0.3], ['pro', 0.6], ['ace', 0.9], ['best', 1.1]]) {
      r.skill = s; r.drv = null; let n = 0, kinds = new Set();
      for (let lap = 0; lap < 300; lap++) { r.lap = lap; const m = slipFor(race, r); if (m) { n++; for (const q of m) { kinds.add(q.kind); assert.ok(q.a >= 0 && q.b > q.a && q.b < tr.pts.length + 8, JSON.stringify(q)); } } }
      rate[name] = n / 300;
      if (name === 'rookie' && tr.built) assert.ok(kinds.has('late'), 'a bend taken late');
    }
    assert.ok(rate.rookie > rate.pro && rate.pro > rate.ace && rate.ace >= rate.best, `${tr.kind}: ${JSON.stringify(rate)}`);
    assert.ok(rate.rookie > 0.22 && rate.pro > 0.07 && rate.pro < 0.28 && rate.ace < 0.08 && rate.best < 0.03, `${tr.kind}: ${JSON.stringify(rate)}`);
  }
});

test('the rubber band is small and only at a gap: nothing within 250 m, a rival far behind you up to 3% quicker, a leader far ahead up to 1.2% slower; never more', () => {
  // (the rubber band is OFF in the game now, no speed cheats: RACE.band.behind and .ahead are 0. The machinery is still checked, with the old numbers switched on for this test and put back at its end)
  assert.equal(RACE.band.behind, 0); assert.equal(RACE.band.ahead, 0); assert.equal(RACE.band.start, 250);
  const bandWas = { ...RACE.band }; Object.assign(RACE.band, { behind: 0.03, ahead: 0.012 });
  const race = newRace(circuit, { seed: 'band', rivals: 2, env: { g: body.g } }), me = race.player, r = race.racers[1];
  race.phase = 'run'; race.t = 1;
  // (set by the progress itself: the rival some gates behind you, both half way along a leg, so the gap is the gates' own spacing)
  const G = race.track.gates, spacing = race.track.length / G.length;
  const at = (meAt, rAt) => { me.gatesDone = meAt; r.gatesDone = rAt; for (const q of [me, r]) { const g = G[q.gatesDone % G.length], p = G[(q.gatesDone - 1 + G.length) % G.length]; q.c.x = p.x + (g.x - p.x) * 0.5; q.c.y = p.y + (g.y - p.y) * 0.5; } return bandOf(race, r); };
  assert.equal(at(20, 20), 1, 'level: nothing');
  const near = at(21, 20), part = at(22, 20), far = at(30, 20), lead = at(20, 30), easeSome = at(20, 21);
  assert.ok(spacing > 400 && spacing < 900);
  assert.ok(near >= 1 && near < 1.02, `one leg behind (${spacing.toFixed(0)} m): ${near}`);
  assert.ok(part > near && part <= 1.03, `${part}`); assert.ok(Math.abs(far - 1.03) < 1e-9, `${far}: the full push, 3%`);
  assert.ok(lead < 1 && Math.abs(lead - (1 - 0.012)) < 1e-9, `${lead}: a leader well ahead eases by 1.2% at most`); assert.ok(easeSome <= 1 && easeSome > lead);
  me.finished = 100; assert.equal(bandOf(race, r), 1, 'no band once you are home');
  Object.assign(RACE.band, bandWas);
});

test('a higher fee is a tougher field, and the difficulty shifts the whole field: the rating rises with the fee, the best rival with the rating, EASY under NORMAL under HARD; the board\'s label says it', () => {
  assert.ok(ratingFor(300, 'x') <= ratingFor(700, 'x') && ratingFor(700, 'x') < ratingFor(1200, 'x') && ratingFor(1200, 'x') < ratingFor(2400, 'x') + 1e-9);
  assert.ok(ratingFor(5000, 'x') <= 1 && ratingFor(0, 'x') >= 0);
  assert.notEqual(ratingFor(800, 'a'), ratingFor(800, 'b'), 'the venue moves it a little');
  assert.ok(Math.abs(ratingFor(800, 'a') - ratingFor(800, 'b')) < 0.1);
  for (const rt of [0, 0.3, 0.7, 1]) assert.ok(fieldTop(rt, 'easy') < fieldTop(rt, 'normal') && fieldTop(rt, 'normal') < fieldTop(rt, 'hard'));
  assert.ok(fieldTop(0.1) < fieldTop(0.9), 'a dearer race, a tougher best rival');
  assert.equal(fieldTop(0.5), fieldTop(0.5, 'normal'));
  assert.ok(fieldTop(0.5, 'hard') <= 1.1 && fieldTop(0.5, 'easy') >= 0.05);
  const rnd = () => 0.5, sk = fieldSkills(0.4, 'normal', 5, rnd);
  assert.ok(sk.every((v, i) => !i || v < sk[i - 1]) && sk[0] === fieldTop(0.4), 'a field from the best down');
  // the board's label: a tier (or two) by fee, venue and the option
  assert.equal(fieldLabel(500, 'v', 'easy').tier.id, 'pro'); assert.equal(fieldLabel(900, 'v', 'normal').tier.id, 'ace'); assert.equal(fieldLabel(900, 'v', 'hard').tier.id, 'ace');
  assert.ok(/ROOKIE|PRO|ACE/.test(fieldLabel(700, 'v', 'easy', 4).label));
  // (a race built from a fee and the option carries them: the field of the race is the field of the label)
  const race = newRace(circuit, { seed: 5, rivals: 4, fee: 900, venue: 'v', difficulty: 'hard', env: { g: body.g } });
  assert.equal(race.field.difficulty, 'hard'); assert.ok(Math.max(...race.field.skills) === fieldTop(ratingFor(900, 'v'), 'hard'));
  assert.equal(race.field.top.id, fieldLabel(900, 'v', 'hard').tier.id);
  // (the board's races carry the venue the label is made from)
  const port = ports(scene).find((p) => p.id === luna.id), races = board(scene, port, sys.startMt, null).filter((m) => m.kind === 'race' && !m.practice);
  assert.ok(races.length >= 2 && races.every((m) => typeof m.venue === 'string' && m.venue.includes(luna.id)));
});

test('each craft keeps its character in the driving: the racer is asked for the most on the straights, the sphere takes the bends faster; the same expert, a plan of its own for each', () => {
  const plan = (id) => planOf(built, 0, handlingOf(id), DX).line;
  const top = (id) => Math.max(...plan(id).map((q) => q.v)), bend = (id) => Math.min(...plan(id).filter((q) => Math.abs(q.k) > 1 / 260).map((q) => q.v));
  assert.ok(top('hover-racer') > top('hover-saucer') && top('hover-saucer') > top('hover-sphere'), 'the racer\'s straights are the quickest');
  assert.ok(bend('hover-sphere') > bend('hover-racer'), `the sphere's bends ${bend('hover-sphere')} against the racer's ${bend('hover-racer')}`);
  assert.ok(bend('hover-sphere') > bend('hover-saucer') * 0.99 && bend('hover-saucer') > bend('hover-racer'), 'the saucer between');
  // (the bank bonus: a banked deck holds more through a bend than the same bend flat)
  const flat = planOf(circuit, 0, handlingOf('hover-saucer'), DX).line, banked = plan('hover-saucer');
  const vAt = (L, lo, hi) => { const v = L.filter((q) => Math.abs(q.k) > lo && Math.abs(q.k) < hi).map((q) => q.vmax); return v.length ? mean(v) : null; };
  const vb = vAt(banked, 1 / 260, 1 / 180), vf = vAt(flat, 1 / 260, 1 / 180);
  if (vb && vf) assert.ok(vb > vf * 1.03, `a banked bend ${vb} against a flat one ${vf}`);
  // (rivals drive their own craft: a race's field has each craft's plan, and the speeds it holds differ by it)
  const race = newRace(circuit, { seed: 'craft', rivals: 5, craft: 'hover-racer', env: { g: body.g } });
  assert.ok(new Set(race.racers.map((r) => r.craft)).size >= 3);
  for (const r of race.racers) assert.equal(r.c.P, handlingOf(r.craft));
});

test('the expert and the rivals do not crash: a clean lap in each craft on a circuit and the built raceway, the shortcut taken where it pays, and the jump cleared', () => {
  for (const craft of ['placeholder', 'hover-racer', 'hover-saucer', 'hover-sphere']) {
    const a = solo(circuit, craft, EXPERT);
    assert.equal(a.resp, 0, `${craft} on the circuit`);
    const race = newRace(built, { seed: 1, rivals: 0, practice: true, craft, env: { g: body.g } });
    while (race.phase !== 'done' && race.t < 400) stepRace(race, 1 / 60, expertInput(race, race.player));
    assert.equal(race.player.respawns, 0, `${craft} on the built track`); assert.equal(race.player.falls, 0);
    assert.ok(race.player.viaAlt >= 1, `${craft}: the shortcut is taken where it pays`);
  }
});

test('the RACE DIFFICULTY option: a row of the game options (EASY / NORMAL / HARD), kept with the other controls, NORMAL by default', () => {
  assert.ok(OPTION_ROWS.some((r) => r.id === 'raceDifficulty' && r.label === 'RACE DIFFICULTY'));
  assert.deepEqual(DIFFICULTIES, ['easy', 'normal', 'hard']); assert.deepEqual(DIFFICULTIES.map((d) => DIFFICULTY[d].name), ['EASY', 'NORMAL', 'HARD']);
  const store = new Map(), storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  loadControls(storage); assert.equal(controls.raceDifficulty, 'normal');
  controls.raceDifficulty = 'hard'; saveControls(); loadControls(storage); assert.equal(controls.raceDifficulty, 'hard');
  store.set([...store.keys()][0], JSON.stringify({ ...JSON.parse([...store.values()][0]), raceDifficulty: 'nonsense' })); loadControls(storage); assert.equal(controls.raceDifficulty, 'normal');
  // (a race started with no option says normal)
  assert.equal(newRace(circuit, { seed: 1, env: { g: body.g } }).field.difficulty, 'normal');
});
