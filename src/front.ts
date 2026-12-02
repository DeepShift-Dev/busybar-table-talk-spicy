// What the front display (72x16) shows, as lists of elements; screen.ts sends them. Fire and neon on black: the
// heat's colour leads, questions are a warm white, the fuse (when it is on) burns along the top row (which the small
// font leaves free), and anything that moves smoothly is an animation the bar's firmware plays by itself.
import { buttonLine } from "./buttons.ts";
import { HOT } from "./dial.ts";
import { textWidth } from "./fonts.ts";
import { FUSE_PX, type FuseState } from "./fuse.ts";
import type { Element } from "./screen.ts";

export const WHITE = "#FFFFFFFF";
export const GOLD = "#FFD040FF";
export const RED = "#FF3040FF";
/** A question's own colour: warm white, easy to read at a glance. */
const WARM = "#FFEEDDFF";
const SOFT = "#FFFFFFB0";
const UNLIT = "#FFFFFF30";
const FUSE_COLOR = "#B04A10FF";

type Font = "small" | "bold";

const WIDTH = 72;
const HEIGHT = 16;
const MARGIN = 1;
/** Text beside a 12x14 icon starts here. */
const TEXT_X = 15;
// The two lines of the small font: capitals on rows 1 to 5 and 9 to 13, tails below; row 0 stays free for the fuse.
const LINE_1 = -1;
const LINE_2 = 7;
/**
 * The bold font as the upper line, above a small one: capitals on rows 1 to 7, a free row, then the small line's
 * capitals on 9 to 13. The bold font's tails would reach the small line, so a word with one is not set in bold.
 */
const BOLD_TOP = -1;
/** Letters whose tails hang below the line. */
const TAILS = /[gjpqy]/;
/** Room for a title beside an icon, short of the right margin. */
export const TITLE_ROOM = WIDTH - MARGIN - TEXT_X;
/** The height of a line of the small font. */
export const LINE_STEP = LINE_2 - LINE_1;

/** Where a question's or forfeit's lines sit: the first line's y, and how far apart the lines are. */
export interface Layout {
  readonly top: number;
  readonly step: number;
}
/** With nothing over the text: capitals on rows 1 to 5 and 9 to 13. */
const OPEN: Layout = { top: LINE_1, step: LINE_STEP };
/**
 * Under the fuse (row 0): a row lower and a row closer, so row 1 stays free between the fuse and the text. Capitals on
 * rows 2 to 6 and 9 to 13; the first line's tails (7 and 8) end above the second line's capitals, and the second line's
 * tails still end on the bottom row (15).
 */
const FUSED: Layout = { top: 0, step: 7 };
/** The rows a rolling text's bar runs over: inside the margins, and a row clear of the fuse when it burns. */
const TRACK_TOP = { open: MARGIN, fused: 2 };

export function layout(fused: boolean): Layout {
  return fused ? FUSED : OPEN;
}

/** The fuse and its spark are drawn over anything under them. */
const FUSE_Z = 2;
/** The spark's tip is its last column; the embers trail behind it, over the burnt fuse. */
const SPARK_TIP = 5;

function text(id: string, value: string, font: Font, color: string, x: number, y: number): Element {
  return { id, type: "text", text: value, font, color, x, y, align: "top_left" };
}

/** A looping animation, 12x14 unless drawn otherwise, at the left. */
function icon(name: string, x = MARGIN, y = MARGIN, loop = true): Element {
  return { id: "icon", type: "animation", path: `animations/${name}.anim`, loop, section: "default", x, y, align: "top_left" };
}

/** The Hot icon settling, played once: its last frame, low embers, stays on the display. */
function settled(name: string): Element {
  return icon(`${name}_rest`, MARGIN, MARGIN, false);
}

/** An animation of the whole display, played once. Ids take turns so that each play starts at its first frame. */
function scene(name: string, turn: number): Element {
  return { id: `scene${turn % 2}`, type: "animation", path: `animations/${name}.anim`, loop: false, section: "default", x: 0, y: 0, align: "top_left" };
}

function bar(id: string, x: number, y: number, width: number, height: number, color: string, z = 0): Element {
  return { id, type: "rectangle", x, y, width, height, fill: "solid", fill_colors: [color], border_width: 0, align: "top_left", z_index: z };
}

/** A title in bold beside an icon, with a small line under it. */
function titled(iconName: string, title: string, color: string, note: string): Element[] {
  return [icon(iconName), text("t0", title, "bold", color, TEXT_X, BOLD_TOP), text("t1", note, "small", SOFT, TEXT_X, LINE_2)];
}

// ---------------------------------------------------------------- the heat dial

/** The meter at the right: three bars that rise with the heat, lit up to the heat the dial is on. */
const METER = [
  { x: 63, height: 4 },
  { x: 66, height: 7 },
  { x: 69, height: 10 },
];

/** The dial's icon for a mode and heat: a chilli (Party) or a heart (Date Night), on fire as the heat rises. */
function heatIcon(mode: number, heat: number): string {
  return `heat_${mode}${heat}`;
}

/**
 * The dial: the mode's animated icon at this heat, the heat's name in its colour, the mode, and the meter. `push` is a
 * turn past Mild (-1) or Hot (1): the heat's name nudges a pixel that way against the stop, then comes back. `rest`:
 * the dial was left alone, and at Hot the blaze dies down to embers and stays still until the next press or turn.
 */
export function dialFront(mode: number, heat: number, heatName: string, modeName: string, color: string, push = 0, rest = false): Element[] {
  const name = heatIcon(mode, heat);
  return [
    rest && heat === HOT ? settled(name) : icon(name),
    text("t0", heatName, "bold", color, TEXT_X + push, BOLD_TOP),
    text("t1", modeName, "small", SOFT, TEXT_X, LINE_2),
    ...METER.map((m, i) => bar(`m${i}`, m.x, HEIGHT - MARGIN - m.height, 2, m.height, i <= heat ? color : UNLIT)),
  ];
}

// ---------------------------------------------------------------- a question or a forfeit, and the fuse

/**
 * Lines of text, two in view: one or two stand still; more move up two lines at a time, moved up by `offset` pixels,
 * with a thin bar at the right showing how far through them the display is. The bar keeps the 1 px margin and the
 * text a free column before it (tools/make_decks.py fits rolling text in 68 px). A turn past the top or the bottom
 * moves the text a pixel past its end for a moment (`offset` -1 below the top, one more than the bottom). Under a
 * burning fuse the lines sit a row lower and the bar starts a row lower, and a line is drawn only while its letters
 * are on row 2 or below: gliding up, the top line goes rather than slide through the free row, and coming back down it
 * appears in its place. Only a turn past the bottom nudges the top line into that row, for a moment.
 */
function rolled(lines: readonly string[], colors: readonly string[], offset: number, barColor: string, fused = false): Element[] {
  if (lines.length === 1) return [text("q0", lines[0], "small", colors[0], MARGIN, LINE_1 + LINE_STEP / 2 - offset)];
  const { top: first, step } = layout(fused);
  // A small line's letters run from 2 rows below its y (capitals) to 8 (tails). Lines out of view are left out; the
  // ones on their way in or out are drawn and the display cuts them off, but under the fuse none starts above row 2.
  const highest = !fused ? -8 : offset > maxOffset(lines.length, true) ? first - 1 : first;
  const frame: Element[] = [];
  lines.forEach((line, i) => {
    const y = first + i * step - offset;
    if (y >= highest && y + 2 < HEIGHT) frame.push(text(`q${i}`, line, "small", colors[i], MARGIN, y));
  });
  if (lines.length > 2) {
    const trackTop = fused ? TRACK_TOP.fused : TRACK_TOP.open;
    const track = HEIGHT - MARGIN - trackTop;
    const height = Math.round((track * 2) / lines.length);
    // Kept on its track, also while a turn past an end nudges the text.
    const top = Math.max(trackTop, Math.min(HEIGHT - MARGIN - height, trackTop + Math.round((offset / (lines.length * step)) * track)));
    frame.push(bar("roll", WIDTH - MARGIN - 1, top, 1, height, barColor));
  }
  return frame;
}

/** How far a text of `lines` can roll up: none when it fits, a line for each line past the second. */
export function maxOffset(lines: number, fused = false): number {
  return Math.max(0, lines - 2) * layout(fused).step;
}

/** How far a long text moves at a time: two lines, a fresh pair (or, at the end, as far as the last line). */
export function pageStep(fused = false): number {
  return 2 * layout(fused).step;
}

/** The fuse along the top row, burning from the left toward the right end, with a spark at its burning end. */
function fuseOf(fuse: FuseState, heatColor: string): Element[] {
  if (fuse.left <= 0) return [];
  const start = WIDTH - Math.min(FUSE_PX, fuse.left);
  return [
    bar("fuse", start, 0, WIDTH - start, 1, fuse.warning ? heatColor : FUSE_COLOR, FUSE_Z),
    {
      id: "spark",
      type: "animation",
      path: `animations/${fuse.warning ? "spark_hot" : "spark"}.anim`,
      loop: true,
      section: "default",
      x: start - SPARK_TIP,
      y: 0,
      align: "top_left",
      z_index: FUSE_Z + 1,
    },
  ];
}

/**
 * A question with its fuse (none when the fuse is off). A lead ("Would you rather", "Confess:") has the first line
 * to itself, in the heat's colour: the eye goes to what is new.
 */
export function questionFront(card: string, isLead: boolean, color: string, offset: number, fuse: FuseState | null): Element[] {
  const lines = card.split("|");
  const colors = lines.map((_line, i) => (i === 0 && isLead ? color : WARM));
  return [...rolled(lines, colors, offset, color, fuse !== null), ...(fuse === null ? [] : fuseOf(fuse, color))];
}

/** Rolling text is fitted in this many pixels, leaving a free column before the bar (tools/make_decks.py). */
const ROLLING_WIDTH = 68;

/** The line over a forfeit, saying whose it is; just "Forfeit:" when a wide name would not fit (the back names them). */
export function forfeitHeader(player: string): string {
  const named = `Forfeit, ${player}:`;
  return player === "" || textWidth(named, "small") > ROLLING_WIDTH ? "Forfeit:" : named;
}

/** A forfeit, under a line that says whose it is. */
export function forfeitFront(card: string, player: string, offset: number): Element[] {
  const lines = [forfeitHeader(player), ...card.split("|")];
  return rolled(lines, lines.map((_line, i) => (i === 0 ? RED : WARM)), offset, RED);
}

// ---------------------------------------------------------------- turns and moments

/** Whether a word can be the bold title beside an icon: it fits, and no tail of it reaches the line below. */
export function fitsAsTitle(word: string): boolean {
  return textWidth(word, "bold") <= TITLE_ROOM && !TAILS.test(word);
}

/** With no names set, the card before each question says just this, in large letters with no line under it. */
export const YOUR_TURN = "Your turn";
/** A bold line on its own, its capitals on rows 4 to 10 and its tails on 11 and 12: centred beside the flame. */
const BOLD_ALONE = 2;

/** The turn card's picture: a tall flame in Party, a heart in flames in Date Night. */
function turnIcon(mode: number): string {
  return mode === 1 ? "flame_heart" : "flame";
}

/**
 * Before each question, whose turn it is: the name in large letters beside the mode's flame, or small ones when it is
 * too wide or has a tail; with no names set, "Your turn" alone.
 */
export function turnFront(name: string, mode = 0): Element[] {
  const picture = turnIcon(mode);
  if (name === "") return [icon(picture), text("t0", YOUR_TURN, "bold", GOLD, TEXT_X, BOLD_ALONE)];
  if (fitsAsTitle(name)) return titled(picture, name, GOLD, "your turn");
  return [icon(picture), text("t0", name, "small", GOLD, TEXT_X, LINE_1), text("t1", "your turn", "small", SOFT, TEXT_X, LINE_2)];
}

/** Before each question, a flicker of flame across the display, in the mode's colours, taller with the heat. */
export function dealFront(mode: number, heat: number, deals: number): Element[] {
  return [scene(`flicker_${mode}${heat}`, deals)];
}

/** The fuse reached the end: a blast, then FORFEIT stamped over it. */
export function boomFront(mode: number, turn: number): Element[] {
  return [scene(`boom_${mode}`, turn)];
}

/** A pass: FORFEIT stamped. */
export function stampFront(mode: number, turn: number): Element[] {
  return [scene(`stamp_${mode}`, turn)];
}

/** A word shown for a moment: an icon with a title and a note. */
export interface Toast {
  readonly icon: string;
  readonly title: string;
  readonly note: string;
  readonly color: string;
}

export function toastFront(toast: Toast): Element[] {
  return titled(toast.icon, toast.title, toast.color, toast.note);
}

/** A deck was used up and starts over. */
export function reshuffled(mode: number, heat: number, color: string): Toast {
  return { icon: heatIcon(mode, heat), title: "Shuffled", note: "every one dealt", color };
}

// ---------------------------------------------------------------- the first launch

/** Before anything else: the game is for adults, and the table says so. */
export function gateFront(): Element[] {
  return [icon("adult"), text("t0", "Adults only", "small", RED, TEXT_X, LINE_1), ...buttonLine("t1", "Start: all 18+", WHITE, TEXT_X, LINE_2)];
}

/** A hint card: a picture of a control, the control (its name in button blue), and what it does. */
export interface Hint {
  readonly picture: string;
  readonly control: string;
  readonly effect: string;
}

/** Shown after the adults-only card: the dial's controls. */
export const LAUNCH_HINTS: readonly Hint[] = [
  { picture: "hint_wheel", control: "Turn wheel", effect: "heat up or down" },
  { picture: "hint_start", control: "Press Start", effect: "deal a question" },
  { picture: "hint_ok", control: "Press OK", effect: "Party or Date" },
];

/** Shown before the first question ever: the question's controls. */
export const ROUND_HINTS: readonly Hint[] = [
  { picture: "hint_start", control: "Press Start", effect: "next question" },
  { picture: "hint_ok", control: "Press OK", effect: "pass: forfeit" },
  { picture: "hint_back", control: "Press Back", effect: "to the dial" },
];

export function hintFront(hint: Hint): Element[] {
  return [icon(hint.picture), ...buttonLine("h0", hint.control, WHITE, TEXT_X, LINE_1), text("h1", hint.effect, "small", SOFT, TEXT_X, LINE_2)];
}
