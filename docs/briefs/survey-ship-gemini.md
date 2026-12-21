# Survey ship concept brief (for Gemini)

Paste everything below the line into Gemini. The images to attach are listed at the end.

---

## What I need

Concept renders of the player's **long-range survey ship** for my space game. These renders will guide a high-detail Blender model, so I need to see the shapes, panels and mechanisms clearly. It must be an original design, not a copy of a ship from any existing game or film.

The game renders at a low pixel resolution (320×180, upscaled, with a limited palette and dithering), but the models themselves are highly detailed, like a high-poly hero model shown through a retro filter. The ship has to read as a strong silhouette at low resolution, and also hold up close.

## The ship

- **Role:** a single-pilot deep-survey ship. It's the player's home for long expeditions: it lands on planets, launches a surface rover, a small aerial skiff and survey drones, and carries labs, a hydroponics bay and living quarters.
- **Size:** about **138 m long**, about **60 m wide** across the main hull, and about **25 m tall** standing on its landing gear.
- **Overall shape:**
  - a wide, flat top deck over a deeper belly that hangs below it;
  - two flat tines run forward from the deck to blunt tips, with survey sensors in them and an armored sensor window between them;
  - two large thrusters sit in the rear corners of the hull, with an inboard engine housing between them;
  - a deckhouse amidships-aft, with a raised bridge tower on top whose glazed canopy looks forward along the whole ship;
  - a mast with antennas and survey dishes behind the bridge.
- **Feel:** a practical working ship, not a warship. Industrial and well used: panel lines, access hatches, maintenance walkways, ladders, sensor domes, stenciled markings and warning stripes. Light gray hull with darker gray mechanical areas and orange or yellow safety accents.
- **Windows:** every window has an armored shutter. Show some open and some closed.

## The key requirement: getting the rover in and out

The ship carries a six-wheeled surface rover called the **Beetle** (reference attached):
- **8.3 m** long, **4.05 m** wide, about **4 m** tall;
- a large glass canopy over the front cab, and a payload deck at the back.

The rover must be able to leave and re-enter the ship when it's landed. Please show **both options** so I can choose:

1. **Belly lift (preferred).** An unpressurized rover bay is low in the hull, on the port side behind amidships. Its floor is a platform about **9 × 6.5 m**, lowered to the ground and raised back by four screw jacks. The rover then drives out from under the hull. That means:
   - the belly must be at least **5 m above the ground** along the rover's path out, which is about 15 m to the hull's edge;
   - the landing gear must be tall enough to give that clearance;
   - no gear legs, engine parts or antennas in the way of that path;
   - the bay opening needs work lights, clearance lights and striping.
2. **Ramp.** A rear or side ramp lowers to the ground into a bay about **10 m deep and 5.5 m wide**, about 5 m high inside, at a slope gentle enough to drive up (no more than about 15°). Show the ramp down with the rover partly up it, and stowed flush with the hull.

For whichever option you show, include:
- a ground-level view with the rover beside the ship for scale;
- the lift or ramp deployed and stowed;
- a cutaway or open view of the rover bay with the rover parked inside, tie-downs and a suit lock door into the ship.

## Other features to show

- **Landing gear:** six legs (two forward, two mid, two aft), sturdy and articulated, with large pads for rough ground. Show them deployed and folding into bays.
- **Skiff bay:** clamshell doors in the forward belly. A small two-seat VTOL skiff, about 8 × 6.5 m, drops out of it on its own lift fans.
- **Drone hatch:** a small launch hatch in the top deck, forward.
- **Crew access:** a side airlock high on the port flank, with an external cable lift (a cage) that lowers a person to the ground.
- **Landing lights:** on the belly, plus navigation lights at the tine tips and the rear corners.

## Views wanted

1. Three-quarter front view, in flight, gear up.
2. Three-quarter rear view, landed, gear down.
3. Side view (profile), landed, with a human figure and the rover for scale.
4. Top view and underside view, flat orthographic if possible, for modeling.
5. Ground-level view of the rover leaving the ship (lift or ramp).
6. A close-up of the rover bay mechanism.

Please use a plain neutral background and even lighting for the orthographic views, so the shapes are easy to model from.

## Attach these images

- The Beetle rover: `docs/vehicles/beetle/chase-day.png` and `night-front.png`, to show the rover and the detail level wanted.
- A hover racer render, `docs/new-racers/grid.png` or `docs/racer/close-up-open.png`, to show the detail level wanted.
- Optional, for mood only (not the shape): `assets/concepts/ships/large-human-survey-expedition-001.webp` (survey look: dishes, masts, gray hull with orange accents).

---

# Blender handoff: building from the concept

The owner chose `assets/concepts/ships/large-human-survey-expedition-001.webp` as the replacement survey ship. Model from that concept:
- the truss-framed bow with its sensor spikes;
- the domed cockpit;
- the spine of ring modules with a mast and dishes;
- the swept wing arms with turrets and nacelles;
- three big rear thrusters, in two stacked pods.

Requirements the concept doesn't show, which the model must still meet:
- **Scale:** about 130–140 m long, matching the current ship's role and its interior layout in `data/ship3d.json`. Keep the deck heights if possible: lower deck z -5 to -1.2, main deck 0 to 3.4, living deck 4.8 to 8.2, bridge 9.6 to 13, all in meters from the main-deck floor.
- **Rover boarding:** a rover bay under the central hull, with a belly lift platform about 9 × 6.5 m on four screw jacks. With the gear down, the belly must be at least 5 m above the ground along the rover's path out, and no gear legs or nacelles may be in the way. If a belly lift doesn't fit the concept's shape, use a ramp into a bay about 10 m deep and 5.5 m wide, at no more than 15°. The Beetle is 8.3 × 4.05 × about 4 m.
- **Landing gear:** six legs, with pivots for deploy and stow. Gear-down height sets the belly clearance above.
- **Moving parts with pivots:** the gear, the rover lift or ramp, the skiff bay doors, the drone hatch, the window shutters, the turrets and the dishes.
- **Quality bar:** the hover racers and the Beetle. That's about 15–25k triangles per major section up close, with a lod1 at about 10–15% of that. Include paint slots, light slots (landing, navigation, bay work lights), and the export pipeline in `tools/blender/hdlib.py` with `tools/model-build.mjs`.
- **No guns needed** beyond light defensive turrets: it's a survey ship.
