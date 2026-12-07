#!/usr/bin/env bash
# Back up the chatwheel settings from the game's saved settings file.
# usage: backup_wheel.sh [OUT_DIR]     (default: ./backups, git-ignored)
# Writes wheel-<time>.vcfg (a copy of the whole settings file, for restoring by hand with the game closed) and
# wheel-<time>.txt (the wheel lines plus console commands that restore them while the game runs).
# The settings file is written when the game exits cleanly and 1.5 s after each change made on the Customize page;
# a slot changed only by typing in the console is not in it until the game exits.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$ROOT/backups}"
FILE="$(ls "$HOME"/.local/share/Steam/userdata/*/1422450/local/cfg/user_convars_0_slot0.vcfg 2>/dev/null | head -1)"
[ -f "$FILE" ] || { echo "settings file not found under ~/.local/share/Steam/userdata/*/1422450/local/cfg" >&2; exit 1; }
mkdir -p "$OUT"; STAMP="$(date +%Y%m%d-%H%M%S)"
cp "$FILE" "$OUT/wheel-$STAMP.vcfg"
{
  echo "# chatwheel settings saved $(date -Is) from $FILE"
  grep -E '"(ping_wheel_phrase_[0-7]|citadel_use_contextual_ping_wheel_option)"' "$FILE" | sed 's/^[[:space:]]*//'
  echo
  echo "# console commands that restore these values"
  grep -E '"(ping_wheel_phrase_[0-7]|citadel_use_contextual_ping_wheel_option)"' "$FILE" | tr -d '"' | awk '{print $1, $2}'
} > "$OUT/wheel-$STAMP.txt"
cat "$OUT/wheel-$STAMP.txt"; echo; echo "saved: $OUT/wheel-$STAMP.txt and $OUT/wheel-$STAMP.vcfg"
