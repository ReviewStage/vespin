import { type ReplyButtonAction, replyButtonActionSchema } from "@repo/features/reply-button-wire";
import { and, eq, exists, isNull, lt, or, sql } from "drizzle-orm";
import { Duration, Effect, type Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { replyButtonTable as button } from "../schemas/reply-button.js";
import { task } from "../schemas/task.js";
import { taskReachableBy } from "./workspace-store.js";

type ButtonEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const PRESS_CLAIM_LAPSE = Duration.minutes(15);

const ReplyButtonSchema = Schema.Struct({
  id: Schema.String,
  agentId: Schema.String,
  taskId: Schema.String,
  organizationId: Schema.String,
  label: Schema.String,
  action: replyButtonActionSchema,
  pressedBy: Schema.NullOr(Schema.String),
  pressedAt: Schema.NullOr(Schema.Date),
  landedAt: Schema.NullOr(Schema.Date),
  reachedAgentId: Schema.NullOr(Schema.String),
});

export type ReplyButton = typeof ReplyButtonSchema.Type;

const findButton = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, buttonId: Schema.String }),
  Result: ReplyButtonSchema,
  execute: ({ userId, buttonId }) =>
    Database.use((db) =>
      db
        .select({
          id: button.id,
          agentId: button.agentId,
          taskId: agentTable.taskId,
          organizationId: agentTable.organizationId,
          label: button.label,
          action: button.action,
          pressedBy: button.pressedBy,
          pressedAt: button.pressedAt,
          landedAt: button.landedAt,
          reachedAgentId: button.reachedAgentId,
        })
        .from(button)
        .innerJoin(agentTable, eq(agentTable.id, button.agentId))
        .innerJoin(task, eq(task.id, agentTable.taskId))
        .where(and(eq(button.id, buttonId), taskReachableBy(userId))),
    ),
});

const insertButton = SqlSchema.findOne({
  Request: Schema.Struct({
    agentId: Schema.String,
    label: Schema.String,
    action: replyButtonActionSchema,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ agentId, label, action, now }) =>
    Database.use((db) =>
      db
        .insert(button)
        .values({ agentId, label, action, createdAt: now })
        .returning({ id: button.id }),
    ),
});

const PressSchema = Schema.Struct({ buttonId: Schema.String, userId: Schema.String });

const claimPress = SqlSchema.findAll({
  Request: Schema.Struct({ ...PressSchema.fields, now: Schema.Date, lapsedBefore: Schema.Date }),
  Result: Schema.Struct({ attempt: Schema.String }),
  execute: ({ buttonId, userId, now, lapsedBefore }) =>
    Database.use((db) =>
      db
        .update(button)
        .set({ pressedBy: userId, pressedAt: now, pressAttempt: sql`gen_random_uuid()` })
        .where(
          and(
            eq(button.id, buttonId),
            isNull(button.landedAt),
            or(
              isNull(button.pressedAt),
              eq(button.pressedBy, userId),
              isNull(button.pressedBy),
              lt(button.pressedAt, lapsedBefore),
            ),
            exists(
              db
                .select({ id: agentTable.id })
                .from(agentTable)
                .innerJoin(task, eq(task.id, agentTable.taskId))
                .where(and(eq(agentTable.id, button.agentId), taskReachableBy(userId))),
            ),
          ),
        )
        .returning({ attempt: sql<string>`${button.pressAttempt}::text` }),
    ),
});

const settlePress = SqlSchema.void({
  Request: Schema.Struct({
    ...PressSchema.fields,
    reachedAgentId: Schema.String,
    now: Schema.Date,
  }),
  execute: ({ buttonId, userId, reachedAgentId, now }) =>
    Database.use((db) =>
      db
        .update(button)
        .set({
          pressedBy: userId,
          pressedAt: sql`coalesce(${button.pressedAt}, ${now})`,
          reachedAgentId,
          landedAt: now,
        })
        .where(
          and(
            eq(button.id, buttonId),
            isNull(button.landedAt),
            or(eq(button.pressedBy, userId), isNull(button.pressedBy)),
          ),
        ),
    ),
});

const releasePress = SqlSchema.void({
  Request: Schema.Struct({ buttonId: Schema.String, attempt: Schema.String }),
  execute: ({ buttonId, attempt }) =>
    Database.use((db) =>
      db
        .update(button)
        .set({ pressedBy: null, pressedAt: null, pressAttempt: null })
        .where(
          and(eq(button.id, buttonId), eq(button.pressAttempt, attempt), isNull(button.landedAt)),
        ),
    ),
});

const findStartedAgent = SqlSchema.findAll({
  Request: Schema.Struct({ buttonId: Schema.String, taskId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ buttonId, taskId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(and(eq(agentTable.taskId, taskId), eq(agentTable.idempotencyKey, buttonId)))
        .limit(1),
    ),
});

export function makeReplyButton(
  agentId: string,
  label: string,
  action: ReplyButtonAction,
  now: Date,
): ButtonEffect<string> {
  return insertButton({ agentId, label, action, now }).pipe(
    Effect.map((row) => row.id),
    Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)),
  );
}

export function readReplyButton(
  userId: string,
  buttonId: string,
): ButtonEffect<Option.Option<ReplyButton>> {
  return findButton({ userId, buttonId });
}

export function claimReplyButtonPress(
  buttonId: string,
  userId: string,
  now: Date,
): ButtonEffect<string | undefined> {
  const lapsedBefore = new Date(now.getTime() - Duration.toMillis(PRESS_CLAIM_LAPSE));

  return Effect.map(
    claimPress({ buttonId, userId, now, lapsedBefore }),
    (rows) => rows[0]?.attempt,
  );
}

export function settleReplyButtonPress(
  buttonId: string,
  userId: string,
  reachedAgentId: string,
  now: Date,
): ButtonEffect<void> {
  return settlePress({ buttonId, userId, reachedAgentId, now });
}

export function releaseReplyButtonPress(buttonId: string, attempt: string): ButtonEffect<void> {
  return releasePress({ buttonId, attempt });
}

export function readAgentStartedByPress(
  buttonId: string,
  taskId: string,
): ButtonEffect<string | undefined> {
  return Effect.map(findStartedAgent({ buttonId, taskId }), (rows) => rows[0]?.id);
}
