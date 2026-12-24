# Landing and transition feedback

> Since 2026-12-24 the banners, the cue, the ground check's word and the idle hint are drawn as lines of the HUD's message panel, not in their own slots in the middle of the view (`docs/hud/message-panel/README.md`). The words, rules and timings below are unchanged; the pictures here show the old places.

What the player sees and is told from the station pad to flight, gravity cruise, glide, approach, touchdown, the Trailglass Beetle and back. Spec: `claude_review/Space-Wanderer_Grok_Bot_Landing_and_Transition_Feedback_Spec_2026-12-21.md`, as answered in `claude_review/Space-Wanderer_Claude_Answers_to_Grok_Bot_Specs_Batch2_2026-12-22.md`. Everything is HUD-layer canvas text in the 3x5 font with stepped fades; no GPU passes, no readbacks.

Pictures: `<name>-1x.png` (a 320 x 180 screen) and `<name>-2x.png` (640 x 360: the same 320 x 180 layer at double size). Made by `node tools/landing-feedback-shots.mjs` in the real game.

## Code

| File | What |
|---|---|
| `src/flight/transitions.js` | pure: `modeChip`, the banner table `transitionOf`, `fitSub`, `BannerQueue` (stepped timings, priorities) |
| `src/flight/landing-scan.js` | pure: the ground check (`landingScan`, `LandingScanner`), on `settleOn` / `groundUnderLegs` and the boulder heights of `world3d.js` (`rockSurfaceKm`) |
| `src/flight/landing-guide.js` | pure: `steer`, `markCue`, `approachPrompt`, `deployPrompt`, `idleHint`, `IdleHint` |
| `src/flight/landing-feedback.js` | the object the pilot owns: events to banners, `decorate(o, c, x)` puts the chip, banner, cue, scan and idle hint on the HUD options |
| `src/flight/landing-draw.js` | drawing: the chip box, banner, cue, idle hint, ground word and scope, `fitPrompt` |
| `craft.js` | `event(c, kind, facts)` at each transition (gear, launch, lift off, gravity, drop, glide, glide done/ended/broken, docked, clear, landed); no rule changes |
| `pilot.js` | small: creates the feedback, takes the craft's event after `flyStep`, the approach and deploy prompts, the Beetle events, `decorate` at the end of `hudOpts` |

## The mode chip

Top left, always on. The word, its class color down the box's edge, a count in white (`JUMP CHARGE 5.9`, `DOCKED PAD 4`). A change of word flashes it inverted twice in 0.375 s (not on load). `chip-*.png`.

| Condition | Word |
|---|---|
| Beetle | BEETLE |
| on foot | ON FOOT |
| hyperspace / jump charge / warp charge | HYPERSPACE n / JUMP CHARGE n (red with a Beetle parked) / CHARGING n |
| gravity drive | GRAVITY CRUISE |
| glide | GLIDE (flashes while the nose is past the limit) |
| docked / landed | DOCKED PAD n / LANDED |
| otherwise | FLIGHT within 3 radii of a world, NORMAL SPACE elsewhere (the skiff: `SKIFF · ` first) |

The where-line under it is cut to 22 glyphs while the compass is drawn, so the box clears the tape. The styled HUDs read the same word (`S.modeLine`, `S.chip`); the Beetle's cab puts it first in the status tile and the banner last in the comms tile of the glass HUD.

## Banners

Slot B, centered, `y` 58 (title, 11 high) and 69 (sub-line, 8 high), at most 184 px. In over 0.12 s (the box opens from the middle in three steps), hold, out over 0.36 s (alpha 1, 0.66, 0.33). One at a time, a queue of three; a higher priority replaces the current at once; the same priority waits 0.5 s; the same id coalesces; a red line (glide break, star close, interdiction, hit) holds prio 2 and 3 back; a full-screen map pauses the hold. A banner that says what the toast says withholds it (`supersedesToast`); the sentence goes to the comms log either way. Sub-lines are cut by dropping the last `·` part, then words.

`banner-*.png`: gravity cruise, dropped out, glide, glide complete (STEER TO MARK, the mark's distance), gear down, landed (with the deploy key when a Beetle can go out), module fitted, Beetle deployed, waypoint set, Beetle stowed, lift off, Beetle parked, Beetle lost, emergency drop.

## Glide and approach

* **The cue** under the compass (slot G2, 46..54, or 36..44 without coordinates): `MARK 042° · 12.3 KM · STEER > 15°` (ON COURSE within 5 degrees, STEER to 45, TURN beyond), from the glide through the approach to the mark; the track in the glide, the nose in flight.
* **The approach prompt** replaces "CLIMB ABOVE 11 KM FOR GRAVITY DRIVE" while a mark exists and the ship is not climbing: `MARK 6.2 KM 042° · STEER > 15°`, then `SLOW: 1.4 KM · ALT 820 M`, then `OVER THE MARK · GEAR L` / `OVER THE MARK: SET DOWN`. No mark and sinking low: `NO MARK: 2 MAP TO MARK A SPOT`. `approach-prompt*.png`.
* The prompt box keeps to 144 px at 320 wide (a parenthetical goes first, then words), two lines while the altitude gauge shows, and the gauge now ends above it.

## The ground check

Gear down, normal flight, solid ground, the last kilometer, and not where the pad aid is up. It samples the ship's footprint the way touchdown does (four feet and the belly points through `settleOn`) and a ring of eight points sized to the footprint plus the middle, and where a straight-line drift puts the ship in the time left (at most 10 s), and shows the worse. Water (under the gear / near it), slope (a caution from 75% of the gear's limit, a warning past it: 14 degrees ship, 20 skiff), rock under the belly (higher than the belly clears). It looks 10 times a second; a change to a warning shows at once, to "NO HAZARD SEEN" only after 0.3 s. It is guidance: the best word is NO HAZARD SEEN. Drawn in the radar slot as the pad aid is (footprint, foot dots on the high side, downhill arrow, a red cross for rock, height, the word); under 60 m with something to say the word repeats in the middle (slot C1). `ground-*.png`.

## Landed: the Beetle

Landed with a Beetle aboard: the first prompt is `⇧B DEPLOY THE BEETLE` (or `BEETLE: <why not>`); with it parked within 300 m, `RECALL THE BEETLE`. SHIFT+B is a direct key (`ship.rover`, the role panel's row still works); the pad binding is RS+A. `deploy-prompt.png`. A parked Beetle is the waypoint "Beetle (parked)", so it is in the target cycle (G); it goes when you drive it.

## Idle hint

HINTS: ON/OFF on the GAME screen, default ON. After 8 s idle landed or in the Beetle, 12 s in flight (no banner, panel, red line or glide), a dim line on the banner's sub row says the next action (`NEXT: LIFT OFF ⇧L`). Any input hides it; the next in the same situation waits twice as long (8, 16, 32 s); three and it stops until the situation changes. `idle-hint.png`.

## Shift glyph

Prompts print the Shift key as a 5 x 5 arrow (`\uE030`), so SHIFT+L is the arrow and L (9 px against 28). The Controls screen keeps the words.

## Tests

`tests/transitions.test.mjs`, `tests/landing-scan.test.mjs`, `tests/landing-guide.test.mjs`, `tests/landing-feedback.test.mjs` (events, toasts, layout at 320x180, 384x216, 427x240 and 640x360, controls, glass HUD, the parked mark). The golden run (`tools/golden-run.mjs`) asserts the banners, the cue, the approach prompt, the ground check, the deploy prompt and the chip's changes at its steps, and deploys with SHIFT+B.

## Left out, or different from the spec

* The glide readout line is not shortened to 44 glyphs, and the cue has no "ENDS n KM SHORT" token (`glideReach` stays private).
* Controller prompts are not yet structured `{ key, verb, detail }` with the D-pad glyphs (spec section 7): only the width budget and the Shift glyph. The three-part chord rule waits for that.
* The jump confirmation is the leave-behind work's own (press the jump again within 6 s); no separate `BEETLE WILL BE LOST` banner or C2 line. The chip goes red during the charge when a Beetle is parked.
* The ground check's slope threshold is the gear's own limit, not 22 degrees (see `docs/DECISIONS.md`).
* Banners do not avoid a target's brackets (they move); they clear the reticle, compass, coordinates, glide readout and cue.
