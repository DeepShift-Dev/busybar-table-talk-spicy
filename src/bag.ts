// Drawing without repeats. A row of marks says which of a set were used ("1") and which were not ("0"); the next
// one is drawn at random from those left. Rows are plain strings because they are saved as they are, and a deck
// of 40 cards then takes 40 bytes of storage.

/** One mark per card, name or rule: "1" once it was used. */
export type Marks = string;

/** A source of random numbers that the app can stir and a test can seed. */
export interface Dice {
  stir(n: number): void;
  /** A whole number from 0 up to, not including, n. */
  below(n: number): number;
}

/**
 * Xorshift, seeded from the clock and stirred by the moment each control is used (main.ts). Math.random would not do:
 * on the bar it starts from the same seed at every launch. This one can also be given a seed, so the rules are tested
 * with the same throws every time.
 */
export function createDice(seed: number = Date.now()): Dice {
  let state = (seed ^ 0x9e3779b9) | 0 || 1;
  const next = (): number => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };
  return {
    stir(n: number): void {
      state = (state ^ (n | 0)) | 0 || 1;
      next();
    },
    below(n: number): number {
      return n <= 1 ? 0 : next() % n;
    },
  };
}

/** A row of `count` unused marks. */
export function fresh(count: number): Marks {
  return "0".repeat(count);
}

/** Whether place i can be drawn: not used yet, and not held back ("1" in `held`, when there is a held row). */
function open(used: Marks, held: Marks | null, i: number): boolean {
  return used[i] === "0" && (held === null || held[i] !== "1");
}

/** How many can still be drawn. */
export function countOpen(used: Marks, held: Marks | null): number {
  let count = 0;
  for (let i = 0; i < used.length; i += 1) if (open(used, held, i)) count += 1;
  return count;
}

/** One of those that can still be drawn, at random; -1 when there is none. */
export function pickOpen(used: Marks, held: Marks | null, dice: Dice): number {
  let skip = dice.below(countOpen(used, held));
  for (let i = 0; i < used.length; i += 1) {
    if (!open(used, held, i)) continue;
    if (skip === 0) return i;
    skip -= 1;
  }
  return -1;
}

/** The row with place i marked as used. */
export function mark(used: Marks, i: number): Marks {
  return used.slice(0, i) + "1" + used.slice(i + 1);
}

/** Whether a saved value is a row of marks of the right length. */
export function isMarks(value: unknown, count: number): value is Marks {
  return typeof value === "string" && value.length === count && /^[01]*$/.test(value);
}
