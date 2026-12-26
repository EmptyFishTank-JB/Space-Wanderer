// The dry land's look (terrain version 3 stage 3), card only, per pixel; no height changes: sand with its ripples lying square to the wind, desert pavement (a floor of dark stones), a playa's pale
// crust cracked into plates, and strata banded across the faces of mesas, scarps, yardangs and badlands. The marks come from the height pass (gpu-terrain-dry-glsl.js dryLand, six bits each).
// GLSL for gpu-terrain-glsl.js TERRAIN_FS (it uses that shader's hsh(), lnoise(), stripes()), and the colors a world sends.
import { isSol } from './geology.js';
import { dryFlags } from './terrain3.js';

/** Sand, pavement and strata colors (0..255) of a world: Sol's by the real ones, a generated world's picked by its seed. */
export function dryColors(body) {
  const b = body.b || body;
  if (b.landforms && b.landforms.colors) return b.landforms.colors; // (a hand-made world's own: ice, not tan rock)
  if (isSol(body)) {
    if (b.id === 'mars') return { sand: [96, 66, 54], pave: [138, 84, 56], strata: [166, 102, 70] }; // (Mars's dunes are dark basalt sand on rusty ground)
    if (b.id === 'titan') return { sand: [70, 52, 38], pave: [132, 100, 62], strata: [126, 100, 70] };
    return { sand: [212, 172, 116], pave: [152, 122, 90], strata: [170, 96, 60] };
  }
  if ((b.type || body.type) === 'icy') return { sand: [96, 80, 66], pave: [138, 130, 122], strata: [150, 132, 114] };
  const sets = [
    { sand: [214, 174, 118], pave: [150, 120, 88], strata: [172, 98, 62] }, // tan
    { sand: [188, 110, 70], pave: [134, 82, 58], strata: [158, 74, 52] }, // red
    { sand: [226, 210, 178], pave: [160, 146, 120], strata: [184, 150, 108] }, // pale quartz
    { sand: [112, 96, 84], pave: [108, 96, 86], strata: [142, 112, 90] }, // dark
  ];
  const h = Math.abs(Math.floor((body.seed || 0) * 7 + (b.hue ?? 0.5) * 97));
  return sets[h % sets.length];
}

/** The color a loose rock takes on version 3's dry country (the pavement's stones), or null off it. Worked once a rock. */
export function dryRock(body, it) {
  if (!(body.terrainVersion >= 3) || !it.dir || !body.basis) return null;
  if (it.dry === undefined) it.dry = dryFlags(body, it.dir).arid > 0.35 ? dryColors(body).pave : null;
  return it.dry;
}

export const DRY_LOOK_LIB = `
uniform vec3 uSand, uPave, uStrata;
uniform vec3 uDryWind; // (where the wind blows at the eye, body-fixed)
struct DryShade { vec3 c; vec3 n; };
DryShade dryShade(vec3 c, vec3 nP, vec4 m, vec3 dd, vec3 loc, vec3 K, float hm, float foot, float n16, float n64, float n256, float n1k) {
  DryShade o = DryShade(c, nP);
  if (m.x + m.y + m.z + m.w <= 0.004) return o;
  float up = dot(nP, dd), arid = m.w;
  // pavement: the flat ground of a dry country, swept down to dark stones
  float flatK = smoothstep(0.93, 0.99, up);
  float stones = 1.0, fs1 = smoothstep(1.6 * foot, 5.0 * foot, 1.0);
  if (fs1 > 0.0) stones = 1.0 + (lnoise(loc, K, -1) - 0.5) * 0.45 * fs1 + (lnoise(loc, K, 1) - 0.5) * 0.25 * fs1;
  o.c = mix(o.c, uPave * (0.86 + 0.18 * n64 + 0.12 * n256) * stones, arid * (0.45 + 0.25 * flatK) * (1.0 - m.x));
  // strata: bands of harder and softer rock at fixed heights, on every face steep enough to show them (the beds wander a few meters)
  if (m.z > 0.0) {
    float face = m.z * (0.35 + 0.65 * smoothstep(0.985, 0.8, up));
    float hs = hm + (n256 - 0.5) * 9.0 + (n16 - 0.5) * 2.0;
    float fa = smoothstep(1.5 * foot, 4.0 * foot, 9.0), fb = smoothstep(1.5 * foot, 4.0 * foot, 34.0);
    float b1 = hsh(ivec3(int(floor(hs / 9.0)), 11, 4)), b2 = hsh(ivec3(int(floor(hs / 34.0)), 13, 9));
    vec3 bed = uStrata * (1.0 + (b1 - 0.5) * 0.45 * fa + (b2 - 0.5) * 0.4 * fb);
    bed = mix(bed, vec3(dot(bed, vec3(0.45, 0.4, 0.15))) * vec3(1.25, 1.18, 1.0), smoothstep(0.72, 0.9, b2) * fb); // (a pale bed here and there)
    float seam = 1.0 - smoothstep(0.02, 0.08, fract(hs / 34.0));
    bed *= 1.0 - 0.3 * seam * fb;
    o.c = mix(o.c, bed, clamp(face, 0.0, 1.0));
  }
  // sand: smooth and even in color, rippled
  if (m.x > 0.0) {
    float k = smoothstep(0.05, 0.6, m.x);
    o.c = mix(o.c, uSand * (0.95 + 0.07 * n256 + 0.05 * n1k), k * 0.94);
    o.n = normalize(mix(o.n, nP, k));
    vec3 across = uDryWind - dd * dot(uDryWind, dd);
    if (dot(across, across) > 1e-4) {
      across = normalize(across);
      vec3 bump = vec3(0.0);
      for (int i = 0; i < 2; i++) {
        int e = i == 0 ? 3 : 0;
        float fade = smoothstep(1.5 * foot, 5.0 * foot, exp2(float(e)));
        if (fade <= 0.0) continue;
        vec4 w = stripes(loc, K, e, across, 21 + i);
        bump += w.yzw * (i == 0 ? 0.018 : 0.03) * fade * k;
        o.c *= 1.0 + 0.05 * w.x * fade * k;
      }
      o.n = normalize(o.n - (bump - dd * dot(bump, dd)));
    }
  }
  // the playa: a flat pale crust, cracked
  if (m.y > 0.0) {
    float k = smoothstep(0.15, 0.7, m.y);
    vec3 crust = vec3(246.0, 240.0, 224.0) * (0.93 + 0.1 * n256 + 0.05 * n16);
    float fc = smoothstep(1.5 * foot, 6.0 * foot, 8.0);
    if (fc > 0.0) crust *= 1.0 - 0.3 * fc * (1.0 - smoothstep(0.012, 0.04, abs(lnoise(loc, K, 3) - 0.5)));
    o.c = mix(o.c, crust, k);
    o.n = normalize(mix(o.n, dd, k));
  }
  return o;
}
`;
