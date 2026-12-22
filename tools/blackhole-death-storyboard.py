# The point-of-no-return death sequence as a concept storyboard (docs/concepts/blackhole-death/): a MOCKUP, not the built feature.
# Real frames from the game (tools/blackhole-death-storyboard-shots.mjs) with the sequence's effects painted on here, at the render
# scale's internal 640x360, palette-quantized with a Bayer dither and scaled up nearest-neighbor. No game code is used but its 3x5 font.
# The last two frames (the lost screen and the clone bay) are drawn here from nothing.
#   node tools/blackhole-death-storyboard-shots.mjs --out /some/scratch/dir
#   python3 tools/blackhole-death-storyboard.py --src /some/scratch/dir [--out docs/concepts/blackhole-death]
# Needs numpy and Pillow.
import argparse, pathlib, re
import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
ap = argparse.ArgumentParser()
ap.add_argument('--src', default=None, help='the captures; without it, frames 1-10 are reused from the saved frames/*.png')
ap.add_argument('--out', default=str(ROOT / 'docs' / 'concepts' / 'blackhole-death'))
A = ap.parse_args()
SRC, OUT = (pathlib.Path(A.src) if A.src else None), pathlib.Path(A.out)
(OUT / 'frames').mkdir(parents=True, exist_ok=True)
W, H = 640, 360
YY, XX = np.mgrid[0:H, 0:W].astype(np.float32)

GREEN, AMBER, BLUE, RED, DIM, WHITE = (150, 240, 190), (240, 200, 120), (140, 190, 255), (255, 110, 90), (110, 150, 130), (230, 240, 235)
_js = (ROOT / 'src' / 'render' / 'gfx.js').read_text()
_block = _js[_js.index('export const GLYPHS'):_js.index('export const WIDE_GLYPHS')]
GLYPHS = {(a or b): bits for a, b, bits in re.findall(r"(?:'(.{1,2}?)'|\b([A-Z0-9])): '([01]{15})'", _block)}
GLYPHS["'"] = '010010000000000'

# ───────── drawing, in units of u pixels (u=2: the HUD's 320x180 on the 640x360 picture) ─────────
def rect(a, col, x, y, w, h, al=1.0, u=2):
    x0, y0, x1, y1 = max(0, int(x * u)), max(0, int(y * u)), min(a.shape[1], int((x + w) * u)), min(a.shape[0], int((y + h) * u))
    if x1 > x0 and y1 > y0:
        a[y0:y1, x0:x1] = a[y0:y1, x0:x1] * (1 - al) + np.array(col, np.float32) * al

def tw(s): return len(s) * 4 - 1

def text(a, s, x, y, col, al=1.0, u=2):
    for n, ch in enumerate(s.upper()):
        g = GLYPHS.get(ch, GLYPHS[' '])
        for i, bit in enumerate(g):
            if bit == '1':
                rect(a, col, x + n * 4 + i % 3, y + i // 3, 1, 1, al, u)

def ctext(a, s, cx, y, col, al=1.0, u=2): text(a, s, round(cx - tw(s) / 2), y, col, al, u)

def banner(a, title, sub, col, y=30, cx=160):
    """The game's own banner shape (src/flight/landing-draw.js drawBanner)."""
    w = max(tw(title), tw(sub) if sub else 0) + 10
    rect(a, (0, 0, 0), cx - w / 2, y, w, 11, 0.72)
    rect(a, col, cx - w / 2, y, w, 1)
    ctext(a, title, cx, y + 3, col)
    if sub:
        rect(a, (0, 0, 0), cx - w / 2, y + 11, w, 8, 0.72)
        ctext(a, sub, cx, y + 12, WHITE, 0.95)

def margin(a, level, col, x=6, y=39):
    """A mocked ESCAPE MARGIN gauge: ten cells and the word."""
    rect(a, (0, 0, 0), x - 2, y - 2, 64, 18, 0.65)
    text(a, 'ESCAPE MARGIN', x, y, col)
    for i in range(10):
        rect(a, col if i < level else (45, 50, 55), x + i * 6, y + 8, 5, 5)

def vector(a, cx, cy, col):
    """A mocked escape-vector cue: chevrons pointing down and back, away from the hole."""
    for k in range(3):
        for i in range(6):
            al = 1 - k * 0.25
            rect(a, col, cx - 6 + i, cy + k * 5 + i // 2, 1, 2, al)
            rect(a, col, cx + 5 - i, cy + k * 5 + i // 2, 1, 2, al)
    ctext(a, 'ESCAPE VECTOR: BEHIND', cx, cy + 19, col)

def alarms(a, lines, y=44):
    for i, (s, col) in enumerate(lines):
        w = tw(s) + 6
        rect(a, (0, 0, 0), 318 - w, y + i * 10, w, 9, 0.72)
        rect(a, col, 317, y + i * 10, 1, 9)
        text(a, s, 315 - tw(s), y + 2 + i * 10, col)

def comms(a, s, seed, noise, y=114):
    rng = np.random.default_rng(seed)
    out = ''.join(c if c == ' ' or rng.random() > noise else rng.choice(list('%/_-.:')) for c in s)
    rect(a, (0, 0, 0), 4, y, tw(out) + 6, 9, 0.7)
    text(a, out, 7, y + 2, DIM)
    for _ in range(int(noise * 200)):
        x, yy = rng.integers(2, 150), rng.integers(y - 3, y + 12)
        rect(a, (170, 190, 180), x, yy, rng.integers(1, 7), 0.5, 0.45)

# ───────── the pictures ─────────
def load(name):
    im = Image.open(SRC / f'{name}.png').convert('RGB')
    return np.asarray(im.resize((W, H), Image.NEAREST), np.float32).copy()

def sample(a, x, y):
    return a[np.clip(y, 0, H - 1).astype(np.int32), np.clip(x, 0, W - 1).astype(np.int32)]

def polar(c):
    dx, dy = XX - c[0], YY - c[1]
    return dx, dy, np.hypot(dx, dy) + 1e-3

def zoom(a, c, k):
    return sample(a, c[0] + (XX - c[0]) / k, c[1] + (YY - c[1]) / k)

def stretch(a, c, amt, taps=14):
    """Pulled toward the hole: each pixel a run of samples along its radius, narrowed across it (spaghettification)."""
    if amt <= 0: return a
    dx, dy, r = polar(c)
    edge = np.clip((r - 24) / 150, 0, 1)
    acc = np.zeros_like(a)
    for i in range(taps):
        k = 1 + amt * edge * (i / (taps - 1))
        acc += sample(a, c[0] + dx * k / (1 + amt * 0.35 * edge), c[1] + dy * k)
    mean = acc / taps
    return mean * 0.8 + sample(a, c[0] + dx * (1 + amt * edge * 0.5), c[1] + dy) * 0.2

def squeeze(a, c, R, blue, rear=1.0):
    """The outside universe packed into a disk of radius R ahead, bright and blue; outside the disk, what's left is dim and red."""
    dx, dy, r = polar(c)
    k = max(W * 0.55 / R, 1)
    q = r / R
    f = 1 + (k - 1) * np.clip((q - 0.3) / 0.7, 0, 1)
    ins = sample(a, c[0] + dx * f, c[1] + dy * f)
    t = np.clip((q - 0.2) / 0.8, 0, 1)[..., None] * blue
    ins = ins * (1 + 0.55 * t) * (1 - t * 0.5) + np.array((90, 150, 255), np.float32) * t * 0.5
    rim = np.exp(-((q - 0.96) / 0.07) ** 2)[..., None]
    ins += rim * np.array((90, 160, 255), np.float32) * blue
    lum = a.mean(axis=2, keepdims=True)
    out = lum * np.array((0.42, 0.07, 0.04), np.float32) * rear + np.array((10, 0, 0), np.float32)
    m = np.clip((1.05 - q) / 0.12, 0, 1)[..., None]
    return ins * m + out * (1 - m)

def streaks(a, c, n, length, seed=7):
    rng = np.random.default_rng(seed)
    for _ in range(n):
        th, r0 = rng.uniform(0, 2 * np.pi), rng.uniform(55, 380)
        L = length * (r0 / 200) * rng.uniform(0.4, 1.3)
        col = np.array((150, 190, 255) if r0 < 170 else (210, 215, 235) if r0 < 260 else (200, 90, 70), np.float32)
        for i in range(int(L)):
            x, y = int(c[0] + np.cos(th) * (r0 + i)), int(c[1] + np.sin(th) * (r0 + i))
            if 0 <= x < W and 0 <= y < H:
                al = 0.75 * (1 - i / L)
                a[y, x] = a[y, x] * (1 - al) + col * al
    return a

# (the window of the cockpit view on the 640x360 picture: outside it is canopy and dash)
WIN = (XX >= 27) & (XX < 613) & (YY >= 28) & (YY < 297)

def cockpit(shot):
    """The canopy and the HUD, lifted from the frame looking away from the hole: (pixels, coverage)."""
    a = load(f'{shot}-away')
    lum, sat = a.mean(axis=2), a.max(axis=2) - a.min(axis=2)
    hud = (lum > 58) | ((sat > 48) & (lum > 30))
    n = sum(np.roll(np.roll(hud, i, 0), j, 1).astype(np.int8) for i in (-1, 0, 1) for j in (-1, 0, 1))
    hud &= n >= 3
    hud[60:92, 230:410] = False  # (a constellation's name in the sky behind)
    cov = np.where(WIN, 0.0, 0.9).astype(np.float32)
    cov[hud] = 1.0
    # the dim boxes behind the HUD's readouts, so the text stays legible over a bright disk
    for x, y, w, h in ((4, 4, 120, 56), (505, 180, 132, 75), (4, 300, 118, 26)):
        sel = (XX >= x) & (XX < x + w) & (YY >= y) & (YY < y + h) & ~hud
        cov[sel] = np.maximum(cov[sel], 0.55)
        a[sel] *= 0.35
    return a, cov[..., None]

def shake(layer, dx, dy, ghost=0.0):
    a, cov = layer
    a1, c1 = np.roll(a, (dy, dx), (0, 1)), np.roll(cov, (dy, dx), (0, 1))
    if ghost:
        a2, c2 = np.roll(a, (-dy, -dx * 2), (0, 1)), np.roll(cov, (-dy, -dx * 2), (0, 1))
        a1 = a1 * (1 - ghost * c2) + a2 * ghost * c2
        c1 = np.maximum(c1, c2 * ghost)
    return a1, c1

def over(bg, layer):
    a, cov = layer
    return bg * (1 - cov) + a * cov

def aberrate(a, c, px):
    dx, dy, r = polar(c)
    ux, uy = dx / r, dy / r
    s = np.clip(r / 200, 0, 1) * px
    out = a.copy()
    out[..., 0] = sample(a[..., 0], XX - ux * s, YY - uy * s)
    out[..., 2] = sample(a[..., 2], XX + ux * s, YY + uy * s)
    return out

def vignette(a, col, k):
    r = np.hypot((XX - W / 2) / (W / 2), (YY - H / 2) / (H / 2))
    m = (np.clip(r - 0.55, 0, 1) * k)[..., None].clip(0, 1)
    return a * (1 - m) + np.array(col, np.float32) * m

BAYER = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]], np.float32) / 16 - 0.47
def quantize(a, levels=32):
    step = 255 / (levels - 1)
    d = np.tile(BAYER, (H // 4, W // 4))[..., None]
    return np.clip(np.floor(a / step + d + 0.5) * step, 0, 255).astype(np.uint8)

def ring(a, c, r, col):
    dx, dy, rr = polar(c)
    dash = (np.floor((np.arctan2(dy, dx) + np.pi) * 14) % 2 == 0)
    a[(np.abs(rr - r) < 1.2) & dash] = col

# ───────── the frames ─────────
def approach(shot):
    return load(f'{shot}-outside'), cockpit(shot)

def f_far():
    bg, ck = approach('far')
    a = over(bg, ck)
    banner(a, 'BLACK HOLE AHEAD', 'GRAVITY WELL - STAND OFF', AMBER, y=15)
    return a

def f_near():
    c = (352, 116)
    bg, ck = approach('near')
    a = over(aberrate(bg, c, 1.5), shake(ck, 1, 0))
    banner(a, 'PULL RISING', 'TURN AWAY BEFORE THE DRIVE DROPS', AMBER, y=12)
    ring(a, c, 92, AMBER)
    ctext(a, 'DRIVE DROP LINE', 176, 106, AMBER)
    return a

def f_drop():
    c = (336, 118)
    bg, ck = approach('drop')
    bg = streaks(bg, c, 50, 14)
    # the drop's jolt: a flash, the picture thrown and doubled
    bg = bg * 0.75 + np.roll(bg, (6, -9), (0, 1)) * 0.25
    a = over(aberrate(bg, c, 3) * 1.12 + 10, shake(ck, -5, 3, 0.35))
    banner(a, 'GRAVITY DRIVE DROPPED', 'MASS PULL - REDLINE BURN TO ESCAPE', RED, y=20)
    margin(a, 6, AMBER)
    vector(a, 160, 108, AMBER)
    return a

def f_chase():
    a = streaks(load('chase-chase'), (320, 75), 70, 20)
    # the drive past its limit: redline glow at the nozzles (mocked)
    for nx, ny in ((283, 250), (320, 252), (355, 250)):
        for rad, col, al in ((34, (255, 70, 30), 0.55), (16, (255, 160, 60), 0.75), (6, (255, 245, 210), 1.0)):
            d = np.hypot((XX - nx), (YY - ny - rad * 0.35) * 0.75)
            m = (np.clip(1 - d / rad, 0, 1) * al)[..., None]
            a = a * (1 - m) + np.array(col, np.float32) * m
    a = a * 0.8 + np.roll(a, (3, 4), (0, 1)) * 0.2
    banner(a, 'REDLINE BURN', 'DRIVE 180% - HEAT CLIMBING', AMBER, y=14)
    margin(a, 5, AMBER)
    alarms(a, [('HEAT 78%', AMBER), ('FUEL X12', AMBER)])
    return a

def f_close():
    c = (320, 118)
    bg, ck = approach('close')
    bg = squeeze(bg, c, 330, 0.3, 1.6)
    bg = stretch(streaks(bg, c, 130, 34), c, 0.12)
    a = over(aberrate(bg, c, 2.5), shake(ck, 4, -3, 0.3))
    a = vignette(a, (120, 10, 0), 0.6)
    banner(a, 'ESCAPE MARGIN: RED', 'BURN HARD - HOLD THE VECTOR', RED, y=20)
    margin(a, 2, RED)
    alarms(a, [('HULL STRESS 61%', AMBER), ('HEAT 94%', RED), ('THRUSTER 2 OVERHEATING', RED)])
    vector(a, 160, 108, RED)
    comms(a, 'CONTROL: PULL AWAY NOW, YOU ARE TOO DEEP', 3, 0.16)
    return a

def rear_inset(a):
    """Looking back (an inset): the sky behind, red and dim."""
    sky = load('far-away')[100:262, 80:368]
    lum = sky.mean(axis=2, keepdims=True)
    red = lum * np.array((1.25, 0.22, 0.12), np.float32) + np.array((9, 0, 0), np.float32)
    im = np.asarray(Image.fromarray(np.clip(red, 0, 255).astype(np.uint8)).resize((144, 81), Image.NEAREST), np.float32).copy()
    rng = np.random.default_rng(11)
    for _ in range(60):
        x, y = rng.integers(2, 142), rng.integers(4, 78)
        im[y, x] = (rng.integers(80, 170), 24, 14)
    x0, y0 = 8, 128
    a[y0 - 2:y0 + 83, x0 - 2:x0 + 146] = (120, 40, 30)
    a[y0:y0 + 81, x0:x0 + 144] = im
    rect(a, (0, 0, 0), 5, 65, 54, 8, 0.6)
    text(a, 'LOOKING BACK', 7, 66, RED)

def f_brink():
    c = (320, 120)
    bg, ck = approach('brink')
    bg = squeeze(bg, c, 270, 0.55)
    bg = stretch(streaks(bg, c, 190, 48), c, 0.2)
    a = over(aberrate(bg, c, 3.5), shake(ck, -6, 4, 0.4))
    ring(a, c, 112, RED)
    a = vignette(a, (140, 0, 0), 0.75)
    rear_inset(a)
    banner(a, 'POINT OF NO RETURN AHEAD', 'LAST CHANCE: 4 S', RED, y=20)
    margin(a, 1, RED, x=6, y=39)
    alarms(a, [('HULL 44%', RED), ('THRUSTER 2 FAILED', RED), ('DRIVE COILS HOT', RED), ('SEAL STRESS', AMBER)])
    comms(a, 'CONTROL: ...SAY AGAIN... WE ARE LOSING YOU', 5, 0.3)
    return a

def f_crossed():
    c = (320, 120)
    bg, ck = approach('brink')
    bg = squeeze(zoom(bg, c, 1.12), c, 205, 0.8)
    bg = stretch(streaks(bg, c, 240, 70), c, 0.34)
    a = over(aberrate(bg, c, 5), shake(ck, 7, 5, 0.45))
    a = vignette(a, (110, 0, 0), 0.9)
    banner(a, 'POINT OF NO RETURN', 'NO BURN CAN ESCAPE', RED, y=20)
    margin(a, 0, RED, x=6, y=39)
    alarms(a, [('HULL 31%', RED), ('SIGNAL LOST', DIM)])
    comms(a, 'CONTROL: ...........', 8, 0.8)
    return a

def pulled_sky():
    c = (320, 120)
    bg = squeeze(zoom(load('brink-outside'), c, 1.2), c, 180, 1.0)
    return stretch(stretch(streaks(bg, c, 260, 95), c, 0.75, 22), c, 0.35), c

def f_spaghetti():
    bg, c = pulled_sky()
    a = over(aberrate(bg, c, 7), shake(cockpit('brink'), -8, -6, 0.5))
    banner(a, 'HULL 23%', '', RED, y=20)
    comms(a, '...... ... ..', 12, 0.9)
    return a

def posterize(a, step):
    """Few steps of brightness, the hue kept."""
    lum = a.mean(axis=2, keepdims=True) + 1
    return a * ((np.floor(lum / step) * step + step / 3) / lum)

def frozen_sky():
    """The far things stopped: the same sky as before, pulled further, cold and in few colors."""
    bg, c = pulled_sky()
    bg = stretch(squeeze(bg, c, 215, 0.35), c, 0.5, 20)
    lum = bg.mean(axis=2, keepdims=True)
    bg = bg * 0.55 + lum * np.array((0.4, 0.45, 0.55), np.float32)
    return posterize(bg, 30), c

def f_frozen_far():
    bg, c = frozen_sky()
    a = over(bg, shake(cockpit('brink'), 9, 4, 0.55))
    banner(a, 'HULL 9%', '', RED, y=20)
    return a

def f_frozen_all():
    bg, c = frozen_sky()
    a = over(bg, cockpit('brink'))
    banner(a, 'HULL 9%', '', RED, y=20)
    # the whole picture, cockpit and all, drawn out toward the middle and stopped
    a = stretch(a, c, 0.24, 20)
    lum = a.mean(axis=2, keepdims=True)
    return posterize(a * 0.5 + lum * 0.5, 26)

def f_black():
    return np.zeros((H, W, 3), np.float32)

def stars(a, n, seed):
    rng = np.random.default_rng(seed)
    for _ in range(n):
        x, y = rng.integers(0, W), rng.integers(0, H)
        a[y, x] = (rng.integers(30, 90),) * 3

def frame_box(a, x, y, w, h, col):
    for r in ((x, y, w, 1), (x, y + h - 1, w, 1), (x, y, 1, h), (x + w - 1, y, 1, h)):
        rect(a, col, *r)

def f_lost():
    a = np.zeros((H, W, 3), np.float32) + np.array((3, 4, 9), np.float32)
    stars(a, 130, 2)
    rect(a, (8, 12, 20), 40, 8, 240, 160, 0.95)
    frame_box(a, 40, 8, 240, 160, DIM)
    # the heading at twice the size: the clone that died (the count is the pilot's deaths)
    ctext(a, 'CLONE 7 LOST', 80, 5, RED, u=4)  # (in units of 4: y 20-40 of 360, clear of the line under it)
    ctext(a, 'PILOT LOST BEYOND THE POINT OF NO RETURN', 160, 26, RED)
    ctext(a, 'OF BRASK 5766 A - BLACK HOLE, 15 SOLAR MASSES', 160, 34, AMBER)
    rect(a, DIM, 50, 43, 220, 1, 0.5)
    ctext(a, 'LAST BACKUP: MOREAU EXCHANGE, DAY 212 14:20', 160, 47, DIM)
    text(a, 'LOST SINCE THE BACKUP', 52, 56, AMBER)
    for i, (k, v) in enumerate((('CARGO', '14 T'), ('UNSOLD SURVEY DATA', '6 SCANS'), ('SAMPLES', '3'))):
        text(a, k, 52, 64 + i * 7, WHITE)
        text(a, v, 268 - tw(v), 64 + i * 7, WHITE)
    rect(a, DIM, 50, 88, 220, 1, 0.5)
    # the two ways on (the word respawn is never used)
    rect(a, (40, 80, 66), 48, 92, 224, 21, 0.9)
    frame_box(a, 48, 92, 224, 21, GREEN)
    ctext(a, '> GENERATE CLONE 8 AT MOREAU EXCHANGE <', 160, 95, GREEN)
    ctext(a, 'SHIP REBUILT FROM ITS BACKUP. REBUY 5,000 CR', 160, 104, DIM)
    frame_box(a, 48, 117, 224, 30, DIM)
    ctext(a, 'GENERATE NEW CLONE', 160, 120, WHITE)
    ctext(a, '0 CR AND THE BASE SHIP. EVERYTHING WIPED:', 160, 129, DIM)
    ctext(a, 'MAPS, DISCOVERIES, REPUTATION, SHIPS', 160, 137, DIM)
    ctext(a, 'ONLY THE CLONE COUNT CARRIES ON', 160, 151, AMBER)
    ctext(a, 'D-PAD CHOOSE    A GENERATE', 160, 160, DIM)
    return a

def f_bay():
    """Waking in a clone bay, seen from inside the pod: drawn from nothing."""
    a = np.zeros((H, W, 3), np.float32) + np.array((14, 20, 26), np.float32)
    # the far wall, floor and ceiling lamps
    rect(a, (30, 42, 50), 60, 40, 200, 80)
    rect(a, (20, 28, 34), 0, 120, 320, 60)
    for i in range(9):
        rect(a, (44, 58, 66), 60 + i * 25, 40, 1, 80)
        rect(a, (36, 50, 58), 160 + (i - 4) * 25, 120, 1, 4)
        rect(a, (30, 42, 50), 160 + (i - 4) * 46, 140, 2, 40)
    for x in (84, 140, 196):
        rect(a, (190, 235, 235), x, 33, 40, 4)
        rect(a, (100, 160, 170), x - 4, 37, 48, 2, 0.6)
    # two more pods, one full
    for x, fill in ((74, (60, 150, 130)), (218, (26, 40, 46))):
        rect(a, (70, 84, 92), x, 58, 30, 66)
        rect(a, fill, x + 4, 63, 22, 54)
        rect(a, (190, 230, 225), x + 7, 66, 2, 46, 0.5)
    rect(a, (22, 40, 38), 85, 74, 8, 9)
    rect(a, (22, 40, 38), 82, 84, 14, 30)
    # the door to the hangar
    rect(a, (80, 96, 104), 138, 62, 44, 60)
    rect(a, (210, 190, 140), 142, 66, 36, 56)
    rect(a, (150, 130, 96), 159, 66, 2, 56)
    rect(a, (10, 16, 20), 142, 50, 36, 9)
    ctext(a, 'HANGAR', 160, 52, AMBER)
    # the fluid draining from the glass, its surface low across the view
    rect(a, (60, 170, 150), 0, 128, 320, 52, 0.28)
    rect(a, (180, 245, 225), 0, 128, 320, 1, 0.6)
    rng = np.random.default_rng(4)
    for _ in range(90):
        rect(a, (170, 225, 215), rng.integers(30, 290), rng.integers(20, 170), 1, rng.integers(1, 5), 0.45)
    # the pod's rim round the eye, and eyelids not yet fully open
    r = np.hypot((XX - 320) / 310, (YY - 176) / 180)
    a[(r > 0.93) & (r <= 1.0)] = (86, 100, 108)
    a[r > 1.0] = (16, 20, 26)
    lid = np.clip((np.abs(YY - 180) - (150 - ((XX - 320) / 320) ** 2 * 60)) / 30, 0, 1)[..., None]
    a *= 1 - lid
    banner(a, 'CLONE 8 - CLONE BAY, MOREAU EXCHANGE', 'MEMORIES RESTORED FROM LAST NEURAL BACKUP', GREEN, y=136)
    ctext(a, 'YOUR SHIP IS WAITING IN THE HANGAR', 160, 160, DIM)
    return a

FRAMES = [
    ('01-warning', f_far, '1. THE APPROACH: GRAVITY CRUISE', 'FIRST WARNING, LONG BEFORE THE DROP.', 'AUDIO: MUSIC, DRIVE HUM, ONE WARNING TONE'),
    ('02-pull-rising', f_near, '2. TOO CLOSE', 'THE LENS GROWS. THE DROP LINE IS DRAWN.', 'AUDIO: MUSIC TENSES, TONE REPEATS'),
    ('03-drive-dropped', f_drop, '3. THE DRIVE DROPS', 'JOLT AND FLASH. MARGIN AMBER, VECTOR SHOWN.', 'AUDIO: DRIVE WHINE DIES, KLAXON'),
    ('04-redline-burn', f_chase, '4. REDLINE BURN (CHASE VIEW)', 'THE DRIVE FIGHTS THE PULL.', 'AUDIO: ENGINE STRAINS, HULL CREAKS'),
    ('05-margin-red', f_close, '5. MARGIN RED', 'SKY STARTS TO SQUEEZE, STARS STREAK.', 'AUDIO: HULL GROANS, ALARMS, COMMS GARBLE'),
    ('06-last-chance', f_brink, '6. LAST CHANCE', 'THE LINE ON THE HUD. BEHIND: RED AND DIM.', 'AUDIO: ALARMS, GROANS, COMMS BREAKING UP'),
    ('07-crossed', f_crossed, '7. PAST THE LINE', 'BLUE DISK AHEAD SHRINKS, STRETCH SPEEDS UP.', 'AUDIO: MUSIC CUTS. SHIP SOUNDS ONLY, WARPING'),
    ('08-stretching', f_spaghetti, '8. SPAGHETTIFICATION', 'THE PICTURE PULLS APART. SHAKE AT ITS WORST.', 'AUDIO: HULL GROANS SLOW, PITCH FALLS'),
    ('09-far-frozen', f_frozen_far, '9. THE FAR SCENE FREEZES', 'ONLY THE COCKPIT STILL SHAKES.', 'AUDIO: ONE LAST LONG HULL NOTE, DYING'),
    ('10-all-frozen', f_frozen_all, '10. EVERYTHING FREEZES', 'NOTHING MOVES. NOTHING ANSWERS THE PAD.', 'AUDIO: SILENCE'),
    ('11-black', f_black, '11. BLACK', '4-6 S OF BLACK, TOTAL SILENCE.', 'AUDIO: NONE. NO RUMBLE EITHER'),
    ('12-lost', f_lost, '12. LOST (A SLOW FADE IN)', 'CLONE 7 LOST. RESTORE, OR START OVER.', 'AUDIO: SILENCE, THEN A SOFT MENU TONE'),
    ('13-clone-bay', f_bay, '13. THE CLONE BAY', 'EYES OPEN. THEN WALK TO THE HANGAR.', 'AUDIO: BREATH, FLUID DRAINING, STATION HUM'),
]

CAP, GAP, HEAD, COLS = 50, 12, 46, 3
ROWS = (len(FRAMES) + COLS - 1) // COLS
sheet = np.zeros((HEAD + ROWS * (H + CAP + GAP), COLS * (W + GAP) + GAP, 3), np.float32) + 16
ctext(sheet, 'BLACK HOLE DEATH: CONCEPT STORYBOARD - A MOCKUP, NOT THE BUILT FEATURE', sheet.shape[1] / 6, 5, AMBER, u=3)
def cell(i): return GAP + (i % COLS) * (W + GAP), HEAD + (i // COLS) * (H + CAP + GAP)
SCRATCH = {'11-black', '12-lost', '13-clone-bay'}  # drawn from nothing: no captures needed
for i, (name, fn, t1, t2, t3) in enumerate(FRAMES):
    reuse = SRC is None and name not in SCRATCH
    if reuse:  # the saved frame is the picture scaled up 2x nearest-neighbor: halving it gives it back exactly (its mockup label included)
        q = np.asarray(Image.open(OUT / 'frames' / f'{name}.png').convert('RGB'))[::2, ::2].copy()
    a = None if reuse else fn()
    if not reuse and name != '11-black':
        rect(a, (0, 0, 0), 127, 173, 66, 7, 0.7)
        ctext(a, 'CONCEPT MOCKUP', 160, 174, DIM)
    if not reuse:
        q = quantize(a)
    if name == '11-black':
        q[:] = 0
    if not reuse:
        Image.fromarray(q).resize((W * 2, H * 2), Image.NEAREST).save(OUT / 'frames' / f'{name}.png', optimize=True)
    x, y = cell(i)
    sheet[y - 1:y + H + 1, x - 1:x + W + 1] = (70, 80, 90)
    sheet[y:y + H, x:x + W] = q
    if name == '11-black':
        ctext(sheet, '4-6 S OF BLACK, TOTAL SILENCE', (x + W / 2) / 2, (y + H / 2) / 2, DIM)
    text(sheet, t1, x / 2, (y + H + 4) / 2, WHITE)
    text(sheet, t2, x / 2, (y + H + 18) / 2, DIM)
    text(sheet, t3, x / 2, (y + H + 32) / 2, BLUE)
    print(name)
# the empty cells: what is real and what is painted on
x, y = cell(len(FRAMES))
for k, (s, col) in enumerate((('WHAT IS REAL', AMBER), ('THE SKY, THE LENS, THE DISK AND JETS,', WHITE), ('THE COCKPIT AND THE HUD IN FRAMES 1-10.', WHITE), ('', WHITE),
        ('WHAT IS MOCKED', AMBER), ('WARNINGS, GAUGES, VECTOR, THE LINES,', WHITE), ('SQUEEZE, TINTS, STREAKS, STRETCH, SHAKE,', WHITE), ('FREEZE, ENGINE GLOW, COMMS, FRAMES 11-13.', WHITE), ('', WHITE),
        ('REDUCED FLICKER: LESS SHAKE AND STROBE.', DIM), ('THE STRETCH, FREEZE AND BLACK STILL PLAY.', DIM))):
    text(sheet, s, (x + 40) / 3, (y + 30 + k * 27) / 3, col, u=3)
Image.fromarray(np.clip(sheet, 0, 255).astype(np.uint8)).save(OUT / 'storyboard.png', optimize=True)
