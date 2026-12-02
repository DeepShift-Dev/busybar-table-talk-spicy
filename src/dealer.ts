// Which question or forfeit comes next. Pure: the record of what was dealt and the dice go in, the choice comes out.
//
// - Nothing comes again until its deck is used up; then the deck starts over.
// - A deck that starts over does not open with the line that is on the display.
// - "Another forfeit" never hands back the one just refused.
import { countOpen, fresh, mark, pickOpen, type Dice, type Marks } from "./bag.ts";

export interface Dealt {
  /** The line's place in its deck. */
  readonly index: number;
  /** The record with it marked as dealt. */
  readonly used: Marks;
  /** True when the deck had been used up and started over to deal it. */
  readonly reshuffled: boolean;
}

/**
 * The next line from a deck of `count`, given which were dealt (`used`). `avoid` is the line to keep away from (the
 * one on the display), or -1.
 */
export function dealFrom(used: Marks, count: number, avoid: number, dice: Dice): Dealt {
  const reshuffled = countOpen(used, avoid >= 0 ? only(count, avoid) : null) === 0;
  const record = reshuffled ? fresh(count) : used;
  // Held back: the line to avoid, while there is any other to deal.
  const held = avoid >= 0 && countOpen(record, only(count, avoid)) > 0 ? only(count, avoid) : null;
  const index = pickOpen(record, held, dice);
  return { index, used: mark(record, index), reshuffled };
}

/** A row that holds back one place. */
function only(count: number, place: number): Marks {
  return mark(fresh(count), place);
}
