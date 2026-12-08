#!/usr/bin/env bash
# Build the chatwheel mod VPK (vdata pool + settings scripts + wheel layout override) with Reduced CSDK 13 under Wine.
# Never installs, never launches the game.
# usage: build_mod.sh [--selftest | --script FILE.js] [OUT_NAME]       (default OUT_NAME: qollock_chatwheel)
#   --selftest   also includes tools/selftest/cw_selftest.js (in-game checks; it quits the game when done)
#   --script F   also includes any developer script F (it runs after the mod's own scripts)
# Needs: wine, a Wine prefix (default ~/.wine-csdk), Reduced CSDK 13, a python venv with `vpk`, and the git-ignored
# native/ extracts: native/scripts/ping_wheel_messages.vdata, native/panorama/layout/citadel_ui_radial_commswheel.xml,
# native/panorama/styles/citadel_ui_radial_commswheel.css (see README.md). The phrase list is made from the vdata.
# config/wheel_style.json (sub-option ring size) is applied unless NO_WHEEL_STYLE=1.
# Environment: CW_POOL_CONFIG (default config/pool.json), CW_STORE_URL (the storage page the mod reads).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
EXTRA=""
if [ "${1:-}" = "--selftest" ]; then EXTRA="$ROOT/tools/selftest/cw_selftest.js"; shift; fi
if [ "${1:-}" = "--script" ]; then EXTRA="$(realpath "$2")"; shift 2; fi
NAME="${1:-qollock_chatwheel}"
CSDK="${CSDK:-$HOME/Downloads/Reduced_CSDK_13}"
export WINEPREFIX="${WINEPREFIX:-$HOME/.wine-csdk}" WINEDEBUG=-all
PY="${VPK_PYTHON:-/tmp/vpkenv/bin/python}"
ADDON=cw_mod_build
POOL_CONFIG="${CW_POOL_CONFIG:-$ROOT/config/pool.json}"
for f in native/scripts/ping_wheel_messages.vdata native/panorama/layout/citadel_ui_radial_commswheel.xml config/pool.json; do
  [ -f "$ROOT/$f" ] || { echo "missing $ROOT/$f" >&2; exit 1; }
done
CONTENT="$CSDK/content/citadel_addons/$ADDON"; GAME="$CSDK/game/citadel_addons/$ADDON"
rm -rf "$CONTENT" "$GAME"; mkdir -p "$CONTENT/panorama/layout" "$CONTENT/panorama/scripts" "$CONTENT/scripts" "$ROOT/builds"

python3 "$ROOT/tools/extract_phrases.py" "$ROOT/native/scripts/ping_wheel_messages.vdata" "$CONTENT/phrases.json"
python3 "$ROOT/tools/make_vdata.py" "$ROOT/native/scripts/ping_wheel_messages.vdata" "$CONTENT/scripts/ping_wheel_messages.vdata" "$POOL_CONFIG"
python3 "$ROOT/tools/gen_mod_data.py" "$CONTENT/phrases.json" "$POOL_CONFIG" "$CONTENT/panorama/scripts/cw_data.js"
STYLE_FILES=""
if [ -f "$ROOT/config/wheel_style.json" ] && [ "${NO_WHEEL_STYLE:-0}" != 1 ]; then
  [ -f "$ROOT/native/panorama/styles/citadel_ui_radial_commswheel.css" ] || { echo "missing native/panorama/styles/citadel_ui_radial_commswheel.css" >&2; exit 1; }
  mkdir -p "$CONTENT/panorama/styles"
  python3 "$ROOT/tools/wheel_style.py" "$ROOT/native/panorama/styles/citadel_ui_radial_commswheel.css" "$ROOT/config/wheel_style.json" \
    "$CONTENT/panorama/styles/citadel_ui_radial_commswheel.css"
  STYLE_FILES="panorama/styles/citadel_ui_radial_commswheel.css"
fi
cp "$ROOT/src/panorama/scripts/cw_core.js" "$ROOT/src/panorama/scripts/cw_store.js" "$ROOT/src/panorama/scripts/cw_chatwheel.js" "$CONTENT/panorama/scripts/"
cp "$ROOT/src/panorama/layout/cw_escape_row.xml" "$CONTENT/panorama/layout/"
INCLUDES='\t\t<include src="s2r://panorama/scripts/cw_data.vjs_c" />\n\t\t<include src="s2r://panorama/scripts/cw_core.vjs_c" />\n\t\t<include src="s2r://panorama/scripts/cw_store.vjs_c" />\n\t\t<include src="s2r://panorama/scripts/cw_chatwheel.vjs_c" />'
FILES="panorama/scripts/cw_data.js panorama/scripts/cw_core.js panorama/scripts/cw_store.js panorama/scripts/cw_chatwheel.js panorama/layout/cw_escape_row.xml"
if [ -n "$EXTRA" ]; then
  cp "$EXTRA" "$CONTENT/panorama/scripts/cw_extra.js"
  INCLUDES="$INCLUDES"'\n\t\t<include src="s2r://panorama/scripts/cw_extra.vjs_c" />'
  FILES="$FILES panorama/scripts/cw_extra.js"
fi
# Native layout plus QOLLOCK's stylesheet (so the section's rows look like QOLLOCK's) and this mod's scripts.
sed -e 's#</styles>#\t<include src="s2r://panorama/styles/ql_settings.vcss_c" />\n\t</styles>#' \
    -e "s#</styles>#</styles>\n\t<scripts>\n$INCLUDES\n\t</scripts>#" \
    "$ROOT/native/panorama/layout/citadel_ui_radial_commswheel.xml" > "$CONTENT/panorama/layout/citadel_ui_radial_commswheel.xml"
grep -q cw_chatwheel.vjs_c "$CONTENT/panorama/layout/citadel_ui_radial_commswheel.xml"

cd "$CSDK/game/bin/win64"
for f in scripts/ping_wheel_messages.vdata $FILES $STYLE_FILES panorama/layout/citadel_ui_radial_commswheel.xml; do
  wine ./resourcecompiler.exe -i "$(winepath -w "$CONTENT/$f")" -f -nop4 2>&1 | grep -E "OK:|fail|rror" || true
done
find "$GAME" -type f | sort
rm -f "$ROOT/builds/$NAME.vpk"
"$PY" "$ROOT/tools/pack_vpk.py" "$GAME" "$ROOT/builds/$NAME.vpk"
