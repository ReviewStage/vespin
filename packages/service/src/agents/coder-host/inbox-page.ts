import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { ownFailedAutomationRuns } from "@repo/database/models/automation-store";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import type { AccountFailedRun, AccountInboxAnswer } from "@repo/features/account-inbox-wire";
import { AUTOMATION_RUN_STATUS } from "@repo/features/automation-wire";
import { FAILED_RUN_WINDOW_MILLIS } from "@repo/features/inbox-live";
import type { InboxAnswer } from "@repo/features/inbox-wire";
import { Clock, Duration, Effect } from "effect";
import { cursorOf, heldUntilMoved as heldOpen } from "../../http/held-read.js";
import {
  accountInboxTasks,
  accountWaitingItems,
  accountWaitingStamps,
  type InboxStamp,
  type InboxStoreEffect,
  memberAgentInboxItems,
  memberAgentInboxStamps,
  taskInboxItems,
  taskInboxStamps,
} from "../../inbox/inbox-store.js";
import { inboxMarkTopics } from "../../sync/reader-topics.js";
import { CODER } from "./bounds.js";

const FAILED_RUN_WINDOW = Duration.millis(FAILED_RUN_WINDOW_MILLIS);

type InboxCursorStamp = Pick<InboxStamp, "id" | "revision" | "updatedAt"> & {
  readonly status: string;
  readonly touched?: number;
  readonly unread?: boolean;
  readonly waitsOn?: string;
};

function itemStamps(items: InboxAnswer["items"]): readonly InboxCursorStamp[] {
  return items.map(({ waitsOn, ...item }) => ({
    ...item,
    ...(waitsOn === undefined ? undefined : { waitsOn: waitsOn.userId }),
  }));
}

function heldUntilMoved(
  stamps: InboxStoreEffect<readonly InboxCursorStamp[]>,
  after: string,
  topics: readonly SyncTopic[],
  poll: Duration.Duration,
): InboxStoreEffect<void> {
  return heldOpen(stamps, after, topics, poll, CODER.MESSAGES_HOLD);
}

function failedRunsOf(userId: string): InboxStoreEffect<readonly AccountFailedRun[]> {
  return Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const since = new Date(now - Duration.toMillis(FAILED_RUN_WINDOW));
    const runs = yield* ownFailedAutomationRuns(userId, since);

    return runs.map((run) => ({ ...run, failedAt: run.failedAt.getTime() }));
  });
}

function failedRunStamps(runs: readonly AccountFailedRun[]): readonly InboxCursorStamp[] {
  return runs.map((run) => ({
    id: run.id,
    revision: 0,
    status: AUTOMATION_RUN_STATUS.FAILED,
    updatedAt: run.failedAt,
  }));
}

export function agentInboxPast(
  db: MemberDatabase,
  agentId: string,
  after: string,
): InboxStoreEffect<InboxAnswer> {
  return heldUntilMoved(
    memberAgentInboxStamps(db, agentId),
    after,
    [[TOPIC.AGENT, agentId]],
    CODER.MESSAGES_POLL,
  ).pipe(
    Effect.andThen(memberAgentInboxItems(db, agentId)),
    Effect.map((items) => ({ items, cursor: cursorOf(itemStamps(items)) })),
  );
}

export function taskInboxPast(
  db: MemberDatabase,
  taskId: string,
  after: string,
): InboxStoreEffect<InboxAnswer> {
  return heldUntilMoved(
    taskInboxStamps(db, taskId),
    after,
    [[TOPIC.TASK, taskId]],
    CODER.MESSAGES_POLL,
  ).pipe(
    Effect.andThen(taskInboxItems(db, taskId)),
    Effect.map((items) => ({ items, cursor: cursorOf(itemStamps(items)) })),
  );
}

function accountStamps(db: MemberDatabase): InboxStoreEffect<readonly InboxCursorStamp[]> {
  return Effect.gen(function* () {
    const items = yield* accountWaitingStamps(db);
    const runs = failedRunStamps(yield* failedRunsOf(db.userId));

    return [...items, ...runs];
  });
}

export function accountInboxPast(
  db: MemberDatabase,
  after: string,
): InboxStoreEffect<AccountInboxAnswer> {
  const read = Effect.gen(function* () {
    const readAt = yield* Clock.currentTimeMillis;
    const cursor = cursorOf(yield* accountStamps(db));
    const rows = yield* accountWaitingItems(db);
    const tasks = yield* accountInboxTasks(db);
    const failedRuns = yield* failedRunsOf(db.userId);
    const items = rows.map(({ status: _status, ...entry }) => entry);

    return {
      items,
      tasks: tasks,
      taskless: [],
      automations: [],
      failedRuns,
      cursor,
      readAt,
    };
  });

  return heldUntilMoved(
    accountStamps(db),
    after,
    [[TOPIC.ACCOUNT, db.userId], ...inboxMarkTopics(db.userId)],
    CODER.ACCOUNT_INBOX_POLL,
  ).pipe(Effect.andThen(read));
}
