// Tests for the screen helper (src/screen.ts) against a stand-in bar, run with Node 24 like the rules tests:
//
//     npm test        (or: node tools/test_screen.ts)
//
// Firmware 1.5.1 refuses every draw and clear of an app with 409 while a BUSY or custom timer runs. The emulator has
// only 1.4.1 and 1.3.1, so the stand-in refuses the way 1.5.1 does (its words are the firmware's), and the timers are
// Node's mock timers, so five seconds pass at once.
import assert from "node:assert/strict";
import { mock } from "node:test";
import { HELD_MS, MAX_PER_DRAW, OFF_X, RETRY_MS, createScreen, refused, type Displays, type Element } from "../src/screen.ts";

mock.timers.enable({ apis: ["setTimeout"] });

/** Lets every request the screen has on its way finish (the stand-in answers at once). */
const settle = (): Promise<void> => new Promise((done) => setImmediate(done));

const text = (id: string, value: string): Element =>
  ({ id, type: "text", text: value, font: "small", color: "#FFFFFFFF", x: 1, y: -1, align: "top_left", display: "front" }) as Element;

/** A bar that remembers what it shows and, while `held`, refuses as firmware 1.5.1 does under a running timer. */
function standIn() {
  const shown = new Map<string, string>();
  const calls: string[] = [];
  /** Every draw request's elements, in order. */
  const draws: Element[][] = [];
  let held = false;
  let failNext: Error | null = null;
  const refuse = (words: string): Error => Object.assign(new Error(words), { status: 409 });
  const displays: Displays = {
    async DisplayDraw(params) {
      const ids = (params.elements ?? []).map((element) => element.id);
      calls.push(`draw ${ids.join(",")}`);
      draws.push(params.elements ?? []);
      if (failNext !== null) {
        const err = failNext;
        failNext = null;
        throw err;
      }
      if (held) throw refuse("Not drawn due to low priority");
      for (const element of params.elements ?? []) shown.set(element.id, JSON.stringify(element));
    },
    async DisplayClear(params = {}) {
      calls.push(params.element_ids === undefined ? "clear all" : `clear ${params.element_ids.join(",")}`);
      if (held) throw refuse("not cleared due to low priority");
      if (params.element_ids === undefined) shown.clear();
      else for (const id of params.element_ids) shown.delete(id);
    },
  };
  return {
    displays,
    shown,
    calls,
    draws,
    hold(on: boolean): void {
      held = on;
    },
    failOnce(err: Error): void {
      failNext = err;
    },
    texts(): string[] {
      return [...shown.values()].map((json) => (JSON.parse(json) as { text: string }).text).sort();
    },
  };
}

let passed = 0;
async function test(name: string, run: () => Promise<void>): Promise<void> {
  await run();
  passed += 1;
  console.log(`  ok  ${name}`);
}

await test("a refusal is recognised by its 409 or the firmware's words, nothing else", async () => {
  assert.equal(refused(Object.assign(new Error("Not drawn due to low priority"), { status: 409 })), true);
  assert.equal(refused(new Error("not cleared due to low priority")), true);
  assert.equal(refused(Object.assign(new Error("Bad request"), { status: 400 })), false);
  assert.equal(refused("409"), false);
  assert.equal(refused(null), false);
});

await test("one draw swaps the screen: what goes away rides in it off the display, and is cleared after", async () => {
  const bar = standIn();
  const screen = createScreen("app", bar.displays, () => undefined);
  const picture = { id: "icon", type: "animation", path: "animations/flame.anim", loop: true, section: "default", x: 1, y: 1, align: "top_left" } as Element;
  screen.show([picture, text("t0", "Your turn")]);
  await settle();
  const before = bar.calls.length;

  // The turn card gives way to a tip card: no clear comes first, the new words and the old ones moved off share one
  // draw, and the clear of the old ones follows.
  screen.show([text("h0", "Press Back"), text("h1", "to the dial")]);
  await settle();
  assert.deepEqual(bar.calls.slice(before), ["draw h0,h1,icon,t0", "clear icon,t0"]);
  const swap = bar.draws.at(-1) ?? [];
  assert.deepEqual(swap.slice(2).map((element) => [element.id, element.type, element.x]), [["icon", "animation", OFF_X], ["t0", "text", OFF_X]]);
  // Moved as they were: only x differs.
  assert.deepEqual({ ...swap[3], x: 1 }, text("t0", "Your turn"));
  assert.deepEqual(bar.texts(), ["Press Back", "to the dial"]);

  // Wanted again, an element is simply drawn again in its place.
  screen.show([text("h0", "Press Back"), text("t0", "Your turn")]);
  await settle();
  assert.deepEqual(bar.calls.slice(-2), ["draw t0,h1", "clear h1"]);
  assert.equal(bar.draws.at(-1)?.[0].x, 1);
  // A blink still rides on the one draw.
  screen.show([text("h0", "Press Back")], { blink: "#FF3040FF" });
  await settle();
  assert.deepEqual(bar.calls.slice(-2), ["draw t0", "clear t0"]);
  screen.close();
});

await test("a big change keeps each draw to the limit: everything going away and what fits first, the rest after", async () => {
  const bar = standIn();
  const screen = createScreen("app", bar.displays, () => undefined);
  const many = (prefix: string, count: number): Element[] => Array.from({ length: count }, (_x, i) => text(`${prefix}${i}`, `${prefix} ${i}`));
  screen.show(many("old", 12));
  await settle();
  const before = bar.draws.length;
  screen.show(many("new", 15));
  await settle();
  const sent = bar.draws.slice(before);
  assert.ok(sent.every((draw) => draw.length <= MAX_PER_DRAW), sent.map((draw) => draw.length).join(","));
  // All twelve old elements leave in the first draw, with eight new ones; the other seven come next.
  assert.equal(sent[0].filter((element) => element.x === OFF_X).length, 12);
  assert.equal(sent[0].filter((element) => element.x !== OFF_X).length, MAX_PER_DRAW - 12);
  assert.deepEqual(sent.slice(1).flat().map((element) => element.id), many("new", 15).slice(8).map((element) => element.id));
  assert.equal(bar.calls.at(-1)?.startsWith("clear old0,"), true);
  assert.equal(bar.texts().length, 15);
  screen.close();
});

await test("a frame refused under a running timer is kept, sent again every 5 s, and lands whole once it ends", async () => {
  const bar = standIn();
  const reports: unknown[] = [];
  const screen = createScreen("app", bar.displays, (err) => reports.push(err));

  screen.show([text("q", "A question"), text("who", "Pippa")]);
  await settle();
  assert.deepEqual(bar.texts(), ["A question", "Pippa"]);

  // A BUSY session starts: the next frame is refused, and the ones after it wait for the retry.
  bar.hold(true);
  screen.show([text("q", "Forfeit!"), text("who", "Pippa")]);
  await settle();
  screen.show([text("q", "Another forfeit"), text("note", "Done")]);
  await settle();
  const tried = bar.calls.length;
  mock.timers.tick(HELD_MS - 1);
  await settle();
  assert.equal(bar.calls.length, tried, "nothing is sent before the wait is over");

  // Still held at the retry: refused again, quietly.
  mock.timers.tick(1);
  await settle();
  assert.equal(bar.calls.at(-1), "clear all");
  assert.equal(reports.length, 0, "an expected refusal is not reported");

  // The timer ends: the newest frame goes after a clear, every element of it.
  bar.hold(false);
  mock.timers.tick(HELD_MS);
  await settle();
  assert.deepEqual(bar.calls.slice(-2), ["clear all", "draw q,note"]);
  assert.deepEqual(bar.texts(), ["Another forfeit", "Done"]);
  assert.equal(reports.length, 0);

  // And the screen is back to sending only what changed, at once.
  screen.show([text("q", "Another forfeit"), text("note", "Next")]);
  await settle();
  assert.equal(bar.calls.at(-1), "draw note");
  screen.close();
});

await test("a short Back sends the next frame whole in one swap, with no clear first and no blank moment", async () => {
  const bar = standIn();
  const screen = createScreen("app", bar.displays, () => undefined);
  screen.show([text("q0", "A question"), text("q1", "on two lines")]);
  await settle();
  const before = bar.calls.length;
  // Back: firmware 1.3.1 may have dropped the app's elements, so every element of the dial goes, even one unchanged,
  // and the question's lines leave in the same draw.
  screen.reset();
  screen.show([text("q0", "A question"), text("dial", "Party: Mild")]);
  await settle();
  assert.deepEqual(bar.calls.slice(before), ["draw q0,dial,q1", "clear q1"]);
  assert.equal(bar.draws.at(-1)?.find((element) => element.id === "q1")?.x, OFF_X);
  assert.deepEqual(bar.texts(), ["A question", "Party: Mild"]);
  // And after it, only what changes.
  screen.show([text("q0", "A question"), text("dial", "Party: Hot")]);
  await settle();
  assert.equal(bar.calls.at(-1), "draw dial");
  screen.close();
});

await test("a frame refused after Back is sent again whole once the bar allows it", async () => {
  const bar = standIn();
  const reports: unknown[] = [];
  const screen = createScreen("app", bar.displays, (err) => reports.push(err));
  screen.show([text("dial", "Party: Mild")]);
  await settle();
  bar.hold(true);
  screen.reset();
  screen.show([text("dial", "Party: Hot")]);
  await settle();
  // The swap is tried first; refused, the frame waits and then goes after a clear.
  assert.equal(bar.calls.at(-1), "draw dial");
  bar.hold(false);
  mock.timers.tick(HELD_MS);
  await settle();
  assert.deepEqual(bar.calls.slice(-2), ["clear all", "draw dial"]);
  assert.deepEqual(bar.texts(), ["Party: Hot"]);
  assert.equal(reports.length, 0);
  screen.close();
});

await test("any other failure is reported once, and the frame goes again after a second", async () => {
  const bar = standIn();
  const reports: unknown[] = [];
  const screen = createScreen("app", bar.displays, (err) => reports.push(err));
  bar.failOnce(new Error("no answer"));
  screen.show([text("q", "A question")]);
  await settle();
  assert.equal(reports.length, 1);
  assert.equal(bar.texts().length, 0);
  mock.timers.tick(RETRY_MS);
  await settle();
  assert.deepEqual(bar.calls.slice(-2), ["clear all", "draw q"]);
  assert.deepEqual(bar.texts(), ["A question"]);
  assert.equal(reports.length, 1);
  screen.close();
});

await test("leaving drops a waiting retry: nothing is sent after close", async () => {
  const bar = standIn();
  const screen = createScreen("app", bar.displays, () => undefined);
  bar.hold(true);
  screen.show([text("q", "A question")]);
  await settle();
  const tried = bar.calls.length;
  screen.close();
  mock.timers.tick(HELD_MS * 3);
  await settle();
  assert.equal(bar.calls.length, tried);
});

mock.timers.reset();
console.log(`${passed} screen tests passed`);
