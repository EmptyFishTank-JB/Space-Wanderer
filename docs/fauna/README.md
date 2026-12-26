# Fauna

*Fauna pass, 2026-12-26, on main `72f6998`. The owner: "The current fauna as well, the boxy animals need some attention", and "Leave the Mavis fauna
alone for now." This page lists every animal in the game, says what changed, and explains how to bring in a creature of your own from Blender.*

## Every animal in the game

| Who | Where | Kind | How it was drawn (main `72f6998`) | Spawned by | Now |
|---|---|---|---|---|---|
| **Plain beasts**: the herds of every world with life of its own making | earth-like worlds, and worlds with signs of life under an atmosphere: the generated ones, Tamsin, Damian's islets, Nyxar | grazers | **boxes**: 14 flat triangles (a body box, a head wedge, four stick legs), one of four hides, legs swung by four steps. Processor: `render.js detail`. Card: `gpu-last.js herdBeasts` / `beastMesh` (models pass, `MODE.herd`) | `render.js detail`'s herd layer: cells of 110 m, one herd in 22% of them (`hash(i, j, seed + 3·977)`), not in the sea or a city, 3 + h1·5 beasts walking circles 6 + 3b m out at 0.04 rad/s round the herd's ground, seen to 520 m | **On the card: detailed species** (`src/flight/wild-herds.js`), the same count, places, circles and headings. The processor still draws the boxes (unchanged, as the owner's rule says). `?wildfauna=0` brings the boxes back on the card |
| **The Frosthorn** | Kelvaris | grazer | Blender model, 12,680 / 1,390 / 396 triangles, card only (`src/flight/herds.js`, `gpu-herds.js`, `src/fauna/frosthorn-rig.js`) | `herds.js herdAt`: cells of 260 m, density 0.3, 4 to 10 a herd; wanders, grazes, flees | Unchanged model and behavior. **Feet on the slope** (the ground's rise under each animal, `slopeIn`), and **made ready ahead** (no first-sight hitch, below) |
| **Aero-glint** (spawn and adults) | Mavis 1102's air | drifter | procedural polygons (`src/flight/fauna/glint.js`: 42 triangles a speck, 1,196 an adult) | `fauna.js`: round each aerostat, and roaming groups by pressure band | **Untouched, pinned** |
| **Vesper Ray** | Mavis 1102's cloud deck | flier | procedural (`vesper.js`, 780 triangles) | `fauna.js` pods | **Untouched, pinned** |
| **Keelhook** | Mavis 1102's storm | hull gripper | procedural (`keelhook.js`, 817 triangles); grips hulls (`fauna.js gripStep`, pilot) | `fauna.js` roaming clusters | **Untouched, pinned** |
| **Knockbell** | Mavis 1102's lower clouds | drifter | the owner's Blender model (`assets/fauna/knockbell/`, 5,004 triangles), posed on the card (`gpu-skin.js`, `src/fauna/knockbell-pose.js`) | `fauna.js` | **Untouched, pinned** |
| Unused shapes | none | | `manta.js`, `driftbell.js`, `veilbell.js`, `hookbeetle.js`: made for other fauna, not spawned | | Untouched |
| The Ossuar's brood | derelict hulks, on foot | creatures (not a people) | the aliens' body and sprite system (`src/aliens/ossuar.js`, `src/walk/site.js beast`) | the site's guards on a wreck | Not part of this pass (an indoor people-like creature, not a boxy animal) |
| City flyers, the menu's fliers | cities, the menu scene | vehicles | | | Not fauna |

`tests/mavis-fauna-pin.test.mjs` pins Mavis's creatures as main draws and moves them: their 17 source files byte for byte (fauna.js, the shapes,
the Knockbell's model, motion and pose, `gpu-skin.js`), every kind's mesh at every frame of its animation, and where a seeded population puts them
round each aerostat at three times. A change fails it; if the owner asks for one, the pins change with it. No new Mavis models were made in this pass
(the owner allowed them only as a preview outside the game, last, if time allowed: it did not).

## The animals of the generated worlds

Each world with this life has a **roster** made from its seed (`src/fauna/wild.js`): three herd species, a flier and, where it has seas, a shore
animal. Each species is a **family** (one Blender model with every optional part on it) and a **genome**:

| Family (role) | Model | Triangles (all options; lod0 / lod1 / lod2) | Legs | Options | Proportions stretched |
|---|---|---|---|---|---|
| `grazer` (large) | a heavy plains grazer, 1.7 m at the shoulder, hooves, a tail tuft | 9,788 / 1,112 / 493 (5,753 / 754 / 307 bare) | 4 | mane, lyre horns or sweeping horns, dorsal plates, tusks | legs, body, neck, girth, horns |
| `strider` (browser) | long legs and neck, 1.4 m at the shoulder, big ears | 5,448 / 734 / 359 | 4 | mane, antlers or spiral horns, a neck frill | legs, body, neck, girth, horns |
| `skitter` (runner) | a small six-legged runner, 1.1 m long, shell segments, mandibles | 2,734 / 539 / 239 | 6 | antennae, dorsal spines | legs, body, girth, antennae |
| `glider` (flier) | 3.2 m across two-part wings, a tail fan, a beak | 1,740 / 351 / 183 | (tucked) | a crest, tail streamers | body, girth, wingspan |
| `wader` (shore) | a seal-like swimmer, 2.8 m, fore flippers, a fluke | 3,525 / 515 / 288 | flippers | a dorsal fin, tusks, a brow knob | body, neck, girth |

- **Varied by the world's seed**: which options a species carries (horns of one kind at a time), its proportions (`ROLES` in `wild.js` has the
  ranges, e.g. legs 0.85 to 1.15 of the model's), its size, and its **colors**: the coat drawn toward the world's own ground color (so it reads as of
  the place), a hue of its own, a paler belly, stripes or spots or neither, horn and bare skin, eyes mostly dark (a world's in seven has bright ones).
- **Leg counts** come by family: four for the grazers, six for the runner, wings for the flier, flippers for the shore animal.
- **Herds**: each herd of the detail pass is one of the three herd species by its own hashes (40% large, 35% browser, 25% runner); its count, places,
  circles and headings are exactly the plain beasts' (`tests/wild-fauna.test.mjs` checks the numbers against `render.js detail`'s). Nothing is saved:
  saves stay valid. The last beast of a big herd is often a young one. They walk at the circles' pace (0.24 to 0.72 m/s), and the slow ones graze
  with their heads down now and then.
- **Flocks** (new, card only): cells of 700 m, one in 22% has a flock of 3 to 8, wheeling 35 to 85 m round at 8 to 12.5 m/s, 28 to 95 m over the
  ground under each bird (over the sea, its surface), beating their wings a few seconds and gliding, banked into the turn. Seen to 1.4 km.
- **Shore groups** (new, card only, worlds with seas): cells of 420 m whose point is sea with land within 90 m; 2 to 6 animals, some swimming round
  in the shallows (their backs a hand over the surface, the card's sea over the rest), some hauled out on the beach above the water's edge.
- No concept art exists in `assets/concepts/` for generated worlds' fauna, so the shapes follow living animals' build (weight over the legs, joints
  where they bend), adapted, none copied. Kelvaris's and Nyxar's sheets (`assets/concepts/kelvaris/`, `assets/concepts/nyxar/`) are for those worlds'
  own species (the plan's W6). **Nyxar** has its own species (next section), in place of the families.

### Nyxar's own animals

From the owner's sheets (`assets/concepts/nyxar/`), adapted: `tools/blender/nyxar_fauna.py` builds them (bpy), `tools/fauna-import.mjs` packs them,
`src/fauna/nyxar.js` colors them (masks textures, as the families') and `wild-rig.js` moves them. Card only; the processor keeps the plain beasts.

| Animal | Size | Triangles (lod0 / 1 / 2) | Runs on | Where |
|---|---|---|---|---|
| Tar Strider | 8 m to the head, 11 m long | 8,736 / 1,348 / 461 | herds of 2 to 5, four legs | everywhere, most by the lakes |
| Tarback Beetle | 2.5 m shell | 8,469 / 1,193 / 297 | herds of 3 to 8, six legs | everywhere, most by the lakes |
| Mist Hound | 1.2 m shoulder | 6,719 / 877 / 293 | packs of 3 to 6, four legs | mostly in the fog canyons (version 3's ground) |
| Methane Skimmer | 7 m span | 4,596 / 841 / 283 | 1 to 4, 14 to 48 m up | everywhere |

Shots: `node tools/nyxar-fauna-shots.mjs` to `docs/worlds/kelvaris-nyxar/nyxar-fauna/`. Not yet: the other eleven, wading, the hound's stalking and
calls, the Skimmer keeping to the lakes. Lakes exist only below terrain version 3 and canyons only on it, so no one picture has both.

### How they are drawn

- Every animal is an instance of its species' mesh in the models pass (`gpu-models.js`), posed by its own row of the xf table (the Frosthorn's
  path): 12 floats a part. **Lit like the models**: texels, smooth normals, the star, the sky and the ground's light.
- **Levels of detail** with a dithered crossfade inside a band round each size (`gpu-herds.js herdLevels`): the full model from 70 px long for the
  large grazer (64, 52, 56 and 64 px for the others), the light one from a third of that. Each family's three levels keep its silhouette.
- **Feet on the slope**: each animal keeps the ground's height at its own place and its rise east and north (found again only once it has moved 15 cm),
  and the rig puts each foot on that slope: a planted foot stays planted, uphill or down; the body leans with the ground, less than it does. A
  six-legged runner's splayed legs swing out or in at the hip for the ground's rise across them. The Frosthorn gets the same.
- **Contact shadows**: the dark screen-door disc under each, sized to the species (half its length, its width); none under a flier or a swimmer.
- **Instanced**: one mesh a level a species; the animals of a picture are a handful of draws.
- **The processor path is unchanged**: the plain beasts as ever (`render.js detail`); the flocks and shore animals are the card's alone.

### Motion (`src/fauna/wild-rig.js`)

Legs solved as the Frosthorn's (two bones and a foot in the fore-and-aft plane), with gaits by leg count: a four-beat walk and a gallop for four legs,
a tripod for six. **Walk, run, graze** (the neck turned so the muzzle reaches the ground: worked out from the model's `muzzle` landmark), **idle** (look
about, ears flick, tail swings, breathing). **Fly**: wings beat (the outer part lagging, folding a little on the upstroke) or glide with a dihedral,
banked by the turn. **Swim**: the rear and fluke undulate, the flippers sweep; on the beach, lying with the head down, shifting now and then.

### Made ready on approach (no first-sight hitch)

The Frosthorn's first sight cost about 240 ms on the owner's card (W5): its polygons unpacked (190 ms in Node here) and its full level baked (230 ms)
in the frame it first appeared. Now `src/fauna/herd-warm.js` makes every species of the near world a slice at a time from the moment the ground is
drawn (300 km up, `render-post.js groundBody`), on the card's frames: the module's fetch, the texture (rows at a time, its smaller copies too: the same
texels as `mipsOf`), the polygons (and a wild species' recoloring and stretching), each level baked under the label the draw uses, and its card copy
sent up in a frame of its own. The first frame that draws an animal finds everything made (`tests/wild-fauna.test.mjs`: it bakes nothing new but the
ground discs). An animal wanted before its species is ready (you load a save beside a herd) waits invisibly and fades in over 1.2 s when it comes; the
warm-up then works 6 ms a frame instead of 2.

Measured here (Node, the container's 4 cores shared with other agents' test runs, so the spikes are the machine's): the Frosthorn and Tamsin's five
species take about 650 to 1,150 ms of work in all, spread over about 100 to 120 frames; a call's median is 4.6 ms against its 2 ms budget (a slice
overshoots on cold code), the worst 35 to 54 ms (a collector pause or another process). Each slice is about 1 ms of work on average. On the owner's
card these numbers will be smaller; the first-sight frame no longer does any of it. The data modules' parse (`src/fauna/data/*.js`, 0.2 to 2.2 MB)
happens when the fetch lands, during the approach.

### CPU cost a picture

Placing and posing (`tools/fauna-shots.mjs` measures it in the page): with a herd in view and the flocks round, 0.15 to 0.6 ms to place
(`wildAnimals`: 15 to 26 animals) and 0.13 to 0.76 ms to make their instances and poses (`herdInstances`), in SwiftShader's page on this machine
while other agents' test runs shared its four cores (the low ends are the quiet runs). Node, quiet: 0.33 and 0.39 ms for 22 animals.

Frame time, SwiftShader (not the card's numbers): Tamsin with the large herd in view, 1,033 ms median (1,150 p90) with the animals against 833 ms
(1,083) with the plain beasts. A close view puts up to 52,000 polygons of animals in the models pass; SwiftShader feels that, a real card should not.
The golden run on the owner's RTX 3060 Ti (`--realgpu`) is the coordinator's to take.

## Your own creatures

Model a creature in Blender and bring it into the game:

1. **Start from the example** (or your own file): `bpyenv/bin/python tools/blender/fauna_example.py out/my-creature.blend` makes a .blend with the
   armature, the three levels, a texture, an `eye` material and a `muzzle` empty, all named as the exporter wants (plain shapes: replace them).
2. **Format** (`tools/blender/export_fauna.py` has it too):
   - **Scale and frame**: meters; facing **+X**, **Z up**, the feet on **Z = 0**, the origin on the ground under the middle of the body. (The game's
     +y is the animal's right: Blender's -Y. The exporter turns it over and rewinds the triangles.)
   - **Rig parts**: one armature; each bone is a rigid part, its **head the pivot**. Name them as the rig knows them: `body` (the root), `neck`, `head`,
     `tail`; legs `fl`, `fr`, `hl`, `hr` (and `ml`, `mr` for six), each `<leg>_up`, `<leg>_low`, `<leg>_foot` (hip to knee, knee to ankle, ankle to the
     ground); a flier's `wing_l_in`, `wing_l_out`, `wing_r_in`, `wing_r_out`; a swimmer's `rear`, `ffl_up`, `ffl_low`, `ffr_up`, `ffr_low`. Any other
     bone (ears `ear_l`/`ear_r`, horns, a crest) rides on its parent. The meshes are weighted to the bones; each triangle goes wholly with the bone that
     holds most of its weight.
   - **Animation**: not exported. The game's rig (`src/fauna/wild-rig.js`) animates walk, run, graze and idle (legged), flap and glide (flier), swim
     and rest (swimmer) from the bones' names and places. Put an empty named `muzzle` at the mouth: grazing brings it to the ground.
   - **Levels of detail**: collections `LOD0`, `LOD1`, `LOD2` (or mesh objects named `*_lod0`, `*_lod1`, `*_lod2`); the same bones for all three.
     Budgets: about 12,000 / 1,500 / 400 triangles for a large animal, less for a small one. Keep the silhouette at every level: the crossfade is
     between them.
   - **Materials and texture**: one image texture for the whole creature (the first Image Texture node found; saved as `textures/<id>.png`); the
     materials' names become its materials. A material named `eye`, or with emission, is its own light; one whose name ends in `_2s` (or with
     backface culling off) is two-sided (fur blades, membranes).
3. **Export**: `blender my-creature.blend --background --python tools/blender/export_fauna.py -- --id my-creature --kind grazer` (kinds: `grazer`,
   `runner`, `flier`, `swimmer`). It writes `assets/fauna/my-creature/` (`geometry.json`, `geometry-lod1.json`, `geometry-lod2.json`,
   `materials.json`, `textures/my-creature.png`).
4. **Import**: `node tools/fauna-import.mjs my-creature` packs it into `src/fauna/data/my-creature.js` (positions to 1/4000 m, the texture to 256
   colors).
5. **Put it on a world**: a record in `SPECIES_HERD` (`src/flight/herds.js`), as the Frosthorn's, with
   `pose: poseFor('grazer', MODEL.landmarks)` (`src/fauna/wild-rig.js`) and `load: () => import('../fauna/data/my-creature.js')`, the world's id in
   `worlds`, and its herd's size, spacing, speed and reach. The warm-up and the draw take it from there.

(A new **wild family**, recolored per species, is the same with a masks texture in place of colors: `tools/blender/faunalib.py` explains the masks,
`tools/blender/wildfauna.py` makes the five, and `wild.js ROLES` lists which roles use which family.)

## Shots

`node tools/fauna-shots.mjs` (`--realgpu` for the installed Chrome on a real card; `--only name,name`; `--clouds high`), at 1X on the HIGH preset, on
Tamsin (Gauss's system). On SwiftShader the 3D clouds are off by default and the card's frame watchdog is kept from firing (Tamsin's frames take over
1.5 s there; the tool says so in its header). In this folder:

- `<role>-before.png` and `<role>-after.png` (`large`, `browser`, `runner`): the same beast, the plain box and the species.
- `<role>-close-side.png`, `<role>-herd.png`, `<role>-beetle.png` (beside the Trailglass Beetle), `herd-before.png`.
- `sequence-1.png` to `sequence-6.png`: a herd moving, half a second apart.
- `flock.png`, `flock-close.png`, `flock-close-2.png`: the flier.
- `shore.png`, `shore-swim.png`, `shore-beach.png`: the shore animal.

## Files

New: `tools/blender/faunalib.py`, `tools/blender/wildfauna.py`, `tools/blender/export_fauna.py`, `tools/blender/fauna_example.py`,
`assets/fauna/wild-{grazer,strider,skitter,glider,wader}/`, `src/fauna/data/wild-*.js`, `src/fauna/wild.js`, `src/fauna/wild-model.js`,
`src/fauna/wild-rig.js`, `src/fauna/herd-warm.js`, `src/flight/wild-herds.js`, `tools/fauna-shots.mjs`, `tests/wild-fauna.test.mjs`,
`tests/mavis-fauna-pin.test.mjs`.

Changed: `tools/fauna-import.mjs` (masks textures, the families' header, landmarks), `src/fauna/herd-model.js` (as jobs), `src/fauna/frosthorn-rig.js`
(the slope), `src/flight/herds.js` (the ground's rise at each animal), `src/flight/gpu-herds.js` (the warm-up, the slope, discs by size, the fade-in),
and two shared files kept small: `src/flight/render-post.js` (four imports; the world and eye noted in the herd sink; the wild animals in place of
`herdBeasts` in `sceneOnCard`; a `groundBody` that runs the warm-up) and `src/flight/gpu-models.js` (`bakePolysGen` cuts its polygons a slice at a
time too).
