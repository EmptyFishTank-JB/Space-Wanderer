# Latchwing fit checks for Claude

Use the current [walk-through](index.html) and [geometry](geometry.json) with [the original wiring notes](WIRING.md). This revision corrects the fit where the pressure hull, recovery pod, utility fairing, and drive mounts meet.

- Use [exteriorFaces](structure.js) for the static hull mesh in both views. It subtracts the seven occupied room volumes from the overlapping lofts and mounts. Each retained face keeps its source part ID and its original texture reference. The authored hatch parts still rotate together about the collar hinge.
- The wall liners meet at mitered corners. Each shared doorway half ends at the center of its partition. The cabin trim, gasket, reveal, and exterior glazing have separate surfaces. Keep that separation when mapping finishes to the game rasterizer. The exterior provides the pane wherever an aperture has a matching `outerFaces` record.
- The inner pressure door telescopes into the starboard pocket on two tracks. Keep this motion when wiring the door. The port side has room for a jamb but cannot house a door leaf without protruding through the hull. Keep the passage blocked until the leaves have cleared it.
- Use the current interaction positions. The crew light switch is on the inboard bulkhead near the galley and the collar release is on the port wall of the airlock. Both pressure door releases sit on their corresponding bulkheads. The crew bunk, recycler, and engineering inverter now clear their approaches.
- Recheck the doors from both sides at 320×180, including the hinge sweep, the new wall switches, the crew window, and the gantry's service passage. Repeat the walk through all seven rooms after mapping the hull mesh and fixture footprints into the game.
