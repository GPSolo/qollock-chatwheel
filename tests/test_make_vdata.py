import itertools
import json
import math
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
from make_vdata import ConfigError, TRIM_KEYS, apply_swaps, parse_entries, token_hash, unique_name  # noqa: E402

VDATA = '''<!-- kv3 -->
{
\tgeneric_data_type = "PingWheelMessage_t"
\t"Push Lane" = 
\t{
\t\tm_unPingWheelOptionID = 24
\t\tm_strCommsWheelLabelToken = "#push"
\t\tm_strMessageToken = "#push_msg"
\t\tm_ePingConcept = "CITADEL_PING_PUSH_LANE"
\t\tm_ePingMarkerInfo = "k_EPingMarkerInfo_HideMarkerAndSound"
\t\tm_bIsSubnavMessage = false
\t\tm_vecSubnavMessageNames = 
\t\t[
\t\t\t"Push Yellow",
\t\t\t"Push Blue",
\t\t\t"Push Green",
\t\t]
\t\tm_bCommsWheelBindable = true
\t}
\t"Defend Lane" = 
\t{
\t\tm_unPingWheelOptionID = 7
\t\tm_vecSubnavMessageNames = 
\t\t[
\t\t\t"Defend Yellow",
\t\t\t"Defend Blue",
\t\t]
\t\tm_bCommsWheelBindable = true
\t}
\t"Push Yellow" = 
\t{
\t\tm_unPingWheelOptionID = 25
\t\tm_bIsSubnavMessage = true
\t}
\t"Defend Yellow" = 
\t{
\t\tm_unPingWheelOptionID = 8
\t\tm_bIsSubnavMessage = true
\t}
\t"Go Rat" = 
\t{
\t\tm_unPingWheelOptionID = 63
\t\tm_ePingConcept = "CITADEL_PING_GOING_TO_RAT"
\t\tm_strCommsWheelLabelToken = "#rat"
\t\tm_strMessageToken = "#rat_msg"
\t\tm_bCommsWheelBindable = true
\t}
\t"Hidden" = 
\t{
\t\tm_unPingWheelOptionID = 99
\t}
}
'''


def swap(parent, slot, phrase):
    return {"swaps": [{"parent": parent, "slot": slot, "phrase": phrase}]}


class SwapTests(unittest.TestCase):
    def test_replaces_only_the_chosen_child(self):
        out = apply_swaps(VDATA, swap(24, 0, 63))
        self.assertEqual(parse_entries(out)["Push Lane"]["children"], ["Go Rat", "Push Blue", "Push Green"])
        self.assertEqual(parse_entries(out)["Defend Lane"]["children"], ["Defend Yellow", "Defend Blue"])
        self.assertEqual(out.count("\n"), VDATA.count("\n"))

    def test_two_swaps_in_different_parents_keep_offsets_valid(self):
        config = {"swaps": [{"parent": 24, "slot": 2, "phrase": 63}, {"parent": 7, "slot": 1, "phrase": 63}]}
        entries = parse_entries(apply_swaps(VDATA, config))
        self.assertEqual(entries["Push Lane"]["children"], ["Push Yellow", "Push Blue", "Go Rat"])
        self.assertEqual(entries["Defend Lane"]["children"], ["Defend Yellow", "Go Rat"])

    def test_rejects_bad_input_without_producing_output(self):
        bad = [
            swap(24, 3, 63),            # slot out of range
            swap(24, -1, 63),           # negative slot
            swap(999, 0, 63),           # unknown parent
            swap(63, 0, 63),            # parent without sub-options
            swap(24, 0, 14),            # crash ID
            swap(24, 0, 500),           # unknown phrase
            swap(24, 0, 7),             # nested parent as a child
            swap(24, 0, 99),            # not assignable to the wheel
            swap(24, True, 63),         # bool is not an integer slot
            {"swaps": []},
            {"swaps": [{"parent": 24, "slot": 0, "phrase": 63}, {"parent": 24, "slot": 0, "phrase": 63}]},
        ]
        for config in bad:
            with self.subTest(config=config), self.assertRaises(ConfigError):
                apply_swaps(VDATA, config)

    def test_swapping_a_subnav_child_for_another_child_is_allowed(self):
        entries = parse_entries(apply_swaps(VDATA, swap(24, 1, 8)))
        self.assertEqual(entries["Push Lane"]["children"][1], "Defend Yellow")


class GroupTests(unittest.TestCase):
    def group(self, **overrides):
        group = {"id": 200, "template": 24, "children": [63, 8]}
        group.update(overrides)
        return {"groups": [group]}

    def test_adds_a_cloned_parent_with_its_own_id_and_children(self):
        out = apply_swaps(VDATA, self.group())
        entries = parse_entries(out)
        self.assertEqual(entries["CW Group 200"]["id"], 200)
        self.assertEqual(entries["CW Group 200"]["children"], ["Go Rat", "Defend Yellow"])
        self.assertTrue(entries["CW Group 200"]["bindable"])
        self.assertEqual(entries["Push Lane"]["children"], ["Push Yellow", "Push Blue", "Push Green"])
        self.assertEqual(out.count('m_unPingWheelOptionID = 24'), 1)

    def test_swaps_and_groups_apply_together(self):
        config = {"swaps": [{"parent": 7, "slot": 0, "phrase": 63}], **self.group()}
        entries = parse_entries(apply_swaps(VDATA, config))
        self.assertEqual(entries["Defend Lane"]["children"], ["Go Rat", "Defend Blue"])
        self.assertIn("CW Group 200", entries)

    def test_rejects_bad_groups(self):
        bad = [
            self.group(id=24), self.group(id=0), self.group(id=True),
            self.group(template=63), self.group(template=999),
            self.group(children=[]), self.group(children=[63, 63]), self.group(children=[63, 8, 63, 8, 99]),
            self.group(children=[14]), self.group(children=[500]), self.group(children=[7]), self.group(children=[99]),
            {"groups": [{"id": 200, "template": 24, "children": [63]}, {"id": 200, "template": 24, "children": [63]}]},
        ]
        for config in bad:
            with self.subTest(config=config), self.assertRaises(ConfigError):
                apply_swaps(VDATA, config)


def _phrase(name, ident, concept, label, marker=None):
    lines = [f'\t"{name}" = \n\t{{\n\t\tm_unPingWheelOptionID = {ident}\n\t\tm_ePingConcept = "{concept}"\n']
    if marker:
        lines.append(f'\t\tm_ePingMarkerInfo = "{marker}"\n')
    lines.append(f'\t\tm_strCommsWheelLabelToken = "#{label}"\n\t\tm_strMessageToken = "#{label}_msg"\n\t\tm_bCommsWheelBindable = true\n\t}}\n')
    return "".join(lines)


POOL_EXTRA = (
    _phrase("Split Push", 64, "CITADEL_PING_SPLIT", "split", "k_EPingMarkerInfo_ShowMarkerAndSound")
    + _phrase("Go Farm", 61, "CITADEL_PING_FARM", "farm")
    + _phrase("Steal Farm", 62, "CITADEL_PING_STEAL", "steal")
    + _phrase("Retreat", 5, "CITADEL_PING_RETREAT", "retreat")
    + _phrase("Yes", 3, "CITADEL_PING_YES", "yes")
)
POOL_VDATA = VDATA.replace('\t"Hidden" = ', POOL_EXTRA + '\t"Hidden" = ').replace(
    '\t\tm_bCommsWheelBindable = true\n\t}\n\t"Defend Lane"', '\t\tm_bCommsWheelBindable = true\n\t\tm_bKeybindable = true\n\t}\n\t"Defend Lane"', 1)
POOL_IDS = [63, 64, 61, 62, 5, 3]
POOL_NAMES = ["Go Rat", "Split Push", "Go Farm", "Steal Farm", "Retreat", "Yes"]
POOL_TOKENS = ["#rat", "#split", "#farm", "#steal", "#retreat", "#yes"]
CAPACITY = 8

# A phrase whose concept is the last line of its entry, as "Never mind" is in the game's file.
LAST_LINE_PHRASE = (
    '\t"Never Mind" = \n\t{\n\t\tm_unPingWheelOptionID = 51\n\t\tm_strCommsWheelLabelToken = "#never"\n'
    '\t\tm_strMessageToken = "#never_msg"\n\t\tm_bCommsWheelBindable = true\n\t\tm_ePingConcept = "CITADEL_PING_NEVERMIND"\n\t}\n'
)


def option_id(children, base=1000):
    """The documented id, written out independently of make_vdata's helper."""
    a, b, c, d = children
    return base + math.comb(a, 1) + math.comb(b, 2) + math.comb(c, 3) + math.comb(d, 4)


class PoolTests(unittest.TestCase):
    def pool(self, **overrides):
        pool = {"template": 24, "base": 1000, "capacity": CAPACITY, "phrases": list(POOL_IDS)}
        pool.update(overrides)
        return {"pools": [pool]}

    def generated(self, **overrides):
        entries = parse_entries(apply_swaps(POOL_VDATA, self.pool(**overrides)))
        return {e["id"]: e for n, e in entries.items() if n.startswith("CW ")}

    def test_one_parent_per_set_of_four_with_the_documented_id(self):
        generated = self.generated()
        self.assertEqual(len(generated), 15)
        for children in itertools.combinations(range(6), 4):
            entry = generated[option_id(children)]
            self.assertEqual(entry["children"], [POOL_NAMES[i] for i in children])
            self.assertIn(POOL_TOKENS[children[0]], entry["body"])

    def test_ids_do_not_depend_on_the_pool_size(self):
        small = self.generated(phrases=POOL_IDS[:5])
        large = self.generated()
        self.assertEqual(len(small), 5)
        for gid, entry in small.items():
            self.assertEqual(large[gid]["children"], entry["children"])

    def test_parent_is_a_title_and_is_not_offered_as_a_binding(self):
        for entry in self.generated().values():
            self.assertFalse(entry["bindable"])
            self.assertIn("m_bKeybindable = false", entry["body"])
            self.assertEqual(entry["body"].count("m_unPingWheelOptionID"), 1)
            self.assertNotIn("PUSH_LANE", entry["body"])
        self.assertTrue(all(e["bindable"] for e in self.generated(bindable=True).values()))

    def test_parent_takes_its_first_childs_fields_not_the_templates(self):
        by_first = {}
        for gid, entry in self.generated().items():
            children = next(c for c in itertools.combinations(range(6), 4) if option_id(c) == gid)
            by_first.setdefault(children[0], entry["body"])
        self.assertIn('m_ePingConcept = "CITADEL_PING_GOING_TO_RAT"', by_first[0])
        self.assertIn('m_ePingConcept = "CITADEL_PING_SPLIT"', by_first[1])
        self.assertEqual(by_first[2].count("m_ePingConcept"), 1)
        self.assertNotIn("PUSH_LANE", by_first[2])

    def test_fields_that_only_matter_for_a_release_on_the_parent_are_left_out(self):
        for entry in self.generated().values():
            for key in TRIM_KEYS:
                self.assertNotIn(key, entry["body"])
            self.assertIn("m_bCommsWheelBindable = false", entry["body"])
            self.assertIn("m_bKeybindable = false", entry["body"])

    def test_a_phrase_whose_last_line_is_a_required_field_is_accepted_and_copied(self):
        vdata = POOL_VDATA.replace('\t"Hidden" = ', LAST_LINE_PHRASE + '\t"Hidden" = ')
        entries = parse_entries(apply_swaps(vdata, self.pool(phrases=[51, 63, 64, 61, 62])))
        shown = [e for n, e in entries.items() if n.startswith("CW ") and "#never" in e["body"]]
        self.assertEqual(len(shown), 4)    # it is the lowest position, so the four sets containing it show it
        for parent in shown:
            self.assertIn('m_ePingConcept = "CITADEL_PING_NEVERMIND"', parent["body"])
            self.assertEqual(parent["body"].count("m_ePingConcept"), 1)
            self.assertNotIn("PUSH_LANE", parent["body"])

    def test_original_entries_are_untouched(self):
        out = apply_swaps(POOL_VDATA, self.pool())
        self.assertEqual(parse_entries(out)["Push Lane"]["children"], ["Push Yellow", "Push Blue", "Push Green"])
        self.assertTrue(out.startswith(POOL_VDATA[:200]))

    def test_rejects_bad_pools_and_id_collisions(self):
        bad = [
            self.pool(phrases=[63, 64, 61]), self.pool(phrases=[63, 63, 64, 61]), self.pool(phrases=POOL_IDS[:5] + [14]),
            self.pool(phrases=POOL_IDS[:5] + [7]), self.pool(phrases=POOL_IDS[:5] + [500]), self.pool(template=63),
            self.pool(base=0), self.pool(base=True), self.pool(template=7), self.pool(bindable="yes"),
            self.pool(base=10),   # the id range includes the existing ID 24
            self.pool(max_parents=14), self.pool(max_parents=0),
            self.pool(capacity=5), self.pool(capacity=2000), self.pool(capacity=True),
            {"pools": [self.pool()["pools"][0], self.pool()["pools"][0]]},
        ]
        for config in bad:
            with self.subTest(config=config), self.assertRaises(ConfigError):
                apply_swaps(POOL_VDATA, config)

    def test_a_pool_may_not_reach_into_a_groups_id(self):
        config = {"groups": [{"id": 1050, "template": 24, "children": [63]}], **self.pool()}
        with self.assertRaises(ConfigError):
            apply_swaps(POOL_VDATA, config)


class NameHashTests(unittest.TestCase):
    def test_a_known_colliding_pair_is_detected_and_renamed(self):
        # The resource compiler rejected "CW 74886" because it hashes like "CW 67191" (found in a 863,040-entry file).
        self.assertEqual(token_hash("CW 67191"), token_hash("CW 74886"))
        used = set()
        first = unique_name(67191, used)
        second = unique_name(74886, used)
        self.assertEqual(first, "CW 67191")
        self.assertEqual(second, "CW 74886_1")
        self.assertNotEqual(token_hash(first), token_hash(second))

    def test_the_hash_ignores_case(self):
        self.assertEqual(token_hash("Go Rat"), token_hash("go rat"))

    def test_generated_names_never_share_a_hash(self):
        # 20 phrases generate 116,280 names, which contains hash collisions with plain "CW <id>" names.
        names = []
        used = set()
        for gid in range(1000, 1000 + 116280):
            names.append(unique_name(gid, used))
        self.assertEqual(len({token_hash(name) for name in names}), len(names))
        self.assertGreater(sum(1 for name in names if "_" in name), 0)


@unittest.skipUnless(shutil.which("node"), "node is needed to run the settings page's id logic")
class SettingsPageAgreesWithGeneratorTests(unittest.TestCase):
    """The vdata generator and src/panorama/scripts/cw_core.js must agree on which id means which phrases."""

    def test_every_generated_id_decodes_to_its_children_and_shown_phrase(self):
        config = {"pools": [{"template": 24, "base": 1000, "capacity": CAPACITY, "phrases": POOL_IDS}]}
        entries = parse_entries(apply_swaps(POOL_VDATA, config))
        generated = {e["id"]: e for n, e in entries.items() if n.startswith("CW ")}
        core = Path(__file__).resolve().parents[1] / "src" / "panorama" / "scripts" / "cw_core.js"
        script = (
            "const core = require(process.argv[1]);"
            f"const data = {{ base: 1000, capacity: {CAPACITY}, pool: [{{}}, {{}}, {{}}, {{}}, {{}}, {{}}] }};"
            "const ids = JSON.parse(process.argv[2]);"
            "console.log(JSON.stringify(ids.map(id => [id, core.decodeQuad(data, id)])));"
        )
        out = subprocess.run(["node", "-e", script, str(core), json.dumps(sorted(generated))], capture_output=True, text=True, check=True)
        decoded = dict((id, quad) for id, quad in json.loads(out.stdout))
        self.assertEqual(len(decoded), 15)
        for gid, entry in generated.items():
            quad = decoded[gid]
            self.assertEqual([POOL_NAMES[i] for i in quad["children"]], entry["children"])
            self.assertEqual(quad["featured"], 0)
            self.assertIn(POOL_TOKENS[quad["children"][0]], entry["body"])


if __name__ == "__main__":
    unittest.main()
