import { and, eq, gte, isNull } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type QueryError } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { agentWakeupTable } from "../schemas/agent-wakeup.js";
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

const StandingRowSchema = Schema.Struct({
  id: Schema.String,
  agentId: Schema.String,
  userId: Schema.String,
  prompt: Schema.String,
});

const readStanding = SqlSchema.findOneOption({
  Request: Schema.Struct({ id: Schema.String }),
  Result: StandingRowSchema,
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
        .where(and(eq(agentWakeupTable.id, id), isNull(agentTable.archivedAt))),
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

export function bookAgentWakeup(agentId: string, wakeup: AgentWakeup): WakeupEffect<string> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        yield* deleteOfAgent({ agentId });
        const inserted = yield* insertWakeup({ agentId, ...wakeup });

        return Option.getOrThrow(inserted).id;
      }),
    ),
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

export function deleteAgentWakeup(id: string): WakeupEffect<void> {
  return deleteOne({ id });
}
