// The pilot's surface waypoints (split out of src/ui/pilot.js; the marks themselves are src/flight/waypoint.js, the panel's drawing src/flight/wppanel.js):
// the marks on the scene, the one in use and its arrival, the hold on a world's map that places or clears one, and the entry panel (typed
// coordinates or a place's name, the list of places, the controller's pad over it).
// Made by waypointOps(pl) (no behavior of its own beyond the code moved here): pl is the pilot's shared object (src/ui/pilot.js), whose getters and setters
// reach the pilot's live state and functions; every name read through it is listed in docs/engine/pilot-split.md.
import { v3, fromBody } from '../../flight/world3d.js';
import { pad } from '../gamepad.js';
import { tap as ctap, tapNav as cnav, held as cheld } from '../controls.js';
import { latLonOf, fmtLatLon, dirOf } from '../../flight/geo.js';
import { newMarks, placeMark, removeMark, markNear, marksOn, markById, markText, markable, surfaceTo, arrivedAt, placesOn, parseLatLon, fmtGround, greatCircle, wpNum, MAX_MARKS } from '../../flight/waypoint.js';
import { newPanel as newWpPanel, entryType, entryBack, entryKey, ENTRY_ROWS } from '../../flight/wppanel.js';

export function waypointOps(pl) {
  const { sound, keys, feedback } = pl; // (the pilot's own objects, fixed for its life)
  // ───────── surface waypoints (src/flight/waypoint.js, wppanel.js) ─────────
  // A mark dropped on a world's ground: from its map (hold the mark button with the reticle where you want it; again over
  // it to clear), typed coordinates, or a settlement from the list. The one in use is the target ('wp:N'): in gravitational cruise the
  // target marker and the drop work as for a settlement, near its world the HUD says how far over the ground and which way.
  const wpMarks = () => pl.session.marks || (pl.session.marks = newMarks());
  /** The mark that's the target, with its world: { m, body }, or null. */
  function activeWp() {
    if (!pl.session || wpNum(pl.session.target) == null) return null;
    const m = markById(wpMarks(), pl.session.target), body = m && m.sys === pl.session.systemId ? pl.session.scene.byId[m.body] : null;
    return body ? { m, body } : null;
  }
  /** Drop a mark on a world at a latitude and longitude and make it the target. Returns it, or null (said why). */
  function dropMark(body, lat, lon, name = null) {
    if (!markable(body)) { pl.say(`${body.name} has no ground to mark`, 2); return null; }
    const r = placeMark(wpMarks(), { sys: pl.session.systemId, body: body.id, lat, lon, name, R: body.R }, 0.05);
    if (!r.ok) { pl.say(r.why === 'full' ? `Marks are full (${MAX_MARKS}): clear one first` : 'That is not a place on the world', 2.4); return null; }
    pl.session.target = r.mark.id; pl.session.wpHit = null;
    pl.say(`${r.fresh ? 'Marked' : 'Waypoint'}: ${r.mark.name}, ${markText(r.mark, 3)}`, 2.6);
    feedback.push({ kind: 'waypointSet', name: r.mark.name, coords: markText(r.mark, 2), said: pl.toast && pl.toast.text }, () => { pl.toast = null; });
    sound.play('beep', { k: 0.8 }); pl.save();
    return r.mark;
  }
  function clearMark(m) {
    removeMark(wpMarks(), m.id);
    if (pl.session.target === m.id) { pl.session.target = null; pl.session.wpHit = null; }
    pl.say(`Mark cleared: ${m.name}`, 1.8); sound.play('beep', { k: 0.5 }); pl.save();
  }
  /** The waypoint, each frame: arrived (on the ground within 50 m) it chimes once and says so; it stays until cleared. */
  function waypointStep() {
    const a = activeWp(), c = pl.session[pl.flying] || pl.session.ship;
    if (!a || !c) { if (pl.session) pl.session.wpHit = null; return; }
    const p = pl.W(c).p, sf = surfaceTo(pl.session.scene, a.m, p);
    if (!sf) return;
    if (arrivedAt(pl.session.scene, a.m, p)) {
      if (pl.session.wpHit !== a.m.id) { pl.session.wpHit = a.m.id; pl.say(`Arrived: ${a.m.name}`, 4); pl.comm('Navigation', `Arrived at ${a.m.name}, ${markText(a.m, 3)}`); sound.play('arrive'); }
    } else if (pl.session.wpHit === a.m.id && sf.d > 0.2) pl.session.wpHit = null; // (well off it again: it chimes again on the way back)
  }
  /** The world's marks and settlements as the panel lists them. */
  function wpItems(b) {
    const c = pl.session[pl.flying] || pl.session.ship, here = c && v3.len(v3.sub(pl.W(c).p, b.c)) < b.R * 3 ? latLonOf(b, pl.W(c).p) : null, dist = (m) => (here ? fmtGround(greatCircle(b.R, here, m).d) : null);
    return [
      ...marksOn(wpMarks(), pl.session.systemId, b.id).map((m) => ({ kind: 'mark', m, name: m.name, text: markText(m, 2), active: pl.session.target === m.id, dist: dist(m) })),
      ...placesOn(pl.session.scene, b).map((pc) => ({ kind: 'place', place: pc, name: pc.name, text: fmtLatLon(pc.lat, pc.lon, 2), dist: dist(pc) })),
    ];
  }
  /** Turn the world's view toward a place on it (as the pick's seek does). */
  function wpSeek(b, lat, lon) {
    const F = pl.panel && pl.panel.focus;
    if (!F) return;
    const d = fromBody(b, dirOf(b, lat, lon));
    F.seekTo = { yaw: Math.atan2(d[0], -d[1]), pitch: Math.max(-1.2, Math.min(1.2, Math.asin(Math.max(-1, Math.min(1, d[2]))))) }; F.seek = true;
  }
  /** The mark button pressed over a world's map: held, a mark is dropped at the reticle (over a mark, cleared); tapped, the list and the entry open. */
  function startWpHold(src) {
    const F = pl.panel && pl.panel.focus;
    if (!F || F.kind === 'port' || pl.panel.wp || pl.panel.wpHold) return; // (the key's repeat: the hold's going already)
    const b = pl.session.scene.byId[F.id], ll = pl.panel.readout && pl.panel.readout.ll;
    if (!b || !markable(b)) return pl.say(`${b ? b.name : 'That'} has no ground to mark`, 1.8);
    const R = Math.max(8, F.rpx || 60), km = (b.R / R) * 6;
    const near = ll ? markNear(wpMarks(), pl.session.systemId, b.id, b.R, ll.lat, ll.lon, km) : null;
    pl.panel.wpHold = { src, t0: pl.now(), k: 0, ll, near, km, action: near ? 'clear' : 'place', done: false, bodyId: b.id };
  }
  function wpHoldStep() {
    const h = pl.panel && pl.panel.wpHold;
    if (!h) return;
    const still = h.src === 'pad' ? cheld('menu.waypoint') : keys.has('g');
    if (!still) { pl.panel.wpHold = null; if (!h.done && pl.now() - h.t0 < pl.TAP_S) openWpPanel(); return; }
    if (h.done) return;
    const at = pl.panel.readout && pl.panel.readout.ll, body = pl.session.scene.byId[h.bodyId];
    if (h.ll && at && body && greatCircle(body.R, h.ll, at).d > h.km * 2) { pl.panel.wpHold = null; return; } // (the globe was turned: no mark)
    if (!h.ll) { pl.panel.wpHold = null; return pl.say('Put the reticle on the ground first', 1.4); }
    h.k = Math.min(1, (pl.now() - h.t0) / pl.HOLD_S);
    if (h.k < 1) return;
    h.done = true;
    if (h.action === 'clear') clearMark(h.near); else dropMark(body, h.ll.lat, h.ll.lon);
  }
  function openWpPanel() {
    const F = pl.panel && pl.panel.focus;
    if (!F || F.kind === 'port') return;
    pl.panel.wp = newWpPanel(); pl.panel.wpHold = null; sound.play('ui', { k: 0.5 });
  }
  const closeWp = () => { pl.panel.wp = null; sound.play('ui', { k: 0.4 }); };
  /** The panel's go: what's typed, parsed and marked. */
  function wpSubmit() {
    const S = pl.panel.wp, b = pl.session.scene.byId[pl.panel.focus.id], ll = parseLatLon(S.q);
    if (!ll) { S.msg = 'Not a place: try 12.5N 101.2W'; sound.play('ui', { k: 0.3 }); return; }
    const m = dropMark(b, ll.lat, ll.lon);
    if (m) { wpSeek(b, m.lat, m.lon); pl.panel.wp = null; }
  }
  /** The list's pick: a mark becomes the target, a settlement is marked; the globe turns to it. */
  function wpPick() {
    const S = pl.panel.wp, b = pl.session.scene.byId[pl.panel.focus.id], it = (pl.panel.wpItems || [])[S.sel];
    if (!it) return;
    if (it.kind === 'mark') { pl.session.target = it.m.id; pl.session.wpHit = null; pl.say(`Target: ${it.m.name}`, 1.6); sound.play('beep', { k: 0.6 }); wpSeek(b, it.m.lat, it.m.lon); pl.panel.wp = null; return; }
    const m = dropMark(b, it.place.lat, it.place.lon, it.place.name);
    if (m) { wpSeek(b, m.lat, m.lon); pl.panel.wp = null; }
  }
  /** A key for the open panel (the keyboard, and the pad's directions as arrows). */
  function wpKey(k) {
    const S = pl.panel.wp, items = pl.panel.wpItems || [], pad2 = pad.connected;
    if (k === 'Escape') return closeWp();
    if (k === 'Tab') { S.focus = S.focus === 'entry' && items.length ? 'list' : 'entry'; return; }
    if (S.focus === 'list') {
      if (k === 'ArrowUp') { if (S.sel <= 0) S.focus = 'entry'; else S.sel--; }
      else if (k === 'ArrowDown') S.sel = Math.min(items.length - 1, S.sel + 1);
      else if (k === 'Enter') wpPick();
      else if ((k === 'Delete' || k === 'x') && items[S.sel] && items[S.sel].kind === 'mark') { clearMark(items[S.sel].m); S.sel = Math.max(0, S.sel - 1); }
      else if (k.length === 1 && entryType(S, k)) S.focus = 'entry'; // (typing goes to the entry)
      return;
    }
    if (k === 'Enter') return wpSubmit();
    if (k === 'Backspace') return entryBack(S);
    if (pad2 && k === 'ArrowLeft') S.kc = Math.max(0, S.kc - 1);
    else if (pad2 && k === 'ArrowRight') S.kc = Math.min(ENTRY_ROWS[S.kr].length - 1, S.kc + 1);
    else if (pad2 && k === 'ArrowUp') S.kr = Math.max(0, S.kr - 1);
    else if (k === 'ArrowDown') { if (pad2 && S.kr < ENTRY_ROWS.length - 1) S.kr++; else if (items.length) S.focus = 'list'; }
    else if (k.length === 1) entryType(S, k);
  }
  /** The controller's pad over the open panel: the D-pad moves, A picks a key or an item, X backs a character out or clears a mark, B closes. */
  function wpPad() {
    const S = pl.panel.wp, items = pl.panel.wpItems || [];
    for (const [id, kk] of [['menu.up', 'ArrowUp'], ['menu.down', 'ArrowDown'], ['menu.left', 'ArrowLeft'], ['menu.right', 'ArrowRight']]) if (cnav(id)) wpKey(kk);
    if (!pl.panel.wp) return;
    if (ctap('menu.choose')) {
      if (S.focus === 'list') wpPick();
      else { const key = entryKey(S); if (key === 'GO') wpSubmit(); else if (key === '<') entryBack(S); else entryType(S, key); }
    }
    if (!pl.panel.wp) return;
    if (ctap('menu.bookmark')) { if (S.focus === 'list') { const it = items[S.sel]; if (it && it.kind === 'mark') { clearMark(it.m); S.sel = Math.max(0, S.sel - 1); } } else entryBack(S); }
    if (ctap('menu.back') || ctap('menu.waypoint')) closeWp();
  }
  return { wpMarks, activeWp, dropMark, clearMark, waypointStep, wpItems, startWpHold, wpHoldStep, openWpPanel, wpKey, wpPad };
}
