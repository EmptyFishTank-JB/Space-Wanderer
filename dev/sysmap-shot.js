// The system map's 3D views through the game's own drawing (src/flight/sysmap.js), for the screenshots in docs/orrery-3d
// and docs/mirror-fix (tools/orrery3d-shots.mjs drives it through sysmap-shot.html). sysmapShot(o) draws one frame:
//   { sys: 'real:sol' | a system's id, t }            the system (the real galaxy's seed), the map's clock
//   { ship: { at: body id, off: [x, y, z] km, f, v } }   your ship on the map
//   { mode: 'orrery3d' }                              the 3D orrery:  { o3: { yaw, pitch, dist (km), at: [x, y, z] km }, sel: index, free: true (the camera held where it is, as a pan leaves it), hz: false, cursor: true }
//   { mode: 'world', world: id }                      a world's close-up: { focus: { yaw, pitch, zoom, pan: [x, y, z], pick }, cursor: true, grid: true (its graticule), cursorAt: [x, y] (the cursor reads the coordinates there) }
//   { mode: 'port', world: id, port: id }             a port's own view: { focus: { yaw, pitch, zoom } }
// With cursor, the map's reticle is drawn at the middle of the view, over what's nearest it (the pilot's own does the same).
import { loadData } from '../src/load.js';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import * as SM from '../src/flight/sysmap.js';
const { drawOrrery3d, drawWorldFocus, drawPortFocus, worldFocus, cursorPick, drawMapCursor, pickSize } = SM;
const orreryCenter = SM.orreryCenter || ((W, H) => [Math.round((W - 108) / 2), Math.round((H - 14) / 2) + 8]); // (the old drawing has no such function: the same place)

const data = await loadData(), space = data.space, seed = MW1_SEED, scenes = new Map();
const sceneOf = (id, mt) => { const k = `${id}:${mt}`; if (!scenes.has(k)) { const sc = systemScene(seed, id, space, mt); sc.t = 0; scenes.set(k, sc); } return scenes.get(k); };
/** { at: a body's id, off: [x, y, z] km from it, f, v (km/s) } as a ship the map has. */
const shipOf = (scene, s) => ({ p: v3.add(s.at ? scene.byId[s.at].c : [0, 0, 0], s.off || [0, 0, 0]), f: s.f || [1, 0, 0], v: s.v || null });
export const sysmapShooter = (ctx) => (o) => {
  const mt = o.mt ?? 5e6, scene = sceneOf(o.sys, mt), size = { w: 320, h: 180 };
  const map = { scene, texSeed: scene.texSeed, t: o.t ?? 2, marks: [], ship: o.ship ? shipOf(scene, o.ship) : null, bookmarked: new Set(), charted: {}, hz: o.hz, describe: (it) => it.kind === 'signal' ? [it.relic.unknownName, 'signal source, at rest', `${(Math.hypot(...it.relic.p) / 149597870.7).toFixed(2)} AU from the Sun`, 'close in to make it out', 'no docking'] : [String(it.name || it.id), it.kind || '', ''] };
  ctx.clearRect(0, 0, 320, 180);
  let items = [];
  const ui = { sel: o.sel ?? 0, cursorOn: !!o.cursor };
  if (o.grid) map.grid = true; // (a world's view: the latitude and longitude lines)
  if (o.cursorAt) ui.cur = { x: o.cursorAt[0], y: o.cursorAt[1] }; // (a world's view: where the cursor reads the coordinates)
  if (o.mode === 'orrery3d') {
    if (o.o3) ui.o3 = { yaw: o.o3.yaw, pitch: o.o3.pitch, dist: o.o3.dist, at: o.o3.at === 'ship' && map.ship ? map.ship.p.slice() : o.o3.at && o.o3.at.slice(), t: map.t };
    if (o.free) ui.follow = false;
    if (o.pick) { const probe = drawOrrery3d(ctx, map, { ...ui, o3: ui.o3 && { ...ui.o3 } }, null, size); ui.sel = Math.max(0, probe.findIndex((it) => it.id === o.pick)); }
    for (let i = 0; i < (o.frames || 3); i++) { map.t += 0.05; items = drawOrrery3d(ctx, map, ui, null, size); }
  } else if (o.mode === 'chart' || o.mode === 'orrery') {
    // (the chart, or the flat orrery, with the pick on an item by id)
    const draw = o.mode === 'chart' ? SM.drawSystemMap : SM.drawOrrery;
    if (o.pick) { const probe = draw(ctx, map, { ...ui }, null, size); ui.sel = Math.max(0, probe.findIndex((it) => it.id === o.pick)); }
    for (let i = 0; i < (o.frames || 3); i++) { map.t += 0.05; items = draw(ctx, map, ui, o.target || null, size); }
  } else if (o.mode === 'world') {
    ui.focus = { ...worldFocus(scene, o.world), ...(o.focus || {}) };
    for (let i = 0; i < (o.frames || 30); i++) { map.t += 0.05; items = drawWorldFocus(ctx, map, ui, null, size); }
  } else {
    ui.focus = { kind: 'port', id: o.port, host: o.world, yaw: 0.3, pitch: 0.7, zoom: 1, idle: 0, ...(o.focus || {}) };
    items = drawPortFocus(ctx, map, ui, null, size);
  }
  if (o.cursor && o.mode !== 'port') {
    const [cx, cy] = o.cursorAt || orreryCenter(320, 180), best = cursorPick(items.filter((it) => it.at && !it.hidden), cx, cy, o.mode === 'world');
    ctx.save(); ctx.beginPath(); ctx.rect(0, 14, 212, 148); ctx.clip();
    drawMapCursor(ctx, best ? { x: best.at[0], y: best.at[1], k: 1, s: pickSize(best, 180) } : { x: cx, y: cy, k: 0, s: 6 }, map.t);
    ctx.restore();
  }
  return { items: items.map((it) => ({ id: it.id, kind: it.kind, name: it.name })), bases: scene.bases.map((b) => ({ id: b.id, body: b.bodyId })), bodies: scene.bodies.map((b) => b.id) };
};
