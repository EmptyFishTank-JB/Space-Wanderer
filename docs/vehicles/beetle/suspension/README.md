# The Trailglass Beetle's ride

The body sits on all six wheels, with spring bounce and sway (`src/flight/beetle-ride.js`; `craft.js drive` calls it every step).

## How it works

1. **The ground under each tire.** Six heights: `relief()` under each wheel, plus the rock facets under it (`rockdrive.js rockPose`).
2. **Plane fit.** Least squares through the six, within the suspension's travel (droop 0.25 m, bump 0.25 m in front and 0.36 m behind). A wheel past its travel weighs much more at the limit, and the plane is never left so low that a tire sinks past its bump stop.
3. **Springs.** The body's height, pitch and roll are damped springs toward that plane. The dampers act against the ground's own motion, so a steady slope adds no lag. The rover's own acceleration leans the body: squat, dive, roll out of a turn.
4. **Wheels.** Each wheel's travel is the gap between its ground and the body, clamped to the limits. A wheel thrown to its bump stop pushes the body (heave, pitch and roll by where the wheel is).
5. **Hops.** In the air the wheels hang and the body keeps the thrusters' attitude control. At touchdown it carries on down at 80% of its sink speed and bounces.
6. **Cameras.** The cab camera rides the body with 35% of the quick motion taken out. The chase camera follows the ground's pose, eased over 0.25 s, with none of the bounce.

The 34° slope limit reads the fitted ground, not the body.

## Tuning (`RIDE` in `beetle-ride.js`)

| | value |
|---|---|
| Heave | 1.4 Hz, 0.45 of critical damping |
| Pitch | 1.3 Hz, 0.5 |
| Roll | 1.5 Hz, 0.5 |
| Squat and dive | 0.0045 rad per m/s² (at most 14 m/s²: 3.6°) |
| Roll in a turn | 0.005 rad per m/s² (at most 10 m/s²: 2.9°) |
| Bump stop | gives back 20% of the closing speed |
| Touchdown | carries 80% of the sink speed |
| Integrator | semi-implicit Euler in 1/240 s steps, a frame cut at 0.1 s |
| Cab head | takes out 35% of the quick motion |

## Pictures

`node tools/beetle-ride-shots.mjs` (the Moon, SwiftShader; the game's frames are held and the rover is stepped at exactly 1/60 s):

- `slope.png`: on a slope, from behind, from the side and close on the tires.
- `rock.png`: a rock under the front starboard wheel.
- `dive-squat.png`: braking and pulling away.
- `turn-roll.png`: rolling outward in turns.
- `settle.png`: the bounce after coming down from 0.9 m.

## Cost

On the development machine (no real card): the whole rover step, rocks included, is 0.3 to 0.6 ms; the springs are about 5 µs of it and the six ground samples about 35 µs. The card's rig is rebuilt when a wheel moves (about 0.08 ms) and no polygon is remade.

## Tests

`tests/beetle-ride.test.mjs`.
