# Knockbell handover (fauna, first of its kind)

From the Blender session. The model is `Models/Fauna/Knockbell` (build script `build_knockbell.py`, exporter `export_knockbell.py`). This folder is in the game as `assets/fauna/knockbell/`, not under `assets/models/`, because `tools/model-import.mjs` imports every folder there and refuses an `assetType` other than a vehicle or a track. Move it into `assets/models/` once the importer knows fauna, or point a fauna importer here. There is no fauna importer yet. These files use the vehicles' handover shape (`assets/models/README.md`), with three additions: **bones**, **morphs** and **motion**. The importer can replace `knockbellMesh` (src/flight/fauna/knockbell.js), and the behavior stays in `fauna.js`, changed as described under "Motion" below.

## Files

| File | What | Triangles |
|---|---|---|
| `geometry.json` | the near model (`fauna.lod: 0`) | about 12,500 |
| `geometry-lod1.json` | the far model (`fauna.lod: 1`): the same parts, bones, landmarks and morphs, fewer polygons | about 5,000 |
| `materials.json` | plain colors by name; `glow` is emissive with `tag: "glow"` (the nodes' pulsing green, as render.js's `glow`) | |

- **Frame**: meters, **+X fore, +Y starboard, +Z up** (Blender's Y turned over, as the vehicles'). The **origin is the middle of its length**, as `knockbellMesh` has it. It is 4.39 m tip to foot and 2.3 m across open. The crown (antenna tips) is at the top and the weight at the bottom.
- **Polygons**: `exterior` as the vehicles', wound outward, with at most 4 decimals. The vanes are thin two-sided shells and the cilia are two-sided strips.
- `assetType` is `"fauna"`, and the header is `fauna` (in place of `ship`).

## Parts and bones (the spine)

Every polygon is in exactly one part, and **each part is one bone's**, with the same name. `fauna.bones` lists them with `head`, `tail` and `parent` (rest pose, in the frame above). There are 15 of them:

```
Crown (the head and antennae: the chain's root, at the top)
 > Seg_0 > Node_1 > Seg_1 > Node_2 > Seg_2 > Node_3 > Seg_3 > Node_4 > Seg_4 > Node_5 > Seg_5 > Node_6 > Seg_6 > Weight
```

- `Seg_k` (`stretches: true`) is the stretch of stem between two tiers. It is posed by a **scale along its own axis** (head to tail) and a small **turn** about its head.
- `Node_k` carries tier k: its vanes, cilia, collar and glow rings. It is never scaled, only carried.
- `Weight` is the balance weight, which grows out of the stem's foot through a tapering neck. It is part of the creature, living tissue, not a hung-on accessory: no ring, plain color, no rust.
- The pose is a plain chain. Each bone's head sits at its parent's tail after the parent's pose. Children follow their parent's turn but do **not** take its scale (Blender's "inherit scale: none"). So stretching a `Seg` moves everything below it without stretching the tiers.

## Morphs

`morphs` is a list of `{ name, faces: { faceId: [[x, y, z], ...] } }`. Each lists only the faces it moves, with the same vertex count and order as in `exterior`. Apply morphs in the part's rest space, before the bone pose.

- **`shut_T1` to `shut_T6`**: tier k's vanes folded shut (the diving pose), weight 0 (open) to 1 (shut), blended linearly. Open, a tier's petals overlap into one bloom: a deep cup with a wavy rim and the cilia hanging from it. Shut, they hang down the stem as separate pointed scales with slits between them, each tier over the next, like an upside-down bud. A weight down to about -0.08 overshoots open, which the snap open uses.
- **`wave90`, `waveflip`**: the open rim's travelling wave. The pose is `rest + a*(wave90 - rest) + b*(waveflip - rest)`, with `a = A*sin(phase)` and `b = A*(1 - sin(phase) - cos(phase))/2`. Here `A` is how much wave (the open amount squared) and `phase = 2*pi*t/2.6`. Use them only on the open side (multiply by openness), as the Blender motion does.

## Motion (the user's decisions, 2026-12-18)

The numbers are in `fauna.motion`. The Blender file animates exactly these (a 27.5 s loop).

1. **Knock 1**: the vanes **snap shut** in 0.12 s and the snap **jets it upward**. This replaces the current sinking while shut.
2. It **coasts up, shut, for 1.0 s** (with a slight flutter).
3. **Knock 2**: the vanes **snap open** in 0.12 s with the same force, overshooting to 1.08 open and settling over 0.6 s. This checks its rise.
4. **Drift**: open, the vanes catch the wind and it **sinks slowly** for a while that **differs each time**, before the next pair.
5. **Sometimes it repeats the pair** 1.8 s after the first, to climb higher.

The tiers follow each other by 0.025 s on both snaps (top first), so `shut_Tk = 1 - openness(t - 0.025*(k - 1))`.

**The sound**: the double knock is these two snaps, shut then open, **about a second apart**. The current `knockbellOpen` has 0.26 s between them. The user says it has **no other call**: Knockbells answer each other by instinct, so the "calling" is just the knocking.

**Height** (a jellyfish's, per frame): at each knock 1, `vz += 2.3` m/s; at each knock 2, `vz -= 0.35`. Then every step: `vz += (-(0.6 + 3.0*open)*vz - 0.85*open)*dt`. That is little drag shut, a lot open, and a slow sink while open. One pair climbs about 1.4 m and a repeated pair about 2.5 m.

**Spine**: each `Seg_k`'s scale along itself, with `tk = t - 0.035*k` (running down the stem):

```
s = 1 + 0.035*sin(2*pi*tk/3.4 - 0.7k) + 0.03*open
    + sum over knocks of A*(1 - exp(-d/0.035))*exp(-d/0.42)*cos(2*pi*d/1.3),  d = tk - knock time (0..3 s)
    with A = -0.30 at knock 1 (a squeeze: the tiers drawn together, as a jellyfish's bell) and +0.16 at knock 2 (a stretch); s never under 0.45
```

Each `Seg_k` also has a small sway (turn about X and Z) that grows toward the weight: 2.2 and 1.8 degrees times k/6, with periods of 6.3 and 7.7 s. While shut it also leans 1.5 degrees times k/6.

**Glow** (the `glow` material): `1.5 + 3.5*open + 1.2*open*sin(2*pi*t/2.5)`, in the Blender material's emission units.

## Landmarks

`fauna.landmarks`:
- `crown_tip`, `top_hub`, `weight_foot`;
- `tier_nodes` (each `Node_k`'s head);
- a simple `collision` cylinder: radius 1.15 open, 0.38 shut, the full length.
