// The pilot's view of the world (split out of src/ui/pilot.js; the drawing is src/flight/render.js and src/flight/render-post.js): the camera for the
// craft flown (free look, the views, kept inside the cabin, its lag), the rover's screens, the models and lamps drawn, the cockpit, the rocks and spots,
// the renderer's and the post pass's options, the card frame's switch, the outside view (outside) and the space view (spaceView), and the Beetle's
// state for the cab.
// Made by viewOps(pl) (no behavior of its own beyond the code moved here): pl is the pilot's shared object (src/ui/pilot.js), whose getters and setters
// reach the pilot's live state and functions; every name read through it is listed in docs/engine/pilot-split.md.
import { groundUnder, v3, stationFrame, walkInto, STATION, PADS, toBody, fromBody, relief, rotate as rotate3, octR, FACES, faceOf } from '../../flight/world3d.js';
import { spireOf, spireWorld, SPIRE, aerostatsOf, aerostatById } from '../../flight/aerostat.js';
import { dirToWorld, fromWorld, toWorld, ortho, CHARGE_S } from '../../flight/craft.js';
import { drawHyperspace, zoomBlur } from '../../render/celestial.js';
import { fovRad } from '../../render/fov.js';
import { hudStyle } from '../../render/ui.js';
import { relicFrame } from '../../flight/charon.js';
import { hasFauna, faunaNear, faunaPop, faunaStep, faunaRng } from '../../flight/fauna.js';
import { deployWhy, recallWhy } from '../../flight/rover-parked.js';
import { RING as PROM_RING } from '../../walk/promenade.js';
import { CARRIER } from '../../flight/carrier.js';
import { interiorLayout } from '../../walk/shipint.js';
import { ROVER_EYE, glassInputs, ROVER_REAR_LENS } from '../../flight/rover-cab.js';
import { CardFeed } from '../../flight/card-feed.js';
import { rideView } from '../../flight/beetle-ride.js';
import { BEETLE_SCALE } from '../../flight/beetle-scale.js';
import { btOf } from '../../flight/roverbody.js';
import { newRoverScreens, drawRoverScreens, roverScreensDue } from '../../flight/roverscreens.js';
import { glassData, drawGlassHud, lensK, lensStep } from '../../flight/glasshud.js';
import { hudColor } from '../../vehicles/beetle-hud-layout.js';
import { drawRoverHud } from '../../flight/roverhud.js';
import { beetleOn } from '../../vehicles/trailglass-draw.js';
import { beetleModel } from '../../vehicles/trailglass.js';
import { marksOn, markPos, markable } from '../../flight/waypoint.js';
import { BEACON_RANGE_KM } from '../../flight/wpbeacon.js';
import { fmtDist } from '../../flight/hud.js';
import { CLASSES as SHIP_CLASSES } from '../../flight/traffic.js';
import { liftModels } from '../../flight/bays.js';
import { ORES } from '../../flight/mining.js';
import { typeOf } from '../../flight/shiptypes.js';
import { cockpitMesh } from '../../flight/cockpit.js';
import { newLag, stepLag } from '../../flight/camlag.js';
import { getSystem } from '../../space/system.js';
import { settlersOf, settlerAt } from '../../flight/settlers.js';
import { oceanLod } from '../../flight/oceanstation.js';
import { cabHud, gfx, quantOf, live as gfxLive, scaleOut } from '../../render/graphics.js';
import { frameState, gpuFrameWanted, gpuSeaWanted, gpuGroundWanted, gpuCrispWanted, gpuSeamlessWanted, gpuSeabedWanted, gpuFillWanted, gpuFxWanted } from '../../render/gpu/context.js';
import { goalPoint } from '../../flight/missions.js';
import { strHash } from '../../render/gfx.js';
import { jumpView, jumpShakeCam } from '../../flight/continuum.js';
import { gustShakeCam } from '../../flight/giant-gusts.js';
import { emptyField, tintOf } from '../../flight/gpu-jump.js';
import { GcFx, gcsOfMode, gcsOfTraffic } from '../../flight/gc-fx.js';

const gcFx = new GcFx(); // (one for the pilot's view: its records are kept by the models' ids)
/** The view's gravity drive records (the tools' pictures reset them between scenes: tools/gc-shots.mjs). */
export const gcFxOf = () => gcFx;
import { setGradePlace, setGradePlaceSource } from '../../flight/grade-context.js';

export function viewOps(pl) {
  const { data, walk, renderer, profile } = pl; // (the pilot's own objects, fixed for its life)

  /** The camera for the craft being flown, in the world (km, unit axes). */
  /** Free look: the head turned from straight ahead (session.look: yaw right, pitch up). */
  function headTurn(o) {
    const L = pl.session.look;
    if (!L || !L.on || (!L.yaw && !L.pitch && !L.roll)) return o;
    const f1 = rotate3(o.f, o.u, L.yaw), r1 = rotate3(o.r, o.u, L.yaw);
    const f2 = rotate3(f1, r1, -L.pitch), u2 = rotate3(o.u, r1, -L.pitch);
    // and tilted, your head rolled about where you look
    return { ...o, f: f2, r: rotate3(r1, f2, L.roll || 0), u: rotate3(u2, f2, L.roll || 0) };
  }
  function camera(c, view, fr = null) {
    if (view === 'free' && pl.session.fcam) { const { p, f, r, u } = pl.session.fcam; return { p, f, r, u }; } // (the free camera: wherever it has roamed to)
    const o = camera0(c, view, fr), L = pl.session.look;
    if (view !== 'chase' || !L || !L.on || c.kind === 'suit') return headTurn(o);
    if (!L.off && !L.dyaw && !L.dpitch && !L.droll && (L.zoom || 1) === 1) return o; // (not turned yet: the chase view as it is)
    // the chase view in free look: round the craft's middle (its center of mass), looking at it. Like a trackball: each
    // turn is about the camera's own up and right as they are now, so it goes all the way round, over the top and under,
    // as many turns as you like, never flipping. Where it is (its way out from the middle, and its up) is kept in the
    // craft's own frame, so it turns with the craft.
    const w = pl.W(c), bc = (c.spec && c.spec.boxC) || [0, 0, 0];
    const C = v3.add(w.p, v3.mul(v3.add(v3.add(v3.mul(w.f, bc[0]), v3.mul(w.r, bc[1])), v3.mul(w.u, bc[2])), 0.001));
    const toL = (v) => [v3.dot(v, w.f), v3.dot(v, w.r), v3.dot(v, w.u)], toW = (l) => v3.add(v3.add(v3.mul(w.f, l[0]), v3.mul(w.r, l[1])), v3.mul(w.u, l[2]));
    const reach = v3.len(v3.sub(o.p, C));
    if (!L.off) { L.off = toL(v3.norm(v3.sub(o.p, C))); L.up = toL(w.u); }
    let off = toW(L.off), up = toW(L.up);
    if (L.droll) { up = rotate3(up, off, -L.droll); L.droll = 0; L.up = toL(v3.norm(v3.sub(up, v3.mul(off, v3.dot(up, off))))); } // (rolled about its line to the ship)
    if (L.dyaw || L.dpitch) {
      off = rotate3(off, up, L.dyaw || 0); // (round the camera's up)
      const b0 = ortho(v3.mul(off, -1), up);
      off = rotate3(off, b0.r, -(L.dpitch || 0)); up = rotate3(up, b0.r, -(L.dpitch || 0)); // (and over, round its right)
      L.dyaw = 0; L.dpitch = 0;
      // kept square and whole, turn after turn
      off = v3.norm(off); up = v3.norm(v3.sub(up, v3.mul(off, v3.dot(up, off))));
      L.off = toL(off); L.up = toL(up);
    }
    const p = keepInside(c, v3.add(C, v3.mul(off, reach * (L.zoom || 1)))), b = ortho(v3.sub(C, p), up);
    return { p, f: b.f, r: b.r, u: b.u };
  }
  /** A chase camera in the station's hangar (or its tunnel) kept inside it: drawn in toward the craft where it would be out through a wall. */
  function keepInside(c, p) {
    const st = pl.session.scene.station;
    if (c.fr.kind !== 'station' || !st) return p;
    const fr = stationFrame(st, pl.session.scene.t), w = pl.W(c).p, H = STATION.hangar;
    const loc = (x) => { const d = v3.sub(x, fr.c); return [v3.dot(d, fr.f) * 1000, v3.dot(d, fr.r) * 1000, v3.dot(d, fr.u) * 1000]; };
    // down in its bay (the hatch shut over it, bays.js): the camera kept inside the bay's room, on the pad's frame
    if (c.mode === 'docked' && c.lift && c.lift.settled && c.lift.dir === 'down') {
      const pad = PADS.find((q0) => q0.n === c.lift.pad), T = [0, pad.up[2], -pad.up[1]], m = STATION.bay.margin - 3, D = STATION.bay.depth[pad.size];
      const rel = v3.sub(loc(p), pad.c), x = rel[0], t = v3.dot(rel, T), h = v3.dot(rel, pad.up), cl = (v, a, b) => Math.max(a, Math.min(b, v));
      const X = cl(x, -(pad.len / 2 + m), pad.len / 2 + m), Tt = cl(t, -(pad.wid / 2 + m), pad.wid / 2 + m), Hh = cl(h, -D + 3, -6);
      if (X === x && Tt === t && Hh === h) return p;
      const q = [pad.c[0] + X, pad.c[1] + T[1] * Tt + pad.up[1] * Hh, pad.c[2] + T[2] * Tt + pad.up[2] * Hh];
      return v3.add(fr.c, v3.mul(v3.add(v3.add(v3.mul(fr.f, q[0]), v3.mul(fr.r, q[1])), v3.mul(fr.u, q[2])), 0.001));
    }
    // (a craft on a pad is a few meters off its face: the camera may come that close too)
    const ok = (q) => (q[0] > H.x[0] + 6 && q[0] < H.x[1] - 4 && octR(q[1], q[2]) < H.A - 2) || (q[0] >= H.x[1] - 8 && q[0] < STATION.L / 2 + 400 && Math.abs(q[1]) < STATION.slotW / 2 - 6 && Math.abs(q[2]) < STATION.slotH / 2 - 4);
    if (ok(loc(p))) return p;
    // through a face (or an end wall): slid back inside along it, its distance kept, rather than drawn in onto the craft
    const q = loc(p);
    if (q[0] < H.x[1] - 4) {
      for (let it = 0; it < 3; it++) { const d = FACES[faceOf(q[1], q[2])], over = q[1] * d[1] + q[2] * d[2] - (H.A - 3); if (over > 0) { q[1] -= d[1] * over; q[2] -= d[2] * over; } }
      q[0] = Math.max(H.x[0] + 7, q[0]);
      if (ok(q)) return v3.add(fr.c, v3.mul(v3.add(v3.add(v3.mul(fr.f, q[0]), v3.mul(fr.r, q[1])), v3.mul(fr.u, q[2])), 0.001));
    }
    for (let t = 1; t > 0.1; t -= 0.05) { const P = v3.add(w, v3.mul(v3.sub(p, w), t)); if (ok(loc(P))) return P; }
    return v3.add(w, v3.mul(v3.sub(p, w), 0.1));
  }
  function camera0(c, view, fr = null) {
    const w = pl.W(c), rv = c.kind === 'rover' ? rideView(c, w, view) : w, a = fr || rv; // (rv: the rover's cameras ride its springs, src/flight/beetle-ride.js) (a: the axes the camera looks along: the ship's own, or the lagged ones, src/flight/camlag.js; where it sits is the ship's)
    if (c.kind === 'suit') {
      // eyes: 1.7 m over your boots, the head turned up or down
      const p = v3.add(w.p, v3.mul(w.u, 0.0017));
      const f = rotate3(w.f, w.r, -(c.look || 0)), u = rotate3(w.u, w.r, -(c.look || 0));
      const o = ortho(f, u);
      return { p, f: o.f, r: o.r, u: o.u };
    }
    if (view === 'chase') {
      const L = c.kind === 'ship' ? typeOf(c.type).len : 0; // behind and above, by the ship's own length (the survey ship's 138 m: 230 m back)
      const big = L > 100, back = c.kind === 'ship' ? L * (big ? 0.00167 : 0.0027) : c.kind === 'skiff' ? 0.022 : 0.0185 * BEETLE_SCALE, up = c.kind === 'ship' ? L * (big ? 0.00036 : 0.00062) : c.kind === 'skiff' ? 0.006 : 0.0065 * BEETLE_SCALE; // (the rover's chase: 18.5 m back and 6.5 m up, about 2.2 lengths of the 8.3 m Beetle)
      const p = keepInside(c, v3.add(rv.p, v3.add(v3.mul(a.f, -back), v3.mul(a.u, up)))); // (behind and above along the lagged axes: the ship drifts a little in frame)
      const look = v3.norm(v3.sub(v3.add(rv.p, v3.mul(a.f, back * 0.6)), p));
      const o = ortho(look, a.u);
      return { p, f: o.f, r: o.r, u: o.u };
    }
    // from the seat
    const T = c.kind === 'ship' ? typeOf(c.type) : null;
    const seatAt = c.kind === 'skiff' ? [1.2, 0, 0.75] : c.kind === 'rover' ? ROVER_EYE : T && T.seat ? T.seat : [0.6, 0, 0.95];
    const p = v3.add(rv.p, v3.mul(v3.add(v3.add(v3.mul(w.f, seatAt[0]), v3.mul(w.r, seatAt[1])), v3.mul(w.u, seatAt[2])), 0.001));
    const o = ortho(v3.add(a.f, v3.mul(a.u, T && T.seat ? 0 : -0.08)), a.u); // a shipyard ship's seat looks straight down its nose (the head, on the seat, turns a hair behind the ship)
    return { p, f: o.f, r: o.r, u: o.u };
  }
  /**
   * The camera's lag (src/flight/camlag.js; the CAMERA LAG setting): the ship's axes as the camera looks along them this frame, a little behind
   * the ship's turning, or null for none (the setting OFF, or: free look and the free camera, which have their own control; the maps and
   * the pause; the docking computer and the hangar's close flying; landing, with the gear down, and on the ground; the jump). A switch of
   * view, craft or mode, a cut in time, a jump or a teleport, snaps it.
   */
  const camLag = newLag();
  function flightLag(c, view) {
    const level = gfx('camLag'), t = pl.session.t, dt = camLag.at == null ? 0 : t - camLag.at;
    camLag.at = t;
    const seat = view !== 'chase' && view !== 'free';
    const on = level && !pl.session.fcam && !(pl.session.look && pl.session.look.on) && !(pl.panel && pl.panel.kind === 'galaxy') && (c.kind === 'ship' || c.kind === 'skiff')
      && (c.mode === 'normal' || c.mode === 'gravity') && !c.gear && c.fr.kind !== 'station' && (view === 'chase' || seat);
    if (!on) { camLag.q = null; return null; }
    return stepLag(camLag, pl.W(c), dt, seat ? 'cockpit' : 'chase', level, `${pl.flying}|${view}|${c.mode}|${c.fr.kind}:${c.fr.id ?? ''}`);
  }
  /** Night at a craft: the star under its local horizon (the star is the world's origin). */
  const nightAt = (c) => { const w = pl.W(c); return v3.dot(w.u, v3.norm(v3.mul(w.p, -1))) < 0.05; };
  /** The Beetle's windshield readouts, drawn from the rover's numbers (src/flight/roverscreens.js): its live textures, the model draws them on the glass where the layout puts them. */
  function roverScreens(c) {
    // (the cab HUD's placement and the render scale make its textures: made again when either changes; the finer the picture, the finer the font and the gauges: src/flight/hudfont.js)
    const hs = (() => { const v = scaleOut() === 'auto' ? gfxLive.scale : scaleOut(); return v >= 3 ? 3 : v >= 2 ? 2 : v >= 1.5 ? 1.5 : 1; })(), place = cabHud(), holo = place === 'hologram', screen = place === 'screen', lens = lensK(fovRad()), cfg = `${hs}|${place}|${lensStep(fovRad())}`; // (and the FIELD OF VIEW: a texel to a picture pixel at its lens; screen: the flat display, src/flight/roverhud.js)
    if (pl.session.roverScreens && pl.session.roverScreens.cfg !== cfg) pl.session.roverScreens = null;
    const S = pl.session.roverScreens || (pl.session.roverScreens = Object.assign(newRoverScreens(beetleModel() && beetleModel().layout, hudStyle(), { scale: hs, holo, screen, lens }), { cfg }));
    // (the aft camera drawn by the card into its own texture, card-feed.js: the tile samples it there, nothing read back; else the processor's picture, read for the tile)
    const onCard = !!(rearFeed && rearFeed.on === pl.session.t && rearFeed.ok);
    S.tex.aft_camera.feed = onCard ? rearFeed : null;
    // (the six tiles at 10 Hz: the aft camera's picture is read back only when they are due)
    if (roverScreensDue(S, pl.session.t)) {
      let rear = null;
      if (onCard) { drawRoverScreens(S, { ...tileData(c), rearCard: true }); return glassOn(c, S); }
      // (the aft camera's picture is read once each time it is drawn (every 0.1 s), not every frame: it is the same picture in between)
      try { if (pl.rearCamera && pl.rearCamera.canvas) { const fd = pl.rearCamera.read; if (fd && fd.time === pl.rearCamera.time) rear = fd.rear; else { const cv = pl.rearCamera.canvas, x = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height); rear = { w: x.width, h: x.height, data: x.data }; pl.rearCamera.read = { time: pl.rearCamera.time, rear }; } } } catch (e) { rear = null; }
      drawRoverScreens(S, { ...tileData(c), rear });
    }
    return glassOn(c, S);
  }
  /** The tiles' numbers from the rover (roverscreens.js drawRoverScreens's d, the aft camera's picture apart). */
  const tileData = (c) => ({ speed: (c.speedRover || 0) * 1000, top: (c.spec.vmax || 0.025) * 1000, hull: c.hull ?? 1, pips: c.pips, steer: c.wheelSteer || 0, travel: c.wheelTravel, scan: pl.waveScan(c), lift: pl.roverLift(c), t: pl.session.t });
  /** The glass HUD (src/flight/glasshud.js) on the screens S: what the screen HUD says in the cockpit view, drawn on the windshield's textures; the HUD's own options of this frame (cabGlass, set where the view is drawn). */
  function glassOn(c, S) {
    if (pl.session.cabGlass && !S.screen) { const gd = glassOf(c, pl.session.cabGlass); S.glass.hud = hudColor(beetleModel() && beetleModel().layout, hudStyle()); drawGlassHud(S.glass, gd, pl.session.t); } // (the screen display draws its own, roverHud)
    return S;
  }
  /** What the cab HUD says (glasshud.js glassData) from the HUD's options o of this frame. */
  function glassOf(c, o) { const sc = pl.session.scene, w = pl.W(c); return glassData(o, glassInputs(w, groundUnder(sc, w.p), Math.abs(c.speedRover || 0) * 1000, pl.session.t, (beetleModel() && beetleModel().layout.readouts.seen_from) || ROVER_EYE)); }
  /**
   * The rover's HUD as a flat display on the screen (CAB HUD: SCREEN, the default; src/flight/roverhud.js), where the cab's own HUD holds the ship HUD off (cabGlass, the cockpit view of the
   * real model on the card): drawn on the UI layer after the view. wheel: the hold menu, if a button is held. Does nothing for the glass and the hologram (they are drawn in the cab).
   */
  function roverHud(ui, c, cam, wheel = null) {
    const o = pl.session.cabGlass;
    if (!o || c.kind !== 'rover' || cabHud() !== 'screen') return false;
    drawRoverHud(ui, o, glassOf(c, o), tileData(c), cam, { wheel });
    return true;
  }
  let rearFeed = null;
  /**
   * The Beetle's aft camera drawn by the card (src/flight/card-feed.js: the same passes as the view, into a texture of its own at 80 x 45, as often as the processor's feed was drawn),
   * for the real model's cab with the one GPU frame on: returns the feed where the card holds its picture this frame (the tile on the glass samples it), else null (the processor's
   * feed then: src/ui/pilot.js rearView). Called before the view is drawn.
   */
  function cardRear(rover) {
    if (!gpuFrameOn() || !beetleOn()) return null;
    const F = rearFeed || (rearFeed = new CardFeed(0.25));
    const out = F.frame(rover, pl.session.t, () => {
      const w = pl.W(rover), [x, , z] = ROVER_REAR_LENS;
      const p = v3.add(w.p, v3.add(v3.mul(w.f, x / 1000), v3.mul(w.u, z / 1000)));
      const cam = { p, ...ortho(v3.add(v3.mul(w.f, -1), v3.mul(w.u, -0.15)), w.u) };
      return { ...renderOpts(rover, cam, models(rover, p)), orbits: false };
    });
    F.on = out ? pl.session.t : null; // (this frame's: the tile samples the card's picture only in a frame the feed was asked for)
    return out;
  }
  function models(except, from, eyeCab = false) {
    const sc = pl.session.scene, out = [];
    for (const kind of ['ship', 'skiff', 'rover']) {
      const c = pl.session[kind];
      if (!c || c === except) continue;
      const own = kind === 'ship' && typeOf(c.type).cabin, cst = own ? pl.cabinSt() : null;
      // (its burn: only in normal space, as hard as its drives push)
      const burning = c.mode === 'normal' && kind !== 'rover';
      out.push({ id: kind, mesh: kind === 'ship' ? typeOf(c.type).mesh : kind, ...pl.W(c), fr: c.fr, gearDown: !!c.gear || c.mode === 'landed' || c.mode === 'docked', thrust: c.mode === 'gravity' ? 1 : c.mode === 'glide' ? 0 : Math.max(0, c.throttle), burn: burning, burnK: burning ? c.burn || 0 : 0, boost: burning && c.boostT > 0, redline: burning && c.redline && c.redline.on ? Math.min(1, 0.5 + (c.heat || 0) * 0.5) : 0, // (the Redline Burn's glow on the plume: the card's, render.js plumes)
        ...(kind === 'ship' ? { gcs: gcsOfMode(c.mode, (c.charge || 0) / CHARGE_S), gcLen: typeOf(c.type).len } : {}), // (the gravity drive's engage and drop, seen from outside: src/flight/gc-fx.js, the card's)
        ...(kind === 'rover' ? { roverUtility: c.roverUtility, roverKit: c.roverKit, wheelRoll: c.wheelRoll, wheelSteer: c.wheelSteer, lights: c.lights, ...(beetleOn() ? { ...(eyeCab ? { amb: 0.62 } : {}), /* (the cabin's own lamps light the inside, not the star through the glass) */ bt: { ...btOf(c, pl.session.t, { eye: eyeCab ? 'cab' : null, night: nightAt(c) }), ...(eyeCab ? { screens: roverScreens(c) } : {}) } } : {}) } : {}), // (bt: the Trailglass Beetle model's state: its doors, steps, kneeling, wheels, lamps; src/flight/roverbody.js)
        ...(own ? { fit: profile.outfit || {}, pose: { gear: !!c.gear || c.mode === 'landed' || c.mode === 'docked', scoop: !!c.hatch, collar: cst && cst.outer === 'OPEN' ? 1 : 0, vector: c.vector || 0, roll: c.rot ? c.rot[2] / ((c.spec && c.spec.rates[2]) || 1) : 0 } } : {}) });
    }
    for (const f of pl.session.fighters) {
      const jump = f.arrive != null && pl.session.t - f.arrive < 0.8 ? 1 - (pl.session.t - f.arrive) / 0.8 : f.leaving ? Math.max(0, (pl.session.t - f.leaving - 3) / 1) : 0; // dropping in, and jumping out
      out.push({ id: f.id, mesh: 'npc', cls: f.cls, ...pl.W(f), fr: f.fr, thrust: Math.max(0.2, f.throttle), flash: Math.max(jump, pl.session.t - f.lastHit < 0.1 ? (f.shield > 0 ? 0.3 : 0.6) : 0) });
    }
    for (const n of pl.session.traffic) out.push({ id: n.id, mesh: 'npc', cls: n.cls, p: n.p, f: n.f, r: n.r, u: n.u, thrust: n.thrust, charge: n.charge, flash: n.flash, sc: n.sc, gcs: gcsOfTraffic(n), ...(n.spire ? { fr: { kind: 'spin', id: n.host }, gearDown: n.gearDown } : { fr: n.phase === 'docked' || n.phase === 'approach' || n.phase === 'out' ? { kind: 'station' } : null }) });
    // the drum's pad lifts, hatches and the bay of the pad in use (src/flight/bays.js): the pads are models now, each going down with its ship
    if (sc.station) for (const m of liftModels(sc, sc.t, { traffic: pl.session.traffic, ship: pl.session.ship, eye: from })) out.push(m);
    // the surface waypoints near you: a marker post on the ground with its column of light (src/flight/wpbeacon.js)
    for (const m of marksOn(pl.wpMarks(), pl.session.systemId)) {
      const b = sc.byId[m.body];
      if (!b || !markable(b) || v3.len(v3.sub(from, b.c)) > b.R + 400) continue;
      const p = markPos(sc, m), up = v3.norm(v3.sub(p, b.c));
      if (v3.len(v3.sub(p, from)) > BEACON_RANGE_KM) continue;
      let north = v3.sub(b.axis, v3.mul(up, v3.dot(b.axis, up)));
      north = v3.len(north) < 1e-6 ? [1, 0, 0] : v3.norm(north);
      const fr = ortho(north, up);
      out.push({ mesh: 'wpbeacon', id: `wpbeacon:${m.id}`, p, f: fr.f, r: fr.r, u: fr.u });
    }
    // an aerostat station high in a giant's air, turning with its world
    for (const sp of aerostatsOf(sc)) {
      const w = spireWorld(sc, sp), sh = pl.session.ship, mine = (sh.spireId || 'sagan') === sp.id;
      if (v3.len(v3.sub(w.p, from)) > 30000) continue;
      out.push({ mesh: 'aerostat', kind: sp.kind, ...w, pad: mine ? sh.dockSpire || sh.atSpire || null : null });
      if (mine && sh.atSpire && sh.dockSpire && sh.tubeT > 0) out.push({ mesh: 'aerotube', kind: sp.kind, ...w, padN: sh.atSpire, k: sh.tubeT });
    }
    for (const m of pl.cloud ? pl.cloud.models(from) : []) out.push(m); // (a cloud race's gates, rivals, strike cells and streams: src/ui/pilot/cloudrace.js)
    // Mavis 1102's fauna, each kind at its depth (fauna.js): the Aero-glint swarms as specks, the rest as themselves
    // (lit all round by the cloud they swim in); a Keelhook that's taken hold of the hull, on it
    const giant = sc.bodies.find(hasFauna);
    if (giant && v3.len(v3.sub(from, giant.c)) < giant.R + 200) {
      const gone = pl.session.hookGone || new Set();
      pl.session.faunaBody = giant;
      // (the roaming groups round the craft you fly, a few times a second: made out of sight ahead, dropped well
      // behind; never the one targeted, nor one with Keelhooks on the hull. The session's own, not saved)
      const fixed = (p) => rotate3(v3.sub(p, giant.c), giant.axis, -giant.spin), pop = pl.session.faunaPop || (pl.session.faunaPop = faunaPop(faunaRng((Math.random() * 2 ** 32) >>> 0)));
      const keep = (pl.session.hooks || []).map((h) => h.id);
      if (pl.session.target && pl.session.target.startsWith('fauna:')) keep.push(pl.session.target.slice(6));
      faunaStep(pop, sc, giant, fixed(pl.W(pl.session[pl.flying] || pl.session.ship).p), pl.session.t, sc.mt, keep);
      pl.session.fauna = faunaNear(sc, giant, fixed(from), pl.session.t, pl.session.seed, sc.mt, pop).filter((m) => !gone.has(m.id));
      for (const m of pl.session.fauna) out.push(m.sp === 'glint' ? { mesh: 'speck', p: m.p, glint: m.glint } : { id: `fauna:${m.id}`, mesh: 'fauna', sp: m.sp, p: m.p, f: m.f, r: m.r, u: m.u, frame: m.frame, kb: m.kb, amb: m.sp === 'knockbell' ? 0.35 : m.sp === 'glintAdult' ? 0.6 : 0.5 });
    } else pl.session.fauna = [];
    for (const h of pl.session.hooks || []) {
      const w = pl.W(pl.session.ship), N = v3.norm(v3.add(v3.add(v3.mul(w.f, h.n[0]), v3.mul(w.r, h.n[1])), v3.mul(w.u, h.n[2]))), f0 = Math.abs(v3.dot(N, w.f)) < 0.9 ? w.f : w.u;
      out.push({ id: `hook:${h.id}`, mesh: 'fauna', sp: 'keelhook', p: pl.shipPoint(h.at.map((x, i) => x + h.n[i] * 0.45)), ...ortho(v3.sub(f0, v3.mul(N, v3.dot(f0, N))), N), frame: Math.floor((pl.session.t - h.t0) * 2) % 3 === 0 ? 4 : 6, amb: 0.4 });
    }
    const oceanLods = pl.session.oceanLods || (pl.session.oceanLods = new Map()), oceanLodOf = (id, d) => { const l = oceanLod(d, oceanLods.get(id)); oceanLods.set(id, l); return l; }; // (the station's level of detail, with its hysteresis)
    for (const b of sc.bases) {
      const body = sc.byId[b.bodyId], p = pl.portPoint(b.id);
      if (v3.len(v3.sub(p, from)) > 150) continue;
      const bf = fromBody(body, b.f), br = fromBody(body, b.r), bu = fromBody(body, b.u);
      out.push({ mesh: b.ocean ? 'oceanbase' : 'base', lod: b.ocean ? oceanLodOf(b.id, v3.len(v3.sub(p, from))) : 0, p, f: bf, r: br, u: bu, pad: pl.session.ship.dockBase && pl.session.ship.dockBase.base === b.id ? pl.session.ship.dockBase.pad : null });
      // its people, out on the apron in their suits, near enough to see
      if (v3.len(v3.sub(p, from)) < 2.5) {
        b.settlers = b.settlers || settlersOf(b);
        for (const q of b.settlers) {
          const w = settlerAt(q, sc.mt), at = v3.add(p, v3.add(v3.add(v3.mul(bf, w.x / 1000), v3.mul(br, w.y / 1000)), v3.mul(bu, 0.0003)));
          out.push({ mesh: 'settler', p: at, ...ortho(v3.add(v3.mul(bf, w.dir[0]), v3.mul(br, w.dir[1])), bu), suit: q.suit, frame: w.moving ? Math.floor(w.stride / 0.45) % 4 : 0 });
        }
      }
    }
    // the points of interest near: a satellite turning slowly; a debris field's wrecks, dark and tumbling; a dead ship
    // at a distress call; an escape pod, a canister with its beacon
    for (const q of pl.session.pois || []) {
      // (the DSCF Charon, at rest and dark, a speck from afar: its model's own LOD, a point beyond 40 km, from 3 million km out)
      if (q.kind === 'relic') { if (v3.len(v3.sub(q.p, from)) < 3e6) out.push({ mesh: 'charon', p: q.p, ...relicFrame(q.relic) }); continue; }
      if (v3.len(v3.sub(q.p, from)) > 40) continue;
      const t = pl.session.t * 0.05 + q.seed % 7;
      if (q.kind === 'satellite') out.push({ mesh: 'satellite', p: q.p, ...ortho([Math.cos(t), Math.sin(t), 0.1], [0, 0.2, 1]) });
      else if (q.kind === 'debris' || q.kind === 'sos') {
        const n = q.kind === 'debris' ? 3 : 1;
        for (let i = 0; i < n; i++) { const a = (q.seed % 11) + i * 2.1, cls = SHIP_CLASSES[(q.seed + i) % SHIP_CLASSES.length], off = i ? [Math.cos(a) * 0.6, Math.sin(a) * 0.6, (i - 1) * 0.25] : [0, 0, 0], tt = t * (1 + i * 0.4); out.push({ mesh: 'npc', cls, p: v3.add(q.p, off), dark: true, ...ortho([Math.cos(tt), Math.sin(tt), 0.3], [Math.sin(tt * 0.7) * 0.4, 0.2, 1]) }); }
      }
    }
    for (const l of pl.session.loot) { if (l.kind === 'ore') continue; const p = toWorld(sc, l.fr, l.p); if (v3.len(v3.sub(p, from)) < 40) { const t = pl.session.t * 0.3 + l.t; out.push({ mesh: 'canister', p, ...ortho([Math.cos(t), Math.sin(t), 0.2], [0, 0, 1]) }); } }
    for (const m of pl.missionsHere()) {
      if (m.kind === 'derelict' && m.stage === 'go') {
        const p = goalPoint(sc, m), cls = SHIP_CLASSES.find((c) => c.id === m.hulk.cls) || SHIP_CLASSES[0];
        if (v3.len(v3.sub(p, from)) < 60) { const t = pl.session.t * 0.02; out.push({ mesh: 'npc', cls, p, dark: true, ...ortho([Math.cos(t), Math.sin(t), 0.25], [Math.sin(t * 0.7) * 0.4, 0.2, 1]) }); }
        continue;
      }
      if (m.stage !== 'go' || (m.kind !== 'salvage' && m.kind !== 'sample')) continue;
      const p = goalPoint(sc, m);
      if (v3.len(v3.sub(p, from)) > 40) continue;
      if (m.kind === 'salvage') { const t = pl.session.t * 0.2; out.push({ mesh: 'canister', p, ...ortho([Math.cos(t), Math.sin(t), 0.3], [0, 0, 1]) }); }
      else { const body = sc.byId[m.target.bodyId], up = v3.norm(v3.sub(p, body.c)); out.push({ mesh: 'marker', p, ...ortho(v3.cross(up, [0, 0, 1]), up) }); }
    }
    gcFx.dress(out, pl.session.t, gfx('bloom') | 0); // (the gravity drive's look, m.gc: gc-fx.js; its tier the preset's bloom, LOW none of the field shell)
    return out;
  }
  /** The lights each craft throws on the ground: the rover's headlights, the landing lights with the gear down. */
  function lamps() {
    const out = [];
    for (const kind of ['ship', 'skiff', 'rover']) {
      const c = pl.session[kind];
      if (!c || c.fr.kind !== 'spin') continue;
      const w = pl.W(c);
      if (kind === 'rover') {
        if (c.lights === false) continue;
        // the Beetle's lamps (layout.json `lights`: the headlamp pair, the searchlights on the roof, the reverse lamps; at the rover's real size): where they are on the model, which way they throw
        const at = (q) => v3.add(w.p, v3.mul(v3.add(v3.add(v3.mul(w.f, q[0]), v3.mul(w.r, q[1])), v3.mul(w.u, q[2])), 0.001)), dir = (a) => v3.norm(v3.add(v3.add(v3.mul(w.f, a[0]), v3.mul(w.r, a[1])), v3.mul(w.u, a[2])));
        out.push({ p: at([3.544, -0.816, 1.679]), d: dir([0.976, -0.035, -0.214]), range: 80, k: 1.1 }, { p: at([3.544, 0.816, 1.679]), d: dir([0.976, 0.035, -0.214]), range: 80, k: 1.1 });
        if (nightAt(c)) out.push({ p: at([1.991, -0.651, 3.424]), d: dir([0.977, -0.082, -0.195]), range: 150, k: 1.2 }, { p: at([1.991, 0.651, 3.424]), d: dir([0.977, 0.082, -0.195]), range: 150, k: 1.2 });
        if (c.roverUtility === 'worklight') out.push({ p: at([-0.07, 0, 3.8]), d: dir([0.939, 0, -0.2]), range: 145, k: 1.35 });
        if ((c.speedRover || 0) < -0.0002) out.push({ p: at([-4.579, 0, 1.71]), d: dir([-0.951, 0, -0.274]), range: 45, k: 0.9 });
      } else if (c.gear) out.push({ p: w.p, d: v3.mul(w.u, -1), range: kind === 'ship' ? 260 : 60, k: 0.9 });
    }
    return out;
  }
  /**
   * A shipyard ship's cockpit round you: from its seat, flying; or, walking its cockpit room (eye: where you
   * stand, m in the rooms' frame), the same cockpit where the seat is, seen from behind it through the canopy.
   */
  function cockpitFor(c, eye = null) {
    if (!c || c.kind !== 'ship') return null;
    if (eye ? !pl.inInterior() || (walk.here.walker.room || {}).id !== interiorLayout(pl.shipType()).spots.seat.room : pl.session.views.ship !== 'bridge' || pl.flying !== 'ship') return null;
    const T = typeOf(c.type);
    if (!T.cockpit || (eye && T.cabin)) return null; // (a built hull's cabin is its cockpit, walked)
    const w = pl.W(c), seat = eye && interiorLayout(T).spots.seat;
    const off = eye ? [seat.x - eye[0], seat.y - eye[1], pl.SEAT_EYE - eye[2]] : null; // the seated eye's place, from yours
    return { mesh: cockpitMesh(T.cockpit), f: w.f, r: w.r, u: w.u, off, L: v3.norm(v3.mul(w.p, -1)), lampK: c.mode === 'docked' || pl.session.inside ? 0.3 : 0.16 }; // the cockpit's own lights, and the hangar's
  }
  /** The ring's rocks to draw, and the ore fragments drifting among them (little rocks of their ore's color). */
  function rocksToDraw() {
    const sc = pl.session.scene, list = pl.session.rocks ? pl.session.rocks.list.slice() : [];
    for (const l of pl.session.loot) {
      if (l.kind !== 'ore') continue;
      const ore = ORES.find((o) => o.id === l.ore) || ORES[0];
      list.push({ p: toWorld(sc, l.fr, l.p), r: 0.0035, seed: strHash(l.id), tint: ore.c });
    }
    return list.length ? list : null;
  }
  /** The craft's own lights, switched on (the ship's and the skiff's; the rover's headlights are on the ground's lamps), as beams for the renderer. */
  function spots() {
    const out = [];
    for (const kind of ['ship', 'skiff']) {
      const c = pl.session[kind];
      if (!c || !c.lights || c.mode === 'docked' && kind === 'skiff' || c.launch) continue;
      const w = pl.W(c), ship = kind === 'ship', lp = ship && typeOf(c.type).lamp;
      // under the nose, a little down (where a hull has its own lamp, there)
      const p = lp ? v3.add(w.p, v3.mul(v3.add(v3.add(v3.mul(w.f, lp[0]), v3.mul(w.r, lp[1])), v3.mul(w.u, lp[2])), 0.001)) : v3.add(w.p, v3.add(v3.mul(w.f, ship ? 0.066 : 0.0035), v3.mul(w.u, ship ? -0.004 : -0.0004)));
      out.push({ p, d: v3.norm(v3.add(w.f, v3.mul(w.u, -0.07))), range: ship ? 950 : 320, k: ship ? 1.25 : 1, inner: 0.16, outer: 0.42 });
    }
    return out;
  }
  function renderOpts(c, cam, ms) {
    const sc = pl.session.scene;
    return {
      scene: sc, sky: pl.session.sky, cam, t: pl.session.t, craft: c, models: ms, casters: ownCasters(ms), pad: c.kind === 'ship' ? c.dock : null, lamps: lamps(), spots: spots(), rocks: rocksToDraw(), cockpit: cockpitFor(c), nightVision: !!pl.session.nv, target: pl.session.target, orbits: pl.showOrbits, scShips: pl.session.scShips,
      vel: c.v, camFrame: c.p, frameToWorld: (d) => dirToWorld(sc, c.fr, d), frameXf: (fr) => ((fr.kind === 'station' ? sc.station : sc.byId[fr.id]) ? { toLocal: (p) => fromWorld(sc, fr, p), toWorld: (q) => toWorld(sc, fr, q) } : null) /* (null: a frame not in this system, as a puff left from the last one) */, beams: pl.session.beams, rounds: [...pl.roundsSeen(), ...pl.probesSeen()], impacts: (pl.session.impacts || []).map((im) => ({ p: toWorld(sc, im.fr, im.p), k: im.k * (1 - (pl.session.t - im.t) / 0.2), shield: im.shield })), booms: pl.session.booms.map((b) => ({ ...b, p: toWorld(sc, b.fr, b.pf), age: pl.session.t - b.t })),
      post: postOpts(c, cam),
    };
  }
  /**
   * The graphics settings the flight renderer applies (src/flight/render-post.js): the effects on or off, for depth of
   * field the chase camera's focus (m: your craft, from the camera), 0 in any other view, and gpu: the worlds drawn on
   * the graphics card (the RENDERER row's GPU, chosen and able to run: the app's gpuDecide).
   */
  function postOpts(c, cam) {
    const chase = !!pl.flying && pl.session[pl.flying] === c && (pl.session.views[pl.flying] === 'chase' || pl.session.views[pl.flying] === 'free'); // (the free camera too: in focus at your craft)
    return { tone: gfx('tone'), grade: gfx('grade'), autoExposure: gfx('autoExposure'), bloom: gfx('bloom') | 0, baked: gfx('bakedLight'), planetshine: gfx('planetshine'), skyLight: gfx('skyLight'), fog: gfx('fog') === 'pixels', shafts: gfx('shafts'), shadows: gfx('shadows'), detail: gfx('detail') === 'high', cloud3d: gfx('clouds3d'), dof: gfx('dof') && chase ? v3.len(v3.sub(pl.W(c).p, cam.p)) * 1000 : 0, gpu: gfxLive.renderer.path === 'gpu', frame: gpuFrameOn(), sea: gpuSeaWanted(gfxLive.renderer), ground: gpuGroundWanted(gfxLive.renderer), crisp: gpuCrispWanted(gfxLive.renderer), seamless: gpuSeamlessWanted(gfxLive.renderer), seabed: gpuSeabedWanted(gfxLive.renderer), fill: gpuFillWanted(gfxLive.renderer), raceFx: gpuFxWanted(gfxLive.renderer) };
  }
  /**
   * The one GPU frame (src/flight/render-post.js: every pass of the card in one frame, nothing read back): with RENDERER on GPU and a
   * real card (a software one, the processor standing in for it, keeps the frame on the processor; ?gpuframe=1 asks for it anyway, for tests).
   */
  function gpuFrameOn() { return gpuFrameWanted(gfxLive.renderer); }
  /** The palette and dither put on the picture by the card, as the app's own pass would (quantOf's), where nothing is to come between: no bloom, FXAA, SSAA, sharpening or motion blur (they come first). */
  function frameQuant() {
    if (gfx('bloom') || gfx('aa') !== 'off' || gfx('sharpen') || gfx('motionBlur')) return null;
    return quantOf();
  }
  /** Your own craft, to cast its shadow on the ground even when it isn't drawn (from its seat). */
  function ownCasters(ms) {
    if (ms && ms.some((m) => m.id === 'ship')) return null;
    const c = pl.session.ship;
    if (!c || c.mode === 'docked' || c.fr.kind === 'station') return null;
    return [{ id: 'ship', mesh: typeOf(c.type).mesh, ...pl.W(c), fit: profile.outfit || {} }];
  }
  /**
   * The windows, while walking: the world outside, from where the ship is. quiet: none of it shows (walk/render.js
   * draws it only where it can be seen), so nothing's drawn, but the storm out there goes on (renderer.stormTick).
   */
  function outside(ctx, eye, R, quiet = false, cover = null) {
    if (!pl.session) return false;
    setGradePlace(pl.flying ? null : walk.place); // (the walk's place, for the color grade where the walk ends its own picture: grade-end.js)
    const st = pl.session.scene.station;
    // (cover: the interior and the hull the walk drew, a canvas of the picture's size with its alpha, src/walk/render.js: laid over the view inside the card's frame, with the picture's own
    // effects after it there as the flight view has them (frameState.fx); true is returned where the card did, else the walk draws it on the canvas itself, as before)
    // (not while spaceView draws on the canvas after the frame: a jump's way in by the old tunnel and the way out of one, which go over the view and under the interior; Continuum's jump is the card's, inside the frame)
    const after = (ro) => (pl.session.ship.mode === 'hyper' || (pl.session.arrivedAt != null && pl.now() - pl.session.arrivedAt < JUMP_OUT)) && !((pl.session.jump || pl.session.arrival) && renderer.jumpReady && renderer.jumpReady(ro));
    const withCover = (ro) => (cover && ro.post && ro.post.frame && !after(ro) ? { ...ro, cover, gradeWalk: pl.flying ? null : walk.place, post: { ...ro.post, quant: frameQuant(), fx: frameState.fx } } : ro);
    // (the view from cam; its options asked for only when it's drawn)
    const show = (cam, opts) => { if (quiet) return renderer.stormTick({ scene: pl.session.scene, cam, t: pl.session.t }); renderer.coverDrawn = false; spaceView(ctx, withCover(opts())); return !!cover && !!renderer.coverDrawn; };
    if (walk.place.startsWith('concourse') && st) {
      // on the concourse: it's set in behind the hangar's back wall, half way up, its x down the station's axis, so the
      // bay gallery's glass looks down the docking bay at the pads all round (concourse m to station m: CONCOURSE_AT)
      const fr = stationFrame(st, pl.session.scene.t), toS = walkInto(fr);
      const q = v3.add(eye, CONCOURSE_AT);
      const cam = { p: v3.add(fr.c, v3.mul(toS(q), 0.001)), f: toS(R.f), r: toS(R.r), u: toS(R.u) };
      return show(cam, () => renderOpts(pl.session.ship, cam, models(null, cam.p)));
    }
    if (walk.place.startsWith('promenade')) {
      // on an aerostat's promenade: out through the glass from the deck's own rim (its ring drawn small, so the eye's
      // put out to the real deck's edge, the same way round), just above the pads
      const sp = spireOf(pl.session.scene);
      if (sp) {
        const w = spireWorld(pl.session.scene, sp), toS = walkInto(w);
        const k = (SPIRE.deck.r + 4) / PROM_RING.ro, q = [eye[0] * k, eye[1] * k, SPIRE.pad.top + 16 + eye[2]];
        const cam = { p: v3.add(w.p, v3.mul(toS(q), 0.001)), f: toS(R.f), r: toS(R.r), u: toS(R.u) };
        return show(cam, () => renderOpts(pl.session.ship, cam, models(null, cam.p)));
      }
    }
    if (walk.place.startsWith('moonpool')) {
      // in the moon pool concourse: out through its windows and up through the well to the real station (the concourse drawn small:
      // its eye put out to the station's size, the same way round), at the waterline deck
      const ob = pl.oceanHere();
      if (ob) {
        const body = pl.session.scene.byId[ob.bodyId], bf = fromBody(body, ob.f), br = fromBody(body, ob.r), bu = fromBody(body, ob.u);
        const k = 3.4, q = [eye[0] * k, eye[1] * k, -13 + eye[2]];
        const P0 = v3.add(body.c, v3.mul(fromBody(body, ob.nb), body.R + ob.h)), toW = (d) => v3.add(v3.add(v3.mul(bf, d[0]), v3.mul(br, d[1])), v3.mul(bu, d[2]));
        const cam = { p: v3.add(P0, v3.mul(toW(q), 0.001)), f: toW(R.f), r: toW(R.r), u: toW(R.u) };
        return show(cam, () => renderOpts(pl.session.ship, cam, models(null, cam.p)));
      }
    }
    if (walk.place.startsWith('keel')) {
      // in the carrier's Keel Gallery: out through its glass from under the deck (the gallery drawn small: the eye's put
      // out to the real one's size, the same way round), the storm deck below
      const sp = aerostatById(pl.session.scene, pl.session.ship.spireId);
      if (sp) {
        const w = spireWorld(pl.session.scene, sp), toS = walkInto(w);
        const K = CARRIER.keel, k = (K.x1 - K.x0) / 2 / 30, q = [eye[0] * k, eye[1] * k, K.z0 + 4 + eye[2]];
        const cam = { p: v3.add(w.p, v3.mul(toS(q), 0.001)), f: toS(R.f), r: toS(R.r), u: toS(R.u) };
        return show(cam, () => renderOpts(pl.session.ship, cam, models(null, cam.p)));
      }
    }
    const s = pl.W(pl.session.ship);
    const toW = (d) => v3.add(v3.add(v3.mul(s.f, d[0]), v3.mul(s.r, d[1])), v3.mul(s.u, d[2]));
    const cam = { p: v3.add(s.p, v3.mul(toW(eye), 0.001)), f: toW(R.f), r: toW(R.r), u: toW(R.u) };
    return show(cam, () => ({ ...renderOpts(pl.session.ship, cam, models(pl.session.ship, cam.p)), cockpit: cockpitFor(pl.session.ship, eye) }));
  }
  outside.unseen = (eye, R) => outside(null, eye, R, true);
  setGradePlaceSource(() => walk.place); // (the walk's place, for the color grade where the walk ends its own picture (no glass in view): grade-end.js)
  outside.cover = true; // (it takes a cover, the walk's interior to lie over the view inside the card's frame: src/walk/render.js)
  /** Where a station's concourse sits in it (m, station frame, from the concourse's own origin): its bay gallery's glass (x 68) just behind the hangar's back wall, half way up. */
  const CONCOURSE_AT = [STATION.hangar.x[0] - 69, -3, -40];
  /** A scene with nothing in it, for the trip's middle (kept per live scene): the renderer draws the ship or cockpit and the card the trip's sky. */
  function voidOf(sc) {
    if (pl.session.voidScene && pl.session.voidScene.of === sc) return pl.session.voidScene.s;
    const s = { sys: sc.sys, seed: sc.seed, mt: sc.mt, t: sc.t, texSeed: sc.texSeed, bodies: [], byId: {}, station: null, stations: [], bases: [], star: null, wlead: sc.wlead, signals: [] };
    pl.session.voidScene = { of: sc, s };
    return s;
  }
  /** How long the system takes to streak away into a jump, and to streak back into view out of one (s). */
  const JUMP_IN = 1.3, JUMP_OUT = 1.6;
  /**
   * Space, from a camera, and a jump's transitions: going in, the system you're leaving streaks past you (a zoom blur
   * growing) as the tunnel comes up over it; coming out, the new system starts streaked and bright and draws in and
   * settles.
   */
  function spaceView(ctx, opts) {
    const sh = pl.session.ship, ease = (x) => x * x * (3 - 2 * x);
    // Continuum's jump on the card (gpu-jump-draw.js): the system left fading out as the real stars stream past and move to where they
    // sit seen from the destination, the new system fading in at the switch; no cut either end. The processor keeps the old tunnel below.
    const jv = (pl.session.jump || pl.session.arrival) && renderer.jumpReady && renderer.jumpReady(opts) ? jumpView(pl.session) : null;
    if (jv) {
      if (!pl.session.jumpField && pl.session.jump) pl.session.jumpField = emptyField(pl.session.seed, data.space, pl.session.scene.sys, getSystem(pl.session.seed, pl.session.jump.toSystemId, data.space));
      if (pl.session.jumpSceneK != null) jv.sceneK = pl.session.jumpSceneK; // (the screenshots' no-cut check: the raster's sky or the card's alone)
      const o2 = { ...opts, glareK: jv.sceneK, jump: { jv, field: pl.session.jumpField, tint: tintOf(data.space, jv.toCls), dust: pl.session.jumpDust || 0 } };
      if (pl.session.jump && pl.session.views[pl.flying] === 'chase') o2.cam = jumpShakeCam(pl.session, opts.cam, pl.W(pl.session.ship).p); // (the chase camera shaken by the trip's turbulence: continuum.js)
      if (jv.sceneK <= 0.002) Object.assign(o2, { scene: voidOf(pl.session.scene), sky: null, models: (opts.models || []).filter((m) => m.id === 'ship'), orbits: false, rocks: [], spots: [], scShips: [], beams: [], rounds: [], booms: [], impacts: [], casters: null }); // (deep in the trip: no system drawn, only your ship or cockpit)
      return renderer.render(ctx, o2);
    }
    if (sh.mode === 'hyper') {
      const k = Math.min(1, (sh.hyperT || 0) / JUMP_IN);
      if (k >= 1) return drawHyperspace(ctx, { tunnelColor: pl.tunnelColor() }, pl.session.t);
      renderer.render(ctx, opts);
      zoomBlur(ctx, ease(k));
      ctx.save(); ctx.globalAlpha = ease(Math.max(0, (k - 0.35) / 0.65)); drawHyperspace(ctx, { tunnelColor: pl.tunnelColor() }, pl.session.t); ctx.restore();
      return;
    }
    renderer.render(ctx, sh.gust && sh.gust.k > 0.005 ? { ...opts, cam: gustShakeCam(opts.cam, sh.gust.k, pl.session.t || 0) } : opts); // (a giant's gusts shake the view: giant-gusts.js)
    const a = pl.session.arrivedAt != null ? 1 - (pl.now() - pl.session.arrivedAt) / JUMP_OUT : 0;
    if (a > 0) {
      zoomBlur(ctx, ease(a));
      ctx.save(); ctx.globalAlpha = Math.max(0, a - 0.55) * 1.6; drawHyperspace(ctx, { tunnelColor: pl.tunnelColor() }, pl.session.t); ctx.restore(); // the tunnel's last of it
    }
  }

  /** A world point moved along its radial to the ground there (relief), for what the glass HUD marks: markPos puts a waypoint at the world's radius, the ground can be a kilometer under or over it. */
  function groundPointOf(body, p) {
    const n = v3.norm(v3.sub(p, body.c));
    return v3.add(body.c, v3.mul(n, body.R + relief(body, toBody(body, n))));
  }
  /** The Beetle as the landed prompts need it: { bay (the ship carries one), out, why (it cannot go out, or null), recall (the parked one can be called), text (where it is, for the idle hint) }. */
  function beetleState() {
    const bay = pl.survey() || !!pl.shipType().roverAt, r = pl.session.rover;
    if (!bay) return null;
    return { bay, out: !!r, why: r ? null : deployWhy(profile) || pl.roverBlocked(), recall: !!r && !recallWhy(pl.session, pl.W), text: r ? `BEETLE ${fmtDist(v3.len(v3.sub(pl.W(r).p, pl.W(pl.session.ship).p)))}` : null };
  }
  return { camera, camera0, flightLag, models, renderOpts, postOpts, gpuFrameOn, frameQuant, outside, spaceView, groundPointOf, beetleState, cardRear, roverHud };
}
