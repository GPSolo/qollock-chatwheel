"""Summarise one measurement run: python3 summarize.py LABEL  (reads /tmp/measure_LABEL.csv and .log from run.sh)."""
import json
import re
import statistics
import sys

label = sys.argv[1]
rows = [tuple(map(int, line.split(","))) for line in open(f"/tmp/measure_{label}.csv") if line.strip()]
log = open(f"/tmp/measure_{label}.log").read()


def mean(lo, hi):
    values = [rss for t, rss in rows if lo <= t <= hi]
    return round(statistics.mean(values)) if values else None


fps = [(float(a), float(b)) for a, b in re.findall(r"FPS: Avg=([\d.]+), P1=([\d.]+)", log)]
frames = [float(x) for x in re.findall(r"FrameTotal\s+([\d.]+)", log)]
over = [float(x) for x in re.findall(r"Frame Time >17.50ms - \d+ frames \(([\d.]+)%\)", log)]
def seconds(text):
    h, m, sec = map(int, text.split(":"))
    return h * 3600 + m * 60 + sec


launch = re.search(r"LAUNCH (\d+:\d+:\d+)", log)
loaded = re.search(r"\d+/\d+ (\d+:\d+:\d+) \[PanoramaScript\] \[CW-MEASURE\] loaded", log)
load_seconds = seconds(loaded.group(1)) - seconds(launch.group(1)) if launch and loaded else None
print(json.dumps({"label": label, "hud_loaded_after_s": load_seconds, "samples": len(rows), "peak_mb": max(rss for _, rss in rows), "menu_mb": mean(51, 111),
                  "map_mb": mean(161, 221), "end_mb": rows[-1][1], "fps_reports": fps, "frame_ms_avg": frames,
                  "ticks_over_17ms_pct": over}))
