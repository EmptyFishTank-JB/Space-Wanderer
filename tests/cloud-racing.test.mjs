// GAS GIANT CLOUD RACING (docs/cloud-racing/): the courses round Sagan Spire and the Huygens Carrier (cloudtrack.js), the race flown in your own ship
// (cloudrace.js, on race.js's bookkeeping), the streams (the wind as a current), the lightning (a cell charges, strikes, and catches whoever is in its
// reach), the rivals, the board and the racing hub at the aerostats, the purse and the best time (racemission.js), the faction's league
// (racestandings.js), the gates' models (cloudmesh.js), the HUD's layout (cloudhud.js) and the pilot's wiring (src/ui/pilot/cloudrace.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { aerostatById, AERO_KINDS, SPIRE_PADS } from '../src/flight/aerostat.js';
import { weatherOf, cloudBands, bandShape } from '../src/flight/atmosphere.js';
import { cloudTrack, cloudFromSpec, streamAt, gustAt, prevailing, cloudVenue, cloudWork, CLOUD, CLOUD_VENUES } from '../src/flight/cloudtrack.js';
import { newCloudRace, stepCloudRace, newGhost, stepGhost, nextGate, cellsAt, inStrike, lineAt, bendSpeed, standingsOf, between, SHIP } from '../src/flight/cloudrace.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { board, ports, hasVenue } from '../src/flight/missions.js';
import { racingOffered, DISCIPLINES, eventsOf, TrackBook, newHub, hubKey, EVENTS, kindLabel } from '../src/flight/racinghub.js';
import { newProfile } from '../src/flight/career.js';
import { enterRace, finishRace } from '../src/flight/racemission.js';
import { bestOf } from '../src/flight/race.js';
import { noteStanding, leagueOf, factionPilots, pointsFor, LEAGUE_N } from '../src/flight/racestandings.js';
import { gateMesh, chargeMesh, chevronMesh, LAMP } from '../src/flight/cloudmesh.js';
import { cloudHudLayout } from '../src/flight/cloudhud.js';
import { setRacesOpen } from '../src/flight/racecareer.js';

const scene = (() => { const s = fresh('cloud-racing'), seed = s.space.galaxySeed, at = mavisAt(seed, data.space); return systemScene(seed, at.systemId, data.space, 0); })();
const SAGAN = cloudTrack(scene, 'sagan'), HUYGENS = cloudTrack(scene, 'huygens');
const DT = 1 / 30;
/** A race run to its end with a stand-in on the line as you (skill 1: the best line); returns the race and the counts of its events. */
function runLap(track, o = {}) {
  const race = newCloudRace(track, { rivals: 4, seed: 'test', fee: 1800, ...o }), g = newGhost(race, o.skill ?? 1), ev = {};
  for (let t = 0; t < 1200 && race.phase !== 'done'; t += DT) { stepGhost(race, g, DT); for (const e of stepCloudRace(race, DT, { p: g.p, v: g.vel })) ev[e.type] = (ev[e.type] || 0) + 1; }
  return { race, ev };
}

// ───────── the courses ─────────
test('a course round each aerostat over Mavis 1102: the gates hung from its platforms, its funnel and drogues, a closed line through them, the same every visit', () => {
  assert.deepEqual(CLOUD_VENUES, ['sagan', 'huygens']);
  for (const tr of [SAGAN, HUYGENS]) {
    assert.ok(tr && tr.cloud && tr.discipline === 'cloud' && tr.kind === 'circuit');
    assert.ok(tr.gates.length >= 14, `${tr.id}: ${tr.gates.length} gates`);
    assert.ok(tr.length > 35000 && tr.length < 65000, `${tr.id}: ${Math.round(tr.length)} m a lap`);
    assert.ok(tr.gates.every((g) => g.r >= CLOUD.tightR && Math.abs(v3.len(g.n) - 1) < 1e-6 && g.anchors.length >= 1));
    // (the line's samples a step apart, round the whole lap, the gates on it)
    for (let i = 1; i < tr.pts.length; i++) { const a = tr.pts[i - 1], b = tr.pts[i]; assert.ok(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) < CLOUD.step * 1.6); }
    for (const g of tr.gates) { const p = tr.pts[g.i]; assert.ok(Math.hypot(p.x - g.x, p.y - g.y, p.z - g.z) < 1e-6); }
    // (no bend tighter than a hairpin a ship slows for)
    const tight = Math.min(...tr.pts.map((p) => 1 / Math.max(1e-9, p.k)));
    assert.ok(tight > 120, `${tr.id}: tightest ${Math.round(tight)} m`);
  }
  assert.equal(JSON.stringify(cloudTrack(scene, 'sagan').gates), JSON.stringify(SAGAN.gates), 'seeded: the same course again');
  assert.equal(trackFromSpec(scene, { kind: 'cloud', apId: 'sagan', seed: 'course' }).id, SAGAN.id, 'the race spec makes it');
  assert.equal(cloudFromSpec(scene, { kind: 'cloud', apId: 'nowhere' }), null);
  // Sagan Spire: its first three gates hung on cables between two pad platforms each, under them; the fourth from the intake funnel
  const s = SAGAN.gates;
  assert.deepEqual(s.slice(0, 4).map((g) => g.hang), ['arms', 'arms', 'arms', 'funnel']);
  for (const g of s.slice(0, 3)) {
    assert.ok(g.z + g.r < 0, 'the ring hangs below the pads');
    const ang = Math.atan2(g.y, g.x), near = SPIRE_PADS.map((p) => Math.abs(Math.atan2(Math.sin(Math.atan2(p.y, p.x) - ang), Math.cos(Math.atan2(p.y, p.x) - ang)))).sort((a, b) => a - b);
    assert.ok(Math.abs(near[0] - Math.PI / 4) < 0.05 && Math.abs(near[1] - Math.PI / 4) < 0.05, 'between two platforms');
  }
  assert.ok(HUYGENS.gates.slice(0, 3).every((g) => g.z > 100), 'the carrier: the first gates over its bow, its deck and its stern');
});

test("the line keeps clear of the aerostats' structure (their own collision answers no contact anywhere on it)", () => {
  for (const tr of [SAGAN, HUYGENS]) {
    const sp = aerostatById(scene, tr.apId);
    let hits = 0;
    for (const p of tr.pts) { const c = { p: sp.L(p.x, p.y, p.z), v: [0, 0, 0], gear: false, u: sp.u, spec: { clear: 0.0098 } }, p0 = c.p.slice(); AERO_KINDS[sp.kind].contact(sp, c, {}); if (v3.len(v3.sub(c.p, p0)) > 1e-7) hits++; }
    assert.equal(hits, 0, `${tr.id}: the line runs into the structure at ${hits} samples`);
  }
});

test('down through the cloud decks: the stream gates at the deck top, a gate inside the deck, back up to the station', () => {
  for (const tr of [SAGAN, HUYGENS]) {
    const B = cloudBands(weatherOf(scene.byId[tr.bodyId]), scene.byId[tr.bodyId].g), alts = tr.gates.map((g) => g.alt);
    assert.ok(Math.max(...alts) > tr.apAlt - 1.5, 'it starts up at the station');
    const streams = tr.gates.filter((g) => g.lane === 'stream'), clouds = tr.gates.filter((g) => g.lane === 'cloud');
    assert.equal(streams.length, 4); assert.equal(clouds.length, 2);
    for (const g of streams) assert.ok(Math.abs(g.alt - CLOUD.streamAlt) < 0.6, `${tr.id} stream gate at ${g.alt.toFixed(2)} km`);
    for (const g of clouds) assert.ok(bandShape(B.deck, g.alt) > 0.35, `${tr.id}: the gate at ${g.alt.toFixed(2)} km is in the deck (${bandShape(B.deck, g.alt).toFixed(2)})`);
    // (the descent's gates go down in order from the station to the deck)
    const first = tr.gates.findIndex((g) => g.lane === 'stream'), dive = tr.gates.slice(first - 2, first + 1).map((g) => g.alt);
    assert.ok(dive[0] > dive[1] && dive[1] > dive[2], 'descending');
  }
});

test('the wind as a current: two streams along the prevailing wind, one run with it, one against it; their speed from the deck top shear; zero away from them', () => {
  for (const tr of [SAGAN, HUYGENS]) {
    const sp = aerostatById(scene, tr.apId), W = prevailing(sp);
    assert.deepEqual(W, tr.wind);
    assert.equal(tr.streams.length, 2);
    assert.deepEqual(tr.streams.map((S) => S.with).sort(), [false, true]);
    for (const S of tr.streams) {
      assert.ok(Math.abs(v3.dot(S.dir, W.dir) - 1) < 1e-9, 'along the wind');
      assert.ok(S.layer > 0.6 && S.base > 30 && S.base < 80, `${tr.id}: ${S.base.toFixed(1)} m/s (layer ${S.layer.toFixed(2)})`);
      const mid = v3.lerp(S.a, S.b, 0.5), on = streamAt(tr, mid), off = streamAt(tr, v3.add(mid, [0, 0, S.h * 2.5])), side = streamAt(tr, v3.add(mid, v3.mul(v3.norm(v3.cross(S.dir, [0, 0, 1])), S.w * 3)));
      assert.ok(Math.abs(v3.len(on.v) - S.base) < 1 && on.k > 0.99);
      assert.ok(v3.len(off.v) < 0.05 * S.base && v3.len(side.v) < 0.01 * S.base, 'a ribbon: gone a few of its widths off it');
    }
    assert.equal(v3.len(streamAt(tr, [0, 0, 0]).v), 0, 'none at the station');
    // (on the line: a tailwind on the downwind run, a headwind on the upwind one)
    const along = (S) => { const g = tr.gates[S.gates[0]], h = tr.gates[S.gates[1]], q = [(g.x + h.x) / 2, (g.y + h.y) / 2, (g.z + h.z) / 2], d = v3.norm([h.x - g.x, h.y - g.y, h.z - g.z]); return v3.dot(streamAt(tr, q).v, d); };
    for (const S of tr.streams) assert.ok(S.with ? along(S) > 25 : along(S) < -25, `${tr.id}: ${along(S).toFixed(1)} m/s along the leg`);
  }
  for (let t = 0; t < 200; t += 7.3) { const g = gustAt(t); assert.ok(g > 0.84 && g < 1.16); }
});

test('the strike cells: by the gates in the deck, one close by the line (it runs through its reach), one farther off; each charges, strikes, and goes quiet in turn', () => {
  for (const tr of [SAGAN, HUYGENS]) {
    assert.equal(tr.cells.length, 4);
    const near = tr.cells.filter((c) => c.near);
    assert.equal(near.length, 2);
    for (const c of near) assert.ok(tr.pts.some((p) => inStrike(c, [p.x, p.y, p.z])), `${tr.id}: the line runs through a near cell's reach`);
    // (its timing: a charge of CLOUD.strike.warn s before each stroke, once a period)
    const c0 = tr.cells[0], seen = { quiet: 0, charge: 0, stroke: 0 };
    for (let t = 0; t < c0.period * 3; t += 0.05) seen[cellsAt(tr, t)[0].phase]++;
    assert.ok(Math.abs(seen.charge * 0.05 - 3 * CLOUD.strike.warn) < 0.5 && seen.stroke > 0 && seen.quiet > seen.charge);
    assert.ok(cellsAt(tr, -1).every((c) => c.phase === 'quiet'), 'nothing before GO');
  }
});

// ───────── the race ─────────
test('a scripted lap: the start box, the lights, every gate in order, the finish; a field of rivals on the same line, all home', () => {
  for (const tr of [SAGAN, HUYGENS]) {
    const { race, ev } = runLap(tr);
    assert.equal(race.phase, 'done');
    assert.equal(ev.staged, 1); assert.equal(ev.count, 4); assert.equal(ev.go, 1); assert.equal(ev.gate, tr.gates.length + 1); assert.equal(ev.finish, 1);
    assert.ok(!ev.missed && !ev.jumpstart);
    const r = race.result;
    assert.ok(r && !r.dnf && r.place >= 1 && r.place <= 5);
    assert.ok(r.time > 120 && r.time < 300, `${tr.id}: ${r.time.toFixed(1)} s`);
    assert.equal(race.player.splits.length, tr.gates.length + 1);
    assert.ok(race.player.splits.every((s, i, a) => i === 0 || s > a[i - 1]), 'the splits in order');
    assert.ok(race.racers.every((x) => x.finished != null), 'the field all home');
    assert.ok(race.racers.every((x) => x.gatesDone === race.total), 'every racer through every gate');
    const st = standingsOf(race);
    assert.deepEqual(st.map((q) => q.place), [1, 2, 3, 4, 5]);
    assert.ok(st.find((q) => q.you));
  }
});

test('the rivals fly as the ship can: no faster than its top speed (its boost a few seconds at a time), no harder round a bend than flight assist turns it', () => {
  const race = newCloudRace(SAGAN, { rivals: 5, seed: 'pace', skills: [1.05, 0.9, 0.7, 0.5, 0.3] }), g = newGhost(race), r = race.racers[1];
  let maxV = 0, boostT = 0, lastS = null, maxLat = 0;
  for (let t = 0; t < 120; t += DT) {
    stepGhost(race, g, DT); stepCloudRace(race, DT, { p: g.p, v: g.vel });
    if (race.phase !== 'run') continue;
    maxV = Math.max(maxV, r.v); if (r.boostT > 0) boostT += DT;
    const L = lineAt(SAGAN, r.s); if (lastS != null) maxLat = Math.max(maxLat, r.v * r.v * L.k / (r.boostT > 0 ? 4 : 1)); lastS = r.s;
  }
  assert.ok(maxV <= SHIP.boost + 1e-6);
  assert.ok(boostT > 0 && boostT < 120 * 0.5, `boosting ${boostT.toFixed(1)} s of 120`);
  assert.ok(maxLat < SHIP.alat * 1.6, `the hardest turn: ${maxLat.toFixed(1)} m/s²`);
  assert.ok(Math.abs(bendSpeed(1 / 500) - Math.sqrt(SHIP.alat * 500)) < 1e-9);
  // (the field strung out by skill: the best ahead of the rookie)
  const { race: R2 } = runLap(SAGAN, { skills: [1.05, 0.3, 0.6, 0.8] });
  const at = (id) => R2.racers.find((x) => x.id === id).place;
  assert.ok(at('r0') < at('r1') && at('r3') < at('r1'), 'the best rivals ahead of the rookie');
});

test('the better pilots climb out of the stream that runs against them, through the gates at its ends; a rookie fights it on the line', () => {
  const race = newCloudRace(SAGAN, { rivals: 2, seed: 'lift', skills: [1, 0.2] }), up = SAGAN.streams.find((S) => !S.with), a = SAGAN.gates[up.gates[0]], b = SAGAN.gates[up.gates[1]];
  race.phase = 'run'; race.t = 100;
  const lifts = [];
  for (const r of race.racers.slice(1)) { r.s = (a.s + b.s) / 2; stepCloudRace(race, 0, { p: [0, 0, 0], v: [0, 0, 0] }); lifts.push(r.lift || 0); }
  assert.ok(lifts[0] > 300, `the ace: ${lifts[0].toFixed(0)} m up`); assert.equal(lifts[1], 0, 'the rookie stays in it');
  const f = between(SAGAN, a.s + 1);
  assert.ok(f.a.k === a.k && f.f < 0.01, 'at the gate the arc is back on the line');
});

test('the start: hold in the box under 90 m/s and the lights come; over the start gate before GO is a jump start, its seconds added to your time', () => {
  const tr = SAGAN, B = tr.box;
  const race = newCloudRace(tr, { practice: true, seed: 'js' });
  // (too fast in the box: no lights)
  for (let t = 0; t < 3; t += DT) stepCloudRace(race, DT, { p: [B.x, B.y, B.z], v: [200, 0, 0] });
  assert.equal(race.phase, 'stage');
  for (let t = 0; t < 2; t += DT) stepCloudRace(race, DT, { p: [B.x, B.y, B.z], v: [10, 0, 0] });
  assert.equal(race.phase, 'grid');
  // (out past the start gate during the count)
  const g0 = tr.gates[0], past = [g0.x + g0.n[0] * 80, g0.y + g0.n[1] * 80, g0.z + g0.n[2] * 80];
  const ev = []; for (let t = 0; t < 1; t += DT) ev.push(...stepCloudRace(race, DT, { p: past, v: [0, 0, 0] }));
  assert.ok(ev.some((e) => e.type === 'jumpstart'));
  assert.equal(race.player.penalty, CLOUD.jumpStart);
  // (and the lights come anyway if you never get there)
  const late = newCloudRace(tr, { practice: true, seed: 'late' });
  for (let t = 0; t < SHIP.stage + 1; t += 0.5) stepCloudRace(late, 0.5, { p: [9e4, 0, 0], v: [0, 0, 0] });
  assert.notEqual(late.phase, 'stage');
});

test('a gate is only taken through its ring: past its plane outside it is a miss, and it stays the next gate', () => {
  const race = newCloudRace(SAGAN, { practice: true, seed: 'miss' }), g0 = SAGAN.gates[0];
  race.phase = 'run'; race.t = 1;
  const side = v3.norm(v3.cross(g0.n, [0, 0, 1])), at = (along, off) => [g0.x + g0.n[0] * along + side[0] * off, g0.y + g0.n[1] * along + side[1] * off, g0.z + g0.n[2] * along + side[2] * off];
  stepCloudRace(race, DT, { p: at(-30, g0.r + 120), v: [0, 0, 0] });
  const ev = stepCloudRace(race, DT, { p: at(30, g0.r + 120), v: [0, 0, 0] });
  assert.ok(ev.some((e) => e.type === 'missed')); assert.equal(race.player.gatesDone, 0); assert.equal(nextGate(race, race.player).k, 0);
  stepCloudRace(race, DT, { p: at(-30, 20), v: [0, 0, 0] });
  const ev2 = stepCloudRace(race, DT, { p: at(30, 20), v: [0, 0, 0] });
  assert.ok(ev2.some((e) => e.type === 'gate')); assert.equal(race.player.gatesDone, 1);
});

test('lightning: in a cell’s reach as it strikes, you are struck (seconds on your time); out of it, not', () => {
  const tr = SAGAN, c = tr.cells[0], race = newCloudRace(tr, { practice: true, seed: 'zap' });
  race.phase = 'run'; race.player.gatesDone = 5;
  const strikeT = c.phase + 2 * c.period;
  race.t = strikeT - 0.5;
  const inside = [c.x + 40, c.y, (c.z0 + c.z1) / 2], ev = [];
  for (let t = 0; t < 1; t += DT) ev.push(...stepCloudRace(race, DT, { p: inside, v: [0, 0, 0] }));
  assert.ok(ev.some((e) => e.type === 'strike' && e.cell === 0)); assert.ok(ev.some((e) => e.type === 'struck'));
  assert.equal(race.player.penalty, CLOUD.penalty); assert.equal(race.player.strikes, 1);
  const race2 = newCloudRace(tr, { practice: true, seed: 'zap2' }); race2.phase = 'run'; race2.t = strikeT - 0.5;
  const ev2 = []; for (let t = 0; t < 1; t += DT) ev2.push(...stepCloudRace(race2, DT, { p: [c.x + CLOUD.strike.radius + 60, c.y, (c.z0 + c.z1) / 2], v: [0, 0, 0] }));
  assert.ok(ev2.some((e) => e.type === 'strike') && !ev2.some((e) => e.type === 'struck'));
  // (a charge comes first: the warning)
  const race3 = newCloudRace(tr, { practice: true, seed: 'zap3' }); race3.phase = 'run'; race3.t = strikeT - CLOUD.strike.warn - 0.2;
  const ev3 = []; for (let t = 0; t < 0.5; t += DT) ev3.push(...stepCloudRace(race3, DT, { p: inside, v: [0, 0, 0] }));
  assert.ok(ev3.some((e) => e.type === 'charge' && e.cell === 0));
});

// ───────── the board, the hub, the purse, the league ─────────
test("an aerostat's board offers a cloud race and a free time trial; the racing hub opens there; a cloud event starts with no craft to choose (your own ship)", () => {
  const P = ports(scene).filter((p) => String(p.id).startsWith('spire:'));
  assert.deepEqual(P.map((p) => p.id).sort(), ['spire:huygens', 'spire:sagan']);
  for (const port of P) {
    assert.ok(cloudVenue(scene, port) && racingOffered(scene, port) && !hasVenue(scene, port));
    const list = board(scene, port, 5000).filter((m) => m.kind === 'race');
    assert.equal(list.length, 2);
    assert.ok(list.every((m) => m.discipline === 'cloud' && m.track.kind === 'cloud' && m.track.apId === port.id.slice(6)));
    assert.ok(list.some((m) => m.practice && m.fee === 0) && list.some((m) => !m.practice && m.fee > 0 && m.prizes[0] === m.fee * 6));
    assert.deepEqual(cloudWork(scene, port, 5000, 1), cloudWork(scene, port, 5000, 1));
    // the hub: its events with the course laid
    const book = new TrackBook(scene); eventsOf(list, newProfile(), book); while (book.step());
    const evs = eventsOf(list, newProfile(), book);
    assert.ok(evs.every((e) => e.ready && e.discipline === 'cloud' && e.track.cloud));
    assert.equal(kindLabel('cloud', list[0]), 'CLOUD RACE'); assert.equal(kindLabel('cloud', { practice: true }), 'CLOUD TRIAL');
    const ui = newHub(); ui.page = EVENTS; ui.sels[EVENTS] = 0;
    const a = hubKey(ui, 'Enter', { events: evs, tracks: [], crafts: [{ id: 'x', selected: true }], disciplines: DISCIPLINES }, 0);
    assert.equal(a.do, 'start'); assert.equal(a.craft, null); assert.equal(ui.stage, null);
  }
  assert.equal(DISCIPLINES.find((d) => d.id === 'cloud').status, 'open');
  assert.equal(cloudVenue(scene, { id: 'base:x', kind: 'base' }), false);
});

test('the race paid and kept: the entry, the purse, the best time, and the venue faction’s league counted', () => {
  setRacesOpen(false);
  try {
    const port = ports(scene).find((p) => p.id === 'spire:sagan'), m = board(scene, port, 5000).find((x) => x.kind === 'race' && !x.practice);
    const profile = newProfile(); profile.credits = 100000;
    const e = enterRace(profile, m);
    assert.ok(e.ok && profile.credits === 100000 - m.fee);
    const { race } = runLap(trackFromSpec(scene, m.track), { rivals: m.rivals, fee: m.fee, skills: [0.2, 0.2, 0.2, 0.2, 0.2].slice(0, m.rivals) });
    const res = finishRace(profile, e.mission, race);
    assert.equal(res.place, 1); assert.equal(res.prize, m.fee * 6); assert.ok(res.record);
    assert.equal(profile.credits, 100000 - m.fee + m.fee * 6);
    assert.ok(bestOf(profile, SAGAN.id).total === race.player.finished);
    assert.equal(profile.racing.tracks[SAGAN.id].discipline, 'cloud');
    const F = profile.racing.factions[port.faction];
    assert.deepEqual({ races: F.races, wins: F.wins, podiums: F.podiums, points: F.points }, { races: 1, wins: 1, podiums: 1, points: pointsFor(1) });
    const L = leagueOf(profile, port.faction, 'Test');
    assert.equal(L.rows.length, LEAGUE_N + 1); assert.ok(L.rows.every((q, i, a) => i === 0 || a[i - 1].points >= q.points)); assert.equal(L.you.points, 4);
  } finally { setRacesOpen(true); }
});

test("a faction's league: its own pilots the same every time, scored as the license scores; practice counts for nothing; you climb it by winning there", () => {
  assert.deepEqual(factionPilots('lantern'), factionPilots('lantern'));
  assert.notDeepEqual(factionPilots('lantern').map((p) => p.name), factionPilots('hale').map((p) => p.name));
  assert.equal(new Set(factionPilots('cobalt').map((p) => p.name)).size, LEAGUE_N);
  assert.deepEqual([pointsFor(1), pointsFor(2), pointsFor(3), pointsFor(4), pointsFor(1, true)], [4, 3, 3, 1, 0]);
  const p = newProfile();
  assert.equal(noteStanding(p, 'hale', { place: 1 }, true), 0);
  assert.equal(leagueOf(p, 'hale').you.points, 0);
  const before = leagueOf(p, 'hale').you.pos;
  for (let i = 0; i < 12; i++) noteStanding(p, 'hale', { place: 1 });
  const L = leagueOf(p, 'hale');
  assert.equal(L.record.races, 12); assert.ok(L.you.pos < before, `climbed from P${before} to P${L.you.pos}`);
  assert.equal(noteStanding(p, null, { place: 1 }), 0);
});

// ───────── the models, the HUD ─────────
test("the gates' models in the pixel style: a banded ring with lamps by its state, cables to its anchors, a drogue's gasbag; the strike cell's charge; the stream's chevron", () => {
  const next = gateMesh({ R: 150, state: 'next', hang: 'drogue' }), later = gateMesh({ R: 150, state: 'later', hang: 'arms', anchors: [[0, -300, 180], [0, 300, 180]] }), done = gateMesh({ R: 150, state: 'done', hang: 'arms', anchors: [[0, -300, 180], [0, 300, 180]] });
  assert.ok(next.length > later.length, 'the drogue adds its gasbag');
  const lampsOf = (m) => m.filter((q) => q.tag === 'glow').map((q) => q.c.join(','));
  assert.ok(lampsOf(next).length >= 20 && lampsOf(next).every((c) => c === LAMP.next.join(',')));
  assert.ok(lampsOf(later).every((c) => c === LAMP.later.join(',')));
  assert.equal(lampsOf(done).length, 0, 'a gate taken: its lamps out');
  // (the ring's inner radius is the gate's: nothing of it inside R)
  for (const q of later.filter((q) => q.kind === 'ext' && q.c !== undefined)) for (const pt of q.pts) if (Math.abs(pt[0]) < 20 && Math.hypot(pt[1], pt[2]) < 200) assert.ok(Math.hypot(pt[1], pt[2]) >= 149.9, 'clear inside');
  // (cables reach their anchors)
  for (const a of [[0, -300, 180], [0, 300, 180]]) assert.ok(later.some((q) => q.pts.some((pt) => Math.hypot(pt[0] - a[0], pt[1] - a[1], pt[2] - a[2]) < 3)));
  const c0 = chargeMesh(3300, 0), c2 = chargeMesh(3300, 2);
  assert.ok(c0.every((q) => q.tag === 'glow') && c2[0].c[2] > c0[0].c[2] - 1 && c2[0].c[0] > c0[0].c[0]);
  assert.equal(chargeMesh(3300, 1), chargeMesh(3300, 1), 'kept');
  assert.ok(chevronMesh().length === 2);
});

test("the race's HUD stands clear of the ship HUD's corner, tape and fuel, its parts apart, on the small and the larger UI layers", () => {
  for (const [W, H] of [[320, 180], [480, 270], [640, 360]]) {
    const L = cloudHudLayout(W, H), parts = [L.clock, L.board, L.air];
    for (const r of parts) { assert.ok(r.x >= 0 && r.x + r.w <= W - 55 && r.y >= 15 && r.y + r.h <= H * 0.75, `${W}x${H}: ${JSON.stringify(r)}`); }
    const over = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    assert.ok(!over(L.clock, L.board) && !over(L.board, L.air) && !over(L.clock, L.air));
  }
});

test("the race's column steps over the pitch markers' band wherever the nose is on the layer (chase view or cockpit)", () => {
  for (const [W, H] of [[320, 180], [480, 270], [640, 360]]) {
    for (let noseY = Math.round(H * 0.2); noseY <= Math.round(H * 0.6); noseY++) {
      const L = cloudHudLayout(W, H, noseY), parts = [L.clock, L.split, L.air, L.board];
      for (const r of parts) assert.ok(r.y >= L.band[1] || r.y + r.h <= L.band[0], `${W}x${H} nose ${noseY}: ${JSON.stringify(r)} in ${L.band}`);
      for (let i = 1; i < parts.length; i++) assert.ok(parts[i].y >= parts[i - 1].y + parts[i - 1].h, 'stacked, apart');
      assert.ok(L.board.rows >= 1 && L.board.rows <= 5 && L.board.y + L.board.h <= H * 0.75, `${W}x${H} nose ${noseY}: ${JSON.stringify(L.board)}`);
      if (noseY === Math.round(H * 0.34)) assert.ok(L.board.rows >= 4, 'the chase view: four or five on the standings');
    }
  }
});

test("the pilot's wiring: entered at the board through accept, stepped with the flight, its models in the view's, its HUD over the flight's, a dev address", () => {
  const P = readFileSync(new URL('../src/ui/pilot.js', import.meta.url), 'utf8'), V = readFileSync(new URL('../src/ui/pilot/view.js', import.meta.url), 'utf8'), M = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(P, /m\.discipline === 'cloud' \? cloud\.start\(m, opts\)/);
  assert.match(P, /\n {4}cloud\.step\(dt\);\n/);
  assert.match(P, /cloud\.hud\(ui, cam\)/);
  assert.match(P, /if \(!cloud\.active\(\)\) race\.cleanStale\(\)/);
  assert.match(V, /pl\.cloud\.models\(from\)/);
  assert.match(M, /params\.has\('cloudrace'\)/);
});
