/**
 * held-read.ts -- what a screen reads of a held read: what the device kept, what the service answered, or why there is still nothing to draw.
 *
 * Every page and list draws at once from what the device keeps, even out
 * of date, and the service's answer replaces it in place, as Slack opens a
 * channel from its local store. So a held read (`AppHostRead`) stands to a
 * screen as one of four: its kept answer, drawn before the service has
 * answered this session (`KEPT`); the service's answer (`LIVE`); never read
 * on this device and still being read (`NEVER`); or never read and its read
 * failed (`NEVER_FAILED`), the one state a screen offers Try again on.
 * Note that a read that fails while it holds an answer stands as that
 * answer, kept or live, and says nothing of the failure: the app's one
 * offline notice says it, as Slack's banner does, so no screen draws a
 * failed page or a spinner over what it holds. A read that answered nothing
 * to draw, such as an empty list, is `LIVE` with its empty value, never
 * `NEVER`.
 */

import type { FailureFacts } from "@repo/features/failure-facts";
import type { AppHostRead } from "./app-state.js";

/** Where a held read stands, as a screen draws it. */
export const HELD_STANDING = {
  /** Its answer kept on the device from an earlier session, drawn until the service answers. */
  KEPT: "kept",
  /** The service's answer this session. */
  LIVE: "live",
  /** Never read on this device, and its read still under way. */
  NEVER: "never",
  /** Never read on this device, and its read failed: the one state that offers Try again. */
  NEVER_FAILED: "neverFailed",
} as const;

/** A held read as a screen draws it: its value where it holds one, kept or live, or why it holds none. */
export type HeldRead<Value> =
  | {
      readonly standing: typeof HELD_STANDING.KEPT | typeof HELD_STANDING.LIVE;
      readonly value: Value;
    }
  | { readonly standing: typeof HELD_STANDING.NEVER }
  | {
      readonly standing: typeof HELD_STANDING.NEVER_FAILED;
      /** What failed beneath the read, where it said, which a failure's report files under (the network's, or the app's). */
      readonly cause?: FailureFacts;
    };

/** Never read, and still being read; the same object each time, so a screen memoized on it holds still. */
const NEVER: HeldRead<never> = { standing: HELD_STANDING.NEVER };

/** Never read, and its read failed; the same object each time. */
const NEVER_FAILED: HeldRead<never> = { standing: HELD_STANDING.NEVER_FAILED };

/** What `read` stands as to a screen: its rows, kept or live, wherever it holds them; otherwise never read, failed where its read failed, with what failed beneath it where the read said. A read not yet held is never read. */
export function heldRead<Rows>(read: AppHostRead<Rows> | undefined): HeldRead<Rows> {
  if (read?.rows !== undefined) {
    return {
      standing: read.kept === true ? HELD_STANDING.KEPT : HELD_STANDING.LIVE,
      value: read.rows,
    };
  }

  if (read?.failed !== true) return NEVER;

  return read.cause === undefined
    ? NEVER_FAILED
    : { standing: HELD_STANDING.NEVER_FAILED, cause: read.cause };
}

/** The value `read` holds, kept or live; none where it holds none. */
export function heldValue<Value>(read: HeldRead<Value>): Value | undefined {
  return "value" in read ? read.value : undefined;
}

/** A held read of an answer view (`answerView`): the answer it holds, or why it holds none. */
export type HeldAnswer<View> = HeldRead<Exclude<View, { readonly failure: unknown }>>;

/** An answer view's failure, with the facts of what failed beneath it where the service said. */
interface AnswerFailure {
  readonly failure: unknown;
  readonly cause?: FailureFacts | undefined;
}

/**
 * What a held read of an answer view stands as to a screen: its answer, kept
 * or live, wherever it holds one; never read, failed, where the read holds
 * the service's failure in its place. Note that a fetch lays a failure only
 * where no answer stood before it (`keptOver`), so a failure held is a read
 * that never answered, the one state a screen offers Try again on, with
 * what failed beneath it where the failure says, as `heldRead` carries it.
 */
export function heldAnswer<View extends object>(read: HeldRead<View>): HeldAnswer<View> {
  if (!("value" in read)) return read;

  if ("failure" in read.value) {
    // SAFETY: an answer view's failure is `answerView`'s failed shape, which carries its facts under `cause` where it says them.
    const { cause } = read.value as AnswerFailure;

    return cause === undefined ? NEVER_FAILED : { standing: HELD_STANDING.NEVER_FAILED, cause };
  }

  // SAFETY: an answer view is its answer or a failure, and the failure was ruled out above.
  return read as HeldAnswer<View>;
}
