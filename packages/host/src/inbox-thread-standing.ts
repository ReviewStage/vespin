import type { InboxItemHome } from "@repo/features/inbox-wire";
import { TASKS_READ, type TasksRead } from "@repo/features/tasks-view";
import { INBOX_FEED, type InboxFeed } from "./app-state-reads.js";

export const HOME_READ = {
  MISSING: "missing",
  FAILED: "failed",
} as const;

export type HomeRead = InboxItemHome | (typeof HOME_READ)[keyof typeof HOME_READ];

export interface ThreadFeedReads {
  readonly feed: InboxFeed;
  readonly rowsRead: boolean;
  readonly held: boolean;
  readonly tasks: TasksRead;
  readonly inFeed: boolean;
}

export interface ThreadLookup {
  readonly drawn: boolean;
  readonly home: HomeRead | undefined;
  readonly homeInbox: InboxFeed;
}

function feedOf(reads: ThreadFeedReads): InboxFeed {
  return reads.rowsRead || reads.feed === INBOX_FEED.FAILED ? reads.feed : INBOX_FEED.READING;
}

function afterTasks(tasks: TasksRead, answered: InboxFeed): InboxFeed {
  if (tasks === TASKS_READ.READY) return answered;

  return tasks === TASKS_READ.FAILED ? INBOX_FEED.FAILED : INBOX_FEED.READING;
}

function foundHome(home: HomeRead | undefined): home is InboxItemHome {
  return home !== undefined && home !== HOME_READ.MISSING && home !== HOME_READ.FAILED;
}

export function threadLookedFor(reads: ThreadFeedReads): boolean {
  return !reads.inFeed && !reads.held && feedOf(reads) === INBOX_FEED.ANSWERED;
}

export function threadAwaited(reads: ThreadFeedReads, lookup: ThreadLookup): boolean {
  const { drawn, home, homeInbox } = lookup;

  return (
    !drawn &&
    threadLookedFor(reads) &&
    foundHome(home) &&
    (home.taskId === null || homeInbox === INBOX_FEED.ANSWERED)
  );
}

export function threadStanding(
  reads: ThreadFeedReads,
  lookup: ThreadLookup,
  overdue: boolean,
): InboxFeed {
  const answered = feedOf(reads);
  const { drawn, home, homeInbox } = lookup;

  if (drawn) return answered;

  if (!threadLookedFor(reads)) return reads.held ? afterTasks(reads.tasks, answered) : answered;

  if (home === undefined) return INBOX_FEED.READING;

  if (home === HOME_READ.MISSING) return answered;

  if (home === HOME_READ.FAILED) return INBOX_FEED.FAILED;

  if (threadAwaited(reads, lookup)) {
    return overdue ? INBOX_FEED.FAILED : afterTasks(reads.tasks, INBOX_FEED.READING);
  }

  return homeInbox;
}
