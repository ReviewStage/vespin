import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { type SandboxProviderKey, StoredSandboxProviderSchema } from "@repo/wire";
import { and, eq, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { agentSessionSandboxTable } from "../schemas/agent-session-sandbox.js";

type PlacementEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const SiteRowSchema = Schema.Struct({
  organizationId: Schema.String,
  userId: Schema.String,
  deviceId: Schema.NullOr(Schema.String),
  machine: Schema.String,
  provider: StoredSandboxProviderSchema,
  forkProvider: StoredSandboxProviderSchema,
});

const findSite = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: SiteRowSchema,
  execute: (agentId) =>
    Database.use((db) =>
      db
        .select({
          organizationId: agentTable.organizationId,
          userId: agentTable.userId,
          deviceId: agentTable.deviceId,
          machine: agentTable.machine,
          provider: agentTable.sandboxProvider,
          forkProvider: sql<string | null>`${agentTable.startedFrom}->>'snapshotProvider'`,
        })
        .from(agentTable)
        .where(eq(agentTable.id, agentId))
        .limit(1),
    ),
});

const placeProvider = SqlSchema.findOneOption({
  Request: Schema.Struct({ agentId: Schema.String, provider: Schema.String }),
  Result: Schema.Struct({ provider: StoredSandboxProviderSchema }),
  execute: ({ agentId, provider }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ sandboxProvider: sql`coalesce(${agentTable.sandboxProvider}, ${provider})` })
        .where(and(eq(agentTable.id, agentId), eq(agentTable.machine, AGENT_MACHINE.VERCEL)))
        .returning({ provider: agentTable.sandboxProvider }),
    ),
});

const findSessionProvider = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ provider: StoredSandboxProviderSchema }),
  execute: (sessionId) =>
    Database.use((db) =>
      db
        .select({ provider: agentSessionSandboxTable.provider })
        .from(agentSessionSandboxTable)
        .where(eq(agentSessionSandboxTable.sessionId, sessionId))
        .limit(1),
    ),
});

export interface AgentSandboxSite {
  readonly organizationId: string;
  readonly userId: string;
  readonly deviceId: string | null;
  readonly onDevice: boolean;
  readonly provider: SandboxProviderKey | null;
  readonly forkProvider: SandboxProviderKey | null;
}

export function agentSandboxSiteOf(
  agentId: string,
): PlacementEffect<Option.Option<AgentSandboxSite>> {
  return Effect.map(
    findSite(agentId),
    Option.map((row) => ({
      organizationId: row.organizationId,
      userId: row.userId,
      deviceId: row.deviceId,
      onDevice: row.machine === AGENT_MACHINE.DEVICE,
      provider: row.provider,
      forkProvider: row.forkProvider,
    })),
  );
}

export function placedCloudAgentSandboxProvider(
  agentId: string,
  unplaced: SandboxProviderKey,
): PlacementEffect<Option.Option<SandboxProviderKey | null>> {
  return Effect.map(
    placeProvider({ agentId, provider: unplaced }),
    Option.map((row) => row.provider),
  );
}

export function sessionSandboxProviderOf(
  sessionId: string,
): PlacementEffect<Option.Option<SandboxProviderKey | null>> {
  return Effect.map(
    findSessionProvider(sessionId),
    Option.map((row) => row.provider),
  );
}
