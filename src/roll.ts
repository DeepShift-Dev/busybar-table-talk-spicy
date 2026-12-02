// A long question or forfeit moves up two lines at a time (a fresh pair, or at the end as far as the last line), and
// after the lowest lines glides back up to the top and starts again. Each move is a quick glide, so the eye sees where
// the lines went. The wheel moves it two lines either way, and it rolls on by itself after.
import { createTimer } from "./timer.ts";

/** Two pixels this often going down, four going back up to the top: two lines glide by in about a third of a second. */
const GLIDE_MS = 45;
const DOWN_PX = 2;
const UP_PX = 4;
/** The first lines stay longer than the rest (3.25 s with a 2.5 s stay): the table is still settling down to read. */
const FIRST_STOP = 1.3;

/** Where a question rolls to from `offset`: a step (two lines) down, no further than the lowest, or back to the top
 * from there. Pure. */
export function nextStop(offset: number, bottom: number, step: number): number {
  return offset >= bottom ? 0 : Math.min(bottom, offset + step);
}

/** How long a question stays at `offset` before it rolls on. Pure. */
export function stayAt(offset: number, stayMs: number): number {
  return offset === 0 ? stayMs * FIRST_STOP : stayMs;
}

export interface Roll {
  /** How far the question has rolled up, in pixels. */
  readonly offset: number;
  /** Back to the top, standing still. */
  reset(): void;
  /** Rolls on from where it is: `bottom` is how far it can go, `step` one move, `stayMs` the stay (0: wheel only). */
  go(bottom: number, step: number, stayMs: number): void;
  /** The wheel: a step down (clockwise) or up, then on by itself. False when the text is already at that end. */
  nudge(delta: number): boolean;
  stop(): void;
}

export function createRoll(redraw: () => void): Roll {
  const timer = createTimer();
  let offset = 0;
  let bottom = 0;
  let step = 0;
  let stayMs = 0;

  const rollOn = (): void => {
    timer.cancel();
    if (bottom > 0 && stayMs > 0) timer.start(stayAt(offset, stayMs), () => glide(nextStop(offset, bottom, step)));
  };

  const glide = (target: number): void => {
    offset = target > offset ? Math.min(target, offset + DOWN_PX) : Math.max(target, offset - UP_PX);
    redraw();
    if (offset !== target) timer.start(GLIDE_MS, () => glide(target));
    else rollOn();
  };

  return {
    get offset() {
      return offset;
    },
    reset() {
      timer.cancel();
      offset = 0;
      // A short text after a long one must not roll: it has nowhere to go until go() says otherwise.
      bottom = 0;
    },
    go(maxOffset, move, ms) {
      bottom = maxOffset;
      step = move;
      stayMs = ms;
      rollOn();
    },
    nudge(delta) {
      const target = Math.max(0, Math.min(bottom, offset + delta * step));
      timer.cancel();
      if (target === offset) {
        rollOn();
        return false;
      }
      glide(target);
      return true;
    },
    stop: timer.cancel,
  };
}
