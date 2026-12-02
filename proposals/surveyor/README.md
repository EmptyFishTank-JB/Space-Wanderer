# Surveyor refit

A walkable four-deck refit for review and editing. [Walkthrough](index.html) · [Asset editor](../../ship-editor/?asset=surveyor-refit)

Start on the bridge. Walk to the first ladder well behind the helm and descend to the living deck. The living spine connects to the mess hall and the trunk ladder. On the main deck, follow the service spine aft to engineering and the HVAC plant. Descend from the trunk to the lower passage, then take the suit lock into the Beetle bay. The viewpoint menu offers shortcuts for inspecting the major stations and service duct.

## What you can operate

- **Engineering breaker.** Use the red cabinet to isolate the main bus. Powered screens and task lights drop out. Emergency markers and door controls stay on the reserve supply.
- **Cabin and bulkhead controls.** Use local lighting and equipment switches, pressure hatches, and the personnel airlock. In the airlock, close both hatches and use the pressure-cycle control with **E**. The airlock's graph exposes EVA and docking availability for integration.
- **Air handling.** The filter cabinet in HVAC feeds a chamfered supply trunk through Engineering and into the main service spine. The living spine and galley have separate visible branches. Open the green service hatch at HVAC to crawl through the return trunk to the filter grille. Inspection lights run on the reserve bus. The main-powered fan drives the motes toward HVAC.
- **Vehicle bays.** Each platform carries its vehicle through the original belly opening. The graph requires landing and ground clearance before lowering. The preview starts with a landed, clear context. The editor can test different context values. Stay outside a lowered platform's open floor recess.

## Wiring and geometry handoff

`project.js` builds the edit-ready proposal using the revision C hull and compartment plan as its starting geometry. It adds the detailed room shells, solids, shared thresholds, ladder wells, service duct, UV materials, and the full editor wiring graph. The Beetle bay has a raised overhead to clear the stowed rover. The freight shaft has a maintenance ladder between its deck landings.

Remaining ventilation modeling includes the walkable overhead and underfloor routes from the ship plan, the vent shafts that connect them, and the grilles into individual compartments. The freight shaft also needs its lift car, landing doors, and controls.

The asset editor is the editable version. Use **Export asset** there for the geometry, materials, actions, and wiring pack. `walk.js` is the proposal's first-person viewer and uses that same project. The live flight and Wanderer modes still use the existing Surveyor. Runtime integration needs the game's actual power and vehicle context, current save bindings, and a multi-deck walk adapter. The preview demonstrates local systems, the airlock interlock, and platform movement. Flight, rover driving, outside EVA, and freight-car operation are integration work.
