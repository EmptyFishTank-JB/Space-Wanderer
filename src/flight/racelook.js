// The speeder's look-around: the right stick (or the right mouse button held and moved) swings the camera round the speeder, by
// position (how far the stick is pushed is how far the camera goes), smoothed, and springs back to behind when it is let go.
// Chase and close views: the camera orbits the speeder, up to 150 degrees either way (a glance at the rival behind), and its height
// moves from 15 degrees under the usual to 35 over. The hood view turns the head instead, within a smaller range. R3 held
// is an instant look-behind. All pure: no DOM. The orbit itself is applied by RaceSession.view() on top of the speed effects.
const D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** The limits and the smoothing. Angles in degrees here; the state is in radians. */
export const LOOK = {
  dead: 0.1, // radial dead zone of the stick (on top of the pad's own), the rest rescaled to 0..1
  chase: { yaw: 150, low: -15, high: 35 }, // camera orbit: either way, and its height offset (camera elevation) under and over the usual
  hood: { yaw: 100, up: 25, down: 20 }, // the head: either way, up, down
  behind: 180, // R3 held: the chase camera straight in front looking back (the hood's head goes to its own limit)
  tauFollow: 0.07, // s: how fast it goes where the stick says
  tauRelease: 0.12, // s: how fast it comes back when let go (about 95% home in 0.36 s)
  offFrom: 15, offTo: 90, // degrees: the speed effects start to ease at this much off the line, fully eased from this
};

/** A stick through the dead zone (radial, rescaled) and the inverts: { x, y } in -1..1 (y positive: pushed down). */
export function stickLook(x, y, o = {}) {
  const dead = o.dead ?? LOOK.dead, m = Math.hypot(x, y);
  if (m <= dead) return { x: 0, y: 0 };
  const k = Math.min(1, (m - dead) / (1 - dead)) / m;
  return { x: x * k * (o.invertX ? -1 : 1), y: y * k * (o.invertY ? -1 : 1) };
}

/** The state: yaw and pitch (radians; the chase's orbit and the camera's height, or the head's turn and tilt), and the target. */
export const newLook = () => ({ yaw: 0, pitch: 0, tyaw: 0, tpitch: 0, side: 1 });

/** Where the stick (and R3) want the view, in radians: { yaw, pitch }. Chase: pitch is the camera's elevation offset (down on the stick raises it). Hood: pitch is the head's (up on the stick looks up). */
export function lookTarget(view, st, behind = false, side = 1) {
  const x = clamp(st.x, -1, 1), y = clamp(st.y, -1, 1);
  if (view === 'hood' || view === 'cockpit') { // (the cockpit view turns the head too, within the hood's range)
    const H = LOOK.hood;
    return { yaw: (behind ? side * H.yaw : x * H.yaw) * D2R, pitch: (y < 0 ? -y * H.up : -y * H.down) * D2R };
  }
  const C = LOOK.chase;
  return { yaw: (behind ? side * LOOK.behind : x * C.yaw) * D2R, pitch: (y > 0 ? y * C.high : -y * C.low) * D2R };
}

/**
 * One frame, whatever its length: eased toward the target (exponential, so 30 and 144 frames a second go the same way). st: { x, y }
 * from stickLook (or zeros), behind: R3 held. Returns the state.
 */
export function stepLook(look, dt, st = { x: 0, y: 0 }, behind = false, view = 'chase') {
  dt = clamp(dt, 0, 0.1);
  if (Math.abs(st.x) > 0.2) look.side = st.x < 0 ? -1 : 1; // (behind goes round the side the camera is already on)
  else if (Math.abs(look.yaw) > 0.3) look.side = look.yaw < 0 ? -1 : 1;
  const t = lookTarget(view, st, behind, look.side);
  look.tyaw = t.yaw; look.tpitch = t.pitch;
  const home = Math.abs(t.yaw) < 1e-6 && Math.abs(t.pitch) < 1e-6; // (let go: the spring back)
  const k = 1 - Math.exp(-dt / (home ? LOOK.tauRelease : LOOK.tauFollow));
  look.yaw += (t.yaw - look.yaw) * k; look.pitch += (t.pitch - look.pitch) * k;
  if (home && Math.abs(look.yaw) < 1e-4 && Math.abs(look.pitch) < 1e-4) { look.yaw = 0; look.pitch = 0; }
  return look;
}

/** How far off the line the view is, 0..1 (0 within 15 degrees, 1 from 90): what the speed effects ease by. */
export const offAxis = (look) => { const a = Math.abs(look.yaw) / D2R, s = clamp((a - LOOK.offFrom) / (LOOK.offTo - LOOK.offFrom), 0, 1); return s * s * (3 - 2 * s); };
