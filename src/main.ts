// Table Talk Spicy: a bold question game for adults. Turn up the heat and deal questions round the table, one after
// another; pass on one and take a forfeit instead. A fuse can race each answer (off by default).
//
//   The heat dial   wheel: Mild, Medium, Hot      Start: deal a question   OK: Party or Date Night   Back: leave
//   A question      Start: answered, deal next    OK: pass, take a forfeit Back: the dial            wheel: a line
//   A forfeit       Start: done, deal next        OK: another forfeit      Back: the dial            wheel: a line
//
// Back to the dial counts nothing and keeps whose turn it is. A turn past an end (Mild or Hot, the top or bottom of a
// question) nudges what the wheel moves a pixel and back, with a soft low note.
//
// This file only wires the parts together: what each control does, and when to draw. round.ts plays the rounds
// (deal, fuse, forfeit), covers.ts shows what covers the screen for a moment, frames.ts turns the state into the two
// displays. The rules are pure modules tested away from the bar (npm test): controls.ts and input.ts, dial.ts,
// dealer.ts, fuse.ts and players.ts.
import { device } from "@shared/device";
import manifest from "./appmeta/manifest.json";
import { BACK_ROOM, smallWidth } from "./back.ts";
import { countOpen, createDice } from "./bag.ts";
import { DEFAULTS, type Config } from "./config.ts";
import { createControls } from "./controls.ts";
import { createCovers } from "./covers.ts";
import { deckAt, pushAtStop, switchMode, turnHeat } from "./dial.ts";
import { backOf, frontOf, type Scene } from "./frames.ts";
import { ROUND_HINTS } from "./front.ts";
import { createTurnGuard, intentFor, type Intent } from "./input.ts";
import { tallyLine } from "./players.ts";
import { createLaunch } from "./launch.ts";
import { createRoll } from "./roll.ts";
import { createRound } from "./round.ts";
import { createScreen, type ShowOptions } from "./screen.ts";
import { readSettings, watchSettings } from "./settings.ts";
import { createPlayer, type Sound } from "./sound.ts";
import { createSaver, isSet, loadState, setFlag, type Flag } from "./store.ts";
import { createTimer } from "./timer.ts";
import { SAVE_GAP_MS, STOP_MS } from "./timing.ts";

const APP = manifest.id;
/** The dial's blip climbs with the heat. */
const HEAT_SOUNDS: readonly Sound[] = ["heat0", "heat1", "heat2"];

function main(): void {
  const report = (err: unknown): void => console.error(`${APP}: ${err instanceof Error ? err.message : String(err)}`);

  const screen = createScreen(APP, device, report);
  let config: Config = DEFAULTS;
  const sound = createPlayer(APP, () => config.sounds, report);
  const readControl = createControls();
  const saved = loadState();
  const saver = createSaver(saved, SAVE_GAP_MS, report);
  const roll = createRoll(() => draw());
  const covers = createCovers((options) => draw(options), () => roll.stop());
  const dice = createDice();
  const round = createRound({ saved, saver, dice, sound, covers, roll, config: () => config, draw: () => draw() });
  let settings: { stop(): void } | null = null;
  /** A turn past an end, shown for a moment: -1 or 1, the way of the turn. */
  let push = 0;
  const pushBack = createTimer();
  const turns = createTurnGuard(Date.now);
  /** Show tips as it was at launch: Always runs the tips once in every launch. */
  let alwaysTips = false;
  /** The tips shown in this launch. */
  const tipsShown = new Set<Flag>();
  let ready = false;
  let stopped = false;

  function draw(options?: ShowOptions): void {
    if (!ready || stopped) return;
    const scene: Scene = {
      phase: round.phase,
      overlay: covers.current,
      mode: saved.mode,
      heat: saved.heat,
      offset: roll.offset,
      fuse: round.fuse,
      plays: round.plays,
      player: round.player,
      tally: tallyLine(config.names, round.tallies, BACK_ROOM, smallWidth),
      left: countOpen(saved.cards[deckAt(saved.mode, saved.heat)], null),
      push,
      rest: round.rested,
    };
    screen.show([...frontOf(scene), ...backOf(scene)], options);
  }

  // ---------------------------------------------------------------- the dial, and the wheel at an end

  /**
   * A turn past an end: a soft low note, and what the wheel moves (the heat's name, the question) nudges a pixel that
   * way and comes back, so the turn shows with sounds off too.
   */
  const pushAgainst = (direction: number): void => {
    sound.play("stop");
    push = direction;
    pushBack.start(STOP_MS, () => {
      push = 0;
      draw();
    });
    draw();
  };

  const unpush = (): void => {
    pushBack.cancel();
    push = 0;
  };

  const turnTheHeat = (delta: number): void => {
    const against = pushAtStop(saved.heat, delta);
    if (against !== 0) return pushAgainst(against);
    unpush();
    saved.heat = turnHeat(saved.heat, delta);
    sound.play(HEAT_SOUNDS[saved.heat]);
    saver.soon();
    draw();
  };

  const switchTheMode = (): void => {
    saved.mode = switchMode(saved.mode);
    sound.play(saved.mode === 0 ? "party" : "date");
    saver.soon();
    draw();
  };

  /** The wheel on a question or forfeit: a line, or the nudge at the top or the bottom. */
  const turnALine = (delta: number): void => {
    if (!roll.nudge(delta)) pushAgainst(Math.sign(delta));
  };

  // ---------------------------------------------------------------- tips

  /** Whether a run of tips was seen: ever, or with Show tips on Always, in this launch. */
  const seen = (flag: Flag): boolean => (alwaysTips ? tipsShown.has(flag) : isSet(flag));

  /** Tips count as seen once the last card has shown or Back put them away; an app closed mid-cards shows them again. */
  const sawTips = (flag: Flag): void => {
    tipsShown.add(flag);
    setFlag(flag, report);
  };

  /** Start on the dial: the first time, the question's controls before any fuse is lit. Back on them stays at the dial. */
  const deal = (): void => {
    if (seen("round-hints")) return round.begin();
    covers.tips(
      ROUND_HINTS,
      () => {
        sawTips("round-hints");
        round.begin();
      },
      () => {
        sawTips("round-hints");
        round.toDial();
      },
    );
  };

  // ---------------------------------------------------------------- the first launch, and leaving

  /** The adults-only card at every launch, then the first launch's tips, then the dial (launch.ts). */
  const launch = createLaunch({ covers, seen, sawTips, resume: () => round.resume() });

  const leave = (): void => {
    stopped = true;
    pushBack.cancel();
    covers.clear();
    round.stop();
    settings?.stop();
    sound.stop();
    screen.close();
    saver.now();
    // Not from inside the handler: with nothing else left, the unbind ends the app while this still runs.
    setTimeout(unbind, 0);
  };

  // ---------------------------------------------------------------- controls

  const act = (intent: Intent): void => {
    if (intent.kind !== "heat" && intent.kind !== "line") unpush();
    switch (intent.kind) {
      case "heat":
        return turnTheHeat(intent.delta);
      case "mode":
        return switchTheMode();
      case "deal":
        return deal();
      case "answered":
      case "done":
        return round.next();
      case "pass":
        return round.forfeit("pass");
      case "another":
        return round.another();
      case "line":
        return turnALine(intent.delta);
      case "dial":
        return round.toDial();
      case "agree":
        return launch.agree();
      case "go on":
        return covers.skip();
      case "end tips":
        return covers.away();
      case "leave":
        return leave();
      case "none":
        return;
    }
  };

  const unbind = listen("input", (event) => {
    if (stopped) return;
    // Firmware 1.3.1 clears the app's elements on a short Back: the next frame goes whole (screen.ts).
    if (event.key === "back" && event.action === "short") screen.reset();
    const control = readControl(event);
    if (control === null) return;
    // The moment of each control stirs the dice, so no two evenings deal alike.
    dice.stir(Date.now());
    // Before the settings are read nothing is drawn, but Back still leaves.
    if (!ready) return control.kind === "back" ? leave() : undefined;
    if (control.kind === "turn" && !turns.lets()) return;
    const cover = covers.current?.kind ?? null;
    const intent = intentFor(control, round.phase.kind, cover);
    if (control.kind === "turn" && cover !== null) turns.used();
    round.touch();
    act(intent);
  });

  void readSettings()
    .then((loaded) => {
      if (stopped) return;
      config = loaded;
      alwaysTips = loaded.alwaysTips;
      ready = true;
      launch.welcome();
      settings = watchSettings(
        () => config,
        (next) => {
          config = next;
          // A fuse switched off in the web page goes out now rather than ending in a forfeit.
          if (config.fuseMs === 0) round.putOut();
          draw();
        },
        report,
      );
    })
    .catch(report);
}

main();
