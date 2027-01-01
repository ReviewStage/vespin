import { and, eq, inArray, or, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { CURRENT_TXID, TxidRowSchema } from "../core/txid.js";
import { agentTable } from "../schemas/agent.js";
import { follower } from "../schemas/follower.js";
import { task } from "../schemas/task.js";
import { FOLLOWER_TARGET, type FollowerTargetKind } from "../storage-vocabulary.js";

const TargetKindSchema = Schema.Literals(Object.values(FOLLOWER_TARGET));

const KeySchema = Schema.Struct({
  targetKind: TargetKindSchema,
  targetId: Schema.String,
  userId: Schema.String,
});

export function followerOf(kind: FollowerTargetKind, targetId: string | SQLWrapper): SQL {
  return sql`(${eq(follower.targetKind, kind)} and ${eq(follower.targetId, targetId)})`;
}

export const insertFollower = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...KeySchema.fields, machines: Schema.Boolean, now: Schema.Date }),
  Result: TxidRowSchema,
  execute: ({ now, ...row }) =>
    Database.use((db) =>
      db
        .insert(follower)
        .values({ ...row, createdAt: now })
        .onConflictDoNothing()
        .returning({ txid: CURRENT_TXID }),
    ),
});

export const updateFollowerMachines = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...KeySchema.fields, machines: Schema.Boolean }),
  Result: TxidRowSchema,
  execute: ({ targetKind, targetId, userId, machines }) =>
    Database.use((db) =>
      db
        .update(follower)
        .set({ machines })
        .where(
          and(
            followerOf(targetKind, targetId),
            eq(follower.userId, userId),
            sql`${follower.machines} is distinct from ${machines}`,
          ),
        )
        .returning({ txid: CURRENT_TXID }),
    ),
});

export const deleteFollower = SqlSchema.findOneOption({
  Request: KeySchema,
  Result: TxidRowSchema,
  execute: ({ targetKind, targetId, userId }) =>
    Database.use((db) =>
      db
        .delete(follower)
        .where(and(followerOf(targetKind, targetId), eq(follower.userId, userId)))
        .returning({ txid: CURRENT_TXID }),
    ),
});

const deleteFollowersOf = SqlSchema.void({
  Request: Schema.Struct({
    targetKind: TargetKindSchema,
    targetIds: Schema.Array(Schema.String),
  }),
  execute: ({ targetKind, targetIds }) =>
    Database.use((db) =>
      db
        .delete(follower)
        .where(and(eq(follower.targetKind, targetKind), inArray(follower.targetId, targetIds))),
    ),
});

const FollowedTargetSchema = Schema.Struct({
  targetKind: TargetKindSchema,
  targetId: Schema.String,
});

export type FollowedTarget = typeof FollowedTargetSchema.Type;

export const findFollowedInWorkspace = SqlSchema.findAll({
  Request: Schema.String,
  Result: FollowedTargetSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .selectDistinct({ targetKind: follower.targetKind, targetId: follower.targetId })
        .from(follower)
        .where(
          or(
            and(
              eq(follower.targetKind, FOLLOWER_TARGET.TASK),
              inArray(
                follower.targetId,
                db
                  .select({ id: task.id })
                  .from(task)
                  .where(eq(task.organizationId, organizationId)),
              ),
            ),
            and(
              eq(follower.targetKind, FOLLOWER_TARGET.AGENT),
              inArray(
                follower.targetId,
                db
                  .select({ id: agentTable.id })
                  .from(agentTable)
                  .where(eq(agentTable.organizationId, organizationId)),
              ),
            ),
          ),
        ),
    ),
});

export function deleteFollowers(gone: {
  readonly taskIds?: readonly string[];
  readonly agentIds?: readonly string[];
}): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return Effect.forEach(
    [
      { targetKind: FOLLOWER_TARGET.TASK, targetIds: gone.taskIds ?? [] },
      { targetKind: FOLLOWER_TARGET.AGENT, targetIds: gone.agentIds ?? [] },
    ].filter(({ targetIds }) => targetIds.length > 0),
    deleteFollowersOf,
    { discard: true },
  );
}

export function deleteFollowersOfTargets(
  gone: readonly FollowedTarget[],
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  const idsOf = (kind: FollowerTargetKind) =>
    gone.flatMap(({ targetKind, targetId }) => (targetKind === kind ? [targetId] : []));

  return deleteFollowers({
    taskIds: idsOf(FOLLOWER_TARGET.TASK),
    agentIds: idsOf(FOLLOWER_TARGET.AGENT),
  });
}
