import { RUNNER_TRANSCRIPTS } from "@repo/agent-runner/protocol";
import {
  and,
  eq,
  exists,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import { DateTime, Duration, Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { claudeSessionEntries } from "../schemas/claude-session-entry.js";
import { forkCheckpointTable } from "../schemas/fork-checkpoint.js";
import { conversations, turns } from "../schemas/storage.js";
import type { Agent } from "./agent-store.js";
import { deleteSessionEntries } from "./claude-session-entries.js";

type CheckpointEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

type CheckpointManager = Pick<Agent, "id" | "userId" | "conversationId">;

export interface ForkCheckpoint {
  readonly version: string;
  readonly session: string;
}

const KEPT_AFTER_USE = Duration.hours(1);

const PUBLISHED_WITHIN = Duration.hours(1);

const KEPT_UNPUBLISHED = Duration.sum(PUBLISHED_WITHIN, Duration.hours(1));

const isCurrent = and(
  isNotNull(forkCheckpointTable.publishedAt),
  isNull(forkCheckpointTable.endedAt),
);

const sessionKept = exists(
  new QueryBuilder()
    .select({ one: claudeSessionEntries.id })
    .from(claudeSessionEntries)
    .innerJoin(agentTable, eq(agentTable.conversationId, claudeSessionEntries.conversationId))
    .where(
      and(
        eq(agentTable.id, forkCheckpointTable.managerId),
        eq(claudeSessionEntries.projectKey, RUNNER_TRANSCRIPTS.AGY_PROJECT),
        eq(claudeSessionEntries.sessionId, sql`${forkCheckpointTable.version}::text`),
      ),
    ),
);

export function forkCheckpointStands(managerId: string | SQLWrapper) {
  return exists(
    new QueryBuilder()
      .select({ one: forkCheckpointTable.version })
      .from(forkCheckpointTable)
      .where(and(eq(forkCheckpointTable.managerId, managerId), isCurrent, sessionKept)),
  );
}

export function currentForkCheckpoint(
  manager: Pick<Agent, "id">,
): CheckpointEffect<Option.Option<ForkCheckpoint>> {
  return Effect.map(
    Database.use((db) =>
      db
        .select({ version: forkCheckpointTable.version, session: forkCheckpointTable.session })
        .from(forkCheckpointTable)
        .where(and(eq(forkCheckpointTable.managerId, manager.id), isCurrent, sessionKept)),
    ),
    ([row]) =>
      row === undefined || row.session === null
        ? Option.none()
        : Option.some({ version: row.version, session: row.session }),
  );
}

export function beginForkCheckpoint(
  manager: Pick<Agent, "id">,
  begun: {
    readonly version: string;
    readonly follows: string | null;
    readonly turnIds: readonly string[];
  },
): CheckpointEffect<void> {
  return Effect.flatMap(DateTime.now, (now) =>
    Effect.asVoid(
      Database.use((db) =>
        db.insert(forkCheckpointTable).values({
          ...begun,
          turnIds: [...begun.turnIds],
          managerId: manager.id,
          createdAt: DateTime.toDate(now),
        }),
      ),
    ),
  );
}

export const deleteUnusedForkCheckpoints = Effect.fnUntraced(function* (
  manager: CheckpointManager,
): Effect.fn.Return<void, StoreFailure, DatabaseServices> {
  const db = yield* Database;
  const now = yield* DateTime.now;
  const past = (kept: Duration.Duration) => DateTime.toDate(DateTime.subtractDuration(now, kept));

  const unpublished = and(
    isNull(forkCheckpointTable.publishedAt),
    lt(forkCheckpointTable.createdAt, past(KEPT_UNPUBLISHED)),
  );

  const unused = yield* db
    .select({ version: forkCheckpointTable.version })
    .from(forkCheckpointTable)
    .where(
      and(
        eq(forkCheckpointTable.managerId, manager.id),
        or(lt(forkCheckpointTable.endedAt, past(KEPT_AFTER_USE)), unpublished),
      ),
    );

  if (unused.length === 0) return;
  yield* Effect.forEach(
    unused,
    ({ version }) =>
      deleteSessionEntries(manager.userId, manager.conversationId, {
        projectKey: RUNNER_TRANSCRIPTS.AGY_PROJECT,
        sessionId: version,
      }),
    { discard: true },
  );
  yield* db.delete(forkCheckpointTable).where(
    inArray(
      forkCheckpointTable.version,
      unused.map(({ version }) => version),
    ),
  );
});

export function publishForkCheckpoint(
  manager: CheckpointManager,
  { version, session }: ForkCheckpoint,
): CheckpointEffect<boolean> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const db = yield* Database;
        const now = yield* DateTime.now;
        const at = DateTime.toDate(now);
        yield* db
          .select({ id: conversations.id })
          .from(conversations)
          .where(eq(conversations.id, manager.conversationId))
          .for("update");

        const [begun] = yield* db
          .select({
            follows: forkCheckpointTable.follows,
            turnIds: forkCheckpointTable.turnIds,
          })
          .from(forkCheckpointTable)
          .where(
            and(
              eq(forkCheckpointTable.version, version),
              eq(forkCheckpointTable.managerId, manager.id),
              isNull(forkCheckpointTable.publishedAt),
              gte(
                forkCheckpointTable.createdAt,
                DateTime.toDate(DateTime.subtractDuration(now, PUBLISHED_WITHIN)),
              ),
              sessionKept,
            ),
          );

        const current = Option.getOrUndefined(yield* currentForkCheckpoint(manager));

        if (begun === undefined || begun.follows !== (current?.version ?? null)) return false;

        yield* db
          .update(forkCheckpointTable)
          .set({ endedAt: at })
          .where(and(eq(forkCheckpointTable.managerId, manager.id), isCurrent));
        yield* db
          .update(forkCheckpointTable)
          .set({ session, publishedAt: at })
          .where(eq(forkCheckpointTable.version, version));

        if (begun.turnIds.length > 0) {
          yield* db
            .update(turns)
            .set({ checkpointed: true })
            .where(
              and(
                inArray(turns.id, begun.turnIds),
                eq(turns.userId, manager.userId),
                inArray(
                  turns.conversationId,
                  db
                    .select({ id: agentTable.conversationId })
                    .from(agentTable)
                    .where(eq(agentTable.forkOf, manager.id)),
                ),
              ),
            );
        }

        return true;
      }),
    ),
  );
}
