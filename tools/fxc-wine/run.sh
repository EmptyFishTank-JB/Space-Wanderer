#!/bin/bash
# run.sh list.txt [dumpdir]: angle-time under wine, ANGLE D3D11 + native FXC
D=$(cd "$(dirname "$0")" && pwd)
cd "$D"
exec env -i HOME=/root PATH=/usr/bin:/bin WINEPREFIX=$D/prefix WINEDEBUG=${WINEDEBUG:--all} ANGLE_DEVICE=$ANGLE_DEVICE ANGLE_PARALLEL=$ANGLE_PARALLEL WINEDLLOVERRIDES="d3dcompiler_47=n;mscoree=;mshtml=" xvfb-run -a -s "-screen 0 640x480x24" wine angle-time.exe "$@"
