import { MessageRoleSchema } from "@repo/wire";
import type { StoredUIMessage } from "@repo/wire/ui-messages";
import { count, eq, getColumnTable, getTableColumns } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { Effect, Schema } from "effect";
import { Database } from "../core/query.js";
import { EpochMillisColumnSchema, InstantColumnSchema } from "../models/columns.js";
import { partsOf } from "../models/message-parts.js";
import { user } from "../schemas/auth.js";
import { conversations, messages, turns } from "../schemas/storage.js";
import { CONVERSATION_KIND } from "../storage-vocabulary.js";
import type { HostedStoreTestRun } from "./hosted-store-database.js";

const IdRowSchema = Schema.Struct({ id: Schema.String });

type ConversationInsert = typeof conversations.$inferInsert;

type MessageInsert = typeof messages.$inferInsert;

type TurnInsert = typeof turns.$inferInsert;

export function insertConversation(
  run: HostedStoreTestRun,
  row: Pick<ConversationInsert, "userId" | "parentConversationId"> &
    Partial<Pick<ConversationInsert, "kind">>,
): Promise<string> {
  return run(
    Effect.map(
      Database.use((db) =>
        db
          .insert(conversations)
          .values({ kind: CONVERSATION_KIND.MAIN, ...row })
          .returning({ id: conversations.id }),
      ),
      (rows) => Schema.decodeUnknownSync(IdRowSchema)(rows[0]).id,
    ),
  );
}

export function insertMessage(
  run: HostedStoreTestRun,
  row: Omit<MessageInsert, "placedAt">,
): Promise<string> {
  return run(
    Effect.map(
      Database.use((db) =>
        db
          .insert(messages)
          .values({ ...row, placedAt: new Date() })
          .returning({ id: messages.id }),
      ),
      (rows) => Schema.decodeUnknownSync(IdRowSchema)(rows[0]).id,
    ),
  );
}

export function insertTurn(run: HostedStoreTestRun, row: TurnInsert): Promise<string> {
  return run(
    Effect.map(
      Database.use((db) => db.insert(turns).values(row).returning({ id: turns.id })),
      (rows) => Schema.decodeUnknownSync(IdRowSchema)(rows[0]).id,
    ),
  );
}

const readsPartTypes = Schema.is(Schema.Array(Schema.Struct({ type: Schema.String })));

const StoredPartsColumnSchema: Schema.Codec<StoredUIMessage["parts"]> = Schema.declare(
  (input): input is StoredUIMessage["parts"] => readsPartTypes(input),
);

const MessageRowFullSchema = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  conversationId: Schema.String,
  seq: EpochMillisColumnSchema,
  turnId: Schema.NullOr(Schema.String),
  clientId: Schema.String,
  role: MessageRoleSchema,
  parts: StoredPartsColumnSchema,
  metadata: Schema.NullOr(Schema.Unknown),
  createdAt: InstantColumnSchema,
  placedAt: InstantColumnSchema,
  finishedAt: Schema.NullOr(InstantColumnSchema),
  revision: Schema.NullOr(EpochMillisColumnSchema),
});

export type MessageRowFull = Schema.Schema.Type<typeof MessageRowFullSchema>;

const decodeMessageRow = Schema.decodeUnknownSync(MessageRowFullSchema);

export function readMessagesByConversationTyped(
  run: HostedStoreTestRun,
  conversationId: string,
): Promise<readonly MessageRowFull[]> {
  return run(
    Effect.map(
      Database.use((db) =>
        db
          .select({ ...getTableColumns(messages), parts: partsOf(messages) })
          .from(messages)
          .where(eq(messages.conversationId, conversationId))
          .orderBy(messages.seq),
      ),
      (rows) => rows.map((row) => decodeMessageRow(row)),
    ),
  );
}

export function deleteUser(run: HostedStoreTestRun, id: string): Promise<void> {
  return run(Effect.asVoid(Database.use((db) => db.delete(user).where(eq(user.id, id)))));
}

function countRows(column: PgColumn, value: string) {
  return Effect.map(
    Database.use((db) =>
      db.select({ count: count() }).from(getColumnTable(column)).where(eq(column, value)),
    ),
    (rows) => Schema.decodeUnknownSync(Schema.Struct({ count: Schema.Number }))(rows[0]).count,
  );
}

export function countRowsWhere(
  run: HostedStoreTestRun,
  column: PgColumn,
  value: string,
): Promise<number> {
  return run(countRows(column, value));
}
