import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
from extract_phrases import extract  # noqa: E402

VDATA = (
    '<!-- kv3 -->\n{\n\tgeneric_data_type = "PingWheelMessage_t"\n'
    '\t"Go Rat" = \n\t{\n\t\tm_unPingWheelOptionID = 63\n\t\tm_strCommsWheelLabelToken = "#rat"\n\t\tm_strMessageToken = "#rat_msg"\n'
    '\t\tm_strIcon = "file://{images}/x.svg"\n\t\tm_eRecipientsType = "k_ECitadelRecipients_GlobalFriendlyTeam"\n\t\tm_bKeybindable = true\n\t\tm_bCommsWheelBindable = true\n\t}\n'
    '\t"Never Mind" = \n\t{\n\t\tm_unPingWheelOptionID = 51\n\t\tm_strCommsWheelLabelToken = "#never"\n\t\tm_strMessageToken = "#never_msg"\n'
    '\t\tm_bCommsWheelBindable = true\n\t}\n'
    '\t"Hidden" = \n\t{\n\t\tm_unPingWheelOptionID = 99\n\t}\n}\n'
)


class ExtractTests(unittest.TestCase):
    def test_reads_ids_tokens_and_flags_including_a_last_line(self):
        by_name = {p["name"]: p for p in extract(VDATA)}
        self.assertEqual(by_name["Go Rat"], {"name": "Go Rat", "id": 63, "label": "#rat", "msg": "#rat_msg", "icon": "file://{images}/x.svg", "wheel": True,
                                             "key": True, "recip": "k_ECitadelRecipients_GlobalFriendlyTeam"})
        self.assertEqual(by_name["Never Mind"]["wheel"], True)
        self.assertEqual(by_name["Never Mind"]["key"], False)
        self.assertIsNone(by_name["Never Mind"]["recip"])
        self.assertIsNone(by_name["Never Mind"]["icon"])
        self.assertEqual(by_name["Hidden"]["wheel"], False)
        self.assertIsNone(by_name["Hidden"]["label"])


if __name__ == "__main__":
    unittest.main()
