import { liveStatementOf } from "@repo/database/core/live-statement";
import type { StoreFailure } from "@repo/database/core/query";
import { readVisibleAgent } from "@repo/database/models/agent-store";
import { readTaskHeader } from "@repo/database/models/task-store";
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
  memberSync,
  taskSync,
  userSync,
} from "@repo/database/sync/tables";
import { AGENT_INBOX_READ, TASK_INBOX_READ, WORDLESS_NOTES } from "@repo/features/inbox-live";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import {
  memberAgentInboxLiveStatements,
  taskInboxDeltaStatements,
  taskInboxLiveStatements,
  taskInboxLost,
  taskInboxWithheld,
} from "../../inbox/inbox-store.js";
import { bindLiveRead } from "../live-read-binding.js";
import { wordlessShownTo } from "../manager-chat-rows.js";

export const ITEM_GATES = [memberSync, githubPersonalTokenSync, githubRepositoryReadSync] as const;

export const SCOPE_INBOX_READS = [
  inboxItemSync,
  inboxMessageSync,
  inboxItemReadSync,
  laterItemSync,
  attachmentSync,
  taskSync,
  agentSync,
  userSync,
  ...ITEM_GATES,
] as const;

function found<A, R>(read: Effect.Effect<Option.Option<A>, StoreFailure, R>) {
  return Effect.flatMap(hostedStoreOrUnavailable(read), (row) =>
    Option.isNone(row) ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void,
  );
}

export const taskInboxRead = bindLiveRead(TASK_INBOX_READ, {
  reads: SCOPE_INBOX_READS,
  topics: ({ userId, id }) => [
    [TOPIC.TASK, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id, wordless }) =>
    taskInboxLiveStatements({ userId, wordless: wordless === WORDLESS_NOTES.SHOWN }, id),
  serve: (_params, _query, request) =>
    Effect.succeed({ wordless: wordlessShownTo(request) ? WORDLESS_NOTES.SHOWN : "" }),
  admit: ({ userId, id }) => found(readTaskHeader(userId, id)),
  delta: {
    whole: [],
    anyTopic: [memberSync],
    own: { items: inboxItemSync },
    withheld: ({ userId }, moved) => ({
      items: liveStatementOf(taskInboxWithheld(userId, moved)),
    }),
    lost: (_params, moved) => {
      const lost = taskInboxLost(moved);

      return lost === undefined ? undefined : liveStatementOf(lost);
    },
    statements: ({ userId, id, wordless }, moved) =>
      taskInboxDeltaStatements({ userId, wordless: wordless === WORDLESS_NOTES.SHOWN }, id, moved),
  },
});

export const agentInboxRead = bindLiveRead(AGENT_INBOX_READ, {
  reads: SCOPE_INBOX_READS,
  topics: ({ userId, id }) => [
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id, wordless }) =>
    memberAgentInboxLiveStatements({ userId, wordless: wordless === WORDLESS_NOTES.SHOWN }, id),
  serve: (_params, _query, request) =>
    Effect.succeed({ wordless: wordlessShownTo(request) ? WORDLESS_NOTES.SHOWN : "" }),
  admit: ({ userId, id }) => found(readVisibleAgent(userId, id)),
});
