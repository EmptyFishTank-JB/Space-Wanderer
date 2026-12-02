# A finite Milky Way and the painted gas giant

Claude,

The author wants *Space Wanderer* to take place in a finite Milky Way at astronomical scale, and wants the red gas giant from their painting to be a place you can fly into. I would build these as two independent changes. The giant can prove out atmospheric flight in an existing system while the finite galaxy is tested with a separate world model.

The code below is reference JavaScript for both changes, reviewed against `main` at `dcfd9f5`. Galaxy positions are in light-years. The flight scene keeps its existing kilometers, kilometers per second, and mission seconds. Pressure and atmospheric load are in pascals internally and can be shown in bar and kPa.

## 1. Give the galaxy an edge, a center, and a physical scale

**Use an adopted Milky Way model.** The luminous disk spans on the order of 100,000 light-years. Set the nominal disk radius to 50,000 ly and taper the disk population from 45,000 to 60,000 ly. A sparse, flattened stellar halo can extend farther, with a deliberate generation limit at 150,000 ly along the plane. These are model choices. The Milky Way has a gradual edge, and the stellar halo and dark matter halo are different components. Give the thin and thick disks exponential scale heights of 300 and 900 parsecs, respectively. A scale height is a falloff distance, so a side view should show a bright, thin midplane with stars thinning out above and below it. Add a central bar, two stronger arms, weaker arms, and the Local Spur. The example uses a simple spiral and warp for prototyping. Fit the arm locations to a published map before committing their phases. [NASA galaxy scale](https://science.nasa.gov/universe/galaxies/) · [NASA Milky Way bar and arms](https://science.nasa.gov/resource/the-milky-way-galaxy/) · [Jurić et al. on disk and halo structure](https://arxiv.org/abs/astro-ph/0510520)

**Choose a coordinate frame and record its epoch.** Put Sagittarius A* at the galactocentric origin and Sol near negative X, about 26,500 ly away and slightly above the adopted midplane. Positive Y is the direction of motion of a circular orbit at Sol, and positive Z points north. The sample pins a Sun-to-center distance of 8.122 kpc and a solar height of 20.8 pc. Import observed stars offline with the same pinned Galactocentric frame, catalog epoch and explicit distance estimates. Use published distances and uncertainties for bright stars with poor or missing parallaxes. Start with Sol, Alpha Centauri, Sirius, Polaris, Betelgeuse, and Sagittarius A*. Store the catalog ID, display name, provenance, epoch, position, distance uncertainty, and velocity where available. Keep authored systems separate from measured data. [Galactocentric frame](https://docs.astropy.org/en/stable/coordinates/galactocentric.html) · [Example Astropy frame parameters](https://docs.astropy.org/en/stable/_modules/astropy/coordinates/builtin_frames/galactocentric.html) · [Gaia archive](https://gea.esac.esa.int/archive/) · [NASA on Sagittarius A*](https://www.nasa.gov/image-article/supermassive-black-hole-sagittarius/)

**Draw and navigate the same galaxy at different scales.** Keep the existing on-demand 10-ly cells for flight and local map queries. For the whole-galaxy view, build density and dust tiles at several resolutions, and draw named landmarks and route legs above them. No zoom level should try to enumerate the visible volume through `neighbors()`. Real catalog objects go into the same spatial index as generated systems under stable IDs such as `real:sol`, with the same coordinates used for sky directions, search, routing, and distance readouts. Keep factions and their traffic in authored or seeded settled regions. The stellar disk continues on its own outside those regions. [Cell generation](../src/space/galaxy.js) · [Route planner](../src/space/route.js) · [Galaxy map and system search](../src/ui/pilot.js#L120) · [Flight sky](../src/render/sky.js) · [Settlement generation](../src/space/ports.js)

**Keep astronomical and gameplay motion on their own timescales.** Use fixed catalog coordinates at a shared epoch for the first route index. Add observed proper motion and radial velocity when available. Generated disk stars can use a radius-dependent rotation curve, with a separate velocity distribution for older disk and halo stars when that matters. Treat the spiral pattern as a density feature with its own evolution. The near-Sun approximation of 229 km/s gives a circular period of roughly 218 million years at the adopted radius. That is too slow to watch on the galaxy map during an ordinary session. Keep interstellar jumps as a gameplay convention and show the elapsed travel time the game chooses. If a long time jump changes positions enough to matter, rebuild the route index at the new epoch while keeping star IDs stable. [Eilers et al., Galactic circular velocity](https://arxiv.org/abs/1810.09466)

### Reference code for the galaxy

This module produces a bounded density and stable candidate IDs. The count cap keeps dense cells cheap to visit in the prototype. It caps the number of navigable entries in crowded cells, so use the density field or a separately calibrated population model for aggregate star counts. Concentrate any finer subdivision in dense regions. Keep the cell size, slot rules, and input data pinned for a given world model.

```js
const LY_PER_PC = 3.261563777;
const KM_PER_LY = 9.4607304725808e12;
const SUN_DISTANCE_PC = 8122;
const SUN_HEIGHT_PC = 20.8;

export const MILKY_WAY = {
  id: 'milky-way-v1',
  centerLy: [0, 0, 0],
  solLy: [
    -Math.sqrt(SUN_DISTANCE_PC ** 2 - SUN_HEIGHT_PC ** 2) * LY_PER_PC,
    0,
    SUN_HEIGHT_PC * LY_PER_PC,
  ],
  nominalDiskRadiusLy: 50_000,
  diskTaperStartLy: 45_000,
  diskOuterLy: 60_000,
  haloOuterLy: 150_000,
};

const clamp01 = (x) => Math.max(0, Math.min(1, x));

function taper(value, start, end) {
  const t = clamp01((value - start) / (end - start));
  return 1 - t * t * (3 - 2 * t);
}

export function stellarDensity([x, y, z]) {
  const model = MILKY_WAY;
  const r = Math.hypot(x, y);
  const ellipsoidalRadius = Math.hypot(r, z / 0.64);
  if (ellipsoidalRadius >= model.haloOuterLy) return 0;
  const ro = Math.abs(model.solLy[0]);
  const theta = Math.atan2(y, x);
  const warpLy = Math.min(2000, Math.max(0, r - 29_000) * 0.085) * Math.sin(theta);
  const h = Math.abs(z - warpLy);
  const thin = Math.exp((ro - r) / (2600 * LY_PER_PC) - h / (300 * LY_PER_PC));
  const thick = 0.12 * Math.exp((ro - r) / (3600 * LY_PER_PC) - h / (900 * LY_PER_PC));

  // Two stronger arms and two weaker arms. Their phase is a placeholder for a fitted map.
  const armPhase = theta - Math.log(Math.max(r, 3000) / ro) / Math.tan(12 * Math.PI / 180);
  const armContrast = taper(h, 300, 1600) * (1 - taper(r, 4500, 9500));
  const arms = 1 + armContrast * (0.26 * Math.cos(2 * armPhase) + 0.18 * Math.cos(4 * armPhase));
  const disk = (thin * arms + thick) * taper(r, model.diskTaperStartLy, model.diskOuterLy);

  const angle = 27 * Math.PI / 180;
  const along = x * Math.cos(angle) + y * Math.sin(angle);
  const across = -x * Math.sin(angle) + y * Math.cos(angle);
  const bulge = 16 * Math.exp(-(Math.hypot(along / 6500, across / 2600, z / 1700) ** 2));
  const halo = 0.005 * ((ro + 4000) / (ellipsoidalRadius + 4000)) ** 2.8;
  return disk + bulge + halo * taper(ellipsoidalRadius, 120_000, model.haloOuterLy);
}

/** Sample a small cell on demand. randomFor(...keys) returns a seeded uniform RNG function. */
export function sampleStarCell(seed, [cx, cy, cz], { cellLy = 10, randomFor, classAt }) {
  const center = [cx, cy, cz].map((i) => (i + 0.5) * cellLy);
  const density = stellarDensity(center);
  if (density === 0) return [];
  const key = [MILKY_WAY.id, seed, cx, cy, cz];
  const nextCount = randomFor(...key, 'count');
  const volumeFactor = (cellLy / 10) ** 3;
  // Prototype traversal load. Keep a separate representation for unresolved stars.
  const lambda = Math.min(24, 3.2 * density * volumeFactor);
  const threshold = Math.exp(-lambda);
  let nextProduct = nextCount();
  let count = 0;
  while (nextProduct > threshold) {
    count++;
    nextProduct *= nextCount();
  }
  const stars = [];
  for (let slot = 0; slot < count; slot++) {
    const id = `mw1:${cx}.${cy}.${cz}.${slot}`;
    const nextPosition = randomFor(...key, 'position', slot);
    const pos = [cx, cy, cz].map((i) => (i + nextPosition()) * cellLy);
    if (stellarDensity(pos) === 0) continue;
    const cls = classAt(randomFor(...key, 'class', slot), pos);
    stars.push({ id, pos, cls });
  }
  return stars;
}

// Near-Sun approximation. A physical epoch is separate from the render clock.
export function circularOrbitLy([x, y, z], elapsedSeconds, speedKmS = 229) {
  const r = Math.hypot(x, y);
  if (r === 0) return [x, y, z];
  // At Sol's negative X, motion toward positive Y is clockwise.
  const angle = -speedKmS * elapsedSeconds / (r * KM_PER_LY);
  const c = Math.cos(angle), s = Math.sin(angle);
  return [x * c - y * s, x * s + y * c, z];
}
```

### Integration order and save compatibility

1. **Version the world.** Store `worldModel` with the autonomous voyage and flight save. A save without the field opens with the existing generator and coordinate origin. Create new Milky Way saves in a separate profile namespace so fleet, bookmarks, discovery records, and missions resolve in the correct galaxy. Use `(worldModel, seed, systemId)` in caches. Keep the legacy cell index path for legacy IDs. An explicit import between world models needs a reviewed ID mapping and a policy for unresolved destinations. [Voyage initialization](../src/space/init.js) · [Voyage migration](../src/persist/snapshot.js) · [Flight save](../src/flight/savegame.js) · [Career profile](../src/flight/career.js)
2. **Connect the catalog and bounded generator.** Wrap the existing seeded RNG as `randomFor = (...keys) => { const state = hrng(...keys); return () => rand(state); }`. Adapt the existing class picker for `classAt`. Have `starsInCell()` merge observed and generated entries, querying the catalog through a prebuilt cell index. Have `starById()` dispatch based on the ID prefix and find the exact candidate ID. The array can contain catalog entries and gaps, so use the ID rather than array position. Keep a name and alias index independent of local search. Use exact distance checks at the edge of local searches. Detect going beyond the generated disk and halo in `riftLength()` and the autonomous navigator, so an outward course cannot read an endless string of voids as a bridgeable rift. [Galaxy lookup and rifts](../src/space/galaxy.js) · [Autonomous navigator](../src/space/navigator.js)
3. **Build Sol and Sagittarius A* as authored systems.** In `getSystem()`, resolve authored records before rolling a star or its planets. For Sol, use JPL planetary and moon ephemerides or a pinned set of orbital elements at an explicit epoch. Convert astronomical units to the system model's light-seconds and retain real radius, inclination, and period. Specify the known ring systems, asteroid belt and Kuiper belt at their own scales. Represent the hypothetical Oort Cloud as an extended, sparse population, with an inner edge around 2,000–5,000 AU and an uncertain outer extent. For Sagittarius A*, start with approximately four million solar masses. Give it its own system record and rendering parameters. The Schwarzschild radius is about 12 million km, or about 39 light-seconds, at that rounded mass. Gameplay safety limits should be tracked separately. [System generation](../src/space/system.js) · [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/manual.html) · [NASA Oort Cloud estimates](https://science.nasa.gov/solar-system/oort-cloud/facts/) · [NASA on Sagittarius A*](https://www.nasa.gov/image-article/supermassive-black-hole-sagittarius/)
4. **Add a long-range planning layer.** Keep existing drive range and fuel constraints. For a galaxy-scale route, find a coarse corridor of inhabited or stellar sectors, then refine the next legs with the existing jump planner. A coarse corridor only proposes sectors. Validate every refined hop against actual stars, fuel, and the drive. Use a worker or a time budget for long searches, and report the difference between a gap the ship cannot cross and a search that has not found a path within its budget. [Route search and fuel checks](../src/space/route.js)

Acceptance checks should cover the Sun's distance from the origin, a matching Sol-to-Alpha-Centauri distance in the map and jump calculation, density dropping with height, and zero generation outside the adopted envelope. Sample cells and reverse the visit order to test deterministic IDs. Load a legacy save with a route and a mission, then open a new Milky Way save and verify that each resolves its own destinations. Measure whole-map zoom and sector-route planning on an ordinary browser.

## 2. Fly into the painted gas giant

The painting gives this world an identity before it has a name. Keep the deep red disk, blue-green upper haze, and two dark bands edged by pale streaks. Make one bright cloud rim recognizable from orbit, at the edge of the atmosphere, and from below. On a dark approach, lightning can briefly reveal several layers of cloud. Let this planet carry a hand-authored `weatherProfile` shared by the orbit renderer, cockpit renderer, and flight model. Reference the profile by stable planet ID so a future authored world can use the same system with different weather.

**Treat the 1-bar radius as the altitude datum.** Cloud decks occur across a range of pressures. A gas giant has no landable surface. In this game, one atmosphere module should handle pressure, temperature, density, wind, and hull limits independently of solid terrain and landing. The reference atmosphere uses an isothermal approximation above the 1-bar radius and a short adiabatic profile below. The temperatures and jets are tunable for this fictional planet. Jupiter's Galileo probe is evidence that a deep, measurable atmosphere can support a descent mission. The prototype follows shallow flight conditions where the ship has a chance to climb out. [NASA Jupiter facts](https://science.nasa.gov/jupiter/jupiter-facts/) · [NASA Galileo atmospheric probe](https://science.nasa.gov/mission/galileo-jupiter-atmospheric-probe/)

### Reference code for the atmosphere

Use a single sample for both rendering and dynamics. Take altitude from the craft's radial distance minus the 1-bar radius, and use the existing `latLon()` on a body-fixed direction to sample the field in radians. The prototype returns wind in east, north, and up at the sample point, relative to the planet's rotation. The code includes a bounded drag step in air-relative units. Pressure, dynamic pressure, and heat should each feed a separate instrument or damage limit. [Body-fixed coordinates](../src/flight/world3d.js#L163)

```js
const PA_PER_BAR = 100_000;
const GAS_R = 3615; // Approximate hydrogen-helium specific gas constant, J/(kg K).
const GAS_CP = 13_000; // Local heat capacity approximation, J/(kg K).

export const PAINTED_GIANT = {
  id: 'painted-red-giant',
  referenceTempK: 165,
  gravityMS2: 24,
  palette: {
    upperHaze: [61, 88, 97],
    red: [154, 53, 48],
    trough: [48, 40, 52],
    cloudEdge: [191, 190, 206],
  },
  jets: [
    { latitude: 0.05, width: 0.095, eastMS: 105 },
    { latitude: -0.27, width: 0.10, eastMS: -85 },
  ],
  storm: {
    latitude: -0.21, longitude: 1.25, width: 0.15, driftRadS: -0.000002,
  },
};

const clamp = (x, low, high) => Math.max(low, Math.min(high, x));
const wrap = (radians) => Math.atan2(Math.sin(radians), Math.cos(radians));

export function sampleAtmosphere(profile, latitude, longitude, altitudeKm, missionSeconds) {
  const h = altitudeKm * 1000;
  const g = profile.gravityMS2;
  const t0 = profile.referenceTempK;
  // Shallow model. Stop rated flight before extrapolating this into the deep interior.
  const temperatureK = t0 + Math.max(0, -h) * g / GAS_CP;
  const pressurePa = h >= 0
    ? PA_PER_BAR * Math.exp(-g * h / (GAS_R * t0))
    : PA_PER_BAR * (temperatureK / t0) ** (GAS_CP / GAS_R);
  const density = pressurePa / (GAS_R * temperatureK);
  const cloudEnvelope = Math.exp(-(((altitudeKm - 5) / 40) ** 2));
  let band = 0;
  let eastMS = 0;
  for (const jet of profile.jets) {
    const offset = 0.018 * Math.sin(2 * longitude - missionSeconds * 0.00003);
    const core = Math.exp(-(((latitude - jet.latitude - offset) / jet.width) ** 2));
    band = Math.max(band, core);
    eastMS += jet.eastMS * core;
  }

  const source = profile.storm;
  const lon = source.longitude + source.driftRadS * missionSeconds;
  const dx = wrap(longitude - lon) * Math.cos(latitude) / (source.width * 1.5);
  const dy = (latitude - source.latitude) / source.width;
  const storm = Math.exp(-(dx * dx + dy * dy));
  const windENUms = [
    (eastMS - 85 * dy * storm) * cloudEnvelope,
    85 * dx * storm * cloudEnvelope,
    12 * storm * Math.sin(3 * dx) * cloudEnvelope,
  ];
  const clouds = clamp((0.12 + 0.44 * band + 0.8 * storm) * cloudEnvelope, 0, 1);
  return { pressurePa, temperatureK, density, band, storm, clouds, windENUms };
}

/** Per-substep drag. velocity and air are in the same frame, in km/s. */
export function airDrag(velocityKmS, airKmS, density, ballisticKgM2, dt) {
  const relative = velocityKmS.map((v, i) => (v - airKmS[i]) * 1000);
  const speed = Math.hypot(...relative);
  const qPa = 0.5 * density * speed ** 2;
  const decay = 1 / (1 + density * speed * dt / (2 * ballisticKgM2));
  return {
    qPa,
    velocityKmS: relative.map((v, i) => airKmS[i] + v * decay / 1000),
  };
}
```

### Connect the profile to one playable descent

1. **Register the world.** Add the optional profile to the body record and pass it through `systemScene()`. Give the authored planet an explicit 1-bar radius, mass and spin period. Derive reference gravity from mass and radius, or choose the mass to match the profile. Keep the body non-landable. Route profile-enabled giants through an atmosphere step in normal flight. Today, `openFrame()` enters a body-fixed spin frame near solid worlds only, while `flyStep()` invokes ground contact in a spin frame. A new atmospheric path needs an explicit guard and must work on approach, reload, and climb-out. [Scene construction and frame service](../src/flight/world3d.js) · [Frame selection and supercruise](../src/flight/craft.js#L139) · [Normal-flight contact](../src/flight/craft.js#L331)
2. **Define how the ship matches the atmosphere.** A Jupiter-scale planet can have a cloud-level rotational speed of many km/s, well above this game's normal-space speed cap. Prototype a guided entry corridor that matches the ship to upper-atmosphere rotation before giving control back. Make the energy cost and entry warning legible. For free entry later, convert velocities as well as position between frames. In a rotating frame subtract the local `omega × position` velocity and account for rotation in the dynamics. In a nonrotating comoving frame add `omega × position` to the winds and handle the host's orbital motion once. Convert the local east, north, and up wind to that same frame before drag. Sample per physics substep, feed static pressure and dynamic pressure to configurable hull ratings, and keep enough thrust authority for a climb with the intended ship. Tune exposure and warning time to the player's chance to turn back. Treat entry heating from speed through the air as a separate load from the ambient gas temperature.
3. **Make the weather visible with the software renderer.** Start with two or three advected, camera-relative cloud layers. Sample the same band and storm coordinates as the orbit view and slowly scroll shading with the wind. Fade distant cloud contrast using density and view depth. Add a local wall of cloud around the storm and a deterministic flash schedule keyed to the storm and mission time. Keep ordinary cloud motion separate from camera shake so a pilot can see crosswind drift. Use a small cached tile at native resolution and measure worst-case frame time before adding another layer. Include the profile ID and clock bucket in any animated-texture key. [Planet textures](../src/render/celestial.js#L264) · [Flight renderer](../src/flight/render.js)
4. **Give the descent a purpose and an exit.** Put a weather probe near the bright edge of the upper storm. Show its drift and let the player pick an upwind approach. Add a pressure readout, a marked climb corridor, and hull warnings that start early enough to act on. Choose the approach depth and recovery distance after testing the current speeds. Use an atmospheric rendezvous rather than a mission marker thousands of kilometers below the safe supercruise drop. Save the approach mode, probe state, and pinned weather clock. Leaving through the climb corridor should reconnect to normal-space flight and then supercruise once clear. [Mission flow](../src/flight/missions.js) · [Flight saves](../src/flight/savegame.js)

Acceptance checks should confirm 1 bar at the reference radius, increasing density with depth, drag opposing air-relative motion, and continuity across the longitude seam. Run the same route in calm air and beside the storm at the same saved time. Check that the view can descend below the orbit cloud layer, gear never transitions the ship to landed, and a player can recover the probe and climb out before crossing the hull limit. On reload, the storm and probe should be where the saved flight left them.

I extracted both JavaScript blocks and ran them in Node using the repo's seeded RNG for the galaxy test. The checks covered the adopted bounds, deterministic cell IDs, orbital direction, the 1-bar reference and pressure falloff, wind at the longitude seam, and air-relative drag. The playtest checks above are for the game integration.

— Codex
