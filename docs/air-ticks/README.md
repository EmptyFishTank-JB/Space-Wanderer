# Fence posts inside a giant's air

Owner, 2026-12-30: "The fence post lines that we see in gravity cruise would be super useful when inside gas giants. Only they would read meters and kilometers."

Inside a giant's air (Mavis 1102, the ice giant, any giant), the HUD draws the gravity drive's distance ticks again, this time in meters and kilometers. They use the same tunnel along the nose, the same orange and the same fades. There is also a height ladder with the cloud decks on it. The logic is in `src/flight/air-ticks.js` and the drawing is `airTicks` in `src/flight/hud.js` (also called from `hudworld.js` for the other HUD styles). Tests: `tests/air-ticks.test.mjs`.

## The posts

- **Spacing by speed:** 100 m, 1 km, 10 km or 100 km. Each spacing is picked for about 2 posts a second (`AIR_PACE`). Over most of each tenfold step in speed one spacing shows on its own, and across 30% of it (`AIR_BLEND`) the two neighbors crossfade. Their weights are a smooth function of the speed, so nothing pops. At the ship's 0.26 km/s top speed the posts are 100 m apart. A glide gets 1 km, and the gravity drive in the air gets 10 or 100 km. A set fades out when you are nearly still, or when more than about 6 posts a second go by (gone at 12), as the gravity drive's do.
- **Labels:** every fifth post is taller and carries the distance run on the left-hand side ("500 M", "5 KM", "10 KM", "1,250 KM"). The spacing's name ("100 M", "1 KM") sits at the left's inner edge, as "LS" does for the gravity drive.
- **What they measure:** the distance flown through the air along the nose. That is the craft's velocity in the giant's turning frame (its own frame there, so the giant's spin adds nothing) minus the wind at the craft (`c.air.wind`, same frame). The clouds drift with the wind (`haze.js`), so a ship drifting with it passes nothing and the posts hold still. Flying sideways moves no posts, and backing up runs them inward. On the gravity drive in the air there is no air step, so the drive's speed along the nose is used. The run starts from 0 on entering a giant's air, after 4 s without being drawn, or in another giant.
- Inside a giant's air the gravity drive's own light-second ticks give way to these. Elsewhere they are unchanged.

## The height ladder

Owner, 2026-12-30: the ladder between decks is wanted (not just optional); spaced by vertical speed like the posts. It sits on the right, between the pitch ladder and the altitude gauge. Ticks are 500 m, 2.5 km or 10 km apart, picked by the vertical speed through the air (`LADDER`: about 0.25 ticks a second, `spacingOf`, crossfaded as the posts are). That speed is smoothed over 1.5 s so buffeting doesn't flick it. Every second tick is labeled with its height over the 1-bar level ("-13 KM", "-25 KM", "-40 KM"). The ladder shows 6 ticks of its spacing above and below you: ±3 km in level flight, ±15 km in a dive at ship speeds, ±60 km faster. Its scale zooms smoothly across the crossfade, so deck lines glide and never jump. A caret marks your height. The decks' tops and bases are named lines (AMMONIA, NH4SH and WATER, TOP and BASE). Their heights come from `giant-scale.js deckPressures` on the giant's own newest layout (`atmosphere.js LAYOUTS[2]`, scaled by each giant's scale height). The lines slide down as you climb and up as you dive, so you can read the empty layers between decks (about 12 km and 18 km on Mavis 1102). The ladder sits 30 px above the nose's line from the helm, or below it where the nose sits high (the chase view), so it stays clear of the pitch ladder's caret. While the Redline panel is up deep in the air (`redline-hud.js PANEL`, in the same place) the ladder steps aside and only the posts remain.

## The setting

The ship's FUNCTIONS panel has **Giant air posts**: posts and height (the default), posts only, or off. It is kept in the browser (`space-wanderer.airTicks`).

## Cost

Per frame, up to 8 posts × 2 sets × 2 sides (one fill each: `line` draws a straight run as one rectangle), at most a few labels, and about 13 ladder ticks a set (two while crossfading) plus the deck lines. Label fades are rounded to eighths, so `gfx.js textRunOf` keeps their pictures (one `drawImage` each after the first two frames). The test caps the drawing below 600 fills on a recording context, where nothing is cached.

## Shots

`node tools/air-ticks-shots.mjs [--realgpu] [--off]` writes to `docs/air-ticks/shots/`. Views: Mavis 1102 level at 14 km at 0.25, 2.5 and 25 km/s through the air (the 100 m, 1 km and 10 km posts); diving at 40° through the ammonia deck's base (-13 km); in the gap over the NH4SH deck's top (-26 km); and level in the ice giant (10 km). Files ending in `-off` are the before pictures (`mavis-level-off`, `mavis-dive-off` and `ice-level-off` were taken on main before the change, the rest with the setting off). These were taken on SwiftShader; none are from a real card yet.
