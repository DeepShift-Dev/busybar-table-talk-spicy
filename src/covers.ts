// What covers the screen for a moment: a card, an animation, the adults-only card. One at a time, and each knows what
// comes after it, so a press can skip straight there instead of waiting.
import type { Overlay } from "./frames.ts";
import type { Hint } from "./front.ts";
import type { ShowOptions } from "./screen.ts";
import { createTimer } from "./timer.ts";
import { HINT_CARD_MS } from "./timing.ts";

export interface CoverOptions {
  /** Runs when the cover's time is up. */
  readonly then: () => void;
  /** Runs when a press skips the cover; `then` unless given. */
  readonly skip?: () => void;
  /** Runs when Back puts the cover away (the tip cards). */
  readonly away?: () => void;
  /** How the cover's frame is sent: a blink, or the display to itself. */
  readonly show?: ShowOptions;
}

export interface Covers {
  readonly current: Overlay | null;
  /** Covers the screen for `ms`. */
  show(next: Overlay, ms: number, options: CoverOptions): void;
  /** Covers the screen until a press takes the cover away (the adults-only card). */
  hold(next: Overlay): void;
  /** A press: the cover goes, and what was to come after it comes now. */
  skip(): void;
  /** Back on tip cards: they go, and what Back leads to comes. */
  away(): void;
  /** The cover goes, and nothing comes after it. */
  clear(): void;
  /**
   * Tip cards, one control each, following each other by themselves. A press moves on one card and does nothing
   * else, so no card is missed by accident; `shown` runs after the last card, `away` when Back puts them away.
   */
  tips(list: readonly Hint[], shown: () => void, away: () => void): void;
}

/** `draw` puts the screen up as it is now; `covered` is told whenever a cover goes up. */
export function createCovers(draw: (options?: ShowOptions) => void, covered: () => void): Covers {
  const timer = createTimer();
  let current: Overlay | null = null;
  let afterSkip: () => void = () => undefined;
  let afterAway: (() => void) | null = null;

  const show = (next: Overlay, ms: number, { then, skip = then, away, show: options }: CoverOptions): void => {
    current = next;
    afterSkip = skip;
    afterAway = away ?? null;
    covered();
    draw(options);
    timer.start(ms, () => {
      current = null;
      then();
    });
  };

  const clear = (): void => {
    timer.cancel();
    current = null;
    afterSkip = () => undefined;
    afterAway = null;
  };

  return {
    get current() {
      return current;
    },
    show,
    hold(next) {
      clear();
      current = next;
      covered();
      draw();
    },
    skip() {
      const next = afterSkip;
      clear();
      next();
    },
    away() {
      const next = afterAway;
      if (next === null) return;
      clear();
      next();
    },
    clear,
    tips(list, shown, away) {
      const card = (i: number): void => {
        if (i >= list.length) return shown();
        const next = (): void => card(i + 1);
        show({ kind: "hint", hint: list[i] }, HINT_CARD_MS, { then: next, away });
      };
      card(0);
    },
  };
}
