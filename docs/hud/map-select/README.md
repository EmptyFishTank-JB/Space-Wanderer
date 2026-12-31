# The system map's selector at the middle, and target ahead from the reticle

The owner, 2026-12-31, playing on the RTX with a controller:

1. "System map: lock the round morphing selector to the center of the screen like how it behaves on the galaxy map. Same thing for
   when in planet zoom view."
2. "The selection of things like this also needs to be from the center dot. It is hard to target things because the targeting doesn't
   follow the dot and is more towards the nose of the ship."

## 1. The selector locked at the middle

**Before.** The 3D orrery and a world's view already held the selector at the middle while the view moved, but on the chart (the map's
first view) and the flat orrery the left stick moved the selector about the screen, and in every view a pick stepped to by the D-pad
or a bumper (or clicked) brought the selector out to wherever that pick was drawn, and it stayed there.

**Now** (`src/flight/mapsight.js`, used by `mapCursor` in `src/ui/pilot/galaxy-map.js`): every view but a port's own (which has nothing
to pick) locks it (`lockedView` in `src/ui/pilot/system-map.js`).

- The selector is drawn at the view's middle (`orreryCenter`), a ring over nothing; over something it splits into the four corner
  brackets round it. It snaps from up to `SIGHT_SNAP` = 10 px off (a big thing from its size and 6 px), as the galaxy map's sight snaps
  to a star's foot (`MAP_PICK_R`, 12 px).
- The sticks move the view under it: on the chart and the flat orrery either stick, `Shift` and the arrows, or a drag (`chartStep`;
  the drag now sets `panAt`, as the 3D orrery's did, so the selector picks what passes under it). The 3D orrery and a world's view
  move as they did.
- What comes under the middle while the view is moved, and for a quarter second after, is picked (`lockedSight`).
- Let the stick go on something and the view glides it right under the middle (`glideToMiddle` for the chart and the flat orrery,
  their `scroll` and `panY`; the 3D orrery follows its pick, `panel.follow`; a world's view frames its pick itself, `frameStep`).
- A pick made some other way (a step by the D-pad, the bumpers or the arrows, a click, a bookmark, the map opening on its pick) is held
  while the view brings it to the middle; the selector is a ring at the middle until the pick arrives, then morphs round it. Nothing
  it passes over on the way is picked.
- The mouse: a click still picks what's under the pointer (and again, targets it), and the view then recenters on it; the wheel zooms
  about the pointer as before.

**Measured** (`node tools/map-select-shots.mjs`, Sol, a faked standard pad, SwiftShader; the selector's offset from the middle in
px of the 320 x 180 UI; "before" is main at 503f3c3c served with `--root`):

| shot | before (dx, dy) | after (dx, dy) |
| --- | --- | --- |
| chart, opened | -78, -39 | 0, 0 |
| chart, left stick 0.7 s, let go | 21.4, -0.4 | 0, 0 |
| chart, two D-pad steps (Venus), at rest | 16, -39 | 0, 0 |
| orrery, opened | -2, 5 | 0, 0 |
| orrery, left stick 0.7 s, let go | 99.1, 44.3 | 0, 0 |
| orrery, two D-pad steps, at rest | -35.6, -58.2 | 0, 0 |
| 3D orrery (all moves) | 0, 0 | 0, 0 |
| Saturn's view, RB step (Pan), 0.25 s | -2.2, 0.9 | -1.3, 0.6 |
| Saturn's view, at rest | 0, 0 | 0, 0 |

The shots are `*-before.png` and `*-after.png` here (960 x 540, the UI at 3x). The world view was already nearly locked; its change is
small: on opening it is a ring at the middle (before, the brackets round the whole ball, carried over from the chart's pick), and a
stepped pick is a ring until the frame brings it in.

**Functions touched** (for the review-fixes branch, which edits the world view's points of interest): `mapCursor` (rewritten) in
`src/ui/pilot/galaxy-map.js`; `lockedView` and `chartStep` in `src/ui/pilot/system-map.js`; `cursorPick` in `src/flight/sysmap.js` (a
`minR` argument, default 0: nothing else changed there); the chart's and orrery's hint lines and a comment in `src/ui/pilot/panels.js`;
the chart drag's line in `src/ui/pilot.js`. Anything the world view lists in `panel.things` with `at` and `r` (storms too, once they
are added) is picked by the middle with no further change.

## 2. Target ahead from the reticle

**Cause.** The HUD draws the reticle (the cross or the dot, `src/flight/hud.js`) on the boresight, the nose's line far ahead, projected
through the camera as drawn (`src/ui/pilot/hud.js`, `o.boresight`): that is right, it is where fixed guns converge. But target ahead
(`T`, right-click, A on the pad) picked round the camera's own forward axis (`session.camTrue.f`). The chase camera
(`src/ui/pilot/view.js camera0`) looks down at a point 0.6 of its distance back ahead of the ship: on the survey ship (0.23 km back,
0.05 km up) that axis is 7.7 degrees under the nose line, about 30 px under the reticle at the 320 x 180 picture. So the pick was round
the ship's nose on screen, not round the dot over it. A seat without a cockpit model looks 0.08 (4.6 degrees) under the nose too.

**Now** (`src/flight/aimpick.js`): `aimLine` gives the reticle's line of sight from the camera as drawn: along the nose when the
reticle is on the picture, else (looking round, the free camera pointed away, on foot) the camera's forward axis, the picture's middle.
`pickAhead` takes what's least off that line, a thing's size counted (inside its disc counts 0), within `AHEAD_CONE` = 0.3 rad as
before; offsets within `AHEAD_TIE` (0.004 rad, about a pixel) count as the same, and the nearer is picked (a station in front of its
world, a canister in front of a planet). Angles from the camera along the dot's line are the picture's distance from the dot, and stay
right for things beside or behind the camera (a world below you). `targetAhead` in `src/ui/pilot.js` calls the two (a five-line
change). The reticle itself needed no change: it already is the boresight.

## Tests

`tests/mapsight.test.mjs` (7) and `tests/aimpick.test.mjs` (6).

## Rough, or for the owner

- Untested on the RTX and in play. The shot tool takes `--realgpu`.
- The glide to the middle at rest is new on the chart and the orrery: if it feels like it fights you, `GLIDE_RATE` (8 a second) and
  `SIGHT_MOVING_S` (0.25 s) in `mapsight.js` are the knobs; dropping the glide for picks the sight only rests on (keeping it for steps)
  is one line in `mapCursor`.
- The chart's pan speed is the old right stick's (150 px a second); the left stick now pans too.
- The free camera: target ahead goes by the ship's nose line from where the free camera is, when the reticle shows on the picture; else
  the picture's middle.
