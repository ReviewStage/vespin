import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { AGENT_KIND, MANAGER_ROLE } from "@repo/features/agent-wire";
import {
  INBOX_APPROVAL_OPTION,
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
} from "@repo/features/inbox-wire";
import { eq } from "drizzle-orm";
import { Clock, Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../core/query.js";
import { createAgent } from "../models/agent-store.js";
import { createTask } from "../models/task-store.js";
import { agentTable } from "../schemas/agent.js";
import { inboxItem } from "../schemas/inbox.js";
import { conversations } from "../schemas/storage.js";
import { CONVERSATION_KIND, CONVERSATION_RUNTIME } from "../storage-vocabulary.js";
import { openWorkspace } from "./workspaces.js";

/**
 * task-agents.ts -- a coding agent on a test's task, a Manager on none, a member's Chief of Staff, and an inbox item it holds open, written beneath the store.
 *
 * A test about a task's work or its inbox that wants an agent on the task,
 * or an item of that agent's waiting on the developer, writes the rows here
 * rather than starting a session: an agent of the member's, with its own
 * conversation, and an item open under a fresh key, holding its message's
 * ask open, or open as a notice whose message asks nothing.
 */

/** An agent of the member's on the task, with its own conversation; its id. */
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
      repository: "acme/api",
      idempotencyKey: randomUUID(),
    });

    return id;
  });

/** An agent of the member's on a task of its own in the workspace, with its own conversation; its id. */
export const openAgentOnOwnTask = (userId: string, organizationId: string) =>
  Effect.gen(function* () {
    const { id: taskId } = yield* createTask(userId, { organizationId, name: "Flaky tests" });

    return yield* openTaskAgent(userId, organizationId, taskId);
  });

/** The conversation of a new agent of the member's on a task of its own in the workspace, the one its Browser tabs are kept under; its id. */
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

/** A Manager of the member's, standing on no task in the workspace named, else a workspace of their own, started as the store starts one; the agent. */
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

/** The member's Chief of Staff in the workspace: a Manager on no task, started as the store starts one, serving them; the agent. */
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

/**
 * The agent made its owner's Chief of Staff in place, as the conversion made
 * two before an agent's part was fixed at its insert
 * (`20261202024301_chief_of_staff_conversion`): the guard that now refuses
 * the write (`agent_role_fixed`) is off for it alone, for a test of a row
 * that stands so.
 */
export const madeChiefOfStaffInPlace = (agentId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`alter table "agent" disable trigger "agent_role_fixed"`;

    yield* sql`update "agent" set "manager_role" = ${MANAGER_ROLE.CHIEF_OF_STAFF}, "serves_user_id" = "user_id" where "id" = ${agentId}`.pipe(
      Effect.ensuring(Effect.orDie(sql`alter table "agent" enable trigger "agent_role_fixed"`)),
    );
  });

/** An inbox item of the task's agent, open and holding its message's ask open, or open as a notice, its message asking nothing, where `asking` is false; its id. The task is null only for a migration's test on a database from before every item stood on one. */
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
    // Note that the item and its message are written naming only their columns, because a migration's test writes them on a database migrated short of today's.
    const sql = yield* SqlClient.SqlClient;
    yield* sql`insert into inbox_item (id, user_id, task_id, organization_id, agent_id, key, revision, version, title, needs_reply, status, posted_at, updated_at)
      values (${id}, ${userId}, ${taskId}, ${organizationId}, ${agentId}, ${randomUUID()}, 1, 5, 'Which base?', ${asking}, ${INBOX_STATUS.OPEN}, ${now}, ${now})`;

    const ask = {
      type: INBOX_ASK.DECIDE,
      options: [{ label: INBOX_APPROVAL_OPTION.APPROVE }, { label: INBOX_APPROVAL_OPTION.DECLINE }],
      status: INBOX_ASK_STATUS.OPEN,
    } as const;

    const [message] = yield* sql<{
      readonly id: string;
    }>`insert into inbox_message (item_id, author, text, ask, created_at)
      values (${id}, ${INBOX_MESSAGE_AUTHOR.AGENT}, 'Rebase onto main?', ${asking ? JSON.stringify(ask) : null}::jsonb, ${now})
      returning id`;

    // A notice's message asks nothing, so the item names no open ask.
    if (asking) {
      yield* db
        .update(inboxItem)
        .set({ openAskMessageId: message?.id ?? assert.fail("the message was not written") })
        .where(eq(inboxItem.id, id));
    }

    return id;
  });
