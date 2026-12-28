// The racing hub's side of the pilot (src/flight/racinghub.js is its model and keys, src/flight/racinghubdraw.js its look): opened from the docked menu's RACING row at a settlement with a
// speeder venue, a panel of the pilot's own (kind 'racing') that fills the screen. It takes the board's race missions, lays out their tracks a few frames at a time, draws, turns a
// key, a click or a pointer into the hub's actions, and enters a race through the same `accept` the services board uses (the license, the entry fee and the grid are the pilot's own).
// Made by hubOps(env) with what it needs from the pilot.
import { hubModel, newHub, hubKey, hubClick, hubHover, TrackBook, EVENTS } from '../flight/racinghub.js';
import { drawRacingHub } from '../flight/racinghubdraw.js';
import { previewShip } from '../flight/preview.js';
import { vehicleMesh, isVehicle } from '../vehicles/model.js';
import { speederMesh } from '../flight/speedermesh.js';
import { craftId } from '../vehicles/model.js';

/** A craft's faces for the turntable: its model (the slab for the placeholder), moved so the middle of its box is the origin the camera circles. */
const facesCache = new Map();
function facesOf(id) {
  let f = facesCache.get(id);
  if (f) return f;
  const src = isVehicle(id) ? vehicleMesh(id, 1, null) : speederMesh(0);
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const q of src) for (const p of q.pts) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a]); }
  const c = lo.map((v, a) => (v + hi[a]) / 2);
  f = src.map((q) => ({ ...q, pts: q.pts.map((p) => [p[0] - c[0], p[1] - c[1], p[2] - c[2]]) }));
  facesCache.set(id, f);
  return f;
}

export function hubOps(env) {
  const { now, sound, save } = env;
  let book = null, last = null; // the tracks laid out for the scene the hub was opened in; the last model (a frame's, for the keys that come between frames)
  const canvases = new Map();

  /** The hub's model now: the board's races at this port, the profile, the tracks laid out so far. */
  function model() {
    const session = env.session(), sc = session.scene;
    if (!book || book.scene !== sc) book = new TrackBook(sc);
    const list = env.board().filter((m) => m.kind === 'race');
    last = hubModel({ profile: env.profile, list, mt: sc.mt, book, venue: env.venueName() });
    return last;
  }
  /** Open the hub (on a page; on the event with this id). Returns null (an action of the docked menu answers with a note or null). */
  function open(page = 0, eventId = null) {
    const ui = newHub({ page });
    env.setPanel(ui);
    const m = model();
    if (eventId) { const i = m.events.findIndex((e) => e.id === eventId); if (i >= 0) ui.sels[EVENTS] = i; }
    env.profile.racing = m.racing; // (made whole: older careers' best times become track records)
    return null;
  }
  /** The turntable's picture for a craft at a size: the craft turning, on a canvas kept per size. */
  function preview(id, w, h) {
    const key = `${w}x${h}`;
    let c = canvases.get(key);
    if (!c) { c = document.createElement('canvas'); c.width = w; c.height = h; canvases.set(key, c); }
    const bytes = previewShip(facesOf(craftId(id)), w, h, now() * 0.55);
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(bytes), w, h), 0, 0);
    return c;
  }
  /** One frame: lay out the next track, draw the hub into the panel's window. */
  function draw(ctx) {
    const ui = env.panel();
    if (book) book.step();
    const m = model(), pad = env.padOn();
    ui.hover = env.hoverHit(ui.hubHits);
    const r = drawRacingHub(ctx, m, ui, now(), { pad, labels: pad ? env.labels() : null, preview });
    ui.hubHits = r.hits;
  }
  const act = (a, ui) => {
    if (!a) return;
    if (a.do === 'close') { env.setPanel(null); return; }
    if (a.do === 'select') { env.profile.raceCraft = a.craft; save(); return; }
    if (a.do === 'start') {
      if (a.craft) env.profile.raceCraft = a.craft; // (the one picked is the one kept for the next entry; a cloud race has none: your own ship)
      const why = env.accept(a.event.m, a.laps ? { laps: a.laps } : {});
      if (!env.raceActive()) { ui.note = why || 'THE GRID IS NOT READY'; ui.noteUntil = now() + 3; sound.play('ui', { k: 0.4 }); } else save();
    }
  };
  /** A key (the pilot's panel keys: arrows, Enter, Escape, tabNext, tabPrev, q, e). */
  function key(k) {
    const ui = env.panel(), m = last || model();
    act(hubKey(ui, k, m, now()), ui);
  }
  /** The pointer moved (q: UI.pointerUi): what it's over is hovered, a row it's over picked. */
  function hover(q) {
    const ui = env.panel();
    if (ui.hubHits) hubHover(ui, hitAt(ui.hubHits, q.px, q.py));
  }
  /** A click: true if it hit something. */
  function click(q) {
    const ui = env.panel(), h = hitAt(ui.hubHits, q.px, q.py);
    if (!h) return false;
    sound.play('ui');
    act(hubClick(ui, h, last || model(), now()), ui);
    return true;
  }
  const hitAt = (hits, x, y) => (hits || []).find((h) => x >= h.x && x < h.x + h.w && y >= h.y && y < h.y + h.h) || null;
  return { open, draw, key, hover, click, model, hitAt };
}
