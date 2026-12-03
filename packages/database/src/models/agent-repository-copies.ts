/**
 * agent-repository-copies.ts -- each agent's latest background copy of its workspace's repositories into its sandbox, begun, moved on as repositories land or fail, and ended.
 *
 * One row an agent (`../schemas/agent-repository-copy.ts`): a copy begun
 * replaces the one before it, and each later write names the sandbox
 * session it was begun in, so a poll of an earlier session's copy moves
 * nothing of a later one's.
 */

import { and, eq } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { agentRepositoryCopy } from "../schemas/agent-repository-copy.js";
import type { AgentStoreEffect } from "./agent-store.js";

const CopySchema = Schema.Struct({
  agentId: Schema.String,
  sandboxSessionId: Schema.String,
  total: Schema.Number,
  landed: Schema.Number,
  failed: Schema.Number,
  startedAt: Schema.Date,
  endedAt: Schema.NullOr(Schema.Date),
});

/** An agent's latest copy as its row keeps it. */
export type AgentRepositoryCopy = typeof CopySchema.Type;

const findCopy = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: CopySchema,
  execute: (agentId) =>
    Database.use((db) =>
      db.select().from(agentRepositoryCopy).where(eq(agentRepositoryCopy.agentId, agentId)),
    ),
});

const upsertCopy = SqlSchema.void({
  Request: CopySchema,
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(agentRepositoryCopy)
        .values(row)
        .onConflictDoUpdate({
          target: agentRepositoryCopy.agentId,
          set: {
            sandboxSessionId: row.sandboxSessionId,
            total: row.total,
            landed: row.landed,
            failed: row.failed,
            startedAt: row.startedAt,
            endedAt: row.endedAt,
          },
        }),
    ),
});

const updateProgress = SqlSchema.void({
  Request: Schema.Struct({
    agentId: Schema.String,
    sandboxSessionId: Schema.String,
    landed: Schema.Number,
    failed: Schema.Number,
    endedAt: Schema.NullOr(Schema.Date),
  }),
  execute: ({ agentId, sandboxSessionId, landed, failed, endedAt }) =>
    Database.use((db) =>
      db
        .update(agentRepositoryCopy)
        .set({ landed, failed, endedAt })
        .where(
          and(
            eq(agentRepositoryCopy.agentId, agentId),
            eq(agentRepositoryCopy.sandboxSessionId, sandboxSessionId),
          ),
        ),
    ),
});

/** A copy of `total` repositories begun at `at` in the agent's sandbox session, in place of its last. */
export function beginAgentRepositoryCopy(
  agentId: string,
  sandboxSessionId: string,
  total: number,
  at: Date,
): AgentStoreEffect<void> {
  return upsertCopy({
    agentId,
    sandboxSessionId,
    total,
    landed: 0,
    failed: 0,
    startedAt: at,
    endedAt: null,
  });
}

/** The agent's copy in the session given moved on: how many landed and failed so far, and when it ended where it did. */
export function recordAgentRepositoryCopy(
  agentId: string,
  sandboxSessionId: string,
  progress: { readonly landed: number; readonly failed: number; readonly endedAt: Date | null },
): AgentStoreEffect<void> {
  return updateProgress({ agentId, sandboxSessionId, ...progress });
}

/** The agent's latest copy, ended or not; none where its sandbox never copied. */
export function agentRepositoryCopyOf(
  agentId: string,
): AgentStoreEffect<Option.Option<AgentRepositoryCopy>> {
  return Effect.map(
    findCopy(agentId),
    Option.map((row) => row),
  );
}
