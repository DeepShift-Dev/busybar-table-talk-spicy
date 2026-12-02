// The heat dial and the two modes. Pure.
//
// The wheel turns the heat up and down like a stove knob: it stops at Mild and at Hot rather than jumping from the
// hottest straight back to the mildest. OK switches between Party and Date Night; each keeps the heat it has.
import { DECKS, HEATS, MODES } from "./decks.ts";

/** The hottest heat, where the dial's icon blazes. */
export const HOT = HEATS.length - 1;

/** The heat one click of the wheel away: clockwise is hotter. */
export function turnHeat(heat: number, delta: number): number {
  return Math.max(0, Math.min(HEATS.length - 1, heat + Math.sign(delta)));
}

/**
 * A turn past Mild or Hot: which way the dial pushes against its stop (-1 at Mild, 1 at Hot), so the screen can show
 * it; 0 when the turn moves the heat.
 */
export function pushAtStop(heat: number, delta: number): number {
  return delta !== 0 && turnHeat(heat, delta) === heat ? Math.sign(delta) : 0;
}

export function switchMode(mode: number): number {
  return (mode + 1) % MODES.length;
}

/** The deck a mode and heat deal from, as its place in DECKS. */
export function deckAt(mode: number, heat: number): number {
  return mode * HEATS.length + heat;
}

/** "Party: Mild": the deck as the back display names it. */
export function deckTitle(deck: number): string {
  return `${MODES[DECKS[deck].mode]}: ${HEATS[DECKS[deck].heat]}`;
}
