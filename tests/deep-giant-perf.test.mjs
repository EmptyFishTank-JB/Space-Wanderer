// The deep-giant frame made cheaper with the same numbers (docs/deep-giant-perf/), and the sky grid quiet inside a giant's air (owner, 2026-12-28):
// - atmosphere.js thermoAt is sampleAir's pressure, temperature and density, bit for bit; windShear with a height carries sampleAir's own wind;
// - redline.js escapeMargin's climb, on the air's column and a light copy of the craft, gives exactly what the climb on sampleAir and the whole
//   craft copied at each step gave (the reference below is that loop as it was);
// - the grid in a giant's air: fewer, shorter, fainter lines on the dome, none low in the sky, none out toward the HUD's panels; as before
//   over solid ground and from above a giant's air.
import test from 'node:test';
import assert from 'node:assert/strict';

const A = await import('../src/flight/atmosphere.js');
const RL = await import('../src/flight/redline.js');
const PG = await import('../src/flight/planet-grid.js');
const G = await import('../src/render/graphics.js');
const { gridSky, GRID_AIR_EDGE } = await import('../src/flight/hud.js');
const { gridContext } = await import('../src/flight/hudfont.js');
const { UW, UH } = await import('../src/render/ui.js');
const { v3, atLatLon, fromBody } = await import('../src/flight/world3d.js');

let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const giants = [{ id: 'mavis', authored: 'mavis', type: 'gas_giant', R: 60000, g: 21, seed: 7 }, { id: 'g2', type: 'ice_giant', R: 25000, g: 11, seed: 99 }, { id: 'g3', type: 'gas_giant', R: 70000, g: 25, seed: 1234 }];

test('thermoAt is sampleAir\'s pressure, temperature and density; windShear at a height carries sampleAir\'s wind', () => {
  for (const b of giants) {
    const W = A.weatherOf(b);
    for (let i = 0; i < 600; i++) {
      const lat = (rnd() - 0.5) * 3.1, lon = (rnd() - 0.5) * 6.3, alt = i === 0 ? -5000 : (rnd() - 0.7) * 400, mt = rnd() * 1e6;
      const s = A.sampleAir(W, b.g, lat, lon, alt, mt), t = A.thermoAt(W, b.g, alt), w = A.windShear(W, lat, lon, mt, alt);
      assert.deepEqual([t.pressurePa, t.temperatureK, t.density], [s.pressurePa, s.temperatureK, s.density]);
      assert.deepEqual(w.windENU, s.windENU);
      const { windENU, ...rest } = w;
      assert.deepEqual(rest, A.windShear(W, lat, lon, mt), 'the shear as it was');
      assert.equal(A.windShear(W, lat, lon, mt).windENU, undefined, 'no wind without a height');
    }
  }
});

/** escapeMargin's climb as it was before (2026-12-28): sampleAir at the place for each height, the whole craft copied for deepAir at each step. */
function marginBefore(c, body, mt = 0) {
  const s = RL.burnSpec(c);
  if (!s || !body) return null;
  const R = body.R, g = body.g || 24, n = v3.norm(c.p), { lat, lon } = latLonOf(body, n), W = A.weatherOf(body), rated = RL.ratedOf(c);
  const beta = (c.spec && c.spec.ballistic) || 1500, rl = c.redline || {}, draw = RL.burnDraw(c);
  let h = v3.len(c.p) - R, vu = v3.dot(c.v || [0, 0, 0], n) * 1000, heat = c.heat || 0, hull = c.hull ?? 1, fuel = c.fuel ?? 1, t0 = rl.on ? rl.t : 0, peak = heat;
  const parts = { ...RL.partsOf(c) }, seals = rl.seals ?? 1, clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const e0 = RL.escapeVector(c.p, c.v || [0, 0, 0]), th0 = c.f ? Math.acos(clamp(v3.dot(c.f, e0), -1, 1)) : 0, wTurn = Math.max(0.05, s.ap * Math.max(...((c.spec && c.spec.rates) || [0.75, 0.4]).slice(0, 2)));
  let damaged = false;
  const grade = (m) => { m.level = !m.ok ? 'red' : m.hull < 0.25 || m.damaged || m.heat > RL.RL.HEAT_DAMAGE ? 'amber' : 'green'; return m; };
  for (let t = 0; t <= 240; t += 0.5) {
    const dt = 0.5, a = A.sampleAir(W, g, lat, lon, h, mt), bar = a.pressurePa / A.PA_PER_BAR, frac = bar / rated;
    const D = RL.deepAir({ ...c, redline: { parts } }, bar, g);
    if (D.safe) return grade({ ok: true, t, hull, heat: peak, fuel, coils: parts.coils, damaged });
    const Arl = RL.burnAccel(c, bar, { ...parts, thr: (parts.t1 + parts.t2) / 2 }) * Math.cos(Math.max(0, th0 - wTurn * t)), net = Arl - g;
    if (net <= 0 && vu <= 0 && wTurn * t >= th0) return grade({ ok: false, t, hull, heat: peak, fuel, coils: parts.coils, damaged, why: 'weak' });
    vu += (net - (a.density * vu * Math.abs(vu)) / (2 * beta)) * dt;
    h += (vu * dt) / 1000;
    const leak = RL.leakOf(seals, frac);
    heat = Math.min(1.2, heat + (s.heatIn + RL.RL.LEAK_HEAT * leak - RL.RL.COOL) * dt); peak = Math.max(peak, heat);
    const T = RL.partTemps(c, heat, 0, true), tb = t0 + t;
    for (const k of ['t1', 't2', 'plant', 'coils']) { const w = RL.partWear(T[k], tb, s.holdS, k) * dt; if (w > 0) { parts[k] = Math.max(0, parts[k] - w); damaged = true; } }
    hull -= (RL.hullPressureRate(A.overPressure(a.pressurePa, rated)) + RL.hullFatigueRate(frac, true) + RL.RL.LEAK_HULL * leak + (heat >= 1 ? 0.02 : 0)) * dt;
    fuel -= draw * dt;
    if (hull <= 0) return grade({ ok: false, t, hull: 0, heat: peak, fuel, coils: parts.coils, damaged, why: 'hull' });
    if (fuel <= 0) return grade({ ok: false, t, hull, heat: peak, fuel: 0, coils: parts.coils, damaged, why: 'fuel' });
    if (parts.coils <= 0.02) return grade({ ok: false, t, hull, heat: peak, fuel, coils: 0, damaged, why: 'coils' });
  }
  return grade({ ok: false, t: 240, hull, heat: peak, fuel, coils: parts.coils, damaged, why: 'time' });
}
const latLonOf = (body, n) => ({ lat: Math.asin(n[2]), lon: Math.atan2(n[1], n[0]) });

test('the escape margin is the same with the air\'s column as it was with sampleAir at every step', () => {
  const spec = { accel: 0.045, ballistic: 1500, rates: [0.75, 0.4, 0.9], ratedBar: 8 };
  const whys = new Set();
  for (const b0 of giants) {
    const body = { ...b0, axis: [0, 0, 1], basis: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] };
    for (const depth of [20, 45, 70, 84, 110]) for (const vu of [-40, 0, 250]) for (const type of ['survey', 'linnet']) for (const on of [false, true]) {
      const lat = (rnd() - 0.5) * 1.4, n = [Math.cos(lat), 0, Math.sin(lat)];
      const c = { kind: 'ship', type, spec, pips: [4, 4 + (on ? 1 : 0), 4], p: n.map((x) => x * (body.R - depth)), v: n.map((x) => (x * vu) / 1000), f: v3.norm([0.3, 1, 0.2]), heat: rnd() * 0.8, hull: 0.6 + rnd() * 0.4, fuel: 0.3 + rnd() * 0.7,
        redline: on ? { on: true, t: rnd() * 20, parts: { t1: 0.9, t2: 1, plant: 0.8, coils: 0.7 }, seals: 0.85 } : null, extra: { lots: 'of', other: ['fields'] } };
      const now = RL.escapeMargin(c, body, 4321), was = marginBefore(c, body, 4321);
      assert.deepEqual(now, was, `${b0.id} ${depth} km ${vu} m/s ${type} ${on}`);
      whys.add(now.why || 'ok');
    }
  }
  assert.ok(whys.size >= 3, `the cases reach several ends: ${[...whys]}`);
});

/** A giant with a turned axis, and a point h km over its 1 bar level at lat, lon (degrees). */
function giant() {
  const a = v3.norm([0.2, -0.1, 1]), e1 = v3.norm(v3.cross([0, 1, 0], a)), e2 = v3.cross(a, e1);
  return { id: 'j', kind: 'planet', type: 'gas_giant', c: [10, 20, 30], R: 60000, axis: a, spin: 0.7, basis: [e1, e2, a], b: {} };
}
const at = (B, lat, lon, h) => v3.add(B.c, v3.mul(fromBody(B, atLatLon(B, (lat * Math.PI) / 180, (lon * Math.PI) / 180)), B.R + h));
function camAt(p, f, u0) {
  f = v3.norm(f);
  const r = v3.norm(v3.cross(f, u0)), u = v3.cross(r, f);
  const proj = (P) => { const d = v3.sub(P, p), z = v3.dot(d, f); return z > 0.02 * v3.len(d) ? [160 + (160 * v3.dot(d, r)) / z, 90 - (160 * v3.dot(d, u)) / z] : null; };
  return { p, f, r, u, proj };
}

test('in a giant\'s air the dome is quiet: fewer, fainter lines, none low in the sky; over it and on solid ground as it was', () => {
  const J = giant();
  assert.equal(PG.giantAirShare(J, -60), 1); assert.equal(PG.giantAirShare(J, PG.GIANT_AIR_KM[0]), 1); assert.equal(PG.giantAirShare(J, PG.GIANT_AIR_KM[1]), 0); assert.equal(PG.giantAirShare(J, 300), 0);
  assert.equal(PG.giantAirShare({ ...J, type: 'earth_like' }, -1), 0, 'not over solid ground'); assert.equal(PG.giantAirShare({ kind: 'star' }, 0), 0);
  const p = at(J, 20, 30, -60), up = v3.norm(v3.sub(p, J.c)), ax = fromBody(J, J.basis[2]), north = v3.norm(v3.sub(ax, v3.mul(up, v3.dot(ax, up))));
  for (const look of [up, v3.norm(v3.add(north, v3.mul(up, 1.2))), v3.norm(v3.add(north, v3.mul(up, 0.3)))]) {
    const C = camAt(p, look, v3.dot(look, up) > 0.99 ? ax : up);
    const loud = PG.skyGrid(J, p, -60, C.proj, 'dome', 1, 160, null, 0), quiet = PG.skyGrid(J, p, -60, C.proj, 'dome', 1, 160, null, 1);
    assert.ok(quiet.segs.length < loud.segs.length * 0.7, `fewer: ${quiet.segs.length} against ${loud.segs.length}`);
    const top = (L) => Math.max(0, ...L.segs.map((s) => s.a));
    assert.ok(top(quiet) <= top(loud) * PG.AIR_ALPHA + 1e-12, 'fainter');
    // nothing below AIR_FADE_DEG's first elevation: each piece's ends back to directions (the inverse of the projection); a piece shows where one of
    // its ends is over it (its strength the mean of its ends')
    const elev = (x, y) => Math.asin(Math.min(1, v3.dot(v3.norm(v3.add(C.f, v3.add(v3.mul(C.r, (x - 160) / 160), v3.mul(C.u, -(y - 90) / 160)))), up))) * 180 / Math.PI;
    for (const s of quiet.segs) assert.ok(Math.max(elev(s.x0, s.y0), elev(s.x1, s.y1)) > PG.AIR_FADE_DEG[0], `high in the sky only: ${elev(s.x0, s.y0).toFixed(1)}, ${elev(s.x1, s.y1).toFixed(1)}`);
    assert.ok(loud.segs.some((s) => Math.max(elev(s.x0, s.y0), elev(s.x1, s.y1)) < PG.AIR_FADE_DEG[0]) || v3.dot(look, up) > 0.9, 'the loud grid reached lower');
  }
  // from above the air, and over solid ground, the air's share changes nothing
  const C2 = camAt(at(J, 20, 30, 3000), v3.sub(J.c, at(J, 20, 30, 3000)), ax);
  assert.deepEqual(PG.skyGrid(J, C2.p, 3000, C2.proj, 'ball', 1, 160, null, 1), PG.skyGrid(J, C2.p, 3000, C2.proj, 'ball', 1, 160, null, 0));
});

test('the HUD draws the quiet grid only round the middle of the screen, and nothing with NAV GRID off', () => {
  const J = giant(), p = at(J, 20, 30, -60), up = v3.norm(v3.sub(p, J.c)), ax = fromBody(J, J.basis[2]);
  const f = v3.norm(v3.add(v3.mul(up, 1), v3.mul(v3.norm(v3.sub(ax, v3.mul(up, v3.dot(ax, up)))), 0.25))), r = v3.norm(v3.cross(f, up)), u = v3.cross(r, f);
  const lit = (on) => {
    const px = [], g = { fillStyle: '', canvas: {}, save() {}, restore() {}, setTransform() {}, getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }), translate() {}, scale() {}, resetTransform() {}, rotate() {}, transform() {}, drawImage() {},
      fillRect(x, y, w, h) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px.push([x + i, y + j]); } };
    gridContext(g, 1);
    const was = G.gfx('navGrid');
    G.setGfx('navGrid', on);
    try { gridSky(g, { p, f, r, u }, { body: J, alt: -60 }); } finally { G.setGfx('navGrid', was); }
    return px;
  };
  assert.equal(lit(false).length, 0, 'off by default and off: nothing');
  const px = lit(true);
  assert.ok(px.length > 20, `some lines overhead (${px.length} pixels)`);
  for (const [x, y] of px) assert.ok(Math.hypot((x + 0.5 - UW / 2) / (UW / 2), (y + 0.5 - UH / 2) / (UH / 2)) <= GRID_AIR_EDGE[1] + 0.03, `a pixel at ${x}, ${y} out toward the panels`);
});
