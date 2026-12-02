// The fuse: lit when a question is dealt, it burns along the top edge of the display while the player answers. When
// it reaches the end, the player takes a forfeit. Its last seconds tick.
//
// The arithmetic is pure and tested; createFuse() runs it on the app's clock, waking only when something changes
// (the fuse loses a pixel, or a second passes), which at most a few times a second is cheap to draw. The app's clock
// is enough: a fuse lasts at most 90 seconds and is drawn by the app, not by a countdown element on the bar's clock.
import { createTimer } from "./timer.ts";

/** The fuse spans the front display's width. */
export const FUSE_PX = 72;
/** The last seconds tick, and the fuse burns hotter. */
export const WARN_MS = 5000;
const SECOND = 1000;

/** How many pixels of fuse are left after `elapsed` of `length` ms: all of them at first, none at the end. */
export function fuseLeft(elapsed: number, length: number, px: number = FUSE_PX): number {
  if (elapsed <= 0) return px;
  if (elapsed >= length) return 0;
  return Math.ceil((px * (length - elapsed)) / length);
}

/** Whole seconds left, rounded up: "3" until the last three seconds are all gone. */
export function secondsLeft(elapsed: number, length: number): number {
  return Math.max(0, Math.ceil((length - elapsed) / SECOND));
}

/** How long after `elapsed` the fuse next changes: it loses a pixel, a second passes, or it burns out. */
export function nextChange(elapsed: number, length: number, px: number = FUSE_PX): number {
  if (elapsed >= length) return 0;
  const left = fuseLeft(elapsed, length, px);
  // The moment the fuse is down to one pixel fewer.
  const pixelAt = (length * (px - left + 1)) / px;
  const remaining = length - elapsed;
  const secondAt = length - (Math.ceil(remaining / SECOND) - 1) * SECOND;
  return Math.max(1, Math.ceil(Math.min(pixelAt, secondAt, length) - elapsed));
}

export interface FuseState {
  /** Pixels of fuse left, out of FUSE_PX. */
  readonly left: number;
  readonly seconds: number;
  /** In the last seconds. */
  readonly warning: boolean;
}

export interface Fuse {
  /** Lays a new fuse that will burn for `length` ms, not lit yet: it shows whole. */
  prime(length: number): void;
  /** Lights the fuse laid last. */
  light(): void;
  /** Puts it out where it is. */
  stop(): void;
  readonly state: FuseState;
  /** True when the fuse laid last has a length: there is a fuse to show. */
  readonly laid: boolean;
}

/**
 * A fuse on the app's clock. `changed` is called whenever its state changes, `tick` once for each of its last
 * seconds as that second begins, and `out` when it burns out.
 */
export function createFuse(now: () => number, changed: () => void, tick: (seconds: number) => void, out: () => void): Fuse {
  const timer = createTimer();
  let litAt = 0;
  let length = 0;
  let state: FuseState = { left: FUSE_PX, seconds: 0, warning: false };

  const read = (): FuseState => {
    const elapsed = now() - litAt;
    return { left: fuseLeft(elapsed, length), seconds: secondsLeft(elapsed, length), warning: length - elapsed <= WARN_MS };
  };

  const burn = (): void => {
    const next = read();
    if (next.seconds !== state.seconds && next.warning && next.seconds > 0) tick(next.seconds);
    state = next;
    changed();
    if (next.left === 0) return out();
    timer.start(nextChange(now() - litAt, length), burn);
  };

  return {
    prime(ms) {
      timer.cancel();
      length = ms;
      litAt = now();
      state = read();
    },
    light() {
      litAt = now();
      state = read();
      timer.start(nextChange(0, length), burn);
    },
    stop: timer.cancel,
    get state() {
      return state;
    },
    get laid() {
      return length > 0;
    },
  };
}
