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
import { STORED_ROW_KINDS, type StoredKind } from "@repo/sync";
import { Schema } from "effect";
import { DEVICE_KEPT_KINDS, DEVICE_STORED } from "./device-stored.js";
import { INBOX_THREAD } from "./inbox-collections.js";
import { INBOX_MESSAGE } from "./inbox-messages.js";
import { pooledRevisionsSchema } from "./revisions-kept.js";
import { agentListRow, planListRow } from "./testing/task-list-rows.js";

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
  "agent@6": "5744d396ebe6",
  "commentThread@2": "2d7cdf7016ea",
  "inboxMessage@1": "56fe835b90a8",
  "inboxThread@1": "02c751d61aaf",
  "managerThread@5": "150e7a8ab120",
  "message@4": "a95b1d36c8b4",
  "page@1": "9d53dbf971ed",
  "plan@2": "62639deae90f",
  "revision@1": "1a8215b39bc9",
  "taskRecord@2": "ddb52b123e36",
  "transcriptHead@2": "839a176db828",
  "turn@1": "6ed9294ff288",
};

const READ_FROM = new Map<string, object>(
  Object.entries({
    "agent@3": agentListRow("7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10", 20),
    "plan@1": planListRow("7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10", "Teammate invitations"),
  }),
);

const STORED: readonly StoredKind[] = [
  ...Object.values(DEVICE_STORED),
  INBOX_THREAD.stored,
  INBOX_MESSAGE.stored,
].flatMap((kind) => (kind === undefined ? [] : [kind]));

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
  assert.deepEqual(
    Object.fromEntries(
      STORED.map((kind) => [`${kind.name}@${kind.version}`, fingerprintOf(kind.name)]),
    ),
    RECORDED,
    "A stored row's shape changed: raise its kind's version, then record the new fingerprint here. Rows kept since readsFrom stay drawn with no schema check, so raise readsFrom to the new version too unless the change only adds optional fields.",
  );
});

it("a row kept at the version a stored kind reads from still fits its schema", () => {
  for (const { name, readsFrom } of STORED) {
    if (readsFrom === undefined) continue;
    const schema = ROW_SCHEMAS.get(name);
    const row = READ_FROM.get(`${name}@${readsFrom}`);
    assert.ok(schema !== undefined && row !== undefined, `Record a ${name}@${readsFrom} row here.`);
    assert.ok(
      Schema.is(schema)(row),
      `A ${name} row kept at version ${readsFrom} no longer reads: raise the kind's readsFrom to its new version.`,
    );
  }
});

it("the pool's metrics name every kind a device stores, and no other", () => {
  assert.deepEqual(new Set(STORED_ROW_KINDS), DEVICE_KEPT_KINDS);
});
