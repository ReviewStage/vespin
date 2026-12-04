import type { FailureFacts } from "@repo/features/failure-facts";
import { FEED_LIST, type FeedList } from "@repo/features/inbox-feed-model";
import { TASKS_READ, type TasksView } from "@repo/features/tasks-view";
import type { AppHostRead } from "./app-state.js";

export const HELD_STANDING = {
  KEPT: "kept",
  LIVE: "live",
  NEVER: "never",
  NEVER_FAILED: "neverFailed",
} as const;

export type HeldStanding = (typeof HELD_STANDING)[keyof typeof HELD_STANDING];

export type HeldRead<Value> =
  | {
      readonly standing: typeof HELD_STANDING.KEPT | typeof HELD_STANDING.LIVE;
      readonly value: Value;
    }
  | { readonly standing: typeof HELD_STANDING.NEVER }
  | {
      readonly standing: typeof HELD_STANDING.NEVER_FAILED;
      readonly cause?: FailureFacts;
    };

const NEVER: HeldRead<never> = { standing: HELD_STANDING.NEVER };

const NEVER_FAILED: HeldRead<never> = { standing: HELD_STANDING.NEVER_FAILED };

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

export function standingHolds(
  standing: HeldStanding,
): standing is typeof HELD_STANDING.KEPT | typeof HELD_STANDING.LIVE {
  return standing === HELD_STANDING.KEPT || standing === HELD_STANDING.LIVE;
}

export function taskListStanding(
  view: Pick<TasksView, "listStatus" | "listAnswered" | "listed">,
): HeldStanding {
  if (view.listAnswered === true) return HELD_STANDING.LIVE;

  if (view.listStatus === TASKS_READ.READY) return HELD_STANDING.KEPT;

  if (view.listStatus !== TASKS_READ.FAILED) return HELD_STANDING.NEVER;

  return view.listed === true ? HELD_STANDING.KEPT : HELD_STANDING.NEVER_FAILED;
}

export interface InboxFeedStanding {
  readonly list: HeldStanding;
  readonly threadsFailed: boolean;
}

export function inboxFeedStanding(
  list: FeedList,
  inbox: HeldStanding,
  threads: HeldStanding,
): InboxFeedStanding {
  const inboxFailed = inbox === HELD_STANDING.NEVER_FAILED;

  const waitsOnThreads =
    list === FEED_LIST.NEEDS_YOU && threads === HELD_STANDING.NEVER && !inboxFailed;

  return {
    list: waitsOnThreads ? HELD_STANDING.NEVER : inbox,
    threadsFailed: threads === HELD_STANDING.NEVER_FAILED && !inboxFailed,
  };
}

export function heldValue<Value>(read: HeldRead<Value>): Value | undefined {
  return "value" in read ? read.value : undefined;
}

export type HeldAnswer<View> = HeldRead<Exclude<View, { readonly failure: unknown }>>;

interface AnswerFailure {
  readonly failure: unknown;
  readonly cause?: FailureFacts | undefined;
}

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
