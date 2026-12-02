// What the game remembers between launches, in the bar's localStorage: the mode and heat it was left on, which
// questions and forfeits of each deck were dealt, tonight's tally and whose turn it is (until 4 AM, players.ts), and
// which first-launch cards were shown.
//
// Everything read back is checked; anything that does not fit starts fresh. Every write rewrites the bar's flash, so
// writes are few: the flags at once (they change once ever), the rest at the first change and then at most every two
// seconds while changes go on, and when the app is left.
import { fresh, isMarks, type Marks } from "./bag.ts";
import { DECKS, HEATS, MODES, VERSION } from "./decks.ts";
import { createTimer } from "./timer.ts";

const STATE_KEY = "state";

export interface Saved {
  mode: number;
  heat: number;
  /** For each deck, which of its questions were dealt. */
  cards: Marks[];
  /** For each deck, which of its forfeits were handed out. */
  forfeits: Marks[];
  tonight: Tonight;
}

/** Tonight's game: the night it belongs to, whose turn it is, and each player's tally. */
export interface Tonight {
  /** players.ts nightOf(): "" before the first game. */
  night: string;
  turn: number;
  /** For each player, their name ("" for the whole table), answers and forfeits. */
  tallies: Array<[string, number, number]>;
}

export const NO_NIGHT: Tonight = { night: "", turn: 0, tallies: [] };

/**
 * Things the game shows once: the first hints, the first round's hints. The adults-only card is not one of them: it is
 * asked at every launch (an "adults" key a version before Dec 1 wrote is left unread).
 */
export type Flag = "hints" | "round-hints";

function freshState(): Saved {
  return {
    mode: 0,
    heat: 0,
    cards: DECKS.map((deck) => fresh(deck.cards.length)),
    forfeits: DECKS.map((deck) => fresh(deck.forfeits.length)),
    tonight: NO_NIGHT,
  };
}

/** The fields of a saved object, by name; null for anything that is not an object. */
function fieldsOf(value: unknown): Map<string, unknown> | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  return new Map<string, unknown>(Object.entries(value));
}

/** A whole number from 0 to below `limit`, or null. */
function placeBelow(value: unknown, limit: number): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < limit ? value : null;
}

/** A count read back: a whole number from 0, or null. */
function countOf(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

/** Tonight's game as saved, checked: anything odd in it, and the whole night starts from zero. */
export function tonightOf(value: unknown): Tonight {
  const fields = fieldsOf(value);
  if (fields === null) return NO_NIGHT;
  const night = fields.get("night");
  const turn = countOf(fields.get("turn"));
  const rows = fields.get("tallies");
  if (typeof night !== "string" || turn === null || !Array.isArray(rows)) return NO_NIGHT;
  const tallies: Array<[string, number, number]> = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 3 || typeof row[0] !== "string") return NO_NIGHT;
    const answers = countOf(row[1]);
    const forfeits = countOf(row[2]);
    if (answers === null || forfeits === null) return NO_NIGHT;
    tallies.push([row[0], answers, forfeits]);
  }
  return { night, turn, tallies };
}

function marksFor(value: unknown, counts: readonly number[]): Marks[] {
  const rows: readonly unknown[] = Array.isArray(value) ? value : [];
  return counts.map((count, i) => {
    const row = rows[i];
    return isMarks(row, count) ? row : fresh(count);
  });
}

export function loadState(): Saved {
  const out = freshState();
  const saved = fieldsOf(read(STATE_KEY));
  if (saved === null) return out;
  out.mode = placeBelow(saved.get("mode"), MODES.length) ?? 0;
  out.heat = placeBelow(saved.get("heat"), HEATS.length) ?? 0;
  out.tonight = tonightOf(saved.get("tonight"));
  // The record of dealt lines is for one set of them: after QUESTIONS.md changes, every deck starts over.
  if (saved.get("version") !== VERSION) return out;
  out.cards = marksFor(saved.get("cards"), DECKS.map((deck) => deck.cards.length));
  out.forfeits = marksFor(saved.get("forfeits"), DECKS.map((deck) => deck.forfeits.length));
  return out;
}

/** Few flash writes for a run of changes: `soon` saves at once, or as soon as the last write is `gapMs` old. */
export interface Saver {
  soon(): void;
  /** Saves what is waiting, at once (leaving). */
  now(): void;
}

/** `put` writes the text away; `now` is the clock. Both are the bar's unless a test gives its own. */
export function createSaver(
  saved: Saved,
  gapMs: number,
  report: (err: unknown) => void,
  now: () => number = Date.now,
  put: (text: string) => void = (text) => write(STATE_KEY, text, report),
): Saver {
  const timer = createTimer();
  let dirty = false;
  let wroteAt = -Infinity;
  const flush = (): void => {
    timer.cancel();
    if (!dirty) return;
    dirty = false;
    wroteAt = now();
    put(JSON.stringify({ version: VERSION, ...saved }));
  };
  return {
    soon() {
      dirty = true;
      if (timer.pending) return;
      const wait = wroteAt + gapMs - now();
      if (wait <= 0) flush();
      else timer.start(wait, flush);
    },
    now: flush,
  };
}

export function isSet(flag: Flag): boolean {
  try {
    return localStorage.getItem(flag) !== null;
  } catch {
    return false;
  }
}

export function setFlag(flag: Flag, report: (err: unknown) => void): void {
  if (!isSet(flag)) write(flag, "1", report);
}

function read(key: string): unknown {
  try {
    const text = localStorage.getItem(key);
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

/** A write that reports a failure instead of stopping the app: what was not saved only comes back next time. */
function write(key: string, value: string, report: (err: unknown) => void): void {
  try {
    localStorage.setItem(key, value);
  } catch (err) {
    report(err);
  }
}
