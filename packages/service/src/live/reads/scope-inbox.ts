import { liveStatementOf } from "@repo/database/core/live-statement";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  attachmentSync,
  inboxItemSync,
  inboxMessageSync,
  laterItemSync,
  memberSync,
  readStateSync,
  taskSync,
  userSync,
} from "@repo/database/sync/tables";
import { TASK_INBOX_READ } from "@repo/features/inbox-live";
import {
  taskInboxDeltaStatements,
  taskInboxLiveStatements,
  taskInboxWithheld,
} from "../../inbox/inbox-store.js";
import { inboxMarkTopics } from "../../sync/reader-topics.js";
import { bindLiveRead } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { TASK_ADMISSION_TABLES } from "./task-reach.js";

export const INBOX_THREAD_TABLES = [
  inboxMessageSync,
  readStateSync,
  laterItemSync,
  attachmentSync,
  userSync,
] as const;

export const SCOPE_INBOX_READS = [
  inboxItemSync,
  taskSync,
  agentSync,
  ...INBOX_THREAD_TABLES,
  ...TASK_ADMISSION_TABLES,
] as const;

export const taskInboxRead = bindLiveRead(TASK_INBOX_READ, {
  scope: { of: LIVE_SCOPE.TASK_ITEMS, foldsReach: true, within: { of: LIVE_SCOPE.TASK, id: "id" } },
  reads: [...INBOX_THREAD_TABLES, ...TASK_ADMISSION_TABLES],
  topics: ({ userId, id }) => [
    [TOPIC.TASK, id],
    [TOPIC.ACCOUNT, userId],
    ...inboxMarkTopics(userId),
  ],
  statements: ({ userId, id }, reached) => taskInboxLiveStatements({ userId }, id, reached),
  delta: {
    anyTopic: [memberSync],
    own: { items: inboxItemSync },
    withheld: (_params, moved, reached) => ({
      items: liveStatementOf(taskInboxWithheld(moved, reached)),
    }),
    statements: ({ userId, id }, moved, reached) =>
      taskInboxDeltaStatements({ userId }, id, moved, reached),
  },
});
