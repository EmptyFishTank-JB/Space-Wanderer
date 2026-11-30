// Fighting on foot, in an infiltration site (src/walk/site.js): what you
// carry (a sidearm or a carbine, a personal shield, grenades, a medkit, a lock
// bypass), what each does to whoever it hits, and the guards. A guard walks
// their rounds or stands a post looking about; sees you if you're in front of
// them, in the open and near enough, for long enough (less soon crouched,
// sooner running); turns to a noise and goes to look; finds the fallen; once
// sure of you, calls it in (the alarm: everyone comes) and comes after you,
// shooting whenever they can see you. Energy weapons strip shields; slugs and
// needles do more to what's under them; the stunner puts people to sleep;
// a frag hurts anyone near, you too. Everything's in one state, stepped by
// time, with its own dice, so the same fight goes the same way. Pure: no DOM.
import { roomAt } from './world.js';

/** Weapons on foot. kind: kinetic | energy | stun. dmg a round (pellets: rounds a shot), rate (shots/s), mag, spread (rad), range (m), noise (m heard), reload (s). */
export const ARMS = {
  tack: { name: 'Tack-9 needler', short: 'NEEDLER', kind: 'kinetic', dmg: 11, rate: 5, mag: 20, spread: 0.018, range: 32, noise: 5, reload: 1.4, price: 2400, info: 'A quiet sidearm: needles, fast, and heard only close by. Good against what\'s under a shield.' },
  arc: { name: 'Lumen arc carbine', short: 'ARC CARBINE', kind: 'energy', dmg: 14, rate: 4.5, mag: 30, spread: 0.012, range: 45, noise: 24, reload: 1.8, price: 5200, info: 'A carbine firing bolts of charge: strips a shield fast, less use on bare armor. Loud.' },
  maul: { name: 'Maul scattergun', short: 'SCATTERGUN', kind: 'kinetic', dmg: 8, pellets: 8, rate: 1.3, mag: 6, spread: 0.075, range: 16, noise: 30, reload: 2.4, price: 4100, info: 'Eight slugs to a shot. Devastating across a room, wasted down a corridor.' },
  hush: { name: 'Hush stunner', short: 'STUNNER', kind: 'stun', dmg: 34, rate: 1.1, mag: 8, spread: 0.008, range: 14, noise: 2, reload: 2.0, price: 3300, info: 'Puts people to sleep, nearly silently, two or three bolts each. Nobody dies.' },
};
/** Personal shields: capacity, recharge (/s), the wait after a hit before it recharges (s). */
export const SHIELDS = {
  none: { name: 'No personal shield', cap: 0, regen: 0, delay: 0, price: 0 },
  veil: { name: 'Veil personal shield', cap: 50, regen: 16, delay: 4, price: 3000, info: 'A thin field over the body: takes the first few hits, then needs a breather.' },
  bulwark: { name: 'Bulwark personal shield', cap: 90, regen: 13, delay: 5, price: 7800, info: 'A heavy field: takes a burst and more, slower to come back.' },
};
/** Grenades: blast radius (m), what it does, its fuse (s), how far it's heard (m). */
export const THROWN = {
  frag: { name: 'Frag grenade', short: 'FRAG', r: 4.5, dmg: 95, fuse: 1.8, noise: 45, price: 400, info: 'Shrapnel in every direction. Hurts anyone near, you as well.' },
  emp: { name: 'EMP grenade', short: 'EMP', r: 5, fuse: 1.5, noise: 12, price: 550, info: 'A pulse that drops every shield near it to nothing and scrambles level-1 locks open.' },
  flash: { name: 'Dazzle grenade', short: 'DAZZLE', r: 6.5, blind: 5, fuse: 1.2, noise: 26, price: 350, info: 'A flash and a bang: anyone near and facing it is blind for five seconds.' },
};
export const THROWN_IDS = Object.keys(THROWN);
/** The rest: the lock bypass (forces a locked door), the medkit (heals). */
export const GEAR = {
  pick: { name: 'Lock bypass', price: 1800, info: 'Forces a locked door: four seconds for level 1, nine for level 2. Hold E at the door.' },
  medkit: { name: 'Medkit', heal: 60, price: 250, info: 'Sixty points of health back, at once.' },
};
export const HP = 100;
export const BYPASS = { 1: 4, 2: 9 }; // s, by lock level
export const HOLD = { terminal: 7, reactor: 4, captive: 1.2, item: 0.8, alarm: 3, locker: 1.5 }; // s held at each thing
const CHARGE_S = 75; // the sabotage charge's timer
const STUN_OUT = 55; // stun taken (past the shield) that puts anyone to sleep

/** Your kit on foot, as a new pilot has it (saved in the profile). */
export function newKit() {
  return { arms: ['tack'], arm: 'tack', ammo: { tack: ARMS.tack.mag * 3 }, shield: 'none', thrown: { frag: 1, emp: 0, flash: 0 }, pick: false, medkits: 1 };
}

/** Your kit, from a profile (a pilot from before there was one gets the new pilot's). */
export function kitOf(profile) { if (!profile.kit) profile.kit = newKit(); return profile.kit; }
const MAX_THROWN = 4, MAX_MEDKITS = 4, ROUND_CR = 4;
/**
 * The outfitter's rows for what you carry on foot: the weapons, the shields, rounds for what you carry, the grenades,
 * the medkits, the bypass. Each { slot: 'foot', slotName, foot: { kind, id }, id, name, price, fitted (owned), count?, text }.
 */
export function footRows(kit) {
  const rows = [];
  const row = (kind, id, name, price, fitted, text, count) => rows.push({ slot: 'foot', slotName: 'On foot', foot: { kind, id }, id: `foot:${id}`, name, price, fitted, text, count });
  for (const [id, A] of Object.entries(ARMS)) row('arm', id, A.name, A.price, kit.arms.includes(id), A.info);
  const short = kit.arms.reduce((n, a) => n + Math.max(0, ARMS[a].mag * 4 - (kit.ammo[a] || 0)), 0);
  row('ammo', 'ammo', 'Rounds for what you carry', short * ROUND_CR, short === 0, `Four magazines for every weapon you own, made up to full (${ROUND_CR} cr a round).`);
  for (const [id, S] of Object.entries(SHIELDS)) if (id !== 'none') row('shield', id, S.name, S.price, kit.shield === id, S.info);
  for (const [id, T] of Object.entries(THROWN)) row('thrown', id, T.name, T.price, false, `${T.info} You carry up to ${MAX_THROWN}.`, kit.thrown[id] || 0);
  row('medkit', 'medkit', GEAR.medkit.name, GEAR.medkit.price, false, `${GEAR.medkit.info} You carry up to ${MAX_MEDKITS}.`, kit.medkits);
  row('pick', 'pick', GEAR.pick.name, GEAR.pick.price, kit.pick, GEAR.pick.info);
  return rows;
}
/** Buy a row: off your credits, into the kit. Returns what happened, in a line. */
export function buyFoot(profile, r) {
  const kit = kitOf(profile), { kind, id } = r.foot;
  const pay = (n) => { if (profile.credits < n) return false; profile.credits -= n; return true; };
  if (kind === 'arm') { if (kit.arms.includes(id)) return `You have the ${ARMS[id].name}.`; if (!pay(ARMS[id].price)) return 'Not enough credits.'; kit.arms.push(id); kit.ammo[id] = ARMS[id].mag * 3; kit.arm = id; return `Bought: ${ARMS[id].name}, with three magazines.`; }
  if (kind === 'ammo') { const n = r.price; if (!n) return 'Every weapon you own is full.'; if (!pay(n)) return 'Not enough credits.'; for (const a of kit.arms) kit.ammo[a] = Math.max(kit.ammo[a] || 0, ARMS[a].mag * 4); return 'Rounds made up: four magazines each.'; }
  if (kind === 'shield') { if (kit.shield === id) return `The ${SHIELDS[id].name} is yours.`; if (!pay(SHIELDS[id].price)) return 'Not enough credits.'; kit.shield = id; return `Bought: ${SHIELDS[id].name}.`; }
  if (kind === 'thrown') { if ((kit.thrown[id] || 0) >= MAX_THROWN) return `You carry ${MAX_THROWN} already.`; if (!pay(THROWN[id].price)) return 'Not enough credits.'; kit.thrown[id] = (kit.thrown[id] || 0) + 1; return `Bought: a ${THROWN[id].name.toLowerCase()} (${kit.thrown[id]}).`; }
  if (kind === 'medkit') { if (kit.medkits >= MAX_MEDKITS) return `You carry ${MAX_MEDKITS} already.`; if (!pay(GEAR.medkit.price)) return 'Not enough credits.'; kit.medkits++; return `Bought: a medkit (${kit.medkits}).`; }
  if (kind === 'pick') { if (kit.pick) return 'You have a lock bypass.'; if (!pay(GEAR.pick.price)) return 'Not enough credits.'; kit.pick = true; return 'Bought: a lock bypass.'; }
  return '';
}

// a small deterministic dice
function dice(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len3 = (a) => Math.hypot(a[0], a[1], a[2]);
const norm3 = (a) => { const l = len3(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/**
 * How far a ray goes before something stops it: a wall (unless through an open door), the floor, the ceiling.
 * Exact, room box by room box. p: [x, y, z] in a room; dir: unit; max: m. Returns the distance.
 */
export function castRay(world, p, dir, max, deck = 'site') {
  let room = roomAt(world, deck, p[0], p[1]);
  if (!room || p[2] < room.z[0] || p[2] > room.z[1]) return 0;
  const DH = world.doorH || 2.05;
  for (let hop = 0; hop < 48 && room; hop++) {
    const ex = (lo, hi, o, d) => (d > 1e-9 ? (hi - o) / d : d < -1e-9 ? (lo - o) / d : Infinity);
    const tx = ex(room.x[0], room.x[1], p[0], dir[0]), ty = ex(room.y[0], room.y[1], p[1], dir[1]), tz = ex(room.z[0], room.z[1], p[2], dir[2]);
    const te = Math.min(tx, ty, tz);
    if (te >= max) return max;
    if (te === tz) return Math.max(0, te);
    const q = [p[0] + dir[0] * te, p[1] + dir[1] * te, p[2] + dir[2] * te];
    // through a door in that wall, open and tall enough here?
    const from = room;
    const d = from.doors.find((o) => o.open > 0.5 && !o.lift && Math.abs((q[0] - o.at[0]) * o.along[0] + (q[1] - o.at[1]) * o.along[1]) <= o.w / 2 && Math.abs((q[0] - o.at[0]) * o.n[0] + (q[1] - o.at[1]) * o.n[1]) <= o.gap / 2 + 0.05 && q[2] - from.z[0] <= DH);
    if (!d) return Math.max(0, te);
    room = world.rooms[d.a === from.id ? d.b : d.a];
  }
  return 0;
}
/** Can a see b (eye to eye)? */
export function clearLine(world, a, b, deck = 'site') {
  const v = sub(b, a), L = len3(v);
  if (L < 1e-6) return true;
  return castRay(world, a, [v[0] / L, v[1] / L, v[2] / L], L, deck) >= L - 0.02;
}

/** The rooms between two points, door by door: the waypoints a guard walks (in each room in front of each door, then the point). */
export function route(world, from, to) {
  const A = from.room, B = to.room;
  if (A === B || !world.rooms[A] || !world.rooms[B]) return [[to.x, to.y]];
  const prev = { [A]: null }, q = [A];
  while (q.length && !(B in prev)) {
    const c = q.shift();
    for (const d of world.rooms[c].doors) {
      if (d.lift) continue;
      const n = d.a === c ? d.b : d.a;
      if (!(n in prev)) { prev[n] = { room: c, door: d }; q.push(n); }
    }
  }
  if (!(B in prev)) return [[to.x, to.y]];
  const hops = [];
  for (let c = B; prev[c]; c = prev[c].room) hops.unshift({ from: prev[c].room, door: prev[c].door });
  const out = [];
  for (const { from: f, door: d } of hops) {
    const into = d.a === f ? 1 : -1; // d.n points into room a
    out.push([d.at[0] + d.n[0] * 0.9 * into, d.at[1] + d.n[1] * 0.9 * into], [d.at[0] - d.n[0] * 0.9 * into, d.at[1] - d.n[1] * 0.9 * into]);
  }
  out.push([to.x, to.y]);
  return out;
}

/**
 * A fight in a site: the world (built and armed), the layout, your kit (copied: write it back with endFight).
 * Returns the state everything else steps and reads.
 */
export function makeFight(world, layout, kit, seed = 1) {
  const S = layout.site, sh = SHIELDS[kit.shield] || SHIELDS.none;
  const npcOf = Object.fromEntries((world.npcs || []).map((q) => [q.id, q]));
  const guards = S.guards.map((g, i) => {
    const p = g.post || g.route[0];
    return { ...g, x: p.x, y: p.y, room: p.room, yaw: g.post ? g.post.yaw : 0, hp: g.hp, hpMax: g.hp, shieldMax: g.shield, shield: g.shield, state: 'patrol', aware: 0, last: null, wp: 0, path: null, pathKey: '', wait: 0, nextShot: 0, burst: 0, calling: 0, searchT: 0, blind: 0, down: null, phase: i * 1.7, stride: 0, moving: false, looted: false, npc: npcOf[g.id] || null };
  });
  const mags = Object.fromEntries(kit.arms.map((a) => { const n = Math.min(ARMS[a].mag, kit.ammo[a] || 0); return [a, n]; }));
  const ammo = Object.fromEntries(kit.arms.map((a) => [a, Math.max(0, (kit.ammo[a] || 0) - mags[a])]));
  const me = {
    hp: HP, shield: sh.cap, shieldMax: sh.cap, regen: sh.regen, delay: sh.delay, lastHit: -99, arms: kit.arms.slice(), arm: kit.arms.includes(kit.arm) ? kit.arm : kit.arms[0],
    mag: mags, ammo, thrown: { ...kit.thrown }, throwSel: THROWN_IDS.find((k) => kit.thrown[k] > 0) || 'frag', pick: !!kit.pick, medkits: kit.medkits,
    reloadUntil: 0, nextShot: 0, cards: 0, carry: null, down: false, x: S.entry.x, y: S.entry.y, z: 0, eye: [S.entry.x, S.entry.y, 1.62], room: S.entry.room, crouch: false, moving: false, run: false, trail: [],
  };
  const goal = { kind: S.goal.kind, room: S.goal.room, at: S.goal.at, name: S.goal.name, done: false, follow: false, planted: null, blown: false };
  return { world, layout, site: S, t: 0, me, guards, goal, alarm: false, alarmAt: null, silenced: false, nades: [], events: [], rand: dice(seed), captive: npcOf.captive || null, seen: false, kills: 0, stuns: 0, out: false };
}

/** What you've used, back into the kit you carry. */
export function endFight(f, kit) {
  for (const a of f.me.arms) kit.ammo[a] = (f.me.ammo[a] || 0) + (f.me.mag[a] || 0);
  kit.thrown = { ...f.me.thrown }; kit.medkits = f.me.medkits; kit.arm = f.me.arm;
  return kit;
}

// ───── hurting ─────
/** Damage on someone with a shield: shield first (energy does more to it, slugs less), what's left on them. kind: kinetic | energy | stun | blast. */
export function hurt(who, dmg, kind, head = false) {
  const onShield = kind === 'energy' ? 1.5 : kind === 'kinetic' ? 0.55 : kind === 'stun' ? 0.7 : 1;
  const onBody = (kind === 'energy' ? 0.7 : kind === 'kinetic' ? 1.25 : 1) * (head && kind !== 'stun' ? 1.8 : 1);
  let left = dmg;
  if (who.shield > 0) {
    const take = Math.min(who.shield, left * onShield);
    who.shield -= take; left -= take / onShield;
  }
  if (left <= 1e-6) return { shield: true };
  if (kind === 'stun') { who.stun = (who.stun || 0) + left; return { stun: who.stun }; }
  who.hp -= left * onBody;
  return { hp: who.hp };
}

function event(f, e) { f.events.push({ t: f.t, ...e }); }
function bark(f, g, text) {
  if (g.melee) { event(f, { kind: 'hiss', g: g.id, at: [g.x, g.y, 1.2] }); return; } // (the Ossuar say nothing: a hiss, a rattle)
  if (g.npc) g.npc.bark = { text, until: f.t + 2.5 };
  event(f, { kind: 'bark', g: g.id, text, name: g.name });
}

/** A sound at a point, heard by any guard near enough (less far through walls). */
export function noise(f, at, loud) {
  for (const g of f.guards) {
    if (g.down || g.target) continue;
    const d = Math.hypot(g.x - at[0], g.y - at[1]), hear = g.melee ? loud * 1.6 : loud; // (the Ossuar hunt by sound)
    if (d > hear) continue;
    if (d > hear * 0.55 && !clearLine(f.world, [g.x, g.y, 1.6], [at[0], at[1], Math.max(0.3, at[2])])) continue;
    if (g.state === 'patrol') { g.state = 'suspicious'; g.searchT = 0; bark(f, g, 'What was that?'); }
    if (g.state !== 'alert') { g.last = [at[0], at[1]]; g.lastRoom = roomAt(f.world, 'site', at[0], at[1])?.id || g.room; g.aware = Math.max(g.aware, 0.4); }
  }
}

function hurtMe(f, dmg, kind, src = null) {
  const me = f.me;
  if (me.down) return;
  hurt(me, dmg, kind);
  me.lastHit = f.t;
  event(f, { kind: 'hurt', dmg, src });
  if (me.hp <= 0) { me.hp = 0; me.down = true; event(f, { kind: 'down' }); }
}
function hurtGuard(f, g, dmg, kind, head = false) {
  if (g.down) return;
  hurt(g, dmg, kind, head);
  if (g.hp <= 0 || (g.stun || 0) >= STUN_OUT) {
    g.down = g.hp <= 0 ? 'dead' : 'out';
    g.moving = false;
    if (g.down === 'dead') f.kills++; else f.stuns++;
    event(f, { kind: 'drop', g: g.id, how: g.down, name: g.name, target: !!g.target });
    if (g.target && g.down === 'dead' && f.goal.kind === 'target') { f.goal.done = true; event(f, { kind: 'goal', text: `${g.name} is dead.` }); }
    return;
  }
  // shot: they know where you are
  f.seen = true;
  if (!g.target) { if (g.state !== 'alert') bark(f, g, 'Contact!'); g.state = 'alert'; g.aware = 1; g.last = [f.me.x, f.me.y]; g.lastRoom = f.me.room; }
  else g.state = 'flee';
}

// ───── what you do ─────
/** Shoot from the eye along dir: rounds out of the magazine, each one a ray to a wall or someone in the way. */
export function fire(f, dir) {
  const me = f.me, A = ARMS[me.arm];
  if (!A || me.down || f.t < me.nextShot || f.t < me.reloadUntil) return null;
  if (me.mag[me.arm] <= 0) { event(f, { kind: 'click' }); me.nextShot = f.t + 0.3; return null; }
  me.mag[me.arm]--;
  me.nextShot = f.t + 1 / A.rate;
  const hits = [];
  for (let k = 0; k < (A.pellets || 1); k++) {
    const s = A.spread * (me.moving ? 1.6 : me.crouch ? 0.7 : 1);
    const d = norm3([dir[0] + (f.rand() - 0.5) * 2 * s, dir[1] + (f.rand() - 0.5) * 2 * s, dir[2] + (f.rand() - 0.5) * 2 * s]);
    const wall = castRay(f.world, me.eye, d, A.range);
    let best = null;
    for (const g of f.guards) {
      if (g.down) continue;
      const t = rayCylinder(me.eye, d, [g.x, g.y], 0.3, g.person ? g.person.height : 1.8);
      if (t !== null && t < wall && (!best || t < best.t)) best = { g, t };
    }
    const end = best ? best.t : wall, to = [me.eye[0] + d[0] * end, me.eye[1] + d[1] * end, me.eye[2] + d[2] * end];
    if (best) {
      const head = to[2] > (best.g.person ? best.g.person.height : 1.8) * 0.84;
      hurtGuard(f, best.g, A.dmg, A.kind, head);
      hits.push({ g: best.g.id, head });
    }
    event(f, { kind: 'shot', by: 'me', from: me.eye, to, hit: !!best, arm: me.arm });
  }
  noise(f, me.eye, A.noise);
  if (me.mag[me.arm] === 0 && me.ammo[me.arm] > 0) reload(f);
  return hits;
}
/** Where a ray first meets a standing figure's cylinder (a circle on the floor, a height), or null. */
function rayCylinder(o, d, c, r, h) {
  const ox = o[0] - c[0], oy = o[1] - c[1], a = d[0] * d[0] + d[1] * d[1];
  if (a < 1e-9) return null;
  const b = 2 * (ox * d[0] + oy * d[1]), cc = ox * ox + oy * oy - r * r, disc = b * b - 4 * a * cc;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t < 0) return null;
  const z = o[2] + d[2] * t;
  return z >= 0 && z <= h ? t : null;
}
export function reload(f) {
  const me = f.me, A = ARMS[me.arm];
  if (!A || f.t < me.reloadUntil || me.mag[me.arm] >= A.mag || me.ammo[me.arm] <= 0) return false;
  const n = Math.min(A.mag - me.mag[me.arm], me.ammo[me.arm]);
  me.ammo[me.arm] -= n; me.mag[me.arm] += n;
  me.reloadUntil = f.t + A.reload;
  event(f, { kind: 'reload' });
  return true;
}
export function nextArm(f) { const me = f.me; if (me.arms.length < 2) return me.arm; me.arm = me.arms[(me.arms.indexOf(me.arm) + 1) % me.arms.length]; me.reloadUntil = f.t + 0.5; return me.arm; }
export function nextThrown(f) { const me = f.me, have = THROWN_IDS.filter((k) => me.thrown[k] > 0); if (!have.length) return me.throwSel; me.throwSel = have[(have.indexOf(me.throwSel) + 1) % have.length]; return me.throwSel; }
/** Throw the chosen grenade from the eye, along dir. */
export function throwNade(f, dir) {
  const me = f.me, k = me.throwSel;
  if (me.down || !(me.thrown[k] > 0) || f.t < me.nextShot) return false;
  me.thrown[k]--; me.nextShot = f.t + 0.7;
  f.nades.push({ kind: k, p: [me.eye[0] + dir[0] * 0.4, me.eye[1] + dir[1] * 0.4, me.eye[2] - 0.1], v: [dir[0] * 8, dir[1] * 8, dir[2] * 8 + 2.2], t: THROWN[k].fuse });
  if (!(me.thrown[k] > 0)) nextThrown(f);
  return true;
}
export function useMedkit(f) {
  const me = f.me;
  if (me.down || me.medkits <= 0 || me.hp >= HP) return false;
  me.medkits--; me.hp = Math.min(HP, me.hp + GEAR.medkit.heal);
  event(f, { kind: 'heal' });
  return true;
}
/** What's on a fallen guard: their rounds (if you carry their weapon), a keycard. */
export function loot(f, g) {
  if (!g.down || g.looted) return null;
  g.looted = true;
  const got = { ammo: 0, card: g.card || 0, medkit: f.rand() < 0.25 };
  if (g.weapon && f.me.arms.includes(g.weapon)) { got.ammo = Math.round(ARMS[g.weapon].mag * (0.5 + f.rand())); f.me.ammo[g.weapon] += got.ammo; }
  if (got.card > f.me.cards) f.me.cards = got.card;
  if (got.medkit) f.me.medkits++;
  return got;
}
/** A cache in the site: the armory's ammunition, its grenades, the medbay's medkit. */
export function takeCache(f, c) {
  if (c.taken) return null;
  c.taken = true;
  if (c.what === 'ammo') { for (const a of f.me.arms) f.me.ammo[a] += ARMS[a].mag * 2; return 'Rounds and cells for everything you carry.'; }
  if (c.what === 'frag') { f.me.thrown.frag += 2; return 'Two frag grenades.'; }
  f.me.medkits++; return 'A medkit.';
}

// ───── the job ─────
/** Done holding E at the job's own thing: free them, take it, spike it, plant the charge. Returns a line about it. */
export function doGoal(f) {
  const g = f.goal;
  if (g.kind === 'captive') { g.follow = true; f.me.trail = [[f.me.x, f.me.y]]; return `${g.name} is with you. Get them to the lock.`; }
  if (g.kind === 'item') { g.done = true; f.me.carry = g.name; return `You have ${g.name}.`; }
  if (g.kind === 'terminal') { g.done = true; return f.site.op === 'virus' ? 'The virus is in. Get out.' : f.site.op === 'recorder' ? 'The flight recorder is yours. Back to the collar.' : 'The data is on the spike. Get out.'; }
  if (g.kind === 'reactor') { g.planted = f.t + CHARGE_S; return `Charge set: ${CHARGE_S} seconds. Get clear.`; }
  return null;
}
/** Is the job done and are you at the lock (with whoever you came for)? */
export function canLeave(f) {
  const g = f.goal, me = f.me;
  const atLock = me.room === f.site.exit.room;
  if (!atLock) return false;
  if (g.kind === 'captive') return g.follow && f.captive && Math.hypot(f.captive.at[0] - me.x, f.captive.at[1] - me.y) < 5;
  if (g.kind === 'reactor') return !!g.planted;
  return g.done;
}
/** A locked door, opened (a keycard, the bypass, an EMP): it stays unlocked. */
export function unlock(f, d, how = 'card') { if (!d.locked) return false; d.locked = false; if (how === 'pick') noise(f, [d.at[0], d.at[1], 1], 3); event(f, { kind: 'unlock', door: d.id, how }); return true; }
/** What a locked door needs from you: null (it opens), or { card: the level, pick: seconds with the bypass, or null without one }. */
export function lockNeeds(f, d) { if (!d.locked) return null; if (f.me.cards >= d.lock) return { card: d.lock, have: true }; return { card: d.lock, have: false, pick: f.me.pick ? BYPASS[d.lock] : null }; }
export function silenceAlarm(f) { if (!f.alarm) return false; f.alarm = false; f.silenced = true; for (const g of f.guards) if (g.state === 'alert' && !g.down) { g.state = 'search'; g.searchT = 0; } event(f, { kind: 'silenced' }); return true; }

// ───── a step of time ─────
/**
 * dt seconds. you: where you are and how you're moving, from the walker: { x, y, z, eye, room, crouch, moving, run }.
 * Returns the events since the last step (shots, barks, the alarm, people falling, explosions, you hurt).
 */
export function stepFight(f, dt, you) {
  f.t += dt; // (the events since the last step: those of this step, and any of yours in between, a shot or a throw)
  const me = f.me;
  if (you) {
    Object.assign(me, { x: you.x, y: you.y, z: you.z || 0, eye: you.eye, room: you.room || me.room, crouch: !!you.crouch, moving: !!you.moving, run: !!you.run });
    const tl = me.trail, last = tl[tl.length - 1];
    if (!last || Math.hypot(last[0] - me.x, last[1] - me.y) > 0.4) { tl.push([me.x, me.y]); if (tl.length > 60) tl.shift(); }
    if (me.run && me.moving) noise(f, [me.x, me.y, 0.2], 5);
  }
  // your shield comes back once you've not been hit a while
  if (me.shieldMax && f.t - me.lastHit > me.delay) me.shield = Math.min(me.shieldMax, me.shield + me.regen * dt);
  for (const g of f.guards) stepGuard(f, g, dt);
  stepNades(f, dt);
  // the captive, at your heels
  if (f.goal.follow && f.captive) follow(f, f.captive, dt);
  // the charge
  if (f.goal.planted && !f.goal.blown && f.t >= f.goal.planted) {
    f.goal.blown = true; f.goal.done = true;
    const at = [f.goal.at[0], f.goal.at[1], 1];
    event(f, { kind: 'boom', at, r: 9, big: true });
    blast(f, at, 9, 260);
    raiseAlarm(f, 'The reactor\'s gone up!');
  }
  // the guards' faces, for the walk to draw
  for (const g of f.guards) if (g.npc) Object.assign(g.npc, { at: [g.x, g.y, 0], room: g.room, yaw: g.yaw, live: { moving: g.moving, stride: g.stride, down: g.down, alert: g.state === 'alert' } });
  const out = f.events;
  f.events = [];
  return out;
}

function raiseAlarm(f, why) {
  if (f.alarm) return;
  f.alarm = true; f.alarmAt = f.t; f.seen = true;
  event(f, { kind: 'alarm', text: why });
  for (const g of f.guards) if (!g.down && !g.target) { g.state = 'alert'; g.aware = 1; g.last = [f.me.x, f.me.y]; g.lastRoom = f.me.room; g.path = null; }
}

/** Can this guard see you? Range and the cone of their eyes (wider when alert), crouching, the walls. */
function sees(f, g) {
  const me = f.me;
  if (me.down || g.blind > 0) return false;
  const dx = me.x - g.x, dy = me.y - g.y, d = Math.hypot(dx, dy);
  const range = (g.melee ? (g.state === 'alert' ? 24 : 15) : g.state === 'alert' ? 32 : f.alarm || f.silenced ? 24 : 20) * (me.crouch ? 0.55 : 1);
  if (d > range) return false;
  const cone = g.melee ? 1.75 : g.state === 'alert' ? 1.6 : 1.0;
  if (d > 1.4 && Math.abs(angDiff(Math.atan2(dy, dx), g.yaw)) > cone) return false;
  return clearLine(f.world, [g.x, g.y, g.person ? g.person.height * 0.93 : 1.65], me.eye);
}

function stepGuard(f, g, dt) {
  if (g.down) return;
  if (g.blind > 0) { g.blind -= dt; g.moving = false; return; }
  const me = f.me, see = sees(f, g), d = Math.hypot(me.x - g.x, me.y - g.y);
  if (g.target) return stepTarget(f, g, dt, see);
  // what they see: you (more sure the nearer and the more you move), or someone down
  if (see) {
    const rate = (g.state === 'alert' ? 4 : 1) * Math.max(0.25, 1.7 - d / 14) * (me.crouch ? 0.6 : 1) * (me.moving ? (me.run ? 1.8 : 1.2) : 0.8);
    g.aware = Math.min(1, g.aware + rate * dt);
    g.last = [me.x, me.y]; g.lastRoom = me.room;
    if (g.state === 'patrol' && g.aware > 0.3) { g.state = 'suspicious'; g.searchT = 0; bark(f, g, 'Hey... who\'s there?'); }
    if (g.aware >= 1 && g.state !== 'alert') { g.state = 'alert'; f.seen = true; bark(f, g, 'Intruder!'); g.path = null; }
  } else if (g.state === 'patrol' || g.state === 'suspicious') {
    g.aware = Math.max(0, g.aware - dt * 0.12);
    for (const o of g.melee ? [] : f.guards) { // (a guard finds the fallen; the brood doesn't care)
      if (!o.down || o.found || o === g) continue;
      const od = Math.hypot(o.x - g.x, o.y - g.y);
      if (od < 12 && Math.abs(angDiff(Math.atan2(o.y - g.y, o.x - g.x), g.yaw)) < 1.0 && clearLine(f.world, [g.x, g.y, 1.6], [o.x, o.y, 0.4])) {
        o.found = true; g.state = 'search'; g.searchT = 0; g.last = [o.x, o.y]; g.lastRoom = o.room; g.calling = 1.5; bark(f, g, 'Man down!');
      }
    }
  }
  const spd = (g.melee ? { patrol: 1.0, suspicious: 0.8, search: 2.4, alert: g.person && g.person.role === 'warden' ? 3.8 : 4.6 } : { patrol: 1.25, suspicious: 1.0, search: 1.8, alert: 3.0 })[g.state];
  if (g.state === 'alert') {
    if (see) {
      g.yaw = turnTo(g.yaw, Math.atan2(me.y - g.y, me.x - g.x), dt * 6);
      // the brood: straight at you, and at arm's length, the claws (a warden's hit harder)
      if (g.melee) { if (d > 1.3) walkTo(f, g, { room: me.room, x: me.x, y: me.y }, spd, dt); else if (f.t >= g.nextShot) { g.nextShot = f.t + 0.9; hurtMe(f, g.person && g.person.role === 'warden' ? 34 : 22, 'blast', g.id); event(f, { kind: 'claw', g: g.id }); } return; }
      g.calling += dt;
      if (g.calling > 2.5) raiseAlarm(f, `${g.name.split(' ')[0]} called it in.`);
      if (d > 16) walkTo(f, g, { room: me.room, x: me.x, y: me.y }, spd, dt); else g.moving = false;
      shootAt(f, g, d);
    } else if (g.last) {
      if (walkTo(f, g, { room: g.lastRoom || g.room, x: g.last[0], y: g.last[1] }, spd, dt)) { g.state = 'search'; g.searchT = 0; }
    } else g.state = 'search';
    return;
  }
  if (g.calling > 0 && g.state === 'search' && !g.melee) { g.calling += dt; if (g.calling > 4) raiseAlarm(f, `${g.name.split(' ')[0]} found a body and called it in.`); }
  if (g.state === 'suspicious') {
    // stop, turn to it; then go and look
    g.searchT += dt; g.moving = false;
    if (g.last) g.yaw = turnTo(g.yaw, Math.atan2(g.last[1] - g.y, g.last[0] - g.x), dt * 3);
    if (g.searchT > 1.6 && g.last) { g.state = 'search'; g.searchT = 0; }
    else if (g.searchT > 6) { g.state = 'patrol'; g.aware = 0; }
    return;
  }
  if (g.state === 'search') {
    if (g.last && walkTo(f, g, { room: g.lastRoom || g.room, x: g.last[0], y: g.last[1] }, spd, dt)) g.last = null;
    if (!g.last) {
      g.searchT += dt; g.moving = false;
      g.yaw += Math.sin(f.t * 1.3 + g.phase) * dt * 1.6;
      if (g.searchT > 7) { g.state = 'patrol'; g.aware = 0; g.path = null; bark(f, g, 'Nothing. Back to it.'); }
    }
    return;
  }
  // on their rounds, or at their post looking about
  if (g.post) {
    if (Math.hypot(g.x - g.post.x, g.y - g.post.y) > 0.3) { walkTo(f, g, g.post, spd, dt); return; }
    g.moving = false;
    g.yaw = turnTo(g.yaw, g.post.yaw + Math.sin(f.t * 0.35 + g.phase) * 0.75, dt * 1.2);
    return;
  }
  if (!g.route.length) return;
  if (g.wait > 0) { g.wait -= dt; g.moving = false; g.yaw += Math.sin(f.t * 0.9 + g.phase) * dt * 0.8; return; }
  const wp = g.route[g.wp % g.route.length];
  if (walkTo(f, g, wp, spd, dt)) { g.wait = wp.wait || 0; g.wp = (g.wp + 1) % g.route.length; g.path = null; }
}

/** The director, unarmed: at the desk, then running for the security office once there's shooting. */
function stepTarget(f, g, dt, see) {
  if (see && g.state === 'patrol' && Math.hypot(f.me.x - g.x, f.me.y - g.y) < 9) { g.state = 'flee'; bark(f, g, 'Security! Security!'); }
  if (f.alarm && g.state === 'patrol') g.state = 'flee';
  if (g.state === 'flee') {
    const sec = f.world.rooms.st_security;
    if (sec && g.room !== sec.id) walkTo(f, g, { room: sec.id, x: (sec.x[0] + sec.x[1]) / 2, y: (sec.y[0] + sec.y[1]) / 2 }, 2.6, dt);
    else g.moving = false;
    return;
  }
  g.moving = false;
  g.yaw = turnTo(g.yaw, g.post.yaw + Math.sin(f.t * 0.2 + g.phase) * 0.5, dt);
}

function shootAt(f, g, d) {
  if (!g.weapon || f.t < g.nextShot) return;
  const A = ARMS[g.weapon], me = f.me;
  // in bursts of three, then a breath
  g.burst++;
  g.nextShot = f.t + (g.burst % 3 === 0 ? 1.1 : 1 / A.rate);
  const p = Math.max(0.12, Math.min(0.85, 0.78 - d * 0.022 - (me.moving ? 0.14 : 0) - (me.run ? 0.12 : 0) - (me.crouch ? 0.08 : 0)));
  const hit = f.rand() < p;
  const from = [g.x + Math.cos(g.yaw) * 0.4, g.y + Math.sin(g.yaw) * 0.4, 1.25];
  const miss = hit ? [0, 0, 0] : [(f.rand() - 0.5) * 1.4, (f.rand() - 0.5) * 1.4, (f.rand() - 0.5) * 0.8];
  event(f, { kind: 'shot', by: g.id, from, to: [me.eye[0] + miss[0], me.eye[1] + miss[1], me.eye[2] - 0.3 + miss[2]], hit, arm: g.weapon });
  if (hit) hurtMe(f, A.dmg * 0.8, A.kind, g.id);
  noise(f, from, A.noise * 0.6);
}

const turnTo = (a, b, k) => a + Math.max(-k, Math.min(k, angDiff(b, a)));
/** Walk a guard toward a place, room by room through the doors. True when there. */
function walkTo(f, g, to, spd, dt) {
  const key = `${to.room}:${to.x.toFixed(1)}:${to.y.toFixed(1)}`;
  if (g.pathKey !== key || !g.path) { g.path = route(f.world, { room: g.room, x: g.x, y: g.y }, to); g.pathKey = key; }
  let step = spd * dt;
  while (step > 0 && g.path.length) {
    const [px, py] = g.path[0], dx = px - g.x, dy = py - g.y, L = Math.hypot(dx, dy);
    if (L <= step) { g.x = px; g.y = py; step -= L; g.path.shift(); continue; }
    g.x += (dx / L) * step; g.y += (dy / L) * step;
    g.yaw = turnTo(g.yaw, Math.atan2(dy, dx), dt * 7);
    step = 0;
  }
  g.moving = g.path.length > 0;
  g.stride += spd * dt;
  const r = roomAt(f.world, 'site', g.x, g.y);
  if (r) g.room = r.id;
  return !g.path.length;
}

/** The captive: along your trail, point by point (so through the doors you went through), a couple of meters behind you. */
function follow(f, q, dt) {
  const me = f.me, tl = me.trail;
  let i = Math.max(0, tl.indexOf(q.next)), step = 0, moved = 0;
  // behind by more than the trail holds: they catch up to its start
  if (!tl.includes(q.next) && q.next) q.at = [tl[0][0], tl[0][1], 0];
  const behind = tl.length - i, spd = behind > 10 ? 3.6 : behind > 5 ? 2.6 : 1.6;
  step = spd * dt;
  while (step > 0 && i < tl.length) {
    const p = tl[i];
    if (Math.hypot(p[0] - me.x, p[1] - me.y) < 1.5) break; // (close enough: they stop a step behind you)
    const dx = p[0] - q.at[0], dy = p[1] - q.at[1], L = Math.hypot(dx, dy);
    if (L <= step) { q.at = [p[0], p[1], 0]; step -= L; moved += L; i++; continue; }
    q.at = [q.at[0] + (dx / L) * step, q.at[1] + (dy / L) * step, 0]; q.yaw = Math.atan2(dy, dx); moved += step; step = 0;
  }
  q.next = tl[Math.min(i, tl.length - 1)];
  const r = roomAt(f.world, 'site', q.at[0], q.at[1]);
  if (r) q.room = r.id;
  q.live = { moving: moved > 0.01, stride: (q.live?.stride || 0) + moved };
}

// ───── grenades ─────
function stepNades(f, dt) {
  for (const n of f.nades) {
    n.v[2] -= 9.8 * dt;
    const p = n.p, np = [p[0] + n.v[0] * dt, p[1] + n.v[1] * dt, p[2] + n.v[2] * dt];
    const r = roomAt(f.world, 'site', p[0], p[1]);
    // off the walls (each way on its own), the floor and the ceiling
    if (!clearLine(f.world, p, [np[0], p[1], p[2]])) { n.v[0] *= -0.4; np[0] = p[0]; }
    if (!clearLine(f.world, [np[0], p[1], p[2]], [np[0], np[1], p[2]])) { n.v[1] *= -0.4; np[1] = p[1]; }
    const floor = r ? r.z[0] : 0, ceil = r ? r.z[1] : 3;
    if (np[2] < floor + 0.06) { np[2] = floor + 0.06; n.v[2] = Math.abs(n.v[2]) * 0.3; n.v[0] *= 0.45; n.v[1] *= 0.45; }
    if (np[2] > ceil - 0.06) { np[2] = ceil - 0.06; n.v[2] = -Math.abs(n.v[2]) * 0.3; }
    n.p = np;
    n.t -= dt;
  }
  for (const n of f.nades.filter((q) => q.t <= 0)) {
    const T = THROWN[n.kind];
    event(f, { kind: 'boom', at: n.p, r: T.r, nade: n.kind });
    noise(f, n.p, T.noise);
    if (n.kind === 'frag') blast(f, n.p, T.r, T.dmg);
    else if (n.kind === 'emp') {
      for (const g of f.guards) if (!g.down && Math.hypot(g.x - n.p[0], g.y - n.p[1]) < T.r) g.shield = 0;
      if (Math.hypot(f.me.x - n.p[0], f.me.y - n.p[1]) < T.r) { f.me.shield = 0; f.me.lastHit = f.t; }
      for (const d of f.world.doors) if (d.lock === 1 && d.locked && Math.hypot(d.at[0] - n.p[0], d.at[1] - n.p[1]) < T.r) { d.locked = false; event(f, { kind: 'unlock', door: d.id }); }
    } else {
      for (const g of f.guards) {
        if (g.down) continue;
        const dd = Math.hypot(g.x - n.p[0], g.y - n.p[1]);
        if (dd < T.r && clearLine(f.world, [g.x, g.y, 1.6], n.p) && (dd < 2 || Math.abs(angDiff(Math.atan2(n.p[1] - g.y, n.p[0] - g.x), g.yaw)) < 1.4)) { g.blind = T.blind; if (!g.target) { g.state = 'alert'; g.last = [f.me.x, f.me.y]; g.lastRoom = f.me.room; } }
      }
    }
  }
  f.nades = f.nades.filter((q) => q.t > 0);
}
/** Damage falling off with distance, for everyone in the open from the blast. */
function blast(f, at, r, dmg) {
  for (const g of f.guards) {
    if (g.down) continue;
    const d = Math.hypot(g.x - at[0], g.y - at[1]);
    if (d < r && clearLine(f.world, at, [g.x, g.y, 1.0])) hurtGuard(f, g, dmg * (1 - d / r), 'blast');
  }
  const d = Math.hypot(f.me.x - at[0], f.me.y - at[1]);
  if (d < r && clearLine(f.world, at, [f.me.x, f.me.y, 1.0])) hurtMe(f, dmg * (1 - d / r), 'blast', 'blast');
}

/** For the HUD: how sure each guard who can be is of you, and which way they are. */
export function wariness(f) {
  return f.guards.filter((g) => !g.down && !g.target && (g.aware > 0.05 || g.state === 'alert')).map((g) => ({ id: g.id, aware: g.state === 'alert' ? 1 : g.aware, state: g.state, at: [g.x, g.y] }));
}
