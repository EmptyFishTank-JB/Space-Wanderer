# Real star systems: verification

Checked against published sources through web search (search-result summaries of the papers, the Exoplanet Archive and Wikipedia).
The primary hosts (arxiv.org, the NASA Exoplanet Archive, ADS, SIMBAD) could not be fetched from the sandbox, so no table in a paper was read directly. Values marked "unverified" are kept as they were.

## Changed

| Body | Field | Old | New | Source |
|---|---|---|---|---|
| Alpha Centauri A | tempK, massSun, lumSun | 5790, 1.1, 1.5059 | 5795, 1.1055, 1.521 | Kervella et al. 2017 (A&A 597, A137) |
| Alpha Centauri B | tempK, massSun, lumSun | 5260, 0.907, 0.4981 | 5231, 0.9373, 0.503 | Kervella et al. 2017 |
| Alpha Centauri Ab | periodD, aAU | 401.78, 1.1 | 913 (2.5 yr), 1.90 | Beichman et al. 2025 (ApJL 989, L22): orbits of 2-3 yr; the 1.1 AU belongs to the older VLT/NEAR candidate C1 |
| Alpha Centauri Ab | e, tempK, massEarth, radiusKm | 0, 269, 95, 60000 | 0.4, 225, 120, 75000 | Beichman 2025: e ~ 0.4, 225 K, 90-150 Earth masses (midpoint), ~1.0-1.1 Jupiter radius; mass no longer a minimum |
| Sirius B orbit | periodYr, e, iDeg | 50.13, 0.5923, 136.52 | 50.1284, 0.59142, 136.336 | Bond et al. 2017 (ApJ 840, 70), as quoted in the Sirius infobox |
| Barnard's Star b-e | source | ApJL 991, L1 | ApJL 982, L1 (b also González Hernández et al. 2024) | Basant et al. 2025, ADS 2025ApJ...982L...1B |
| Wolf 359 star | lumSun | 0.00109 | 0.00106 | Pineda et al. 2021 / Wikipedia infobox |
| Wolf 359 b | period, mass, type | 2.6869 d, 1.9 Earth masses, rocky | 2938 d, 43.9 Earth masses, ice giant (a 1.92 AU from Kepler) | Tuomi et al. 2019; the old data had b and c swapped and the wrong mass; still a candidate (Ruffio et al. 2023 excludes more than ~4 Jupiter masses) |
| Wolf 359 c | period, mass, status | 2938 d, 3.8, candidate | 2.6869 d, 3.8, refuted | Tuomi 2019; Lafarga et al. 2021: the signal is the 2.7 d stellar rotation |
| Proxima c | status | candidate | disputed | Artigau et al. 2022; NIRPS 2025 does not recover it |
| Proxima b, d | source | | named more exactly | Faria et al. 2022 (A&A 658, A115) |

## Confirmed as they were

Barnard's periods 2.340, 3.154, 4.124, 6.739 d; Barnard c 0.34 and e 0.193 Earth masses (0.335, 0.193 quoted); Proxima d 5.12 d, 0.26 Earth masses; Proxima c 1928 d and 7 Earth masses (Benedict & McArthur 2020; Damasso 2020 minimum is ~5.8); Alpha Centauri AB orbit period 79.91 yr and a = 17.57 arcsec (Pourbaix et al. 2002); radii 1.2234 and 0.8632 (Kervella 2017); Sirius masses 2.063 and 1.018 (Bond 2017); Wolf 359 parallax 415.18 mas (7.856 ly), M 0.110, R 0.144, Teff 2749 K, M6V.

## Unverified

- Barnard d 0.263 and b 0.298 Earth masses (a source quotes b as 0.299); Barnard d's value never appeared in what I could read.
- Alpha Centauri AB e, i, ω, Ω, T0 (only P and a re-found); Sirius ω 147.27 and periapsis 1994.37 (these look like Benest & Duvent 1995, Bond 2017 differs slightly) and Ω.
- Proxima b period 11.18465 d (a source attributes it to Suárez Mascareño et al. 2024; the 2020 paper has 11.18427) and Proxima d's "confirmed" status (Faria 2022 called it a candidate).
- Galactic l, b and the distances: not re-derived (the tests check them against RA/Dec); the Wolf 359 l, b are rounded.
- Wolf 359 b's e (0.1) and temperature, and all generated fields.
