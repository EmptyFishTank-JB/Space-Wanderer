# Landing and Transition Feedback: Grok Bot spec, 2026-12-21

- **Reviewer / Author:** Grok Bot
- **Date:** 2026-12-21
- **Timestamp (Central Time):** 2026-12-21 02:50 PM CST
- **Commit inspected:** `1dbf6aa5ccbb35a5af4cd2287c909d33e741b24e` (`main` HEAD, "Decision: the Beetle can be left behind; lost on leaving the system, bought anew")
- **Scope:** What the player sees and is told from the station pad to flight, gravity cruise, glide, approach, touchdown, the Trailglass Beetle and back:
  - the always-on mode indicator;
  - transition banners;
  - the glide "steer to mark" cue and last-kilometer guidance;
  - the ground check before touchdown;
  - the "Deploy the Beetle" prompt and the parked-Beetle states, including the jump-out warning;
  - the idle next-action prompt;
  - controller glyphs;
  - a slot map so nothing overlaps at 320×180.

  Left out: the HUD pixel grid move (HiCtx), controller deadzones and mapping (separate spec b), the per-ship HUD styles' own designs, and Continuum.
- **How it was checked:** Reading only, at the commit above. Covered: `src/flight/hud.js`, `src/flight/hudstate.js`, `src/flight/hudstyles/index.js`, `src/ui/pilot.js` (6,966 lines), `src/flight/craft.js`, `src/flight/beetle.js`, `src/flight/padview.js`, `src/ui/controls.js`, `src/render/gfx.js`, `src/render/ui.js`, `docs/golden/README.md`, `docs/DECISIONS.md`, and Claude's two 2026-12-22 answer files. Layout numbers below are worked out from the code's own constants, not measured on screen. No code was edited.

Decisions this spec builds on (locked):
- **Landing guidance.** The approach prompt points at the mark, not back up at gravity drive. Also: a ground check before contact, help with the last kilometer, and a deploy prompt (Claude reply, item 1).
- **Transitions come first** in the order of work (Claude answers, "Order").
- **The Beetle can be left behind** (`docs/DECISIONS.md:286-293`). It stays parked while you are in the system. Jumping out loses it, after a confirmation warning. A new one is bought at a station or settlement.
- **Codex rule:** explicit mode transitions (`DECISIONS.md`, engineering rules). This spec puts every transition in one pure table.

---

## Summary

1. **One source for the mode word.** Today two copies exist: `hud.js:1007` and `hudstate.js:9-14`. They say GRAVITY DRIVE / NORMAL SPACE / ROVER. Replace them with one `modeChip()` that gives the five words the brief asks for: `GRAVITY CRUISE`, `GLIDE`, `FLIGHT`, `LANDED`, `BEETLE` (plus the existing special states). It is drawn in the same top-left box every style reads.
2. **Transitions become events, not just toasts.** `craft.js` and `pilot.js` already `say()` a sentence at every transition (cited below). A pure `transitionOf()` table turns each one into a short banner: a title plus one sub-line. The banner sits in a dedicated top-center slot with fixed timings and a priority queue under red warnings.
3. **The ground check moves before contact.** `settleOn()` (`craft.js:1190-1198`) already computes slope, rock and the result. Today it is only consulted after the hull touches (`craft.js:1057-1063`). Call the same function under the ship from 500 m above the ground. Draw it in the radar slot the way the station pad aid does (`padScope`, `hud.js:630-687`). The thresholds stay identical, so what the check shows is exactly what the touchdown will do.
4. **Approach and the Beetle get real prompts.**
   - The approach prompt shows the mark's distance and bearing instead of "CLIMB ABOVE 11 KM" (`pilot.js:4511`).
   - Landed, the player is told how to deploy the Beetle. Today there is no prompt, and the only path is the role panel's VEHICLES tab (`pilot.js:5642-5645`).
   - The jump block at `pilot.js:6490` becomes the confirm-and-lose flow the owner decided.
5. **A slot map fixes a real overlap.** At 320×180 the ship's status block sits up at the right. The prompt box then draws over the lower part of the altitude gauge (worked out in section 8.2). The slot map makes the gauge stop above the prompts.

## Findings that motivate this spec

### P1-1. The mode word is duplicated and not the player's vocabulary
- **Where:** `src/flight/hud.js:1007-1013`; `src/flight/hudstate.js:9-14`.
- **What:** The same ternary chain lives in two files. It says `NORMAL SPACE` next to a planet, `GRAVITY DRIVE` for the cruise, and `ROVER` for the Beetle. The classic HUD draws from its own copy, while the four other styles draw from `hudState`.
- **Proposed fix:** see section 1.
- **Confidence:** high.

### P1-2. Transitions are sentences in a 4-line log, with no headline
- **Where:**
  - `craft.js:205`, the `say(c, m, t)` calls at 319-320, 324, 352-355, 480-485, 517, 523, 645-649, 774-793, 946-951 and 1066-1083;
  - `pilot.js:247` (`say` = toast);
  - `hud.js:1017-1019, 1295-1299`: one message slot at top-left, at most 4 lines of 27 characters, whose last 0.5 s fades (`msgT * 2`).
- **What:** A landing and a stall-warning sentence compete for the same 4 lines. A wrapped 60-character sentence at 4 px a glyph is the only cue that the mode changed.
- **Proposed fix:** see section 2.
- **Confidence:** high.

### P1-3. Slope and rock are only told after contact, and repeat every frame
- **Where:** `craft.js:1058-1063` (they fire only when `alt < 0`, then re-fire each step with 1.2 s duration).
- **What:** The player learns a site is too steep only after descending into it.
- **Proposed fix:** see section 4.
- **Confidence:** high.

### P1-4. Below the gravity drive ceiling, the only flight prompt says to climb
- **Where:** `pilot.js:4511`. On Earth the line is `dropAltitude × 1.15` ≈ 11.0 km (`craft.js:226, 232`).
- **What:** After a glide, which ends 5 to 7 km short of the mark (`docs/golden/README.md:34, 126-127`), the prompt sends the player up instead of toward the mark.
- **Proposed fix:** see section 3.
- **Confidence:** high.

### P1-5. Jumping with the Beetle out is still blocked, against the newer decision
- **Where:**
  - `pilot.js:6490`: `'Stow the Beetle before jumping'`, with a comment saying the rover never stays behind;
  - `pilot.js:6495`: the J combination excludes `session.rover`;
  - decision `DECISIONS.md:286-293`.
- **Proposed fix:** see section 5.3.
- **Confidence:** high.

### P1-6. The prompt box covers the altitude gauge at 320×180
- **Where:** `hud.js:1218-1219, 1279-1286`; `dashRight` `hud.js:547-553`; `STATUS_W/H` `hud.js:540`.
- **What:** See the arithmetic in section 8.2. The gauge's foot is the status block, not the prompts. The prompts are drawn later, so they cover the gauge's last ~8 px: where the near-ground altitude reads during a landing.
- **Proposed fix:** see section 8.2.
- **Confidence:** medium. This is arithmetic from the constants; confirm with a 320×180 screenshot.

### P2-1. Prompts overflow half the screen with controller labels
- **Where:** `pilot.js:4493` with `controls.js:71`.
- **What:** `RS+D-UP LAUNCH (THE COMPUTER FLIES YOU OUT)` is 42 glyphs, 168 px. That is past the middle of a 320 px layer, so the right-aligned box crosses the reticle column.
- **Proposed fix:** see section 7.
- **Confidence:** high.

---

## 1. Always-on mode indicator

### 1.1 One function
New, in `src/flight/hudstate.js` (it replaces `modeWords` and the copy at `hud.js:1007`):

```js
/** The mode chip: { word, count, cls, flash } — word from the table, count an optional number, cls 'gravity'|'ok'|'warn'|'alert'. */
export function modeChip(c, o)
```

| Condition (first match) | Word | Count | Class (color) |
|---|---|---|---|
| `c.kind === 'rover'` | `BEETLE` | none | `ok` (GREEN `[150,240,190]`) |
| `c.kind === 'suit'` | `ON FOOT` | none | `ok` |
| `c.mode === 'hyper'` | `HYPERSPACE` | seconds left (`HYPER_S - hyperT`) | `gravity` (BLUE `[140,190,255]`) |
| `c.jcharge != null` | `JUMP CHARGE` | `JUMP_CHARGE_S - jcharge`, 1 decimal | `warn` (AMBER `[240,200,120]`); `alert` (RED) if a parked Beetle will be lost (section 5.3) |
| `c.mode === 'charging'` | `CHARGING` | `CHARGE_S - charge`, 1 decimal | `warn` |
| `c.mode === 'gravity'` | `GRAVITY CRUISE` | none | `gravity` |
| `c.mode === 'glide'` | `GLIDE` | `breakIn` when set | `gravity`; flashing RED/AMBER while `breakIn != null` (today's `sin(10t)` rule, `hud.js:1012-1013`) |
| `c.mode === 'docked'` | `DOCKED` | pad number, as `PAD 4` | `ok` |
| `c.mode === 'landed'` | `LANDED` | none | `ok` |
| otherwise (`normal`) | `FLIGHT` | none | `ok` |

- **Skiff:** prefix `SKIFF · ` (today's `c.kind.toUpperCase() + ' · '` rule, `hud.js:1008`), as in `SKIFF · FLIGHT`.
- **Longest:** `SKIFF · GRAVITY CRUISE` cannot happen (the skiff has no drive). The longest real chip is `JUMP CHARGE 5.9`: 15 glyphs, 60 px.
- **Wording note:** the game's sentences say "gravitational cruise" and "gravity drive". The chip says `GRAVITY CRUISE` as briefed, and the prompts keep "GRAVITY DRIVE" for the key that engages it. See question 1.

### 1.2 Placement at 320×180 (classic)
- **Box:** stays at `(2, 2)`, width `max(textWidth(lines)) + 6`, height 17 (`hud.js:1010-1011`).
- **Line 1, the chip:** text at `(5, 4)`.
  - Color plate behind the word: a 1 px `cls`-colored bar at `x = 2, y = 2..10` (left edge).
  - The word in its class color. The count follows after one space in WHITE `[230,240,235]`.
- **Line 2:** the where-line at `(5, 11)`, DIM, unchanged (`S.where`, ≤ 40 glyphs).
- **Interaction:**
  - The message slot keeps starting at `y = 21`.
  - The right side (ALT box `W - ww - 2, 2..26`, `hud.js:1093`) is untouched.
  - At 320 px the box is at most 166 px wide (a 40-glyph where-line). The compass tape spans `x = 98..222` (`hud.js:163-164`), so a where-line over 22 glyphs already overlaps the tape today. Cap the where-line at **22 glyphs (88 px)** whenever the compass is drawn (`o.horizon` set). That gives box right edge ≤ 96 < 98.

### 1.3 Change flash
- On any change of `word`, the chip inverts: dark `[0,0,0]` text on a plate of the class color, for **0.5 s**. It blinks twice at 4 Hz: on 0–0.125, off 0.125–0.25, on 0.25–0.375, then steady normal.
- Store `chipT` (seconds since change) on the session, not the craft, so the classic and styled HUDs read the same clock.
- No flash on load or at the first frame of a session.

### 1.4 Other HUD styles and the Beetle cab
- `hudState` exposes `S.chip = modeChip(c, o)` and `S.chipT`.
- console / visor / cluster / halo (`hudstyles/index.js:12-27`) each place the chip in their own top-left. Until a style has a design, a shared `drawChip(ctx, S, 2, 2)` draws it.
- The Beetle cab glass/hologram view (`pilot.js:6241` skips the classic HUD when `session.cabGlass`) gets `BEETLE` via `glassData`. Its drawing belongs to the holo-HUD layout. See question 7.

---

## 2. Transition banners

### 2.1 Events, one table
- **craft.js:** Every transition site keeps its `say()` (detail, for the message log). It also sets `c.event = { kind, ...facts }`, one per step, read and cleared by `pilot.js` after `flyStep`.
- **pilot.js:** Beetle deploy, recall, stow and the jump confirm set events the same way (`session.event`).
- **New module `src/flight/transitions.js` (pure, no DOM):**

```js
/** A banner for an event, or null: { id, title, sub, cls, prio, hold }. K(id, fallback) names a key or button (controls.js promptOf). */
export function transitionOf(ev, K)
```

### 2.2 Table (wording, US English, uppercase on screen)

| Event (source) | Title | Sub-line | Class | Prio | Hold |
|---|---|---|---|---|---|
| Launch off a station pad (`craft.js:319-320`) | `LAUNCHING` | `PAD 4 · OUT THROUGH THE SLOT` | ok | 2 | 1.6 s |
| Clear of the station (`craft.js:927`) | `CLEAR OF <STATION>` | `FLIGHT · GRAVITY DRIVE: <K ship.drive>` | ok | 2 | 1.6 s |
| Docked (`craft.js:946-951`) | `DOCKED` | `PAD 4 · <STATION>` | ok | 2 | 2.0 s |
| Gravity cruise engaged (`craft.js:352-355`) | `GRAVITY CRUISE` | `THROTTLE SETS SPEED · <K ship.drive> DROPS OUT` | gravity | 2 | 1.6 s |
| Dropped out normally (`craft.js:517, 523`) | `DROPPED OUT` | at a station: `<STATION> 7.5 KM · REQUEST DOCKING <K ship.dock>`; else `FLIGHT` | ok | 2 | 1.6 s |
| Emergency drop (`craft.js:523` with `fast`) | `EMERGENCY DROP` | the reason, ≤ 36 glyphs | alert | 1 | 2.4 s |
| Glide begins (`craft.js:645-649`; site `480-482`) | `GLIDE` | `TO <MARK> · 42 KM · NOSE 5-60° DOWN` (site glide: `TO <SITE> · 30 KM`) | gravity | 2 | 2.0 s |
| Glide complete (`craft.js:777-781`) | `GLIDE COMPLETE` | `MARK 6.2 KM AHEAD · GEAR <K ship.gear>` | ok | 2 | 2.0 s |
| Glide ended, no target (`craft.js:782`) | `GLIDE ENDED` | `TARGET CHANGED` / `NO TARGET` | warn | 2 | 2.0 s |
| Glide broken (`craft.js:786-793`) | `GLIDE BROKEN` | `HULL 97% · DRIVE COOLS 10 S` | alert | 1 | 2.4 s |
| Touchdown (`craft.js:1078`) | `LANDED` | Beetle aboard and `!roverBlocked()`: `<BODY> · DEPLOY THE BEETLE <K>` (section 5.1); else `<BODY>` | ok | 2 | 2.0 s |
| Landed on a settlement pad (`craft.js:1077`) | `LANDED` | `<BASE> · PAD 2` | ok | 2 | 2.0 s |
| Landed on an aerostat pad (`craft.js:1023`) | `LANDED` | `<AEROSTAT> PAD 2 · TUBE COMING` or `UNCLEARED: REQUEST DOCKING` | ok/warn | 2 | 2.0 s |
| Lift off (`craft.js:324`) | `LIFT OFF` | `GEAR UP <K ship.gear> · CLIMB ABOVE 11 KM` (the live `scCeiling().min`) | ok | 2 | 1.6 s |
| Lift off with the Beetle out (new) | `BEETLE PARKED` | `ON <BODY> · IT STAYS WHILE YOU ARE IN <SYSTEM>` | warn | 2 | 2.4 s |
| Beetle deployed (`pilot.js:1438`) | `BEETLE DEPLOYED` | `<KIT> · <K rover.stow> AT THE LIFT STOWS` | ok | 2 | 2.0 s |
| Beetle recalled (`pilot.js:6643, 1610`) | `BEETLE RECALLED` | `DRIVING ITSELF TO THE LIFT` | ok | 3 | 1.6 s |
| Beetle stowed (`pilot.js:1876` `stow('rover')` done) | `BEETLE STOWED` | `BACK AT THE HELM` | ok | 3 | 1.6 s |
| Jump pressed with Beetle parked (section 5.3) | `BEETLE WILL BE LOST` | `LEFT ON <BODY> · <K ship.drive> AGAIN TO JUMP` | alert | 0 | until confirmed, cancelled or 5 s |
| Arrived after losing it (new) | `BEETLE LOST` | `BUY A NEW ONE AT A STATION OR SETTLEMENT` | warn | 2 | 3.0 s |

- Names are cut at 16 glyphs.
- The sub-line is cut **by dropping its last `·`-separated part first**, then by word. Never mid-word, and no ellipsis (the 3×5 font has `.`, but three of them cost 12 px).
- The detail sentence from `say()` still goes to the message log for events with a banner. **Exception:** the toast is suppressed when its words are fully covered by the banner (touchdown, docked, gravity engaged), so the same thing is not said twice at 320×180. The rule lives in `transitionOf` as `supersedesToast: true`.

### 2.3 Placement at 320×180
- **Slot B (banner), centered on `W/2`:**
  - **Title row:** box `y = 58`, height 11. Text at `y = 61` in the class color.
  - **Sub-line row:** box `y = 69`, height 8. Text at `y = 70`, WHITE at 0.9.
  - Box width `max(textWidth(title), textWidth(sub)) + 8`, capped at **184 px (44 glyphs)**.
  - A 1 px rule in the class color along the title box's top edge (`y = 58`), so the banner reads as a different object from the dark log boxes.
- **Why `y = 58`:** it is clear of everything above it:
  - compass tape and heading box `3..24` (`hud.js:164, 180`);
  - coordinates `26..35` (`hud.js:192-193`);
  - glide panel `36..45` (`hud.js:1220`), plus the new glide cue line `46..54` (section 3.1);
  - center slots C1 `y = 112` and C2 `y = 124` (`hud.js:1146, 278, 303`).

  The reticle is at `y = 90`, so `58..77` stays above the boresight with the ladder showing through the 0.5-alpha backing.
- **Wider UI layers** (`UW > 320`, `render/ui.js:109-115`): x is `W/2` and y stays 58. The slots are laid out from the top edge.

### 2.4 Timings (retro-stepped, no smooth alpha ramps)
- **In (0.12 s):** the box wipes open from the center in 3 width steps (33%, 66%, 100%), 0.04 s each. Text appears on the last step.
- **Hold:** per the table.
- **Out (0.36 s):** alpha steps 1 → 0.66 → 0.33 → 0, 0.12 s each.
- Total for a 1.6 s hold: 2.08 s.

### 2.5 Queue and priority
- **Priorities:** 0 = blocking confirm, 1 = alert, 2 = transition, 3 = minor.
- **One banner on screen at a time.** The queue holds 3 at most, oldest dropped.
- **Preemption:**
  - A banner of strictly higher priority replaces the current one at once, with no wipe-in.
  - Same priority: the newer one replaces the current if it has shown ≥ 0.5 s, else it waits.
  - Lower priority: it waits.
- **Same id coalescing:** a second `GLIDE` while `GLIDE` is up restarts the hold and updates the sub-line.
- **Against existing warnings:** while any C2 critical line is active, prio 2–3 banners are held back until it clears, and banner text is drawn at 0.66 alpha. C2 critical lines are glide break (`hud.js:276-280`), star close (`hud.js:303`), interdiction (`hud.js:1201-1212`), `o.hit` and `S.alert >= 0.9` (`hudstate.js:71`). Prio 0–1 banners always show.
- **Pause / panels:** the hold timer pauses while `panel` is a full-screen map. Side panels (nav, ship, comms, role) let it run.

---

## 3. Glide "steer to mark" cue and last-kilometer guidance

### 3.1 In the glide
- `glidePanel` (`hud.js:271-281`) keeps its first line, shortened to **≤ 44 glyphs** by dropping the name first.
- It gains a second line, the **cue**, centered, box `y + 10`, height 9: at `y = 46..54` with coordinates shown, or `36..44` without.
- **Wording:** `MARK 042° · 12.3 KM · <steer>` where `<steer>` is:
  - `ON COURSE` (GREEN) when |rel| ≤ 5°;
  - `STEER < 15°` / `STEER > 15°` (AMBER) for 5° < |rel| ≤ 45°;
  - `TURN < 120°` / `TURN > 120°` (RED) beyond 45°. That matches `GLIDE_HEADING` = 45°, `craft.js:544`: past it a drop would not have become a glide.
- **Math:**
  - `rel = wrap180(bearingToTarget - groundTrack)`.
  - `groundTrack` is the heading of `c.v` projected on the ground (the compass's math, `hud.js:156-162`, on `c.v` instead of `nose.f`).
  - `bearingToTarget` is `headingTo(axis, up, cw, target)`, the function `pilot.js:4472` already uses for `o.wp.bearing`.
- **Where it will end:** a third token replaces `<steer>` for 1 s every 4 s, as `ENDS 6.1 KM SHORT` or `ENDS 0.8 KM PAST`.
  - Computed as `glideReach(h, glideEnds(body)) - d` (`craft.js:575` and `556-559`).
  - `glideReach` needs to be exported. It is module-private today.
  - When |short| < 1 km, show `ENDS AT MARK` (GREEN).
- **Without a selected mark:** a glide cannot start without a glide target (`glideToFor`, `craft.js:599-600`). So the only no-mark case is the target changing mid-glide, which already ends the glide (`craft.js:782`). For a site glide (`G.site`: aerostat or settlement), the cue reads `<SITE> 042° · 30 KM · <steer>` the same way.
- **Compass:** the waypoint diamond on the tape (`hud.js:172-177`) already shows the bearing during the glide (`o.wp` is set for `c.mode !== 'gravity'`, `pilot.js:4469`). Keep it. The cue is the text form of the same number.

### 3.2 Approach (normal flight, below the gravity drive ceiling, a surface target on this world)
This replaces the single prompt at `pilot.js:4511` while `ceil.below` and the ship is not climbing (`vs ≤ +5 m/s`). The prompt follows `d` (km over the ground to the mark or site, `o.wp.d` or `target.surf.d`):

| `d` | Prompt (prompt slot R3, first line) | Extra |
|---|---|---|
| > 2 km | `MARK 6.2 KM 042° · <steer>` | the same `<steer>` token as 3.1, using the nose heading here (normal flight can hover) |
| 0.3–2 km | `SLOW: 1.4 KM · ALT 820 M` | AMBER when ground speed > `clamp(d_m / 15, 20, 250)` m/s, else GREEN |
| < 0.3 km | `OVER THE MARK · GEAR <K ship.gear>` (gear up) or `SET DOWN` (gear down) | the ground check (section 4) is up from 500 m |

- **No surface target** below the ceiling and descending: `NO MARK: <K ship.sysmap> MAP TO MARK A SPOT`, then `GEAR <K ship.gear>` if the gear is up below 1 km.
- **Climbing** (`vs > +5 m/s`) or gear up above 2 km: today's `CLIMB ABOVE 11 KM FOR GRAVITY DRIVE` stays.
- **Golden run check:** the run currently lands where the glide leaves it, 5–7 km short (`docs/golden/README.md:126-127`). The new descend-step assertion is that the approach prompt names the mark (section 10).

### 3.3 Last kilometer (the numbers the player needs)
Facts from `craft.js` that the HUD now states:
- Auto-level starts with gear down below **2.5 km**. It levels to the ground under the legs below **300 m** (`craft.js:1035-1039`).
- Below **60 m** with gear down, descent is clamped to **4 m/s** (`craft.js:1042`).
- Touchdown needs **sink < 7 m/s**, the ship's up within **~34.9°** of the ground's up (`dot > 0.82`), and **no up thrust held** (`craft.js:1066`).
- V/S already turns RED below 1 km when sinking faster than 7 m/s (`hud.js:1095`). Keep that.

The ground check (section 4) shows these as states, so the player never needs the numbers in prose.

---

## 4. Ground check before touchdown

### 4.1 One function, same rules as the touchdown
New, `src/flight/groundcheck.js` (pure):

```js
/**
 * What setting down here would do, before contact: { state, slope, max, rock, room, feet:[{ok}x4], downhill, agl, sink }.
 * Uses settleOn(body, c, hAt) (craft.js:1190) at the craft's present place: the feet are already projected straight down
 * (groundUnderLegs, craft.js:1163-1167), so the same call works at any height.
 */
export function groundCheck(scene, c, input)
```

States, first match wins. All thresholds are `craft.js`'s own; none are new.

| State | Condition | Status word (≤ 20 glyphs) | Color |
|---|---|---|---|
| `water` | `body.seas && wetAt(body, n)` (`craft.js:1031`, open water, `1129`) | `WATER: NO LANDING` | RED |
| `gear` | `!c.gear` | `GEAR DOWN <K ship.gear>` | AMBER |
| `steep` | `st.slope > st.max`, where `max = maxSlopeOf(c)`: ship 14°, skiff 20° or `spec.maxSlope` (`craft.js:1151-1152`) | `TOO STEEP 18° · MAX 14°` (degrees rounded up, as `padview.js deg()`) | RED |
| `rock` | `st.rock > 0`: a boulder rising more than `bellyRoom(c) = clear·1000·0.3` m between the feet (`craft.js:1184, 1193`) | `ROCK 2.1 M · CLEARS 1.5` | RED |
| `fast` | `agl < 300 m && sink > 7 m/s` (`craft.js:1066` `-vr < 0.007`) | `SINK 12 · MAX 7 M/S` | AMBER |
| `tilt` | `dot(c.u, n) ≤ 0.82` (`craft.js:1066`) | `LEVEL 38° · MAX 34°` | AMBER |
| `thrust` | `agl < 5 m && input.up > 0` (`craft.js:1066` `!(input.up > 0)`) | `RELEASE UP THRUST` | AMBER |
| `clear` | none of the above | `CLEAR TO LAND` | GREEN |

- **Sampling:** at **10 Hz** (every 0.1 s of game time), not per frame. Each call is 4 feet + 5 belly samples of `hAt` (`craft.js:1164-1180`).
- **Hysteresis:** a change from a red or amber state to `clear` must persist 0.3 s. A change to red is immediate.
- **Drift look-ahead:** if ground speed > 2 m/s and `agl / max(sink, 1 m/s) < 10 s`, also evaluate at the point `p + v_ground · t_touch`. Show the worse of the two, with a small arrow toward the drift. This keeps a pilot sliding toward a boulder from seeing CLEAR until the last frame.
- **Parity test:** for any frame where `groundCheck().state === 'clear'` and the same inputs are held, the next contact step's `settleOn(...).ok` must be `true`. See section 10.

### 4.2 When it shows
- Ship or skiff, `c.mode === 'normal'`, `c.fr.kind === 'spin'`, the body is `solid` (not an aerostat's giant: `craft.js:1011-1028`), and AGL < **500 m** (the pad aid's `DOCK_TOL.showM`, `padview.js:16`).
- Not while the pad aid is active, meaning an assigned pad within 500 m (`o.padView`). The pad aid wins.
- It morphs in with `groundMorph` like `padMorph` (`hud.js:707`).

### 4.3 Drawing (reusing the pad aid's pattern)
`groundScope(ctx, gv, cx, cy, rx, ry, k, t)` in `hud.js`, called from `radarScope` in place of `padScope` (`hud.js:707-708`):
- **Radar slot:**
  - dashboard: `rcx = W/2, rcy = H - 20, rx = 36, ry = 12` (`hud.js:838`);
  - the suit/skiff layout: `sx = W/2, sy = H - 17, srx = 34, sry = 11` (`hud.js:1176`).
- **Ship footprint:** the ship's box seen from above (the pad aid's `foot` quad, `hud.js:667-670`). Four foot dots at the quad corners, each GREEN or RED by whether that foot is on the low or high side of a too-steep plane.
- **Downhill arrow:** 5 px from center along `st.downhill`, AMBER, when `slope > max / 2`.
- **Rock:** a 3×3 RED X at `bellyAt` projected into the scope, when `state === 'rock'`.
- **Height:** to the right of the footprint, `<agl>M` in DIM (same as `hud.js:682-683`).
- **Status word:** centered at `cy - ry - 9`, which is `y = 139` on the dashboard (the pad aid's own `say` line, `hud.js:685-686`). RED words pulse 0.75 + 0.25·sin(8t) as the pad aid's do.
- **Short line in C1:** when AGL < 60 m and the state is not `clear`, the status word is repeated in the center **C1** slot (`y = H/2 + 22 = 112`, the `SAFE DROP` slot, `hud.js:1144-1147`). That slot is free near the ground, because `SAFE DROP` needs gravity cruise. It keeps the word in the pilot's eye line in the last 60 m, with the same box, height 9.

### 4.4 Replacing the after-contact toasts
- `craft.js:1062-1063` keep their logic (the slide-off physics are unchanged). Their `say` becomes once per contact episode instead of every step: guard with `c.groundSaidT` and re-say after 3 s.
- The ground check already showed the reason before contact.

---

## 5. "Deploy the Beetle" prompt and parked-Beetle states

### 5.1 Landed, Beetle aboard
- **Condition:** `(survey() || shipType().roverAt) && !session.rover && !roverBlocked()` (`pilot.js:1423, 5287`; `beetle.js:15-24`).
- **Prompt line 1** (R3): `<K ship.role> DEPLOY THE BEETLE`.
- **Opening the panel there:** today deploy is only `Enter` on the role panel's VEHICLES tab (`pilot.js:5642-5645`), which the golden run reaches with `SHIFT+C`, `E`, `Enter` (`docs/golden/README.md:30-31`). The prompt's key opens the role panel **on the VEHICLES tab with the Beetle row selected**: `panel = { kind: 'role', tab: ROLE_TABS.indexOf('VEHICLES'), sel: 0 }`. One more `Enter` / `A` deploys. No new binding is needed. See question 4 for a direct hold binding.
- **Blocked:** if `roverBlocked()` returns a reason (water, aerostat pad, docked), the line is `BEETLE: <reason, ≤ 28 glyphs>` in DIM. Example: `BEETLE: WATER UNDER THE SHIP`. Shown only while landed.
- **Order in R3:** the deploy line comes first, above `LIFT OFF` (`pilot.js:4516`).

### 5.2 Beetle out (parked) while the player is in the ship
New session state: `session.rover` exists and `flying !== 'rover'`.
- **Flag line** (F slot, `flagList`, `hud.js:945`): `BEETLE PARKED 1.2 KM 042°` in DIM when the ship is on or over the same world. `BEETLE PARKED ON <BODY>` when elsewhere in the system.
- **Landed within 60 m of it:** prompt `<K ship.role> RECALL THE BEETLE` (the role panel row becomes `Recall`, `pilot.js:5287`).
- **Rim arrow:** when on the same world, a GREEN rim arrow or brackets labeled `BEETLE`, with `o.home`'s drawing (`hud.js:1173`) and a new `o.parked`. Only within 20 km, so it does not clutter orbit.

### 5.3 Jumping out with the Beetle parked (the owner's decision)
Replace `pilot.js:6490`, and the `!session.rover` term in `pilot.js:6495`, with a two-press confirm:
1. **First press** of `ship.jump`, or `ship.drive` while lined up:
   - no charge starts;
   - session state `jumpConfirmUntil = now + 5`;
   - the prio-0 banner `BEETLE WILL BE LOST` / `LEFT ON <BODY> · <K> AGAIN TO JUMP`;
   - the C2 line `JUMP LOSES THE BEETLE` (RED, pulsing).
2. **Second press within 5 s:** the charge starts as today (`craft.js:265`, 6 s `JUMP_CHARGE_S`). The chip shows `JUMP CHARGE` in the `alert` class, and the flag line reads `BEETLE WILL BE LOST` (RED). Cancel works as today (`craft.js:254`).
3. **No second press in 5 s:** the confirm lapses quietly. The banner runs its out-steps.
4. **On entering hyperspace:**
   - `session.rover = null`, and the Beetle is marked lost in the profile (Claude's data change);
   - the message log gets `The Beetle was left on <BODY> in <SYSTEM>. A new one is sold at stations and settlements`;
   - on arrival, the `BEETLE LOST` banner;
   - while the ship has a rover bay and no Beetle: `BEETLE: NONE · BUY AT A STATION` on the role panel row and as a DIM flag line when landed.
5. **Early warning:** a target star chosen (`c.jumpTo` set) while the Beetle is parked adds a prompt line `BEETLE PARKED ON <BODY>: JUMP LOSES IT` (AMBER), above the jump prompt (`pilot.js:4500-4506`).
6. **Skiff:** keeps today's "recall before jumping" rule (`pilot.js:6490` first branch). The decision covers only the Beetle.

---

## 6. Idle next-action prompt

- **Idle** means all of these for **T** seconds:
  - no flight or drive input: stick, throttle, keys, pad axes past the deadzone;
  - no panel open;
  - no banner showing;
  - no C2 critical line;
  - `S.alert < 0.45`;
  - not in hyperspace or in the glide (the glide is busy flying).
- **T:** 8 s landed, docked-with-menu-closed or Beetle stopped; 12 s in flight or gravity cruise.
- **Slot:** the banner's sub-line row (`y = 69`), with no title row. Text `NEXT: <action>` in DIM `[110,150,130]`, the key token WHITE. It uses the banner's wipe-in and out-steps.
- **Dismissal:** any input hides it at once (out-steps skipped). Every later show in the same context doubles T (8 → 16 → 32 s). After 3 shows in a context, it stops until the context changes. **Context** = `(modeChip.word, target id, session.rover ? 'out' : 'in')`.
- **Priority:** below everything. Never drawn while a banner or a C2 line is up.
- **Setting:** none for now (the options screens are crowded, per Claude's answer 6 on the float frame). See question 8.

Context-aware wording (first match):

| Context | Text |
|---|---|
| Landed, Beetle aboard, `!roverBlocked()` | `NEXT: DEPLOY THE BEETLE <K ship.role>` |
| Landed, Beetle parked elsewhere on this world | `NEXT: BEETLE 1.2 KM 042° · OR LIFT OFF <K ship.launch>` |
| Landed, otherwise | `NEXT: LIFT OFF <K ship.launch>` |
| Flight, below ceiling, surface target | the approach prompt from 3.2, prefixed `NEXT:` |
| Flight, below ceiling, no target | `NEXT: MARK A SPOT <K ship.sysmap>` |
| Flight, above ceiling, a target | `NEXT: GRAVITY DRIVE <K ship.drive>` |
| Flight or gravity cruise, no target | `NEXT: PICK A TARGET <K ship.ahead> OR <K ship.sysmap> MAP` |
| Gravity cruise, target, throttle 0 | `NEXT: THROTTLE UP <K ship.thrUp>` |
| Beetle, within 12 m of the lift | `NEXT: STOW <K rover.stow>` |
| Beetle, stopped, no target | `NEXT: MARK A SPOT <K rover.sysmap>` |
| Docked with the dock menu closed | none (the dock menu carries launch) |

---

## 7. Controller glyph handling

Inputs today:
- `promptOf(id, fallback)` (`controls.js:440-443`) returns the button label with a pad connected, else the key, else the fallback.
- Labels are `bindLabel` (`controls.js:251`): `RS+D-UP`, `B+RS+D-LEFT`, PlayStation's wide glyphs (5 px + 1, `gfx.js:143-148`), and Switch/generic diamonds (7 px, `gfx.js:150-160`).

Rules:
1. **Structured prompts.** Each prompt becomes `{ key, verb, detail }` instead of a string. A new `promptLine(p, budgetPx)` joins them and drops `detail` first, then words of `verb` from the end, until it fits. The key token is drawn WHITE `[230,240,235]` and the rest AMBER, so the button reads as a button without brackets, which would cost 8 px.
2. **Width budget at 320×180:** the R3 box spans from `W - 2` back to at most `W/2 + 14`, so it never crosses the reticle column (`W/2 ± 10`). That is **≤ 144 px**, 36 four-pixel glyphs, including the token.
3. **D-pad glyphs.** Add four 5×5 PUA glyphs `\uE020-\uE023` to `WIDE_GLYPHS` (`gfx.js:143`): a plus with the pressed arm filled. `BUTTON_NAMES` D-UP/DOWN/LEFT/RIGHT (`controls.js:219`) map to them **in prompts only**, through a `compact: true` option to `bindLabel`. The controls screen keeps the words.
   - `RS+D-UP` goes from 7 glyphs (28 px) to `RS+` plus a glyph: 18 px.
   - `X+D-DOWN` (the role panel, `controls.js:66`) goes from 32 px to 14 px.
4. **Three-part chords.** For `B+RS+D-LEFT` (night vision, `controls.js:72, 101`), spec b replaces the chord. Until then, any label with more than two parts shows the function's panel path instead (`4 PANEL`), never a 3-part chord in a prompt.
5. **Keyboard.** `SHIFT+L` stays as written (28 px, readable). Optional: a 5×5 shift arrow glyph `\uE030` renders `SHIFT+` in 6 px. See question 5.
6. **Fallback chain:** pad binding, then key, then the prompt's own fallback. If the result is `-` (unbound), the prompt shows the panel path (`ROLE PANEL`, `SHIP PANEL`) rather than `-`.
7. **Non-standard pads.** When `gamepad.mapping !== 'standard'` (spec b adds the check), labels are `GENERIC` diamonds, and buttons past 15 read `B16` (3 glyphs), not `BUTTON 16` (`controls.js:244`).
8. **Hot-swap.** Labels are recomputed every frame (they are today, through `promptOf`). Nothing is cached across a pad connect or disconnect.
9. **Worst case check.** Every prompt in this spec is measured in all five styles (keyboard, Xbox, PlayStation, Switch, generic) against the 144 px budget in a test (section 10).

---

## 8. Priority stack and collision budget at 320×180

### 8.1 Slot map (classic ship HUD; UI units at the 320×180 reference)

| Slot | Rect `x, y, w, h` | Content | Source |
|---|---|---|---|
| **A** mode | `2, 2, ≤ 96, 17` | chip (`y 4`) + where-line (`y 11`) | `hud.js:1009-1014` |
| **M** messages | `2, 21, ≤ 114, n·7 + 2` (n ≤ 4) | the `say` log | `hud.js:1017-1019, 1295-1299` |
| **F** flags | `2, 21 + msgH, …, 9 each` | flags, incl. `BEETLE PARKED` | `hud.js:1022-1023` |
| **T** compass | `98..222, 3..24` | tape, heading box | `hud.js:163-181` |
| **K** coordinates | centered, `26..35` | lat/long | `hud.js:190-196` |
| **G** glide | centered, `36..45` (`26..35` without K) | glide panel | `hud.js:271-275, 1220` |
| **G2** glide cue | centered, `46..54` (`36..44`) | section 3.1 | new |
| **B** banner | centered, `58..68` title, `69..76` sub | section 2, and the idle hint (section 6) on the sub row | new |
| **R1** altitude | `W - ww - 2, 2, ww, 24` | ALT, V/S, G | `hud.js:1090-1097` |
| **R2** gauge | `W - 22, 44 .. foot - 6` | log altitude | `hud.js:289-310` |
| **R3** prompts | right-aligned, bottom at `py` | ≤ 3 lines, ≤ 144 px | `hud.js:1279-1286` |
| **C1** advisory | centered, `112..121` | `SAFE DROP` / ground check word | `hud.js:1144-1147` |
| **C2** critical | centered, `124..133` | glide break, star close, jump loses Beetle | `hud.js:276-280, 303` |
| **I** interdiction | centered, `104..130` | the contest (overrides C1/C2) | `hud.js:1201-1212` |
| **D** dashboard | `0, H - 52 .. H` | radar → pad aid / ground scope, status word at `y 139` | `hud.js:838-849, 685-686` |

Rules:
- **Vertical order down the center:** T → K → G → G2 → B → (reticle 90) → I / C1 → C2 → D.
- **Top-left:** A → M → F. **Right:** R1 → R2 → R3. No slot moves another, except G (moves 10 px with K, as today) and F (moves with M, as today).
- **Draw order, last on top:** D, R2, R3, F, M, B, C1, C2, I, A. A is drawn last so the mode is never hidden.
- **Help overlay** (`hud.js:1287-1293`, `y = 22 + msgH`, centered): while it is up, B is suppressed. The help is player-requested and covers the same band.

### 8.2 The R2/R3 fix (P1-6)
**Today at 320×180** (ship, dashboard):
- `dashRight(320, 180)`: `hx = 256`, `room = 320 - 2 - 54 - 10 - 256 = -2`, so `beside = false`, `hw = 40`, `hh = 24`, `hy = 138`, `sy = 138 - 14 - 32 = 92`.
- The gauge's foot is `upRight = 92`, so `hgt = min(70, 92 - 6 - 44) = 42` and the gauge spans `y 44..86`.
- The prompts' bottom is `py = 92 - 3 = 89`.
- One prompt: box `y 79..90`. Three prompts: box `y 65..90`.
- The box is right-aligned to `W - 2` and drawn after the gauge (`hud.js:1219` before `1279`), so it covers the gauge's lower 8 to 22 px and its label. Those are the readings that matter on the way down.

**Fix:** compute the R3 box first, then call `gauge(ctx, o.gauge, min(upRight ?? H, promptTop) )`, so the gauge ends 6 px above the prompts. Minimum gauge height stays 24 (`hud.js:291`). If that cannot be met, R3 drops to 2 lines while the gauge is shown below 1 km.

### 8.3 Other UI sizes
- The UI layer is `UW × UH` units, at least 320×180 (`render/ui.js:109-115`). Render scale 1.5x/2x changes the picture, not the UI units (spec b moves text onto `HiCtx`).
- Every slot above is anchored to an edge or to `W/2`. The test in section 10 checks 320×180, 384×216, 427×240 and 640×360 layers.

---

## 9. Files to touch (Claude implements)

| File | Change |
|---|---|
| `src/flight/hudstate.js` | `modeChip()` replaces `modeWords()`; `S.chip`, `S.chipT`, `S.banner`, `S.ground`, `S.idle`, `S.glideCue` |
| `src/flight/hud.js` | top-left uses `modeChip` (drop the copy at 1007-1008); `glidePanel` second line; `groundScope`; banner draw in slot B; gauge foot from R3 (section 8.2); where-line cap |
| `src/flight/transitions.js` (new) | `transitionOf()` table, banner queue (pure, with an injected clock) |
| `src/flight/groundcheck.js` (new) | `groundCheck()` on top of `settleOn` |
| `src/flight/prompts.js` (new) | the prompt builder moved out of `pilot.js:4489-4527` as structured `{ key, verb, detail }`, with the approach, deploy, parked and idle rules. This is the first step of the `pilot.js` split Claude listed ("the HUD option builder and prompts") |
| `src/flight/craft.js` | set `c.event` at the cited `say` sites; export `glideReach`; the once-per-episode guard at 1062-1063. **No rule or threshold changes.** |
| `src/ui/pilot.js` | read and clear events; banner and idle state; jump confirm (6488-6496); role panel opened on VEHICLES; `o.parked`; feed `input.up` to the HUD |
| `src/ui/controls.js` | `bindLabel(b, { compact })`; the panel-path fallback |
| `src/render/gfx.js` | D-pad glyphs `\uE020-\uE023` (and optionally `\uE030`) |
| `src/flight/hudstyles/*.js` | draw `S.chip`; a shared `drawFeedback(ctx, S)` for B, C1 ground word and the idle hint until each style designs its own |
| `src/flight/glasshud.js` | `BEETLE` chip and banners in the cab (per the holo-HUD layout) |
| `tests/*`, `tools/golden-run.mjs`, `docs/golden/README.md` | see section 10 |

## 10. Tests and verification

New unit tests (`node --test tests/*.test.mjs`):
1. **`tests/transitions.test.mjs`:**
   - every event in the section 2.2 table gives its title, sub-line and class;
   - sub-lines cut by `·` parts, then words;
   - the queue: preemption by priority, the 0.5 s same-priority rule, coalescing by id, held back under a C2 line;
   - stepped in/out timings at exact times with an injected clock.
2. **`tests/groundcheck.test.mjs`** (with an injected `hAt`, as `groundUnderLegs` already allows, `craft.js:1163`):
   - a flat plane gives `clear`;
   - a 18° plane gives `steep` with `TOO STEEP 18° · MAX 14°`;
   - a skiff on the same plane gives `clear` (20°);
   - a bump of `bellyRoom + 0.5` m at the middle gives `rock`;
   - wet ground gives `water`;
   - `input.up > 0` at 3 m gives `thrust`;
   - **parity:** 1,000 seeded random planes and bumps, where `groundCheck().state === 'clear'` ⇔ `settleOn().ok && gear && tilt ok`;
   - hysteresis: 0.3 s to clear.
3. **`tests/hudlayout.test.mjs`:**
   - a recording `ctx` captures every `box()` rect by slot;
   - the worst case: 4 message lines, 3 flags, compass + coordinates + glide + cue, a 44-glyph banner, 3 prompts with PlayStation labels, the ground status word, a C2 line;
   - no two slots' rects intersect, except the allowed I-over-C1/C2;
   - the R2 gauge ends ≥ 6 px above R3 (section 8.2);
   - layer sizes 320×180, 384×216, 427×240, 640×360.
4. **`tests/prompts.test.mjs`:** every prompt in sections 3-6 fits 144 px in all five label styles; no 3-part chord appears; `-` never appears.
5. **`tests/jumpconfirm.test.mjs`:** first press with a parked Beetle starts no charge and shows the warning; a second press within 5 s starts the charge; after 5 s the state resets; hyperspace entry clears `session.rover` and flags the Beetle lost; the skiff rule is unchanged.
6. **`tests/idle.test.mjs`:** T per context; doubling; 3-show cap; suppressed under a banner, C2 or `alert`; hidden on any input.

Golden run (`tools/golden-run.mjs`; README steps `docs/golden/README.md:46-57`), new assertions:
- **`drop`:** the `GLIDE` banner fired; the glide cue text matches `/^MARK \d{3}° · /`.
- **`descend`:** the approach prompt names the mark (no `CLIMB ABOVE` while descending); the ground check reached `clear` before touchdown.
- **`land`:** the `LANDED` banner; R3 line 1 is `… DEPLOY THE BEETLE`.
- **`deploy`:** the step uses the prompt's key (the role panel opens on VEHICLES); the `BEETLE DEPLOYED` banner.
- **`liftoff`:** the `LIFT OFF` banner; the chip went `LANDED → FLIGHT → GRAVITY CRUISE`.
- **Screenshots** at 640×360 per step, checked by eye at 320×180 pixel scale for the slot map.
- **Optional new step `leave-beetle`** (after `mark`, on `--shortcut` only at first): leave the Beetle, lift off, see `BEETLE PARKED`, pick a star, press jump once, assert no charge and the `BEETLE WILL BE LOST` banner, then cancel.

The card-first rule, determinism and the processor fallback are not affected. Everything here is HUD-layer canvas text and pure JS reading existing state. There are no new GPU passes and no readbacks. The retro look holds: 3×5 font, stepped fades, no smooth alpha ramps, no new colors beyond the HUD's existing six.

---

## Review questions for Claude

1. **Chip wording:** `GRAVITY CRUISE` (as briefed) while prompts and help keep "GRAVITY DRIVE" for the key? Or rename the key's text too, for one word everywhere?
2. **`FLIGHT` in deep space:** use `FLIGHT` everywhere for `normal`, or keep `NORMAL SPACE` away from worlds and use `FLIGHT` only within a world's `R × 3` (the gauge's range, `pilot.js:4450`)?
3. **Toast suppression:** is suppressing the `say()` sentence when a banner fully covers it (touchdown, docked, gravity engaged) acceptable? Or should the log keep every sentence for the record?
4. **Deploy binding:** is opening the role panel on VEHICLES enough? Or add a direct hold binding for `ship.rover` (keyboard `SHIFT+B`?), which would also make the golden run's deploy one key?
5. **Shift glyph:** add `\uE030` so `SHIFT+L` prints as a 6 px arrow + `L`, or keep `SHIFT+` spelled out for clarity?
6. **Ground check look-ahead:** is a straight-line drift prediction (`p + v·t`, capped at 10 s) good enough, or should it integrate `flyStep`'s auto-level and the 4 m/s clamp?
7. **Beetle cab HUD:** should the `BEETLE` chip and banners go into the holo-HUD layout (`docs/vehicles/beetle/holo-hud/`) now, or wait for the per-ship presentation work?
8. **Idle hint setting:** no setting for now, per the crowded options screens. Or add `HINTS: ON/OFF` to the GAME screen?
9. **Lost Beetle in the profile:** is a `beetleLost: true` flag cleared on purchase the shape you want? Should the jump confirm also appear when the jump is started from the galaxy map route (`session.route`)?
10. **Parked Beetle as a target:** add `BEETLE` to the target cycle (`ship.next`) when on the same world, or keep only the rim arrow and flag line?
11. **Where-line cap:** is capping `S.where` to 22 glyphs when the compass shows acceptable, or should the compass tape narrow instead (`half = 60` → 50)?
12. **`jumpConfirmUntil = 5 s`:** right length on a controller, given the jump charge is already 6 s with its own cancel?
