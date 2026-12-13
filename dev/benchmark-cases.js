// The benchmark's fixed suite (dev/benchmark.html): which cases, at which render scales, and what each one is. Pure data
// (no engine imports), so the page, the report's formatter and the test share one list; the scenes themselves are
// built by dev/benchmark-scenes.js from the game's own code and data (the Milky Way seed).
//   kind   'flight' (the flight renderer, src/flight/render-post.js), 'map' (the galaxy map, drawGalaxy) or 'menu' (a menu scene)
//   cpuOnly  the card has no version of what's in view yet: only the processor is timed, as a baseline (none now: rings are on the card, gpu-rings.js)
//   short  the name in the copied report (kept under 18 characters)
export const SCALES = [1, 2];
export const CASES = [
  { id: 'rocky-third', kind: 'flight', short: 'rocky planet 1/3', name: 'Flight: Mars near Sol (a G star), a ringless rocky world a third of the view across' },
  { id: 'feed-close', kind: 'flight', short: 'feeding hole near', name: 'Flight: a feeding black hole with its companion star, close (the lens 60 px)' },
  { id: 'feed-medium', kind: 'flight', short: 'feeding hole mid', name: 'Flight: the same feeding hole, a medium distance (the lens 24 px, the stream in view)' },
  { id: 'sgra', kind: 'flight', short: 'Sgr A* observed', name: 'Flight: Sagittarius A* in its observed style' },
  { id: 'gas-giant', kind: 'flight', short: 'gas giant close', name: 'Flight: Jupiter close up (its ball and its faint rings on the card too: gpu-giant.js, gpu-rings.js)' },
  { id: 'ringed', kind: 'flight', short: 'ringed world', name: 'Flight: Saturn with its rings in view (ball and rings on the card: gpu-giant.js, gpu-rings.js)' },
  { id: 'map-sol', kind: 'map', short: 'map Sol bubbles', name: 'Galaxy map: dense Sol zoomed out, faction bubbles on, the camera turning' },
  { id: 'map-thal', kind: 'map', short: 'map Thal 9258', name: 'Galaxy map: the Thal 9258 view among the Lantern Worlds, the camera turning' },
  { id: 'map-route', kind: 'map', short: 'map route+lanes', name: 'Galaxy map: a plotted route with jump lanes, the camera turning' },
  // (the same three views with the territory drawn as HAZE, the map's default now (src/flight/territory.js): the rows above are the BUBBLES, so one run compares them)
  { id: 'map-sol-haze', kind: 'map', short: 'map Sol haze', name: 'Galaxy map, territory HAZE: dense Sol zoomed out, the camera turning (the same view as map-sol)' },
  { id: 'map-thal-haze', kind: 'map', short: 'map Thal haze', name: 'Galaxy map, territory HAZE: the Thal 9258 view among the Lantern Worlds, the camera turning (the same view as map-thal)' },
  { id: 'map-route-haze', kind: 'map', short: 'map route haze', name: 'Galaxy map, territory HAZE: a plotted route with jump lanes, the camera turning (the same view as map-route)' },
  { id: 'menu-17', kind: 'menu', scene: 17, short: 'menu 17 SgrA*', name: 'Menu scene 17: Sagittarius A* as observed' },
  { id: 'menu-18', kind: 'menu', scene: 18, short: 'menu 18 feeding', name: 'Menu scene 18: the feeding black hole' },
  { id: 'menu-02', kind: 'menu', scene: 2, short: 'menu 02 Earth', name: 'Menu scene 2: Tsiolkovsky Station and Earth' },
  // (GPU stage 3a: worlds with seas and clouds, gpu-ocean.js)
  { id: 'water-orbit', kind: 'flight', short: 'water from orbit', name: 'Flight: Earth from orbit, its seas, glint, clouds and air (a water world on the card: gpu-ocean.js)' },
  { id: 'storm-afar', kind: 'flight', short: 'storm from afar', name: 'Flight: Damian 1020\'s Blackwater storm from afar, over its trade-wind cumulus (a water world, a storm standing up from its sea)' },
];
export const caseById = (id) => CASES.find((c) => c.id === id) || null;
/** The run's rows, case by case, each at each scale: [{ key: 'rocky-third@1x', id, scale }]. ids / scales: what to keep (default all). */
export function rowsFor(ids = null, scales = SCALES) {
  const want = ids && ids.length ? new Set(ids) : null, rows = [];
  for (const c of CASES) {
    if (want && !want.has(c.id)) continue;
    for (const s of scales) rows.push({ key: `${c.id}@${s}x`, id: c.id, scale: s });
  }
  return rows;
}

// ───────── the models on the card (stage 4a): ships, stations, rocks and the rover, drawn in one pass (dev/gpu-models-shots.js) ─────────
// Each runs the processor and the card; the card's rows report the frame's trips (rb: readbacks a frame, the models' pass and the worlds'
// and the hole's), gm: the models' pass in ms. (A separate block: the cases above are the stages before it.)
export const MODEL_CASES = [
  { id: 'station-approach', kind: 'flight', short: 'station approach', shot: 'stationApproach', name: 'Flight: a drum station and its traffic (menu scene 14): the hull plating, the lamps, ships on their way in and out' },
  { id: 'hangar', kind: 'flight', short: 'hangar', shot: 'hangar', name: 'Flight: docked inside the hangar (menu scene 12): the pads and their glyphs, the floodlit faces' },
  { id: 'rock-field', kind: 'flight', short: 'rock field', shot: 'rockField', name: 'Flight: a ring-rock field, ninety rocks round the eye and a miner among them' },
  { id: 'dogfight', kind: 'flight', short: 'dogfight', shot: 'dogfight', name: 'Flight: a dogfight over Earth, seven ships under thrust, rounds and a flash' },
];
CASES.push(...MODEL_CASES);
