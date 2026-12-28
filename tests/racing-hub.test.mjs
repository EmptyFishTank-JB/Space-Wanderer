// The racing hub (src/flight/racinghub.js its model and keys, racinghubdraw.js its look, racecareer.js the record in the save, dockmenu.js the RACING row that opens it): the record's counts, the
// license and what it asks of an event, the migration of the best times already kept, the events a venue's board gives (each with a discipline, a license level and its track), the keys on every
// page (tabs, the craft choice, the garage, the coming disciplines), the mouse's clicks, and the drawing: every line of text inside its box and the frame at every UI size, nothing overlapping.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { board, ports, hasVenue } from '../src/flight/missions.js';
import { newProfile, loadProfile, saveProfile } from '../src/flight/career.js';
import { enterRace, finishRace, abandonRace } from '../src/flight/racemission.js';
import { newRace, stepRace, rivalInput } from '../src/flight/race.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { shapeOf, shapeBounds } from '../src/flight/trackshape.js';
import { ensureRacing, noteRace, noteAbandon, licenseOf, licenseWhy, levelFor, LICENSES, POINTS, levelOfEvent, kindOfId, careerLines } from '../src/flight/racecareer.js';
import { PAGES, DISCIPLINES, TrackBook, eventsOf, tracksOf, craftRows, difficultyOf, disciplineOf, newHub, hubKey, hubClick, hubHover, hubModel, racingOffered, countOf, EVENTS, TRACKS, GARAGE, CAREER, DISCS } from '../src/flight/racinghub.js';
import { drawRacingHub, tabBoxes, L } from '../src/flight/racinghubdraw.js';
import { dockItems, dockNav, dockRect, drawDockMenu, ROWS, TILES, DOCK_ITEMS, MENU_H, menuHeight } from '../src/flight/dockmenu.js';
import { CRAFT } from '../src/vehicles/model.js';
import * as UI from '../src/render/ui.js';
import { setPictureWidth } from '../src/render/gfx.js';
import { setRacesOpen } from '../src/flight/racecareer.js'; setRacesOpen(false); // (changed: races are open with no fee by default for testing; these tests check the license and fee rules)

const sys = getSystem(MW1_SEED, 'real:sol', data.space);
const scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
const base = scene.bases[0], port = ports(scene).find((p) => p.id === base.id);
const list = board(scene, port, sys.startMt, null).filter((m) => m.kind === 'race');
const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
const profile0 = () => ({ ...newProfile(), credits: 5000 });
/** The tracks of the board laid out (all of them), as the hub does a frame at a time. */
function book() { const b = new TrackBook(scene); for (const m of list) b.want(m.track); while (b.step()); return b; }
const B = book();
const model = (profile = profile0(), over = {}) => hubModel({ profile, list, mt: sys.startMt, book: B, venue: base.name, ...over });

// ───────── the record ─────────
test('a new record: nothing counted, the ROOKIE license, which asks only circuits and time trials', () => {
  const p = profile0(), R = ensureRacing(p);
  assert.equal(R.entered, 0); assert.equal(R.points, 0);
  assert.equal(licenseOf(p).license.name, 'ROOKIE');
  const by = Object.fromEntries(list.map((m) => [m.variant, m]));
  assert.equal(licenseWhy(p, by.circuit), null); assert.equal(licenseWhy(p, by.trial), null);
  assert.match(licenseWhy(p, by.p2p), /CLUB/);
  if (by.built) assert.match(licenseWhy(p, by.built), /PRO/);
  assert.deepEqual(LICENSES.map((l) => l.level), [0, 1, 2, 3]);
  assert.equal(levelFor(2), 0); assert.equal(levelFor(3), 1); assert.equal(levelFor(10), 2); assert.equal(levelFor(24), 3); assert.equal(levelFor(1e6), 3);
  assert.equal(levelOfEvent({ variant: 'p2p' }), 1); assert.equal(levelOfEvent({ variant: 'p2p', license: 3 }), 3);
});

test('a race counted: places move the points, the medals, the best placing per kind; a time trial is a run and no entry; an abandoned entry is a did-not-finish', () => {
  const p = profile0(), m = list.find((x) => x.variant === 'circuit'), tr = trackFromSpec(scene, m.track);
  const race = (craft = 'hover-racer') => ({ track: tr, laps: tr.laps, practice: false, player: { craft } });
  const a = noteRace(p, { ...m, paid: m.fee }, race(), { place: 4, prize: 0, dnf: false });
  assert.equal(a.points, POINTS.finish); assert.equal(p.racing.entered, 1); assert.equal(p.racing.finished, 1); assert.equal(p.racing.podiums, 0);
  const b = noteRace(p, { ...m, paid: m.fee }, race('hover-saucer'), { place: 3, prize: 100, dnf: false });
  assert.equal(b.points, POINTS.podium); assert.equal(p.racing.points, 4); assert.equal(b.promoted && b.promoted.name, 'CLUB', 'four points: the CLUB license');
  assert.equal(licenseWhy(p, list.find((x) => x.variant === 'p2p')), null, 'the run is open now');
  const c = noteRace(p, { ...m, paid: m.fee }, race(), { place: 1, prize: 900, dnf: false });
  assert.equal(c.points, POINTS.win); assert.equal(p.racing.wins, 1); assert.equal(p.racing.podiums, 2); assert.equal(p.racing.earnings, 1000);
  const t = p.racing.tracks[tr.id];
  assert.deepEqual(t.medals, { gold: 1, silver: 0, bronze: 1 }); assert.equal(t.bestPlace, 1); assert.equal(t.runs, 3);
  assert.equal(p.racing.best.circuit.place, 1);
  assert.equal(p.racing.distance, 3 * Math.round(tr.length * tr.laps)); assert.equal(p.racing.craft['hover-racer'], 2);
  assert.equal(t.kind, 'circuit'); assert.equal(t.discipline, 'ground'); assert.ok(t.shape && t.shape.pts.length > 10, 'a shape kept for the track');
  // a time trial: a run of the track, not an entry
  const trial = list.find((x) => x.variant === 'trial'), e0 = p.racing.entered;
  const tp = noteRace(p, trial, { ...race(), practice: true }, { place: 1, prize: 0, dnf: false });
  assert.equal(tp.points, 0); assert.equal(p.racing.entered, e0); assert.equal(p.racing.trials, 1); assert.equal(p.racing.tracks[tr.id].runs, 4);
  // a DNF and a pulled-out entry
  noteRace(p, { ...m, paid: m.fee }, race(), { place: 6, prize: 0, dnf: true });
  noteAbandon(p, { ...m, paid: m.fee }); noteAbandon(p, trial);
  assert.equal(p.racing.dnf, 2); assert.equal(p.racing.entered, e0 + 2); assert.equal(p.racing.fees, 5 * m.fee, 'four paid races and an abandoned entry');
  assert.equal(careerLines(p)[0][0], 'RACES ENTERED');
});

test('the best times already kept become track records and finished races once, whatever order the code finds them in', () => {
  const old = { ...newProfile(), raceBest: { 'circuit:luna:a:b': { total: 90, splits: [10, 20], lap: 30, name: 'Old Circuit' }, 'built:mars:x:y': { total: 50, splits: [], lap: 16, name: 'Old Deck' }, 'p2p:mars:q:r': { total: 300, splits: [], lap: null, name: 'Old Run' } } };
  const R = ensureRacing(old);
  assert.equal(Object.keys(R.tracks).length, 3); assert.equal(R.finished, 3); assert.equal(R.entered, 3); assert.equal(R.points, 3);
  assert.deepEqual(['circuit', 'built', 'p2p'].map((k) => R.tracks[Object.keys(R.tracks).find((id) => id.startsWith(`${k}:`))].kind), ['circuit', 'built', 'p2p']);
  assert.equal(R.tracks['built:mars:x:y'].discipline, 'built'); assert.equal(R.tracks['circuit:luna:a:b'].name, 'Old Circuit');
  const again = JSON.stringify(ensureRacing(old));
  assert.equal(JSON.stringify(ensureRacing(old)), again, 'idempotent');
  assert.equal(licenseOf(old).license.name, 'CLUB');
  // a best time put in raceBest later by code that doesn't know the record: a track record is made, no race is counted twice
  old.raceBest['circuit:luna:new'] = { total: 70, splits: [], lap: 20, name: 'New' };
  const n = ensureRacing(old);
  assert.ok(n.tracks['circuit:luna:new']); assert.equal(n.finished, 3);
  assert.equal(kindOfId('built:a'), 'built'); assert.equal(kindOfId('dev:luna:1'), 'circuit');
});

test('it is saved and loaded with the rest of the career; a saved career from before it is migrated on loading, and a new one is left alone', () => {
  const st = store(), p = profile0();
  ensureRacing(p); p.racing.wins = 2; p.racing.tracks.t = { id: 't', name: 'T', kind: 'circuit', medals: { gold: 1, silver: 0, bronze: 0 } };
  saveProfile(p, st);
  const back = loadProfile(st);
  assert.equal(back.racing.wins, 2); assert.equal(back.racing.tracks.t.medals.gold, 1);
  const st2 = store(); saveProfile({ ...newProfile(), raceBest: { 'circuit:luna:a:b': { total: 90, splits: [], lap: 30, name: 'Old' } } }, st2);
  const mig = loadProfile(st2);
  assert.equal(mig.racing.finished, 1); assert.ok(mig.racing.tracks['circuit:luna:a:b']);
  assert.equal(loadProfile(store()).racing, undefined, 'a new career has no racing record until it races');
});

test('a race run through the mission flow is counted: the entry, the place, the points, the best time, the shape of the track', () => {
  const p = profile0(), m = list.find((x) => x.variant === 'circuit'), entered = enterRace(p, m).mission;
  const track = trackFromSpec(scene, m.track), race = newRace(track, { seed: 11, rivals: 3, env: { g: scene.byId[base.bodyId].g } });
  while (race.phase !== 'done' && race.t < 600) stepRace(race, 1 / 60, rivalInput(race, race.player, 1 / 60));
  const res = finishRace(p, entered, race);
  assert.equal(p.racing.entered, 1); assert.equal(p.racing.finished, 1); assert.equal(p.racing.fees, m.fee); assert.equal(p.racing.tracks[track.id].runs, 1);
  assert.equal(p.racing.points, res.place === 1 ? 4 : res.place <= 3 ? 3 : 1);
  assert.ok(p.raceBest[track.id], 'the best time is where it always was');
  assert.equal(p.racing.finished + p.racing.dnf, p.racing.entered);
  const q = profile0(), m2 = list.find((x) => x.variant === 'p2p'), e2 = enterRace(q, m2).mission;
  abandonRace(q, e2);
  assert.equal(q.racing.entered, 1); assert.equal(q.racing.dnf, 1); assert.equal(q.racing.fees, m2.fee);
});

// ───────── events and tracks ─────────
test('a track boiled down to a shape: a few dozen whole-number points, its start, its height', () => {
  const tr = trackFromSpec(scene, list.find((x) => x.variant === 'circuit').track), s = shapeOf(tr, 60);
  assert.ok(s.pts.length <= 61 && s.pts.length >= 20); assert.ok(s.closed); assert.ok(s.start && s.start.length === 3);
  assert.ok(s.pts.every((q) => q.every(Number.isInteger)));
  const b = shapeBounds(s); assert.ok(b.extent > 500 && b.length > 2000 && b.hi >= b.lo);
  assert.ok(JSON.stringify(s).length < 3000, 'small enough to keep in the save');
  const run = shapeOf(trackFromSpec(scene, list.find((x) => x.variant === 'p2p').track), 72);
  assert.ok(!run.closed && run.pts.length <= 74);
  const built = list.find((x) => x.variant === 'built');
  if (built) { const sb = shapeOf(trackFromSpec(scene, built.track)); assert.ok(sb.branch && sb.hz.length >= 1 && shapeBounds(sb).range > 10); }
});

test('the events: a circuit, a run, the free time trial (and a built raceway where there is one), each with a discipline, a license level, fee, prizes, and its track once laid out', () => {
  assert.ok(racingOffered(scene, port)); assert.ok(hasVenue(scene, port));
  const st = ports(scene).find((p) => p.kind === 'station');
  if (st) assert.ok(!racingOffered(scene, st), 'a station has none yet');
  const p = profile0(), none = eventsOf(list, p, new TrackBook(scene), sys.startMt);
  assert.ok(none.every((e) => !e.ready && e.track === null), 'before the tracks are laid out');
  const ev = eventsOf(list, p, B, sys.startMt);
  assert.deepEqual(ev.map((e) => e.variant).filter((v) => v !== 'built' && v !== 'tube'), ['circuit', 'p2p', 'trial']); // (the TUBE time trial is on the board too: tests/tube-racing.test.mjs)
  for (const e of ev) {
    assert.ok(e.ready && e.trackId && e.length > 1000 && e.laps >= 1, e.title);
    assert.ok(['ground', 'built', 'tube'].includes(e.discipline)); assert.equal(e.discipline, e.variant === 'built' ? 'built' : e.variant === 'tube' ? 'tube' : 'ground'); // (tube: the TUBE time trial)
    assert.equal(e.difficulty, null, 'no difficulty on the board yet: shown as --');
  }
  const by = Object.fromEntries(ev.map((e) => [e.variant, e]));
  assert.equal(by.trial.practice, true); assert.equal(by.trial.fee, 0); assert.equal(by.trial.hoursLeft, null);
  assert.equal(by.circuit.locked, false); assert.equal(by.p2p.locked, true); assert.equal(by.p2p.needs, 1);
  assert.equal(by.trial.trackId, by.circuit.trackId, 'the trial runs on the circuit');
  ensureRacing(p).points = 3;
  assert.equal(eventsOf(list, p, B, sys.startMt).find((e) => e.variant === 'p2p').locked, false);
  // a difficulty or a tier on the mission, when the board gives one
  assert.equal(difficultyOf({ difficulty: 'hard' }), 'HARD'); assert.equal(difficultyOf({ tier: 2 }), 'TIER 2'); assert.equal(difficultyOf({ difficulty: { label: 'Rookie' } }), 'ROOKIE'); assert.equal(difficultyOf({}), null);
  const tiered = eventsOf(list.map((m) => ({ ...m, difficulty: 'easy' })), p, B, sys.startMt);
  assert.ok(tiered.every((e) => e.difficulty === 'EASY'));
  assert.equal(disciplineOf({ discipline: 'cloud' }), 'cloud', 'a coming discipline slots in by the field');
});

test('the tracks known: this venue\'s, then those raced elsewhere (their shape kept in the record)', () => {
  const p = profile0(), ev = eventsOf(list, p, B, sys.startMt);
  const t0 = tracksOf(ev, p);
  assert.ok(t0.every((t) => t.here && t.track), 'a new career knows this venue\'s tracks'); assert.equal(new Set(t0.map((t) => t.id)).size, t0.length, 'the trial and the circuit share one');
  ensureRacing(p).tracks['circuit:mars:away'] = { id: 'circuit:mars:away', name: 'Away', kind: 'circuit', discipline: 'ground', venue: 'Elsewhere', length: 6000, laps: 2, hazard: null, runs: 1, wins: 0, podiums: 0, medals: { gold: 0, silver: 0, bronze: 0 }, bestPlace: 4, shape: { pts: [[0, 0, 0], [100, 0, 5], [100, 100, 0]], closed: true, start: [0, 0, 0], branch: null, hz: [] } };
  const t1 = tracksOf(ev, p), away = t1.find((t) => t.id === 'circuit:mars:away');
  assert.ok(away && !away.here && away.event === -1 && away.shape && !away.track);
  assert.equal(t1.length, t0.length + 1);
});

test('the crafts: each of the game\'s, with bars, a description and no hire cost; the one chosen is marked', () => {
  const p = profile0(), rows = craftRows(p);
  assert.deepEqual(rows.map((r) => r.id), CRAFT.map((c) => c.id));
  assert.ok(rows.every((r) => r.blurb.length > 20 && r.hire === 0 && ['speed', 'accel', 'handling', 'boost', 'weight'].every((k) => r.bars[k] > 0 && r.bars[k] <= 1)));
  assert.equal(rows.filter((r) => r.selected).length, 1); assert.equal(rows.find((r) => r.selected).id, 'hover-racer');
  p.raceCraft = 'hover-sphere'; assert.equal(craftRows(p).find((r) => r.selected).id, 'hover-sphere');
});

test('the disciplines: ground and built open, the rest coming; each with a name and a few words', () => {
  assert.deepEqual(DISCIPLINES.map((d) => d.id), ['ground', 'built', 'cloud', 'water', 'underwater', 'orbital', 'tube']);
  assert.deepEqual(DISCIPLINES.filter((d) => d.status === 'open').map((d) => d.id), ['ground', 'built', 'cloud', 'water', 'tube']); // (WATER SURFACE is open now: at ocean stations; TUBE is open for the time trial) (cloud added: GAS GIANT CLOUD RACING is open at the aerostats)
  assert.ok(DISCIPLINES.every((d) => d.name && d.blurb.length > 30));
  assert.ok(DISCIPLINES.find((d) => d.id === 'cloud').name.includes('CLOUD')); assert.ok(DISCIPLINES.find((d) => d.id === 'orbital').blurb.includes('station'));
});

// ───────── keys and clicks ─────────
test('keys: pages turn with the tab keys and the arrows (round); up and down pick; Escape closes', () => {
  const m = model(), ui = newHub();
  assert.deepEqual(PAGES, ['EVENTS', 'TRACKS', 'GARAGE', 'CAREER', 'DISCIPLINES']);
  // (ArrowRight on the EVENTS page now sets a circuit's laps, 1 to 10: a page turns with the shoulder keys there, and with the arrows on the other pages: tests/the-plunge.test.mjs)
  for (const k of ['tabNext', 'e']) { ui.page = 0; hubKey(ui, k, m); assert.equal(ui.page, 1, k); }
  ui.page = 4; hubKey(ui, 'ArrowRight', m); assert.equal(ui.page, 0, 'the arrows turn the other pages');
  for (const k of ['tabPrev', 'q', 'ArrowLeft']) { ui.page = 1; hubKey(ui, k, m); assert.equal(ui.page, 0, k); } // (from page 1: the TRACKS page's arrow still turns it)
  ui.page = 0; hubKey(ui, 'tabPrev', m); assert.equal(ui.page, 4, 'round'); hubKey(ui, 'tabNext', m); assert.equal(ui.page, 0);
  hubKey(ui, 'ArrowDown', m); assert.equal(ui.sels[EVENTS], 1); hubKey(ui, 'ArrowUp', m); hubKey(ui, 'ArrowUp', m); assert.equal(ui.sels[EVENTS], 0);
  for (let i = 0; i < 20; i++) hubKey(ui, 'ArrowDown', m);
  assert.equal(ui.sels[EVENTS], m.events.length - 1);
  assert.deepEqual(hubKey(ui, 'Escape', m), { do: 'close' });
});

test('an event: Enter opens the craft choice (on the craft last chosen), a key cycles it, Enter starts with it, Escape goes back; a locked event says what it needs', () => {
  const m = model(), ui = newHub(), at = (v) => m.events.findIndex((e) => e.variant === v);
  ui.sels[EVENTS] = at('p2p');
  assert.equal(hubKey(ui, 'Enter', m, 10), null); assert.equal(ui.stage, null); assert.match(ui.note, /CLUB LICENSE/); assert.ok(ui.noteUntil > 10);
  ui.sels[EVENTS] = at('circuit');
  hubKey(ui, 'Enter', m); assert.equal(ui.stage, 'craft'); assert.equal(m.crafts[ui.pick].id, 'hover-racer');
  hubKey(ui, 'ArrowDown', m); assert.equal(m.crafts[ui.pick].id, 'hover-saucer');
  assert.equal(hubKey(ui, 'Escape', m), null); assert.equal(ui.stage, null);
  hubKey(ui, 'Enter', m); hubKey(ui, 'ArrowUp', m); hubKey(ui, 'ArrowUp', m);
  const go = hubKey(ui, 'Enter', m);
  assert.equal(go.do, 'start'); assert.equal(go.craft, m.crafts[ui.pick].id); assert.equal(go.event.variant, 'circuit'); assert.equal(ui.stage, null);
  ui.sels[EVENTS] = at('trial'); hubKey(ui, 'Enter', m); assert.equal(ui.stage, 'craft', 'practice too');
});

test('the garage picks the craft for the next race; the tracks page jumps to its event; the disciplines say coming, or open the events', () => {
  const m = model(), ui = newHub({ page: GARAGE });
  ui.sels[GARAGE] = 2; const r = hubKey(ui, 'Enter', m, 5);
  assert.deepEqual(r, { do: 'select', craft: 'hover-saucer' }); assert.match(ui.note, /SAUCER/);
  ui.page = TRACKS; ui.sels[TRACKS] = 0; hubKey(ui, 'Enter', m); assert.equal(ui.page, EVENTS); assert.equal(ui.sels[EVENTS], m.tracks[0].event);
  ui.page = DISCS; ui.sels[DISCS] = 4; hubKey(ui, 'Enter', m, 1); assert.equal(ui.page, DISCS); assert.match(ui.note, /UNDERWATER: COMING SOON/); // (was the cloud row, 2: cloud racing is open now, so a coming one is asked for)
  ui.sels[DISCS] = 0; hubKey(ui, 'Enter', m); assert.equal(ui.page, EVENTS);
  ui.page = CAREER; assert.equal(countOf(ui, m), 0); assert.equal(hubKey(ui, 'Enter', m), null);
});

test('the mouse: hovering a row picks it, a tab opens its page, a click on the picked row does what Enter does, the buttons of the craft choice work', () => {
  const m = model(), ui = newHub();
  hubHover(ui, { kind: 'row', i: 1 }); assert.equal(ui.sels[EVENTS], 1); assert.equal(ui.hover, null);
  hubHover(ui, { kind: 'tab', i: 3 }); assert.equal(ui.hover.kind, 'tab');
  hubClick(ui, { kind: 'tab', i: 2 }, m); assert.equal(ui.page, GARAGE);
  hubClick(ui, { kind: 'tab', i: 0 }, m);
  ui.sels[EVENTS] = 0; assert.equal(hubClick(ui, { kind: 'row', i: 2 }, m), null); assert.equal(ui.sels[EVENTS], 2, 'one click picks');
  ui.sels[EVENTS] = m.events.findIndex((e) => e.variant === 'circuit');
  hubClick(ui, { kind: 'row', i: ui.sels[EVENTS] }, m); assert.equal(ui.stage, 'craft', 'a click on the picked one opens the choice');
  hubClick(ui, { kind: 'cpick', i: 3 }, m); assert.equal(ui.pick, 3);
  assert.equal(hubClick(ui, { kind: 'cgo', i: 0 }, m).do, 'start');
  hubClick(ui, { kind: 'tab', i: 0 }, m); hubKey(ui, 'Enter', m); hubClick(ui, { kind: 'cback', i: 0 }, m); assert.equal(ui.stage, null);
  assert.deepEqual(hubClick(ui, { kind: 'back', i: 0 }, m), { do: 'close' });
});

// ───────── the docked menu's RACING row ─────────
test('the docked menu has a RACING row after the services where races are offered, and not elsewhere', () => {
  const at = (over = {}) => ({ fuel: 1, hull: 1, credits: 5000, fuelCost: 0, repairCost: 0, restock: { cost: 0, min: 0 }, hangar: null, port: { kind: 'base' }, ready: 0, walk: null, computer: false, launchKey: 'SHIFT+L', ...over });
  assert.deepEqual(dockItems(at()).map((x) => x.id), DOCK_ITEMS, 'none: the menu as it was');
  const on = dockItems(at({ racing: { right: 'CLUB' } }));
  assert.deepEqual(on.map((x) => x.id), [...TILES, 'services', 'racing', 'launch', 'disembark']);
  const r = on.find((x) => x.id === 'racing');
  assert.ok(r.enabled && r.label === 'RACING' && r.right === 'CLUB' && /EVENTS/.test(r.why));
  // the steps run through it, the last one is disembark
  let m = { sel: TILES.length, col: 0 };
  for (let i = 0; i < 9; i++) m = { ...m, ...dockNav(m, 'down', on.length) };
  assert.equal(m.sel, on.length - 1);
  assert.equal(dockNav({ sel: TILES.length + 1, col: 2 }, 'up', on.length).sel, TILES.length);
});

test('the menu with the racing row is a row taller, its foot where the other\'s is, and all of it inside its frame at every size', () => {
  const a = dockRect(320, 180), b = dockRect(320, 180, 4);
  assert.equal(b.h, a.h + 10); assert.equal(b.y + b.h, a.y + a.h); assert.equal(b.w, a.w); assert.equal(menuHeight(3), MENU_H); assert.equal(ROWS.length, 3);
  const items = dockItems({ fuel: 1, hull: 1, credits: 5000, fuelCost: 0, repairCost: 0, restock: { cost: 0, min: 0 }, hangar: null, port: { kind: 'base' }, ready: 2, walk: null, computer: false, launchKey: 'SHIFT+L', racing: { right: 'ROOKIE' } });
  for (const [w, h] of [[320, 180], [457, 257], [640, 360]]) {
    const rects = [], ctx = { fillStyle: '', fillRect(x, y, ww, hh) { rects.push([x, y, ww, hh]); }, save() {}, restore() {} };
    const boxes = drawDockMenu(ctx, { items, sel: TILES.length + 1, a: 1, header: 'PAD 1 · TRANQUILITY BASE' }, w, h), R = dockRect(w, h, 4);
    assert.equal(boxes.length, items.length);
    for (const q of rects) assert.ok(q[0] >= R.x && q[1] >= R.y - 4 && q[0] + q[2] <= R.x + R.w && q[1] + q[3] <= R.y + R.h, `${w}x${h}: ${q} in ${JSON.stringify(R)}`);
    for (const bx of boxes) assert.ok(bx[0] >= R.x && bx[1] >= R.y && bx[0] + bx[2] <= R.x + R.w && bx[1] + bx[3] <= R.y + R.h);
  }
});

// ───────── the look: nothing overlaps or leaves the frame ─────────
const rec = () => { const r = []; return { r, fillStyle: '', fillRect(x, y, w, h) { r.push({ x, y, w, h, c: this.fillStyle }); }, save() {}, restore() {}, translate() {}, setTransform() {}, scale() {} }; };
const sizes = [[320, 180, 1, 1], [1280, 720, 4, 0.4], [1280, 720, 4, 1], [1120, 630, 3.5, 1], [1920, 1080, 6, 0.4], [1920, 1080, 6, 1], [1600, 720, 4, 0.4]];
const under = (fn) => { try { for (const pw of [320, 400]) for (const [w, h, s, size] of sizes) { setPictureWidth(pw); UI.setUiSize(size); UI.layoutUi(pw === 400 ? Math.round(w * 1.25) : w, h, s, Math.min(3, s)) /* (the layer follows the render scale: as fine as the screen, to 3X) */; fn(`${w}x${h} at ${size}, picture ${pw}`); } } finally { setPictureWidth(320); UI.setUiSize(UI.UI_DEFAULT); UI.layoutUi(320, 180, 1); } };
const meets = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** Draw a state and check it: all of it in the 320x180 window, every line of text in its own box and clear of every other, the tabs and the frame's parts clear of each other. */
function check(where, m, ui, o = {}) {
  const c = rec(), boxes = [], out = drawRacingHub(c, m, ui, 3.3, { boxes, ...o });
  const tag = `${where} page ${PAGES[ui.page]} sel ${ui.sels[ui.page]}${ui.stage ? ' craft choice' : ''}`;
  for (const q of c.r) {
    if (/^rgba\(8,9,13/.test(q.c) && q.w >= 320 && q.h >= 180) continue; // (the backdrop, out to the layer's edges)
    if (q.w * q.h > 320 * 180 / 2 && q.c.startsWith('rgba(0,0,0')) continue;
    assert.ok(q.x >= 0 && q.y >= 0 && q.x + q.w <= 320 && q.y + q.h <= 180, `${tag}: a piece outside the 320x180 window: ${JSON.stringify(q)}`);
  }
  assert.ok(boxes.length > 8, `${tag}: text drawn`);
  for (const b of boxes) {
    assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 320 && b.y + b.h <= 180, `${tag}: text outside the window: ${b.s} ${JSON.stringify(b)}`);
    assert.ok(b.x >= b.box.x - 1 && b.x + b.w <= b.box.x + b.box.w + 1, `${tag}: text outside its box: ${b.s} ${JSON.stringify(b)}`);
  }
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(!meets(boxes[i], boxes[j]), `${tag}: text overlaps: "${boxes[i].s}" ${JSON.stringify(boxes[i])} and "${boxes[j].s}" ${JSON.stringify(boxes[j])}`);
  for (const h of out.hits) assert.ok(h.x >= 0 && h.y >= 0 && h.x + h.w <= 320 && h.y + h.h <= 180, `${tag}: a hit outside the window ${JSON.stringify(h)}`);
  return out;
}

test('the frame\'s fixed parts: the tabs side by side in a row, clear of the craft chip and the header, the back button clear of the hint', () => {
  const tabs = tabBoxes();
  assert.equal(tabs.length, PAGES.length);
  for (let i = 1; i < tabs.length; i++) assert.ok(tabs[i].x >= tabs[i - 1].x + tabs[i - 1].w, 'tabs clear of each other');
  const last = tabs[tabs.length - 1];
  assert.ok(last.x + last.w + 20 <= L.chip.x, `the tabs (and the RB key after them) end clear of the chip: ${last.x + last.w}`);
  assert.ok(tabs[0].y >= L.checker.y + L.checker.h && tabs[0].y + tabs[0].h < L.body.y);
  assert.ok(L.foot.text.x + L.foot.text.w <= L.foot.back.x, 'the hint ends before the back button');
  assert.ok(L.body.y + L.body.h <= L.foot.rule);
});

test('every page, every pick, at 320x180 and the larger UI scales, with a keyboard and a controller: all inside, nothing overlapping', () => {
  const m = model(), p = m.profile;
  // a career with something in it, so the pages have their longest lines
  ensureRacing(p).points = 11;
  for (const e of m.events) if (e.track && !e.practice) noteRace(p, { ...e.m, paid: e.fee }, { track: e.track, laps: e.laps, player: { craft: 'hover-saucer' } }, { place: 1, prize: e.prizes[0], dnf: false });
  for (const e of m.events) if (e.track) p.raceBest = { ...(p.raceBest || {}), [e.trackId]: { total: 1234.56, splits: [10.5, 21, 32.5, 44, 55.5, 67, 78.5, 90, 101.5, 113, 124.5, 136], lap: 399.99, name: e.name } };
  ensureRacing(p).tracks['circuit:mars:away'] = { id: 'circuit:mars:away', name: 'A Very Long Name Of A Track Far Away', kind: 'circuit', discipline: 'ground', venue: 'A Settlement With A Long Name', length: 12345, laps: 3, hazard: 'lava', runs: 9, wins: 3, podiums: 5, medals: { gold: 12, silver: 100, bronze: 7 }, bestPlace: 1, shape: { pts: [[0, 0, 0], [300, 0, 40], [300, 400, 10], [0, 400, 60]], closed: true, start: [0, 0, 0], branch: [[0, 0, 0], [150, 200, 30]], hz: [[1, 2]] } };
  p.raceBest['circuit:mars:away'] = { total: 5999.99, splits: [1.5], lap: 1999.99, name: 'A Very Long Name Of A Track Far Away' };
  p.raceCraft = 'hover-sphere'; p.credits = 1234567;
  const big = model(p, { venue: 'A Settlement With A Quite Remarkably Long Name Indeed' }), pad = { choose: 'A', back: 'B', tabPrev: 'LB', tabNext: 'RB' };
  under((where) => {
    for (const withPad of [false, true]) for (let page = 0; page < PAGES.length; page++) {
      const ui = newHub({ page }), n = Math.max(1, countOf(ui, big));
      for (let sel = 0; sel < n; sel++) { ui.sels[page] = sel; check(`${where} ${withPad ? 'pad' : 'keys'}`, big, ui, withPad ? { pad: true, labels: pad } : {}); }
    }
    // the craft choice, over each event and with each craft picked
    for (let e = 0; e < big.events.length; e++) for (let c = 0; c < big.crafts.length; c++) { const ui = newHub(); ui.sels[EVENTS] = e; ui.stage = 'craft'; ui.pick = c; check(where, big, ui); check(`${where} pad`, big, ui, { pad: true, labels: pad }); }
    // a note in the foot, a hovered tab and button
    const ui = newHub(); ui.note = 'NEEDS A CLUB LICENSE (CAREER PAGE) AND MORE WORDS THAN FIT'; ui.noteUntil = 99; check(where, big, ui);
    const h = newHub(); h.hover = { kind: 'tab', i: 4, ...tabBoxes()[4] }; check(where, big, h); h.hover = { kind: 'back', i: 0, ...L.foot.back }; check(where, big, h);
  });
});

test('a venue with no tracks laid out yet, and a new career, draw too (surveying, no times, no records)', () => {
  const empty = hubModel({ profile: profile0(), list, mt: sys.startMt, book: new TrackBook(scene), venue: base.name });
  const none = hubModel({ profile: profile0(), list: [], mt: sys.startMt, book: B, venue: base.name });
  under((where) => { for (const m of [empty, none]) for (let page = 0; page < PAGES.length; page++) check(where, m, newHub({ page })); });
});

test('the pointer: rows and tabs and buttons are all recorded for it, and the craft choice records only its own', () => {
  const m = model(), ui = newHub(), out = check('320', m, ui);
  assert.equal(out.hits.filter((h) => h.kind === 'tab').length, 5); assert.ok(out.hits.some((h) => h.kind === 'back'));
  assert.equal(out.hits.filter((h) => h.kind === 'row').length, Math.min(4, m.events.length));
  ui.stage = 'craft'; const o2 = check('320', m, ui);
  assert.deepEqual([...new Set(o2.hits.map((h) => h.kind))].sort(), ['cback', 'cgo', 'cpick']);
  assert.equal(o2.hits.filter((h) => h.kind === 'cpick').length, Math.min(4, m.crafts.length)); // (the craft list shows a window of four rows once there are more craft than that: the four new hulls)
});
