// The giants' storms as lives (src/flight/storm-life.js; 2027-01-02, the owner: "let's give the storms lifecycles like real gas giants. Mavis though, I want it to
// generally look like the painting ... storms coming and going over time"; docs/storm-life/README.md): births where the band shear, the convection and the heat allow,
// each storm's life a closed form of its birth, mergers settled locally, the same storms at any moment however the clock got there, and Mavis 1102 back to its painting
// when its storms die.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { mavisAt, iceGiantAt } from '../src/space/authored.js';
import { systemScene } from '../src/flight/world3d.js';
import { weatherOf, airAt } from '../src/flight/atmosphere.js';
import { LOOKS } from '../src/render/looks.js';
import { lifeStorms, lifeProfile, birthsIn, chunkStorms, mainNow, eruption, lifeConfig, lifeAt, stormState, TIERS, CELLS, SUB, LAT0, CELL_LAT, CHUNK_S, MERGE_S, LIFE_MAX, GWS } from '../src/flight/storm-life.js';
import { giantStorms, stormTarget, stormPlace } from '../src/flight/storm-finder.js';
import { giantField, flowFrame, unlitAt } from '../src/flight/giantflow.js';
import { stormCard } from '../src/flight/giant-storm.js';
import { MAX_V } from '../src/flight/gpu-giant.js';
import { bodyTexture } from '../src/render/celestial.js';
import { latLon, toBody, v3 } from '../src/flight/world3d.js';

const sp = data.space, MAVIS = mavisAt(MW1_SEED, sp), ICE = iceGiantAt(MW1_SEED, sp), MT = 958022642, DAY = 86400, TAU = Math.PI * 2;
const ang = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const strip = (L) => L.map(({ src, ...s }) => s); // (the storms without their births, which carry the chunk's working)
const copyW = (W, extra = {}) => ({ ...W, ...extra }); // (a new weather object: its own caches, the same seed and physics)

test('determinism: the same storms at a moment whether the clock jumped there, stepped there hour by hour, or came back to it, in a fresh cache or a warm one', () => {
  for (const id of ['jupiter', 'saturn', 'neptune', 'mavis']) {
    const W = LOOKS[id].weather, t = MT + 123.4 * DAY + 5000;
    const jumped = strip(lifeStorms(copyW(W), t));
    const Ws = copyW(W);
    for (let s = t - 3 * DAY; s < t; s += 3600) lifeStorms(Ws, s);
    assert.deepEqual(strip(lifeStorms(Ws, t)), jumped, `${id}: stepped`);
    const Wb = copyW(W);
    lifeStorms(Wb, t + 400 * DAY); lifeStorms(Wb, t - 900 * DAY);
    assert.deepEqual(strip(lifeStorms(Wb, t)), jumped, `${id}: back from a year ahead and years behind`);
    // (each chunk alone gives the storm the same life: a storm alive across a chunk boundary is the same storm either side)
    const c = Math.floor(t / CHUNK_S), A = chunkStorms(copyW(W), c), B = chunkStorms(copyW(W), c + 1);
    for (const s of A) { const q = B.find((x) => x.id === s.id); if (q) { assert.equal(q.d, s.d, `${id} ${s.id}: its end`); assert.equal(q.mergedAt, s.mergedAt); assert.equal(q.w2, s.w2); } }
  }
});

test('the card, the storm finder, the air and the map read the same storms at the same mission time', () => {
  const sc = systemScene(MW1_SEED, 'real:sol', sp, MT + 40 * DAY), b = sc.byId.jupiter, W = weatherOf(b), mt = sc.mt;
  const tex = bodyTexture(b.b, sc.texSeed), GF = giantField(b, tex, sc.texSeed), FR = flowFrame(GF, mt, mt, 1e5), L = lifeStorms(W, mt);
  assert.ok(L.length > 0 && L.length <= LIFE_MAX, `${L.length} storms`);
  assert.ok(FR.card.vs.length <= MAX_V, 'the card\'s block holds them');
  // (the card's vortices: the permanent Great Red Spot, then the lifecycle storms, at their places)
  assert.equal(FR.card.vs.filter((F) => F.v.main).length, 1);
  for (const s of L) {
    const F = FR.card.vs.find((x) => x.v.life && x.v.life.id === s.id);
    assert.ok(F && Math.abs(F.v.lat - s.lat) < 1e-12 && ang(F.lonC, s.lon) < 1e-9 && F.v.w === s.w && F.v.k === s.k, s.id);
  }
  // (the processor's vortices as ever: the field's own, not the lifecycle's)
  assert.equal(FR.vs.length, GF.vort.length);
  for (const F of FR.vs) assert.ok(!F.v.life);
  // (the storm finder lists them where they are; a target resolves to the storm's place; the air over it is stormy)
  const fs = giantStorms(b, mt).filter((s) => s.life);
  assert.ok(fs.length > 0);
  for (const s of fs) {
    const l = L.find((x) => `L${x.id}` === s.which);
    assert.ok(l && s.lat === l.lat && ang(s.lon, l.lon) < 1e-9 && s.ageS === l.age, s.id);
    const ti = stormTarget(sc, s.id), q = latLon(b, toBody(b, v3.norm(v3.sub(ti.p, b.c))));
    assert.ok(Math.abs(q.lat - s.lat) < 1e-9 && ang(q.lon, s.lon) < 1e-9, `${s.id}: the target where the storm is`);
    assert.ok(/ \(\d+ (days|hours) old\)/.test(ti.kindLabel), ti.kindLabel);
    const here = airAt(b, v3.mul(stormPlace(b, s).n, b.R - 20), mt).storm;
    assert.ok(here >= s.storm - 1e-9, `${s.id}: the air ${here.toFixed(2)} as stormy as its storm ${s.storm.toFixed(2)}`);
  }
  // (a storm that has died is a lost target)
  const gone = L[0], later = lifeStorms(W, mt + gone.life - gone.age + DAY).find((x) => x.id === gone.id);
  assert.equal(later, undefined);
  assert.equal(stormTarget({ ...sc, mt: mt + gone.life - gone.age + 2 * DAY }, `storm:${b.id}:L${gone.id}`), null);
});

test('births follow the physics: anticyclones in the anticyclonic shear, cyclones in the cyclonic, none at the equator; outbreaks where the convection is; rate by the heat', () => {
  const W = copyW(LOOKS.jupiter.weather, { storm: null }), P = lifeProfile(W), B = birthsIn(W, 0, 50000, 51999), sub = (lat) => P.sub[Math.max(0, Math.min(CELLS * SUB - 1, Math.floor(((lat - LAT0) / CELL_LAT) * SUB)))]; // (no permanent storm to keep its lane clear of: the physics alone)
  const anti = B.filter((s) => s.sign > 0), cyc = B.filter((s) => s.sign < 0), out = B.filter((s) => s.outbreak);
  assert.ok(anti.length > 400 && cyc.length > 200 && out.length > 300, `${anti.length} ${cyc.length} ${out.length}`);
  for (const s of anti) assert.ok(sub(s.lat).a > 0, `an anticyclone at ${(s.lat * 57.3).toFixed(1)} where the shear turns it`);
  for (const s of cyc) assert.ok(sub(s.lat).a < 0, `a cyclone at ${(s.lat * 57.3).toFixed(1)} where the shear turns it`);
  for (const s of [...anti, ...cyc]) assert.ok(Math.abs(s.lat) > 2.5 * Math.PI / 180, 'no vortex at the equator');
  // (the births by cell against the profile's weights: the same shape)
  const corr = (xs, ys) => { const n = xs.length, mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n; let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; } return sxy / Math.sqrt(sxx * syy); };
  const hist = (L) => { const h = new Array(CELLS).fill(0); for (const s of L) h[Math.floor((s.lat - LAT0) / CELL_LAT)]++; return h; };
  const ra = corr(hist(anti), P.cell.map((c) => c.anti)), rc = corr(hist(cyc), P.cell.map((c) => c.cyc)), ro = corr(hist(out), P.cell.map((c) => c.out));
  assert.ok(ra > 0.9 && rc > 0.9 && ro > 0.85, `anticyclones ${ra.toFixed(3)}, cyclones ${rc.toFixed(3)}, outbreaks ${ro.toFixed(3)}`);
  // (outbreaks where the moist convection is: their mean convection above the giant's)
  const convAt = (L) => L.reduce((a, s) => a + sub(s.lat).conv, 0) / L.length, convAll = P.sub.reduce((a, p) => a + p.conv * Math.cos(p.lat), 0) / P.sub.reduce((a, p) => a + Math.cos(p.lat), 0);
  assert.ok(convAt(out) > convAll * 1.1, `${convAt(out).toFixed(3)} against ${convAll.toFixed(3)}`);
  // (a giant with a quarter of the heat forms about a quarter of the storms)
  const hot = birthsIn(copyW(W, { life: { heat: 1 } }), 1, 20000, 20599).length, cold = birthsIn(copyW(W, { life: { heat: 0.25 } }), 1, 20000, 20599).length;
  assert.ok(Math.abs(cold / hot - 0.25) < 0.08, `${cold} against ${hot}`);
  // (an ice giant's big anticyclones dark spots, its small ones bright ovals; a gas giant's medium cyclones brown barges, its small ones cyclones)
  assert.ok(birthsIn(copyW(LOOKS.neptune.weather), 2, 1000, 1400).every((s) => s.name === 'DARK SPOT'));
  assert.ok(birthsIn(copyW(W), 1, 1000, 1200).filter((s) => s.sign < 0).every((s) => s.name === 'BROWN BARGE'));
});

test('a life: an outbreak at birth (bright, a lightning hotspot), growing to its size, calm while grown, shrinking and fading, gone; lifetimes by size', () => {
  const W = copyW(LOOKS.jupiter.weather), B = birthsIn(W, 1, 30000, 30100).filter((s) => s.sign > 0 && !s.outbreak);
  assert.ok(B.length > 5);
  for (const s of B) {
    const at = (f) => stormState(s, s.b + f * s.L);
    const a = at(0.01), m = at(0.5), d = at(0.93);
    assert.ok(a.ob > 0.9 && a.w < 0.5 * m.w, 'born a small bright outbreak');
    assert.ok(m.ob === 0 && m.k === 1 && Math.abs(m.w - s.wMax) < 1e-9, 'grown');
    assert.ok(d.k < 0.5 && d.w < m.w, 'dying: fading and shrinking');
    assert.ok(s.L >= TIERS[1].life[0] && s.L <= TIERS[1].life[1]);
  }
  const small = birthsIn(W, 0, 30000, 30030).filter((s) => !s.outbreak), out = birthsIn(W, 0, 30000, 30030).filter((s) => s.outbreak), dark = birthsIn(copyW(LOOKS.neptune.weather), 2, 500, 700);
  const mean = (L) => L.reduce((a, s) => a + s.L, 0) / L.length / DAY;
  assert.ok(mean(out) < mean(small) && mean(small) < mean(B) && mean(B) < mean(dark), `${mean(out).toFixed(1)} < ${mean(small).toFixed(1)} < ${mean(B).toFixed(1)} < ${mean(dark).toFixed(1)} days`);
});

test('mergers: two vortices of one sign at one latitude drifting together become one bigger storm, the same whichever chunk settles it', () => {
  const W = copyW(LOOKS.jupiter.weather);
  let found = null;
  for (let c = Math.floor(MT / CHUNK_S); !found && c < Math.floor(MT / CHUNK_S) + 2000; c += 4) found = chunkStorms(W, c).find((s) => s.mergedAt != null && s.mergedAt >= c * CHUNK_S && s.mergedAt < (c + 4) * CHUNK_S);
  assert.ok(found, 'a merger within about three years of game time');
  const small = found, big = small.into, t = small.mergedAt;
  assert.equal(big.grewAt, t);
  assert.equal(small.sign, big.sign); assert.ok(small.wMax <= big.wMax);
  assert.ok(Math.abs(small.lat - big.lat) < 0.75 * (small.wMax + big.wMax));
  // (touching when they met, the smaller drawn onto the bigger by the merger's end, then gone; the bigger grown to both their areas)
  const before = stormState(big, t - 60), end = stormState(small, t + MERGE_S - 1), bigEnd = stormState(big, t + MERGE_S);
  assert.ok(ang(end.lon, bigEnd.lon) < 0.02 && Math.abs(end.lat - bigEnd.lat) < 0.01 && end.k < 0.01, 'drawn into it');
  assert.ok(bigEnd.w > before.w * 1.05 && Math.abs(big.w2 - Math.hypot(big.wMax, small.wMax)) < 1e-12, 'grown');
  assert.ok(!lifeStorms(W, t + MERGE_S + 60).some((s) => s.id === small.id), 'gone after');
  const during = lifeStorms(W, t + 0.5 * MERGE_S).find((s) => s.id === small.id);
  if (during) assert.equal(during.phase, 'merging');
  // (settled the same from a chunk a week later and from a fresh cache)
  const again = chunkStorms(copyW(W), Math.floor((t + 7 * DAY) / CHUNK_S)).find((s) => s.id === big.id);
  if (again) assert.equal(again.grewAt, t);
  const fresh = chunkStorms(copyW(W), Math.floor(t / CHUNK_S)).find((s) => s.id === small.id);
  assert.equal(fresh.mergedAt, t); assert.equal(fresh.into.id, big.id);
});

test('Mavis 1102 keeps its painting: its painted storm and its great storm always, a few storms coming and going over it, and where one dies the face is the painting again', () => {
  const sc = systemScene(MW1_SEED, MAVIS.systemId, sp, MT), b = sc.byId[MAVIS.bodyId], W = weatherOf(b);
  assert.equal(mainNow(W, MT).k, 1); assert.equal(mainNow(W, MT + 200 * DAY).k, 1);
  const tex = bodyTexture(b.b, sc.texSeed), GF = giantField(b, tex, sc.texSeed);
  // (most of the time a few storms over it, some of the time none)
  let n = 0, none = 0;
  for (let d = 0; d < 365; d++) { const k = lifeStorms(W, MT + d * DAY).length; n += k; if (!k) none++; }
  assert.ok(n / 365 < 4 && none > 3, `${(n / 365).toFixed(1)} storms on average, none on ${none} days`);
  // (the painting: the face with no lifecycle storms, its weather's own storm and great storm still there)
  const GF0 = { ...GF, W: copyW(W, { life: { rate: 0 } }) };
  const color = (G, t, lat, lon) => { const FR = flowFrame(G, t, t, 1e5), cl = Math.cos(lat), q = [0, 0, 0, 0]; unlitAt(G, FR, cl * Math.cos(lon), cl * Math.sin(lon), Math.sin(lat), 40, 80, q, stormCard); return { q, FR }; };
  assert.equal(flowFrame(GF0, MT, MT, 1e5).card.vs.length, 2, 'the painting: its storm and its great storm');
  // (a grown storm: its face is not the painting; a day after it dies, with none other near, the painting again, texel for texel)
  let checked = 0;
  for (let d = 0; d < 365 && checked < 3; d += 3) {
    const t = MT + d * DAY, s = lifeStorms(W, t).find((x) => x.phase === 'mature' && !x.src.outbreak && x.w > 0.03);
    if (!s) continue;
    const a = color(GF, t, s.lat, s.lon).q, p = color(GF0, t, s.lat, s.lon).q;
    assert.ok(Math.abs(a[0] - p[0]) + Math.abs(a[1] - p[1]) + Math.abs(a[2] - p[2]) > 12, `${s.id}: the storm shows (${a.map(Math.round)} against ${p.map(Math.round)})`);
    const tEnd = s.src.d + DAY, st = stormState(s.src, s.src.d), lat = st.lat, lon = st.lon;
    if (lifeStorms(W, tEnd).some((x) => ang(x.lon, lon) * Math.cos(lat) < 10 * x.w && Math.abs(x.lat - lat) < 10 * x.w)) continue;
    const e = color(GF, tEnd, lat, lon).q, pe = color(GF0, tEnd, lat, lon).q;
    for (let c = 0; c < 3; c++) assert.equal(e[c], pe[c], `${s.id}: the painting again`);
    checked++;
  }
  assert.ok(checked >= 2, `${checked} storms seen die back into the painting`);
});

test('the weather\'s storm: a painted one permanent (Mavis 1102\'s, Jupiter\'s Great Red Spot, the ice giant\'s dark spot); Neptune\'s and a generated giant\'s come and go', () => {
  for (const id of ['mavis', 'jupiter', 'saturn', 'mavis_ice', 'uranus']) for (let d = 0; d < 800; d += 17) assert.equal(mainNow(LOOKS[id].weather, MT + d * DAY).k, 1, id);
  const sc = systemScene(MW1_SEED, 'mw1:0.0.0.14', sp, MT), gen = weatherOf(sc.byId.p9);
  for (const W of [LOOKS.neptune.weather, gen]) {
    let alive = 0, gone = 0, lons = new Set();
    for (let d = 0; d < 800; d += 2) { const M = mainNow(W, MT + d * DAY); if (M.alive) { alive++; lons.add(Math.round(M.lon * 2)); } else gone++; }
    assert.ok(alive > 100 && gone > 50 && lons.size >= 3, `${W.id}: alive ${alive}, gone ${gone}`);
  }
  // (while gone, it is not listed and the air over its latitude is calm of it)
  let t = MT;
  while (mainNow(gen, t).alive) t += DAY;
  assert.ok(!giantStorms(sc.byId.p9, t).some((s) => s.which === 'storm'));
});

test('Saturn erupts a great white storm once a cycle (a head and a tail of white clouds spreading round the planet), the same eruption from any chunk', () => {
  const W = LOOKS.saturn.weather, cfg = lifeConfig(W);
  assert.equal(cfg.gws.period, GWS.period);
  const c = Math.floor(MT / GWS.period) + 1, E = eruption(W, c);
  assert.equal(E.length, 1 + GWS.n); assert.equal(E[0].name, 'GREAT WHITE STORM');
  assert.ok(E[0].b >= c * GWS.period && E[0].b < (c + 1) * GWS.period);
  const t = E[0].b + 8 * DAY, L = lifeStorms(copyW(W), t), head = L.find((s) => s.id === E[0].id);
  assert.ok(head && head.ob > 0.6 && head.act > 0.9, 'the head boiling, its lightning a hotspot');
  assert.ok(L.filter((s) => s.id.startsWith(`g${c.toString(36)}t`)).length >= 4, 'its tail');
  // (the tail spreads: its clouds farther apart in longitude late than early)
  const spread = (tt) => { const T = lifeStorms(copyW(W), tt).filter((s) => s.src.gws); let m = 0; for (const p of T) for (const q of T) m = Math.max(m, ang(p.lon, q.lon)); return m; };
  assert.ok(spread(E[0].b + 14 * DAY) > spread(E[0].b + 7 * DAY));
  assert.ok(!lifeStorms(copyW(W), E[0].b + 40 * DAY).some((s) => s.src.gws && s.src.b < E[0].b + 30 * DAY), 'faded by the next season');
  // (no other giant of the Sun's has one; a generated gas giant may)
  for (const id of ['jupiter', 'neptune', 'mavis', 'uranus']) assert.equal(lifeConfig(LOOKS[id].weather).gws, null, id);
});

test('lightning follows the storms\' lives: a newborn outbreak a hotspot in the air, a grown anticyclone calm', () => {
  const W = copyW(LOOKS.jupiter.weather), B = birthsIn(W, 0, 40000, 40200);
  const o = B.find((s) => s.outbreak), a = B.find((s) => s.sign > 0 && !s.outbreak);
  const tO = o.b + 0.1 * o.L, tA = a.b + 0.5 * a.L;
  const lo = lifeStorms(W, tO).find((s) => s.id === o.id), la = lifeStorms(W, tA).find((s) => s.id === a.id);
  if (lo) { assert.ok(lo.act > 0.9); assert.ok(lifeAt(W, lo.lat, lo.lon, tO).storm > 0.8); }
  if (la) { assert.ok(la.act < 0.2); assert.ok(lifeAt(W, la.lat, la.lon, tA).storm < 0.5); }
  assert.ok(lo || la);
});

test('the card packs only the vortices the eye sees anything of (the pixels\' loop as short as the storms in view); with no eye (the cloud map), all', async () => {
  const { seenVortices } = await import('../src/flight/gpu-giant.js');
  const mk = (lat, lon, w) => ({ v: { lat, w }, lonC: lon });
  const FR = { vs: [mk(0, 0, 0.03), mk(0, Math.PI, 0.03), mk(0.2, 1.4, 0.03), mk(0, Math.PI, 0.2)] }, T0 = [1, 0, 0], T1 = [0, 1, 0], T2 = [0, 0, 1];
  // (the eye 3 radii out over longitude 0: the near storm kept, the far one left out, one just past the limb kept for its wake, a big one opposite kept for its reach)
  assert.deepEqual(seenVortices(FR, T0, T1, T2, [3, 0, 0]), [0, 2, 3]);
  assert.deepEqual(seenVortices({ vs: [mk(0, Math.PI, 0.03), mk(0, Math.PI, 0.3)] }, T0, T1, T2, [3, 0, 0]), [1]);
  assert.deepEqual(seenVortices(FR, T0, T1, T2, [0, 0, 0]), [0, 1, 2, 3]);
});
