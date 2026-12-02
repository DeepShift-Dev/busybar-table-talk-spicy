// The opening of every launch: the adults-only card first, which only Start/Pause gets past (input.ts) and which is
// asked again at every launch, as the answer is never saved; then the first launch's tips; then the game.
import type { Covers } from "./covers.ts";
import { LAUNCH_HINTS } from "./front.ts";
import type { Flag } from "./store.ts";

export interface LaunchParts {
  readonly covers: Pick<Covers, "hold" | "clear" | "tips">;
  /** Whether a run of tips was seen. */
  seen(flag: Flag): boolean;
  /** A run of tips was seen, to its end or put away. */
  sawTips(flag: Flag): void;
  /** The game goes on from where it was: the dial. */
  resume(): void;
}

export interface Launch {
  /** Everyone playing said they are 18 or older, in this launch. */
  readonly agreed: boolean;
  /** Shows where the launch is: the card until it is confirmed, then the first launch's tips, then the game. */
  welcome(): void;
  /** Start/Pause on the card. */
  agree(): void;
}

export function createLaunch({ covers, seen, sawTips, resume }: LaunchParts): Launch {
  let agreed = false;

  const welcome = (): void => {
    if (!agreed) return covers.hold({ kind: "gate" });
    if (seen("hints")) return resume();
    const done = (): void => {
      sawTips("hints");
      resume();
    };
    covers.tips(LAUNCH_HINTS, done, done);
  };

  return {
    get agreed() {
      return agreed;
    },
    welcome,
    agree(): void {
      agreed = true;
      covers.clear();
      welcome();
    },
  };
}
