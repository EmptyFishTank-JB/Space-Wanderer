# Ocean-world migration package

Start with [the Claude handoff](CLAUDE_HANDOFF.md). The portable implementation is [ocean.js](ocean.js).

The handoff documents how to connect the deterministic LV-DAMIAN 1020 ocean/weather field to the game's body setup, cached near-ground mesh, orbit rendering, atmosphere, cockpit and flight contact. It also records the important limitation: this package was authored from the requested behavior and the current game interfaces; the old standalone preview source was not in this checkout.

No production game files are changed by this proposal. Claude can review the handoff, port the module into `src/flight/`, and integrate it with the current renderer.
