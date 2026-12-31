import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { AGENT_KIND, MANAGER_ROLE } from "@repo/features/agent-wire";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
} from "@repo/features/inbox-wire";
import { and, eq } from "drizzle-orm";
import { Clock, Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../core/query.js";
import {
  adoptedSessionSandbox,
  type SessionSandboxInstance,
} from "../models/agent-session-sandboxes.js";
import { createAgent } from "../models/agent-store.js";
import { closeToEveryone, openToEveryone } from "../models/manager-everyone-store.js";
import { PRIMARY_POSITION } from "../models/primary-repository.js";
import { agentTable } from "../schemas/agent.js";
import { agentRepository } from "../schemas/agent-repository.js";
import { inboxItem } from "../schemas/inbox.js";
import { managerMember } from "../schemas/manager-member.js";
import { conversations } from "../schemas/storage.js";
import {
  CONVERSATION_KIND,
  CONVERSATION_RUNTIME,
  MANAGER_MEMBER_ROLE,
  type ManagerMemberRole,
} from "../storage-vocabulary.js";
import { createTask } from "./tasks.js";
import { openWorkspace } from "./workspaces.js";

export const setPrimaryRepository = (
  agentId: string,
  repository: string | null,
  branches: Partial<Pick<typeof agentRepository.$inferInsert, "baseBranch" | "headBranch">> = {},
) =>
  Effect.gen(function* () {
    const db = yield* Database;

    if (repository === null) {
      yield* db
        .delete(agentRepository)
        .where(
          and(eq(agentRepository.agentId, agentId), eq(agentRepository.position, PRIMARY_POSITION)),
        );

      return;
    }

    yield* db
      .insert(agentRepository)
      .values({ agentId, position: PRIMARY_POSITION, repository, ...branches })
      .onConflictDoUpdate({
        target: [agentRepository.agentId, agentRepository.position],
        set: { repository, ...branches },
      });
  });

export const openTaskAgent = (userId: string, organizationId: string, taskId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const id = randomUUID();
    const conversationId = randomUUID();
    yield* db
      .insert(conversations)
      .values({ id: conversationId, userId, kind: CONVERSATION_KIND.AGENT });
    yield* db.insert(agentTable).values({
      id,
      organizationId,
      userId,
      taskId,
      conversationId,
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      idempotencyKey: randomUUID(),
    });
    yield* setPrimaryRepository(id, "acme/api");

    return id;
  });

export const openAgentOnOwnTask = (userId: string, organizationId: string) =>
  Effect.gen(function* () {
    const { id: taskId } = yield* createTask(userId, { organizationId, name: "Flaky tests" });

    return yield* openTaskAgent(userId, organizationId, taskId);
  });

export const openAgentConversation = (userId: string, organizationId: string) =>
  Effect.gen(function* () {
    const agentId = yield* openAgentOnOwnTask(userId, organizationId);

    const [row] = yield* Database.use((db) =>
      db
        .select({ conversationId: agentTable.conversationId })
        .from(agentTable)
        .where(eq(agentTable.id, agentId)),
    );

    if (row === undefined) return yield* Effect.die("the agent just written is gone");

    return row.conversationId;
  });

export const openManagerAgent = (userId: string, workspace?: string) =>
  Effect.gen(function* () {
    const workspaceId = workspace ?? (yield* openWorkspace(userId));

    const started = yield* createAgent(userId, {
      taskId: null,
      workspaceId,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: null,
      descriptionSnapshot: null,
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      kind: AGENT_KIND.MANAGER,
    });

    return Option.getOrThrow(started).agent;
  });

export const joinManager = (
  agentId: string,
  userId: string,
  role: ManagerMemberRole = MANAGER_MEMBER_ROLE.MEMBER,
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    yield* db.insert(managerMember).values({ agentId, userId, role });
  });

export const openPrivateManager = (userId: string, workspaceId: string) =>
  Effect.gen(function* () {
    const manager = yield* openManagerAgent(userId, workspaceId);
    yield* joinManager(manager.id, userId, MANAGER_MEMBER_ROLE.OWNER);
    yield* closeToEveryone(manager.id);

    return { ...manager, isPrivate: true, privateManagerId: manager.id };
  });

export const openPrivateTask = (
  userId: string,
  organizationId: string,
  managerAgentId: string,
  name: string,
) => createTask(userId, { organizationId, name, managerAgentId });

export const openChiefOfStaff = (userId: string, workspaceId: string) =>
  Effect.gen(function* () {
    const started = yield* createAgent(userId, {
      taskId: null,
      workspaceId,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: null,
      descriptionSnapshot: null,
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      kind: AGENT_KIND.MANAGER,
      managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
    });

    return { ...Option.getOrThrow(started).agent, managerRole: MANAGER_ROLE.CHIEF_OF_STAFF };
  });

export const madeManagerInPlace = (
  agentId: string,
  values: Pick<
    Partial<typeof agentTable.$inferInsert>,
    "permissionMode" | "sandboxProvider" | "taskId"
  > = {},
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    yield* db
      .update(agentTable)
      .set({ ...values, kind: AGENT_KIND.MANAGER })
      .where(eq(agentTable.id, agentId));
    yield* openToEveryone(agentId);
  });

export const madeChiefOfStaffInPlace = (agentId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`alter table "agent" disable trigger "agent_role_fixed"`;

    yield* sql`update "agent" set "manager_role" = ${MANAGER_ROLE.CHIEF_OF_STAFF}, "serves_user_id" = "user_id" where "id" = ${agentId}`.pipe(
      Effect.ensuring(Effect.orDie(sql`alter table "agent" enable trigger "agent_role_fixed"`)),
    );
    yield* closeToEveryone(agentId);
  });

export const openInboxItem = (
  userId: string,
  organizationId: string,
  taskId: string | null,
  agentId: string,
  asking: boolean,
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const id = randomUUID();
    const now = new Date(yield* Clock.currentTimeMillis);
    const sql = yield* SqlClient.SqlClient;
    yield* sql`insert into inbox_item (id, user_id, task_id, organization_id, agent_id, key, revision, version, title, needs_reply, status, posted_at, updated_at)
      values (${id}, ${userId}, ${taskId}, ${organizationId}, ${agentId}, ${randomUUID()}, 1, 5, 'Which base?', ${asking}, ${INBOX_STATUS.OPEN}, ${now}, ${now})`;

    const ask = {
      type: INBOX_ASK.DECIDE,
      options: [{ label: "Approve" }, { label: "Decline" }],
      status: INBOX_ASK_STATUS.OPEN,
    } as const;

    const [message] = yield* sql<{
      readonly id: string;
    }>`insert into inbox_message (item_id, author, text, ask, created_at)
      values (${id}, ${INBOX_MESSAGE_AUTHOR.AGENT}, 'Rebase onto main?', ${asking ? JSON.stringify(ask) : null}::jsonb, ${now})
      returning id`;

    if (asking) {
      yield* db
        .update(inboxItem)
        .set({ openAskMessageId: message?.id ?? assert.fail("the message was not written") })
        .where(eq(inboxItem.id, id));
    }

    return id;
  });

export const recordedSessionSandbox = (
  userId: string,
  sessionId: string,
  instance: SessionSandboxInstance,
) =>
  Effect.gen(function* () {
    const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
    yield* adoptedSessionSandbox(
      { sessionId, agentId, recordedAt: new Date(yield* Clock.currentTimeMillis) },
      instance,
    );

    return agentId;
  });
