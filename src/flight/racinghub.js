// The RACING HUB: the racing interface a settlement's docked menu opens (src/flight/dockmenu.js RACING, drawn by src/flight/racinghubdraw.js, run by src/ui/pilot-racinghub.js).
// This is its model and its keys, pure: the pages, the events a venue offers (the race missions of its board, each given a discipline, a license level, the track's best time),
// the tracks known (here, and where you have raced), the crafts, the career, the disciplines (ground, built, water and tube open, the rest coming), and what a key does on each page.
//   EVENTS       the races here (a circuit, a run, the free time trial, a built raceway): track, kind, length, laps, entry, prizes, your best, a turning map; ENTER: the craft choice, then the grid
//   TRACKS       every track known with records (best total, best lap, splits, medals), a map with its height, the hazard
//   GARAGE       the crafts on a turntable with their stat bars; ENTER: the one for the next race
//   CAREER       the racing record and the license (what it unlocks)
//   DISCIPLINES  the race kinds open and coming (gas giant clouds, underwater, orbital; ground, built, water and the tube time trial are open)
// An event or a track has a `discipline` field ('ground' | 'built' | 'water' | 'tube' now); the coming ones slot into DISCIPLINES and into events with no other change.
import { hasVenue } from './missions.js';
import { trackFromSpec } from './racetrack.js';
import { bestOf, clampLaps } from './race.js';
import { craftBars } from './speeder.js';
import { CRAFT, craftId, craftLabel, DEFAULT_CRAFT } from '../vehicles/model.js';
import { DISCIPLINE_OF, LICENSES, ensureRacing, licenseOf, levelOfEvent, kindOfId, careerLines, RACES_OPEN, entryFee } from './racecareer.js';
import { shapeOf } from './trackshape.js';
import { cloudVenue } from './cloudtrack.js';

export const PAGES = ['EVENTS', 'TRACKS', 'GARAGE', 'CAREER', 'DISCIPLINES'];
export const EVENTS = 0, TRACKS = 1, GARAGE = 2, CAREER = 3, DISCS = 4;

/** Whether a port offers racing: a settlement with a speeder venue (missions.js hasVenue), or an aerostat with a cloud course (cloudtrack.js cloudVenue). Stations will, when orbital racing comes (the coming disciplines are in DISCIPLINES). */
export const racingOffered = (scene, port) => hasVenue(scene, port) || cloudVenue(scene, port);

/** The disciplines (race kinds). status 'open' or 'coming'; `needs` the license level for an open one. The assets for the coming ones are being made by the game's author. */
export const DISCIPLINES = [
  { id: 'ground', name: 'GROUND', status: 'open', blurb: 'Circuits, runs and time trials over open ground in a hired hover speeder. Prizes for the podium.' },
  { id: 'built', name: 'BUILT RACEWAY', status: 'open', blurb: 'Raised decks on pylons: banked bends, ramp jumps over a chasm or lava, forks. Needs a PRO license.' },
  { id: 'cloud', name: 'GAS GIANT CLOUD RACING', status: 'open', blurb: 'In your own ship, round the aerostats over Mavis 1102: gates hung between the platforms and under drogues down through the cloud decks, ribbons of fast air to ride (and to climb out of when they run against you), lightning cells to dodge as they charge. At aerostats.' },
  { id: 'water', name: 'WATER SURFACE', status: 'open', blurb: 'Regattas on the open sea round an ocean station: ring gates and pontoon arches, lit buoys, swell, spray and rogue crests; a run to the drilling rig. At ocean stations (water worlds).' },
  { id: 'underwater', name: 'UNDERWATER', status: 'coming', blurb: 'Sealed racers through reefs and trenches under the surface. Maybe.' },
  { id: 'orbital', name: 'ORBITAL / SPACE', status: 'coming', blurb: 'Zero-g gate runs round an orbiting station and its ring. Entered from stations.' },
  { id: 'tube', name: 'TUBE', status: 'open', blurb: 'Tracks that close into tubes and half-pipes: the walls and the ceiling are the floor, with a loop, a corkscrew, glass sections and power-ups. A free time trial alone on the line, and races against a field of up to eight on the grid, in the air and on the walls: the outside wall is the fast way round a bend. At settlements.' },
];

/** What each craft is, in words that match its bars (craftBars). hire: what it costs to hire for a race beyond the entry (cr): none now, the entry covers a hired speeder. */
export const CRAFT_INFO = {
  placeholder: { blurb: 'The old hire slab, a flat tile of a hull. Steady, plain, middling at everything.', hire: 0 },
  'hover-racer': { blurb: 'Twin-engine racer: fast on the straights, hardest boost, but heavy and slow off the line.', hire: 0 },
  'hover-saucer': { blurb: 'Round and sure-footed. Turns well, and nothing else stands out.', hire: 0 },
  'hover-sphere': { blurb: 'A light canopied pod: quick off the line, best round bends, low top speed, short boost.', hire: 0 },
  'hover-talon': { blurb: 'Two long prongs: fast and precise, firm grip and quick to steer, but it takes a wide line round a bend.', hire: 0 },
  'hover-outrigger': { blurb: 'A cabin towed behind two huge engines: the hardest pull and the top speed, but heavy and slow to turn.', hire: 0 },
  'hover-eleven': { blurb: 'Number 11, the all-rounder: grips well, drifts well, no weak spot and no standout.', hire: 0 },
  'hover-pill': { blurb: 'A sturdy capsule: slow off the line, very fast once it runs, and it shoves rivals aside.', hire: 0 },
};

const KIND_LABEL = { circuit: 'CIRCUIT', p2p: 'RUN', trial: 'TIME TRIAL', built: 'BUILT RACEWAY', tube: 'TUBE TRIAL', cloud: 'CLOUD RACE' };
export const kindLabel = (v, m = null) => (v === 'tube' && m && !m.practice ? 'TUBE RACE' : v === 'cloud' && m && m.practice ? 'CLOUD TRIAL' : KIND_LABEL[v] || 'RACE');
/** The discipline an event or a track of this kind belongs to. */
export const disciplineOf = (m) => m.discipline || DISCIPLINE_OF[m.variant || (m.track && m.track.kind)] || 'ground';

/**
 * An event's difficulty as a short label, from `difficulty` or `tier` if the board gives one (a word, a number, or { label | name }); null if it gives none (the hub shows --).
 */
export function difficultyOf(m) {
  const d = m && (m.difficulty ?? m.tier);
  if (d == null || d === '') return null;
  if (typeof d === 'number') return Number.isFinite(d) ? `TIER ${d}` : null;
  if (typeof d === 'object') return String(d.label || d.name || '').toUpperCase() || null;
  return String(d).toUpperCase();
}

// ───────── the tracks of this scene, laid out a few at a time ─────────
/** Tracks from specs, built one a frame (the built raceway takes a third of a second): peek(spec) is the track, null (no course here), or undefined (not yet). */
export class TrackBook {
  constructor(scene) { this.scene = scene; this.map = new Map(); this.queue = []; }
  key(spec) { return `${spec.kind}|${spec.shape || ''}|${spec.storm ? 'S' : ''}|${spec.seed}|${spec.baseId || ''}|${spec.partnerId || ''}|${spec.hazard || ''}|${spec.file || ''}`; }
  peek(spec) { return this.map.get(this.key(spec)); }
  want(spec) { const k = this.key(spec); if (!this.map.has(k) && !this.queue.some((q) => q.k === k)) this.queue.push({ k, spec }); }
  /** Build the next wanted track (the cheap ones first). Returns whether one was built. */
  step() {
    if (!this.queue.length) return false;
    const i = this.queue.findIndex((q) => q.spec.kind !== 'built'), at = i >= 0 ? i : 0, { k, spec } = this.queue.splice(at, 1)[0];
    let tr = null;
    try { tr = trackFromSpec(this.scene, spec) || null; } catch { tr = null; }
    this.map.set(k, tr);
    return true;
  }
  get idle() { return !this.queue.length; }
}

// ───────── events ─────────
/**
 * The events a venue offers, from its board's race missions (list: missions.js board, kind 'race'). Each: { id, m (the mission), title, variant, kind (label), discipline, practice, fee, prizes,
 * hoursLeft (null: always open), difficulty (label or null), needs (license level), locked (above your license), track (or null until it's laid), trackId, name, length (m), laps, hazard,
 * best (raceBest record or null), bestPlace }. profile may be null.
 */
export function eventsOf(list, profile, book, mt = 0) {
  const R = profile ? ensureRacing(profile) : null, lic = profile ? licenseOf(profile).level : 0;
  return (list || []).filter((m) => m.kind === 'race').map((m) => {
    const tr = m.track && book ? book.peek(m.track) : null;
    if (m.track && book && tr === undefined) book.want(m.track);
    const rec = tr && R ? R.tracks[tr.id] || null : null, need = levelOfEvent(m);
    return {
      id: m.id, m, title: m.title, variant: m.variant, kind: kindLabel(m.variant, m), discipline: disciplineOf(m), practice: !!m.practice || m.variant === 'trial', fee: entryFee(m), prizes: m.prizes || [0, 0, 0],
      hoursLeft: m.practice || m.variant === 'trial' ? null : Math.max(0, Math.round((m.deadline - mt) / 3600)), difficulty: difficultyOf(m), needs: need, locked: !RACES_OPEN && need > lic,
      track: tr || null, trackId: tr ? tr.id : null, name: tr ? tr.name : m.title.replace(/^(Race|Time trial):\s*/i, ''), length: tr ? Math.round(tr.length) : null,
      laps: tr ? (tr.kind === 'circuit' ? tr.laps : 1) : null, hazard: tr ? tr.hazardKind || null : null, ready: !!tr, failed: tr === null,
      best: tr && profile ? bestOf(profile, tr.id) : null, bestPlace: rec ? rec.bestPlace : null,
    };
  });
}

// ───────── tracks ─────────
/**
 * Every track known: those the venue's events lay out now (here: true), then the ones you have raced elsewhere (a record in profile.racing.tracks). Each: { id, name, kind, discipline, venue,
 * here, event (the event index that runs on it, or -1), length, laps, hazard, record (the TrackRecord or null), best (raceBest or null), shape (live or kept), track (live or null) }.
 */
export function tracksOf(events, profile) {
  const R = ensureRacing(profile), out = [], seen = new Set();
  events.forEach((e, i) => {
    if (!e.track || seen.has(e.trackId)) return;
    seen.add(e.trackId);
    const rec = R.tracks[e.trackId] || null;
    out.push({ id: e.trackId, name: e.track.name, kind: e.track.built ? 'built' : e.track.tube ? 'tube' : e.track.kind === 'circuit' ? 'circuit' : 'p2p', discipline: e.discipline, venue: e.m.issuer ? e.m.issuer.name : null, here: true, event: i, length: Math.round(e.track.length), laps: e.laps, hazard: e.hazard, record: rec, best: bestOf(profile, e.trackId), shape: null, track: e.track });
  });
  for (const rec of Object.values(R.tracks)) {
    if (seen.has(rec.id)) continue;
    out.push({ id: rec.id, name: rec.name, kind: rec.kind || kindOfId(rec.id), discipline: rec.discipline || 'ground', venue: rec.venue, here: false, event: -1, length: rec.length, laps: rec.laps, hazard: rec.hazard, record: rec, best: bestOf(profile, rec.id), shape: rec.shape || null, track: null });
  }
  return out;
}
/** A track row's shape for the preview: its live track's, else the kept one, else null. Cached on the live track. */
const shapes = new WeakMap();
export function shapeFor(t) {
  if (t.track) { let s = shapes.get(t.track); if (!s) shapes.set(t.track, (s = shapeOf(t.track, 96))); return s; }
  return t.shape || null;
}

// ───────── crafts ─────────
/** The crafts: [{ id, label, bars, blurb, hire, selected }]. */
export function craftRows(profile) {
  const sel = craftId((profile && profile.raceCraft) || DEFAULT_CRAFT);
  return CRAFT.map((c) => ({ id: c.id, label: c.label, bars: craftBars(c.id), blurb: (CRAFT_INFO[c.id] || {}).blurb || '', hire: (CRAFT_INFO[c.id] || {}).hire || 0, selected: c.id === sel }));
}

// ───────── the hub's state and keys ─────────
/** A new hub state (the panel's). */
export function newHub(o = {}) {
  return { kind: 'racing', page: Math.max(0, Math.min(PAGES.length - 1, o.page || 0)), sels: [0, 0, 0, 0, 0], tops: [0, 0, 0, 0, 0], laps: {}, stage: null, pick: 0, note: null, noteUntil: 0, hits: [], hover: null, t: 0 };
}
/** How many rows each page's list has, from the model: { events, tracks, crafts, disciplines }. */
export const countOf = (ui, m) => [m.events.length, m.tracks.length, m.crafts.length, 0, m.disciplines.length][ui.page] || 0;
/** Rows visible at once on the lists (EVENTS 4, TRACKS 8, GARAGE 5, DISCIPLINES 7: all). */
export const VISIBLE = [4, 8, 5, 1, 7];
/** Keep the page's top row so its pick shows (the rows stay put under a pointer). */
export function keepTop(ui, len) {
  const n = VISIBLE[ui.page], sel = ui.sels[ui.page];
  let top = ui.tops[ui.page];
  if (sel < top) top = sel; else if (sel >= top + n) top = sel - n + 1;
  ui.tops[ui.page] = Math.max(0, Math.min(Math.max(0, len - n), top));
  return ui.tops[ui.page];
}
/** The pick on the current page, kept in range. */
export function pickOf(ui, m) {
  const n = countOf(ui, m);
  ui.sels[ui.page] = Math.max(0, Math.min(Math.max(0, n - 1), ui.sels[ui.page] || 0));
  return ui.sels[ui.page];
}
/** Whether an event's laps can be chosen: a circuit (not a point to point run) with its course laid. */
export const lapsChoosable = (ev) => !!ev && !!ev.track && ev.track.kind === 'circuit';
/** The laps an event will run: the player's pick for it (left and right on the EVENTS page, 1 to 10), else the track's own. */
export const lapsFor = (ui, ev) => (!ev ? null : lapsChoosable(ev) && ui.laps && ui.laps[ev.id] ? clampLaps(ui.laps[ev.id]) : ev.laps);
const say = (ui, now, s, secs = 2.4) => { ui.note = s; ui.noteUntil = now + secs; };
const TAB_KEYS = { tabNext: 1, e: 1, ArrowRight: 1, tabPrev: -1, q: -1, ArrowLeft: -1 }; // (on the EVENTS page the arrows left and right set the laps of a circuit instead: q, e and the shoulder buttons still turn the page)

/**
 * A key on the hub (k: 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Escape', 'tabNext', 'tabPrev', 'e', 'q'). Changes the state; returns what the pilot must do:
 * { do: 'close' } | { do: 'start', event, craft } | { do: 'select', craft } | null. m: the model (events, tracks, crafts, disciplines, profile).
 */
export function hubKey(ui, k, m, now = 0) {
  // the craft choice, over an event
  if (ui.stage === 'craft') {
    const n = m.crafts.length;
    if (k === 'ArrowUp' || k === 'ArrowLeft' || k === 'q' || k === 'tabPrev') ui.pick = (ui.pick + n - 1) % n;
    else if (k === 'ArrowDown' || k === 'ArrowRight' || k === 'e' || k === 'tabNext') ui.pick = (ui.pick + 1) % n;
    else if (k === 'Escape' || k === 'Backspace') ui.stage = null;
    else if (k === 'Enter') { const ev = m.events[pickOf({ ...ui, page: EVENTS }, m)]; ui.stage = null; if (ev) return { do: 'start', event: ev, craft: m.crafts[ui.pick].id, laps: lapsChoosable(ev) ? lapsFor(ui, ev) : 0 }; }
    return null;
  }
  if (k === 'Escape' || k === 'Backspace') return { do: 'close' };
  if ((k === 'ArrowLeft' || k === 'ArrowRight') && ui.page === EVENTS) {
    const ev = m.events[pickOf(ui, m)];
    if (lapsChoosable(ev)) { const n = clampLaps(lapsFor(ui, ev) + (k === 'ArrowRight' ? 1 : -1)); (ui.laps = ui.laps || {})[ev.id] = n; return null; }
  }
  if (TAB_KEYS[k]) { ui.page = (ui.page + TAB_KEYS[k] + PAGES.length) % PAGES.length; ui.note = null; return null; }
  const n = countOf(ui, m);
  if (k === 'ArrowUp' || k === 'ArrowDown') {
    if (n) ui.sels[ui.page] = Math.max(0, Math.min(n - 1, pickOf(ui, m) + (k === 'ArrowDown' ? 1 : -1)));
    return null;
  }
  if (k !== 'Enter') return null;
  const i = pickOf(ui, m);
  if (ui.page === EVENTS) {
    const ev = m.events[i];
    if (!ev) return null;
    if (ev.locked) { say(ui, now, `NEEDS A ${LICENSES[ev.needs].name} LICENSE (CAREER PAGE)`); return null; }
    if (ev.failed) { say(ui, now, 'NO COURSE CAN BE LAID FOR THIS ONE'); return null; }
    if (ev.discipline === 'cloud') return { do: 'start', event: ev, craft: null, laps: lapsChoosable(ev) ? lapsFor(ui, ev) : 0 }; // (a cloud race is flown in your own ship: no craft to choose)
    const c = m.crafts.findIndex((x) => x.selected);
    ui.pick = Math.max(0, c); ui.stage = 'craft';
  } else if (ui.page === TRACKS) {
    const t = m.tracks[i];
    if (!t) return null;
    if (t.event >= 0) { ui.page = EVENTS; ui.sels[EVENTS] = t.event; } else say(ui, now, 'RACED AT ANOTHER VENUE: GO THERE TO RACE IT');
  } else if (ui.page === GARAGE) {
    const c = m.crafts[i];
    if (c) { say(ui, now, `${c.label} IS YOUR CRAFT FOR THE NEXT RACE`); return { do: 'select', craft: c.id }; }
  } else if (ui.page === DISCS) {
    const d = m.disciplines[i];
    if (!d) return null;
    if (d.status === 'open') { ui.page = EVENTS; } else say(ui, now, `${d.name}: COMING SOON`);
  }
  return null;
}

/** A click on a recorded hit ({ kind, i }): { do } as hubKey, or null. A row clicked once is picked; clicked again it does what Enter does. */
export function hubClick(ui, h, m, now = 0) {
  if (!h) return null;
  if (ui.stage === 'craft') {
    if (h.kind === 'cpick') { if (ui.pick === h.i) return hubKey(ui, 'Enter', m, now); ui.pick = h.i; return null; }
    if (h.kind === 'cgo') return hubKey(ui, 'Enter', m, now);
    if (h.kind === 'cback') ui.stage = null;
    return null;
  }
  if (h.kind === 'tab') { ui.page = h.i; ui.note = null; return null; }
  if (h.kind === 'back') return { do: 'close' };
  if (h.kind === 'row') {
    if (ui.sels[ui.page] === h.i) return hubKey(ui, 'Enter', m, now);
    ui.sels[ui.page] = h.i; return null;
  }
  return null;
}

/** A pointer over a hit: a row picks itself (as the other menus' rows do). */
export function hubHover(ui, h) {
  ui.hover = h && h.kind !== 'row' && h.kind !== 'cpick' ? h : null;
  if (!h) return;
  if (ui.stage === 'craft') { if (h.kind === 'cpick') ui.pick = h.i; return; }
  if (h.kind === 'row') ui.sels[ui.page] = h.i;
}

/** The model the hub draws and keys work on, from what the pilot knows. env: { profile, list (the board), mt, book, venue (the port's name), port }. */
export function hubModel(env) {
  const profile = env.profile, events = eventsOf(env.list, profile, env.book, env.mt || 0), tracks = tracksOf(events, profile);
  return { venue: env.venue || '', credits: profile.credits || 0, events, tracks, crafts: craftRows(profile), disciplines: DISCIPLINES, license: licenseOf(profile), career: careerLines(profile), racing: ensureRacing(profile), profile, craft: craftId(profile.raceCraft || DEFAULT_CRAFT), craftLabel: craftLabel(craftId(profile.raceCraft || DEFAULT_CRAFT)) };
}
