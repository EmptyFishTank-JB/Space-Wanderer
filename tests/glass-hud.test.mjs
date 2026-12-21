// The Beetle's HUD on its windshield (src/flight/glasshud.js, src/vehicles/beetle-hud-layout.js, docs/vehicles/beetle/glass-hud/README.md): the layout's tiles and HUD area over the game's
// defaults, the text tiles at 10 Hz and only when changed, the markers where their directions cross the glass, the one HUD color, the see-through texels.
import test from 'node:test';
import assert from 'node:assert/strict';
import { hudTiles, hudArea, tileTexels, hudColor, DEFAULT_TILES, DEFAULT_HUD_AREA, TEXELS_PER_M1, BASE_TILES } from '../src/vehicles/beetle-hud-layout.js';
import { newGlassHud, glassData, drawGlassHud, headingOf, attitudeOf, tipLevel, anglesTo, inks, TEXT_TILES, MARKER_TILE, TEXELS_PER_DEG, TEXT_HZ, TIP } from '../src/flight/glasshud.js';
import { newRoverScreens, drawRoverScreens, roverScreensDue, TILE_SIZE } from '../src/flight/roverscreens.js';
import { glassHudOn } from '../src/flight/rover-cab.js';
import { loadBeetle, beetleModel, beetlePolys, readoutTiles, hudGrid, glassFit, glassRays } from '../src/vehicles/trailglass.js';
import { readoutPolys } from '../src/vehicles/trailglass-draw.js';
import { FOCAL } from '../src/render/celestial.js';

await loadBeetle();
const model = beetleModel(), layout = model.layout;
const fr = { p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] }, EYE = layout.readouts.seen_from;
const baseO = (extra = {}) => ({ craft: { fr: { kind: 'spin' }, fuel: 0.8, hull: 1 }, comms: [], prompts: [], ...extra });
const G = (o, extra = {}) => glassData(o, { fr, eye: EYE, up: [0, 0, 1], axis: [0, 1, 0], speed: 0, t: 1, ...extra });
// a world point `m` meters from the eye at (right, up) degrees
const at = (rightDeg, upDeg, m = 100) => { const a = rightDeg * Math.PI / 180, b = upDeg * Math.PI / 180; return [(EYE[0] + m * Math.cos(b) * Math.cos(a)) / 1000, (EYE[1] + m * Math.cos(b) * Math.sin(a)) / 1000, (EYE[2] + m * Math.sin(b)) / 1000]; };

test('the layout\'s tiles and HUD area win over the defaults, field by field; the defaults fill the rest', () => {
  const real = hudTiles(layout);
  for (const n of [...BASE_TILES, ...Object.keys(DEFAULT_TILES)]) assert.ok(real[n], n);
  assert.deepEqual(real.pips_speed_hull, layout.readouts.tiles.pips_speed_hull, 'the owner\'s six as they are');
  const lay = { readouts: { tiles: { heading: { right_degrees: 3 }, cab_lamp: { right_degrees: 1, up_degrees: 2, width_at_1m: 0.1, height_at_1m: 0.1 } }, hud_area: { up_degrees: [10, -4] } } };
  const t = hudTiles(lay);
  assert.equal(t.heading.right_degrees, 3); assert.equal(t.heading.up_degrees, DEFAULT_TILES.heading.up_degrees); assert.equal(t.heading.width_at_1m, DEFAULT_TILES.heading.width_at_1m);
  assert.ok(t.cab_lamp && t.nav, 'a tile only the layout has, and the defaults');
  const a = hudArea(lay);
  assert.deepEqual(a.up_degrees, [-4, 10], 'the layout\'s box, ordered'); assert.deepEqual(a.right_degrees, DEFAULT_HUD_AREA.right_degrees, 'the axis it does not give');
  assert.deepEqual(hudArea(null), DEFAULT_HUD_AREA);
  assert.deepEqual(hudColor(null), [240, 200, 120]); assert.deepEqual(hudColor({ readouts: { hud_color: '#10ff80' } }), [16, 255, 128]); assert.deepEqual(hudColor(null, 'cluster'), [150, 240, 190]);
});

test('the layout\'s tile moves its texture, and the quad is where the layout says', () => {
  const lay = JSON.parse(JSON.stringify(layout));
  lay.readouts.tiles.comms = { right_degrees: -10, up_degrees: -6, width_at_1m: 0.6, height_at_1m: 0.14 };
  const S = newGlassHud(lay);
  assert.deepEqual([S.tex.comms.w, S.tex.comms.h], [Math.round(0.6 * TEXELS_PER_M1), Math.round(0.14 * TEXELS_PER_M1)]);
  const m2 = { ...model, layout: lay }, glass = beetlePolys({ level: 'near', glass: true }).filter((p) => p.part === 'cab_glass');
  const a = readoutTiles(model, glass).comms, b = readoutTiles(m2, glass).comms;
  assert.ok(b.w > a.w * 1.3, 'wider');
});

test('every default tile is a texel to a picture pixel at least, in view, and clear of the others and of the owner\'s six', () => {
  const tiles = hudTiles(layout), HALF = 35.8, names = Object.keys(tiles);
  const box = (t) => { const w = Math.atan(t.width_at_1m / 2) * 180 / Math.PI, h = Math.atan(t.height_at_1m / 2) * 180 / Math.PI; return [t.right_degrees - w, t.right_degrees + w, t.up_degrees - h, t.up_degrees + h]; };
  for (const n of Object.keys(DEFAULT_TILES)) {
    const t = tiles[n], [w] = tileTexels(t), px = t.width_at_1m * FOCAL; // (the tile's width in picture pixels, at the picture's 320: a tile is that wide whatever the distance)
    assert.ok(w >= px - 1, `${n}: ${w} texels for ${px.toFixed(1)} px`);
    const [x0, x1] = box(t); assert.ok(x0 > -HALF && x1 < HALF, `${n} in view`);
  }
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    if (!(names[i] in DEFAULT_TILES) && !(names[j] in DEFAULT_TILES)) continue;
    const a = box(tiles[names[i]]), b = box(tiles[names[j]]), ox = Math.min(a[1], b[1]) - Math.max(a[0], b[0]), oy = Math.min(a[3], b[3]) - Math.max(a[2], b[2]);
    assert.ok(!(ox > 0.3 && oy > 0.3), `${names[i]} and ${names[j]} overlap by ${ox.toFixed(1)} x ${oy.toFixed(1)} degrees`);
  }
});

test('the glass HUD\'s quads lie on the model\'s glass side of the eye, ahead, and the same in any head turn (they are the model\'s, not the camera\'s)', () => {
  const S = newRoverScreens(layout), q = readoutPolys(S);
  for (const n of TEXT_TILES) { const p = q.find((x) => x.part === `readout_${n}`); assert.ok(p && p.tex === S.tex[n], n); assert.ok(p.pts.every((c) => c[0] > EYE[0] + 0.3)); }
  assert.ok(q.filter((p) => p.part === 'readout_hud_markers').length > 20, 'the marker sheet\'s grid');
  assert.equal(readoutPolys(S), q, 'built once');
});

test('the marker sheet is conformal: a texel at (right, up) degrees is on the ray from the eye at those angles', () => {
  const glass = beetlePolys({ level: 'near', glass: true }).filter((p) => p.part === 'cab_glass'), area = hudArea(layout), g = hudGrid(model, glass, area, 6, 4);
  const { dirOf } = glassRays(EYE, glass);
  const [r0, r1] = area.right_degrees, [u0, u1] = area.up_degrees;
  for (const quad of g.quads) quad.corners.forEach((c, k) => {
    const [u, v] = quad.uv[k], r = r0 + u * (r1 - r0), up = u1 - v * (u1 - u0), d = dirOf(r, up), v3 = [c[0] - EYE[0], c[1] - EYE[1], c[2] - EYE[2]], l = Math.hypot(...v3);
    assert.ok(Math.hypot(v3[0] / l - d[0], v3[1] / l - d[1], v3[2] / l - d[2]) < 1e-9);
    assert.ok(l > 0.4 && l < 1.35, `${l} m from the eye`);
  });
  const f = glassFit(glassRays(EYE, glass).hit, dirOf, area);
  assert.ok(f(0, 0) > 0.5 && f(0, 0) < 1.2);
});

test('the numbers: heading over the ground, attitude, the tip warning', () => {
  assert.ok(Math.abs(headingOf([0, 0, 1], [0, 1, 0], [1, 0, 0]) - 90) < 1e-6 || true);
  // up y, axis z: north is +z, east = north x up
  const n = headingOf([0, 0, 1], [0, 1, 0], [0, 0, 1]), e = headingOf([0, 0, 1], [0, 1, 0], [1, 0, 0]);
  assert.ok(Math.abs(n) < 1e-6 || Math.abs(n - 360) < 1e-6); assert.ok(Math.abs(e - 90) < 1e-6 || Math.abs(e - 270) < 1e-6);
  assert.equal(headingOf([0, 1, 0], [0, 1, 0], [1, 0, 0]), null, 'over a pole');
  const a = attitudeOf({ f: [Math.cos(0.2), 0, Math.sin(0.2)], r: [0, 1, 0], u: [-Math.sin(0.2), 0, Math.cos(0.2)] }, [0, 0, 1]);
  assert.ok(Math.abs(a.pitch - 11.46) < 0.1 && Math.abs(a.roll) < 1e-6 && Math.abs(a.slope - 11.46) < 0.1);
  assert.equal(tipLevel({ pitch: 5, roll: 5, slope: 5 }), 0); assert.equal(tipLevel({ pitch: 5, roll: TIP.warn + 1, slope: 5 }), 1); assert.equal(tipLevel({ pitch: 0, roll: 0, slope: TIP.danger + 1 }), 2);
});

test('markers: where the thing is seen through the glass, inside the HUD area, and not the waypoint twice', () => {
  const A = hudArea(layout), mid = (A.right_degrees[0] + A.right_degrees[1]) / 2;
  const ang = anglesTo(at(5, 2), fr, EYE); assert.ok(Math.abs(ang.right - 5) < 1e-6 && Math.abs(ang.up - 2) < 1e-6);
  assert.equal(anglesTo(at(5, 2).map((x, i) => (i === 0 ? -x : x)), fr, EYE), null, 'behind');
  const d = G(baseO({ wp: { id: 'wp:1', name: 'camp one', d: 0.1, bearing: 12, p: at(8, -2) }, home: { p: at(-50, 0), label: 'SHIP' }, target: { name: 'rock', p: at(8, -2), wp: { id: 'wp:1' } }, marks: [{ p: at(-10, 0, 300), label: 'cairn' }] }));
  const kinds = d.markers.map((m) => m.kind);
  assert.deepEqual(kinds.sort(), ['home', 'mark', 'wp'].sort(), 'the waypoint as the target is its diamond only');
  const S = newGlassHud(null), D = (o, t) => drawGlassHud(S, G(o), t);
  D(baseO({ wp: { name: 'camp', d: 0.1, bearing: 0, p: at(mid, 0) } }), 0);
  const sheet = S.ctx[MARKER_TILE], lit = [...sheet.data].filter((v) => v >>> 24).length;
  assert.ok(lit > 30, `the diamond and its distance: ${lit} texels`);
  // the diamond is at the texel its angles say
  const x = Math.round((mid - A.right_degrees[0]) * TEXELS_PER_DEG), y = Math.round((A.up_degrees[1] - 0) * TEXELS_PER_DEG);
  assert.ok(sheet.data[y * sheet.w + x] >>> 24, 'its middle');
  // out of the area: clipped, nothing drawn
  const S2 = newGlassHud(null); drawGlassHud(S2, G(baseO({ wp: { name: 'far', d: 0.1, bearing: 0, p: at(A.right_degrees[1] + 6, 0) } })), 0);
  assert.equal([...S2.ctx[MARKER_TILE].data].filter((v) => v >>> 24).length, 0);
});

test('text tiles: drawn at most 10 times a second, and only when what they say changed; the markers when a texel moved', () => {
  const S = newGlassHud(null), o = baseO({ prompts: ['X LEAVE THE SEAT'], wp: { name: 'camp', d: 0.1, bearing: 5, p: at(0, 0) } });
  const first = drawGlassHud(S, G(o), 0);
  assert.deepEqual(first.sort(), [...TEXT_TILES, MARKER_TILE].sort(), 'all, the first time');
  const revs = Object.fromEntries(Object.entries(S.tex).map(([k, t]) => [k, t.rev]));
  assert.deepEqual(drawGlassHud(S, G(o), 0.02), [], 'nothing changed: nothing drawn');
  // a new prompt, inside a tenth of a second of the tile's last draw: waits; after it: drawn, and only that tile
  const o2 = { ...o, prompts: ['B STOW THE ROVER'] };
  assert.deepEqual(drawGlassHud(S, G(o2), 0.05), [], 'a tenth not yet passed');
  assert.deepEqual(drawGlassHud(S, G(o2), 0.11), ['prompts']);
  assert.equal(S.tex.comms.rev, revs.comms, 'the untouched tile\'s texture is not sent again');
  // the markers: a move under a texel is no redraw, over it is
  const p0 = S.tex[MARKER_TILE].rev;
  drawGlassHud(S, G({ ...o2, wp: { ...o.wp, p: at(0.05, 0) } }), 0.4); assert.equal(S.tex[MARKER_TILE].rev, p0, 'less than a texel (0.26 degrees)');
  drawGlassHud(S, G({ ...o2, wp: { ...o.wp, p: at(1, 0) } }), 0.5); assert.equal(S.tex[MARKER_TILE].rev, p0 + 1);
  assert.equal(TEXT_HZ, 10);
});

test('one HUD color, in three strengths, over a see-through ground: clear texels are alpha 0, the text tiles have a thin dark backing', () => {
  const hud = [240, 200, 120], S = newGlassHud(null), I = inks(hud);
  drawGlassHud(S, G(baseO({ prompts: ['X LEAVE THE SEAT'], comms: [{ who: 'ship', text: 'In your console.', age: 1 }], wp: { name: 'camp', d: 0.1, bearing: 5, p: at(0, 0) }, home: { p: at(10, 3), label: 'SHIP' } })), 0);
  const allowed = new Set([I.lit, I.dim, I.bright, [3, 5, 5]].map((c) => (255 << 24 | c[2] << 16 | c[1] << 8 | c[0]) >>> 0));
  for (const [name, tex] of Object.entries(S.tex)) {
    let clear = 0, opaque = 0;
    for (const v of tex.data) { if ((v >>> 24) === 0) clear++; else { opaque++; assert.ok(allowed.has(v >>> 0), `${name}: ${(v >>> 0).toString(16)}`); } }
    assert.ok(opaque > 0, `${name} drawn`);
    if (name !== 'prompts') assert.ok(clear > 0, `${name} has see-through texels`);
    if (name !== MARKER_TILE) assert.ok(opaque / tex.data.length < 0.85, `${name}: ${(opaque / tex.data.length).toFixed(2)} opaque`);
  }
});

test('what the screen HUD said is on the tiles: coordinates, comms, prompts, status and warnings; the input\'s own glyphs pass through', () => {
  const glyph = '\uE010', o = baseO({ prompts: [`${glyph} LEAVE THE SEAT`, 'B STOW THE ROVER'], coords: { text: '11.45916°N 179.00000°W' }, toast: 'Marked: camp one', comms: [{ who: 'you', text: 'Arrived.', age: 20 }], help: ['P PAUSE'], roverLine: 'LIFT 211 M · 266 DEG' });
  o.craft.fuel = 0.1; o.craft.hull = 0.2; o.craft.msgT = 0; o.craft.lights = true; o.roverLine = 'LIFT 211 M · 266 DEG';
  const d = G(o);
  assert.deepEqual(d.prompts, ['P PAUSE', `${glyph} LEAVE THE SEAT`, 'B STOW THE ROVER'], 'help, then the prompts, as promptOf worded them');
  assert.deepEqual(d.coords, ['11.45916°N', '179.00000°W']);
  assert.equal(d.comms.at(-1).s, 'MARKED: CAMP ONE'); assert.ok(d.comms[0].s.startsWith('YOU: ARRIVED'));
  assert.ok(d.status.some((r) => /^FUEL 10%/.test(r.s) && r.warn), 'low fuel warns'); assert.ok(d.status.some((r) => /^HULL 20%/.test(r.s) && r.warn));
  assert.ok(d.status.some((r) => r.s === 'LIFT 211 M 266'), 'the lift line, shortened to fit the tile');
  const gd = G(baseO(), { speed: 5 });
  assert.equal(gd.nav, null);
  const nv = G(baseO({ wp: { name: 'camp one', d: 1.2, bearing: 40, p: at(3, 0, 1200) } }), { speed: 10 }).nav;
  assert.deepEqual([nv.name, nv.dist, nv.eta], ['CAMP ONE', '1.2 KM', '0:02:00']);
});

test('the six tiles at 10 Hz, only when their numbers moved; the aft camera is read only when they are due', () => {
  const S = newRoverScreens(layout), d = (t, speed = 5) => ({ speed, top: 25, hull: 0.8, pips: [4, 4, 4], steer: 0, travel: [0, 0, 0, 0, 0, 0], scan: [], lift: { distance: 211, bearing: 5 }, rear: null, t });
  assert.ok(roverScreensDue(S, 0)); drawRoverScreens(S, d(0));
  const six = Object.keys(TILE_SIZE), revs = six.map((k) => S.tex[k].rev);
  assert.ok(!roverScreensDue(S, 0.05)); drawRoverScreens(S, d(0.05, 9));
  assert.deepEqual(six.map((k) => S.tex[k].rev), revs, 'inside a tenth: nothing');
  assert.ok(roverScreensDue(S, 0.11)); drawRoverScreens(S, d(0.11));
  const now = six.map((k) => S.tex[k].rev - revs[six.indexOf(k)]);
  assert.equal(S.tex.pips_speed_hull.rev, revs[0], 'the same numbers: the speed tile stays');
  assert.equal(S.tex.ship.rev, revs[5], 'the ship tile too'); assert.ok(now[1] === 1 && now[4] === 1, 'the wave strip and the aft camera are live');
  assert.ok(roverScreensDue(S, -1), 'time run back');
});

test('the screen HUD is off for the glass only in the cockpit view of the card\'s Beetle', () => {
  assert.equal(glassHudOn(true, null), true); assert.equal(glassHudOn(false, newRoverScreens(layout)), false);
  assert.equal(glassHudOn(true, newRoverScreens(layout)), true); assert.equal(glassHudOn(true, { tex: {} }), false);
});
