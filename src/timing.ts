// How long each moment of the game lasts, in ms. The animations' lengths come from tools/make_art.py itself.
import { ANIM_MS } from "./anim-lengths.ts";

/** A flicker of flame before each question; the question is drawn as it ends. */
export const DEAL_MS: number = ANIM_MS.flicker;
/** The fuse reaches the end: the blast, then FORFEIT stamped over it. */
export const BOOM_MS: number = ANIM_MS.boom;
/** A pass: FORFEIT stamped. */
export const STAMP_MS: number = ANIM_MS.stamp;
/** Whose turn it is ("Your turn" with no names set), before each question. */
export const TURN_MS = 1500;
export const TOAST_MS = 1600;
export const HINT_CARD_MS = 2600;
/**
 * How long two lines of a long question or forfeit stay before the next two glide up (the first two stay longer).
 * Three seconds read too slowly in play (Nov 30).
 */
export const PAGE_MS = 2500;
/**
 * A turn past an end (Mild or Hot on the dial, the top or bottom of a question or forfeit): what the wheel moves
 * nudges a pixel that way, and is back this long after.
 */
export const STOP_MS = 180;
/**
 * The game is saved at the first change, then at most this often while changes go on, and when the app is left: an app
 * closed from outside hears nothing, so a change is never left waiting long.
 */
export const SAVE_GAP_MS = 2000;
/** A forfeit left untouched this long goes back to the dial: the bar settles down when the table has moved on. */
export const CALM_MS = 120000;
/** The dial left untouched this long settles: at Hot, the blaze dies down to embers and stays still. */
export const REST_MS = 30000;
