#!/usr/bin/env bash
# Build a measurement VPK: usage build.sh [--baseline] POOL_CONFIG OUT_NAME
# Default: the mod (pool from POOL_CONFIG, built by tools/build_mod.sh) plus cw_measure.js. --baseline: only a layout override with cw_measure.js
# (no vdata, no mod scripts), for the unmodified-game numbers. Never installs or launches.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BASELINE=0
if [ "${1:-}" = "--baseline" ]; then BASELINE=1; shift; fi
CONFIG="$(realpath "$1")"; NAME="$2"
CSDK="${CSDK:-$HOME/Downloads/Reduced_CSDK_13}"
export WINEPREFIX="${WINEPREFIX:-$HOME/.wine-csdk}" WINEDEBUG=-all
PY="${VPK_PYTHON:-/tmp/vpkenv/bin/python}"
if [ "$BASELINE" = 0 ]; then
  CW_POOL_CONFIG="$CONFIG" "$ROOT/tools/build_mod.sh" --script "$ROOT/tools/measure/cw_measure.js" "$NAME"
  exit 0
fi
ADDON=cw_measure_build
CONTENT="$CSDK/content/citadel_addons/$ADDON"; GAME="$CSDK/game/citadel_addons/$ADDON"
rm -rf "$CONTENT" "$GAME"; mkdir -p "$CONTENT/panorama/layout" "$CONTENT/panorama/scripts" "$CONTENT/scripts" "$ROOT/builds"
FILES="panorama/scripts/cw_measure.js"
cp "$ROOT/tools/measure/cw_measure.js" "$CONTENT/panorama/scripts/"
INCLUDES='\t\t<include src="s2r://panorama/scripts/cw_measure.vjs_c" />'
sed -e 's#</styles>#\t<include src="s2r://panorama/styles/ql_settings.vcss_c" />\n\t</styles>#' \
    -e "s#</styles>#</styles>\n\t<scripts>\n$INCLUDES\n\t</scripts>#" \
    "$ROOT/native/panorama/layout/citadel_ui_radial_commswheel.xml" > "$CONTENT/panorama/layout/citadel_ui_radial_commswheel.xml"
cd "$CSDK/game/bin/win64"
for f in $FILES panorama/layout/citadel_ui_radial_commswheel.xml; do
  START=$(date +%s)
  wine ./resourcecompiler.exe -i "$(winepath -w "$CONTENT/$f")" -f -nop4 2>&1 | grep -E "fail|rror" || true
  echo "compiled $f in $(( $(date +%s) - START )) s"
done
rm -f "$ROOT/builds/$NAME.vpk"
START=$(date +%s)
"$PY" "$ROOT/tools/pack_vpk.py" "$GAME" "$ROOT/builds/$NAME.vpk"
echo "packed in $(( $(date +%s) - START )) s: $(du -m "$ROOT/builds/$NAME.vpk" | cut -f1) MB"
