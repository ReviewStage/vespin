import { TASK_PRIORITY, TASK_STATUS, UNTITLED_TASK_NAME } from "@repo/features/task-wire";
import { MESSAGE_ROLE } from "@repo/wire";
import { and, asc, eq, exists, isNotNull, isNull, not, or, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { descriptionCommentThread } from "../schemas/attachment.js";
import { conversations, messages, turns } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { taskBlock } from "../schemas/task-block.js";
import { taskPageVersion } from "../schemas/task-page.js";
import { voiceCallTable } from "../schemas/voice-call.js";
import { deletingAttachments } from "./attachment-blob-tombstones.js";
import { EpochMillisColumnSchema, InstantColumnSchema } from "./columns.js";
import { deleteConversations } from "./conversation-delete.js";
import { transactionArmingDueChecks } from "./due-checks.js";
import { lockManager, settleManagerChatLines } from "./manager-chat-messages.js";
import { workspaceOfAgent } from "./parent-workspace.js";
import { agentVisibleTo } from "./workspace-store.js";

type VoiceCallEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const VoiceCallRowSchema = Schema.Struct({
  id: Schema.String,
  liveSessionId: Schema.String,
  callerId: Schema.String,
  agentId: Schema.String,
  voice: Schema.String,
  startedAt: InstantColumnSchema,
  leaseEpoch: Schema.Number,
  leaseUntil: InstantColumnSchema,
  toldSeq: Schema.NullOr(EpochMillisColumnSchema),
  pausedAt: Schema.NullOr(InstantColumnSchema),
});

export type VoiceCallRow = typeof VoiceCallRowSchema.Type;

const StandingVoiceCallSchema = Schema.Struct({
  id: Schema.String,
  callerId: Schema.String,
  startedAt: InstantColumnSchema,
});

export type StandingVoiceCall = typeof StandingVoiceCallSchema.Type;

export interface VoiceCallOpened {
  readonly liveSessionId: string;
  readonly callerId: string;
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
  leaseEpoch: voiceCallTable.leaseEpoch,
  leaseUntil: voiceCallTable.leaseUntil,
  toldSeq: voiceCallTable.toldSeq,
  pausedAt: voiceCallTable.pausedAt,
};

const insertOne = SqlSchema.findOne({
  Request: Schema.Struct({
    liveSessionId: Schema.String,
    callerId: Schema.String,
    agentId: Schema.String,
    voice: Schema.String,
    startedAt: Schema.Date,
    leaseUntil: Schema.Date,
  }),
  Result: VoiceCallRowSchema,
  execute: (opened) =>
    Database.use((db) =>
      db
        .insert(voiceCallTable)
        .values({ ...opened, organizationId: workspaceOfAgent(opened.agentId) })
        .returning(voiceCallColumns),
    ),
});

const findOfCaller = SqlSchema.findOneOption({
  Request: Schema.Struct({ callerId: Schema.String, id: Schema.String }),
  Result: VoiceCallRowSchema,
  execute: ({ callerId, id }) =>
    Database.use((db) =>
      db
        .select(voiceCallColumns)
        .from(voiceCallTable)
        .where(and(eq(voiceCallTable.id, id), eq(voiceCallTable.callerId, callerId))),
    ),
});

const findStandingOnAgent = SqlSchema.findAll({
  Request: Schema.Struct({ readerId: Schema.String, agentId: Schema.String }),
  Result: StandingVoiceCallSchema,
  execute: ({ readerId, agentId }) =>
    Database.use((db) =>
      db
        .select({
          id: voiceCallTable.id,
          callerId: voiceCallTable.callerId,
          startedAt: voiceCallTable.startedAt,
        })
        .from(voiceCallTable)
        .innerJoin(agentTable, eq(agentTable.id, voiceCallTable.agentId))
        .where(and(eq(voiceCallTable.agentId, agentId), agentVisibleTo(readerId)))
        .orderBy(asc(voiceCallTable.startedAt), asc(voiceCallTable.id)),
    ),
});

const claimOne = SqlSchema.findOneOption({
  Request: Schema.Struct({
    id: Schema.String,
    epoch: Schema.Number,
    leaseUntil: Schema.Date,
  }),
  Result: VoiceCallRowSchema,
  execute: ({ id, epoch, leaseUntil }) =>
    Database.use((db) =>
      db
        .update(voiceCallTable)
        .set({ leaseEpoch: sql`${voiceCallTable.leaseEpoch} + 1`, leaseUntil })
        .where(and(eq(voiceCallTable.id, id), eq(voiceCallTable.leaseEpoch, epoch)))
        .returning(voiceCallColumns),
    ),
});

const saveOne = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.String,
    epoch: Schema.Number,
    toldSeq: Schema.optionalKey(Schema.Number),
    pausedAt: Schema.optionalKey(Schema.NullOr(Schema.Date)),
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ id, epoch, ...state }) =>
    Database.use((db) =>
      db
        .update(voiceCallTable)
        .set(state)
        .where(and(eq(voiceCallTable.id, id), eq(voiceCallTable.leaseEpoch, epoch)))
        .returning({ id: voiceCallTable.id }),
    ),
});

const deleteOfCaller = SqlSchema.findAll({
  Request: Schema.Struct({ callerId: Schema.String, id: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ callerId, id }) =>
    Database.use((db) =>
      db
        .delete(voiceCallTable)
        .where(and(eq(voiceCallTable.id, id), eq(voiceCallTable.callerId, callerId)))
        .returning({ id: voiceCallTable.id }),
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
  Request: Schema.Struct({ agentId: Schema.String, conversationId: Schema.String }),
  Result: Schema.Struct({ spoken: Schema.Boolean }),
  execute: ({ agentId, conversationId }) =>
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
                .where(eq(voiceCallTable.agentId, agentId)),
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

const deleteEmptyTask = SqlSchema.void({
  Request: Schema.Struct({ callerId: Schema.String, taskId: Schema.String }),
  execute: ({ callerId, taskId }) =>
    Database.use((db) => {
      const child = db.select({ id: task.id }).from(task).where(eq(task.parentTaskId, taskId));

      return db.delete(task).where(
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
      );
    }),
});

export function insertVoiceCall(opened: VoiceCallOpened): VoiceCallEffect<VoiceCallRow> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        yield* lockManager(opened.agentId);
        yield* lockAgentConversation(opened.agentId);

        return yield* insertOne(opened).pipe(Effect.catchTag("NoSuchElementError", Effect.die));
      }),
    ),
  );
}

export function readVoiceCall(
  callerId: string,
  id: string,
): VoiceCallEffect<Option.Option<VoiceCallRow>> {
  return findOfCaller({ callerId, id });
}

export function listStandingVoiceCalls(
  readerId: string,
  agentId: string,
): VoiceCallEffect<readonly StandingVoiceCall[]> {
  return findStandingOnAgent({ readerId, agentId });
}

export function claimVoiceCallLease(
  id: string,
  epoch: number,
  leaseUntil: Date,
): VoiceCallEffect<Option.Option<VoiceCallRow>> {
  return claimOne({ id, epoch, leaseUntil });
}

export function saveVoiceCallState(
  id: string,
  epoch: number,
  state: { readonly toldSeq: number } | { readonly pausedAt: Date | null },
): VoiceCallEffect<boolean> {
  return Effect.map(saveOne({ id, epoch, ...state }), (rows) => rows.length > 0);
}

export function deleteVoiceCall(callerId: string, id: string): VoiceCallEffect<boolean> {
  return Effect.map(deleteOfCaller({ callerId, id }), (rows) => rows.length > 0);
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
      const [said] = yield* findSpokenTo({ agentId, conversationId });

      if (said?.spoken !== false) return true;
      yield* deletingAttachments(deleteAgentById(agentId));
      yield* deleteConversations([conversationId]);
      const locked = yield* lockCallerTask({ callerId, taskId });

      if (Option.isSome(locked)) yield* deletingAttachments(deleteEmptyTask({ callerId, taskId }));

      return true;
    }),
  );
}
