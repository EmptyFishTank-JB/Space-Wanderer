# Cities that feel alive: the plan

Planned 2026-12-18 from four planning passes (city form, transport and weather, population and interiors, technical architecture), on top of what is built: Port Merrow on Tamsin (city generator v1, city life v2; lights from orbit and smog in progress). Our own style throughout; nothing copied from Terminus, Bernband or anything else. Everything on the card at 320x180, judged by screenshots; GPU-first, stereo-ready, deterministic from seed and clock.

Costs are agent tokens: **S** about 150k, **M** about 300k, **L** about 500k.

## Principles (every stage)

- **Pure functions of seed and clock** for everything in the background (schedules, people, events, far traffic); only the near traffic is simulated, reseeded round the eye. Clock jumps and sleeping cost nothing.
- **Three tiers of detail:** statistical far away (densities, moving lights), ambient near (drawn, with routines), individual close (named, talking, mission hooks).
- **Saves hold only what the player changed:** met characters and their disposition, reputation, rented rooms and owned flats, shop stock deltas, open missions, the personal log, plus a `cityGenVersion` so a generator change can't move saved places.
- **One shared "city conditions" struct** per frame (`{rain, fog, wind, snow, dust, heat, storm, hour}`): traffic, people, shading and sound read the same weather.
- **320x180 readability rule:** few big shapes, high contrast; signs under 3 px tall become color bars; windows fade to averages before they shimmer.
- **Measure before scaling:** real-card numbers decide how far stages 3 and up can go.

## Milestones in build order

### A. Looks alive (about 1.2M)

| Stage | What it builds | Size |
|---|---|---|
| A0 Measure | City cases in `dev/benchmark.html` (night street, core flythrough, orbit approach, rain, jam, crowd); budgets per frame; the user runs it on a real card | S |
| A1 Tiers and districts | `tierOf` (outpost, town, city, megacity, arcology) from population, economy and the world; about 10 district types (corporate core, market, stacks, industrial, docks, nightlife, cultural, alien quarter, undercity, housing), each with heights, grain, palette, sign mix, window occupancy and hologram density; districts by seeded Voronoi | M |
| A2 Neon and readability | Neon per district (market strips, nightlife verticals, corporate lines, industrial sodium), the readability rule, contrast tests | S |
| A3 City conditions and weather (**done 2026-12-18**, README "City conditions and weather") | `conditions.js` from the world's weather plus a per-city climate; wet streets mirroring the neon (a cheap vertical smear, no reflection pass); rain, fog and smog haze; fewer people and slower traffic in rain; snow, dust, heat shimmer later | M |
| A4 Holograms | Giant ad holograms over core and nightlife, holographic signage, projected figures, street holo-kiosks; additive, flickering, from the sign atlas | M |

### B. Feels inhabited (about 1.1M)

| Stage | What it builds | Size |
|---|---|---|
| B1 People | A `Person` derived from seed, door and slot (name, species, job, home, work, wealth, dialect); persistent named regulars per district (a noodle cook, a fixer, a beat cop); pedestrians as palette-swapped eight-view sprites near, boxes farther; walking the streets on foot | M |
| B2 Chatter and eavesdropping | Barks, vendor calls, conversations you can stand near and hear, announcements; templates by context with a no-repeat ring, 600+ lines authored as data; dialect through `speech.js`; alien speech needs the translation device (which also turns on translated signs); a babble voice per species, no voice acting | M |
| B3 Soundscape (**done 2026-12-18**, README "City sound"; interiors' room tone and door muffling wait for stage E) | Ambient beds by district and hour (market, housing, yard machinery, rain), room tone indoors, muffling through doors, music ducking | S–M |
| B4 Routines and events | Schedules by role and weather (people shelter under awnings); a seeded event calendar: market days, festivals, protests, police incidents with cordons | M |

### C. Cyberpunk verticality (about 0.8M)

| Stage | What it builds | Size |
|---|---|---|
| C1 Layers | Street band (shopfronts, awnings), mid band (walkways, elevated road decks), sky band (skybridges between towers, rooftop pads, elevated highways); stacks (stepped mega-blocks); one arcology generator; the undercity as a dark fogged layer under the decks; sky lanes re-planned round the bridges | L |
| C2 Blender city kit | Hero pieces in the trackside kit format (tower crowns, skybridge ends, arcology terraces, spires, market arches, dock cranes, awnings), placed on reserved lots; the user's art | M |

### D. Many cities and transport (about 2.9M)

| Stage | What it builds | Size |
|---|---|---|
| D1 Many cities | A capital plus up to about 6 sized settlements per world, sited on land, coasts and rivers; per-city files streamed in and out (at most 2 resident), a shared sign atlas, a third LOD ring (skyline impostor) sharing the orbit-lights data | L |
| D2 Sky lanes and roles | A real lane graph with skyports on tower roofs and an express lane; taxis, air buses, police and ambulances, cargo drones; density by hour; storms ground private flyers | L |
| D3 Spaceports and schedules | Port tiers by city size (landing field, regional port, hub, later an orbital elevator); port districts (warehouses, customs, terminal); freighters and liners on schedules carrying the port's real economy, with arrivals boards; arrivals nudging market stock | L |
| D4 The player in traffic, and taxis | Lane altitude bands, speed limits, entry clearance, optional fines; hailing a taxi to a destination or another city | M |
| D5 Highways, metro, freight rail | Elevated highways with express traffic, metro lines with plaza entrances, freight trains to the port and yards | M |
| D6 Links between cities | Roads, rail and shipping lanes between a world's cities, visible from altitude; intercity flights as streams of lights; seamless handoff into a city's lanes | M |
| D7 Water travel and water cities | Harbors, quays and canals where water is near; ferries on timetables, water taxis, hydrofoils with wakes, cargo ships riding the real swell; storms keep small craft in port. **Floating cities on water worlds**: platform districts round the ocean station with canals as streets, so water worlds finally have somewhere to land | L |

### E. Real interiors (about 2.9M)

| Stage | What it builds | Size |
|---|---|---|
| E1 Save store | Cities out of the single localStorage snapshot into an IndexedDB / Electron-file store, with a one-time migration | M |
| E2 Simulation worker | City life in a Web Worker (one transferable array a frame), the city-level ledger that catches up on arrival | M |
| E3 GPU interiors (stage 7) | The walk and interior renderer on the card (today it is the processor), so entering a building never reads back; required before large interior content | L |
| E4 Interior kit | Interiors generated from the building's type, size and seed, each laid out for its real use: ramen stall (order and eat), salon (appearance), clinic (healing), bar, office (jobs and missions), apartment (rent a room: save point, stash), lobby with lifts, transit station (tickets, platform, live boards), market; staff with jobs, patrons by hour; about 30 new props; windows outside showing the same lit rooms | L |
| E5 Doors and use | A short door wipe instead of a loading screen, back out to the same street spot; opening hours and shutters; services that work (buy, rent, heal, ask) through the economy | M |
| E6 Gameplay hooks | Missions from regulars and office clerks tied to real doors, reputation by district and people (prices, who talks to you), shops stocked by district and economy; every activity writes to the personal log and pays credits and reputation | L |
| E7 Hero interiors | Hand-built places from Blender replacing generated ones at fixed doors (a big bar, a station atrium, an office) | L, ongoing |

### F. Optional and later (about 0.8M)

| Stage | What it builds | Size |
|---|---|---|
| F1 Real Earth cities | An offline tool turning OpenStreetMap (roads, buildings, heights, water, rail) and Microsoft building footprints into compact per-city files (1–6 MB each), pushed centuries forward (taller, denser, merged blocks); the street graph generalized from a grid; ODbL attribution in the credits and a license file; first a 4x4 km center each of a few chosen cities | L |
| F2 Stereo pass | Off-center views, both eyes drawn, per-eye post: catches any leftover fixed-screen assumptions | M |

**Total: roughly 9–10M tokens**, the L stages the uncertain ones. Each milestone leaves the city visibly better on its own; A and B are the cheapest path to "feels alive".

## Recommended order

A0 → A1 → A2 → A3 → B1 → B2 → B3 → A4 → B4 → C1 → C2 → D1 → D2 → D3 → D4 → D5 → D6 → D7 → E1 → E2 → E3 → E4 → E5 → E6 → E7, with F1 whenever Earth matters and F2 before the VR work. Interiors (E) could move ahead of transport (D) if walking into places matters more than more cities; E3 (GPU interiors) must come before E4.

## Decisions so far (2026-12-18)

- **Interiors wait;** street-level infrastructure and a population that lives and uses the streets come first (stage S below, ahead of the rest of milestone B).
- **Ships fly within the city** (on the lanes); rovers stay for rocky and barren ground. Developed areas on some worlds have their own life and traffic.
- **No renting** (no apartments to rent or own).

**Stage S, streets with real features: done (2026-12-18).** Built: sidewalks and curbs, zebra crossings and stop lines, lane markings, medians with planting on arterials, curb ramps; grass verges, hedges, street trees by district and climate, planters, parks with paths, a ring, a plaza and a fountain; streetlights with lamp pools (card-only light), benches, bins, litter and bags (by district), bus stops with shelters, vending machines, food stalls and carts with lit signs and steam, bollards, signposts and street names in mixed scripts, hydrants, manholes, utility boxes, parked cars and scooters; people who eat at stalls, queue, sit on benches and lawns, wait for and board timetabled buses (the cars queue behind them), smoke and talk outside doors, look in shop windows, use bins, jog, walk dogs, work as cleaning crews (the litter goes as they pass), unload vans, tend stalls and crowd the clubs at night. See the README, "Streets and street life".

**Stage B3, soundscape: done (2026-12-18).** `src/audio/city-ear.js` reads the sim (districts, hour, height, the cars, buses, monorail, flyers, people, clubs, lamps, signals) and `city-sound.js` plays it: a distant roar from orbit down, beds by district and hour, 24 spatial voices with air absorption, corner occlusion, doppler and HRTF, a street-canyon and a plaza reverb, rain on the `o.post.wet` hook, a limiter, the ambience slider and a music duck. Seven 20 s scenes are rendered and measured (`tools/city-sound-render.mjs`, `docs/cities/sound/`). Not yet heard by a person.

**Stage S, what is left:** trams (rails in an arterial's median, platforms); (done: puddles and wet surfaces wired to a weather state, stage A3); (done: the player's ship against towers, the monorail and roofs, `src/city/collide.js`; props and signs still not) people who react (step aside, look at the player's rover or ship) and talk (stage B2); pedestrians that board the monorail; a road for the rover to leave the lane; real-card numbers (all costs so far are SwiftShader's); interiors behind the doors (stage E).

## Open questions for you

1. **Real-card numbers:** can you run `dev/benchmark.html` on your PC (and later the Quest) once the city cases exist?
2. **First target:** one hand-checked district of Port Merrow done deeply, or a broad, shallow pass over the whole city?
3. **On foot:** does walking the streets replace the rover in cities, or do both stay?
4. **Your ship in a city:** may you fly your own ship at city altitude, or only taxis and small city craft? Fines, or warnings only?
5. **Entering buildings:** is a short door wipe fine until GPU interiors land, or must it be seamless from the start?
6. **Owning a home:** can the player rent or own an apartment (a base and stash), and is that a goal?
7. **Violence in cities:** can the player fight in streets and interiors? It changes police and reputation a lot.
8. **Story spine:** should city missions hang off a main story (like a detective case), or stay open-ended?
9. **Voices:** babble per species, or some synthesized speech for key characters?
10. **Water worlds:** full floating cities, or an enlarged ocean station first?
11. **Weather:** follow the world's real weather state, or a seeded climate per city?
12. **Freighter schedules:** should they move real market prices, or be scenery for now?
13. **Earth:** should real Earth cities be landable and walkable (a few chosen cities), or is real data only to flavor generated cities? Is shipping ODbL-derived data with attribution acceptable?
14. **Saves:** fine to move saves to a file / IndexedDB store with a one-time migration?
15. **Hero places:** which two should be hand-built in Blender first (a landmark tower, a big bar, the port terminal, an arcology)?
