# Mavis 1102 atmospheric survey

Serve the repository root over HTTP and open `proposals/mavis-flight/` in a WebGL browser. The camera starts in orbit. Hold Q to descend, or use 1–4 to reposition instantly. Pin a turbulence reading to compare it against subsequent locations.

The preview imports Mavis’s authored radius, mass, ring dimensions and weather profile. The HUD samples the game’s atmosphere at the camera’s planet-fixed latitude, longitude, altitude and simulation time. Altitude zero is the one-bar level. The camera stops at the model’s lower limit of −220 km. Travel speed scales with height to make the trip practical.

The 0–100 turbulence index combines modeled cloud cover and wind speed. It drives angular camera motion. It is an artistic proxy rather than a measured acceleration. Reduced-motion preferences attenuate shake. Cloud filaments and ring texture are procedural visual detail. The page has no gameplay entry point or save-state dependency.
