// The bar's key events turned into the game's four controls. The bar reports a key as press, then short or long,
// then release; it calls a press "long" after only 0.3 s, then sends "repeat" while it is held, and no "short". The
// game has no holds, so a press counts once: when it is short, or the moment it turns long. A slow press at a lively
// table is still a press, and holding a button never repeats it.

export type Control =
  | { readonly kind: "turn"; readonly delta: number }
  | { readonly kind: "start" }
  | { readonly kind: "ok" }
  | { readonly kind: "back" };

/** A reader of key events: give it each event, it answers with the control it completes, or null. */
export function createControls(): (event: BusyInputEvent) => Control | null {
  return (event) => {
    if (event.key === "encoder") return { kind: "turn", delta: event.delta };
    if (event.action === "short") return { kind: event.key };
    // Back held is the bar's own (it leaves to the bar's menu): only a short Back is the game's.
    if (event.action === "long" && event.key !== "back") return { kind: event.key };
    return null;
  };
}
