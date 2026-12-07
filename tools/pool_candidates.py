"""List the wheel-bindable phrases with their English text, and write a pool config of the first N usable ones.

usage: pool_candidates.py NATIVE_PHRASES.json ENGLISH_LOCALIZATION.txt [--size N --out CONFIG.json]
The settings page recognises a phrase by the text the wheel shows, so two pool phrases with the same text cannot be
told apart. Phrases whose text repeats an earlier pool phrase are skipped. The pool starts with the phrases already
in config/pool.json (their positions are part of saved option IDs), then continues in phrase ID order.
"""
import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
from make_vdata import NO_PHRASE_IDS, REQUIRED_KEYS, line_value, parse_entries  # noqa: E402


def read_tokens(path):
    tokens = {}
    for line in Path(path).read_text(encoding="utf-8", errors="replace").splitlines():
        match = re.match(r'\s*"([^"]+)"\s+"(.*)"\s*$', line)
        if match:
            tokens[match.group(1).lower()] = match.group(2)
    return tokens


def label_text(tokens, token):
    return tokens.get(token.lstrip("#").lower())


def usable_ids(vdata_text):
    """Phrase IDs that can be a pool phrase: a plain bindable phrase with everything a parent copies."""
    usable = set()
    for entry in parse_entries(vdata_text).values():
        if (entry["id"] is not None and entry["id"] not in NO_PHRASE_IDS and entry["children"] is None and entry["bindable"]
                and all(line_value(entry["body"], key) is not None for key in REQUIRED_KEYS)):
            usable.add(entry["id"])
    return usable


def ordered_pool(phrases, tokens, size, seed_ids, usable):
    by_id = {p["id"]: p for p in phrases if p["wheel"] and p["id"] in usable}
    order = [i for i in seed_ids if i in by_id] + sorted(i for i in by_id if i not in seed_ids)
    chosen, seen = [], set()
    for phrase_id in order:
        text = label_text(tokens, by_id[phrase_id]["label"])
        if text is None or text.strip().lower() in seen:
            continue
        seen.add(text.strip().lower())
        chosen.append(phrase_id)
        if len(chosen) == size:
            break
    return chosen


def main(argv):
    parser = argparse.ArgumentParser()
    parser.add_argument("phrases")
    parser.add_argument("localization")
    parser.add_argument("--vdata", default=str(ROOT / "native" / "scripts" / "ping_wheel_messages.vdata"))
    parser.add_argument("--size", type=int)
    parser.add_argument("--out")
    args = parser.parse_args(argv)
    phrases = json.loads(Path(args.phrases).read_text())
    tokens = read_tokens(args.localization)
    usable = usable_ids(Path(args.vdata).read_text(encoding="utf-8"))
    seed = json.loads((ROOT / "config" / "pool.json").read_text())["pools"][0]["phrases"]
    if args.size is None:
        counts = {}
        for p in phrases:
            if p["wheel"] and p["id"] in usable:
                counts.setdefault((label_text(tokens, p["label"]) or "?").strip().lower(), []).append(p["id"])
        for text, ids in sorted(counts.items(), key=lambda kv: kv[1][0]):
            print(f"{ids[0]:>4} {text!r}" + (f"  duplicates: {ids[1:]}" if len(ids) > 1 else ""))
        usable = len(ordered_pool(phrases, tokens, 10 ** 6, seed, usable))
        print(f"{len(counts)} distinct texts; {usable} usable pool phrases", file=sys.stderr)
        return
    chosen = ordered_pool(phrases, tokens, args.size, seed, usable)
    if len(chosen) < args.size:
        raise SystemExit(f"only {len(chosen)} usable phrases")
    config = {"pools": [{"template": 24, "base": 1000, "bindable": False, "max_parents": 10 ** 9, "phrases": chosen}]}
    Path(args.out).write_text(json.dumps(config, indent=1) + "\n")
    print(f"wrote {args.out}: {len(chosen)} phrases, {len(chosen) * (len(chosen) - 1) * (len(chosen) - 2) * (len(chosen) - 3)} parents")


if __name__ == "__main__":
    main(sys.argv[1:])
