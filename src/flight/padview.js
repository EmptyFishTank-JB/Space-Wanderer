// The pad you're setting down on, as docking asks it of you and as the dashboard shows it once you're close.
//
// A pad has its own frame: x the way it faces (a station's: along the station's axis, out toward the slot, as the
// chevron painted on it points), y across it (to the right of a ship sitting on it facing that way), z up off it.
// Setting down on a station's pad asks the ship to lie along it, either end to the chevron, and to be level with it,
// each within a tolerance (DOCK_TOL), its middle over the pad; the clamps square it up as it docks. A round pad (an
// aerostat's, a settlement's) or a square one (a carrier's) asks no heading.
//
// Within DOCK_TOL.showM of the pad you've been given, the dashboard's radar gives way to the pad: the pad held still,
// your ship over it as it is, live (padView). Pure: no DOM.
import { v3, PADS } from './world3d.js';
import { aerostatById, kindOf } from './aerostat.js';

const D2R = Math.PI / 180;
/** How far off the pad's line and its level a ship may be and still dock (degrees), and how close the pad view comes up (m). */
export const DOCK_TOL = { yawDeg: 15, levelDeg: 15, showM: 500 };

/** A frame from its middle (m), the way it faces and its up (the facing squared to the up): { c, x, y, z }. */
export function frameOf(c, x, up) {
  const z = v3.norm(up), xx = v3.norm(v3.sub(x, v3.mul(z, v3.dot(x, z))));
  return { c, x: xx, y: v3.cross(z, xx), z };
}
/** A station's pad (world3d.js PADS) as padState takes it: its frame in the station's own coordinates (m). */
export const stationPad = (pad) => ({ kind: 'station', n: pad.n, size: pad.size, len: pad.len, wid: pad.wid, frame: frameOf(pad.c, [1, 0, 0], pad.up) });

/**
 * Where a craft is over a pad and how it's turned, in the pad's frame, and whether it may dock. pad: { frame, len, wid }
 * (a rectangle), or with round (its radius, m), or with free (no heading asked: a square deck); P: the craft's middle
 * and f, u its nose and its up, in the same coordinates as the frame. Returns { p: [x, y, h] (m), f, u (its axes in the
 * pad's frame), yaw (rad: its nose off the pad's facing, toward y +), off (rad: off the pad's line, either end), back
 * (it lies the other way round: nose away from the chevron), tilt (rad: its up off the pad's), ok: { yaw, level, over },
 * aligned (all three) }.
 */
export function padState(pad, P, f, u) {
  const F = pad.frame, d = v3.sub(P, F.c), loc = (a) => [v3.dot(a, F.x), v3.dot(a, F.y), v3.dot(a, F.z)];
  const p = loc(d), fl = loc(f), ul = loc(u);
  const yaw = Math.atan2(fl[1], fl[0]), turnFree = !!(pad.round || pad.free);
  const off = turnFree ? 0 : Math.min(Math.abs(yaw), Math.PI - Math.abs(yaw));
  const tilt = Math.acos(Math.max(-1, Math.min(1, ul[2])));
  const over = pad.round ? Math.hypot(p[0], p[1]) < pad.round : Math.abs(p[0]) < pad.len / 2 && Math.abs(p[1]) < pad.wid / 2;
  const ok = { yaw: off <= DOCK_TOL.yawDeg * D2R, level: tilt <= DOCK_TOL.levelDeg * D2R, over };
  return { p, f: fl, u: ul, yaw, off, back: !turnFree && Math.abs(yaw) > Math.PI / 2, tilt, ok, aligned: ok.yaw && ok.level && ok.over };
}

/** Degrees, rounded, for the messages. */
export const deg = (rad) => Math.round(rad / D2R);

/**
 * The pad you've been given, if you're within DOCK_TOL.showM of it (or on it), as the dashboard shows it: { kind
 * ('station' | 'base' | 'aerostat'), n, size, len, wid, round, free, ...padState, dist (m), box: [length, width] of the
 * craft (m), gear (down), docked (on it) }. Null when there's none near. scene: the flight's scene; c: your craft.
 */
export function padView(scene, c) {
  let pad = null, P = null;
  if (c.fr && c.fr.kind === 'station' && c.dock) {
    const sp = PADS.find((q) => q.n === c.dock);
    if (sp) { pad = stationPad(sp); P = c.p.map((x) => x * 1000); }
  } else if (c.fr && c.fr.kind === 'spin' && c.dockSpire && c.spireId) {
    // an aerostat's pad: a round deck (a carrier's square), facing along the aerostat
    const sp = aerostatById(scene, c.spireId), q = sp && sp.pads.find((x) => x.n === c.dockSpire);
    if (sp && q && sp.body.id === c.fr.id) {
      const K = kindOf(sp), r = K.padR(), square = sp.kind === 'carrier';
      pad = { kind: 'aerostat', n: q.n, size: null, len: r * 2, wid: r * 2, round: square ? 0 : r, free: square, frame: frameOf(q.P.map((x) => x * 1000), sp.f, sp.u) };
      P = c.p.map((x) => x * 1000);
    }
  } else if (c.fr && c.fr.kind === 'spin' && c.dockBase) {
    // a settlement's pad: a round one on the ground, facing north with the settlement
    const base = (scene.bases || []).find((b) => b.id === c.dockBase.base), q = base && base.pads.find((x) => x.n === c.dockBase.pad), body = base && scene.byId[base.bodyId];
    if (q && body && base.bodyId === c.fr.id) {
      const r = q.r * 1000;
      pad = { kind: 'base', n: q.n, size: null, len: r * 2, wid: r * 2, round: r, frame: frameOf(v3.mul(q.nb, (body.R + base.h) * 1000), base.f, q.nb) };
      P = c.p.map((x) => x * 1000);
    }
  }
  if (!pad) return null;
  const dist = v3.len(v3.sub(P, pad.frame.c));
  if (dist > DOCK_TOL.showM) return null;
  const box = c.spec && c.spec.box ? [c.spec.box[0] * 2, c.spec.box[1] * 2] : [20, 10];
  return { ...pad, frame: undefined, ...padState(pad, P, c.f, c.u), dist, box, gear: !!c.gear, docked: c.mode === 'docked' || c.mode === 'landed' };
}
