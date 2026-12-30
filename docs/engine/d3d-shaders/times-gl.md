# Shader build times: gl on ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3060 Ti/PCIe/SSE2, OpenGL 4.5.0)

Made by `node tools/shader-build-times.mjs --realgpu --angle gl` on 2026-12-30. Each program built alone, cold (a unique define defeats every cache), compile + link until KHR_parallel_shader_compile says done. Sizes in thousands of characters (translated: WEBGL_debug_shaders, HLSL on D3D11).

Programs: 129. **Total, one at a time: 1.0 s.** All at once (as the loading screen kicks them): 0.7 s. The collect run's own warm-up: 6.0 s on screen.

## By warm-up step

| step | programs | ms |
|---|---:|---:|
| later | 1 | 243 |
| sea | 9 | 243 |
| sea clouds | 5 | 103 |
| ground | 5 | 65 |
| air | 5 | 52 |
| post | 37 | 50 |
| flora | 4 | 29 |
| models | 1 | 25 |
| giant | 1 | 24 |
| ocean | 1 | 19 |
| hole | 1 | 15 |
| giant clouds | 1 | 12 |
| compose | 9 | 10 |
| overlays | 5 | 10 |
| fx | 5 | 10 |
| jump | 4 | 9 |
| interior | 7 | 8 |
| worlds | 1 | 8 |
| under | 1 | 8 |
| lakes | 1 | 7 |
| cities | 1 | 7 |
| station | 2 | 6 |
| rings | 1 | 5 |
| rain and snow | 2 | 5 |
| map geometry | 2 | 5 |
| milky way | 3 | 5 |
| last | 3 | 4 |
| sky | 2 | 4 |
| streets | 1 | 4 |
| city life | 1 | 3 |
| map stars | 1 | 3 |
| territory haze | 3 | 3 |
| alien air | 1 | 2 |
| grid | 1 | 2 |
| trackside | 1 | 2 |

## Programs, slowest first

| # | program | file | vs k | fs k | translated vs k | translated fs k | vs done ms | fs done ms | linked ms |
|---:|---|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | later#1 | render/gpu/frame-hdr.js | 0.2 | 0.2 | 0.4 | 0.2 | 0 | 0 | 243 |
| 2 | sea#1 | flight/gpu-sea-draw.js | 13.3 | 83.1 | 18.9 | 127.9 | 1 | 1 | 99 |
| 3 | sea clouds#2 | flight/gpu-sea-draw.js | 0.2 | 59.5 | 0.4 | 90.3 | 0 | 0 | 83 |
| 4 | sea#2 | flight/gpu-sea-draw.js | 0.2 | 83.8 | 0.4 | 129.1 | 1 | 1 | 75 |
| 5 | sea#3 | flight/gpu-sea-draw.js | 0.2 | 52.7 | 0.4 | 79.9 | 0 | 0 | 49 |
| 6 | models#1 | render/app.js | 25.5 | 40.5 | 28.3 | 33.5 | 0 | 0 | 25 |
| 7 | giant#1 | render/app.js | 0.2 | 28.3 | 0.4 | 39.5 | 0 | 0 | 24 |
| 8 | ground#1 | render/app.js | 11.1 | 34.5 | 9.1 | 32.9 | 0 | 0 | 22 |
| 9 | ground#2 | render/app.js | 11.4 | 35.5 | 9.6 | 34.3 | 0 | 0 | 22 |
| 10 | air#1 | render/app.js | 0.2 | 35.3 | 0.4 | 39.1 | 0 | 0 | 20 |
| 11 | ocean#1 | render/app.js | 0.2 | 35.5 | 0.4 | 39.2 | 0 | 0 | 19 |
| 12 | sea clouds#1 | flight/gpu-sea-draw.js | 0.2 | 21.6 | 0.4 | 28.8 | 0 | 0 | 16 |
| 13 | hole#1 | render/app.js | 0.2 | 26.0 | 0.4 | 33.6 | 0 | 0 | 15 |
| 14 | air#4 | render/app.js | 0.2 | 25.3 | 0.4 | 30.2 | 0 | 0 | 13 |
| 15 | giant clouds#1 | render/app.js | 0.2 | 22.0 | 0.4 | 25.8 | 0 | 0 | 12 |
| 16 | air#3 | render/app.js | 0.2 | 37.7 | 0.4 | 13.3 | 0 | 0 | 10 |
| 17 | flora#2 | render/app.js | 16.9 | 13.3 | 10.1 | 7.9 | 0 | 0 | 10 |
| 18 | ground#5 | render/app.js | 11.4 | 10.3 | 9.2 | 7.3 | 0 | 0 | 9 |
| 19 | flora#1 | render/app.js | 16.2 | 13.0 | 10.7 | 7.2 | 0 | 0 | 9 |
| 20 | flora#3 | render/app.js | 16.9 | 12.0 | 9.9 | 5.5 | 0 | 0 | 9 |
| 21 | worlds#1 | render/app.js | 0.2 | 14.5 | 0.4 | 18.1 | 0 | 0 | 8 |
| 22 | sea#5 | flight/gpu-sea-draw.js | 0.2 | 14.2 | 0.4 | 17.8 | 0 | 0 | 8 |
| 23 | under#1 | render/app.js | 0.2 | 18.0 | 0.4 | 19.8 | 0 | 0 | 8 |
| 24 | ground#3 | render/app.js | 11.8 | 6.3 | 9.5 | 1.5 | 0 | 0 | 7 |
| 25 | sea#4 | flight/gpu-sea-draw.js | 0.2 | 11.7 | 0.4 | 14.2 | 0 | 0 | 7 |
| 26 | lakes#1 | render/app.js | 0.2 | 11.5 | 0.4 | 14.8 | 0 | 0 | 7 |
| 27 | cities#1 | render/app.js | 2.1 | 10.9 | 3.1 | 15.1 | 0 | 0 | 7 |
| 28 | air#2 | render/app.js | 0.2 | 27.9 | 0.4 | 4.4 | 0 | 0 | 6 |
| 29 | ground#4 | render/app.js | 9.3 | 5.8 | 6.4 | 1.0 | 0 | 0 | 5 |
| 30 | rings#1 | render/app.js | 0.2 | 11.6 | 0.4 | 11.9 | 0 | 0 | 5 |
| 31 | streets#1 | render/app.js | 2.5 | 5.3 | 4.3 | 8.6 | 0 | 0 | 4 |
| 32 | map geometry#1 | render/app.js | 1.8 | 3.8 | 3.6 | 5.6 | 0 | 0 | 4 |
| 33 | air#5 | render/app.js | 1.1 | 6.2 | 1.6 | 6.6 | 0 | 0 | 3 |
| 34 | jump#3 | render/app.js | 4.2 | 3.0 | 4.7 | 2.2 | 0 | 0 | 3 |
| 35 | sky#1 | render/app.js | 0.2 | 3.1 | 0.4 | 3.6 | 0 | 0 | 3 |
| 36 | overlays#1 | render/app.js | 2.0 | 2.6 | 2.5 | 2.8 | 0 | 0 | 3 |
| 37 | overlays#2 | render/app.js | 1.6 | 3.0 | 2.1 | 3.2 | 0 | 0 | 3 |
| 38 | fx#4 | render/app.js | 2.5 | 4.0 | 2.2 | 4.5 | 0 | 0 | 3 |
| 39 | station#1 | flight/gpu-lights-draw.js | 0.2 | 5.4 | 0.4 | 6.8 | 0 | 0 | 3 |
| 40 | station#2 | flight/gpu-lights-draw.js | 1.6 | 2.2 | 2.1 | 2.5 | 0 | 0 | 3 |
| 41 | city life#1 | render/app.js | 1.7 | 2.5 | 3.1 | 3.8 | 0 | 0 | 3 |
| 42 | rain and snow#1 | render/app.js | 4.8 | 1.3 | 4.9 | 1.3 | 0 | 0 | 3 |
| 43 | map stars#1 | render/app.js | 2.2 | 2.5 | 3.3 | 2.7 | 0 | 0 | 3 |
| 44 | compose#5 | render/app.js | 0.2 | 1.7 | 0.4 | 2.3 | 0 | 0 | 2 |
| 45 | post#2 | render/app.js | 0.2 | 1.6 | 0.4 | 2.2 | 0 | 0 | 2 |
| 46 | post#3 | render/app.js | 0.2 | 2.0 | 0.4 | 2.7 | 0 | 0 | 2 |
| 47 | post#6 | render/app.js | 0.2 | 3.6 | 0.4 | 4.8 | 0 | 0 | 2 |
| 48 | post#7 | render/app.js | 0.2 | 1.8 | 0.4 | 1.9 | 0 | 0 | 2 |
| 49 | post#8 | render/app.js | 0.2 | 2.0 | 0.4 | 2.2 | 0 | 0 | 2 |
| 50 | post#9 | render/app.js | 0.2 | 2.1 | 0.4 | 2.7 | 0 | 0 | 2 |
| 51 | post#19 | render/app.js | 0.2 | 1.8 | 0.4 | 2.3 | 0 | 0 | 2 |
| 52 | post#28 | render/app.js | 0.2 | 1.1 | 0.4 | 1.3 | 0 | 0 | 2 |
| 53 | post#29 | render/app.js | 0.2 | 1.6 | 0.4 | 2.1 | 0 | 0 | 2 |
| 54 | post#31 | render/app.js | 0.2 | 2.5 | 0.4 | 2.9 | 0 | 0 | 2 |
| 55 | post#32 | render/app.js | 0.2 | 3.3 | 0.4 | 3.5 | 0 | 0 | 2 |
| 56 | post#35 | render/app.js | 0.2 | 1.8 | 0.4 | 1.6 | 0 | 0 | 2 |
| 57 | post#36 | render/app.js | 0.2 | 3.8 | 0.4 | 4.2 | 0 | 0 | 2 |
| 58 | interior#1 | render/app.js | 1.3 | 1.8 | 2.0 | 2.6 | 0 | 0 | 2 |
| 59 | last#1 | render/app.js | 1.4 | 1.3 | 2.2 | 1.5 | 0 | 0 | 2 |
| 60 | jump#1 | render/app.js | 0.1 | 3.4 | 0.4 | 2.5 | 0 | 0 | 2 |
| 61 | jump#2 | render/app.js | 2.0 | 1.7 | 1.4 | 0.6 | 0 | 0 | 2 |
| 62 | jump#4 | render/app.js | 3.1 | 1.9 | 3.2 | 1.0 | 0 | 0 | 2 |
| 63 | alien air#1 | render/app.js | 0.2 | 4.1 | 0.4 | 4.2 | 0 | 0 | 2 |
| 64 | sea#6 | flight/gpu-sea-draw.js | 0.2 | 1.4 | 0.4 | 2.5 | 0 | 0 | 2 |
| 65 | sea clouds#3 | flight/gpu-sea-draw.js | 0.2 | 1.8 | 0.4 | 2.7 | 0 | 0 | 2 |
| 66 | overlays#3 | render/app.js | 1.5 | 1.6 | 1.7 | 1.4 | 0 | 0 | 2 |
| 67 | fx#1 | render/app.js | 1.5 | 0.9 | 2.1 | 1.1 | 0 | 0 | 2 |
| 68 | fx#2 | render/app.js | 1.4 | 0.8 | 2.1 | 0.9 | 0 | 0 | 2 |
| 69 | fx#5 | render/app.js | 0.1 | 2.1 | 0.4 | 2.7 | 0 | 0 | 2 |
| 70 | grid#1 | render/app.js | 0.2 | 3.3 | 0.4 | 3.6 | 0 | 0 | 2 |
| 71 | trackside#1 | render/app.js | 2.1 | 0.7 | 2.9 | 1.0 | 0 | 0 | 2 |
| 72 | rain and snow#2 | render/app.js | 0.3 | 4.2 | 0.4 | 4.4 | 0 | 0 | 2 |
| 73 | milky way#1 | render/app.js | 0.2 | 3.9 | 0.4 | 4.1 | 0 | 0 | 2 |
| 74 | milky way#3 | render/app.js | 3.1 | 0.5 | 4.2 | 0.6 | 0 | 0 | 2 |
| 75 | compose#1 | render/app.js | 0.2 | 0.8 | 0.4 | 1.2 | 0 | 0 | 1 |
| 76 | compose#2 | render/app.js | 0.2 | 0.8 | 0.4 | 1.2 | 0 | 0 | 1 |
| 77 | compose#3 | render/app.js | 0.2 | 1.2 | 0.4 | 1.4 | 0 | 0 | 1 |
| 78 | compose#4 | render/app.js | 0.2 | 0.6 | 0.4 | 0.9 | 0 | 0 | 1 |
| 79 | compose#6 | render/app.js | 0.2 | 1.1 | 0.4 | 1.4 | 0 | 0 | 1 |
| 80 | compose#7 | render/app.js | 0.5 | 0.4 | 0.9 | 0.3 | 0 | 0 | 1 |
| 81 | compose#8 | render/app.js | 0.5 | 0.6 | 0.8 | 0.7 | 0 | 0 | 1 |
| 82 | compose#9 | render/app.js | 0.2 | 0.4 | 0.4 | 0.5 | 0 | 0 | 1 |
| 83 | post#1 | render/app.js | 0.2 | 1.5 | 0.4 | 1.3 | 0 | 0 | 1 |
| 84 | post#4 | render/app.js | 0.2 | 1.3 | 0.4 | 1.2 | 0 | 0 | 1 |
| 85 | post#5 | render/app.js | 0.2 | 1.7 | 0.4 | 2.6 | 0 | 0 | 1 |
| 86 | post#10 | render/app.js | 0.2 | 1.2 | 0.4 | 1.0 | 0 | 0 | 1 |
| 87 | post#11 | render/app.js | 0.2 | 1.5 | 0.4 | 1.5 | 0 | 0 | 1 |
| 88 | post#12 | render/app.js | 0.2 | 1.4 | 0.4 | 1.2 | 0 | 0 | 1 |
| 89 | post#13 | render/app.js | 0.2 | 1.2 | 0.4 | 1.6 | 0 | 0 | 1 |
| 90 | post#14 | render/app.js | 0.2 | 1.0 | 0.4 | 1.0 | 0 | 0 | 1 |
| 91 | post#15 | render/app.js | 0.2 | 1.3 | 0.4 | 1.5 | 0 | 0 | 1 |
| 92 | post#16 | render/app.js | 0.2 | 1.0 | 0.4 | 1.3 | 0 | 0 | 1 |
| 93 | post#17 | render/app.js | 0.2 | 0.8 | 0.4 | 1.0 | 0 | 0 | 1 |
| 94 | post#18 | render/app.js | 0.2 | 0.9 | 0.4 | 0.7 | 0 | 0 | 1 |
| 95 | post#20 | render/app.js | 0.2 | 0.9 | 0.4 | 0.9 | 0 | 0 | 1 |
| 96 | post#21 | render/app.js | 0.2 | 0.9 | 0.4 | 0.8 | 0 | 0 | 1 |
| 97 | post#22 | render/app.js | 0.2 | 0.8 | 0.4 | 0.9 | 0 | 0 | 1 |
| 98 | post#23 | render/app.js | 0.2 | 0.8 | 0.4 | 0.8 | 0 | 0 | 1 |
| 99 | post#24 | render/app.js | 0.2 | 1.3 | 0.4 | 1.4 | 0 | 0 | 1 |
| 100 | post#25 | render/app.js | 0.2 | 0.9 | 0.4 | 0.9 | 0 | 0 | 1 |
| 101 | post#26 | render/app.js | 0.2 | 1.0 | 0.4 | 1.0 | 0 | 0 | 1 |
| 102 | post#27 | render/app.js | 0.2 | 1.1 | 0.4 | 1.4 | 0 | 0 | 1 |
| 103 | post#30 | render/app.js | 0.2 | 1.2 | 0.4 | 1.4 | 0 | 0 | 1 |
| 104 | post#33 | render/app.js | 0.3 | 0.5 | 0.4 | 0.5 | 0 | 0 | 1 |
| 105 | post#34 | render/app.js | 0.3 | 0.5 | 0.4 | 0.5 | 0 | 0 | 1 |
| 106 | post#37 | render/app.js | 0.2 | 2.1 | 0.4 | 2.1 | 0 | 0 | 1 |
| 107 | interior#2 | render/app.js | 0.2 | 1.2 | 0.4 | 2.1 | 0 | 0 | 1 |
| 108 | interior#3 | render/app.js | 0.2 | 0.5 | 0.4 | 0.8 | 0 | 0 | 1 |
| 109 | interior#4 | render/app.js | 0.2 | 0.5 | 0.4 | 0.6 | 0 | 0 | 1 |
| 110 | interior#5 | render/app.js | 0.2 | 0.5 | 0.4 | 0.8 | 0 | 0 | 1 |
| 111 | interior#6 | render/app.js | 0.2 | 0.3 | 0.4 | 0.4 | 0 | 0 | 1 |
| 112 | interior#7 | render/app.js | 0.2 | 0.9 | 0.4 | 1.3 | 0 | 0 | 1 |
| 113 | last#2 | render/app.js | 0.9 | 0.7 | 0.7 | 0.9 | 0 | 0 | 1 |
| 114 | last#3 | render/app.js | 0.8 | 0.7 | 0.8 | 0.8 | 0 | 0 | 1 |
| 115 | sky#2 | render/app.js | 0.9 | 0.1 | 1.4 | 0.2 | 0 | 0 | 1 |
| 116 | sea#7 | flight/gpu-sea-draw.js | 0.2 | 1.0 | 0.4 | 1.9 | 0 | 0 | 1 |
| 117 | sea#8 | flight/gpu-sea-draw.js | 0.2 | 0.6 | 0.4 | 0.9 | 0 | 0 | 1 |
| 118 | sea#9 | flight/gpu-sea-draw.js | 0.2 | 0.8 | 0.4 | 1.4 | 0 | 0 | 1 |
| 119 | sea clouds#4 | flight/gpu-sea-draw.js | 0.2 | 1.5 | 0.4 | 2.2 | 0 | 0 | 1 |
| 120 | sea clouds#5 | flight/gpu-sea-draw.js | 0.2 | 1.1 | 0.4 | 1.6 | 0 | 0 | 1 |
| 121 | overlays#4 | render/app.js | 1.3 | 0.8 | 1.5 | 0.4 | 0 | 0 | 1 |
| 122 | overlays#5 | render/app.js | 0.2 | 1.4 | 0.4 | 1.6 | 0 | 0 | 1 |
| 123 | fx#3 | render/app.js | 1.4 | 0.5 | 2.0 | 0.5 | 0 | 0 | 1 |
| 124 | flora#4 | render/app.js | 0.8 | 0.5 | 1.0 | 0.9 | 0 | 0 | 1 |
| 125 | map geometry#2 | render/app.js | 0.3 | 0.1 | 0.6 | 0.2 | 0 | 0 | 1 |
| 126 | milky way#2 | render/app.js | 0.9 | 0.4 | 1.3 | 0.5 | 0 | 0 | 1 |
| 127 | territory haze#1 | render/app.js | 0.5 | 0.9 | 0.6 | 1.5 | 0 | 0 | 1 |
| 128 | territory haze#2 | render/app.js | 0.2 | 0.4 | 0.4 | 0.6 | 0 | 0 | 1 |
| 129 | territory haze#3 | render/app.js | 0.2 | 0.4 | 0.4 | 0.4 | 0 | 0 | 1 |
