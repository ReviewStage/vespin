import { RUNNER_TRANSCRIPTS } from "@repo/agent-runner/protocol";
import { and, eq, inArray, isNotNull, isNull, lt, or } from "drizzle-orm";
import { DateTime, Duration, Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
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

const isCurrent = and(
  isNotNull(forkCheckpointTable.publishedAt),
  isNull(forkCheckpointTable.endedAt),
);

export function currentForkCheckpoint(
  manager: Pick<Agent, "id">,
): CheckpointEffect<Option.Option<ForkCheckpoint>> {
  return Effect.map(
    Database.use((db) =>
      db
        .select({ version: forkCheckpointTable.version, session: forkCheckpointTable.session })
        .from(forkCheckpointTable)
        .where(and(eq(forkCheckpointTable.managerId, manager.id), isCurrent)),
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

const deleteUnused = Effect.fnUntraced(function* (manager: CheckpointManager) {
  const db = yield* Database;
  const now = yield* DateTime.now;
  const before = DateTime.toDate(DateTime.subtractDuration(now, KEPT_AFTER_USE));

  const unpublished = and(
    isNull(forkCheckpointTable.publishedAt),
    lt(forkCheckpointTable.createdAt, before),
  );

  const unused = yield* db
    .select({ version: forkCheckpointTable.version })
    .from(forkCheckpointTable)
    .where(
      and(
        eq(forkCheckpointTable.managerId, manager.id),
        or(lt(forkCheckpointTable.endedAt, before), unpublished),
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
        const at = DateTime.toDate(yield* DateTime.now);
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
            .where(and(inArray(turns.id, begun.turnIds), eq(turns.userId, manager.userId)));
        }

        return true;
      }),
    ),
  ).pipe(Effect.tap((published) => (published ? deleteUnused(manager) : Effect.void)));
}
