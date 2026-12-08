"""Write phrases.json (every entry of ping_wheel_messages.vdata with its id, label token and flags) for the other tools.

usage: extract_phrases.py NATIVE_VDATA OUT.json
NATIVE_VDATA is the game's scripts/ping_wheel_messages.vdata_c decompiled with Source2Viewer-CLI.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from make_vdata import line_value, parse_entries  # noqa: E402


def unquote(value):
    return value.strip('"') if value is not None else None


def extract(vdata_text):
    phrases = []
    for name, entry in parse_entries(vdata_text).items():
        if entry["id"] is None:
            continue
        body = entry["body"]
        phrases.append({
            "name": name,
            "id": entry["id"],
            "label": unquote(line_value(body, "m_strCommsWheelLabelToken")),
            "msg": unquote(line_value(body, "m_strMessageToken")),
            "icon": unquote(line_value(body, "m_strIcon")),
            "wheel": entry["bindable"],
            "key": "m_bKeybindable = true" in body,
            "recip": unquote(line_value(body, "m_eRecipientsType")),
        })
    return phrases


if __name__ == "__main__":
    phrases = extract(Path(sys.argv[1]).read_text(encoding="utf-8"))
    Path(sys.argv[2]).write_text(json.dumps(phrases, indent=1) + "\n", encoding="utf-8")
    print(f"{len(phrases)} entries, {sum(p['wheel'] for p in phrases)} usable on the wheel")
