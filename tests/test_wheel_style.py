import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
from wheel_style import StyleError, render  # noqa: E402

CSS = """@define RingInner: 0.095;
@define RingInner_Depth1: 0.17;
@define RingInnerEdge_Depth1: 0.16998;
@define RingOuter_Depth1: 0.225;
@define RingOuterEdge_Depth1: 0.22502;
@define RingIconRadiusGap_Depth1: 12px;
@define RingIconAngularGap_Depth1: 4px;
@define RingIconMinSize_Depth1: 24px;
@define InnerRingSegmentGradient_Depth1: gradient( radial, 50% 50%, 0% 0%, 100% 100%, from( rgba(0, 0, 0, 0) ), color-stop( RingInnerEdge_Depth1, rgba(0, 0, 0, 0) ) );
#PingDescription { opacity: 0.0; }
"""
CONFIG = {"subOptions": {"ringInner": 0.2, "ringOuter": 0.33, "iconRadiusGap": 12, "iconAngularGap": 4, "iconMinSize": 44, "fontSize": 24}}


class RenderTests(unittest.TestCase):
    def test_rewrites_only_the_sub_option_defines_and_keeps_the_edges_just_outside_the_ring(self):
        out = render(CSS, CONFIG)
        self.assertIn("@define RingInner_Depth1: 0.2;", out)
        self.assertIn("@define RingInnerEdge_Depth1: 0.19998;", out)
        self.assertIn("@define RingOuter_Depth1: 0.33;", out)
        self.assertIn("@define RingOuterEdge_Depth1: 0.33002;", out)
        self.assertIn("@define RingIconMinSize_Depth1: 44px;", out)
        self.assertIn("@define RingInner: 0.095;", out)                 # the main ring is untouched
        self.assertIn("color-stop( RingInnerEdge_Depth1", out)          # gradients keep referring to the defines
        self.assertIn(".RadialSegment.radialDepth1 #PingDescription", out)
        self.assertIn("font-size: 24px;", out)
        self.assertTrue(out.startswith("@define RingInner: 0.095;\n"))
        self.assertIn("#PingDescription { opacity: 0.0; }", out)     # existing rules are kept

    def test_rejects_bad_values_and_a_stylesheet_that_does_not_look_like_the_native_one(self):
        def with_(**changes):
            return {"subOptions": {**CONFIG["subOptions"], **changes}}
        for bad in (with_(ringInner=0.1), with_(ringOuter=0.6), with_(ringInner=0.3, ringOuter=0.31), with_(iconMinSize=True),
                    with_(fontSize=200), with_(iconRadiusGap="12"), {"subOptions": 3}, {}):
            with self.subTest(config=bad), self.assertRaises(StyleError):
                render(CSS, bad)
        with self.assertRaises(StyleError):
            render(CSS.replace("@define RingIconMinSize_Depth1: 24px;\n", ""), CONFIG)
        with self.assertRaises(StyleError):
            render(CSS + "@define RingInner_Depth1: 0.5;\n", CONFIG)


if __name__ == "__main__":
    unittest.main()
