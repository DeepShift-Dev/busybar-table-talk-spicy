// The game's sounds, made by tools/make_sounds.py (it says what each one is).
import { device } from "@shared/device";

import { SOUND_MS } from "./sound-lengths.ts";

/** The game's sounds: one per file in src/sounds. */
export type Sound = keyof typeof SOUND_MS;

/** How long each sound lasts, in ms (tools/make_sounds.py writes them with the sounds). */
const LASTS: Readonly<Record<Sound, number>> = SOUND_MS;
/** A sound this close to its end is left to end: a stop that comes too late is refused. */
const NEARLY_OVER_MS = 80;

export interface Player {
  play(sound: Sound): void;
  /** Stops the sound, if one is still playing. */
  stop(): void;
}

export function createPlayer(app: string, enabled: () => boolean, report: (err: unknown) => void): Player {
  /** When the sound that plays now ends, in ms since 1970. */
  let until = 0;
  return {
    play(sound: Sound): void {
      if (!enabled()) return;
      until = Date.now() + LASTS[sound];
      void device.AudioPlay({ application_name: app, path: `sounds/${sound}.snd` }).catch(report);
    },
    stop(): void {
      // The BUSY Bar refuses a stop when no sound plays: ask only while one does.
      if (Date.now() >= until - NEARLY_OVER_MS) return;
      until = 0;
      void device.AudioStop().catch(() => undefined);
    },
  };
}
