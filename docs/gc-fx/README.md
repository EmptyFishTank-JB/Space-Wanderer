# The gravity drive engaging and dropping out, seen from outside (2027-01-02)

The owner: "I want the gravity cruise engaging to be visible like the boosters glowing and then extinguishing or something that would realistically happen."

Gravitational cruise (GC) is a field drive, not thrust. So what shows is the handover from one to the other: the engines work hard while the field builds, then they go out and the field carries the ship.

## What happens (card only)

`src/flight/gc-fx.js` (pure, `tests/gc-fx.test.mjs`) keeps one small record per craft (by its model's id) and turns the craft's drive state into a look each frame (`m.gc`). The card reads it in four places. The processor draws what it drew before.

- **The charge (the 4 s `CHARGE_S`):** the engines spool up. The plumes lengthen past full burn and whiten (`render.js plumes()`), the trail takes the boost's hot glow for the last part of the charge (`engine-trail.js boostOf`), and the nozzles go white-hot (the model shader's `thrust`). A faint blue-white shimmer grows on the hull's edges: the field shell, a rim light (1 - |n . eye|, cubed) that slowly shimmers (`gpu-models-glsl.js vGc`). A deep hum climbs under the charge whine (`flightsound.js gcNow`, the `field` layer), and the engine note rises with it.
- **The engage:** a bright flash at each nozzle: a white-hot core and a wide blue halo, gone in about half a second (`render.js gcNozzles`). Then the engines cut. The plumes shrink back into the nozzles and gutter out in 0.45 s. The nozzles cool from white-blue through white, orange and orange-red to a dull red, dimming faster than they redden (a blackbody's run), and are dark by about 7 s. That is a disc at each nozzle's mouth, whatever the hull, plus the nozzle faces themselves on the card. The trail is no longer fed, so it is left behind where the ship was. The field shell flares once (1.0, decaying over 0.4 s) and settles to a faint steady shimmer (0.14) for as long as the cruise lasts. The existing speed effects (the streaks of dust) take over from there. In the seat: a deep thump with a rising shimmer as the engines' last roar cuts off (`gcEngage`).
- **The drop:** the field collapses with a ripple, a bright band that runs down the hull from nose to tail in 0.8 s (the band in the model shader, placed by the hull's length). The engines relight in stutters: out at the drop, three short catches at about 0.12 s, 0.23 s and 0.34 s, each with a small flash at the nozzles, then a steady burn from 0.5 s. Each catch is a cough in the audio (`gcCatch`, `gcLit`), under the field's falling sweep (`gcCollapse`) and the existing drop thump. Each craft's timing is stretched a little by its id, so a fleet doesn't catch in step. Dropping into the glide down to a world, the field collapses but the engines stay off.
- **A cancelled charge** dies away over about a third of a second. **Into GC any other way** (out of hyperspace, or a craft first seen already in cruise) there is no flash and no hot nozzles, only the steady shimmer.
- **NPC ships:** the station's traffic (`traffic.js`) charging at its drop point and going away gets the same charge, engage and cooling. Its nozzles go dark in cruise, though its away phase says thrust 1. A ship dropping in from GC on its approach gets the ripple and the relight. The cost per ship is a few numbers a frame and one branch in the model shader.

## The hooks (all small)

| File | What |
|---|---|
| `src/flight/gc-fx.js` (new) | the state machine, the looks, the heat color ramp, the relight's catches |
| `src/ui/pilot/view.js` | the pilot's ship and the traffic tagged with their drive state (`gcs`, `gcLen`); `gcFx.dress(models, t, tier)` before the list is returned; `gcFxOf()` for the shot tool |
| `src/flight/render.js` | `plumes()`: the burn from the look (`gcBurn`) when the card draws; `gcNozzles` (the flash and the cooling glow) |
| `src/flight/render.js` overlays | the card's full-screen engage and drop whiteout (the seat's `c.flash` tint) damped to a quarter while the pilot's own ship is seen from outside mid-engage or mid-drop, so the nozzles' flash shows (the seat keeps it whole) |
| `src/flight/engine-trail.js` | `boostOf`: one line, the look's `boost` |
| `src/flight/gpu-models.js` | `IT` 12 to 13: texel 12 is the field, the ripple, the heat and the hull's length; `thrust` from the look (`gcThrust`) |
| `src/flight/gpu-models-glsl.js` | the VS reads texel 12 into `vGc` (field rim and shimmer, ripple band, nozzle heat); the FS adds it after the lamps' emissive step |
| `src/models/glb/view.js` | the glb child instance copies the four numbers |
| `src/audio/flightsound.js` | the `field` hum layer, the engines spooled and cut (`gcNow`, through `guard.js setTarget`), four one-shots |
| `src/dev/audio-catalog.js` | the four one-shots listed |

Nothing in `render-post.js` or `gpu-fx*` (the effect and planet compositing and the air fog there are claude/wip-air-occlusion's). There are no readbacks, no new passes and no new buffers: the instance record grew by one texel (about 8% of a small table), and the plumes' discs are the particle list's as before.

## The graphics presets

The tier is the preset's BLOOM (LOW 0, MEDIUM 1, HIGH and ULTRA 2), as `renderOpts` already carries. On LOW the engines' part stays (the spool, the flash, the cut, the cooling nozzles, the relight), but there is no field shell and no ripple. From MEDIUM up, everything is on. The effect has no setting of its own.

## Pictures

`node tools/gc-shots.mjs [--realgpu] [--out docs/gc-fx/shots] [--only space,planet,station,npc] [--system mw1:0.-1.-1.4]`: Pell 2621 (the drum shots' system, which has a station), the game held still and stepped at 30 steps a second with a frame drawn after each.

- `space`: the survey ship in open space. Normal flight, the charge at 1, 2.5 and 3.9 s, the engage at +0.03 s (flash), +0.23 s, +0.6 s, +1.6 s and +3.6 s. Chase and side strips.
- `planet`: the same, 2,500 km over the system's largest world.
- `station`: in cruise by the station, then the drop, stepped a thirtieth of a second at a time: pictures at the ripple's start, at each of the relight's three catches and between two, and at +1.6 s.
- `npc`: a station ship charging at its drop point and engaging, from beside it (`npc-side-strip.png`), and one dropping in from GC on its approach (`npcdrop-side-strip.png`). The board's clock is moved on (`session.mt0`) until one is there.

On SwiftShader (2027-01-02): every scenario ran with no readbacks and no shader errors. The engage reads in the side strip as the spool, the nozzle flash with the hot trail, the plumes going out and the trail left behind, then white-hot, orange and dim nozzles. The field rim shows as a blue-white sheen on the hull's edges late in the charge and in the drop's ripple. Frame times there are software numbers (53 ms median in cruise, open space), not the game's.

`run.json` has the looks at each picture, the frame times (in cruise, and in normal flight by the station) and the readbacks.
