# Lantern Crown Station proposal

Open **Ship Editor → Open proposal → Lantern Crown Station** to inspect the
walkable public deck and its connected lower service deck. The editor imports
`geometry.json`, `materials.json`, and `actions.json`, then adds visible fixture
and control placeholders from `demo.js`.

## Fit with the game

The public deck retains the live concourse layout from
`src/walk/concourse.js:concourseLayout`:

- `dock-gate` maps to `cc_gate`; `atrium` maps to `cc_hall`.
- `contracts`, `infirmary`, `outfitter`, `market`, `bar`, `lounge`, `gallery`,
  and `staff-lock` map to the existing `cc_*` rooms in `bindings.json`.
- Public rooms remain in the existing 0–68 by −11–15 coordinate footprint.
  Their floor and ceiling match the game's 0–4.2 concourse deck; the atrium
  fixtures and station shell should not change its walk bounds, doors, NPC
  anchors, or hangar-window placement.
- The shuttle entry and bio-center are proposed additions in spare edge space.
  The existing game has no matching destination or service for them yet.

The service deck sits below the public floor and uses room portals and ladder
wells for access. It contains station authority and a brig, customs, an
electrical substation, HVAC, plumbing and water reclamation, the Back Current,
a freight exchange, a restricted service trunk, and shipyard controls. The
larger station silhouette and exterior modules are described in `station.json`;
the illustrated concept is [station-overview.svg](./station-overview.svg).
`bindings.json` maps the existing game rooms and future mission routes.

## What the editor shows

The editor proposal includes modeled room volumes, doors, service shafts,
fixture placeholders, and interaction points with station action IDs. It is a
layout and integration handoff. The live game does not yet implement the new
services, station access, facility state, NPCs, security behavior, or missions.
Those systems need a game-side station adapter. The action descriptions identify
the intended hooks without claiming the editor preview changes the game's
mission state.

The orbital station silhouette is an illustrated concept and design
specification, not yet a separate 3D exterior asset. The public-deck editor
view is a cutaway interior layout.
