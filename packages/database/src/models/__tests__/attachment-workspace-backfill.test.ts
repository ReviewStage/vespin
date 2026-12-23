import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import { inArray } from "drizzle-orm";
import { Clock, Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { attachment } from "../../schemas/attachment.js";
import { conversations } from "../../schemas/storage.js";
import { syncLog } from "../../schemas/sync-log.js";
import { CONVERSATION_KIND } from "../../storage-vocabulary.js";
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openAgentConversation,
  openWorkspace,
} from "../../testing/index.js";
import { createTask } from "../task-store.js";

const MIGRATION = "20261223164739_attachment_workspace_backfill";

const runBackfill = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;
  const statements = yield* migrationStatements(MIGRATION);

  yield* client.withTransaction(
    Effect.forEach(statements, (statement) => client.unsafe(statement), { discard: true }),
  );
});

const unowned = (owner: { readonly conversationId: string } | { readonly taskId: string }) =>
  Effect.gen(function* () {
    const id = randomUUID();
    const createdAt = new Date(yield* Clock.currentTimeMillis);
    yield* Database.use((db) =>
      db.insert(attachment).values({
        id,
        ...owner,
        contentType: CONVERSATION_MEDIA_TYPE.PNG,
        sha256: randomUUID().replaceAll("-", "").repeat(2),
        width: 1200,
        height: 720,
        byteCount: 6,
        blobKey: `attachments/${id}`,
        createdAt,
      }),
    );

    return id;
  });

it.layer(getTestDB())("the attachment workspace backfill", (it) => {
  it.effect(
    "gives an agent's and its worker's picture the agent's workspace and a task file its task's, logging no sync",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const owner = yield* openAccount;
        const ofAgent = yield* openWorkspace(owner);
        const ofTask = yield* openWorkspace(owner);
        const conversationId = yield* openAgentConversation(owner, ofAgent);
        const workerId = randomUUID();
        yield* db.insert(conversations).values({
          id: workerId,
          userId: owner,
          kind: CONVERSATION_KIND.CHILD,
          parentConversationId: conversationId,
        });

        const task = yield* createTask(owner, { organizationId: ofTask, name: "Invites" });

        const shown = yield* unowned({ conversationId });
        const filed = yield* unowned({ taskId: task.id });
        const ofWorker = yield* unowned({ conversationId: workerId });
        const logged = yield* db.$count(syncLog);

        yield* runBackfill;

        const rows = yield* db
          .select({ id: attachment.id, organizationId: attachment.organizationId })
          .from(attachment)
          .where(inArray(attachment.id, [shown, filed, ofWorker]));

        expect(new Map(rows.map((row) => [row.id, row.organizationId]))).toEqual(
          new Map([
            [shown, ofAgent],
            [filed, ofTask],
            [ofWorker, ofAgent],
          ]),
        );
        expect(yield* db.$count(syncLog)).toBe(logged);
      }),
  );
});
