// The Redline Burn's view of a gas giant's rough air (docs/redline/): one place that says how hard the air shoves a ship
// burning out of the depths, so the source can change without touching the burn. It reads the giant's gusts
// (giant-gusts.js gustAt: atmosphere.js turbulenceAt's shear, jets and storms, grown by depth, the wind's speed and the
// storms), whose intensity is the roughness. The gusts reach the depths (rougher the denser the air), so the deep
// convection stand-in this file had before them is gone. The gusts' own push on the ship's motion is craft.js's
// (gustStep); this is only how rough the air is for the burn's steering. Nothing else in the burn reads it. Pure.
import { airAt, PA_PER_BAR } from './atmosphere.js';
import { gustAt } from './giant-gusts.js';
import { v3 } from './world3d.js';

/** Where the roughness comes from: 'gusts' (giant-gusts.js gustAt's intensity). */
export const SOURCE = 'gusts';

/**
 * How rough the air is where a craft is (p: its position in the giant's turning frame, km; mt: mission seconds):
 * { turb (0..1: the gusts' intensity), layer (the same: the one source now), conv (0: the old deep convection stand-in, gone),
 * gustMS (the gust's size, m/s), storm (0..1), bar, wind (km/s, the frame's), up (the local up) }. Null for a body that is
 * not a giant. sample: airAt's answer for the same place and time, when the caller has it already (craft.js's airStep
 * does), so the air isn't sampled twice.
 */
export function roughAir(body, p, mt, sample = null) {
  if (!body || body.kind === 'star') return null;
  const a = sample || airAt(body, p, mt), bar = a.pressurePa / PA_PER_BAR, G = gustAt(body, p, mt, a);
  const turb = Math.max(0, Math.min(1, G.intensity));
  return { turb, layer: turb, conv: 0, gustMS: G.gustMS, storm: a.storm, bar, wind: a.wind, up: v3.norm(p) };
}
