import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { DESCRIPTION_ACTOR } from "@repo/features/task-wire";
import { eq, inArray, isNotNull } from "drizzle-orm";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { descriptionRevision } from "../../schemas/description-revision.js";
import { inboxMessage } from "../../schemas/inbox-message.js";
import { conversations } from "../../schemas/storage.js";
import { syncLog } from "../../schemas/sync-log.js";
import { voiceCallTable } from "../../schemas/voice-call.js";
import { CONVERSATION_KIND } from "../../storage-vocabulary.js";
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openInboxItem,
  openManagerAgent,
  openTaskAgent,
  openWorkspace,
} from "../../testing/index.js";
import { recordRevision } from "../description-revisions.js";
import { writeManagerChatMessage } from "../manager-chat-messages.js";
import { deleteWorkspaceRows } from "../organization-store.js";
import { createTask, updateTask } from "../task-store.js";
import { insertVoiceCall } from "../voice-calls.js";

const BACKFILL = "20261223165508_root_workspace_backfill";

const NOW = new Date("2026-12-23T12:00:00Z");

const callOn = (callerId: string, agentId: string) =>
  insertVoiceCall({
    liveSessionId: randomUUID(),
    callerId,
    agentId,
    voice: "ash",
    startedAt: NOW,
    leaseUntil: NOW,
  });

const chatLineOf = (userId: string, agentId: string) =>
  writeManagerChatMessage(userId, {
    agentId,
    id: "a1b2c3d4",
    clientKey: randomUUID(),
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Release manager",
    text: "Ship the new icon?",
    attachments: [],
    inReplyTo: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    now: NOW,
  });

const openTaskWork = (userId: string, organizationId: string) =>
  Effect.gen(function* () {
    const { id: taskId } = yield* createTask(userId, { organizationId, name: "Invites" });
    const agentId = yield* openTaskAgent(userId, organizationId, taskId);
    yield* openInboxItem(userId, organizationId, taskId, agentId, false);
    yield* callOn(userId, agentId);
    yield* recordRevision({
      taskId,
      writer: { actor: DESCRIPTION_ACTOR.DEVELOPER },
      userId,
      before: "",
      after: "Invite a teammate.",
      changes: 1,
      savedBefore: Option.none(),
    });

    const conversationsOfAgent = yield* Database.use((db) =>
      db
        .select({ id: agentTable.conversationId })
        .from(agentTable)
        .where(eq(agentTable.id, agentId)),
    );

    const conversationIds = [...conversationsOfAgent.map(({ id }) => id), randomUUID()];

    yield* Database.use((db) =>
      db.insert(conversations).values({
        id: conversationIds[1],
        userId,
        organizationId,
        kind: CONVERSATION_KIND.CHILD,
        parentConversationId: conversationIds[0],
      }),
    );

    return { taskId, agentId, conversationIds };
  });

const workspacesOf = (work: {
  readonly taskId: string;
  readonly agentId: string;
  readonly conversationIds: readonly string[];
}) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const sql = yield* SqlClient.SqlClient;

    const ofConversations = yield* db
      .select({ organizationId: conversations.organizationId })
      .from(conversations)
      .where(inArray(conversations.id, [...work.conversationIds]));

    const ofMessages = yield* sql<{ readonly organizationId: string | null }>`
      select m.organization_id as "organizationId" from inbox_message m
      join inbox_item i on i.id = m.item_id where i.task_id = ${work.taskId}`;

    const ofRevisions = yield* db
      .select({ organizationId: descriptionRevision.organizationId })
      .from(descriptionRevision)
      .where(eq(descriptionRevision.taskId, work.taskId));

    const ofCalls = yield* db
      .select({ organizationId: voiceCallTable.organizationId })
      .from(voiceCallTable)
      .where(eq(voiceCallTable.agentId, work.agentId));

    return {
      conversations: ofConversations.map((row) => row.organizationId),
      messages: ofMessages.map((row) => row.organizationId),
      revisions: ofRevisions.map((row) => row.organizationId),
      calls: ofCalls.map((row) => row.organizationId),
    };
  });

const allIn = (organizationId: string) => ({
  conversations: [organizationId, organizationId],
  messages: [organizationId],
  revisions: [organizationId],
  calls: [organizationId],
});

const clearWorkspaces = Effect.gen(function* () {
  const db = yield* Database;
  yield* db
    .update(conversations)
    .set({ organizationId: null })
    .where(isNotNull(conversations.organizationId));
  yield* db
    .update(inboxMessage)
    .set({ organizationId: null })
    .where(isNotNull(inboxMessage.organizationId));
  yield* db
    .update(descriptionRevision)
    .set({ organizationId: null })
    .where(isNotNull(descriptionRevision.organizationId));
  yield* db
    .update(voiceCallTable)
    .set({ organizationId: null })
    .where(isNotNull(voiceCallTable.organizationId));
});

it.layer(getTestDB())("the workspace of a conversation, message, revision, and call", (it) => {
  it.effect("a Manager's conversation, chat line, and call are written with its workspace", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const owner = yield* openAccount;
      const workspace = yield* openWorkspace(owner);
      const manager = yield* openManagerAgent(owner, workspace);
      yield* chatLineOf(owner, manager.id);
      yield* callOn(owner, manager.id);

      const [written] = yield* db
        .select({
          conversation: conversations.organizationId,
          message: inboxMessage.organizationId,
          call: voiceCallTable.organizationId,
        })
        .from(agentTable)
        .innerJoin(conversations, eq(conversations.id, agentTable.conversationId))
        .innerJoin(inboxMessage, eq(inboxMessage.agentId, agentTable.id))
        .innerJoin(voiceCallTable, eq(voiceCallTable.agentId, agentTable.id))
        .where(eq(agentTable.id, manager.id));

      expect(written).toEqual({ conversation: workspace, message: workspace, call: workspace });
    }),
  );

  it.effect(
    "a task moved to another workspace takes them along, so deleting the one it left keeps them and deleting its own takes them",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const [left, home] = [yield* openWorkspace(owner), yield* openWorkspace(owner)];
        const moved = yield* openTaskWork(owner, left);

        yield* updateTask(owner, moved.taskId, { organizationId: home });
        expect(yield* workspacesOf(moved)).toEqual(allIn(home));

        yield* deleteWorkspaceRows(left);
        expect(yield* workspacesOf(moved)).toEqual(allIn(home));

        yield* deleteWorkspaceRows(home);
        expect(yield* workspacesOf(moved)).toEqual({
          conversations: [],
          messages: [],
          revisions: [],
          calls: [],
        });
      }),
  );

  it.effect("the backfill gives each row its parent's workspace, logging no sync", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const client = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const [first, second] = [yield* openWorkspace(owner), yield* openWorkspace(owner)];
      const inFirst = yield* openTaskWork(owner, first);
      const inSecond = yield* openTaskWork(owner, second);
      const manager = yield* openManagerAgent(owner, second);
      yield* chatLineOf(owner, manager.id);
      yield* clearWorkspaces;
      const logged = yield* db.$count(syncLog);

      const statements = yield* migrationStatements(BACKFILL);
      yield* Effect.forEach(statements, (statement) => client.unsafe(statement), {
        discard: true,
      });

      expect(yield* workspacesOf(inFirst)).toEqual(allIn(first));
      expect(yield* workspacesOf(inSecond)).toEqual(allIn(second));
      expect(
        yield* db
          .select({ organizationId: inboxMessage.organizationId })
          .from(inboxMessage)
          .where(eq(inboxMessage.agentId, manager.id)),
      ).toEqual([{ organizationId: second }]);
      expect(yield* db.$count(syncLog)).toBe(logged);
    }),
  );
});
