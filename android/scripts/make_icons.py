#!/usr/bin/env python3
"""Generate the launcher icon resources from branding/logo/.

Sources (read only):
    branding/logo/icon.svg       the acorn on a rounded rose -> crimson tile
    branding/logo/icon-1024.png  the same, rendered

Writes under app/src/main/res/:
    drawable/ic_launcher_background.xml   adaptive background: the tile's
                                          diagonal gradient, full bleed
    drawable/ic_launcher_foreground.xml   adaptive foreground: the acorn only,
                                          scaled into the 66dp safe zone of the
                                          108dp canvas so no mask clips it
    mipmap-anydpi-v26/ic_launcher{,_round}.xml   adaptive icons (+ monochrome
                                          layer for themed icons)
    mipmap-<density>/ic_launcher.png      Android 7.x icon: the tile as is
    mipmap-<density>/ic_launcher_round.png  Android 7.x round icon: the tile
                                          cut to a circle

The vector layers copy the SVG's own path data, so they stay sharp at any size.
Usage: python make_icons.py      (needs Pillow; rerun when the logo changes)
"""
import glob
import math
import os
import re

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
ANDROID_DIR = os.path.dirname(HERE)
LOGO = os.path.join(os.path.dirname(ANDROID_DIR), "branding", "logo")
RES = os.path.join(ANDROID_DIR, "app", "src", "main", "res")
DENSITIES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}

CANVAS = 108.0          # adaptive icon canvas, dp
SAFE_RADIUS = 33.0      # the 66dp circle every launcher mask keeps
MARGIN = 0.94           # keep the acorn a little inside that circle


def read_svg():
    svg = open(os.path.join(LOGO, "icon.svg"), encoding="utf-8").read()
    stops = re.findall(r'<stop offset="[^"]*" stop-color="(#[0-9a-fA-F]{6})"', svg)
    grad = re.search(r'<linearGradient[^>]*x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)"', svg)
    clip = re.search(r'<clipPath[^>]*><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"', svg)
    paths = re.findall(r'<path ([^>]*)/>', svg)
    shapes = []
    for attrs in paths:
        get = lambda name: (re.search(rf'{name}="([^"]*)"', attrs) or [None, None])[1]
        shapes.append({"d": get("d"), "fill": get("fill"), "stroke": get("stroke"),
                       "width": get("stroke-width"), "clipped": "clip-path" in attrs})
    return stops, [float(v) for v in grad.groups()], [float(v) for v in clip.groups()], shapes


def acorn_points(shapes):
    """Coordinates the acorn reaches (path vertices; the stroke's round cap adds its radius)."""
    points = []
    for shape in shapes:
        # H/V take one number; rebuild absolute points for the simple paths in this logo.
        x = y = 0.0
        for cmd, args in re.findall(r"([MLHVCZ])([^MLHVCZ]*)", shape["d"]):
            vals = [float(n) for n in re.findall(r"-?\d+(?:\.\d+)?", args)]
            if cmd == "H":
                x = vals[-1]
            elif cmd == "V":
                y = vals[-1]
            elif vals:
                x, y = vals[-2], vals[-1]
            if cmd != "Z":
                pad = float(shape["width"]) / 2 if shape["stroke"] else 0.0
                points.append((x, y, pad))
    return points


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(text)


def main():
    stops, (x1, y1, x2, y2), (cx, cy, cw, ch), shapes = read_svg()
    # The tile is a <rect>; every <path> in the SVG is part of the acorn.

    # Scale and centre the acorn so its farthest point sits inside the safe circle.
    points = acorn_points(shapes)
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    centre_x = (min(xs) + max(xs)) / 2
    centre_y = (min(ys) + max(ys)) / 2
    reach = max(math.hypot(px - centre_x, py - centre_y) + pad for px, py, pad in points)
    scale = SAFE_RADIUS * MARGIN / reach
    tx = CANVAS / 2 - centre_x * scale
    ty = CANVAS / 2 - centre_y * scale

    layers = []
    for shape in shapes:
        if shape["stroke"]:
            body = (f'        <path android:pathData="{shape["d"]}"\n'
                    f'            android:strokeColor="{shape["stroke"]}"\n'
                    f'            android:strokeWidth="{shape["width"]}"\n'
                    f'            android:strokeLineCap="round" />\n')
        else:
            body = (f'        <path android:pathData="{shape["d"]}"\n'
                    f'            android:fillColor="{shape["fill"]}" />\n')
        if shape["clipped"]:
            # The darker right half: clipped to the SVG's clip rectangle.
            body = ('        <group>\n'
                    f'            <clip-path android:pathData="M{cx:g},{cy:g} H{cx + cw:g} V{cy + ch:g} H{cx:g} Z" />\n'
                    + "".join("    " + line + "\n" for line in body.rstrip("\n").split("\n"))
                    + '        </group>\n')
        layers.append(body)

    group_open = (f'    <group android:scaleX="{scale:.5f}" android:scaleY="{scale:.5f}"\n'
                  f'        android:translateX="{tx:.4f}" android:translateY="{ty:.4f}">\n')
    write(os.path.join(RES, "drawable", "ic_launcher_foreground.xml"),
          '<?xml version="1.0" encoding="utf-8"?>\n'
          '<!-- Generated by scripts/make_icons.py from branding/logo/icon.svg. -->\n'
          '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
          '    android:width="108dp" android:height="108dp"\n'
          '    android:viewportWidth="108" android:viewportHeight="108">\n'
          + group_open + "".join(layers) + '    </group>\n</vector>\n')

    # The gradient runs corner to corner like the SVG's objectBoundingBox one.
    write(os.path.join(RES, "drawable", "ic_launcher_background.xml"),
          '<?xml version="1.0" encoding="utf-8"?>\n'
          '<!-- Generated by scripts/make_icons.py from branding/logo/icon.svg. -->\n'
          '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
          '    xmlns:aapt="http://schemas.android.com/aapt"\n'
          '    android:width="108dp" android:height="108dp"\n'
          '    android:viewportWidth="108" android:viewportHeight="108">\n'
          '    <path android:pathData="M0,0 H108 V108 H0 Z">\n'
          '        <aapt:attr name="android:fillColor">\n'
          f'            <gradient android:type="linear"\n'
          f'                android:startX="{x1 * CANVAS:g}" android:startY="{y1 * CANVAS:g}"\n'
          f'                android:endX="{x2 * CANVAS:g}" android:endY="{y2 * CANVAS:g}"\n'
          f'                android:startColor="{stops[0]}" android:endColor="{stops[-1]}" />\n'
          '        </aapt:attr>\n'
          '    </path>\n'
          '</vector>\n')

    adaptive = ('<?xml version="1.0" encoding="utf-8"?>\n'
                '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
                '    <background android:drawable="@drawable/ic_launcher_background" />\n'
                '    <foreground android:drawable="@drawable/ic_launcher_foreground" />\n'
                '    <monochrome android:drawable="@drawable/ic_launcher_foreground" />\n'
                '</adaptive-icon>\n')
    for name in ("ic_launcher.xml", "ic_launcher_round.xml"):
        write(os.path.join(RES, "mipmap-anydpi-v26", name), adaptive)

    # Pre-Android 8 bitmaps from the rendered logo.
    source = Image.open(os.path.join(LOGO, "icon-1024.png")).convert("RGBA")
    big = source.size[0]
    circle = Image.new("L", source.size, 0)
    ImageDraw.Draw(circle).ellipse((0, 0, big - 1, big - 1), fill=255)
    round_icon = source.copy()
    round_icon.putalpha(Image.composite(source.getchannel("A"), circle, circle))
    for name, factor in DENSITIES.items():
        folder = os.path.join(RES, f"mipmap-{name}")
        os.makedirs(folder, exist_ok=True)
        size = round(48 * factor)
        source.resize((size, size), Image.LANCZOS).save(os.path.join(folder, "ic_launcher.png"))
        round_icon.resize((size, size), Image.LANCZOS).save(os.path.join(folder, "ic_launcher_round.png"))

    # Outputs of earlier versions of this script.
    for stale in glob.glob(os.path.join(RES, "mipmap-*", "ic_launcher_foreground.png")) + \
            [os.path.join(RES, "values", "ic_launcher_background.xml")]:
        if os.path.exists(stale):
            os.remove(stale)
    values = os.path.join(RES, "values")
    if os.path.isdir(values) and not os.listdir(values):
        os.rmdir(values)
    print(f"icons written; acorn scale {scale:.4f}, reach {reach * scale:.1f}dp of {SAFE_RADIUS}dp")


if __name__ == "__main__":
    main()
