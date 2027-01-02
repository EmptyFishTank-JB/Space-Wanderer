// Celestial painting: starfield, stars, planets (textured spheres with
// terminators, atmospheres, clouds and rings), hyperspace, the void.
import { W, H, hex, mix, mul, css, rect, px, glow, hash, strHash, fbm3, noise3, clamp01, line, text, GRAIN, hypot2 } from './gfx.js';
import { registerSkyPick } from './picks.js';
import { trackCache, bytesDeep } from './resource-life.js';
import { lookOf, lookKey, lookCraters, lookAir } from './looks.js';
import { terrainFor, terrainUnit, reliefKmOf, riverAt, startRivers } from '../flight/terrain.js';
import { pgDefault } from '../flight/planet-gen.js';
import { defaultVersion } from '../flight/terrain-version.js';
import { climateGen as pgClimateGen, climAt as pgClimAt, landColorPg, LAPSE as PG_LAPSE } from '../flight/planet-climate.js';

/**
 * The reference lens: 1.25 rad (71.6 degrees) across, the picture the 2D art and the menus were drawn on. FOV_REF and FOCAL_REF never change.
 * FOV and FOCAL are the lens of the frame being drawn (live bindings: an importer reads the current value each time): the player's FIELD OF VIEW
 * setting (src/render/fov.js) with whatever the view adds, put here by setLens at the start of each frame (the flight renderer, the walk view).
 * Anything projecting a world point to the screen reads FOCAL; the menus and the pictures drawn at the reference lens read FOCAL_REF.
 */
export const FOV_REF = 1.25;
export const FOCAL_REF = W / 2 / Math.tan(FOV_REF / 2);
export let FOV = FOV_REF; // horizontal field of view (radians), this frame's
export let FOCAL = FOCAL_REF; // its focal length, px of the 320 wide picture
/** Set this frame's lens (radians across; a value outside 0.3..2.6 is the reference lens). Returns it. */
export function setLens(rad) {
  FOV = rad > 0.3 && rad < 2.6 ? rad : FOV_REF;
  FOCAL = W / 2 / Math.tan(FOV / 2);
  return FOV;
}

/** Project a direction to screen (bearing right-positive, elev up-positive). */
export function project(bearing, elev, yaw = 0, pitch = 0) {
  const b = bearing - yaw;
  if (Math.abs(b) > 1.45) return null;
  return { x: W / 2 + FOCAL * Math.tan(b), y: H / 2 - FOCAL * Math.tan(elev - pitch) };
}
export const angToPx = (a) => FOCAL * Math.tan(Math.min(a, 1.5));

// ───────────────────────── starfield ─────────────────────────
const FIELD = [];
for (let i = 0; i < 1400; i++) {
  const az = hash(i, 1, 77) * Math.PI * 2 - Math.PI;
  const el = Math.asin(hash(i, 2, 77) * 2 - 1) * 0.9;
  const m = hash(i, 3, 77);
  const tint = hash(i, 4, 77);
  FIELD.push({ az, el, m: m * m * m, c: tint < 0.15 ? [255, 210, 170] : tint < 0.3 ? [180, 200, 255] : [235, 235, 245] });
}

/**
 * Background sky. With `sky` (render/sky.js) it is the real sky from this
 * system: the galactic band along the galactic plane, brightest toward the
 * core; nearby nebulae; the faint distant field; and the neighboring stars
 * by their true direction, brightness and color, so the same patterns hold
 * from system to system and drift as the ship travels. Without it (the
 * ground view, the gallery) it falls back to the old per-system sky.
 */
export function drawStarfield(ctx, seed, yaw, pitch, { speed = 0, dim = 1, band = true, sky = null, chart = false } = {}) {
  const rot = sky ? 0 : (seed % 1000) / 1000 * Math.PI * 2;
  const wrapA = (b) => ((b + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  // (the Milky Way's real sky drawn as seen, not in a mirror: east of where you look is to the left, as the flight's
  // right-handed view has it; panning goes as it always did)
  const mirror = sky && sky.band ? -1 : 1;
  const toScreen = (az, el) => {
    const b = wrapA(mirror * az - yaw + rot);
    if (Math.abs(b) > FOV / 2 + 0.3) return null;
    return [W / 2 + FOCAL * Math.tan(b), H / 2 - FOCAL * Math.tan(el - pitch)];
  };
  if (sky) drawNebulae(ctx, sky, toScreen, yaw, pitch, dim, 'behind');
  if (band && sky && sky.band) {
    // the Milky Way's band as seen from this system (render/skyband.js): its points, by their true directions (on
    // this small canvas, one in three of them, each the brighter, so the band costs a frame what the old one did)
    const pts = sky.band.points, k = 3;
    for (let i = 0; i < pts.length; i += k) {
      const b = pts[i], p = toScreen(b.az, b.el);
      if (p && p[0] >= 0 && p[0] < W && p[1] >= 0 && p[1] < H) px(ctx, b.c, p[0], p[1], Math.min(1, b.a * dim * 1.8));
    }
  } else if (band) {
    for (let x = 0; x < W; x += 2) {
      const az = Math.atan((x - W / 2) / FOCAL) + yaw - rot;
      const el0 = sky ? 0.03 * Math.sin(2 * az + 0.4) : 0.25 * Math.sin(az * 1.0 + 0.7);
      const core = sky ? 0.45 + 1.1 * Math.max(0, Math.cos(az - sky.coreAz)) ** 3 : 1;
      const cy = H / 2 - FOCAL * Math.tan(el0 - pitch);
      const n7 = sky ? Math.round(5 + 6 * core) : 7;
      for (let k = 0; k < n7; k++) {
        const y = cy + (hash(x, k, sky ? 11 : seed) - 0.5) * 50 * (sky ? 0.7 + 0.5 * core : 1);
        const n = noise3(x * 0.05 + (sky ? az * 9 : 0), y * 0.05, sky ? 31 : seed % 97, 5);
        if (n > 0.55) px(ctx, sky ? [128, 118, 150] : [110, 105, 140], x, y, Math.min(0.6, (n - 0.55) * 0.9 * dim * core));
      }
    }
  }
  const fieldK = sky ? 0.55 * (sky.band ? sky.band.field : 1) : 1;
  for (const s of FIELD) {
    const p = toScreen(s.az, s.el);
    if (!p) continue;
    const [x, y] = p;
    if (x < -2 || x > W + 2 || y < -2 || y > H + 2) continue;
    const a = (0.25 + 0.75 * s.m) * dim * fieldK;
    if (speed > 0.02) {
      // gravity drive streaks: radial from the center of travel
      const dx = x - W / 2, dy = y - H / 2;
      const k = speed * 0.18;
      line(ctx, s.c, x, y, x + dx * k, y + dy * k, a * 0.8);
    } else {
      px(ctx, s.c, x, y, a);
      if (!sky && s.m > 0.85) { const q = 1 / GRAIN; px(ctx, s.c, x - q, y, a * 0.35); px(ctx, s.c, x + q, y, a * 0.35); px(ctx, s.c, x, y - q, a * 0.35); px(ctx, s.c, x, y + q, a * 0.35); } // (its arms touching it at any grain)
    }
  }
  if (!sky) return;
  // the neighbors: real directions, real colors, brighter when nearer and more luminous
  for (const st of sky.stars) {
    const p = toScreen(st.az, st.el);
    if (!p) continue;
    const [x, y] = p;
    if (x < -3 || x > W + 3 || y < -3 || y > H + 3) continue;
    const a = Math.min(1, (0.3 + (MAG_FAINT - st.m) / 6)) * dim * (st.pulsar ? 0.6 + 0.4 * Math.sin(performanceT() * 9 + st.az * 50) : 1);
    if (speed > 0.02) { const dx = x - W / 2, dy = y - H / 2; line(ctx, st.c, x, y, x + dx * speed * 0.2, y + dy * speed * 0.2, a); continue; }
    px(ctx, mix(st.c, [255, 255, 255], 0.35), x, y, a);
    const q = 1 / GRAIN; // (a cross's arms a grain's pixel out, touching it: whole at any render scale)
    if (st.m < 3.2) { px(ctx, st.c, x - q, y, a * 0.45); px(ctx, st.c, x + q, y, a * 0.45); px(ctx, st.c, x, y - q, a * 0.45); px(ctx, st.c, x, y + q, a * 0.45); }
    if (st.m < 1.4) {
      ctx.globalCompositeOperation = 'lighter';
      glow(ctx, st.c, x, y, 5 + (1.4 - st.m) * 2, 0.25 * dim);
      ctx.globalCompositeOperation = 'source-over';
      px(ctx, st.c, x - 2 * q, y, a * 0.25); px(ctx, st.c, x + 2 * q, y, a * 0.25); px(ctx, st.c, x, y - 2 * q, a * 0.25); px(ctx, st.c, x, y + 2 * q, a * 0.25);
    }
  }
  drawNebulae(ctx, sky, toScreen, yaw, pitch, dim, 'dark');
  if (chart && sky.asterisms) {
    // star chart overlay (with telemetry on): faint figure lines and their names
    for (const a of sky.asterisms) {
      const pts = a.stars.map((s) => toScreen(s.az, s.el));
      if (pts.some((q) => !q)) continue;
      for (let i = 0; i < pts.length - 1; i++) line(ctx, [120, 200, 170], pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 0.22);
      // name it at its first star that is comfortably on screen
      const lab = pts.find(([x, y]) => x > 4 && x < W - 70 && y > 10 && y < H - 6);
      if (lab) text(ctx, a.name, lab[0] + 4, lab[1] - 7, [150, 230, 195], 0.8);
    }
  }
}

const MAG_FAINT = 6.2;
const performanceT = () => (typeof performance !== 'undefined' ? performance.now() / 1000 : 0);

/** Nebulae: emission, reflection and planetary glow behind the stars; dark clouds over them. */
function drawNebulae(ctx, sky, toScreen, yaw, pitch, dim, pass) {
  for (const n of sky.nebulae) {
    const dark = n.kind === 'dark';
    if ((pass === 'dark') !== dark) continue;
    const seed = strHash(n.id);
    if (n.inside) {
      // inside the cloud: a tint everywhere and wisps drifting across the view
      ctx.globalCompositeOperation = dark ? 'source-over' : 'lighter';
      ctx.fillStyle = css(n.color, (dark ? 0.35 : 0.07) * dim * (0.6 + 0.4 * n.depth));
      ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 18; i++) {
        const p = toScreen(hash(i, 1, seed) * Math.PI * 2 - Math.PI, (hash(i, 2, seed) - 0.5) * 1.2);
        if (!p) continue;
        glow(ctx, mix(n.color, [255, 255, 255], 0.15 * hash(i, 4, seed)), p[0], p[1], 30 + 70 * hash(i, 3, seed), (dark ? 0.3 : 0.12) * dim);
      }
      ctx.globalCompositeOperation = 'source-over';
      continue;
    }
    const c = toScreen(n.az, n.el);
    if (!c) continue;
    const R = FOCAL * Math.tan(Math.min(n.ang, 1.2));
    if (c[0] + R < 0 || c[0] - R > W || c[1] + R < 0 || c[1] - R > H) continue;
    ctx.globalCompositeOperation = dark ? 'source-over' : 'lighter';
    if (n.kind === 'planetary') {
      // a small shell around a dying star: a ring, brighter at the rim
      for (let a = 0; a < Math.PI * 2; a += 0.12) glow(ctx, n.color, c[0] + Math.cos(a) * R * 0.8, c[1] + Math.sin(a) * R * 0.65, Math.max(1.5, R * 0.35), 0.1 * n.bright * dim);
      px(ctx, [230, 240, 255], c[0], c[1], 0.9 * dim);
    } else {
      // a clumpy cloud: overlapping glows placed by the nebula's own hash, sculpted by noise
      const k = Math.round(10 + 14 * Math.min(1, R / 60));
      for (let i = 0; i < k; i++) {
        const ang = hash(i, 1, seed) * Math.PI * 2, rr = Math.sqrt(hash(i, 2, seed)) * R * (0.6 + 0.4 * n.shape);
        const x = c[0] + Math.cos(ang) * rr * 1.3, y = c[1] + Math.sin(ang) * rr * 0.75;
        const w = noise3(x * 0.03, y * 0.03, seed % 53, 4);
        const col = mix(n.color, n.kind === 'emission' ? [255, 170, 120] : [200, 220, 255], 0.3 * hash(i, 3, seed));
        glow(ctx, col, x, y, R * (0.25 + 0.4 * hash(i, 4, seed)), (dark ? 0.35 : 0.11) * n.bright * dim * (0.5 + w));
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}

// ───────────────────────── stars ─────────────────────────
export function drawStar(ctx, x, y, angR, star, t, glareK = 1) {
  const c = hex(star.color);
  const r = angToPx(angR);
  if (star.variant === 'PSR') {
    // a pulsar: a hard point, and two beams sweeping round as it turns, flickering at the spin rate
    const spin = star.spinS || 0.5;
    const flick = 0.55 + 0.45 * Math.abs(Math.sin((Math.PI * t) / spin));
    const a = t * 0.35;
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, [170, 190, 255], x, y, 14 * glareK, 0.5 * flick);
    for (const s of [1, -1]) {
      for (let w = -1; w <= 1; w++) line(ctx, [170, 200, 255], x, y, x + Math.cos(a) * 160 * s + w, y + Math.sin(a) * 60 * s, (w ? 0.12 : 0.3) * flick);
    }
    ctx.globalCompositeOperation = 'source-over';
    px(ctx, [255, 255, 255], x, y);
    return;
  }
  if (star.cls === 'BH') {
    // a black hole: a lensed ring, nothing more
    const rr = Math.max(3, r * 30);
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, [140, 120, 180], x, y, rr * 1.6, 0.25);
    ctx.globalCompositeOperation = 'source-over';
    for (let a = 0; a < Math.PI * 2; a += 0.05) px(ctx, [200, 180, 255], x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.35, 0.7);
    ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(x, y, rr * 0.7, 0, Math.PI * 2); ctx.fill();
    return;
  }
  ctx.globalCompositeOperation = 'lighter';
  const lumK = Math.min(1, 0.35 + 0.15 * Math.log10(1 + (star.lum || 0.01) * 10));
  glow(ctx, c, x, y, Math.max(6, r * 3.2 + 10 * lumK) * glareK, 0.55 * lumK);
  glow(ctx, [255, 255, 255], x, y, Math.max(3, r * 1.4), 0.6);
  ctx.globalCompositeOperation = 'source-over';
  if (r < 1.2) {
    px(ctx, [255, 255, 255], x, y);
    const q = 1 / GRAIN; // (the cross whole at a finer grain)
    px(ctx, c, x - q, y, 0.7); px(ctx, c, x + q, y, 0.7); px(ctx, c, x, y - q, 0.7); px(ctx, c, x, y + q, 0.7);
    return;
  }
  // limb-darkened, granulated disc: painted in the canvas's own pixels, where the canvas's scaled and moved (a render
  // scale's: each of them a pixel of the disc), so it lands where the rest of the scene does
  const R = Math.min(r, 900);
  const T = ctx.getTransform ? ctx.getTransform() : null, ks = T ? T.a : 1, ox = T ? T.e : 0, oy = T ? T.f : 0;
  const cw = ctx.canvas ? ctx.canvas.width : W, ch = ctx.canvas ? ctx.canvas.height : H;
  const x0 = Math.max(0, Math.floor(ox + (x - R) * ks)), x1 = Math.min(Math.min(cw, Math.round(ox + W * ks)) - 1, Math.ceil(ox + (x + R) * ks));
  const y0 = Math.max(0, Math.floor(oy + (y - R) * ks)), y1 = Math.min(Math.min(ch, Math.round(oy + H * ks)) - 1, Math.ceil(oy + (y + R) * ks));
  if (x1 < x0 || y1 < y0) return;
  const img = ctx.getImageData(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  const d = img.data;
  const hot = mix(c, [255, 250, 235], 0.35);
  const cool = star.variant === 'Y';
  const limbC = cool ? mul(c, 0.55) : mix(c, [255, 100, 25], 0.55);
  const tt = t * 0.015;
  const giant = star.variant === 'RG' || star.variant === 'C';
  // the granulation is fixed to the star's surface, which turns slowly: it moves with the disc, not with the camera.
  // Cells a few pixels across: the scale a step finer each time the disc doubles, the two nearest blended
  const F0 = giant ? 5 : 11, lv = Math.max(0, Math.log2(R / (F0 * 5))), L0 = Math.floor(lv);
  const F1 = F0 * 2 ** L0, F2 = F1 * 2, wF = lv - L0;
  const spin = t / 400 + (strHash(star.cls || 'G') % 100) / 16, cs = Math.cos(spin), sn = Math.sin(spin);
  const soot = star.variant === 'C'; // carbon stars: dark sooty patches drifting over the disc
  for (let j = y0; j <= y1; j++) {
    for (let i = x0; i <= x1; i++) {
      const dx = ((i - ox) / ks - x) / R, dy = ((j - oy) / ks - y) / R;
      const q = dx * dx + dy * dy;
      if (q > 1) continue;
      const mu = Math.sqrt(1 - q);
      // the point on the sphere under this pixel, turned with the star about its upright axis
      const X = dx * cs + mu * sn, Y = -dy, Z = -dx * sn + mu * cs;
      let n1 = noise3(X * F1 + tt, Y * F1, Z * F1, 9);
      if (wF > 0) n1 = n1 * (1 - wF) + noise3(X * F2 - tt, Y * F2, Z * F2, 10) * wF;
      const n2 = noise3(X * F1 * 0.3 - tt, Y * F1 * 0.3, Z * F1 * 0.3, 12);
      const lane = Math.abs(n1 - 0.5) < 0.035 ? 0.9 : 1; // dark intergranular lanes
      const gran = (0.86 + 0.18 * n1 + 0.1 * (n2 - 0.5)) * lane;
      const k = (0.5 + 0.5 * mu) * gran * (soot && n2 > 0.58 ? 0.55 : 1) * (cool ? 0.45 : 1);
      const col = mix(limbC, hot, Math.pow(mu, 0.7));
      const o = ((j - y0) * (x1 - x0 + 1) + (i - x0)) * 4;
      d[o] = Math.min(255, col[0] * k + (cool ? 0 : 20)); d[o + 1] = Math.min(255, col[1] * k + (cool ? 0 : 10)); d[o + 2] = Math.min(255, col[2] * k); d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, x0, y0); // (putImageData: in the canvas's pixels, whatever its transform)
  const flareC = mix(c, [255, 120, 60], 0.5); // prominences take the star's own color
  if (star.variant === 'WR') wolfRayetShells(ctx, x, y, R, t);
  if (R > 30) {
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 14; k++) {
      const a = hash(k, 1, 61) * Math.PI * 2 + t * 0.01;
      const hgt = (0.03 + 0.06 * hash(k, 2, 61)) * R * (0.7 + 0.3 * Math.sin(t * 0.3 + k));
      for (let h = 0; h < hgt; h += 1 / GRAIN) {
        const rr = R + h;
        const aa = a + Math.sin(h / hgt * Math.PI) * 0.02;
        px(ctx, flareC, x + Math.cos(aa) * rr, y + Math.sin(aa) * rr, 0.5 * (1 - h / hgt));
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}

/** Wolf-Rayet: the star is shedding itself; shells of gas expand away from it. */
function wolfRayetShells(ctx, x, y, R, t) {
  ctx.globalCompositeOperation = 'lighter';
  const base = Math.max(14, R * 2.2);
  for (let i = 0; i < 3; i++) {
    const rr = base * (1 + i * 0.7) + ((t * 0.6) % (base * 0.7));
    for (let a = 0; a < Math.PI * 2; a += 0.03) {
      const n = noise3(Math.cos(a) * 3 + i, Math.sin(a) * 3, i * 7, 61);
      if (n < 0.45) continue;
      px(ctx, mix([150, 180, 255], [210, 120, 255], i / 3), x + Math.cos(a) * rr * (0.9 + 0.2 * n), y + Math.sin(a) * rr * (0.9 + 0.2 * n), (n - 0.45) * 0.8 / (1 + i));
    }
  }
  ctx.globalCompositeOperation = 'source-over';
}

// ───────────────────────── planets ─────────────────────────
const TEX_W = 384, TEX_H = 192;
const texCache = new Map();

/** A world's colors: its look's (looks.js), or its type's, mixed by its hue. */
function typePalette(b) {
  const h = b.hue ?? 0.5;
  const L = lookOf(b);
  if (L) return L.palette;
  switch (b.type) {
    case 'gas_giant': return { a: mix([214, 186, 140], [170, 140, 110], h), b: mix([176, 120, 80], [200, 150, 110], h), c: [236, 222, 196], storm: [196, 110, 70] };
    case 'ice_giant': return { a: mix([120, 190, 210], [100, 150, 220], h), b: mix([150, 210, 220], [130, 170, 230], h), c: [200, 235, 240] };
    case 'earth_like': return { ocean: [30, 70, 130], shallow: [50, 110, 150], land: mix([70, 110, 60], [120, 120, 70], h), desert: [170, 150, 100], ice: [235, 240, 245] };
    case 'water_world': return { ocean: mix([25, 60, 120], [30, 80, 110], h), shallow: [60, 120, 160], land: [60, 120, 160], desert: [60, 120, 160], ice: [220, 235, 245] };
    case 'ammonia': return { a: mix([170, 150, 100], [150, 160, 110], h), b: [120, 110, 80], c: [200, 190, 150] };
    case 'icy': return { base: mix([210, 222, 235], [190, 205, 225], h), dark: [140, 160, 180] };
    case 'metal_rich': return { base: mix([110, 80, 65], [95, 85, 80], h), dark: [55, 40, 35] };
    case 'high_metal': return { base: mix([140, 120, 100], [130, 110, 105], h), dark: [80, 65, 55] };
    default: return { base: mix([140, 130, 115], [120, 115, 110], h), dark: [75, 70, 65] };
  }
}

/** A generated world's face by its type (a world with a look is painted from looks.js instead). */
function surface(b, pal, s, x, y, z) {
  switch (b.type) {
    case 'gas_giant': case 'ice_giant': case 'ammonia': {
      const turb = fbm3(x * 2, y * 2, z * 2, s, 3);
      const band = Math.sin(y * (b.type === 'ice_giant' ? 7 : 16) + turb * 5);
      const u = band * 0.5 + 0.5;
      let c = u < 0.5 ? mix(pal.b, pal.c, u * 2) : mix(pal.c, pal.a, (u - 0.5) * 2);
      c = mix(c, pal.c, (fbm3(x * 6, y * 9, z * 6, s + 3, 2) - 0.5) * 0.6 + 0.2);
      if (pal.storm) {
        const sx = x - 0.6, sy = y + 0.35, sz = z - 0.7;
        if (sx * sx + sy * sy * 4 + sz * sz < 0.035) c = mix(c, pal.storm, 0.7);
      }
      return c;
    }
    case 'earth_like': case 'water_world': {
      const h = fbm3(x * 1.8, y * 1.8, z * 1.8, s, 4);
      const lat = Math.abs(y);
      if (lat > 0.88 - (h - 0.5) * 0.2) return pal.ice;
      if (h < 0.53) return mix(pal.ocean, pal.shallow, clamp01((h - 0.42) / 0.11));
      return mix(pal.land, pal.desert, clamp01((0.5 - lat) * fbm3(x * 4, y * 4, z * 4, s + 7, 2)));
    }
    case 'icy': {
      const n = fbm3(x * 3, y * 3, z * 3, s, 3);
      const crack = Math.abs(noise3(x * 9, y * 9, z * 9, s + 11) - 0.5) < 0.03;
      return crack ? pal.dark : mix(pal.base, pal.dark, (n - 0.5) * 0.6 + 0.1);
    }
    default: {
      const n = fbm3(x * 3, y * 3, z * 3, s, 4);
      let c = mix(pal.base, pal.dark, clamp01((n - 0.35) * 1.4));
      // craters
      for (let k = 0; k < 9; k++) {
        const cx = hash(k, 1, s) * 2 - 1, cy = hash(k, 2, s) * 2 - 1, cz = hash(k, 3, s) * 2 - 1;
        const cl = Math.hypot(cx, cy, cz) || 1;
        const dot = (x * cx + y * cy + z * cz) / cl;
        const rad = 0.06 + hash(k, 4, s) * 0.12;
        const rim = 1 - dot;
        if (rim < rad * rad * 0.5) c = mul(c, rim < rad * rad * 0.35 ? 0.82 : 1.12);
      }
      return c;
    }
  }
}

// ---- plate worlds' textures made between frames (world-prep.js), with a cheap map standing in until they're ready ----
let lazy = false;
const wanted = new Map(), coarseMaps = new Map(), now = { force: false };
/** With lazy on (the game does this) a plate world's texture asked for before it's built comes back as a cheap coarse map, and the real one waits in wantedTextures() for world-prep.js to build in slices; off (Node, tests), it's built whole at once. */
export const setLazyTextures = (on) => { lazy = !!on; };
/** The textures waiting to be built: [{ b, sysSeed, key }]. */
export const wantedTextures = () => [...wanted].map(([key, v]) => ({ ...v, key }));
/** A world's texture built whole now, whatever lazy says (the player is low over it). */
export function textureNow(b, sysSeed) { now.force = true; try { const t = texture(b, sysSeed); wanted.delete(cacheKey(b, sysSeed)); return t; } finally { now.force = false; } }
/** Whether a body's real texture is built. */
export const textureReady = (b, sysSeed) => texCache.has(cacheKey(b, sysSeed));
const CW = 64, CH2 = 32;
/** A cheap stand-in for a plate world's texture (64 x 32 from the plates without rivers, bilinear to the full size): its coasts, biomes by latitude, clouds. */
function coarseTexture(b, sysSeed, key, P) {
  let t = coarseMaps.get(key);
  if (t) return t;
  const s = strHash(texKey(b, sysSeed)) % 100000, pal = typePalette(b), living = b.type === 'earth_like', relKm = reliefKmOf(b), M = meanTempC(b), cloudy = b.atmosphere === 'thick', N = TEX_W * TEX_H;
  startRivers(P); // (so nothing here builds the drainage whole)
  const col = new Float32Array(CW * CH2 * 4);
  for (let j = 0; j < CH2; j++) for (let i = 0; i < CW; i++) {
    const lat = (j / (CH2 - 1) - 0.5) * Math.PI, lon = (i / CW) * Math.PI * 2, x = Math.cos(lat) * Math.cos(lon), y = Math.sin(lat), z = Math.cos(lat) * Math.sin(lon), u = terrainUnit(P, [x, y, z], false), o = (j * CW + i) * 4;
    let c;
    if (living) {
      const tc = tempAtLat(M, lat) - LAPSE * Math.max(0, u - 0.04) * relKm;
      if (u < 0) { c = mix(pal.ocean, pal.shallow, clamp01(1 + u * 5) ** 2); if (tc < -7) c = mix(c, pal.ice, clamp01((-7 - tc) / 9)); } else c = landColor(tc, clamp01(0.55 + 0.4 * Math.exp(-((lat / 0.2) ** 2)) - 0.3 * Math.exp(-(((Math.abs(lat) - 0.47) / 0.15) ** 2))), u, 0);
    } else c = rockColor(b, pal, s, [], x, y, z, u, 0, 0, 0);
    col[o] = c[0]; col[o + 1] = c[1]; col[o + 2] = c[2]; col[o + 3] = u < 0 ? 1 : 0;
  }
  const data = new Uint8ClampedArray(N * 3), clouds = new Uint8ClampedArray(N), sea = living ? new Uint8Array(N) : null;
  for (let j = 0; j < TEX_H; j++) {
    const fv = (j / (TEX_H - 1)) * (CH2 - 1), j0 = Math.min(CH2 - 2, Math.floor(fv)), bj = fv - j0, lat = (j / (TEX_H - 1) - 0.5) * Math.PI;
    for (let i = 0; i < TEX_W; i++) {
      const fu = (i / TEX_W) * CW, i0 = Math.floor(fu) % CW, i1 = (i0 + 1) % CW, ai = fu - Math.floor(fu), k = j * TEX_W + i;
      for (let c = 0; c < 4; c++) {
        const v = (col[(j0 * CW + i0) * 4 + c] * (1 - ai) + col[(j0 * CW + i1) * 4 + c] * ai) * (1 - bj) + (col[((j0 + 1) * CW + i0) * 4 + c] * (1 - ai) + col[((j0 + 1) * CW + i1) * 4 + c] * ai) * bj;
        if (c < 3) data[k * 3 + c] = v; else if (sea) sea[k] = v > 0.5 ? 1 : 0;
      }
      if (cloudy) { const lon = (i / TEX_W) * Math.PI * 2; clouds[k] = clamp01((fbm3(Math.cos(lat) * Math.cos(lon) * 3 + 4, Math.sin(lat) * 5, Math.cos(lat) * Math.sin(lon) * 3, s + 50, 4) - 0.52) * 3) * 230; }
    }
  }
  t = { data, clouds: cloudy ? clouds : null, glow: null, glowC: null, sea, clim: null, coarse: true };
  coarseMaps.set(key, t);
  if (coarseMaps.size > 12) coarseMaps.delete(coarseMaps.keys().next().value);
  return t;
}
/** A plate world's texture as a job in slices (a generator; yields between slices): the base map, put in the cache when done. Null where it's built already or isn't a plate world's. */
export function textureJob(b, sysSeed) {
  const key = cacheKey(b, sysSeed), L = lookOf(b);
  if (texCache.has(key) || L || sysSeed === undefined || !terrainFor(b, sysSeed)) return null;
  return (function* () {
    const t = yield* typeTextureGen(b, strHash(texKey(b, sysSeed)) % 100000, sysSeed);
    if (texCache.size >= TEX_KEPT) texCache.delete(texCache.keys().next().value);
    texCache.set(key, t); wanted.delete(key); coarseMaps.delete(key);
    return t;
  })();
}
/** The fine map of a built plate world as a job in slices; null where it has one or can't. */
export function hiTextureJob(b, sysSeed) {
  const key = cacheKey(b, sysSeed), t = texCache.get(key);
  if (!t || t.hi || !t.clim || sysSeed === undefined) return null;
  const P = terrainFor(b, sysSeed);
  if (!P) return null;
  return (function* () { t.hi = yield* plateHiGen(b, strHash(texKey(b, sysSeed)) % 100000, P, t); return t.hi; })();
}
/** Whether a built world has its fine map. */
export const textureHasHi = (b, sysSeed) => { const t = texCache.get(cacheKey(b, sysSeed)); return !!(t && t.hi); };
/** Let go of a world's fine map (it is far: 2 MB a world). */
export function dropHiTexture(b, sysSeed) { const t = texCache.get(cacheKey(b, sysSeed)); if (t && t.hi) { t.hi = null; return true; } return false; }
/** The fine maps of every world but those in `bodies` (a scene's: { b, texSeed }) let go: the ship has left their system (world-prep.js leaveWorlds). Returns how many. */
export function dropHiTexturesExcept(bodies) {
  const keep = new Set();
  for (const w of bodies || []) if (w && w.b && w.texSeed !== undefined) keep.add(cacheKey(w.b, w.texSeed));
  let n = 0;
  for (const [k, t] of texCache) if (t.hi && !keep.has(k)) { t.hi = null; n++; }
  return n;
}
/** The bytes a built world's maps take (base color, clouds, fine map): for the memory report. */
export function textureBytes(b, sysSeed) { const t = texCache.get(cacheKey(b, sysSeed)); return t ? t.data.length + (t.clouds ? t.clouds.length : 0) + (t.sea ? t.sea.length : 0) + (t.hi ? t.hi.rgba.length : 0) : 0; }

/** The texture's key for a body: its cache key and the source of its seed (a look's own, or the system's and the body's). */
const texKey = (b, sysSeed, L = lookOf(b)) => (L ? lookKey(b, L, sysSeed) : `${sysSeed}:${b.id}`);
/** Where a body's maps are kept: its texture's key, and a mark where the planet generator paints them (terrain version 4, planet-gen.js: its own plates, climate and biomes; the seed stays texKey's). */
const cacheKey = (b, sysSeed, L = lookOf(b)) => (!L && sysSeed !== undefined && pgDefault(b) ? `${texKey(b, sysSeed, L)}:pg` : texKey(b, sysSeed, L));
/** The seed a body's texture is painted with (its face's s): what reads the face again (the sea's depth) uses it too. */
export const textureSeed = (b, sysSeed) => strHash(texKey(b, sysSeed)) % 100000;

/**
 * The craters the texture paints on a cratered world, for the height function to stamp the same ones in the ground:
 * [{ c: [x, y, z] (the texture's own frame: y up the pole), rad (its angular radius, rad) }]. A generated world's are
 * the surface's default look's (not a giant, not a world of seas or ice), the same seed and the same draw as the
 * texture's; a world with a look has its look's (looks.js: real ones by name where it has them, or none).
 */
export function craterSpots(b, sysSeed) {
  const L = lookOf(b);
  if (L) return lookCraters(L, strHash(texKey(b, sysSeed, L)) % 100000, b);
  if (['gas_giant', 'ice_giant', 'ammonia', 'earth_like', 'water_world', 'icy'].includes(b.type)) return [];
  const s = strHash(`${sysSeed}:${b.id}`) % 100000, out = [];
  for (let k = 0; k < 9; k++) {
    const cx = hash(k, 1, s) * 2 - 1, cy = hash(k, 2, s) * 2 - 1, cz = hash(k, 3, s) * 2 - 1, cl = Math.hypot(cx, cy, cz) || 1;
    out.push({ c: [cx / cl, cy / cl, cz / cl], rad: 0.06 + hash(k, 4, s) * 0.12 });
  }
  return out;
}

/**
 * Equirectangular texture per body, computed once: { data (RGB), clouds (0..255 a texel, or null), cloudC (their color,
 * or null for white), glow (0..255, or null) and glowC, sea (1 where it's water, or null: then the map's blue is) }.
 * Row 0 is the south pole; longitude runs east from the body's e1 axis. A world with a look is painted from looks.js,
 * keyed by its look (the same in any system); one without, from its type, its hue and its system's and its own seed.
 */
function texture(b, sysSeed) {
  // (asked for per sample by a map world's sea test, world3d.js wetAt, and per frame by many passes: the key a body's record last had is kept on it, so a texture made is found
  // without building the key's strings or reordering the cache each time; a texture let go, a changed look or address version, or another system's seed misses, and takes the long way)
  // (a world with a look keys by its look alone; one without by the address's version too, cacheKey's planet generator mark)
  const m = texMemo.get(b);
  if (m && m.sysSeed === sysSeed && m.look === b.look && (m.looked || m.ver === defaultVersion()) && texCache.get(m.key) === m.t) {
    if (++m.hits >= 512) { m.hits = 0; texCache.delete(m.key); texCache.set(m.key, m.t); } // (the last used kept longest: now and then, which is enough to keep a texture in use from being let go)
    return m.t;
  }
  texStats.slow++;
  const L = lookOf(b);
  const key = cacheKey(b, sysSeed, L);
  let t = texCache.get(key);
  if (t) { texCache.delete(key); texCache.set(key, t); texMemo.set(b, { sysSeed, look: b.look, looked: !!L, ver: L ? 0 : defaultVersion(), key, t, hits: 0 }); return t; } // (the last used kept longest)
  if (lazy && !L && sysSeed !== undefined && !now.force) { const P = terrainFor(b, sysSeed); if (P) { wanted.set(key, { b, sysSeed }); return coarseTexture(b, sysSeed, key, P); } } // (a plate world asked for before its texture is built: a cheap map now, the real one made between frames)
  const s = strHash(texKey(b, sysSeed, L)) % 100000;
  t = L ? lookTexture(b, L, s) : typeTexture(b, s, sysSeed);
  if (texCache.size >= TEX_KEPT) texCache.delete(texCache.keys().next().value);
  texCache.set(key, t);
  texMemo.set(b, { sysSeed, look: b.look, looked: !!L, ver: L ? 0 : defaultVersion(), key, t, hits: 0 });
  return t;
}
/** The key and texture each body record last had (texture()'s fast way), and how often the long way was taken (tests/surface-perf.test.mjs). */
const texMemo = new WeakMap();
export const texStats = { slow: 0 };
/**
 * A world's texture made in slices (a generator), for the worlds with a look of their own and the plain ones (not the plate worlds': textureJob), stored where texture() keeps it, so the first frame that draws the world
 * (the Moon in a descent's sky) finds it made instead of building it whole (50 ms). Returns null where it is kept already or is a plate world's.
 */
export function plainTextureJob(b, sysSeed) {
  const L = lookOf(b), key = cacheKey(b, sysSeed, L);
  if (texCache.has(key) || (!L && sysSeed !== undefined && terrainFor(b, sysSeed))) return null;
  const s = strHash(texKey(b, sysSeed, L)) % 100000;
  return (function* () {
    const t = L ? yield* lookTextureGen(b, L, s) : yield* typeTextureGen(b, s, sysSeed);
    if (!texCache.has(key)) { if (texCache.size >= TEX_KEPT) texCache.delete(texCache.keys().next().value); texCache.set(key, t); }
    return t;
  })();
}

/** How many textures are kept (about 0.45 MB each): all of Sol's (about 95) and a generated system's or two besides (a job worker keeps a few: capTextureCache). */
let TEX_KEPT = 160;
/** How many textures are kept (a job worker holds only the few it works on: src/jobs/world-jobs.js). */
export const capTextureCache = (n) => { TEX_KEPT = Math.max(1, n | 0); while (texCache.size > TEX_KEPT) texCache.delete(texCache.keys().next().value); };
/** A world's texture let go here (a job worker, once it has sent it). */
export const forgetTexture = (b, sysSeed) => texCache.delete(cacheKey(b, sysSeed));
/**
 * A world's base map made by a job worker (src/jobs/world-jobs.js: the same typeTextureGen on the same plates, so the same bytes) taken in, as textureJob's end
 * would: kept, no longer wanted, its coarse stand-in let go. Kept as it is where this thread made one meanwhile. Returns the texture kept.
 */
export function adoptTexture(b, sysSeed, t) {
  const key = cacheKey(b, sysSeed);
  const had = texCache.get(key);
  if (had) return had;
  if (!t) return null;
  if (texCache.size >= TEX_KEPT) texCache.delete(texCache.keys().next().value);
  texCache.set(key, t); wanted.delete(key); coarseMaps.delete(key);
  return t;
}
/** A built world's fine map made by a job worker, taken in (where its base map is kept and has no fine map yet). True if it was. */
export function adoptHiTexture(b, sysSeed, hi) {
  const t = texCache.get(cacheKey(b, sysSeed));
  if (!t || t.hi || !hi) return false;
  t.hi = hi;
  return true;
}
trackCache('planet maps (celestial.js)', () => { let bytes = 0, hi = 0; for (const t of texCache.values()) { bytes += bytesDeep(t, 3); if (t.hi) hi++; } return { n: texCache.size, cap: TEX_KEPT, hi, bytes }; });
const texLater = new Set();
/**
 * A body's texture if it's built, else null, its building queued for between frames (one a task, so a view showing
 * a hundred worlds paints them as they come, never stalling seconds on the first frame): the maps' balls. Without a
 * browser's timers (Node), built now.
 */
export function bodyTextureLater(b, sysSeed) {
  const key = cacheKey(b, sysSeed);
  if (texCache.has(key)) return texture(b, sysSeed);
  if (typeof window === 'undefined' || typeof setTimeout !== 'function') return texture(b, sysSeed);
  if (!texLater.has(key)) { texLater.add(key); setTimeout(() => { texLater.delete(key); texture(b, sysSeed); }, 0); }
  return null;
}
/** A generated world's texture: its type's surface, and white clouds if its air is thick (and it isn't a giant). */
function typeTexture(b, s, sysSeed) { return runSync(typeTextureGen(b, s, sysSeed)); }
function* typeTextureGen(b, s, sysSeed) {
  const P = sysSeed !== undefined ? terrainFor(b, sysSeed) : null;
  if (P) return yield* plateTextureGen(b, s, P, sysSeed);
  const pal = typePalette(b);
  const data = new Uint8ClampedArray(TEX_W * TEX_H * 3);
  const clouds = new Uint8ClampedArray(TEX_W * TEX_H);
  const cloudy = b.atmosphere === 'thick' && !['gas_giant', 'ice_giant'].includes(b.type);
  for (let j = 0; j < TEX_H; j++) {
    const lat = (j / (TEX_H - 1) - 0.5) * Math.PI;
    for (let i = 0; i < TEX_W; i++) {
      if ((i & 127) === 127) yield;
      const lon = (i / TEX_W) * Math.PI * 2;
      const x = Math.cos(lat) * Math.cos(lon), y = Math.sin(lat), z = Math.cos(lat) * Math.sin(lon);
      const c = surface(b, pal, s, x, y, z);
      const o = (j * TEX_W + i) * 3;
      data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2];
      if (cloudy) clouds[j * TEX_W + i] = clamp01((fbm3(x * 3 + 4, y * 5, z * 3, s + 50, 4) - 0.52) * 3) * 230;
    }
  }
  return { data, clouds: cloudy ? clouds : null, glow: null, glowC: null };
}
// Whittaker's table, smoothed: columns the temperature (deg C: -15, -3, 5, 14, 22, 28), rows the rain (0, .12, .28, .45, .7, 1)
const BT = [-15, -3, 5, 14, 22, 28], BP = [0, 0.12, 0.28, 0.45, 0.7, 1];
const BIOME = [
  [[226, 230, 234], [210, 214, 216], [150, 158, 150], [170, 160, 120], [196, 170, 110], [214, 180, 112]], // dry: ice, polar desert, cold steppe, steppe, desert, hot desert
  [[230, 234, 238], [160, 164, 150], [104, 120, 84], [140, 150, 80], [190, 168, 98], [200, 170, 96]],
  [[232, 236, 240], [150, 158, 142], [64, 96, 66], [110, 146, 70], [150, 156, 74], [170, 154, 76]],
  [[234, 238, 242], [140, 152, 138], [48, 82, 58], [60, 112, 58], [110, 140, 62], [130, 140, 60]],
  [[236, 240, 244], [136, 148, 134], [44, 78, 56], [44, 98, 52], [60, 120, 52], [74, 124, 52]],
  [[236, 240, 244], [132, 146, 132], [42, 74, 54], [38, 90, 50], [34, 98, 46], [32, 104, 44]],
];
const BNAME = [['ice cap', 'tundra', 'boreal', 'grassland', 'desert', 'desert'], ['ice cap', 'tundra', 'boreal', 'grassland', 'savanna', 'savanna'], ['ice cap', 'tundra', 'boreal', 'temperate', 'savanna', 'savanna'], ['ice cap', 'tundra', 'boreal', 'temperate', 'savanna', 'savanna'], ['ice cap', 'tundra', 'boreal', 'temperate', 'rainforest', 'rainforest'], ['ice cap', 'tundra', 'boreal', 'temperate', 'rainforest', 'rainforest']];
const bk = (arr, v) => { let i = 0; while (i < arr.length - 2 && v > arr[i + 1]) i++; return [i, clamp01((v - arr[i]) / (arr[i + 1] - arr[i]))]; };
/** The color of land at a temperature (deg C) and rain (0..1): Whittaker's table, blended. */
export function biomeColor(tc, rain) {
  const [i, ft] = bk(BT, tc), [j, fp] = bk(BP, rain);
  return mix(mix(BIOME[j][i], BIOME[j][i + 1], ft), mix(BIOME[j + 1][i], BIOME[j + 1][i + 1], ft), fp);
}
/** The name of the biome at a temperature (deg C) and rain (0..1). */
export function biomeName(tc, rain) { const [i, ft] = bk(BT, tc), [j, fp] = bk(BP, rain); return BNAME[fp > 0.5 ? j + 1 : j][ft > 0.5 ? i + 1 : i]; }
/** The mean temperature (deg C) of a living world, from its star's warmth: Earth's 288 K is 15 deg C. */
export const meanTempC = (b) => Math.max(-20, Math.min(36, 15 + 0.5 * ((b.tempK || 288) - 288)));
/** A slow wobble of the temperature over the globe (deg C, +-4), so the ice's edge and the snow line aren't ruled along a latitude. */
const tWobble = (seed, x, y, z) => (fbm3(x * 2.4 + 3, y * 2.4, z * 2.4 - 1, seed + 71, 3) - 0.5) * 8;
/** The ground's temperature (deg C) at a latitude (rad), at sea level, for a living world of mean temperature M deg C: flat across the tropics and falling steeply toward the poles (about -29 at the poles for 15 deg C, so the ice sits near 70 degrees; a cold world's caps reach lower, a warm one's have none). */
export const tempAtLat = (M, lat) => (M + 14) - 58 * Math.sin(lat) ** 4;
const LAPSE = 6.5 * 0.8; // deg C per km of height
/** A world's climate on its map (TEX_W x TEX_H, row 0 the south pole): { h (heights, relief units), tc (deg C at the ground), rain (0..1) }, from its plates' heights, its latitude and star, and winds that carry the sea's water over the land and drop it on the windward slopes. */
export function climateMap(b, P) { return runSync(climateGen(b, P)); }
/** Drive a generator to its end in one go (the one-shot builds are the sliced ones run whole). */
function runSync(g) { let r; while (!(r = g.next()).done); return r.value; }
/** climateMap as a generator, a slice at a time (yields between slices; the value is the map). */
function* climateGen(b, P) {
  const N = TEX_W * TEX_H, h = new Float32Array(N), tc = new Float32Array(N), rain = new Float32Array(N), relKm = reliefKmOf(b), living = b.type === 'earth_like';
  const M = meanTempC(b), T0 = living ? M : (b.tempK || 270) - 273.15, thick = b.atmosphere === 'thick' || b.atmosphere === 'crushing';
  for (let j = 0; j < TEX_H; j++) {
    const lat = (j / (TEX_H - 1) - 0.5) * Math.PI, cl = Math.cos(lat), sl = Math.sin(lat);
    for (let i = 0; i < TEX_W; i++) {
      if ((i & 127) === 127) yield;
      const lon = (i / TEX_W) * Math.PI * 2, k = j * TEX_W + i;
      h[k] = terrainUnit(P, [cl * Math.cos(lon), sl, cl * Math.sin(lon)], false);
      tc[k] = (living ? tempAtLat(M, lat) + tWobble(P.seed, cl * Math.cos(lon), sl, cl * Math.sin(lon)) : T0 + (thick ? 15 : 28) * (1 - 3 * sl * sl) * (thick ? 1 : 0.9)) - LAPSE * Math.max(0, h[k] - 0.04) * relKm;
    }
  }
  if (living) {
    for (let j = 0; j < TEX_H; j++) {
      const lat = Math.abs((j / (TEX_H - 1) - 0.5) * 180), dir = lat < 30 || lat > 60 ? -1 : 1, shadow = 1 - 0.55 * Math.exp(-(((lat - 27) / 8) ** 2)), itcz = 0.42 * Math.exp(-((lat / 10) ** 2)) + 0.2 * Math.exp(-(((lat - 52) / 12) ** 2)) + 0.1;
      let q = 0.5; yield;
      for (let pass = 0; pass < 2; pass++) for (let s = 0; s < TEX_W; s++) {
        const i = dir > 0 ? s : TEX_W - 1 - s, k = j * TEX_W + i, prev = j * TEX_W + ((i - dir + TEX_W) % TEX_W), cap = 0.2 + 0.8 * clamp01((tc[k] + 5) / 35);
        if (h[k] < 0) { q += (cap - q) * 0.22; if (pass) rain[k] = 0; continue; }
        const up = Math.max(0, (h[k] - Math.max(0, h[prev])) * relKm), drop = Math.min(0.6, 0.012 + up * 0.6) * q;
        q -= drop; if (pass) rain[k] = clamp01((drop * 30 + itcz) * shadow * (0.45 + 0.55 * cap) + 0.1);
      }
    }
  }
  if (living) { // (the rain smoothed over the land: the winds' steps shouldn't show as squares)
    const tmp = new Float32Array(N);
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < TEX_H; j++) for (let i = 0; i < TEX_W; i++) {
        if (i === 0) yield;
        const k = j * TEX_W + i; if (h[k] < 0) { tmp[k] = 0; continue; }
        let sw = 0, sr = 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const jj = j + dj; if (jj < 0 || jj >= TEX_H) continue; const q = jj * TEX_W + ((i + di + TEX_W) % TEX_W); if (h[q] < 0) continue; const w = (di ? 1 : 2) * (dj ? 1 : 2); sw += w; sr += w * rain[q]; }
        tmp[k] = sr / sw;
      }
      rain.set(tmp);
    }
  }
  return { h, tc, rain, relKm, M: living ? M : null, seed: P.seed };
}
const smooth01 = (a, b2, v) => { const t = clamp01((v - a) / (b2 - a)); return t * t * (3 - 2 * t); };
const living0 = (b) => b.type === 'earth_like';
const SNOW = [238, 241, 246];
/** Snow over a land color at a temperature (deg C, at the ground's own height): the peaks above the snow line and the polar ground, less where it's dry or steep rock. */
function snowOver(c, tc, rain, steep) { const k = smooth01(-3, -11, tc) * (0.45 + 0.55 * clamp01(rain * 2.2 + 0.1)) * (1 - 0.7 * steep); return k > 0.01 ? mix(c, SNOW, k) : c; }
/** The land's color at a latitude and longitude (rad) for ground hKm above the sea: the climate fields sampled smoothly (the rain bilinear over the map's land texels, the temperature from the latitude itself) and the biome again at the ground's own height, so colors blend and the snow line follows the relief; null where the map has no climate. */
export function groundBiome(tex, lat, lon, hKm, steep = 0) {
  const C = tex && tex.clim;
  if (!C || !tex.sea) return null;
  let fu = (lon / (Math.PI * 2)) * TEX_W - 0.5; fu = ((fu % TEX_W) + TEX_W) % TEX_W;
  const fv = Math.max(0, Math.min(TEX_H - 1, (lat / Math.PI + 0.5) * (TEX_H - 1))), i0 = Math.floor(fu), j0 = Math.min(TEX_H - 2, Math.floor(fv)), a = fu - i0, b2 = fv - j0, i1 = (i0 + 1) % TEX_W;
  let sw = 0, sr = 0;
  for (let q = 0; q < 4; q++) { const k = (j0 + (q >> 1)) * TEX_W + (q & 1 ? i1 : i0), w = ((q & 1) ? a : 1 - a) * ((q >> 1) ? b2 : 1 - b2) * (C.h[k] >= 0 ? 1 : 0.02); sw += w; sr += w * C.rain[k]; }
  const rain = sw > 0 ? sr / sw : 0, cl = Math.cos(lat), tc = (C.M != null ? tempAtLat(C.M, lat) + tWobble(C.seed, cl * Math.cos(lon), Math.sin(lat), cl * Math.sin(lon)) : 15) - LAPSE * Math.max(0, hKm - 0.04 * C.relKm);
  let c = biomeColor(tc, rain);
  c = mix(c, [128, 116, 104], clamp01((hKm / C.relKm - 0.5) * 2.2) * (tc > -4 ? 0.7 : 0.2));
  return snowOver(c, tc, rain, steep);
}
/** The color of dry land on a living world at a temperature (deg C, at the ground) and rain, height u (relief units) and steepness: its biome, alpine rock above the trees, a beach at the shore, bare rock on steep ground, snow above the snow line. */
// (worked in numbers, each step the same operations in the same order as biomeColor's bk and mixes and snowOver's: one array made, where they made eight; a
// world's fine map asks it half a million times: docs/engine/cpu-frame2.md. A test holds it to the arrays' way on random inputs.)
function landColor(tc, rain, u, steep, beach = 0.012) {
  let i = 0; while (i < BT.length - 2 && tc > BT[i + 1]) i++;
  let j = 0; while (j < BP.length - 2 && rain > BP[j + 1]) j++;
  const ft = clamp01((tc - BT[i]) / (BT[i + 1] - BT[i])), fp = clamp01((rain - BP[j]) / (BP[j + 1] - BP[j])), A = BIOME[j][i], B = BIOME[j][i + 1], D = BIOME[j + 1][i], E = BIOME[j + 1][i + 1];
  let e = A[0] + (B[0] - A[0]) * ft, f = D[0] + (E[0] - D[0]) * ft, r = e + (f - e) * fp;
  e = A[1] + (B[1] - A[1]) * ft; f = D[1] + (E[1] - D[1]) * ft; let g = e + (f - e) * fp;
  e = A[2] + (B[2] - A[2]) * ft; f = D[2] + (E[2] - D[2]) * ft; let b = e + (f - e) * fp;
  const ka = clamp01((u - 0.5) * 2.2) * (tc > -4 ? 0.7 : 0.2); // alpine rock above the trees
  r = r + (128 - r) * ka; g = g + (116 - g) * ka; b = b + (104 - b) * ka;
  if (u < beach && tc > 0) { r = r + (206 - r) * 0.7; g = g + (190 - g) * 0.7; b = b + (146 - b) * 0.7; } // beach (the fine map's is a thinner strip: its shore is drawn sharp)
  const ks = steep * 0.8 * (u > 0.2 ? 1 : 0.5);
  r = r + (118 - r) * ks; g = g + (108 - g) * ks; b = b + (98 - b) * ks;
  const k = smooth01(-3, -11, tc) * (0.45 + 0.55 * clamp01(rain * 2.2 + 0.1)) * (1 - 0.7 * steep); // (snow on the peaks above the snow line, apart from the polar ice: snowOver)
  if (k > 0.01) { r = r + (SNOW[0] - r) * k; g = g + (SNOW[1] - g) * k; b = b + (SNOW[2] - b) * k; }
  return [r, g, b];
}
/** A generated world's face from its plates: land by biome on a living one (its rain and cold from latitude, height and winds), mineral highlands and dark basins on a barren one. */
function plateTexture(b, s, P, sysSeed) { return runSync(plateTextureGen(b, s, P, sysSeed)); }
function* plateTextureGen(b, s, P, sysSeed) {
  // (a living world's drainage that is under way is finished first: riverAt reads none while it builds, and a map painted then would keep no rivers. The game's own order (world-prep.js baseJob,
  // settleWorld) already has it done; a map asked for whole in between (textureNow from a tool) raced it, more often on version 4, whose drainage waits on the climate)
  if (P.living && P.riv === null && P.rivJob) yield* P.rivJob;
  if (P.pg && P.living) return yield* pgTextureGen(b, s, P, sysSeed);
  const pal = typePalette(b), N = TEX_W * TEX_H, data = new Uint8ClampedArray(N * 3), clouds = new Uint8ClampedArray(N), cloudy = b.atmosphere === 'thick';
  const spots = living0(b) ? [] : craterSpots(b, sysSeed), C = yield* climateGen(b, P), living = b.type === 'earth_like', sea = living ? new Uint8Array(N) : null;
  for (let j = 0; j < TEX_H; j++) {
    const lat = (j / (TEX_H - 1) - 0.5) * Math.PI;
    for (let i = 0; i < TEX_W; i++) {
      if ((i & 63) === 63) yield;
      const lon = (i / TEX_W) * Math.PI * 2, x = Math.cos(lat) * Math.cos(lon), y = Math.sin(lat), z = Math.cos(lat) * Math.sin(lon), k = j * TEX_W + i, u = C.h[k];
      const gx = u - C.h[j * TEX_W + (i + 1) % TEX_W], gy = u - C.h[Math.min(TEX_H - 1, j + 1) * TEX_W + i], steep = clamp01(hypot2(gx, gy) * 7 - 0.15);
      let c;
      if (living) {
        if (u < 0) { c = mix(pal.ocean, pal.shallow, clamp01(1 + u * 5) ** 2); if (C.tc[k] < -7) c = mix(c, pal.ice, clamp01((-7 - C.tc[k]) / 9)); sea[k] = 1; } // (sea ice only where the sea is frozen: the poles)
        else {
          c = landColor(C.tc[k], C.rain[k], u, steep);
          const rv = riverAt(P, [x, y, z]); if (rv > 0.08 && C.tc[k] > -8) c = mix(c, [64, 112, 158], Math.min(1, rv * 1.2) * 0.85); // (rivers)
          c = mul(c, 0.9 + 0.2 * fbm3(x * 14, y * 14, z * 14, s + 3, 3));
        }
      } else {
        c = rockColor(b, pal, s, spots, x, y, z, u, steep, C.h[j * TEX_W + (i + 1) % TEX_W] - C.h[j * TEX_W + (i + TEX_W - 1) % TEX_W], C.h[Math.min(TEX_H - 1, j + 1) * TEX_W + i] - C.h[Math.max(0, j - 1) * TEX_W + i]);
      }
      const o = k * 3; data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2];
      if (cloudy) clouds[k] = clamp01((fbm3(x * 3 + 4, y * 5, z * 3, s + 50, 4) - 0.52) * 3) * 230;
    }
  }
  return { data, clouds: cloudy ? clouds : null, glow: null, glowC: null, sea, clim: C, sysSeed };
}
/**
 * A living world's face under the planet generator (terrain version 4, planet-climate.js): the same map as plateTextureGen's, its land colored by the biomes of its own climate (the temperature at the
 * texel's height, the rain carried on the winds), sea ice where the sea is frozen. Also snowA: the climate's sea-level temperature against tempAtLat's at each texel (128 + 4 per deg C), which the card's
 * snow line reads from the map's alpha (gpu-terrain-light.js snowLine).
 */
function* pgTextureGen(b, s, P, sysSeed) {
  const pal = typePalette(b), N = TEX_W * TEX_H, data = new Uint8ClampedArray(N * 3), clouds = new Uint8ClampedArray(N), cloudy = b.atmosphere === 'thick', sea = new Uint8Array(N), snowA = new Uint8Array(N);
  const C = P.clim || (yield* pgClimateGen(P, b)), relKm = reliefKmOf(b), M = meanTempC(b), h = new Float32Array(N), tc = new Float32Array(N), rain = new Float32Array(N);
  for (let j = 0; j < TEX_H; j++) {
    const lat = (j / (TEX_H - 1) - 0.5) * Math.PI, cl = Math.cos(lat), sl = Math.sin(lat);
    for (let i = 0; i < TEX_W; i++) {
      if ((i & 127) === 127) yield;
      const lon = (i / TEX_W) * Math.PI * 2, d = [cl * Math.cos(lon), sl, cl * Math.sin(lon)], k = j * TEX_W + i;
      h[k] = terrainUnit(P, d, false);
      const c = pgClimAt(C, d);
      tc[k] = c.tSea - PG_LAPSE * Math.max(0, h[k]) * relKm; rain[k] = c.rain;
      snowA[k] = Math.max(0, Math.min(255, Math.round(128 + 4 * (c.tSea - tempAtLat(M, lat)))));
    }
  }
  for (let j = 0; j < TEX_H; j++) {
    const lat = (j / (TEX_H - 1) - 0.5) * Math.PI;
    for (let i = 0; i < TEX_W; i++) {
      if ((i & 63) === 63) yield;
      const lon = (i / TEX_W) * Math.PI * 2, x = Math.cos(lat) * Math.cos(lon), y = Math.sin(lat), z = Math.cos(lat) * Math.sin(lon), k = j * TEX_W + i, u = h[k];
      const gx = u - h[j * TEX_W + (i + 1) % TEX_W], gy = u - h[Math.min(TEX_H - 1, j + 1) * TEX_W + i], steep = clamp01(Math.hypot(gx, gy) * 7 - 0.15);
      let c;
      if (u < 0) { c = mix(pal.ocean, pal.shallow, clamp01(1 + u * 5) ** 2); if (tc[k] < -7) c = mix(c, pal.ice, clamp01((-7 - tc[k]) / 9)); sea[k] = 1; }
      else {
        c = landColorPg(tc[k], rain[k], u, steep);
        const rv = riverAt(P, [x, y, z]); if (rv > 0.08 && tc[k] > -8) c = mix(c, [64, 112, 158], Math.min(1, rv * 1.2) * 0.85);
        c = mul(c, 0.9 + 0.2 * fbm3(x * 14, y * 14, z * 14, s + 3, 3));
      }
      const o = k * 3; data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2];
      if (cloudy) clouds[k] = clamp01((fbm3(x * 3 + 4, y * 5, z * 3, s + 50, 4) - 0.52) * 3) * 230;
    }
  }
  const clim = { h, tc, rain: rain.map((r) => clamp01(r / 2400)), relKm, M, seed: P.seed, pg: C };
  return { data, clouds: cloudy ? clouds : null, glow: null, glowC: null, sea, clim, sysSeed, snowA };
}
/** A barren world's color at a point from its height u and steepness, with a little relief shading from the height's differences across and down (dxh, dyh over the map's own step). */
// (rockColor's answer: one array, filled again each call; its callers copy it into their map at once. The colors worked in numbers, the same operations in
// the same order as mix and mul made arrays of: a world's map made three or four arrays a texel: docs/engine/cpu-frame2.md)
const ROCK = [0, 0, 0];
function rockColor(b, pal, s, spots, x, y, z, u, steep, dxh, dyh) {
  const v = fbm3(x * 9, y * 9, z * 9, s + 4, 3), t = clamp01(0.12 + 0.5 * smooth01(-0.2, 0.3, u) + 0.3 * smooth01(0.3, 0.9, u) + (b.type === 'icy' ? 0 : steep * 0.2) + (fbm3(x * 2.2 + 5, y * 2.2, z * 2.2, s + 61, 3) - 0.5) * 0.35);
  const dk = pal.dark, bs = pal.base, K = (0.86 + 0.28 * v) * Math.max(0.72, Math.min(1.28, 1 + (dxh - dyh) * 1.6)); // (a little relief shading baked in, so ranges and basins read from orbit)
  let r = (dk[0] + (bs[0] - dk[0]) * t) * K, g = (dk[1] + (bs[1] - dk[1]) * t) * K, bl = (dk[2] + (bs[2] - dk[2]) * t) * K;
  if (b.type === 'icy') { if (steep > 0.5) { r = r + (dk[0] - r) * 0.5; g = g + (dk[1] - g) * 0.5; bl = bl + (dk[2] - bl) * 0.5; } } else { r = r * (1 + 0.1 * (v - 0.5)); bl = bl * (1 - 0.1 * (v - 0.5)); }
  for (let i = 0; i < spots.length; i++) { const cs = spots[i].c, rad = spots[i].rad, rim = 1 - (x * cs[0] + y * cs[1] + z * cs[2]); if (rim < rad * rad * 0.5) { const k = rim < rad * rad * 0.35 ? 0.82 : 1.12; r = r * k; g = g * k; bl = bl * k; } }
  ROCK[0] = r; ROCK[1] = g; ROCK[2] = bl;
  return ROCK;
}

// ---- the finer map of a plate world: seen from orbit the 384 x 192 one is magnified to blocks, so a living or barren world also gets 1024 x 512 texels (RGBA8: its color, and its height as a code in alpha, 128 the sea's level, 1000 to the relief unit) read with the card's own filtering, the coast a sharp smooth contour of the height ----
export const HI_W = 1024, HI_H = 512, HI_SEA = 128, HI_K = 1000;
const HI_DIR = [0, 0, 0]; // (the fine map's direction of a texel, filled again for each)
/** The fine map as a generator, a slice at a time: heights from the plates (rivers and lakes carved), then colors with the 384 map's climate and the heights' own steepness. The value is { w, h, rgba }. */
function* plateHiGen(b, s, P, tex) {
  const C = tex.clim, pal = typePalette(b), living = b.type === 'earth_like', N = HI_W * HI_H, hh = new Float32Array(N), rgba = new Uint8Array(N * 4), spots = living ? [] : craterSpots(b, tex.sysSeed);
  const sxy = HI_W / TEX_W, rowLat = (j) => (j / (HI_H - 1) - 0.5) * Math.PI;
  for (let j = 0; j < HI_H; j++) {
    const lat = rowLat(j), cl = Math.cos(lat), sl = Math.sin(lat);
    for (let i = 0; i < HI_W; i++) {
      if ((i & 127) === 127) yield;
      const lon = (i / HI_W) * Math.PI * 2;
      HI_DIR[0] = cl * Math.cos(lon); HI_DIR[1] = sl; HI_DIR[2] = cl * Math.sin(lon); // (one direction array for the map, filled again: terrainUnit reads it at once)
      hh[j * HI_W + i] = terrainUnit(P, HI_DIR, false);
    }
  }
  const M = C.M, relKm = C.relKm;
  for (let j = 0; j < HI_H; j++) {
    const lat = rowLat(j), cl = Math.cos(lat), sl = Math.sin(lat);
    for (let i = 0; i < HI_W; i++) {
      if ((i & 127) === 127) yield;
      const lon = (i / HI_W) * Math.PI * 2, x = cl * Math.cos(lon), z = cl * Math.sin(lon), k = j * HI_W + i, u = hh[k];
      const ie = j * HI_W + (i + 1) % HI_W, iw = j * HI_W + (i + HI_W - 1) % HI_W, is = Math.min(HI_H - 1, j + 1) * HI_W + i, ino = Math.max(0, j - 1) * HI_W + i;
      let c, code;
      if (living) {
        const steep = clamp01(hypot2(u - hh[ie], u - hh[is]) * 7 * sxy - 0.15), pg = C.pg ? pgClimAt(C.pg, [x, sl, z]) : null; // (pg: the planet generator's climate, terrain version 4)
        const tc = pg ? pg.tSea - PG_LAPSE * Math.max(0, u) * relKm : tempAtLat(M, lat) + tWobble(P.seed, x, sl, z) - LAPSE * Math.max(0, u - 0.04) * relKm, rain = pg ? pg.rain : rainNear(C, lat, lon);
        HI_DIR[0] = x; HI_DIR[1] = sl; HI_DIR[2] = z;
        const rv = riverAt(P, HI_DIR); // (the land's color asked straight, not through a closure made for each texel)
        if (u >= 0) { c = pg ? landColorPg(tc, rain, u, steep, 0.004) : landColor(tc, rain, u, steep, 0.004); if (rv > 0.08 && tc > -8) c = mix(c, [64, 112, 158], Math.min(1, rv * 1.2) * 0.85); }
        else { // (under the sea: the shore's land color run out under the water, so the filter doesn't bleed blue over the beach; deeper, the sea's)
          c = pg ? landColorPg(tc, rain, 0.002, 0, 0.004) : landColor(tc, rain, 0.002, 0, 0.004);
          let w = mix(pal.ocean, pal.shallow, clamp01(1 + u * 5) ** 2); if (tc < -7) w = mix(w, pal.ice, clamp01((-7 - tc) / 9));
          c = mix(c, w, smooth01(0, 0.05, -u));
        }
        c = mul(c, 0.9 + 0.2 * fbm3(x * 14, sl * 14, z * 14, s + 3, 2));
        code = Math.max(1, Math.min(255, Math.round(HI_SEA + u * HI_K)));
      } else {
        const steep = clamp01(hypot2(u - hh[ie], u - hh[is]) * 7 * sxy - 0.15);
        c = rockColor(b, pal, s, spots, x, sl, z, u, steep, (hh[ie] - hh[iw]) * sxy, (hh[is] - hh[ino]) * sxy);
        code = 255;
      }
      const o = k * 4; rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2]; rgba[o + 3] = code;
    }
  }
  return { w: HI_W, h: HI_H, rgba };
}
/** The rain at a latitude and longitude from the 384 map's, bilinear over the land's texels (the sea's zeros count for next to nothing, as groundBiome has it). */
function rainNear(C, lat, lon) {
  let fu = (lon / (Math.PI * 2)) * TEX_W - 0.5; fu = ((fu % TEX_W) + TEX_W) % TEX_W;
  const fv = Math.max(0, Math.min(TEX_H - 1, (lat / Math.PI + 0.5) * (TEX_H - 1))), i0 = Math.floor(fu), j0 = Math.min(TEX_H - 2, Math.floor(fv)), a = fu - i0, b2 = fv - j0, i1 = (i0 + 1) % TEX_W;
  let sw = 0, sr = 0;
  for (let q = 0; q < 4; q++) { const k = (j0 + (q >> 1)) * TEX_W + (q & 1 ? i1 : i0), w = ((q & 1) ? a : 1 - a) * ((q >> 1) ? b2 : 1 - b2) * (C.h[k] >= 0 ? 1 : 0.02); sw += w; sr += w * C.rain[k]; }
  return sw > 0 ? sr / sw : 0;
}
/** A world's texture from its look: its face's colors, and its clouds, glow and seas where the look has them. */
function lookTexture(b, L, s) { return runSync(lookTextureGen(b, L, s)); }
const LOOK_SLICE_MS = 1, sliceClock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
function* lookTextureGen(b, L, s) {
  const pal = L.palette, N = TEX_W * TEX_H;
  const data = new Uint8ClampedArray(N * 3);
  const clouds = L.clouds === 'face' ? new Uint8ClampedArray(N) : null, cloudK = L.cloudK ?? 235;
  const glow = L.glow ? new Uint8ClampedArray(N) : null; // (what glows of its own, 0..255)
  const sea = L.sea ? new Uint8Array(N) : null;
  // (slices of LOOK_SLICE_MS, for plainTextureJob, the clock read every 16 texels: the whole map is 50 ms with a plain look and several times that with the cratered or
  // noisier ones (the Moon's ~90 µs a texel here), so the old eight rows a slice were up to 70 ms in one frame: docs/engine/hitches.md. The texels are the same.)
  let t0 = sliceClock();
  for (let j = 0; j < TEX_H; j++) {
    const lat = (j / (TEX_H - 1) - 0.5) * Math.PI;
    for (let i = 0; i < TEX_W; i++) {
      if ((i & 15) === 0 && sliceClock() - t0 > LOOK_SLICE_MS) { yield; t0 = sliceClock(); }
      const lon = (i / TEX_W) * Math.PI * 2;
      const x = Math.cos(lat) * Math.cos(lon), y = Math.sin(lat), z = Math.cos(lat) * Math.sin(lon);
      const f = L.face(pal, s, x, y, z, b), c = f.c || f, k = j * TEX_W + i, o = k * 3;
      data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2];
      if (glow) glow[k] = f.glow * 255;
      if (clouds) clouds[k] = f.cloud * cloudK;
      if (sea) sea[k] = f.sea ? 1 : 0;
    }
  }
  return { data, clouds, cloudC: L.cloudC || null, glow, glowC: glow ? pal.glow : null, sea };
}
/** The white of clouds, or a look's own color for its haze (Venus's, Titan's). */
export const CLOUD_C = [240, 242, 245];
const cloudColor = (tex) => tex.cloudC || CLOUD_C;
/** How thick a world's air is drawn at its limb (0..1): its look's, or by its atmosphere (or a giant's own). */
export function airK(b) {
  const k = lookAir(b);
  return k != null ? k : ATMO[b.atmosphere] || 0;
}
/** The color of a world's air at its limb: its look's, Mavis 1102's violet haze, blue for a living world's, else from its colors. */
export function rimOf(b) {
  const L = lookOf(b), pal = typePalette(b);
  if (L && L.rim) return L.rim;
  if (pal.halo) return pal.halo;
  return b.type === 'earth_like' || b.type === 'water_world' ? [120, 170, 255] : mix(pal.c || pal.base || [200, 200, 220], [200, 220, 255], 0.5);
}
/** The color of a world's sky seen from inside its air: its look's, or its limb's. */
export const skyOf = (b) => { const L = lookOf(b); return (L && L.sky) || rimOf(b); };

const ATMO = { thin: 0.35, thick: 0.8, giant: 0.6 };
const planetCanvasCache = new Map();

function ringGeom(b, sysSeed) {
  const h = strHash(`${sysSeed}:${b.id}:ring`);
  // a world made by hand with rings of its own (Mavis 1102's: authored.js): its edges and its count of ringlets; or its
  // real bands and gaps (Sol's worlds': sol.js), read by ringProfile
  if (b.ring) return { flat: 0.32, tilt: 0.14, inner: b.ring.inner, outer: b.ring.outer, ringlets: b.ring.ringlets, tint: b.ring.tint || [198, 190, 206], bands: b.ring.bands, gaps: b.ring.gaps, authored: true };
  return { flat: 0.18 + hash(h, 1) * 0.22, tilt: (hash(h, 2) - 0.5) * 0.5, inner: 1.35, outer: 2.2 + hash(h, 3) * 0.4, tint: mix([200, 185, 160], [170, 175, 185], hash(h, 4)) };
}

/**
 * Draw a body at screen (x, y) with pixel radius r. `light` is the unit
 * direction to the star in view space (x right, y up, z toward viewer).
 */
export function drawBody(ctx, x, y, r, b, light, sysSeed, t) {
  const pal = typePalette(b);
  if (r < 1.2) {
    const base = pal.a || pal.ocean || pal.base;
    const lit = clamp01(0.3 + 0.7 * (light[2] * 0.5 + 0.5));
    px(ctx, mul(base, 0.5 + lit), x, y, Math.min(1, 0.4 + r));
    return;
  }
  const ring = b.rings ? ringGeom(b, sysSeed) : null;
  const ext = ring ? r * ring.outer : r * 1.08;
  const bx0 = Math.max(0, Math.floor(x - ext)), bx1 = Math.min(W - 1, Math.ceil(x + ext));
  const by0 = Math.max(0, Math.floor(y - ext)), by1 = Math.min(H - 1, Math.ceil(y + ext));
  if (bx1 < bx0 || by1 < by0) return;
  const spinKey = Math.floor(t / 20), g = GRAIN; // (painted in the grain's pixels: a render scale's, finer)
  const key = `${sysSeed}:${b.id}:${Math.round(x)}:${Math.round(y)}:${Math.round(r * 2)}:${light.map((v) => Math.round(v * 40)).join(',')}:${spinKey}:${g}`;
  let cached = planetCanvasCache.get(b.id);
  const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
  if (!cached || cached.key !== key) {
    const cw = Math.round(bw * g), ch = Math.round(bh * g);
    const cv = (cached && cached.canvas.width === cw && cached.canvas.height === ch) ? cached.canvas : makeCanvas(cw, ch);
    const cctx = cv.getContext('2d');
    const img = cctx.createImageData(cw, ch);
    paintBody(img.data, cw, ch, bx0, by0, x, y, r, b, light, sysSeed, t, ring, g);
    cctx.putImageData(img, 0, 0);
    cached = { key, canvas: cv };
    planetCanvasCache.set(b.id, cached);
    if (planetCanvasCache.size > 24) planetCanvasCache.delete(planetCanvasCache.keys().next().value);
  }
  if (g === 1) ctx.drawImage(cached.canvas, bx0, by0);
  else ctx.drawImage(cached.canvas, bx0, by0, bw, bh);
}

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
export { makeCanvas };

function sampleTex(data, u, v) {
  const i0 = Math.floor(u), j0 = Math.floor(v);
  const i1 = (i0 + 1) % TEX_W, j1 = Math.min(TEX_H - 1, j0 + 1);
  const fu = u - i0, fv = v - j0;
  const a = (j0 * TEX_W + i0) * 3, b = (j0 * TEX_W + i1) * 3, c = (j1 * TEX_W + i0) * 3, d = (j1 * TEX_W + i1) * 3;
  const out = [0, 0, 0];
  for (let k = 0; k < 3; k++) out[k] = (data[a + k] * (1 - fu) + data[b + k] * fu) * (1 - fv) + (data[c + k] * (1 - fu) + data[d + k] * fu) * fv;
  return out;
}
function sampleCloud(data, u, v) {
  const i0 = Math.floor(u), j0 = Math.floor(v);
  const i1 = (i0 + 1) % TEX_W, j1 = Math.min(TEX_H - 1, j0 + 1);
  const fu = u - i0, fv = v - j0;
  return (data[j0 * TEX_W + i0] * (1 - fu) + data[j0 * TEX_W + i1] * fu) * (1 - fv) + (data[j1 * TEX_W + i0] * (1 - fu) + data[j1 * TEX_W + i1] * fu) * fv;
}

function paintBody(d, cw, ch, bx0, by0, x, y, r, b, light, sysSeed, t, ring, g = 1) {
  const tex = texture(b, sysSeed);
  const spin = (t / 600) % (Math.PI * 2) + hash(strHash(b.id), 9) * 6;
  const cloudSpin = spin * 1.35;
  const atmo = airK(b);
  const pal = typePalette(b), L = lookOf(b), cloudC = cloudColor(tex);
  const rimC = L && L.rim ? L.rim : b.type === 'earth_like' || b.type === 'water_world' ? [120, 170, 255] : mix(pal.c || pal.base || [200, 200, 220], [200, 220, 255], 0.5);
  const [lx, ly, lz] = light;
  const ll = Math.hypot(lx, ly, lz) || 1;
  const Lx = lx / ll, Ly = ly / ll, Lz = lz / ll;
  const cosT = Math.cos(ring ? ring.tilt : 0), sinT = Math.sin(ring ? ring.tilt : 0);
  for (let j = 0; j < ch; j++) {
    const sy = by0 + j / g;
    for (let i = 0; i < cw; i++) {
      const sx = bx0 + i / g;
      const dx = (sx - x) / r, dy = (sy - y) / r;
      const q = dx * dx + dy * dy;
      const o = (j * cw + i) * 4;
      let col = null;
      let alpha = 0;
      // ring coordinates
      let ringA = 0, ringFront = false, ringC = null;
      if (ring) {
        const u = dx * cosT + dy * sinT;
        const v = -dx * sinT + dy * cosT;
        const rr = Math.sqrt(u * u + (v / ring.flat) * (v / ring.flat));
        if (rr > ring.inner && rr < ring.outer) {
          ringA = ringProfile(ring, rr, 1 / (r * g));
          ringFront = v > 0;
          ringC = mul(ring.tint, 0.55 + 0.6 * clamp01(Lz * 0.5 + 0.6));
        }
      }
      if (q <= 1) {
        const nz = Math.sqrt(1 - q);
        const nx = dx, ny = -dy;
        // texture lookup on the rotating sphere
        const lon = Math.atan2(nz, nx) + spin;
        const lat = Math.asin(Math.max(-1, Math.min(1, ny)));
        const fu = (((lon / (Math.PI * 2)) * TEX_W) % TEX_W + TEX_W) % TEX_W;
        const fv = Math.max(0, Math.min(TEX_H - 1.001, (lat / Math.PI + 0.5) * (TEX_H - 1)));
        let c = sampleTex(tex.data, fu, fv);
        // fine surface detail so close approaches never look like a blown-up texture
        if (r > 120) c = mul(c, 0.93 + 0.14 * noise3(nx * r * 0.12, ny * r * 0.12, nz * r * 0.12, 17));
        if (tex.clouds) {
          const cu = ((((Math.atan2(nz, nx) + cloudSpin) / (Math.PI * 2)) * TEX_W) % TEX_W + TEX_W) % TEX_W;
          const ca = sampleCloud(tex.clouds, cu, fv) / 255;
          if (ca > 0) c = mix(c, cloudC, ca);
        }
        const lam = nx * Lx + ny * Ly + nz * Lz;
        const shade = clamp01(lam * 1.05 + 0.04);
        col = mul(c, 0.06 + shade);
        // terminator glow & atmosphere rim
        if (atmo > 0) {
          const rim = Math.pow(1 - nz, 3) * atmo;
          col = mix(col, rimC, rim * clamp01(lam + 0.35));
        }
        // planet shadow on rings is skipped; ring in front over the disc
        if (ringA > 0 && ringFront) col = mix(col, ringC, ringA * 0.85);
        alpha = 1;
      } else {
        if (atmo > 0 && q < 1.12) {
          const k = (1 - (Math.sqrt(q) - 1) / 0.06) * atmo * 0.55;
          const lamEdge = clamp01(dx * Lx - dy * Ly + 0.3);
          if (k > 0) { col = rimC; alpha = clamp01(k * lamEdge); }
        }
        if (ringA > 0) { col = col ? mix(col, ringC, ringA) : ringC; alpha = Math.max(alpha, ringA * 0.9); }
      }
      if (col) { d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = alpha * 255; }
    }
  }
}

// ───────────────────────── scenes ─────────────────────────
/**
 * Paint the space scene for a view model into the full frame.
 * `yaw` turns the virtual camera (each room's viewports look a different way).
 */
export function drawSpaceScene(ctx, view, t, { yaw = 0, pitch = 0, parallax = 0, pick = false } = {}) {
  ctx.fillStyle = '#020308';
  ctx.fillRect(0, 0, W, H);
  if (view.scene === 'void') { drawVoid(ctx, t, yaw); return; }
  if (view.scene === 'hyperspace') { drawHyperspace(ctx, view, t); return; }
  if (view.scene === 'docked') { drawHangar(ctx, view, t, yaw); return; }
  const y0 = yaw + parallax;
  drawStarfield(ctx, view.seed, view.heading + y0, pitch, { speed: view.speed, sky: view.sky, chart: view.chart });
  for (const o of view.objects) {
    const p = project(o.bearing, o.elev, y0, pitch);
    if (!p) continue;
    const r = angToPx(o.angR);
    if (p.x + r < -W || p.x - r > 2 * W) continue;
    if (o.kind === 'station') { drawStation(ctx, p.x, p.y, Math.max(1.5, r), o, t); continue; }
    if (pick && p.x > -r && p.x < W + r) registerSkyPick(o, p.x, p.y, r, view.sys);
    if (o.kind === 'star') drawStar(ctx, p.x, p.y, o.angR, o.star, t, 1 + (view.glare || 0));
    else drawBody(ctx, p.x, p.y, r, o.body, o.light, view.seed, t);
  }
  if (view.combat || view.boom !== undefined) drawCombat(ctx, view, t, y0, pitch);
  if (view.captive) drawCaptive(ctx, view.captive, t, y0, pitch);
  if (view.charging > 0) {
    // warp drive spool: the view starts to bloom and shiver
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, [140, 170, 255], W / 2, H / 2, 60 + 140 * view.charging, 0.25 * view.charging);
    ctx.globalCompositeOperation = 'source-over';
  }
}

/** Where attacker number i is, wheeling round the ship on its own looping path. */
function foeAt(i, t, yaw, pitch) {
  const k = i * 2.1;
  const bearing = Math.sin(t * 0.35 + k) * 0.9 + Math.sin(t * 0.13 + i) * 0.4;
  const elev = 0.06 + Math.sin(t * 0.5 + i * 1.7) * 0.08 + (i ? (i % 2 ? 0.05 : -0.05) : 0);
  return project(bearing, elev, yaw, pitch);
}

function wedge(ctx, p, s, dir, hull, drive) {
  ctx.fillStyle = css(hull);
  ctx.beginPath(); ctx.moveTo(p.x + dir * s, p.y); ctx.lineTo(p.x - dir * s, p.y - s * 0.45); ctx.lineTo(p.x - dir * s * 0.7, p.y); ctx.lineTo(p.x - dir * s, p.y + s * 0.45); ctx.closePath(); ctx.fill();
  ctx.globalCompositeOperation = 'lighter';
  glow(ctx, drive, p.x - dir * s, p.y, 4, 0.7);
  ctx.globalCompositeOperation = 'source-over';
}

/** A ship with its drive shot out, tumbling slowly alongside: no drive glow, a distress light, sparks from the stern. */
function drawCaptive(ctx, c, t, yaw, pitch) {
  const p = project(0.32, 0.05, yaw, pitch);
  if (!p) return;
  // close alongside: big in the frame, lit on one face, the other in shadow
  const s = c.cls === 'gunship' ? 26 : c.cls === 'raider' ? 21 : 16;
  const a = t * 0.06;
  const pt = (u, v) => [p.x + Math.cos(a) * u * s - Math.sin(a) * v * s * 0.6, p.y + Math.sin(a) * u * s * 0.35 + Math.cos(a) * v * s * 0.6];
  const tri = (pts, c2) => { ctx.fillStyle = css(c2); ctx.beginPath(); pts.forEach(([u, v], i) => { const [x, y] = pt(u, v); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.closePath(); ctx.fill(); };
  const lit = 0.75 + 0.25 * Math.sin(a * 3);
  tri([[1, 0], [-1, -0.45], [-0.7, 0]], mul([120, 124, 134], lit));
  tri([[1, 0], [-0.7, 0], [-1, 0.45]], mul([70, 72, 80], lit));
  for (let i = 0; i < 4; i++) { const [x, y] = pt(0.5 - i * 0.3, -0.1); px(ctx, [60, 64, 72], x, y); } // panel seams
  // the drive housing, dark and scorched where the shots went in
  const [sx, sy] = pt(-0.85, 0);
  ctx.fillStyle = css([30, 28, 26]); ctx.fillRect(Math.round(sx - 2), Math.round(sy - 2), 4, 4);
  const [bx, by] = pt(-0.9, 0);
  if (Math.sin(t * 2.2) > 0.4) px(ctx, [255, 80, 60], pt(0.2, -0.2)[0], pt(0.2, -0.2)[1]);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 4; i++) if (hash(i, Math.floor(t * 5), 21) > 0.6) px(ctx, [255, 200, 120], bx + (hash(i, 2, Math.floor(t * 5)) - 0.5) * 6, by + (hash(i, 3, Math.floor(t * 5)) - 0.5) * 6, 0.8);
  ctx.globalCompositeOperation = 'source-over';
  // the prisoner coming across on a line, in a suit
  if (c.crossing) { const u = (t * 0.05) % 1; px(ctx, [230, 230, 236], p.x + (W / 2 - p.x) * u * 0.5, p.y + (H - 30 - p.y) * u * 0.5); }
}

/** The attackers wheeling round the ship, the guns' fire both ways, security coming in, and the end of it. */
function drawCombat(ctx, view, t, yaw, pitch) {
  if (view.boom !== undefined) {
    const p = foeAt(view.boomSlot || 0, t, yaw, pitch);
    if (p) {
      const k = view.boom / 6;
      ctx.globalCompositeOperation = 'lighter';
      glow(ctx, [255, 200, 120], p.x, p.y, 10 + 60 * k, 0.8 * (1 - k));
      for (let i = 0; i < 24; i++) { const a = hash(i, 1, 9) * Math.PI * 2, r = (6 + 50 * hash(i, 2, 9)) * k; px(ctx, [255, 220, 160], p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, 1 - k); }
      ctx.globalCompositeOperation = 'source-over';
    }
  }
  const c = view.combat;
  if (!c) return;
  const live = c.foes.filter((f) => !f.gone);
  let tp = null;
  for (const f of live) {
    const p = foeAt(f.slot, t, yaw, pitch);
    if (!p) continue;
    // an attacker: a small dark wedge with a hot drive; the wing in lighter ships
    const s = f.cls === 'gunship' ? 9 : f.cls === 'raider' ? 7 : f.role === 'wing' ? 4 : 5;
    const dir = Math.cos(t * 0.35 + f.slot * 2.1) > 0 ? 1 : -1;
    wedge(ctx, p, s, dir, [70, 74, 82], [255, 140, 60]);
    if (f.slot === c.target) tp = p;
    // their fire, toward us (held while we drop the cargo)
    if (!c.submitting && Math.sin(t * 5.3 + f.slot * 1.3) > 0.2) { ctx.globalCompositeOperation = 'lighter'; line(ctx, [120, 255, 140], p.x, p.y, W / 2 + Math.sin(t * 7 + f.slot) * 60, H - 10, 0.7); ctx.globalCompositeOperation = 'source-over'; }
  }
  ctx.globalCompositeOperation = 'lighter';
  // ours, from the hardpoints, into the current target
  if (tp && c.firing && Math.sin(t * 6.1 + 1) > -0.2) { line(ctx, [255, 120, 80], W / 2 - 70, H, tp.x, tp.y, 0.8); line(ctx, [255, 120, 80], W / 2 + 70, H, tp.x, tp.y, 0.6); glow(ctx, [255, 160, 100], tp.x, tp.y, 6, 0.5); }
  ctx.globalCompositeOperation = 'source-over';
  // system security: pale ships with blue drives, working the same target
  for (let i = 0; i < (c.patrol || 0); i++) {
    const p = project(Math.sin(t * 0.28 + i * 2.7 + 1) * 1.1, 0.12 + Math.sin(t * 0.4 + i) * 0.06, yaw, pitch);
    if (!p) continue;
    const dir = Math.cos(t * 0.28 + i * 2.7 + 1) > 0 ? 1 : -1;
    wedge(ctx, p, 6, dir, [200, 206, 214], [120, 170, 255]);
    if (tp && Math.sin(t * 4.7 + i * 2) > 0) { ctx.globalCompositeOperation = 'lighter'; line(ctx, [140, 190, 255], p.x, p.y, tp.x, tp.y, 0.7); ctx.globalCompositeOperation = 'source-over'; }
  }
  // dropping the cargo: canisters tumbling away below the ship
  if (c.submitting) {
    for (let i = 0; i < 8; i++) {
      const u = (t * 0.12 + i / 8) % 1, sz = Math.max(1, Math.round(4 * (1 - u * 0.7)));
      const q = project((hash(i, 4, 7) - 0.5) * 0.7 * u + 0.05, 0.015 + 0.09 * u + 0.02 * hash(i, 5, 7), yaw, pitch);
      if (!q) continue;
      const x = q.x, y = q.y + Math.sin(t + i) * 1.5;
      ctx.fillStyle = css([190, 170, 110], 1 - u * 0.8); ctx.fillRect(Math.round(x), Math.round(y), sz + 1, sz);
      if (Math.sin(t * 4 + i * 1.7) > 0.6) px(ctx, [255, 120, 80], x + sz, y, 1 - u); // each canister's locator beacon
    }
  }
  // hits on our shield: a blue ripple across the view (or sparks off the plating with the shield down)
  if (!c.submitting && live.length && Math.sin(t * 5.3) > 0.85) {
    ctx.globalCompositeOperation = 'lighter';
    if (!c.shieldDown) glow(ctx, [110, 170, 255], W / 2 + Math.sin(t * 7) * 60, H - 30, 70, 0.22);
    else for (let i = 0; i < 20; i++) px(ctx, [255, 200, 120], W / 2 + (hash(i, Math.floor(t * 9), 3) - 0.5) * 160, H - 20 - hash(i, 2, Math.floor(t * 9)) * 40, 0.8);
    ctx.globalCompositeOperation = 'source-over';
  }
}

/** A station: a slowly turning many-sided hull, its docking slot lit, running lights blinking. */
export function drawStation(ctx, x, y, r, o, t) {
  if (r < 3) {
    px(ctx, [200, 205, 215], x, y);
    if (Math.sin(t * 3 + o.seed) > 0.5) px(ctx, [120, 255, 150], x + 1, y);
    return;
  }
  const spin = t * 0.05 + (o.seed % 100) / 100;
  const n = 8;
  const pt = (i, k = 1) => { const a = spin + (i / n) * Math.PI * 2; return [x + Math.cos(a) * r * k, y + Math.sin(a) * r * k * 0.92]; };
  for (let i = 0; i < n; i++) {
    // faces lit from one side
    const a = spin + ((i + 0.5) / n) * Math.PI * 2;
    const lit = 0.45 + 0.4 * Math.max(0, Math.cos(a - 2.4));
    ctx.fillStyle = css(mul([150, 156, 168], lit));
    ctx.beginPath(); const [ax, ay] = pt(i), [bx, by] = pt(i + 1); ctx.moveTo(x, y); ctx.lineTo(ax, ay); ctx.lineTo(bx, by); ctx.closePath(); ctx.fill();
  }
  // window rows round the hull
  if (r > 10) for (let i = 0; i < 40; i++) { const a = spin + (i / 40) * Math.PI * 2; const k = 0.55 + 0.3 * hash(i, 1, o.seed); px(ctx, [255, 220, 160], x + Math.cos(a) * r * k, y + Math.sin(a) * r * k * 0.92, 0.7); }
  // the docking slot turns with the station; through it, the lit hangar inside
  const sw = r * 0.5, sh = Math.max(1.5, r * 0.18), ca = Math.cos(spin), sa = Math.sin(spin);
  const at = (u, v) => [x + u * ca - v * sa, y + (u * sa + v * ca) * 0.92];
  ctx.fillStyle = css([58, 54, 44]);
  ctx.beginPath();
  [[-sw / 2, -sh / 2], [sw / 2, -sh / 2], [sw / 2, sh / 2], [-sw / 2, sh / 2]].forEach(([u, v], i) => { const [qx, qy] = at(u, v); if (i) ctx.lineTo(qx, qy); else ctx.moveTo(qx, qy); });
  ctx.closePath(); ctx.fill();
  if (r > 18) {
    // the hangar's far wall, darker toward the edges, and its floodlights
    ctx.fillStyle = css([24, 24, 22]);
    ctx.beginPath();
    [[-sw / 2 + 1, -sh / 2 + 1], [sw / 2 - 1, -sh / 2 + 1], [sw / 2 - 1, -sh / 4], [-sw / 2 + 1, -sh / 4]].forEach(([u, v], i) => { const [qx, qy] = at(u, v); if (i) ctx.lineTo(qx, qy); else ctx.moveTo(qx, qy); });
    ctx.closePath(); ctx.fill();
    for (let i = 0; i < 6; i++) { const [qx, qy] = at(-sw / 2 + (sw * (i + 0.5)) / 6, -sh / 2 + 1); px(ctx, [255, 240, 210], qx, qy, 0.9); }
    for (let i = 0; i < 4; i++) { const [qx, qy] = at(-sw / 2 + (sw * (i + 0.5)) / 4, sh / 2 - 1); px(ctx, Math.sin(t * 2 + i) > 0 ? [120, 230, 255] : [200, 160, 60], qx, qy, 0.8); }
  }
  const on = Math.sin(t * 4) > 0;
  for (let v = -sh / 2; v <= sh / 2; v += 0.7) {
    const [ax, ay] = at(-sw / 2 - 1, v), [bx, by] = at(sw / 2 + 1, v);
    px(ctx, on ? [90, 255, 140] : [40, 90, 50], ax, ay); px(ctx, on ? [255, 80, 70] : [90, 40, 40], bx, by);
  }
  if (r > 40) { ctx.globalCompositeOperation = 'lighter'; glow(ctx, [180, 220, 255], x, y, sw * 0.6, 0.15); ctx.globalCompositeOperation = 'source-over'; }
}

/** Inside a station's hangar: walls, gantries, pad lights, another ship on a far pad. */
export function drawHangar(ctx, view, t, yaw = 0) {
  const off = Math.round(((yaw % (Math.PI * 2)) / (Math.PI * 2)) * W * 2);
  for (let y = 0, q = 1 / GRAIN; y < H; y += q) { const k = y / H; rect(ctx, mix([34, 38, 46], [58, 62, 70], k), 0, y, W, q); }
  // wall ribs and gantries
  for (let i = -2; i < 12; i++) { const x = ((i * 48 - off) % (W + 96) + W + 96) % (W + 96) - 48; rect(ctx, [26, 28, 34], x, 0, 6, H); rect(ctx, [72, 76, 86], x + 6, 0, 1, H); }
  for (const yy of [26, 58]) rect(ctx, [44, 48, 56], 0, yy, W, 4);
  // floodlights
  for (let i = 0; i < 6; i++) { const x = ((i * 64 + 20 - off) % W + W) % W; rect(ctx, [240, 236, 220], x - 6, 12, 12, 2); ctx.globalCompositeOperation = 'lighter'; glow(ctx, [255, 240, 210], x, 16, 34, 0.12); ctx.globalCompositeOperation = 'source-over'; }
  // a far pad with someone else's ship on it
  rect(ctx, [52, 56, 64], 0, 120, W, 60);
  const sx = ((200 - off) % (W + 120) + W + 120) % (W + 120) - 60;
  ctx.fillStyle = css([90, 96, 108]); ctx.beginPath(); ctx.moveTo(sx - 40, 118); ctx.lineTo(sx + 44, 112); ctx.lineTo(sx + 52, 120); ctx.lineTo(sx - 46, 122); ctx.closePath(); ctx.fill();
  // pad markings and their lights
  for (let i = 0; i < 10; i++) { const x = ((i * 36 - off) % W + W) % W; rect(ctx, [200, 160, 60], x, 150, 18, 2); }
  for (let i = 0; i < 16; i++) { const x = ((i * 22 - off) % W + W) % W; px(ctx, Math.sin(t * 2 + i) > 0 ? [120, 230, 255] : [40, 80, 100], x, 140); }
}

export function drawHyperspace(ctx, view, t) {
  const c = hex(view.tunnelColor || '#cfe0ff');
  ctx.fillStyle = css(mul(c, 0.08));
  ctx.fillRect(0, 0, W, H);
  const cx = W / 2, cy = H / 2;
  for (let i = 0; i < 260; i++) {
    const a = hash(i, 1, 5) * Math.PI * 2 + t * 0.15;
    const ph = (hash(i, 2, 5) + t * (0.35 + hash(i, 3, 5) * 0.6)) % 1;
    const r0 = 4 + ph * ph * 260;
    const r1 = r0 * (1.08 + ph * 0.25);
    const col = mix(c, [255, 255, 255], hash(i, 4, 5) * 0.6);
    line(ctx, col, cx + Math.cos(a) * r0, cy + Math.sin(a) * r0 * 0.8, cx + Math.cos(a) * r1, cy + Math.sin(a) * r1 * 0.8, 0.25 + ph * 0.75);
  }
  ctx.globalCompositeOperation = 'lighter';
  glow(ctx, c, cx, cy, 40 + 10 * Math.sin(t * 3), 0.6);
  glow(ctx, [255, 255, 255], cx, cy, 10, 0.8);
  ctx.globalCompositeOperation = 'source-over';
}

let zbTmp = null;
/**
 * A zoom blur over what's drawn (k 0..1): the picture smeared out from its middle, brightening as it goes, the way
 * the system streaks past you into a jump (and back into view out of one).
 */
export function zoomBlur(ctx, k) {
  if (!(k > 0.002)) return;
  const c = ctx.canvas, w = c.width, h = c.height;
  if (!zbTmp || zbTmp.width !== w || zbTmp.height !== h) zbTmp = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = zbTmp.getContext('2d');
  g.clearRect(0, 0, w, h); g.drawImage(c, 0, 0);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const n = 8;
  for (let i = 1; i <= n; i++) {
    const s = 1 + k * 0.6 * (i / n);
    ctx.globalAlpha = (0.2 / n) * (0.4 + k * 1.2);
    ctx.drawImage(zbTmp, w / 2 - (w * s) / 2, h / 2 - (h * s) / 2, w * s, h * s);
  }
  ctx.restore();
}

export function drawVoid(ctx, t, yaw) {
  // deep intergalactic dark: a far, faint band of the galaxy left behind
  for (let i = 0; i < 160; i++) {
    const x = ((hash(i, 1, 404) * W * 3 - yaw * 40 - t * 0.02) % W + W) % W;
    const y = H * 0.55 + (hash(i, 2, 404) - 0.5) * 40 + Math.sin(x * 0.02) * 8;
    px(ctx, [140, 130, 170], x, y, 0.1 + hash(i, 3, 404) * 0.3);
  }
  for (let i = 0; i < 60; i++) px(ctx, [200, 200, 220], hash(i, 5, 404) * W, hash(i, 6, 404) * H, 0.15 + hash(i, 7, 404) * 0.25);
}

export { rect };

/**
 * A ring's ringlets (where it has a count of them) at x radii out: 1 on a ringlet, less in the narrow gap between two.
 * perPx: how many radii a pixel spans there; where a pixel spans more than a ringlet or two they blur to their average
 * (so they don't shimmer), and they show only as you come close.
 */
export function ringletK(G, x, perPx = 0) {
  if (!G || !G.ringlets) return 1;
  const span = G.outer - G.inner, n = G.ringlets, lane = 0.5 + 0.5 * Math.cos(((x - G.inner) / span) * n * Math.PI * 2);
  const sharp = clamp01(1 - (perPx * n * 2) / span); // (the ringlets a pixel spans: past half of one, fading out)
  return 1 - sharp * 0.85 * (1 - lane) ** 4;
}

// ───────── a ring's profile: the one every view of it draws from, and the rocks in it ─────────
/** The band of a world's real rings (G.bands, Sol's) that x radii out falls in, or null (between them, or a ring without). */
export function ringBandAt(G, x) {
  if (!G || !G.bands) return null;
  for (const b of G.bands) if (x >= b.inner && x < b.outer) return b;
  return null;
}
/** The gap in a world's real rings that x radii out falls in (the Cassini Division's Huygens Gap...), or null. */
export const ringGapAt = (G, x) => (G && G.gaps ? G.gaps.find((g) => x >= g.inner && x < g.outer) || null : null);
/**
 * How opaque a ring is x radii out from its world's middle, 0..1: shared by the flight (render.js), the system map
 * (sysmap.js), the old space view (paintBody) and the rocks (rings.js). A world with real rings (G.bands and G.gaps:
 * Sol's) has its bands' own opacities, its gaps empty, each averaged over the perPx radii a pixel spans there (so the
 * Encke Gap, 300 km across, is a dark line from afar and a lane you can fly down up close, never a shimmer), with a
 * fine grain of ringlets showing as you come near. Any other has the noise bands every generated ring has: dim at its
 * inner edge, a gap a little past its middle.
 */
export function ringProfile(G, x, perPx = 0) {
  if (!G.bands) {
    const band = noise3(x * 14, 0, 0, 3);
    return clamp01(0.25 + band * 0.75) * (x < G.inner + 0.12 ? 0.5 : 1) * (Math.abs(x - (G.inner + G.outer) * 0.55) < 0.05 ? 0.2 : 1);
  }
  let k;
  if (perPx <= 0) { const b = ringBandAt(G, x); k = b && !ringGapAt(G, x) ? b.k : 0; }
  else {
    // the pixel's span: each band's share of it, less the gaps' share of the bands they cut
    const lo = x - perPx / 2, hi = x + perPx / 2;
    let sum = 0;
    for (const b of G.bands) { const ov = Math.min(hi, b.outer) - Math.max(lo, b.inner); if (ov > 0) sum += ov * b.k; }
    for (const g of G.gaps || []) {
      const ov = Math.min(hi, g.outer) - Math.max(lo, g.inner);
      if (ov > 0) { const b = ringBandAt(G, (g.inner + g.outer) / 2); if (b) sum -= ov * b.k; }
    }
    k = Math.max(0, sum / perPx);
  }
  if (k <= 0) return 0;
  // (the ringlets within a band: a grain about 100 km across, seen only where a pixel is finer than it)
  const grain = clamp01(1 - perPx * 1200);
  return grain > 0 ? clamp01(k * (1 + grain * 0.5 * (noise3(x * 600, 0, 0, 11) - 0.5))) : k;
}
/** A ring's color x radii out: its band's tint (Sol's), else the ring's own. */
export const ringTintAt = (G, x) => { const b = ringBandAt(G, x); return b ? b.tint : G.tint; };
/** How thick a ring's rocks are x radii out: its band's (none in a dusty band or a gap: Sol's), else its opacity. */
export function ringRocks(G, x) {
  if (!G.bands) return ringProfile(G, x);
  const b = ringBandAt(G, x);
  return b && !ringGapAt(G, x) ? b.rock : 0;
}
export { texture as bodyTexture, ringGeom, ATMO, typePalette, TEX_W, TEX_H };
