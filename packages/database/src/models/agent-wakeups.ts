import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, isNotNull, isNull, lt, type SQL, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { AgentWakeupStateSchema } from "../agent-wakeup-state.js";
import { Database, type DatabaseServices, type QueryError } from "../core/query.js";
import { findRowOption } from "../core/rows.js";
import { agentTable } from "../schemas/agent.js";
import { armDueCheck, DUE_CHECK_KIND } from "./due-checks.js";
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

const NO_WAKEUP = { wakeupDueAt: null, wakeupState: null } as const;

const WAKEUP_ID = sql<string>`${agentTable.wakeupState} ->> 'id'`;

const bookedAs = (id: string): SQL | undefined =>
  and(isNotNull(agentTable.wakeupDueAt), eq(WAKEUP_ID, id));

const clearOfAgent = SqlSchema.void({
  Request: Schema.Struct({ agentId: Schema.String }),
  execute: ({ agentId }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set(NO_WAKEUP)
        .where(and(eq(agentTable.id, agentId), isNotNull(agentTable.wakeupDueAt))),
    ),
});

const writeWakeup = SqlSchema.findOne({
  Request: Schema.Struct({
    agentId: Schema.String,
    at: Schema.Date,
    state: AgentWakeupStateSchema,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ agentId, at, state }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ wakeupDueAt: at, wakeupState: state })
        .where(eq(agentTable.id, agentId))
        .returning({ id: WAKEUP_ID }),
    ),
});

const readStanding = findRowOption({
  Request: Schema.Struct({ id: Schema.String }),
  decode: { userId: Schema.String, state: AgentWakeupStateSchema },
  execute: ({ id }) =>
    Database.use((db) =>
      db
        .select({
          agentId: agentTable.id,
          userId: agentTable.userId,
          state: agentTable.wakeupState,
        })
        .from(agentTable)
        .where(and(bookedAs(id), isNull(agentTable.archivedAt), isNotNull(agentTable.userId))),
    ),
});

const findOverdue = SqlSchema.findAll({
  Request: Schema.Struct({ dueSince: Schema.Date, before: Schema.Date, limit: Schema.Number }),
  Result: Schema.Struct({ id: Schema.String, dueAt: Schema.Date }),
  execute: ({ dueSince, before, limit }) =>
    Database.use((db) =>
      db
        .select({ id: WAKEUP_ID, dueAt: agentTable.wakeupDueAt })
        .from(agentTable)
        .where(
          and(
            gte(agentTable.wakeupDueAt, dueSince),
            lt(agentTable.wakeupDueAt, before),
            isNull(agentTable.archivedAt),
            isNotNull(agentTable.userId),
          ),
        )
        .orderBy(asc(agentTable.wakeupDueAt))
        .limit(limit),
    ),
});

const readByAgent = findRowOption({
  Request: Schema.Struct({ agentId: Schema.String }),
  decode: { state: AgentWakeupStateSchema },
  execute: ({ agentId }) =>
    Database.use((db) =>
      db
        .select({ state: agentTable.wakeupState })
        .from(agentTable)
        .where(and(eq(agentTable.id, agentId), isNotNull(agentTable.wakeupDueAt)))
        .limit(1),
    ),
});

const readOfAgent = SqlSchema.findOneOption({
  Request: Schema.Struct({ agentId: Schema.String, dueSince: Schema.Date }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ agentId, dueSince }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(and(eq(agentTable.id, agentId), gte(agentTable.wakeupDueAt, dueSince)))
        .limit(1),
    ),
});

const clearOne = SqlSchema.void({
  Request: Schema.Struct({ id: Schema.String }),
  execute: ({ id }) =>
    Database.use((db) => db.update(agentTable).set(NO_WAKEUP).where(bookedAs(id))),
});

const moveOne = SqlSchema.findOneOption({
  Request: Schema.Struct({ id: Schema.String, at: Schema.Date }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ id, at }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({
          wakeupDueAt: at,
          wakeupState: sql`jsonb_set(${agentTable.wakeupState}, '{id}', to_jsonb(${randomUUID()}::text))`,
        })
        .where(bookedAs(id))
        .returning({ id: WAKEUP_ID }),
    ),
});

export function bookAgentWakeup(
  agentId: string,
  { at, prompt }: AgentWakeup,
): WakeupEffect<string> {
  return Effect.gen(function* () {
    const createdAt = yield* DateTime.nowAsDate;

    const { id } = yield* writeWakeup({
      agentId,
      at,
      state: { id: randomUUID(), prompt, createdAt },
    });

    yield* armDueCheck({ kind: DUE_CHECK_KIND.AGENT_WAKEUP, id, dueAt: at.getTime() });

    return id;
  }).pipe(Effect.catchTag("NoSuchElementError", Effect.die));
}

export function cancelAgentWakeup(agentId: string): WakeupEffect<void> {
  return Effect.andThen(
    clearOfAgent({ agentId }),
    quietTaskChecksTried(QUIET_TASK_SUBJECT.AGENT, agentId),
  );
}

export function cancelAgentWakeupMatching(
  agentId: string,
  matches: (prompt: string) => boolean,
): WakeupEffect<boolean> {
  return Effect.gen(function* () {
    const standing = yield* readByAgent({ agentId });

    if (Option.isNone(standing) || !matches(standing.value.state.prompt)) return false;
    yield* clearOne({ id: standing.value.state.id });
    yield* quietTaskChecksTried(QUIET_TASK_SUBJECT.AGENT, agentId);

    return true;
  });
}

export function agentWakeupBooked(agentId: string, dueSince: Date): WakeupEffect<boolean> {
  return Effect.map(readOfAgent({ agentId, dueSince }), Option.isSome);
}

export function standingAgentWakeup(id: string): WakeupEffect<Option.Option<StandingAgentWakeup>> {
  return Effect.map(
    readStanding({ id }),
    Option.map(({ agentId, userId, state }) => ({ id, agentId, userId, prompt: state.prompt })),
  );
}

export function overdueAgentWakeups(
  dueSince: Date,
  before: Date,
  limit: number,
): WakeupEffect<readonly OverdueAgentWakeup[]> {
  return findOverdue({ dueSince, before, limit });
}

export function moveAgentWakeup(id: string, at: Date): WakeupEffect<void> {
  return Effect.gen(function* () {
    const moved = yield* moveOne({ id, at });

    if (Option.isNone(moved)) return;
    yield* armDueCheck({
      kind: DUE_CHECK_KIND.AGENT_WAKEUP,
      id: moved.value.id,
      dueAt: at.getTime(),
    });
  });
}

export function deleteAgentWakeup(id: string): WakeupEffect<void> {
  return clearOne({ id });
}
