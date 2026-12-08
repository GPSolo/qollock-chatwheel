#!/usr/bin/env bash
# Build the mod with a developer script, install it, start the game with -condebug, wait for the script's end marker,
# stop the game and print the script's log lines and the saved wheel slots.
# usage: run_ingame.sh SCRIPT.js TAG DONE_MARKER [OUT_NAME]
#   TAG          the log prefix of the script, e.g. CW-SELFTEST (lines "[TAG] ...")
#   DONE_MARKER  a console line that means the script is finished, e.g. "[CW-SELFTEST] quitting"
# Environment: DEADLOCK_DIR (the game's citadel folder), CW_ADDON (the addon file to replace, default pak10_dir.vpk),
# CW_STORE_URL (passed to the build). Needs Steam. Exits 1 without doing anything while the game is running.
# Exit 0 only if the marker was seen and no "[TAG] FAIL" line exists.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCRIPT="$1"; TAG="$2"; MARKER="$3"; OUT_NAME="${4:-cw_ingame}"
DIR="${DEADLOCK_DIR:-/mnt/Disk/SteamLibrary/steamapps/common/Deadlock/game/citadel}"
ADDON="${CW_ADDON:-pak10_dir.vpk}"
if pgrep -f deadlock.exe >/dev/null; then echo "the game is running" >&2; exit 1; fi
"$ROOT/tools/build_mod.sh" --script "$SCRIPT" "$OUT_NAME"
cp "$ROOT/builds/$OUT_NAME.vpk" "$DIR/addons/.cw.tmp"
mv -f "$DIR/addons/.cw.tmp" "$DIR/addons/$ADDON"
cmp "$ROOT/builds/$OUT_NAME.vpk" "$DIR/addons/$ADDON"
rm -f "$DIR/console.log"
(nohup steam -applaunch 1422450 -condebug >/tmp/steam_launch.log 2>&1 &)
SEEN=0
for _ in $(seq 1 134); do   # 134 x 3 s > 400 s
  if [ -f "$DIR/console.log" ] && grep -qF "$MARKER" "$DIR/console.log"; then SEEN=1; break; fi
  sleep 3
done
sleep 12
pgrep -f deadlock.exe >/dev/null && pkill -f deadlock.exe || true
sleep 2
grep -F "[$TAG]" "$DIR/console.log" | cut -c28- || true
echo "--- saved wheel slots"
for FILE in "$HOME"/.local/share/Steam/userdata/*/1422450/local/cfg/user_convars_0_slot0.vcfg; do
  grep -E '"ping_wheel_phrase_[0-7]"' "$FILE" | tr -d '"' | awk '{print $1, $2}'
done
[ "$SEEN" = 1 ] || { echo "marker not seen: $MARKER" >&2; exit 1; }
if grep -qF "[$TAG] FAIL" "$DIR/console.log"; then echo "a check failed" >&2; exit 1; fi
