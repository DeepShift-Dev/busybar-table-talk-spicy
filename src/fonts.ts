// How wide a text comes out on the bar, from the fonts' own letter widths (widths.ts, made by tools/make_decks.py).
// The bar does not break lines, so the app measures what it must fit: names, questions and help lines on the back
// display.
import { BOLD, NORMAL, SMALL, TINY } from "./widths.ts";

export type MeasuredFont = "tiny" | "small" | "normal" | "bold";

const TABLES: Record<MeasuredFont, string> = { tiny: TINY, small: SMALL, normal: NORMAL, bold: BOLD };
const FIRST_CODE = 32;
/** A table holds each width as a character: its code less this. */
const WIDTH_ZERO = 48;
/** For a letter the tables do not hold; the app's texts are printable ASCII, so none should reach this. */
const UNKNOWN_WIDTH = 6;

/** How far a text moves the pen, in pixels. */
export function advance(text: string, font: MeasuredFont): number {
  const table = TABLES[font];
  let sum = 0;
  for (let i = 0; i < text.length; i += 1) {
    const at = text.charCodeAt(i) - FIRST_CODE;
    sum += at >= 0 && at < table.length ? table.charCodeAt(at) - WIDTH_ZERO : UNKNOWN_WIDTH;
  }
  return sum;
}

/** A line's width as drawn: its advance less the blank column after the last letter. */
export function textWidth(text: string, font: MeasuredFont): number {
  return text === "" ? 0 : advance(text, font) - 1;
}

/** The words in lines no wider than `room`, broken at spaces: the rule tools/make_decks.py checks questions by. */
export function wrap(text: string, room: number, font: MeasuredFont): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const longer = line === "" ? word : `${line} ${word}`;
    if (line !== "" && advance(longer, font) > room) {
      lines.push(line);
      line = word;
    } else {
      line = longer;
    }
  }
  if (line !== "") lines.push(line);
  return lines;
}
