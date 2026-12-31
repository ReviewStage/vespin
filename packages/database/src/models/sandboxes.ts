import { SANDBOX_PROVIDER } from "@repo/wire";
import { and, eq, inArray, or, type SQL, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, inTransaction } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { sandboxTable } from "../schemas/sandbox.js";

export const sandboxIdNamed = (name: string): SQL<string> =>
  sql<string>`(select ${sandboxTable.id} from ${sandboxTable} where ${sandboxTable.providerRef} = ${name})`;

const AgentSandboxIdentity = Schema.Struct({
  name: Schema.String,
  agentId: Schema.String,
  provider: Schema.NullOr(Schema.String),
  at: Schema.Date,
});

export const identifyAgentSandbox = SqlSchema.void({
  Request: AgentSandboxIdentity,
  execute: ({ name, agentId, provider, at }) =>
    Database.use((db) =>
      db
        .insert(sandboxTable)
        .select(
          db
            .select({
              id: sql<string>`gen_random_uuid()`.as("id"),
              organizationId: agentTable.organizationId,
              provider: sql<string | null>`${provider}::text`.as("provider"),
              providerRef: sql<string>`${name}::text`.as("provider_ref"),
              userId: agentTable.userId,
              agentId: agentTable.id,
              deviceId: sql<string | null>`null::uuid`.as("device_id"),
              createdAt: sql<Date>`${at.toISOString()}::timestamptz`.as("created_at"),
            })
            .from(agentTable)
            .where(eq(agentTable.id, agentId)),
        )
        .onConflictDoNothing({ target: sandboxTable.providerRef }),
    ),
});

export const agentSandboxTaken = SqlSchema.void({
  Request: AgentSandboxIdentity,
  execute: ({ name, agentId, provider }) =>
    Database.use((db) => {
      const known = provider === null ? undefined : { provider };

      return db
        .update(sandboxTable)
        .set({ agentId, ...known })
        .where(
          and(
            eq(sandboxTable.providerRef, name),
            or(
              sql`${sandboxTable.agentId} is distinct from ${agentId}`,
              provider === null
                ? undefined
                : sql`${sandboxTable.provider} is distinct from ${provider}`,
            ),
          ),
        );
    }),
});

export const agentSandboxWritten = <A, E, R>(
  identity: typeof AgentSandboxIdentity.Type,
  write: Effect.Effect<Option.Option<A>, E, R>,
) =>
  inTransaction(
    Effect.gen(function* () {
      yield* identifyAgentSandbox(identity);
      const written = yield* write;

      if (Option.isSome(written)) yield* agentSandboxTaken(identity);

      return written;
    }),
  );

const HostSandboxIdentity = Schema.Struct({
  name: Schema.String,
  organizationId: Schema.String,
  userId: Schema.String,
  deviceId: Schema.String,
});

export const identifyHostSandbox = SqlSchema.void({
  Request: HostSandboxIdentity,
  execute: ({ name, ...host }) =>
    Database.use((db) =>
      db
        .insert(sandboxTable)
        .values({ ...host, providerRef: name, provider: SANDBOX_PROVIDER.HOST })
        .onConflictDoNothing({ target: sandboxTable.providerRef }),
    ),
});

export const hostSandboxTaken = SqlSchema.void({
  Request: HostSandboxIdentity,
  execute: ({ name, ...host }) =>
    Database.use((db) =>
      db
        .update(sandboxTable)
        .set({ ...host, provider: SANDBOX_PROVIDER.HOST })
        .where(eq(sandboxTable.providerRef, name)),
    ),
});

export const hostSandboxesMoved = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    from: Schema.Array(Schema.String),
    to: Schema.String,
  }),
  execute: ({ userId, from, to }) =>
    Database.use((db) =>
      db
        .update(sandboxTable)
        .set({ deviceId: to })
        .where(and(eq(sandboxTable.userId, userId), inArray(sandboxTable.deviceId, [...from]))),
    ),
});
