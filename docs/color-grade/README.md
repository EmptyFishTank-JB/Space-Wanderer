# Color grading by place and mood, and auto exposure

Owner's effects round (2026-12-30/31, `docs/TODO.md` "Effects queued by the owner": color grading; "More effects": auto-exposure). Card only: the processor's picture is as it was.
Built 2026-12-31 on SwiftShader; untested on a real card and in play.

## What it does

**COLOR GRADING** (GRAPHICS row, OFF / SUBTLE / FULL; FULL in every preset). One pass of the card's frame (`src/render/gpu/compose-gl.js` `FS.grade`, run by
`src/flight/render-post.js colorGradeOnCard`) after the tone curve (or the float frame's boundary) and the anti-aliasing, before the palette, the dither and the film look.
Per pixel: white balance and (where it carries it) the eye's exposure on linear light, then a contrast S round middle gray, a tint on the shadows, the midtones (gamma)
and highlights (gain) by channel, and the saturation, dithered by the palette's fixed 4 x 4 order where no palette follows. Every step keeps black black: deep space stays
black and its stars stay points. A neutral grade is no pass at all, so OFF is the old picture to the byte.

The grades are data (`src/render/grade.js` `GRADES`), one per context:

| context | grade |
|---|---|
| deep space (always under the rest) | neutral, slightly cool, a touch of contrast |
| inside the ice giant | cold cyan; deeper, grayer and colder (`iceGiant` to `iceGiantDeep`) |
| inside Mavis 1102 | warm amber; deeper, richer (`mavis` to `mavisDeep`); any other gas giant `giantWarm` |
| sunset on a world with air | warm highlights, a little violet in the shadows (the star from just under the horizon to ~17 degrees up) |
| the night side (near a world, air or not) | blue shadows, less color |
| under water | green-blue, the reds going first; grayer by 80 m (`underwater` to `underwaterDeep`) |
| interiors on foot, by type | the survey ship (clean, slightly cool), a station's concourse (fluorescent, a little green), an aerostat's promenade (golden), the carrier's Keel Gallery (steel, contrasty), the moon pool (teal) |
| Continuum's jump | punchier, a violet cast, by the trip's share of the picture |
| combat alert | the HUD's alert (`hudstate.js S.alert`) at half weight, a warm-red tint over whatever holds |

Where the camera is comes from the frame's options (`src/flight/grade-context.js gradeState`): the nearest giant's air and depth under its cloud tops, the nearest solid
world's star elevation and the camera's height in its air, the underwater pass's depth, the walk's place (handed over with the walk's cover; not at the helm), the jump.
The contexts are laid in layers (space, night, sunset, a giant, the water, an interior, the jump; the alert added on top) and the result eased with a 1.2 s time
constant (`GradeMix`, snapped after a gap of over a second), so diving under the waves or walking off the ship turns the colors smoothly.

**AUTO EXPOSURE** (GRAPHICS row, OFF / ON; ON in every preset; needs TONE MAPPING FILMIC). The float frame's eye (`docs/float-frame/README.md`, `src/render/hdr-look.js EYE`)
extended in three ways:

1. **The meter is a downsample chain to 1 x 1 on the card**, every pixel counted (was 36 point samples in each of 16 x 9 cells): the picture into 80 x 45 blocks (log
   luminance of the lit pixels, weighted toward the middle), their sums into at most 16 x 9, those into the eye's 1 x 1 float texture. Three small passes, no readback;
   the tone pass (the float frame's boundary, or the grade pass) reads the exposure from that texture. A small bright thing moving across a dim view no longer moves it.
2. **The eye adapts to the light itself.** Measured in the game, the station's lit hangar hall averages L 0.139 and p4's sunlit plain L 0.101: the art draws both at one
   brightness, so no meter of the picture alone could tell a dazzle stepping out. Each place has a light key (`grade-context.js lightKey`: 1 in sunlight and in space,
   0.12 on foot and inside a station's hangar, dimmer at night, under water and deep in a giant). The eye keeps the log of the light it is adapted to (picture L times the key)
   and eases it toward the light now, into brighter light in 0.9 s and into the dark in 3.5 s (the eye's light adaptation is quick, its dark adaptation slow); the exposure it
   takes is (light now / light adapted to) ^ 0.6, within [0.3, 2.5]. Once adapted that is 1, so every settled view is as the game draws it; out of the hangar into the sun the
   view blooms (the glare sees the overexposed light over white) and settles; back in it goes dark and opens slowly. Where little is lit (deep space, cover under 0.4) the
   adaptation holds and the factor fades to 1: space stays black, the stars visible. The picture's own dead-band target (stopping down for a star filling the view) is kept
   and multiplied in; the whole exposure is held within [0.25, 2.8].
3. **Interiors and byte frames.** Where the walk's interior is laid over the view after the float frame's boundary, or the frame is bytes, the eye meters the finished
   picture just before the grade pass and the grade pass takes the exposure (an extended Reinhard roll-off of the brights over 1, so white stays white and nothing clips
   harder). The Beetle's aft camera's frames no longer meter the eye or step its clock.

## Pictures

`node tools/grade-shots.mjs [--only ...] [--time] [--realgpu]` (SwiftShader here; `--realgpu` on the owner's card). Each scene held still, drawn with COLOR GRADING OFF and
FULL from the same state: `<scene>-pair.png` (before, after; the alert scene adds the alert held at 1). `exposure-strip.png`: the eye settled in the station's hangar hall, the
camera put on p4's sunlit ground, then 0, 0.25, 0.5, 1, 2, 4 s; `exposure-strip-back.png`: back into the hall, 0 to 8 s. Numbers in `numbers.json`.

## Cost

Grade: one full-frame pass of trivial arithmetic (no loops, one texel fetch, one optional 1 x 1 fetch). Eye: three passes of at most 80 x 45, 16 x 9 and 1 texels (the first
reads every pixel once, at most 6 x 6 a block). Uniforms only, no uploads, no readbacks; the programs are built with the compose and post programs on the loading screen.
SwiftShader numbers are in `numbers.json` (`ms.off`, `ms.on`), for shape only; the RTX run is the coordinator's.

## Rough edges

- The grades and light keys are first guesses for the owner to judge; they are all in `GRADES` and `lightKey`.
- A station's hangar is the only place in flight given the interior key; a ship's or a port's other enclosed spaces are not detected.
- The menu scene and the loading station are not graded (their options carry no grade).
- At night the art already draws the world dark; the night key (0.3 of day) only makes stepping from day into night a little darker for a few seconds.
