import { literalsReadingUnknown } from "@repo/wire";
import { and, eq, inArray } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import {
  agentSessionSandboxTable,
  SANDBOX_PROVIDER,
  type SandboxProvider,
} from "../schemas/agent-session-sandbox.js";
import { conversations } from "../schemas/storage.js";

type SessionSandboxEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export const UNKNOWN_SANDBOX_PROVIDER = "unknown";

const ProviderReadSchema = literalsReadingUnknown(
  [...Object.values(SANDBOX_PROVIDER), UNKNOWN_SANDBOX_PROVIDER],
  UNKNOWN_SANDBOX_PROVIDER,
);

const SessionSandboxSchema = Schema.Struct({
  provider: ProviderReadSchema,
  instanceId: Schema.String,
});

export type SessionSandbox = typeof SessionSandboxSchema.Type;

export interface SessionSandboxInstance {
  readonly provider: SandboxProvider;
  readonly instanceId: string;
}

export interface SessionSandboxAsk {
  readonly sessionId: string;
  readonly agentId: string;
  readonly recordedAt: Date;
}

const SESSION_SANDBOX_COLUMNS = {
  provider: agentSessionSandboxTable.provider,
  instanceId: agentSessionSandboxTable.instanceId,
};

const RecordSchema = Schema.Struct({
  sessionId: Schema.String,
  agentId: Schema.String,
  provider: Schema.Literals(Object.values(SANDBOX_PROVIDER)),
  instanceId: Schema.String,
  recordedAt: Schema.Date,
});

const findSessionSandbox = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: SessionSandboxSchema,
  execute: (sessionId) =>
    Database.use((db) =>
      db
        .select(SESSION_SANDBOX_COLUMNS)
        .from(agentSessionSandboxTable)
        .where(eq(agentSessionSandboxTable.sessionId, sessionId))
        .limit(1),
    ),
});

const findSessionAgent = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ agentId: Schema.String }),
  execute: (sessionId) =>
    Database.use((db) =>
      db
        .select({ agentId: agentTable.id })
        .from(agentTable)
        .innerJoin(conversations, eq(conversations.id, agentTable.conversationId))
        .where(eq(conversations.runtimeSessionId, sessionId))
        .limit(1),
    ),
});

const findSessionSandboxes = SqlSchema.findAll({
  Request: Schema.Array(Schema.String),
  Result: Schema.Struct({ sessionId: Schema.String, ...SessionSandboxSchema.fields }),
  execute: (sessionIds) =>
    Database.use((db) =>
      db
        .select({ sessionId: agentSessionSandboxTable.sessionId, ...SESSION_SANDBOX_COLUMNS })
        .from(agentSessionSandboxTable)
        .where(inArray(agentSessionSandboxTable.sessionId, sessionIds)),
    ),
});

const upsertSessionSandbox = SqlSchema.void({
  Request: RecordSchema,
  execute: (record) =>
    Database.use((db) =>
      db
        .insert(agentSessionSandboxTable)
        .values(record)
        .onConflictDoUpdate({
          target: agentSessionSandboxTable.sessionId,
          set: {
            agentId: record.agentId,
            provider: record.provider,
            instanceId: record.instanceId,
            recordedAt: record.recordedAt,
          },
        }),
    ),
});

const insertSessionSandbox = SqlSchema.void({
  Request: RecordSchema,
  execute: (record) =>
    Database.use((db) =>
      db
        .insert(agentSessionSandboxTable)
        .values(record)
        .onConflictDoNothing({ target: agentSessionSandboxTable.sessionId }),
    ),
});

const deleteSessionSandbox = SqlSchema.void({
  Request: Schema.Struct({ sessionId: Schema.String, instanceId: Schema.String }),
  execute: ({ sessionId, instanceId }) =>
    Database.use((db) =>
      db
        .delete(agentSessionSandboxTable)
        .where(
          and(
            eq(agentSessionSandboxTable.sessionId, sessionId),
            eq(agentSessionSandboxTable.instanceId, instanceId),
          ),
        ),
    ),
});

export function sessionSandboxOf(
  sessionId: string,
): SessionSandboxEffect<Option.Option<SessionSandbox>> {
  return findSessionSandbox(sessionId);
}

export function sessionAgentOf(sessionId: string): SessionSandboxEffect<Option.Option<string>> {
  return Effect.map(
    findSessionAgent(sessionId),
    Option.map((row) => row.agentId),
  );
}

export function sessionSandboxesOf(
  sessionIds: readonly string[],
): SessionSandboxEffect<readonly (SessionSandbox & { readonly sessionId: string })[]> {
  return sessionIds.length === 0 ? Effect.succeed([]) : findSessionSandboxes(sessionIds);
}

export function settledSessionSandbox<E, R>(
  ask: SessionSandboxAsk,
  provider: SandboxProvider,
  settle: Effect.Effect<SessionSandboxInstance, E, R>,
): Effect.Effect<SessionSandboxInstance, E | StoreFailure, R | DatabaseServices> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        yield* client`select pg_advisory_xact_lock(hashtextextended(${ask.sessionId}, 43))`;
        const standing = yield* findSessionSandbox(ask.sessionId);

        if (Option.isSome(standing) && standing.value.provider === provider) {
          return { provider, instanceId: standing.value.instanceId };
        }

        const settled = yield* settle;
        yield* upsertSessionSandbox({ ...ask, ...settled });

        return settled;
      }),
    ),
  );
}

export function adoptedSessionSandbox(
  ask: SessionSandboxAsk,
  instance: SessionSandboxInstance,
): SessionSandboxEffect<SessionSandbox> {
  return Effect.andThen(
    insertSessionSandbox({ ...ask, ...instance }),
    Effect.map(findSessionSandbox(ask.sessionId), (stored) =>
      Option.getOrElse(stored, () => instance),
    ),
  );
}

export function forgetSessionSandbox(
  sessionId: string,
  instanceId: string,
): SessionSandboxEffect<void> {
  return deleteSessionSandbox({ sessionId, instanceId });
}
