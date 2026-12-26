// The Milky Way's galaxy map, drawn: the grid in powers of ten (strokes, a few per frame, each line's segments faded
// toward the grid's edge), then one picture of the whole galaxy with the stars of the zoom's tier in it (src/render/
// galmacro.js: the galaxy's light, the proxy points, each star a dot, the settled ones ringed, their stems and
// footprints close in, the jump lanes), then the landmarks: the settled regions, the arms' names, Sol and Sagittarius
// A*. drawGalaxy (panels.js) draws the rest: the route, you, the names, the side panel.
import { text, textWidth, css, mix } from '../render/gfx.js';
import { mapLayer, addPx, addDisc, addLine } from '../render/galmacro.js';
import { SECTOR_LY, sectorName, sectorIndex } from './sectors.js';
import { GLINT } from './galview.js';
import { gridTiers, smoothstep, FOC, starLook, lookPixels, STEM_UP, STEM_DOWN, strokeStem, drawFooting, stemFade, stemRadiusFade, effectiveRadius, drawMarker, STEM_RADIUS_DEFAULT, MARK_RADIUS_DEFAULT, systemRadius, screenRadius, markGrow, SIZE_DEFAULT, POP_SCALE_DEFAULT } from './galview.js';

const GRID_C = [50, 105, 92], ABOVE = STEM_UP, BELOW = STEM_DOWN;
const ARM_C = [130, 170, 230];
/** The landmark stars' names (Sol, Sagittarius A*) zoomed out. */
export const LANDMARK_C = [235, 215, 150];
let LAYER = null; // the galaxy's picture (src/render/galmacro.js mapLayer), kept from frame to frame

let GRID = null; // the grid as last laid out: { key, buckets, lines }
/**
 * The grid: each power-of-ten set of lines (galview.js gridTiers), as segments from the center out, each segment as
 * bright as its set, fainter toward the set's edge, and fading where its lines crowd closer than a few units on the
 * screen (toward the horizon: the canvas's stand-in for the spec's fwidth, so the far grid never shimmers), gathered
 * by brightness into a few strokes. Laid out again only when the camera moves. Returns the lines of the brightest
 * major set, for their coordinates along the view's edges: [{ pts, label }].
 */
export function drawMwGrid(ctx, v, z0, proj, near = 0.3) {
  const scale = (ctx.getTransform && ctx.getTransform().a) || 1;
  const key = [...v.C, ...v.f, ...v.u, z0, v.dist, v.cx, v.cy].map((x) => x.toFixed(4)).join(',');
  if (!GRID || GRID.key !== key) GRID = { key, ...layGrid(v, z0, proj, near) };
  ctx.save();
  for (const [k, segs] of GRID.buckets) {
    const major = k & 1, a = (k >> 1) / 40;
    ctx.strokeStyle = css(GRID_C, Math.min(1, a));
    ctx.lineWidth = major ? Math.max(1 / scale, 0.67) : Math.max(1 / scale, 0.34);
    ctx.beginPath();
    for (let i = 0; i < segs.length; i += 4) { ctx.moveTo(segs[i], segs[i + 1]); ctx.lineTo(segs[i + 2], segs[i + 3]); }
    ctx.stroke();
  }
  ctx.restore();
  return GRID.lines;
}
function layGrid(v, z0, proj, near) {
  const sets = gridTiers(v.dist), buckets = new Map(), cx = v.center[0], cy = v.center[1], { C, f, r, u } = v, m = 10;
  // (how far a step along x, and along y, moves on the screen at unit depth: the lines' crowding)
  const kx = FOC * Math.hypot(r[0], u[0]), ky = FOC * Math.hypot(r[1], u[1]);
  const X = new Float64Array(m + 1), Y = new Float64Array(m + 1), Z = new Float64Array(m + 1), P = [];
  let best = null;
  for (const G of sets) {
    const s = G.s, ext = G.ext, n = Math.ceil(ext / s), gx = Math.round(cx / s) * s, gy = Math.round(cy / s) * s, lines = [], bump = G.major ? 1 : 0;
    for (let k = -n; k <= n; k++) {
      for (let axis = 0; axis < 2; axis++) {
        const at = (axis ? gy : gx) + k * s, spread = s * (axis ? ky : kx), zero = Math.abs(at) < 1e-6 ? 1.6 : 1;
        // the line's points: where they are, their depth, and on the screen (projected once each)
        P.length = 0;
        for (let i = 0; i <= m; i++) {
          const w = -ext + (2 * ext * i) / m, x = axis ? gx + w : at, y = axis ? at : gy + w;
          X[i] = x; Y[i] = y;
          const d0 = x - C[0], d1 = y - C[1], d2 = z0 - C[2];
          Z[i] = d0 * f[0] + d1 * f[1] + d2 * f[2];
          P.push([x, y, z0]);
        }
        if (G.a * zero * smoothstep(2.5, 6, spread / Math.max(near, Math.min(...Z))) <= 0.0125) continue; // (all of it too crowded)
        let pa = null, ia = -1, drawn = false;
        for (let i = 0; i < m; i++) {
          const za = Z[i], zb = Z[i + 1];
          if (za < near && zb < near) continue;
          const rr = Math.hypot((X[i] + X[i + 1]) / 2 - cx, (Y[i] + Y[i + 1]) / 2 - cy), zm = Math.max(near, (za + zb) / 2);
          const q8 = Math.round(G.a * zero * (1 - smoothstep(0.6 * ext, ext, rr)) * smoothstep(2.5, 6, spread / zm) * 40);
          if (q8 <= 0) continue;
          let a = P[i], b = P[i + 1], p, q;
          // (cut where it passes behind the camera; the points in front projected once, shared by the segments either side)
          if (za < near) { const t = (near - za) / (zb - za); p = proj(a.map((x, j) => x + (b[j] - x) * t)); } else p = ia === i ? pa : proj(a);
          if (zb < near) { const t = (near - zb) / (za - zb); q = proj(b.map((x, j) => x + (a[j] - x) * t)); } else { q = proj(b); pa = q; ia = i + 1; }
          if (!p || !q) continue;
          const bk = (q8 << 1) | bump;
          let path = buckets.get(bk);
          if (!path) buckets.set(bk, (path = []));
          path.push(p.x, p.y, q.x, q.y);
          drawn = true;
        }
        // (a line that's drawn can be labeled, where it's drawn strongly: within 0.6 of its reach of the center)
        if (drawn) lines.push({ pts: P.filter((_, i) => Math.abs(-1 + (2 * i) / m) <= 0.6 + 1e-9), get label() { return `${axis ? 'Y' : 'X'} ${commas(at)}`; } }); // (written only for the lines that get a label)
      }
    }
    if (G.major && (!best || G.a > best.a)) best = { a: G.a, lines };
  }
  return { buckets, lines: best ? best.lines : [] };
}

/** The grid's spacing as the header gives it: the brightest major set's and the minor under it ("1,000 / 100"). */
export function gridLabel(dist) {
  const sets = gridTiers(dist), maj = sets.filter((g) => g.major).sort((a, b) => b.a - a.a)[0];
  if (!maj) return '';
  const f = commas;
  return `${f(maj.s)} / ${f(maj.s / 10)}`;
}

/**
 * The galaxy's picture with the stars in it: the macro layer (its strength gal.mw.macro), the lanes, and each star
 * shown (its dot as bright as it's in the tier's volume; the pick, the jump, the route's stops and the landmarks
 * always), ringed if settled, on its stem with its footprint at 25 ly and closer. Leaves each star's place on the screen
 * in s.at (and where its stem meets the grid in s.foot, at any zoom), for picking and the sight.
 */
export function drawMwLayer(ctx, gal, ui, jumpTo, proj, z0, gx = null) {
  if (gx && gx.full) return drawMwLayerCard(ctx, gal, ui, jumpTo, proj, z0, gx);
  if (!LAYER) LAYER = mapLayer();
  const R = LAYER.begin(gal.mw.view, gal.mw.macro);
  const fine = []; // (the stems and footings, fine strokes of the screen's own, under the stars the raster adds on top)
  // gx: the frame the card draws the geometry in (render/gpu/mapgeo-gl.js), or null: the stems and footings are recorded
  // for it in one pass, the stars' pixels and the lanes in another (added to the picture, as the raster's are), and the
  // galaxy's own picture is still the processor's, laid between them as before (adding is the same in any order)
  drawMwStars(gx ? { gpu: gx.add, x0: R.x0, y0: R.y0, w: R.w, h: R.h } : R, gal, ui, jumpTo, proj, z0, fine);
  const G = gx ? gx.rec : ctx;
  for (const draw of fine) draw(G);
  if (gx) gx.flush(ctx, gx.rec);
  LAYER.end(ctx);
  if (gx) gx.flush(ctx, gx.add);
}
/**
 * The same on the card, stage 3 (the whole map is the card's frame, render/gpu/mapgeo-gl.js `full`): the stems and footings a pass,
 * then the galaxy's own picture drawn by the card (render/gpu/galdisk-gl.js: the disk marched through its thickness and dust, the proxy
 * points), then the stars and the lanes added, each star at its exact place with a soft aura (no snapping to pixels, so nothing twinkles
 * as the map turns). Nothing of it is a processor picture. The processor's picture of the galaxy is kept for a frame the card fails.
 */
function drawMwLayerCard(ctx, gal, ui, jumpTo, proj, z0, gx) {
  const v = gal.mw.view, w = Math.max(1, Math.round(v.MW)), h = Math.max(1, Math.round(v.bottom - v.top)), alpha = gal.mw.macro, fine = [];
  drawMwStars({ gpu: gx.add, x0: 0, y0: v.top, w, h, smooth: true }, gal, ui, jumpTo, proj, z0, fine);
  for (const draw of fine) draw(gx.rec);
  gx.flush(ctx, gx.rec);
  if (alpha > 0.003) {
    const key = [...v.C, ...v.f, ...v.u, v.cx, v.cy, w, h, alpha].map((x) => x.toFixed(4)).join(' ');
    gx.macro({ view: v, alpha, x0: 0, y0: v.top, w, h, key, cpu: (c) => { if (!LAYER) LAYER = mapLayer(); LAYER.begin(v, alpha); LAYER.end(c); } });
  }
  gx.flush(ctx, gx.add);
}
/** A star's aura on the card (stage 3): { sigma (px), a (its strength) } by its class's light, the hot bright ones the widest (galview.js GLINT: its brightness and flare). */
export function auraOf(cls, rpx = 0.5, realistic = false) {
  const g = GLINT[cls] || GLINT.G;
  return { sigma: 0.55 + 0.25 * g.n + 0.3 * Math.max(0, rpx - 0.5), a: (realistic ? 0.09 : 0.07) * g.a * (1 + 0.45 * g.n) };
}
/**
 * The lanes and the stars, added into the picture's raster R (galmacro.js mapLayer): in the standard view each star a
 * dot in its class's map color (dimmed out of reach), the settled ones bigger close in and ringed by their faction's
 * turning dots; in the realistic view (gal.realistic) no rings, each star a glint in its own light's color with its
 * little cross flare (galview.js starGlint).
 */
export function drawMwStars(R, gal, ui, jumpTo, proj, z0, fine = null) {
  const M = gal.mw, v = M.view, cam = ui.cam, realV = !!gal.realistic;
  const inWin = (q) => q && q.x > -4 && q.x < v.MW + 4 && q.y > 14 && q.y < v.H;
  const sel = gal.stars[ui.sel];
  // the jump lanes, faint; brighter where they meet the pick
  if (gal.lanes && M.laneA > 0) {
    for (const [a, b] of gal.lanes) {
      const pa = proj(a.pos), pb = proj(b.pos);
      if (!pa || !pb) continue;
      const hot = sel && (a.id === sel.id || b.id === sel.id), fade = Math.max(0.04, Math.min(0.16, (0.16 * cam.dist) / Math.min(pa.z, pb.z)));
      addLine(R, pa.x, pa.y, pb.x, pb.y, hot ? [120, 210, 220] : [70, 150, 160], (hot ? 0.5 : fade) * M.laneA);
    }
  }
  // (the stems' and the settled marks' radii, each scaled by the zoom: none at all from 30 ly out; galview.js effectiveRadius)
  const stemR = effectiveRadius(M.stemR == null ? STEM_RADIUS_DEFAULT : M.stemR, cam.dist), markR = effectiveRadius(M.markR == null ? MARK_RADIUS_DEFAULT : M.markR, cam.dist), marker = M.marker || 'foot', brush = { px: (x, y, c, a) => addPx(R, x, y, c, a), line: (x0, y0, x1, y1, c, a) => addLine(R, x0, y0, x1, y1, c, a), fine: fine ? (draw) => fine.push(draw) : null };
  // (two passes: every stem and footprint first, then the stars, so a star is never under another's stem)
  const todo = [], sizeK = gal.sysSize == null ? SIZE_DEFAULT : gal.sysSize, popK = gal.popScale == null ? POP_SCALE_DEFAULT : gal.popScale; // (the SYSTEM SIZE and POPULATION SCALING rows)
  // (stage 4: the stars given a place on the screen (s.at) and a foot (s.foot) this frame, in the stars' order: what the map's picking, names and
  // marks look through afterward, instead of every one of the field's stars again; gal.mwAt, gal.mwFoot)
  const atList = (gal.mwAt = []), footList = (gal.mwFoot = []);
  for (const s of gal.stars) {
    s.at = null; s.foot = null; s.rpx = 0;
    let stemmed = false, footR = 0;
    const isJ = jumpTo && s.id === jumpTo.id, k = s.exempt || s === sel || isJ ? 1 : s.vis;
    if (s.hidden || k < 0.02) continue; // (hidden is hidden, the pick and the jump too: only a plotted route's stop is kept drawn, by the map's data)
    const q = proj(s.pos);
    // (where its stem meets the grid, drawn or not, even with the star itself off the screen: what the sight snaps to)
    if (k > 0.25) { const ft = (proj.xyz ? proj.xyz(s.pos[0], s.pos[1], z0) : proj([s.pos[0], s.pos[1], z0])); if (inWin(ft)) { s.foot = [ft.x, ft.y]; footList.push(s); } }
    if (!inWin(q)) continue;
    if (k > 0.25) { s.at = [q.x, q.y]; atList.push(s); }
    const c = s.mcolor ? (s.reach ? s.mcolor : mix(s.mcolor, [40, 40, 50], 0.3)) : s.reach ? s.color : mix(s.color, [40, 40, 50], 0.6); // (a map mode's color for it, or its class's)
    // close in, every star on its stem down (or up) to the grid, a footprint where it meets it
    if (stemR > 0) {
      const foot = (proj.xyz ? proj.xyz(s.pos[0], s.pos[1], z0) : proj([s.pos[0], s.pos[1], z0]));
      // (fainter the farther from the camera, as the old map's, and from the grid's center, so the near ones read and
      // the far side of the cube isn't a forest of them)
      // (only the systems within the stem radius of the grid's center have them, fading out toward its edge: a sphere
      // round the center, so a system far above or below the grid doesn't stem to it either)
      const off = Math.hypot(s.pos[0] - v.center[0], s.pos[1] - v.center[1], s.pos[2] - z0);
      const fade = stemFade(cam.dist, q.z) * k * stemRadiusFade(off, stemR), sc = s.pos[2] >= z0 ? ABOVE : BELOW;
      if (foot && fade > 0.05) {
        stemmed = true; footR = Math.max(0.2, cam.dist * 0.016);
        // (the stem: as bright as ever but fine, as the grid's lines, fading out over its last pixels before the star)
        if (fine) fine.push((cx) => strokeStem(cx, q, foot, sc, fade)); else addLine(R, q.x, q.y, foot.x, foot.y, sc, fade);
        // (the footprint: a small circle on the grid, seen as the grid is: its two axes projected, the circle from them)
        const rr = footR, ex = proj.xyz ? proj.xyz(s.pos[0] + rr, s.pos[1], z0) : proj([s.pos[0] + rr, s.pos[1], z0]), ey = proj.xyz ? proj.xyz(s.pos[0], s.pos[1] + rr, z0) : proj([s.pos[0], s.pos[1] + rr, z0]);
        if (ex && ey && fine) fine.push((cx) => drawFooting(cx, { x: foot.x, y: foot.y, ex: [ex.x - foot.x, ex.y - foot.y], ey: [ey.x - foot.x, ey.y - foot.y] }, [1], sc, Math.min(1, fade * 2)));
        else if (ex && ey) for (let i = 0; i < 8; i++) { const c0 = COS8[i], s0 = SIN8[i]; addPx(R, foot.x + (ex.x - foot.x) * c0 + (ey.x - foot.x) * s0, foot.y + (ex.y - foot.y) * c0 + (ey.y - foot.y) * s0, sc, Math.min(1, fade * 2)); }
      }
    }
    // the settled mark's own reach, from its own radius (the footprint mark is drawn without a stem; it follows this, not the stem's)
    const markA = s.inhabited && marker !== 'off' && markR > 0 ? stemRadiusFade(Math.hypot(s.pos[0] - v.center[0], s.pos[1] - v.center[1], s.pos[2] - z0), markR) : 0;
    if (markA > 0.02 && marker === 'foot') footR = Math.max(0.2, cam.dist * 0.016);
    todo.push({ s, q, k, c, stemmed, footR, isJ, markA });
  }
  for (const { s, q, k, c, footR, isJ, markA } of todo) {
    // (fainter the farther from the camera, so the near ones read; settled ones bigger while close in)
    const depth = s.exempt || s === sel || isJ ? 1 : Math.max(0.3, Math.min(1, (1.8 * cam.dist) / q.z));
    // (its size: a world radius in ly, in perspective: grows near, shrinks far; a speck (a dimmer one-pixel dot) rather than gone; galview.js systemRadius, screenRadius)
    const keep = s.exempt || s === sel || isJ;
    if (realV) {
      // (the realistic view: a glint in the star's own color, its flare a pixel shorter far off; no rings)
      const g = starLook(s, q.z), sc = screenRadius(systemRadius(s, true, g, popK), q.z, sizeK), a = Math.min(1, k * 1.15 * depth) * g.a * (keep ? 1 : sc.dim);
      g.rad = s.rpx = sc.r;
      if (s.mcolor) g.c = s.mcolor; // (a map mode's color for it)
      for (const [dx, dy, f] of lookPixels(g)) addPx(R, q.x + dx, q.y + dy, g.c, a * f);
      if (R.smooth) { const au = auraOf(g.letter, sc.r, true); R.gpu.star(q.x, q.y, -1, g.c, a, au.sigma, au.a); } // (the card's: a soft glow round the glint, none of its own core)
      continue;
    }
    const sc = screenRadius(systemRadius(s, false, null, popK), q.z, sizeK);
    s.rpx = sc.r;
    const sa = Math.min(1, k * 1.15 * depth) * (keep ? 1 : sc.dim);
    if (R.smooth) { const au = auraOf(s.cls, sc.r); R.gpu.star(q.x, q.y, sc.r, c, sa, au.sigma, au.a); } // (the card's: at its exact place, its aura round it)
    else addDisc(R, q.x, q.y, c, sa, sc.r);
    // a settled system: a ring of its faction's color turning round it (close enough in, and within its radius of the grid's center, to tell them apart)
    // (how, is the player's setting: galview.js MARKERS)
    if (markA > 0.02) {
      const fc = FACTION_RING[s.faction] || [200, 200, 200], al = k * depth * markA;
      let foot = null;
      if (footR > 0) { const f0 = (proj.xyz ? proj.xyz(s.pos[0], s.pos[1], z0) : proj([s.pos[0], s.pos[1], z0])), ex = proj([s.pos[0] + footR, s.pos[1], z0]), ey = proj([s.pos[0], s.pos[1] + footR, z0]); if (f0 && ex && ey) foot = { x: f0.x, y: f0.y, ex: [ex.x - f0.x, ex.y - f0.y], ey: [ey.x - f0.x, ey.y - f0.y] }; }
      drawMarker(brush, marker, s, q, foot, fc, gal.t || 0, s.pos[0] % 7, al, marker === 'station' && s.station, markGrow(s.rpx)); // (the station looked for only for the glyph that shows it)
    }
  }
}
const FACTION_RING = { meridian: [120, 200, 255], lantern: [255, 205, 110], hale: [160, 240, 160], cobalt: [200, 150, 255] };
/** A whole number with commas between its thousands (as toLocaleString('en-US') writes it, far quicker). */
export const commas = (n) => { const s = String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ','); return n < -0.5 ? `-${s}` : s; };
const COS8 = Array.from({ length: 8 }, (_, i) => Math.cos((i / 8) * Math.PI * 2)), SIN8 = Array.from({ length: 8 }, (_, i) => Math.sin((i / 8) * Math.PI * 2));

/** The settled regions, zoomed out: discs of their faction's color, under the route and the names. */
export function drawMwRegions(ctx, gal, ui, proj) {
  const M = gal.mw, v = M.view, regA = smoothstep(90, 220, ui.cam.dist);
  M.regionsAt = [];
  if (regA <= 0) return;
  for (const r of M.marks) {
    if (r.kind !== 'region') continue;
    const q = proj(r.pos);
    if (!q) continue;
    const rr = (FOC * r.radius) / q.z, c = FACTION_RING[r.faction] || [200, 200, 200];
    if (rr < 1 || q.x + rr < 0 || q.x - rr > v.MW || q.y + rr < 14 || q.y - rr > v.H) continue;
    if (ctx.gpu && ctx.gpu.isGeoRec) ctx.gpu.ring(q.x, q.y, rr, 0.1 * regA, 0.5, c, 0.4 * regA); // (the card's: one instance, stage 3)
    else {
      ctx.fillStyle = css(c, 0.1 * regA); ctx.beginPath(); ctx.arc(q.x, q.y, rr, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = css(c, 0.4 * regA); ctx.lineWidth = 0.5; ctx.beginPath(); ctx.arc(q.x, q.y, rr, 0, Math.PI * 2); ctx.stroke();
    }
    M.regionsAt.push({ r, q, rr, c, a: regA });
  }
}

/**
 * The landmarks' names zoomed out: the settled regions' (over their discs, while there's room), and the arms', each
 * where one of its places is nearest the middle of the view. Their boxes go into `boxes`, clear of the stars' names.
 */
export function drawMwMarks(ctx, gal, ui, proj, boxes) {
  if (gal.show && gal.show.regionNames === false) return; // (the DISPLAY panel's region names switch)
  const M = gal.mw, v = M.view, dist = ui.cam.dist, free = (b) => !boxes.some((o) => b[0] < o[0] + o[2] && b[0] + b[2] > o[0] && b[1] < o[1] + o[3] && b[1] + b[3] > o[1]);
  for (const { r, q, rr, c, a } of M.regionsAt || []) {
    const name = r.name.toUpperCase(), tw = textWidth(name), b = [Math.round(q.x - tw / 2) - 1, Math.round(q.y - rr - 9), tw + 2, 7];
    if ((rr > 5 || dist > 1500) && b[1] > 20 && free(b)) { boxes.push(b); text(ctx, name, b[0] + 1, b[1] + 1, c, 0.85 * a); }
  }
  const armA = smoothstep(2500, 7000, dist);
  if (armA > 0) {
    // (each arm at the first of its places where its name fits, those a little out from the middle of the view first:
    // clear of the names round the pick, and spread round the disk zoomed far out)
    const ring = 0.3 * Math.min(v.MW, v.H);
    const places = new Map();
    for (const r of M.marks) {
      if (r.kind !== 'arm') continue;
      const q = proj(r.pos);
      if (!q || q.x < 20 || q.x > v.MW - 20 || q.y < 30 || q.y > v.H - 30) continue;
      if (!places.has(r.name)) places.set(r.name, []);
      places.get(r.name).push({ q, d: Math.hypot(q.x - v.cx, q.y - v.cy) });
    }
    for (const [name, list] of places) {
      const label = name.toUpperCase(), tw = textWidth(label);
      for (const { q } of list.sort((a, b) => Math.abs(a.d - ring) - Math.abs(b.d - ring))) {
        const b = [Math.round(q.x - tw / 2) - 1, Math.round(q.y) - 3, tw + 2, 7];
        if (!free(b)) continue;
        boxes.push(b);
        text(ctx, label, b[0] + 1, b[1] + 1, ARM_C, 0.8 * armA);
        break;
      }
    }
  }
}
/** A landmark star's name (Sol, Sagittarius A*) shows zoomed out, past where the stars' own names have gone. */
export const landmarkAlpha = (dist) => smoothstep(45, 60, dist);

// ───────── the galactic sectors (src/flight/sectors.js): their boundaries on the grid plane, and their names ─────────
const SECTOR_C = [110, 135, 190], SECTOR_NAME_C = [140, 165, 215];
/** How strong the sector boundaries are at a zoom (0..1): none zoomed right in (the grid's own lines are there), none once they crowd closer than a few units. */
export const sectorLineAlpha = (dist) => smoothstep(60, 400, dist) * smoothstep(3, 10, (FOC * SECTOR_LY) / Math.max(1, dist));
/** How strong the sector names are (0..1): from a few hundred ly out, while a sector is big enough on the screen to hold its name. */
export const sectorNameAlpha = (dist) => smoothstep(250, 900, dist) * smoothstep(22, 38, (FOC * SECTOR_LY) / Math.max(1, dist));
/**
 * The sectors' boundaries: the planes between them cut by the grid plane (z0), as lines every SECTOR_LY, each segment
 * fading toward the edge of what's drawn and with the zoom. Strokes into ctx as the grid's are (the card's recorder
 * takes them as well as the context), a few strokes by strength. No more than 40 lines either way of the view's center.
 */
export function drawMwSectors(ctx, v, z0, proj, near = 0.3) {
  const A = 0.3 * sectorLineAlpha(v.dist);
  if (A <= 0.01) return;
  const scale = (ctx.getTransform && ctx.getTransform().a) || 1, S = SECTOR_LY, cx = v.center[0], cy = v.center[1], C = v.C, f = v.f, m = 10;
  const ext = Math.min(40 * S, 100000, Math.max(5 * S, 2.75 * v.dist)), n0 = Math.round((cx - ext) / S - 0.5), n1 = Math.round((cx + ext) / S - 0.5), q0 = Math.round((cy - ext) / S - 0.5), q1 = Math.round((cy + ext) / S - 0.5);
  const buckets = new Map();
  for (let axis = 0; axis < 2; axis++) {
    for (let k = axis ? q0 : n0, kEnd = axis ? q1 : n1; k <= kEnd; k++) {
      const at = (k + 0.5) * S;
      let prev = null, pr = 0;
      for (let i = 0; i <= m; i++) {
        const w = (axis ? cx : cy) - ext + (2 * ext * i) / m, x = axis ? w : at, y = axis ? at : w;
        const z = (x - C[0]) * f[0] + (y - C[1]) * f[1] + (z0 - C[2]) * f[2], rr = Math.hypot(x - cx, y - cy);
        const pt = z >= near ? proj([x, y, z0]) : null;
        if (prev && pt) {
          const q8 = Math.round(A * (1 - smoothstep(0.6 * ext, ext, (rr + pr) / 2)) * 16);
          if (q8 > 0) { let path = buckets.get(q8); if (!path) buckets.set(q8, (path = [])); path.push(prev.x, prev.y, pt.x, pt.y); }
        }
        prev = pt; pr = rr;
      }
    }
  }
  ctx.save();
  for (const [q8, segs] of buckets) {
    ctx.strokeStyle = css(SECTOR_C, q8 / 16); ctx.lineWidth = Math.max(1 / scale, 0.5);
    ctx.beginPath();
    for (let i = 0; i < segs.length; i += 4) { ctx.moveTo(segs[i], segs[i + 1]); ctx.lineTo(segs[i + 2], segs[i + 3]); }
    ctx.stroke();
  }
  ctx.restore();
}
/**
 * The sectors' names, each at its sector's center on the grid plane, over the stars' and the landmarks' (their boxes in
 * `boxes`: a name that doesn't fit clear of them is left out). The sector the view is in first, then nearest the middle.
 * Boxes added go into `boxes`. Returns the names drawn.
 */
export function drawMwSectorNames(ctx, ui, v, z0, proj, boxes, max = 14) {
  const a = sectorNameAlpha(ui.cam.dist);
  if (a <= 0.02) return [];
  const S = SECTOR_LY, r = Math.min(30, Math.ceil((2 * ui.cam.dist) / S) + 1), here = sectorIndex([v.center[0], v.center[1], z0]);
  const free = (b) => !boxes.some((o) => b[0] < o[0] + o[2] && b[0] + b[2] > o[0] && b[1] < o[1] + o[3] && b[1] + b[3] > o[1]);
  const cand = [];
  for (let i = here[0] - r; i <= here[0] + r; i++) for (let j = here[1] - r; j <= here[1] + r; j++) {
    const idx = [i, j, here[2]], q = proj([i * S, j * S, z0]);
    if (!q || q.x < 6 || q.x > v.MW - 6 || q.y < 24 || q.y > v.H - 24) continue;
    cand.push({ idx, q, d: Math.hypot(q.x - v.cx, q.y - v.cy) });
  }
  cand.sort((p, o) => p.d - o.d);
  const out = [];
  for (const { idx, q } of cand) {
    if (out.length >= max) break;
    const name = sectorName(idx).toUpperCase(), tw = textWidth(name), b = [Math.round(q.x - tw / 2) - 1, Math.round(q.y) - 3, tw + 2, 7];
    if (b[0] < 2 || b[0] + b[2] > v.MW - 2 || !free(b)) continue; // (whole, inside the map's own area, clear of the names above)
    boxes.push(b); out.push(name);
    text(ctx, name, b[0] + 1, b[1] + 1, SECTOR_NAME_C, 0.75 * a);
  }
  return out;
}
