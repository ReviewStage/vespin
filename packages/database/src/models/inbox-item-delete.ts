import { inArray, or, type SQL } from "drizzle-orm";
import { Effect } from "effect";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { READ_STATE_TARGET } from "../read-state-vocabulary.js";
import { agentTable } from "../schemas/agent.js";
import { inboxItem } from "../schemas/inbox.js";
import { deleteReadStateForTargets } from "./read-state.js";

type InboxItemDeleteEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export function inboxItemIdsWhere(
  where: SQL | undefined,
): InboxItemDeleteEffect<readonly string[]> {
  return Effect.map(
    Database.use((db) => db.select({ id: inboxItem.id }).from(inboxItem).where(where)),
    (rows) => rows.map(({ id }) => id),
  );
}

export const deleteReadStateOfGoneInboxItems = /* @__PURE__ */ Effect.fnUntraced(function* (
  itemIds: readonly string[],
): Effect.fn.Return<void, StoreFailure, DatabaseServices> {
  if (itemIds.length === 0) return;
  const standing = new Set(yield* inboxItemIdsWhere(inArray(inboxItem.id, [...itemIds])));

  yield* deleteReadStateForTargets(
    READ_STATE_TARGET.INBOX_ITEM,
    itemIds.filter((id) => !standing.has(id)),
  );
});

export function inboxItemsOfTasks(taskIds: readonly string[]): SQL | undefined {
  const agentIds = queryBuilder
    .select({ id: agentTable.id })
    .from(agentTable)
    .where(inArray(agentTable.taskId, [...taskIds]));

  return or(inArray(inboxItem.taskId, [...taskIds]), inArray(inboxItem.agentId, agentIds));
}

export const deletingInboxItems = <A, E, R>(
  where: SQL | undefined,
  write: Effect.Effect<A, E, R>,
): Effect.Effect<A, E | StoreFailure, R | DatabaseServices> =>
  Effect.gen(function* () {
    const itemIds = yield* inboxItemIdsWhere(where);
    const written = yield* write;
    yield* deleteReadStateOfGoneInboxItems(itemIds);

    return written;
  });
