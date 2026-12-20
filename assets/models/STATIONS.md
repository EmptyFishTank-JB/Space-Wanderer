# Stations from Blender: exteriors

> **drum2 (2026-12-20):** the default drum below is built (`tools/blender/models/drum*.py`, `src/models/hd/drum*.js`, README "The station"): the numbers in the tables are the redesigned drum's. The importer for `assetType: "station"` is still to come; the game reads the built models through the hd pipeline (`src/flight/drumhd.js`), the lamps from the landmarks in code (`src/flight/drumlamps.js`) and the pads' lifts and bays from `src/flight/bays.js`.

How to model a station's **outside** in Blender and hand it over, in the same spirit as the vehicles in [README.md](README.md):
meters, the same axes, polygons and parts, pivots in the same format, and landmarks the game can read. **The importer for
stations is coming** (`tools/model-import.mjs` takes `assetType: "vehicle"` only today); this is written so you can model to it now,
and so the importer can map onto what the game already defines. Everything here that is a number is taken from the code as it is:
`src/flight/world3d.js` (`STATION`, `PADS`, `PAD_SIZES`), `src/flight/models.js` (the station mesh and its lamps),
`src/flight/render.js` (`lampColor`), `src/flight/carrier.js` and `src/flight/aerostat.js` (the aerostat carrier and spire).
Concourses (the walkable inside) are in [CONCOURSES.md](CONCOURSES.md); characters in [CHARACTERS.md](CHARACTERS.md).

## 1. What the game has today

The default station is a **drum** turning on its axis, with a **slot** in its front face and a **hangar** inside:

| | meters |
|---|---|
| Drum | a cube 1800 long and 1800 across (drum2, 2026-12-20): the 4 long edges chamfered to a regular octagon (apothem 900, a side 745.6), every rim edge chamfered back half a side (372.8) into both faces; the end plates are octagons of apothem 527.2. It is the collision solid (`hullDepth`) |
| Slot (the docking mouth) | 200 wide x 54 high, in the front plate (x = +900), centered on the axis; a **tunnel** 150 long leads from it into the hangar |
| Hangar | an octagonal prism, apothem (axis to each face) 330, from x = -760 to x = 750 (1510 m) |
| Spin | 360 degrees in 75 s (4.8 degrees a second) about the axis, the whole drum, the slot turning with it |
| Pads | 40 of them: five down each of the hangar's eight faces (floor, walls and ceiling: there is no gravity in the hangar), see section 4. Each is a lift over a bay (36, 48 and 66 m deep by class) in the wall between the hulls (`bays.js`; models `drum-bay-s|m|l`) |

The aerostat carrier (five 140 m square pads on a truss deck slung between two gas envelopes) and the aerostat spire (four pads
on a tower) are the other two station kinds, in `src/flight/carrier.js` and `aerostat.js`; the same rules apply to them, with
their own pads and no slot.

## 2. Frame, scale, origin

- **Units**: meters, true size. A station is hundreds of meters to kilometers across; do not scale it down to "look right" in Blender:
  the game's craft are 10 to 170 m long, pads are 40 to 170 m, and the pad sizes and the slot are what ships are fitted against.
- **Axes** (as the vehicles: **+X fore, +Y starboard, +Z up**, with Blender's +Y to port so the exporter turns Y over). For a
  station, **+X is the axis of the drum, pointing out of the docking slot** (the front plate is at the +X end), **+Z is up as you
  fly in** (the "up" of the station's own frame at spin angle zero), +Y starboard.
- **Origin**: on the axis, at the middle of the drum's length (x = 0 is half way along; the front plate is at x = +900 for the default
  drum, the hangar's back wall at x = -760). Never at a corner or on the ground.
- **Spin**: a station's whole body turns about +X; angles and rates are Blender's, **positive counterclockwise seen from the +X end**
  (the same statement the vehicles make about +Z). The importer settles the sign once against the game's own station and a test
  pins it. Model the station at **spin angle 0**, with the slot's long side along Y.
- **Winding and polygons**: exactly as the vehicles: every `exterior` polygon wound outward (Newell's normal out of the solid), any
  number of corners, at most 4 decimals. Interior surfaces (the hangar, the tunnel, the pads) go in `interior`, wound **toward the
  inside** of the space they bound, and are only drawn when you are in it.

## 3. Levels of detail

Three models, one frame (the same origin, axes, landmarks, pads, pivots). All three carry the **same** `landmarks` and `pivots`
(the importer refuses otherwise, as for vehicles) and every part a pivot turns.

| LOD | Triangles | Interior | Use | Switches |
|---|---|---|---|---|
| `lod0` full | 40,000 to 150,000 (the built drum: 33.5k hull + 32k hangar and tunnel, a separate model drawn only near the slot) | yes: hangar, tunnel (the pads are lifts, their own models) | within about 4 km of the 1.8 km drum, and always when inside it | to `lod1` when the drum's apparent diameter falls below **90 px** (a dithered crossfade over a band of +-25 %) |
| `lod1` medium | 6,000 to 20,000 (built: 10.3k) | no | out to about 25 km | to `lod2` below **16 px** (crossfaded) |
| `lod2` silhouette | 300 to 800 (built: 738) | no | farther than that: a single material, the outline and the slot's dark mouth, the spin visible in its marks | to a point light (the beacons only) below **3 px** |

The distances are for the default drum (a diameter of 1800 m): **apparent diameter in pixels = 2 R x 222 / distance** on the 320 x 180
picture (the camera's focal length is 222 px). Scale the distances with the station's size, not the pixels. Switch with about 15%
hysteresis so a station at the boundary does not flicker. Lamps and beacons are **not** geometry in `lod2`: they are listed in the
landmarks and drawn by the game as points, so keep them out of the silhouette mesh. The silhouette must keep the outline within
about 2% of `lod0`'s so there is no pop.

The files, as for vehicles: `geometry.json` (lod0), `geometry-lod1.json`, `geometry-lod2.json`, and `materials.json`.

## 4. geometry.json for a station

```jsonc
{
  "schema": 1, "assetType": "station",             // the importer refuses anything else
  "station": {
    "id": "drum-1", "name": "Drum", "kind": "drum", // "drum" | "carrier" | "spire" | "ring"
    "axes": { "x": "fore", "y": "starboard", "z": "up" }, "units": "meters",
    "bounds": [[xmin, ymin, zmin], [xmax, ymax, zmax]],
    "lod": 0,
    "spin": { "axis": [1, 0, 0], "rate": 4.8 },     // degrees a second: the whole body. 0 for a carrier or spire
    "landmarks": { ... }, "pivots": [ ... ]
  },
  "exterior": [ { "id": "hull_0", "material": "hull_gray", "vertices": [[x, y, z], ...] } ],
  "interior": [ ... ],                               // lod0 only
  "parts": [ { "name": "hull", "list": "exterior", "faces": ["hull_0", ...] } ]
}
```

### Landmarks

```jsonc
"landmarks": {
  "slot": {                                          // the docking slot
    "mouth": [900, 0, 0],                            // the center of the opening, in the front face
    "axis": [1, 0, 0],                               // out of the slot, away from the station: ships fly in along -axis
    "width": 200, "height": 54,                      // the opening, across (Y) and high (Z)
    "tunnel": { "length": 150, "end": [750, 0, 0] }, // from the mouth to the hangar's front wall
    "frame": 14                                      // the trim round it, m
  },
  "approach": {                                      // the approach corridor, out along the axis from the mouth
    "axis": [1, 0, 0], "from": 250, "spacing": 250, "count": 12   // a ring of lamps every 250 m, to 3 km
  },
  "pads": [
    { "n": 1, "c": [-620, 0, -330], "up": [0, 0, 1], "facing": [1, 0, 0],
      "size": "L", "len": 170, "wid": 127.5, "face": 6 }
  ],
  "lamps":   [ ... ],                                // section 4.2
  "lanes":   [ ... ],                                // section 4.3
  "hangar":  { "faces": 8, "apothem": 330, "x": [-760, 750] }
}
```

**Pads.** Position, facing and size, from `PADS`:

- `c`: the pad's center (m, the station frame); `up`: a unit vector **out of the pad's surface**, which is the docked craft's up (for a
  pad on the hangar's ceiling it points down; "up" is whatever points away from the surface); `facing`: the way a craft's nose points
  when set down, along the axis toward the slot, `[1, 0, 0]` (the painted chevron points that way too); `len` along the axis, `wid`
  across the pad (sideways on its face, at right angles to `facing` and `up`); `face`: which of the hangar's eight faces, numbered round
  the axis in 45 degree steps (0 the +Y wall, 2 the +Z ceiling, 4 the -Y wall, 6 the floor, the odd ones the diagonals); `n`: the pad's number, painted on it and read by the game's traffic and your
  clearance ("pad 14").
- Sizes (`PAD_SIZES`, drum2: 3:4 across to along, the width grown): **S** 40 x 30 m, **M** 80 x 60 m, **L** 170 x 127.5 m. A ship fits the smallest pad it is within 4 m of. The
  default hangar has, on every face, one L (x = -620), two M (-420, -250) and two S (-90, 60): the large deepest in, the small
  nearest the tunnel; nothing stands over a pad or in the column above it to the axis. A new station may have any number of pads; give every one a size from the table, since the game's fitting
  rule (`fitsPad`) works on S, M and L.
- Marked as in the game today: a hazard-yellow border (4 strips, 2.5 / 4 / 6 m wide by size), a dark deck, lamps round the edge
  (3, 5 or 8 along each long side by size), the size letter and number, a chevron toward the slot.

### 4.2 Lamps and beacons

Lamps are small emissive quads (`material` with `emissive: true`) **and** entries in `landmarks.lamps`, which is what the game drives:

```jsonc
{ "id": "slot_l_3", "p": [550.4, 128, 1], "n": [1, 0, 0], "size": [6, 5],
  "color": "#5aff8c", "tag": "slotL",
  "pattern": { "kind": "alternate", "period": 1.571, "group": "slot", "phase": 0 } }
```

`pattern.kind` and what the game does today (`lampColor`):

| tag (what it is) | kind | pattern |
|---|---|---|
| `slotL` (green, on the +Y side of the slot), `slotR` (red, -Y) | `alternate` | the two sides trade: on while `sin(4 t) > 0` for L, the opposite for R; the off side at 30% |
| `chase` (the tunnel's runway lights) | `run` | a light every few meters down the tunnel, 6 steps a second over 10, 1.5 of 10 lit, the rest at 25%; `index` along the run |
| `beacon` (red, on the mast tips and the ends) | `blink` | on while `sin(2.2 t) > 0.7` (about a third of every 2.9 s), off at 20% |
| `approach` (the corridor's rings: green on the +Y side, red on -Y, white-blue above and below) | `run` | 12 rings, `index` 1 (nearest) to 12; the lit one runs **in toward the slot** at 6 rings a second, 1.6 lit of 12, the rest at 28% |
| `padlight` | `flash` | steady at 45% normally; flashing (8 a second, 4 of 16 on) on the pad the pilot is cleared to, and on a pad whose lift is moving (they are the pad lift model's lamps: `bays.js`) |
| `chase` in the hangar (guidance lanes, new in drum2) | `run` | two rows of small cyan lamps either side of each face's pads, every 30 m from the tunnel's end back, the run lights' pattern |
| (none: `kind: "steady"`) | `steady` | always on: windows, name strip, hangar wall rings |

Give your own lamps one of these kinds with `period` (s), `duty` (0 to 1, the lit part), `phase` (s) and a `group` (lamps of a
group share a clock; a `run` group steps its `index` along) and the game will drive them with the same functions. New kinds
need the game to be taught; ask before inventing one.

Colors: **green** `#5aff8c` on the +Y side of a slot and its corridor, **red** `#ff5a50` on the -Y side, white-blue `#c8e6ff` for the centerline, amber
`#ffaa3c` for pad lights, `#78dcff` for the tunnel.

### 4.3 Traffic lanes

`lanes` are the corridors the game's traffic flies, as polylines in the station frame:

```jsonc
{ "id": "inbound_main", "kind": "inbound", "width": 120,
  "points": [[3550, 0, 0], [550, 0, 0], [400, 0, 0], [-360, 0, -240]],  "pad": 1, "speed": 70 }
```

`kind`: `inbound` (a lane from the approach corridor's far end, through `slot.mouth`, to a pad), `outbound`, `holding` (a loop
outside the approach where craft wait for clearance). `width` is the clear corridor (m), `speed` the speed limit (m/s; the game's
autopilot flies the tunnel at about 70). One inbound and one outbound lane per pad or one shared lane with the pad given in `pad`
as a list. For a carrier or spire the lanes are the spiral or the straight in over the pads (`carrierLanes`, `spireLanes`); give
the waypoints the same way.

## 5. Pivots: rotating rings, doors, gantries

The same format as the vehicles' pivots (README.md), with two additions: a pivot may **turn continuously** (`rate`) instead of
swinging between limits, and a pivot may be a **slide**.

```jsonc
"pivots": [
  { "id": "ring_a", "kind": "spin",  "point": [0, 0, 0], "axis": [1, 0, 0], "rate": 4.8,
    "parts": ["habitat_ring_a"], "lamps": ["ring_a_lamp_*"] },          // turns forever, degrees a second
  { "id": "ring_b", "kind": "spin",  "point": [0, 0, 0], "axis": [1, 0, 0], "rate": -2.0, "parts": ["habitat_ring_b"] },
  { "id": "bay_door", "kind": "door","point": [550, 100, 27], "axis": [0, 0, 1], "min": 0, "max": 95,
    "openTime": 6, "parts": ["slot_door_starboard"] },                  // a hinge: swings between its limits, seconds to open
  { "id": "dock_arm", "kind": "slide","point": [0, 0, 0], "axis": [0, 1, 0], "min": 0, "max": 40, "openTime": 12,
    "parts": ["dock_arm_1"] }                                           // moves along its axis, meters
]
```

- `point` and `axis` as for vehicles: the point the part turns about (a slide's `point` is its rest position), the axis a unit vector.
- `kind: "spin"`: `rate` in degrees a second (positive counterclockwise seen from the axis tip, Blender's sign; negative for
  a counter-rotating ring). There are no limits. It adds to the station's own spin. A ring's lamps are named in `lamps` (a list of ids
  or `*` patterns) and turn with it.
- `kind: "door"` (a hinge) and `"slide"`: `min` and `max` (degrees, or meters for a slide), `openTime` seconds from min to max. The
  game opens a door when a craft is cleared through it and shuts it behind, so the part must **not** be in the silhouette at `min`.
- Every part a pivot turns must be in `lod2` too (the silhouette needs the ring to turn), and a pivot's `parts` are whole parts
  (polygons are in exactly one part).

## 6. Blender naming

Work in one collection `station`. The exporter reads **names** and **custom properties**, so these are the contract:

| In Blender | Name | Becomes |
|---|---|---|
| Collection | `lod0`, `lod1`, `lod2` (children of `station`) | the three geometry files; the shared items below sit in `station` itself |
| Mesh objects | any name; the **object name is the part's name** | `parts` (one part per object; its faces are the polygons) |
| Interior meshes | in a child collection `interior` of `lod0` | `interior` list |
| Materials | the game's names (README.md: `lamp`, `screen`, `glass`, ...; emissive materials are lamps) | `materials.json` |
| Empty | `pad_01` ... `pad_40` | a pad. **Its position is `c`; its local +X is `facing`; its local +Z is `up`**. Custom properties: `size` = "S" / "M" / "L", `len`, `wid` (defaults from the size) |
| Empty | `slot_mouth` | the slot. Local +X is `axis`; custom properties `width`, `height`, `tunnel_length` |
| Empty | `approach_start` | where the approach corridor begins; `spacing`, `count` as properties (its +X is the axis) |
| Mesh (a small quad) or Empty | `lamp_<tag>_<n>` | a lamp. Custom properties `kind`, `period`, `duty`, `phase`, `group`, `index`, `color` (its +Z / face normal is `n`) |
| Curve | `lane_<id>` | a traffic lane: its points are `points` (poly or Bezier, sampled every 20 m); properties `kind`, `width`, `speed`, `pad` |
| Empty | `pivot_<id>` | a pivot. Its position is `point`, its local +Z the `axis`; properties `kind`, `rate` or `min` / `max`, `openTime`; the pivoting meshes are its **children** (their object names are the `parts`) |
| Empty | `hangar` | the hangar's origin and orientation, with `apothem` and `faces` as properties |

Check list: the origin on the axis; every pad on a surface with its `up` away from it; every lamp with `kind` and `color`; the three
LODs the same size within 2%; no part at the origin of nothing (every polygon in exactly one part); `Apply All Transforms`
before export; and Blender's own units set to metric, scale 1.0.

## 7. What you can hand over now, and what comes later

Model and name it to the above and export to `geometry.json` the way you do for vehicles (the same exporter flags, `assetType:
"station"`), into `assets/models/<station-id>/`. The importer, the `src/space` mapping (a station's drum, pads and lamps coming from
the model rather than from `world3d.js`) follows; until then the game keeps drawing its built-in drum.
Please do not edit `world3d.js`'s numbers to match a model: if the station is a different size, the model carries it in `landmarks`.
