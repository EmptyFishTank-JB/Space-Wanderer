// Work on offer at a port, and what doing it takes. Each port's board changes
// every few hours and is the same for anyone looking at the same hour, so it's
// a pure function of the system, the port and the mission time. Kinds:
//   courier    a sealed data core to the other port in the system
//   passenger  someone who needs passage there
//   survey     pass low over a world, then bring the readings back
//   salvage    a lost cargo canister drifting off a world: find it, scoop it, bring it back
//   sample     a core sample from the ground on a world, by rover, skiff or ship; bring it back
// Pure: no DOM.
import { v3, atLatLon, solid, relief, fromBody } from './world3d.js';
import { hash, strHash } from '../render/gfx.js';

const BOARD_S = 4 * 3600; // a fresh board every four hours
const FIRST = ['Ada', 'Bram', 'Cass', 'Dov', 'Esme', 'Fen', 'Gil', 'Hana', 'Ivo', 'Juno', 'Kit', 'Lior', 'Mara', 'Nils', 'Oona', 'Pell', 'Rafe', 'Sana', 'Teo', 'Vesna'];
const LAST = ['Okonkwo', 'Bergstrom', 'Ilyas', 'Marsh', 'Delacroix', 'Nakashima', 'Ferro', 'Quist', 'Adeyemi', 'Hollis', 'Varela', 'Sundqvist'];
const JOBS = ['a hydrologist', 'a medic', 'a surveyor', 'a reactor tech', 'a teacher', 'an auditor', 'a botanist', 'a cartographer'];
const CARGO = ['medical stores', 'seed stock', 'machine parts', 'water filters', 'survey drones', 'mail'];

/** The ports in a scene: the station and the settlement. Each { id, name, faction, kind, label }. */
export function ports(scene) {
  const out = [];
  if (scene.station) out.push({ id: scene.station.id, name: scene.station.name, faction: scene.station.faction, kind: 'station', label: `orbiting ${scene.byId[scene.station.host].name}` });
  for (const b of scene.bases) out.push({ id: b.id, name: b.name, faction: b.faction, kind: 'base', label: `on ${scene.byId[b.bodyId].name}` });
  return out;
}

/** The board at a port at mission time mt. */
export function board(scene, port, mt) {
  const period = Math.floor(mt / BOARD_S);
  const h = strHash(`${scene.sys.id}:${port.id}:board:${period}`);
  const others = ports(scene).filter((p) => p.id !== port.id);
  const worlds = scene.bodies.filter((b) => b.kind !== 'star');
  const ground = worlds.filter((b) => solid(b) && b.relief > 0);
  const out = [];
  for (let i = 0; i < 6; i++) {
    const r = (k) => hash(h, i * 17 + k);
    const kinds = [...(others.length ? ['courier', 'passenger'] : []), 'survey', 'salvage', ...(ground.length ? ['sample'] : [])];
    const kind = kinds[Math.floor(r(1) * kinds.length)];
    const id = `${port.id}:${period}:${i}`;
    const deadline = mt + (2 + Math.floor(r(2) * 5)) * 3600;
    const m = { id, kind, system: scene.sys.id, issuer: { id: port.id, name: port.name, faction: port.faction }, deadline, stage: 'go', stand: 2 + Math.floor(r(3) * 5) };
    if (kind === 'courier' || kind === 'passenger') {
      const dest = others[Math.floor(r(4) * others.length)];
      m.dest = { id: dest.id, name: dest.name };
      if (kind === 'courier') {
        const what = CARGO[Math.floor(r(5) * CARGO.length)];
        m.title = `Courier: ${what} to ${dest.name}`;
        m.text = `Sealed ${what} for ${dest.name} (${dest.label}). Dock there to deliver.`;
        m.reward = 1200 + Math.round(r(6) * 26) * 100;
      } else {
        const who = `${FIRST[Math.floor(r(5) * FIRST.length)]} ${LAST[Math.floor(r(7) * LAST.length)]}`;
        m.title = `Passage: ${who} to ${dest.name}`;
        m.text = `${who}, ${JOBS[Math.floor(r(8) * JOBS.length)]}, needs passage to ${dest.name} (${dest.label}).`;
        m.reward = 1800 + Math.round(r(6) * 30) * 100;
      }
    } else if (kind === 'survey') {
      const b = worlds[Math.floor(r(4) * worlds.length)];
      const within = solid(b) ? Math.max(20, Math.round(b.R * 0.05)) : Math.round(b.R * 0.3);
      m.target = { bodyId: b.id, within };
      m.title = `Survey: ${b.name}`;
      m.text = `Pass within ${within.toLocaleString('en-US')} km of ${b.name}'s ${solid(b) ? 'surface' : 'cloud tops'}, then bring the readings back here.`;
      m.reward = 2000 + Math.round(r(6) * 40) * 100;
    } else if (kind === 'salvage') {
      const b = worlds[Math.floor(r(4) * worlds.length)];
      const az = r(5) * Math.PI * 2, el = (r(7) - 0.5) * 0.5, d = b.R * (1.4 + r(8) * 1.2) + 800;
      m.target = { bodyId: b.id, off: [Math.cos(el) * Math.cos(az) * d, Math.cos(el) * Math.sin(az) * d, Math.sin(el) * d] };
      const what = CARGO[Math.floor(r(9) * CARGO.length)];
      m.title = `Salvage: a canister off ${b.name}`;
      m.text = `A canister of ${what} came loose off ${b.name}. Its beacon still calls. Drop out at the signal, scoop it up (slow, within 80 m), bring it back.`;
      m.reward = 3000 + Math.round(r(6) * 40) * 100;
    } else {
      const base = scene.bases[0];
      const b = base && ground.includes(scene.byId[base.bodyId]) && r(9) < 0.6 ? scene.byId[base.bodyId] : ground[Math.floor(r(4) * ground.length)];
      let lat, lon;
      if (base && base.bodyId === b.id) { const k = (3 + r(5) * 5) / b.R; lat = base.lat + Math.cos(r(7) * 6.283) * k; lon = base.lon + Math.sin(r(7) * 6.283) * k / Math.max(0.2, Math.cos(base.lat)); }
      else { lat = (r(5) - 0.5) * 1.4; lon = r(7) * Math.PI * 2; }
      m.target = { bodyId: b.id, lat, lon };
      m.title = `Sample: ground cores on ${b.name}`;
      m.text = `Take a core sample at a marked spot on ${b.name}${base && base.bodyId === b.id ? `, a few km from ${base.name}` : ''}. Get within 30 m of the marker (the rover is best), then bring it back.`;
      m.reward = 2500 + Math.round(r(6) * 40) * 100;
    }
    out.push(m);
  }
  return out;
}

/** Where a mission's goal is right now (world km), or null when it's a port. */
export function goalPoint(scene, m) {
  const tg = m.target, b = tg && scene.byId[tg.bodyId];
  if (!b) return null;
  if (m.kind === 'salvage') return v3.add(b.c, tg.off);
  if (m.kind === 'sample') { const n = atLatLon(b, tg.lat, tg.lon); return groundPoint(scene, b, n); }
  if (m.kind === 'survey') return b.c;
  return null;
}
/** A body-fixed direction's point on the ground, in the world (turned with the world). */
export function groundPoint(scene, b, n) {
  return v3.add(b.c, v3.mul(fromBody(b, n), b.R + relief(b, n)));
}

/**
 * What a mission's next step needs, as a target the HUD can point at:
 * { name, p, R?, kindLabel } — the place to go, or the port to go back to.
 */
export function nextStep(scene, m, portPoint) {
  if (m.stage === 'return' || m.kind === 'courier' || m.kind === 'passenger') {
    const id = m.stage === 'return' ? m.issuer.id : m.dest.id, name = m.stage === 'return' ? m.issuer.name : m.dest.name;
    return { name, p: portPoint(id), kindLabel: m.stage === 'return' ? 'mission: hand in here' : 'mission: deliver here', port: id };
  }
  const p = goalPoint(scene, m);
  const b = scene.byId[m.target.bodyId];
  if (m.kind === 'survey') return { name: `Survey ${b.name}`, p, R: b.R, kindLabel: `mission: within ${m.target.within.toLocaleString('en-US')} km` };
  if (m.kind === 'salvage') return { name: 'Canister signal', p, kindLabel: `mission: off ${b.name}`, signal: true };
  return { name: 'Core sample marker', p, kindLabel: `mission: on ${b.name}` };
}

/**
 * Has a mission moved on? crafts: [{ c (craft), w (world point) }] flown or
 * parked; at: the port the ship is docked or landed at (id) or null.
 * Returns 'collected' | 'surveyed' | 'complete' | 'expired' | null, and moves the stage on.
 */
export function check(scene, m, crafts, at, mt) {
  if (m.ready) return null; // done, waiting to be handed in (it doesn't run out)
  if (mt > m.deadline) return 'expired';
  if (m.stage === 'return' || m.kind === 'courier' || m.kind === 'passenger') {
    const want = m.stage === 'return' ? m.issuer.id : m.dest.id;
    return at === want ? 'complete' : null;
  }
  const b = scene.byId[m.target.bodyId];
  if (m.kind === 'survey') {
    for (const { w } of crafts) if (v3.len(v3.sub(w, b.c)) - b.R < m.target.within) { m.stage = 'return'; return 'surveyed'; }
    return null;
  }
  const g = goalPoint(scene, m);
  const reach = m.kind === 'salvage' ? 0.08 : 0.03;
  for (const { c, w, v } of crafts) {
    if (v3.len(v3.sub(w, g)) < reach && (v === undefined || v < (m.kind === 'salvage' ? 0.03 : 0.006)) && c.mode !== 'super') { m.stage = 'return'; return 'collected'; }
  }
  return null;
}

export { BOARD_S };
