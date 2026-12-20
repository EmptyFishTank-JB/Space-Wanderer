"""The drum station's hull (drum2): the chamfered cube, outside. Game frame, meters. See tools/blender/drumlib.py for the shape and the concept files.

LOD 0 (the racers' bar and more: a station is 1800 m across) with raised panels, ribs, windows, vents, radiators, masts, dishes, the slot's frame and
the engine cluster; LOD 1 flat panels and beams; LOD 2 the silhouette. The inside (hangar, tunnel) is the model `drum-hangar`; the bays are
`drum-bay-s`, `-m` and `-l`. Lamps that the game drives (the slot's, the approach rings', the beacons') are not geometry: the game draws them from the
landmarks (src/flight/drumlamps.js); the beacons' masts are the `beacons` attach points below.
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import drumlib as D

CONFIG = {
    'id': 'drum', 'name': 'Drum station hull', 'atlas': [2048, 1024, 256], 'lodPx': [90, 16, 0],
    'size': {'length': 1800, 'span': 1800, 'height': 1800, 'diameter': 1800},
    'bounds': None, 'texm': 1.6,
    'paint': {'ao_distance': 30.0, 'ao_samples': int(os.environ.get('SW_AO_SAMPLES', '12')), 'soot': []},
}

def build(B, lod):
    D.mats(B); D.parts(B)
    D.build_hull(B, lod, attach=(lod == 0))
