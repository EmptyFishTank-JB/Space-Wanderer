// The hover racer's cockpit and its pilot, as the race sessions hand them to the renderer (src/vehicles/cockpit.js has the meshes, the rigs and the poses; src/vehicles/screens.js the screens): for each racer
// of a craft that has them, the models that go with its hull record,
//   from outside   the cockpit and the pilot seated in it, both the light level for looking in through the canopy (a hull's canopy glass is left out then, the renderer drawing glass opaque), only
//                  when the craft is big enough on the screen to make them out; the hull leaves out its own old `cockpit` part (the new one replaces it wherever it is drawn),
//   the cockpit    the camera at the eye: the player's cockpit at its full level for the card and its light one for the processor (m.lodGpu, m.lodCpu: speedermesh.js picks by who draws it),
//   view           its pilot without the head (the handover's hideInCockpitView), the screens live, the controls and the pilot's hands following the inputs.
// Pure: no DOM.
import { hasCockpit, pilotFor, occupantLod, OCCUPANT_PX, cockpitRig, pilotRig, controlsOf, poseWeights, cockpitTriangles, pilotTriangles } from '../vehicles/cockpit.js';
import { newScreens, drawScreens } from '../vehicles/screens.js';

/**
 * The hull's parts left out wherever the new cockpit is drawn: the old inside (`cockpit`) and the canopy glass, which both rasters draw as an opaque flat patch (render.js: glass has no alpha),
 * so a pilot seen "through" it needs the pane gone: the frame stays, the cockpit and its pilot show in it. (Out of reach, where the pilot is a speck, the hull keeps its glass and its own inside.)
 */
export const SKIP_GLASS = ['cockpit', 'canopy_glass'];
/** The same and the canopy frame, for the close pictures from beside the pilot (showCam.close: a cutaway, so the struts are not in front of the hands). */
export const SKIP_BARE = ['cockpit', 'canopy_glass', 'canopy_frame'];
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
export const outsideTriangles = () => cockpitTriangles(2) + pilotTriangles('pilot-m', 2);

/** A session's own: the pilots by racer id, the player's screens. */
export function newOccupants(seed, want = null) { return { seed, want, who: new Map(), screens: null }; }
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
    if (!r.player && !o.close && !o.cockpit) m.skip = SKIP_HIDDEN; // (the glass is opaque: what is behind it cannot be seen)
    return [];
  }
  const view = cockpit ? 'cockpit' : 'outside', who = pilotOf(O, r);
  m.skip = o.close && !cockpit ? SKIP_BARE : SKIP_GLASS;
  if (cockpit) m.lod = 1; // (the hull seen from inside: its light level, whatever draws it)
  const look = r.player ? o.look : { yaw: GLANCE * (o.ctl.steer || 0), pitch: 0 };
  const base = { fr: m.fr, p: m.p, f: m.f, r: m.r, u: m.u, burn: false, noShadow: true, ...(cockpit ? { sun: 0.85, amb: 0.6 } : detail ? { sun: 0.9, amb: 0.5 } : m.sun != null ? { sun: m.sun } : {}), ...(m.amb != null && !detail ? { amb: m.amb } : {}) };
  let screens = null;
  if (detail && r.player) {
    if (!O.screens) O.screens = newScreens();
    screens = drawScreens(O.screens, o.hud, o.t || 0);
  }
  const lodGpu = occupantLod(detail ? 'cockpit' : 'outside', true), lodCpu = occupantLod(detail ? 'cockpit' : 'outside', false);
  return [
    { id: `occ:${m.id}:cockpit`, mesh: 'cockpit', craft: r.craft, lodGpu, lodCpu, rig: cockpitRig(o.ctl), labels: true, seated: true, screens, ...base },
    { id: `occ:${m.id}:pilot`, mesh: 'pilot', who, lodGpu, lodCpu, rig: pilotRig(who, poseWeights(o.ctl, look), view), ...base },
  ];
}
export { controlsOf };
