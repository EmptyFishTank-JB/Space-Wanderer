# City scale: measured sizes, before and after (2026-12-19)

Pictures (`node tools/city-scale-shots.mjs --tag before|after`; the rover's cab by day and night, the rover from behind, on foot by day and night, the ship landed (its seat, and from the street)): `roverDay|roverNight|roverChase|footDay|footNight-{before,after}.png`, `shipSeat-after.png`, `shipOutside-after.png`. The lens is the game's own for every view: 1.25 rad across (71.6 degrees), 43.8 down, 224 px per radian at 320 x 180. A person (1.75 m) 10 m off is 38.8 px of 180 in every view; the city's pixels were right.

| thing | real | city / view (m) | before | after |
|---|---|---|---|---|
| car (parked, traffic) | 4.4 x 1.8 x 1.45 | 4.4 x 1.85 x 1.45 | as is | as is |
| bus | 11 x 2.55 x 3.0 | 11 x 2.55 x 3.0 | as is | as is |
| storey / window cell | 3.0 to 3.5 | 3.4 (cell 3.0 x 3.4) | as is | as is |
| street floor (shopfront) | about 3.5 | 3.6 | as is | as is |
| lane | 3.5 | lane middles at 4.5, carriageway 12 m (two 6 m lanes) | as is | as is |
| sidewalk | 2 to 4 | 2.8 (6.2 to 9.0), curb 0.17 | as is | as is |
| person | 1.75 | 1.75 (suit eye 1.7, walker 1.62) | as is | as is |
| streetlight | 6 to 10 | 7.5 to 9 | as is | as is |
| rover length | a few m (a van 5) | | 6.78 | 4.41 |
| rover width on its wheels | under a lane (3.5) | | 3.94 | 2.56 |
| rover height | under a bus (3.0) | | 4.44 (1.5 x a bus, 3.1 x a car) | 2.88 (1.99 x a car) |
| driver's eye over the road | 2.0 to 2.8 (a truck cab) | | 3.91 (2.4 x a person's eye, 2.7 x a car's roof) | 2.54 (1.57 x, 1.75 x) |
| a person's feet, 10 m ahead, below the horizon | | | 21.4 degrees | 14.3 degrees |
| a car's roof, 10 m ahead, below the eye | | | 13.8 degrees | 6.2 degrees |
| ship (Courser 28 m, seat 1.25 over an origin 4 m up) | | 5.25 m eye | as is | as is |

Measured on the pictures too: the person on foot (`footDay`) reads 59 of 180 px at 6.0 m: 1.58 to 1.84 m by the lens, as the 1.84 m figure; the rover beside him in `footDay-before` stands 2.4 times his height, in `footDay-after` 1.6 times.
