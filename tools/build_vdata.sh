#!/usr/bin/env bash
# Build a ping_wheel_messages vdata override VPK under Wine. Never installs, never launches the game.
# usage: build_vdata.sh CONFIG.json [OUT_NAME]   (see config/swaps.example.json)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CONFIG="$(realpath "$1")"; NAME="${2:-cw_vdata}"
CSDK="${CSDK:-$HOME/Downloads/Reduced_CSDK_13}"
export WINEPREFIX="${WINEPREFIX:-$HOME/.wine-csdk}" WINEDEBUG=-all
PY="${VPK_PYTHON:-/tmp/vpkenv/bin/python}"
ADDON=cw_vdata_build
SRC="$ROOT/native/scripts/ping_wheel_messages.vdata"
[ -f "$SRC" ] || { echo "missing $SRC" >&2; exit 1; }
CONTENT="$CSDK/content/citadel_addons/$ADDON"; GAME="$CSDK/game/citadel_addons/$ADDON"
rm -rf "$CONTENT" "$GAME"; mkdir -p "$CONTENT/scripts" "$ROOT/builds"
python3 "$ROOT/tools/make_vdata.py" "$SRC" "$CONTENT/scripts/ping_wheel_messages.vdata" "$CONFIG"
cd "$CSDK/game/bin/win64"
wine ./resourcecompiler.exe -i "$(winepath -w "$CONTENT/scripts/ping_wheel_messages.vdata")" -f -nop4 2>&1 | grep -v "^WARNING: radv" | tail -15
find "$GAME" -type f | sort
rm -f "$ROOT/builds/$NAME.vpk"
"$PY" "$ROOT/tools/pack_vpk.py" "$GAME" "$ROOT/builds/$NAME.vpk"
