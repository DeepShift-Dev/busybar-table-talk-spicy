// The settings as the bar holds them: read at launch and again every few seconds, so a change made in the bar's web
// page shows without a restart. config.ts turns the values into the app's settings.
import { loadValues } from "@shared/settings";
import { DEFAULTS, readConfig, sameConfig, type Config } from "./config.ts";
import { createTimer } from "./timer.ts";

/** A change made in the web page shows within five seconds, on every screen. */
const READ_EVERY_MS = 4000;

/** The settings now; the defaults when the bar does not answer. */
export async function readSettings(): Promise<Config> {
  const values = await loadValues().catch(() => null);
  return values === null ? DEFAULTS : readConfig(values);
}

/** Reads the settings again and again, and calls `changed` when they differ from `current()`. */
export function watchSettings(current: () => Config, changed: (next: Config) => void, report: (err: unknown) => void): { stop(): void } {
  const timer = createTimer();
  let stopped = false;
  const again = (): void =>
    timer.start(READ_EVERY_MS, () => {
      void loadValues()
        .then((values) => {
          if (stopped || values === null) return;
          const next = readConfig(values);
          if (!sameConfig(current(), next)) changed(next);
        })
        .catch(report)
        // A reading that failed is tried again next time: the settings are watched either way.
        .then(() => {
          if (!stopped) again();
        });
    });
  again();
  return {
    stop() {
      stopped = true;
      timer.cancel();
    },
  };
}
