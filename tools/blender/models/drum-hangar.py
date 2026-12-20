"""The drum station's inside (drum2): the hangar, the tunnel and the end walls, one LOD. Drawn only from inside the station or in front of the slot.
The pads' openings are holes with coamings; the pads themselves (the lifts), their hatches and the bays are separate models the game moves
(src/flight/bays.js). Nothing here stands over a pad's footprint or its approach: ribs and gantry arches are in the gaps between the pads."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import drumlib as D

CONFIG = {
    'id': 'drum-hangar', 'name': 'Drum station hangar', 'atlas': [2048], 'lodPx': [0],
    'size': {'length': 1510, 'span': 660, 'height': 660},
    'bounds': None, 'texm': 0.9,
    'paint': {'ao_distance': 14.0, 'ao_samples': int(os.environ.get('SW_AO_SAMPLES', '12')), 'soot': []},
}

def build(B, lod):
    D.mats(B); D.parts(B, inner=D.INNER_PARTS)
    D.build_hangar(B, lod)
