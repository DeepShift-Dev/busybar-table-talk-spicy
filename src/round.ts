// The rounds of the game: whose turn it is, the deal, the fuse (when it is on), the answer, and a forfeit. Once a
// question is answered or a forfeit done, the next player's question is dealt straight away; the dial is only for
// changing the heat or the mode. It owns the rounds' state (the screen it is on, tonight's tally, whose turn), and keeps
// tonight's in the saved game until 4 AM; main.ts draws that state and hands it the controls. What comes next is chosen
// by the pure modules: dealer.ts, fuse.ts, players.ts.
import type { Reason } from "./back.ts";
import type { Dice } from "./bag.ts";
import type { Config } from "./config.ts";
import type { Covers } from "./covers.ts";
import { dealFrom } from "./dealer.ts";
import { DECKS } from "./decks.ts";
import { deckAt } from "./dial.ts";
import { linesOf, type Phase } from "./frames.ts";
import { RED, maxOffset, pageStep, reshuffled } from "./front.ts";
import { createFuse, type FuseState } from "./fuse.ts";
import { count, nextTurn, nightOf, playerAt, rowsOf, talliesOf, type Tallies } from "./players.ts";
import type { Roll } from "./roll.ts";
import type { Player } from "./sound.ts";
import type { Saved, Saver } from "./store.ts";
import { createTimer } from "./timer.ts";
import { BOOM_MS, CALM_MS, DEAL_MS, PAGE_MS, REST_MS, STAMP_MS, TOAST_MS, TURN_MS } from "./timing.ts";

export interface RoundParts {
  readonly saved: Saved;
  readonly saver: Saver;
  readonly dice: Dice;
  readonly sound: Player;
  readonly covers: Covers;
  readonly roll: Roll;
  readonly config: () => Config;
  readonly draw: () => void;
}

export interface Round {
  readonly phase: Phase;
  readonly tallies: Tallies;
  /** Whose turn it is, "" when no names are set. */
  readonly player: string;
  /** The fuse while there is one to show. */
  readonly fuse: FuseState | null;
  /** Counts the animations of the whole display, so each one starts afresh. */
  readonly plays: number;
  /** The dial was left untouched for REST_MS: its icon settles. */
  readonly rested: boolean;
  /** Start on the dial: whose turn, then the deal. */
  begin(): void;
  /** Start on a question (answered) or a forfeit (done): the turn passes and the next question is dealt. */
  next(): void;
  /** The fuse burned out, or the player passed. */
  forfeit(reason: Reason): void;
  /** OK on a forfeit. */
  another(): void;
  /** Back to the dial, from a question or a forfeit: nothing is counted and the turn stays with the same player. */
  toDial(): void;
  /** A control was used: a forfeit waits another CALM_MS before it goes back to the dial, a settled dial wakes. */
  touch(): void;
  /** Whatever covered the screen is gone: draw, and let a long text roll on. */
  resume(): void;
  /** The fuse setting was switched off: the burning fuse goes out. */
  putOut(): void;
  stop(): void;
}

export function createRound({ saved, saver, dice, sound, covers, roll, config, draw }: RoundParts): Round {
  let phase: Phase = { kind: "dial" };
  // Tonight's tally and turn, as the saved game left them if that was tonight.
  let night = nightOf(Date.now());
  const kept = saved.tonight.night === night ? saved.tonight : null;
  let tallies: Tallies = kept === null ? new Map() : talliesOf(kept.tallies);
  let turn = kept === null ? 0 : kept.turn;
  let plays = 0;
  /** A forfeit left untouched goes back to the dial; the dial left untouched settles. */
  const calm = createTimer();
  let rested = false;
  /** The last question dealt, so a deck that starts over does not open with it. */
  let last = { deck: -1, index: -1 };
  const fuse = createFuse(Date.now, draw, () => sound.play("tick"), () => forfeit("out"));

  /** At 4 AM tonight's game is over: the tally starts from zero and the first name has the turn. */
  const tonight = (): void => {
    const now = nightOf(Date.now());
    if (now === night) return;
    night = now;
    tallies = new Map();
    turn = 0;
  };

  /** Tonight's tally and turn changed: into the saved game. */
  const keep = (): void => {
    saved.tonight = { night, turn, tallies: rowsOf(tallies) };
    saver.soon();
  };

  const who = (): string => {
    tonight();
    return playerAt(config().names, turn);
  };

  const settle = (): void => {
    rested = false;
    if (phase.kind === "forfeit") calm.start(CALM_MS, toDial);
    else if (phase.kind === "dial") calm.start(REST_MS, rest);
    else calm.cancel();
  };

  /** The dial is still up and nothing covers it: let it settle. */
  const rest = (): void => {
    if (phase.kind !== "dial" || covers.current !== null) return;
    rested = true;
    draw();
  };

  const resume = (): void => {
    covers.clear();
    settle();
    draw();
    rollFrom();
  };

  /** Tells the roll how far the text on show can go, two lines at a time; always told, so a short text after a long one
   * stands still. Under a burning fuse the lines sit closer (front.ts), so the distances are shorter. */
  const rollFrom = (): void => {
    const fused = phase.kind === "question" && fuse.laid;
    roll.go(maxOffset(linesOf(phase), fused), pageStep(fused), PAGE_MS);
  };

  /** The card before each question: whose turn, or just "Your turn" when no names are set. Any press skips it. */
  const announce = (): void => {
    // Between questions the back display shows the dial's page: the deck, what is left of it, tonight's tally.
    phase = { kind: "dial" };
    covers.show({ kind: "turn", name: who() }, TURN_MS, { then: deal });
  };

  function deal(): void {
    const deck = deckAt(saved.mode, saved.heat);
    const dealt = dealFrom(saved.cards[deck], DECKS[deck].cards.length, last.deck === deck ? last.index : -1, dice);
    saved.cards[deck] = dealt.used;
    saver.soon();
    last = { deck, index: dealt.index };
    if (!dealt.reshuffled) return flare(deck, dealt.index);
    sound.play("shuffle");
    covers.show({ kind: "toast", toast: reshuffled(saved.mode, saved.heat, DECKS[deck].color) }, TOAST_MS, {
      then: () => flare(deck, dealt.index),
    });
  }

  /** A flicker of flame has the display to itself for a moment, then the question shows and the fuse, if on, is lit. */
  const flare = (deck: number, index: number): void => {
    phase = { kind: "question", deck, index };
    roll.reset();
    fuse.prime(config().fuseMs);
    plays += 1;
    sound.play("flare");
    const light = (): void => {
      if (fuse.laid) fuse.light();
      resume();
    };
    covers.show({ kind: "dealing" }, DEAL_MS, { then: light });
  };

  function forfeit(reason: Reason): void {
    if (phase.kind !== "question") return;
    tonight();
    fuse.stop();
    const deck = phase.deck;
    const dealt = dealFrom(saved.forfeits[deck], DECKS[deck].forfeits.length, -1, dice);
    saved.forfeits[deck] = dealt.used;
    saver.soon();
    tallies = count(tallies, who(), "forfeits");
    keep();
    phase = { kind: "forfeit", deck, index: dealt.index, reason };
    settle();
    roll.reset();
    plays += 1;
    if (reason === "out") {
      sound.play("boom");
      covers.show({ kind: "boom" }, BOOM_MS, { then: resume, show: { blink: RED } });
    } else {
      sound.play("stamp");
      covers.show({ kind: "stamp" }, STAMP_MS, { then: resume });
    }
  }

  /** Back to the dial: nothing is counted, and the turn stays where it is, so the same player's question comes next. */
  function toDial(): void {
    fuse.stop();
    roll.reset();
    phase = { kind: "dial" };
    resume();
  }

  return {
    get phase() {
      return phase;
    },
    get tallies() {
      tonight();
      return tallies;
    },
    get player() {
      return who();
    },
    get fuse() {
      return fuse.laid ? fuse.state : null;
    },
    get plays() {
      return plays;
    },
    get rested() {
      return rested;
    },
    begin: announce,
    next() {
      tonight();
      if (phase.kind === "question") tallies = count(tallies, who(), "answers");
      else if (phase.kind !== "forfeit") return;
      fuse.stop();
      roll.reset();
      turn = nextTurn(config().names, turn);
      keep();
      announce();
      settle();
    },
    forfeit,
    another() {
      if (phase.kind !== "forfeit") return;
      const dealt = dealFrom(saved.forfeits[phase.deck], DECKS[phase.deck].forfeits.length, phase.index, dice);
      saved.forfeits[phase.deck] = dealt.used;
      saver.soon();
      phase = { ...phase, index: dealt.index };
      settle();
      roll.reset();
      sound.play("stamp");
      resume();
    },
    toDial,
    touch: settle,
    resume,
    putOut() {
      const burning = fuse.laid;
      fuse.prime(0);
      // With the fuse gone the lines move back up a row and apart: a long question starts again from its top.
      if (burning && phase.kind === "question") {
        roll.reset();
        rollFrom();
      }
      draw();
    },
    stop() {
      calm.cancel();
      fuse.stop();
      roll.stop();
    },
  };
}
