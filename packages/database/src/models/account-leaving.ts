import { TURN_UNFINISHED } from "@repo/wire";
import { and, eq, exists, inArray, ne, notExists, notInArray, or, type SQL } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import type { AccountDatabase } from "../core/scoped-db.js";
import { READ_STATE_TARGET } from "../read-state-vocabulary.js";
import { agentTable } from "../schemas/agent.js";
import { agentSessionSandboxTable } from "../schemas/agent-session-sandbox.js";
import { managerMember } from "../schemas/manager-member.js";
import { shortlistItem, shortlistItemManager } from "../schemas/shortlist.js";
import { conversations, turns } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { CONVERSATION_KIND } from "../storage-vocabulary.js";
import { USER_PIN_TARGET } from "../user-pin-vocabulary.js";
import { deletingAttachments } from "./attachment-blob-tombstones.js";
import { deletingCommentThreads, threadsOnTasks } from "./comment-thread-delete.js";
import { deleteConversations } from "./conversation-delete.js";
import { deleteFollowers } from "./follower-rows.js";
import { deletingInboxItems, inboxItemsOfTasks } from "./inbox-item-delete.js";
import { PRIVATE_MANAGER } from "./manager-member-store.js";
import { deleteReadStateForAgents, deleteReadStateForTargets } from "./read-state.js";
import { deleteSectionEntries } from "./section-entry-rows.js";
import { deletePinsOn } from "./user-pin-store.js";

type LeavingEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const findUnsettled = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ conversationId: Schema.String }),
  execute: (userId) =>
    Database.use((db) =>
      db
        .selectDistinct({ conversationId: turns.conversationId })
        .from(turns)
        .where(and(eq(turns.userId, userId), inArray(turns.status, [...TURN_UNFINISHED]))),
    ),
});

export function unsettledConversationsOf({
  userId,
}: AccountDatabase): LeavingEffect<readonly string[]> {
  return Effect.map(findUnsettled(userId), (rows) =>
    rows.map(({ conversationId }) => conversationId),
  );
}

const findPersonalManagers = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(
          or(
            eq(agentTable.servesUserId, userId),
            and(
              eq(agentTable.userId, userId),
              PRIVATE_MANAGER,
              notExists(
                db
                  .select({ userId: managerMember.userId })
                  .from(managerMember)
                  .where(
                    and(eq(managerMember.agentId, agentTable.id), ne(managerMember.userId, userId)),
                  ),
              ),
            ),
          ),
        ),
    ),
});

const findPrivateTasks = SqlSchema.findAll({
  Request: Schema.Array(Schema.String),
  Result: Schema.Struct({ id: Schema.String }),
  execute: (managerIds) =>
    Database.use((db) =>
      db
        .select({ id: task.id })
        .from(task)
        .innerJoin(agentTable, and(eq(agentTable.id, task.managerAgentId), PRIVATE_MANAGER))
        .where(inArray(task.managerAgentId, managerIds)),
    ),
});

const findConversations = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    managerIds: Schema.Array(Schema.String),
    taskIds: Schema.Array(Schema.String),
  }),
  Result: Schema.Struct({ id: Schema.String, agentId: Schema.NullOr(Schema.String) }),
  execute: ({ userId, managerIds, taskIds }) =>
    Database.use((db) =>
      db
        .select({ id: conversations.id, agentId: agentTable.id })
        .from(conversations)
        .leftJoin(agentTable, eq(agentTable.conversationId, conversations.id))
        .where(
          or(
            inArray(agentTable.id, managerIds),
            inArray(agentTable.taskId, taskIds),
            and(
              eq(conversations.userId, userId),
              inArray(conversations.kind, [CONVERSATION_KIND.MAIN, CONVERSATION_KIND.OBSERVED]),
            ),
          ),
        ),
    ),
});

const deleteTasks = SqlSchema.void({
  Request: Schema.Array(Schema.String),
  execute: (taskIds) => Database.use((db) => db.delete(task).where(inArray(task.id, taskIds))),
});

const deleteShortlistItemsOf = SqlSchema.void({
  Request: Schema.Array(Schema.String),
  execute: (managerIds) =>
    Database.use((db) => {
      const { managerAgentId, shortlistItemId } = shortlistItemManager;

      const tags = (manager: SQL) =>
        db
          .select({ managerId: managerAgentId })
          .from(shortlistItemManager)
          .where(and(eq(shortlistItemId, shortlistItem.id), manager));

      return db
        .delete(shortlistItem)
        .where(
          and(
            exists(tags(inArray(managerAgentId, managerIds))),
            notExists(tags(notInArray(managerAgentId, [...managerIds]))),
          ),
        );
    }),
});

const idsOf = (rows: readonly { readonly id: string }[]) => rows.map(({ id }) => id);

export function deletePersonalAgents({ userId }: AccountDatabase): LeavingEffect<void> {
  return deletingAttachments(
    Effect.gen(function* () {
      const managerIds = idsOf(yield* findPersonalManagers(userId));
      const taskIds = idsOf(yield* findPrivateTasks(managerIds));
      const found = yield* findConversations({ userId, managerIds, taskIds });
      const agentIds = found.flatMap(({ agentId }) => (agentId === null ? [] : [agentId]));
      yield* deleteShortlistItemsOf(managerIds);
      yield* deletingCommentThreads(
        threadsOnTasks(taskIds),
        deletingInboxItems(inboxItemsOfTasks(taskIds), deleteTasks(taskIds)),
      );
      yield* deleteConversations(idsOf(found));
      yield* deleteSectionEntries({ taskIds, agentIds });
      yield* deleteFollowers({ taskIds, agentIds });
      yield* deletePinsOn(USER_PIN_TARGET.TASK, taskIds);
      yield* deletePinsOn(USER_PIN_TARGET.AGENT, agentIds);
      yield* deleteReadStateForTargets(READ_STATE_TARGET.TASK, taskIds);
      yield* deleteReadStateForAgents(agentIds);
    }),
  );
}

const deleteSessionSandboxes = SqlSchema.void({
  Request: Schema.String,
  execute: (userId) =>
    Database.use((db) =>
      db
        .delete(agentSessionSandboxTable)
        .where(
          inArray(
            agentSessionSandboxTable.agentId,
            db.select({ id: agentTable.id }).from(agentTable).where(eq(agentTable.userId, userId)),
          ),
        ),
    ),
});

export function releaseSandboxesOf({ userId }: AccountDatabase): LeavingEffect<void> {
  return deleteSessionSandboxes(userId);
}
