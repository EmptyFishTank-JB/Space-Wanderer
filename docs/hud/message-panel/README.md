# The message panel

The owner's direction (2026-12-24): "all the text that gets displayed out across the screen needs be isolated to a panel. It's way too much crap that ends
up on screen for messages."

Before, the HUD said things in seven places: the toast and the craft's own line top left, the comms over the dashboard's left, the prompts over its right,
the transition banners in the middle at y 58, the steer-to-mark cue under the compass, the ground check's word and the glide's and the star's warnings under
the reticle, the help at the top. Now every one of them is a line of **one panel**, and on the view stays only what points at something: the target's
brackets and tag, markers and their labels, the slot and pad, the compass and coordinates, the glide readout, the gauges, the ladder, the reticle.

Pictures (1X render scale, the HIGH preset, renderer GPU on SwiftShader, the classic HUD, UI size 1; `-before` is the game at the merge before this work):

| Moment | Before | After |
|---|---|---|
| The glide's end over Earth: the cue, the approach prompt, GLIDE COMPLETE, a comms line | `glide-before.png` | `glide-after.png` |
| The Beetle at thin ice, from behind: "Thin ice nearby" said every 0.25 s, a too-steep warning, a comms line | `thin-ice-before.png` | `thin-ice-after.png` |
| Arrival after a real jump (Continuum): the arrival's toast and comms, a hail, the fuel low | `arrival-before.png` | `arrival-after.png` |
| The message log: the comms panel's LOG tab after those three | | `log-after.png` |

Made by `node tools/message-panel-shots.mjs [--before] [--style classic|console|visor|cluster|halo] [--realgpu]` (`--before` serves the touched files as
git HEAD has them).

## Code

| File | What |
|---|---|
| `src/flight/msglog.js` | pure: `MessageLog` (push, comm, live, history), `classify` (severity from the words), `foldKey` (the repeat key), `gameLog` (the game's one log) |
| `src/flight/msgpanel.js` | the panel: `syncLive` (each HUD frame: the banner that came up, the live warnings), `panelModel`, `layoutPanel`, `drawPanel`, `panelTile` (a style's tile), `liveWarnings`, `safeDropOpen` |
| `src/flight/hud.js` | CLASSIC: one `msgpanel` element bottom left over the dashboard (the `message`, `comms`, `prompts`, `help` and `banner` elements are gone); the safe drop, glide and star warnings no longer drawn in the middle |
| `src/flight/hudstyles/*.js` | each style's `msg`, `comms`, `prompts`, `help` tiles replaced by the panel's tile (CONSOLE `bl`, HALO `bl`, VISOR and CLUSTER `bc`); `index.js` no longer draws the centered banner layer |
| `src/flight/hudworld.js` | the safe drop's flash under the reticle gone (its prompt heads the panel's) |
| `src/flight/craft.js` | `onCraftSay(f)`: a hook on the craft's `say` (two lines) |
| `src/ui/pilot.js` | small: `say` and `comm` (and the feedback's log) also say into `gameLog`; the flown craft's lines through `onCraftSay`; the `msglog` command; `dev.msgs`, `dev.say`, `dev.comm` |
| `src/ui/pilot/hud.js` | one line: `o.msgs = syncLive(gameLog, o, now)` after the feedback's `decorate` |
| `src/ui/pilot/consts.js`, `src/ui/controls.js` | `ship.msglog`, `rover.msglog`, `suit.msglog` → `msglog`; `SHIFT+T`, X+A on a pad; MESSAGE LOG in the help and the hold wheel |
| `src/flight/panels.js`, `src/ui/pilot/panels.js`, `src/ui/pilot/panel-keys.js` | the comms panel's tabs COMMS and LOG |
| `src/flight/glasshud.js` | the Beetle's glass: its comms tile shows the panel's lines |
| `src/ui/walk.js`, `src/walk/render.js` | the walk's toast, prompts and help in the panel at the foot's right |

## The panel

```
┌─────────────────────────────────┐
│▌KOROLEV PORT: YOU ARE CLEARED    │  messages, oldest at the top
│   INBOUND, PAD FOUR              │  (a long one wraps, at most 4 rows)
│▌THIN ICE NEARBY                  │  amber edge: a warning
│▌GLIDE COMPLETE: STEER TO MARK    │  the newest, at the foot
├─────────────────────────────────┤
│ MARK 042° · 6.2 KM · STEER > 15° │  the cue (its parts colored)
│ J ABORT THE JUMP · TO KEPLER: 40%│  the prompts, one line where they fit
│ L LOWERS THE GEAR                │  the idle hint, dim
└─────────────────────────────────┘
```

- **Newest at the foot**, next to the prompts and the dashboard, where the eye goes for "what now"; older lines above it.
- **Severity**: each message has a 1-unit edge in its color: white news, amber warning, red danger (blinking). The words take the same color; the comms
  keep theirs (light blue, yours green) and a banner its class's (green, blue, amber, red). A source that knows says the severity (a banner's class, the
  ground check's, the live warnings); the rest is read off the words (`classify`: collision, heat critical, hull stress, too deep, interdicted... danger;
  thin ice, too steep, mass locked, not enough, cancelled, in the way... warning).
- **De-duplication**: a line's key is its source and its words, lowercased, the numbers folded to 9. Said again while it shows (or within 15 s), it
  refreshes the one line, moved to the newest, with the newest words ("Wading: 1.4 m"); the log counts it (`X12`). The same sentence said as a toast and
  logged as the ship's comms is one line. A live warning (the ground word, the glide breaking, a star close) is said every frame it holds and stays
  0.6 s after.
- **Time**: a message shows at least 6 s (news), 8 (warning), 10 (danger), 14 (comms, as their rows did), or as long as its source asked, then fades in
  three steps over 0.75 s. A new one wipes open from the left in three steps, as the banners did.
- **Cap**: at most 4 messages, each at most 4 rows; the panel's height is capped by its room, the oldest lines give way first, the newest message always
  shows at least its first row, and the live part (cue, prompts, hint) always shows.
- **Help**: while it's up (H, F1, the pause menu's Help), its lines head the panel, which widens for them.
- **The walk** (inside the ship, ports, sites): its toasts (`src/ui/walk.js` `say`, the game's `tell`) are lines of the same log, shown only in the walk's
  panel at its foot's right with its prompts and help (the flight's panel leaves them out).
- **The Beetle's glass** (cab view on the card): the screen HUD is off there; its comms tile shows the panel's lines.
- **Maps**: a full map hides the HUD; what is said meanwhile goes in the log (and the map's own line over it, as before).

Where it sits (UI units; W x H the layer):

| HUD | Where | Widest | Highest |
|---|---|---|---|
| CLASSIC, a ship or the rover | bottom left, its foot 53 over the bottom (over the dashboard), its top under the left column | 0.42 W, never past W/2 - 26 (the reticle's column), 220 at most; left of the docked menu when it is up | to the left column's foot |
| CLASSIC, the suit and the skiff | bottom left, its foot 42 over the bottom (over the target box) | the same | the same |
| CONSOLE | `bl`, over the lip at the left | the same | what is left after three flags |
| HALO | `bl`, left of the radar | to the ring's left edge | 72 |
| VISOR | `bc`, over the radar and the power columns | 0.6 W, 220 at most | to 4 under the reticle |
| CLUSTER | `bc`, between the columns over the foot | the room between the columns, 220 at most | to 4 under the reticle |
| the walk | bottom right | as CLASSIC | 0.6 H |

## The message log

`SHIFT+T` on the keyboard, X+A on a controller (the bindings `ship.msglog`, `rover.msglog`, `suit.msglog`, the command `msglog`; changeable on the
Controls screen like any other) opens the comms panel on its **LOG** tab: every line said this session (the last 200), oldest at the top, each with the
ship's clock and its count, in its severity's color. Up and down scroll it; Q and E (the bumpers) switch COMMS and LOG; `SHIFT+T` again, `M`, Escape or the
menu's back button (B) closes it. The COMMS tab is the comms panel as it was (`M`, X+UP).

## Nothing lost

Every line that showed before shows, with the same words: the toasts, the craft's lines, the comms, the banners (title and sub-line), the cue, the
ground word, the glide's and the star's warnings, SAFE DROP: J, the prompts, the idle hint, the help. What changed is where. Before, the comms rows and
a prompt were cut to fit (VISOR, CLUSTER and HALO sliced them to a width); now they wrap. The golden run's checks of the GLIDE and GLIDE COMPLETE
banners and the `MARK 999° · ...` cue read the feedback's `seen` record, which is unchanged: they pass without an edit. One test changed where the place
changed: `tests/hud-pixel-grid.test.mjs` lists the classic HUD's elements, and `comms`, `prompts`, `message`, `banner` are now the one `msgpanel`.

More pictures (after): the same glide moment in the other styles, `glide-console-after.png`, `glide-visor-after.png`, `glide-cluster-after.png`,
`glide-halo-after.png` (`--style <name> --only glide`). VISOR and CLUSTER keep the panel between the reticle and their foot, so at 320 x 180 they show the
newest message or two over the live part; the log has the rest.

## Numbers

The HUD's drawing, JavaScript only (a canvas that does nothing, so the browser's own fill cost is left out), on a busy frame (a toast, two comms lines, a
banner, the cue, two prompts, a target), 320 x 180 layer, Node 22 in the container, averaged over 1,500 frames:

| HUD | Before | After |
|---|---:|---:|
| CLASSIC | 1,122 µs, 3,621 fills | 850 µs, 3,102 fills |
| CONSOLE | 878 µs, 3,264 fills | 873 µs, 2,745 fills |
| VISOR | 917 µs, 3,567 fills | 980 µs, 2,458 fills |
| CLUSTER | 576 µs, 2,975 fills | 375 µs, 1,983 fills |
| HALO | 694 µs, 2,893 fills | 630 µs, 2,235 fills |

Fewer fills everywhere (one backing for the panel instead of one a row, nothing said twice); the times are within noise of each other or better. The panel
alone (model, layout, drawing): about 0.25 ms a frame in Node; the log's frame sync (the banner, the live warnings, the lines showing) about 7 µs.
These are not frame times on the card: the owner's RTX run is the coordinator's (`--realgpu` on the shot tool).
