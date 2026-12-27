import { MESSAGE_CHANNEL, MESSAGE_ROLE } from "@repo/wire";
import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type QueryError } from "../core/query.js";
import { messages } from "../schemas/storage.js";
import { holdsPart } from "./message-parts.js";
import type { ConversationTarget } from "./writer.js";

const answers = alias(messages, "answers");

const LINE_CHANNEL = sql<string | null>`${messages.metadata} ->> 'channel'`;

const SAYS_SOMETHING = holdsPart(
  answers,
  sql`held.part ->> 'type' not like 'data-%' and held.part ->> 'type' <> 'step-start'`,
);

const countUnanswered = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String }),
  Result: Schema.Struct({ count: Schema.Number }),
  execute: ({ userId, conversationId }) =>
    Database.use((db) => {
      const answered = db
        .select({ seq: sql<number>`${answers.seq}` })
        .from(answers)
        .where(
          and(
            eq(answers.conversationId, conversationId),
            eq(answers.role, MESSAGE_ROLE.ASSISTANT),
            isNotNull(answers.turnId),
            SAYS_SOMETHING,
          ),
        )
        .orderBy(desc(answers.seq))
        .limit(1);

      return db
        .select({ count: sql<number>`count(*)::int` })
        .from(messages)
        .where(
          and(
            eq(messages.userId, userId),
            eq(messages.conversationId, conversationId),
            eq(messages.role, MESSAGE_ROLE.USER),
            eq(LINE_CHANNEL, MESSAGE_CHANNEL.CARRY_ON),
            isNull(messages.withdrawnAt),
            sql`${messages.seq} > coalesce((${answered}), -1)`,
          ),
        );
    }),
});

export function carryOnsUnanswered(
  target: ConversationTarget,
): Effect.Effect<number, QueryError | Schema.SchemaError, DatabaseServices> {
  return Effect.map(countUnanswered(target), (row) =>
    Option.match(row, { onNone: () => 0, onSome: ({ count }) => count }),
  );
}
