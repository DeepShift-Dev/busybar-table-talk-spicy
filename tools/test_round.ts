// Tests for the flow of the game (src/round.ts) away from the bar, run with Node 24 like the rules tests:
//
//     npm test        (or: node tools/test_round.ts)
//
// The round is given stand-ins for the parts that touch the bar (sounds, saving) and the real covers and roll; the
// timers are Node's mock timers, so a flicker or a whole fuse passes at once. The tip cards (covers.ts) and the saver
// (store.ts) are tested here too, as they run on timers.
import assert from "node:assert/strict";
import { mock } from "node:test";
import { createDice, fresh } from "../src/bag.ts";
import { DEFAULTS, type Config } from "../src/config.ts";
import { createCovers } from "../src/covers.ts";
import { createLaunch } from "../src/launch.ts";
import { intentFor } from "../src/input.ts";
import { DECKS } from "../src/decks.ts";
import { LAUNCH_HINTS } from "../src/front.ts";
import { nightOf } from "../src/players.ts";
import { createRoll } from "../src/roll.ts";
import { createRound, type Round } from "../src/round.ts";
import type { Player, Sound } from "../src/sound.ts";
import { NO_NIGHT, createSaver, isSet, setFlag, type Flag, type Saved, type Tonight } from "../src/store.ts";
import { BOOM_MS, CALM_MS, DEAL_MS, HINT_CARD_MS, REST_MS, SAVE_GAP_MS, STAMP_MS, TURN_MS } from "../src/timing.ts";

mock.timers.enable({ apis: ["setTimeout", "Date"] });

function table(config: Config, tonight: Tonight = NO_NIGHT) {
  const played: Sound[] = [];
  const sound: Player = { play: (s) => void played.push(s), stop: () => undefined };
  const saved: Saved = {
    mode: 0,
    heat: 1,
    cards: DECKS.map((deck) => fresh(deck.cards.length)),
    forfeits: DECKS.map((deck) => fresh(deck.forfeits.length)),
    tonight,
  };
  const roll = createRoll(() => undefined);
  const covers = createCovers(() => undefined, () => roll.stop());
  const round: Round = createRound({
    saved,
    saver: { soon: () => undefined, now: () => undefined },
    dice: createDice(3),
    sound,
    covers,
    roll,
    config: () => config,
    draw: () => undefined,
  });
  return { round, covers, played, saved };
}

/** The card before a question, then the flicker: each timer is set as the one before it fires, so each gets its own
 * tick (a timer set during a tick and due at its very end waits for the next). */
function toQuestion(): void {
  mock.timers.tick(TURN_MS);
  mock.timers.tick(DEAL_MS);
}

let passed = 0;
function test(name: string, run: () => void): void {
  run();
  passed += 1;
  console.log(`  ok  ${name}`);
}

test("Start on the dial: \"Your turn\" with no names set, a flicker, then a question, untimed when the fuse is off", () => {
  const { round, covers, played } = table(DEFAULTS);
  round.begin();
  assert.deepEqual(covers.current, { kind: "turn", name: "" });
  mock.timers.tick(TURN_MS);
  assert.equal(covers.current?.kind, "dealing");
  assert.deepEqual(played, ["flare"]);
  mock.timers.tick(DEAL_MS);
  assert.equal(covers.current, null);
  assert.equal(round.phase.kind, "question");
  assert.equal(round.fuse, null);
  round.stop();
});

test("Start on a question deals the next player's question straight away, and counts the answer", () => {
  const { round, covers } = table({ ...DEFAULTS, names: ["Pippa", "Theo"] });
  round.begin();
  assert.equal(covers.current?.kind, "turn");
  assert.equal(round.player, "Pippa");
  toQuestion();
  const first = round.phase;
  assert.equal(first.kind, "question");
  round.next();
  assert.equal(round.player, "Theo");
  assert.deepEqual(covers.current, { kind: "turn", name: "Theo" });
  toQuestion();
  assert.equal(round.phase.kind, "question");
  assert.notDeepEqual(round.phase, first);
  assert.equal(round.tallies.get("Pippa")?.answers, 1);
  round.stop();
});

test("Back on a question goes to the dial without a forfeit, and the same player goes again", () => {
  const { round } = table({ ...DEFAULTS, names: ["Pippa", "Theo"] });
  round.begin();
  toQuestion();
  round.toDial();
  assert.equal(round.phase.kind, "dial");
  assert.equal(round.player, "Pippa");
  assert.equal(round.tallies.get("Pippa")?.forfeits ?? 0, 0);
  round.stop();
});

test("OK passes into a forfeit; Start on it deals the next player's question; Back from one keeps the turn", () => {
  const { round, covers } = table({ ...DEFAULTS, names: ["Pippa", "Theo"] });
  round.begin();
  toQuestion();
  round.forfeit("pass");
  assert.equal(covers.current?.kind, "stamp");
  mock.timers.tick(STAMP_MS);
  assert.equal(round.phase.kind, "forfeit");
  assert.equal(round.tallies.get("Pippa")?.forfeits, 1);
  round.next();
  assert.equal(round.player, "Theo");
  toQuestion();
  assert.equal(round.phase.kind, "question");
  round.forfeit("pass");
  mock.timers.tick(STAMP_MS);
  round.toDial();
  assert.equal(round.phase.kind, "dial");
  assert.equal(round.player, "Theo", "Back counts nothing and passes nothing, on a forfeit as on a question");
  assert.equal(round.tallies.get("Theo")?.forfeits, 1);
  round.stop();
});

test("a press during the stamp or the blast ends it: the forfeit shows at once and nothing more happens", () => {
  const { round, covers } = table({ ...DEFAULTS, names: ["Pippa", "Theo"] });
  round.begin();
  toQuestion();
  round.forfeit("pass");
  assert.equal(covers.current?.kind, "stamp");
  covers.skip();
  assert.equal(covers.current, null);
  assert.equal(round.phase.kind, "forfeit");
  assert.equal(round.player, "Pippa");
  round.next();
  covers.skip();
  assert.equal(covers.current?.kind, "dealing", "the turn card gives way to the flicker");
  covers.skip();
  assert.equal(covers.current, null);
  assert.equal(round.phase.kind, "question", "and the flicker to Theo's question, which nothing skips");
  assert.equal(round.player, "Theo");
  round.stop();
});

test("a forfeit left alone for two minutes goes back to the dial; a control used on it waits another two", () => {
  const { round } = table({ ...DEFAULTS, names: ["Pippa", "Theo"] });
  round.begin();
  toQuestion();
  round.forfeit("pass");
  mock.timers.tick(STAMP_MS);
  mock.timers.tick(CALM_MS - STAMP_MS - 1000);
  assert.equal(round.phase.kind, "forfeit");
  round.touch();
  mock.timers.tick(CALM_MS - 1);
  assert.equal(round.phase.kind, "forfeit");
  mock.timers.tick(1);
  assert.equal(round.phase.kind, "dial");
  assert.equal(round.player, "Pippa", "as Back would: the turn stays");
  // A question is not a finished screen: it waits for its answer.
  round.begin();
  toQuestion();
  mock.timers.tick(CALM_MS * 2);
  assert.equal(round.phase.kind, "question");
  round.stop();
});

test("the dial left alone for 30 s settles; a control wakes it; it never settles under a card or on a question", () => {
  const { round } = table(DEFAULTS);
  round.resume();
  mock.timers.tick(REST_MS - 1);
  assert.equal(round.rested, false);
  mock.timers.tick(1);
  assert.equal(round.rested, true);
  round.touch();
  assert.equal(round.rested, false, "a press or a turn wakes it, and the wait starts again");
  mock.timers.tick(REST_MS - 100);
  // Start: the turn card covers the dial when the wait runs out, then the question shows.
  round.begin();
  mock.timers.tick(100);
  assert.equal(round.rested, false, "not under the turn card");
  mock.timers.tick(TURN_MS);
  mock.timers.tick(DEAL_MS);
  assert.equal(round.phase.kind, "question");
  mock.timers.tick(REST_MS * 2);
  assert.equal(round.rested, false, "a question waits for its answer");
  // Back to the dial: the wait starts again from there.
  round.toDial();
  mock.timers.tick(REST_MS);
  assert.equal(round.rested, true);
  round.stop();
});

test("tonight's tally and turn are kept in the saved game, and come back if it is still tonight", () => {
  const { round, saved } = table({ ...DEFAULTS, names: ["Pippa", "Theo"] });
  round.begin();
  toQuestion();
  round.next();
  toQuestion();
  round.forfeit("pass");
  mock.timers.tick(STAMP_MS);
  assert.deepEqual(saved.tonight, { night: nightOf(Date.now()), turn: 1, tallies: [["Pippa", 1, 0], ["Theo", 0, 1]] });
  round.stop();
  // Opened again tonight: the same tally, and Theo's turn.
  const again = table({ ...DEFAULTS, names: ["Pippa", "Theo"] }, saved.tonight);
  assert.equal(again.round.player, "Theo");
  assert.equal(again.round.tallies.get("Pippa")?.answers, 1);
  again.round.stop();
  // From another night: a fresh tally, the first name's turn.
  const later = table({ ...DEFAULTS, names: ["Pippa", "Theo"] }, { ...saved.tonight, night: "2001-01-01" });
  assert.equal(later.round.player, "Pippa");
  assert.equal(later.round.tallies.size, 0);
  later.round.stop();
});

test("at 4 AM tonight's game is over, even mid-game: the tally starts from zero and the first name has the turn", () => {
  mock.timers.setTime(new Date(2026, 10, 29, 3, 58).getTime());
  const { round } = table({ ...DEFAULTS, names: ["Pippa", "Theo"] });
  round.begin();
  toQuestion();
  round.next();
  assert.equal(round.player, "Theo");
  assert.equal(round.tallies.get("Pippa")?.answers, 1);
  mock.timers.tick(2 * 60000);
  assert.equal(round.tallies.size, 0);
  assert.equal(round.player, "Pippa");
  round.stop();
});

test("the tip cards: each press moves on one card, the time moves them too, Back ends them", () => {
  const covers = createCovers(() => undefined, () => undefined);
  const ends: string[] = [];
  covers.tips(LAUNCH_HINTS, () => ends.push("shown"), () => ends.push("away"));
  const card = () => (covers.current?.kind === "hint" ? LAUNCH_HINTS.indexOf(covers.current.hint) : -1);
  assert.equal(card(), 0);
  covers.skip();
  assert.equal(card(), 1, "a press moves on one card, not all of them");
  mock.timers.tick(HINT_CARD_MS);
  assert.equal(card(), 2, "and the cards still move on by themselves");
  assert.deepEqual(ends, []);
  covers.skip();
  assert.equal(card(), -1);
  assert.deepEqual(ends, ["shown"], "the last card shown ends them");
  covers.tips(LAUNCH_HINTS, () => ends.push("shown"), () => ends.push("away"));
  covers.away();
  assert.equal(covers.current, null);
  assert.deepEqual(ends, ["shown", "away"]);
  covers.away();
  assert.deepEqual(ends, ["shown", "away"], "Back with no tips up is not theirs");
  // Time alone shows every card, then ends them.
  covers.tips(LAUNCH_HINTS, () => ends.push("shown"), () => ends.push("away"));
  for (let i = 0; i < LAUNCH_HINTS.length; i += 1) mock.timers.tick(HINT_CARD_MS);
  assert.deepEqual(ends, ["shown", "away", "shown"]);
});

test("the game is saved at the first change, then at most every two seconds while changes go on", () => {
  const writes: number[] = [];
  const saved = table(DEFAULTS).saved;
  const saver = createSaver(saved, SAVE_GAP_MS, () => undefined, Date.now, () => void writes.push(Date.now()));
  const start = Date.now();
  saver.soon();
  assert.deepEqual(writes, [start], "the first change, at once");
  mock.timers.tick(500);
  saver.soon();
  saver.soon();
  assert.equal(writes.length, 1);
  mock.timers.tick(SAVE_GAP_MS - 500);
  assert.deepEqual(writes, [start, start + SAVE_GAP_MS], "the run of changes, together, two seconds on");
  mock.timers.tick(10000);
  saver.soon();
  assert.equal(writes.length, 3, "a change after a quiet spell, at once again");
  saver.now();
  assert.equal(writes.length, 3, "nothing waiting: nothing written");
  saver.soon();
  saver.now();
  assert.equal(writes.length, 4, "leaving writes what waits");
});

test("with the fuse on, it burns while the question shows and ends in a forfeit", () => {
  const { round, covers } = table({ ...DEFAULTS, fuseMs: 30000 });
  round.begin();
  toQuestion();
  assert.ok(round.fuse !== null && round.fuse.left === 72);
  mock.timers.tick(30000);
  assert.equal(covers.current?.kind, "boom");
  mock.timers.tick(BOOM_MS);
  assert.equal(round.phase.kind, "forfeit");
  round.stop();
});

test("answering stops the fuse: the next question gets a whole one", () => {
  const { round, covers } = table({ ...DEFAULTS, fuseMs: 30000 });
  round.begin();
  toQuestion();
  mock.timers.tick(20000);
  round.next();
  assert.deepEqual(covers.current, { kind: "turn", name: "" }, "the card comes before every question");
  toQuestion();
  assert.equal(round.phase.kind, "question");
  assert.ok(round.fuse !== null && round.fuse.left === 72);
  mock.timers.tick(20000);
  assert.equal(round.phase.kind, "question", "the first fuse's time does not carry over");
  round.stop();
});

test("the adults-only card opens every launch: only Start/Pause gets past it, and the answer is never saved", () => {
  // The bar's storage, as the app sees it.
  const kept = new Map<string, string>();
  const real = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  } as Storage;
  try {
    const launchOnce = () => {
      const { round, covers } = table(DEFAULTS);
      const launch = createLaunch({ covers, seen: isSet, sawTips: (flag: Flag) => setFlag(flag, () => undefined), resume: () => round.resume() });
      launch.welcome();
      return { covers, launch, round };
    };
    for (const first of [true, false]) {
      const { covers, launch, round } = launchOnce();
      // Up at launch, and it stays: time passes, and OK and the wheel mean nothing on it.
      assert.equal(covers.current?.kind, "gate");
      mock.timers.tick(10 * 60 * 1000);
      assert.equal(covers.current?.kind, "gate");
      for (const control of [{ kind: "ok" }, { kind: "turn", delta: 1 }, { kind: "turn", delta: -1 }] as const) {
        assert.equal(intentFor(control, "dial", "gate").kind, "none");
      }
      assert.equal(intentFor({ kind: "back" }, "dial", "gate").kind, "leave");
      assert.equal(intentFor({ kind: "start" }, "dial", "gate").kind, "agree");
      // Start/Pause: the first launch's tips, or straight to the dial once they were seen.
      launch.agree();
      assert.equal(launch.agreed, true);
      if (first) {
        assert.equal(covers.current?.kind, "hint");
        for (let i = 0; i < LAUNCH_HINTS.length; i += 1) mock.timers.tick(HINT_CARD_MS);
      }
      assert.equal(covers.current, null);
      assert.equal(round.phase.kind, "dial");
    }
    // Only the tips were remembered; the card's answer never was, so a third launch asks again.
    assert.deepEqual([...kept.keys()], ["hints"]);
    assert.equal(launchOnce().covers.current?.kind, "gate");
  } finally {
    globalThis.localStorage = real;
  }
});

mock.timers.reset();
console.log(`${passed} round tests passed`);
