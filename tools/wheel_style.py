"""Write the wheel's stylesheet with a larger, farther sub-option ring.

usage: wheel_style.py NATIVE_CSS CONFIG.json OUT.css
NATIVE_CSS is the decompiled panorama/styles/citadel_ui_radial_commswheel.css (git-ignored under native/); the output is
written into the build directory only. The game's code reads these @define values (RingInner, RingOuter, RingIcon...
with a _Depth1 suffix for the sub-option ring), so changing them moves the icons and the selection band, not only the
drawing. "subOptions" in the config:
  ringInner, ringOuter   radii of the sub-option ring as a fraction of the 1000 px wheel (native: 0.17 and 0.225; the
                         main ring ends at 0.165)
  iconRadiusGap, iconAngularGap, iconMinSize   pixels (native: 12, 4, 24)
  fontSize               pixel size of the sub-option labels
"""
import json
import re
import sys

MAIN_RING_OUTER = 0.165


class StyleError(ValueError):
    pass


def number(settings, key, low, high):
    value = settings.get(key)
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not low <= value <= high:
        raise StyleError(f"{key} must be a number from {low} to {high}")
    return value


def render(css, config):
    settings = config.get("subOptions")
    if not isinstance(settings, dict):
        raise StyleError("config needs a 'subOptions' object")
    inner = number(settings, "ringInner", MAIN_RING_OUTER, 0.49)
    outer = number(settings, "ringOuter", 0.1, 0.49)
    if outer - inner < 0.03:
        raise StyleError("ringOuter must be at least 0.03 beyond ringInner")
    values = {
        "RingInner_Depth1": f"{inner:g}",
        "RingInnerEdge_Depth1": f"{inner - 0.00002:.5f}",
        "RingOuter_Depth1": f"{outer:g}",
        "RingOuterEdge_Depth1": f"{outer + 0.00002:.5f}",
        "RingIconRadiusGap_Depth1": f"{number(settings, 'iconRadiusGap', 0, 200):g}px",
        "RingIconAngularGap_Depth1": f"{number(settings, 'iconAngularGap', 0, 100):g}px",
        "RingIconMinSize_Depth1": f"{number(settings, 'iconMinSize', 8, 200):g}px",
    }
    for name, value in values.items():
        css, count = re.subn(r"(@define %s:\s*)[^;]+;" % re.escape(name), lambda m: m.group(1) + value + ";", css)
        if count != 1:
            raise StyleError(f"expected exactly one '@define {name}' in the stylesheet, found {count}")
    size = number(settings, "fontSize", 8, 80)
    return css.rstrip("\n") + (
        "\n\n/* Added by qollock-chatwheel: larger sub-option labels. */\n"
        ".RadialSegment.radialDepth1 #PingDescription\n{\n\tfont-size: %gpx;\n}\n" % size)


def main(css_path, config_path, out_path):
    with open(css_path, encoding="utf-8") as handle:
        css = handle.read()
    with open(config_path, encoding="utf-8") as handle:
        config = json.load(handle)
    try:
        result = render(css, config)
    except StyleError as error:
        raise SystemExit(f"wheel style error: {error}")
    with open(out_path, "w", encoding="utf-8") as handle:
        handle.write(result)
    print("sub-option ring %s-%s" % (config["subOptions"]["ringInner"], config["subOptions"]["ringOuter"]))


if __name__ == "__main__":
    main(*sys.argv[1:4])
