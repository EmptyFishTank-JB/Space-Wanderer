"""A drum station bay, class S (drum2): the closed room under a pad, in the pad's frame (x along the axis, y across, z the pad's up; z = 0 the hangar wall,
the room below it). Drawn when its pad's lift is down."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import drumlib as D

SIZE = 'S'
ln, wd = D.PAD_SIZES[SIZE]
CONFIG = {
    'id': 'drum-bay-s', 'name': 'Drum station bay S', 'atlas': [1024], 'lodPx': [0],
    'size': {'length': ln + 12, 'span': wd + 12, 'height': D.BAY_DEPTH[SIZE]},
    'bounds': None, 'texm': 0.25,
    'paint': {'ao_distance': 8.0, 'ao_samples': int(os.environ.get('SW_AO_SAMPLES', '16')), 'soot': []},
}

def build(B, lod):
    D.mats(B); D.parts(B, inner=D.INNER_PARTS + ['bay', 'bayfloor', 'bayarms'])
    D.build_bay(B, SIZE)
