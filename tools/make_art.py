#!/usr/bin/env python3
"""
Draws Table Talk Spicy's animations: every .anim under src/animations.

    BUSY_FIRMWARE_SCRIPTS=<busybar-firmware>/scripts python3 tools/make_art.py [--sheets <folder>]

Everything is drawn by this code, pixel by pixel, from the colours in palette.py. The frames are packed with the
BUSY Bar firmware's own encoder, scripts/seq2anim.py of github.com/busy-app/busybar-firmware, so the script needs a
copy of that repository's scripts folder and Pillow (`pip install pillow`). The firmware plays a .anim by itself at
25 frames a second while the app only names the file: that is how the game moves smoothly on a bar that redraws
from JavaScript only a few times a second.

--sheets also writes each animation as one enlarged picture, a frame after another, to look at without a bar.

What is here:
  - the dial's icons (12x14, looping): a chilli for Party and a heart for Date Night, which catch fire as the heat
    goes up: a shimmer at Mild, licking flames at Medium, a blaze with flying sparks at Hot. Both are lit from the
    top right, like the app icon (tools/make_icon.py), and the chilli's tip points down, never up; and the Hot
    icons settling (once): the blaze dies down to embers and stays still, for a dial left alone;
  - the flicker before each question (72x16, once, one per mode and heat): flames flare up across the display from
    left to right and die down in half a second, taller with the heat;
  - the spark at the fuse's burning end (6x1, looping), and its hotter flicker for the last five seconds;
  - the blast when the fuse reaches the end, then FORFEIT stamped (72x16, once), and the stamp alone for a pass;
  - small icons: a flame (the card before each question: whose turn), the adults-only badge, and a picture of each control for the hint cards.
"""

import json
import math
import os
import random
import sys
import tempfile
import types
from pathlib import Path

from PIL import Image

from palette import EMBER, FLAME_CORE, FUSE, GOLD, HEAT

HERE = Path(__file__).resolve().parent
APP = HERE.parent
ENCODER = os.environ.get("BUSY_FIRMWARE_SCRIPTS")
OUT = APP / "src/animations"

FPS = 25
ICON = (12, 14)
SCREEN = (72, 16)


def rgb(hex_color):
    h = hex_color.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def mix(a, b, t):
    """A colour between a and b."""
    t = max(0.0, min(1.0, t))
    return tuple(round(x + (y - x) * t) for x, y in zip(a, b))


def dimmed(c, t):
    return mix((0, 0, 0), c, t)


WHITE = (255, 255, 255)
CORE = rgb(FLAME_CORE)
EMBER_C = rgb(EMBER)
FUSE_C = rgb(FUSE)
GOLD_C = rgb(GOLD)
STEM = (60, 200, 70)
STEM_DARK = (20, 110, 40)
# The tip cards' buttons, in the colours the contest apps' tip pictures share: the button's grey, and a lighter grey
# for the tail of the mark that shows a turn. What is lit is white.
BUTTON = (176, 176, 176)
BUTTON_TAIL = (216, 216, 216)


class Canvas:
    """One frame: pixels that are not set stay clear, and the display shows through them."""

    def __init__(self, size):
        self.width, self.height = size
        self.px = {}

    def dot(self, x, y, c):
        x, y = int(round(x)), int(round(y))
        if 0 <= x < self.width and 0 <= y < self.height and c is not None:
            self.px[(x, y)] = c
        return self

    def box(self, x, y, w, h, c):
        for yy in range(y, y + h):
            for xx in range(x, x + w):
                self.dot(xx, yy, c)
        return self

    def rows(self, pattern, x0, y0, colors):
        """Paints a picture written as rows of letters; letters not in `colors` (and '.') leave what is there."""
        for y, row in enumerate(pattern.strip("\n").split("\n")):
            for x, letter in enumerate(row):
                if letter in colors:
                    self.dot(x0 + x, y0 + y, colors[letter])
        return self

    def mirrored(self):
        """The frame flipped left to right."""
        out = Canvas((self.width, self.height))
        out.px = {(self.width - 1 - x, y): c for (x, y), c in self.px.items()}
        return out

    def image(self):
        im = Image.new("RGBA", (self.width, self.height), (0, 0, 0, 0))
        for (x, y), c in self.px.items():
            im.putpixel((x, y), (*c, 255))
        return im


def flame_color(t):
    """Up a flame from its root (t = 0, white-hot) to its tip (t = 1, deep red)."""
    stops = [(0.0, CORE), (0.3, (255, 210, 60)), (0.6, (255, 120, 20)), (1.0, (200, 20, 20))]
    for (a, ca), (b, cb) in zip(stops, stops[1:]):
        if t <= b:
            return mix(ca, cb, (t - a) / (b - a))
    return stops[-1][1]


def neon_color(t, face):
    """A Date Night flame: white-pink at the root, the heat's pink, then deep rose at the tip."""
    if t < 0.4:
        return mix(mix(face, WHITE, 0.45), face, t / 0.4)
    return mix(face, dimmed(face, 0.45), (t - 0.4) / 0.6)


def tongue(canvas, x, base, height, color_of):
    """One column of flame standing on row `base`, `height` pixels tall."""
    whole = int(math.ceil(height))
    for i in range(whole):
        canvas.dot(x, base - i, color_of(i / max(1, whole - 1) if whole > 1 else 0.0))


def flames(canvas, t, x0, x1, base, tallest, color_of, seed, speed=1.0):
    """A row of licking flames over columns x0..x1: each column's height breathes at its own pace. `base` is the row
    they stand on, or a function of the column for a fire that follows an edge."""
    base_at = base if callable(base) else (lambda _x: base)
    for x in range(x0, x1 + 1):
        phase = seed * 1.7 + x * 2.3
        sway = 0.55 + 0.45 * math.sin(phase + t * 0.55 * speed) * math.sin(phase * 0.7 + t * 0.31 * speed)
        edge = 1.0 - abs((x - (x0 + x1) / 2) / max(1, (x1 - x0) / 2 + 1)) ** 2
        tongue(canvas, x, base_at(x), max(0.0, tallest * sway * edge), color_of)


def sparks(canvas, t, count, area, rise, colors, seed, life=14):
    """Sparks that start in `area` (x0, x1, y), rise and drift, and fade out over `life` frames."""
    rand = random.Random(seed)
    for i in range(count):
        start = rand.randrange(0, life)
        x = rand.uniform(area[0], area[1])
        drift = rand.uniform(-0.25, 0.25)
        age = (t + start) % life
        y = area[2] - age * rise
        if y < -1:
            continue
        fade = 1.0 - age / life
        canvas.dot(x + drift * age, y, dimmed(colors[i % len(colors)], 0.4 + 0.6 * fade))


# ---------------------------------------------------------------- the dial's icons

# Drawn with its stem at the top right and its tip at the bottom left, highlight on the upper left; chilli_icon()
# flips each finished frame so that it matches the app icon: stem top left, lit from the top right.
CHILLI = """
........ss..
.......ss...
......sS....
....rRRRr...
...RRRRRRr..
..RRRHRRRr..
..RRHRRRr...
.RRRRRRr....
.RRRRRr.....
RRRRr.......
RRr.........
.r..........
"""

# The highlight is on the right lobe: lit from the top right, like the app icon.
HEART = """
.PP...PP.
PPPP.PPPP
PPPPPPPHP
PPPPPPPPP
.PPPPPPP.
..PPPPP..
...PPP...
....P....
"""

# Flames over the icon at each heat: how tall the tallest tongue is, and how many sparks fly.
ICON_FIRE = [(0.0, 0), (3.5, 1), (6.0, 4)]
CHILLI_Y = 2


def top_edge(pattern, y0, body):
    """For each column, the row just above the topmost pixel of the body: where flames stand."""
    rows = pattern.strip("\n").split("\n")
    tops = {}
    for y, row in enumerate(rows):
        for x, letter in enumerate(row):
            if letter in body and x not in tops:
                tops[x] = y0 + y - 1
    return lambda x: tops.get(x, y0 + len(rows))


def chilli_icon(heat):
    face, shade = (rgb(c) for c in HEAT[0][2])
    tallest, spark_count = ICON_FIRE[heat]
    frames = []
    for t in range(48):
        f = Canvas(ICON)
        if heat == 0:
            # A shimmer of heat over the pepper.
            for i, x in enumerate((4, 7, 9)):
                y = 4 - ((t // 3 + i * 3) % 5)
                f.dot(x + (1 if (t // 6 + i) % 2 else 0), y, dimmed((255, 140, 40), 0.35 + 0.15 * (y + 1)))
        else:
            flames(f, t, 0, 9, top_edge(CHILLI, CHILLI_Y, "RrH"), tallest, flame_color, seed=heat, speed=1.4 if heat == 2 else 1.0)
            sparks(f, t, spark_count, (2, 9, 2), 0.5, [CORE, (255, 190, 60)], seed=heat, life=10)
        f.rows(CHILLI, 0, CHILLI_Y, {"R": face, "r": shade, "H": (255, 170, 170), "s": STEM, "S": STEM_DARK})
        frames.append(f.mirrored())
    return frames


def heart_icon(heat):
    face, shade = (rgb(c) for c in HEAT[1][heat])
    tallest, spark_count = ICON_FIRE[heat]
    frames = []
    beat_every = (24, 18, 12)[heat]
    for t in range(48):
        f = Canvas(ICON)
        beat = t % beat_every < 3
        if heat > 0:
            flames(f, t, 1, 9, top_edge(HEART, 6, "PH"), tallest, lambda v: neon_color(v, face), seed=heat + 4, speed=1.4 if heat == 2 else 1.0)
            sparks(f, t, spark_count, (2, 9, 3), 0.5, [(255, 230, 245), face], seed=heat + 4, life=10)
        else:
            # A small twinkle beside the heart.
            if t % 24 < 8:
                f.dot(10, 2, (255, 230, 245)).dot(10, 1 if t % 24 < 4 else 3, face)
        f.rows(HEART, 1, 6, {"P": face, "H": (255, 230, 245)})
        if beat:
            # The beat: the heart's edge glows for a moment.
            f.rows(HEART, 1, 6, {"P": mix(face, WHITE, 0.35)}).rows(HEART, 1, 6, {"H": WHITE})
        frames.append(f)
    return frames


# The Hot dial left alone settles: over one second (played once) the blaze dies down to low embers, the sparks fade
# out, the heart stops beating, and the last frame stays on the display as a still picture.
REST_FRAMES = 25
REST_EMBERS = 1.2


def resting(k):
    """At frame k of the settling: how tall the flames are, how fast they move, how bright the sparks are."""
    u = k / (REST_FRAMES - 1)
    tallest = ICON_FIRE[2][0] - (ICON_FIRE[2][0] - REST_EMBERS) * (1 - (1 - u) ** 2)
    return tallest, 1.4 - 0.4 * u, max(0.0, 1.0 - 2.0 * u)


def chilli_rest():
    face, shade = (rgb(c) for c in HEAT[0][2])
    spark_count = ICON_FIRE[2][1]
    frames = []
    for k in range(REST_FRAMES):
        tallest, speed, glow = resting(k)
        f = Canvas(ICON)
        flames(f, k, 0, 9, top_edge(CHILLI, CHILLI_Y, "RrH"), tallest, flame_color, seed=2, speed=speed)
        if glow > 0:
            sparks(f, k, spark_count, (2, 9, 2), 0.5, [dimmed(CORE, glow), dimmed((255, 190, 60), glow)], seed=2, life=10)
        f.rows(CHILLI, 0, CHILLI_Y, {"R": face, "r": shade, "H": (255, 170, 170), "s": STEM, "S": STEM_DARK})
        frames.append(f.mirrored())
    return frames


def heart_rest():
    face, shade = (rgb(c) for c in HEAT[1][2])
    spark_count = ICON_FIRE[2][1]
    frames = []
    for k in range(REST_FRAMES):
        tallest, speed, glow = resting(k)
        f = Canvas(ICON)
        flames(f, k, 1, 9, top_edge(HEART, 6, "PH"), tallest, lambda v: neon_color(v, face), seed=6, speed=speed)
        if glow > 0:
            sparks(f, k, spark_count, (2, 9, 3), 0.5, [dimmed((255, 230, 245), glow), dimmed(face, glow)], seed=6, life=10)
        f.rows(HEART, 1, 6, {"P": face, "H": (255, 230, 245)})
        frames.append(f)
    return frames


# ---------------------------------------------------------------- the spark at the fuse's burning end

def spark(hot):
    """6x1: embers trailing behind (left) a bright tip (right) that flickers white and gold."""
    rand = random.Random(9 if hot else 5)
    frames = []
    for t in range(12):
        f = Canvas((6, 1))
        for x in range(5):
            glow = rand.uniform(0.15, 0.55) * (x + 1) / 5
            f.dot(x, 0, dimmed((255, 40, 20) if hot else EMBER_C, glow * (1.6 if hot else 1.0)))
        tip = [WHITE, CORE, GOLD_C, WHITE][(t // (1 if hot else 2)) % 4]
        f.dot(5, 0, tip)
        if t % 3 == 0:
            f.dot(4, 0, mix(tip, EMBER_C, 0.5))
        frames.append(f)
    return frames


# ---------------------------------------------------------------- the flicker before each question

FLICKER_FRAMES = 13
# How tall the flames reach at each heat, and how many sparks fly.
FLICKER_FIRE = [(7.0, 6), (11.0, 12), (16.0, 22)]
# Each column flares a little after the one to its left: the fire passes across the display.
FLICKER_LAG = 0.06
FLICKER_LIFE = 8.5


def flicker(mode, heat):
    """Flames flare up across the display from left to right and die down; the last frame is empty, so nothing is
    left over when the question is drawn."""
    face, _shade = (rgb(c) for c in HEAT[mode][heat])
    color_of = flame_color if mode == 0 else (lambda v: neon_color(v, face))
    tallest, spark_count = FLICKER_FIRE[heat]
    frames = []
    for t in range(FLICKER_FRAMES):
        f = Canvas(SCREEN)
        if t < FLICKER_FRAMES - 1:
            for x in range(SCREEN[0]):
                local = t - x * FLICKER_LAG
                if not 0 <= local < FLICKER_LIFE:
                    continue
                rise = math.sin(math.pi * local / FLICKER_LIFE)
                sway = 0.6 + 0.4 * math.sin(x * 1.7 + t * 1.3 + mode) * math.sin(x * 0.9 + t * 0.7)
                tongue(f, x, SCREEN[1] - 1, tallest * rise * sway, color_of)
            front = min(SCREEN[0], (t + 1) / FLICKER_LAG / 3)
            sparks(f, t, spark_count, (0, front, 13), 1.1, [CORE, face, GOLD_C], seed=mode * 3 + heat, life=7)
        frames.append(f)
    return frames


# ---------------------------------------------------------------- the blast and the FORFEIT stamp

# A chunky 3x5 alphabet, each pixel drawn as 2x2: just the letters the stamp needs.
LETTERS = {
    "F": ["###", "#..", "##.", "#..", "#.."],
    "O": ["###", "#.#", "#.#", "#.#", "###"],
    "R": ["##.", "#.#", "##.", "#.#", "#.#"],
    "E": ["###", "#..", "##.", "#..", "###"],
    "I": ["###", ".#.", ".#.", ".#.", "###"],
    "T": ["###", ".#.", ".#.", ".#.", ".#."],
    "!": ["#", "#", "#", ".", "#"],
}
WORD = "FORFEIT!"
SCALE = 2
GAP = 2


def word_layout():
    """Where each letter of FORFEIT! starts, centred on the display."""
    widths = [len(LETTERS[c][0]) * SCALE for c in WORD]
    total = sum(widths) + GAP * (len(WORD) - 1)
    x, starts = (SCREEN[0] - total) // 2, []
    for w in widths:
        starts.append(x)
        x += w + GAP
    return starts


WORD_X = word_layout()
WORD_Y = 3


def letter(canvas, char, x0, y0, c, scale=SCALE):
    for row, line in enumerate(LETTERS[char]):
        for col, cell in enumerate(line):
            if cell == "#":
                canvas.box(x0 + col * scale, y0 + row * scale, scale, scale, c)


def stamp_on(canvas, t, ink, glow):
    """FORFEIT! lands a letter a frame, each one white as it lands, then in the ink, with sparks round the word."""
    if t >= len(WORD):
        settle = t - len(WORD)
        sparks(canvas, settle, 10, (WORD_X[0], WORD_X[-1] + 2, 14), 0.8, [glow, CORE, ink], seed=21, life=10)
    for i, char in enumerate(WORD):
        age = t - i
        if age < 0:
            continue
        drop = max(0, 2 - age)
        letter(canvas, char, WORD_X[i], WORD_Y - drop, WHITE if age < 2 else ink)


# The blast fills the display for 14 frames; FORFEIT! starts landing as it fades. The app waits for the whole of it.
STAMP_AT = 14
BOOM_FRAMES = 36


def boom(mode):
    face, shade = (rgb(c) for c in HEAT[mode][2])
    ink = face
    rand = random.Random(40 + mode)
    debris = [(rand.uniform(math.pi * 0.5, math.pi * 1.05), rand.uniform(1.2, 3.2), rand.choice([WHITE, CORE, GOLD_C, face])) for _ in range(28)]
    frames = []
    origin = (SCREEN[0] - 1, 0)
    for t in range(BOOM_FRAMES):
        f = Canvas(SCREEN)
        if t < 2:
            f.box(SCREEN[0] - 14 + t * 4, 0, 14 - t * 4, 6, WHITE)
        if t < 16:
            radius = 2 + t * 4.2
            for x in range(SCREEN[0]):
                for y in range(SCREEN[1]):
                    d = math.hypot((x - origin[0]) * 0.8, (y - origin[1]) * 1.6)
                    if radius - 5 <= d <= radius:
                        heat = (radius - d) / 5
                        f.dot(x, y, dimmed(flame_color(heat if mode == 0 else 0.3 + heat * 0.5), 1.0 - t / 22))
            for angle, speed, c in debris:
                d = t * speed
                f.dot(origin[0] + d * math.cos(angle) * 1.4, origin[1] - d * math.sin(angle) * 0.6 + t * t * 0.03, c)
        if 8 <= t < 24:
            # Embers settling behind the stamp.
            for i in range(16):
                x = SCREEN[0] - 4 - (i * 9 % 60) - (t - 8) * 0.5
                y = (i * 5) % 14 + (t - 8) * 0.25
                f.dot(x, y, dimmed(shade, max(0.0, 0.9 - (t - 8) / 16)))
        if t >= STAMP_AT:
            stamp_on(f, t - STAMP_AT, ink, mix(ink, WHITE, 0.4))
        frames.append(f)
    return frames


def stamp(mode):
    """FORFEIT stamped after a pass."""
    ink = rgb(HEAT[mode][2][0])
    frames = []
    for t in range(24):
        f = Canvas(SCREEN)
        stamp_on(f, t, ink, mix(ink, WHITE, 0.4))
        frames.append(f)
    return frames


# ---------------------------------------------------------------- small icons

def flame_icon():
    """One tall flame, swaying: whose turn it is (Party)."""
    frames = []
    for t in range(32):
        f = Canvas(ICON)
        flames(f, t, 2, 9, 13, 13.0, flame_color, seed=11, speed=1.2)
        frames.append(f)
    return frames


def heart_fire(t):
    """A Date Night flame on the turn card: white-hot at the root, through the neon pinks, to a dark rose tip."""
    stops = [(0.0, (255, 236, 246)), (0.3, (255, 120, 196)), (0.65, (255, 40, 140)), (1.0, (130, 8, 64))]
    for (a, ca), (b, cb) in zip(stops, stops[1:]):
        if t <= b:
            return mix(ca, cb, (t - a) / (b - a))
    return stops[-1][1]


def flame_heart():
    """Whose turn it is in Date Night: a deep red-pink heart under tall flames that rise white-hot from its top edge,
    sparks flying off, the heart beating slowly. Taller than the Hot dial's heart, and it never settles. The flames
    stand only on the heart's own columns: two more beside it stood on nothing and left a white root on each side."""
    body = (214, 18, 84)
    edge = top_edge(HEART, 6, "PH")
    frames = []
    for t in range(32):
        f = Canvas(ICON)
        # The flames stand on the heart's top edge (the heart is drawn from column 1).
        flames(f, t, 1, 9, lambda x: edge(x - 1), 7.5, heart_fire, seed=9, speed=1.25)
        sparks(f, t, 5, (1, 10, 2), 0.55, [(255, 236, 246), (255, 120, 196)], seed=9, life=9)
        beat = t % 16 < 3
        f.rows(HEART, 1, 6, {"P": mix(body, WHITE, 0.25) if beat else body, "H": WHITE if beat else (255, 200, 225)})
        frames.append(f)
    return frames


DIGITS = {"1": ["#", "#", "#", "#", "#"], "8": ["###", "#.#", "###", "#.#", "###"], "+": ["...", ".#.", "###", ".#.", "..."]}


def adult():
    """The adults-only badge: 18+ on a red plate, with a little flame on top."""
    face = rgb(HEAT[0][2][0])
    frames = []
    for t in range(32):
        f = Canvas(ICON)
        flames(f, t, 4, 7, 2, 2.6, flame_color, seed=13, speed=1.5)
        f.box(1, 3, 10, 11, face).dot(1, 3, None)
        for corner in ((1, 3), (10, 3), (1, 13), (10, 13)):
            f.px.pop(corner, None)
        x = 2
        for char in "18+":
            for row, line in enumerate(DIGITS[char]):
                for col, cell in enumerate(line):
                    if cell == "#":
                        f.dot(x + col, 6 + row, WHITE)
            x += len(DIGITS[char][0]) + 1
        frames.append(f)
    return frames


# The BUSY Bar's own buttons as they look from above. These patterns come from the project's shared
# .tools/button_glyphs.py (Start/Pause is a wide rounded plate, OK the round wheel, Back a small round button),
# copied here because each app's art tool is published on its own.
START_12 = """
..########..
.##########.
############
############
############
"""

OK_11 = """
...#####...
..#.....#..
.#.......#.
#...ooo...#
#..ooooo..#
#..ooooo..#
#..ooooo..#
#...ooo...#
.#.......#.
..#.....#..
...#####...
"""

BACK_7 = """
..###..
.#*###.
#**####
#*****#
#**####
.#*###.
..###..
"""

# Where each picture sits in the 12x14 icon area, which the app draws at x 1, y 1: on the display the wheel is at
# x 1, y 2, the plate at x 1, y 5 and Back at x 3, y 4, the same places as on every app's tip cards.
OK_AT = (0, 1)
START_AT = (0, 4)
BACK_AT = (2, 3)


def ring_cells(pattern):
    """The pixels of a round glyph's ring, clockwise from the top: the path of the mark that shows a turn."""
    rows = pattern.strip("\n").split("\n")
    cx, cy = (len(rows[0]) - 1) / 2, (len(rows) - 1) / 2
    cells = [(x, y) for y, row in enumerate(rows) for x, letter in enumerate(row) if letter == "#"]
    return sorted(cells, key=lambda c: math.atan2(c[0] - cx, cy - c[1]) % (2 * math.pi))


# Each animation rests on the shared still picture for its control (a white ring for a turn, a white centre for a
# press of OK, the grey plate for Start/Pause, the grey button with a white arrow for Back) and moves only to show
# the action.


def hint_wheel():
    """Turn the wheel: a white ring round a grey centre, with a grey mark running round it."""
    ring = ring_cells(OK_11)
    x0, y0 = OK_AT
    frames = []
    for t in range(len(ring) * 2):
        f = Canvas(ICON).rows(OK_11, x0, y0, {"#": WHITE, "o": BUTTON})
        x, y = ring[(t // 2) % len(ring)]
        f.dot(x0 + x, y0 + y, BUTTON)
        px, py = ring[(t // 2 - 1) % len(ring)]
        f.dot(x0 + px, y0 + py, BUTTON_TAIL)
        frames.append(f)
    return frames


def hint_start():
    """Press Start: the grey Start/Pause plate, lit white and one pixel lower while it is down."""
    x0, y0 = START_AT
    frames = []
    for t in range(40):
        down = t < 12
        frames.append(Canvas(ICON).rows(START_12, x0, y0 + 1 if down else y0, {"#": WHITE if down else BUTTON}))
    return frames


def hint_ok():
    """Press OK: a grey ring whose centre lights white and stays lit; grey for a moment as the press comes up."""
    x0, y0 = OK_AT
    return [Canvas(ICON).rows(OK_11, x0, y0, {"#": BUTTON, "o": BUTTON if t < 8 else WHITE}) for t in range(40)]


def hint_back():
    """Press Back: the grey button with its white arrow; while it is down it is lit white and one pixel lower, the way
    a pressed Start/Pause is drawn, and the arrow takes the grey so that it still shows."""
    x0, y0 = BACK_AT
    frames = []
    for t in range(40):
        down = t < 12
        colors = {"#": WHITE, "*": BUTTON} if down else {"#": BUTTON, "*": WHITE}
        frames.append(Canvas(ICON).rows(BACK_7, x0, y0 + 1 if down else y0, colors))
    return frames


ICONS = {
    **{f"heat_0{h}": (lambda h=h: chilli_icon(h)) for h in range(3)},
    **{f"heat_1{h}": (lambda h=h: heart_icon(h)) for h in range(3)},
    "heat_02_rest": chilli_rest,
    "heat_12_rest": heart_rest,
    "flame": flame_icon,
    "flame_heart": flame_heart,
    "adult": adult,
    "hint_wheel": hint_wheel,
    "hint_start": hint_start,
    "hint_ok": hint_ok,
    "hint_back": hint_back,
    "spark": lambda: spark(False),
    "spark_hot": lambda: spark(True),
}

WIDE = {
    **{f"flicker_{m}{h}": (lambda m=m, h=h: flicker(m, h)) for m in range(2) for h in range(3)},
    **{f"boom_{m}": (lambda m=m: boom(m)) for m in range(2)},
    **{f"stamp_{m}": (lambda m=m: stamp(m)) for m in range(2)},
}


# ---------------------------------------------------------------- packing


def encoder():
    """The firmware's converter. Its command line part wants colorlog, which the converter itself does not use."""
    if not ENCODER:
        raise SystemExit("Set BUSY_FIRMWARE_SCRIPTS to the scripts folder of github.com/busy-app/busybar-firmware.")
    sys.modules.setdefault("colorlog", types.ModuleType("colorlog"))
    sys.path.insert(0, ENCODER)
    try:
        from seq2anim import BSBAnimConverter
    except ImportError as e:
        raise SystemExit(f"The firmware's encoder was not found in {ENCODER} ({e}).")
    return BSBAnimConverter()


def save_anim(convert, name, frames):
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{name}.anim"
    with tempfile.TemporaryDirectory(prefix="spicy-art-") as tmp:
        folder = Path(tmp)
        for i, frame in enumerate(frames):
            frame.image().save(folder / f"frame_{i}.png")
        meta = {"fps": FPS, "color_mode": "argb8888", "sections": []}
        (folder / "meta.json").write_text(json.dumps(meta))
        convert.convert_dir(folder, path)
    print(f"  {path.relative_to(APP)}: {len(frames)} frames ({round(1000 * len(frames) / FPS)} ms), {path.stat().st_size} bytes")


def save_sheet(folder, name, frames, scale, step):
    """The frames of an animation enlarged, one under another, over a dark grey that stands for the display."""
    shown = frames[::step]
    width, height = shown[0].width, shown[0].height
    sheet = Image.new("RGBA", (width * scale, len(shown) * (height + 1) * scale), (40, 40, 40, 255))
    for i, frame in enumerate(shown):
        im = Image.new("RGBA", (width, height), (12, 12, 16, 255))
        im.alpha_composite(frame.image())
        sheet.paste(im.resize((width * scale, height * scale), Image.NEAREST), (0, i * (height + 1) * scale))
    folder.mkdir(parents=True, exist_ok=True)
    sheet.save(folder / f"{name}.png")


# The moments the app times by an animation's length (src/timing.ts): each family's files are all one length.
TIMED = ("flicker", "boom", "stamp")
LENGTHS_OUT = APP / "src/anim-lengths.ts"


def write_lengths(lengths):
    """src/anim-lengths.ts: how long each timed animation plays, in ms, so the app's timings never drift from the art."""
    rows = [f"  {family}: {ms}," for family, ms in sorted(lengths.items())]
    LENGTHS_OUT.write_text(
        "// How long the animations the app times by play, in ms (25 frames a second): written by tools/make_art.py.\n"
        "// Do not edit by hand.\n"
        "export const ANIM_MS = {\n" + "\n".join(rows) + "\n} as const;\n"
    )
    print(f"  {LENGTHS_OUT.relative_to(APP)}: {', '.join(f'{k} {v} ms' for k, v in sorted(lengths.items()))}")


def main():
    args = sys.argv[1:]
    sheets = Path(args[args.index("--sheets") + 1]) if "--sheets" in args else None
    convert = encoder()
    lengths = {}
    for group, scale, step in ((ICONS, 8, 4), (WIDE, 5, 2)):
        for name, draw in group.items():
            frames = draw()
            save_anim(convert, name, frames)
            family = name.split("_")[0]
            if family in TIMED:
                ms = round(1000 * len(frames) / FPS)
                if lengths.setdefault(family, ms) != ms:
                    raise SystemExit(f"{name}: {ms} ms, but the rest of {family} is {lengths[family]} ms")
            if sheets:
                save_sheet(sheets, name, frames, scale, step)
    write_lengths(lengths)


if __name__ == "__main__":
    main()
