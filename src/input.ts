// What a control means where it is used. Pure, so the rules can be tested away from the bar.
//
//   The heat dial    wheel: heat         Start: deal a question       OK: Party or Date Night   Back: leave
//   A question       wheel: a line       Start: answered, deal next   OK: pass, take a forfeit  Back: the dial
//   A forfeit        wheel: a line       Start: done, deal next       OK: another forfeit       Back: the dial
//
// Back on a question or a forfeit goes to the dial and counts nothing: whose turn it is stays the same.
//
// While something covers the display for a moment, a press ends it at once and the screen it leads to shows; the
// press does nothing more there, so nothing is dealt or passed unseen. On tip cards a press moves on one card.
import type { Control } from "./controls.ts";
import type { Overlay, Phase } from "./frames.ts";

export type Intent =
  | { readonly kind: "heat"; readonly delta: number }
  | { readonly kind: "mode" }
  | { readonly kind: "deal" }
  /** Start on a question: it was answered, and the next player's question comes. */
  | { readonly kind: "answered" }
  /** Start on a forfeit: it was done, and the next player's question comes. */
  | { readonly kind: "done" }
  | { readonly kind: "pass" }
  | { readonly kind: "line"; readonly delta: number }
  | { readonly kind: "another" }
  /** Back on a question, a forfeit or a moment's cover: to the dial, counting nothing, the same player's turn. */
  | { readonly kind: "dial" }
  | { readonly kind: "agree" }
  /** Ends what covers the display now and goes on to what comes after it: the next tip card, or the next screen. */
  | { readonly kind: "go on" }
  /** Back on the tip cards: they end, and stay ended. */
  | { readonly kind: "end tips" }
  | { readonly kind: "leave" }
  | { readonly kind: "none" };

/** The screen under whatever covers it. */
export type Place = Phase["kind"];

/** What covers the display for a moment, if anything. */
export type Cover = Overlay["kind"] | null;

const NONE: Intent = { kind: "none" };

/**
 * One turn of the wheel sends several steps. Once a step has ended a cover, the rest of that turn is let go for this
 * long, so that a turn ends one card, not the card and the flicker after it, and moves no line of the question.
 */
export const TURN_GUARD_MS = 600;

export function intentFor(control: Control, place: Place, cover: Cover): Intent {
  switch (cover) {
    case "gate":
      // Nothing happens before the table says everyone is an adult.
      if (control.kind === "start") return { kind: "agree" };
      return control.kind === "back" ? { kind: "leave" } : NONE;
    case "hint":
      return control.kind === "back" ? { kind: "end tips" } : { kind: "go on" };
    case "turn":
    case "toast":
    case "dealing":
    case "boom":
    case "stamp":
      return control.kind === "back" ? { kind: "dial" } : { kind: "go on" };
    case null:
      break;
  }
  switch (place) {
    case "dial":
      return byControl(control, { kind: "heat", delta: turnOf(control) }, { kind: "deal" }, { kind: "mode" }, { kind: "leave" });
    case "question":
      return byControl(control, { kind: "line", delta: turnOf(control) }, { kind: "answered" }, { kind: "pass" }, { kind: "dial" });
    case "forfeit":
      return byControl(control, { kind: "line", delta: turnOf(control) }, { kind: "done" }, { kind: "another" }, { kind: "dial" });
  }
}

/** Lets one step of a turn end a cover, then lets the rest of that turn go for TURN_GUARD_MS. */
export interface TurnGuard {
  /** Whether a step of the wheel may act now. */
  lets(): boolean;
  /** A step ended a cover. */
  used(): void;
}

export function createTurnGuard(now: () => number): TurnGuard {
  let quietUntil = 0;
  return {
    lets: () => now() >= quietUntil,
    used() {
      quietUntil = now() + TURN_GUARD_MS;
    },
  };
}

function turnOf(control: Control): number {
  return control.kind === "turn" ? control.delta : 0;
}

function byControl(control: Control, turn: Intent, start: Intent, ok: Intent, back: Intent): Intent {
  switch (control.kind) {
    case "turn":
      return turn;
    case "start":
      return start;
    case "ok":
      return ok;
    case "back":
      return back;
  }
}
