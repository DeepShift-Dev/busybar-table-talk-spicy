// The app's one way to the displays. It keeps a single request in flight, sends only the elements that changed,
// and takes away the ones a new frame no longer has. A frame asked for while one is on its way waits; if another
// comes, only the newest is sent.
//
// One request swaps the screen. A draw can add or replace elements but not remove them, so the elements a new frame
// no longer has go in the same draw, moved off the display, and are cleared after (which shows nothing). The bar
// applies a request whole, so it never shows the old frame and the new one mixed, nor a moment of neither.
//
// A request can be refused. Firmware 1.5.1 answers 409 to every draw and clear of an app while a BUSY or custom timer
// runs (its timer screen then holds the displays). Nothing breaks: the newest frame is kept and sent again, after a
// clear and whole, every HELD_MS until the bar takes it. Those refusals are expected, so they are not reported.
import type { DisplayClearParams, DisplayDrawParams } from "@busy-app/busy-lib";
import { createTimer } from "./timer.ts";

export type Element = NonNullable<DisplayDrawParams["elements"]>[number];

/** The two calls the screen makes: the app's device client (shared/device.ts), or a stand-in in the tests. */
export interface Displays {
  DisplayDraw(params: DisplayDrawParams): Promise<void>;
  DisplayClear(params?: DisplayClearParams): Promise<void>;
}

/** How long a frame waits before it goes again while something of higher priority holds the displays. */
export const HELD_MS = 5000;
/** How long it waits after any other failure (no answer in time, say). */
export const RETRY_MS = 1000;

/** Whether the bar refused a request because something of higher priority holds the displays. */
export function refused(err: unknown): boolean {
  if (err === null || typeof err !== "object") return false;
  const { status, message } = err as { status?: unknown; message?: unknown };
  return status === 409 || (typeof message === "string" && /low priority/i.test(message));
}

export interface ShowOptions {
  /** The status lights blink in this colour (#RRGGBBAA) as the frame goes out. */
  readonly blink?: string;
}

export interface Screen {
  show(frame: Element[], options?: ShowOptions): void;
  /**
   * The bar may have dropped the app's elements (firmware 1.3.1 does on a short Back): the next frame is sent whole,
   * every element of it, with the ones it no longer has moved off the display in the same draw. No clear comes first,
   * so there is no blank moment.
   */
  reset(): void;
  /** Stops sending. */
  close(): void;
}

/** Above the bar's own idle screens, below its notifications. */
const PRIORITY = 50;
/** Where an element the new frame no longer has goes, in the draw that brings the new frame, before it is cleared. */
export const OFF_X = -1000;
/** At most this many elements in one draw: a much bigger request can run the app out of memory. */
export const MAX_PER_DRAW = 20;

export function createScreen(app: string, displays: Displays, report: (err: unknown) => void): Screen {
  /** What the displays show, as far as the app knows: element id to the JSON last sent. */
  let shown = new Map<string, string>();
  let wanted: { frame: Element[]; options: ShowOptions } | null = null;
  let busy = false;
  let closed = false;
  /** After a refused or failed request: the displays are in an unknown state, so the next frame starts with a clear. */
  let clearFirst = false;
  /** After a reset: the next frame is sent whole, in a swap. */
  let resend = false;
  /** Goes up with every reset(): a request on its way when the displays were cleared may well fail. */
  let resets = 0;
  /** From a failed request until one goes through: a run of the same failure is reported once. */
  let failing = false;
  const retry = createTimer();

  async function send(frame: Element[], { blink }: ShowOptions): Promise<void> {
    if (clearFirst) {
      shown = new Map();
      await displays.DisplayClear({ application_name: app });
      clearFirst = false;
    }
    const next = new Map<string, string>();
    const changed: Element[] = [];
    for (const element of frame) {
      const json = JSON.stringify(element);
      next.set(element.id, json);
      if (resend || shown.get(element.id) !== json) changed.push(element);
    }
    resend = false;
    // What goes away rides in the first draw, off the display under its own id and as it was (a change of type is
    // refused), then is cleared.
    const gone: string[] = [];
    const away: Element[] = [];
    shown.forEach((json, id) => {
      if (next.has(id)) return;
      gone.push(id);
      away.push({ ...(JSON.parse(json) as Element), x: OFF_X });
    });
    // The first draw takes everything going away and as many new elements as fit (the front's come first in a
    // frame), so the old screen is gone at once; a big change completes in the draws after it.
    const room = Math.max(0, MAX_PER_DRAW - away.length);
    const draws: Element[][] = [[...changed.slice(0, room), ...away]];
    for (let i = room; i < changed.length; i += MAX_PER_DRAW) draws.push(changed.slice(i, i + MAX_PER_DRAW));
    for (let i = 0; i < draws.length; i += 1) {
      const elements = draws[i];
      if (i === 0 && blink !== undefined && frame.length > 0) {
        // The blink rides on the first draw: send one even when nothing changed.
        const lit = elements.length > 0 ? elements : [frame[0]];
        await displays.DisplayDraw({ application_name: app, priority: PRIORITY, led_notification_color: blink, elements: lit });
      } else if (elements.length > 0) {
        await displays.DisplayDraw({ application_name: app, priority: PRIORITY, elements });
      }
    }
    if (gone.length > 0) await displays.DisplayClear({ application_name: app, element_ids: gone });
    shown = next;
  }

  async function pump(): Promise<void> {
    if (busy || retry.pending) return;
    busy = true;
    while (wanted !== null && !closed) {
      const { frame, options } = wanted;
      wanted = null;
      const began = resets;
      try {
        await send(frame, options);
        failing = false;
      } catch (err) {
        // The displays are in an unknown state now: the newest frame goes again, after a clear. A blink is a
        // moment's signal, so it is not repeated late.
        clearFirst = true;
        if (wanted === null) wanted = { frame, options: {} };
        if (closed) break;
        // Overtaken by a reset: firmware 1.3.1 takes the app's elements away on Back, and a request that was on its
        // way then fails. Not worth a word, and the frame goes again at once.
        if (began !== resets) continue;
        const held = refused(err);
        if (!failing && !held) report(err);
        failing = true;
        retry.start(held ? HELD_MS : RETRY_MS, () => void pump());
        break;
      }
    }
    busy = false;
  }

  return {
    show(frame: Element[], options: ShowOptions = {}): void {
      // A skipped frame's blink still counts: it rides on the frame that replaces it.
      wanted = { frame, options: { blink: options.blink ?? wanted?.options.blink } };
      void pump();
    },
    reset(): void {
      resend = true;
      resets += 1;
    },
    close(): void {
      closed = true;
      retry.cancel();
    },
  };
}
