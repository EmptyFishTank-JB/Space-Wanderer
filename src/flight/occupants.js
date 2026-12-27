// The cockpits and pilots of the craft that have them (the hover racer's and the orb's), as the race sessions hand them to the renderer (src/vehicles/cockpit.js has the meshes, the rigs and the poses, a craft's own each;
// src/vehicles/screens.js the screens; src/vehicles/floats.js and boarding.js the orb's floating things and its boarding): for each racer
// of a craft that has them, the models that go with its hull record,
//   from outside   the cockpit and the pilot seated in it, both the light level for looking in through the canopy (a hull's canopy glass is left out then, the renderer drawing glass opaque), only
//                  when the craft is big enough on the screen to make them out; the hull leaves out its own old `cockpit` part (the new one replaces it wherever it is drawn),
//   the cockpit    the camera at the eye: the player's cockpit at its full level for the card and its light one for the processor (m.lodGpu, m.lodCpu: speedermesh.js picks by who draws it),
//   view           its pilot without the head (the handover's hideInCockpitView), the screens live, the controls and the pilot's hands following the inputs.
// Pure: no DOM.
import { hasCockpit, cockpitOf, pilotFor, occupantLod, OCCUPANT_PX, cockpitRig, pilotRig, chairOf, controlsOf, poseWeights, cockpitTriangles, pilotTriangles, holdsOf } from '../vehicles/cockpit.js';
import { newScreens, drawScreens } from '../vehicles/screens.js';
import { newFloats, stepFloats, floatSteps } from '../vehicles/floats.js';
import { newMotion, stepMotion, motionSteps, newHolds, stepHolds, holdBlend } from '../vehicles/motion.js';

/**
 * The hull's parts left out wherever the new cockpit is drawn: the old inside (`cockpit`) and the canopy glass, which both rasters draw as an opaque flat patch (render.js: glass has no alpha),
 * so a pilot seen "through" it needs the pane gone: the frame stays, the cockpit and its pilot show in it. (Out of reach, where the pilot is a speck, the hull keeps its glass and its own inside.)
 */
export const SKIP_GLASS = ['cockpit', 'canopy_glass'];
/** The same and the canopy frame, for the close pictures from beside the pilot (showCam.close: a cutaway, so the struts are not in front of the hands). */
export const SKIP_BARE = ['cockpit', 'canopy_glass', 'canopy_frame'];
/**
 * The same for a craft's own cockpit: the hull parts its export says it replaces (`replaces`: the racer's `cockpit`; the orb's `cockpit` and `cabin`, the plain inside and the shell round it) and the canopy glass. The racer's
 * is SKIP_GLASS as it was.
 */
export const skipGlassOf = (craft) => [...new Set([...cockpitOf(craft).replaces, 'canopy_glass'])];
export const skipBareOf = (craft) => [...new Set([...skipGlassOf(craft), 'canopy_frame'])];
/**
 * The hull's parts that are behind the canopy glass and so out of sight wherever the glass is drawn opaque (every hull's `canopy_glass` is: render.js and the card's shader give glass no alpha): the old inside
 * (`cockpit`: the seat, the console, the straps) and the sphere's `cabin` shell round it. A rival that is not among the nearest few (INTERIOR_MAX) leaves them out; the player's own craft keeps them.
 */
export const SKIP_HIDDEN = ['cockpit', 'cabin'];
/** The most rivals whose cockpit and pilot are drawn at once (of those that are OCCUPANT_PX long on the screen, the nearest, the largest on the screen): the rest have the opaque glass and no inside. */
export const INTERIOR_MAX = 2;
/**
 * Which rivals get the inside: from list ({ id, px, player, craft }), the (at most `max`) largest on the screen that are at least OCCUPANT_PX long, the player's own craft and the craft without a cockpit aside. Ranked by px, the craft's length
 * on the picture, which the session has worked out already for the level of detail (the same craft: the nearest is the largest, no further distances to take). Ties go to the earlier in the list. Returns a Set of ids.
 */
export function interiorRacers(list, max = INTERIOR_MAX) {
  const c = list.filter((q) => !q.player && hasCockpit(q.craft) && q.px >= OCCUPANT_PX).sort((a, b) => b.px - a.px);
  return new Set(c.slice(0, max).map((q) => q.id));
}
/** How far a rival's pilot turns his head into a bend (rad of the look's yaw for a full steer): he glances where he is going. */
export const GLANCE = 0.45;
/** The triangles the occupants of a racer cost seen from outside (the cockpit's light level and the pilot's): the tube's racer budget counts them. */
export const outsideTriangles = (craft) => cockpitTriangles(2, { craft }) + pilotTriangles('pilot-m', 2, craft);

/** A session's own: the pilots by racer id, the player's screens. */
export function newOccupants(seed, want = null, o = {}) { return { seed, want, who: new Map(), screens: null, floats: new Map(), motion: new Map(), holds: new Map(), level: o.level || null }; }
/** The pilot of a racer: the player's by the profile's choice (want) when it has one, else the seed; a rival's by the seed and its id. */
export function pilotOf(O, r) {
  let w = O.who.get(r.id);
  if (!w) { w = pilotFor(O.seed, r.id, r.player ? O.want : null); O.who.set(r.id, w); }
  return w;
}

/**
 * The models that go with a racer's hull record m (the session's 'speeder' model: its pose p, f, r, u, fr and id): [cockpit, pilot] or [] (the craft has none, or it is too small to make them out). It
 * sets m.skip (the hull's parts left out) when it returns any. o: { O (newOccupants), r (the racer), ctl (controlsOf), look ({ yaw, pitch } of the head, rad), cockpit (this is the player's cockpit view), close (a close picture from beside: the detail without hiding the head),
 * hud (the numbers for the screens), t (clock), px (the craft's length on the 320 wide picture), interior (this rival is one of the nearest few, interiorRacers: false leaves it
 * the opaque glass and no inside, its hull without the parts behind the glass; absent: yes) }. A rival's hull (any craft) without the inside is also given m.skip = SKIP_HIDDEN.
 */
export function occupantModels(o, m) {
  const { O, r } = o;
  const cockpit = !!o.cockpit && r.player, detail = (cockpit || !!o.close) && hasCockpit(r.craft); // (close: a picture from beside the pilot, o.close from the show view's showCam: the full level and the live screens, the head still on)
  if (!detail && !(hasCockpit(r.craft) && o.px >= OCCUPANT_PX && (o.interior !== false || r.player))) {
    // (a craft with its doors open shows its inside: the shell round it stays)
    if (!r.player && !o.close && !o.cockpit && !(m.hrig && m.hrig.board)) m.skip = SKIP_HIDDEN; // (the glass is opaque: what is behind it cannot be seen)
    return [];
  }
  const view = cockpit ? 'cockpit' : 'outside', who = pilotOf(O, r), craft = r.craft, C = cockpitOf(craft);
  m.skip = o.close && !cockpit ? skipBareOf(craft) : skipGlassOf(craft); // (the hull parts the craft's own cockpit replaces, its `replaces`, and the canopy glass)
  if (cockpit) { m.lod = 1; m.lodPlan = null; } // (the hull seen from inside: its light level, whatever draws it; the card's plan too, lod-plan.js)
  const look = r.player ? o.look : { yaw: GLANCE * (o.ctl.steer || 0), pitch: 0 };
  const base = { fr: m.fr, p: m.p, f: m.f, r: m.r, u: m.u, burn: false, noShadow: true, ...(cockpit ? { sun: 0.85, amb: 0.6 } : detail ? { sun: 0.9, amb: 0.5 } : m.sun != null ? { sun: m.sun } : {}), ...(m.amb != null && !detail ? { amb: m.amb } : {}) };
  let screens = null;
  if (detail && r.player) {
    if (!O.screens) O.screens = newScreens(craft);
    screens = drawScreens(O.screens, o.hud, o.t || 0);
  }
  // the things that float, where the cockpit has them (the orb's: the mug, the level, the compass, the garden's ball): stepped once a frame, from what the craft's physics give (o.cabin)
  const ext = { board: m.board || null, floats: null, motion: null, hold: null };
  if (detail && C.floats) ext.floats = floatSteps(C.floats, stepOf(O, craft, C, o, m));
  // the saucer's drive ring and dice (spins, swings: the cockpit view and the close pictures only; seen from outside they stand as modeled), and the pilot's hand that leaves the wheel for the hand brake (holds, any pilot in view)
  if (detail && (C.spins || C.swings)) ext.motion = motionSteps(C, stepMotionOf(O, m, C, o));
  const holds = holdsOf(craft), hstate = holds ? stepHoldsOf(O, r, holds, o) : null, hold = hstate ? Object.fromEntries(Object.entries(hstate).map(([k, st]) => [k, holdBlend(st)])) : null;
  if (hold) ext.hold = Object.fromEntries(Object.entries(hold).map(([k, h]) => [k, h.b]));
  const lodGpu = occupantLod(detail ? 'cockpit' : 'outside', true), lodCpu = occupantLod(detail ? 'cockpit' : 'outside', false);
  const crig = cockpitRig(o.ctl, craft, ext);
  return [
    { id: `occ:${m.id}:cockpit`, mesh: 'cockpit', craft, lodGpu, lodCpu, rig: crig, labels: true, seated: true, screens, tint: m.tint || 0, level: O.level, ...base },
    { id: `occ:${m.id}:pilot`, mesh: 'pilot', who, craft, lodGpu, lodCpu, rig: pilotRig(who, poseWeights(o.ctl, look), view, craft, chairOf(crig, craft), hold), ...base },
  ];
}
/** A racer's spins and swings a step on (once for each time the clock reads): the throttle and the boost from its controls, the cabin's pull from the craft's physics where there is one (o.cabin). */
function stepMotionOf(O, m, C, o) {
  let S = O.motion.get(m.id);
  if (!S) { S = newMotion(C); O.motion.set(m.id, S); }
  const t = o.t || 0;
  if (S.t !== t) { stepMotion(S, C, S.t < 0 ? 0 : t - S.t, { thr: o.ctl.throttle || 0, boosting: !!o.ctl.boost, cabin: o.cabin || null }); S.t = t; }
  return S.out;
}
/** A racer's pilot holds a step on (once for each time the clock reads): { name: { a, b } } as stepped (the raw phases). */
function stepHoldsOf(O, r, H, o) {
  let S = O.holds.get(r.id);
  if (!S) { S = newHolds(H); O.holds.set(r.id, S); }
  const t = o.t || 0;
  if (S.t !== t) { stepHolds(S, H, S.t < 0 ? 0 : t - S.t, o.ctl); S.t = t; }
  return S.by;
}
/**
 * A craft's floats a step on (once for each time the clock reads: the same frame drawn twice does not move them twice): the state's output. o.cabin: { up (gravity's up in the cabin), acc (the acceleration), g } from the craft's physics;
 * the star's direction in the cabin (for the compass) from where the model stands (m.p from the star, in the world's axes with m.f, m.r, m.u).
 */
function stepOf(O, craft, C, o, m) {
  let S = O.floats.get(craft);
  if (!S) { S = newFloats(C.floats); O.floats.set(craft, S); }
  const t = o.t || 0;
  if (S.t !== t) {
    const cab = o.cabin || { up: [0, 0, 1], acc: [0, 0, 0], g: 3.7 }, d = Math.hypot(m.p[0], m.p[1], m.p[2]) || 1, sun = [-m.p[0] / d, -m.p[1] / d, -m.p[2] / d];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    stepFloats(S, S.t < 0 ? 0 : t - S.t, { ...cab, sun: Math.hypot(dot(sun, m.f), dot(sun, m.r)) > 0.05 ? [dot(sun, m.f), dot(sun, m.r), dot(sun, m.u)] : null });
    S.t = t;
  }
  return S.out;
}
export { controlsOf };
