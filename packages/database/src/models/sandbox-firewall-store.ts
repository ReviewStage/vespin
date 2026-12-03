import { and, eq, ne } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { sandboxFirewall } from "../schemas/sandbox-firewall.js";
import type { FirewallOwner } from "./provider-key-seal.js";

type FirewallEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const OwnerFields = { userId: Schema.String, sandboxSessionId: Schema.String };

const LaunchSchema = Schema.Struct({
  agentId: Schema.String,
  sealedEntries: Schema.String,
});

export type FirewallLaunchRow = typeof LaunchSchema.Type;

const ownRow = (userId: string, sandboxSessionId: string) =>
  and(eq(sandboxFirewall.sandboxSessionId, sandboxSessionId), eq(sandboxFirewall.userId, userId));

const findLaunch = SqlSchema.findAll({
  Request: Schema.Struct(OwnerFields),
  Result: LaunchSchema,
  execute: ({ userId, sandboxSessionId }) =>
    Database.use((db) =>
      db
        .select({
          agentId: sandboxFirewall.agentId,
          sealedEntries: sandboxFirewall.sealedEntries,
        })
        .from(sandboxFirewall)
        .where(ownRow(userId, sandboxSessionId)),
    ),
});

const upsertLaunch = SqlSchema.void({
  Request: Schema.Struct({
    ...OwnerFields,
    version: Schema.String,
    agentId: Schema.String,
    sealedEntries: Schema.String,
    updatedAt: Schema.Date,
  }),
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(sandboxFirewall)
        .values(row)
        .onConflictDoUpdate({
          target: [sandboxFirewall.userId, sandboxFirewall.sandboxSessionId],
          set: {
            version: row.version,
            agentId: row.agentId,
            sealedEntries: row.sealedEntries,
            updatedAt: row.updatedAt,
          },
        }),
    ),
});

const deleteOtherSessions = SqlSchema.void({
  Request: Schema.Struct({ ...OwnerFields, agentId: Schema.String }),
  execute: ({ userId, sandboxSessionId, agentId }) =>
    Database.use((db) =>
      db
        .delete(sandboxFirewall)
        .where(
          and(
            eq(sandboxFirewall.userId, userId),
            eq(sandboxFirewall.agentId, agentId),
            ne(sandboxFirewall.sandboxSessionId, sandboxSessionId),
          ),
        ),
    ),
});

export function readFirewallLaunch(
  owner: FirewallOwner,
): FirewallEffect<FirewallLaunchRow | undefined> {
  return Effect.map(findLaunch(owner), ([row]) => row);
}

export function keepFirewallLaunch(
  owner: FirewallOwner,
  launch: { readonly version: string; readonly agentId: string; readonly sealedEntries: string },
  updatedAt: Date,
): FirewallEffect<void> {
  return Effect.andThen(
    deleteOtherSessions({ ...owner, agentId: launch.agentId }),
    upsertLaunch({ ...owner, ...launch, updatedAt }),
  );
}
