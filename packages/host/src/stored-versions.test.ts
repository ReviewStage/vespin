import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { it } from "@effect/vitest";
import { transcriptHeadSchema } from "@repo/features/agent-transcript-live";
import { agentTranscriptMessageSchema } from "@repo/features/agent-wire";
import { descriptionCommentThreadSchema } from "@repo/features/description-comment-wire";
import { inboxItemSchema, inboxMessageSchema } from "@repo/features/inbox-wire";
import { MANAGER_THREAD_ROWS_READ, MESSAGES_READ } from "@repo/features/messages-live";
import { pageLineSchema } from "@repo/features/page-wire";
import { TASK_LIST_READ } from "@repo/features/task-list-live";
import { taskSchema } from "@repo/features/task-wire";
import { Schema } from "effect";
import { INBOX_THREAD } from "./inbox-collections.js";
import { INBOX_MESSAGE } from "./inbox-messages.js";
import { pooledRevisionsSchema } from "./revisions-kept.js";
import { SWITCHED_STORED } from "./sync-switches.js";

const ROW_SCHEMAS = new Map<string, Schema.Top>(
  Object.entries({
    taskRecord: taskSchema,
    message: MESSAGES_READ.parts.messages.row,
    page: pageLineSchema,
    commentThread: descriptionCommentThreadSchema,
    revision: pooledRevisionsSchema,
    plan: TASK_LIST_READ.parts.tasks.row,
    agent: TASK_LIST_READ.parts.agents.row,
    turn: agentTranscriptMessageSchema,
    managerThread: MANAGER_THREAD_ROWS_READ.parts.threads.row,
    transcriptHead: transcriptHeadSchema,
    inboxThread: inboxItemSchema,
    inboxMessage: inboxMessageSchema,
  }),
);

const RECORDED = {
  "agent@2": "c6486e3cbfab",
  "commentThread@2": "2d7cdf7016ea",
  "inboxMessage@1": "56fe835b90a8",
  "inboxThread@1": "02c751d61aaf",
  "managerThread@4": "150e7a8ab120",
  "message@3": "a95b1d36c8b4",
  "page@1": "9d53dbf971ed",
  "plan@1": "18486cbb0cb1",
  "revision@1": "1a8215b39bc9",
  "taskRecord@1": "e2d7eb67753f",
  "transcriptHead@1": "bf673f56d048",
  "turn@1": "6ed9294ff288",
};

function fingerprintOf(name: string): string | undefined {
  const schema = ROW_SCHEMAS.get(name);

  return schema === undefined
    ? undefined
    : createHash("sha256")
        .update(JSON.stringify(Schema.toJsonSchemaDocument(schema)))
        .digest("hex")
        .slice(0, 12);
}

it("a stored kind's version moves with the shape of its rows", () => {
  const stored = [...Object.values(SWITCHED_STORED), INBOX_THREAD.stored, INBOX_MESSAGE.stored];

  assert.deepEqual(
    Object.fromEntries(
      stored.flatMap((kind) =>
        kind === undefined ? [] : [[`${kind.name}@${kind.version}`, fingerprintOf(kind.name)]],
      ),
    ),
    RECORDED,
    "A stored row's shape changed: raise its kind's version, then record the new fingerprint here.",
  );
});
