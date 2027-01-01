import { AGENT_VIEWING } from "@repo/features/agent-viewers-wire";
import { and, eq } from "drizzle-orm";
import { Array as Arr, Clock, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { Redis, type RedisFailure } from "../core/redis.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";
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

const viewersKeyOf = (agentId: string) => `agent-viewers:${agentId}`;

const beatAndRead = (
  agentId: string,
  userId: string,
  now: number,
): Effect.Effect<readonly AgentViewer[], RedisFailure, Redis> =>
  Effect.gen(function* () {
    const redis = yield* Redis;
    const key = viewersKeyOf(agentId);

    const [, , , kept] = yield* redis.use((client) =>
      client
        .multi()
        .zadd(key, { gt: true }, { score: now, member: userId })
        .zremrangebyscore(key, "-inf", now - AGENT_VIEWING.WINDOW_MS)
        .pexpire(key, AGENT_VIEWING.WINDOW_MS)
        .zrange<(string | number)[]>(key, 0, -1, { withScores: true })
        .exec(),
    );

    return Arr.chunksOf(kept, 2)
      .map(([viewer, seenAt]) => ({ userId: String(viewer), seenAt: Number(seenAt) }))
      .filter((viewer) => viewer.userId !== userId);
  });

export function viewAgent(
  db: MemberDatabase,
  agentId: string,
): AgentViewerEffect<Option.Option<readonly AgentViewer[]>> {
  const { userId } = db;

  return Effect.gen(function* () {
    if (Option.isNone(yield* findReached({ db, agentId }))) return Option.none();
    const now = yield* Clock.currentTimeMillis;
    const viewers = yield* beatAndRead(agentId, userId, now);

    const reached = yield* Effect.filter(viewers, (viewer) =>
      Effect.map(findVisible({ agentId, userId: viewer.userId }), Option.isSome),
    );

    return Option.some(reached);
  });
}
