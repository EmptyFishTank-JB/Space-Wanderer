// The Redline Burn's view of a gas giant's rough air (docs/redline/): one place that says how hard the air shoves a ship
// burning out of the depths, so the source can change without touching the burn. Today it reads the winds and the
// turbulence atmosphere.js already has (sampleAir's turb, which is atmosphere.js turbulenceAt: the shear where cloud
// layers meet, the jets' edges, the storm) and adds a stand-in for the deep air's convection, which atmosphere.js does
// not model (its weather lives round the cloud deck and dies away below it). When the giant's gusts land (another
// agent's work, not on main yet), add them here and drop the stand-in if they reach the depths: nothing else in the burn
// reads the air's roughness. Pure.
import { airAt, PA_PER_BAR } from './atmosphere.js';
import { v3 } from './world3d.js';

/** Where the roughness comes from: 'atmosphere' (atmosphere.js's turb plus the convection stand-in). */
export const SOURCE = 'atmosphere';

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

/**
 * The deep convection stand-in (0..1): the depths under a giant's water cloud overturn (heat rising from the interior),
 * strongest under a storm. Zero above 2 bar, growing to its full strength by 8 bar, and twice that under the storm; it
 * swells and fades over minutes along the ship's way (cells some tens of km across, drifting), so the same place at the
 * same time is always as rough. Deterministic: the world's own position and the mission clock, no dice.
 */
export function deepConvection(bar, storm, p, mt) {
  const d = clamp((bar - 2) / 6, 0, 1);
  if (d <= 0) return 0;
  const s = 0.5 + 0.25 * Math.sin(p[0] / 37 + mt / 210) + 0.25 * Math.sin(p[1] / 23 - p[2] / 41 + mt / 133);
  return clamp(d * (0.22 + 0.2 * s) * (1 + clamp(storm, 0, 1)), 0, 1);
}

/**
 * How rough the air is where a craft is (p: its position in the giant's turning frame, km; mt: mission seconds):
 * { turb (0..1, the whole of it), layer (atmosphere.js's share: shear, jets, storm), conv (the convection stand-in),
 * storm (0..1), bar, wind (km/s, the frame's), up (the local up) }. Null for a body that is not a giant. sample: airAt's answer
 * for the same place and time, when the caller has it already (craft.js's airStep does), so the air isn't sampled twice.
 */
export function roughAir(body, p, mt, sample = null) {
  if (!body || body.kind === 'star') return null;
  const a = sample || airAt(body, p, mt), bar = a.pressurePa / PA_PER_BAR;
  const conv = deepConvection(bar, a.storm, p, mt);
  const layer = clamp(a.turb || 0, 0, 1);
  return { turb: clamp(Math.max(layer, conv) + 0.35 * Math.min(layer, conv), 0, 1), layer, conv, storm: a.storm, bar, wind: a.wind, up: v3.norm(p) };
}
