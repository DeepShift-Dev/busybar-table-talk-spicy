# Table Talk Spicy

**Adults only (18+).** Table Talk Spicy turns your BUSY Bar into a party game for grown-ups. Turn up the heat and deal
questions round the table, one after another, or pass on one and take a forfeit.

![A Party question, a Date Night question, the heat dial at Mild and at Hot in Party and at Medium in Date Night, the "Your turn" card in Party and in Date Night, the flicker before a question, a question under the fuse, a forfeit, and the adults-only card](media/table-talk-spicy.png)

- **Two modes:** **Party**, for game night with friends (hot takes to defend, confessions, cheeky would-you-rathers,
  admissions), and **Date Night**, for couples (flirty, then closer, then steamy).
- **A heat dial:** turn the wheel from **Mild** to **Medium** to **Hot**, and the questions follow. It stops at each
  end like a stove knob: a turn past Mild or Hot nudges the heat's name a pixel and back, with a soft low note. The
  game opens on Party, Mild.
- **One question after another:** Start/Pause shows whose turn it is (just "Your turn" when no names are set) beside
  a flame, or a heart in flames in Date Night, then a flicker of flame, then the question. Answer it and press Start/Pause again: the next one comes straight away.
- **Forfeits:** pass on a question with OK and take a forfeit instead, a playful, harmless dare written for the game.
  The back display keeps tonight's tally, per player when you set names. It lasts the night, even if the app is closed
  and opened again, and starts over at 4 AM.
- **A fuse, if you want one:** switch it on in the settings and a fuse burns along the top of the display while each
  player answers; when it reaches the end, it blows up into a forfeit. It is off by default.
- **Every prompt can be passed:** Back on a question goes back to the dial with no forfeit (it is still that player's
  turn, so their next question is a new one), and OK swaps a forfeit for another.

212 questions and 64 forfeits, all written for this game: flirty at Mild, cheeky at Medium, steamy at Hot, never
explicit. Everything is built in:
no Wi-Fi, no account, nothing leaves the bar.

## Controls

| Control | On the heat dial | On a question | On a forfeit |
| --- | --- | --- | --- |
| Turn the wheel | heat: Mild, Medium, Hot | move a long question two lines | move a long forfeit two lines |
| Start/Pause | deal a question | answered: the next player's question | done: the next player's question |
| OK (press the wheel) | Party or Date Night | pass: take a forfeit | another forfeit |
| Back | leave | back to the dial: no forfeit, still their turn | back to the dial: still their turn |

Every control is a single press, and nothing is held: a press held a moment too long still counts, once.

- At an end the wheel stops: past Mild or Hot, or past the top or bottom of a question, what it moves nudges a pixel
  and back, with a soft low note.
- A press during a moment that covers the display (the "Your turn" card, the flicker, the blast, the stamp) ends it at
  once and shows what comes next. Nothing is dealt or passed unseen.
- A forfeit left alone for two minutes goes back to the dial. At Hot, a dial left alone for 30 seconds lets its
  flames die down to embers and stays still until the next press or turn.

Every launch opens on an adults-only card that asks whether everyone playing is 18 or older: Start/Pause confirms,
Back leaves, and nothing else gets past it. The answer is never saved, so the card asks again at the next launch. The
first launch then shows one card per control, the control's name in blue (as on the 18+ card's "Start"). Each press
moves on one card, the cards also move on by themselves, and Back puts them away. The first question shows the question's
controls the same way. The back display always names what every control does, in two lines at the bottom
(`START: NEXT   OK: PASS` and `BACK: DIAL` on a question).

## Settings

| Setting | What it does | Default |
| --- | --- | --- |
| Fuse | off, or how long the fuse burns while a player answers: 30, 45, 60 or 90 seconds | off |
| Who's playing | names separated by commas, in turn order, typed in the bar's web page: each question names whose turn it is, and the tally is kept per player | empty |
| Sounds | the flicker, the dial's blips and notes, fuse ticks, the blast, chimes | on |
| Show tips | Once: the tips show the first time the app opens. Always: they show every time it opens | Once |

## How it is built

The app is TypeScript, built with `busy-cli` into a package the bar runs in its JavaScript engine. `src/main.ts` only
wires the parts together: what each control does, and when to draw. The rounds of the game live in `round.ts`, and what
covers the screen for a moment (a card, an animation) in `covers.ts`. The rules are pure functions with nothing of the
bar in them, tested on a computer; the modules that touch the bar sit around them.

| Module | Its one job |
| --- | --- |
| `main.ts` | the wiring: controls in, frames out; the dial and the first launch |
| `round.ts` | the rounds: whose turn, the deal, the fuse, a forfeit, the next question, tonight's tally, and the screens that settle when left alone |
| `covers.ts` | what covers the screen for a moment, and what comes after it when a press skips it; the tip cards, one per press |
| **Rules (pure, tested)** | |
| `controls.ts`, `input.ts` | the bar's key events as presses and turns; what each means on each screen |
| `dial.ts` | the heat dial, its stops, and the two modes |
| `dealer.ts`, `bag.ts` | dealing without repeats, starting a deck over; the dice |
| `fuse.ts` | the fuse: how much is left, its seconds, when it next changes, and its clock |
| `players.ts` | whose turn it is, tonight's tally, and which night (4 AM to 4 AM) it belongs to |
| `config.ts` | the settings, checked |
| `roll.ts` | a long question gliding up two lines at a time and back to the top |
| **Drawing** | |
| `frames.ts` | which screen the state calls for, front and back, and its help lines |
| `front.ts`, `back.ts` | every screen of each display as elements |
| `fonts.ts` | text widths and wrapping, for the back display and its help lines |
| `buttons.ts` | the controls' names in button blue wherever the front display says which control to use |
| `screen.ts` | one request to the display at a time, only what changed, and one draw swaps the screen; a frame the bar refuses goes again |
| **The bar** | |
| `shared/device.ts` | the five requests the game sends the bar (draw, clear, settings, play a sound, stop it), written small to save memory |
| `settings.ts` | reading the settings, at launch and every four seconds |
| `store.ts` | what is remembered between launches, tonight's game with it; checked when read; written at the first change, then at most every two seconds |
| `sound.ts`, `timer.ts`, `timing.ts` | sounds; one timer helper that never clears a timer that fired; how long each moment lasts |
| `decks.ts`, `widths.ts` | generated from `QUESTIONS.md` and the fonts (do not edit) |

Two things the bar cannot do shape the design. It cannot break lines, so `tools/make_decks.py` fits every question
to the 72x16 display once, at build time. And drawing from JavaScript is slow, so the smooth motion is in `.anim`
files the bar's firmware plays by itself: the flame (or the heart in flames) on the card before each question, the
flicker that follows it, the spark at the fuse's burning end, the blast and the stamp. The fuse itself is one rectangle
that loses a pixel every half second or so, a change small enough to draw at once; it wakes the app only when a pixel
or a second goes. While it burns, the question sits a row lower, so a free row stays between the fuse and the text and
the bar beside a long question.

Each change of screen is one draw request. A draw can add or replace elements but not remove them, so what goes away
rides in the same draw, moved off the display, and is cleared after: the bar never shows the old screen and the new one
together.

Firmware 1.5.1 refuses every draw and clear of an app while a BUSY or custom timer runs (409; the timer's own screen
holds the displays then). `screen.ts` keeps the newest frame and sends it again, after a clear and whole, every five
seconds until the bar takes it, and does not report those refusals as errors. A stand-in bar that refuses the same way
tests it (`tools/test_screen.ts`).

The game runs in the bar's default 128 KiB of memory. busy-lib's device client loads all 52 of the bar's API calls,
about 27 KiB of code held for the whole run, so `shared/device.ts` sends just the five requests the game makes, under
the library's method names, and the library is kept for its types (with the library's own client the heap peak was
145 KiB). The heap now peaks at about 110 KiB of the 128 KiB over a first launch and a long game with the fuse, on
firmware 1.5.1 and 1.4.1.

## Tests

```sh
npm test
```

It runs `tools/test_rules.ts`, `tools/test_round.ts` and `tools/test_screen.ts` with Node 24 (which runs TypeScript as
it is; nothing more to install): the controls on every screen, the heat dial, dealing without repeats, the fuse's
arithmetic, turns and the tally and the night it belongs to, the settings, rolling and the nudge at an end, that every
question and forfeit fits both displays with its margins, every screen's help lines, the flow of the game from one
question to the next (with mock timers), the Hot dial settling, the tip cards (each pictures its button, and its words
fit beside it, the button's name in blue), saving, that one draw swaps the screen, and that it recovers from refused
requests.

## Changing the questions

The questions and forfeits live in [QUESTIONS.md](QUESTIONS.md), by mode and heat, with the content line they keep.

```sh
npm install                   # once: the font metrics come from busy-lib
python3 tools/make_decks.py   # writes src/decks.ts and src/widths.ts; --show prints every line as it will look
```

If a line breaks a rule (too long for the front's four lines or the back's three, not plain ASCII, a repeat), the
tool names it and writes nothing.

Letter widths are measured from the BUSY Bar's built-in fonts (SIL Open Font License 1.1, based on Ark Pixel Font, © 2021 TakWolf, © 2024-2026 Flipper FZCO).

## Art, sounds and icon

Everything is drawn or computed by the app's own Python 3 scripts, from the colours in `tools/palette.py`. The tip
cards picture the bar's real buttons as they look from above: Start/Pause as its wide rounded plate, OK as the round
wheel, Back as a small round button. Each picture moves to show the action and rests on the same look as the author's
other apps: a white ring for a turn, a white centre for a press of OK, a grey plate for Start/Pause and a grey button
with a white arrow for Back (both lit and a pixel lower while pressed). The app icon is a chilli with a flame, drawn to BUSY's icon rules: on the front,
red, green and flame each in three tones lit from the top right; on the back, the same shape in one grey.

```sh
BUSY_FIRMWARE_SCRIPTS=<busybar-firmware>/scripts python3 tools/make_art.py   # src/animations/*.anim
python3 tools/make_sounds.py                                                 # src/sounds/*.snd
python3 tools/make_icon.py                                                   # the 8x8 and 11x11 app icons
```

`make_art.py` and `make_icon.py` need Pillow (`pip install pillow`). `make_art.py` packs the frames with the encoder
in the scripts folder of [busybar-firmware](https://github.com/busy-app/busybar-firmware). `make_sounds.py` needs
nothing: a `.snd` file is raw 16-bit PCM, computed outright.

## Building

```sh
npm install
npm run typecheck
npm test
npm run build         # dist/io.github.deepshift-dev.spicy.tgz
npm run app:install   # install it on a BUSY Bar connected over USB
npm run app:run
```

Emulator-tested on firmware 1.5.1 and 1.4.1 (BUSY Bar Emulator).

## Support

Questions, bugs and ideas are welcome: open an issue in this repository on GitHub
(https://github.com/DeepShift-Dev/busybar-table-talk-spicy/issues).

## Licence

MIT.
