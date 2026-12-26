import { liveStatementOf } from "@repo/database/core/live-statement";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  attachmentSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  inboxItemReadSync,
  inboxItemSync,
  inboxMessageSync,
  laterItemSync,
  managerEveryoneSync,
  managerMemberSync,
  memberSync,
  taskSync,
  userSync,
} from "@repo/database/sync/tables";
import { TASK_INBOX_READ } from "@repo/features/inbox-live";
import {
  taskInboxDeltaStatements,
  taskInboxLiveStatements,
  taskInboxWithheld,
} from "../../inbox/inbox-store.js";
import { bindLiveRead } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

export const ITEM_GATES = [
  memberSync,
  managerEveryoneSync,
  managerMemberSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
] as const;

export const INBOX_THREAD_TABLES = [
  inboxMessageSync,
  inboxItemReadSync,
  laterItemSync,
  attachmentSync,
  userSync,
] as const;

export const SCOPE_INBOX_READS = [
  inboxItemSync,
  taskSync,
  agentSync,
  ...INBOX_THREAD_TABLES,
  ...ITEM_GATES,
] as const;

export const taskInboxRead = bindLiveRead(TASK_INBOX_READ, {
  scope: { of: LIVE_SCOPE.TASK_ITEMS, within: { of: LIVE_SCOPE.TASK, id: "id" } },
  reads: [...INBOX_THREAD_TABLES, ...ITEM_GATES],
  topics: ({ userId, id }) => [
    [TOPIC.TASK, id],
    [TOPIC.ACCOUNT, userId],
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
