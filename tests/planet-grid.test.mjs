// The world's navigational grid (owner, 2026-12-28; src/flight/planet-grid.js, gpu-grid.js, hud.js gridSky): its spacing by height, the hand-over
// between the ground's grid and the sky's, the sky's lines through the point overhead fading before the horizon, the prime meridian and the 180th
// told apart, the poles marked, a giant's grid on its cloud tops, the card pass's numbers, and the NAV GRID setting.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const PG = await import('../src/flight/planet-grid.js');
const GG = await import('../src/flight/gpu-grid.js');
const G = await import('../src/render/graphics.js');
const { v3, toBody, latLon, atLatLon, fromBody } = await import('../src/flight/world3d.js');

/** A world at the origin with a tilted axis and some spin (its own frame turned from the scene's). */
function world(R = 6000, kind = 'planet', type = 'earth_like') {
  const a = v3.norm([0.2, -0.1, 1]), e1 = v3.norm(v3.cross([0, 1, 0], a)), e2 = v3.cross(a, e1);
  return { id: 'w', kind, type, c: [10, 20, 30], R, axis: a, spin: 0.7, basis: [e1, e2, a], relief: 5, b: {} };
}
/** A camera at p looking along f (up hint u0), and the HUD's projection for it (320 x 180, focal 160). */
function camAt(p, f, u0) {
  f = v3.norm(f);
  const r = v3.norm(v3.cross(f, u0)), u = v3.cross(r, f);
  const proj = (P) => { const d = v3.sub(P, p), z = v3.dot(d, f); return z > 0.02 * v3.len(d) ? [160 + (160 * v3.dot(d, r)) / z, 90 - (160 * v3.dot(d, u)) / z] : null; };
  return { p, f, r, u, proj };
}
const at = (B, lat, lon, h) => v3.add(B.c, v3.mul(fromBody(B, atLatLon(B, (lat * Math.PI) / 180, (lon * Math.PI) / 180)), B.R + h));

test('the spacing: nested levels, wider the higher you are, the fine set fading in without a step', () => {
  const L = PG.GRID_LEVELS;
  for (let i = 1; i < L.length; i++) assert.ok(Math.abs(L[i - 1] / L[i] - Math.round(L[i - 1] / L[i])) < 1e-9, `${L[i]} divides ${L[i - 1]}`);
  assert.equal(L[0], 30);
  assert.ok(L[L.length - 1] <= 1, '1 degree or finer low down');
  let prev = Infinity;
  for (const h of [20000, 3000, 900, 100, 20, 5, 1, 0.1]) { const s = PG.gridSpacing(6371, h); assert.ok(s.s <= prev); prev = s.s; assert.ok(s.coarse >= s.s - 1e-12 && s.fine < s.coarse + 1e-12, JSON.stringify(s)); }
  assert.equal(PG.gridSpacing(6371, 1e6).coarse, 30);
  assert.ok(PG.gridSpacing(6371, 0.5).coarse <= 0.05, 'finer than a twentieth of a degree near the ground');
  // what's drawn (coarse whole, fine at k) is continuous through a level's change: just above and just below the height where s = 1 degree
  const R = 6371, hAt = (s) => (s * R * Math.PI) / 180 / PG.GRID_PER_KM, a = PG.gridSpacing(R, hAt(1) * 1.0001), b = PG.gridSpacing(R, hAt(1) * 0.9999);
  assert.equal(a.coarse, 5); assert.ok(a.k > 0.999, 'the 1 degree set all but whole as it takes over');
  assert.equal(b.coarse, 1); assert.ok(b.k < 0.001, 'and the next finer one just starting');
});

test('the hand-over: a rocky world\'s grid on the ground high up, in the sky low down, the two adding to one; a giant\'s dome to its cloud tops', () => {
  const B = world();
  for (const h of [0, 2, 5, 12, 20, 40, 900]) { const s = PG.skyShares(B, h); assert.equal(s.ball, 0); assert.ok(Math.abs(s.dome + PG.groundShare(h) - 1) < 1e-12); }
  assert.equal(PG.groundShare(0.5), 0, 'gone near the ground'); assert.equal(PG.groundShare(100), 1);
  const J = world(70000, 'planet', 'gas_giant');
  assert.deepEqual(PG.skyShares(J, 20), { dome: 1, ball: 0 });
  assert.deepEqual(PG.skyShares(J, 5000), { dome: 0, ball: 1 });
  assert.deepEqual(PG.skyShares({ kind: 'star' }, 1), { dome: 0, ball: 0 });
});

test('the sky: your own latitude and longitude cross straight overhead; every line gone before the horizon', () => {
  const B = world(), p = at(B, 33, -71, 0.6), up = v3.norm(v3.sub(p, B.c));
  const C = camAt(p, up, fromBody(B, B.basis[2]));
  const G = PG.skyGrid(B, p, 0.6, C.proj, 'dome', 1);
  const own = G.segs.filter((s) => s.kind === 'own');
  assert.ok(own.length > 20, 'both of your own lines');
  // both pass through the middle of a view straight up (the zenith): some piece within a pixel of it
  const near = (s) => { const dx = s.x1 - s.x0, dy = s.y1 - s.y0, t = Math.max(0, Math.min(1, ((160 - s.x0) * dx + (90 - s.y0) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(s.x0 + dx * t - 160, s.y0 + dy * t - 90); };
  assert.ok(own.filter((s) => near(s) < 1).length >= 2, 'crossing at the zenith');
  assert.ok(G.segs.some((s) => s.kind === 'line'), 'the grid\'s own lines round them');
  for (const s of G.segs) assert.ok(s.a <= PG.GRID_ALPHA[s.kind] + 1e-12 && s.a < 0.4, 'fainter than the rungs (0.4)');
  // seen toward the horizon, nothing is drawn within SKY_FADE_DEG[0] of it
  const north = v3.norm(v3.sub(fromBody(B, B.basis[2]), v3.mul(up, v3.dot(fromBody(B, B.basis[2]), up))));
  const H = camAt(p, north, up), GH = PG.skyGrid(B, p, 0.6, H.proj, 'dome', 1), horizonY = 90, px8 = 160 * Math.tan((PG.SKY_FADE_DEG[0] * Math.PI) / 180);
  for (const s of GH.segs) assert.ok(Math.max(s.y0, s.y1) < horizonY - px8 + 1, `a piece at y ${s.y0.toFixed(1)}..${s.y1.toFixed(1)} is too near the horizon`);
  assert.ok(GH.segs.length > 0, 'some of the grid up the sky ahead');
  // the share scales it; nothing at none
  assert.equal(PG.skyGrid(B, p, 0.6, C.proj, 'dome', 0).segs.length, 0);
  const half = PG.skyGrid(B, p, 0.6, C.proj, 'dome', 0.5);
  const top = (L) => Math.max(...L.segs.map((x) => x.a));
  assert.ok(Math.abs(top(half) * 2 - top(G)) < 1e-9);
});

test('along a meridian: it and its neighbors ahead; the prime meridian amber and solid, the 180th blue and dotted; a pole marked', () => {
  const B = world();
  const p = at(B, 10, 0.003, 1.5), up = v3.norm(v3.sub(p, B.c)), ax = fromBody(B, B.basis[2]);
  const north = v3.norm(v3.sub(ax, v3.mul(up, v3.dot(ax, up))));
  const C = camAt(p, v3.norm(v3.add(north, v3.mul(up, 0.5))), up), G = PG.skyGrid(B, p, 1.5, C.proj, 'dome', 1);
  const prime = G.segs.filter((s) => s.kind === 'prime');
  assert.ok(prime.length > 5, 'the prime meridian ahead');
  assert.deepEqual(PG.GRID_COLORS.prime, [255, 190, 90]); assert.deepEqual(PG.GRID_COLORS.anti, [120, 170, 255]);
  const q = at(B, -20, 179.995, 1.5), uq = v3.norm(v3.sub(q, B.c)), Cq = camAt(q, uq, ax), Gq = PG.skyGrid(B, q, 1.5, Cq.proj, 'dome', 1);
  const anti = Gq.segs.filter((s) => s.kind === 'anti'), solid = Gq.segs.filter((s) => s.kind === 'prime');
  assert.ok(anti.length > 3 && solid.length === 0, 'the 180th, not the prime');
  // dotted: its pieces leave gaps (every third of a finer run), the prime's join end to end
  const gaps = (L) => L.slice(1).filter((s, i) => Math.hypot(s.x0 - L[i].x1, s.y0 - L[i].y1) > 0.5).length;
  assert.ok(gaps(anti) >= anti.length - 2, 'the 180th in dots'); assert.ok(gaps(prime) <= 2, 'the prime solid');
  // a pole overhead: its marker straight up
  const pp = at(B, 89.99999, 0, 1), Cp = camAt(pp, v3.norm(v3.sub(pp, B.c)), fromBody(B, B.basis[0])), Gp = PG.skyGrid(B, pp, 1, Cp.proj, 'dome', 1);
  assert.equal(Gp.poles.length, 1); assert.equal(Gp.poles[0].label, 'N');
  assert.ok(Math.hypot(Gp.poles[0].x - 160, Gp.poles[0].y - 90) < 3, 'over you');
});

test('a giant from above its air: the grid on its cloud tops, only on the near side, the limb faded', () => {
  const J = world(70000, 'planet', 'gas_giant'), p = at(J, 15, 40, 3000), d = v3.norm(v3.sub(J.c, p));
  const C = camAt(p, d, fromBody(J, J.basis[2])), G = PG.skyGrid(J, p, 3000, C.proj, 'ball', 1);
  assert.ok(G.segs.length > 20);
  assert.ok(!G.segs.some((s) => s.kind === 'own'), 'no lines of your own from up there');
  // every piece drawn is on the side facing the eye: inside the disc's outline as seen
  const discR = 160 * Math.tan(Math.asin(J.R / v3.len(v3.sub(p, J.c))));
  for (const s of G.segs) assert.ok(Math.hypot(s.x0 - 160, s.y0 - 90) <= discR + 1, 'on the disc');
});

test('the card\'s pass: a plan over a rocky world from orbit, none over a giant, low down, or with NAV GRID off', () => {
  G.setGfx('navGrid', true); // (edited 2026-12-28: NAV GRID is off by default now (owner), so the plan is tested with it switched on)
  const B = world(), J = { ...world(70000, 'planet', 'gas_giant'), id: 'j', c: [1e7, 0, 0] };
  const scene = { bodies: [B, J] }, view = { W: 640, H: 360, focal: 320, scale: 2 };
  const up = v3.norm([0.3, 0.4, 0.8]), p = v3.add(B.c, v3.mul(up, B.R + 800)), cam = { p, f: v3.mul(up, -1), r: v3.norm(v3.cross(up, [1, 0, 0])), u: null };
  cam.u = v3.cross(cam.r, cam.f);
  const out = new Float32Array(GG.GRID_FLOATS), P = GG.planGrid(scene, cam, view, out);
  assert.ok(P && P.body === B && P.k === 1, JSON.stringify(P && { k: P.k, h: P.h }));
  assert.deepEqual([...out.slice(0, 4)], [640, 360, 320, 2]);
  // the eye in the world's latitude-longitude frame (m), its forward the same turned
  const eyeB = toBody(B, v3.sub(p, B.c)), q = latLon(B, v3.norm(eyeB)), e = out.slice(GG.GG.EYE * 4, GG.GG.EYE * 4 + 3);
  assert.ok(Math.abs(Math.asin(e[2] / Math.hypot(...e)) - q.lat) < 1e-5); assert.ok(Math.abs(Math.atan2(e[1], e[0]) - q.lon) < 1e-5);
  assert.ok(Math.abs(Math.hypot(...e) - (B.R + 800) * 1000) < 2);
  assert.ok(out[GG.GG.RAD * 4] < B.R * 1000 && out[GG.GG.RAD * 4 + 1] > B.R * 1000);
  // low down: the sky's (no plan); over the giant: none
  const low = { ...cam, p: v3.add(B.c, v3.mul(up, B.R + 2.5)) };
  assert.equal(GG.planGrid(scene, low, view, out), null);
  const g = { ...cam, p: v3.add(J.c, [0, 0, J.R + 800]) };
  assert.equal(GG.planGrid(scene, g, view, out), null);
  // the setting
  const was = G.gfx('navGrid');
  assert.match(readFileSync(new URL('../src/render/graphics.js', import.meta.url), 'utf8'), /navGrid: false,/, 'off by default'); // (edited 2026-12-28: off by default now (owner); switched from the FUNCTIONS tab or the VIDEO screen)
  G.setGfx('navGrid', false);
  assert.equal(PG.gridOn(), false); assert.equal(GG.planGrid(scene, cam, view, out), null);
  G.setGfx('navGrid', true);
  assert.equal(PG.gridOn(), true);
});

test('NAV GRID is a row of the VIDEO screen, ON or OFF, not a preset\'s; the shader reads the frame\'s depth, keeps it, and leaves the processor alone', async () => {
  const row = G.GFX.find((r) => r.id === 'navGrid');
  assert.deepEqual(row.values, [false, true]);
  for (const p of Object.values(G.PRESETS)) assert.ok(!('navGrid' in p));
  const { VIDEO_ROWS } = await import('../src/flight/panels.js');
  assert.equal(VIDEO_ROWS.filter((id) => id === 'navGrid').length, 1);
  const { GRID_FS } = await import('../src/flight/gpu-grid-glsl.js');
  assert.match(GRID_FS, /\/\*Z_GLSL\*\//); assert.match(GRID_FS, /oDepth = zEncode\(zb\)/);
  // (the derivatives before anything is left out: never in a branch)
  assert.ok(GRID_FS.indexOf('dFdx') < GRID_FS.indexOf('if (!(zb > 0.0)'));
  // the card's alone: the processor's renderer (render.js) draws no grid; the card's (render-post.js) runs it once the worlds are in
  const rj = readFileSync(new URL('../src/flight/render.js', import.meta.url), 'utf8'), rp = readFileSync(new URL('../src/flight/render-post.js', import.meta.url), 'utf8');
  assert.doesNotMatch(rj, /planet-grid|gpu-grid/);
  assert.match(rp, /this\.gridOnCard\(o\);[^\n]*\n\s*this\.alienAir\(o, 0\)/);
  // the HUD's old ladder lines are gone, the grid drawn under the rungs
  const hud = readFileSync(new URL('../src/flight/hud.js', import.meta.url), 'utf8');
  assert.doesNotMatch(hud, /ladderMeridians|latitudeFade|'UP' : 'DOWN'/);
  assert.ok(hud.indexOf('gridSky(ctx, cam, o.horizon,') > 0 && hud.indexOf('gridSky(ctx, cam, o.horizon,') < hud.indexOf('ladder(ctx, cam, o.horizon'));
});
