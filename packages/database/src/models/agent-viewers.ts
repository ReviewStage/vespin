import { AGENT_VIEWING } from "@repo/features/agent-viewers-wire";
import { and, asc, eq, exists, gt, lt, ne, or, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";
import { agentViewer } from "../schemas/agent-viewer.js";
import { member } from "../schemas/auth.js";
import { InstantColumnSchema } from "./columns.js";
import { agentVisibleTo } from "./workspace-store.js";

type AgentViewerEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export interface AgentViewer {
  readonly userId: string;
  readonly seenAt: number;
}

const KeySchema = Schema.Struct({ agentId: Schema.String, userId: Schema.String });

const findReached = SqlSchema.findOneOption({
  Request: Schema.Struct({ db: MemberDatabaseSchema, agentId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ db, agentId }) =>
    db.selectAgents({ id: agentTable.id }, eq(agentTable.id, agentId)).limit(1),
});

const findVisible = SqlSchema.findOneOption({
  Request: KeySchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ agentId, userId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(and(eq(agentTable.id, agentId), agentVisibleTo(userId)))
        .limit(1),
    ),
});

const upsertViewer = SqlSchema.void({
  Request: Schema.Struct({ ...KeySchema.fields, now: Schema.Date }),
  execute: ({ agentId, userId, now }) =>
    Database.use((db) =>
      db
        .insert(agentViewer)
        .values({ agentId, userId, seenAt: now })
        .onConflictDoUpdate({
          target: [agentViewer.agentId, agentViewer.userId],
          set: { seenAt: sql`greatest(${agentViewer.seenAt}, excluded.seen_at)` },
        }),
    ),
});

const deleteGone = SqlSchema.void({
  Request: Schema.Struct({ ...KeySchema.fields, before: Schema.Date }),
  execute: ({ agentId, userId, before }) =>
    Database.use((db) =>
      db
        .delete(agentViewer)
        .where(
          and(
            or(eq(agentViewer.agentId, agentId), eq(agentViewer.userId, userId)),
            lt(agentViewer.seenAt, before),
          ),
        ),
    ),
});

const findViewers = SqlSchema.findAll({
  Request: Schema.Struct({ ...KeySchema.fields, since: Schema.Date }),
  Result: Schema.Struct({ userId: Schema.String, seenAt: InstantColumnSchema }),
  execute: ({ agentId, userId, since }) =>
    Database.use((db) =>
      db
        .select({ userId: agentViewer.userId, seenAt: agentViewer.seenAt })
        .from(agentViewer)
        .innerJoin(agentTable, eq(agentTable.id, agentViewer.agentId))
        .where(
          and(
            eq(agentViewer.agentId, agentId),
            ne(agentViewer.userId, userId),
            gt(agentViewer.seenAt, since),
            exists(
              queryBuilder
                .select({ one: member.id })
                .from(member)
                .where(
                  and(
                    eq(member.userId, agentViewer.userId),
                    eq(member.organizationId, agentTable.organizationId),
                  ),
                ),
            ),
          ),
        )
        .orderBy(asc(agentViewer.userId)),
    ),
});

export function viewAgent(
  db: MemberDatabase,
  agentId: string,
): AgentViewerEffect<Option.Option<readonly AgentViewer[]>> {
  const { userId } = db;

  return Effect.gen(function* () {
    if (Option.isNone(yield* findReached({ db, agentId }))) return Option.none();
    const now = yield* DateTime.nowAsDate;
    const since = new Date(now.getTime() - AGENT_VIEWING.WINDOW_MS);
    yield* upsertViewer({ agentId, userId, now });
    yield* deleteGone({ agentId, userId, before: since });
    const rows = yield* findViewers({ agentId, userId, since });

    const reached = yield* Effect.filter(rows, (row) =>
      Effect.map(findVisible({ agentId, userId: row.userId }), Option.isSome),
    );

    return Option.some(
      reached.map((row) => ({ userId: row.userId, seenAt: row.seenAt.getTime() })),
    );
  });
}
