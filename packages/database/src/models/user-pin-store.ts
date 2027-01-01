import { and, eq, inArray, type SQL, type SQLWrapper } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { Effect, type Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import type { MemberDatabase, OwnedWorkspaceDatabase } from "../core/scoped-db.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { agentTable } from "../schemas/agent.js";
import { task } from "../schemas/task.js";
import { userPin } from "../schemas/user-pin.js";
import { USER_PIN_TARGET, type UserPinTargetKind } from "../user-pin-vocabulary.js";

type PinEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const PinKeySchema = Schema.Struct({
  userId: Schema.String,
  targetKind: Schema.Literals(Object.values(USER_PIN_TARGET)),
  targetId: Schema.String,
});

const insertPin = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...PinKeySchema.fields, now: Schema.Date }),
  Result: TxidRowSchema,
  execute: ({ now, ...key }) =>
    Database.use((db) =>
      db
        .insert(userPin)
        .values({ ...key, pinnedAt: now })
        .onConflictDoNothing()
        .returning(TXID_RETURNING),
    ),
});

const placePin = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...PinKeySchema.fields, position: Schema.String, now: Schema.Date }),
  Result: TxidRowSchema,
  execute: ({ now, position, ...key }) =>
    Database.use((db) =>
      db
        .insert(userPin)
        .values({ ...key, position, pinnedAt: now })
        .onConflictDoUpdate({
          target: [userPin.userId, userPin.targetKind, userPin.targetId],
          set: { position },
        })
        .returning(TXID_RETURNING),
    ),
});

const deletePin = SqlSchema.findOneOption({
  Request: PinKeySchema,
  Result: TxidRowSchema,
  execute: ({ userId, targetKind, targetId }) =>
    Database.use((db) =>
      db
        .delete(userPin)
        .where(and(eq(userPin.userId, userId), pinIsOn(targetKind, targetId)))
        .returning(TXID_RETURNING),
    ),
});

export function pinIsOn(targetKind: UserPinTargetKind, target: PgColumn | string): SQL | undefined {
  return and(eq(userPin.targetKind, targetKind), eq(userPin.targetId, target));
}

export interface PinAsked {
  readonly pinned: boolean;
  readonly position?: string | undefined;
  readonly now: Date;
}

export function writePin(
  { userId }: MemberDatabase,
  targetKind: UserPinTargetKind,
  targetId: string,
  { pinned, position, now }: PinAsked,
): PinEffect<Option.Option<typeof TxidRowSchema.Type>> {
  const key = { userId, targetKind, targetId };

  if (!pinned) return deletePin(key);

  return position === undefined ? insertPin({ ...key, now }) : placePin({ ...key, position, now });
}

export function deletePinsOn(
  targetKind: UserPinTargetKind,
  targetIds: readonly string[] | SQLWrapper,
): PinEffect<void> {
  return Effect.asVoid(
    Database.use((db) =>
      db
        .delete(userPin)
        .where(and(eq(userPin.targetKind, targetKind), inArray(userPin.targetId, targetIds))),
    ),
  );
}

export function deletePinsInWorkspace({ workspace }: OwnedWorkspaceDatabase): PinEffect<void> {
  return Effect.andThen(
    deletePinsOn(
      USER_PIN_TARGET.TASK,
      queryBuilder.select({ id: task.id }).from(task).where(eq(task.organizationId, workspace.id)),
    ),
    deletePinsOn(
      USER_PIN_TARGET.AGENT,
      queryBuilder
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(eq(agentTable.organizationId, workspace.id)),
    ),
  );
}
