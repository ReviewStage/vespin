import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import { inArray, sql } from "drizzle-orm";
import { DateTime, Effect, Exit } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { attachment } from "../../schemas/attachment.js";
import { conversations } from "../../schemas/storage.js";
import { CONVERSATION_KIND } from "../../storage-vocabulary.js";
import {
  createTask,
  getTestDB,
  migrationStatements,
  openAccount,
  openAgentConversation,
  openManagerAgent,
  openWorkspace,
  storedAttachmentOf,
} from "../../testing/index.js";

const BACKFILL = "20261231035231_attachment_workspace_backfill";
const REQUIRED = "20261231035243_attachment_workspace_required";
const VALIDATE = "20261231035254_attachment_workspace_validate";

const run = (migration: string) =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;
    const statements = yield* migrationStatements(migration);

    yield* Effect.forEach(statements, (statement) => client.unsafe(statement), { discard: true });
  });

type Owner =
  | { readonly conversationId: string }
  | { readonly taskId: string }
  | { readonly backgroundManagerId: string };

const unowned = (owner: Owner) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const { id, blobKey, byteCount } = storedAttachmentOf(1_000);
    const columns = { conversationId: null, taskId: null, backgroundManagerId: null, ...owner };

    yield* db.execute(sql`
      insert into ${attachment}
        (id, conversation_id, task_id, background_manager_id, content_type, sha256, width, height, byte_count, blob_key, created_at)
      values (${id}, ${columns.conversationId}, ${columns.taskId}, ${columns.backgroundManagerId},
        ${CONVERSATION_MEDIA_TYPE.PNG}, ${id}, 1200, 720, ${byteCount}, ${blobKey},
        ${DateTime.formatIso(yield* DateTime.now)})
    `);

    return id;
  });

it.layer(getTestDB())("the attachment workspace backfill", (it) => {
  it.effect(
    "gives every kind of file its owner's workspace, changes nothing on a second run, and then no file can go without one",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        yield* db.execute(
          sql`alter table ${attachment} alter column organization_id drop not null`,
        );

        const owner = yield* openAccount;
        const ofAgent = yield* openWorkspace(owner);
        const ofTask = yield* openWorkspace(owner);
        const ofManager = yield* openWorkspace(owner);
        const conversationId = yield* openAgentConversation(owner, ofAgent);
        const manager = yield* openManagerAgent(owner, ofManager);
        const task = yield* createTask(owner, { organizationId: ofTask, name: "Invites" });
        const workerId = randomUUID();
        yield* db.insert(conversations).values({
          id: workerId,
          userId: owner,
          kind: CONVERSATION_KIND.CHILD,
          parentConversationId: conversationId,
        });

        const shown = yield* unowned({ conversationId });
        const ofWorker = yield* unowned({ conversationId: workerId });
        const filed = yield* unowned({ taskId: task.id });
        const background = yield* unowned({ backgroundManagerId: manager.id });

        yield* run(BACKFILL);
        yield* run(BACKFILL);
        yield* run(REQUIRED);
        yield* run(VALIDATE);

        const rows = yield* db
          .select({ id: attachment.id, organizationId: attachment.organizationId })
          .from(attachment)
          .where(inArray(attachment.id, [shown, ofWorker, filed, background]));

        expect(new Map(rows.map((row) => [row.id, row.organizationId]))).toEqual(
          new Map([
            [shown, ofAgent],
            [ofWorker, ofAgent],
            [filed, ofTask],
            [background, ofManager],
          ]),
        );
        expect(Exit.isFailure(yield* Effect.exit(unowned({ conversationId })))).toBe(true);
      }),
  );
});
