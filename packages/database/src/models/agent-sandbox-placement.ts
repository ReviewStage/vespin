import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { type SandboxProviderKey, StoredSandboxProviderSchema } from "@repo/wire";
import { and, eq, inArray, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { findRows } from "../core/rows.js";
import { agentTable } from "../schemas/agent.js";
import { agentSessionSandboxTable } from "../schemas/agent-session-sandbox.js";
import { type AgentMachinePlace, agentPlaceOf } from "./agent-place.js";
import { PRIMARY_REPOSITORY } from "./primary-repository.js";

type PlacementEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const SITE_ROW_DECODERS = {
  provider: StoredSandboxProviderSchema,
  forkProvider: StoredSandboxProviderSchema,
};

const findSites = findRows({
  Request: Schema.Array(Schema.String),
  decode: SITE_ROW_DECODERS,
  execute: (agentIds) =>
    Database.use((db) =>
      db
        .select({
          id: agentTable.id,
          organizationId: agentTable.organizationId,
          userId: agentTable.userId,
          deviceId: agentTable.deviceId,
          machine: agentTable.machine,
          provider: agentTable.sandboxProvider,
          forkProvider: sql<string | null>`${agentTable.startedFrom}->>'snapshotProvider'`,
        })
        .from(agentTable)
        .where(inArray(agentTable.id, [...agentIds])),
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

const AgentFoldersSchema = Schema.Struct({
  cwd: Schema.NullOr(Schema.String),
  repository: Schema.NullOr(Schema.String),
});

export type AgentFolders = typeof AgentFoldersSchema.Type;

const findSessionFolders = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: AgentFoldersSchema,
  execute: (sessionId) =>
    Database.use((db) =>
      db
        .select({ cwd: agentTable.cwd, repository: PRIMARY_REPOSITORY })
        .from(agentSessionSandboxTable)
        .innerJoin(agentTable, eq(agentTable.id, agentSessionSandboxTable.agentId))
        .where(eq(agentSessionSandboxTable.sessionId, sessionId))
        .limit(1),
    ),
});

export interface AgentSandboxSite {
  readonly organizationId: string;
  readonly userId: string | null;
  readonly place: AgentMachinePlace;
  readonly provider: SandboxProviderKey | null;
  readonly forkProvider: SandboxProviderKey | null;
}

export function agentSandboxSitesOf(
  agentIds: readonly string[],
): PlacementEffect<ReadonlyMap<string, AgentSandboxSite>> {
  if (agentIds.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findSites([...new Set(agentIds)]),
    (rows) =>
      new Map(
        rows.map((row) => [
          row.id,
          {
            organizationId: row.organizationId,
            userId: row.userId,
            place: agentPlaceOf(row),
            provider: row.provider,
            forkProvider: row.forkProvider,
          },
        ]),
      ),
  );
}

export function agentSandboxSiteOf(
  agentId: string,
): PlacementEffect<Option.Option<AgentSandboxSite>> {
  return Effect.map(agentSandboxSitesOf([agentId]), (sites) =>
    Option.fromUndefinedOr(sites.get(agentId)),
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

export function sessionFoldersOf(sessionId: string): PlacementEffect<Option.Option<AgentFolders>> {
  return findSessionFolders(sessionId);
}
