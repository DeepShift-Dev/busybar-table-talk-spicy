// What the two displays show for the state the game is in: the screen it is on, and what covers it for a moment.
import { dialBack, forfeitBack, gateBack, helpLines, questionBack, type Pair, type Reason } from "./back.ts";
import { DECKS, HEATS, LEADS, MODES } from "./decks.ts";
import { deckAt, deckTitle } from "./dial.ts";
import {
  boomFront,
  dealFront,
  dialFront,
  forfeitFront,
  gateFront,
  hintFront,
  questionFront,
  stampFront,
  toastFront,
  turnFront,
  type Hint,
  type Toast,
} from "./front.ts";
import type { FuseState } from "./fuse.ts";
import type { Element } from "./screen.ts";

/** The screen the game is on. A question or forfeit is its deck and its place in that deck. */
export type Phase =
  | { readonly kind: "dial" }
  | { readonly kind: "question"; readonly deck: number; readonly index: number }
  | { readonly kind: "forfeit"; readonly deck: number; readonly index: number; readonly reason: Reason };

/** What covers the screen for a moment. */
export type Overlay =
  | { readonly kind: "gate" }
  | { readonly kind: "hint"; readonly hint: Hint }
  | { readonly kind: "turn"; readonly name: string }
  | { readonly kind: "dealing" }
  | { readonly kind: "boom" }
  | { readonly kind: "stamp" }
  | { readonly kind: "toast"; readonly toast: Toast };

/** Everything the two displays are drawn from. */
export interface Scene {
  readonly phase: Phase;
  readonly overlay: Overlay | null;
  readonly mode: number;
  readonly heat: number;
  /** How far a long question or forfeit has rolled up. */
  readonly offset: number;
  /** The fuse while a question shows; null when the fuse is off. */
  readonly fuse: FuseState | null;
  /** Counts the animations of the whole display, so each one starts afresh. */
  readonly plays: number;
  /** Whose turn it is ("" when no names are set), and tonight's tally as one line. */
  readonly player: string;
  readonly tally: string;
  /** How many questions of the dial's deck are still to come. */
  readonly left: number;
  /**
   * A turn past an end just now, shown for a moment: -1 or 1, the way of the turn (past Mild or Hot on the dial, past
   * the top or the bottom of a question or forfeit); 0 otherwise.
   */
  readonly push: number;
  /** The dial was left alone and its icon settles (at Hot). */
  readonly rest: boolean;
}

/** How many lines the screen's question or forfeit takes on the front (a forfeit has its header too); 0 for none. */
export function linesOf(phase: Phase): number {
  switch (phase.kind) {
    case "question":
      return DECKS[phase.deck].cards[phase.index].split("|").length;
    case "forfeit":
      return DECKS[phase.deck].forfeits[phase.index].split("|").length + 1;
    default:
      return 0;
  }
}

export function frontOf(s: Scene): Element[] {
  const { overlay, phase } = s;
  switch (overlay?.kind) {
    case "gate":
      return gateFront();
    case "hint":
      return hintFront(overlay.hint);
    case "turn":
      return turnFront(overlay.name, s.mode);
    case "dealing":
      return dealFront(s.mode, s.heat, s.plays);
    case "boom":
      return boomFront(s.mode, s.plays);
    case "stamp":
      return stampFront(s.mode, s.plays);
    case "toast":
      return toastFront(overlay.toast);
  }
  switch (phase.kind) {
    case "dial":
      return dialFront(s.mode, s.heat, HEATS[s.heat], MODES[s.mode], DECKS[deckAt(s.mode, s.heat)].color, s.push, s.rest);
    case "question": {
      const deck = DECKS[phase.deck];
      const card = deck.cards[phase.index];
      return questionFront(card, LEADS.indexOf(card.split("|")[0]) >= 0, deck.color, s.offset + s.push, s.fuse);
    }
    case "forfeit":
      return forfeitFront(DECKS[phase.deck].forfeits[phase.index], s.player, s.offset + s.push);
  }
}

const TURN_A_LINE: Pair = ["Turn", "line"];
const BACK_TO_DIAL: Pair = ["Back", "dial"];
const SKIP: readonly Pair[] = [["Start", "skip"], ["OK", "skip"], ["Turn", "skip"]];

/**
 * What every control does now, as the back display's help lines. While a card or an animation covers the front for a
 * moment, the back keeps the page under it, and its help says what a press does to the cover.
 */
export function helpOf(s: Scene): readonly string[] {
  const { overlay, phase } = s;
  switch (overlay?.kind) {
    case "gate":
      return helpLines([["Start", "all 18+"]], ["Back", "leave"]);
    case "hint":
      return helpLines([["Start", "next tip"], ["OK", "next tip"], ["Turn", "next tip"]], ["Back", "end tips"]);
    case "turn":
    case "toast":
    case "dealing":
    case "boom":
    case "stamp":
      return helpLines(SKIP, BACK_TO_DIAL);
  }
  // The wheel is named only where it moves something: a question or forfeit too long to stand still.
  const lines = linesOf(phase) > 2 ? [TURN_A_LINE] : [];
  switch (phase.kind) {
    case "dial":
      return helpLines([["Start", "deal"], ["OK", "party or date"], ["Turn", "heat"]], ["Back", "leave"]);
    case "question":
      return helpLines([["Start", "next"], ["OK", "pass"], ...lines], BACK_TO_DIAL);
    case "forfeit":
      return helpLines([["Start", "next"], ["OK", "another"], ...lines], BACK_TO_DIAL);
  }
}

export function backOf(s: Scene): Element[] {
  const { phase } = s;
  const help = helpOf(s);
  if (s.overlay?.kind === "gate") return gateBack(help);
  switch (phase.kind) {
    case "dial": {
      const deck = deckAt(s.mode, s.heat);
      const of = DECKS[deck].cards.length;
      return dialBack(deckTitle(deck), s.heat, DECKS[deck].about, `${s.left} of ${of} questions to come`, s.tally, help);
    }
    case "question":
      return questionBack(deckTitle(phase.deck), s.player, DECKS[phase.deck].cards[phase.index], s.fuse, help);
    case "forfeit":
      return forfeitBack(s.player, phase.reason, DECKS[phase.deck].forfeits[phase.index], s.tally, help);
  }
}
