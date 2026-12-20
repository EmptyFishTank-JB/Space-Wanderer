"""Space Wanderer: the drum hull's paint decals (drum3): the station's name and number stenciled large on the sides, a number on every plate, hazard chevrons on the
orange bands, the authority's roundel. Functions of the texel's place and normal that recolor texels of the baked atlas (hdlib.paint calls them with out, P, N, matid, filled).
No real-world marks: the roundel is a generic ring with a chevron, the name an invented one."""
import math
import numpy as np
import drumlib as D

NAME = 'HALCYON'
NUMBER = '07'
G = {
    'H': ['X...X', 'X...X', 'X...X', 'XXXXX', 'X...X', 'X...X', 'X...X'], 'A': ['.XXX.', 'X...X', 'X...X', 'XXXXX', 'X...X', 'X...X', 'X...X'],
    'L': ['X....', 'X....', 'X....', 'X....', 'X....', 'X....', 'XXXXX'], 'C': ['.XXXX', 'X....', 'X....', 'X....', 'X....', 'X....', '.XXXX'],
    'Y': ['X...X', 'X...X', '.X.X.', '..X..', '..X..', '..X..', '..X..'], 'O': ['.XXX.', 'X...X', 'X...X', 'X...X', 'X...X', 'X...X', '.XXX.'],
    'N': ['X...X', 'XX..X', 'X.X.X', 'X..XX', 'X...X', 'X...X', 'X...X'], 'S': ['.XXXX', 'X....', 'X....', '.XXX.', '....X', '....X', 'XXXX.'],
    'T': ['XXXXX', '..X..', '..X..', '..X..', '..X..', '..X..', '..X..'], 'B': ['XXXX.', 'X...X', 'X...X', 'XXXX.', 'X...X', 'X...X', 'XXXX.'],
    'D': ['XXXX.', 'X...X', 'X...X', 'X...X', 'X...X', 'X...X', 'XXXX.'], 'E': ['XXXXX', 'X....', 'X....', 'XXXX.', 'X....', 'X....', 'XXXXX'],
    'F': ['XXXXX', 'X....', 'X....', 'XXXX.', 'X....', 'X....', 'X....'], '-': ['.....', '.....', '.....', 'XXXXX', '.....', '.....', '.....'],
    '0': ['.XXX.', 'X...X', 'X..XX', 'X.X.X', 'XX..X', 'X...X', '.XXX.'], '1': ['..X..', '.XX..', '..X..', '..X..', '..X..', '..X..', '.XXX.'],
    '2': ['.XXX.', 'X...X', '....X', '...X.', '..X..', '.X...', 'XXXXX'], '3': ['XXXX.', '....X', '....X', '.XXX.', '....X', '....X', 'XXXX.'],
    '4': ['...X.', '..XX.', '.X.X.', 'X..X.', 'XXXXX', '...X.', '...X.'], '5': ['XXXXX', 'X....', 'XXXX.', '....X', '....X', 'X...X', '.XXX.'],
    '6': ['.XXX.', 'X....', 'X....', 'XXXX.', 'X...X', 'X...X', '.XXX.'], '7': ['XXXXX', '....X', '...X.', '..X..', '.X...', '.X...', '.X...'],
    '8': ['.XXX.', 'X...X', 'X...X', '.XXX.', 'X...X', 'X...X', '.XXX.'], '9': ['.XXX.', 'X...X', 'X...X', '.XXXX', '....X', '....X', '.XXX.'],
}
CH = sorted(G)
ATLAS = np.array([[[c == 'X' for c in row] for row in G[ch]] for ch in CH])       # (chars, 7, 5)
IDX = {c: i for i, c in enumerate(CH)}

def decals(lod):
    if lod != 0: return []          # the smaller LODs take the first atlas's paint (hdlib.transfer)
    U, V = D.SIDE / 2, D.PLATE
    def fn(out, P, N, matid, filled):
        for k in range(8):
            d = np.array(D.face_dir(k), np.float32); e1 = np.array(D.cross((1.0, 0.0, 0.0), D.face_dir(k)), np.float32)
            on = filled & ((N @ d) > 0.97) & (np.abs(P @ d - D.A_OUT) < 6.0)
            if not on.any(): continue
            ys, xs = np.nonzero(on)
            pp = P[ys, xs]; u = pp @ e1; v = pp[:, 0]
            h = pp @ d - D.A_OUT
            sub = np.zeros(on.shape, bool); sub[ys, xs] = True
            # plate numbers: a letter (the column) and a digit (the row) at the corner of every large plate, small, dark
            iu = np.floor((u + U) / (2 * U / 6)).astype(np.int64); jv = np.floor((v + V) / (2 * V / 8)).astype(np.int64)
            lu = (u + U) - iu * (2 * U / 6); lv = (v + V) - jv * (2 * V / 8)
            idc = np.clip(iu, 0, 5); jc = np.clip(jv, 0, 7)
            px = 1.5
            # reading along +x (the game's frame is left-handed: a viewer outside a face, its e1 up, has +x to the right)
            s = lv - 14.0; t = lu - 14.0
            plate_h = (h > 2.9) & (h < 3.3) & (iu >= 0) & (iu < 6) & (jv >= 0) & (jv < 8)
            col = np.floor(s / (6 * px)).astype(np.int64); colp = np.floor((s - col * 6 * px) / px).astype(np.int64); row = 6 - np.floor(t / px).astype(np.int64)
            okp = plate_h & (col >= 0) & (col < 2) & (colp >= 0) & (colp < 5) & (row >= 0) & (row < 7)
            chs = np.where(col == 0, idc + IDX['A'] - 0, jc + 1)
            letters = np.array([IDX[c] for c in 'ABCDEF']); digits = np.array([IDX[str(q)] for q in range(1, 9)])
            cid = np.where(col == 0, letters[np.clip(idc, 0, 5)], digits[np.clip(jc, 0, 7)])
            lit = np.zeros(len(u), bool)
            lit[okp] = ATLAS[cid[okp], row[okp], colp[okp]]
            out[ys[lit], xs[lit]] = out[ys[lit], xs[lit]] * 0.45 + np.array([40, 44, 54], np.float32) * 0.55
            # the orange bands' chevrons
            for j in (2, 6):
                vb = -V + 2 * V * j / 8
                band = (np.abs(v - vb) < 3.0) & (h > 3.8) & (h < 5.2)
                st = (np.floor((u + v) / 5.0).astype(np.int64) % 2) == 0
                m = band & st
                out[ys[m], xs[m]] = out[ys[m], xs[m]] * 0.35 + np.array([36, 30, 26], np.float32) * 0.65
            # the name down side 0 and the number on sides 1 and 2, big, orange, on the clear plates in the middle two columns
            if k in (0, 1, 2):
                clear = plate_h | ((h > 3.6) & (h < 4.0))                    # the plain plate tops of the corridor
                if k == 0:
                    px_ = 14.0
                    s_ = v; t_ = u + 3.5 * px_
                    _text(out, ys, xs, s_, t_, NAME, px_, -len(NAME) * 6 * px_ / 2, 0.0, (232, 122, 46), plate_h | clear)
                    _text(out, ys, xs, v, u - 70.0, 'STN-' + NUMBER, 4.0, -(7 * 6 * 4.0) / 2, 0.0, (40, 44, 54), plate_h | clear)
                else:
                    px_ = 26.0
                    _text(out, ys, xs, v, u + 3.5 * px_, NUMBER, px_, -(2 * 6 * px_) / 2, 0.0, (232, 122, 46), plate_h | clear)
    return [fn]

def _text(out, ys, xs, s, t, text, px, s0, t0, color, allow):
    """The glyphs of `text` over the listed texels (s, t given per listed texel), where allow."""
    n = len(text); pitch = 6 * px
    k = np.floor((s - s0) / pitch).astype(np.int64); col = np.floor(((s - s0) - k * pitch) / px).astype(np.int64); row = 6 - np.floor((t - t0) / px).astype(np.int64)
    ok = allow & (k >= 0) & (k < n) & (col >= 0) & (col < 5) & (row >= 0) & (row < 7)
    ids = np.array([IDX[c] for c in text]); hit = np.zeros(len(s), bool)
    hit[ok] = ATLAS[ids[k[ok]], row[ok], col[ok]]
    out[ys[hit], xs[hit]] = np.array(color, np.float32)
