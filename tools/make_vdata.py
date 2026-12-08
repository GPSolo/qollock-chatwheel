"""Apply child swaps from a config to the decompiled ping_wheel_messages.vdata.

usage: make_vdata.py SRC DST CONFIG.json

CONFIG is {"swaps": [{"parent": 24, "slot": 0, "phrase": 63}, ...],
           "groups": [{"id": 200, "template": 24, "children": [63, 64, 61]}, ...]} using phrase option IDs.
"pools": [{"template": 24, "base": 1000, "capacity": 72, "phrases": [63, 64, 61, ...], "bindable": false}] generates
one nested parent for every choice of four different pool phrases: its four children are the four phrases, listed
in pool order (the order of "phrases"), and the parent shows its first (lowest pool position) child: its label,
message, concept and icon are that child's. The children are the game's own phrases, so releasing on one sends it to
other players; the generated parent has an option ID that only this game knows, so a release on the parent itself
reaches no one, and the fields that only matter for such a release (marker, sound, recipients, self message,
sub-navigation flag) are left out. Option ID: base + a + C(b, 2) + C(c, 3) + C(d, 4), where a < b < c < d are the
children's pool positions. The ID does not depend on the pool size, so a pool that only grows at the end keeps every
saved ID meaning the same thing; "capacity" (default 72, at least the pool size) fixes the ID space.
"max_parents" (default 1,000,000) refuses pools that would generate more.
A group is a new nested parent cloned from the template parent (same icon, label and concept)
with its own option ID and the listed children. Either key may be omitted, not both.
`slot` is the 0-based position in the parent's native child list (for lane parents:
0 Yellow, 1 Blue, 2 Green; position 3 is the removed Purple lane and is not shown).
Only m_vecSubnavMessageNames of the named parents change. Every check runs before any write.
"""
import itertools
import json
import re
import sys

# IDs the community reference lists as having no phrase; using them crashes the game.
NO_PHRASE_IDS = set(range(13, 17)) | set(range(35, 38))


# Single-line fields that decide what a phrase says and does when sent. A pooled parent takes these from its
# first child, because releasing on the parent sends the parent's own phrase (the lane concept would say "Push!").
SEND_KEYS = ("m_ePingConcept", "m_ePingMarkerInfo", "m_ePingWheelSoundType", "m_eRecipientsType",
             "m_strCommsWheelLabelToken", "m_strMessageToken", "m_strSelfMessageToken")
# Fields only a release on the parent itself would use, and that reaches no one; a generated parent leaves them out.
TRIM_KEYS = ("m_ePingMarkerInfo", "m_ePingWheelSoundType", "m_eRecipientsType", "m_strSelfMessageToken",
             "m_bIsSubnavMessage")
REQUIRED_KEYS = ("m_ePingConcept", "m_strCommsWheelLabelToken", "m_strMessageToken")


def line_value(body, key):
    found = re.search(r"\t\t" + key + r" = (.*)\n", body)
    return found.group(1) if found else None


def set_or_remove(body, key, value):
    pattern = r"\t\t" + key + r" = .*\n"
    if value is None:
        return re.sub(pattern, "", body)
    line = f"\t\t{key} = {value}\n"
    if re.search(pattern, body):
        return re.sub(pattern, lambda _: line, body)
    anchor = re.search(r"\t\tm_unPingWheelOptionID = \d+\n", body)
    return body[:anchor.end()] + line + body[anchor.end():]


class ConfigError(ValueError):
    pass


def parse_entries(text):
    """Return {name: dict(id, bindable, subnav, children, start, end, list_span)}."""
    entries = {}
    for match in re.finditer(r'\n\t(?:"([^"]+)"|(\w+)) = \n\t\{\n', text):
        name = match.group(1) or match.group(2)
        end = text.index("\n\t}\n", match.end())
        body = text[match.end():end]
        ident = re.search(r"m_unPingWheelOptionID = (\d+)", body)
        children = re.search(r"(m_vecSubnavMessageNames = \n\t\t\[\n)(.*?)(\t\t\]\n)", body, re.S)
        entry = {
            # The closing "\n\t}" is not part of the body, so the last line of an entry would have no newline and
            # line_value / set_or_remove would miss it; the trailing newline is added here (offsets use `body`).
            "body": body + "\n",
            "id": int(ident.group(1)) if ident else None,
            "bindable": "m_bCommsWheelBindable = true" in body,
            "subnav": "m_bIsSubnavMessage = true" in body,
            "children": None,
        }
        if children:
            entry["children"] = re.findall(r'"([^"]+)"', children.group(2))
            entry["list_span"] = (match.end() + children.start(2), match.end() + children.end(2))
        entries[name] = entry
    return entries


DEFAULT_MAX_PARENTS = 1_000_000
DEFAULT_CAPACITY = 72


def pool_option_id(base, a, b, c, d):
    """base + the combinatorial-number-system rank of the children a < b < c < d."""
    return base + a + b * (b - 1) // 2 + c * (c - 1) * (c - 2) // 6 + d * (d - 1) * (d - 2) * (d - 3) // 24


def choose4(n):
    return n * (n - 1) * (n - 2) * (n - 3) // 24


def token_hash(name):
    """The 32-bit hash the resource compiler keeps entry names by (MurmurHash2 of the lower-cased name, seed
    0x31415926). The compiler refuses a file in which two names hash alike: with 116,280 generated names this
    happens, and the error names only the second of a pair ("Found duplicate member")."""
    data = name.lower().encode("utf-8")
    m, h = 0x5BD1E995, (0x31415926 ^ len(data)) & 0xFFFFFFFF
    for i in range(0, len(data) - len(data) % 4, 4):
        k = int.from_bytes(data[i:i + 4], "little") * m & 0xFFFFFFFF
        h = (h * m & 0xFFFFFFFF) ^ (k ^ (k >> 24)) * m & 0xFFFFFFFF
    tail = data[len(data) - len(data) % 4:]
    if tail:
        h ^= int.from_bytes(tail, "little")
        h = h * m & 0xFFFFFFFF
    h ^= h >> 13
    h = h * m & 0xFFFFFFFF
    return h ^ (h >> 15)


def unique_name(gid, used, hasher=token_hash):
    """"CW <gid>", with a numeric suffix when its hash is already taken; records the hash in `used`."""
    name, attempt = f"CW {gid}", 0
    while hasher(name) in used:
        attempt += 1
        name = f"CW {gid}_{attempt}"
    used.add(hasher(name))
    return name


def generate_pool(text, entries, by_id, new_ids, spans, pool):
    """Return (offset, text) inserting one parent per choice of four pool phrases."""
    template_id, base, pool_ids = pool.get("template"), pool.get("base"), pool.get("phrases")
    bindable = pool.get("bindable", False)
    limit = pool.get("max_parents", DEFAULT_MAX_PARENTS)
    capacity = pool.get("capacity", DEFAULT_CAPACITY)
    if not isinstance(base, int) or isinstance(base, bool) or base < 1 or not isinstance(bindable, bool):
        raise ConfigError(f"pool needs a positive integer base and a boolean bindable: {pool}")
    if not isinstance(limit, int) or isinstance(limit, bool) or limit < 1:
        raise ConfigError("pool: max_parents must be a positive integer")
    names = by_id.get(template_id, [])
    if len(names) != 1 or entries[names[0]]["children"] is None:
        raise ConfigError(f"pool: template {template_id} is not a unique parent with sub-options")
    if not isinstance(pool_ids, list) or len(pool_ids) < 4 or len(set(pool_ids)) != len(pool_ids):
        raise ConfigError("pool: phrases must be at least 4 distinct phrase IDs")
    size = len(pool_ids)
    if not isinstance(capacity, int) or isinstance(capacity, bool) or capacity < size or capacity > 200:
        raise ConfigError(f"pool: capacity must be an integer from the pool size ({size}) to 200")
    count = choose4(size)
    if count > limit:
        raise ConfigError(f"pool: {size} phrases generate {count} parents, more than max_parents ({limit})")
    span = range(base, base + choose4(capacity))
    if span.stop > 2 ** 31:
        raise ConfigError("pool: option IDs would overflow")
    pool_names = []
    for phrase_id in pool_ids:
        if phrase_id in NO_PHRASE_IDS or len(by_id.get(phrase_id, [])) != 1:
            raise ConfigError(f"pool: phrase {phrase_id} is unknown or has no phrase data")
        target = entries[by_id[phrase_id][0]]
        if target["children"] is not None or not (target["bindable"] or target["subnav"]):
            raise ConfigError(f"pool: phrase {phrase_id} cannot be a child")
        missing = [key for key in REQUIRED_KEYS if line_value(target["body"], key) is None]
        if missing:
            raise ConfigError(f"pool: phrase {phrase_id} ({by_id[phrase_id][0]}) lacks {', '.join(missing)}")
        pool_names.append(by_id[phrase_id][0])
    template = names[0]
    match = re.search(r'\n\t"%s" = \n\t\{\n' % re.escape(template), text)
    end = text.index("\n\t}\n", match.end()) + len("\n\t}\n")
    template_body = text[match.start():end]
    for key in ("m_ePingConcept", "m_strCommsWheelLabelToken", "m_strMessageToken", "m_bCommsWheelBindable"):
        if key not in template_body:
            raise ConfigError(f"pool: template {template_id} has no {key} to rewrite")
    if any(span.start <= existing < span.stop for existing in by_id) or any(span.start <= existing < span.stop for existing in new_ids) \
            or any(span.start < other.stop and other.start < span.stop for other in spans):
        raise ConfigError(f"pool: option IDs {span.start}..{span.stop - 1} collide with existing IDs")
    spans.append(span)
    # One body per lowest child (a parent shows its first child), with the name, id and child list left as
    # placeholders. The parent is not offered as a key binding.
    bodies = []
    for name in pool_names[:size - 3]:
        shown = entries[name]["body"]
        body = template_body.replace(f'"{template}"', '"@@NAME@@"', 1)
        body = re.sub(r"(m_vecSubnavMessageNames = \n\t\t\[\n).*?(\t\t\]\n)", lambda m: m.group(1) + "@@KIDS@@" + m.group(2), body, flags=re.S)
        body = re.sub(r"m_bCommsWheelBindable = (true|false)", f"m_bCommsWheelBindable = {'true' if bindable else 'false'}", body)
        body = re.sub(r"m_bKeybindable = (true|false)", "m_bKeybindable = false", body)
        for key in SEND_KEYS:
            body = set_or_remove(body, key, line_value(shown, key))
        for key in TRIM_KEYS:
            body = set_or_remove(body, key, None)
        icon = line_value(shown, "m_strIcon")
        if icon is not None:
            body = set_or_remove(body, "m_strIcon", icon)
        bodies.append(re.sub(r"m_unPingWheelOptionID = \d+", "m_unPingWheelOptionID = @@ID@@", body))
    kid_lines = [f'\t\t\t"{name}",\n' for name in pool_names]
    generated = []
    used = {token_hash(existing) for existing in entries}
    for children in itertools.combinations(range(size), 4):
        kids = "".join(kid_lines[i] for i in children)
        gid = pool_option_id(base, *children)
        generated.append(bodies[children[0]].replace("@@NAME@@", unique_name(gid, used)).replace("@@ID@@", str(gid))
                         .replace("@@KIDS@@", kids))
    return end, "".join(generated)


def apply_swaps(text, config):
    swaps = config.get("swaps", [])
    groups = config.get("groups", [])
    pools = config.get("pools", [])
    if not all(isinstance(v, list) for v in (swaps, groups, pools)) or not (swaps or groups or pools):
        raise ConfigError("config needs a non-empty 'swaps', 'groups' or 'pools' list")
    entries = parse_entries(text)
    by_id = {}
    for name, entry in entries.items():
        if entry["id"] is not None:
            by_id.setdefault(entry["id"], []).append(name)
    parents = {}
    seen = set()
    for swap in swaps:
        parent_id, slot, phrase_id = swap.get("parent"), swap.get("slot"), swap.get("phrase")
        if not all(isinstance(v, int) and not isinstance(v, bool) for v in (parent_id, slot, phrase_id)):
            raise ConfigError(f"swap needs integer parent, slot, phrase: {swap}")
        if (parent_id, slot) in seen:
            raise ConfigError(f"slot {slot} of parent {parent_id} swapped twice")
        seen.add((parent_id, slot))
        names = by_id.get(parent_id, [])
        if len(names) != 1 or entries[names[0]]["children"] is None:
            raise ConfigError(f"parent {parent_id} is not a unique phrase with sub-options")
        parent = names[0]
        if not 0 <= slot < len(entries[parent]["children"]):
            raise ConfigError(f"parent {parent_id} has {len(entries[parent]['children'])} children; slot {slot} is out of range")
        if phrase_id in NO_PHRASE_IDS:
            raise ConfigError(f"phrase {phrase_id} has no phrase data and crashes the game")
        targets = by_id.get(phrase_id, [])
        if len(targets) != 1:
            raise ConfigError(f"phrase {phrase_id} must match exactly one entry (found {len(targets)})")
        target = entries[targets[0]]
        if target["children"] is not None:
            raise ConfigError(f"phrase {phrase_id} ({targets[0]}) has sub-options itself; nesting deeper is untested")
        if not (target["bindable"] or target["subnav"]):
            raise ConfigError(f"phrase {phrase_id} ({targets[0]}) cannot be assigned to the wheel")
        parents.setdefault(parent, list(entries[parent]["children"]))[slot] = targets[0]
    inserts = []  # (offset, text), offset = end of the template entry
    spans = []  # ID ranges taken by pools
    new_ids = set()
    for group in groups:
        gid, template_id, child_ids = group.get("id"), group.get("template"), group.get("children")
        if not isinstance(gid, int) or isinstance(gid, bool) or gid < 1:
            raise ConfigError(f"group needs a positive integer id: {group}")
        if gid in by_id or gid in new_ids:
            raise ConfigError(f"group id {gid} is already used")
        new_ids.add(gid)
        names = by_id.get(template_id, [])
        if len(names) != 1 or entries[names[0]]["children"] is None:
            raise ConfigError(f"group {gid}: template {template_id} is not a unique parent with sub-options")
        if not isinstance(child_ids, list) or not 1 <= len(child_ids) <= 4 or len(set(child_ids)) != len(child_ids):
            raise ConfigError(f"group {gid}: children must be 1-4 distinct phrase IDs")
        child_names = []
        for child_id in child_ids:
            if child_id in NO_PHRASE_IDS or len(by_id.get(child_id, [])) != 1:
                raise ConfigError(f"group {gid}: phrase {child_id} is unknown or has no phrase data")
            target = entries[by_id[child_id][0]]
            if target["children"] is not None or not (target["bindable"] or target["subnav"]):
                raise ConfigError(f"group {gid}: phrase {child_id} cannot be a child")
            child_names.append(by_id[child_id][0])
        template = names[0]
        match = re.search(r'\n\t"%s" = \n\t\{\n' % re.escape(template), text)
        end = text.index("\n\t}\n", match.end()) + len("\n\t}\n")
        body = text[match.start():end]
        body = body.replace(f'"{template}"', f'"CW Group {gid}"', 1)
        body = re.sub(r"m_unPingWheelOptionID = \d+", f"m_unPingWheelOptionID = {gid}", body)
        body = re.sub(r"(m_vecSubnavMessageNames = \n\t\t\[\n).*?(\t\t\]\n)",
                      lambda m: m.group(1) + "".join(f'\t\t\t"{c}",\n' for c in child_names) + m.group(2), body, flags=re.S)
        inserts.append((end, body))
    for pool in config.get("pools", []):
        inserts.append(generate_pool(text, entries, by_id, new_ids, spans, pool))
    edits = [(entries[p]["list_span"][0], entries[p]["list_span"][1], "".join(f'\t\t\t"{c}",\n' for c in kids))
             for p, kids in parents.items()]
    edits += [(end, end, body) for end, body in inserts]
    # Apply from the end so earlier offsets stay valid.
    for start, stop, replacement in sorted(edits, key=lambda e: e[0], reverse=True):
        text = text[:start] + replacement + text[stop:]
    return text


def main(src, dst, config_path):
    with open(config_path, encoding="utf-8") as handle:
        config = json.load(handle)
    with open(src, encoding="utf-8") as handle:
        text = handle.read()
    try:
        result = apply_swaps(text, config)
    except ConfigError as error:
        raise SystemExit(f"config error: {error}")
    with open(dst, "w", encoding="utf-8") as handle:
        handle.write(result)
    print(f"applied {len(config.get('swaps', []))} swap(s), {len(config.get('groups', []))} group(s), "
          f"{len(config.get('pools', []))} pool(s)")


if __name__ == "__main__":
    main(*sys.argv[1:4])
