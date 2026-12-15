// The Keel Gallery (assets/concepts/docs/concepts-info-gemini.md): the aerostat carrier's concourse (src/flight/carrier.js),
// slung under the middle of its flight deck. A long hall whose sides are glass from the floor to the overhead, leaning
// out as they rise, so you lean on the rail and look down at the storm deck rolling past underfoot, the lightning in
// it, the winch lines dropping away abaft. Exposed white-and-orange trusses overhead, departure boards at either end,
// the lifts up to the pads (two at each end, and the middle pad's in the core in the middle of the hall), a spacer's
// coffee counter, the contracts terminals, the market stall and the outfitter, the crew board on the core.
//
// Built as the ring promenade is (walk/promenade.js): one room, a hull's faces from the same finishes. Its frame: x
// along the carrier's deck (its bow +x), y to port, z up from the gallery's floor, meters; the outside through the
// glass is the real one (src/ui/pilot.js maps the eye out to the carrier's keel). Pure: no DOM.
import { hash, strHash } from '../render/gfx.js';
import { uvsOf, faceShade } from '../ships/materials.js';
import { normalOf } from '../ships/build.js';
import { timing } from './crowd.js';
import { alienOf, describe, speciesMix, fromMix, lookOf, SPECIES } from '../aliens/alien.js';
import { say } from '../aliens/speech.js';
import { aerostatMaterials } from './promenade.js';

/** The hall (m): its half length, its floor's half width (to the rail), the glass's lean out to the overhead, its height. */
export const KEEL = { hx: 30, hy: 6.6, out: 2.4, h: 4.6 };
/** The lifts to the pads: where each opens (m) and which way it faces (its door's outward normal). */
export const LIFTS = [
  { pad: 1, at: [-KEEL.hx, -2.6], n: [1, 0] }, { pad: 2, at: [-KEEL.hx, 2.6], n: [1, 0] },
  { pad: 3, at: [0, -1.6], n: [0, -1] },
  { pad: 4, at: [KEEL.hx, -2.6], n: [-1, 0] }, { pad: 5, at: [KEEL.hx, 2.6], n: [-1, 0] },
];

/**
 * The gallery: a layout for src/walk/world.js ({ name, mesh: { polys }, rooms, portals, solids, npcs, ... }).
 * ap: the carrier (its name, id). crew: who's looking for a berth today, by the crew board.
 */
export function keelLayout(ap, seed = 0, { crew = [] } = {}) {
  const { hx, hy, out, h } = KEEL, mats = aerostatMaterials(), polys = [], room = 'kg_hall';
  const add = (m, pts, { shade, name, info, cull = true } = {}) => {
    const mat = mats.get(m), n = normalOf(pts), sh = shade ?? faceShade(n);
    const mid = pts.reduce((s, q) => [s[0] + q[0] / pts.length, s[1] + q[1] / pts.length, s[2] + q[2] / pts.length], [0, 0, 0]);
    polys.push({ pts, uv: uvsOf({ m, pts }, mat), tex: mat.tex, sh, glow: mat.glow, c: mat.avg, kind: 'int', n: cull ? n : null, ln: n, mid, rad: Math.max(...pts.map((q) => Math.hypot(q[0] - mid[0], q[1] - mid[1], q[2] - mid[2]))), room, name: name || 'The Keel Gallery', info: info || '' });
  };
  /** An upright box (x0..x1, y0..y1, z0..z1), its faces outward; its top and one side of their own finish if given. */
  const box = (m, x0, x1, y0, y1, z0, z1, o = {}) => {
    const P = (x, y, z) => [x, y, z];
    add(o.topM || m, [P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], o);
    add(o.sideM && o.face === 'y0' ? o.sideM : m, [P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)], o);
    add(o.sideM && o.face === 'y1' ? o.sideM : m, [P(x1, y1, z0), P(x0, y1, z0), P(x0, y1, z1), P(x1, y1, z1)], o);
    add(o.sideM && o.face === 'x0' ? o.sideM : m, [P(x0, y1, z0), P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1)], o);
    add(o.sideM && o.face === 'x1' ? o.sideM : m, [P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1)], o);
  };
  const info = `The Keel Gallery of ${ap.name}, slung under the middle of its flight deck: the storm deck rolling past under the glass, the lifts up to the pads at either end and in the core.`;
  // ── the hall: floor, overhead, and the glass all down both sides, leaning out as it rises ──
  add('floor', [[-hx, -hy, 0], [hx, -hy, 0], [hx, hy, 0], [-hx, hy, 0]], { shade: 0.9, info });
  for (const s of [-1, 1]) add('tread', s < 0 ? [[-hx, -hy, 0.01], [hx, -hy, 0.01], [hx, -hy + 0.5, 0.01], [-hx, -hy + 0.5, 0.01]] : [[-hx, hy - 0.5, 0.01], [hx, hy - 0.5, 0.01], [hx, hy, 0.01], [-hx, hy, 0.01]], { shade: 0.9 });
  add('ceiling', [[-hx, hy + out, h], [hx, hy + out, h], [hx, -hy - out, h], [-hx, -hy - out, h]], { shade: 0.75 });
  // light strips down the overhead, and the trusses across it: white and orange, braced
  for (const y of [-3.5, 3.5]) add('light', [[-hx, y + 0.35, h - 0.02], [hx, y + 0.35, h - 0.02], [hx, y - 0.35, h - 0.02], [-hx, y - 0.35, h - 0.02]], { shade: 1 });
  for (let x = -hx + 3; x < hx; x += 6) {
    box('panel', x - 0.2, x + 0.2, -hy - out + 0.1, hy + out - 0.1, h - 0.55, h - 0.05, { name: 'Overhead truss', info: 'The deck\'s truss, carried down through the gallery\'s overhead.' });
    for (const s of [-1, 1]) box('hazard', x - 0.15, x + 0.15, s < 0 ? -hy - out + 0.1 : hy + out - 0.4, s < 0 ? -hy - out + 0.4 : hy + out - 0.1, 0, h - 0.5, { name: 'Window frame' });
  }
  // the glass's frames: a mullion every 3 m, a rail at the waist, a kick plate at the foot
  for (const s of [-1, 1]) {
    const Y = (z) => s * (hy + (z / h) * out);
    for (let x = -hx; x <= hx; x += 3) add('frame', [[x - 0.06, Y(0), 0], [x + 0.06, Y(0), 0], [x + 0.06, Y(h), h], [x - 0.06, Y(h), h]], { cull: false, name: 'Window frame' });
    add('frame', [[-hx, Y(2.6), 2.6], [hx, Y(2.6), 2.6], [hx, Y(2.72), 2.72], [-hx, Y(2.72), 2.72]], { cull: false, name: 'Window frame' });
    add('dado', s < 0 ? [[hx, Y(0), 0], [-hx, Y(0), 0], [-hx, Y(0.25), 0.25], [hx, Y(0.25), 0.25]] : [[-hx, Y(0), 0], [hx, Y(0), 0], [hx, Y(0.25), 0.25], [-hx, Y(0.25), 0.25]], { cull: false });
    box('frame', -hx, hx, s * (hy - 0.18) - 0.03, s * (hy - 0.18) + 0.03, 1.0, 1.08, { name: 'The rail', info: 'Lean on it and look down: the storm deck, a few kilometers under your feet.' });
    for (let x = -hx + 1.5; x < hx; x += 3) box('frame', x - 0.03, x + 0.03, s * (hy - 0.18) - 0.03, s * (hy - 0.18) + 0.03, 0, 1.0, { name: 'The rail' });
  }
  // ── the end walls: the lifts to the pads, a departure board over them ──
  // (every face here is wound counterclockwise seen from the hall, so its normal points into it: the faces are culled
  // from behind, and one wound the other way is simply not drawn; see tests/keel-textures.test.mjs)
  for (const e of [-1, 1]) {
    const x = e * hx, wy = hy + out;
    const W = (y0, y1, z0, z1, m = 'panel') => add(m, e > 0 ? [[x, y1, z0], [x, y0, z0], [x, y0, z1], [x, y1, z1]] : [[x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1]], { name: 'The gallery\'s end wall' });
    // (its outline: the glass leans out, so the wall's a trapezoid: a band at a time)
    const halfAt = (z) => hy + (z / h) * out;
    W(-halfAt(1), halfAt(1), 0, 1, 'dado');
    for (const [z0, z1] of [[1, 3.2], [3.2, h - 0.5], [h - 0.5, h]]) {
      const lo = halfAt(z0), hi = halfAt(z1);
      if (z0 === 1) {
        // around the two lift doors (y ±2.6, 1.6 wide, up to 2.6)
        for (const [a, b] of [[-lo, -3.4], [-1.8, 1.8], [3.4, lo]]) W(a, b, 1, 2.6);
        W(-lo, lo, 2.6, 3.2);
      } else W(-hi, hi, z0, z1, z1 === h ? 'hazard' : 'panel');
    }
    for (const y of [-2.6, 2.6]) {
      const L = LIFTS.find((q) => q.at[0] === x && q.at[1] === y);
      const xx = x - e * 0.02;
      add('gate', e > 0 ? [[xx, y + 0.8, 0], [xx, y - 0.8, 0], [xx, y - 0.8, 2.6], [xx, y + 0.8, 2.6]] : [[xx, y - 0.8, 0], [xx, y + 0.8, 0], [xx, y + 0.8, 2.6], [xx, y - 0.8, 2.6]], { name: `Lift: pad ${L.pad}`, info: `The lift up through the truss to pad ${L.pad} and its boarding tube.` });
      box('hazard', x - 0.25, x + 0.25, y - 0.95, y - 0.8, 0, 2.75, { name: `Lift: pad ${L.pad}` }); box('hazard', x - 0.25, x + 0.25, y + 0.8, y + 0.95, 0, 2.75, { name: `Lift: pad ${L.pad}` });
      box('hazard', x - 0.25, x + 0.25, y - 0.95, y + 0.95, 2.6, 2.8, { name: `Lift: pad ${L.pad}` });
      add('sign', e > 0 ? [[xx - e * 0.02, y + 0.6, 2.9], [xx - e * 0.02, y - 0.6, 2.9], [xx - e * 0.02, y - 0.6, 3.25], [xx - e * 0.02, y + 0.6, 3.25]] : [[xx - e * 0.02, y - 0.6, 2.9], [xx - e * 0.02, y + 0.6, 2.9], [xx - e * 0.02, y + 0.6, 3.25], [xx - e * 0.02, y - 0.6, 3.25]], { name: `PAD ${L.pad}` });
    }
    // the departure board across the top of the wall
    add('screen', e > 0 ? [[x - 0.03, 3, 3.4], [x - 0.03, -3, 3.4], [x - 0.03, -3, 4.0], [x - 0.03, 3, 4.0]] : [[x + 0.03, -3, 3.4], [x + 0.03, 3, 3.4], [x + 0.03, 3, 4.0], [x + 0.03, -3, 4.0]], { name: 'Departures', info: 'The pads, and who\'s on them: in, docked, cleared out.' });
  }
  // ── the core in the middle: the lift up to the middle pad, the crew board on its far side ──
  box('panel', -1.6, 1.6, -1.6, 1.6, 0, h, { name: 'The lift core', info: 'The middle pad\'s lift, straight up through the deck.' });
  add('gate', [[-0.8, -1.62, 0], [0.8, -1.62, 0], [0.8, -1.62, 2.6], [-0.8, -1.62, 2.6]], { name: 'Lift: pad 3', info: 'The lift up to pad 3 and its boarding tube.' });
  add('sign', [[-0.6, -1.64, 2.9], [0.6, -1.64, 2.9], [0.6, -1.64, 3.25], [-0.6, -1.64, 3.25]], { name: 'PAD 3' });
  for (const s of [-1, 1]) box('hazard', s * 1.6 - 0.12, s * 1.6 + 0.12, -1.72, 1.72, 0, h, { name: 'The lift core' });
  add('screen', [[1.2, 1.63, 1.2], [-1.2, 1.63, 1.2], [-1.2, 1.63, 2.6], [1.2, 1.63, 2.6]], { name: 'Crew board', info: 'Who\'s looking for a berth today. E at the board.' });
  // ── the counters ──
  const solids = [{ room, x: [-1.7, 1.7], y: [-1.7, 1.7], name: 'The lift core' }];
  const solid = (x0, x1, y0, y1, name) => solids.push({ room, x: [x0, x1], y: [y0, y1], name });
  // the coffee counter, with its machine and a menu board
  box('counter', -24, -16, 2.2, 3.0, 0, 1.05, { topM: 'top', name: 'The Ballast Cup', info: 'A spacer\'s coffee counter: strong, hot, and not cheap this far up.' }); solid(-24, -16, 2.2, 3.0, 'The Ballast Cup');
  box('frame', -23.4, -22.6, 2.4, 2.9, 1.05, 1.65, { name: 'Coffee machine' });
  box('screen', -21, -18, 4.0, 4.06, 1.6, 2.4, { name: 'The Ballast Cup', info: 'The menu: coffee, coffee with something in it, and soup.' }); solid(-21, -18, 3.9, 4.1, 'Menu');
  for (const x of [-23, -21, -19, -17]) box('bench', x - 0.2, x + 0.2, 1.3, 1.7, 0, 0.7, { name: 'Stool' });
  // the contracts terminals, back to back down the middle
  for (const x of [10, 12, 14]) { box('panel', x - 0.45, x + 0.45, -0.3, 0.3, 0, 1.2, { topM: 'top', name: 'Contracts terminal', info: 'The carrier\'s work: sampling runs, hauls, passages. E at the screen.' }); box('screen', x - 0.4, x + 0.4, -0.06, 0.06, 1.2, 1.9, { name: 'Contracts terminal', info: 'E at the screen.' }); solid(x - 0.45, x + 0.45, -0.3, 0.3, 'Contracts terminal'); }
  // the market stall and the outfitter, facing across the hall
  for (const [y0, y1, nm, inf] of [[-5.2, -4.4, 'Market stall', `${ap.name}'s market: what the carrier pulls up from the deep, what it wants hauled in. E at the counter.`], [4.4, 5.2, 'Outfitter', 'Pressure hulls, scoops and winch kit, fitted while you wait. E at the counter.']]) {
    box('counter', 18, 24, y0, y1, 0, 1.05, { topM: 'top', name: nm, info: inf }); solid(18, 24, y0, y1, nm);
    box('screen', 19.5, 22.5, y0 < 0 ? y0 + 0.2 : y1 - 0.26, y0 < 0 ? y0 + 0.26 : y1 - 0.2, 1.05, 1.6, { name: nm, info: inf });
  }
  // benches by the glass, facing out
  for (const x of [-10, -4, 4, 6, 26]) for (const s of [-1, 1]) { if (x > 17 && x < 25) continue; box('bench', x - 1.2, x + 1.2, s * 4.8 - 0.3, s * 4.8 + 0.3, 0.42, 0.5, { name: 'Bench', info: 'A bench facing the glass and the storm.' }); box('planter', x - 1.2, x + 1.2, s * 4.8 - 0.3, s * 4.8 + 0.3, 0, 0.42, { name: 'Bench' }); solid(x - 1.2, x + 1.2, s * 4.8 - 0.3, s * 4.8 + 0.3, 'Bench'); }

  // ── its people ──
  const hh = strHash(`${seed}:${ap.id}:keel`), r = (k) => hash(hh, k), mix = speciesMix(hh), alienShare = 0.3 + r(90) * 0.25;
  const LINES = {
    bartender: ['Coffee\'s the one thing up here that isn\'t hydrogen. Drink up.', 'When the winch comes up with a full pod, the whole gallery cheers.', 'Watch the glass when the lightning\'s close. It goes white all at once.'],
    clerk: ['Sampling runs pay best. Down the winch line\'s path and back up full.', 'The deep fractions fetch a price at the stations. Haul some up.', 'Bounties are paid anywhere in the system you earned them.'],
    stallholder: ['Deep gas, straight off the winch. The refineries can\'t get enough.', 'We\'re short of everything that isn\'t air. Bring water, metals, food.', 'Prices move with the storm. When it flares, so do they.'],
    outfitter: ['Going under the clouds? A braced hull at least. Better, a deep one.', 'The fans hold us head to wind. Your ship has to hold itself.', 'I can fit a scoop that won\'t choke on the haze.'],
    traveler: ['I could watch the storm from here for hours. I have, actually.', 'That pod on the winch goes down further than any ship I\'d fly.', 'Count the seconds after a flash. Sound runs fast in this air.', 'The deck shakes when a big hauler sets down. You get used to it.', 'They say the carrier has never once come down. Not in forty years.'],
  };
  const STAFF = { bartender: 'trader', clerk: 'broker', outfitter: 'engineer', stallholder: 'trader' };
  const HUMAN_STAFF = { bartender: 'trader', clerk: 'clerk', outfitter: 'mechanic', stallholder: 'trader' };
  let n = 0;
  const person = (role, x, y, yaw) => {
    const k = 20 + n++ * 7, staff = role !== 'traveler', alien = r(k + 6) < (staff ? alienShare * 0.6 : alienShare);
    const ind = alien ? alienOf(strHash(`${hh}:alien:${k}`), { species: fromMix(mix, r(k + 5)), role: STAFF[role] || null }) : alienOf(strHash(`${hh}:human:${k}`), { species: 'human', faction: null, role: staff ? HUMAN_STAFF[role] : 'traveler' });
    const d = describe(ind);
    return { role, room, at: [x, y, 0], facing: 1, yaw, name: staff ? `${ind.name.split(' ')[0]}, the ${role === 'bartender' ? 'barista' : role}` : ind.name, sub: staff ? `${role === 'bartender' ? 'Barista' : role[0].toUpperCase() + role.slice(1)} · ${ap.name}${alien ? ` · ${SPECIES[ind.species].name}` : ''}` : d.sub, info: staff ? d.info.replace(/^[^·]+· /, '') : d.info, lines: staff ? LINES[role].map((l, i) => say(ind.dialect, l, ind.seed, i)) : ind.lines, look: lookOf(ind), person: ind, alien: alien ? ind : null };
  };
  const npcs = [
    person('bartender', -20, 3.6, -Math.PI / 2),
    person('clerk', 16, 1.2, Math.PI),
    person('stallholder', 21, -5.8, Math.PI / 2),
    person('outfitter', 21, 5.8, -Math.PI / 2),
    person('traveler', -22, 1.0, Math.PI / 2), person('traveler', -18.5, 0.9, Math.PI / 2),
    person('traveler', -7, -5.9, -Math.PI / 2), person('traveler', 2, 5.9, Math.PI / 2), person('traveler', 8, -5.9, -Math.PI / 2), person('traveler', -14, 5.9, Math.PI / 2),
    ...crew.slice(0, 4).map((c, i) => ({ role: 'crew', crewId: c.id, room, at: [-1.5 + i, 3.6 + (i % 2) * 0.8, 0], facing: 1, yaw: -Math.PI / 2, name: c.name, sub: `Crew for hire · ${c.roleName} (${c.skillName})${c.alien ? ` · ${SPECIES[c.alien.species].name}` : ''}`, info: c.alien ? describe(c.alien).info : '', lines: c.lines, look: c.alien ? lookOf(c.alien) : c.person ? lookOf(c.person) : c.look, alien: c.alien || null, person: c.person || c.alien || null })),
    ...Array.from({ length: 8 }, (_, i) => walkerOf(hh, i, mix, alienShare)),
  ];
  return {
    name: ap.name, decks: [{ id: 'deck', name: 'Keel Gallery', z: [0, h] }], doorH: 2.6, hatches: [], shafts: [], ducts: [], windows: [], modules: [], hull: { parts: [] },
    mesh: { polys }, rooms: [{ id: room, outline: [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]], floor: 0, ceiling: h, name: 'The Keel Gallery', info, role: 'concourse' }], portals: [], solids, npcs,
  };
}

const WALKER_LINES = ['End to end and back. It\'s the only walk on the carrier.', 'My hauler\'s up on pad two. The lift takes forever.', 'Have you seen the pod come up? Steaming, and coated in ice.', 'The coffee here is the best on Mavis. Also the only.', 'If you need crew, the board\'s on the lift core.'];
/** One walker of the gallery: up and down its length on one side or the other, a stop at the glass now and then. */
function walkerOf(hh, i, mix, alienShare) {
  const h = hh + i * 7919, y = (hash(h, 1) < 0.5 ? -1 : 1) * (2.6 + hash(h, 2) * 1.2), x0 = -KEEL.hx + 3, x1 = KEEL.hx - 3, stop = -12 + hash(h, 3) * 24;
  const route = [[x0, y, 2 + hash(h, 4) * 4], [stop, y, 0], [stop, Math.sign(y) * (KEEL.hy - 0.7), 5 + hash(h, 5) * 8], [stop, y, 0], [x1, y, 2 + hash(h, 6) * 4]];
  const speed = 1.0 + hash(h, 7) * 0.4, legs = timing(route, speed);
  const al = hash(h, 8) < alienShare ? alienOf(strHash(`${hh}:walker:${i}`), { species: fromMix(mix, hash(h, 9)) }) : alienOf(strHash(`${hh}:walker-h:${i}`), { species: 'human', role: ['traveler', 'pilot', 'dockhand', 'trader'][Math.floor(hash(h, 10) * 4)] });
  const human = al.species === 'human';
  return { id: `walker-${i}`, role: 'walker', name: al.name, sub: human ? 'Passing through' : `${SPECIES[al.species] ? SPECIES[al.species].name : al.species} · passing through`, info: '', lines: human ? [WALKER_LINES[i % WALKER_LINES.length]].map((l, k) => say(al.dialect, l, al.seed, k)) : al.lines.slice(0, 2), look: lookOf(al), person: al, alien: human ? null : al, route, legs, cycle: legs[legs.length - 1].t1, phase: hash(h, 11) * 600, speed, room: 'kg_hall', at: [route[0][0], route[0][1], 0], facing: 1 };
}

/** Which of the gallery's places a spot is at (within reach): { kind ('lift' with its pad | 'bar' | 'board' | ...) } or null. */
export function keelSpot(x, y, reach = 1.6) {
  for (const L of LIFTS) { const sx = L.at[0] + L.n[0] * 1.0, sy = L.at[1] + L.n[1] * 1.0; if (Math.hypot(x - sx, y - sy) < reach * 0.8) return { kind: 'gate', pad: L.pad, at: [sx, sy] }; }
  const S = { bar: [-20, 1.3], board: [12, 1.1], market: [21, -3.2], outfit: [21, 3.2], crew: [0, 2.8] };
  for (const [k, p] of Object.entries(S)) if (Math.hypot(x - p[0], y - p[1]) < reach) return { kind: k };
  return null;
}
/** Where you come in from pad n's lift (m), and the way you face. */
export function keelArrival(n) {
  const L = LIFTS[n - 1];
  return { x: L.at[0] + L.n[0] * 1.2, y: L.at[1] + L.n[1] * 1.2, yaw: Math.atan2(L.n[1], L.n[0]) };
}
