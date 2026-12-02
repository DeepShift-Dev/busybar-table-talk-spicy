#!/usr/bin/env python3
"""
Makes Table Talk Spicy's sounds: every .snd under src/sounds.

    python3 tools/make_sounds.py
    python3 tools/make_sounds.py --candidates   (only the party candidates, into sound-candidates/)

A .snd file is plain sound samples with no header: 16-bit, little-endian, one channel, 44100 a second (what the
BUSY Bar firmware's own converter writes). Every sound here is computed outright from tones and noise; nothing else
is needed, and the same file comes out every time (the noise is seeded).

    flare     a soft whoosh of flame, for the flicker before each question
    tick      one dry tick for each of the fuse's last five seconds
    boom      the fuse reaches the end: a thump and a rushing blast, then the forfeit stamp lands
    stamp     FORFEIT stamped after a pass: a thud and two falling notes
    heat0-2   one click of the heat dial: a blip that climbs, with a warmer chord above it at each heat
    party     OK switches to Party: two quick rising notes
    date      OK switches to Date Night: two soft falling notes
    shuffle   a deck was used up and starts over: a soft riffle of cards, then a clear note
    stop      a turn past Mild or Hot: a soft low note that falls, the dial's stop

No sound has sharp pops of raw noise in it any more (Nov 29): they read as the speaker crackling. Every noise goes
through two low-passes, so it is a rush of air with no hard edge, and every sound starts and ends at silence.

Levels follow the house ranges of .tools/sound_levels.py ("loud": the highest RMS over any 100 ms, in dBFS). The cues
(the flare, the heat blips, the mode chimes, the stamp, the shuffle) sit between -16 and -14; the fuse's ticks and the
dial's stop are soft (-24 to -17); the boom is the one alarm-loud sound, for the fuse running out. Sounds given a level
in LEVELS are scaled to it; no peak goes above -1.2 dBFS.

Every sound's length in ms is printed with its level, and written to src/sound-lengths.ts for src/sound.ts.

--candidates writes three possible replacements for the party chime to sound-candidates/ (outside src, so the build
never packs them), each in the cue range and in the same key as the date chime: A a short brass fanfare, B a pop and a
sparkle, C a bouncing run on a wooden bar. The app's own party.snd is left as it is.
"""

import math
import random
import struct
import sys
from pathlib import Path

RATE = 44100
APP = Path(__file__).resolve().parent.parent
OUT = APP / "src/sounds"
# The highest sample, as a fraction of full scale: -1.2 dBFS keeps every peak below the house limit of -1.
PEAK = 10 ** (-1.2 / 20)


def samples_for(seconds):
    return int(RATE * seconds)


def tone(hz, seconds, volume=0.5, slide_to=None, square=0.0):
    """A tone with a soft start and end. slide_to glides the pitch; square adds a buzzy edge."""
    count = samples_for(seconds)
    fade_in, fade_out = samples_for(0.004), samples_for(0.03)
    out, phase = [], 0.0
    for i in range(count):
        f = hz if slide_to is None else hz + (slide_to - hz) * i / count
        phase += 2 * math.pi * f / RATE
        envelope = min(1.0, i / fade_in, (count - i) / fade_out)
        wave = math.sin(phase) + 0.25 * math.sin(2 * phase)
        if square:
            wave = (1 - square) * wave + square * (1.0 if math.sin(phase) >= 0 else -1.0)
        out.append(volume * envelope * wave / 1.25)
    return out


def ring(hz, seconds, volume=0.5):
    """A struck note that dies away, like a small bell."""
    count = samples_for(seconds)
    fade_in = samples_for(0.002)
    return [
        volume * min(1.0, i / fade_in) * math.exp(-4.5 * i / count)
        * (math.sin(2 * math.pi * hz * i / RATE) + 0.3 * math.sin(2 * math.pi * hz * 2.01 * i / RATE)) / 1.3
        for i in range(count)
    ]


def noise(seconds, volume, seed, smooth=0.5, shape=lambda t: 1.0):
    """Noise through a simple low-pass (higher smooth, darker sound), shaped by shape(t) for t from 0 to 1."""
    rand = random.Random(seed)
    count = samples_for(seconds)
    out, last = [], 0.0
    for i in range(count):
        last = smooth * last + (1 - smooth) * rand.uniform(-1, 1)
        out.append(volume * shape(i / count) * last)
    return out


def warm(seconds, volume, seed, smooth=0.85, shape=lambda t: 1.0):
    """Noise through two low-passes, one after the other: a soft rush of air with no sharp edge in it (higher smooth,
    darker). Raw noise or a pop with no ramp sounds like the speaker crackling."""
    rand = random.Random(seed)
    count = samples_for(seconds)
    out, first, second = [], 0.0, 0.0
    for i in range(count):
        first = smooth * first + (1 - smooth) * rand.uniform(-1, 1)
        second = smooth * second + (1 - smooth) * first
        out.append(volume * shape(i / count) * second)
    return out


def edges(samples, fade_in=0.0015, fade_out=0.006):
    """The sound eased in from silence and out to it, over a few ms, so that it never starts or ends with a click."""
    count = len(samples)
    rise, fall = max(1, samples_for(fade_in)), max(1, samples_for(fade_out))
    out = list(samples)
    for i in range(min(rise, count)):
        out[i] *= 0.5 - 0.5 * math.cos(math.pi * i / rise)
    for i in range(min(fall, count)):
        out[count - 1 - i] *= 0.5 - 0.5 * math.cos(math.pi * i / fall)
    return out


def thump(seconds, volume, start_hz=120.0, end_hz=40.0):
    """A low drum: a sine that drops in pitch and dies away."""
    count = samples_for(seconds)
    out, phase = [], 0.0
    for i in range(count):
        t = i / count
        phase += 2 * math.pi * (start_hz + (end_hz - start_hz) * t) / RATE
        out.append(volume * math.exp(-5.0 * t) * math.sin(phase))
    return out


def at(parts):
    """Lays sounds on a timeline: parts are (start in seconds, samples)."""
    length = max(samples_for(start) + len(samples) for start, samples in parts)
    out = [0.0] * length
    for start, samples in parts:
        offset = samples_for(start)
        for i, value in enumerate(samples):
            out[offset + i] += value
    return out


def swell(t):
    return math.sin(math.pi * t) ** 2


def fade(t):
    return math.exp(-4.0 * t)


# The flicker before each question (tools/make_art.py) lasts 0.52 s: flames swell across the display and die down. A low
# rush of flame, and an airier one over it a moment later.
FLARE = at([
    (0.00, warm(0.48, 1.0, seed=2, smooth=0.88, shape=swell)),
    (0.04, warm(0.40, 0.45, seed=3, smooth=0.62, shape=swell)),
])


def blast(t):
    """Up in 10 ms, then dying away: a rush of air from an explosion."""
    return min(1.0, t / 0.01) * fade(t)


# The blast at the start of the boom animation; FORFEIT starts landing at 0.56 s.
BOOM = at([
    (0.00, thump(0.70, 0.75, 110.0, 32.0)),
    (0.00, warm(0.90, 1.6, seed=4, smooth=0.78, shape=blast)),
    (0.00, warm(0.70, 1.2, seed=5, smooth=0.95, shape=blast)),
    (0.56, thump(0.22, 0.55, 160.0, 70.0)),
    (0.60, ring(392.0, 0.18, 0.35)),
    (0.74, ring(293.7, 0.40, 0.38)),
])

STAMP = at([(0.0, thump(0.22, 0.55, 160.0, 70.0)), (0.04, ring(392.0, 0.18, 0.35)), (0.18, ring(293.7, 0.40, 0.38))])


def heat_blip(level):
    """Hotter, higher, and a warmer chord: the blip alone at Mild, a fifth over it at Medium, a fifth and the octave
    at Hot. Each heat lasts a little longer, as before."""
    hz = (523.3, 698.5, 932.3)[level]
    parts = [(0.0, tone(hz, 0.09, 0.38, slide_to=hz * 1.12))]
    if level == 0:
        parts.append((0.02, ring(hz * 2, 0.10, 0.06)))
    if level >= 1:
        parts.append((0.04, ring(hz * 1.5, 0.13, 0.16)))
    if level == 2:
        parts.append((0.08, ring(hz * 2, 0.14, 0.14)))
    return at(parts)


def riffle():
    """Cards riffled: a quick run of soft flicks, each a little puff of warm noise, slowing and fading."""
    parts, start = [], 0.0
    for k in range(12):
        parts.append((start, warm(0.026, 1.0 - 0.05 * k, seed=30 + k, smooth=0.8, shape=swell)))
        start += 0.024 + 0.002 * k
    return at(parts)


def loudness(samples):
    """The highest RMS over any 100 ms (the whole sound when shorter), in dBFS: as .tools/sound_levels.py measures it."""
    window = samples_for(0.1)
    squares = [v * v for v in samples]
    if len(squares) <= window:
        best = sum(squares) / len(squares)
    else:
        run = sum(squares[:window])
        best = run
        for i in range(window, len(squares)):
            run += squares[i] - squares[i - window]
            best = max(best, run)
        best /= window
    return 20 * math.log10(math.sqrt(best))


def level(samples, loud_db):
    """The sound scaled so its loudness is loud_db."""
    gain = 10 ** ((loud_db - loudness(samples)) / 20)
    return [v * gain for v in samples]


# Target loudness in dBFS. The cues sit together, within about 3 dB of the heat blips (-14.8) and the stamp (-14.0); the
# flare plays before every question, so it takes the quiet end of the cue range. The stop is soft, beside the ticks.
# Every level is the one each sound had before its pops came out (Nov 29), so each kept its loudness, but the boom,
# which the peak limit holds about 0.7 dB under its mark (still in the alarm range).
LEVELS = {
    "flare": -15.5,
    "tick": -18.6,
    "boom": -9.0,
    "stamp": -14.0,
    "heat0": -14.8,
    "heat1": -14.8,
    "heat2": -14.8,
    "party": -14.5,
    "date": -14.5,
    "shuffle": -14.5,
    "stop": -20.0,
}

SOUNDS = {
    "flare": FLARE,
    "tick": at([(0.0, warm(0.012, 1.0, seed=8, smooth=0.55, shape=fade)), (0.0, tone(1760.0, 0.035, 0.30))]),
    "boom": BOOM,
    "stamp": STAMP,
    "heat0": heat_blip(0),
    "heat1": heat_blip(1),
    "heat2": heat_blip(2),
    "party": at([(0.0, ring(659.3, 0.10, 0.35)), (0.08, ring(987.8, 0.22, 0.38))]),
    "date": at([(0.0, ring(987.8, 0.12, 0.30)), (0.10, ring(739.99, 0.32, 0.32))]),
    "shuffle": at([(0.0, riffle()), (0.40, ring(587.3, 0.20, 0.45))]),
    # Lower than the mildest blip (523 Hz) and falling where the blips climb: the dial will not turn further.
    "stop": tone(293.7, 0.09, 0.3, slide_to=246.9),
}
# The party chime, the date chime and the stop never crackled: those three are left exactly as they were. Every other sound eases in and out of silence (the tick in a third of a ms, so
# that it stays a tick).
UNTOUCHED = {"party", "date", "stop"}
SOUNDS = {
    name: samples if name in UNTOUCHED else edges(samples, fade_in=0.0003 if name == "tick" else 0.0015)
    for name, samples in SOUNDS.items()
}
SOUNDS = {name: level(samples, LEVELS[name]) if name in LEVELS else samples for name, samples in SOUNDS.items()}


def capped(samples):
    """The sound turned down, if it must be, so that no peak goes above PEAK."""
    peak = max(1e-9, max(abs(s) for s in samples))
    scale = min(1.0, PEAK / peak)
    return [s * scale for s in samples]


def pcm(samples):
    return b"".join(struct.pack("<h", int(max(-1.0, min(1.0, s)) * 32767)) for s in samples)


# ---------------------------------------------------------------- party candidates (--candidates)
#
# Party plays when OK on the heat dial switches the game to Party (from Date Night). It answers the date chime, two soft
# falling bell notes from B5, so each candidate is in E major and ends on or near B, and each is clearly unlike the
# other two: a different instrument, a different shape.


def brass(hz, seconds, volume=0.5, release=0.025, vibrato=0.0):
    """A brassy note: bright harmonics that open up as it starts, a lip that lifts into the pitch, an even hold."""
    count = samples_for(seconds)
    fade_in, fade_out = samples_for(0.006), samples_for(release)
    lift, opens = samples_for(0.018), samples_for(0.03)
    out, phase = [], 0.0
    for i in range(count):
        t = i / RATE
        bend = 1.0 - 0.03 * max(0.0, 1 - i / lift)
        wobble = 1.0 + vibrato * math.sin(2 * math.pi * 6.0 * t) * min(1.0, t / 0.08)
        phase += 2 * math.pi * hz * bend * wobble / RATE
        bright = min(1.0, 0.35 + 0.65 * i / opens)
        wave = sum(bright ** (n - 1) * math.sin(n * phase) / n for n in range(1, 7))
        out.append(volume * min(1.0, i / fade_in, (count - i) / fade_out) * wave / 1.6)
    return out


def pop(seconds, volume, start_hz, end_hz):
    """A cork or a bubble popping: a short note whose pitch shoots up as it dies."""
    count = samples_for(seconds)
    fade_in = samples_for(0.001)
    out, phase = [], 0.0
    for i in range(count):
        t = i / count
        phase += 2 * math.pi * start_hz * (end_hz / start_hz) ** t / RATE
        out.append(volume * min(1.0, i / fade_in) * math.exp(-3.5 * t) * math.sin(phase))
    return out


def glint(hz, seconds, volume):
    """A tiny glassy ping: a pure note with a glockenspiel's high overtone, gone quickly."""
    count = samples_for(seconds)
    fade_in, fade_out = samples_for(0.001), samples_for(0.01)
    return [
        volume * min(1.0, i / fade_in, (count - i) / fade_out) * math.exp(-6.0 * i / count)
        * (math.sin(2 * math.pi * hz * i / RATE) + 0.25 * math.exp(-12.0 * i / count) * math.sin(2 * math.pi * hz * 2.76 * i / RATE))
        / 1.25
        for i in range(count)
    ]


def mallet(hz, seconds, volume):
    """A wooden bar struck with a soft mallet: a round note, with the bar's bright overtone, two octaves up, gone at once."""
    count = samples_for(seconds)
    fade_in, fade_out = samples_for(0.0015), samples_for(0.01)
    out = []
    for i in range(count):
        t = i / RATE
        body = math.exp(-t / (seconds * 0.3)) * math.sin(2 * math.pi * hz * t)
        knock = 0.5 * math.exp(-t / 0.012) * math.sin(2 * math.pi * hz * 4.0 * t)
        out.append(volume * min(1.0, i / fade_in, (count - i) / fade_out) * (body + knock) / 1.5)
    return out


E5, G_SHARP5, B5, E6 = 659.3, 830.6, 987.8, 1318.5
G_SHARP6, B6, E7 = 1661.2, 1975.5, 2637.0

CANDIDATES = {
    # A: a herald's call, "ta-ta-taaa": two short brass notes and a held one, rising E, G sharp, B.
    "party-a": at([
        (0.000, brass(E5, 0.085, 0.42)),
        (0.090, brass(G_SHARP5, 0.085, 0.42)),
        (0.180, brass(B5, 0.20, 0.46, release=0.06, vibrato=0.006)),
    ]),
    # B: a cork pops, and glitter falls out of it: four glassy pings, high and quick, each a little softer. The pop is
    # held back against the pings: a sharp pop would reach the peak limit before the sound reached the cue range.
    "party-b": at([
        (0.000, noise(0.006, 0.20, seed=20, smooth=0.2, shape=lambda t: min(1.0, t / 0.08) * fade(t))),
        (0.000, pop(0.035, 0.45, 380.0, 1500.0)),
        (0.045, glint(G_SHARP6, 0.16, 0.26)),
        (0.085, glint(E7, 0.16, 0.23)),
        (0.120, glint(B6, 0.16, 0.20)),
        (0.155, glint(E7, 0.16, 0.17)),
    ]),
    # C: a ball bouncing up a marimba: E, B, G sharp, high E, each bounce coming a little sooner.
    "party-c": at([
        (0.000, mallet(E5, 0.16, 0.45)),
        (0.085, mallet(B5, 0.16, 0.45)),
        (0.155, mallet(G_SHARP5, 0.16, 0.45)),
        (0.210, mallet(E6, 0.18, 0.50)),
    ]),
}
# The pop and sparkle sits half a decibel lower: its pings are in the range the ear hears loudest.
CANDIDATE_LEVELS = {"party-a": -14.5, "party-b": -15.0, "party-c": -14.5}


def make_candidates():
    """Writes the party candidates to sound-candidates/ (outside src, so the build never packs them)."""
    folder = APP / "sound-candidates"
    folder.mkdir(exist_ok=True)
    for name, samples in CANDIDATES.items():
        samples = capped(level(samples, CANDIDATE_LEVELS[name]))
        (folder / f"{name}.snd").write_bytes(pcm(samples))
        peak = 20 * math.log10(max(abs(s) for s in samples))
        print(f"  sound-candidates/{name}.snd: {round(1000 * len(samples) / RATE)} ms, loud {loudness(samples):.1f}, peak {peak:.1f} dBFS")


LENGTHS_OUT = APP / "src/sound-lengths.ts"


def main():
    if "--candidates" in sys.argv[1:]:
        make_candidates()
        return
    OUT.mkdir(parents=True, exist_ok=True)
    lengths = {}
    for name, samples in SOUNDS.items():
        samples = capped(samples)
        (OUT / f"{name}.snd").write_bytes(pcm(samples))
        peak = 20 * math.log10(max(abs(s) for s in samples))
        lengths[name] = round(1000 * len(samples) / RATE)
        print(f"  {name}: {lengths[name]} ms, loud {loudness(samples):.1f}, peak {peak:.1f} dBFS")
    # src/sound.ts plays each sound knowing how long it lasts: written here, so it never drifts from the sounds.
    rows = [f"  {name}: {ms}," for name, ms in lengths.items()]
    LENGTHS_OUT.write_text(
        "// How long each sound lasts, in ms: written by tools/make_sounds.py with the sounds. Do not edit by hand.\n"
        "export const SOUND_MS = {\n" + "\n".join(rows) + "\n} as const;\n"
    )
    print(f"  {LENGTHS_OUT.relative_to(APP)}")


if __name__ == "__main__":
    main()
