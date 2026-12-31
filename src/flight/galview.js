// The Milky Way's galaxy map, worked out apart from its drawing (after the galaxy map spec): the camera and its
// projection, the zoom tiers that say which of the galaxy's own stars are shown (a cube round the grid's center close
// in, a frustum in front of the camera farther out), the fixed budget of stars chosen from them by nearness and
// brightness, the grid in powers of ten, where names are written, and how the whole galaxy's picture fades in as the
// map zooms out. The galaxy map (src/flight/panels.js) draws with this.
// Pure but for the stars it loads (src/space/milkyway.js): no DOM.
import { MW, armMarks, fromPolar, starsInCube } from '../space/milkyway.js';
import { hypot2, hypot3 } from '../render/gfx.js'; // (Math.hypot without its garbage, the same doubles: docs/engine/cpu-frame2.md)

/** The farthest the map zooms out (ly), and how far from the core its focus may go. */
export const MAP_FAR_MW = MW.maxZoom;
export const FOCUS_R = 75000;
/** The map's focal length (UI units), as the old map has it. */
export const FOC = 184;
/** The most of the galaxy's own stars shown at once (Sol, the pick, the jump and the route's stops come on top). */
export const STAR_BUDGET_CPU = 3000;
export let BUDGET = STAR_BUDGET_CPU;
/** The most stars the map's drawing is given: 3,000 where the processor draws it, more where the card does (the map's drawing sets it, panels.js; the map reads it as it goes: a live binding). */
export const setStarBudget = (n) => { BUDGET = n; };
/** The camera a Milky Way map opens with: looking toward the core (+x), tipped down over the plane. */
export const DEFAULT_YAW = -Math.PI / 2, DEFAULT_PITCH = 0.55;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };
/** 0 below a, 1 above b, smooth between. */
export const smoothstep = (a, b, x) => smooth((x - a) / (b - a));
/** A soft edge: 0 at or past it (x ≤ 0), 1 once `e` inside it. */
const edge = (x, e) => (x <= 0 ? 0 : x >= e ? 1 : smooth(x / e));

/** The focus kept within FOCUS_R of the core (a copy). */
export function clampFocus(p) {
  const d = [p[0] - MW.core[0], p[1] - MW.core[1], p[2] - MW.core[2]], l = hypot3(d[0], d[1], d[2]);
  if (l <= FOCUS_R) return p.slice();
  const k = FOCUS_R / l;
  return [MW.core[0] + d[0] * k, MW.core[1] + d[1] * k, MW.core[2] + d[2] * k];
}

/**
 * A height on the map as zoom has it: as it is close in, relaxing to the galactic plane (z = 0) as the map zooms out
 * past 1,000 ly (the grid's, 1 ly under the picked star close in, and the camera's target, the star itself).
 */
export const gridPlaneZ = (focusZ, dist) => focusZ * (1 - smoothstep(1000, 3000, dist));
/**
 * Where the map's focus goes to center a star: on the star itself, so the camera turns round it and the middle of the
 * view is on it (the grid lies 1 ly under it: gridDrop; Sol sits on it). `sol` is kept for the callers' sake.
 */
export const focusFor = (pos, sol = false) => pos.slice(); // eslint-disable-line no-unused-vars
/** How far under the focus the grid lies (ly): 1 under any star, none at Sol (on the grid at z = 0), easing between. */
export const gridDrop = (focus) => smoothstep(0.5, 3, hypot3(focus[0], focus[1], focus[2]));

/**
 * The camera and its projection for a map window (size: the UI layer's, in UI units): { C (the camera), f, r, u (its
 * forward, right and up), center (the grid's center: the focus at the grid's height), target (what the camera turns
 * round and the middle of the view is on: the focus), planeZ, dist, cx, cy (the
 * screen's middle), MW (the window's width, the side panel beside it), top, bottom (the window's rows) }.
 */
export function mapView(cam, size = { w: 320, h: 180 }) {
  const W = size.w, H = size.h, MWd = W - 108;
  // (the camera turns round the focus, a star when one's picked; the grid 1 ly under it; both settling onto the
  // galactic plane zoomed out)
  const planeZ = gridPlaneZ(cam.focus[2] - (cam.drop ?? gridDrop(cam.focus)), cam.dist), center = [cam.focus[0], cam.focus[1], planeZ]; // (cam.drop: the pick's, 1 or Sol's 0, eased by the pilot; a bare camera, by its distance from Sol)
  const target = [cam.focus[0], cam.focus[1], gridPlaneZ(cam.focus[2], cam.dist)];
  const o = [Math.cos(cam.pitch) * Math.sin(cam.yaw), -Math.cos(cam.pitch) * Math.cos(cam.yaw), Math.sin(cam.pitch)];
  const C = target.map((v, i) => v + o[i] * cam.dist), f = o.map((v) => -v);
  const rl = hypot2(f[1], f[0]) || 1, r = [f[1] / rl, -f[0] / rl, 0];
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return { C, f, r, u, center, target, planeZ, dist: cam.dist, yaw: cam.yaw, pitch: cam.pitch, W, H, MW: MWd, cx: Math.round(MWd / 2), cy: Math.round(H / 2) + 6, top: 18, bottom: H - 18 };
}
/** A point on the screen (UI units, and its depth), or null behind the camera. */
export function project(v, p) {
  const d0 = p[0] - v.C[0], d1 = p[1] - v.C[1], d2 = p[2] - v.C[2], z = d0 * v.f[0] + d1 * v.f[1] + d2 * v.f[2];
  if (z < 0.3) return null;
  return { x: v.cx + (FOC * (d0 * v.r[0] + d1 * v.r[1] + d2 * v.r[2])) / z, y: v.cy - (FOC * (d0 * v.u[0] + d1 * v.u[1] + d2 * v.u[2])) / z, z };
}

/**
 * How far from the camera's eye (ly) the map draws systems once it is zoomed out past the cube: the stars in the view frustum within
 * this of the camera (a little more at the farthest zooms, see microTier), nearest the camera first and fading out toward it. The far
 * galaxy (galmacro.js, macroAlpha) is what lies beyond.
 */
export const CAMERA_SET_LY = 150;
/** The frustum's half-height about the grid's plane (ly): the galaxy's own thin disk, MW.thinHalfH. Not a slab hugging the grid, so a camera looking down from above draws the stars in front of it, above the plane as well as on it. */
export const CAMERA_SET_HALF_Z = MW.thinHalfH;
/**
 * The zoom tier (the spec's table, without a seam between them): { wCube (how much the cube round the grid's center
 * counts, against the frustum: all of it to a zoom of 70 ly, none past 90), cubeHalf (its half-side, ly), depth (the
 * frustum's, from the camera: CAMERA_SET_LY up to a zoom of 150 ly, 200 past 500, smoothly between), halfZ (the frustum held
 * this near the grid's plane: the disk's thickness, CAMERA_SET_HALF_Z), k (the stars' brightness: past 500 ly the few foreground stars left fade to a quiet
 * half) }.
 */
export function microTier(dist) {
  const wCube = 1 - smoothstep(70, 90, dist);
  const depth = dist <= CAMERA_SET_LY ? CAMERA_SET_LY : dist >= 500 ? CAMERA_SET_LY + 50 : CAMERA_SET_LY + 50 * smooth(Math.log(dist / CAMERA_SET_LY) / Math.log(500 / CAMERA_SET_LY));
  const k = 1 - 0.5 * smoothstep(500, 2000, dist);
  return { wCube, cubeHalf: 75, depth, halfZ: CAMERA_SET_HALF_Z, k };
}

/** A point's straight-line distance from the camera's eye (ly). */
export const eyeDistance = (v, p) => hypot3(p[0] - v.C[0], p[1] - v.C[1], p[2] - v.C[2]);

/**
 * How much a star at p is in the tier's volume (0..1), each volume's edge a soft fade so nothing pops; `pad` (ly)
 * widens it (the budget chooses from a little more than is shown, so a star moving in is there already).
 */
export function starAlpha(v, tier, p, pad = 0) {
  let a = 0;
  if (tier.wCube > 0) {
    const m = Math.max(Math.abs(p[0] - v.center[0]), Math.abs(p[1] - v.center[1]), Math.abs(p[2] - v.center[2]));
    a += tier.wCube * edge(tier.cubeHalf + pad - m, 10);
  }
  if (tier.wCube < 1) {
    const d0 = p[0] - v.C[0], d1 = p[1] - v.C[1], d2 = p[2] - v.C[2], zc = d0 * v.f[0] + d1 * v.f[1] + d2 * v.f[2];
    // (the far cutoff is the star's distance from the eye, the camera's viewpoint: not its depth along the view axis, which
    // would let the screen's edges reach farther than the middle, nor its distance along the grid plane)
    let fr = edge(tier.depth + pad - eyeDistance(v, p), 20) * edge(zc - 0.5 + pad, 2) * edge(tier.halfZ + pad - Math.abs(p[2] - v.planeZ), 6);
    // (and its sides: off the screen left and right, above and below, softly, a few ly's margin)
    if (fr > 0 && v.r && v.u && v.MW) {
      const T = viewTans(v), xr = Math.abs(d0 * v.r[0] + d1 * v.r[1] + d2 * v.r[2]), yu = Math.abs(d0 * v.u[0] + d1 * v.u[1] + d2 * v.u[2]);
      fr *= edge(Math.max(0, zc) * T.th + 4 + pad - xr, 6) * edge(Math.max(0, zc) * T.tv + 4 + pad - yu, 6);
    }
    a += (1 - tier.wCube) * fr;
  }
  return a;
}

/**
 * The stars never culled, whatever the zoom, and always pickable: Sol, the pick, the jump's target, the plotted
 * route's stops, and Sagittarius A* (a landmark); not the system you're in (the map marks it as you). Ids, each once.
 */
export function exemptIds({ hereId = null, selId = null, jumpId = null, route = null } = {}) {
  const ids = ['real:sol', 'real:sagittarius-a', selId, jumpId, ...(route && route.stops ? route.stops.map((x) => x.id) : [])];
  return [...new Set(ids.filter((id) => id && id !== hereId))];
}

/** The half-angles' tangents of the map's view (across and up), for its frustum. */
export function viewTans(v) {
  return { th: (v.MW / 2 + 4) / FOC, tv: (Math.max(v.cy - v.top, v.bottom - v.cy) + 4) / FOC };
}

/**
 * The 20 ly cubes the tier's volume reaches (widened by `pad` ly), nearest the grid's center first: [[cx, cy, cz]].
 * The cube round the center while it counts; the frustum's, clipped to the slab round the grid's plane, while it does.
 */
export function cubesInView(v, tier, pad = 20) {
  const C = MW.cubeLy, out = new Map();
  const add = (x, y, z) => { const k = `${x},${y},${z}`; if (!out.has(k)) out.set(k, [x, y, z]); };
  if (tier.wCube > 0) {
    const h = tier.cubeHalf + pad, lo = v.center.map((c) => Math.floor((c - h) / C)), hi = v.center.map((c) => Math.floor((c + h) / C));
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) add(x, y, z);
  }
  if (tier.wCube < 1) {
    const D = tier.depth + pad, { th, tv } = viewTans(v), pts = [v.C];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) pts.push([0, 1, 2].map((i) => v.C[i] + D * (v.f[i] + sx * th * v.r[i] + sy * tv * v.u[i])));
    const zlo = Math.max(Math.min(...pts.map((p) => p[2])), v.planeZ - tier.halfZ - pad), zhi = Math.min(Math.max(...pts.map((p) => p[2])), v.planeZ + tier.halfZ + pad);
    if (zlo <= zhi) {
      const lo = [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), zlo].map((c) => Math.floor(c / C));
      const hi = [Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1])), zhi].map((c) => Math.floor(c / C));
      const R = C * 0.87; // (a cube's half diagonal)
      for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
        const d = [(x + 0.5) * C - v.C[0], (y + 0.5) * C - v.C[1], (z + 0.5) * C - v.C[2]];
        const zc = d[0] * v.f[0] + d[1] * v.f[1] + d[2] * v.f[2];
        if (zc < -R || hypot3(d[0], d[1], d[2]) > D + R) continue; // (the far cutoff is the distance from the eye)
        const sx = d[0] * v.r[0] + d[1] * v.r[1] + d[2] * v.r[2], sy = d[0] * v.u[0] + d[1] * v.u[1] + d[2] * v.u[2];
        if (Math.abs(sx) > Math.max(0, zc) * th + R * 1.5 + pad || Math.abs(sy) > Math.max(0, zc) * tv + R * 1.5 + pad) continue;
        add(x, y, z);
      }
    }
  }
  const c = tier.wCube >= 0.5 ? v.center : v.C, d2 = (q) => ((q[0] + 0.5) * C - c[0]) ** 2 + ((q[1] + 0.5) * C - c[1]) ** 2 + ((q[2] + 0.5) * C - c[2]) ** 2; // (nearest the grid's center while the cube counts most, else nearest the camera: the set is the camera's)
  return [...out.values()].sort((a, b) => d2(a) - d2(b));
}

/** How bright each class reads to the budget: its luminosity's middle, squeezed (a giant counts for more, not for all). */
export function lumWeights(classes) {
  const w = {};
  for (const k in classes) { const l = classes[k].lum || [0, 0], mid = Math.sqrt(Math.max(1e-9, l[0]) * Math.max(1e-9, l[1] || l[0])); w[k] = Math.max(0.3, Math.min(12, mid ** 0.25)); }
  return w;
}
/**
 * A star's claim on the budget: brighter and nearer the grid's center first (a real, catalog star a good deal ahead),
 * times how much it's in the volume. `scale` (ly): how quickly nearness counts for less.
 */
export function starPriority(s, center, alpha, lumW, scale) { // (center: the point nearness is measured from: the grid's center in the cube, the camera's eye in the frustum)
  if (alpha <= 0) return 0;
  const d = hypot3(s.pos[0] - center[0], s.pos[1] - center[1], s.pos[2] - center[2]) / scale;
  return (alpha * (lumW[s.cls] || 0.5) * (s.real ? 4 : 1)) / (1 + d * d);
}
/** The `budget` best of `cands` by `pri` (parallel arrays), in no order; all of them if there are no more than that. */
export function pickBudget(cands, pri, budget) {
  const n = cands.length;
  let m = 0;
  for (let i = 0; i < n; i++) if (pri[i] > 0) m++;
  if (m <= budget) return cands.filter((_, i) => pri[i] > 0);
  // the budget-th largest priority (a quickselect on a copy), then everything above it and enough of it
  const a = new Float64Array(m);
  for (let i = 0, j = 0; i < n; i++) if (pri[i] > 0) a[j++] = pri[i];
  let lo = 0, hi = m - 1;
  const k = budget - 1;
  while (lo < hi) {
    const piv = a[(lo + hi) >> 1];
    let i = lo, j = hi;
    while (i <= j) { while (a[i] > piv) i++; while (a[j] < piv) j--; if (i <= j) { const t = a[i]; a[i] = a[j]; a[j] = t; i++; j--; } }
    if (k <= j) hi = j; else if (k >= i) lo = i; else break;
  }
  const th = a[k], out = [];
  for (let i = 0; i < n; i++) if (pri[i] > th) out.push(cands[i]);
  for (let i = 0; i < n && out.length < budget; i++) if (pri[i] === th) out.push(cands[i]);
  return out;
}

/**
 * The galaxy's own stars for the map, loaded a few cubes a frame (nearest the grid's center first, so the dense core
 * never stalls a frame) and chosen to the budget whenever the view moves on: field.update(v, tier, opts) → the stars
 * chosen (starsInCube's own records). opts: { budget, genMs (the time a frame may spend making cubes), maxStars (the
 * most it looks through: in the crowded core the nearest cubes fill it), now() }.
 */
export function starField(seed, space) {
  const loaded = new Map(); // `cx,cy,cz` → its stars
  let wantKey = '', want = [], chosen = [], dirty = true, pickedAt = -1e9, complete = false;
  // (each star's weight in the budget, easing in when chosen and out when dropped: what drawn() gives)
  const fade = new Map();
  let fadeT = null, drawnStamp = 0;
  const lumW = lumWeights(space.starClasses);
  const keyOf = (v, tier) => {
    const C = MW.cubeLy, q = (x, s) => Math.round(x / s);
    // (chosen again every few ly the view moves, not at each 20 ly cube: the budget's stars stay centered where you look)
    const parts = [tier.wCube > 0 ? `c${v.center.map((c) => q(c, Math.min(C, 4))).join(',')}` : '', tier.wCube < 1 ? `f${v.C.map((c) => q(c, 3)).join(',')}:${q(v.yaw, 0.02)}:${q(v.pitch, 0.02)}:${q(tier.depth, 5)}:${q(v.planeZ, 5)}:${q(v.MW, 8)}` : ''];
    return parts.join('|');
  };
  return {
    get loadedCubes() { return loaded.size; },
    /**
     * The stars to draw, each with its weight (0..1): those chosen easing in (in about a third of a second), those just
     * dropped easing out, so a change of the budget never pops a star in or out. [{ st, w }]. `out`: an array to fill instead of a new one (the map's own,
     * kept: a caller that holds on to the list, as the prewarm does, takes a new one).
     */
    drawn(now = performance.now(), out = []) {
      const dt = fadeT == null ? 1 : Math.min(0.25, Math.max(0, (now - fadeT) / 1000)), k = Math.min(1, dt * 6), first = fade.size === 0;
      fadeT = now;
      // (which are chosen now: their entries stamped with this call's number, not a set of the ids made a frame: docs/engine/cpu-frame.md)
      const stamp = ++drawnStamp;
      for (let ci = 0; ci < chosen.length; ci++) { const st = chosen[ci]; let e = fade.get(st.id); if (!e) { e = { st, w: first ? 1 : 0, in: 0 }; fade.set(st.id, e); } e.in = stamp; }
      out.length = 0;
      fade.forEach((e, id) => { // (forEach, in the map's order as a for-of: no [id, e] pair nor iterator result made for each of 12,000 entries a frame; docs/engine/cpu-frame2.md)
        const on = e.in === stamp;
        e.w += ((on ? 1 : 0) - e.w) * k;
        if (!on && e.w < 0.02) { fade.delete(id); return; }
        out.push(e);
      });
      return out;
    },
    /** Whether everything the view wants is loaded (or enough of it to fill the look). */
    get complete() { return complete; },
    update(v, tier, { budget = BUDGET, genMs = 3, maxStars = 24000, now = () => performance.now() } = {}) {
      const key = keyOf(v, tier), t0 = now();
      if (key !== wantKey) { wantKey = key; want = cubesInView(v, tier, 20).map((q) => [q[0], q[1], q[2], `${q[0]},${q[1]},${q[2]}`]); dirty = true; pickedAt = -1e9; }
      // load the cubes still to come, nearest first, while the frame's time lasts (and until there are enough to choose from)
      let seen = 0, more = false, fresh = false;
      for (const q of want) {
        let s = loaded.get(q[3]);
        if (!s) {
          if (now() - t0 > genMs) { more = true; break; }
          s = starsInCube(seed, q[0], q[1], q[2], space);
          loaded.set(q[3], s); fresh = true;
        }
        seen += s.length;
        if (seen >= maxStars) break;
      }
      complete = !more;
      if (loaded.size > 6000) { const keep = new Set(want.map((q) => q[3])); for (const k of loaded.keys()) if (!keep.has(k)) loaded.delete(k); }
      if (fresh) dirty = true;
      // (while cubes are still coming, chosen again a few times a second, not every frame)
      if (!dirty || (more && t0 - pickedAt < 150)) return chosen;
      dirty = false; pickedAt = t0;
      // choose: every loaded star in the (widened) volume, brightest and nearest first, to the budget
      // (nearness counts from the grid's center in the cube, from the camera's eye in the frustum, mixed by the tier: the cap keeps the nearest first)
      const cands = [], pri = [], scale = Math.max(10, 0.3 * Math.min(v.dist, 150) + 0.15 * Math.max(0, v.dist - 150)), eyeScale = 0.35 * CAMERA_SET_LY;
      for (const q of want) {
        const s = loaded.get(q[3]);
        if (!s) continue;
        for (const st of s) {
          const a = starAlpha(v, tier, st.pos, 12);
          if (a > 0) { cands.push(st); pri.push((tier.wCube > 0 ? tier.wCube * starPriority(st, v.center, a, lumW, scale) : 0) + (tier.wCube < 1 ? (1 - tier.wCube) * starPriority(st, v.C, a, lumW, eyeScale) : 0)); }
        }
        if (cands.length >= maxStars) break;
      }
      chosen = pickBudget(cands, pri, budget);
      return chosen;
    },
  };
}

/**
 * The grid in powers of ten: the two tiers either side of the zoom cross-faded by log10 of it (10 and 1 ly close in,
 * then 100 and 10, 1,000 and 100, 10,000 and 1,000, held there and faint out to 140,000). Each set of lines:
 * { s (spacing, ly), a (its alpha), ext (how far out from the center it's drawn, ly), major }. Lines that would crowd
 * closer than a few units on the screen fade, and no set draws more than 55 lines either side of the center.
 */
export function gridTiers(dist) {
  const L = Math.log10(Math.max(1, dist) / 5), k = Math.max(0, Math.min(2, Math.floor(L)));
  // (each decade's own two tiers for most of it, the next coming in over its last third)
  const phi = clamp01(L - k), t = smooth((phi - 0.65) / 0.35);
  const aMaj = 0.42, aMin = 0.2, far = 1 - 0.55 * smoothstep(10000, 140000, dist); // (faint, held, past 10,000)
  const sets = [
    { s: 10 ** k, a: aMin * (1 - t), major: false },
    { s: 10 ** (k + 1), a: aMin + (aMaj - aMin) * (1 - t), major: t < 0.5 },
    { s: 10 ** (k + 2), a: aMaj * t, major: t >= 0.5 },
  ];
  for (const g of sets) {
    const px = (FOC * g.s) / Math.max(1, dist); // (the spacing on the screen at the center, units)
    g.a *= smoothstep(2.5, 6, px) * far;
    // (out to the edge of the view, at least five lines, at most 55 either side: the spec's 50 and 55 ly close in;
    // never past 100,000 ly, the galaxy's width, from the center)
    g.ext = Math.min(55 * g.s, 100000, Math.max(5 * g.s, 2.75 * dist));
  }
  return sets.filter((g) => g.a > 0.004);
}

/**
 * The card's grid at the middle zooms (docs/galmap-mw/README.md, "A quieter grid"): from GRID_CARD.mid[0] ly out it blends
 * (gridCardMix) from gridTiers' two or three sets to one dominant set at a time. Each power of ten is weighted by its spacing on
 * the screen at the focus (gridLevelWeight: full near GRID_CARD.px units, none a decade off), and two neighboring decades' weights
 * always sum to 1, so one set holds most of the zoom and the next takes over across the middle half-decade (no popping). Lines fade
 * with their distance from the focus (gridFocusFade: full within GRID_CARD.near of the zoom, gone by GRID_CARD.far), as a chart's
 * grid round what you're looking at, and fade earlier where they crowd toward the horizon (crowd). The processor keeps gridTiers.
 */
export const GRID_CARD = { px: 80, peak: 0.34, mid: [600, 1600], near: 0.45, far: 1.5, crowd: [6, 13], top: 10000 };
/** How far the card's grid is from gridTiers' toward the middle zooms' (0..1) at a zoom. */
export const gridCardMix = (dist) => smoothstep(GRID_CARD.mid[0], GRID_CARD.mid[1], dist);
/** A set of lines' weight on the card (0..1) by its spacing on the screen at the focus (px, UI units); top: the coarsest set (10,000 ly), held as the zoom goes out past it. */
export function gridLevelWeight(px, top = false) {
  if (top && px <= GRID_CARD.px) return 1;
  const u = Math.log10(Math.max(1e-9, px) / GRID_CARD.px);
  return smoothstep(0.25, 0.75, 1 - Math.abs(u));
}
/** How much of the card's grid shows (0..1) at a point rr ly from the focus (on the plane), at a zoom: 1 close in, where gridCardMix is 0. */
export function gridFocusFade(dist, rr) {
  const m = gridCardMix(dist);
  return m <= 0 ? 1 : 1 - m * smoothstep(GRID_CARD.near * dist, GRID_CARD.far * dist, rr);
}
/**
 * The card's sets of lines at a zoom: gridTiers' fields (s, a, ext, major) and w (the set's weight on the card), labelA (how much its
 * coordinates show along the edges, 0..1), crowd ([lo, hi] units: where lines too close on the screen fade) and fade ([r0, r1] ly
 * from the focus: the lines' fade, gridTiers' own 0.6..1 of ext close in, eased to gridFocusFade's at the middle zooms).
 */
export function gridTiersCard(dist) {
  const m = gridCardMix(dist), old = gridTiers(dist), d = Math.max(1, dist), far = 1 - 0.3 * smoothstep(10000, 140000, dist); // (held a little stronger than gridTiers' far tail: the whole galaxy's one set as strong as the processor's major set there)
  const byS = new Map(old.map((g) => [g.s, g])), k = Math.floor(Math.log10(d)), spacings = new Set(old.map((g) => g.s));
  if (m > 0) for (let e = k - 2; e <= k + 1; e++) if (e >= 0 && 10 ** e <= GRID_CARD.top) spacings.add(10 ** e);
  const out = [];
  for (const s of [...spacings].sort((a, b) => a - b)) {
    const g = byS.get(s), w = gridLevelWeight((FOC * s) / d, s === GRID_CARD.top);
    const a = (g ? g.a : 0) * (1 - m) + GRID_CARD.peak * w * far * m;
    if (a <= 0.004) continue;
    const ext0 = g ? g.ext : Math.min(55 * s, 100000, Math.max(5 * s, 2.75 * dist));
    const r0 = 0.6 * ext0 + (GRID_CARD.near * dist - 0.6 * ext0) * m, r1 = ext0 + (GRID_CARD.far * dist - ext0) * m;
    // (once wholly the card's, nothing is drawn past the focus fade's reach; a line past it would be faded out anyway)
    const ext = m >= 1 ? Math.min(ext0, 1.05 * GRID_CARD.far * dist) : ext0;
    out.push({ s, a, ext, w, major: m < 0.5 ? !!(g && g.major) : w >= 0.5, labelA: 1 + (smoothstep(0.55, 0.85, w) - 1) * m,
      crowd: [2.5 + (GRID_CARD.crowd[0] - 2.5) * m, 6 + (GRID_CARD.crowd[1] - 6) * m], fade: [Math.min(r0, r1), Math.min(r1, ext0)] });
  }
  return out;
}

/**
 * How much a star's name shows (0..1), from where it is against the grid's center and plane: none farther out than
 * 55 ly; from 50 ly in, the stars within 10 ly of the center; from 30 ly in, a cylinder 20 ly round and 5 ly either side
 * of the plane, the zone growing between the two.
 */
export function labelAlpha(dist, p, center, planeZ) {
  const on = 1 - smoothstep(50, 56, dist);
  if (on <= 0) return 0;
  const t = 1 - smoothstep(30, 50, dist); // (0: the 10 ly ball, 1: the cylinder)
  const dx = p[0] - center[0], dy = p[1] - center[1], dz = p[2] - planeZ, rh = hypot2(dx, dy);
  const ball = edge(10 - hypot3(dx, dy, p[2] - center[2]), 2), cyl = edge(20 - rh, 3) * edge(5 - Math.abs(dz), 1.5);
  return on * (ball + (cyl - ball) * t);
}
/**
 * A flight across the map to somewhere far (a search's find, a bookmark): out, over and in, the zoom rising to take
 * in the whole way and coming down at the end. { from, to (foci), d0, d1 (the zooms), peak, T (s) }; flyAt(plan, t)
 * → { focus, dist, done }.
 */
export function flyPlan(from, d0, to, d1) {
  const span = hypot3(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  return { from: from.slice(), to: to.slice(), d0, d1, peak: Math.min(MAP_FAR_MW, Math.max(d0, d1, span * 0.9)), T: 1 + 0.3 * Math.log10(1 + span) };
}
export function flyAt(P, t) {
  const s = clamp01(t / P.T), m = smooth(smooth(s)), l0 = Math.log(P.d0), l1 = Math.log(P.d1), mid = (l0 + l1) / 2;
  const ld = l0 + (l1 - l0) * s + 4 * s * (1 - s) * (Math.log(P.peak) - mid);
  return { focus: P.from.map((v, i) => v + (P.to[i] - v) * m), dist: Math.exp(ld), done: s >= 1 };
}
/** Whether a place is far enough from the view to fly to rather than glide. */
export const farFrom = (focus, dist, to) => hypot3(to[0] - focus[0], to[1] - focus[1], to[2] - focus[2]) > Math.max(300, dist * 8);

/**
 * What the map names zoomed out: Sol and Sagittarius A* (stars, pickable), the arms by name (each at a few places along
 * it, so one of them is in view), and the settled regions (`regions`: ports.js MW1_REGIONS). [{ kind ('star' | 'arm' |
 * 'region'), name, pos, id?, radius?, faction? }]
 */
export function landmarks(regions = []) {
  const out = [{ kind: 'star', name: 'Sol', pos: [0, 0, 0], id: 'real:sol' }, { kind: 'star', name: 'Sagittarius A*', pos: MW.core.slice(), id: 'real:sagittarius-a' }];
  for (const m of armMarks()) { const p = fromPolar(m.R, m.beta); out.push({ kind: 'arm', name: m.name, pos: [p[0], p[1], 0] }); } // (the map's version's arms)
  for (const r of regions) out.push({ kind: 'region', name: r.name, pos: r.pos.slice(), radius: r.radius, faction: r.faction });
  return out;
}

/**
 * (The map no longer uses this: the stems' and marks' zoom cutoff is effectiveRadius's now.) Stems and footprints: only on a map zoomed in close enough to see them, fading out from there: 40 ly out (the map opens at 26), or 4 times the
 * stem radius where that is more (so a wide radius isn't wasted on a map that's gone past it).
 */
export const stemAlpha = (dist, radius = STEM_RADIUS_DEFAULT) => { const lim = Math.max(40, 4 * radius); return 1 - smoothstep(0.84 * lim, lim, dist); };
/**
 * How far out from the grid's center (ly) systems get a stem and footprint; the rest are only stars. The player's setting
 * (the galaxy map's filter panel, VIEW), kept with the record; this is what it starts at.
 */
export const STEM_RADIUS_DEFAULT = 50;
/** What it started at before the distance fade (a saved record that still has this one moves to the new default: career.js). */
export const STEM_RADIUS_OLD_DEFAULT = 10;
/** The settled mark's own radius (ly), the same kind of setting (kept as profile.galMarkR); this is what it starts at. */
export const MARK_RADIUS_DEFAULT = 50;
/** The slider's stops (ly; 0: no stems at all). Both radius sliders (stems, settled mark) use them. */
export const STEM_RADII = [0, 2, 5, 10, 15, 20, 30, 40, 50, 75, 100];
/** A stored radius, made one of the stops (the nearest; `dflt` when it isn't a number). */
const stopOf = (v, dflt) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return dflt;
  return STEM_RADII.reduce((b, r) => (Math.abs(r - v) < Math.abs(b - v) ? r : b), STEM_RADII[0]);
};
export const stemRadiusOf = (v) => stopOf(v, STEM_RADIUS_DEFAULT);
/** The settled mark's stored radius, made one of the stops (the default when it isn't a number). */
export const markRadiusOf = (v) => stopOf(v, MARK_RADIUS_DEFAULT);
/** The radius a stop (or more) away: dir ±1 steps along the stops, stopping at either end. */
export function stepStemRadius(v, dir) {
  const i = STEM_RADII.indexOf(stemRadiusOf(v));
  return STEM_RADII[Math.max(0, Math.min(STEM_RADII.length - 1, i + dir))];
}
export function stepMarkRadius(v, dir) {
  const i = STEM_RADII.indexOf(markRadiusOf(v));
  return STEM_RADII[Math.max(0, Math.min(STEM_RADII.length - 1, i + dir))];
}
/** The stop a fraction (0..1) along the slider's track is. */
export const stemRadiusAt = (k) => STEM_RADII[Math.max(0, Math.min(STEM_RADII.length - 1, Math.round(k * (STEM_RADII.length - 1))))];
/** The slider's knob (0..1) for a radius. */
export const stemRadiusFrac = (v) => STEM_RADII.indexOf(stemRadiusOf(v)) / (STEM_RADII.length - 1);
export const markRadiusAt = stemRadiusAt, markRadiusFrac = (v) => STEM_RADII.indexOf(markRadiusOf(v)) / (STEM_RADII.length - 1);
/** The slider's words for a radius. */
export const stemRadiusText = (v) => (stemRadiusOf(v) === 0 ? 'off' : `${stemRadiusOf(v)} ly`);
export const markRadiusText = (v) => (markRadiusOf(v) === 0 ? 'off' : `${markRadiusOf(v)} ly`);
/**
 * The distance fade's tunables. A system `d` ly (3D) from the grid's center shows in full out to FADE_FULL of the effective
 * radius, then fades smoothly to nothing at it. The effective radius is the setting's R at a zoom (the header's "LY OUT")
 * of FADE_ZOOM_FULL ly or closer, shrinking in a straight line to nothing at FADE_ZOOM_NONE ly and past: so zooming out
 * thins the stems and settled marks out, and from FADE_ZOOM_NONE ly there are none.
 */
export const FADE_FULL = 0.4;
export const FADE_ZOOM_FULL = 10;
export const FADE_ZOOM_NONE = 30;
/** The radius (ly) a setting R has at this zoom (ly out): R close in, none from FADE_ZOOM_NONE out. */
export const effectiveRadius = (R, zoom) => (R <= 0 || zoom >= FADE_ZOOM_NONE ? 0 : zoom <= FADE_ZOOM_FULL ? R : (R * (FADE_ZOOM_NONE - zoom)) / (FADE_ZOOM_NONE - FADE_ZOOM_FULL));
/**
 * How much of a stem (or a settled mark) shows at `off` ly out from the grid's center, for the effective radius Re: all of
 * it to FADE_FULL of the way out, then fading smoothly to nothing at Re itself, so they thin out rather than stop dead.
 */
export const stemRadiusFade = (off, R) => (R <= 0 ? 0 : 1 - smoothstep(FADE_FULL * R, R, off));
/**
 * The same for a system at `pos`: its distance in 3D from the grid's center `c` (x, y) at the grid's height z0. With `zoom`
 * (ly out) the radius R is the setting's and is scaled by the zoom (effectiveRadius); without, it is the effective radius.
 */
export const stemReach = (pos, c, z0, R, zoom = null) => stemRadiusFade(hypot3(pos[0] - c[0], pos[1] - c[1], pos[2] - z0), zoom == null ? R : effectiveRadius(R, zoom));

/**
 * How a settled system is marked on the map, a setting (kept with the record; the filter panel's VIEW group): 'foot' (the
 * footprint on the grid in the primary faction's color: the default), 'dots' (the faction's dots turning round the star:
 * the map's first) or another to compare.
 */
export const MARKERS = [
  { id: 'dots', label: 'Orbiting dots', note: 'six small dots turning round the star, as the map has always had them' },
  { id: 'slow', label: 'Slow, faint dots', note: 'four dots turning at a third of the speed, fainter' },
  { id: 'ring', label: 'Steady ring', note: 'a small still ring of the faction color round the star' },
  { id: 'halo', label: 'Soft halo', note: 'a faint glow of the faction color round the star, no motion' },
  { id: 'station', label: 'Station glyph', note: 'a tiny station mark beside the star (a bar and a ring where there is a port)' },
  { id: 'tick', label: 'Stem tick', note: 'a short crossbar of the faction color on the stem (just under the star where it has none)' },
  { id: 'foot', label: 'Colored footprint', note: 'the footprint on the grid in the color of the main faction, doubled (the default)' },
  { id: 'off', label: 'Off', note: 'no mark on settled systems at all (the settled star is still a larger dot)' },
];
/** The mark a record that never chose one gets: the colored footprint (a choice already saved stays as it was). */
export const MARKER_DEFAULT = 'foot';
export const markerOf = (v) => (MARKERS.some((m) => m.id === v) ? v : MARKER_DEFAULT);
export const nextMarker = (v, dir = 1) => MARKERS[(MARKERS.findIndex((m) => m.id === markerOf(v)) + dir + MARKERS.length) % MARKERS.length].id;
/**
 * A settled system's mark, by the setting, through the caller's brush (the map's raster, or the old map's canvas).
 * b: { px(x, y, color, alpha), line(x0, y0, x1, y1, color, alpha) }; s: { inhabited, station, reach }; q: the star's
 * place on the screen; foot: where its stem meets the grid ({x, y, ex: [dx, dy], ey: [dx, dy] (the grid's two axes there,
 * a footprint's radius long)}), or null with no stem; fc: the faction's color; t: the clock (s); phase: the star's own;
 * al: how much shows (the zoom's fade, the star's weight); port: whether it has a station (the old map's rings are wider round one). Returns nothing.
 */
export function drawMarker(b, mode, s, q, foot, fc, t, phase, al, port = !!s.station, grow = 0) {
  const reach = s.reach ? 1 : 0.4667, a = al * reach; // (grow: px to start out past a one-pixel star's edge, for a bigger star: markGrow)
  switch (markerOf(mode)) {
    case 'dots': { const rr = (port ? 4 : 3) + grow, t0 = t * 0.8 + phase; for (let k = 0; k < 6; k++) { const an = t0 + (k * Math.PI) / 3; b.px(q.x + Math.cos(an) * rr, q.y + Math.sin(an) * rr * 0.8, fc, 0.75 * a); } break; }
    case 'slow': { const rr = (port ? 4 : 3) + grow, t0 = t * 0.8 / 3 + phase; for (let k = 0; k < 4; k++) { const an = t0 + (k * Math.PI) / 2; b.px(q.x + Math.cos(an) * rr, q.y + Math.sin(an) * rr * 0.8, fc, 0.4 * a); } break; }
    case 'ring': { const rr = (port ? 4 : 3) + grow; for (let k = 0; k < 12; k++) { const an = (k / 12) * Math.PI * 2; b.px(q.x + Math.cos(an) * rr, q.y + Math.sin(an) * rr * 0.8, fc, 0.6 * a); } break; }
    case 'halo': {
      for (let k = 0; k < 16; k++) { const an = (k / 16) * Math.PI * 2; b.px(q.x + Math.cos(an) * (3 + grow), q.y + Math.sin(an) * (3 + grow) * 0.8, fc, 0.3 * a); b.px(q.x + Math.cos(an + 0.2) * (5 + grow), q.y + Math.sin(an + 0.2) * (5 + grow) * 0.8, fc, 0.13 * a); }
      break;
    }
    case 'station': {
      // a station's glyph: a small ring on a bar, a bar alone for a settlement with no port
      const x = Math.round(q.x + grow) + 5, y = Math.round(q.y - grow) - 4;
      for (let k = -1; k <= 1; k++) b.px(x + k, y, fc, 0.85 * a);
      if (port) for (const [dx, dy] of [[0, -2], [0, 2], [-2, -1], [2, -1], [-2, 1], [2, 1]]) b.px(x + dx, y + dy, fc, 0.7 * a);
      else b.px(x, y - 1, fc, 0.6 * a);
      break;
    }
    case 'tick': {
      // across the stem a third of the way down from the star (or, with no stem, a bar just under the star)
      if (foot) { const x = q.x + (foot.x - q.x) * 0.3, y = q.y + (foot.y - q.y) * 0.3; for (let k = -2; k <= 2; k++) b.px(x + k, y, fc, 0.9 * a); b.px(x, y - 1, fc, 0.6 * a); b.px(x, y + 1, fc, 0.6 * a); }
      else for (let k = -1; k <= 1; k++) b.px(q.x + k, q.y + 3 + grow, fc, 0.7 * a);
      break;
    }
    case 'foot': {
      // the footprint, in the faction's color, doubled (the stem's own footprint, a second ring a little outside)
      if (foot && b.fine) b.fine((ctx) => drawFooting(ctx, foot, [1, 1.7], fc, a)); // (drawn fine, with a transparent fill: on the screen's own strokes, not the pixel grid)
      else if (foot) for (const m of [1, 1.7]) for (let k = 0; k < 12; k++) { const an = (k / 12) * Math.PI * 2, c0 = Math.cos(an) * m, s0 = Math.sin(an) * m; b.px(foot.x + foot.ex[0] * c0 + foot.ey[0] * s0, foot.y + foot.ex[1] * c0 + foot.ey[1] * s0, fc, (m > 1 ? 0.5 : 0.9) * a); }
      break; // (no footprint to draw where it is off the screen: just the star)
    }
    default: break; // ('off': nothing)
  }
}
/** The whole galaxy's picture (the macro layer), from faint at 150 ly to all of it at 1,000. */
export const macroAlpha = (dist) => 0.1 + 0.9 * smoothstep(150, 1000, dist);

/**
 * The map's two views: 'standard' (every star a dot in its class's map color, the settled ones ringed by their
 * faction's turning dots) and 'realistic' (no rings: each star a small glint in the color its light really has, with a
 * little cross flare for the bright ones, and only the names that matter). Anything else reads as 'standard'.
 */
export const GAL_VIEWS = ['standard', 'realistic'];
export const galViewOf = (v) => (GAL_VIEWS.includes(v) ? v : 'standard');
/** Whether the map writes systems' names (the filter panel's NAMES row, in both views): on unless it was switched off. */
export const namesOf = (v) => v !== false;
/**
 * How strongly a star's name shows (0 none, 1 full) on the galaxy map. The pick, the jump, a bookmark and the route's
 * stops are named always (even with NAMES off, so what you are looking at is never anonymous); the rest, with NAMES on,
 * as the standard view names them, the realistic view too: everywhere on the old map, on the Milky Way's by where the
 * spec writes them (labelA), the landmarks (Sol, Sagittarius A*) zoomed out (lmA), the real stars by their catalog name.
 * s: { sel, jump, mark, onRoute, landmark, real, labelA }, o: { names, mw, lmA, realistic }.
 */
export function nameAlpha(s, o) {
  if (s.sel || s.jump || s.mark || s.onRoute) return 1;
  if (!o.names) return 0;
  if (!o.mw) return 1;
  return Math.max(s.labelA || 0, s.landmark ? o.lmA || 0 : 0, o.realistic && s.real ? 0.8 * Math.min(1, (s.vis || 0) * 1.5) : 0);
}
/**
 * The mark of where you are, round its system's name: the ship's little icon on the left end of a rule under the name
 * (the HUD's green, a dim shadow line beneath so it reads over stars and the grid, a tick closing the right end). Pixels
 * relative to its top left: the name's top left at `text`, `icon` and `rule` the bright pixels, `shadow` the dim ones.
 */
export const HERE_ICON = ['#.....', '###...', '######', '###...', '#.....'];
export const BUBBLES_DEFAULT = true;
/** Whether the faction bubbles show: on unless switched off (the filter panel's VIEW group). */
export const bubblesOf = (v) => (v == null ? BUBBLES_DEFAULT : v !== false);
/**
 * A settled system's bubble radius (ly) from its population, on a compressed scale: a log of it, a little under a
 * light-year a decade (a thousand people or an outpost: 1.2 ly; a million: 3.9; a billion: 6.6; ten billion: 7.5).
 */
export const BUBBLE_MIN = 1.2;
export const bubbleRadius = (pop) => (pop > 1e3 ? BUBBLE_MIN + 0.9 * Math.log10(pop / 1e3) : BUBBLE_MIN);
/**
 * The settled systems that get a bubble: those the map's filter lets through (a star's `filtered` flag; the exemptions
 * that keep Sol, the system you're in, the pick, the jump and the route's stops on the map don't give them a bubble),
 * with a faction, and in the Milky Way view bright enough (vis); the system you're in too when it isn't among the
 * stars and the filter lets it through (gal.hereShown). -> [{ pos, faction, pop }]
 */
export const bubbleStars = (gal, mw) => gal.stars.filter((s) => !s.isHere && s.inhabited && s.faction && !(s.filtered ?? s.hidden) && (!mw || (s.vis ?? 1) > 0.25));
export function bubbleItems(gal, mw, stars = bubbleStars(gal, mw)) {
  const items = stars.map((s) => ({ pos: s.pos, faction: s.faction, pop: s.pop || 0 }));
  if (gal.here.faction && gal.hereShown !== false && !gal.stars.some((s) => s.id === gal.here.id && !s.isHere)) items.push({ pos: gal.here.pos, faction: gal.here.faction, pop: gal.here.pop });
  return items;
}
/**
 * Stage 5: the bubbles' spheres ({ spheres, facs }: bubbleSpheres(bubbleItems(...))) kept from frame to frame while the frame's settled stars
 * are the last frame's (the same records in the same order, their factions and populations as they were) and where you are the same: then
 * the last frame's very object, marked stable (its spheres array too), so what is worked out from it (the fill's signatures, the pictures'
 * hashes of the set) is worked out once. hereIn: whether where you are is among the map's stars (else looked for).
 */
let BSET = null;
const SPH = new WeakMap(); // (each settled star's sphere, kept while its population, faction and place stand: a set that changes by a few stars makes only theirs)
export function bubbleSet(gal, mw, stars = bubbleStars(gal, mw), hereIn = null) {
  const h = gal.here, addHere = !!(h.faction && gal.hereShown !== false && !(hereIn ?? gal.stars.some((s) => s.id === h.id && !s.isHere))), P = BSET, n = stars.length;
  let same = !!P && P.n === n && P.addHere === addHere && (!addHere || (P.hp === h.pos && P.hf === h.faction && P.hpop === h.pop));
  if (same) for (let i = 0; i < n; i++) { const s = stars[i], e = P.ent[i]; if (!e || s !== P.stars[i] || s.pop !== e.pop || s.faction !== e.fac || s.pos !== e.sp.pos) { same = false; break; } }
  if (same) return P.set;
  // (bubbleSpheres(bubbleItems(...)) in one pass: the factions in the order their spheres come, each sphere { pos, r, fi })
  const facs = [], spheres = [], ent = new Array(n);
  for (let i = 0; i < n; i++) {
    const s = stars[i];
    if (!s.faction) continue;
    let fi = facs.indexOf(s.faction);
    if (fi < 0) fi = facs.push(s.faction) - 1;
    let e = SPH.get(s);
    if (!e || e.pop !== s.pop || e.fac !== s.faction || e.sp.pos !== s.pos || e.sp.fi !== fi) { e = { pop: s.pop, fac: s.faction, sp: { pos: s.pos, r: bubbleRadius(s.pop || 0), fi } }; SPH.set(s, e); }
    ent[i] = e; spheres.push(e.sp);
  }
  if (addHere) { let fi = facs.indexOf(h.faction); if (fi < 0) fi = facs.push(h.faction) - 1; spheres.push({ pos: h.pos, r: bubbleRadius(h.pop || 0), fi }); }
  const set = { spheres, facs };
  set.stable = true; spheres.stable = true;
  BSET = { stars, n, ent, addHere, hp: h.pos, hf: h.faction, hpop: h.pop, set };
  return set;
}
/**
 * A hash of a sphere set (territory.js drawHaze's: what its picture is kept by), kept on a stable set (bubbleSet) once worked out.
 */
export function setHash(bubbles) {
  if (bubbles.stable && bubbles.hs !== undefined) return bubbles.hs;
  let hs = 0;
  for (const s of bubbles.spheres) hs = (Math.imul(hs, 31) + Math.round(s.pos[0] * 100)) ^ (Math.imul(Math.round(s.pos[1] * 100), 7919) + Math.imul(Math.round(s.pos[2] * 100), 104729) + Math.round(s.r * 100) + s.fi);
  if (bubbles.stable) bubbles.hs = hs;
  return hs;
}
/**
 * The bubbles as spheres in space, for the territory haze (territory.js drawHaze, render/haze.js): each settled system (items: { pos, faction,
 * pop }) a sphere at its star's place (ly) with its radius from its population (bubbleRadius), one faction's to a list.
 * Returns { spheres: [{ pos, r, fi }], facs: [faction ids, fi indexing them] }.
 */
export function bubbleSpheres(items) {
  const facs = [], spheres = [];
  for (const it of items) {
    if (!it.faction) continue;
    let fi = facs.indexOf(it.faction);
    if (fi < 0) fi = facs.push(it.faction) - 1;
    spheres.push({ pos: it.pos, r: bubbleRadius(it.pop || 0), fi });
  }
  return { spheres, facs };
}
/**
 * The bubbles to draw, grouped by faction: each settled system (items: { pos, faction, pop }) a disc at its place on the
 * screen with its radius in pixels (focal length `foc` over its depth), those off the window or under a pixel left out.
 * proj(pos) -> { x, y, z } | null; view: { w, h, top }. Returns { [faction]: [{ x, y, r }] }.
 */
export function bubbleDiscs(items, proj, foc, view) {
  const out = {};
  for (const it of items) {
    if (!it.faction) continue;
    const q = proj(it.pos);
    if (!q) continue;
    const r = (foc * bubbleRadius(it.pop)) / q.z;
    if (r < 1 || q.x + r < 0 || q.x - r > view.w || q.y + r < view.top || q.y - r > view.h) continue;
    (out[it.faction] || (out[it.faction] = [])).push({ x: q.x, y: q.y, r });
  }
  return out;
}
/**
 * Who owns each pixel of the faction bubbles, as a power diagram (Laguerre / weighted Voronoi) restricted to the
 * discs: a pixel belongs to the disc with the smallest power distance d^2 - r^2, and to nothing where that is not
 * negative (outside every disc). Where two discs of one faction meet the owner differs but the faction does not, so
 * they merge; where two factions meet the boundary is the flat wall between them (the radical line), farther from the
 * bigger bubble's center, and the cluster's outer edge stays each disc's own circle. groups is bubbleDiscs' result;
 * returns { w, h, facs, own } with own[y * w + x] the index into facs, or -1 for none (pixel centers are sampled).
 */
export function bubbleOwners(groups, w, h) {
  const facs = Object.keys(groups), own = new Int16Array(w * h).fill(-1), best = new Float32Array(w * h);
  facs.forEach((f, fi) => {
    for (const d of groups[f]) {
      const x0 = Math.max(0, Math.floor(d.x - d.r)), x1 = Math.min(w - 1, Math.ceil(d.x + d.r));
      const y0 = Math.max(0, Math.floor(d.y - d.r)), y1 = Math.min(h - 1, Math.ceil(d.y + d.r)), r2 = d.r * d.r;
      for (let y = y0; y <= y1; y++) {
        const dy = y + 0.5 - d.y, dy2 = dy * dy;
        for (let x = x0, i = y * w + x0; x <= x1; x++, i++) {
          const dx = x + 0.5 - d.x, p = dx * dx + dy2 - r2;
          if (p < 0 && (own[i] < 0 || p < best[i])) { own[i] = fi; best[i] = p; }
        }
      }
    }
  });
  return { w, h, facs, own };
}
export function hereGlyph(textW) {
  const tx = 8, end = tx + Math.max(4, textW), icon = [], rule = [], shadow = [];
  HERE_ICON.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] === '#') icon.push([i, 2 + j]); });
  for (let x = 0; x <= end; x++) { rule.push([x, 8]); shadow.push([x, 9]); }
  rule.push([end, 7]); shadow.push([end + 1, 8]);
  return { w: end + 2, h: 10, text: [tx, 0], icon, rule, shadow };
}
/**
 * Where the glyph goes for a system's dot at (x, y): beside it, off its stem and the sight at the stem's foot: above
 * and to the right when the stem runs down (the star over the plane), below and to the right when it runs up; kept
 * inside the window (w by h, top margin `top`) and shifted left when it would run off the right edge.
 */
export function hereGlyphAt(x, y, g, above, view) {
  let gx = Math.round(x + 4), gy = Math.round(above ? y - 4 - g.h : y + 5);
  gx = Math.max(2, Math.min(view.w - g.w - 2, gx));
  gy = Math.max(view.top, Math.min(view.h - g.h - 2, gy));
  return [gx, gy];
}
/**
 * The realistic view's stars by class: the color of the light by its temperature (blue-white O, B and A, white F,
 * yellow G, orange K, red M, the brown and methane dwarfs dull red and plum, the white dwarfs and neutron stars a cold
 * white, a black hole only its dim violet disk), how many pixels its cross flare reaches out by its luminosity (n), and
 * how bright it shows (a: the dwarfs, most of the stars there are, faint, so the bright few stand out).
 */
export const GLINT = {
  O: { c: [146, 176, 255], n: 3, a: 1 }, B: { c: [166, 194, 255], n: 3, a: 1 }, A: { c: [208, 220, 255], n: 2, a: 0.95 }, F: { c: [250, 247, 236], n: 2, a: 0.9 },
  G: { c: [255, 232, 158], n: 1, a: 0.85 }, K: { c: [255, 176, 92], n: 1, a: 0.7 }, M: { c: [255, 108, 68], n: 0, a: 0.5 }, L: { c: [190, 70, 50], n: 0, a: 0.35 },
  T: { c: [150, 66, 122], n: 0, a: 0.3 }, D: { c: [226, 234, 255], n: 0, a: 0.5 }, N: { c: [182, 210, 255], n: 0, a: 0.5 }, BH: { c: [130, 96, 170], n: 0, a: 0.45 },
};
/**
 * A star's glint ({ c, n, a }): its class's color, flare and brightness, the flare a pixel shorter past 30 ly from the
 * camera and another past 90 (z: how far, ly), down to a single pixel (n = -1), so a wide view stays calm.
 */
export function starGlint(cls, z = 0) {
  const g = GLINT[cls] || GLINT.G;
  return { c: g.c, a: g.a, n: Math.max(-1, g.n - (z > 30 ? 1 : 0) - (z > 90 ? 1 : 0)) };
}
/**
 * A glint's pixels round its middle, [dx, dy, k] (k: its share of the star's light): the middle whole, then a cross
 * reaching n pixels out each way, fading as it goes; with no flare (n = 0), a soft pixel either side so it reads as a
 * little star, not a square; far off (n < 0), the middle alone.
 */
export function glintPixels(n) {
  const out = [[0, 0, 1]];
  const arm = (i, k) => { out.push([i, 0, k], [-i, 0, k], [0, i, k], [0, -i, k]); };
  if (n === 0) arm(1, 0.2);
  for (let i = 1; i <= n; i++) arm(i, 0.62 * 0.55 ** (i - 1));
  return out;
}
/**
 * A star's spectral type as the realistic view reads it: { letter (O B A F G K M, or its class where it's no ordinary
 * star: L T D N BH), sub (0..9.9, from the catalog's type, or null), lum ('dwarf', 'giant' or 'super') }. A real star
 * is read from its catalog type (its first part, the brighter star of a pair: "G3III + G0III" is a G3 giant; Canopus's
 * A9II an A giant though the game files it under F, Betelgeuse's M1-2Ia an M supergiant); a generated one has only its
 * class (O is the blue giants), so a dwarf. `star`: { cls, raw?: { real? }, real? } (a map star or a bare record).
 */
export function spectralOf(star) {
  const cls = star.cls, real = star.real || (star.raw && star.raw.real), spec = real && typeof real.spec === 'string' ? real.spec : '';
  const out = { letter: cls, sub: null, lum: 'dwarf' };
  if (cls !== 'L' && cls !== 'T' && cls !== 'D' && cls !== 'N' && cls !== 'BH') {
    const m = /^([OBAFGKM])(\d+(?:\.\d+)?)?(?:-\d+(?:\.\d+)?)?\s*(Iab|Ia\+?|Ib|III|II|IV|VI|V|I)?/.exec(spec.split('+')[0].trim());
    if (m) {
      out.letter = m[1];
      if (m[2] != null) out.sub = Math.min(9.9, Number(m[2]));
      const L = m[3] || '';
      out.lum = /^I(ab|a|b)/.test(L) || L === 'I' ? 'super' : L === 'III' || L === 'II' ? 'giant' : 'dwarf';
    }
  }
  return out;
}
/**
 * The realistic view's star radii (suns): a main-sequence star's by its class (the middle, on a log scale, of the
 * class's range in data/space.json), and where the catalog types a star a giant or a supergiant, that class's radius
 * for one (Arcturus's K giant 20, Betelgeuse's M supergiant 700), never less than the dwarf's.
 */
export const STAR_RADIUS = {
  O: 9.9, B: 3.4, A: 1.6, F: 1.27, G: 1.05, K: 0.82, M: 0.29, L: 0.098, T: 0.094, D: 0.013, N: 1.5e-5, BH: 5e-5,
};
export const GIANT_RADIUS = { O: 15, B: 8, A: 6, F: 5, G: 10, K: 20, M: 60 };
export const SUPER_RADIUS = { O: 20, B: 50, A: 60, F: 80, G: 100, K: 250, M: 700 };
/** A star's radius (suns) for the map: see STAR_RADIUS. */
export function starRadius(star) {
  const t = star.letter ? star : spectralOf(star), d = STAR_RADIUS[t.letter] ?? 1;
  return t.lum === 'super' ? Math.max(d, SUPER_RADIUS[t.letter] || d) : t.lum === 'giant' ? Math.max(d, GIANT_RADIUS[t.letter] || d) : d;
}
/** The smallest radius the size scale tells apart (a red dwarf's edge, suns) and the largest (a red supergiant's). */
export const SIZE_R0 = 0.1, SIZE_R1 = 700;
/**
 * How big a star is drawn, in pixels from its middle (a radius): a log scale, compressed, from half a pixel (one dot:
 * the white dwarfs, neutron stars, the reddest dwarfs) to 3.9 (a disc 7 or 8 pixels across: the red supergiants), so a
 * supergiant is plainly bigger than a red dwarf and neither vanishes nor fills the screen. The same at every zoom.
 */
export function starSize(r) {
  const t = Math.max(0, Math.min(1, Math.log(r / SIZE_R0) / Math.log(SIZE_R1 / SIZE_R0)));
  return 0.5 + 3.4 * (Number.isFinite(t) ? t : 0);
}
const HOT_TO_COOL = ['O', 'B', 'A', 'F', 'G', 'K', 'M'];
/**
 * A star's color in the realistic view [r, g, b]: its class's (GLINT), for a real star shaded toward the next cooler
 * class by its catalog subtype (A7 is nearly an F white, G2 a plain G).
 */
export function starColor(star) {
  const t = star.letter ? star : spectralOf(star), g = GLINT[t.letter] || GLINT.G, i = HOT_TO_COOL.indexOf(t.letter);
  if (t.sub == null || i < 0 || i === HOT_TO_COOL.length - 1) return g.c.slice();
  const k = Math.min(1, t.sub / 10) * 0.9, n = GLINT[HOT_TO_COOL[i + 1]].c;
  return g.c.map((v, j) => Math.round(v + (n[j] - v) * k));
}
/**
 * A star's look in the realistic view ({ c (color), a (brightness), rad (its disc's radius, pixels), n (its cross flare,
 * pixels past the disc), letter, lum }): the color and size of its own type, the flare and the brightness by its class
 * (the flare a pixel shorter than the class's for a dwarf, so its disc reads as its size, and shorter past 30 ly from the camera and another past 90, none far off; the disc the same at any zoom).
 * `z`: how far from the camera, ly.
 */
export function starLook(star, z = 0) {
  const t = spectralOf(star), g = GLINT[t.letter] || GLINT.G;
  const n = Math.max(0, Math.max(g.n - 1, t.lum === 'super' ? 3 : t.lum === 'giant' ? 2 : 0) - (z > 30 ? 1 : 0) - (z > 90 ? 1 : 0));
  return { c: starColor(t), a: t.lum === 'dwarf' ? g.a : Math.max(g.a, 0.9), rad: starSize(starRadius(t)), n, letter: t.letter, lum: t.lum };
}
/**
 * A look's pixels round its middle, [dx, dy, k] (k: its share of the star's light): a disc of its radius (the rim a
 * little dimmer; a black hole only the rim, its middle dark), and its flare's cross past the disc, fading as it goes;
 * a single dot gets a soft pixel either side so it reads as a little star, not a square.
 */
export function lookPixels(look) {
  const rad = look.rad, R = Math.ceil(rad), out = [];
  const hole = look.letter === 'BH';
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    const d = hypot2(dx, dy);
    if (d > rad) continue;
    if (hole && rad > 1 && d < rad - 1) continue;
    out.push([dx, dy, d > rad - 1 && rad > 1.2 ? 0.7 : 1]);
  }
  if (rad < 1) { for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) out.push([dx, dy, 0.2]); }
  const edge0 = Math.floor(rad);
  for (let i = 1; i <= look.n; i++) { const k = 0.62 * 0.55 ** (i - 1), e = edge0 + i; out.push([e, 0, k], [-e, 0, k], [0, e, k], [0, -e, k]); }
  return out;
}
/**
 * A system's size on the galaxy map. Every system has a radius in ly, drawn in perspective: its radius on the screen is its
 * world radius times FOC over its depth, so a near star grows and a far one shrinks (it was one size at every distance).
 * The radii are set so that at SIZE_REF_Z ly from the camera (about the map's usual zoom) a system is what it used to be at
 * every distance: an ordinary star a one-pixel dot (radius 0.5 px), a settled one 2 by 2 (1 px), and in the realistic view
 * a star's own disc (starSize, 0.5 to 3.9 px: its class and luminosity). A settled system's radius also follows its population
 * (popFactor), and the player's SYSTEM SIZE row (SIZES) scales them all.
 */
export const SIZE_REF_Z = 25;
/** The world radius (ly) of one reference pixel: SIZE_REF_Z over FOC. */
export const SIZE_LY_PER_PX = SIZE_REF_Z / FOC;
/** An ordinary (unsettled) star's radius (ly), and a settled system's with no population scaling (twice that). */
export const STAR_RADIUS_LY = 0.5 * SIZE_LY_PER_PX, SETTLED_RADIUS_LY = 2 * STAR_RADIUS_LY;
/** The smallest radius drawn (px: a one-pixel dot), where it knees over to the largest (px), and that largest, close in. */
export const SIZE_MIN_PX = 0.5, SIZE_KNEE_PX = 4, SIZE_MAX_PX = 9;
/** The dimmest a sub-pixel star's one-pixel dot gets (its share of the star's light). */
export const SIZE_DIM_MIN = 0.4;
/** The population factor's ends (times the ordinary radius): a settled system of POP_LO people (an outpost) to one of POP_HI (a capital); none: 1. */
export const POP_LO = 1e3, POP_HI = 1e10, POP_F_LO = 1.5, POP_F_HI = 4;
/**
 * The factor on a system's radius for its population, `strength` the POPULATION SCALING row's: an unsettled system (no people) is 1, the
 * minimum; a settled one by a log of its population from POP_F_LO (an outpost) to POP_F_HI (ten billion), clamped to those. With strength
 * 0 (off) every settled system is 2, as before; strength s moves the factor s times as far from that, never under 1 or over 2 * POP_F_HI.
 */
export function popFactor(pop, inhabited, strength = 1) {
  if (!inhabited && !(pop > 0)) return 1;
  const t = Math.max(0, Math.min(1, Math.log10(Math.max(pop || POP_LO, POP_LO) / POP_LO) / Math.log10(POP_HI / POP_LO)));
  return Math.max(1, Math.min(2 * POP_F_HI, 2 + strength * (POP_F_LO + (POP_F_HI - POP_F_LO) * t - 2)));
}
/**
 * A system's radius in ly: the standard view's an ordinary star's times its popFactor; the realistic view's by its class and
 * luminosity (the star's own disc, starSize; `look`: its starLook, when the caller has it), times the same factor.
 */
export function systemRadius(star, realistic = false, look = null, strength = 1) {
  const f = popFactor(star && star.pop, !!(star && star.inhabited), strength);
  return (realistic ? (look || starLook(star)).rad * SIZE_LY_PER_PX : STAR_RADIUS_LY) * f;
}
/**
 * A world radius (ly) on the screen at depth `z` (ly), `k` the SYSTEM SIZE factor: { r (the radius, px), dim (the share of its
 * light) }: R * FOC * k / z, closed in softly past SIZE_KNEE_PX toward SIZE_MAX_PX (a near star never fills the screen, and two
 * sizes stay two), and never under SIZE_MIN_PX: a smaller one is a one-pixel dot, dimmer the smaller it is (down to SIZE_DIM_MIN), so
 * far stars stay specks. Resolution-independent: the map's own units.
 */
export function screenRadius(R, z, k = 1) {
  let r = (R * FOC * k) / Math.max(z, 0.05);
  if (r > SIZE_KNEE_PX) r = SIZE_KNEE_PX + (SIZE_MAX_PX - SIZE_KNEE_PX) * (1 - Math.exp(-(r - SIZE_KNEE_PX) / (SIZE_MAX_PX - SIZE_KNEE_PX)));
  if (r >= SIZE_MIN_PX) return { r, dim: 1 };
  return { r: SIZE_MIN_PX, dim: Math.max(SIZE_DIM_MIN, r / SIZE_MIN_PX) };
}
/** The radius (px) of the pick's ring round a star drawn `r` px: its old 3.5, or two and a half past a bigger star's edge. */
export const selRingRadius = (r) => Math.max(3.5, r + 2.5);
/** How far past a one-pixel star's edge the settled marks and the jump's ticks start, grown with the star (px): none for a dot. */
export const markGrow = (r) => Math.max(0, r - 1);
const stopsOf = (STOPS, dflt) => {
  const of = (v) => (typeof v !== 'number' || !Number.isFinite(v) ? dflt : STOPS.reduce((b, s) => (Math.abs(s - v) < Math.abs(b - v) ? s : b), STOPS[0]));
  return { of, step: (v, dir) => STOPS[Math.max(0, Math.min(STOPS.length - 1, STOPS.indexOf(of(v)) + dir))], at: (k) => STOPS[Math.max(0, Math.min(STOPS.length - 1, Math.round(k * (STOPS.length - 1))))], frac: (v) => STOPS.indexOf(of(v)) / (STOPS.length - 1) };
};
/** The SYSTEM SIZE row (the DISPLAY page's; kept as profile.galSysSize): the factor on every system's radius, the stops of its slider. */
export const SIZES = [0.5, 0.75, 1, 1.5, 2, 3, 4];
export const SIZE_DEFAULT = 1;
export const SIZE_ROW = { id: 'galSysSize', label: 'System size', kind: 'slider', group: 'VIEW' };
const SZ = stopsOf(SIZES, SIZE_DEFAULT);
export const sizeOf = SZ.of, stepSize = SZ.step, sizeAt = SZ.at, sizeFrac = SZ.frac;
export const sizeText = (v) => `x${sizeOf(v)}`;
/** The POPULATION SCALING row (profile.galPopScale): 0 is off (every settled system the same size), else how strongly population moves a system's size. */
export const POP_SCALES = [0, 0.5, 1, 1.5, 2];
export const POP_SCALE_DEFAULT = 1;
export const POP_ROW = { id: 'galPopScale', label: 'Population scaling', kind: 'slider', group: 'VIEW' };
const PS = stopsOf(POP_SCALES, POP_SCALE_DEFAULT);
export const popScaleOf = PS.of, stepPopScale = PS.step, popScaleAt = PS.at, popScaleFrac = PS.frac;
export const popScaleText = (v) => (popScaleOf(v) === 0 ? 'off' : `x${popScaleOf(v)}`);
/** The legend's types for the realistic view: [letter or class, its name], hottest first, then the dead stars. */
export const STAR_LEGEND = [['O', 'BLUE'], ['B', 'BLUE-WHITE'], ['A', 'WHITE'], ['F', 'YELLOW-WHITE'], ['G', 'YELLOW'], ['K', 'ORANGE'], ['M', 'RED'], ['D', 'WHITE DWARF'], ['N', 'NEUTRON STAR'], ['BH', 'BLACK HOLE']];

/** The stems' colors (up from the grid, down to it) and how strongly one shows, `dist` the camera's ly out, `z` the star's depth. */
export const STEM_UP = [96, 214, 150], STEM_DOWN = [226, 108, 92];
/**
 * A stem from a star's screen place `q` down (or up) to its foot, in pieces [x0, y0, x1, y1, k] (k: the share of its alpha):
 * whole along its length and fading out over the last `fadePx` pixels before the star, so the star's dot and marks stay
 * clean. Nothing for a stem of a pixel or two.
 */
export function stemPieces(q, foot, fadePx = 8) {
  const dx = q.x - foot.x, dy = q.y - foot.y, L = hypot2(dx, dy);
  if (L < 2) return [];
  const at = (t) => [foot.x + dx * t, foot.y + dy * t], t0 = Math.max(0, L - fadePx) / L, out = [];
  if (t0 > 0) out.push([foot.x, foot.y, ...at(t0), 1]);
  const n = Math.min(4, Math.max(1, Math.round(L - t0 * L)));
  for (let i = 0; i < n; i++) { const a = at(t0 + ((1 - t0) * i) / n), b = at(t0 + ((1 - t0) * (i + 1)) / n); out.push([a[0], a[1], b[0], b[1], 1 - (i + 0.5) / n]); }
  return out;
}
const rgba = (c, a) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${Math.max(0, Math.min(1, a))})`;
/** A stem drawn fine, as the grid's lines are (a stroke of w UI pixels, under a pixel), fading out before the star. */
export function strokeStem(ctx, q, foot, c, a, w = 0.5, fadePx = 8) {
  if (ctx.gpu && ctx.gpu.isGeoRec) return ctx.gpu.stem(q, foot, c, a, w, fadePx); // (the card's recorder: the same pieces, drawn there)
  ctx.save(); ctx.lineWidth = w;
  for (const [x0, y0, x1, y1, k] of stemPieces(q, foot, fadePx)) { ctx.strokeStyle = rgba(c, a * k); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
  ctx.restore();
}
/**
 * A footing on the grid, drawn fine: a ring of tiny dots for each multiple in `mults` (24 of them, half a pixel across),
 * and the outermost ring's inside filled with the same color at about a fifth of the alpha. `f`: { x, y, ex: [dx, dy],
 * ey: [dx, dy] } the footing's center and where its two axes' unit steps land on the screen.
 */
export function drawFooting(ctx, f, mults, c, a, { n = 24, dot = 0.5, fill = 0.2 } = {}) {
  if (ctx.gpu && ctx.gpu.isGeoRec && n === 24 && dot === 0.5) return ctx.gpu.footing(f, mults, c, a, { dot, fill });
  const at = (m, i) => { const an = (i / n) * Math.PI * 2, co = Math.cos(an) * m, si = Math.sin(an) * m; return [f.x + f.ex[0] * co + f.ey[0] * si, f.y + f.ex[1] * co + f.ey[1] * si]; };
  ctx.save();
  const big = Math.max(...mults);
  ctx.fillStyle = rgba(c, fill * Math.min(1, a * 1.5));
  ctx.beginPath();
  for (let i = 0; i < n; i++) { const [x, y] = at(big, i); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
  ctx.closePath(); ctx.fill();
  mults.forEach((m, j) => { ctx.fillStyle = rgba(c, a * (j ? 0.55 : 0.9)); for (let i = 0; i < n; i++) { const [x, y] = at(m, i); ctx.fillRect(x - dot / 2, y - dot / 2, dot, dot); } });
  ctx.restore();
}
export const stemFade = (dist, z) => Math.max(0.12, Math.min(0.4, (0.34 * dist) / Math.max(0.3, z)));

/**
 * The star a point on the screen picks (within `R` units), or null: by where its stem meets the grid (s.foot), the
 * sight's and the controller's way, and with `onStars` by its dot too (s.at), where the mouse points at it above or
 * below the grid. Hidden stars aren't picked.
 */
export function pickAt(stars, x, y, R, onStars = false) {
  let best = null, bd = R;
  for (const s of stars) {
    if (s.hidden) continue;
    for (const q of onStars ? [s.at, s.foot] : [s.foot]) if (q) { const d = hypot2(q[0] - x, q[1] - y); if (d < bd) { bd = d; best = s; } }
  }
  return best;
}
