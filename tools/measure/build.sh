#!/usr/bin/env bash
# Build a measurement VPK: usage build.sh [--baseline] POOL_CONFIG OUT_NAME
# Default: the mod (pool from POOL_CONFIG) plus cw_measure.js. --baseline: only a layout override with cw_measure.js
# (no vdata, no mod scripts), for the unmodified-game numbers. Never installs or launches.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BASELINE=0
if [ "${1:-}" = "--baseline" ]; then BASELINE=1; shift; fi
CONFIG="$(realpath "$1")"; NAME="$2"
CSDK="${CSDK:-$HOME/Downloads/Reduced_CSDK_13}"
export WINEPREFIX="${WINEPREFIX:-$HOME/.wine-csdk}" WINEDEBUG=-all
PY="${VPK_PYTHON:-/tmp/vpkenv/bin/python}"
ADDON=cw_measure_build
CONTENT="$CSDK/content/citadel_addons/$ADDON"; GAME="$CSDK/game/citadel_addons/$ADDON"
rm -rf "$CONTENT" "$GAME"; mkdir -p "$CONTENT/panorama/layout" "$CONTENT/panorama/scripts" "$CONTENT/scripts" "$ROOT/builds"
FILES="panorama/scripts/cw_measure.js"
cp "$ROOT/tools/measure/cw_measure.js" "$CONTENT/panorama/scripts/"
INCLUDES='\t\t<include src="s2r://panorama/scripts/cw_measure.vjs_c" />'
if [ "$BASELINE" = 0 ]; then
  START=$(date +%s)
  python3 "$ROOT/tools/make_vdata.py" "$ROOT/native/scripts/ping_wheel_messages.vdata" "$CONTENT/scripts/ping_wheel_messages.vdata" "$CONFIG"
  echo "vdata generated in $(( $(date +%s) - START )) s, $(du -m "$CONTENT/scripts/ping_wheel_messages.vdata" | cut -f1) MB"
  python3 "$ROOT/tools/gen_mod_data.py" "$ROOT/native/phrases.json" "$CONFIG" "$CONTENT/panorama/scripts/cw_data.js"
  cp "$ROOT/src/panorama/scripts/cw_core.js" "$ROOT/src/panorama/scripts/cw_chatwheel.js" "$CONTENT/panorama/scripts/"
  INCLUDES='\t\t<include src="s2r://panorama/scripts/cw_data.vjs_c" />\n\t\t<include src="s2r://panorama/scripts/cw_core.vjs_c" />\n\t\t<include src="s2r://panorama/scripts/cw_chatwheel.vjs_c" />\n'"$INCLUDES"
  FILES="scripts/ping_wheel_messages.vdata panorama/scripts/cw_data.js panorama/scripts/cw_core.js panorama/scripts/cw_chatwheel.js $FILES"
fi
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
