import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
from gen_mod_data import DEFAULT_STORE_URL, build  # noqa: E402

PHRASES = [
    {"id": 1, "name": "Zeta", "label": "#z", "msg": "#zm", "icon": "file://{images}/z.svg", "wheel": True},
    {"id": 2, "name": "alpha", "label": "#a", "msg": "#am", "icon": None, "wheel": True},
    {"id": 3, "name": "Hidden", "label": "#h", "wheel": False},
    {"id": 4, "name": "Beta", "label": "#b", "wheel": True},
]


def config(phrases, base=1000):
    return {"pools": [{"template": 24, "base": base, "phrases": phrases}]}


class BuildTests(unittest.TestCase):
    def test_pool_keeps_config_order_and_phrases_are_sorted_by_name_without_hidden_ones(self):
        data = build(PHRASES, config([4, 1, 2]))
        self.assertEqual([p["id"] for p in data["pool"]], [4, 1, 2])
        self.assertEqual([p["name"] for p in data["phrases"]], ["alpha", "Beta", "Zeta"])
        self.assertEqual(data["base"], 1000)

    def test_pool_entries_carry_the_hover_message_and_icon_but_phrases_do_not(self):
        data = build(PHRASES, config([1, 2, 4]))
        self.assertEqual(data["pool"][0], {"id": 1, "label": "#z", "name": "Zeta", "msg": "#zm", "icon": "file://{images}/z.svg"})
        self.assertIsNone(data["pool"][1]["icon"])
        self.assertEqual(data["phrases"][0], {"id": 2, "label": "#a", "name": "alpha"})

    def test_store_url_defaults_and_can_be_overridden_by_the_environment(self):
        with mock.patch.dict("os.environ", clear=False) as env:
            env.pop("CW_STORE_URL", None)
            self.assertEqual(build(PHRASES, config([1, 2, 4]))["storeUrl"], DEFAULT_STORE_URL)
            env["CW_STORE_URL"] = "http://127.0.0.1:8765/store.html"
            self.assertEqual(build(PHRASES, config([1, 2, 4]))["storeUrl"], "http://127.0.0.1:8765/store.html")

    def test_rejects_unknown_and_repeated_pool_phrases(self):
        for bad in ([1, 2, 99], [1, 1, 2]):
            with self.subTest(bad=bad), self.assertRaises(SystemExit):
                build(PHRASES, config(bad))

    def test_rejects_zero_or_several_pools(self):
        with self.assertRaises(SystemExit):
            build(PHRASES, {"pools": []})
        with self.assertRaises(SystemExit):
            build(PHRASES, {"pools": config([1, 2, 4])["pools"] * 2})


if __name__ == "__main__":
    unittest.main()
