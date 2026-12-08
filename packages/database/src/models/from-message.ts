import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { FROM_MESSAGE_HOW, type FromMessage } from "@repo/features/manager-chat-live";
import { UI_PART_TYPE } from "@repo/features/turn-run";
import { and, asc, eq, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { messages } from "../schemas/storage.js";

export interface FromMessageCaller {
  readonly userId: string;
  readonly agentId: string;
  readonly conversationId: string;
}

export interface FromMessageAsk {
  readonly turnId: string | null;
  readonly named: string | undefined;
}

const journal = alias(messages, "journal");

const CallerSchema = Schema.Struct({
  userId: Schema.String,
  agentId: Schema.String,
  conversationId: Schema.String,
});

const ChatIdRowSchema = Schema.Struct({ chatId: Schema.String });

const memberLineOfCaller = (caller: typeof CallerSchema.Type) =>
  and(
    eq(inboxMessage.agentId, caller.agentId),
    eq(inboxMessage.author, INBOX_MESSAGE_AUTHOR.MEMBER),
    eq(messages.userId, caller.userId),
    eq(messages.conversationId, caller.conversationId),
  );

const findNamedLine = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...CallerSchema.fields, chatId: Schema.String }),
  Result: ChatIdRowSchema,
  execute: (request) =>
    Database.use((db) =>
      db
        .select({ chatId: sql<string>`${inboxMessage.chatId}` })
        .from(inboxMessage)
        .innerJoin(messages, eq(messages.id, inboxMessage.lineId))
        .where(
          and(
            memberLineOfCaller(request),
            eq(inboxMessage.chatId, request.chatId),
            isNotNull(messages.turnId),
          ),
        )
        .limit(1),
    ),
});

const findTurnLines = SqlSchema.findAll({
  Request: Schema.Struct({ ...CallerSchema.fields, turnId: Schema.String }),
  Result: ChatIdRowSchema,
  execute: (request) =>
    Database.use((db) => {
      const stepsBegun = db
        .select({
          steps: sql<number>`(
            select count(*)::int from jsonb_array_elements(${journal.parts}) as part(value)
            where part.value->>'type' = ${UI_PART_TYPE.STEP_START}
          )`,
        })
        .from(journal)
        .where(
          and(
            eq(journal.conversationId, request.conversationId),
            eq(journal.clientId, request.turnId),
          ),
        );

      return db
        .select({ chatId: sql<string>`${inboxMessage.chatId}` })
        .from(inboxMessage)
        .innerJoin(messages, eq(messages.id, inboxMessage.lineId))
        .where(
          and(
            memberLineOfCaller(request),
            eq(messages.turnId, request.turnId),
            or(
              isNull(messages.takenAfterStep),
              lt(messages.takenAfterStep, sql`coalesce((${stepsBegun}), 0)`),
            ),
          ),
        )
        .orderBy(sql`${messages.takenAfterStep} asc nulls first`, asc(messages.seq));
    }),
});

function fromChat(
  caller: FromMessageCaller,
  chatId: string,
  how: FromMessage["how"],
): Option.Option<FromMessage> {
  return Option.some({ agentId: caller.agentId, chatId, how });
}

export function findFromMessage(
  caller: FromMessageCaller,
  ask: FromMessageAsk,
): Effect.Effect<Option.Option<FromMessage>, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    if (ask.named !== undefined) {
      const named = yield* findNamedLine({ ...caller, chatId: ask.named });

      if (Option.isSome(named)) return fromChat(caller, named.value.chatId, FROM_MESSAGE_HOW.NAMED);
    }

    if (ask.turnId === null) return Option.none();
    const taken = yield* findTurnLines({ ...caller, turnId: ask.turnId });
    const latest = taken.at(-1);

    if (latest === undefined) return Option.none();

    return fromChat(
      caller,
      latest.chatId,
      taken.length === 1 ? FROM_MESSAGE_HOW.ONLY : FROM_MESSAGE_HOW.INFERRED,
    );
  });
}
