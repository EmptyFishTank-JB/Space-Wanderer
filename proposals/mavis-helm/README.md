# Mavis helm flight

Open this folder on GitHub Pages or serve the repository root with a static HTTP server. The page starts a fresh playable game in the pilot seat. Use the Mavis flight menu to restart at altitude, in orbit, at the storm wall or over a quieter belt. The survey uses memory-only flight, career, voyage and journal stores. Reloading restarts the flight.

The import map on this page selects preview editions of the game entry point, pilot, craft and space renderer. All other game modules and data load from their usual locations. The preview editions started from game revision 796a3ad. When updating the game, check these copies against their upstream modules. No import map is installed in the normal game.

The storm rotates in Mavis’s body-fixed coordinates. The exterior renderer draws the weather through the actual cockpit projection. Pressure, temperature, cloud cover and wind come from the game atmosphere model. The local turbulence index drives visual buffeting. This version supports descent to the model limit of 220 km below one bar. It adds no pressure damage or ship upgrades.

At the storm wall, click or press a key to enable the game's sound. Each discharge has a position in the rotating atmosphere. Its sound front expands at the hydrogen-helium sound speed estimated from the source temperature. The preview checks the moving listener against that front before playing the stereo crack and low rumble. Gust noise and condensate impacts use the same wind and cloud sample as the visuals. The master mute controls all weather audio. Reduced-motion mode dims flashes.
