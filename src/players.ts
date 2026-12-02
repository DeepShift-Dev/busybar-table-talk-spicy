// Who is playing, whose turn it is, and tonight's tally. Pure.
//
// With names set, each deal names the next player, in the order typed, and the tally is kept per player. Without
// names, the whole table shares one tally. The tally is tonight's, not forever's: it is kept when the app is closed
// and opened again, and starts from zero at 4 AM, when a game that ran past midnight is surely over.

export interface Tally {
  readonly answers: number;
  readonly forfeits: number;
}

/** Per player by name; the table's own under "" when no names are set. */
export type Tallies = ReadonlyMap<string, Tally>;

const ZERO: Tally = { answers: 0, forfeits: 0 };

/** A game night runs from this hour to the same hour the next day, in the bar's own time. */
const NIGHT_ENDS_AT_HOUR = 4;
const HOUR_MS = 3600000;

/** The game night a moment (ms since 1970) belongs to, as the date the night began: "2026-11-28" until 4 AM on the 29th. */
export function nightOf(ms: number): string {
  const day = new Date(ms - NIGHT_ENDS_AT_HOUR * HOUR_MS);
  const two = (n: number): string => (n < 10 ? `0${n}` : `${n}`);
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
}

/** The tallies as rows to save: [name, answers, forfeits]. */
export function rowsOf(tallies: Tallies): Array<[string, number, number]> {
  const rows: Array<[string, number, number]> = [];
  tallies.forEach((tally, who) => rows.push([who, tally.answers, tally.forfeits]));
  return rows;
}

/** The tallies from saved rows. */
export function talliesOf(rows: ReadonlyArray<readonly [string, number, number]>): Tallies {
  const tallies = new Map<string, Tally>();
  for (const [who, answers, forfeits] of rows) tallies.set(who, { answers, forfeits });
  return tallies;
}

/** Who plays at turn `turn`, or "" when no names are set. */
export function playerAt(names: readonly string[], turn: number): string {
  return names.length === 0 ? "" : names[turn % names.length];
}

/** The turn after `turn`. */
export function nextTurn(names: readonly string[], turn: number): number {
  return names.length === 0 ? 0 : (turn + 1) % names.length;
}

/** The tallies with one more answer or forfeit for `who`. */
export function count(tallies: Tallies, who: string, kind: keyof Tally): Tallies {
  const now = tallies.get(who) ?? ZERO;
  return new Map(tallies).set(who, { ...now, [kind]: now[kind] + 1 });
}

function total(tallies: Tallies, kind: keyof Tally): number {
  let sum = 0;
  tallies.forEach((tally) => (sum += tally[kind]));
  return sum;
}

/**
 * Tonight's tally in one line for the back display: each player's forfeits when they fit in `room` as `measure`
 * counts it, else the table's totals.
 */
export function tallyLine(names: readonly string[], tallies: Tallies, room: number, measure: (text: string) => number): string {
  const forfeits = total(tallies, "forfeits");
  const totals = `Tonight: ${total(tallies, "answers")} answered, ${forfeits} ${forfeits === 1 ? "forfeit" : "forfeits"}`;
  if (names.length === 0) return totals;
  const each = `Forfeits: ${names.map((name) => `${name} ${(tallies.get(name) ?? ZERO).forfeits}`).join("  ")}`;
  return measure(each) <= room ? each : totals;
}
