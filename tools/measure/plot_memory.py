"""Draw docs/memory-by-phrase-count.png from the measurements in docs/EVIDENCE.md.

usage: python3 tools/measure/plot_memory.py [OUT.png]     (needs matplotlib and numpy)
Measured points come from tools/measure runs: game memory (VmRSS) 100 s after the hideout loads ("menu") and while in
a map, for pools built with the earlier design (any four phrases in any order: N(N-1)(N-2)(N-3) generated entries) and
for the shipped design (four phrases in pool order, one shown: 4 x C(N,4) entries). Memory follows the number of
generated entries, so a straight line fitted through all points gives the shipped design's cost at other pool sizes.
"""
import sys
from math import comb

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402

# (phrases, menu MB, map MB) for the earlier design; no-mod baselines are the mean of two runs.
OLD = [(12, 4008, 4716), (16, 3991, 4654), (20, 4183, 4800), (24, 4021, 4967), (28, 4623, 5677), (32, 5233, 6468),
       (34, 6004, 7161), (36, 6236, 7698)]
SHIPPED = (32, 4253, 4985)
BASE_MENU, BASE_MAP = (3802 + 3764) / 2, (4333 + 4418) / 2
LIMIT_GB = 8.0

old_entries = lambda n: n * (n - 1) * (n - 2) * (n - 3)
shipped_entries = lambda n: 4 * comb(n, 4)


def fit(rows, column):
    x = np.array([old_entries(r[0]) for r in rows] + [shipped_entries(SHIPPED[0])], dtype=float)
    y = np.array([r[column] for r in rows] + [SHIPPED[column]], dtype=float)
    slope, intercept = np.polyfit(x, y, 1)
    return slope, intercept


def main(out):
    menu_fit, map_fit = fit(OLD, 1), fit(OLD, 2)
    predict = lambda f, entries: (f[0] * entries + f[1]) / 1024
    ns = np.arange(8, 66)
    fig, (left, right) = plt.subplots(1, 2, figsize=(12.5, 5.2), gridspec_kw={"width_ratios": [1.25, 1]})

    left.axhline(LIMIT_GB, color="#c0392b", ls="--", lw=1.2, label="8 GB")
    left.axhline(BASE_MAP / 1024, color="#7f8c8d", ls=":", lw=1.2, label="game without the mod, in a map")
    left.axhline(BASE_MENU / 1024, color="#7f8c8d", ls="-.", lw=1, label="game without the mod, in the menu")
    left.plot(ns, [predict(map_fit, shipped_entries(n)) for n in ns], color="#2471a3", lw=2, label="this mod, in a map (estimate)")
    left.plot(ns, [predict(menu_fit, shipped_entries(n)) for n in ns], color="#27ae60", lw=2, label="this mod, in the menu (estimate)")
    left.scatter([SHIPPED[0]], [SHIPPED[2] / 1024], color="#2471a3", s=60, zorder=5, edgecolor="black", label="this mod at 32 phrases (measured)")
    left.scatter([SHIPPED[0]], [SHIPPED[1] / 1024], color="#27ae60", s=60, zorder=5, edgecolor="black")
    left.scatter([r[0] for r in OLD], [r[2] / 1024 for r in OLD], color="#aab7b8", s=28, marker="s", label="earlier design, any 4 phrases in any order (measured)")
    left.scatter([r[0] for r in OLD], [r[1] / 1024 for r in OLD], color="#aab7b8", s=28, marker="s")
    n_limit = next(n for n in ns if predict(map_fit, shipped_entries(n)) >= LIMIT_GB)
    left.axvline(n_limit, color="#2471a3", ls=":", lw=1)
    left.text(n_limit - 0.8, 9.0, f"estimate: about {n_limit}\nphrases reach 8 GB", color="#2471a3", fontsize=9, ha="right")
    left.set_xlim(8, 65)
    left.set_ylim(3.4, 10.5)
    left.set_xlabel("phrases in the pool (N)")
    left.set_ylabel("Deadlock memory (GB)")
    left.set_title("Game memory by pool size")
    left.legend(loc="upper left", fontsize=7.5, framealpha=0.95)
    left.grid(alpha=0.25)

    right.plot(ns, [old_entries(n) for n in ns], color="#aab7b8", lw=2, label="earlier design: N(N-1)(N-2)(N-3)")
    right.plot(ns, [shipped_entries(n) for n in ns], color="#2471a3", lw=2, label="this mod: 4 x C(N,4)")
    right.set_yscale("log")
    for n in (32, 52):
        right.scatter([n], [shipped_entries(n)], color="#2471a3", zorder=5, edgecolor="black")
        right.annotate(f"N={n}: {shipped_entries(n):,}", (n, shipped_entries(n)), textcoords="offset points", xytext=(-8, 10), ha="right", fontsize=8)
    right.scatter([32], [old_entries(32)], color="#7f8c8d", zorder=5, edgecolor="black")
    right.annotate(f"N=32: {old_entries(32):,}", (32, old_entries(32)), textcoords="offset points", xytext=(-8, 8), ha="right", fontsize=8, color="#555")
    right.set_xlabel("phrases in the pool (N)")
    right.set_ylabel("generated wheel entries (log scale)")
    right.set_title("Why: entries grow with the 4th power of N")
    right.legend(loc="lower right", fontsize=8)
    right.grid(alpha=0.25, which="both")
    fig.suptitle("Collapsible Radial Chat Wheel: memory cost of a larger phrase pool", fontsize=12, y=0.995)
    fig.tight_layout()
    fig.savefig(out, dpi=130)

    print("slope (KB per generated entry, fitted): menu %.2f, map %.2f" % (menu_fit[0] * 1024, map_fit[0] * 1024))
    print("N, entries, estimated menu GB, estimated map GB")
    for n in (12, 20, 24, 32, 40, 48, 52, 56, 60, 64, 71):
        print(n, shipped_entries(n), "%.1f" % predict(menu_fit, shipped_entries(n)), "%.1f" % predict(map_fit, shipped_entries(n)))
    print("first N where the estimated in-map memory reaches 8 GB:", n_limit)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "docs/memory-by-phrase-count.png")
