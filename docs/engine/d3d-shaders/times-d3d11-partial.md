# Direct3D 11 build times on the owner's RTX 3060 Ti (partial: the page crashed at program 91 of 129)

`node tools/shader-build-times.mjs --realgpu --angle d3d11 --sources docs/engine/d3d-shaders/sources-gl.json --parallel --dump C:/tmp/sbt-hlsl`, main's shaders (849978bd), 2026-12-30.
OpenGL for the same 129 programs: 1.0 s in all (times-gl.md).

| # | program | ms | vs chars | fs chars |
|---|---|---|---|---|
| 76 | models#1 | 2826 | 25526 | 40463 |
| 77 | sky#1 | 67 | 157 | 3149 |
| 79 | ocean#1 | 3279 | 157 | 35454 |
| 80 | alien air#1 | 64 | 157 | 4113 |
| 81 | sea#1 | 139274 | 13264 | 83105 |
| 82 | sea#2 | 122463 | 157 | 83830 |
| 83 | sea#3 | 44072 | 157 | 52718 |
| 84 | sea#4 | 312 | 157 | 11717 |
| 85 | sea#5 | 413 | 157 | 14216 |
| 86-89 | sea#6-9 | 8-20 | 157 | 632-1441 |
| 90 | sea clouds#1 | 4418 | 157 | 21558 |
| 91 | (next program) | page crashed (Target crashed) | | |

Programs 1-75 were not in the captured tail of the log. The HLSL of the slowest (ANGLE's translation) is in `hlsl/`.
