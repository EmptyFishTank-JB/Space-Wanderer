"""
The game's palette and dither (src/render/post.js: PALETTES, quantTables, quantizePass) in numpy, for the drum station's
pixel-look previews.  Same arithmetic as the game: Bayer thresholds, the cube / ramp / set kinds, the weighted nearest
color for a set.  Pictures are float RGB arrays (h, w, 3) in 0..1 display values; the result is the same shape.
"""
import numpy as np

PALETTES = {
    'c256': {'levels': [8, 8, 4]},
    'c64': {'levels': [4, 4, 4]},
    'c16': {'set': [[0, 0, 0], [20, 22, 40], [44, 52, 84], [86, 104, 150], [150, 180, 220], [236, 240, 244], [56, 58, 64], [104, 106, 112], [168, 170, 176],
                    [92, 56, 40], [176, 104, 56], [236, 184, 92], [64, 96, 48], [120, 200, 150], [40, 120, 130], [168, 52, 44]]},
}
BAYER = {2: [0, 2, 3, 1], 4: [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]}


def quantize(img, palette='c256', dither=4):
    h, w, _ = img.shape
    B = np.clip(np.round(img * 255), 0, 255).astype(np.int32)
    P = PALETTES[palette]
    n = dither if dither in (2, 4) else 0
    cells = BAYER[n] if n else [0]
    m = len(cells)
    th = np.array([((c + 0.5) / m - 0.5) * 0.8 if n else 0 for c in cells]).reshape((n, n) if n else (1, 1))
    ys, xs = np.mgrid[0:h, 0:w]
    T = th[ys % th.shape[0], xs % th.shape[1]]
    if 'levels' in P:
        out = np.empty_like(B)
        for ch in range(3):
            k = P['levels'][ch] - 1
            step = 255 / k
            lv = np.clip(np.round((B[..., ch] + T * step) / step), 0, k)
            out[..., ch] = np.round(lv * step)
        return out / 255.0
    cols = np.array(P['set'], dtype=np.float64)
    spread = 56
    v = np.clip(np.round(B + T[..., None] * spread), 0, 255).astype(np.int32) >> 3  # to 32 levels
    R, G, Bb = v[..., 0] * 8 + 4, v[..., 1] * 8 + 4, v[..., 2] * 8 + 4
    best = np.zeros((h, w), dtype=np.int32)
    bd = np.full((h, w), np.inf)
    for i, c in enumerate(cols):
        rm = (R + c[0]) / 2
        d = (2 + rm / 256) * (R - c[0]) ** 2 + 4 * (G - c[1]) ** 2 + (2 + (255 - rm) / 256) * (Bb - c[2]) ** 2
        mask = d < bd
        bd = np.where(mask, d, bd)
        best = np.where(mask, i, best)
    return cols[best] / 255.0


def upscale(img, k=4):
    return np.repeat(np.repeat(img, k, axis=0), k, axis=1)
