// The game's settings as the app uses them, read from the values the bar keeps for src/appmeta/settings.json. The
// bar hands over whatever was typed in its web page, so every value is checked here and falls back to a default.

export interface Config {
  /** How long the fuse burns, in ms; 0 when there is no fuse. */
  readonly fuseMs: number;
  /** Who is playing, in turn order; empty when the app was not told. */
  readonly names: readonly string[];
  readonly sounds: boolean;
  /** Show tips: Always runs the first-launch tips at every launch; Once (the default), only the first time. */
  readonly alwaysTips: boolean;
}

const MAX_NAMES = 8;
/** Long enough for most names, short enough for the large letters of "your turn". */
const MAX_NAME_LENGTH = 8;
const FUSE_MS: Record<string, number> = { "30": 30000, "45": 45000, "60": 60000, "90": 90000, off: 0 };

/** No fuse unless the table asks for one: questions are untimed by default. */
export const DEFAULTS: Config = { fuseMs: FUSE_MS.off, names: [], sounds: true, alwaysTips: false };

/** A name as the bar's fonts can draw it: printable ASCII only, trimmed to fit. */
function cleanName(typed: string): string {
  let out = "";
  for (let i = 0; i < typed.length; i += 1) {
    const code = typed.charCodeAt(i);
    if (code >= 32 && code <= 126) out += typed[i];
  }
  return out.trim().slice(0, MAX_NAME_LENGTH).trim();
}

/** The names typed into one setting, separated by commas: blanks and repeats dropped. */
export function readNames(typed: unknown): string[] {
  const names: string[] = [];
  if (typeof typed !== "string") return names;
  for (const part of typed.split(",")) {
    const name = cleanName(part);
    if (name !== "" && names.indexOf(name) < 0 && names.length < MAX_NAMES) names.push(name);
  }
  return names;
}

/** The settings from the bar's values (a map of field id to value). */
export function readConfig(values: Record<string, unknown>): Config {
  const fuse = typeof values.fuse === "string" ? FUSE_MS[values.fuse] : undefined;
  return {
    fuseMs: fuse ?? DEFAULTS.fuseMs,
    names: readNames(values.names),
    sounds: values.sounds !== false,
    alwaysTips: values.tips === "always",
  };
}

export function sameConfig(a: Config, b: Config): boolean {
  return a.fuseMs === b.fuseMs && a.sounds === b.sounds && a.alwaysTips === b.alwaysTips && a.names.join(",") === b.names.join(",");
}
