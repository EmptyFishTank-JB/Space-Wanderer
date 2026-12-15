#!/usr/bin/env python3
"""A people's sprites, lifted off its concept sheet (assets/concepts/peoples/): the front, side and rear figures sampled on
the sheet's own pixel-art grid (one art pixel per block, its median), the sheet's backdrop flooded away from the
edges, the three quantized together to one palette, and each palette color tagged with what it's of (skin, the
tabard's cloth...) so a clan's or an individual's colors can be put in its place. Writes src/aliens/sheets/<id>.js,
the views as strings of palette indexes (no image decoding needed to draw them, in the browser or in node).

    python3 tools/sheet2sprite.py tools/sheets/krathul.json

Needs Python 3 with Pillow and NumPy. The spec: { id, src, bg (the backdrop's color), tol, height (m: the figure's),
grid: { p (the block's size, px) }, gaps (x ranges of bare backdrop between the figures, to measure it in), figs: { front | side | back: { x: [x0, x1], y: [y0, y1], ox, oy (where a block
edge is) } }, groups: { material: hue rule } }.
"""
import colorsys, json, os, sys
from collections import deque

import numpy as np
from PIL import Image

ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'  # a palette index; '.' is clear
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def grab(im, f, p):
    """The figure's art pixels: the median of each block's inner pixels, on the grid."""
    xs = np.arange(f['ox'], f['x'][1], p)
    ys = np.arange(f['oy'], f['y'][1], p)
    xs, ys = xs[xs >= f['x'][0] - p], ys[ys >= f['y'][0] - p]
    out = np.zeros((len(ys) - 1, len(xs) - 1, 3))
    for j in range(len(ys) - 1):
        for i in range(len(xs) - 1):
            a = im[int(round(ys[j] + 1)):int(round(ys[j + 1] - 1)) + 1, int(round(xs[i] + 1)):int(round(xs[i + 1] - 1)) + 1].reshape(-1, 3)
            out[j, i] = np.median(a, axis=0) if len(a) else im[int(ys[j]), int(xs[i])]
    return out


def backdrop(im, gaps, y0, y1, p, oy):
    """The sheet's backdrop, row by row of art pixels: the median of the gaps between the figures (they're bare)."""
    ys = np.arange(oy, y1, p)
    ys = ys[ys >= y0 - p]
    out = []
    for j in range(len(ys) - 1):
        a, b = int(round(ys[j] + 1)), int(round(ys[j + 1] - 1)) + 1
        out.append(np.median(np.concatenate([im[a:b, x0:x1].reshape(-1, 3) for x0, x1 in gaps]), axis=0))
    return np.array(out)


def matte(a, bg, tol):
    """What isn't backdrop: only what's the backdrop's own color (each row's, within tol) and reached from the edges is
    cleared. A figure's own darks (black armor, shadowed scales, outlines) differ from it, if only a little, and stay."""
    h, w, _ = a.shape
    bgr = bg if bg.ndim == 2 else np.repeat(bg[None, :], h, axis=0)
    near = np.abs(a - bgr[:h, None, :]).max(axis=2) <= tol
    keep, q = np.ones((h, w), bool), deque()
    for y in range(h):
        for x in range(w):
            if (y in (0, h - 1) or x in (0, w - 1)) and near[y, x] and keep[y, x]:
                keep[y, x] = False
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            yy, xx = y + dy, x + dx
            if 0 <= yy < h and 0 <= xx < w and keep[yy, xx] and near[yy, xx]:
                keep[yy, xx] = False
                q.append((yy, xx))
    # backdrop enclosed by the figure (between an arm and the body, between the legs): the backdrop's own color, or as
    # shaded near the figure (no brighter than it, nor much darker, and as green-gray), in a patch holding some of the
    # backdrop's own color. The figure's darks are brighter than it or of another hue (scaled shins, armor), and its
    # outlines hold none of its own color, so they stay
    B = bgr[:h, None, :]
    shady = np.all(a <= B + 3, axis=2) & np.all(a >= B - 12, axis=2) & (a[..., 1] >= np.maximum(a[..., 0], a[..., 2]) - 1)
    seen = np.zeros((h, w), bool)
    for y in range(h):
        for x in range(w):
            if seen[y, x] or not keep[y, x] or not shady[y, x]:
                continue
            patch, q2 = [], deque([(y, x)])
            seen[y, x] = True
            while q2:
                cy, cx = q2.popleft()
                patch.append((cy, cx))
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    yy, xx = cy + dy, cx + dx
                    if 0 <= yy < h and 0 <= xx < w and not seen[yy, xx] and keep[yy, xx] and shady[yy, xx]:
                        seen[yy, xx] = True
                        q2.append((yy, xx))
            if sum(near[py, px] for py, px in patch) >= 2:
                for py, px in patch:
                    keep[py, px] = False
    # a lone art pixel standing in the backdrop and nearly its color (the sheet's compression): gone too
    for y in range(h):
        for x in range(w):
            if keep[y, x] and np.abs(a[y, x] - bgr[min(y, len(bgr) - 1)]).max() <= tol * 2 and sum(keep[y + dy, x + dx] for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)) if 0 <= y + dy < h and 0 <= x + dx < w) == 0:
                keep[y, x] = False
    return keep


def tag(c, rules):
    """What a palette color is of, by its hue, saturation and value against each group's rule."""
    h, s, v = colorsys.rgb_to_hsv(*(np.array(c) / 255.0))
    h *= 360
    for mat, r in rules.items():
        lo, hi = r['hue']
        inside = (lo <= h <= hi) if lo <= hi else (h >= lo or h <= hi)
        if inside and s >= r.get('sat', 0) and v >= r.get('val', 0):
            return mat
    return None


def main(spec_path):
    spec = json.load(open(spec_path))
    im = np.asarray(Image.open(os.path.join(ROOT, spec['src'])).convert('RGB')).astype(float)
    bg = np.array(spec['bg'], float)
    views = {}
    for name, f in spec['figs'].items():
        a = grab(im, f, spec['grid']['p'])
        # the backdrop measured in the gaps between the figures, row by row (else the spec's one color)
        rows_bg = backdrop(im, spec['gaps'], f['y'][0], f['y'][1], spec['grid']['p'], f['oy']) if spec.get('gaps') else bg
        keep = matte(a, rows_bg, spec['tol'])
        ys, xs = np.nonzero(keep)
        views[name] = (a[ys.min():ys.max() + 1, xs.min():xs.max() + 1], keep[ys.min():ys.max() + 1, xs.min():xs.max() + 1])
    # one palette for the three: their opaque pixels side by side, quantized together
    px = np.concatenate([a[k] for a, k in views.values()]).astype(np.uint8)
    strip = Image.fromarray(px.reshape(1, -1, 3))
    q = strip.quantize(colors=min(63, spec.get('colors', 56)), method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    pal = np.array(q.getpalette()[:3 * 63]).reshape(-1, 3)
    out_views = {}
    for name, (a, k) in views.items():
        h, w, _ = a.shape
        idx = np.asarray(Image.fromarray(a.astype(np.uint8)).quantize(palette=q, dither=Image.Dither.NONE))
        rows = [''.join(ALPHABET[idx[y, x]] if k[y, x] else '.' for x in range(w)) for y in range(h)]
        out_views[name] = {'w': w, 'h': h, 'rows': rows}
    used = sorted({ALPHABET.index(ch) for v in out_views.values() for r in v['rows'] for ch in r if ch != '.'})
    palette = [[int(v) for v in pal[i]] if i in used else [0, 0, 0] for i in range(max(used) + 1)]
    groups = {}
    for i in used:
        m = tag(palette[i], spec.get('groups', {}))
        if m:
            groups.setdefault(m, []).append(i)
    # each group's own average color, by how many texels show it (what an individual's colors are measured against)
    count = {}
    for v in out_views.values():
        for r in v['rows']:
            for ch in r:
                if ch != '.':
                    count[ALPHABET.index(ch)] = count.get(ALPHABET.index(ch), 0) + 1
    means = {m: [round(sum(palette[i][c] * count.get(i, 0) for i in ids) / max(1, sum(count.get(i, 0) for i in ids))) for c in range(3)] for m, ids in groups.items()}
    tall = max(v['h'] for v in out_views.values())
    out = os.path.join(ROOT, 'src', 'aliens', 'sheets', f"{spec['id']}.js")
    with open(out, 'w') as fh:
        fh.write(f"// The {spec['name']}'s sprites, lifted off its concept sheet ({spec['src']}) by tools/sheet2sprite.py from\n")
        fh.write(f"// {os.path.relpath(spec_path, ROOT)}: the front, side (its left) and rear, one art pixel a texel, as palette indexes\n")
        fh.write("// ('.' clear). Generated: edit the spec and run the tool again rather than this. Pure: no DOM.\n")
        fh.write('export const SHEET = ' + json.dumps({
            'id': spec['id'], 'height': spec['height'], 'tall': tall, 'alphabet': ALPHABET,
            'palette': palette, 'groups': groups, 'means': means, 'views': out_views,
        }, separators=(',', ':')).replace('"rows":[', '"rows":[\n').replace('","', '",\n"') + ';\n')
    print(out, {n: (v['w'], v['h']) for n, v in out_views.items()}, len(used), 'colors', {m: len(g) for m, g in groups.items()})


if __name__ == '__main__':
    main(sys.argv[1])
