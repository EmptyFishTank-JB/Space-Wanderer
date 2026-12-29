// The galaxy map's faction bubbles through the game's own drawGalaxy (src/flight/panels.js), for the screenshots in
// docs/galmap-markers (tools/galmap-bubbles-shots.mjs drives it through galmap-bubbles.html; the GPU parity page uses it
// too). galmapShooter(ctx)(opts) draws one frame:
//   { focus: [x, y, z] ly, yaw, pitch, dist }            the camera, as the map's
//   { real: true }                                       the Milky Way's own stars round it (the real seed)
//   { synthetic: [{ pos, faction, r }] }                 or a made-up layout of settled systems (r: the bubble's radius, ly)
//   { pick: [x, y, z] }                                  the star the map has picked (its pop, name and sight); pickLines: its info lines
//   { here: [x, y, z] }                                  where you are (only for the real stars' budget)
//   { gpu: true | false, cap: n, step: 1..3 }            the card's bubbles (render/gpu/bubbles-gl.js) or the processor's; at most cap bubbles; the processor's ray step
//   { geo: true | false }                                the card's geometry (render/gpu/mapgeo-gl.js: grid, stems, stars, lines, arrows) or the processor's; gpu alone sets both
//   { bubbles: false }                                   no faction bubbles (the geometry alone, for its own parity)
//   { budget: n }                                        the most stars (the map's own 3,000 by default; the card's STAR_BUDGET_GPU is what the game gives it)
//   { realistic: true, vert: true, show: {...} }         the realistic view, the vertical movement mode's arrows, the DISPLAY switches
//   { route: { done, fueled, unfueled }, lanes: n }      a plotted route over the nearest stars (the first done, the next fueled, the rest not), and jump lanes among the n nearest
//   { close: ly }                                        the bubbles' closing size (render/bubblefill.js: pockets and gaps narrower than it fill); 0 for none; the default BUBBLE_CLOSE. The fill is worked out whole before the shot (bubbleStats.fillSync)
//   { smoothMode: 'march' }                              the processor's smooth unions marched exactly (like the card's; its own default is the cheap blended-normal shading)
//   { smooth: ly }                                       the blend of one faction's overlapping bubbles (render/bubbles3d.js: a smooth union, bridging gaps up to half of it); 0 for the hard seams; the default BUBBLE_SMOOTH
//   { territory: 'haze' | 'bubbles' }                   how the map shows territory (src/flight/territory.js); the shooter's own default is the bubbles, as the tools that use it were made for
//   { noWalls: true }                                    the card's bubbles with no walls (the probe page's)
//   { mode: 'state' }                                    a map mode (src/flight/mapmode.js) coloring the stars by its category (the legend is the side panel's, not drawn here)
//   { deck: false }                                      the stars recorded by the processor each frame (stage 4), not the card's star deck (stage 5)
//   { landmarkStars: true }                              Sol and Sagittarius A* always among the stars, as the game's map has them
//   { frames: n }                                        draws it n times (the sight eases in; 3 by default)
import { loadData } from '../src/load.js';
import { MW1_SEED } from '../src/space/world.js';
import { inhabited } from '../src/space/ports.js';
import { systemProfile } from '../src/space/atlas.js';
import { systemName, starById } from '../src/space/galaxy.js';
import { starField, mapView, microTier, starAlpha, macroAlpha, labelAlpha, DEFAULT_YAW, DEFAULT_PITCH, landmarks, STAR_BUDGET_CPU, STEM_RADIUS_DEFAULT, MARK_RADIUS_DEFAULT, exemptIds } from '../src/flight/galview.js';
import { drawGalaxy, bubbleStats, geoStats, setMapGpu } from '../src/flight/panels.js';
import { modeColor } from '../src/flight/mapmode.js';
import { hex } from '../src/render/gfx.js';
import { setBubbleClose, BUBBLE_CLOSE } from '../src/render/bubblefill.js';
import { setBubbleSmooth, BUBBLE_SMOOTH } from '../src/render/bubbles3d.js';
import { live as gfxLive } from '../src/render/graphics.js';
import { setStarDeck } from '../src/render/gpu/mapgeo-gl.js';

/**
 * Wait for a 2D canvas's drawing (the benchmark's timing): a 1x1 patch of it drawn into a small canvas and read from there. A getImageData on the canvas
 * itself would, after a few frames, move it from the card to the processor (Chrome does that for a canvas read back often), and every drawImage of a WebGL
 * canvas into it would then be a readback: the benchmark would be timing what the game, whose UI layer is never read, does not do.
 */
let syncCv = null;
function syncCanvas(ctx) {
  if (!syncCv) { syncCv = document.createElement('canvas'); syncCv.width = syncCv.height = 1; syncCv.ctx = syncCv.getContext('2d', { willReadFrequently: true }); }
  syncCv.ctx.drawImage(ctx.canvas, 0, 0, 1, 1, 0, 0, 1, 1); syncCv.ctx.getImageData(0, 0, 1, 1);
}
const data = await loadData(), space = data.space, seed = MW1_SEED;
let field = null, fieldKey = '', recKey = '';
const recs = new Map();
const recOf = (s, pos) => {
  const cls = space.starClasses[s.cls] || {}, who = inhabited(seed, s);
  const r = { id: s.id, pos: s.pos, cls: s.cls, color: hex(cls.color || '#ffffff'), d: Math.hypot(...s.pos.map((x, i) => x - pos[i])), fuel: 0.1, reach: true, inhabited: !!who, faction: who && who.faction, frontier: !!(who && who.frontier), scoop: false, station: false, name: null, lines: null, raw: s, vis: 1, exempt: false, hidden: false, filtered: false };
  if (who) r.pop = (systemProfile(seed, s.id, space) || { population: 0 }).population;
  return r;
};
const popFor = (r) => 1e3 * 10 ** ((r - 1.2) / 0.9); // (bubbleRadius's inverse)
/** The shooter: galmapShot(o) draws one frame of the map into ctx (a 320x180 2D context) and returns what it drew. */
export const galmapShooter = (ctx) => (o) => {
  const cam = { focus: o.focus, yaw: o.yaw ?? DEFAULT_YAW, pitch: o.pitch ?? DEFAULT_PITCH, dist: o.dist, drop: 1, dropTo: 1 };
  const v = mapView(cam, { w: 320, h: 180 }), tier = microTier(cam.dist), stars = [];
  if (o.synthetic) {
    o.synthetic.forEach((s, i) => stars.push({ id: `syn:${i}`, pos: s.pos, cls: 'G', color: [255, 232, 158], d: 10, fuel: 0.1, reach: true, inhabited: true, faction: s.faction, pop: popFor(s.r), station: false, name: null, lines: null, raw: {}, vis: 1, hidden: false, filtered: false, exempt: false }));
  } else {
    const key = o.fieldKey || `${o.focus}|${o.dist}|${o.yaw}|${o.pitch}|${o.budget}`; // (o.fieldKey: one field for a run of shots, the camera turning between them: dev/benchmark.html)
    if (!field || key !== fieldKey) { field = starField(seed, space); fieldKey = key; } // (a new field for each view: none left over from another, fading out)
    for (let i = 0; i < 400; i++) { field.update(v, tier, { budget: o.budget || STAR_BUDGET_CPU, genMs: 50 }); if (field.complete) break; }
    if (o.keepRecs && recKey !== key) { recs.clear(); recKey = key; } // (o.keepRecs: a star's record kept from frame to frame for the field, as the pilot keeps them: tools/galmap-rec.mjs)
    for (const { st, w } of field.drawn(0)) { const r = o.keepRecs ? (recs.get(st.id) || (recs.set(st.id, recOf(st, o.routeAt || o.focus)), recs.get(st.id))) : recOf(st, o.routeAt || o.focus); r.vis = starAlpha(v, tier, r.pos) * tier.k * Math.max(w, 1); stars.push(r); }
    // (o.landmarkStars: Sol and Sagittarius A* always in, never culled, as the game's map has them (galaxy-map.js, galview.js exemptIds); so a far view
    // has stars to draw and pick, as in the game, and no 'NO STARS HERE')
    if (o.landmarkStars) for (const id of exemptIds({})) {
      let s = stars.find((x) => x.id === id);
      if (!s) { const st = starById(seed, id, space); if (!st) continue; s = recOf(st, o.routeAt || o.focus); stars.push(s); }
      s.vis = 1; s.exempt = true;
    }
  }
  for (const s of stars) { s.labelA = s.vis > 0 ? labelAlpha(cam.dist, s.pos, v.center, v.planeZ) * Math.min(1, s.vis * 1.5) : 0; if (!s.name && s.labelA > 0.01 && !o.synthetic) s.name = systemName(seed, s.id); }
  if (o.mode && o.mode !== 'default') { const MM = { mode: o.mode, hidden: {}, route: {} }, mc = { profileOf: (r) => systemProfile(seed, r.id, space), visited: () => false }; for (const s of stars) s.mcolor = modeColor(MM, s, mc); }
  let sel = -1;
  if (o.pick) sel = stars.findIndex((s) => Math.hypot(...s.pos.map((x, i) => x - o.pick[i])) < 0.05);
  if (o.pickLines && sel >= 0) stars[sel].lines = o.pickLines; // (the picked star's info lines, for the side panel)
  // a route over the nearest stars (the first o.route.done jumps behind you, the next o.route.fueled solid, the rest past the fuel), and jump lanes among the nearest
  const byD = stars.slice().sort((a, b) => a.d - b.d);
  let route = null, lanes = null;
  if (o.route) {
    const n = (o.route.done || 0) + (o.route.fueled || 0) + (o.route.unfueled || 0), chain = [], left = byD.slice(0, 80);
    let at = o.routeAt || o.focus; // (o.routeAt: the route held where it was plotted while the map pans: tools/galmap-stage4.mjs)
    while (chain.length < n && left.length) { let b = 0; for (let i = 1; i < left.length; i++) if (Math.hypot(...left[i].pos.map((x, k) => x - at[k])) < Math.hypot(...left[b].pos.map((x, k) => x - at[k]))) b = i; const [st] = left.splice(b, 1); chain.push(st); at = st.pos; }
    route = { mode: 'economical', name: 'Route', jumps: chain.length, left: chain.length - (o.route.done || 0), ly: 40, runsOutAt: o.route.unfueled ? 3 : -1, from: { pos: o.routeAt || o.focus },
      stops: chain.map((st, i) => ({ id: st.id, pos: st.pos, done: i < (o.route.done || 0), fueled: i < (o.route.done || 0) + (o.route.fueled || 0), scoop: i % 2 === 0 })) };
  }
  if (o.lanes) { const near = byD.slice(0, o.lanes); lanes = []; for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) if (Math.hypot(...near[i].pos.map((x, k) => x - near[j].pos[k])) < 9) lanes.push([near[i], near[j]]); }
  const gal = { here: { name: 'Here', pos: o.here || o.focus, faction: null, pop: 0 }, hereShown: !!o.hereShown, stars, range: 36, fuelRange: 30, far: false, regions: null, haze: null, shown: stars.length, route, lanes, preview: null, marks: [], realistic: !!o.realistic, t: o.t ?? 2, bubbles: o.bubbles !== false, names: true, show: o.show || {}, marker: o.marker || 'foot', sysSize: o.size, popScale: o.pop, territory: o.territory || 'bubbles', stemR: STEM_RADIUS_DEFAULT,
    mw: { view: v, tier, planeZ: v.planeZ, macro: macroAlpha(cam.dist), stems: 1, stemR: STEM_RADIUS_DEFAULT, markR: MARK_RADIUS_DEFAULT, marker: o.marker || 'foot', laneA: lanes ? 1 : 0, marks: landmarks([]), loading: false } };
  const ui = { cam, sel, vert: !!o.vert };
  setBubbleSmooth(o.smooth ?? BUBBLE_SMOOTH); // (the blend of one faction's overlapping bubbles, ly; 0 for the hard seams)
  setBubbleClose(o.close ?? BUBBLE_CLOSE); bubbleStats.fillSync = o.fillSync ?? true; // (a still shot: the filled territory worked out whole; o.fillSync false spreads it over frames as the game does, dev/benchmark.html)
  bubbleStats.smoothMode = o.smoothMode || null; // (the processor's smooth unions: 'march' for the exact ones, else its cheap shading)
  bubbleStats.noWalls = !!o.noWalls;
  bubbleStats.force = o.step || 0; // (a still shot at a fixed ray step)
  bubbleStats.forceGpu = o.gpu == null ? null : !!o.gpu; bubbleStats.cap = o.cap || 0; // (the card's or the processor's, and a cap on the bubbles drawn)
  gfxLive.renderer = { path: o.gpu ? 'gpu' : 'software', reason: 'setting', softwareGpu: false, gpu: '' };
  geoStats.forceGpu = o.geo != null ? !!o.geo : o.gpu == null ? null : !!o.gpu; geoStats.finish = !!o.finish; // (the card's geometry or the processor's; gpu alone sets both)
  setStarDeck(o.deck !== false); // (stage 5: the card's star deck, or with deck: false stage 4's stars recorded by the processor each frame)
  setMapGpu(true); // (the harness asks for the card or the processor by name: the game's opt-in (?mapgpu=1) is not its business)
  const frames = o.frames || 3;
  let ms = 0; // (drawGalaxy's own time, the frames summed: the stars' records, the field's choosing, are the pilot's, not counted)
  const cpuOf = typeof process !== 'undefined' && process.cpuUsage ? () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; } : null; // (Node: the processor time the process spent, steadier than the clock on a busy machine)
  let cpu = 0;
  for (let i = 0; i < frames; i++) { ctx.clearRect(0, 0, 320, 180); { const t0 = performance.now(), c0 = cpuOf ? cpuOf() : 0; drawGalaxy(ctx, gal, ui, null, null, { w: 320, h: 180 }); if (o.finish != null) syncCanvas(ctx); ms += performance.now() - t0; if (cpuOf) cpu += cpuOf() - c0; } if (ui.cam.sightT != null) ui.cam.sightT -= 200; }
  return { ms: ms / frames, cpuMs: cpu / frames, stars: stars.length, drawnStars: stars.filter((s) => s.at).length, bubbles: stars.filter((s) => s.inhabited && s.faction).length, drawn: { ...bubbleStats }, geo: { ...geoStats } };
};
