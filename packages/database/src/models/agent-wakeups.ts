import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, isNotNull, isNull, lt } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type QueryError } from "../core/query.js";
import { findRowOption } from "../core/rows.js";
import { agentTable } from "../schemas/agent.js";
import { agentWakeupTable } from "../schemas/agent-wakeup.js";
import { armDueCheck, DUE_CHECK_KIND, transactionArmingDueChecks } from "./due-checks.js";
import { QUIET_TASK_SUBJECT, quietTaskChecksTried } from "./task-stalls.js";

type WakeupEffect<A> = Effect.Effect<A, QueryError | Schema.SchemaError, DatabaseServices>;

export interface AgentWakeup {
  readonly at: Date;
  readonly prompt: string;
}

export interface StandingAgentWakeup {
  readonly id: string;
  readonly agentId: string;
  readonly userId: string;
  readonly prompt: string;
}

export interface OverdueAgentWakeup {
  readonly id: string;
  readonly dueAt: Date;
}

const deleteOfAgent = SqlSchema.void({
  Request: Schema.Struct({ agentId: Schema.String }),
  execute: ({ agentId }) =>
    Database.use((db) => db.delete(agentWakeupTable).where(eq(agentWakeupTable.agentId, agentId))),
});

const insertWakeup = SqlSchema.findOneOption({
  Request: Schema.Struct({ agentId: Schema.String, at: Schema.Date, prompt: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ agentId, at, prompt }) =>
    Database.use((db) =>
      db
        .insert(agentWakeupTable)
        .values({ agentId, prompt, dueAt: at })
        .returning({ id: agentWakeupTable.id }),
    ),
});

const readStanding = findRowOption({
  Request: Schema.Struct({ id: Schema.String }),
  decode: { userId: Schema.String },
  execute: ({ id }) =>
    Database.use((db) =>
      db
        .select({
          id: agentWakeupTable.id,
          agentId: agentWakeupTable.agentId,
          userId: agentTable.userId,
          prompt: agentWakeupTable.prompt,
        })
        .from(agentWakeupTable)
        .innerJoin(agentTable, eq(agentTable.id, agentWakeupTable.agentId))
        .where(
          and(
            eq(agentWakeupTable.id, id),
            isNull(agentTable.archivedAt),
            isNotNull(agentTable.userId),
          ),
        ),
    ),
});

const findOverdue = SqlSchema.findAll({
  Request: Schema.Struct({ dueSince: Schema.Date, before: Schema.Date, limit: Schema.Number }),
  Result: Schema.Struct({ id: Schema.String, dueAt: Schema.Date }),
  execute: ({ dueSince, before, limit }) =>
    Database.use((db) =>
      db
        .select({ id: agentWakeupTable.id, dueAt: agentWakeupTable.dueAt })
        .from(agentWakeupTable)
        .innerJoin(agentTable, eq(agentTable.id, agentWakeupTable.agentId))
        .where(
          and(
            gte(agentWakeupTable.dueAt, dueSince),
            lt(agentWakeupTable.dueAt, before),
            isNull(agentTable.archivedAt),
            isNotNull(agentTable.userId),
          ),
        )
        .orderBy(asc(agentWakeupTable.dueAt))
        .limit(limit),
    ),
});

const readByAgent = SqlSchema.findOneOption({
  Request: Schema.Struct({ agentId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String, prompt: Schema.String }),
  execute: ({ agentId }) =>
    Database.use((db) =>
      db
        .select({ id: agentWakeupTable.id, prompt: agentWakeupTable.prompt })
        .from(agentWakeupTable)
        .where(eq(agentWakeupTable.agentId, agentId))
        .limit(1),
    ),
});

const readOfAgent = SqlSchema.findOneOption({
  Request: Schema.Struct({ agentId: Schema.String, dueSince: Schema.Date }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ agentId, dueSince }) =>
    Database.use((db) =>
      db
        .select({ id: agentWakeupTable.id })
        .from(agentWakeupTable)
        .where(and(eq(agentWakeupTable.agentId, agentId), gte(agentWakeupTable.dueAt, dueSince)))
        .limit(1),
    ),
});

const deleteOne = SqlSchema.void({
  Request: Schema.Struct({ id: Schema.String }),
  execute: ({ id }) =>
    Database.use((db) => db.delete(agentWakeupTable).where(eq(agentWakeupTable.id, id))),
});

const moveOne = SqlSchema.findOneOption({
  Request: Schema.Struct({ id: Schema.String, at: Schema.Date }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ id, at }) =>
    Database.use((db) =>
      db
        .update(agentWakeupTable)
        .set({ id: randomUUID(), dueAt: at })
        .where(eq(agentWakeupTable.id, id))
        .returning({ id: agentWakeupTable.id }),
    ),
});

export function bookAgentWakeup(agentId: string, wakeup: AgentWakeup): WakeupEffect<string> {
  return transactionArmingDueChecks(
    Effect.gen(function* () {
      yield* deleteOfAgent({ agentId });
      const { id } = Option.getOrThrow(yield* insertWakeup({ agentId, ...wakeup }));
      yield* armDueCheck({ kind: DUE_CHECK_KIND.AGENT_WAKEUP, id, dueAt: wakeup.at.getTime() });

      return id;
    }),
  );
}

export function cancelAgentWakeup(agentId: string): WakeupEffect<void> {
  return Effect.andThen(
    deleteOfAgent({ agentId }),
    quietTaskChecksTried(QUIET_TASK_SUBJECT.AGENT, agentId),
  );
}

export function cancelAgentWakeupMatching(
  agentId: string,
  matches: (prompt: string) => boolean,
): WakeupEffect<boolean> {
  return Effect.gen(function* () {
    const standing = yield* readByAgent({ agentId });

    if (Option.isNone(standing) || !matches(standing.value.prompt)) return false;
    yield* deleteOne({ id: standing.value.id });
    yield* quietTaskChecksTried(QUIET_TASK_SUBJECT.AGENT, agentId);

    return true;
  });
}

export function agentWakeupBooked(agentId: string, dueSince: Date): WakeupEffect<boolean> {
  return Effect.map(readOfAgent({ agentId, dueSince }), Option.isSome);
}

export function standingAgentWakeup(id: string): WakeupEffect<Option.Option<StandingAgentWakeup>> {
  return readStanding({ id });
}

export function overdueAgentWakeups(
  dueSince: Date,
  before: Date,
  limit: number,
): WakeupEffect<readonly OverdueAgentWakeup[]> {
  return findOverdue({ dueSince, before, limit });
}

export function moveAgentWakeup(id: string, at: Date): WakeupEffect<void> {
  return transactionArmingDueChecks(
    Effect.gen(function* () {
      const moved = yield* moveOne({ id, at });

      if (Option.isNone(moved)) return;
      yield* armDueCheck({
        kind: DUE_CHECK_KIND.AGENT_WAKEUP,
        id: moved.value.id,
        dueAt: at.getTime(),
      });
    }),
  );
}

export function deleteAgentWakeup(id: string): WakeupEffect<void> {
  return deleteOne({ id });
}
