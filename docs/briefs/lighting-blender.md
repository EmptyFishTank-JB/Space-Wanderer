# Lighting: what the Blender session should put in each model

The game is getting real lighting (docs/lighting/README.md, the lighting track in docs/TODO.md): filmic tone mapping (done), light baked into the models in Blender (done for the Trailglass Beetle), then small lights that the game places from each model's own light slots, shadows from a few key lights, and the same for the survey bridge, the stations and the hangar. Each step reads the model files. This brief says what to add to them so every model can be lit as well as the Beetle is. Nothing here changes how the geometry is exported. Everything is extra fields in the files you already write (`layout.json` and `materials.json` for an assembly; the same keys under `lights` and `materials` for the racer format).

Units are the exports': meters, +X fore, +Y starboard, +Z up, watts as Blender counts them (a Blender area, spot or point light's `energy`), colors as `#rrggbb` in sRGB.

## 1. Every light is a named slot

A light slot is one entry in the model's `lights` list. The Beetle's `layout.json` already has the shape; keep it and add the fields marked new.

```json
{ "name": "cab_port", "kind": "area", "at": [2.104, -0.194, 2.894], "aim": [0, 0, -1], "size": [0.052, 0.264],
  "color": "#eff9ff", "watts": 4.0, "switch": "cabin_lights",
  "shadow": false, "reach": 3.0, "fill": false }
```

| field | meaning |
|---|---|
| `name` | unique in the model, lowercase with underscores, saying where it is (`floor_aft_port`, `beam_head_stbd`). The game finds a light by name (to blink it, or to tie it to a switch), so a name you change is a name the game loses. |
| `kind` | `point`, `spot`, `area` (a rectangle: the strips and panels), `sun` (only for a model that carries its own sun, a hangar skylight, say). |
| `at` | the light's center, in the model's frame. |
| `aim` | the direction it shines (unit vector). Spot and area only. For an area light the first `size` number runs across the strip, the second along it: say in the line below `size` if your strips run along X. |
| `size` | area: `[across, along]` in meters. |
| `cone`, `blend` | spot: the full cone angle in degrees and the soft edge, 0 to 1 (new: `blend`; the game softens the edge by it). |
| `color` | sRGB hex. A warm lamp is `#ff9535`, a clean white is `#fff6e7`, a cold one `#eff9ff`. |
| `watts` | Blender watts. Keep the Blender scene in meters so the number means the same in both places. |
| `switch` | the control that turns it on (the model's `switches` list; the game drives the switch). No `switch`: always on. |
| `reach` | new: how far in meters it still matters. The game's lights stop there; it is the number to keep a strip from reaching the other end of a long hall. About where the light has fallen to 5% in the render. |
| `shadow` | new: `true` for the few lights that should cast a shadow (a searchlight, the hangar's flood, a lamp post): the game gives shadow maps to a handful, so mark only those. |
| `fill` | the light stands for bounce that the game gets some other way; leave it out of the game's lights (as now). |
| `strength` | new, optional: the intensity the game should use for this light directly if you would rather set it than have it worked out from `watts`, as `candela` (point and spot) or `nits` (area). |
| `flicker` | new, optional: `{ "rate": hertz, "depth": 0..1 }` for a failing tube or a fire. |

Name the groups. The game turns a group on together: use a prefix (`floor_*`, `ceiling_*`, `guide_*`) and list the groups under `light_groups`: `{ "floor_leds": ["floor_port", "floor_stbd", "floor_aft_port", "floor_aft_stbd"] }`.

Give a light for **every** place that glows in your render, even the small ones, so the game can pick the nearest ones to light a surface (the clustered lights of step 3). A strip is better as one area light the length of the strip than as a row of points. Point lights for lamps and glows, spots for beams.

## 2. Emissive paints flagged as light sources

A glowing paint is either just a color that looks bright (an indicator, a screen) or a thing that lights what is next to it (a strip, a lamp panel, lava). Say which, per material, in `materials.json`:

```json
"CabinLed": { "color": "#fff1da", "emissive": true,
              "light": true, "strength": 6.0, "switch": "cabin_lights", "reach": 2.0 },
"ChargeLamp": { "color": "#59f390", "emissive": true, "light": false }
```

| field | meaning |
|---|---|
| `emissive` | as now: the paint glows. |
| `light` | new: `true` when the paint should also light its neighbors. The game turns every face of that paint into a small light for the faces near it (the strips and panels), so you do not have to place an area light by hand for each strip: either way works, an area light named in the list or a paint flagged here, but not both for the same strip. |
| `strength` | new: the Emission strength in the Blender material (W/m² per sr, what the bake used), so the glow in the game is the same as in your render. |
| `switch`, `reach` | as for a light slot. |

Also flag, in the same place, paints that must **not** be lit by the baked light because they are lamps themselves: `"unlit": true` (the game then does not multiply them by the baked occlusion).

## 3. Roughness and metal per material

The game's lighting is diffuse plus a glint. Keep `roughness` and `metallic` on every material as you do now, and add:

| field | meaning |
|---|---|
| `roughness`, `metallic` | 0 to 1, as the Principled BSDF has them. A mirror is 0 and 1. |
| `spec` | new, optional: the strength of the glint, 0 to 1 (Principled's Specular; default 0.5). |
| `bounce_color` | new, optional: the color the surface sends back to its neighbors if it is not its base color (a painted panel under a colored film). |

When the bake runs, metals are made rough and mostly diffuse so they do not bake black (tools/blender/bake_beetle_light.py). A brushed alloy that should bounce light on the walls of a cab wants a `roughness` over 0.4.

## 4. An optional second UV set for lightmaps

Per-vertex baking works well where the mesh is dense (the Beetle). Big flat panels have few vertices, so their baked light can only be a smooth ramp between the corners; a floor or a wall with a pool of light on it needs a lightmap. Where a model has big flat areas that should carry detailed light (a hangar floor, a station's decks, a cab's wall panels):

- add a **second UV map**, named `lightmap`, unwrapped with **no overlaps** and **no tiling**, every face inside the 0 to 1 square, with a margin of 2 texels at the size you expect;
- one island per large panel or room; small greebles can share an island (they take the per-vertex bake);
- texel density about 1 texel per 4 cm for a cab or a cockpit, 1 per 25 cm for a hangar or a deck;
- export it as `uv1` next to the existing `uv` in the geometry file (same layout, same face order);
- say, per part, whether it takes the lightmap or the per-vertex bake: `"bake": "uv1"` or `"bake": "vertex"` on the part row.

The game bakes the lightmap itself with the same script (it will gain a texture target), so nothing is baked in Blender by you. The second UV set is all that is needed.

## 5. Per model

Not every model needs everything. In order of what the lighting track does next:

| model | what to give it |
|---|---|
| **Trailglass Beetle** | has its lights and emissive paints. Add `reach`, `shadow` (the two searchlights and the headlamps: yes) and `light: true` for the cab strips' paints (`CabinLed`, `NightLampLed`) if you want the paints to be the lights instead of the area lights in `lights`. Say which strips run along X in `size`. A second UV set for the cab's floor and walls. |
| **Survey ship, its bridge and cockpit** | a light slot for every panel and strip you see lit in the renders of the bridge, switches for the red alert, the work lights and the dim night state; emissive paints flagged for the screens; the big consoles' faces on the lightmap. |
| **The hover racers' cockpits** (`assets/models/hover-*`) | the screens and the board as `light: true` paints, the cockpit's strip lights as slots, `switch` for the night state. |
| **Stations, the hangar and the pads** | the floodlights (`kind: spot`, `shadow: true` for the few big ones), the pad rings and chase lights as slots (they blink: name them by position, `pad_ring_03`), the bay's strip lights, windows that let sun in as `kind: area` with `switch: "daylight"`. The hangar's floor and walls want the lightmap. |
| **Ships' exteriors** | nav lights (red, green, white) as point slots with `switch: "nav"`, landing lights as spots, thruster glows as points with `switch: "thrusters"` and a `reach` of a few meters (they light the pad). |

## 6. What the game does with it

- Step 2 (done for the Beetle): `tools/blender/bake_beetle_light.py` bakes ambient occlusion, the lights-on bounce and a sky bounce per corner; the card multiplies the occlusion in and adds the bounce by the lamp switches and daylight.
- Step 3: the game collects every model's light slots and flagged paints near the camera into a small list of clustered lights, and lights each surface from the few nearest, with an emissive strip lighting what is near it.
- Step 4: shadow maps for the lights marked `shadow`.
- Step 5: the survey bridge, the stations and the hangar get the Beetle's treatment (bake plus lights).

If you are in doubt, add the light and name it: an extra slot costs nothing until the game picks it.
