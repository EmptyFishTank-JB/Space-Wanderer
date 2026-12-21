"""A contact sheet of a directory of tiles (bake_reference.py's or mat-check's .f32): per material albedo | height | roughness (| emission). Python 3 with numpy and Pillow.
    python3 sheet.py <dir> <out.png> [cols=3]
"""
import sys, os, json
import numpy as np
from PIL import Image, ImageDraw


def enc(x):
    x = np.clip(x, 0, 1)
    return (np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055) * 255 + 0.5).astype(np.uint8)


def main():
    d, out = sys.argv[1], sys.argv[2]
    cols = int(sys.argv[3]) if len(sys.argv) > 3 else 3
    idx = json.load(open(os.path.join(d, 'index.json')))
    n = idx['size']
    names = sorted(idx['mats'])
    tiles = []
    for nm in names:
        a = np.fromfile(os.path.join(d, nm + '.f32'), dtype=np.float32).reshape(n, n, 8)[::-1]
        alb = enc(a[:, :, 0:3])
        hh = np.repeat(enc(a[:, :, 3:4]), 3, 2)
        rr = np.repeat(enc(a[:, :, 4:5]), 3, 2)
        em = enc(np.clip(a[:, :, 5:8] / 5.0, 0, 1))
        row = np.concatenate([alb, hh, rr] + ([em] if a[:, :, 5:8].max() > 0 else []), axis=1)
        im = Image.fromarray(row); ImageDraw.Draw(im).text((4, 4), nm, fill=(255, 0, 255))
        tiles.append(np.array(im))
    w = max(t.shape[1] for t in tiles)
    tiles = [np.pad(t, ((0, 0), (0, w - t.shape[1]), (0, 0))) for t in tiles]
    rows = [np.concatenate(tiles[i:i + cols] + [np.zeros_like(tiles[0])] * (cols - len(tiles[i:i + cols])), axis=1) for i in range(0, len(tiles), cols)]
    Image.fromarray(np.concatenate(rows, axis=0)).save(out)


main()
