# Decisions

A log of design and engineering decisions: what was decided, why, and what was rejected. This covers what the owner decided and
what Claude decided on review suggestions (the reviews in `claude_review/`, written to
[`claude_review/REVIEW_TEMPLATE.md`](../claude_review/REVIEW_TEMPLATE.md)). Its purpose is to stop the same question from being
argued again later. The newest entries are at the top. Each entry gives the date, the decision, the reason, and its source (the
owner, a review file, or Claude).

To overturn a decision, add a new entry that names the old one. Never edit an old entry.

Reviews are listed with each one's outcome: **accepted** (done, or planned with a TODO entry), **rejected** (with the reason) or
**deferred** (with what it waits on).

---

## 2026-12-20

- **Reviews: dated Markdown files, Claude implements.** Codex, Grok and Gemini read the code and write findings to
  `claude_review/` in the template's format. Only Claude edits code that affects the game, and Claude records the outcome of each
  suggestion here. *Source: the owner.*
- **A "golden" end-to-end run, after the rover is done.** A scripted test and frame-time check would cover: drop out of
  supercruise, land, deploy the Trailglass Beetle with a module, mark a spot (waypoints), and return to the ship. It waits until
  the owner finishes the Beetle and its survey module. *Source: the owner, from a Gemini suggestion.*
- **Rejected from the same Gemini notes:**
  - "a fixed-camera / room-switching loop" (the game has free cameras: bridge, chase, free);
  - planets named Kelvaris and Nyxar (not in the game);
  - "isolate the render stages" (already done: one GPU frame, separate measured passes, a HUD layer, one palette/dither pass at a
    locked resolution).
  *Source: Claude.*
- **Model quality bar: the hover racers.** New models aim for an exterior of about 15,000–25,000 triangles up close and about
  3,000 at mid range, with full cockpits where a vehicle has one, moving parts with pivots, player paint and light slots, and
  textures. The retro look comes from rendering (320 x 180, palette, dither), never from simpler models. Models follow the
  concept art in `assets/concepts/`. *Source: the owner.*
- **No visible LOD popping.** Detail levels switch only when a model is small on screen, measured at the actual render scale and
  with hysteresis. A switch is a dithered crossfade, and texture detail fades out by mip, never at a hard distance. *Source: the
  owner.*
- **Drum hangar: all 8 faces are working docks.** No pads are permanently taken. Visiting ships come and go, and the player
  queues when no fitting pad is free. *Source: the owner.*
- **Drum station redesign (direction, not yet built):**
  - **Shape:** a cube whose axial length equals the face width, with the 4 axial edges chamfered into a regular octagon. The
    rim edges are then chamfered with a setback, into both faces, of half the edge's span.
  - **Pads:** wider, at a 3:4 width-to-length ratio, and clear of obstacles.
  - **Hangar bays:** the space between the inner and outer hulls holds hangar bays that pads lower ships into.
  *Source: the owner.*
- **The Trailglass Beetle is modeled in the owner's Blender session.** Claude wires it in when it is done and does not model it.
  *Source: the owner.*
- **Drum station redesign: built (drum2).** The owner approved the shape and said "build the drum. Add the lane lighting that the old
  drum has as well." What was built, with the numbers chosen:
  - **Shape:** a cube 1800 m on a side (the length grew from 1100 to 1800 to equal the width), the four long edges chamfered to a
    regular octagon (apothem 900, side 745.6), every rim edge chamfered back half a side, 372.8 m, into both faces (end plates of
    apothem 527.2). The slot moved out to x = +900, the tunnel stays 150 m. The collision volume is that convex solid (`hullDepth`).
    `STATION.R` is now the corners' radius, 974 m. What the other station types build round the drum moved back 350 m with its rear
    face, and the reach of four kinds grew by as much (`EXTRAS_DX`).
  - **Hangar: lengthened.** It keeps its apothem 330 but runs 1510 m (x from -760 to the tunnel's end at 750, was 880 m), because the
    pads at 3:4 and the gaps for gantries between them want the room, and the front 670 m stay clear for the way in. Still 5 pads a
    face (40): L at x = -620, M at -420 and -250, S at -90 and 60.
  - **Pads: 3:4, width grown, length kept:** L 170 x 127.5, M 80 x 60, S 40 x 30. A ship of up to 56 m across now fits an M pad (was 46).
    Nothing stands over a pad or in the column above it (a test reads the built hangar); gantry arches and ribs stand in the gaps.
  - **Bays:** each pad is a lift over a bay 36, 48 or 66 m deep (S, M, L; the platform travels 4 m less) between the hangar wall and the
    outer hull. Docking takes the ship down in 11 s (hatch 2.5 s, platform 6 s, hatch 2.5 s); launching plays it backward; the launch button
    again skips it; `profile.padLift = false` skips it always. Collisions are off while it runs. The board's ships lower and rise too.
    The rest of the 570 m ring (corridors, tanks, the utilities spine) is modeled in the Blender source for the cutaway and is not
    in the game's meshes (nothing in the game can see it).
  - **Lights:** everything the old drum lit is kept (slot lamps, tunnel run, 12 approach rings, beacons, pad lights, hangar wall rings),
    placed for the new geometry and drawn from the landmarks in code; new guidance lanes in the hangar (subtle, cyan, the run pattern)
    and the status post at each pad (free, assigned, taken, from the pad board); lanes for traffic as polylines (`drumLanes()`).
  - **Model:** hull 33.5k / 10.3k / 0.7k triangles, hangar 32k, bays 2.0k to 4.5k, baked with AO through the hd pipeline (which gained
    32-bit indices for a LOD of over 65,535 vertices). The card draws the hull by LOD at 90 px and 16 px (crossfaded) and the hangar only
    within 7 km and in front of the slot or inside; the processor draws the hand-coded chamfered cube.
  *Source: the owner, built by Claude.*

## 2026-12-20: the clouds, polished (genus shapes, the ground's shade, speed)
- **Own noise for the genera.** `wxN` is a hash on the lattice; the library's table noise (`c3n3`) stays for the old deck (`?cloudlayers=low` must stay exact) and the broad weather fields (so the places of the first gallery are the same places).
- **The ground's shade is the card's, and the sea's function.** One function `c3SunLitG` (seven columns along the sun's ray; thin ice at a quarter of its depth) serves the sea's nodes and a new small R8 texture the ground reads as `uCloud`; the processor's 48 x 27 field is kept only as the fallback (`?cloudshadow=0`, the old deck, the sheet). It is on where the card's effects are (`raceFx`), as the old field was: on a software card pictures need `?gpufx=1`.
- **Speed over the extra approaches.** Taps reuse the cover, LOW takes one tap and a smaller budget and 90 km, longer broad-field reuse. Not built: occupancy texture, quarter size, reprojection (jitter and ghosting on fast turns would show at 320 x 180). The targets are met at 50 and 10 km, missed by 5 to 10% (LOW) among clouds and on the ground. The target is a flat desktop game at 60 fps on a desktop GPU (the user dropped VR); the software card's numbers are relative only.
- **The cockpit's fog** is a veil pass after the models' pass (pixels within 8 m, toward the cloud behind, up to 60%), HUD untouched.
- **A nimbostratus's top is over the ground**, not the sea.
  *Source: the owner's request, built by Claude.*
