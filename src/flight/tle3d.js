// Sprites and elves over a giant's storm (transient luminous events: docs/lightning/RESEARCH.md section 6). A big strike (a superbolt, or the strongest deep flashes) sets them
// off far over the cloud tops, where the hydrogen air is thin enough for the strike's field (a sprite) or its radio pulse (an elf) to make it glow:
//   elf     an expanding ring, ~325-345 km over the 1 bar level, centered over the stroke: under a millisecond in truth, held 60 ms here (three or four frames) so it is seen at 60 fps
//   sprite  a few columns, ~290-305 km up at their bright heads, glowing tops ("jellyfish") above to ~340 km, tendrils hanging down to ~240-255 km; a few to tens of
//           ms, held a few frames, the tops lingering longest (pinker: the Balmer H-alpha line), the tendrils blue-violet (the H2 continuum)
// Heights are scaled by the giant's deck scale (cloudBands k: 1 for Mavis 1102). Juno's UVS saw likely sprites or elves on Jupiter (Giles et al. 2020); the heights are the
// ones predicted for an H2 air (Yair et al. 2009), not measured.
//
// Pure and seeded, planned from the parent flash's own seed when it is made (lightning3d.js newFlash); timed by its clock (its F.ph.dt: s after its first stroke), so the
// same at any frame rate. The pieces are laid in the parent's own local frame (km along its e and s, height over the 1 bar level), so they stay over the storm as you fly.
import { setRowExt, linkRows } from './ribbon-rows.js';

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * The numbers. elf: height (km), its ring's last radius for a superbolt and a deep flash (km), how long it is shown (s), its ring's thickness (km). sprite: its head's height,
 * how far its tendrils hang (km), how long it holds before fading (s), how fast its body and its tops fade (s), how far off its parent it may stand (km). Chances: a superbolt's
 * first stroke, its later ones, a deep flash's first stroke (only the strongest fifth of deep flashes set anything off: DEEP_STRONG).
 */
export const ELF = { z: [325, 345], r: { super: [280, 420], deep: [160, 260] }, life: 0.06, thick: [9, 17] };
export const SPRITE = { head: [290, 305], low: [238, 258], top: [325, 345], hold: [0.035, 0.06], tauB: 0.03, tauT: [0.08, 0.16], off: [8, 45], delay: [0.003, 0.03] };
export const DEEP_STRONG = 0.2;
export const CHANCE = { super: { sprite: [0.85, 0.3], elf: [0.75, 0.25] }, deep: { sprite: 0.6, elf: 0.45 } };

/**
 * A flash's sprites and elves, planned from its seed: [{ type ('elf' | 'sprite'), stroke (which of its strokes set it off), at (s after its first stroke), end (s it lasts),
 * x, y (km off the flash's place, level), k (its strength), seed, ... }]. force: 'sprite', 'elf', 'both' (on its first stroke, nothing else) or 'none'; null: rolled.
 */
export function tlePlan(F, force = null) {
  const out = [], sup = F.kind === 'super', deep = F.kind === 'deep';
  if (force === 'none' || (!force && !sup && !deep)) return out;
  const R = rng((F.seed ^ 0x7e1e5) >>> 0), hk = F.hk || 1, strong = R() < DEEP_STRONG, strokes = F.plan.strokes;
  const span = (a, u) => a[0] + (a[1] - a[0]) * u;
  strokes.forEach((s, i) => {
    // (the same draws for every stroke whatever is chosen, so one choice never moves another)
    const uS = R(), uE = R(), u = [R(), R(), R(), R(), R(), R(), R(), R()];
    let pS = 0, pE = 0;
    if (force) { pS = i === 0 && (force === 'sprite' || force === 'both') ? 1 : 0; pE = i === 0 && (force === 'elf' || force === 'both') ? 1 : 0; }
    else if (sup) { pS = i === 0 ? CHANCE.super.sprite[0] : s.cc > 0 || s.peak > 0.8 ? CHANCE.super.sprite[1] : 0.1; pE = i === 0 ? CHANCE.super.elf[0] : CHANCE.super.elf[1] * s.peak; }
    else if (deep && strong && i === 0) { pS = CHANCE.deep.sprite; pE = CHANCE.deep.elf; }
    const k = (sup ? 1 : 0.55) * (i === 0 ? 1 : s.peak);
    if (uE < pE) {
      const a = 6.2832 * u[0], d = 5 * u[1];
      out.push({ type: 'elf', stroke: i, at: s.t + 0.0003, end: ELF.life, x: Math.cos(a) * d, y: Math.sin(a) * d, z: hk * span(ELF.z, u[2]), r1: hk * span(ELF.r[sup ? 'super' : 'deep'], u[3]), thick: hk * span(ELF.thick, u[4]), k, seed: (F.seed * 31 + i * 7 + 1) >>> 0 });
    }
    if (uS < pS) {
      const a = 6.2832 * u[5], d = span(SPRITE.off, u[6]), hold = span(SPRITE.hold, u[7]), tauT = span(SPRITE.tauT, R());
      // (a sprite lags its stroke: a few ms, longer under a continuing current, which goes on building the charge's moment)
      const delay = span(SPRITE.delay, R()) + (s.cc > 0 ? 0.04 * R() : 0), cols = sup ? 3 + Math.floor(5 * R()) : 1 + Math.floor(3 * R());
      out.push({ type: 'sprite', stroke: i, at: s.t + delay, end: hold + 4 * tauT, hold, tauB: SPRITE.tauB, tauT, x: Math.cos(a) * d, y: Math.sin(a) * d, cols, hk, k, seed: (F.seed * 37 + i * 11 + 3) >>> 0, geo: null });
    }
  });
  return out;
}

/**
 * A sprite's shape, once (local km round its own place, heights over the 1 bar level): [{ a, b, hw (km), part (0 body, 1 top, 2 tendril), f (0..1 down a tendril) }]. Each
 * column a bright head; its body over it; a crown of strands fanning up and out over that and curling over (the jellyfish top); tendrils hanging from the head, wandering
 * as they go down, some forking.
 */
export function spriteShape(ev) {
  if (ev.geo) return ev.geo;
  const R = rng(ev.seed), hk = ev.hk, out = [], spread = hk * (10 + 6 * ev.cols);
  for (let c = 0; c < ev.cols; c++) {
    const cx = ev.x + (R() - 0.5) * 2 * spread, cy = ev.y + (R() - 0.5) * 2 * spread, scale = 0.7 + 0.5 * R();
    const z0 = hk * (SPRITE.head[0] + (SPRITE.head[1] - SPRITE.head[0]) * R()), zt = z0 + hk * (14 + 10 * R()) * scale, zTop = hk * (SPRITE.top[0] + (SPRITE.top[1] - SPRITE.top[0]) * R());
    // the body: the head up to its shoulders, a little crooked
    let p = [cx, cy, z0];
    for (let k = 1; k <= 3; k++) {
      const q = [cx + (R() - 0.5) * 1.5, cy + (R() - 0.5) * 1.5, z0 + ((zt - z0) * k) / 3];
      out.push({ a: p, b: q, hw: hk * (2.5 + 2 * R()) * scale, part: 0, f: 0 });
      p = q;
    }
    // the crown: strands up and out, curling over at the top
    const ns = 4 + Math.floor(3 * R());
    for (let j = 0; j < ns; j++) {
      const a = 6.2832 * (j + R() * 0.6) / ns, ca = Math.cos(a), sa = Math.sin(a), w = hk * (12 + 14 * R()) * scale, up = Math.max(hk * 6, zTop - zt);
      const m = [cx + ca * w * 0.5, cy + sa * w * 0.5, zt + up * 0.7], e = [cx + ca * w, cy + sa * w, zt + up * (0.55 + 0.2 * R())];
      out.push({ a: [cx, cy, zt], b: m, hw: hk * (2.2 + 1.6 * R()) * scale, part: 1, f: 0 }, { a: m, b: e, hw: hk * (2 + 1.4 * R()) * scale, part: 1, f: 0.5 });
    }
    // the tendrils: down from the head, wandering, a few forking
    const nt = 3 + Math.floor(3 * R()), zLow = hk * (SPRITE.low[0] + (SPRITE.low[1] - SPRITE.low[0]) * R());
    for (let j = 0; j < nt; j++) {
      const steps = 4, dz = (z0 - zLow) * (0.6 + 0.4 * R()) / steps;
      let q0 = [cx + (R() - 0.5) * 4, cy + (R() - 0.5) * 4, z0], dx = (R() - 0.5) * 5, dy = (R() - 0.5) * 5;
      for (let k = 1; k <= steps; k++) {
        dx += (R() - 0.5) * 5; dy += (R() - 0.5) * 5;
        const q1 = [q0[0] + dx * hk, q0[1] + dy * hk, q0[2] - dz], f = k / steps;
        out.push({ a: q0, b: q1, hw: hk * (2 - 1.3 * f) * scale, part: 2, f });
        if (k === 2 && R() < 0.5) {
          let b0 = q1, bx = dx + (R() - 0.5) * 10, by = dy + (R() - 0.5) * 10;
          for (let m = 1; m <= 2; m++) { const b1 = [b0[0] + bx * hk, b0[1] + by * hk, b0[2] - dz * 0.8]; out.push({ a: b0, b: b1, hw: hk * 0.5, part: 2, f: 0.5 + 0.25 * m }); b0 = b1; }
        }
        q0 = q1;
      }
    }
  }
  ev.geo = out;
  return out;
}

/** An event's light now (0..1, before its strength and the sky's darkness), at a s after it began, for a part of it (0 body, 1 top, 2 tendril; an elf: -1). */
export function tleEnvelope(ev, a, part = 0) {
  if (a < 0 || a > ev.end) return 0;
  if (ev.type === 'elf') return (1 - a / ev.end) ** 0.8;
  const ramp = Math.min(1, a / 0.003), h = ev.hold;
  if (part === 1) return ramp * 0.8 * (a < h ? 1 : Math.exp(-(a - h) / ev.tauT));
  if (part === 2) return ramp * (a < h ? 1 : Math.exp(-(a - h) / (0.6 * ev.tauB)));
  return ramp * (a < h ? 1 : Math.exp(-(a - h) / ev.tauB));
}

/**
 * Each lit piece of the flash's sprites and elves now: fn(a, b (local km: along e, along s, height), hw (km), light, hue (0 blue-violet, 1 pink)). None before its first
 * stroke, nor under a sunlit sky (F.night). Returns how many it called.
 */
export function eachTle(F, fn) {
  const ph = F.ph;
  if (!ph || ph.phase !== 'stroke' || ph.dt == null || !F.tle || !F.tle.length || !(F.night > 0.01)) return 0;
  const Rr = Math.hypot(F.C[0], F.C[1], F.C[2]) || 1, drop = (x, y) => (x * x + y * y) / (2 * Rr); // (the sphere's curve under a level plane: wide elves follow it)
  let n = 0;
  for (const ev of F.tle) {
    const a = ph.dt - ev.at;
    if (a < 0 || a > ev.end) continue;
    const g = ev.k * F.night;
    if (ev.type === 'elf') {
      // (the ring as the frames catch it: growing out from the stroke's point, fading; brighter here and there round it)
      const u = a / ev.end, r = ev.r1 * (0.3 + 0.7 * Math.sqrt(u)), L = g * 0.22 * tleEnvelope(ev, a), hw = ev.thick * (1 + 0.6 * u), N = 64;
      if (L < 0.004) continue;
      let p0 = null;
      for (let i = 0; i <= N; i++) {
        const th = (6.2832 * i) / N, x = ev.x + Math.cos(th) * r, y = ev.y + Math.sin(th) * r, p = [x, y, ev.z - drop(x, y)];
        if (p0) { fn(p0, p, hw, L * (0.75 + 0.25 * Math.sin(3 * th + ev.seed)), 0); n++; }
        p0 = p;
      }
      continue;
    }
    for (const s of spriteShape(ev)) {
      const L = g * tleEnvelope(ev, a, s.part) * (s.part === 1 ? 0.3 : s.part === 2 ? 0.35 * (1 - 0.5 * s.f) : 0.45);
      if (L < 0.004) continue;
      fn(s.a, s.b, s.hw, L, s.part === 2 ? 0 : 1);
      n++;
    }
  }
  return n;
}

/**
 * The flashes' sprites and elves for the card (gpu-lightning-draw.js), packed as lightning3d.js packFlashes packs its stretches (8 floats: a (camera m), half-width (m), b,
 * light), from row `from` on; the half-width negative for a pink piece; their side rows too (ribbon-rows.js). view { OB, f, r, u }. Returns how many it wrote.
 */
export function packTles(flashes, view, out, from = 0, cap = 4096) {
  let n = from;
  const { OB, f, r, u } = view;
  for (const F of flashes || []) {
    if (!F || !F.b3 || !F.tle || !F.tle.length || !F.ph) continue;
    const d0 = [F.C[0] - OB[0], F.C[1] - OB[1], F.C[2] - OB[2]];
    const cam = (ax) => [ax[0] * r[0] + ax[1] * r[1] + ax[2] * r[2], ax[0] * u[0] + ax[1] * u[1] + ax[2] * u[2], ax[0] * f[0] + ax[1] * f[1] + ax[2] * f[2]];
    const c0 = cam(d0), ce = cam(F.e), cs = cam(F.s), cn = cam(F.n);
    eachTle(F, (a, b, hw, L, hue) => {
      if (n >= cap) return;
      const w = n * 8;
      for (let i = 0; i < 3; i++) {
        out[w + i] = (c0[i] + ce[i] * a[0] + cs[i] * a[1] + cn[i] * a[2]) * 1000;
        out[w + 4 + i] = (c0[i] + ce[i] * b[0] + cs[i] * b[1] + cn[i] * b[2]) * 1000;
      }
      out[w + 3] = hw * 1000 * (hue > 0.5 ? -1 : 1); out[w + 7] = L;
      setRowExt(out, n, L, 0, hw * 1000); // (ribbon-rows.js: the same light and width at both ends, no warmth)
      n++;
    });
  }
  linkRows(out, from, n); // (an elf's ring and a sprite's pieces laid end to end: their joints mitered, not doubled)
  return n - from;
}
