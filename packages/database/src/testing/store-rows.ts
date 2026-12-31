import { MessageRoleSchema } from "@repo/wire";
import type { StoredUIMessage } from "@repo/wire/ui-messages";
import { count, eq, getColumnTable, getTableColumns } from "drizzle-orm";
import type { PgColumn, PgInsertValue } from "drizzle-orm/pg-core";
import { Effect, Schema } from "effect";
import { Database } from "../core/query.js";
import { EpochMillisColumnSchema, InstantColumnSchema } from "../models/columns.js";
import { partsOf } from "../models/message-parts.js";
import { user } from "../schemas/auth.js";
import { messagePart } from "../schemas/message-part.js";
import { conversations, messages, turns } from "../schemas/storage.js";
import { CONVERSATION_KIND } from "../storage-vocabulary.js";
import type { HostedStoreTestRun } from "./hosted-store-database.js";

const IdRowSchema = Schema.Struct({ id: Schema.String });

type ConversationInsert = typeof conversations.$inferInsert;

type MessageInsert = PgInsertValue<typeof messages> & {
  readonly parts: StoredUIMessage["parts"];
};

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

export const insertMessageRows = /* @__PURE__ */ Effect.fnUntraced(function* (
  rows: MessageInsert | readonly MessageInsert[],
) {
  const db = yield* Database;
  const written: { readonly id: string }[] = [];

  for (const { parts, ...row } of [rows].flat()) {
    const [message] = yield* db.insert(messages).values(row).returning({ id: messages.id });

    if (message === undefined) return yield* Effect.die("the message was not written");
    written.push(message);

    if (parts.length > 0) {
      yield* db
        .insert(messagePart)
        .values(parts.map((part, place) => ({ messageId: message.id, place, part })));
    }
  }

  return written;
});

export function insertMessage(
  run: HostedStoreTestRun,
  row: Omit<MessageInsert, "placedAt">,
): Promise<string> {
  return run(
    Effect.map(
      insertMessageRows({ ...row, placedAt: new Date() }),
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
