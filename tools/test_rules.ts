// Tests for Table Talk Spicy's rules, run outside the bar with Node 24 (it runs TypeScript as it is):
//
//     npm test        (or: node tools/test_rules.ts)
//
// They cover the pure modules: what a control means (controls.ts, input.ts), the heat dial (dial.ts), dealing
// without repeats (bag.ts, dealer.ts), the fuse (fuse.ts), turns and the tally (players.ts), the settings
// (config.ts), rolling a long text (roll.ts), text fitting (fonts.ts), the layout's margins (front.ts, back.ts) and
// the generated decks.
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { countOpen, createDice, fresh, mark } from "../src/bag.ts";
import { DEFAULTS, readConfig, readNames } from "../src/config.ts";
import { createControls, type Control } from "../src/controls.ts";
import { dealFrom } from "../src/dealer.ts";
import { DECKS, HEATS, LEADS, MODES } from "../src/decks.ts";
import { deckAt, deckTitle, pushAtStop, switchMode, turnHeat } from "../src/dial.ts";
import { advance, textWidth, wrap } from "../src/fonts.ts";
import { BUTTON_BLUE, controlParts } from "../src/buttons.ts";
import type { Element } from "../src/screen.ts";
import { FUSE_PX, WARN_MS, fuseLeft, nextChange, secondsLeft } from "../src/fuse.ts";
import { TURN_GUARD_MS, createTurnGuard, intentFor, type Cover, type Place } from "../src/input.ts";
import { count, nextTurn, nightOf, playerAt, rowsOf, tallyLine, talliesOf, type Tallies } from "../src/players.ts";
import { createRoll, nextStop, stayAt } from "../src/roll.ts";
import { BOOM_MS, DEAL_MS, PAGE_MS, STAMP_MS } from "../src/timing.ts";
import { ANIM_MS } from "../src/anim-lengths.ts";
import { SOUND_MS } from "../src/sound-lengths.ts";
import { BACK_ROOM, HELP_LINES, headerRight } from "../src/back.ts";
import { backOf, frontOf, helpOf, type Overlay, type Phase, type Scene } from "../src/frames.ts";
import { NO_NIGHT, tonightOf } from "../src/store.ts";
import { LAUNCH_HINTS, ROUND_HINTS, TITLE_ROOM, YOUR_TURN, dialFront, fitsAsTitle, forfeitFront, forfeitHeader, gateFront, hintFront, maxOffset, pageStep, questionFront, reshuffled, turnFront } from "../src/front.ts";

let passed = 0;
function test(name: string, run: () => void): void {
  run();
  passed += 1;
  console.log(`  ok  ${name}`);
}

const dice = createDice(7);
const START: Control = { kind: "start" };
const OK: Control = { kind: "ok" };
const BACK: Control = { kind: "back" };
const CLOCKWISE: Control = { kind: "turn", delta: 1 };
const ANTICLOCKWISE: Control = { kind: "turn", delta: -1 };
const kindOf = (control: Control, place: Place, cover: Cover = null): string => intentFor(control, place, cover).kind;

// ---------------------------------------------------------------- controls

test("a short press is a press; a held one counts once, the moment it turns long; Back held is the bar's", () => {
  const read = createControls();
  assert.equal(read({ key: "start", action: "press" }), null);
  assert.deepEqual(read({ key: "start", action: "short" }), START);
  assert.equal(read({ key: "start", action: "release" }), null, "a release after a short press is not a second press");
  // Held: press, long at 0.3 s, then repeats until let go. It counts at long, and only then.
  const held = [
    read({ key: "ok", action: "press" }),
    read({ key: "ok", action: "long" }),
    read({ key: "ok", action: "repeat" }),
    read({ key: "ok", action: "repeat" }),
    read({ key: "ok", action: "release" }),
  ];
  assert.deepEqual(held, [null, OK, null, null, null]);
  assert.deepEqual(read({ key: "start", action: "long" }), START);
  assert.equal(read({ key: "back", action: "long" }), null);
  assert.equal(read({ key: "back", action: "release" }), null);
  assert.deepEqual(read({ key: "back", action: "short" }), BACK);
  assert.deepEqual(read({ key: "encoder", action: "counterclockwise", delta: -1 }), { kind: "turn", delta: -1 });
});

test("on the dial: the wheel is the heat, Start deals, OK switches the mode, Back leaves", () => {
  assert.deepEqual(intentFor(CLOCKWISE, "dial", null), { kind: "heat", delta: 1 });
  assert.equal(kindOf(START, "dial"), "deal");
  assert.equal(kindOf(OK, "dial"), "mode");
  assert.equal(kindOf(BACK, "dial"), "leave");
});

test("on a question: Start is answered (the next comes), OK passes, Back goes to the dial, the wheel moves a line", () => {
  assert.equal(kindOf(START, "question"), "answered");
  assert.equal(kindOf(OK, "question"), "pass");
  assert.equal(kindOf(BACK, "question"), "dial");
  assert.deepEqual(intentFor(CLOCKWISE, "question", null), { kind: "line", delta: 1 });
});

test("on a forfeit: Start is done (the next comes), OK another, Back the dial", () => {
  assert.equal(kindOf(START, "forfeit"), "done");
  assert.equal(kindOf(OK, "forfeit"), "another");
  assert.equal(kindOf(BACK, "forfeit"), "dial");
});

test("nothing happens before the adults-only card is confirmed: Start/Pause goes on, Back leaves, OK and the wheel do nothing", () => {
  assert.equal(kindOf(START, "dial", "gate"), "agree");
  assert.equal(kindOf(BACK, "dial", "gate"), "leave");
  assert.equal(kindOf(OK, "dial", "gate"), "none");
  assert.equal(kindOf(CLOCKWISE, "dial", "gate"), "none");
  assert.equal(kindOf(ANTICLOCKWISE, "dial", "gate"), "none");
  // That the card opens every launch and its answer is never saved: tools/test_round.ts.
});

test("a press during an animation or a card ends it at once, and Back goes to the dial", () => {
  for (const cover of ["dealing", "boom", "stamp", "turn", "toast"] as const) {
    for (const place of ["dial", "question", "forfeit"] as const) {
      assert.equal(kindOf(START, place, cover), "go on", cover);
      assert.equal(kindOf(OK, place, cover), "go on", cover);
      assert.equal(kindOf(CLOCKWISE, place, cover), "go on", cover);
      assert.equal(kindOf(BACK, place, cover), "dial", cover);
    }
  }
});

test("on the tips every press moves on one card, and Back ends them", () => {
  for (const control of [START, OK, CLOCKWISE]) assert.equal(kindOf(control, "dial", "hint"), "go on");
  assert.equal(kindOf(BACK, "dial", "hint"), "end tips");
});

test("a turn that ended a cover lets the rest of that turn go, for 0.6 s", () => {
  let now = 1000;
  const guard = createTurnGuard(() => now);
  assert.equal(guard.lets(), true);
  guard.used();
  now += 65;
  assert.equal(guard.lets(), false, "the next step of the same turn");
  now += TURN_GUARD_MS - 66;
  assert.equal(guard.lets(), false);
  now += 1;
  assert.equal(guard.lets(), true, "a new turn");
});

// ---------------------------------------------------------------- the dial

test("the heat stops at Mild and Hot; the mode switches back and forth", () => {
  assert.equal(turnHeat(0, -1), 0);
  assert.equal(turnHeat(0, 1), 1);
  assert.equal(turnHeat(1, 5), 2);
  assert.equal(turnHeat(2, 1), 2);
  assert.equal(switchMode(switchMode(0)), 0);
  assert.equal(deckTitle(deckAt(1, 2)), "Date Night: Hot");
});

test("a turn past Mild or Hot pushes against the stop, and the heat's name nudges a pixel that way, clear of the rest", () => {
  const last = HEATS.length - 1;
  assert.equal(pushAtStop(0, -1), -1);
  assert.equal(pushAtStop(last, 1), 1);
  assert.equal(pushAtStop(last, 4), 1);
  assert.equal(pushAtStop(0, 1), 0);
  assert.equal(pushAtStop(1, -1), 0);
  assert.equal(pushAtStop(last, -1), 0);
  assert.equal(pushAtStop(0, 0), 0);
  for (const [heat, push] of [[0, -1], [last, 1]]) {
    const still = dialFront(0, heat, HEATS[heat], MODES[0], "#FF3040FF");
    const pushed = dialFront(0, heat, HEATS[heat], MODES[0], "#FF3040FF", push);
    const word = (frame: typeof still) => frame.find((e) => e.id === "t0");
    const at = (frame: typeof still) => { const e = word(frame); return e && "x" in e ? e.x : NaN; };
    assert.equal(at(pushed) - at(still), push, "only a pixel, the way of the turn");
    // Nothing else moves, and the word stays clear of the icon (12 px wide from x = 1) and of the meter.
    assert.deepEqual(pushed.filter((e) => e.id !== "t0"), still.filter((e) => e.id !== "t0"));
    const meter = Math.min(...pushed.filter((e) => e.id.startsWith("m")).map((e) => ("x" in e ? e.x : 99)));
    assert.ok(at(pushed) >= 14, HEATS[heat]);
    assert.ok(at(pushed) + textWidth(HEATS[heat], "bold") < meter - 1, HEATS[heat]);
  }
});

test("a dial left alone settles at Hot only: the blaze plays down to embers once and stays still", () => {
  const hot = HEATS.length - 1;
  const iconOf = (mode: number, heat: number, rest: boolean) => {
    const e = dialFront(mode, heat, HEATS[heat], MODES[mode], "#FF3040FF", 0, rest).find((x) => x.id === "icon");
    return e && "path" in e && "loop" in e ? { path: e.path, loop: e.loop } : null;
  };
  for (const mode of [0, 1]) {
    assert.deepEqual(iconOf(mode, hot, false), { path: `animations/heat_${mode}${hot}.anim`, loop: true });
    assert.deepEqual(iconOf(mode, hot, true), { path: `animations/heat_${mode}${hot}_rest.anim`, loop: false });
    assert.ok(existsSync(new URL(`../src/animations/heat_${mode}${hot}_rest.anim`, import.meta.url)), "tools/make_art.py drew it");
    // Mild and Medium keep their gentle loops.
    for (let heat = 0; heat < hot; heat += 1) {
      assert.deepEqual(iconOf(mode, heat, true), { path: `animations/heat_${mode}${heat}.anim`, loop: true });
    }
  }
  // Only the icon changes: the words and the meter stay as they are.
  const still = dialFront(0, hot, HEATS[hot], MODES[0], "#FF3040FF", 0, false).filter((e) => e.id !== "icon");
  assert.deepEqual(dialFront(0, hot, HEATS[hot], MODES[0], "#FF3040FF", 0, true).filter((e) => e.id !== "icon"), still);
});

// ---------------------------------------------------------------- dealing

test("a deck deals each line once, then starts over, never opening with the last one", () => {
  const n = 9;
  let used = fresh(n);
  const seen = new Set<number>();
  let last = -1;
  for (let i = 0; i < n; i += 1) {
    const dealt = dealFrom(used, n, last, dice);
    assert.equal(dealt.reshuffled, false);
    seen.add(dealt.index);
    used = dealt.used;
    last = dealt.index;
  }
  assert.equal(seen.size, n);
  for (let round = 0; round < 50; round += 1) {
    const again = dealFrom(used, n, last, dice);
    assert.equal(again.reshuffled, true);
    assert.notEqual(again.index, last);
    assert.equal(countOpen(again.used, null), n - 1);
  }
});

test("another forfeit is never the one refused, even from a used-up deck", () => {
  const n = 4;
  for (let round = 0; round < 40; round += 1) {
    assert.notEqual(dealFrom(mark(fresh(n), 2), n, 2, dice).index, 2);
    assert.notEqual(dealFrom("1111", n, 1, dice).index, 1);
  }
  assert.equal(dealFrom("1", 1, 0, dice).index, 0);
});

// ---------------------------------------------------------------- the fuse

test("the fuse burns from whole to nothing, a pixel at a time", () => {
  const length = 45000;
  assert.equal(fuseLeft(0, length), FUSE_PX);
  assert.equal(fuseLeft(1, length), FUSE_PX);
  assert.equal(fuseLeft(length / 2, length), FUSE_PX / 2);
  assert.equal(fuseLeft(length - 1, length), 1);
  assert.equal(fuseLeft(length, length), 0);
  let elapsed = 0;
  let steps = 0;
  let previous = FUSE_PX;
  while (elapsed < length) {
    elapsed += nextChange(elapsed, length);
    const left = fuseLeft(elapsed, length);
    assert.ok(previous - left <= 1, "never more than a pixel at once");
    previous = left;
    steps += 1;
  }
  assert.equal(previous, 0);
  // A pixel each 625 ms and a wake-up each second, never more often than that.
  assert.ok(steps <= FUSE_PX + length / 1000 + 1, `${steps} wake-ups`);
});

test("its seconds count down, rounded up, and the warning is the last five", () => {
  assert.equal(secondsLeft(0, 30000), 30);
  assert.equal(secondsLeft(29001, 30000), 1);
  assert.equal(secondsLeft(30000, 30000), 0);
  assert.equal(WARN_MS, 5000);
  assert.equal(nextChange(24990, 30000) <= 10, true);
});

// ---------------------------------------------------------------- turns and the tally

test("turns go round the names in order; no names means one table", () => {
  const names = ["Pippa", "Theo", "Noor"];
  assert.equal(playerAt(names, 0), "Pippa");
  assert.equal(playerAt(names, nextTurn(names, 2)), "Pippa");
  assert.equal(playerAt([], 4), "");
  assert.equal(nextTurn([], 3), 0);
});

test("a game night runs from 4 AM to 4 AM: tonight's tally is kept across midnight and starts over at 4", () => {
  const at = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute).getTime();
  assert.equal(nightOf(at(28, 20)), "2026-11-28");
  assert.equal(nightOf(at(29, 0, 30)), "2026-11-28", "past midnight is still tonight");
  assert.equal(nightOf(at(29, 3, 59)), "2026-11-28");
  assert.equal(nightOf(at(29, 4, 0)), "2026-11-29", "4 AM starts a new night");
  assert.equal(nightOf(new Date(2027, 0, 1, 2).getTime()), "2026-12-31");
  const tallies: Tallies = count(count(new Map(), "Pippa", "answers"), "Theo", "forfeits");
  assert.deepEqual(talliesOf(rowsOf(tallies)), tallies);
  // Read back checked: a good night comes back whole, anything odd starts from zero.
  const good = { night: "2026-11-28", turn: 1, tallies: [["Pippa", 3, 1], ["", 0, 2]] };
  assert.deepEqual(tonightOf(good), good);
  for (const odd of [null, "x", { night: 5, turn: 0, tallies: [] }, { ...good, turn: -1 }, { ...good, tallies: [["Pippa", 1.5, 0]] }, { ...good, tallies: [["Pippa", 1]] }, { ...good, tallies: "x" }]) {
    assert.deepEqual(tonightOf(odd), NO_NIGHT, JSON.stringify(odd));
  }
});

test("the tally counts per player and falls back to totals when it does not fit", () => {
  let tallies: Tallies = new Map();
  tallies = count(tallies, "Theo", "forfeits");
  tallies = count(tallies, "Theo", "forfeits");
  tallies = count(tallies, "Pippa", "answers");
  const measure = (line: string): number => textWidth(line, "small");
  assert.equal(tallyLine(["Pippa", "Theo"], tallies, 140, measure), "Forfeits: Pippa 0  Theo 2");
  assert.equal(tallyLine(["Pippa", "Theo"], tallies, 40, measure), "Tonight: 1 answered, 2 forfeits");
  assert.equal(tallyLine([], count(new Map(), "", "answers"), 140, measure), "Tonight: 1 answered, 0 forfeits");
});

// ---------------------------------------------------------------- settings

test("Show tips: Once unless the bar says Always", () => {
  assert.equal(DEFAULTS.alwaysTips, false);
  assert.equal(readConfig({}).alwaysTips, false);
  assert.equal(readConfig({ tips: "once" }).alwaysTips, false);
  assert.equal(readConfig({ tips: "always" }).alwaysTips, true);
  assert.equal(readConfig({ tips: 3 }).alwaysTips, false);
});

test("settings: no fuse by default, fuse lengths, names cleaned, defaults for anything odd", () => {
  assert.equal(readConfig({}).fuseMs, 0);
  assert.equal(readConfig({ fuse: "30" }).fuseMs, 30000);
  assert.equal(readConfig({ fuse: "45" }).fuseMs, 45000);
  assert.equal(readConfig({ fuse: "off" }).fuseMs, 0);
  assert.equal(readConfig({ fuse: "7" }).fuseMs, 0);
  assert.equal(readConfig({ sounds: false }).sounds, false);
  assert.deepEqual(readNames(" Pippa, Theo ,, Pippa, Alexandria"), ["Pippa", "Theo", "Alexandr"]);
  assert.deepEqual(readNames(42), []);
});

// ---------------------------------------------------------------- rolling and fitting

test("a long text moves two lines at a time, then back to the top; three lines show 1-2, then 2-3", () => {
  // Four lines: 1-2, then 3-4.
  assert.equal(maxOffset(4), 16);
  assert.equal(pageStep(), 16);
  assert.equal(nextStop(0, maxOffset(4), pageStep()), 16);
  assert.equal(nextStop(16, maxOffset(4), pageStep()), 0);
  // Three lines: the second view is lines 2 and 3, so the display stays full.
  assert.equal(nextStop(0, maxOffset(3), pageStep()), 8);
  assert.equal(nextStop(8, maxOffset(3), pageStep()), 0);
  // Two lines or one stand still.
  assert.equal(maxOffset(2), 0);
  assert.equal(maxOffset(1), 0);
  // Under the fuse the lines are 7 rows apart, so the moves are shorter.
  assert.equal(maxOffset(4, true), 14);
  assert.equal(pageStep(true), 14);
  assert.equal(nextStop(0, maxOffset(3, true), pageStep(true)), 7);
  assert.ok(stayAt(0, 3000) > stayAt(16, 3000));
  // The pace from play testing (Nov 30): a pair stays a little under 3 s, the first a little longer.
  assert.equal(PAGE_MS, 2500);
  assert.equal(stayAt(0, PAGE_MS), 3250);
  assert.equal(stayAt(16, PAGE_MS), 2500);
});

test("a short text after a long one stands still, even when the wheel turns; a turn says whether it moved", () => {
  const roll = createRoll(() => undefined);
  roll.go(16, 8, 0);
  assert.equal(roll.nudge(-1), false, "already at the top");
  assert.equal(roll.nudge(1), true);
  assert.ok(roll.offset > 0);
  roll.reset();
  assert.equal(roll.nudge(1), false);
  assert.equal(roll.offset, 0);
  roll.stop();
});

test("a turn past the top or bottom of a question or forfeit nudges its text a pixel that way, inside the margins", () => {
  const ys = (frame: ReturnType<typeof questionFront>) => frame.filter((e) => e.type === "text").map((e) => ("y" in e ? e.y : NaN));
  const cards = ["Confess:|a crush you never told", "Hum a song until|someone guesses it.", "Would you rather|have your love life|made into a movie|or a song?"];
  for (const card of cards) {
    const lines = card.split("|").length;
    const bottom = Math.max(0, lines - 2) * 8;
    const still = questionFront(card, true, "#FF2030FF", bottom, null);
    const past = questionFront(card, true, "#FF2030FF", bottom + 1, null);
    assert.deepEqual(ys(past), ys(still).map((y) => y - 1), `${card}: up a pixel past the bottom`);
    const top = questionFront(card, true, "#FF2030FF", 0, null);
    const above = questionFront(card, true, "#FF2030FF", -1, null);
    assert.deepEqual(ys(above), ys(top).map((y) => y + 1), `${card}: down a pixel past the top`);
    for (const frame of [past, above]) {
      const roll = frame.find((e) => e.id === "roll");
      if (roll !== undefined && roll.type === "rectangle") assert.ok(roll.y >= 1 && roll.y + roll.height <= 15, card);
    }
  }
  const single = forfeitFront("Sing it.", "", -1);
  assert.equal(single.filter((e) => e.type === "text").length, 2);
});

test("wrap breaks at spaces within the room", () => {
  for (const line of wrap("Would you rather have a phone-free weekend or a plan-free night?", 140, "bold")) {
    assert.ok(textWidth(line, "bold") <= 140, line);
  }
});

// ---------------------------------------------------------------- the decks

test("every mode has every heat, in order, and the game opens on the mildest", () => {
  assert.equal(DECKS.length, MODES.length * HEATS.length);
  DECKS.forEach((deck, i) => assert.equal(deckAt(deck.mode, deck.heat), i));
  assert.equal(DECKS[deckAt(0, 0)].about.length > 0, true);
});

test("every question fits four lines and every forfeit three, on the front and the back", () => {
  for (const deck of DECKS) {
    assert.ok(deck.cards.length >= 12 && deck.forfeits.length >= 6);
    for (const [lines, most] of [...deck.cards.map((c) => [c, 4] as const), ...deck.forfeits.map((f) => [f, 3] as const)]) {
      const parts = lines.split("|");
      assert.ok(parts.length <= most, lines);
      for (const part of parts) assert.ok(textWidth(part, "small") <= 70, part);
      assert.ok(wrap(parts.join(" "), 140, "bold").length <= 3, lines);
    }
    for (const card of deck.cards) {
      const lead = LEADS.find((l) => card.startsWith(`${l} `) || card.startsWith(`${l}|`));
      if (lead !== undefined) assert.equal(card.split("|")[0], lead, card);
    }
  }
});

// ---------------------------------------------------------------- margins and fitting

/** Every lit column a frame's front elements could reach: rectangles exactly, text by its width. */
function rightmost(frame: ReturnType<typeof questionFront>): number {
  let right = 0;
  for (const e of frame) {
    if (e.display === "back") continue;
    if (e.type === "rectangle") right = Math.max(right, e.x + e.width - 1);
    if (e.type === "text") right = Math.max(right, e.x + textWidth(e.text, "small") - 1);
  }
  return right;
}

test("the lengths the app plays sounds and animations by are the files' own lengths", () => {
  // Each .snd is 16-bit mono at 44100 a second, with no header.
  for (const [name, ms] of Object.entries(SOUND_MS)) {
    const bytes = statSync(new URL(`../src/sounds/${name}.snd`, import.meta.url)).size;
    assert.equal(Math.round(bytes / 2 / 44.1), ms, name);
  }
  // The flicker, the blast and the stamp, as tools/make_art.py wrote them.
  assert.deepEqual([DEAL_MS, BOOM_MS, STAMP_MS], [ANIM_MS.flicker, ANIM_MS.boom, ANIM_MS.stamp]);
  for (const name of ["flicker_00", "flicker_12", "boom_0", "boom_1", "stamp_0", "stamp_1"]) {
    assert.ok(existsSync(new URL(`../src/animations/${name}.anim`, import.meta.url)), name);
  }
});

test("tips: every card pictures its button, and its two lines fit beside it, at most 56 px each in small", () => {
  // The words run from x 15 to x 70, leaving the 1 px margin on the right.
  assert.equal(TITLE_ROOM, 56);
  const pictureOf: Record<string, string> = { "Turn wheel": "hint_wheel", "Press Start": "hint_start", "Press OK": "hint_ok", "Press Back": "hint_back" };
  for (const hint of [...LAUNCH_HINTS, ...ROUND_HINTS]) {
    assert.equal(hint.picture, pictureOf[hint.control], hint.control);
    assert.ok(existsSync(new URL(`../src/animations/${hint.picture}.anim`, import.meta.url)), "tools/make_art.py drew it");
    for (const line of [hint.control, hint.effect]) assert.ok(textWidth(line, "small") <= 56, `${line}: ${textWidth(line, "small")} px`);
    // The picture in the 12x16 corner at the left, the control and what it does beside it from x 15.
    const [picture, ...words] = hintFront(hint);
    assert.deepEqual([picture.type, picture.x, picture.y], ["animation", 1, 1]);
    assert.deepEqual([words[0].type, words[0].x, words.at(-1)?.type, words.at(-1)?.x], ["text", 15, "text", 15]);
  }
});

/** A frame's text on one line (same y), in order: each piece's words, colour and x. */
function pieces(frame: Element[], y: number): { text: string; color: string; x: number }[] {
  return frame
    .filter((e) => e.type === "text" && e.y === y)
    .map((e) => e as { text: string; color: string; x: number })
    .map(({ text, color, x }) => ({ text, color, x }))
    .sort((a, b) => a.x - b.x);
}

test("button words: every control named on the front is drawn in button blue, the rest as before, side by side", () => {
  assert.deepEqual(controlParts("Press Start"), [{ text: "Press ", control: false }, { text: "Start", control: true }]);
  assert.deepEqual(controlParts("Start: all 18+"), [{ text: "Start", control: true }, { text: ": all 18+", control: false }]);
  assert.deepEqual(controlParts("Hold OK to Back"), [{ text: "Hold OK", control: true }, { text: " to ", control: false }, { text: "Back", control: true }]);
  // "Turn wheel" names the wheel by its turn; "turn" in lower case, as in "your turn", is not a control.
  assert.deepEqual(controlParts("your turn"), [{ text: "your turn", control: false }]);
  const lines: [Element[], number, string, string][] = [
    ...[...LAUNCH_HINTS, ...ROUND_HINTS].map((hint): [Element[], number, string, string] => [hintFront(hint), -1, hint.control, "#FFFFFFFF"]),
    [gateFront(), 7, "Start: all 18+", "#FFFFFFFF"],
  ];
  for (const [frame, y, line, color] of lines) {
    const drawn = pieces(frame, y);
    assert.equal(drawn.map((p) => p.text).join(" ").replace(" :", ":"), line, line);
    let x = 15;
    for (const part of controlParts(line)) {
      const word = part.text.trim();
      const piece = drawn.find((p) => p.text === word);
      x += advance(part.text.slice(0, part.text.length - part.text.trimStart().length), "small");
      assert.ok(piece !== undefined, `${line}: ${word}`);
      assert.equal(piece.color, part.control ? BUTTON_BLUE : color, `${line}: ${word}`);
      // No gap and no overlap: each piece starts where the letters before it end, spaces included.
      assert.equal(piece.x, x, `${line}: ${word} at x`);
      x += advance(part.text.trimStart(), "small");
    }
    // Still within the 56 px beside the picture.
    assert.ok(x - 1 - 15 <= TITLE_ROOM, line);
    assert.ok(drawn.some((p) => p.color === BUTTON_BLUE), `${line} names a control`);
  }
  assert.equal(BUTTON_BLUE, "#66CCFFFF");
});

test("every bold title fits beside its icon, and none has a tail to touch the line below", () => {
  for (const title of [...HEATS, reshuffled(0, 0, "#FFFFFFFF").title]) assert.ok(fitsAsTitle(title), title);
  // A name with a tail, or too wide, takes the two small lines instead.
  const bold = (frame: ReturnType<typeof turnFront>) => frame.some((e) => e.type === "text" && e.font === "bold");
  assert.equal(bold(turnFront("Pippa")), false);
  assert.equal(bold(turnFront("Theo")), true);
  assert.equal(bold(turnFront("Isabella")), true);
  assert.equal(bold(turnFront("Benjamin")), false);
  assert.equal(bold(turnFront("WWWWWWWW")), false);
  // With no names, "Your turn" stands alone in large letters: nothing under it for its tails to reach.
  const solo = turnFront("");
  assert.equal(bold(solo), true);
  assert.deepEqual(solo.filter((e) => e.type === "text").map((e) => e.type === "text" && e.text), [YOUR_TURN]);
  assert.ok(textWidth(YOUR_TURN, "bold") <= TITLE_ROOM);
});

test("the turn card shows a flame in Party and a heart in flames in Date Night", () => {
  const pictureOf = (frame: Element[]) => frame.find((e) => e.id === "icon");
  for (const name of ["", "Pippa", "Isabella"]) {
    assert.equal((pictureOf(turnFront(name, 0)) as { path: string }).path, "animations/flame.anim");
    assert.equal((pictureOf(turnFront(name, 1)) as { path: string }).path, "animations/flame_heart.anim");
  }
  assert.ok(existsSync(new URL("../src/animations/flame_heart.anim", import.meta.url)), "tools/make_art.py drew it");
});

test("a rolling text keeps a free column before its bar, and the bar keeps the margins", () => {
  const long = "Would you rather|have your love life|made into a movie|or a song?";
  for (let offset = 0; offset <= 16; offset += 8) {
    const frame = questionFront(long, true, "#FF2030FF", offset, null);
    const roll = frame.find((e) => e.id === "roll");
    assert.ok(roll !== undefined && roll.type === "rectangle");
    assert.equal(roll.x, 70);
    assert.ok(roll.y >= 1 && roll.y + roll.height - 1 <= 14, `rows ${roll.y} to ${roll.y + roll.height - 1}`);
    const words = frame.filter((e) => e.type === "text");
    for (const w of words) assert.ok(w.type === "text" && w.x + textWidth(w.text, "small") - 1 <= 68, w.id);
  }
  assert.ok(rightmost(forfeitFront("Sing the chorus|of a love song,|with feeling.", "Isabella", 0)) <= 70);
});

test("with the fuse off a question is its text alone; with it on, the fuse burns along the top row", () => {
  const off = questionFront("Confess:|a crush you never told", true, "#FF2030FF", 0, null);
  assert.ok(off.every((e) => e.type === "text"));
  assert.deepEqual(off.map((e) => e.y), [-1, 7]);
  const lit = questionFront("Confess:|a crush you never told", true, "#FF2030FF", 0, { left: 72, seconds: 30, warning: false });
  const fuse = lit.find((e) => e.id === "fuse");
  assert.ok(fuse !== undefined && fuse.type === "rectangle" && fuse.y === 0 && fuse.height === 1);
  // A free row between the fuse and the text: capitals start 2 rows below a small line's y, so from row 2, and the
  // second line's tails (8 below its y) still end on the bottom row.
  assert.deepEqual(lit.filter((e) => e.type === "text").map((e) => e.y), [0, 7]);
});

test("under the fuse a long question keeps the free row: no letter above row 2, the bar from row 2", () => {
  const long = "Would you rather|have your love life|made into a movie|or a song?";
  const state = { left: 72, seconds: 30, warning: false };
  // Every step of a glide, down and back up: a line is drawn only while its capitals are on row 2 or below.
  for (let offset = 0; offset <= maxOffset(4, true); offset += 1) {
    const frame = questionFront(long, true, "#FF2030FF", offset, state);
    const bar = frame.find((e) => e.id === "roll");
    assert.ok(bar !== undefined && bar.type === "rectangle");
    assert.ok(bar.y >= 2 && bar.y + bar.height - 1 <= 14, `bar rows ${bar.y} to ${bar.y + bar.height - 1}`);
    for (const t of frame.filter((e) => e.type === "text")) assert.ok(t.y + 2 >= 2, `offset ${offset}: ${t.id} at ${t.y}`);
    assert.ok(frame.some((e) => e.type === "text"), `offset ${offset} shows text`);
  }
  // At the stops the lines in view are whole: two of them, the lower one's tails ending on the bottom row.
  for (const offset of [0, 14]) {
    const texts = questionFront(long, true, "#FF2030FF", offset, state).filter((e) => e.type === "text");
    assert.deepEqual(texts.map((t) => t.y), [0, 7]);
  }
  // A turn past the bottom nudges the top line a row up for a moment, against the stop.
  const pushed = questionFront(long, true, "#FF2030FF", maxOffset(4, true) + 1, state).filter((e) => e.type === "text");
  assert.deepEqual(pushed.map((t) => t.y), [-1, 6]);
  // With the fuse off, lines glide out through the top edge as before.
  assert.ok(questionFront(long, true, "#FF2030FF", 4, null).some((e) => e.type === "text" && e.y < 0));
});

test("a forfeit's line names the player unless the name is too wide for it", () => {
  assert.equal(forfeitHeader(""), "Forfeit:");
  assert.equal(forfeitHeader("Benjamin"), "Forfeit, Benjamin:");
  assert.equal(forfeitHeader("WWWWWWWW"), "Forfeit:");
});

test("the back header's right side takes the longest choice that fits beside the left, or none", () => {
  assert.equal(headerRight("Forfeit for Al", ["the fuse burned out", "burned out"]), "the fuse burned out");
  assert.equal(headerRight("Forfeit for WWWWWWWW", ["the fuse burned out", "burned out"]), "burned out");
  assert.equal(headerRight("Date Night: Medium", ["WWWWWWWW's turn", "WWWWWWWW"]), "WWWWWWWW");
  for (const name of ["Al", "Isabella", "Benjamin", "WWWWWWWW", "Mmmmmmmm"]) {
    for (const [left, choices] of [
      [`Forfeit for ${name}`, ["the fuse burned out", "burned out"]],
      [`Forfeit for ${name}`, ["passed"]],
      ["Date Night: Medium", [`${name}'s turn`, name]],
    ] as const) {
      const right = headerRight(left, choices);
      assert.ok(textWidth(left, "small") + 8 + textWidth(right, "small") <= 140 || right === "", `${left} | ${right}`);
    }
  }
});

// ---------------------------------------------------------------- the help lines

/** Every screen and moment the back display shows, with short and long texts and the fuse on or off. */
function scenes(): Scene[] {
  const base: Scene = { phase: { kind: "dial" }, overlay: null, mode: 0, heat: 0, offset: 0, fuse: null, plays: 0, player: "Isabella", tally: "Tonight: 3 answered, 1 forfeit", left: 30, push: 0, rest: false };
  const deck = deckAt(1, 2);
  const shortQ = DECKS[deck].cards.findIndex((c) => c.split("|").length <= 2);
  const longQ = DECKS[deck].cards.findIndex((c) => c.split("|").length > 2);
  const shortF = DECKS[deck].forfeits.findIndex((c) => c.split("|").length <= 1);
  const longF = DECKS[deck].forfeits.findIndex((c) => c.split("|").length > 1);
  const phases: Phase[] = [{ kind: "dial" }, { kind: "question", deck, index: Math.max(0, shortQ) }, { kind: "question", deck, index: longQ }];
  for (const index of [shortF, longF]) if (index >= 0) phases.push({ kind: "forfeit", deck, index, reason: "out" });
  const overlays: Array<Overlay | null> = [
    null,
    { kind: "gate" },
    { kind: "hint", hint: LAUNCH_HINTS[0] },
    { kind: "turn", name: "Theo" },
    { kind: "dealing" },
    { kind: "boom" },
    { kind: "stamp" },
    { kind: "toast", toast: reshuffled(0, 0, "#FFFFFFFF") },
  ];
  const out: Scene[] = [];
  for (const phase of phases) for (const overlay of overlays) for (const fuse of [null, { left: 40, seconds: 17, warning: false }]) out.push({ ...base, phase, overlay, fuse });
  return out;
}

test("every screen's help lines: CONTROL: ACTION in capitals, Start first, Back always last, two lines that fit", () => {
  const order = ["START", "OK", "TURN"];
  for (const scene of scenes()) {
    const help = helpOf(scene);
    const where = `${scene.overlay?.kind ?? scene.phase.kind}: ${help.join(" / ")}`;
    assert.ok(help.length >= 1 && help.length <= HELP_LINES, where);
    for (const line of help) assert.ok(textWidth(line, "small") <= BACK_ROOM, where);
    const pairs = help.flatMap((line) => line.split("   "));
    for (const pair of pairs) assert.match(pair, /^(START|OK|TURN|BACK): [A-Z0-9+ ]+$/, where);
    const controls = pairs.map((pair) => pair.split(":")[0]);
    assert.equal(controls[controls.length - 1], "BACK", where);
    assert.equal(controls.filter((c) => c === "BACK").length, 1, where);
    const buttons = controls.slice(0, -1);
    assert.deepEqual(buttons, order.filter((c) => buttons.indexOf(c) >= 0), where);
    assert.ok(help[help.length - 1].includes("BACK:"), where);
    // Drawn in the small font (never tiny on the back display), capitals ending above the bottom two rows, and below
    // the foot line's tails.
    const back = backOf(scene);
    const drawn = back.filter((e) => e.id.startsWith("b_help"));
    assert.deepEqual(drawn.map((e) => e.type === "text" && e.text), [...help], where);
    for (const e of drawn) assert.ok(e.type === "text" && e.font === "small" && e.y + 6 <= 77, where);
    const foot = back.find((e) => e.id === "b_f" || e.id === "b_s");
    if (foot !== undefined && drawn.length > 0) assert.ok(foot.y + 8 < drawn[0].y + 2, `${where}: foot at ${foot.y}`);
    assert.ok(back.every((e) => e.type !== "text" || e.font !== "tiny"), where);
  }
});

test("Back has one name everywhere: the dial on a question and a forfeit, leave on the dial", () => {
  const backOn = (scene: Scene) => helpOf(scene).join("   ").split("   ").find((pair) => pair.startsWith("BACK"));
  for (const scene of scenes()) {
    const expected = scene.overlay?.kind === "gate" ? "BACK: LEAVE" : scene.overlay?.kind === "hint" ? "BACK: END TIPS" : scene.overlay !== null ? "BACK: DIAL" : scene.phase.kind === "dial" ? "BACK: LEAVE" : "BACK: DIAL";
    assert.equal(backOn(scene), expected, scene.overlay?.kind ?? scene.phase.kind);
  }
  assert.equal(ROUND_HINTS.find((hint) => hint.control === "Press Back")?.effect, "to the dial");
  // The front shows every scene without a crash, too.
  for (const scene of scenes()) assert.ok(frontOf(scene).length > 0);
});

console.log(`${passed} tests passed`);
