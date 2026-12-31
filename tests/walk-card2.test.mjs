// Walk perf round 2 (docs/engine/walk-perf.md): on foot the card draws a fight (its flashes and the gun in your hand), the ductwork, and the interior's faces in one plane as
// tri() does; the people's pictures are kept while they are the same; the concourse is made ahead while docked. Guarded here: the flashes as primitives plot exactly what the
// old drawFx plotted (kept below as the reference) and the same picture whether filled at once or recorded and replayed; the card's pass for them (its depth test and order);
// the gun's rectangles; the depth's tie rounding; the sprite key and cache; the prefetch's wiring; the tool's scenes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Raster, InteriorRecord, plotFx, pack } from '../src/walk/raster.js';
import { WALK_CARD } from '../src/walk/walk-card.js';

// (a stand-in canvas: textures.js makes its canvases on load; getImageData's calls counted)
const made = [];
globalThis.OffscreenCanvas ??= class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return new Proxy({}, { get: (o, k) => (k === 'getImageData' ? (x, y, w, h) => { made.push(1); return { data: new Uint8ClampedArray(w * h * 4) }; } : o[k] ?? (() => {})), set: (o, k, v) => { o[k] = v; return true; } }); } };
const { WalkView, overRects } = await import('../src/walk/render.js');

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

// The old drawFx (src/walk/render.js before round 2), verbatim but for `this`: the reference the primitives must match pixel for pixel.
function oldDrawFx(self, t) {
  const R = self.raster, wpx = R.w, hpx = R.h;
  const plot = (x, y, z, c) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= wpx || y >= hpx) return; const i = y * wpx + x; if (1 / z >= R.depth[i] - 1e-4) { R.color[i] = c; } };
  const near = (p, q) => {
    // clip a segment to the eye's near side, in view space, and project its ends
    let a = R.view(p), b = R.view(q);
    if (a[2] < 0.06 && b[2] < 0.06) return null;
    if (a[2] < 0.06) { const k = (0.06 - a[2]) / (b[2] - a[2]); a = a.map((v, i) => v + (b[i] - v) * k); }
    if (b[2] < 0.06) { const k = (0.06 - b[2]) / (a[2] - b[2]); b = b.map((v, i) => v + (a[i] - v) * k); }
    const pr = (v) => ({ x: wpx / 2 + (R.focal * v[0]) / v[2], y: hpx / 2 - (R.focal * v[1]) / v[2], z: v[2] });
    return [pr(a), pr(b)];
  };
  for (const e of self.fx) {
    const age = t - e.t0;
    if (e.kind === 'tracer') {
      // a short bright streak running down the shot, there and gone in a tenth of a second
      const life = 0.1, u = age / life;
      if (u >= 1.3) continue;
      const L = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1], e.b[2] - e.a[2]) || 1, len = Math.min(0.45, 3 / L);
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
        const inner = pack(mix(c1, [255, 255, 235], u < 0.35 ? 0.55 : 0.15)), midc = pack(c1), rim = pack(mul(c1, 0.62));
        for (let y = Math.max(0, Math.floor(p.y - rad)); y <= Math.min(hpx - 1, Math.ceil(p.y + rad)); y++) for (let x = Math.max(0, Math.floor(p.x - rad)); x <= Math.min(wpx - 1, Math.ceil(p.x + rad)); x++) {
          const dd = ((x - p.x) ** 2 + (y - p.y) ** 2) / r2;
          if (dd <= 1) plot(x, y, p.z, dd < 0.25 ? inner : dd < 0.7 ? midc : rim);
        }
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
}


/** A corridor for the flashes to hit: floor, walls and an end wall, a door frame in one of them; filled (or recorded) on R. */
function corridor(R) {
  R.begin({ at: [0, 0, 1.6], yaw: 0.05, pitch: -0.03 });
  const tex = { w: 8, h: 8, data: new Uint32Array(64).map((_, i) => 0xff000000 | (i * 0x030507)), wrap: true };
  R.poly([[0, -2, 0], [30, -2, 0], [30, 2, 0], [0, 2, 0]], [[0, 0], [60, 0], [60, 8], [0, 8]], { tex, shade: 0.9 }, 1);
  R.poly([[0, 2, 0], [30, 2, 0], [30, 2, 3], [0, 2, 3]], null, { color: pack([90, 92, 96]) }, 2);
  R.poly([[30, -2, 0], [0, -2, 0], [0, -2, 3], [30, -2, 3]], null, { color: pack([80, 84, 90]) }, 3);
  R.poly([[12, -2, 0], [30, -2, 0], [30, 2, 0], [12, 2, 0]].map((p) => [p[0], p[1], 0]), null, { color: pack([70, 70, 70]) }, 4);
  R.poly([[30, -2, 0], [30, 2, 0], [30, 2, 3], [30, -2, 3]], [[0, 8], [8, 8], [8, 0], [0, 0]], { tex, shade: 1.2 }, 5);
  R.poly([[8, 1.9, 0], [9, 1.9, 0], [9, 1.9, 2.1], [8, 1.9, 2.1]], null, { color: pack([30, 32, 36]) }, 6);
}
const FX = (t) => [
  { kind: 'tracer', a: [0.6, 0.2, 1.4], b: [40, -1, 1.9], t0: t - 0.05, color: [255, 120, 60] }, { kind: 'tracer', a: [25, 3, 1.6], b: [0.5, -0.5, 1.5], t0: t - 0.08, color: [90, 220, 255] },
  { kind: 'boom', at: [4, -1.2, 1.3], r: 3, t0: t - 0.1, seed: 3.1 }, { kind: 'boom', at: [9, 2, 1.6], r: 3, t0: t - 0.4, seed: 7.7 }, { kind: 'boom', at: [16, -2, 2.1], r: 5, t0: t - 0.9, big: true, seed: 1.3 },
  { kind: 'boom', at: [6, 3, 1], r: 2, t0: t - 0.3, nade: 'emp', seed: 5.5 }, { kind: 'boom', at: [29.9, 0, 1], r: 2, t0: t - 0.2, nade: 'flash', seed: 2.2 },
  { kind: 'nade', at: [3, 0.3, 1.2], t0: t }, { kind: 'flash', at: [5, -0.8, 1.6], t0: t - 0.03, color: [255, 230, 160] }, { kind: 'flash', at: [14, 1.5, 1.8], t0: t - 0.01 },
];

test('the flashes as primitives plot exactly what the old drawFx plotted, filled at once or recorded and replayed', () => {
  const W = 320, H = 180, t = 100.25;
  const old = new Raster(W, H, 160); corridor(old); oldDrawFx({ raster: old, fx: FX(t) }, t);
  const now = new Raster(W, H, 160); corridor(now); const L = WalkView.prototype.fxPrims.call({ raster: now, fx: FX(t) }, t);
  assert.ok(L.some((e) => e.k === 1) && L.some((e) => e.k === 0), 'discs and pixels');
  plotFx(now, L);
  let lit = 0;
  for (let k = 0; k < W * H; k++) { assert.equal(now.color[k], old.color[k], `pixel ${k % W},${(k / W) | 0}`); if (old.color[k] !== 0) lit++; }
  assert.ok(lit > 10000);
  const bare = new Raster(W, H, 160); corridor(bare);
  let hit = 0; for (let k = 0; k < W * H; k++) if (bare.color[k] !== old.color[k]) hit++;
  assert.ok(hit > 2000, `the flashes cover ${hit} pixels (some hidden by the walls: the depth test at work)`);
  // recorded (the card's way): no triangle filled, the flashes kept beside the triangles; replay() (the card refused) the same picture again
  const R = new Raster(W, H, 160), rec = new InteriorRecord(); R.rec = rec; corridor(R);
  rec.fx = WalkView.prototype.fxPrims.call({ raster: R, fx: FX(t) }, t);
  assert.equal(R.fills, 0, 'nothing filled on the processor while recording');
  R.replay();
  for (let k = 0; k < W * H; k++) assert.equal(R.color[k], old.color[k]);
  rec.clear(); assert.deepEqual(rec.fx, []);
});

test('the card\'s pass for the flashes: after the triangles, tested against their depth as plotFx tests (1e-4), writing neither depth nor 1/z; the gun after the end', () => {
  const ig = src('src/walk/interior-gl.js');
  assert.match(ig, /run\(rec\.list, false\);\n\s*if \(rec\.fx && rec\.fx\.length\) \{/, 'the flashes right after the interior\'s triangles (before the occlusion and the fog, as the processor\'s plots were)');
  assert.match(ig, /gl\.drawBuffers\(\[gl\.COLOR_ATTACHMENT0, gl\.NONE\]\); gl\.depthFunc\(gl\.GEQUAL\); gl\.depthMask\(false\);/);
  assert.match(ig, /V\[o \+ 8\] = \(e\.iz \+ 1e-4\) \/ IZ_SPAN/, 'the depth tested: (1/z + 1e-4) / IZ_SPAN by GEQUAL, plotFx\'s 1/z >= depth - 1e-4');
  assert.match(ig, /c = dd < 0\.25 \? vC0 : dd < 0\.7 \? vC1 : vC2;/, 'the discs\' rings at plotFx\'s thresholds');
  assert.match(ig, /if \(o\.rects && o\.rects\.length\) \{[^}]*T\.fOut/, 'the gun drawn over the end (after the tints)');
  assert.match(ig, /sources: \(\) => \[[^\]]*FX_VS, FX_FS\]/, 'its shaders in the warm-up\'s list');
});

test('the faces in one plane tie on the card (the depth\'s low bits dropped) and the first drawn keeps them, as tri(); a 4 mm offset still tells at 100 m', () => {
  const ig = src('src/walk/interior-gl.js');
  const bits = Number(/const TIE_BITS = (\d+)/.exec(ig)[1]);
  assert.ok(bits >= 5 && bits <= 8, `TIE_BITS ${bits}`);
  assert.match(ig, /gl_FragDepth = uintBitsToFloat\(floatBitsToUint\(clamp\(iz \/ \$\{IZ_SPAN\}\.0, 0\.0, 1\.0\)\) & \$\{TIE_MASK\}u\)/);
  const F = new Float32Array(1), U = new Uint32Array(F.buffer), d = (iz) => { F[0] = iz / 64; U[0] &= ~((1 << bits) - 1) >>> 0; return F[0]; };
  // two faces in one plane: their 1/z a float's rounding step apart (the card's planes) ties far more often than not
  let ties = 0;
  for (let i = 0; i < 1000; i++) { const iz = 0.05 + i * 0.0137; F[0] = iz; const a = F[0]; const b = a * (1 + 6e-8); if (d(a) === d(b)) ties++; }
  assert.ok(ties > 950, `ties ${ties}/1000`);
  for (const z of [1, 10, 100]) assert.ok(d(1 / (z - 0.004)) > d(1 / z), `a face 4 mm nearer at ${z} m is nearer`);
});

test('the gun\'s rectangles: fillRect in rgb() at a whole render scale; anything else the processor\'s way', () => {
  const gun = (g) => { g.fillStyle = 'rgb(36,38,44)'; g.fillRect(214 + 44, 140 + 14, 44, 10); g.fillStyle = 'rgb(255,255,230)'; g.fillRect(310, 157, 3, 3); };
  assert.deepEqual(overRects(gun, 1), [[258, 154, 302, 164, pack([36, 38, 44])], [310, 157, 313, 160, pack([255, 255, 230])]]);
  assert.deepEqual(overRects(gun, 2)[0], [516, 308, 604, 328, pack([36, 38, 44])]);
  assert.equal(overRects(gun, 1.5), null, 'a scale that is not whole');
  assert.equal(overRects((g) => { g.fillStyle = 'rgba(1,2,3,0.5)'; g.fillRect(0, 0, 2, 2); }, 1), null, 'a color with alpha');
  assert.equal(overRects((g) => { g.fillStyle = 'rgb(1,2,3)'; g.fillRect(0.5, 0, 2, 2); }, 1), null, 'off the pixels');
  assert.equal(overRects((g) => { g.beginPath(); }, 1), null, 'another call');
});

test('the wiring: fights and the ductwork recorded with the walk\'s card work on; the gun drawn by the view; the infiltration\'s picture hook', () => {
  const r = src('src/walk/render.js'), w = src('src/ui/walk.js'), inf = src('src/ui/infiltrate.js');
  assert.match(r, /\(\(!vent && !\(this\.fx && this\.fx\.length\)\) \|\| WALK_CARD\.on\) \? interiorCard\(\) : null/);
  assert.match(r, /const L = this\.fxPrims\(t\); if \(R\.rec\) R\.rec\.fx = L; else plotFx\(R, L\);/);
  assert.match(r, /if \(vent\) outside = false;/);
  assert.match(r, /const rects = m\.over && R\.rec && !R\.rec\.cpuOnly && !outside \? overRects\(m\.over, s\) : null;/);
  assert.match(r, /if \(m\.over\) m\.over\(ctx\);/, 'elsewhere the gun on the picture after the view, as before');
  assert.match(w, /const over = hooks\.picture && m\.ui \? \(g\) => hooks\.picture\(g, walker\) : null;/);
  assert.match(w, /fb: over \? null : ctx/, 'the overlay draws the gun only where the view did not');
  assert.match(inf, /walk\.hooks\.picture = picture;/);
  assert.match(inf, /function picture\(fb, wk\) \{ if \(here\(\)\) gun\(fb, run\.f\.me, wk, now\(\)\); \}/);
});

test('the people\'s pictures: one key per picture drawn, the same texture object while it stays (the atlas then hashes nothing); off with the walk\'s card work', async () => {
  const T = await import('../src/walk/textures.js');
  const look = { top: [80, 90, 100], bottom: [40, 50, 60], shoes: [20, 20, 20], skin: [200, 150, 120], hair: [50, 40, 30] };
  const k = { pose: 'stand', facing: 1, phase: 2, fatigue: 0, yawn: 0, alpha: 1, outfit: look, skin: look.skin, hair: look.hair };
  assert.equal(T.spriteKey(k, 10, false), T.spriteKey({ ...k }, 10, false));
  assert.notEqual(T.spriteKey(k, 10, false), T.spriteKey(k, 10, true), 'the mosaic is another picture');
  assert.notEqual(T.spriteKey(k, 10, false), T.spriteKey({ ...k, facing: -1 }, 10, false));
  const a = T.personSprite(k, 10), b = T.personSprite({ ...k }, 10);
  assert.equal(a, b, 'the same object: known to the atlas by it');
  const walkers = new Set(); for (let i = 0; i < 6; i++) walkers.add(T.personSprite({ ...k, pose: 'walk', phase: i * 0.7 }, 10 + i));
  assert.equal(walkers.size, 6, 'a walker\'s stride is drawn each time (a new picture nearly every frame)');
  WALK_CARD.on = false;
  try { assert.notEqual(T.personSprite(k, 10), T.personSprite(k, 10), 'off: drawn every time, as before'); } finally { WALK_CARD.on = true; }
});

test('the concourse made ahead while docked: the prefetch\'s wiring, its steps, the step down the gangway using the place made', () => {
  const of = src('src/ui/pilot/onfoot.js'), p = src('src/ui/pilot.js'), w = src('src/ui/walk.js'), r = src('src/walk/render.js');
  assert.match(of, /function concoursePrefetch\(\) \{/);
  assert.match(of, /if \(!WALK_CARD\.on \|\| !st \|\| s\.ship\.mode !== 'docked'/, 'docked at a station only; off with the card work');
  assert.match(of, /requestIdleCallback\(run, \{ timeout: 1500 \}\)/, 'in idle moments');
  assert.match(of, /walk\.setPlace\(name, walk\.hasPlace\(name\) \? null : concourseLayout\(st, pl\.session\.seed\)\)/);
  assert.match(p, /if \(session && !held\) concoursePrefetch\(\);/);
  assert.match(w, /function buildPlace\(name, layout\) \{/);
  assert.match(r, /prewarmSteps\(\) \{/);
  const view = { world: { rooms: { a: { walls: [{ side: 'n' }, { side: 's' }], back: 'n' } }, npcs: [{ person: { id: 1 } }, { look: {} }, { person: { id: 2 }, sprites: 'x' }] }, tex: { floor() {}, ceiling() {}, wall() {} } };
  assert.equal(WalkView.prototype.prewarmSteps.call(view).length, 1 + 8, 'a step per room, one per side for each person with a body (none for a sprite set\'s or a look\'s)');
});

test('the tool: the ductwork and the arrival among its scenes, the fight\'s stills with its flashes held still, --realgpu', () => {
  const t = src('tools/walk-perf.mjs');
  for (const s of ['duct', 'arrive']) assert.match(t, new RegExp(`\\b${s}: async \\(p\\) =>`));
  assert.match(t, /window\.__fxShow = \(\) => \{/);
  assert.match(t, /pl\.siteRun\.tick = \(\) => \{\};/);
  assert.match(t, /realGpu\(args\)/);
});
