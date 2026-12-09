# Space Wanderer editor asset pack

This package contains 14 editable exports from the ship editor catalog, their geometry/material/action/wiring JSON, the source proposal folders and previews, the editor catalog/source code, and concept reference images.

## Contents

- `catalog-assets/<id>/`: portable editor project and split JSON exports for each catalog entry.
- `source-proposals/`: original proposal files, previews, wiring notes, and the ocean-world handoff.
- `editor-source/ship-editor/`: editor code and component catalog used to author these assets.
- `reference-art/concepts/`: faction concept images.
- `catalog.json`: IDs, categories, and geometry counts.

The exported project files are the portable source of truth. Catalog entries generated from game meshes are included as full geometry JSON, so they do not need to be regenerated to inspect or edit them.
