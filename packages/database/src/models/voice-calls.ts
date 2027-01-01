import { TASK_PRIORITY, TASK_STATUS, UNTITLED_TASK_NAME } from "@repo/features/task-wire";
import { MESSAGE_ROLE } from "@repo/wire";
import { and, asc, eq, exists, gt, isNotNull, isNull, not, or, sql } from "drizzle-orm";
import { Clock, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { findRow, type RowOf } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { READ_STATE_TARGET } from "../read-state-vocabulary.js";
import { agentTable } from "../schemas/agent.js";
import { descriptionCommentThread } from "../schemas/attachment.js";
import { inboxItem } from "../schemas/inbox.js";
import { conversations, messages, turns } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { taskBlock } from "../schemas/task-block.js";
import { taskPageVersion } from "../schemas/task-page.js";
import { voiceCallTable } from "../schemas/voice-call.js";
import { USER_PIN_TARGET } from "../user-pin-vocabulary.js";
import { deletingAttachments } from "./attachment-blob-tombstones.js";
import { InstantColumnSchema } from "./columns.js";
import { deletingCommentThreads, threadsInConversations } from "./comment-thread-delete.js";
import { deleteConversations } from "./conversation-delete.js";
import { transactionArmingDueChecks } from "./due-checks.js";
import { deleteFollowers } from "./follower-rows.js";
import { deletingInboxItems } from "./inbox-item-delete.js";
import { settleManagerChatLines } from "./manager-chat-messages.js";
import { deleteReadStateForAgents, deleteReadStateForTargets } from "./read-state.js";
import { deleteSectionEntries } from "./section-entry-rows.js";
import { deletePinsOn } from "./user-pin-store.js";
import { agentVisibleTo } from "./workspace-store.js";

type VoiceCallEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export type VoiceCallRow = RowOf<typeof insertOne>;

const StandingVoiceCallSchema = Schema.Struct({
  id: Schema.String,
  callerId: Schema.String,
  startedAt: InstantColumnSchema,
});

export type StandingVoiceCall = typeof StandingVoiceCallSchema.Type;

export interface VoiceCallOpened {
  readonly liveSessionId: string;
  readonly agentId: string;
  readonly voice: string;
  readonly startedAt: Date;
  readonly leaseUntil: Date;
}

const voiceCallColumns = {
  id: voiceCallTable.id,
  liveSessionId: voiceCallTable.liveSessionId,
  callerId: voiceCallTable.callerId,
  agentId: voiceCallTable.agentId,
  voice: voiceCallTable.voice,
  startedAt: voiceCallTable.startedAt,
};

const insertOne = findRow({
  Request: Schema.Struct({
    liveSessionId: Schema.String,
    callerId: Schema.String,
    agentId: Schema.String,
    voice: Schema.String,
    startedAt: Schema.Date,
    leaseUntil: Schema.Date,
  }),
  execute: (opened) =>
    Database.use((db) => db.insert(voiceCallTable).values(opened).returning(voiceCallColumns)),
});

const findStandingOnAgent = SqlSchema.findAll({
  Request: Schema.Struct({ readerId: Schema.String, agentId: Schema.String, now: Schema.Date }),
  Result: StandingVoiceCallSchema,
  execute: ({ readerId, agentId, now }) =>
    Database.use((db) =>
      db
        .select({
          id: voiceCallTable.id,
          callerId: voiceCallTable.callerId,
          startedAt: voiceCallTable.startedAt,
        })
        .from(voiceCallTable)
        .innerJoin(agentTable, eq(agentTable.id, voiceCallTable.agentId))
        .where(
          and(
            eq(voiceCallTable.agentId, agentId),
            gt(voiceCallTable.leaseUntil, now),
            agentVisibleTo(readerId),
          ),
        )
        .orderBy(asc(voiceCallTable.startedAt), asc(voiceCallTable.id)),
    ),
});

const endOfCaller = SqlSchema.findOneOption({
  Request: Schema.Struct({ callerId: Schema.String, id: Schema.String }),
  Result: Schema.Struct({ agentId: Schema.String }),
  execute: ({ callerId, id }) =>
    Database.use((db) =>
      db
        .delete(voiceCallTable)
        .where(and(eq(voiceCallTable.id, id), eq(voiceCallTable.callerId, callerId)))
        .returning({ agentId: voiceCallTable.agentId }),
    ),
});

const lockBlank = SqlSchema.findOneOption({
  Request: Schema.Struct({ callerId: Schema.String, agentId: Schema.String }),
  Result: Schema.Struct({ conversationId: Schema.String, taskId: Schema.String }),
  execute: ({ callerId, agentId }) =>
    Database.use((db) =>
      db
        .select({ conversationId: agentTable.conversationId, taskId: agentTable.taskId })
        .from(agentTable)
        .innerJoin(conversations, eq(conversations.id, agentTable.conversationId))
        .where(
          and(
            eq(agentTable.id, agentId),
            eq(agentTable.userId, callerId),
            isNotNull(agentTable.taskId),
            isNull(agentTable.prompt),
            isNull(agentTable.descriptionSnapshot),
            isNull(agentTable.startedFrom),
          ),
        )
        .for("update", { of: conversations }),
    ),
});

const findSpokenTo = SqlSchema.findAll({
  Request: Schema.Struct({
    agentId: Schema.String,
    conversationId: Schema.String,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ spoken: Schema.Boolean }),
  execute: ({ agentId, conversationId, now }) =>
    Database.use((db) =>
      db
        .select({
          spoken: sql<boolean>`${or(
            exists(
              db
                .select({ id: turns.id })
                .from(turns)
                .where(eq(turns.conversationId, conversationId)),
            ),
            exists(
              db
                .select({ id: messages.id })
                .from(messages)
                .where(
                  and(
                    eq(messages.conversationId, conversationId),
                    eq(messages.role, MESSAGE_ROLE.USER),
                  ),
                ),
            ),
            exists(
              db
                .select({ id: voiceCallTable.id })
                .from(voiceCallTable)
                .where(
                  and(eq(voiceCallTable.agentId, agentId), gt(voiceCallTable.leaseUntil, now)),
                ),
            ),
          )}`,
        })
        .from(conversations)
        .where(eq(conversations.id, conversationId)),
    ),
});

const lockAgentConversation = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (agentId) =>
    Database.use((db) =>
      db
        .select({ id: conversations.id })
        .from(conversations)
        .innerJoin(agentTable, eq(agentTable.conversationId, conversations.id))
        .where(eq(agentTable.id, agentId))
        .for("update", { of: conversations }),
    ),
});

const lockCallerTask = SqlSchema.findOneOption({
  Request: Schema.Struct({ callerId: Schema.String, taskId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ callerId, taskId }) =>
    Database.use((db) =>
      db
        .select({ id: task.id })
        .from(task)
        .where(and(eq(task.id, taskId), eq(task.userId, callerId)))
        .for("update"),
    ),
});

const deleteAgentById = SqlSchema.void({
  Request: Schema.String,
  execute: (agentId) =>
    Database.use((db) => db.delete(agentTable).where(eq(agentTable.id, agentId))),
});

const deleteEmptyTask = SqlSchema.findAll({
  Request: Schema.Struct({ callerId: Schema.String, taskId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ callerId, taskId }) =>
    Database.use((db) => {
      const child = db.select({ id: task.id }).from(task).where(eq(task.parentTaskId, taskId));

      return db
        .delete(task)
        .where(
          and(
            eq(task.id, taskId),
            eq(task.userId, callerId),
            eq(task.name, UNTITLED_TASK_NAME),
            eq(task.status, TASK_STATUS.TODO),
            eq(task.priority, TASK_PRIORITY.NONE),
            or(isNull(task.assigneeId), eq(task.assigneeId, callerId)),
            eq(task.description, ""),
            isNull(task.brief),
            isNull(task.parentTaskId),
            not(
              exists(
                db
                  .select({ id: agentTable.id })
                  .from(agentTable)
                  .where(eq(agentTable.taskId, taskId)),
              ),
            ),
            not(exists(child)),
            not(
              exists(
                db
                  .select({ id: descriptionCommentThread.id })
                  .from(descriptionCommentThread)
                  .where(eq(descriptionCommentThread.taskId, taskId)),
              ),
            ),
            not(
              exists(
                db
                  .select({ id: taskPageVersion.id })
                  .from(taskPageVersion)
                  .where(eq(taskPageVersion.taskId, taskId)),
              ),
            ),
            not(
              exists(
                db
                  .select({ id: taskBlock.blockerTaskId })
                  .from(taskBlock)
                  .where(
                    or(eq(taskBlock.blockerTaskId, taskId), eq(taskBlock.blockedTaskId, taskId)),
                  ),
              ),
            ),
          ),
        )
        .returning({ id: task.id });
    }),
});

export function insertVoiceCall(
  db: MemberDatabase,
  opened: VoiceCallOpened,
): VoiceCallEffect<VoiceCallRow> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        yield* lockAgentConversation(opened.agentId);

        return yield* insertOne({ ...opened, callerId: db.userId }).pipe(
          Effect.catchTag("NoSuchElementError", Effect.die),
        );
      }),
    ),
  );
}

export function listStandingVoiceCalls(
  readerId: string,
  agentId: string,
): VoiceCallEffect<readonly StandingVoiceCall[]> {
  return Effect.flatMap(Clock.currentTimeMillis, (now) =>
    findStandingOnAgent({ readerId, agentId, now: new Date(now) }),
  );
}

export function endVoiceCall(callerId: string, id: string): VoiceCallEffect<boolean> {
  return transactionArmingDueChecks(
    Effect.gen(function* () {
      const ended = yield* endOfCaller({ callerId, id });

      if (Option.isNone(ended)) return false;
      const { agentId } = ended.value;
      yield* settleManagerChatLines(agentId);
      const blank = yield* lockBlank({ callerId, agentId });

      if (Option.isNone(blank)) return true;
      const { conversationId, taskId } = blank.value;
      const now = new Date(yield* Clock.currentTimeMillis);
      const [said] = yield* findSpokenTo({ agentId, conversationId, now });

      if (said?.spoken !== false) return true;
      yield* deletingAttachments(
        deletingCommentThreads(
          threadsInConversations([conversationId]),
          deletingInboxItems(eq(inboxItem.agentId, agentId), deleteAgentById(agentId)),
        ),
      );
      yield* deleteSectionEntries({ agentIds: [agentId] });
      yield* deleteFollowers({ agentIds: [agentId] });
      yield* deletePinsOn(USER_PIN_TARGET.AGENT, [agentId]);
      yield* deleteReadStateForAgents([agentId]);
      yield* deleteConversations([conversationId]);
      const locked = yield* lockCallerTask({ callerId, taskId });

      if (Option.isSome(locked)) {
        const emptied = yield* deletingAttachments(
          deletingInboxItems(eq(inboxItem.taskId, taskId), deleteEmptyTask({ callerId, taskId })),
        );

        const taskIds = emptied.map(({ id }) => id);
        yield* deleteSectionEntries({ taskIds });
        yield* deleteFollowers({ taskIds });
        yield* deletePinsOn(USER_PIN_TARGET.TASK, taskIds);
        yield* deleteReadStateForTargets(READ_STATE_TARGET.TASK, taskIds);
      }

      return true;
    }),
  );
}
