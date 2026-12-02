#!/usr/bin/env python3
"""
Draws Table Talk Spicy's two app icons: a chilli pepper tapering to a sharp point, with a flame beside it.

    python3 tools/make_icon.py [<folder>]

Writes icon_front_8x8.png (colour) and icon_back_11x11.png (one grey, for the back display) into the folder,
src/appmeta by default, with enlarged previews beside them when a folder is given. Needs Pillow.

They follow BUSY's rules for app icons. The front is the object itself on a clear background, three materials (the
red pepper, its green stem and the flame), each in three tones lit from the top right: highlight on the top and right
edges, shadow on the bottom and left. The pepper lies from top left to bottom right so that one long edge faces the
light and the other turns away from it. Its tip narrows to a point and never turns up. The back is the same pepper and
flame in one grey, #888888, with no shading.
"""

import sys
from pathlib import Path

from PIL import Image

APP = Path(__file__).resolve().parent.parent

COLORS = {
    # The pepper: Party's Hot red (tools/palette.py) between a pale highlight and a deep shadow.
    "H": (0xFF, 0x9A, 0x8C, 255),
    "R": (0xFF, 0x20, 0x30, 255),
    "r": (0x90, 0x08, 0x18, 255),
    # The stem and its cap.
    "L": (0xB4, 0xF0, 0x6E, 255),
    "G": (0x3C, 0xB4, 0x3C, 255),
    "g": (0x16, 0x5E, 0x1E, 255),
    # The flame: white-hot, orange, ember.
    "Y": (0xFF, 0xF4, 0xC0, 255),
    "F": (0xFF, 0x9A, 0x1E, 255),
    "f": (0xC0, 0x3A, 0x0A, 255),
}

FRONT = (
    ".L....Y.",
    ".GL..FYY",
    ".gRHH.f.",
    ".rRRRH..",
    "..rRRRH.",
    "...rrRRH",
    ".....rRH",
    ".......r",
)

BACK = (
    ".#.......#.",
    ".##.....###",
    ".#####..###",
    ".######..#.",
    "..######...",
    "...######..",
    "....######.",
    "......#####",
    "........###",
    ".........##",
    "..........#",
)

GREY = (0x88, 0x88, 0x88, 255)


def front():
    im = Image.new("RGBA", (8, 8), (0, 0, 0, 0))
    for y, row in enumerate(FRONT):
        for x, mark in enumerate(row):
            if mark in COLORS:
                im.putpixel((x, y), COLORS[mark])
    return im


def back():
    im = Image.new("RGBA", (11, 11), (0, 0, 0, 0))
    for y, row in enumerate(BACK):
        for x, mark in enumerate(row):
            if mark == "#":
                im.putpixel((x, y), GREY)
    return im


def main():
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else APP / "src/appmeta"
    out.mkdir(parents=True, exist_ok=True)
    f, b = front(), back()
    f.save(out / "icon_front_8x8.png")
    b.save(out / "icon_back_11x11.png")
    if len(sys.argv) > 1:
        f.resize((192, 192), Image.NEAREST).save(out / "front_preview.png")
        b.resize((176, 176), Image.NEAREST).save(out / "back_preview.png")


if __name__ == "__main__":
    main()
