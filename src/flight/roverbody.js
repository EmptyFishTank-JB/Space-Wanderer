// What the Trailglass Beetle's model needs of the rover's state each frame (the card's draw: src/vehicles/trailglass-draw.js): the rig's state (doors, steps, kneeling, the steering,
// each wheel's travel), the lamp mask (headlights, brakes, reverse, signals blinking, the cabin air lamps...), and where the eye is. Pure.
import { restState, switchMask } from '../vehicles/trailglass.js';
import { lockPose, lockLamps, newLock } from './roverlock.js';

/** The game's wheel order (beetle-suspension.js: rear port, rear starboard, middle..., front...) as the rig's stations (front port, front starboard, middle..., rear...). */
export const STATION_OF = [4, 5, 2, 3, 0, 1];
/**
 * The model state of a rover craft: { st (the rig's, rebuilt only when it changed: `stamp` moves), mask (the lamps), drop (m), eye ('cab' when the camera is in it) }.
 * c: the rover craft; t: the clock (s, for the signals' blink); opts.eye: where the camera is ('cab' or null); opts.night: the lamps wanted for the dark.
 */
export function btOf(c, t = 0, opts = {}) {
  const L = c.lock || (c.lock = newLock()), st = c.btState || (c.btState = restState());
  const pose = lockPose(L), travel = c.wheelTravel || [0, 0, 0, 0, 0, 0];
  const before = JSON.stringify([st.door_port, st.door_stbd, st.steps_port, st.steps_stbd, st.steer, st.travel, st.drop]);
  Object.assign(st, pose);
  st.steer = c.wheelSteer || 0;
  for (let i = 0; i < 6; i++) st.travel[STATION_OF[i]] = travel[i] || 0;
  // (anything else a control moves: the hatch and the lids stay as the cabin's own doing sets them: c.cabin)
  const cab = c.cabinOpen || {};
  st.hatch = cab.hatch || 0; st.lid = cab.lid || 0; st.board = cab.board || 0; st.flaps = cab.flaps || 0;
  const after = JSON.stringify([st.door_port, st.door_stbd, st.steps_port, st.steps_stbd, st.steer, st.travel, st.drop]);
  if (before !== after) c.btStamp = (c.btStamp || 0) + 1;
  const speed = c.speedRover || 0, lights = c.lights !== false, steer = c.wheelSteer || 0, blink = Math.sin(t * 10) > 0;
  const braking = !!c.handbrake || (c.btPrev != null && Math.abs(speed) < Math.abs(c.btPrev) - 1e-6 && Math.abs(speed) > 1e-5);
  c.btPrev = speed;
  const lamps = lockLamps(L);
  const mask = switchMask({
    headlights: lights, marker_lights: lights, amber_lights: lights, cabin_lights: lights && (opts.eye === 'cab' || L.phase !== 'idle'),
    brake_lights: braking, reverse_lights: speed < -0.0002, thrusters: !!c.jetOn,
    turn_port: Math.abs(speed) > 1e-4 && steer < -0.12 && blink, turn_stbd: Math.abs(speed) > 1e-4 && steer > 0.12 && blink,
    cabin_green: lamps.cabin_green, cabin_red: lamps.cabin_red, searchlights: lights && opts.night === true,
  });
  return { st, stamp: c.btStamp || 0, mask, drop: st.drop, eye: opts.eye || null };
}
