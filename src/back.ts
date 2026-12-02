// What the back display (160x80, grey) shows: what the front cannot fit, for the other side of the table. The whole
// question at once in large letters, the fuse as a long bar with its seconds, whose turn it is, tonight's tally, and
// help lines naming what every control does on this screen, in the form every app of the set shares.
import { textWidth, wrap } from "./fonts.ts";
import { FUSE_PX, type FuseState } from "./fuse.ts";
import type { Element } from "./screen.ts";

const WHITE = "#FFFFFFFF";
const SOFT = "#FFFFFFB0";
const DIM = "#FFFFFF70";
const RULE = "#FFFFFF38";

type Font = "small" | "normal" | "bold";
type Align = "top_left" | "top_right" | "bottom_left";

// The right 12 px are the bar's own status bar. A header row, a rule, the body, a foot line and a help line.
const LEFT = 4;
const RIGHT = 144;
export const BACK_ROOM = RIGHT - LEFT;
const HEADER_Y = 3;
const RULE_Y = 14;
const ROWS = [17, 29, 41];
const SMALL_ROWS = [17, 31, 43];
const FUSE_Y = 56;
const FUSE_H = 3;
/** The fuse bar leaves room at its right for the seconds. */
const FUSE_ROOM = 112;
/** The foot line, in the small font: capitals on rows 58 to 62, tails to 64. */
const FOOT_Y = 56;
/**
 * The help lines, in the small font (BUSY's guidelines keep the tiny font off the back screen): all capitals, so no
 * tails; the last one's capitals on rows 73 to 77, the one above on 66 to 70, a row clear of the foot line's tails.
 * The bottom two rows stay free.
 */
const HELP_LAST_Y = 71;
const HELP_STEP = 7;
const HELP_FONT = "small";
/** Every screen's help fits in this many lines (the tests check it): more would reach the foot line. */
export const HELP_LINES = 2;
/** The dial's meter, at the right of its first rows: three bars, each 4 px taller than the last, standing on row 28. */
const METER_X = RIGHT - 26;
const METER_STEP = 10;
const METER_WIDTH = 6;
const METER_RISE = 4;
const METER_BASE = 28;
/** tools/make_decks.py checks that every question and forfeit fits in this many lines of the bold font. */
const TEXT_LINES = 3;
/** The header's two sides are unrelated: at least twice the space between words apart. */
const HEADER_GAP = 8;

function text(id: string, value: string, font: Font, color: string, x: number, y: number, align: Align = "top_left"): Element {
  return { id, type: "text", display: "back", text: value, font, color, x, y, align };
}

function rect(id: string, x: number, y: number, width: number, height: number, color: string): Element {
  return { id, type: "rectangle", display: "back", x, y, width, height, fill: "solid", fill_colors: [color], border_width: 0, align: "top_left" };
}

/** The header's right side: the first of `choices` (longest first) that fits beside `left`, or nothing. */
export function headerRight(left: string, choices: readonly string[]): string {
  const room = BACK_ROOM - textWidth(left, "small") - HEADER_GAP;
  for (const choice of choices) if (textWidth(choice, "small") <= room) return choice;
  return "";
}

/** A control and what it does on this screen: ["OK", "pass"]. */
export type Pair = readonly [string, string];

const HELP_CACHE = new Map<string, readonly string[]>();

/**
 * The help lines: CONTROL: ACTION in capitals, three spaces apart. Start/Pause, OK and the wheel on the first line,
 * Back on the second (the game has no holds). A pair that does not fit on the first line moves to the second.
 */
export function helpLines(buttons: readonly Pair[], back: Pair): readonly string[] {
  // Asked at every frame, from a handful of screens: measured once each.
  const key = [...buttons, back].join("|");
  const known = HELP_CACHE.get(key);
  if (known !== undefined) return known;
  const lines = fitHelp(buttons, back);
  HELP_CACHE.set(key, lines);
  return lines;
}

function fitHelp(buttons: readonly Pair[], back: Pair): readonly string[] {
  const say = (pairs: readonly Pair[]): string => pairs.map(([control, action]) => `${control}: ${action}`.toUpperCase()).join("   ");
  const fits = (pairs: readonly Pair[]): boolean => textWidth(say(pairs), HELP_FONT) <= BACK_ROOM;
  const first = [...buttons];
  const moved: Pair[] = [];
  while (first.length > 1 && !fits(first)) moved.unshift(first.pop() as Pair);
  if (fits([...moved, back])) return [say(first), say([...moved, back])];
  return [say(first), say(moved), say([back])];
}

function frame(left: string, right: readonly string[], help: readonly string[]): Element[] {
  const top = HELP_LAST_Y - (help.length - 1) * HELP_STEP;
  return [
    text("b_h", left, "small", WHITE, LEFT, HEADER_Y),
    text("b_r", headerRight(left, right), "small", DIM, RIGHT, HEADER_Y, "top_right"),
    rect("b_rule", LEFT, RULE_Y, BACK_ROOM, 1, RULE),
    ...help.map((line, row) => text(`b_help${row}`, line, HELP_FONT, SOFT, LEFT, top + row * HELP_STEP)),
  ];
}

/** A question or forfeit, all of it, in bold. */
function whole(card: string): Element[] {
  return wrap(card.split("|").join(" "), BACK_ROOM, "bold")
    .slice(0, TEXT_LINES)
    .map((line, row) => text(`b_q${row}`, line, "bold", WHITE, LEFT, ROWS[row]));
}

function foot(line: string): Element {
  return text("b_f", line, "small", SOFT, LEFT, FOOT_Y);
}

/** The dial: the mode and heat, what this deck holds, how much of it is left, and tonight's tally. */
export function dialBack(title: string, heat: number, about: string, left: string, tally: string, help: readonly string[]): Element[] {
  return [
    ...frame("Table Talk Spicy", ["Adults only"], help),
    text("b_p0", title, "normal", WHITE, LEFT, SMALL_ROWS[0]),
    // The meter of the front, larger: three bars that rise with the heat.
    ...[0, 1, 2].map((i) => {
      const height = METER_RISE * (i + 1);
      return rect(`b_m${i}`, METER_X + i * METER_STEP, METER_BASE - height, METER_WIDTH, height, i <= heat ? WHITE : RULE);
    }),
    text("b_p1", about, "small", SOFT, LEFT, SMALL_ROWS[1]),
    text("b_p2", left, "small", DIM, LEFT, SMALL_ROWS[2]),
    foot(tally),
  ];
}

/** A question: whose turn, all of it, and the fuse as a long bar with the seconds left. */
export function questionBack(title: string, player: string, card: string, fuse: FuseState | null, help: readonly string[]): Element[] {
  const out = [...frame(title, player === "" ? [] : [`${player}'s turn`, player], help), ...whole(card)];
  if (fuse === null) return [...out, text("b_s", "No fuse: take your time", "small", DIM, LEFT, FOOT_Y)];
  const width = Math.max(1, Math.round((FUSE_ROOM * fuse.left) / FUSE_PX));
  return [
    ...out,
    rect("b_fuse", LEFT, FUSE_Y, width, FUSE_H, fuse.warning ? WHITE : SOFT),
    text("b_s", fuse.warning ? `${fuse.seconds} s left` : `${fuse.seconds} s`, "small", WHITE, RIGHT, FUSE_Y - 3, "top_right"),
  ];
}

/** Why it is a forfeit, at its longest and shortest: the header takes the longest that fits beside the name. */
const REASONS = { out: ["the fuse burned out", "burned out"], pass: ["passed"] } as const;
export type Reason = keyof typeof REASONS;

/** A forfeit, why it came, and tonight's tally. */
export function forfeitBack(player: string, reason: Reason, card: string, tally: string, help: readonly string[]): Element[] {
  return [...frame(player === "" ? "Forfeit" : `Forfeit for ${player}`, REASONS[reason], help), ...whole(card), foot(tally)];
}

/** The adults-only card, said in full. */
export function gateBack(help: readonly string[]): Element[] {
  return [
    ...frame("Table Talk Spicy", ["18+"], help),
    text("b_p0", "Adults only", "normal", WHITE, LEFT, SMALL_ROWS[0]),
    text("b_p1", "Bold, flirty questions for grown-ups.", "small", SOFT, LEFT, SMALL_ROWS[1]),
    text("b_p2", "Start if everyone playing is 18+.", "small", SOFT, LEFT, SMALL_ROWS[2]),
  ];
}

/** The width of a line of the small font, for fitting the tally. */
export function smallWidth(line: string): number {
  return textWidth(line, "small");
}
