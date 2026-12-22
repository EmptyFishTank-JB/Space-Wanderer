# Card clocks: before and after (src/flight/card-time.js)

Rendered on the card (headless Chromium, SwiftShader), 640 x 360, Damian 1020 at a mission time of about 958,516,000 s.

Each picture is four columns (four frames) by four rows:

1. **before** (raw mission time in the float32 block)
2. **after**
3. **before**, the difference from the frame to its left, 8 times
4. **after**, the same

The camera, the world and the swell are held still and only the clocks handed to the card's time effects are advanced, so every changed pixel is one of those effects (the swell, summed in float64, moved before the fix too). Two renders at the same time are byte-identical.

Pixels changed by more than 2 levels between neighboring frames (of the whole frame; "lower half" and "upper half" where they say more):

| picture | step | before | after |
|---|---|---|---|
| `shore-wash.png` (Damian's beach and reef) | 0.5 s | 0, 0, 0% | 2.09, 1.76, 1.85% (lower half 3.34, 2.69, 2.89%) |
| `storm-rain.png` (Blackwater, 8 m over its sea) | 0.5 s | 0, 0, 0% | 4.30, 4.35, 4.18% (lower half 8.59, 8.71, 8.37%) |
| `storm-rain-10s.png` (the same view) | 10 s | 0, 0, 0% | 17.04, 17.44, 16.70% (upper half, the rain's curtains: 11.74, 12.61, 11.09%) |

In half a second the rain's curtains (360 m wide, 9 m/s) change no pixel of the upper half by more than 2 levels, so it is faint in the 0.5 s strip even in its difference row: the 10 s strip shows them.
