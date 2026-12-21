// The drum station's pad board: who is on which of its 40 pads, and when.
//
// Every pad is a guest pad. Nothing is parked for good and nothing is kept for you: each pad has its own schedule of
// visits, one at most per slot of SLOT seconds, a pure function of (station, pad, slot), so there's nothing to step
// and nothing to save: the board at mission time T is always the same, however it's asked, and loading a game puts
// the same ships on the same pads. A visit is a ship coming in through the slot, setting down on its pad, staying
// minutes, lifting and going out again (traffic.js flies it). How often a pad has a visitor is the station's load
// (world3d.js padLoad: its people, its trade), swelling and ebbing over the hours, so a busy port is fuller.
//
// The player is one more ship wanting a pad. A pad is free to them when no visit has it now or within HOLD_S; when
// none their size fits is free they queue (queueStatus): some ships waiting ahead (seeded), and each pad that frees
// in turn goes to the next, the player's turn being the (ahead + 1)th. A pad the player holds is never given to a
// visitor (`held`). Pure: no DOM.
import { PADS, sizeOf, fitsPad, PAD_SIZES, SIZE_RANK } from './world3d.js';
import { hash, strHash } from '../render/gfx.js';

export const CLASSES = [
  { id: 'mule', name: 'Mule', role: 'hauler', len: 118, wid: 44, hgt: 26, tint: [150, 120, 96] },
  { id: 'wren', name: 'Wren', role: 'courier', len: 44, wid: 22, hgt: 10, tint: [96, 130, 160] },
  { id: 'heron', name: 'Heron', role: 'liner', len: 150, wid: 36, hgt: 24, tint: [200, 200, 190] },
  { id: 'barrow', name: 'Barrow', role: 'miner', len: 86, wid: 46, hgt: 22, tint: [170, 150, 90] },
  { id: 'tern', name: 'Tern', role: 'patrol', len: 62, wid: 34, hgt: 14, tint: [110, 120, 140] },
  // the shipyard's own, flown by others
  { id: 'kestrel', name: 'Kestrel', role: 'patrol', len: 38, wid: 34, hgt: 12, tint: [92, 96, 106] },
  { id: 'courser', name: 'Courser', role: 'courier', len: 28, wid: 38, hgt: 9, tint: [196, 188, 164] },
  { id: 'linnet', name: 'Linnet', role: 'courier', len: 18, wid: 17, hgt: 5, tint: [176, 156, 100] },
  { id: 'latchwing', name: 'Latchwing', role: 'salvage', len: 17, wid: 10, hgt: 6, tint: [198, 190, 164] },
];
export const ADJ = ['Quiet', 'Second', 'Patient', 'Late', 'Small', 'Lucky', 'Long', 'Bright', 'Honest', 'Far', 'Slow', 'Brave', 'Gray', 'Kind', 'Last', 'Steady', 'Wandering', 'Early'];
export const NOUN = ['Ledger', 'Thought', 'Harvest', 'Margin', 'Kettle', 'Promise', 'Errand', 'Compass', 'Lantern', 'Anchor', 'Sparrow', 'Ration', 'Harbor', 'Orchard', 'Verdict', 'Bargain', 'Remedy', 'Tide'];

/** One pad's slot (s); a visit's legs (s): in by gravity drive, the approach to the pad, the stay, out to the drop point, the charge, away. */
export const SLOT = 800;
export const T_SC = 55, T_APP = 150, T_OUT = 80, T_CH = 5, T_AWAY = 25;
export const STAY = [240, 440];
/** A pad is the player's to take if no visitor wants it for this long (s); a clearance is kept this long if they don't dock (s). */
export const HOLD_S = 240, CLEAR_S = 600;
/** A station without a load of its own (a bare scene in a test). */
export const DEFAULT_LOAD = 0.6;
const NPADS = PADS.length;
const LIFT = 0.2; // (the share of the way out the departing ship has left its pad by)
const gate = (n) => ((n * 17) % NPADS) * (SLOT / NPADS); // (each pad's slots start a little apart from the others': its ships don't all arrive at once)

// developer flag (?padsfull=1): the pads all taken as the session begins, then freeing a few at a time
let forceFull = null;
export function setPadsFull(T0) { forceFull = T0 == null ? null : T0; memo.clear(); occMemo.key = null; }
export const padsFullAt = () => forceFull;

/** The station's key for its schedules (the first station keeps the system's own, as the traffic always had), its load, and the board's clock for a session time. */
export const padKey = (scene, st = scene.station) => ((scene.stations && scene.stations[0] !== st && st) ? `${scene.sys.id}:${st.id}` : scene.sys.id);
export const padLoadOf = (st) => (st && st.load != null ? st.load : DEFAULT_LOAD);
export const padTime = (scene, t = scene.t) => (scene.mt || 0) - (scene.t || 0) + t;

const memo = new Map();
const classFor = (h, size) => {
  const fits = CLASSES.filter((c) => SIZE_RANK[sizeOf(c.len, c.wid)] <= SIZE_RANK[size]);
  const exact = fits.filter((c) => sizeOf(c.len, c.wid) === size);
  const pool = exact.length && hash(h, 12) < 0.75 ? exact : fits;
  return pool[Math.floor(hash(h, 13) * pool.length)];
};
const pOcc = (key, load, at) => Math.max(0, Math.min(1, load * (0.85 + 0.3 * Math.sin(at / (SLOT * 6) + hash(strHash(key), 31) * 6.283))));

/** Pad n's visit in its slot j, or null when no ship comes. Each: { k, id, key, pad, cls, name, callsign, t: { in, app, pad, out, charge, away, gone }, from, fromKm, to, toKm }. */
export function visitOn(key, load, n, j) {
  const mk = `${key}|${load}|${n}|${j}|${forceFull}`;
  if (memo.has(mk)) return memo.get(mk);
  const v = make(key, load, n, j);
  if (memo.size > 8000) memo.clear();
  memo.set(mk, v);
  return v;
}
function make(key, load, n, j) {
  const g = gate(n), start = j * SLOT + g, h = strHash(`${key}:p${n}:${j}`);
  let app, stay;
  const jf = forceFull != null ? Math.floor((forceFull - g) / SLOT) : null;
  if (jf !== null && j === jf + 1) return null; // (the slot after a forced one is left empty: the forced ship may still be leaving)
  if (jf !== null && j === jf) {
    // developer: on the pad already as the session begins, and leaving some time in the next ten minutes
    app = forceFull - T_APP - 60 - hash(h, 2) * 120;
    stay = forceFull + 60 + hash(h, 3) * 560 - (app + T_APP);
  } else {
    if (!(hash(h, 1) < pOcc(key, load, start))) return null;
    stay = STAY[0] + hash(h, 3) * (STAY[1] - STAY[0]);
    app = start + hash(h, 2) * (SLOT - (T_APP + stay + T_OUT));
  }
  const pad = PADS[n - 1], cls = classFor(h, pad.size);
  const t = { in: app - T_SC, app, pad: app + T_APP };
  t.out = t.pad + stay; t.charge = t.out + T_OUT; t.away = t.charge + T_CH; t.gone = t.away + T_AWAY;
  const az = hash(h, 6) * Math.PI * 2, el = (hash(h, 7) - 0.5) * 0.6, az2 = hash(h, 8) * Math.PI * 2, el2 = (hash(h, 9) - 0.5) * 0.6;
  const k = j * NPADS + (n - 1);
  return {
    k, id: `npc:${k}`, key, pad: n, cls, name: `${ADJ[Math.floor(hash(h, 4) * ADJ.length)]} ${NOUN[Math.floor(hash(h, 5) * NOUN.length)]}`,
    callsign: `${cls.name.toUpperCase().slice(0, 2)}-${100 + Math.floor(hash(h, 10) * 900)}`, t,
    from: [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)], fromKm: 3e5 + hash(h, 11) * 2.5e6,
    to: [Math.cos(el2) * Math.cos(az2), Math.cos(el2) * Math.sin(az2), Math.sin(el2)], toKm: 2e6,
  };
}
/** When a visit has left its pad, the end of its claim on it. */
export const endOf = (v) => v.t.out + LIFT * T_OUT;
const slotOf = (n, T) => Math.floor((T - gate(n)) / SLOT);
/** Every visit of pad n that could touch the span [a, b]. */
function visitsOf(key, load, n, a, b) {
  const out = [];
  for (let j = slotOf(n, a) - 1; j <= slotOf(n, b) + 1; j++) { const v = visitOn(key, load, n, j); if (v && v.t.gone > a && v.t.in < b) out.push(v); }
  return out;
}

/**
 * Whether a visit is left out for the player's sake. held: [{ pad, from, until }], the pads the player has or has had: a
 * visit to a pad whose ship hadn't left by `from` (the player's claim) and who came before `until` (Infinity while they hold it;
 * the moment they launched after) isn't to be: the pad was theirs.
 */
export const skipped = (v, held) => !!held && held.some((h) => h.pad === v.pad && v.t.charge > (h.from ?? -Infinity) && v.t.app < (h.until ?? Infinity));
/** The visits under way at board time T (held as `skipped` has it). */
export function visitsAt(key, load, T, held = null) {
  const out = [];
  for (let n = 1; n <= NPADS; n++) {
    for (let j = slotOf(n, T) - 1; j <= slotOf(n, T) + 1; j++) {
      const v = visitOn(key, load, n, j);
      if (!v || T < v.t.in || T >= v.t.gone) continue;
      if (skipped(v, held)) continue;
      out.push(v);
    }
  }
  return out;
}
/** Pads a visitor is on now, or will want within `ahead` seconds. */
export function busyPads(key, load, T, ahead = HOLD_S, held = null) {
  const out = [];
  for (let n = 1; n <= NPADS; n++) {
    if (visitsOf(key, load, n, T, T + ahead).some((v) => v.t.app < T + ahead && endOf(v) > T && !skipped(v, held))) out.push(n);
  }
  return out;
}
/** The ships sitting on pads at T: [{ pad, cls, name }], for what a craft inside can touch. */
const occMemo = { key: null, v: [] };
export function occupied(key, load, T, held = null) {
  const mk = `${key}|${load}|${Math.floor(T)}|${forceFull}`;
  if (occMemo.key !== mk) {
    const v = [];
    for (let n = 1; n <= NPADS; n++) for (const x of visitsOf(key, load, n, T, T)) if (T >= x.t.pad && T < x.t.out + 2) v.push({ pad: n, cls: x.cls, name: x.name, visit: x });
    occMemo.key = mk; occMemo.v = v;
  }
  return held ? occMemo.v.filter((o) => !skipped(o.visit, held)) : occMemo.v;
}
/** The share of pads in use at T (0..1), for a station's status. */
export const fullness = (key, load, T) => busyPads(key, load, T, 1).length / NPADS;

// ───────── the queue ─────────
/** Ships ahead of the player when they join the line for a size (seeded: more at a busy station). */
export const waitersAhead = (key, load, size, T) => Math.min(3, Math.floor(hash(strHash(`${key}:q:${size}:${Math.floor(T / 120)}`), 1) * (1 + 3 * load)));
/** When each pad a size fits becomes the player's to take, from `since` on: [{ pad, e }] by time (a free pad's is `since` itself). */
export function freeEvents(key, load, size, since, horizon = 3 * SLOT) {
  const ev = [];
  for (const p of PADS) {
    if (!fitsPad(size, p)) continue;
    const vs = visitsOf(key, load, p.n, since, since + horizon + HOLD_S).sort((a, b) => a.t.app - b.t.app);
    const spans = vs.map((v) => [v.t.app, endOf(v)]);
    const clearFrom = (e) => !spans.some(([a, b]) => b > e && a < e + HOLD_S);
    if (clearFrom(since)) ev.push({ pad: p.n, e: since });
    for (const [, b] of spans) if (b > since && b <= since + horizon && clearFrom(b)) ev.push({ pad: p.n, e: b });
  }
  return ev.sort((a, b) => a.e - b.e || a.pad - b.pad);
}
/** The line a player is in ({ size, since, ahead }) at T: { n (their place), wait (s, or null: not within the horizon), pad (theirs now, or null) }. */
export function queueStatus(key, load, q, T, held = null) {
  const ev = freeEvents(key, load, q.size, q.since);
  const mine = ev[q.ahead];
  const gone = Math.min(q.ahead, ev.filter((x, i) => i < q.ahead && x.e <= T).length);
  const out = { n: q.ahead - gone + 1, wait: mine ? Math.max(0, mine.e - T) : null, pad: null };
  if (mine && T >= mine.e && !busyPads(key, load, T, 90, held).includes(mine.pad)) out.pad = mine.pad;
  return out;
}
export { PAD_SIZES };
