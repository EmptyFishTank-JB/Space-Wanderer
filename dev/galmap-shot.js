// The galaxy map's faction bubbles through the game's own drawGalaxy (src/flight/panels.js), for the screenshots in
// docs/galmap-markers (tools/galmap-bubbles-shots.mjs drives it through galmap-bubbles.html; the GPU parity page uses it
// too). galmapShooter(ctx)(opts) draws one frame:
//   { focus: [x, y, z] ly, yaw, pitch, dist }            the camera, as the map's
//   { real: true }                                       the Milky Way's own stars round it (the real seed)
//   { synthetic: [{ pos, faction, r }] }                 or a made-up layout of settled systems (r: the bubble's radius, ly)
//   { pick: [x, y, z] }                                  the star the map has picked (its pop, name and sight)
//   { here: [x, y, z] }                                  where you are (only for the real stars' budget)
//   { gpu: true | false, cap: n, step: 1..3 }            the card's bubbles (render/gpu/bubbles-gl.js) or the processor's; at most cap bubbles; the processor's ray step
import { loadData } from '../src/load.js';
import { MW1_SEED } from '../src/space/world.js';
import { inhabited } from '../src/space/ports.js';
import { systemProfile } from '../src/space/atlas.js';
import { systemName } from '../src/space/galaxy.js';
import { starField, mapView, microTier, starAlpha, stemAlpha, macroAlpha, labelAlpha, DEFAULT_YAW, DEFAULT_PITCH, landmarks, BUDGET, STEM_RADIUS_DEFAULT } from '../src/flight/galview.js';
import { drawGalaxy, bubbleStats } from '../src/flight/panels.js';
import { hex } from '../src/render/gfx.js';
import { live as gfxLive } from '../src/render/graphics.js';

const data = await loadData(), space = data.space, seed = MW1_SEED;
let field = null, fieldKey = '';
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
    const key = `${o.focus}|${o.dist}|${o.yaw}|${o.pitch}`;
    if (!field || key !== fieldKey) { field = starField(seed, space); fieldKey = key; } // (a new field for each view: none left over from another, fading out)
    for (let i = 0; i < 400; i++) { field.update(v, tier, { budget: BUDGET, genMs: 50 }); if (field.complete) break; }
    for (const { st, w } of field.drawn(0)) { const r = recOf(st, o.focus); r.vis = starAlpha(v, tier, r.pos) * tier.k * Math.max(w, 1); stars.push(r); }
  }
  for (const s of stars) { s.labelA = s.vis > 0 ? labelAlpha(cam.dist, s.pos, v.center, v.planeZ) * Math.min(1, s.vis * 1.5) : 0; if (!s.name && s.labelA > 0.01 && !o.synthetic) s.name = systemName(seed, s.id); }
  let sel = -1;
  if (o.pick) sel = stars.findIndex((s) => Math.hypot(...s.pos.map((x, i) => x - o.pick[i])) < 0.05);
  const gal = { here: { name: 'Here', pos: o.here || o.focus, faction: null, pop: 0 }, hereShown: false, stars, range: 36, fuelRange: 30, far: false, regions: null, haze: null, shown: stars.length, route: null, lanes: null, preview: null, marks: [], realistic: false, t: o.t ?? 2, bubbles: true, names: true, show: {}, marker: 'foot', stemR: STEM_RADIUS_DEFAULT,
    mw: { view: v, tier, planeZ: v.planeZ, macro: macroAlpha(cam.dist), stems: stemAlpha(cam.dist, STEM_RADIUS_DEFAULT), stemR: STEM_RADIUS_DEFAULT, marker: 'foot', laneA: 0, marks: landmarks([]), loading: false } };
  const ui = { cam, sel };
  bubbleStats.force = o.step || 0; // (a still shot at a fixed ray step)
  bubbleStats.forceGpu = o.gpu == null ? null : !!o.gpu; bubbleStats.cap = o.cap || 0; // (the card's or the processor's, and a cap on the bubbles drawn)
  gfxLive.renderer = { path: o.gpu ? 'gpu' : 'software', reason: 'setting', softwareGpu: false, gpu: '' };
  for (let i = 0; i < 3; i++) { ctx.clearRect(0, 0, 320, 180); drawGalaxy(ctx, gal, ui, null, null, { w: 320, h: 180 }); if (ui.cam.sightT != null) ui.cam.sightT -= 200; }
  return { stars: stars.length, bubbles: stars.filter((s) => s.inhabited && s.faction).length, drawn: { ...bubbleStats } };
};
