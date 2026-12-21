"""The drum station's hull (drum3): the chamfered cube, outside, at the racers' bar and more. See tools/blender/drumlib.py for the shape and the concept files, and
tools/blender/drumhull.py for the hull itself.

LOD 0: layered armor plates with thickness and beveled edges, sub-panels, hatches, louvers, windows in lit strips, clamp sockets, vents, domes, floodlights; heavy beveled
girders along every edge, corner nodes with RCS blocks; the front plate's deep rim, buttresses, panel rings, slot frame, light housings and guidance bars; the back plate's
reactor face with trusses, gantries and heat exchangers; radiators, lattice masts and dishes. Its atlas is 4096 square (about a meter a texel, with baked occlusion, edge wear,
grime, the station's name and number, plate numbers and hazard chevrons painted in); the drumshader's detail layer adds the finer grain close up.
LODs 1 and 2: the big forms only, their atlases baked from LOD 0's (hdlib.transfer), so the silhouette and the color match across the switch.
The inside (hangar, tunnel) is the model `drum-hangar`; the bays are `drum-bay-s`, `-m` and `-l`. Lamps the game drives (the slot's, the approach rings', the beacons') are not
geometry: the game draws them from the landmarks (src/flight/drumlamps.js); the beacons' masts are the `beacons` attach points.
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import drumlib as D
import drumdecals

CONFIG = {
    'id': 'drum', 'name': 'Drum station hull', 'atlas': [4096, 1024, 256], 'lodPx': [90, 16, 0], 'bake_from_lod0': True,
    'size': {'length': 1800, 'span': 1800, 'height': 1800, 'diameter': 1800},
    'bounds': None, 'texm': 0.9,
    'paint': {'mirror_y': True, 'unwrap_angle': 80, 'margin_px': 1.2, 'ao_distance': 14.0, 'ao_samples': int(os.environ.get('SW_AO_SAMPLES', '12')), 'soot': []},
}

def decals(lod):
    return drumdecals.decals(lod)

def build(B, lod):
    D.mats(B); D.parts(B)
    D.build_hull(B, lod, attach=(lod == 0))
