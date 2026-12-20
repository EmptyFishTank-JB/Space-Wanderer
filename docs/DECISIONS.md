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
