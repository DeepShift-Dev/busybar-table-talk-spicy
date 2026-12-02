// The BUSY Bar's buttons named on the front display: wherever words say which control to use (a tip card, the
// adults-only card), the control's name is drawn in button blue and the rest of the line in its own colour. The
// pictures of the buttons on the tip cards are animations drawn by tools/make_art.py.
import { advance } from "./fonts.ts";
import type { Element } from "./screen.ts";

/** The colour of a control's name on the front display ("Start", "OK", "Back", "Turn"): blue, for information. */
export const BUTTON_BLUE = "#66CCFFFF";

/** The names of the controls as the bar labels them, longest first so that "Hold OK" wins over "OK". */
const CONTROL = /\b(?:Hold Start|Hold OK|Start\/Pause|Start|OK|Back|Turn)\b/;

/** A line cut into its parts: each control's name, and the words between. */
export function controlParts(value: string): { text: string; control: boolean }[] {
  const parts: { text: string; control: boolean }[] = [];
  let rest = value;
  for (let hit = CONTROL.exec(rest); hit !== null; hit = CONTROL.exec(rest)) {
    if (hit.index > 0) parts.push({ text: rest.slice(0, hit.index), control: false });
    parts.push({ text: hit[0], control: true });
    rest = rest.slice(hit.index + hit[0].length);
  }
  if (rest !== "") parts.push({ text: rest, control: false });
  return parts;
}

/**
 * A line of `small` text with every control's name in button blue and the rest in `color`: one text element per part,
 * side by side, under ids `id`, `id_1`, `id_2`... A space at either end of a part is left as room instead of drawn.
 */
export function buttonLine(id: string, value: string, color: string, x: number, y: number): Element[] {
  const out: Element[] = [];
  let at = x;
  controlParts(value).forEach((part, i) => {
    const trimmed = part.text.replace(/^ +/, "");
    at += advance(part.text.slice(0, part.text.length - trimmed.length), "small");
    if (trimmed === "") return;
    const word = trimmed.replace(/ +$/, "");
    out.push({ id: i === 0 ? id : `${id}_${i}`, type: "text", text: word, font: "small", color: part.control ? BUTTON_BLUE : color, x: at, y, align: "top_left" });
    at += advance(trimmed, "small");
  });
  return out;
}
