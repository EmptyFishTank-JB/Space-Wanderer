// Walking the ship, drawn. Behind everything the sky (or the ground, or the
// hangar), drawn by the same routine as the hull cameras for the walker's
// own heading; over it the ship's hull from where the walker stands, facing
// faces only, so from inside it shows only through the glass; over that the
// rooms in view, rasterized with their own textures (see textures.js): the
// room the walker is in, and whatever shows through an open door, a hatch, a
// grille or a skylight. People are drawn by the feeds' figure routine as
// sprites standing where the sim has them. Then a small HUD in the feeds'
// pixel font.
import { walkerAt, roomAt } from './crowd.js';
import { modelOf } from '../aliens/alien.js';
import { spriteOf, spriteBudget, viewFor, PPM as APPM, VIEWS } from '../aliens/sprite.js';
import { spriteSetOf, drawSpriteChar } from '../render/spritechar.js';
import { W, H, PPM, CEIL, rect, text, textWidth, mix, mul, css, setGrain } from '../render/gfx.js';
import { UW, UH } from '../render/ui.js';
import { gameLog } from '../flight/msglog.js';
import { layoutPanel, drawPanel, panelMaxW, widthFor, SKIN as PANEL_SKIN } from '../flight/msgpanel.js';
/** The message panel in the walk's colors: its amber prompts. */
const WALK_SKIN = { ...PANEL_SKIN, backA: 0.55, prompt: [240, 214, 150], info: [240, 214, 150], help: [200, 220, 210] };

const PW = () => W; // (the picture's width as it is now)
const FBH = H; // the picture's own height (its width, W, follows the screen; the UI layer has its own: UW × UH)
/** A shadow's texture: a round patch, every other pixel dark (half the pixels at its rim's edge). */
/**
 * What a function draws on the picture with fillStyle and fillRect alone (a fight's gun, src/ui/infiltrate.js), as pixel rectangles for the card (interior-gl.js rects): [x0, y0, x1, y1,
 * color word] at the render scale s, or null where it can't be told exactly (a scale that is not whole, a color not rgb(), any other call): the processor's way then. Exported for the tests.
 */
export function overRects(draw, s) {
  if (!Number.isInteger(s)) return null;
  const out = [];
  let col = null, bad = false;
  const g = {
    set fillStyle(v) { const m = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(String(v)); if (m) col = pack([+m[1], +m[2], +m[3]]); else { col = null; bad = true; } },
    fillRect(x, y, w, h) { if (col === null || ![x, y, w, h].every(Number.isInteger) || w < 0 || h < 0) { bad = true; return; } if (w && h) out.push([x * s, y * s, (x + w) * s, (y + h) * s, col]); },
  };
  try { draw(new Proxy(g, { get: (o, k) => (k in o ? o[k] : (bad = true, () => {})), set: (o, k, v) => { if (k === 'fillStyle') o.fillStyle = v; else bad = true; return true; } })); } catch { return null; }
  return bad ? null : out;
}

function shadowTexture() {
  const n = 16, data = new Uint32Array(n * n), dark = ((255 << 24) | (8 << 16) | (8 << 8) | 10) >>> 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2);
    if (r > 1) continue;
    if (r < 0.7 ? (x + y) % 2 === 0 : (x % 2 === 0 && y % 2 === 0)) data[y * n + x] = dark;
  }
  return { w: n, h: n, data, wrap: false };
}
/** Words to lines of at most n characters. */
function wrapText(s, n) {
  const out = [];
  let cur = '';
  for (const w of String(s).split(/\s+/)) {
    if (!w) continue;
    if (cur && (cur + ' ' + w).length > n) { out.push(cur); cur = ''; }
    cur = cur ? `${cur} ${w}` : w;
    while (cur.length > n) { out.push(cur.slice(0, n)); cur = cur.slice(n); }
  }
  if (cur) out.push(cur);
  return out;
}
import { BOLLARD } from './furniture.js';
import { drawSpaceScene, FOCAL, setLens } from '../render/celestial.js';
import { fovRad } from '../render/fov.js';
import { gfx } from '../render/graphics.js';
import { fogPass, aoPass, averageColor } from '../render/post.js';
import { drawSurfaceScene } from '../render/terrain.js';
import { renderShip } from '../render/hull3d.js';
import { travelerPose } from '../render/actor.js';
import { roomLight } from '../render/feed.js';
import { isShut } from '../render/shutters.js';
import { activityLabel } from '../ui/telemetry-model.js';
import { Raster, pack, InteriorRecord, plotFx } from './raster.js';
import { interiorCard } from './interior-gl.js';
import * as WalkCard from './walk-card.js';
import { walkCardReady, WALK_CARD } from './walk-card.js';
import { TextureStore, personSprite, BAND, FPPM, shortName } from './textures.js';
import { roomPoint, DOOR_W, DOOR_H } from './world.js';
import { clipAbove } from '../ships/build.js';
import { liftPanel } from './textures.js';

const ROLE_C = {
  hab: [79, 179, 191], life: [102, 181, 108], service: [140, 153, 163], passage: [93, 108, 116], power: [224, 160, 58], drive: [110, 114, 180],
  fuel: [91, 155, 224], thermal: [64, 66, 74], sensor: [150, 152, 158], science: [185, 138, 211], rover: [214, 172, 52], weapon: [178, 58, 72],
  utility: [168, 120, 62], shield: [102, 174, 240], security: [140, 80, 96],
};
const LIGHT = (() => { const l = [0.3, -0.4, 0.86]; const n = Math.hypot(...l); return l.map((v) => v / n); })();
const STEEL = [120, 124, 130], FRAME = [40, 42, 46], ARMOR = [62, 64, 70];
const lerp = (a, b, k) => a + (b - a) * k;
const lerp3 = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
const normalOf = (p) => { const u = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], v = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]]; const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...n) || 1; return n.map((q) => q / l); };
const flatShade = (pts, c, k = 1) => pack(mul(c, k * (0.55 + 0.45 * Math.abs(normalOf(pts).reduce((a, v, i) => a + v * LIGHT[i], 0)))));

const RIBBED = new Set(['passage', 'service', 'power', 'life', 'security', 'shield', 'sensor', 'dock']);
/** Ribs and ceiling lights for a room (into g.rails, drawn with the room's solids). */
function structureGeo(g, r) {
  const long = r.x[1] - r.x[0] >= r.y[1] - r.y[0] ? 0 : 1, span = long ? r.y : r.x, across = long ? r.x : r.y, top = r.z[1];
  const L = span[1] - span[0];
  if (L < 1.2) return;
  // what's open overhead: ladder wells and skylights
  const holes = [...r.shafts.map((sh) => [sh.x, sh.y]), ...r.bays.filter((b) => b.kind === 'well').map((b) => { const xs = b.glass.flat().map((q) => q[0]), ys = b.glass.flat().map((q) => q[1]); return [[Math.min(...xs), Math.max(...xs)], [Math.min(...ys), Math.max(...ys)]]; })];
  const overHole = (x0, x1, y0, y1) => holes.some(([hx, hy]) => x1 > hx[0] - 0.2 && x0 < hx[1] + 0.2 && y1 > hy[0] - 0.2 && y0 < hy[1] + 0.2);
  const box = (x, y, z, c, name, info, lit = false) => { for (const f of boxFaces(x, y, z)) g.rails.push({ pts: f, color: lit ? pack(c) : flatShade(f, c), name, info }); };
  const XY = (a, b) => (long ? [b, a] : [a, b]); // (along, across) to [x-range, y-range]
  // light panels: one every 2.4 m down the middle
  const mid = (across[0] + across[1]) / 2, n = Math.max(1, Math.floor(L / 2.4));
  for (let i = 0; i < n; i++) {
    const c = span[0] + (L * (i + 0.5)) / n, [xr, yr] = XY([c - 0.45, c + 0.45], [mid - 0.14, mid + 0.14]);
    if (overHole(xr[0], xr[1], yr[0], yr[1])) continue;
    box(xr, yr, [top - 0.05, top - 0.01], [214, 208, 186], 'Light panel', 'The ceiling\'s lights, dimmed at night ship\'s time.', true);
    box(XY([c - 0.5, c + 0.5], [mid - 0.18, mid + 0.18])[0], XY([c - 0.5, c + 0.5], [mid - 0.18, mid + 0.18])[1], [top - 0.02, top], [70, 72, 78], 'Light panel', 'The ceiling\'s lights.');
  }
  if (!RIBBED.has(r.role)) return;
  // the ribs: up the wall across from the back wall (its drawing is left clear), over the ceiling, every 1.6 m
  const walls = r.walls.filter((w) => w.side !== r.back && Math.abs(w.dir[long]) > 0.9);
  const k = Math.max(1, Math.round(L / 1.6));
  for (let i = 1; i < k; i++) {
    const c = span[0] + (L * i) / k;
    for (const w of walls) {
      const sv = (c - w.a[long]) * w.dir[long];
      if (r.openings[w.side].some((o) => sv > o.s0 - 0.2 && sv < o.s1 + 0.2)) continue;
      const p0 = [w.a[0] + w.dir[0] * (sv - 0.06), w.a[1] + w.dir[1] * (sv - 0.06)], p1 = [w.a[0] + w.dir[0] * (sv + 0.06) + w.n[0] * 0.07, w.a[1] + w.dir[1] * (sv + 0.06) + w.n[1] * 0.07];
      box([Math.min(p0[0], p1[0]), Math.max(p0[0], p1[0])], [Math.min(p0[1], p1[1]), Math.max(p0[1], p1[1])], [r.z[0], top], [96, 100, 106], 'Frame', 'One of the hull\'s frames, every 1.6 m.');
    }
    const [xr, yr] = XY([c - 0.06, c + 0.06], [across[0], across[1]]);
    if (!overHole(xr[0], xr[1], yr[0], yr[1])) box(xr, yr, [top - 0.1, top], [88, 92, 98], 'Frame', 'One of the hull\'s frames, every 1.6 m.');
  }
}
/** A square member from a to b, t thick: its four long faces. */
function memberFaces(a, b, t) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d) || 1, u = d.map((v) => v / L);
  const s1 = Math.abs(u[2]) < 0.9 ? [-u[1], u[0], 0] : [1, 0, 0], l1 = Math.hypot(...s1) || 1;
  const v1 = s1.map((v) => (v / l1) * (t / 2)), v2 = [u[1] * v1[2] - u[2] * v1[1], u[2] * v1[0] - u[0] * v1[2], u[0] * v1[1] - u[1] * v1[0]];
  const P = (p, s, q) => [p[0] + s * v1[0] + q * v2[0], p[1] + s * v1[1] + q * v2[1], p[2] + s * v1[2] + q * v2[2]];
  const sq = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  return sq.map(([s, q], i) => { const [s2, q2] = sq[(i + 1) % 4]; return [P(a, s, q), P(a, s2, q2), P(b, s2, q2), P(b, s, q)]; });
}
/**
 * The nose under a raked canopy (world.js's opening.nose: the hull part's sections from the forward wall to its tip):
 * a shelf at the glass's foot out to the tip and the canopy's frame: its arches and the edges of its roof and shoulders
 * (nothing on the centerline). Into g.solids.
 */
function noseGeo(g, nose, r, th) {
  const S = nose.sections, gz = nose.glassZ, yc = nose.y;
  if (S.length < 2) return;
  // a section's outline above the glass (the 'box' profile: a chamfered top), port to starboard
  const outline = (q) => { const ch = Math.min(0.8, (q.zt - q.zk) * 0.3), b = q.b, top = Math.max(gz + 0.02, q.zt), sh = Math.max(gz + 0.02, top - ch); return [[-b, gz], [-b, sh], [-0.75 * b, top], [0.75 * b, top], [b, sh], [b, gz]]; };
  const P = (q, [y, z]) => [q.x, yc + y, z];
  const SHELF = mul(th.trim, 0.9), FRAME = [58, 62, 68], name = 'The canopy', info = 'The raked canopy over the nose: its frame, and the shelf along its foot.';
  // the shelf, section to section, and its edge trim
  for (let i = 0; i < S.length - 1; i++) {
    const a = S[i], b = S[i + 1];
    const f = [[a.x, yc - a.b, gz], [b.x, yc - b.b, gz], [b.x, yc + b.b, gz], [a.x, yc + a.b, gz]];
    g.solids.push({ pts: f, color: flatShade(f, SHELF), name, info });
  }
  // the frame: an arch at the wall, one halfway out, and the tip
  const arches = [S[0], S[Math.floor((S.length - 1) / 2)], S[S.length - 1]].filter((q, i, A) => A.indexOf(q) === i);
  for (const q of arches) { const O = outline(q).map((p) => P(q, p)); for (let k = 0; k < O.length - 1; k++) for (const f of memberFaces(O[k], O[k + 1], 0.06)) g.solids.push({ pts: f, color: flatShade(f, FRAME), name, info }); }
  // and fore and aft along it: the roof's edges, the shoulders, the sill at the glass's foot
  for (const k of [0, 1, 2, 3, 4, 5]) for (let i = 0; i < S.length - 1; i++) {
    const a = P(S[i], outline(S[i])[k]), b = P(S[i + 1], outline(S[i + 1])[k]);
    for (const f of memberFaces(a, b, k === 0 || k === 5 ? 0.08 : 0.045)) g.solids.push({ pts: f, color: flatShade(f, FRAME), name, info });
  }
  // (no rib down the centerline: it would run dead center through the view from the helm)
  void r;
}
function boxFaces(x, y, z) {
  const P = (i, j, k) => [x[i], y[j], z[k]];
  return [[P(0, 0, 0), P(1, 0, 0), P(1, 1, 0), P(0, 1, 0)], [P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1)], [P(0, 0, 0), P(1, 0, 0), P(1, 0, 1), P(0, 0, 1)],
    [P(0, 1, 0), P(1, 1, 0), P(1, 1, 1), P(0, 1, 1)], [P(0, 0, 0), P(0, 1, 0), P(0, 1, 1), P(0, 0, 1)], [P(1, 0, 0), P(1, 1, 0), P(1, 1, 1), P(1, 0, 1)]];
}
/** A band of a ball between two rings ([z, radius]), n sides. */
function ringBand(cx, cy, [z0, r0], [z1, r1], n) {
  const at = (z, r, i) => [cx + r * Math.cos((i / n) * Math.PI * 2), cy + r * Math.sin((i / n) * Math.PI * 2), z];
  return Array.from({ length: n }, (_, i) => [at(z0, r0, i), at(z0, r0, i + 1), at(z1, r1, i + 1), at(z1, r1, i)]);
}
function cylFaces(cx, cy, r, z, n = 14) {
  const ring = (zz) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos((i / n) * Math.PI * 2), cy + r * Math.sin((i / n) * Math.PI * 2), zz]);
  const A = ring(z[0]), B = ring(z[1]);
  const out = [];
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; out.push([A[i], A[j], B[j], B[i]]); }
  out.push(B.slice().reverse());
  return out;
}

/** The glass of a window, as the strip of hull it lies on: is this point on it? */
function onGlass(quads, p, tol = 0.34) {
  for (const q of quads) {
    const xa = q[0][0], xb = q[3][0];
    if (p[0] < Math.min(xa, xb) - 0.02 || p[0] > Math.max(xa, xb) + 0.02) continue;
    const t = Math.abs(xb - xa) < 1e-6 ? 0 : (p[0] - xa) / (xb - xa);
    const a = lerp3(q[0], q[3], t), b = lerp3(q[1], q[2], t);
    const dy = b[1] - a[1], dz = b[2] - a[2], L2 = dy * dy + dz * dz || 1;
    const s = Math.max(0, Math.min(1, ((p[1] - a[1]) * dy + (p[2] - a[2]) * dz) / L2));
    if (Math.hypot(p[1] - (a[1] + dy * s), p[2] - (a[2] + dz * s)) < tol) return true;
  }
  return false;
}

/** Interval [a, b] with the given intervals taken out. */
function subtract(a, b, cuts) {
  let segs = [[a, b]];
  for (const [c0, c1] of cuts) segs = segs.flatMap(([s0, s1]) => (c1 <= s0 || c0 >= s1 ? [[s0, s1]] : [[s0, Math.max(s0, c0)], [Math.min(s1, c1), s1]].filter(([u, v]) => v - u > 0.01)));
  return segs;
}

/** The walk's interior laid over the view outside inside the card's frame (compose, below); ?cover=0 off: drawn on the canvas after it, as before (the comparison tools flip `on`). */
export const COVER = { on: !(typeof location !== 'undefined' && /[?&]cover=0\b/.test(location.search || '')) };
/** The interior drawn by the card itself where the cover is handed to the card's frame (src/walk/interior-gl.js); ?interior=0 (or INTERIOR.on = false) gives the processor's raster laid as a canvas. */
export const INTERIOR = { on: !(typeof location !== 'undefined' && /[?&]interior=0\b/.test(location.search || '')) };

export class WalkView {
  constructor(world, data) {
    this.world = world;
    this.data = data;
    this.raster = new Raster();
    this.tex = new TextureStore(world, data);
    this.layer = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
    this.img = new ImageData(this.raster.bytes, W, H);
    this.geo = new Map(); // room -> static geometry
    this.ductGeo = new Map();
    this.shutters = new Map(); // window id -> 0 open .. 1 closed (animated)
    this.windowIds = [...new Set(Object.values(world.rooms).flatMap((r) => [...r.bays.map((b) => b.win), ...['x0', 'x1', 'y0', 'y1'].flatMap((s) => r.openings[s].filter((o) => o.win).map((o) => o.win.id))]))];
    this.look = null;
    this.mapOn = false;
    this.helpUntil = 0;
  }

  /** A room's deck, by name (the lift car is on whichever deck it's at, or between them). */
  deckName(r) {
    if (r.car) return r.car.dockDeck ? `${this.world.decks[r.car.dockDeck].name} (in the lift)` : 'In the lift';
    return this.world.decks[r.deck] ? this.world.decks[r.deck].name : '';
  }

  // ───────── static geometry, built once per room ─────────
  roomGeo(r) {
    let g = this.geo.get(r.id);
    if (g) return g;
    g = { bays: [], solids: [], ladders: [], lifts: [], winPlates: [] };
    const th = this.tex.theme(r);
    // bays and skylight wells: the hull's own section, the glass left open (or plated when the shutters close)
    for (const b of r.bays) {
      const wallY = b.kind === 'bay' ? (b.side > 0 ? r.y[1] : r.y[0]) : null, zc = r.z[1];
      const P = (x, [y, z]) => [x, y, z];
      const onOpening = (p, q) => (b.kind === 'bay' ? Math.abs(p[1] - wallY) < 0.03 && Math.abs(q[1] - wallY) < 0.03 : Math.abs(p[2] - zc) < 0.03 && Math.abs(q[2] - zc) < 0.03);
      const zs = b.glass.flat().map((q) => q[2]), gys = b.glass.flat().map((q) => q[1]);
      const gz = [Math.min(...zs), Math.max(...zs)], gy = [Math.min(...gys), Math.max(...gys)];
      // the order the shutters cover the glass in: down from the top of a bay, across a skylight
      const rank = (c) => (b.kind === 'well' ? (c[1] - gy[0]) / Math.max(0.1, gy[1] - gy[0]) : (gz[1] - c[2]) / Math.max(0.1, gz[1] - gz[0]));
      const S0 = b.slices;
      for (let i = 0; i < S0.length - 1; i++) {
        const A = S0[i], B = S0[i + 1];
        if (A.poly.length !== B.poly.length) continue;
        for (let k = 0; k < A.poly.length; k++) {
          const k2 = (k + 1) % A.poly.length;
          const a = P(A.x, A.poly[k]), bb = P(A.x, A.poly[k2]), c = P(B.x, B.poly[k2]), d = P(B.x, B.poly[k]);
          if (onOpening(a, bb)) continue;
          const n = Math.max(1, Math.ceil(Math.hypot(bb[1] - a[1], bb[2] - a[2]) / 0.3));
          for (let j = 0; j < n; j++) {
            const p0 = lerp3(a, bb, j / n), p1 = lerp3(a, bb, (j + 1) / n), p2 = lerp3(d, c, (j + 1) / n), p3 = lerp3(d, c, j / n);
            const ctr = lerp3(lerp3(p0, p2, 0.5), lerp3(p1, p3, 0.5), 0.5);
            const glass = onGlass(b.glass, ctr);
            const pts = [p0, p1, p2, p3];
            g.bays.push({ pts, glass, win: b.win, zf: glass ? Math.min(0.999, rank(ctr)) : 0, color: flatShade(pts, mul(th.trim, 1.15)), name: b.name, info: b.info });
          }
        }
      }
      for (const Q of [S0[0], S0[S0.length - 1]]) {
        const pts = Q.poly.map((p) => P(Q.x, p));
        g.bays.push({ pts, glass: false, color: flatShade(pts, mul(th.trim, 1.05)), name: b.name, info: b.info });
      }
    }
    // the plate for a window set in a wall, or a canopy, when its shutters close
    for (const side of ['x0', 'x1', 'y0', 'y1']) {
      const w = r.walls.find((q) => q.side === side);
      for (const o of r.openings[side]) {
        if (o.kind !== 'window' && o.kind !== 'canopy') continue;
        const at = (s, z) => [w.a[0] + w.dir[0] * s + w.n[0] * 0.03, w.a[1] + w.dir[1] * s + w.n[1] * 0.03, r.z[0] + z];
        g.winPlates.push({ id: o.win.id, at, o, name: o.win.name, info: o.win.info });
      }
    }
    // a raked canopy's nose beyond the forward wall: the shelf along its floor and the frame of
    // its glass, following the hull's own sections (so from the helm it's the nose you see from outside)
    for (const o of r.openings.x1) if (o.kind === 'canopy' && o.nose) noseGeo(g, o.nose, r, th);
    // pony walls and rails, machinery
    for (const s of r.solids) {
      if (s.kind === 'pony' || s.kind === 'rail') { for (const f of boxFaces(s.x, s.y, s.z)) g.solids.push({ pts: f, color: flatShade(f, s.color === 'trim' ? mul(th.trim, 1.1) : s.color), name: s.kind === 'pony' ? 'Pony wall and rail' : 'Rail', info: 'Keeps people off the glass of the window bay.' }); continue; }
      if (s.kind === 'bollard') {
        // plain colors: a post and a ball (a low-poly one) on it
        const col = mul(th.trim, 1.3), ball = [190, 150, 70], zb = s.z[0] + BOLLARD.h + BOLLARD.ball * 0.8, rows = [-0.9, -0.45, 0.2, 0.7, 1].map((k) => [zb + k * BOLLARD.ball, k >= 1 ? 0.001 : BOLLARD.ball * Math.sqrt(1 - k * k)]);
        for (const f of cylFaces(s.x, s.y, BOLLARD.r, [s.z[0], s.z[0] + BOLLARD.h], 8)) g.solids.push({ pts: f, color: flatShade(f, col), name: s.name, info: s.info });
        for (let i = 0; i < rows.length - 1; i++) for (const f of ringBand(s.x, s.y, rows[i], rows[i + 1], 8)) g.solids.push({ pts: f, color: flatShade(f, ball), name: s.name, info: s.info });
        continue;
      }
      const m = s.module, col = ROLE_C[m.role] || ROLE_C.service;
      const faces = [];
      if (m.shape === 'cyl-z') faces.push(...cylFaces(m.x, m.y, m.r, s.z));
      else if (m.shape === 'ring') {
        const zc = (s.z[0] + s.z[1]) / 2;
        faces.push(...cylFaces(m.x, m.y, m.r * 0.26, s.z, 10));
        for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2, R = m.r * 0.78; faces.push(...boxFaces([m.x + R * Math.cos(a) - 0.25, m.x + R * Math.cos(a) + 0.25], [m.y + R * Math.sin(a) - 0.25, m.y + R * Math.sin(a) + 0.25], [zc - m.r * 0.18, zc + m.r * 0.18])); }
      } else if (m.shape === 'skiff' || m.shape === 'rover') {
        const mid = (q) => (q[0] + q[1]) / 2;
        faces.push(...boxFaces([m.x[0] + 0.4, m.x[1] - 0.3], [m.y[0] + 0.3, m.y[1] - 0.3], [m.z[0] + 0.7, m.z[1] - 0.4]));
        faces.push(...boxFaces([m.x[1] - 2.2, m.x[1] - 0.5], [mid(m.y) - 0.7, mid(m.y) + 0.7], [m.z[1] - 0.45, m.z[1]]));
        for (const wx of [m.x[0] + 0.9, mid(m.x), m.x[1] - 0.9]) for (const wy of [m.y[0], m.y[1] - 0.45]) faces.push(...boxFaces([wx - 0.55, wx + 0.55], [wy, wy + 0.45], [m.z[0], m.z[0] + 1.1]));
      } else faces.push(...boxFaces(s.x, s.y, s.z));
      for (const f of faces) g.solids.push({ pts: f, color: flatShade(f, col), name: s.name, info: s.info });
    }
    // ladders in the room's wells, and the lift car's walls
    for (const sh of r.shafts) {
      const top = sh.stops && sh.stops[sh.stops.length - 1] === r.id && sh.kind === 'ladder';
      const clip = (b) => ({ ...b, z: [Math.max(b.z[0], r.z[0] - 1.5), Math.min(b.z[1], top ? r.z[0] + 1.0 : r.z[1] + 1.5)] });
      for (const b of [...sh.parts.rails, ...sh.parts.rungs]) if (b.z[1] > r.z[0] - 1.5 && b.z[0] < (top ? r.z[0] + 1.0 : r.z[1] + 1.5)) for (const f of boxFaces(b.x, b.y, clip(b).z)) g.ladders.push({ pts: f, color: flatShade(f, STEEL), name: sh.name, info: sh.info });
      for (const b of sh.parts.frames) if (b.z[1] > r.z[0] - 0.2 && b.z[0] < r.z[1] + 0.2) for (const f of boxFaces(b.x, b.y, b.z)) g.ladders.push({ pts: f, color: flatShade(f, [200, 160, 60], 0.8), name: sh.name, info: sh.info });
      if (sh.kind === 'lift' && sh.x[0] < r.x[1] && sh.x[1] > r.x[0] && sh.y[0] < r.y[1] && sh.y[1] > r.y[0]) g.lifts.push(sh); // a car standing in the room
    }
    // handrails along the passages' walls, and conduits up by the ceiling on the back wall
    g.rails = [];
    if (r.role === 'passage' && !r.car) {
      for (const w of r.walls) {
        if (w.len < 3) continue;
        const spans = subtract(0.15, w.len - 0.15, r.openings[w.side].map((o) => [o.s0 - 0.12, o.s1 + 0.12]));
        const at = (sv, off, z) => [w.a[0] + w.dir[0] * sv + w.n[0] * off, w.a[1] + w.dir[1] * sv + w.n[1] * off, r.z[0] + z];
        const railBox = (s0, s1, o0, o1, z0, z1, c) => {
          const pa = at(s0, o0, 0), pb = at(s1, o1, 0);
          for (const f of boxFaces([Math.min(pa[0], pb[0]), Math.max(pa[0], pb[0])], [Math.min(pa[1], pb[1]), Math.max(pa[1], pb[1])], [r.z[0] + z0, r.z[0] + z1])) g.rails.push({ pts: f, color: flatShade(f, c), name: 'Handrail', info: 'For when the gravity generator hiccups.' });
        };
        for (const [s0, s1] of spans) {
          if (s1 - s0 < 0.3) continue;
          railBox(s0, s1, 0.05, 0.09, 0.98, 1.02, [150, 156, 162]);
          for (let sv = s0 + 0.1; sv < s1; sv += 1.6) railBox(sv, sv + 0.03, 0, 0.06, 0.99, 1.01, [110, 114, 120]);
          if (w.side === r.back) { railBox(s0, s1, 0, 0.05, r.h - 0.22, r.h - 0.18, [120, 100, 70]); railBox(s0, s1, 0, 0.05, r.h - 0.32, r.h - 0.28, [80, 100, 120]); }
        }
      }
    }
    // the ship's structure, so a room reads as part of a hull: light panels down the ceiling's middle (clear of ladder wells
    // and skylights); in the working spaces, frame ribs up the wall across from the back wall and over the ceiling, clear
    // of every opening
    if (!r.car) structureGeo(g, r);
    // the enclosed spaces: cells behind bars, sealed enclosures behind glass, the vault's cage, washroom stalls
    g.spaces = [];
    for (const sp of r.spaces) {
      const P = (u, d, z) => roomPoint(r, u, d, z);
      const wallC = mul(th.wall, 0.92);
      const part = (u, d0, d1) => { const a = P(u - 0.04, d0, 0), b = P(u + 0.04, d1, 0); for (const f of boxFaces([Math.min(a[0], b[0]), Math.max(a[0], b[0])], [Math.min(a[1], b[1]), Math.max(a[1], b[1])], [r.z[0], r.z[1]])) g.spaces.push({ sp, pts: f, color: flatShade(f, wallC), part: 'wall' }); };
      part(sp.u[0], sp.d[0], sp.d[1]); part(sp.u[1], sp.d[0], sp.d[1]);
      // the front above the door, and either side of it
      const fd = sp.d[1];
      const front = (u0, u1, z0, z1, kind) => g.spaces.push({ sp, kind, pts: [P(u0, fd, z0), P(u1, fd, z0), P(u1, fd, z1), P(u0, fd, z1)], uv: [[0, (z1 - z0) * 32], [(u1 - u0) * 32, (z1 - z0) * 32], [(u1 - u0) * 32, 0], [0, 0]], part: 'front' });
      const doorTop = Math.min(DOOR_H, r.h - 0.2);
      const fk = sp.kind === 'cell' ? 'bars' : sp.kind === 'enclosure' ? 'glass' : sp.kind === 'vault' ? 'mesh' : 'solid';
      front(sp.u[0], sp.door.u[0], 0, r.h, fk); front(sp.door.u[1], sp.u[1], 0, r.h, fk); front(sp.door.u[0], sp.door.u[1], doorTop, r.h, fk);
      // frames: a sill, a head, posts at the door
      const beam = (u0, u1, z0, z1) => { const a = P(u0, fd - 0.05, 0), b = P(u1, fd + 0.05, 0); for (const f of boxFaces([Math.min(a[0], b[0]), Math.max(a[0], b[0])], [Math.min(a[1], b[1]), Math.max(a[1], b[1])], [r.z[0] + z0, r.z[0] + z1])) g.spaces.push({ sp, pts: f, color: flatShade(f, [70, 74, 80]), part: 'frame' }); };
      beam(sp.u[0], sp.u[1], doorTop, doorTop + 0.06); beam(sp.door.u[0] - 0.05, sp.door.u[0], 0, doorTop); beam(sp.door.u[1], sp.door.u[1] + 0.05, 0, doorTop);
      if (fk === 'bars') for (let u = sp.u[0] + 0.07; u < sp.u[1] - 0.04; u += 0.14) if (u < sp.door.u[0] - 0.03 || u > sp.door.u[1] + 0.03) { const a = P(u - 0.015, fd - 0.015, 0), b = P(u + 0.015, fd + 0.015, 0); for (const f of boxFaces([Math.min(a[0], b[0]), Math.max(a[0], b[0])], [Math.min(a[1], b[1]), Math.max(a[1], b[1])], [r.z[0], r.z[1]])) g.spaces.push({ sp, pts: f, color: flatShade(f, [150, 154, 160]), part: 'bar' }); }
      // what's inside
      const inBox = (u0, u1, d0, d1, z0, z1, c, name) => { const a = P(u0, d0, 0), b = P(u1, d1, 0); for (const f of boxFaces([Math.min(a[0], b[0]), Math.max(a[0], b[0])], [Math.min(a[1], b[1]), Math.max(a[1], b[1])], [r.z[0] + z0, r.z[0] + z1])) g.spaces.push({ sp, pts: f, color: flatShade(f, c), part: 'inside', name }); };
      if (sp.kind === 'cell') { inBox(sp.u[0] + 0.1, sp.u[1] - 0.6, 0.05, 0.8, 0, 0.42, [80, 76, 70], 'Bunk'); inBox(sp.u[0] + 0.12, sp.u[1] - 0.62, 0.08, 0.78, 0.42, 0.5, [190, 186, 176], 'Bunk'); inBox(sp.u[1] - 0.5, sp.u[1] - 0.12, 0.1, 0.55, 0, 0.45, [130, 132, 136], 'Toilet'); }
      if (sp.kind === 'enclosure') inBox(sp.u[0] + 0.05, sp.u[1] - 0.05, 0.05, sp.d[1] - 0.1, 0, 0.18, [70, 60, 44], 'Substrate');
      if (sp.kind === 'stall' && sp.id === 'toilet') inBox((sp.u[0] + sp.u[1]) / 2 - 0.22, (sp.u[0] + sp.u[1]) / 2 + 0.22, 0.05, 0.65, 0, 0.45, [200, 204, 206], 'Toilet');
      if (sp.kind === 'stall' && sp.id === 'shower') { inBox(sp.u[0] + 0.1, sp.u[1] - 0.1, 0.1, sp.d[1] - 0.1, 0, 0.06, [150, 170, 180], 'Shower tray'); inBox((sp.u[0] + sp.u[1]) / 2 - 0.08, (sp.u[0] + sp.u[1]) / 2 + 0.08, 0.02, 0.2, 2.0, 2.1, [180, 184, 190], 'Shower head'); }
    }
    // a ladder well's own walls, in the voids between the decks it joins
    g.wells = [];
    for (const sh of r.shafts) {
      if (sh.kind !== 'ladder' || !sh.stops) continue;
      const stops = sh.stops.map((id) => this.world.rooms[id]);
      const voids = subtract(sh.z[0], sh.z[1], stops.map((q) => q.z));
      for (const [za, zb] of voids) for (const [p, q] of [[[sh.x[0], sh.y[0]], [sh.x[1], sh.y[0]]], [[sh.x[1], sh.y[0]], [sh.x[1], sh.y[1]]], [[sh.x[1], sh.y[1]], [sh.x[0], sh.y[1]]], [[sh.x[0], sh.y[1]], [sh.x[0], sh.y[0]]]]) {
        g.wells.push({ pts: [[p[0], p[1], za], [q[0], q[1], za], [q[0], q[1], zb], [p[0], p[1], zb]], uv: [[0, (zb - za) * 32], [29, (zb - za) * 32], [29, 0], [0, 0]], name: sh.name, info: sh.info });
      }
    }
    this.geo.set(r.id, g);
    return g;
  }

  ductGeoOf(d) {
    let g = this.ductGeo.get(d.id);
    if (g) return g;
    g = { polys: [], grilles: [], rungs: [], fans: [] };
    const zf = d.floor, zt = d.top;
    for (const sg of d.segs) {
      const ax = sg.alongX ? 0 : 1;
      const lo = sg.box[ax === 0 ? 'x' : 'y'][0], hi = sg.box[ax === 0 ? 'x' : 'y'][1], cr = sg.box[ax === 0 ? 'y' : 'x'];
      const P = (a, c, z) => (ax === 0 ? [a, c, z] : [c, a, z]);
      const overl = (b) => b.x[0] < sg.box.x[1] - 0.01 && b.x[1] > sg.box.x[0] + 0.01 && b.y[0] < sg.box.y[1] - 0.01 && b.y[1] > sg.box.y[0] + 0.01;
      const along = (b) => [Math.max(lo, b[ax === 0 ? 'x' : 'y'][0]), Math.min(hi, b[ax === 0 ? 'x' : 'y'][1])];
      const others = d.segs.filter((q) => q !== sg && overl(q.box)).map((q) => q.box);
      const vents = d.vents.filter((v) => overl(v));
      const grFloor = d.grilles.filter((q) => q.where === 'ceiling' && overl(q)), grTop = d.grilles.filter((q) => q.where === 'floor' && overl(q));
      // the floor and roof of the run, with holes where a grille or a vent shaft is
      for (const [z, grs] of [[zf, grFloor], [zt, grTop]]) {
        const cuts = [...grs.map(along), ...vents.map(along)];
        for (const [a0, a1] of subtract(lo, hi, cuts)) g.polys.push({ pts: [P(a0, cr[0], z), P(a1, cr[0], z), P(a1, cr[1], z), P(a0, cr[1], z)], uv: [[a0 * 32, 0], [a1 * 32, 0], [a1 * 32, 29], [a0 * 32, 29]], shade: z === zf ? 0.62 : 0.45 });
        for (const q of grs) { const [a0, a1] = along(q); g.grilles.push({ pts: [P(a0, cr[0], z), P(a1, cr[0], z), P(a1, cr[1], z), P(a0, cr[1], z)], uv: [[a0 * 16, 0], [a1 * 16, 0], [a1 * 16, 14], [a0 * 16, 14]], room: q.room }); }
      }
      // the sides, open where another run joins
      for (const [ci, c] of [[0, cr[0]], [1, cr[1]]]) {
        const cuts = others.filter((b) => (ci === 0 ? b[ax === 0 ? 'y' : 'x'][0] < c - 0.05 : b[ax === 0 ? 'y' : 'x'][1] > c + 0.05)).map(along);
        for (const [a0, a1] of subtract(lo, hi, cuts)) g.polys.push({ pts: [P(a0, c, zf), P(a1, c, zf), P(a1, c, zt), P(a0, c, zt)], uv: [[a0 * 32, 29], [a1 * 32, 29], [a1 * 32, 0], [a0 * 32, 0]], shade: 0.52 });
      }
      // the ends, unless something carries on
      for (const a of [lo, hi]) {
        const open = [...others, ...vents].some((b) => { const r2 = b[ax === 0 ? 'x' : 'y']; return r2[0] <= a + 0.05 && r2[1] >= a - 0.05; });
        if (!open) {
          // a dead end: a fan in its housing, behind a grille, turning
          g.polys.push({ pts: [P(a, cr[0], zf), P(a, cr[1], zf), P(a, cr[1], zt), P(a, cr[0], zt)], uv: [[0, 32], [32, 32], [32, 0], [0, 0]], shade: 0.55, tex: 'fan' });
          const into = a === lo ? 1 : -1;
          g.fans.push({ c: P(a + into * 0.06, (cr[0] + cr[1]) / 2, (zf + zt) / 2), ax, into, r: (cr[1] - cr[0]) / 2 - 0.05, seed: g.fans.length, grille: [P(a + into * 0.1, cr[0], zf), P(a + into * 0.1, cr[1], zf), P(a + into * 0.1, cr[1], zt), P(a + into * 0.1, cr[0], zt)] });
        }
      }
    }
    // the vent shafts' walls between the duct levels, and their rungs
    for (const v of d.vents) {
      const levels = v.levels.map((id) => this.world.ducts.find((q) => q.id === id));
      // each face of the shaft, open only where a duct run comes in through it
      for (const [p, q] of [[[v.x[0], v.y[0]], [v.x[1], v.y[0]]], [[v.x[1], v.y[0]], [v.x[1], v.y[1]]], [[v.x[1], v.y[1]], [v.x[0], v.y[1]]], [[v.x[0], v.y[1]], [v.x[0], v.y[0]]]]) {
        const alongX = Math.abs(p[1] - q[1]) < 1e-6, line = alongX ? p[1] : p[0];
        const cuts = levels.filter((lv) => lv.segs.some((sg) => (alongX ? sg.box.y[0] < line - 0.01 && sg.box.y[1] > line + 0.01 && sg.box.x[0] < Math.max(p[0], q[0]) && sg.box.x[1] > Math.min(p[0], q[0]) : sg.box.x[0] < line - 0.01 && sg.box.x[1] > line + 0.01 && sg.box.y[0] < Math.max(p[1], q[1]) && sg.box.y[1] > Math.min(p[1], q[1])))).map((lv) => [lv.floor, lv.top]);
        for (const [z0, z1] of subtract(v.z[0], v.z[1], cuts)) g.polys.push({ pts: [[p[0], p[1], z0], [q[0], q[1], z0], [q[0], q[1], z1], [p[0], p[1], z1]], uv: [[0, (z1 - z0) * 32], [29, (z1 - z0) * 32], [29, 0], [0, 0]], shade: 0.42 });
      }
      for (const b of [...v.parts.rails, ...v.parts.rungs]) for (const f of boxFaces(b.x, b.y, b.z)) g.rungs.push({ pts: f, color: flatShade(f, STEEL, 0.8), name: v.name, info: v.info });
    }
    this.ductGeo.set(d.id, g);
    return g;
  }

  // ───────── per frame ─────────
  /** How lit a room is right now (0..1), and any tint. */
  light(state, r, t) {
    if (r.sim) return roomLight(state, r.id, t);
    if (this.world.mesh) return { L: (this.world.pose && this.world.pose.light) ?? 1, tint: null }; // a hull of its own: its own lights
    if (this.world.dark) {
      // a derelict: the emergency lights only, dim and red, and in some rooms failing, flickering out and back
      let h = 0;
      for (let i = 0; i < r.id.length; i++) h = (h * 31 + r.id.charCodeAt(i)) >>> 0;
      const bad = h % 3 === 0, out = bad && Math.sin(t * (2.3 + (h % 7)) + h) + Math.sin(t * 7.1 + h * 0.3) > 1.2;
      return { L: out ? 0.06 : 0.3 + (h % 5) * 0.02, tint: { c: [120, 20, 16], a: 0.16 } };
    }
    const p = state.ship.power;
    return { L: p.lightLevel ?? 1, tint: p.mode === 'limp' ? { c: [200, 30, 20], a: 0.28 } : null };
  }

  /** Doors open while someone is going through them, or because the walker opened them; hatch lids while someone climbs. */
  animate(state, walker, dt) {
    const tr = state.traveler, mv = tr.move, seg = mv && mv.segs[mv.i];
    const cycling = new Set();
    // (the sim's people open the doors they go through: only where they're aboard to be seen, not in the game)
    if (!this.noTraveler) {
      if (seg && seg.kind === 'hatch') cycling.add(seg.hatch);
      for (const p of (state.space && state.space.passengers) || []) { const s = p.path && p.path[p.seg]; if (s && s.kind === 'hatch') cycling.add(s.hatch); }
    }
    // and for the people of the place as they come to them (a step and a half off)
    const npcs = this.world.npcs || [], near = (d) => npcs.some((q) => q.at && Math.hypot(q.at[0] - d.at[0], q.at[1] - d.at[1]) < 1.5);
    for (const d of this.world.doors) {
      const want = (d.wantOpen && !d.locked) || (d.simHatch && cycling.has(d.simHatch)) || near(d) ? 1 : 0; // (a locked door opens only for whoever has the key)
      d.open += Math.sign(want - d.open) * Math.min(Math.abs(want - d.open), dt * 2.4);
    }
    for (const s of this.world.shafts) {
      const climbing = walker.move && walker.move.shaft === s;
      s.lidOpen = climbing || (s.hatches || []).some((h) => cycling.has(h));
    }
    for (const id of this.windowIds) {
      const want = isShut(state, id) ? 1 : 0, cur = this.shutters.get(id) ?? want;
      this.shutters.set(id, cur + Math.sign(want - cur) * Math.min(Math.abs(want - cur), dt * 0.7));
    }
  }

  /** The rooms to draw: where the walker is, and whatever shows through open doors, hatches and grilles. */
  visible(walker) {
    const W2 = this.world, set = new Set();
    const add = (id, depth) => {
      if (set.has(id) && depth > 0) return;
      set.add(id);
      if (depth >= 3) return;
      const r = W2.rooms[id];
      for (const d of r.doors) if (d.open > 0.02) add(d.a === id ? d.b : d.a, depth + 1);
      for (const s of r.shafts) if (s.lidOpen && s.stops) for (const o of s.stops) if (o !== id) set.add(o);
    };
    if (walker.mode === 'room' && walker.room) add(walker.room.id, 0);
    const m = walker.move;
    if (m && m.arrive.mode === 'room') add(m.arrive.room, 1);
    if (m && m.grille) add(m.grille.room, 1);
    const ducts = new Set();
    if (walker.mode === 'duct') ducts.add(walker.duct.id);
    if (m && m.arrive.mode === 'duct') ducts.add(m.arrive.duct);
    for (const id of ducts) {
      const d = W2.ducts.find((q) => q.id === id);
      for (const g of d.grilles) if (Math.hypot((g.x[0] + g.x[1]) / 2 - walker.x, (g.y[0] + g.y[1]) / 2 - walker.y) < 9) set.add(g.room);
    }
    return { rooms: [...set].map((id) => W2.rooms[id]), ducts: [...ducts].map((id) => W2.ducts.find((q) => q.id === id)) };
  }

  /**
   * A hull walked as it's built: every face of its shells, fittings and hull (each with its own texels), culled to the
   * view, the moving parts where they stand (the pressure door's leaves by the door's opening, the gantry along its
   * rails, the load clamps, the collar hatch, the pads, the capture prongs), the shutters when they're shut, each
   * instrument on its page, and a lamp at each control, amber at the one in reach. The world's pose (set by whoever
   * runs the hull: src/ui/pilot.js) says how things are: { state (the controls), light, sun (to the star, ship frame),
   * gear, scoop, near (the control in reach) }.
   */
  meshDraw(state, walker, tg, dt, t) {
    const R = this.raster, W8 = this.world, M = W8.mesh, pose = W8.pose || {}, st = pose.state || {}, fit = M.fit || ((q) => q), eye = fit(walker.eye);
    const A = W8.anim || (W8.anim = { crane: 0, clamp: 0, collar: 0, gear: 1, prongs: 0, shutter: st.shutters === 'CLOSED' ? 1 : 0 });
    const go = (k, to, rate) => { A[k] += Math.sign(to - A[k]) * Math.min(Math.abs(to - A[k]), dt * rate); };
    go('crane', { PARKED: 0, INBOARD: 0.5, OUTBOARD: 1 }[st.crane] ?? 0, 0.3);
    go('clamp', st.clamp === 'RELEASED' ? 1 : 0, 1.4);
    go('collar', st.outer === 'OPEN' ? 1 : 0, 0.7);
    go('gear', pose.gear === false ? 0 : 1, 0.5);
    go('prongs', pose.scoop ? 1 : 0, 0.8);
    go('shutter', st.shutters === 'CLOSED' ? 1 : 0, 1.45);
    const vector = pose.vector || 0;
    const hatch = W8.doors.find((d) => d.seal), hk = hatch ? hatch.open : 0, lt = M.leafTravel || [];
    const travel = M.crane ? M.crane.to - M.crane.from : 1;
    const GP = {
      leaf0: lt[0] ? { off: lt[0].map((v) => v * hk) } : null, leaf1: lt[1] ? { off: lt[1].map((v) => v * hk) } : null,
      crane: { off: [A.crane * travel, 0, 0] }, clampA: { off: [-0.22 * A.clamp, 0, 0] }, clampB: { off: [0.22 * A.clamp, 0, 0] },
      gear: A.gear < 1 ? { off: [0, 0, 0.86 * (1 - A.gear)] } : null, prongs: A.prongs > 0 ? { off: [0.6 * A.prongs, 0, 0] } : null,
      collar: A.collar > 0 && M.hinge ? { pivot: M.hinge, turn: -1.75 * A.collar } : null,
      driveP: M.groupPose ? M.groupPose('driveP', { vector, roll: pose.roll || 0, gear: A.gear > 0.5 }) : null,
      driveS: M.groupPose ? M.groupPose('driveS', { vector, roll: pose.roll || 0, gear: A.gear > 0.5 }) : null,
      // (the seals stand behind the leaves only while the door's latched; the shutters' slats rise out of the sill)
      seals: hk < 0.012 && st.inner !== 'OPEN' ? { off: [0, 0, 0] } : false,
      // (a pool's water, and what floats on it, ride the swell: the layout's own tide(), m)
      tide: M.tide ? { off: [0, 0, M.tide()] } : null,
    };
    const move = (p, g) => {
      if (!g) return p;
      if (g.off) return [p[0] + g.off[0], p[1] + g.off[1], p[2] + g.off[2]];
      if (g.pitch !== undefined) { const c = Math.cos(g.pitch), sn = Math.sin(g.pitch), dx = p[0] - g.pivot[0], dz = p[2] - g.pivot[2]; return [g.pivot[0] + dx * c - dz * sn, p[1], g.pivot[2] + dx * sn + dz * c]; }
      const c = Math.cos(g.turn), sn = Math.sin(g.turn), dx = p[0] - g.pivot[0], dy = p[1] - g.pivot[1]; return [g.pivot[0] + dx * c - dy * sn, g.pivot[1] + dx * sn + dy * c, p[2]];
    };
    const L = this.light(state, walker.room || Object.values(W8.rooms)[0], t).L, lit = 0.25 + 0.95 * L;
    const sun = pose.sun || [0.3, 0.4, 0.86];
    const f = R.f, rr = R.r, u = R.u, tanH = (W / 2) / FOCAL, tanV = (H / 2) / FOCAL;
    const shut = st.shutters === 'CLOSED', near = pose.near;
    const ids = new Map(), target = (p) => {
      let o = p.tgo;
      if (!o) o = p.tgo = { kind: 'thing', name: p.label || p.name || 'Hull', sub: p.room ? W8.rooms[p.room].name : p.hull ? 'Outside' : '', info: p.info || '' };
      let i = ids.get(o);
      if (i === undefined) { i = tg(o); ids.set(o, i); }
      return i;
    };
    void shut;
    for (const p of M.polys) {
      if (p.kind === 'glass') continue; // (the glass is clear: nothing between you and what's outside)
      const g = p.grp;
      let gp = null;
      if (g) {
        if (g.startsWith('lamp:')) { const [, id, col] = g.split(':'); if ((near === id) !== (col === 'amber')) continue; }
        if (g.startsWith('shutter:')) { if (A.shutter <= 0.001) continue; gp = { off: [0, 0, -(1 - A.shutter) * p.lift] }; }
        else if (GP[g] === false) continue;
        else gp = GP[g] || null;
      }
      if (p.page && st[p.page[0]] !== undefined ? st[p.page[0]] !== p.page[1] : p.page && !p.first) continue;
      // off the view, or turned away: skip it
      const mc = gp && p.amid ? fit(move(p.amid, gp)) : p.mid, vx = mc[0] - eye[0], vy = mc[1] - eye[1], vz = mc[2] - eye[2];
      const z = vx * f[0] + vy * f[1] + vz * f[2], rad = p.rad * 1.5;
      if (z < -rad) continue;
      const x = vx * rr[0] + vy * rr[1] + vz * rr[2], y = vx * u[0] + vy * u[1] + vz * u[2], zz = Math.max(z, 0);
      if (Math.abs(x) > zz * tanH + rad || Math.abs(y) > zz * tanV + rad) continue;
      let pts = p.pts, uv = p.uv;
      if (gp && p.apts) {
        pts = p.apts.map((q) => move(q, gp));
        if (p.cut !== undefined) { const c = clipAbove(pts, p.cut, uv); if (c.pts.length < 3) continue; pts = c.pts; uv = c.uv; }
        pts = pts.map(fit);
      }
      if (p.n && !(gp && (gp.turn || gp.pitch !== undefined))) { const q = pts[0]; if (p.n[0] * (eye[0] - q[0]) + p.n[1] * (eye[1] - q[1]) + p.n[2] * (eye[2] - q[2]) <= 0) continue; }
      // its light: the cabin's, or for the hull outside the glass, the star's; what glows lights itself
      const base = p.hull && g !== 'collar' ? 0.22 + 0.78 * Math.abs(p.ln[0] * sun[0] + p.ln[1] * sun[1] + p.ln[2] * sun[2]) : lit;
      const shade = p.glow ? p.sh * base * (1 - p.glow) + p.glow : p.sh * base;
      R.poly(pts, uv, { tex: p.tex, shade }, target(p));
    }
  }

  /** Where someone the sim has at (room, x) stands in 3D, walking toward the door they're about to go through. */
  placePerson(state, room, x, move, depth = 0.95) {
    depth = Math.max(0.4, depth);
    const W2 = this.world, r = W2.rooms[room];
    const seg = move && move.segs[move.i];
    if (seg && seg.kind === 'hatch') {
      const u = Math.max(0, Math.min(1, move.segT / seg.seconds));
      const shaft = W2.shafts.find((s) => (s.hatches || []).includes(seg.hatch));
      if (shaft) {
        const a = W2.rooms[seg.from], b = W2.rooms[seg.to];
        return { at: [(shaft.x[0] + shaft.x[1]) / 2, (shaft.y[0] + shaft.y[1]) / 2, lerp(a.z[0], b.z[0], u)], room: u < 0.5 ? seg.from : seg.to, climbing: true };
      }
      const ds = W2.doors.filter((d) => d.simHatch === seg.hatch);
      if (ds.length === 1) { const d = ds[0], s = d.a === seg.from ? 1 : -1; const k = (u - 0.5) * 1.4 * -s; return { at: [d.at[0] + d.n[0] * k, d.at[1] + d.n[1] * k, d.z], room: u < 0.5 ? seg.from : seg.to }; }
      if (ds.length === 2) {
        // a passage: out of one door, along, in at the other
        const [d0, d1] = ds[0].a === seg.from || ds[0].b === seg.from ? ds : [ds[1], ds[0]];
        return { at: [lerp(d0.at[0], d1.at[0], u), lerp(d0.at[1], d1.at[1], u), d0.z], room: d0.a === seg.from ? d0.b : d0.a };
      }
      const gh = this.data.nav.hatches[seg.hatch];
      void gh;
      return null; // a crawl through the plumbing duct: out of sight
    }
    if (!r) return null;
    let at = roomPoint(r, x, depth);
    // walking to a door that isn't in the back wall: the last stretch turns toward it
    const next = move && move.segs[move.i + 1];
    if (seg && seg.kind === 'walk' && next && next.kind === 'hatch') {
      const d = W2.doors.find((q) => q.simHatch === next.hatch && (q.a === room || q.b === room));
      const left = Math.abs(seg.x1 - x);
      if (d && left < 1.6) { const k = 1 - left / 1.6; at = [lerp(at[0], d.at[0], k), lerp(at[1], d.at[1], k), at[2]]; }
    }
    return { at, room };
  }

  render(ctx, m, walker) {
    const { state, data, view, t, tracker, dt } = m;
    // the render scale: a canvas wider than the picture (src/render/app.js) is drawn in its own pixels, the raster as
    // many more across the same view (its focal length with them), as the flight's is
    const cw = ctx && ctx.canvas && ctx.canvas.width, s = cw && cw > W ? Math.round((cw / W) * 2) / 2 : 1, rw = Math.round(W * s), rh = Math.round(H * s);
    if (this.raster.w !== rw || this.raster.h !== rh) {
      // the picture's width changed (the screen, or the SCREEN option), or the scale: a raster and a layer to match
      this.raster = new Raster(rw, rh, FOCAL * s, s);
      this.layer = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(rw, rh) : Object.assign(document.createElement('canvas'), { width: rw, height: rh });
      this.img = new ImageData(this.raster.bytes, rw, rh);
    }
    const R = this.raster;
    setLens(fovRad()); R.focal = FOCAL * s; // (the walk views' lens is the FIELD OF VIEW setting: the helm, walking and the rover's cab, as the flight's views are)
    // the interior on the card (src/walk/interior-gl.js): where the view outside takes a cover inside the card's frame, the triangles are written down, not filled (raster.js record mode)
    const cv0 = ctx && ctx.canvas, vent = walker.mode === 'duct' || (walker.move && walker.move.kind === 'vent');
    // (a fight's flashes and the ductwork too, with the walk's card work on (walk-card.js WALK_CARD.on): the flashes recorded beside the triangles (raster.js plotFx), the ductwork's
    // triangles like any room's; off, they keep the processor's raster as before)
    const IC = COVER.on && INTERIOR.on && m.outside && m.outside.cover && cv0 && cv0.width === R.w && cv0.height === R.h && ((!vent && !(this.fx && this.fx.length)) || WALK_CARD.on) ? interiorCard() : null;
    const rec = IC ? this.rec || (this.rec = new InteriorRecord()) : null;
    if (rec) rec.clear();
    R.rec = rec;
    this.cardStats = null; // (what the card's pass did this frame: the check tool's breakdown)
    const tWalk0 = performance.now();
    this.animate(state, walker, dt || 0);
    // (a built hull is drawn as its author leans it: the eye goes where it's drawn from too)
    const eye = this.world.mesh && this.world.mesh.fit ? this.world.mesh.fit(walker.eye) : walker.eye;
    R.begin({ at: eye, yaw: walker.yaw, pitch: walker.pitch });
    const meshW = this.world.mesh;
    const vis = meshW ? { rooms: Object.values(this.world.rooms), ducts: [] } : this.visible(walker);
    this.targets = [];
    const tg = (o) => { this.targets.push(o); return this.targets.length - 1; };
    const facing = (pts, n) => n[0] * (eye[0] - pts[0][0]) + n[1] * (eye[1] - pts[0][1]) + n[2] * (eye[2] - pts[0][2]) > 0;
    let outside = false;
    // a hull walked as it's built (src/ships/): its own faces, every one, and what's outside its glass
    if (meshW) { this.meshDraw(state, walker, tg, dt || 0, t); outside = true; }

    for (const r of meshW ? [] : vis.rooms) {
      if (r.car) this.geo.delete(r.id); // the lift car moves: its geometry is built fresh
      const g = this.roomGeo(r), L = this.light(state, r, t), lit = 0.12 + 0.88 * L.L;
      const roomT = tg({ kind: 'room', name: r.name, sub: this.deckName(r), info: r.info });
      const [x0, x1] = r.x, [y0, y1] = r.y, [z0, z1] = r.z;
      // floor and ceiling
      if (eye[2] > z0) { const tx = this.tex.floor(r); R.poly([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [[0, 0], [tx.w, 0], [tx.w, tx.h], [0, tx.h]], { tex: tx, shade: lit * 0.82 }, roomT); }
      if (eye[2] < z1) { const tx = this.tex.ceiling(r); R.poly([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [[0, 0], [tx.w, 0], [tx.w, tx.h], [0, tx.h]], { tex: tx, shade: lit * 0.66 }, roomT); }
      // hatch lids over the wells, shut unless someone is climbing
      for (const [list, z, dz] of [[r.openings.floor, z0, 0.01], [r.openings.ceil, z1, -0.01]]) for (const o of list) {
        if (o.kind === 'shaft' && !o.shaft.lidOpen) R.poly([[o.x[0], o.y[0], z + dz], [o.x[1], o.y[0], z + dz], [o.x[1], o.y[1], z + dz], [o.x[0], o.y[1], z + dz]], [[0, 0], [16, 0], [16, 16], [0, 16]], { tex: this.tex.shared.lid, shade: lit * 0.8 }, tg({ kind: 'hatch', name: `Hatch: ${o.shaft.name}`, sub: r.name, info: o.shaft.info }));
        if (o.kind === 'well' || o.kind === 'shaft') outside = outside || o.kind === 'well';
        if (o.kind === 'bayhatch') this.bayHatch(r, o, z, dz, lit, tg);
      }
      // walls
      for (const w of r.walls) {
        const n = [w.n[0], w.n[1], 0];
        const pts = [[w.a[0], w.a[1], z0], [w.b[0], w.b[1], z0], [w.b[0], w.b[1], z1], [w.a[0], w.a[1], z1]];
        if (!facing(pts, n)) continue;
        if (r.openings[w.side].some((o) => o.kind !== 'door')) outside = true;
        const sideShade = w.side === r.back ? 1 : Math.abs(w.n[0]) > 0.5 ? 0.9 : 0.84;
        if (w.side === r.back) {
          const b = this.tex.back(r, m);
          const bt = tg({ kind: 'back', room: r, picks: b.picks, name: r.name, sub: this.deckName(r), info: r.info, k: b.lenPx / w.len });
          R.poly(pts, [[0, BAND], [b.shell.w, BAND], [b.shell.w, 0], [0, 0]], { tex: b.shell, shade: lit }, bt);
        } else {
          const tx = this.tex.wall(r, w.side);
          R.poly(pts, [[0, BAND], [tx.w, BAND], [tx.w, 0], [0, 0]], { tex: tx, shade: lit * sideShade }, roomT);
        }
      }
      // window bays and skylight wells; the glass open, or plated as the shutters come down
      for (const p of g.bays) {
        if (p.glass) {
          const sh = this.shutters.get(p.win) ?? 0;
          if (sh <= 0.001 || p.zf > sh) { outside = true; continue; }
          R.poly(p.pts, null, { color: flatShade(p.pts, ARMOR, lit) }, tg({ kind: 'shutter', win: p.win, name: `${p.name}: shutters`, sub: r.name, info: 'Armored shutters over the glass.' }));
          continue;
        }
        R.poly(p.pts, null, { color: p.color }, roomT);
      }
      for (const wp of g.winPlates) {
        const sh = this.shutters.get(wp.id) ?? 0;
        if (sh < 0.999) outside = true;
        if (sh <= 0.001) continue;
        const o = wp.o, zt = o.z1, zb = o.z1 - (o.z1 - o.z0) * sh;
        R.poly([wp.at(o.s0, zb), wp.at(o.s1, zb), wp.at(o.s1, zt), wp.at(o.s0, zt)], [[0, (zt - zb) * 32], [(o.s1 - o.s0) * 32, (zt - zb) * 32], [(o.s1 - o.s0) * 32, 0], [0, 0]], { tex: this.tex.shared.armor, shade: lit }, tg({ kind: 'shutter', win: wp.id, name: `${wp.name}: shutters`, sub: r.name, info: 'Armored shutters over the glass.' }));
      }
      for (const p of [...g.solids, ...g.ladders, ...g.rails]) R.poly(p.pts, null, { color: p.color }, tg({ kind: 'thing', name: p.name, sub: r.name, info: p.info }));
      // the furniture: each piece a solid, a card or a table, faced with its own live drawing
      this.furniture(r, lit, m, tg);
      // the enclosed spaces, their doors sliding aside
      this.spaces(state, r, g, lit, tg);
      if (r.car) this.carInside(r, lit, tg);
      for (const p of g.wells) if (walker.move || p.pts.some((q) => Math.abs(q[2] - eye[2]) < 6)) R.poly(p.pts, p.uv, { tex: this.tex.shared.duct, shade: 0.4 * lit + 0.1 }, tg({ kind: 'thing', name: p.name, sub: 'Ladder well', info: p.info }));
      // the freight lift's car, its doors on every face
      for (const s of g.lifts) {
        const lt = tg({ kind: 'lift', name: s.name, sub: r.name, info: s.info });
        for (const [p, q] of [[[s.x[0], s.y[0]], [s.x[1], s.y[0]]], [[s.x[1], s.y[0]], [s.x[1], s.y[1]]], [[s.x[1], s.y[1]], [s.x[0], s.y[1]]], [[s.x[0], s.y[1]], [s.x[0], s.y[0]]]]) {
          R.poly([[q[0], q[1], z0], [p[0], p[1], z0], [p[0], p[1], z1], [q[0], q[1], z1]], [[0, BAND], [32, BAND], [32, 0], [0, 0]], { tex: this.tex.shared.lift, shade: lit * 0.9 }, lt);
        }
      }
    }
    // doors: frames and panels, once each
    const drawn = new Set();
    for (const r of meshW ? [] : vis.rooms) for (const d of r.doors) {
      if (drawn.has(d)) continue;
      drawn.add(d);
      const L = this.light(state, r, t), lit = 0.12 + 0.88 * L.L;
      const P = (u, v, z) => [d.at[0] + d.along[0] * u + d.n[0] * v, d.at[1] + d.along[1] * u + d.n[1] * v, d.z + z];
      const dep = d.gap / 2 + 0.07, hw = d.w / 2;
      const other = d.a === r.id ? d.b : d.a;
      const dt2 = tg(d.lift ? { kind: 'liftdoor', door: d, name: d.lift.name, sub: r.name, info: d.open > 0.5 ? 'Doors open.' : 'Doors shut.' } : { kind: 'door', door: d, name: `Door to ${this.world.rooms[other].name}`, sub: r.name, info: d.open > 0.5 ? 'Open.' : 'Shut.' });
      const box = (u0, u1, zz0, zz1) => { for (const f of boxFaces([0, 1], [0, 1], [0, 1])) { const pts = f.map(([a, b, c]) => P(a ? u1 : u0, b ? dep : -dep, c ? zz1 : zz0)); R.poly(pts, null, { color: flatShade(pts, [36, 38, 42], lit) }, dt2); } };
      const DH = this.world.doorH || DOOR_H;
      box(-hw - 0.09, -hw, 0, DH); box(hw, hw + 0.09, 0, DH); box(-hw - 0.09, hw + 0.09, DH, DH + 0.09);
      // a door with a lock: a lamp over it on both faces, red while it's locked, green once it isn't
      if (d.lock) for (const v of [-dep - 0.004, dep + 0.004]) R.poly([P(-0.14, v, DH + 0.015), P(0.14, v, DH + 0.015), P(0.14, v, DH + 0.075), P(-0.14, v, DH + 0.075)], null, { color: pack(d.locked ? [255, 60, 40] : [80, 240, 120]) }, dt2);
      // the threshold: deck plate across the wall's thickness, so there's no gap underfoot
      R.poly([P(-hw, -dep, 0.004), P(hw, -dep, 0.004), P(hw, dep, 0.004), P(-hw, dep, 0.004)], null, { color: pack(mul([70, 72, 78], lit)) }, dt2);
      if (d.lift) {
        // a lift: two leaves at the landing and two on the car, sliding apart
        const op = d.open;
        // the landing's own leaves here; the car's ride with the car (see carInside)
        if (op < 0.995) for (const v of [d.gap / 2 - 0.02]) for (const sgn of [-1, 1]) {
          // each leaf slides into the wall beside the opening; what's still in the doorway shows
          const c0 = sgn < 0 ? -hw : op * hw, c1 = sgn < 0 ? -op * hw : hw;
          if (c1 - c0 < 0.01) continue;
          R.poly([P(c0, v, 0), P(c1, v, 0), P(c1, v, DH), P(c0, v, DH)], [[0, 66], [(22 * (c1 - c0)) / hw, 66], [(22 * (c1 - c0)) / hw, 0], [0, 0]], { tex: this.tex.shared.half, shade: lit }, dt2);
        }
        continue;
      }
      if (d.open < 0.995) {
        const zb = d.open * DH, row = d.open * 66;
        R.poly([P(-hw, 0, zb), P(hw, 0, zb), P(hw, 0, DH), P(-hw, 0, DH)], [[0, 66], [30, 66], [30, row], [0, row]], { tex: this.tex.shared.door, shade: lit }, dt2);
      }
    }
    // the ductwork, when the walker is in it
    for (const d of vis.ducts) {
      const g = this.ductGeoOf(d);
      const dtg = tg({ kind: 'duct', name: d.name, sub: 'Ductwork', info: d.info });
      for (const p of g.polys) R.poly(p.pts, p.uv, { tex: p.tex === 'fan' ? this.tex.shared.fan : this.tex.shared.duct, shade: p.shade }, dtg);
      // the fans at the runs' dead ends, turning behind their grilles
      for (const f of g.fans) {
        const ft = tg({ kind: 'thing', name: 'Duct fan', sub: d.name, info: 'Keeps the air moving down this run. Behind a grille, and turning.' });
        const spin = t * 7 + f.seed;
        const pt = (rr, a) => (f.ax === 0 ? [f.c[0], f.c[1] + rr * Math.cos(a), f.c[2] + rr * Math.sin(a)] : [f.c[0] + rr * Math.cos(a), f.c[1], f.c[2] + rr * Math.sin(a)]);
        for (let i = 0; i < 5; i++) {
          const a0 = spin + (i / 5) * Math.PI * 2;
          const pts = [pt(0.05, a0), pt(f.r, a0 - 0.1), pt(f.r, a0 + 0.45), pt(0.06, a0 + 0.3)];
          R.poly(pts, null, { color: pack([96, 100, 108]) }, ft);
        }
        R.poly(f.grille, [[0, 14], [14, 14], [14, 0], [0, 0]], { tex: this.tex.shared.grille, shade: 0.8 }, ft);
      }
      for (const p of g.grilles) R.poly(p.pts, p.uv, { tex: this.tex.shared.grille, shade: 0.7 }, tg({ kind: 'grille', name: `Grille into the ${this.world.rooms[p.room].name}`, sub: d.name, info: 'E or Q to climb through.' }));
      for (const p of g.rungs) R.poly(p.pts, null, { color: p.color }, tg({ kind: 'thing', name: p.name, sub: 'Vent shaft', info: p.info }));
    }
    // people, where the sim has them
    this.drawPeople(state, data, t, tracker, m.pos, vis, walker, tg);
    // things standing in a site's rooms (src/walk/site.js), and the shots and blasts of a fight
    if (this.world.props) this.props(vis, state, t, tg);
    if (this.fx && this.fx.length) { const L = this.fxPrims(t); if (R.rec) R.rec.fx = L; else plotFx(R, L); } // (recorded: the card draws them after the triangles, or replay() plots them)

    if (vent) outside = false; // (in the ductwork nothing outside is drawn: black behind it, as below)
    // ── compose: what's outside, the hull, then the interior over both ──
    // (only when some of it can be seen: the interior covering every pixel, what's behind it is never drawn. A raster
    // smaller than the canvas leaves an edge uncovered: drawn then too)
    const tRec = performance.now();
    // (no glass in view, nothing outside to draw: the card draws the interior alone and ends the picture itself, its effects too (src/walk/walk-card.js), where it can; m.cardEnd false: something
    // is drawn on the picture after the view (a fight's gun), so the app's end does it after that)
    // (m.over: what is drawn on the picture after the view (a fight's gun): its rectangles drawn by the card over the interior, before the picture's end; elsewhere on ctx below)
    const rects = m.over && R.rec && !R.rec.cpuOnly && !outside ? overRects(m.over, s) : null;
    const here0 = R.rec && !R.rec.cpuOnly && (!m.over || rects) && !outside && m.cardEnd !== false && walkCardReady(ctx) ? this.interiorAlone(ctx, R, s, walker, state, t, rec, tRec - tWalk0, rects) : false;
    if (here0) { R.rec = null; this.outsideDrawn = false; this.outsideMs = 0; this.look = this.lookAt(); if (!m.noHud) this.hud(m.ui || ctx, m, walker); return; }
    if (R.rec && (R.rec.cpuOnly || !outside)) R.replay(); // (no glass in view, or a material the card does not draw: the same triangles filled here, the old way below)
    const cv = ctx && ctx.canvas, seen = !!R.rec || (cv && (cv.width > R.w || cv.height > R.h)) || R.seeThrough();
    this.outsideDrawn = false;
    this.outsideMs = 0; // (the view outside's own time this frame: the breakdown's, tools/bridge-card-check.mjs)
    const callOut = (...a) => { const t0 = performance.now(), r = m.outside(...a); this.outsideMs += performance.now() - t0; return r; };
    const look = [Math.cos(walker.pitch) * Math.cos(walker.yaw), Math.cos(walker.pitch) * Math.sin(walker.yaw), Math.sin(walker.pitch)];
    const hullOn = (g, hrec = null) => {
      if (!outside || this.world.noHull) return;
      const f = state.ship.flight, hs = m.hull || {};
      renderShip(g, { at: eye, look }, {
        rec: hrec,
        cull: true, walk: true, scale: s, focal0: FOCAL, heat: state.ship.thermal.heat, wear: state.ship.components.hull_plating.wear, landed: hs.landed ?? f.mode === 'landed', gearDown: hs.gearDown ?? ['landed', 'descent', 'ascent'].includes(f.mode),
        drive: hs.drive ?? (view.scene === 'hyperspace' ? 1 : Math.max(view.charging || 0, view.speed > 0.0005 ? 0.8 : 0)), lit: (state.ship.power.lightLevel ?? 1) > 0.2,
        shutFor: (part) => isShut(state, part.startsWith('win:') ? part.slice(4) : part.replace(/^hull:/, 'glass:')),
        roverOut: !!(state.ship.rover && state.ship.rover.out), roverX: 0,
      });
    };
    // what lies over the view: the interior (its AO and fog first), the room's tint, and caution strobes when the ship runs hot, as in the feeds
    const here = walker.room && walker.mode === 'room' ? this.light(state, walker.room, t) : null, heat = state.ship.thermal.heat;
    const over = (g) => {
      this.post(R, s);
      this.layer.getContext('2d').putImageData(this.img, 0, 0);
      // (at a render scale, in the canvas's own pixels: drawn untransformed)
      g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(this.layer, 0, 0);
      g.restore();
      if (here && here.tint) { g.fillStyle = css(here.tint.c, here.tint.a); g.fillRect(0, 0, W, H); }
      if (heat > 0.78 && Math.sin(t * (heat > 0.95 ? 9 : 5)) > 0.35) { g.fillStyle = heat > 0.95 ? 'rgba(255,40,30,0.16)' : 'rgba(255,160,30,0.11)'; g.fillRect(0, 0, W, H); }
    };
    if (walker.mode === 'duct' || (walker.move && walker.move.kind === 'vent')) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); over(ctx); }
    else if (R.rec) {
      // the interior on the card: the hull's triangles written down too, and the whole drawn by the card inside its frame (o.cover's card, render-post.js gpuTail) with its AO, fog and
      // tints; nothing of it filled or uploaded as a picture here. Where the card's frame does not take it, the triangles are filled here after all and laid as before
      this.outsideDrawn = true;
      hullOn(null, rec.hull);
      const tints = [];
      if (here && here.tint) tints.push([here.tint.c[0], here.tint.c[1], here.tint.c[2], here.tint.a]);
      if (heat > 0.78 && Math.sin(t * (heat > 0.95 ? 9 : 5)) > 0.35) tints.push(heat > 0.95 ? [255, 40, 30, 0.16] : [255, 160, 30, 0.11]);
      const st = (this.cardStats = { card: false, tris: rec.count, hull: rec.hull.length >> 2, recordMs: +(tRec - tWalk0).toFixed(3), ms: 0 });
      const cover = {
        width: cv.width, height: cv.height,
        card: () => {
          const tex = IC.draw(rec, { w: R.w, h: R.h, ao: gfx('ao') ? { focal: R.focal, scale: s } : null, fog: gfx('fog') === 'pixels', tints });
          Object.assign(st, { card: !!tex, ...IC.last });
          return tex ? { tex, passes: IC.last.passes, uploads: IC.last.sent } : null;
        },
      };
      if (!callOut(ctx, eye, R, false, cover)) {
        st.card = false; st.fallback = true;
        R.replay();
        const C = this.coverOf(cv.width, cv.height), g = C.ctx;
        g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); g.restore();
        g.setTransform(ctx.getTransform()); g.imageSmoothingEnabled = ctx.imageSmoothingEnabled;
        hullOn(g); over(g);
        g.setTransform(1, 0, 0, 1, 0, 0);
        ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(C.canvas, 0, 0); ctx.restore();
      }
    } else if (seen && m.outside && m.outside.cover && COVER.on && cv) {
      // a flight in progress, seen from aboard with the card's frame (the helm, a window): the hull and the interior drawn first, onto a clear canvas of the picture's size, and handed to
      // the view outside, so the card's frame lays them over it and runs the picture's own effects on the whole (src/flight/render-post.js gpuTail, o.cover); where it does not, they are
      // drawn on the canvas after it, as before (source-over is associative: the same picture either way)
      this.outsideDrawn = true;
      const C = this.coverOf(cv.width, cv.height), g = C.ctx;
      g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); g.restore();
      g.setTransform(ctx.getTransform()); g.imageSmoothingEnabled = ctx.imageSmoothingEnabled;
      hullOn(g); over(g);
      g.setTransform(1, 0, 0, 1, 0, 0);
      if (!callOut(ctx, eye, R, false, C.canvas)) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(C.canvas, 0, 0); ctx.restore(); }
    } else {
      if (seen) {
        this.outsideDrawn = true;
        // a flight in progress: the real system outside, seen from where the ship is
        if (m.outside) callOut(ctx, eye, R);
        else {
          // (the voyage's own sky, as fine as the rest of the view at a render scale: src/render/gfx.js GRAIN)
          const was = setGrain(s);
          try {
            if (view.scene === 'surface') drawSurfaceScene(ctx, { body: view.body, sys: view.sys, t, altitudeKm: view.altitudeKm, yaw: walker.yaw, pitch: walker.pitch, entryHeat: view.entryHeat, base: view.base, sky: view.sky });
            else drawSpaceScene(ctx, view, t, { yaw: walker.yaw, pitch: walker.pitch });
          } finally { setGrain(was); }
        }
        hullOn(ctx);
      } else if (m.outside && m.outside.unseen) m.outside.unseen(eye, R); // (none of it drawn: the storm out there goes on, heard through the hull)
      over(ctx);
    }
    if (m.over) m.over(ctx); // (a fight's gun, on the picture after the view: the app's end runs the effects on it after, or the flight's frame ended the picture already, as before)
    R.rec = null;
    this.look = this.lookAt();
    if (!m.noHud) this.hud(m.ui || ctx, m, walker);
  }

  /**
   * The interior alone on the card, nothing outside in view (src/walk/walk-card.js): its triangles (recorded) drawn by the card with its AO, fog and the room's tints (interior-gl.js), laid
   * on black, the picture's own effects after it, onto ctx; the film look reads the card's texture. False where the card would not: the caller fills the triangles on the processor.
   */
  interiorAlone(ctx, R, s, walker, state, t, rec, recordMs, rects = null) {
    const IC = interiorCard();
    if (!IC) return false;
    const here = walker.room && walker.mode === 'room' ? this.light(state, walker.room, t) : null, heat = state.ship.thermal.heat, tints = [];
    if (here && here.tint) tints.push([here.tint.c[0], here.tint.c[1], here.tint.c[2], here.tint.a]);
    if (heat > 0.78 && Math.sin(t * (heat > 0.95 ? 9 : 5)) > 0.35) tints.push(heat > 0.95 ? [255, 40, 30, 0.16] : [255, 160, 30, 0.11]);
    const st = (this.cardStats = { card: false, alone: true, tris: rec.count, hull: 0, recordMs: +recordMs.toFixed(3), ms: 0 });
    const tex = IC.draw(rec, { w: R.w, h: R.h, ao: gfx('ao') ? { focal: R.focal, scale: s } : null, fog: gfx('fog') === 'pixels', tints, rects });
    Object.assign(st, { card: !!tex, ...IC.last });
    if (!tex) return false;
    return WalkCard.interior(ctx, tex, R.w, R.h);
  }

  /**
   * Work the first frame here would do, as small steps to run ahead (src/ui/pilot/onfoot.js concoursePrefetch, in idle moments): each room's plating, floor and ceiling (the
   * texture store's own caches, as the frame asks for them), then each person's body and their standing figure from every side (alien.js modelOf, sprite.js spriteOf's cache).
   * The live back walls are drawn by the frame (they follow the game's state). Nothing drawn on the screen; the same textures and figures the frame would make.
   */
  prewarmSteps() {
    const steps = [];
    for (const r of Object.values(this.world.rooms)) {
      steps.push(() => {
        this.tex.floor(r); this.tex.ceiling(r);
        for (const w of r.walls) if (w.side !== r.back) this.tex.wall(r, w.side);
      });
    }
    for (const q of this.world.npcs || []) {
      const rec = q.person || q.alien;
      if (!rec || q.sprites) continue;
      for (let v = 0; v < VIEWS; v++) steps.push(() => { const m = modelOf(rec); spriteBudget(1); spriteOf(m, v, 0, 0); spriteBudget(0); });
    }
    return steps;
  }

  /** The canvas the hull and the interior are drawn on to lie over the view outside (the picture's size, clear where they leave it open): made again when the size changes. */
  coverOf(w, h) {
    const c = this.coverC;
    if (c && c.canvas.width === w && c.canvas.height === h) return c;
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    return (this.coverC = { canvas, ctx: canvas.getContext('2d') });
  }

  drawPeople(state, data, t, tracker, pos, vis, walker, tg) {
    const R = this.raster, inView = new Set(vis.rooms.map((r) => r.id));
    const camR = [-Math.sin(walker.yaw), Math.cos(walker.yaw)];
    // a shadow on the floor under each of them: a round, dithered patch (the raster has no blending, so every other pixel)
    const shadowTex = WalkView.shadow || (WalkView.shadow = shadowTexture());
    const shadow = (at, r) => R.poly([[at[0] - r, at[1] - r, at[2] + 0.012], [at[0] + r, at[1] - r, at[2] + 0.012], [at[0] + r, at[1] + r, at[2] + 0.012], [at[0] - r, at[1] + r, at[2] + 0.012]], [[0, 0], [16, 0], [16, 16], [0, 16]], { tex: shadowTex, shade: 1 }, null);
    const sprite = (at, k, info, privacy = false, axis = null) => {
      // a standing card, always turned to the eye; the figure flips to keep its heading along the room.
      // Someone lying down lies along the room instead, on the bunk against the back wall.
      const lying = k.pose === 'lie' && axis;
      let flip = false;
      if (axis && !lying) flip = axis[0] * camR[0] + axis[1] * camR[1] < 0;
      const tex = personSprite({ ...k, facing: flip ? -(k.facing || 1) : k.facing || 1 }, t, privacy);
      if (!lying) shadow(at, 0.3);
      const w = 1.0, h = 2.5, dir = lying ? axis : camR;
      const a = [at[0] - dir[0] * w, at[1] - dir[1] * w, at[2]], b = [at[0] + dir[0] * w, at[1] + dir[1] * w, at[2]];
      R.poly([a, b, [b[0], b[1], at[2] + h], [a[0], a[1], at[2] + h]], [[0, 80], [64, 80], [64, 0], [0, 0]], { tex, shade: 0.95 }, tg(info));
    };
    // where to stand at a station: just in front of whatever's there; where to lie: on top of it
    const standAt = (r, u) => {
      const it = r.items.find((q) => u >= q.u0 - 0.15 && u <= q.u1 + 0.15 && q.z0 < 1.1);
      return it ? Math.min(it.d + 0.32, (r.back[0] === 'x' ? r.x[1] - r.x[0] : r.y[1] - r.y[0]) - 0.3) : 0.75;
    };
    const lieOn = (r, u) => {
      const it = r.items.find((q) => u >= q.u0 - 0.2 && u <= q.u1 + 0.2 && /bunk|torpor|couch|medbed/.test(q.kind));
      return it ? roomPoint(r, u, it.d * 0.5, it.z1 - 0.12) : roomPoint(r, u, 0.5, 0.45);
    };
    // the traveler (in the voyage of old; the game has nobody of the sim's aboard: noTraveler)
    const tr = state.traveler, sims = !this.noTraveler;
    if (sims && pos && this.world.rooms[pos.room] && (inView.has(pos.room) || tr.move)) {
      const p = this.placePerson(state, pos.room, pos.x, tr.move, standAt(this.world.rooms[pos.room], pos.x));
      if (p && inView.has(p.room)) {
        const k = travelerPose(state, data, tracker, pos, t);
        if (k) {
          const r = this.world.rooms[p.room];
          const lying = k.pose === 'lie';
          const at = lying ? lieOn(r, pos.x) : p.at;
          sprite(at, k, { kind: 'person', name: 'The traveler', sub: r.name, info: activityLabel(tr.activity) }, !!k.privacy, r.axis);
        }
      }
    }
    // passengers, and anyone being walked to the brig
    for (const q of (sims && state.space && state.space.passengers) || []) {
      if (!inView.has(q.pos.room)) continue;
      const r = this.world.rooms[q.pos.room];
      const asleep = q.doing === 'asleep' && data.rooms[q.pos.room] && Math.abs(q.pos.x - data.rooms[q.pos.room].stations.bunk) < 0.3;
      const k = { pose: asleep ? 'lie' : q.moving ? 'walk' : 'stand', facing: 1, phase: q.pos.x * 3, fatigue: 0, yawn: 0, alpha: 1, outfit: q.look, skin: q.look.skin, hair: q.look.hair };
      sprite(asleep ? lieOn(r, q.pos.x) : roomPoint(r, q.pos.x, standAt(r, q.pos.x) + 0.35), k, { kind: 'person', name: q.name, sub: `Passenger · going to ${q.going}`, info: q.doing }, false, r.axis);
    }
    // a person: their picture for where you stand round them (front, sides, back, between), mid-stride if walking,
    // stooped under a ceiling too low for them
    spriteBudget(3); // (new pictures a frame: the rest wait a frame or two, on the nearest already drawn)
    const alienCard = (q, at, yaw, stride, info) => {
      // a character with a sprite set (q.sprites: its id, src/render/spritechar.js) is drawn from it, by the viewer's yaw and height; until the set has loaded, the old way
      const set = q.sprites && spriteSetOf(q.sprites);
      if (set) {
        const card = q.spriteState || (q.spriteState = {});
        shadow(at, 0.3);
        drawSpriteChar(R, set, { action: q.talk ? 'talk' : stride == null ? 'idle' : q.runs && set.has('run') ? 'run' : 'walk', t: t + (q.phase || 0), facing: yaw, at, eye: walker.eye, camR, state: card, tag: tg(info) });
        return;
      }
      const rec = q.person || q.alien, m = modelOf(rec), step = rec.height * 0.24;
      const room = this.world.rooms[q.room], head = room ? room.h - 0.12 : 9, waist = (m.anchors && m.anchors.waist) || rec.height * 0.5;
      const stoop = rec.height > head && head > waist + 0.2 ? Math.round(Math.acos(Math.min(1, (head - waist) / (rec.height - waist))) * 10) / 10 : 0;
      const spr = spriteOf(m, viewFor(yaw, [walker.eye[0] - at[0], walker.eye[1] - at[1]]), stride == null ? 0 : 1 + (Math.floor(stride / step) % 4), stoop);
      if (!spr) return; // (not drawn yet: next frame)
      const ppm = spr.ppm || APPM; // (a people drawn from its sheet has its own texels a meter)
      shadow(at, Math.max(0.22, Math.min(0.7, spr.w / ppm * 0.3)));
      // (a picture off a sheet can't stoop: under a ceiling too low for them, it's drawn a little shorter instead)
      const hw = spr.w / ppm / 2, hh = spr.ppm && room ? Math.min(spr.h / ppm, room.h - 0.06) : spr.h / ppm;
      const a = [at[0] - camR[0] * hw, at[1] - camR[1] * hw, at[2]], b = [at[0] + camR[0] * hw, at[1] + camR[1] * hw, at[2]];
      R.poly([a, b, [b[0], b[1], at[2] + hh], [a[0], a[1], at[2] + hh]], [[0, spr.h], [spr.w, spr.h], [spr.w, 0], [0, 0]], { tex: spr, shade: 0.95 }, tg(info));
    };
    // someone fallen: their picture laid flat on the floor along the way they faced
    const lying = (q, at, yaw, info) => {
      const rec = q.person || q.alien, m = modelOf(rec), f = [Math.cos(yaw), Math.sin(yaw)], s = [-f[1], f[0]];
      const spr = spriteOf(m, viewFor(yaw, [f[0], f[1]]), 0, 0);
      if (!spr) return;
      const hw = spr.w / (spr.ppm || APPM) / 2, hh = spr.h / (spr.ppm || APPM), z = at[2] + 0.06, o = [at[0] - f[0] * hh * 0.5, at[1] - f[1] * hh * 0.5];
      const a = [o[0] - s[0] * hw, o[1] - s[1] * hw, z], b = [o[0] + s[0] * hw, o[1] + s[1] * hw, z];
      R.poly([a, b, [b[0] + f[0] * hh, b[1] + f[1] * hh, z], [a[0] + f[0] * hh, a[1] + f[1] * hh, z]], [[0, spr.h], [spr.w, spr.h], [spr.w, 0], [0, 0]], { tex: spr, shade: 0.62 }, tg(info));
    };
    // the people of a place that isn't the ship: a station's concourse, standing about or walking its rooms
    if (this._roomsOf !== this.world) { this._roomsOf = this.world; this._roomList = Object.values(this.world.rooms); }
    const roomList = this._roomList;
    const npcs = this.world.npcs || [], toEye = (q) => Math.atan2(walker.eye[1] - q.at[1], walker.eye[0] - q.at[0]);
    // where everyone is this frame: walkers along their rounds, stopped while you talk to them (and picking up where
    // they left off after), everyone talked to turned to you
    for (const q of npcs) {
      if (!q.route) continue;
      if (q.talk && t >= q.talk.until) { q.phase -= q.talk.until - q.talk.start; q.talk = null; } // back to their rounds, from where they stopped
      const w = q.talk ? (q.talk.at || (q.talk.at = walkerAt(q, q.talk.start))) : walkerAt(q, t);
      q.w = q.talk ? { ...w, moving: false } : w;
      q.at = [w.x, w.y, 0]; q.room = roomAt(roomList, w.x, w.y) || q.room;
    }
    // nobody standing in anybody else: a walker that comes within a body's width of someone steps round them
    for (const q of npcs) {
      if (!q.route || !q.at) continue;
      for (const o of npcs) {
        if (o === q || !o.at) continue;
        const dx = q.at[0] - o.at[0], dy = q.at[1] - o.at[1], d = Math.hypot(dx, dy), need = 0.75;
        if (d >= need) continue;
        const k = (need - d) / (o.route ? 2 : 1), ux = d > 1e-3 ? dx / d : Math.cos(q.phase), uy = d > 1e-3 ? dy / d : Math.sin(q.phase);
        q.at = [q.at[0] + ux * k, q.at[1] + uy * k, 0];
      }
    }
    for (const q of npcs) {
      const talking = q.talk && t < q.talk.until;
      if (q.route) {
        const w = q.w;
        if (!inView.has(q.room) || !this.world.rooms[q.room]) continue;
        if (q.person || q.alien) { if (w.moving) q.yaw = Math.atan2(w.dir[1], w.dir[0]); alienCard(q, q.at, talking ? toEye(q) : q.yaw ?? Math.atan2(w.dir[1], w.dir[0]), w.moving ? w.stride : null, { kind: 'person', name: q.name, sub: q.sub, info: q.info, npc: q }); continue; }
        // turned the way they're going, as you see it
        const k = { pose: w.moving ? 'walk' : 'stand', facing: w.dir[0] * camR[0] + w.dir[1] * camR[1] >= 0 ? 1 : -1, phase: w.moving ? w.stride * 3 : q.phase, fatigue: 0, yawn: 0, alpha: 1, outfit: q.look, skin: q.look.skin, hair: q.look.hair };
        sprite(q.at, k, { kind: 'person', name: q.name, sub: q.sub, info: q.info, npc: q }, false, null);
        continue;
      }
      if (!inView.has(q.room)) continue;
      if (q.live && (q.person || q.alien)) {
        const info = { kind: 'person', name: q.name, sub: q.live.down ? (q.live.down === 'dead' ? 'Dead' : 'Out cold') : q.sub, info: q.info, npc: q };
        if (q.live.down) lying(q, q.at, q.yaw || 0, info);
        else alienCard(q, q.at, q.yaw ?? 0, q.live.moving ? q.live.stride : null, info);
        continue;
      }
      if (q.person || q.alien) {
        // standing: turned the way its room runs, as a human there would be (or as it was told to face)
        const ax = this.world.rooms[q.room].axis || [1, 0];
        // the specimen in stasis turns, slowly, to follow you while you're near; back again when you've gone
        if (q.role === 'specimen' && q.yaw != null) {
          if (q.rest == null) q.rest = q.yaw;
          const want = Math.hypot(walker.eye[0] - q.at[0], walker.eye[1] - q.at[1]) < 3.5 ? toEye(q) : q.rest, dt = Math.min(0.1, Math.max(0, t - (q.lastT ?? t)));
          q.lastT = t;
          const dd = ((want - q.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
          q.yaw += Math.max(-0.35 * dt, Math.min(0.35 * dt, dd));
        }
        alienCard(q, q.at, talking ? toEye(q) : q.yaw ?? Math.atan2(ax[1] * (q.facing || 1), ax[0] * (q.facing || 1)), null, { kind: 'person', name: q.name, sub: q.sub, info: q.info, npc: q });
        continue;
      }
      const k = { pose: 'stand', facing: q.facing || 1, phase: q.at[0], fatigue: 0, yawn: 0, alpha: 1, outfit: q.look, skin: q.look.skin, hair: q.look.hair };
      sprite(q.at, k, { kind: 'person', name: q.name, sub: q.sub, info: q.info, npc: q }, false, this.world.rooms[q.room].axis);
    }
    for (const q of (sims && state.space && state.space.prisoners) || []) {
      if (!q.pos || !inView.has(q.pos.room)) continue;
      if (q.state === 'held') {
        // in their cell: on the bunk, at the bars, pacing
        const r = this.world.rooms[q.pos.room], sp = r.spaces.find((x) => x.id === q.cell);
        if (!sp) continue;
        const lying = q.doing === 'asleep' || q.doing === 'lying on the bunk, awake';
        const um = (sp.u[0] + sp.u[1]) / 2 - 0.2, pace = q.doing === 'pacing the cell' ? Math.sin(t * 0.5 + sp.u[0]) * 0.5 : 0;
        const at = lying ? roomPoint(r, um, 0.42, 0.5) : roomPoint(r, um + pace, q.doing === 'at the bars' ? sp.d[1] - 0.3 : 1.1, q.doing === 'sitting on the bunk' ? 0.05 : 0);
        const k = { pose: lying ? 'lie' : q.doing === 'pacing the cell' ? 'walk' : q.doing === 'sitting on the bunk' ? 'sit_side' : 'stand', facing: Math.cos(t * 0.5 + sp.u[0]) > 0 ? 1 : -1, phase: t * 3, fatigue: 0, yawn: 0, alpha: 1, outfit: q.look, skin: q.look.skin, hair: q.look.hair };
        sprite(at, k, { kind: 'person', name: q.name, sub: `Prisoner · ${sp.name}`, info: q.doing }, false, r.axis);
        continue;
      }
      const r = this.world.rooms[q.pos.room];
      const k = { pose: q.moving ? 'walk' : 'stand', facing: q.dir || -1, phase: q.pos.x * 3, fatigue: 0, yawn: 0, alpha: 1, outfit: q.look, skin: q.look.skin, hair: q.look.hair, suited: q.state === 'at_lock' };
      sprite(roomPoint(r, q.pos.x, 1.1), k, { kind: 'person', name: q.name, sub: `Prisoner · pilot of a ${q.cls}`, info: q.doing }, false, r.axis);
    }
  }

  /** A site's things: the job's case, terminal or reactor housing, the keycard locker, the alarm panel, the caches (each a box, a lit band round it). */
  props(vis, state, t, tg) {
    const R = this.raster, inView = new Set(vis.rooms.map((r) => r.id));
    for (const p of this.world.props) {
      if (!inView.has(p.room) || p.gone) continue;
      const r = this.world.rooms[p.room], lit = 0.12 + 0.88 * this.light(state, r, t).L;
      const [sx, sy, sz] = p.size, x = [p.at[0] - sx / 2, p.at[0] + sx / 2], y = [p.at[1] - sy / 2, p.at[1] + sy / 2], z0 = r.z[0];
      const tag = tg({ kind: 'prop', prop: p, name: p.name, sub: r.name, info: p.info });
      for (const f of boxFaces(x, y, [z0, z0 + sz])) R.poly(f, null, { color: flatShade(f, p.color, lit) }, tag);
      // its lit band (a screen, the housing's glow, a cache's stencil)
      const glow = p.kind === 'reactor' ? [255, 150 + 60 * Math.sin(t * 3), 60] : p.kind === 'console' ? [255, 70, 50] : p.kind === 'terminal' ? [90, 220, 255] : p.kind === 'case' ? [255, 220, 120] : p.kind === 'locker' ? [120, 200, 255] : [200, 200, 160];
      const e = 0.006, b0 = z0 + sz * 0.72, b1 = z0 + sz * 0.8;
      for (const f of boxFaces([x[0] - e, x[1] + e], [y[0] - e, y[1] + e], [b0, b1]).slice(2)) R.poly(f, null, { color: pack(p.lit === false ? mul(glow, 0.3) : glow) }, tag);
    }
  }

  /**
   * The fight's flashes as primitives for the frame (raster.js plotFx: the processor plots them into its color against its depth; interior-gl.js draws the same list on the card):
   * tracers, blasts, grenades in the air, muzzle flashes. view.fx: [{ kind, ... }]. Each pixel as the old plot(x, y, z, c) took it: x and y truncated (| 0) and kept on the
   * picture, its test 1/z against the depth there.
   */
  fxPrims(t) {
    const R = this.raster, wpx = R.w, hpx = R.h, L = [];
    const plot = (x, y, z, c) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= wpx || y >= hpx) return; L.push({ k: 0, x, y, iz: 1 / z, c }); };
    const near = (p, q) => {
      // clip a segment to the eye's near side, in view space, and project its ends
      let a = R.view(p), b = R.view(q);
      if (a[2] < 0.06 && b[2] < 0.06) return null;
      if (a[2] < 0.06) { const k = (0.06 - a[2]) / (b[2] - a[2]); a = a.map((v, i) => v + (b[i] - v) * k); }
      if (b[2] < 0.06) { const k = (0.06 - b[2]) / (a[2] - b[2]); b = b.map((v, i) => v + (a[i] - v) * k); }
      const pr = (v) => ({ x: wpx / 2 + (R.focal * v[0]) / v[2], y: hpx / 2 - (R.focal * v[1]) / v[2], z: v[2] });
      return [pr(a), pr(b)];
    };
    for (const e of this.fx) {
      const age = t - e.t0;
      if (e.kind === 'tracer') {
        // a short bright streak running down the shot, there and gone in a tenth of a second
        const life = 0.1, u = age / life;
        if (u >= 1.3) continue;
        const Ln = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1], e.b[2] - e.a[2]) || 1, len = Math.min(0.45, 3 / Ln);
        const k1 = Math.min(1, u), k0 = Math.max(0, k1 - len), at = (k) => [e.a[0] + (e.b[0] - e.a[0]) * k, e.a[1] + (e.b[1] - e.a[1]) * k, e.a[2] + (e.b[2] - e.a[2]) * k];
        const seg = near(at(k0), at(k1));
        if (!seg) continue;
        const [A, B] = seg, n = Math.max(1, Math.ceil(Math.max(Math.abs(B.x - A.x), Math.abs(B.y - A.y))));
        const c = pack(e.color), c2 = pack(mul(e.color, 0.6));
        for (let i = 0; i <= n; i++) { const k = i / n, iz = 1 / A.z + (1 / B.z - 1 / A.z) * k; plot(A.x + (B.x - A.x) * k, A.y + (B.y - A.y) * k, 1 / iz, k > 0.5 ? c : c2); }
      } else if (e.kind === 'boom') {
        // a fireball of puffs, each its own depth (so a wall in front hides what's behind it): white, then orange, then smoke
        const life = e.big ? 1.8 : 1.0, u = age / life;
        if (u >= 1) continue;
        const R0 = e.big ? 3.2 : e.nade ? 1.2 : 1.6, emp = e.nade === 'emp', fl = e.nade === 'flash';
        for (let i = 0; i < 11; i++) {
          const h1 = Math.sin(i * 12.9898 + (e.seed || 0)) * 43758.5453, a1 = (h1 - Math.floor(h1)) * 6.283, h2 = Math.sin(i * 78.233 + 1.7) * 43758.5453, a2 = (h2 - Math.floor(h2)) - 0.5;
          const off = i ? R0 * 0.55 * Math.min(1, u * 4) : 0, c0 = [e.at[0] + Math.cos(a1) * off * Math.cos(a2), e.at[1] + Math.sin(a1) * off * Math.cos(a2), e.at[2] + Math.sin(a2) * off * 0.8 + u * 0.4];
          const p = R.project(c0);
          if (!p) continue;
          const pr = R0 * (i ? 0.45 : 0.6) * Math.min(1, 0.3 + u * 3) * (u > 0.6 ? 1 - (u - 0.6) * 1.6 : 1), rad = (R.focal * pr) / p.z;
          if (rad < 0.5) continue;
          const col = emp ? mix([200, 240, 255], [40, 90, 230], u) : fl ? mix([255, 255, 255], [200, 200, 190], u) : u < 0.15 ? [255, 250, 220] : u < 0.5 ? mix([255, 200, 90], [220, 80, 20], (u - 0.15) / 0.35) : mix([200, 70, 20], [60, 56, 54], (u - 0.5) / 0.5);
          // each puff a shade of its own, lit at its heart and darker at its rim, so the ball has some body
          const kb = 0.7 + 0.55 * (h2 - Math.floor(h2)), c1 = mul(col, kb), r2 = rad * rad;
          const ya = Math.max(0, Math.floor(p.y - rad)), yb = Math.min(hpx - 1, Math.ceil(p.y + rad)), xa = Math.max(0, Math.floor(p.x - rad)), xb = Math.min(wpx - 1, Math.ceil(p.x + rad));
          if (ya > yb || xa > xb) continue;
          L.push({ k: 1, xa, xb, ya, yb, px: p.x, py: p.y, r2, iz: 1 / p.z, c0: pack(mix(c1, [255, 255, 235], u < 0.35 ? 0.55 : 0.15)), c1: pack(c1), c2: pack(mul(c1, 0.62)) });
        }
      } else if (e.kind === 'nade') {
        // a grenade in the air: a dark lump, its light blinking
        const p = R.project(e.at);
        if (!p) continue;
        const rr = Math.max(1, Math.round((R.focal * 0.05) / p.z));
        for (let dy = -rr; dy <= rr; dy++) for (let dx = -rr; dx <= rr; dx++) if (dx * dx + dy * dy <= rr * rr) plot(p.x + dx, p.y + dy, p.z, pack([40, 44, 40]));
        if (Math.sin(t * 24) > 0) plot(p.x, p.y - rr, p.z * 0.99, pack([255, 70, 50]));
      } else if (e.kind === 'flash') {
        // a muzzle's flash: a small star at the end of a barrel
        const p = R.project(e.at);
        if (!p || age > 0.06) continue;
        const c = pack(e.color || [255, 230, 160]);
        for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0]]) plot(p.x + dx, p.y + dy, p.z, c);
      }
    }
    return L;
  }

  /** A room's furniture: solids, cut-out cards and tables, each faced with its live drawing. */
  furniture(r, lit, m, tg) {
    if (!r.items.length) return;
    const R = this.raster, b = this.tex.back(r, m);
    for (const it of r.items) {
      const ti = b.items[it.id];
      if (!ti) continue;
      const pick = b.picks.find((p) => p.id === `st:${r.id}:${it.station}`);
      const t2 = tg(pick ? { kind: 'station', name: pick.info().name, sub: pick.info().sub, lines: pick.info().lines } : { kind: 'thing', name: it.name || it.kind, sub: r.name });
      const P = (u, d, z) => roomPoint(r, u, d, z);
      const { u0, u1, z0, z1 } = ti, D = it.d;
      const uv = [[0, ti.tex.h], [ti.tex.w, ti.tex.h], [ti.tex.w, 0], [0, 0]];
      const topC = pack(mul(ti.top, lit * 0.95)), sideC = pack(mul(ti.side, lit * 0.72)), darker = pack(mul(ti.side, lit * 0.55));
      if (it.shape === 'card') {
        R.poly([P(u0, D * 0.5, z0), P(u1, D * 0.5, z0), P(u1, D * 0.5, z1), P(u0, D * 0.5, z1)], uv, { tex: ti.tex, shade: lit }, t2);
        continue;
      }
      if (it.shape === 'table') {
        // a top on legs, the drawing (and whatever stands on it) at the front edge
        const tt = Math.min(0.05, (z1 - z0) / 3);
        R.poly([P(u0, 0.04, z1), P(u1, 0.04, z1), P(u1, D, z1), P(u0, D, z1)], null, { color: topC }, t2);
        R.poly([P(u0, D, z1 - tt), P(u1, D, z1 - tt), P(u1, D, z1), P(u0, D, z1)], null, { color: sideC }, t2);
        for (const [uu, dd] of [[u0 + 0.04, 0.08], [u1 - 0.07, 0.08]]) for (const f of boxFaces([0, 1], [0, 1], [0, 1])) { const pts = f.map(([a, c, e]) => P(uu + a * 0.03, dd + c * 0.03, e ? z1 - tt : 0)); R.poly(pts, null, { color: darker }, t2); }
        R.poly([P(u0, D - 0.02, z0), P(u1, D - 0.02, z0), P(u1, D - 0.02, z1), P(u0, D - 0.02, z1)], uv, { tex: ti.tex, shade: lit }, t2);
        continue;
      }
      // a solid: the drawing on its face, its top and sides in the drawing's own colors
      R.poly([P(u0, D, z0), P(u1, D, z0), P(u1, D, z1), P(u0, D, z1)], uv, { tex: ti.tex, shade: lit }, t2);
      R.poly([P(u0, 0, z1), P(u1, 0, z1), P(u1, D, z1), P(u0, D, z1)], null, { color: topC }, t2);
      R.poly([P(u0, 0, z0), P(u0, D, z0), P(u0, D, z1), P(u0, 0, z1)], null, { color: sideC }, t2);
      R.poly([P(u1, 0, z0), P(u1, D, z0), P(u1, D, z1), P(u1, 0, z1)], null, { color: sideC }, t2);
      if (z0 > 0.05) R.poly([P(u0, 0, z0), P(u1, 0, z0), P(u1, D, z0), P(u0, D, z0)], null, { color: darker }, t2);
    }
  }

  /** Cells, enclosures, the vault, stalls: their walls, fronts (bars, glass, mesh, a partition) and doors. */
  spaces(state, r, g, lit, tg) {
    const R = this.raster;
    for (const p of g.spaces) {
      const sp = p.sp;
      const t2 = tg({ kind: 'space', space: sp, name: p.name || sp.name, sub: r.name, info: sp.kind === 'cell' ? 'A cell: a bunk, a toilet, a monitored door.' : sp.kind === 'enclosure' ? 'A sealed enclosure with its own air, heat and light.' : sp.kind === 'vault' ? 'The shielded, scan-resistant vault.' : '' });
      if (p.part === 'front') {
        if (p.kind === 'bars') continue; // the bars themselves are drawn
        const tex = p.kind === 'glass' ? this.tex.shared.glass : p.kind === 'mesh' ? this.tex.shared.mesh : null;
        if (tex) R.poly(p.pts, p.uv, { tex, shade: lit }, t2);
        else R.poly(p.pts, null, { color: flatShade(p.pts, this.tex.theme(r).wall, lit * 0.95) }, t2);
        continue;
      }
      R.poly(p.pts, null, { color: p.color }, t2);
    }
    // the doors: barred, glazed, caged or solid, sliding aside along the front
    for (const sp of r.spaces) {
      sp.open += Math.sign((sp.wantOpen ? 1 : 0) - sp.open) * Math.min(Math.abs((sp.wantOpen ? 1 : 0) - sp.open), 0.04);
      const u0 = sp.door.u[0] + (sp.door.u[1] - sp.door.u[0]) * sp.open, u1 = sp.door.u[1] + (sp.door.u[1] - sp.door.u[0]) * sp.open * 0.9;
      const hi = Math.min(DOOR_H, r.h - 0.2), fd = sp.d[1] + 0.03;
      const P = (u, z) => roomPoint(r, Math.min(u, sp.u[1] - 0.02), fd, z);
      const t2 = tg({ kind: 'space', space: sp, name: `${sp.name}: door`, sub: r.name, info: sp.open > 0.5 ? 'Open.' : 'Shut.' });
      if (sp.kind === 'cell') {
        for (let u = u0 + 0.06; u < Math.min(u1, sp.u[1] - 0.05); u += 0.14) { const a = P(u - 0.015, 0), b = P(u + 0.015, 0); for (const f of boxFaces([Math.min(a[0], b[0]), Math.max(a[0], b[0])], [Math.min(a[1], b[1]) - 0.015, Math.max(a[1], b[1]) + 0.015], [r.z[0], r.z[0] + hi])) R.poly(f, null, { color: flatShade(f, [170, 174, 180], lit) }, t2); }
        R.poly([P(u0, hi - 0.06), P(u1, hi - 0.06), P(u1, hi), P(u0, hi)], null, { color: pack(mul([150, 154, 160], lit)) }, t2);
        R.poly([P(u0, 0.95), P(u1, 0.95), P(u1, 1.05), P(u0, 1.05)], null, { color: pack(mul([110, 114, 120], lit)) }, t2);
      } else {
        const tex = sp.kind === 'enclosure' ? this.tex.shared.glass : sp.kind === 'vault' ? this.tex.shared.mesh : null;
        const pts = [P(u0, 0), P(u1, 0), P(u1, hi), P(u0, hi)];
        if (tex) R.poly(pts, [[0, hi * 32], [(u1 - u0) * 32, hi * 32], [(u1 - u0) * 32, 0], [0, 0]], { tex, shade: lit }, t2);
        else R.poly(pts, null, { color: flatShade(pts, mul(this.tex.theme(r).trim, 1.2), lit) }, t2);
      }
    }
  }

  /** Inside the lift car: its control panel beside the doors. */
  carInside(r, lit, tg) {
    const car = r.car, face = r.walls.find((q) => r.openings[q.side].some((o) => o.kind === 'liftdoor'));
    if (!face) return;
    const o = r.openings[face.side][0];
    const s = o.s1 + 0.25;
    const at = (sv, z) => [face.a[0] + face.dir[0] * sv + face.n[0] * 0.03, face.a[1] + face.dir[1] * sv + face.n[1] * 0.03, r.z[0] + z];
    // the car's doors, at the car, open only when it's docked and opening
    const op = car.moving ? 0 : car.doors, hw = (o.s1 - o.s0) / 2, sc = (o.s0 + o.s1) / 2;
    const leafAt = (sv, z) => [face.a[0] + face.dir[0] * sv + face.n[0] * 0.02, face.a[1] + face.dir[1] * sv + face.n[1] * 0.02, r.z[0] + z];
    const lt = tg({ kind: 'liftdoor', name: car.name, sub: 'In the lift', info: op > 0.5 ? 'Doors open.' : 'Doors shut.' });
    if (op < 0.995) for (const sgn of [-1, 1]) {
      const c0 = sgn < 0 ? -hw : op * hw, c1 = sgn < 0 ? -op * hw : hw;
      if (c1 - c0 < 0.01) continue;
      this.raster.poly([leafAt(sc + c0, 0), leafAt(sc + c1, 0), leafAt(sc + c1, DOOR_H), leafAt(sc + c0, DOOR_H)], [[0, 66], [(22 * (c1 - c0)) / hw, 66], [(22 * (c1 - c0)) / hw, 0], [0, 0]], { tex: this.tex.shared.half, shade: Math.max(0.6, lit) }, lt);
    }
    const tex = liftPanel(car, this.world.decks);
    this.raster.poly([at(s, 1.0), at(s + 0.32, 1.0), at(s + 0.32, 1.7), at(s, 1.7)], [[0, 40], [18, 40], [18, 0], [0, 0]], { tex, shade: Math.max(0.7, lit) }, tg({ kind: 'liftpanel', car, name: 'Lift controls', sub: car.name, info: 'E up, Q down.' }));
  }

  /** A big hatch in a floor or a ceiling: the drone launch hatch, the skiff's belly doors, the rover lift. Shut, unless opened. */
  bayHatch(r, o, z, dz, lit, tg) {
    const R = this.raster, h = o.hatch;
    h.open += Math.sign((h.wantOpen ? 1 : 0) - h.open) * Math.min(Math.abs((h.wantOpen ? 1 : 0) - h.open), 0.03);
    const t2 = tg({ kind: 'bayhatch', hatch: h, name: h.name, sub: r.name, info: h.info });
    const [x0, x1] = o.x, [y0, y1] = o.y, zz = z + dz;
    if (h.open < 0.99) {
      // the lid slides aside along x as it opens
      const xs = x0 + (x1 - x0) * h.open;
      R.poly([[xs, y0, zz], [x1, y0, zz], [x1, y1, zz], [xs, y1, zz]], [[0, 0], [32, 0], [32, 32], [0, 32]], { tex: this.tex.shared.hazard, shade: lit }, t2);
    }
    if (h.open > 0.01 && o.where === 'ceiling') {
      // up the launch tube to the outer hatch, shut
      const zt = h.z[1];
      for (const [p, q] of [[[x0, y0], [x1, y0]], [[x1, y0], [x1, y1]], [[x1, y1], [x0, y1]], [[x0, y1], [x0, y0]]]) R.poly([[p[0], p[1], z], [q[0], q[1], z], [q[0], q[1], zt], [p[0], p[1], zt]], [[0, (zt - z) * 32], [29, (zt - z) * 32], [29, 0], [0, 0]], { tex: this.tex.shared.duct, shade: 0.5 }, t2);
      R.poly([[x0, y0, zt], [x1, y0, zt], [x1, y1, zt], [x0, y1, zt]], [[0, 0], [32, 0], [32, 32], [0, 32]], { tex: this.tex.shared.hazard, shade: 0.6 }, t2);
    }
  }

  /**
   * The graphics settings' depth effects on the room's own pixels (src/render/graphics.js, src/render/post.js): its
   * corners and creases darker (ambient occlusion), and per pixel the far end of a big hall fading into the air's own
   * light (the frame's average color). What's seen through the glass has its own, from the flight renderer. s: the
   * render scale.
   */
  post(R, s) {
    const fog = gfx('fog') === 'pixels', ao = gfx('ao');
    if (!fog && !ao) return;
    const S = this.scratch || (this.scratch = {});
    if (ao) aoPass(R.bytes, R.depth, R.w, R.h, { focal: R.focal, scale: s }, S);
    if (fog) { const c = averageColor(R.bytes, R.depth, R.w, R.h); if (c) fogPass(R.bytes, R.depth, R.w, R.h, { color: c, near: 6, far: 140, max: 0.4, power: 1.3 }, S); }
  }

  /** What's under the crosshair: a thing on a wall the feeds can name, a door, a window, a person, the room itself. */
  lookAt() {
    const h = this.raster.hit;
    if (!h || h.id === null) return null;
    const tgt = this.targets[h.id];
    if (!tgt) return null;
    const out = { ...tgt, dist: h.z };
    if (tgt.kind === 'back' && tgt.picks.length) {
      const x = h.u, y = h.v + CEIL;
      let best = null;
      for (const p of tgt.picks) if (x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h && (!best || p.w * p.h < best.w * best.h)) best = p;
      if (best) { const i = best.info(); return { ...out, kind: 'station', name: i.name, sub: i.sub, lines: i.lines }; }
    }
    return out;
  }

  // ───────── the HUD, in the feeds' pixel font ─────────
  hud(ctx, m, walker) {
    const { state, t } = m;
    const W = m.ui ? UW : PW(), H = m.ui ? UH : FBH; // on the UI layer (its own units), or in the picture
    const box = (x, y, w, h) => rect(ctx, [0, 0, 0], x, y, w, h, 0.55);
    // where you are
    const where = walker.mode === 'duct' ? walker.duct.name : walker.room ? walker.room.name : '';
    const deck = walker.mode === 'duct' ? 'Ductwork' : walker.room ? this.deckName(walker.room) : '';
    const tag = `${where.toUpperCase()}`;
    box(2, 2, Math.max(textWidth(tag), textWidth(deck.toUpperCase())) + 6, 17);
    text(ctx, tag, 5, 4, [190, 225, 205]);
    text(ctx, deck.toUpperCase(), 5, 11, [120, 160, 140]);
    // heading
    const deg = Math.round(((walker.yaw * 180) / Math.PI + 360) % 360);
    const name = ['FORE', 'STBD', 'AFT', 'PORT'][Math.round(deg / 90) % 4];
    const hd = `${name} ${String(deg).padStart(3, '0')}`;
    box(W / 2 - textWidth(hd) / 2 - 3, 2, textWidth(hd) + 6, 9);
    text(ctx, hd, W / 2 - textWidth(hd) / 2, 4, [190, 225, 205]);
    // the crosshair
    const c = [210, 235, 220];
    rect(ctx, c, W / 2 - 4, H / 2, 3, 1, 0.8); rect(ctx, c, W / 2 + 2, H / 2, 3, 1, 0.8); rect(ctx, c, W / 2, H / 2 - 4, 1, 3, 0.8); rect(ctx, c, W / 2, H / 2 + 2, 1, 3, 0.8);
    // what you can do here, what was said, and the help while it's up: the message panel at the foot's right (src/flight/msgpanel.js; the walk's lines, the prompts)
    const ps = this.prompts && this.prompts.length ? this.prompts.slice(0, 3) : [];
    const helpOn = t < this.helpUntil && this.help !== false; // (false: the controller's wheel is up)
    const help = helpOn ? this.help || ['WASD/ARROWS WALK  MOUSE LOOK  SHIFT RUN  C CROUCH', 'E OPEN, CLIMB, SHUTTERS  Q DOWN  G FIND TRAVELER', `P DECK PLAN  T TELEMETRY  F FULLSCREEN  ESC ${this.escLabel || 'EXIT'}`] : null; // (the walk sets it from the bindings)
    const PM = { msgs: gameLog.live({ only: (s) => s === 'walk' }), prompts: ps.map((s) => ({ s, col: null })), help };
    const panel = layoutPanel(PM, widthFor(PM, panelMaxW(W, H), W - 8), Math.round(H * 0.6), WALK_SKIN);
    // what you're looking at: wrapped to the room left beside the panel (never under it), as many lines as it takes
    const lk = this.look;
    if (lk && lk.kind !== 'room' && lk.kind !== 'duct' && lk.dist < 9) {
      const raw = [lk.name, lk.sub, ...(lk.lines || []).slice(0, 2).map(([a, b]) => (a ? `${a}: ${b}` : b)), ...(!lk.lines && lk.info && lk.kind !== 'back' ? [lk.info] : [])].filter(Boolean);
      const room = W - 2 - 6 - (panel ? panel.w + 2 + 3 : 2); // (the width the text may take)
      const cols = Math.max(8, Math.floor(room / 4));
      const lines = [], dim = []; // (the name, wrapped, is bright; the rest dim)
      raw.forEach((s, k) => wrapText(String(s), cols).forEach((l) => { lines.push(l); dim.push(k > 0); }));
      const w = Math.max(...lines.map(textWidth)) + 6;
      box(2, H - 4 - lines.length * 7 - 3, w, lines.length * 7 + 4);
      lines.forEach((s, i) => text(ctx, s, 5, H - 4 - lines.length * 7 + i * 7, dim[i] ? [150, 180, 165] : [220, 235, 225]));
    }
    if (panel) drawPanel(ctx, panel, W - panel.w - 2, H - 2 - panel.h, t, WALK_SKIN);
    // where the traveler is
    const tr = state.traveler, trRoom = this.world.rooms[tr.pos.room];
    const tl = trRoom ? `TRAVELER: ${trRoom.name.toUpperCase()}` : `TRAVELER: ${tr.pos.room === 'surface' ? 'OUTSIDE' : tr.pos.room === 'port' ? 'ASHORE' : 'AWAY'}`;
    const ta = activityLabel(tr.activity).toUpperCase().slice(0, 34);
    const tw = Math.max(textWidth(tl), textWidth(ta)) + 6;
    // (only aboard the survey ship: the traveler's its own, not a concourse's or a small ship's)
    if (!this.mapOn && !this.world.noHull && !this.noTraveler) { box(W - tw - 2, 2, tw, 17); text(ctx, tl, W - tw + 1, 4, [240, 214, 150]); text(ctx, ta, W - tw + 1, 11, [170, 160, 130]); }
    if (this.mapOn) this.map(ctx, state, walker, W, H);
    // (the help is the message panel's, above)
  }

  /** A passing message, above the prompts: wrapped to the screen's width, a few lines at most (a long line of talk, all of it). The walk shows its messages in the message panel now (hud above); kept for callers of its own. */
  toastDraw(ctx, s, ui = false) {
    const W = ui ? UW : PW(), H = ui ? UH : FBH;
    const cols = Math.max(20, Math.floor((Math.min(W - 24, 300) + 1) / 4)), lines = wrapText(s.toUpperCase(), cols).slice(0, 5);
    const w = Math.max(...lines.map(textWidth)), top = H - 38 - lines.length * 7;
    rect(ctx, [0, 0, 0], W / 2 - w / 2 - 3, top - 2, w + 6, lines.length * 7 + 3, 0.6);
    lines.forEach((l, i) => text(ctx, l, W / 2 - textWidth(l) / 2, top + i * 7, [240, 214, 150]));
  }

  /** The deck plan: every space on this deck, the doors, you and the traveler. */
  map(ctx, state, walker, W = PW(), H = FBH) {
    const deck = walker.mode === 'room' && walker.room ? (walker.room.car ? walker.room.car.dockDeck || walker.room.car.stops[0].deck : walker.room.deck) : walker.duct && walker.duct.floor > 3 ? (walker.duct.floor > 8 ? 'living' : 'main') : walker.duct && walker.duct.floor < -3 ? 'lower' : 'main';
    const rooms = Object.values(this.world.rooms).filter((r) => r.deck === deck);
    const xs = rooms.flatMap((r) => r.x), ys = rooms.flatMap((r) => r.y);
    const bx = [Math.min(...xs), Math.max(...xs)], by = [Math.min(...ys), Math.max(...ys)];
    // most of the screen, so every room can carry its name
    const mw = W - 8, mh = H - 24, s = Math.min((mw - 8) / (bx[1] - bx[0]), (mh - 14) / (by[1] - by[0]));
    const X0 = 4, Y0 = 14;
    rect(ctx, [0, 0, 0], X0, Y0, mw, mh, 0.78);
    // seen from above: fore to the right, starboard down
    const P = (x, y) => [X0 + mw / 2 + (x - (bx[0] + bx[1]) / 2) * s, Y0 + (mh - 8) / 2 + (y - (by[0] + by[1]) / 2) * s];
    for (const r of rooms) {
      const [ax, ay] = P(r.x[0], r.y[0]), [bx2, by2] = P(r.x[1], r.y[1]);
      const here = walker.room === r;
      if (r.outline) {
        // a room of a built hull: its own outline, filled, and its walls drawn round it
        ctx.fillStyle = css(here ? [70, 110, 90] : [36, 40, 44]);
        ctx.beginPath(); r.outline.forEach(([x, y], i) => { const [px, py] = P(x, y); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = css([96, 110, 112]); ctx.lineWidth = 1; ctx.stroke();
        continue;
      }
      rect(ctx, here ? [70, 110, 90] : r.sim ? [44, 58, 54] : [36, 40, 44], ax, ay, Math.max(1, bx2 - ax), Math.max(1, by2 - ay));
      rect(ctx, [20, 24, 26], ax, ay, Math.max(1, bx2 - ax), 1, 0.8); rect(ctx, [20, 24, 26], ax, ay, 1, Math.max(1, by2 - ay), 0.8);
    }
    // the rooms' names, each in its room where it fits (clipped to its width)
    for (const r of rooms) {
      const [ax, ay] = P(r.x[0], r.y[0]), [bx2, by2] = P(r.x[1], r.y[1]), wpx = bx2 - ax, hpx = by2 - ay;
      const full = r.car ? 'LIFT' : shortName(r), col = walker.room === r ? [240, 250, 240] : r.sim ? [150, 190, 170] : [120, 130, 136];
      const across = Math.floor((wpx - 2) / 4), down = Math.floor((hpx - 2) / 6), word = full.replace(/ .*/, '');
      if (textWidth(full) <= wpx - 2 && hpx >= 7) text(ctx, full, ax + (wpx - textWidth(full)) / 2, ay + (hpx - 5) / 2, col);
      else if (wpx >= 5 && down >= Math.min(word.length, 4) && down > across) {
        // a narrow room, tall on the plan: its name stacked down it
        const v = word.slice(0, down);
        [...v].forEach((ch, i) => text(ctx, ch, ax + (wpx - 3) / 2, ay + (hpx - v.length * 6) / 2 + i * 6, col));
      } else if (hpx >= 7 && across > 0) text(ctx, full.slice(0, across), ax + (wpx - textWidth(full.slice(0, across))) / 2, ay + (hpx - 5) / 2, col);
    }
    for (const d of this.world.doors) if (this.world.rooms[d.a].deck === deck) { const [x, y] = P(d.at[0], d.at[1]); rect(ctx, d.open > 0.5 ? [120, 220, 150] : [200, 160, 60], x, y, 1, 1); }
    const tr = state.traveler, tr3 = this.noTraveler ? null : this.world.rooms[tr.pos.room];
    if (tr3 && tr3.deck === deck) { const p = roomPoint(tr3, tr.pos.x, 0.95); const [x, y] = P(p[0], p[1]); rect(ctx, [255, 200, 90], x - 1, y - 1, 3, 3); }
    const [wx, wy] = P(walker.x, walker.y);
    rect(ctx, [255, 255, 255], wx - 1, wy - 1, 3, 3);
    const [hx, hy] = P(walker.x + Math.cos(walker.yaw) * 2.5, walker.y + Math.sin(walker.yaw) * 2.5);
    ctx.fillStyle = css([255, 255, 255], 0.8); ctx.fillRect(Math.round(lerp(wx, hx, 0.6)), Math.round(lerp(wy, hy, 0.6)), 1, 1); ctx.fillRect(Math.round(hx), Math.round(hy), 1, 1);
    text(ctx, `${this.world.decks[deck].name.toUpperCase()}   FORE >${walker.room ? `   YOU: ${walker.room.name.toUpperCase().slice(0, 30)}` : ''}`, X0 + 3, Y0 + mh - 7, [150, 190, 170]);
  }
}

const FLOOR_PX = 150;
export { mix, FPPM };
