#!/usr/bin/env python3
"""
Turns QUESTIONS.md into src/decks.ts, every question and forfeit fitted to the BUSY Bar's displays, and writes
src/widths.ts, the letter widths of the fonts the app measures text in.

    python3 tools/make_decks.py [--show]

The front display is 72x16 and a question stands on it in the small font, two lines in view. A longer one rolls up a
line at a time, so it may take up to four lines. Where the lines break matters as much as the letters, so the breaks
are chosen here, once, and not on the bar: every way of breaking a line is tried and the one that reads best is kept
(lines that end where a phrase ends, no lonely last word). A question that opens with a lead ("Would you rather",
"Defend this:", ...) gives the lead the first line to itself. A forfeit takes at most three lines: the app puts
"Forfeit:" above it.

The widths are the fonts' own, read from busy-lib's font maps in node_modules (run `npm install` first), so a line
that fits here fits on the bar. Nothing is written while any line breaks a rule; the tool names it.

--show prints every question and forfeit as it will stand on the display.
"""

import json
import sys
from dataclasses import dataclass, field
from itertools import combinations
from pathlib import Path

from palette import HEAT, HEATS, MODES

APP = Path(__file__).resolve().parent.parent
SOURCE = APP / "QUESTIONS.md"
DECKS_OUT = APP / "src/decks.ts"
WIDTHS_OUT = APP / "src/widths.ts"
FONT_MAPS = APP / "node_modules/@busy-app/busy-lib/dist/Utils/font/maps"

# One or two lines may use the display's width but its 1 px margins; a longer text, which rolls, leaves the last
# columns to the bar that shows how far through it the display is.
STILL_WIDTH = 70
ROLLING_WIDTH = 68
QUESTION_LINES = 4
FORFEIT_LINES = 3
# The back display wraps a line into the bold font this wide, at most this many lines (src/back.ts).
BACK_ROOM = 140
BACK_LINES = 3
ABOUT_WIDTH = 140
MIN_CARDS = 12
MIN_FORFEITS = 6

LEADS = ["Would you rather", "Defend this:", "Confess:", "Admit it:"]
FORFEITS = "### Forfeits"

# Words a line should not end with: they belong to what comes next.
LEADING = {
    "a", "an", "the", "of", "to", "in", "on", "at", "for", "with", "your", "our", "my", "is", "are", "be", "or",
    "and", "if", "what", "which", "who", "where", "when", "how", "why", "would", "could", "should", "do", "did",
    "does", "you", "it", "that", "one", "very", "most", "every", "any", "like", "as", "from", "about", "than",
    "its", "their", "this", "new", "no", "not", "was", "were", "can", "will", "we", "me", "have", "has", "been",
}
# Words a rolled-in line reads well starting with.
OPENERS = {"or", "and", "what", "which", "where", "when", "who", "how", "why", "then"}
STOPS = ".?!:"


@dataclass
class Deck:
    mode: int
    heat: int
    about: str = ""
    cards: list = field(default_factory=list)
    forfeits: list = field(default_factory=list)

    @property
    def title(self):
        return f"{MODES[self.mode]}: {HEATS[self.heat]}"


# ---------------------------------------------------------------- fonts


def font_widths(font):
    """How far each printable ASCII letter moves the pen in a font, in pixels, from busy-lib's font map."""
    raw = json.loads((FONT_MAPS / f"{font}.json").read_text())["fonts"][font]
    runs, spans, prev = raw["runs"], [], raw["firstCode"]
    # The map is runs of five numbers: the gap to the run's first code, its length, then the width of its letters.
    for i in range(0, len(runs), 5):
        first = prev + runs[i]
        last = first + runs[i + 1]
        spans.append((first, last, runs[i + 2]))
        prev = last
    fallback = raw["fallback"][0]
    return {chr(code): next((w for a, b, w in spans if a <= code <= b), fallback) for code in range(32, 127)}


SMALL = font_widths("small")
NORMAL = font_widths("normal")
BOLD = font_widths("bold")
# The back display's help lines.
TINY = font_widths("tiny")


def width(text, widths=SMALL):
    """A line's width as drawn: its letters' advances, less the empty column after the last one."""
    return sum(widths[letter] for letter in text) - 1 if text else 0


def wrapped_lines(text, room, widths):
    """How many lines a text takes when wrapped at spaces: the rule wrap() in src/fonts.ts follows."""
    count, line = 0, ""
    for word in text.split(" "):
        longer = word if line == "" else f"{line} {word}"
        if line != "" and sum(widths[c] for c in longer) > room:
            count, line = count + 1, word
        else:
            line = longer
    return count + (1 if line else 0)


# ---------------------------------------------------------------- fitting a line to the front display


def lines_of(words, breaks):
    edges = [0, *breaks, len(words)]
    return [" ".join(words[a:b]) for a, b in zip(edges, edges[1:])]


def cost(lines, limit):
    """How badly a way of breaking reads; lower is better."""
    total = 0.0
    for i, line in enumerate(lines):
        # Lines of even length: a short line beside a long one looks torn.
        total += ((limit - width(line)) / 10.0) ** 2
        if i == len(lines) - 1:
            continue
        end = line.split(" ")[-1]
        if end.lower().strip(".,?!:") in LEADING and end[-1] not in STOPS + ",":
            total += 14
        if end[-1] in STOPS:
            total -= 12
        elif end[-1] == ",":
            total -= 7
        if i >= 1 and lines[i + 1].split(" ")[0].lower() in OPENERS:
            total -= 6
    if len(lines) > 1 and len(lines[-1]) <= 4:
        total += 18
    return total


def lead_of(text):
    return next((lead for lead in LEADS if text.startswith(lead + " ")), None)


def fit(text, most):
    """The text as at most `most` lines, its lead (if any) on the first; None when it does not fit."""
    words = text.split(" ")
    head = []
    lead = lead_of(text)
    if lead is not None:
        head, words = [lead], words[len(lead.split(" ")):]
    best = None
    for count in range(1, most + 1):
        need = count - len(head)
        if not 1 <= need <= len(words):
            continue
        limit = STILL_WIDTH if count <= 2 else ROLLING_WIDTH
        for breaks in combinations(range(1, len(words)), need - 1):
            lines = head + lines_of(words, breaks)
            if any(width(line) > limit for line in lines):
                continue
            # Fewer lines first: rolling is for lines that need it.
            score = cost(lines, limit) + 40 * max(0, count - 2)
            if best is None or score < best[0]:
                best = (score, lines)
    return None if best is None else best[1]


# ---------------------------------------------------------------- reading QUESTIONS.md


def plain_ascii(text):
    return all(32 <= ord(letter) <= 126 for letter in text) and not any(c in text for c in '|"\\')


def read_source():
    """The decks in the file's order. Stops with the line at fault."""
    decks, current, in_forfeits = [], None, False
    for number, raw in enumerate(SOURCE.read_text().splitlines(), 1):
        line = raw.strip()
        where = f"QUESTIONS.md line {number}"
        if line.startswith("## "):
            mode, _, heat = line[3:].partition(":")
            mode, heat = mode.strip(), heat.strip()
            if mode not in MODES or heat not in HEATS:
                sys.exit(f"{where}: headings are '<mode>: <heat>', modes {MODES}, heats {HEATS}")
            current = Deck(MODES.index(mode), HEATS.index(heat))
            if any(d.title == current.title for d in decks):
                sys.exit(f"{where}: '{current.title}' comes twice")
            decks.append(current)
            in_forfeits = False
        elif line == FORFEITS and current is not None:
            in_forfeits = True
        elif line.startswith("> ") and current is not None:
            current.about = line[2:].strip()
        elif line.startswith("- ") and current is not None:
            text = " ".join(line[2:].split())
            if not plain_ascii(text):
                sys.exit(f"{where}: plain letters only, please ({text})")
            (current.forfeits if in_forfeits else current.cards).append(text)
    return sorted(decks, key=lambda d: (d.mode, d.heat))


def version(decks):
    """A number that changes with the lines: the bar's record of dealt cards is for one set of them."""
    value = 2166136261
    for deck in decks:
        for text in [*deck.cards, "#", *deck.forfeits]:
            for letter in f"{deck.title}|{text}":
                value = ((value ^ ord(letter)) * 16777619) & 0xFFFFFFFF
    return value % 1000000


# ---------------------------------------------------------------- checking and writing


def check(decks):
    """Every rule a line breaks, as text to print; and each deck's fitted cards and forfeits."""
    problems, seen, fitted = [], set(), {}
    if len(decks) != len(MODES) * len(HEATS):
        problems.append(f"every mode needs every heat: {len(decks)} decks found")
    for deck in decks:
        cards, forfeits = [], []
        fitted[deck.title] = (cards, forfeits)
        if not deck.about or width(deck.about) > ABOUT_WIDTH:
            problems.append(f"{deck.title}: needs a '> ' line under its heading, at most {ABOUT_WIDTH} px")
        if len(deck.cards) < MIN_CARDS:
            problems.append(f"{deck.title}: fewer than {MIN_CARDS} questions")
        if len(deck.forfeits) < MIN_FORFEITS:
            problems.append(f"{deck.title}: fewer than {MIN_FORFEITS} forfeits")
        for kind, texts, most, out in (("question", deck.cards, QUESTION_LINES, cards), ("forfeit", deck.forfeits, FORFEIT_LINES, forfeits)):
            for text in texts:
                if text.lower() in seen:
                    problems.append(f"{deck.title}: twice: {text}")
                seen.add(text.lower())
                if kind == "forfeit" and lead_of(text):
                    problems.append(f"{deck.title}: a forfeit has no lead: {text}")
                lines = fit(text, most)
                if lines is None:
                    problems.append(f"{deck.title}: {kind} too long for {most} lines: {text}")
                elif wrapped_lines(text, BACK_ROOM, BOLD) > BACK_LINES:
                    problems.append(f"{deck.title}: {kind} too long for the back display: {text}")
                else:
                    out.append(lines)
    return problems, fitted


def ts(text):
    return json.dumps(text)


def decks_module(decks, fitted):
    out = [
        "// Every question and forfeit, fitted to the display: made by tools/make_decks.py from QUESTIONS.md.",
        "// Do not edit by hand. A card is its lines with \"|\" between them.",
        "",
        "export interface Deck {",
        "  /** Its place in MODES and HEATS. */",
        "  readonly mode: number;",
        "  readonly heat: number;",
        "  /** The heat's colour in this mode, #RRGGBBAA. */",
        "  readonly color: string;",
        "  /** What kind of questions these are, for the back display. */",
        "  readonly about: string;",
        "  readonly cards: readonly string[];",
        "  readonly forfeits: readonly string[];",
        "}",
        "",
        f"export const MODES: readonly string[] = {json.dumps(MODES)};",
        f"export const HEATS: readonly string[] = {json.dumps(HEATS)};",
        "/** Openings that take the first line of a question to themselves, in the heat's colour. */",
        f"export const LEADS: readonly string[] = {json.dumps(LEADS)};",
        "",
        "/** Changes with the lines: what the bar remembers of dealt cards is for one set of them. */",
        f"export const VERSION = {version(decks)};",
        "",
        "/** One deck per mode and heat, in the order mode * HEATS.length + heat. */",
        "export const DECKS: readonly Deck[] = [",
    ]
    for deck in decks:
        cards, forfeits = fitted[deck.title]
        out += [
            "  {",
            f"    mode: {deck.mode},",
            f"    heat: {deck.heat},",
            f"    color: {ts(HEAT[deck.mode][deck.heat][0] + 'FF')},",
            f"    about: {ts(deck.about)},",
            "    cards: [",
            *(f"      {ts('|'.join(lines))}," for lines in cards),
            "    ],",
            "    forfeits: [",
            *(f"      {ts('|'.join(lines))}," for lines in forfeits),
            "    ],",
            "  },",
        ]
    out += ["];", ""]
    return "\n".join(out)


def widths_module():
    out = [
        "// The fonts' letter widths: made by tools/make_decks.py from busy-lib's font maps. Do not edit by hand.",
        "// One character per code from 32 to 126; its char code less 48 is how far that letter moves the pen.",
        "",
    ]
    for name, widths in (("SMALL", SMALL), ("NORMAL", NORMAL), ("BOLD", BOLD), ("TINY", TINY)):
        out.append(f'export const {name} = "{"".join(chr(48 + widths[chr(c)]) for c in range(32, 127))}";')
    return "\n".join(out) + "\n"


def show(decks, fitted):
    for deck in decks:
        cards, forfeits = fitted[deck.title]
        for label, group in (("", cards), (" forfeit", forfeits)):
            for lines in group:
                print(f"[{deck.title}{label}]")
                for line in lines:
                    print(f"    {line:<24}{width(line):>3}")


def main():
    decks = read_source()
    problems, fitted = check(decks)
    if problems:
        sys.exit("Not written:\n  " + "\n  ".join(problems))
    if "--show" in sys.argv:
        show(decks, fitted)
    DECKS_OUT.write_text(decks_module(decks, fitted))
    WIDTHS_OUT.write_text(widths_module())
    for deck in decks:
        cards, _ = fitted[deck.title]
        rolling = sum(len(lines) > 2 for lines in cards)
        print(f"  {deck.title}: {len(deck.cards)} questions ({rolling} roll), {len(deck.forfeits)} forfeits")
    print(f"  wrote {DECKS_OUT.relative_to(APP)} and {WIDTHS_OUT.relative_to(APP)}")


if __name__ == "__main__":
    main()
