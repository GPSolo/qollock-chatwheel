#!/usr/bin/env bash
# Install builds/NAME.vpk as pak10 (CW_ADDON overrides the name; with the mod installed too, two copies of the wheel layout would conflict), start the game with -condebug, sample its memory every 10 s until it exits
# (cw_measure.js enters dl_midtown 100 s after the HUD loads, returns to the hideout at 215 s and quits at 270 s), then print a summary.
# usage: [DEADLOCK_DIR=.../Deadlock/game/citadel] run.sh NAME LABEL.  Needs Steam running. Refuses to start while the game is already running.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
NAME="$1"; LABEL="$2"
DIR="${DEADLOCK_DIR:-$HOME/.local/share/Steam/steamapps/common/Deadlock/game/citadel}"   # the game's citadel folder
pgrep -f 'deadlock.exe' >/dev/null && { echo "the game is running" >&2; exit 1; }
ADDON="${CW_ADDON:-pak10_dir.vpk}"
cp "$ROOT/builds/$NAME.vpk" "$DIR/addons/.t.tmp" && mv -f "$DIR/addons/.t.tmp" "$DIR/addons/$ADDON"
cmp "$ROOT/builds/$NAME.vpk" "$DIR/addons/$ADDON"
OUT=/tmp/measure_$LABEL; rm -f "$OUT.csv"
START=$(date +%s); LAUNCH=$(date +%H:%M:%S)
(nohup steam -applaunch 1422450 -condebug >/tmp/steam_launch.log 2>&1 &)
PID=""
for i in $(seq 1 90); do PID=$(pgrep -f 'S:.steamapps.common.Deadlock.game.bin.win64.deadlock.exe' | head -1 || true); [ -n "$PID" ] && break; sleep 2; done
[ -n "$PID" ] || { echo "game did not start" >&2; exit 1; }
while kill -0 "$PID" 2>/dev/null; do
  T=$(( $(date +%s) - START ))
  RSS=$(awk '/VmRSS/ {print int($2/1024)}' /proc/$PID/status 2>/dev/null || echo 0)
  echo "$T,$RSS" >> "$OUT.csv"
  [ "$T" -gt 520 ] && { echo "timeout, killing" >&2; pkill -f deadlock.exe; break; }
  sleep 10
done
sleep 3
S=$(grep -n "CW-MEASURE\] loaded" "$DIR/console.log" | head -1 | cut -d: -f1 || true)
tail -n +"${S:-1}" "$DIR/console.log" | grep -E "CW-MEASURE|Avg Frame|Frame Time|Summary of [0-9]+ frames|FPS: Avg|FrameTotal|Client Rendering|PanoramaUI|Javascript|Server Game|Loading map|ChangeGameState: GameInProgress" > "$OUT.log" || true
echo "LAUNCH $LAUNCH" >> "$OUT.log"
echo "== $LABEL  samples: $(wc -l < "$OUT.csv")"
awk -F, '{printf "%s:%s ", $1, $2} END{print ""}' "$OUT.csv"
grep -E "CW-MEASURE|Summary of [0-9]+ frames|FPS: Avg" "$OUT.log" | cut -c1-140
