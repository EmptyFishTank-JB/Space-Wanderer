# One HUD Pixel Grid and Controller Fixes: Grok Bot spec, 2026-12-21

- **Reviewer / Author:** Grok Bot (writes Markdown only; Claude implements all code)
- **Date:** 2026-12-21
- **Timestamp:** 2026-12-21 02:52 PM CST (Central Time, America/Chicago)
- **Commit inspected:** `1dbf6aa5ccbb35a5af4cd2287c909d33e741b24e` (head of `main` when this spec was written; the `grok/specs-2026-12-21` branch started from the same commit)
- **Scope:** item 2 of Claude's updated order ("Controller fixes and one HUD pixel grid"): Grok Bot design review findings P1-3 (controller), P1-4 (three pixel grids) and P2-1 (hologram at 1x), which Claude accepted as items 2, 3 and 9 in `Space-Wanderer_Claude_Reply_to_Grok_Bot_and_Codex_Followups_2026-12-22.md`. Files read at the commit: `src/flight/hudfont.js`, `src/flight/hud.js`, `src/flight/hudworld.js`, `src/flight/hudtiles.js`, `src/flight/speederhud.js`, `src/flight/hudstyles/{index,visor,cluster,console,halo}.js`, `src/flight/glasshud.js`, `src/render/ui.js`, `src/render/app.js`, `src/render/graphics.js`, `src/render/gfx.js`, `src/ui/gamepad.js`, `src/ui/controls.js`, the options rows in `src/ui/pilot.js`, and `tests/controls.test.mjs`, `tests/hud-styles.test.mjs`, `tests/holo-hud.test.mjs`, `tests/glass-hud.test.mjs`. Left out: the landing and transition banners (a separate Grok Bot spec), frame time, and anything outside HUD drawing and pad input.
- **How it was checked:** reading only, at the exact commit. No code was run or changed. Layer sizes and the step tables were computed from the formulas in `ui.js` and `app.js`.

## Summary

1. **One rule for every HUD pixel: a HUD texel is a world texel.** The UI layer becomes a canvas the size of the 3D picture (`W·rs × 180·rs` texels). The HUD draws on it through a new `GridCtx` (the `HiCtx` API over a real 2D context), and the layer is scaled up with nearest-neighbor exactly like the picture. Flight text uses the `hudfont.js` stroke font, so at 100% UI size 1.5x and 2x give 5×7 and 7×10 glyphs in the same 4×5 picture-pixel cell. The 320×180 layout geometry doesn't change: a glyph's advance stays 4 HUD units at every allowed scale.
2. **UI SIZE becomes stepped by render scale.** A HUD unit is `k` texels, with `k` from {1, 1.5, 2, 2.5, 3} and `1 ≤ k ≤ rs`. The slider picks among those steps, not 5% steps. This removes the third grid (today's whole-screen-pixel `U`), and also a fourth one this spec found: anti-aliased canvas arcs and gradients at screen resolution.
3. **Controller input gets a radial deadzone** (inner 0.16, outer 0.04, linear) with a trigger deadzone and press hysteresis. It follows the most recently active pad, gates and labels non-standard pads, and ignores a button already held when a pad connects or becomes active.
4. **Bindings:** seven placeholder defaults are freed: six on the Beetle plus `ship.wingNav`. Night vision moves from the three-button `B + RS + D-LEFT` to `RS + D-RIGHT` for **both** `rover.nv` and `ship.nv`; the review missed that `ship.nv` has the same chord. All of it goes through the existing `MOVED` migration with a new collision guard, without bumping `VERSION`, so custom binds survive.
5. **Six PR-sized phases**, with an invariant test that fails if any HUD rectangle lands off the texel grid, plus visual shots at 1x, 1.5x and 2x.

---

## Part 1: One HUD pixel grid

### 1.1 Diagnosis: what decides a "pixel" today

| Layer | Where | Size of one of its pixels, in screen pixels |
|---|---|---|
| World (3D picture) | `app.js:232` (render scale `rs = min(set or AUTO, canvas.width / W)`), `app.js:71-74` (screen scale `s`, fractional in FIT/FILL) | `s / rs` |
| Flight HUD, panels, menus (UI layer) | `ui.js:109-115`: `U = max(1, min(round(s × size), floor(w/320), floor(h/180)))`; `app.js:79-82` makes the layer at full canvas resolution; `app.js:85-92` sets the transform to `U` | `U` (a whole number), **whatever the render scale** |
| Beetle cab HUD (`HiCtx` textures in the world) | `glasshud.js:44` (`k = opts.scale`), `hudfont.js:1-6`, `hudfont.js:29` | `s / rs` (it is drawn into the world) |
| Anti-aliased HUD shapes (found while writing this spec) | `hud.js:415`, `:652`, `:669`, `:727`, `:732`, `:752`, `:759`, `:819-823`, `:843-845`, `:1138` (`arc`, `ellipse`, path fills, radial and linear gradients) | 1 screen pixel, with soft edges |

Examples with the default `UI_DEFAULT = 0.7` (`ui.js:12`):

| Window | `s` | Render scale | World texel | Flight HUD pixel `U` (share of a picture pixel) | Cab HUD texel |
|---|---|---|---|---|---|
| 1280×720 | 4.00 | 1x | 4.00 | 3 (75%) | 4.00 |
| 1280×720 | 4.00 | 2x | 2.00 | 3 (75%) | 2.00 |
| 1366×768 (FIT) | 4.27 | 1.5x | 2.84 | 3 (70%) | 2.84 |
| 1920×1080 | 6.00 | 1x | 6.00 | 4 (67%) | 6.00 |
| 1920×1080 | 6.00 | 1.5x | 4.00 | 4 (67%) | 4.00 |
| 1920×1080 | 6.00 | 2x | 3.00 | 4 (67%) | 3.00 |
| 2560×1440 | 8.00 | 2x | 4.00 | 6 (75%) | 4.00 |

Consequences, read from the code:
- **Render scale never reaches flight text.** `hud.js:5` imports `text` from `gfx.js`, whose glyph loop (`gfx.js:162-173`) draws 3×5 blocks in units and ignores `GRAIN`. The 5×7 and 7×10 glyphs that `hudfont.js:89-101` already has never reach the main HUD.
- **In the Beetle, two grids sit side by side:** the cab HUD on `s/rs` and the screen HUD's comms, prompts and combination wheel on `U`.
- **A fourth, soft grain:** canvas `arc`, `ellipse`, `fill` and gradients (listed above) are anti-aliased at screen resolution. A soft circle next to stepped 3×5 text is the "mock-up" look P1-4 warned about.
- **Cached and raster canvases are scaled up by `U`:** `hud.js:337` (`OffscreenCanvas` for holo rasters, drawn at `:678`, `:779`, `:795`, `:815`) and the visor cache `visor.js:141-156` are painted in unit space and blitted with `drawImage`, so they inherit the `U` grid.
- **The UI SIZE note admits the third grid:** `pilot.js:952` shows "THIS SCREEN DRAWS IT AT n% (WHOLE PIXELS)" when `U/s` differs from the requested size (`ui.js:100`).

What already works and is kept:
- `HiCtx` (`hudfont.js:63-85`) rounds picture-pixel rectangles to texels (`:71`). At `k = 1` it is the plain picture-pixel context.
- The stroke font keeps the advance (`round(4k)` texels) and the height (`max(5, floor(5k))`) to one picture-pixel cell (`hudfont.js:29`).
- `line`, `vtick` and `ring` are one texel thick (`hudfont.js:106-121`).
- `gfx.js` already has `GRAIN` (`gfx.js:25-33`), which `rect`, `px`, `line` and `disc` honor (`:35-46`, `:50-60`, `:69-71`).

### 1.2 The rule

> **Every HUD pixel is a world texel.** The HUD's grain is the render scale's grain. HUD *layout* is in HUD units, and a HUD unit is a whole-or-half number of texels from a fixed list. Nothing on the UI layer is drawn finer than a texel or with soft edges.

Definitions (all new names live in `src/render/ui.js` unless noted):

| Name | Meaning | Value |
|---|---|---|
| `rsHud` | The render scale the HUD grid follows | The effective scale when RENDER SCALE is fixed: `min(set, canvas.width / W)`, the same cap as `app.js:232`. Under AUTO: `min(2, canvas.width / W)`, held still (see 1.6) |
| `HUD_KS` | Allowed texels per HUD unit | `[1, 1.5, 2, 2.5, 3]`. Every value gives an integer advance `4k`, so glyph advance is exactly 4 units (`hudfont.js:29`) |
| `k` | Texels per HUD unit, now | An element of `HUD_KS` with `1 ≤ k ≤ rsHud`, picked from UI SIZE (1.4) |
| `tw, th` | The UI layer canvas, in texels | `round(W · rsHud)`, `round(180 · rsHud)`; `W` is `gfx.js`'s live picture width, 320 to 420 in FILL (`gfx.js:4-8`) |
| `UW, UH` | Layer size in HUD units (same meaning as today, `ui.js:10`) | `floor(tw / k)`, `floor(th / k)`. They are ≥ 320×180 because `k ≤ rsHud` |
| `PX, PY` | A 320×180 panel's offset (unchanged meaning) | `max(0, round((UW − 320) / 2))`, `max(0, round((UH − 180) / 2))` |
| `UK` | A picture pixel in HUD units (unchanged meaning, 22 uses in `hud.js`, 16 in `hudworld.js`) | `rsHud / k` |
| `U` | Screen pixels per HUD unit (informational only now; may be fractional) | `(s / rsHud) · k` |

Because a world point at picture pixel `p` lands at texel `p · rsHud`, every HUD marker that tracks something in the picture (brackets, compass marks, the waypoint) sits on the same texel as the thing. Today it is placed on the `U` grid.

### 1.3 Drawing: `GridCtx`, the HUD's drawing context

Add to `src/flight/hudfont.js`, next to `HiCtx` (it is pure apart from the 2D context it wraps):

```js
/** HiCtx's API over a real 2D context: layout in HUD units, k texels to a unit; every rectangle lands on whole texels. */
export class GridCtx {
  constructor(g2d, tw, th, k) { this.g = g2d; this.tw = tw; this.th = th; this.k = k; this.w = Math.floor(tw / k); this.h = Math.floor(th / k); }
  set fillStyle(s) { this.g.fillStyle = s; } get fillStyle() { return this.g.fillStyle; }
  set globalAlpha(a) { this.g.globalAlpha = a; } get globalAlpha() { return this.g.globalAlpha; }
  set globalCompositeOperation(o) { this.g.globalCompositeOperation = o; } get globalCompositeOperation() { return this.g.globalCompositeOperation; }
  save() { this.g.save(); } restore() { this.g.restore(); }
  /** Units -> texels, rounded the way HiCtx.fillRect rounds (hudfont.js:71). */
  fillRect(x, y, w, h) { const k = this.k; this.texRect(Math.round(x * k), Math.round(y * k), Math.round((x + w) * k), Math.round((y + h) * k)); }
  texRect(x0, y0, x1, y1) { if (x1 > x0 && y1 > y0) this.g.fillRect(x0, y0, x1 - x0, y1 - y0); }
  texel(x, y) { this.texRect(x, y, x + 1, y + 1); }
  /** A cached GridCtx canvas drawn 1:1 at a unit position (both sides on the same k). */
  drawGrid(cv, x, y) { this.g.drawImage(cv, Math.round(x * this.k), Math.round(y * this.k)); }
  /** gfx.text's hook (below): the fine font on this grid. */
  fineText(str, x, y, c, a) { return text(this, str, x, y, c, a); }
}
```

Rules:
- The wrapped context keeps an **identity transform** and `imageSmoothingEnabled = false`. All coordinates reaching it are integer texels, so no rectangle is ever anti-aliased.
- **No path API.** `GridCtx` has no `beginPath`, `arc`, `ellipse`, `lineTo`, `stroke`, `createRadialGradient` or `createLinearGradient`. A leftover call throws in tests (the invariant test, 3.3 T7), so the soft fourth grain can't come back.
- **`gfx.text` hook** (two lines in `gfx.js:162`): `if (ctx.fineText && ctx.k > 1) return ctx.fineText(str, x, y, c, a);`. This sends every existing `text` call on the UI layer (panels, menus, the Controls screen at `controls.js:17`, hints and the FPS counter at `app.js:315-318`) to the stroke font, without touching hundreds of call sites. It also avoids the circular import (`hudfont.js` imports `gfx.js`, `hudfont.js:8`).
- **`GRAIN = k` while the UI layer draws.** `app.uiLayer()` calls `setGrain(k)` and the frame restores it after the UI pass (the walk renderer already does this, `gfx.js:25-30`). `rect`, `px`, `line` and `disc` then snap to texels, and `px` and `line` become one texel thick, as `hudfont.js:6` does for the cab HUD.
- **`pixelEllipse` and `pixelEllipseFill`** (`gfx.js:179-195`) ignore `GRAIN` today. Give them the same `GRAIN` path `disc` has (`gfx.js:69-71`): run the midpoint and row loops in texels and emit `1/g`-unit cells.

**WIDE_GLYPHS (controller button glyphs)** at `k > 1`: `hudfont.js:96` draws them with `textBase` in unit blocks. At `k = 1.5` that makes uneven blocks of 1 or 2 texels. Draw each glyph cell as a `b × b` texel block with `b = max(1, round(fontAt(k).h / 5))` (1 at 1.5x, 2 at 2x and 2.5x, 3 at 3x). Center it on the text line, keeping `dy` scaled (`gfx.js:140-158`). Keep the advance at `rows + 1` units so `textWidth` (`gfx.js:161`, `:201`) still measures it. That keeps the 7-row button glyph against a 5-row letter, the same ratio as at 1x, and every block the same size.

### 1.4 UI SIZE and render scale

UI SIZE stops being a free 5% slider (`ui.js:12`, `pilot.js:906`) and becomes a choice among the `k` steps the current `rsHud` allows. Steps and resulting layer sizes (W = 320):

| `rsHud` | Steps offered: `k` → UI SIZE shown (layer in units) |
|---|---|
| 1 | k1 → 100% (320×180) |
| 1.5 | k1 → 67% (480×270); **k1.5 → 100% (320×180)** |
| 2 | k1 → 50% (640×360); **k1.5 → 75% (426×240)**; k2 → 100% (320×180) |
| 2.5 (AUTO's step, `graphics.js:174`) | k1 → 40%; k1.5 → 60%; **k2 → 80%**; k2.5 → 100% |
| 3 | k1 → 33%; k1.5 → 50%; **k2 → 67%**; k2.5 → 83%; k3 → 100% |

Bold marks the default.

```js
export const HUD_KS = [1, 1.5, 2, 2.5, 3];
export const hudSteps = (rsHud) => HUD_KS.filter((k) => k <= rsHud + 1e-9);
/** k for a size: nearest k/rsHud (ties: larger). With no saved size (a new player), prefer the fine font (k >= 1.5) nearest UI_DEFAULT. */
export function pickK(rsHud, size, saved) {
  const steps = hudSteps(rsHud), fine = steps.filter((k) => k >= 1.5);
  const pool = !saved && fine.length ? fine : steps, want = (saved ? size : UI_DEFAULT) * rsHud;
  return pool.reduce((b, k) => (Math.abs(k - want) < Math.abs(b - want) - 1e-9 || (Math.abs(Math.abs(k - want) - Math.abs(b - want)) < 1e-9 && k > b) ? k : b));
}
```

- **Stored value unchanged:** `space-wanderer.uiSize` (`ui.js:13-15`) keeps the requested fraction, so old saves need no migration. "Saved" means the key exists; today it is only written by `setUiSize` (`ui.js:102-107`).
- **Default bias:** a new player gets the fine font as soon as the render scale allows it: 100% at 1.5x, 75% at 2x, 80% at 2.5x, 67% at 3x. At 1x the only step is 100%. That makes the HUD bigger than today's 67-75% default at 1x (see the trade-off in 1.8 and review question 1).
- **Options row** (`pilot.js:906`, `pilot.js:952`): left and right step through `hudSteps(rsHud)`. Value: `Math.round(k / rsHud × 100) + '%'`. Note: `'STEPS FOLLOW THE RENDER SCALE: ' + n + ' AT ' + rs + 'X'`. The "WHOLE PIXELS" note goes away, because what is drawn is always what is shown.
- **Re-layout triggers:** `layoutUi(w, h, s, rsHud)` (new fourth argument) runs from `app.resize()` (`app.js:82`), from `setRenderScale` (`ui.js:91-96`, via a listener like `onScreenFit` at `ui.js:89`) and when `graphics.js` switches RENDER SCALE to or from AUTO (`graphics.js:133`).
- **Mouse:** `pointerUi` (`ui.js:117-120`) maps through the canvas rect's ratio to `UW × UH`, so it needs no change.

### 1.5 The layer and the composite (canvas size, DPR, scaling)

`src/render/app.js`:
- **`resize()`** (`app.js:79-82`): keep the device-pixel-ratio-aware screen canvas as is (`app.js:71-75`). Create the UI layer at **texel** size: `this.ui = makeCanvas(round(W · rsHud), round(180 · rsHud))`, not at screen size.
- **`uiLayer()`** (`app.js:85-92`): clear with the identity transform and set `imageSmoothingEnabled = false`. Return `new GridCtx(this.uix, tw, th, k)` (cache it per resize) and `setGrain(k)`.
- **Composite** (`app.js:328`): `ctx.imageSmoothingEnabled = false; ctx.drawImage(this.ui, 0, 0, this.canvas.width, this.canvas.height)`. That is the same destination rectangle and the same nearest-neighbor mapping as the picture under UPSCALING = PIXEL (`graphics.js:29`), so HUD texel edges fall on world texel edges, even when FIT makes `s / rs` fractional (1366×768 at 1.5x: 2.84 screen pixels a texel, uneven for world and HUD alike).
- Under UPSCALING = SHARP or SMOOTH, the HUD layer stays nearest-neighbor (hard squares) over a softened world. That keeps text legible, and it is the one intended difference (review question 3).

Cost: the layer shrinks from screen size to texel size (at 1080p and 2x: 640×360 instead of 1920×1080), so clearing and compositing get cheaper. Per-glyph work grows with `k²` (stroke texels). The cab HUD already pays that at 10 Hz (`glass-hud.test.mjs:110`); the screen HUD pays it each frame for about 100 to 300 glyphs, which is small. Measure it in phase 4 (3.3 V3).

### 1.6 AUTO render scale

AUTO steps every 1.5 seconds among `[1, 1.5, 2, 2.5, 3]` (`graphics.js:174-185`, `app.js:123-135`). A HUD that changed grain and reflowed whenever AUTO moved would be worse than a brief mismatch. So under AUTO, `rsHud = min(2, canvas.width / W)` is fixed for the session's canvas. The HUD keeps that grid, and during an AUTO dip below it the world is coarser than the HUD. That is the **one sanctioned exception** to 1.2; it ends when AUTO comes back up. It is a review question (2), with the alternative of following AUTO after 3 seconds of stability.

### 1.7 Moving the flight HUD onto the grid (files and exact changes)

| File | Change |
|---|---|
| `src/flight/hud.js` | `:5`: import `text`, `line` (and `ring`) from `./hudfont.js`; `rect`, `px`, `pixelEllipse*` stay in `gfx.js` (grain-aware after 1.3). Replace the paths: `:415` hit flash → `disc` under `'lighter'`; `:652` and `:669` polygon fills → a new `polyFill(ctx, c, pts, a)` scanline fill in texels (add to `hudfont.js`); `:727`, `:752` and `:1138` arcs → `disc` or `ring`; `:732` → `polyFill`; `:759` ellipse → `pixelEllipseFill`; `:819-823` black hole and star glow → `disc` plus `ring`, and the radial gradient → 3 or 4 concentric `disc` bands at stepped alpha; `:843-845` linear-gradient trapezoid → per-texel-row `rect` bands (8 bands). `:337` holo raster canvases: build them at texel resolution (`w·k` by `h·k`) and draw with `drawGrid` (`:678`, `:779`, `:795`, `:815`). The `globalAlpha` at `:678` stays (GridCtx passes it through). |
| `src/flight/hudworld.js` | `:5`: `text` and `line` from `./hudfont.js`. Its `UK` math (`:6`) is unchanged. |
| `src/flight/hudtiles.js` | `:4`: `text` and `line` from `./hudfont.js`. |
| `src/flight/hudstyles/visor.js` | `:16` as above. Cache (`:141-156`): `cached(key, w, h, paint)` builds `makeCanvas(ceil(w·k), ceil(h·k))` wrapped in a `GridCtx`, keyed by `key + '|' + k`, and draws it with `drawGrid`. |
| `src/flight/hudstyles/cluster.js`, `console.js`, `halo.js` | Imports as above. `console.js` has one path fill and two linear gradients (5 `lineTo`, 2 gradients): replace them with `polyFill` and row bands. |
| `src/flight/speederhud.js` | `:11`: `text` via the hook (no import change needed), `rect` and `px` via `GRAIN`. |
| `src/flight/hudstyles/index.js` | No change: `drawHudAny(ctx, o)` (`index.js:22-28`) receives a `GridCtx`; the API is duck-typed. |

The layout is unchanged by construction:
- The advance is `4k` texels = 4 units for every `k` in `HUD_KS`.
- Glyph height is ≤ 5 units (7, 10, 12 and 15 texels at 1.5, 2, 2.5 and 3).
- `textWidth` is unchanged, so the tile layout and overlap logic (`hud-styles.test.mjs:63`) see the same sizes.

**Line weight:** HUD strokes are one texel, and `fontAt(k).thick` (2 at `k ≥ 2.75`, `hudfont.js:29`) applies to the reticle and the target brackets, so glyph stems and gauge strokes have one width per scale. That is P1-4's acceptance test.

### 1.8 Hologram readability at 1x (P2-1, Claude item 9)

The cab HUD is already on the world grid. Only its scanlines and frames change, in `src/flight/glasshud.js`:
- **Thinner scanlines** (`glasshud.js:139-148`): `scan` darkens a whole picture pixel's rows (`floor(row / k)`). Make it texel-based: one dark texel row in every `P` texels, with `P = round(3k)` (`round(4k)` for the thin tape). At 2x that is 1 row in 6 instead of 2 in 6, with the same rhythm and half the darkening.
- **At `k < 1.5`:** no scanline rows inside text tiles. The tile gets `solid()` bars under every text line (`glasshud.js:152-153`), and the scanlines stay on the frame margin at `P = 4`.
- **Fewer frames at `k < 1.5`:** draw one frame per cluster (left, right, tape) and bright corners only on each cluster's outer corners. The tile positions in `beetle-hud-layout.js` don't change.

### 1.9 Risk check (Part 1)

- **Retro look:** improved. There is one grain, the HUD's pixels are the world's, and soft canvas shapes are gone. At 1x the HUD is drawn at 100% (bigger than today's ~70%), which is the authentic 320×180 HUD.
- **Card-first (one GPU frame, zero readbacks):** unaffected. The HUD stays a 2D overlay composited after the picture (`app.js:326-328`).
- **Determinism and saves:** none. UI SIZE stays in its own browser key.
- **Controller-first:** the combination wheel and prompts gain legibility at 1.5x and 2x.
- **Processor fallback:** unaffected. `GridCtx` is plain canvas 2D, and `HiCtx` is untouched.

---

## Part 2: Controller fixes

### 2.1 Radial deadzone, outer saturation, response curve and triggers (`src/ui/gamepad.js`)

Today: `DEAD = 0.16` (`gamepad.js:10`) is applied **per axis** by `dz` (`:13`), on axes 0 to 3 separately (`:35`). Triggers are raw `button.value` (`:36-37`), and a button counts as held at `pressed || value > 0.5` (`:39`).

```js
export const STICK = { inner: 0.16, outer: 0.04, curve: 1.0 }; // inner = today's DEAD; saturate at 0.96; linear above the deadzone
export const TRIG = { inner: 0.06, outer: 0.02, on: 0.5, off: 0.4 };
/** A stick, radially: zero inside inner, full at 1 - outer, the direction kept. Returns [x, y], each clamped to -1..1. */
export function stick(x, y, S = STICK) {
  const m = Math.hypot(x, y);
  if (m <= S.inner) return [0, 0];
  const t = Math.min(1, (m - S.inner) / (1 - S.inner - S.outer)), r = S.curve === 1 ? t : t ** S.curve;
  return [Math.max(-1, Math.min(1, (x / m) * r)), Math.max(-1, Math.min(1, (y / m) * r))];
}
export const trig = (v, T = TRIG) => Math.max(0, Math.min(1, (v - T.inner) / (1 - T.inner - T.outer)));
```

- **In `poll()`:** `[this.lx, this.ly] = stick(ax[0], ax[1]); [this.rx, this.ry] = stick(ax[2], ax[3]);` and `this.lt = trig(LT.value); this.rt = trig(RT.value)`.
- **LT and RT as buttons:** pressed when the processed value is ≥ `TRIG.on`, released when it is < `TRIG.off`. This hysteresis stops chatter on `ship.fire` (RT hold) and `ship.fire2` (LT hold). Other buttons keep `pressed || value > 0.5`.
- **Feel:** linear above the deadzone (curve 1.0) is the same slope as today, so only diagonals near the deadzone change.
- **Controls screen row:** STICK DEADZONE: RADIAL (the default) or AXIAL (today's `dz`). It is stored with the controls (`saveControls`, `controls.js:295-297`) as `deadzone: 'radial' | 'axial'`; an absent value means radial.
- **List flicks** (`gamepad.js:52`): pick the direction by the dominant axis when `hypot(lx, ly) > 0.7`. Otherwise a full 45-degree push (0.707 on each axis) would flicker between "up" and "left".
- **Square-gate pads:** a corner push (1, 1) becomes (0.707, 0.707). The magnitude stays 1, but each axis reaches only 0.707. See review question 5 on remapping ship pitch and yaw to a square.

### 2.2 Active pad selection

Today, `gamepad.js:30` picks `[...all].find((g) => g && g.connected)`: always the lowest-index connected pad.

New state on `pad`: `index` (the active `gp.index` or `-1`), `mapping`, `count`, and a private `last: Map<index, { buttons: boolean[], m: number }>`.

Each poll:
1. Read every connected pad. For each pad compute **activity**: any button newly at `pressed || value > 0.5` since that pad's last snapshot, or a stick whose processed magnitude (2.1) is ≥ 0.5 when it was < 0.5 last frame.
2. If the active pad is gone: pick the most recently active remaining pad, else go to the disconnected path (`gamepad.js:32`).
3. If another eligible pad shows activity this frame and the active pad shows none: switch to it.
4. **On any switch or connect:** clear `held`, `pressed`, `released`, `usedAsMod` and `repeat`. Set `justConnected = true` (`gamepad.js:33`), so prompts relabel through `padMake(id)` (`controls.js:232-238`). Call a new `controls.resetPadState()` that clears `claimed` and `firedMain` (`controls.js:367`, `:405`). Arm the **neutral latch** (below).
5. **Neutral latch:** after a connect or switch, no button counts as pressed until that pad has reported all buttons released for one poll. This stops ghost presses from a pad that reports a held button at connect (trigger axes exposed as buttons, a stuck D-pad, the button that woke it).

Eligibility: a pad with `mapping === 'standard'` is always eligible. A non-standard pad is eligible only when no standard pad is connected, or when the player marked it USE ANYWAY (2.3). That way, a wheel or HOTAS reporting `''` can't steal from the pad.

A resting drift on a second pad (a stick at 0.2) doesn't steal: it is inside the deadzone, so its processed magnitude is 0.

### 2.3 Standard-mapping check and fallback

- **`gp.mapping === 'standard'`:** behavior as today (the indices in `BTN`, `gamepad.js:9`).
- **Anything else, which is "layout not recognized":**
  - **Notice:** a one-line message, "CONTROLLER LAYOUT NOT RECOGNIZED: SEE CONTROLS", shown once per pad id per session for 6 seconds, through the existing message line.
  - **Controls screen:** a LAYOUT row with STANDARD or NOT RECOGNIZED, and a USE ANYWAY toggle stored per pad id (`padTrust: { [id]: true }` in the controls save).
  - **Button names:** default to GENERIC (`controls.js:225`, the diamonds by position) unless BUTTONS is set by hand.
  - **Axes:** read axes 0 to 3 only when `axes.length >= 4`. On the first poll after the latch, record each axis's resting value; ignore an axis whose rest is beyond ±0.5 (a trigger exposed as an axis resting at −1). Otherwise a pad at rest would read as a full stick.
  - **Buttons:** read only indices that exist (`gp.buttons[i]` guarded, as `:36-37` already do for LT and RT). The D-pad as a hat axis is not supported in this pass; the notice covers it.
  - **No crash, no input** until the latch clears.
- `pad.mapping` is exposed for the Controls screen and for tests.

### 2.4 Freeing dead buttons

These placeholder actions ("not in the game yet") hold real buttons by default:

| Action | Default today | Where | What it blocks |
|---|---|---|---|
| `rover.fire` (hold) | RB | `controls.js:109` | RB on the Beetle |
| `rover.fire2` (hold) | LB | `controls.js:109` | LB on the Beetle |
| `rover.turret` | X | `controls.js:110` | X's own release action. X is already a modifier in the rover (X+D-pad panels, `:99`, `:104-105`) |
| `rover.groupNext` | X + RB | `controls.js:110` | an X-wheel slot (`comboHud`, `controls.js:547-561`, shows "NEXT FIRE GROUP" for nothing) |
| `rover.groupPrev` | X + LB | `controls.js:111` | an X-wheel slot |
| `rover.hudMode` | Y + D-UP | `controls.js:112` | a Y-wheel slot ("HUD MODE") |
| `ship.wingNav` | LB + RB + D-DOWN | `controls.js:88` | a three-button placeholder that outranks D-DOWN while LB+RB (cut throttle, `ship.stop`) is held (`outdone`, `controls.js:369`) |

Kept on purpose: `rover.pipWep` on D-RIGHT (`controls.js:107`). The power distributor works and keeps Elite-style parity, even though the Beetle has no weapons yet.

Change:
1. In `ACTIONS`, set those seven defaults to `null` and keep the rows and labels. The Controls screen then lists them unbound, as it already does for `ship.orderDock` (`controls.js:91`; asserted at `controls.test.mjs:312-313`).
2. Add them to `MOVED` (`controls.js:257`) with their old defaults:

```js
const MOVED = {
  /* existing */ 'ship.launch': [k(B.X, B.UP)], 'ship.dock': [k(B.X, B.DOWN)], 'ship.view': [k(B.B, B.RIGHT)], 'rover.view': [k(B.B, B.RIGHT)],
  // placeholders freed (their defaults are null now)
  'rover.fire': [k(B.RB)], 'rover.fire2': [k(B.LB)], 'rover.turret': [k(B.X)], 'rover.groupNext': [k(B.X, B.RB)],
  'rover.groupPrev': [k(B.X, B.LB)], 'rover.hudMode': [k(B.Y, B.UP)], 'ship.wingNav': [k(B.LB, B.RB, B.DOWN)],
  // night vision off the three-button chord (2.5)
  'rover.nv': [k(B.B, B.RS, B.LEFT)], 'ship.nv': [k(B.B, B.RS, B.LEFT)],
};
```

`loadControls` already turns a saved binding equal to an old default into `copy(def)` (`controls.js:275`), and `copy(null)` is `null` (`:266`). A player's own binding (anything else) is left alone, and alternates (`bind2`, `:276`) are untouched. **No `VERSION` bump:** a bump throws away every binding except the inverts (`controls.js:271`, tested at `controls.test.mjs:102-109`).

3. **New collision guard**, run after the `MOVED` loop:

```js
for (const id of Object.keys(MOVED)) {
  const b = controls.bind[id]; if (!b) continue;
  const clash = ACTIONS.some((x) => x.id !== id && x.place === byId[id].place && (same(controls.bind[x.id], b) || same(controls.bind2[x.id], b)));
  if (clash && o && o.bind) { controls.bind[id] = copy(o.bind[id]); movedClash.push(id); } // keep the player's old one; the Controls screen flags it
}
```

This handles a player who already put something else on `RS + D-RIGHT`: the move is skipped and the Controls screen shows the conflict mark (`inConflict`, `controls.js:346`), so no two functions silently share a button.

4. **A placeholder the player binds:** a press shows "‹LABEL›: NOT ON THE BEETLE YET" (or "NOT IN THE GAME YET" for the ship) for 1.5 seconds on the message line, instead of nothing. Derive `PLACEHOLDER = new Set(ACTIONS.filter((a) => /not in the game yet/.test(a.label)).map((a) => a.id))`, the same test `controls.test.mjs:312` uses.

### 2.5 Replacing the three-button chord

`rover.nv` (`controls.js:101`) **and** `ship.nv` (`controls.js:72`) are `B + RS + D-LEFT`. B and an RS click are both under the right thumb, so the chord is physically awkward on every standard pad.

**New default for both: `RS + D-RIGHT`** (hold the right stick click and press D-RIGHT). It was checked against every default in both places:
- **Rover:** RS is used only by `rover.look` (RS alone, `:98`). RS is already a modifier there because of today's chord, so free look's on-release behavior (`controls.js:372-379`) doesn't change. `RS + D-RIGHT` is unbound in the rover. D-RIGHT alone (`rover.pipWep`) is outranked while RS is held (`outdone`, `controls.js:369`).
- **Ship:** RS combos are `RS + D-LEFT` (request dock), `RS + D-DOWN` (dock computer), `RS + D-UP` (launch) and `RS + RB` (next route star). **`RS + D-RIGHT` is the free fourth D-pad slot**, so the RS wheel (`STICKS`, `controls.js:541`; `comboHud`, `:547-561`) shows NIGHT VISION on the right and is complete.
- **Ergonomics:** one thumb on each side, as with `RS + D-LEFT` dock today.
- The `no two in a place share one` test (`controls.test.mjs:18-27`) still holds.
- Unchanged: `suit.nv` (Y + D-LEFT, a different place), the keyboard's `shift+i` (`controls.js:199`) and the labels (`:530`, `:532`).
- Migration goes through `MOVED` with the collision guard (2.4).

Alternative, only if Claude prefers keeping night vision on B, next to the headlights (B + D-LEFT): `B + RB` in the rover, which is free once `rover.fire` is unbound. It is not available in the ship (`ship.rotcorr`). That splits one function across two chords, which is why it isn't the default.

### 2.6 Risk check (Part 2)

- **Controller-first:** improved: no snapping near axes, the right pad, no ghost presses, no dead buttons, and no three-button chord.
- **Determinism and saves:** none. Bindings live in `terrarium.controls`, apart from saves.
- **Retro look, card-first, processor fallback:** none.
- **Feel:** diagonals near the deadzone change. The AXIAL option restores today's behavior exactly.

---

## Part 3: Files, phases and verification

### 3.1 Files to touch

`src/ui/gamepad.js`, `src/ui/controls.js`, `src/render/ui.js`, `src/render/app.js`, `src/render/gfx.js` (the text hook and grain-aware ellipses), `src/flight/hudfont.js` (`GridCtx`, `polyFill`, the WIDE_GLYPHS block size), `src/flight/hud.js`, `src/flight/hudworld.js`, `src/flight/hudtiles.js`, `src/flight/speederhud.js`, `src/flight/hudstyles/{visor,cluster,console,halo}.js`, `src/flight/glasshud.js`, the options rows in `src/ui/pilot.js` (`:54`, `:906`, `:952`). New tests: `tests/gamepad.test.mjs`, `tests/ui-grid.test.mjs`. Extended: `tests/controls.test.mjs`, `tests/hud-styles.test.mjs`, `tests/holo-hud.test.mjs`. Tools: `tools/hud-styles-shots.mjs` (`--render`, `--uisize`).

### 3.2 Phased PR plan (behavior-preserving where stated; the golden run passes after each)

| PR | Content | Visible change |
|---|---|---|
| 1. Pad input core | 2.1 (radial, triggers, hysteresis, AXIAL option), 2.2 (active pad, latch, `resetPadState`), 2.3 (mapping gate, notice, rest calibration) | Feel near the deadzone; multi-pad behavior |
| 2. Bindings | 2.4 (seven placeholders unbound, `MOVED`, collision guard, the not-yet note), 2.5 (night vision on `RS + D-RIGHT`) | Wheels lose dead slots; RS wheel gains NIGHT VISION |
| 3. Grid foundation | `GridCtx`, the `gfx.text` hook, grain-aware ellipses, `HUD_KS` and `pickK`, `layoutUi(w, h, s, rsHud)`, the texel-sized layer and nearest composite, the stepped UI SIZE row | Every UI-layer pixel is on the world grid; text in panels and menus is fine at 1.5x and above |
| 4. Classic flight HUD | `hud.js` and `hudworld.js`: imports, path and gradient replacements, holo rasters at `k` | Soft shapes become stepped pixels |
| 5. Styles and speeder | `visor`, `cluster`, `console`, `halo`, `hudtiles`, `speederhud`, the visor cache at `k` | Same as 4 for every style |
| 6. Hologram at 1x | 1.8 (texel scanlines, no scanlines in text tiles at 1x, cluster frames) | Cab HUD at 1x is legible |

PRs 1 and 2 are independent of 3 to 6 and can go first, since they are small.

### 3.3 Automated tests (`node --test tests/*.test.mjs`)

- **T1, radial deadzone** (`gamepad.test.mjs`): `stick(0.3·cos45°, 0.3·sin45°)` keeps the 45-degree angle (within 1e-9) at magnitude `(0.3 − 0.16) / 0.8 = 0.175`. `stick(0.15, 0)` gives `[0, 0]`; `stick(0.96, 0)` gives `[1, 0]`; `stick(1, 1)` gives `[0.7071, 0.7071]`. AXIAL mode equals today's `dz` for 1,000 random inputs.
- **T2, triggers:** `trig(0.05) = 0`, `trig(0.98) = 1`. RT held at 0.45 after a press at 0.6 stays held; at 0.35 it releases.
- **T3, active pad:** two fake pads in `navigator.getGamepads` (the pattern at `controls.test.mjs:13-16`).
  - A press on pad 2 switches to it, with `held` cleared and `justConnected` set.
  - A 0.2 drift on pad 2 doesn't switch.
  - Disconnecting the active pad falls back to the other.
  - A button held while connecting produces no `tap` until it is released once.
- **T4, mapping:**
  - A `mapping: ''` pad with a standard pad present is never active.
  - Alone, it raises the notice flag once and reads GENERIC names.
  - An axis resting at −1 reads 0.
  - USE ANYWAY makes it eligible.
- **T5, bindings and migration** (`controls.test.mjs`):
  - Fresh defaults: the seven placeholders are `null`; `rover.nv` and `ship.nv` are `{ mods: [RS], b: RIGHT }`; the `no two share` test (`:18`) passes.
  - A save holding the old defaults loads the new ones.
  - A save with a custom `rover.fire` (say, RT) keeps it.
  - A save with something else on `RS + D-RIGHT` in the rover keeps `rover.nv` on its old chord and flags the conflict.
  - The saved `v` stays 2.
  - `comboHud('ship')` with RS held shows `right: 'NIGHT VISION'`.
  - `comboHud('rover')` with X held has no fire-group spots.
- **T6, grid math** (`ui-grid.test.mjs`): for canvases 1280×720, 1366×768, 1920×1080, 2560×1440 and 3840×2160, FIT and PIXEL, W 320 and 420, `rsHud` in {1, 1.5, 2, 2.5, 3} and every UI SIZE:
  - `k` is in `HUD_KS` and `1 ≤ k ≤ rsHud`;
  - `UW ≥ 320` and `UH ≥ 180`;
  - `UK · k = rsHud`;
  - the layer is `round(W·rsHud) × round(180·rsHud)`;
  - the default `k` matches the table in 1.4.
- **T7, the invariant (the key test):**
  - Wrap a recording 2D context in `GridCtx` and run `drawHudAny` for classic and every style, calm, cruise, combat, held wheel, Beetle and speeder (the fixtures of `hud-styles.test.mjs:73`), at every `k` in `HUD_KS`.
  - Assert every `fillRect` and `drawImage` argument is an integer, and that `beginPath`, `arc`, `ellipse` and `create*Gradient` are never called. (The recorder throws on them, since `GridCtx` doesn't expose them.)
- **T8, text metrics:** for every `k` in `HUD_KS` and a 40-character string, `hudfont.text` returns `x + 4·n` units exactly. The tallest lit texel is below `5·k`. WIDE_GLYPHS blocks are uniform (all `b × b`).
- **T9, layout:** `hud-styles.test.mjs:63` (no overlaps at every layer size) runs over every `UW × UH` that T6 produces.
- **T10, hologram:** at 1x, text tiles have no dark scanline row under any lit text texel. At 2x, dark rows are single texels at period 6 (extend `holo-hud.test.mjs:59`).

### 3.4 Visual and manual checks

- **V1:** `tools/hud-styles-shots.mjs --render 1|1.5|2 --uisize default|100` and `tools/beetle-shots.mjs --render 1|1.5|2` at 1920×1080 PIXEL and 1366×768 FIT. Overlay a `s / rs` grid and confirm every HUD edge sits on a world texel edge, with one stem width per scale across the flight HUD, the cab HUD and the wheel.
- **V2:** the owner's readability pass at each render scale: flight HUD, Beetle cab and the combination wheel side by side.
- **V3:** frame time of the UI pass at 2x and 3x (classic and visor, combat) against today. The target is no worse than +0.3 ms on the reference machine; the smaller layer should offset the extra glyph texels.
- **V4, pads:** Xbox and DualSense connected together (switching both ways); Steam Deck plus an external pad; one non-standard pad in Firefox (notice, GENERIC names, no ghost input); unplugging the active pad mid-flight; night vision by `RS + D-RIGHT` in the ship and the Beetle.
- **V5:** `tools/golden-run.mjs` passes after every PR.

---

## Review questions for Claude

1. **1x size:** under the strict rule, the HUD at 1x is 100% (one step only), bigger than today's ~70%. Accept that as the authentic 320×180 HUD? Or allow a single FINE step at 1x (HUD texel = half a world texel, `k = 0.5` with the 3×5 font), knowingly breaking "one grid" there?
2. **AUTO:** keep `rsHud = min(2, cap)` fixed under AUTO (1.6), or follow AUTO's scale after 3 seconds of stability and accept a HUD that occasionally regrains and reflows?
3. **SHARP and SMOOTH upscaling:** keep the HUD layer nearest-neighbor over a softened picture (proposed), or scale it with the picture's filter for consistency?
4. **The default UI SIZE bias** toward the fine font (100% at 1.5x, 75% at 2x): agreed, or should a new player at 1.5x start at 67% with the 3×5 font, closer to today's size?
5. **Square-gate corners:** keep the radial output, where a corner push gives 0.707 per axis, or remap `ship.pitch` and `ship.yaw` to a square after the radial deadzone, so corner reach stays at 1 on both axes?
6. **Response curve:** ship linear (curve 1.0) now with no player setting, or add a STICK RESPONSE row (LINEAR, or FINE at exponent 1.6) in the same PR?
7. **Night vision:** `RS + D-RIGHT` for both the ship and the Beetle (proposed), or `B + RB` for the Beetle only, keeping it in the B lighting family?
8. **`rover.pipWep`** (power to weapons, with no Beetle weapons): keep it on D-RIGHT for parity (proposed), or free it too?
9. **Non-standard pads:** is the per-pad USE ANYWAY toggle enough for now, or do you want a minimal button-remap wizard (press A, B, X, Y...) in the same phase?
10. **`polyFill` and gradient bands** (1.7): fine as the replacement for canvas paths, or should the gradients go through the palette's ordered dither so the bands match the world's dithering?
11. **Phase order:** pad input and bindings (PRs 1 and 2) first, as small, standalone wins before the grid work, or the grid first since the owner judges readability per render scale?

---

*Written by Grok Bot. Markdown only; no code, tests or other docs were changed. Pushed to `grok/specs-2026-12-21`, not `main`.*
