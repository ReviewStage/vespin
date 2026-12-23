import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { MESSAGE_ROLE, TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { Cause, Effect } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import {
  getTestDB,
  openAccount,
  openAgentConversation,
  openAgentOnOwnTask,
  openInboxItem,
  openTaskAgent,
  openWorkspace,
} from "../../testing/index.js";
import { createTask } from "../task-store.js";

const openWorld = Effect.gen(function* () {
  const member = yield* openAccount;
  const stranger = yield* openAccount;
  const workspace = yield* openWorkspace(member);
  const elsewhere = yield* openWorkspace(stranger);

  const { id: taskId } = yield* createTask(member, {
    organizationId: workspace,
    name: "Flaky tests",
  });

  return { member, stranger, workspace, elsewhere, taskId };
});

const refusedBy = <A, E, R>(constraint: string, write: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const failure = yield* Effect.sandbox(write).pipe(Effect.flip);
    expect(Cause.pretty(failure)).toContain(constraint);
  });

it.layer(getTestDB())("a copied owner or workspace that is not the parent's", (it) => {
  it.effect("is refused on a conversation's turn and message", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const { member, stranger, workspace } = yield* openWorld;
      const conversationId = yield* openAgentConversation(member, workspace);

      yield* refusedBy(
        "turns_conversation_owner_fk",
        sql`insert into turns (user_id, conversation_id, origin, status)
          values (${stranger}, ${conversationId}, ${TURN_ORIGIN.TYPED}, ${TURN_STATUS.QUEUED})`,
      );
      yield* refusedBy(
        "messages_conversation_owner_fk",
        sql`insert into messages (user_id, conversation_id, seq, client_id, role, parts, placed_at)
          values (${stranger}, ${conversationId}, 900, ${randomUUID()}, ${MESSAGE_ROLE.USER}, '[]'::jsonb, now())`,
      );
    }),
  );

  it.effect("follows the conversation when its owner changes", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const { member, stranger, workspace } = yield* openWorld;
      const conversationId = yield* openAgentConversation(member, workspace);
      yield* sql`insert into turns (user_id, conversation_id, origin, status)
        values (${member}, ${conversationId}, ${TURN_ORIGIN.TYPED}, ${TURN_STATUS.QUEUED})`;

      yield* sql`update conversations set user_id = ${stranger} where id = ${conversationId}`;

      const owners = yield* sql<{ readonly owner: string }>`
        select user_id as owner from turns where conversation_id = ${conversationId}`;

      expect(owners.map(({ owner }) => owner)).toEqual([stranger]);
    }),
  );

  it.effect("is refused on what a task or an agent holds", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const { member, workspace, elsewhere, taskId } = yield* openWorld;
      const agentId = yield* openAgentOnOwnTask(member, workspace);

      yield* refusedBy(
        "agent_task_organization_fk",
        sql`update agent set organization_id = ${elsewhere} where id = ${agentId}`,
      );
      yield* refusedBy(
        "inbox_item_agent_organization_fk",
        openInboxItem(member, elsewhere, null, agentId, false),
      );
      yield* refusedBy(
        "attachment_task_organization_fk",
        sql`insert into attachment (organization_id, task_id, content_type, byte_count, blob_key, created_at)
          values (${elsewhere}, ${taskId}, 'image/png', 1, 'picture', now())`,
      );
      yield* refusedBy(
        "task_page_version_task_organization_fk",
        sql`insert into task_page_version (workspace_id, task_id, page_id, version, title, html, at)
          values (${elsewhere}, ${taskId}, ${randomUUID()}, 1, 'Plan', '<p></p>', now())`,
      );
    }),
  );

  it.effect("follows a task to another workspace, through its agent to the agent's threads", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const { member, workspace, elsewhere, taskId } = yield* openWorld;
      const agentId = yield* openTaskAgent(member, workspace, taskId);
      const itemId = yield* openInboxItem(member, workspace, taskId, agentId, false);

      yield* sql`update task set organization_id = ${elsewhere} where id = ${taskId}`;

      const held = yield* sql<{ readonly workspace: string }>`
        select organization_id as workspace from agent where id = ${agentId}
        union all
        select organization_id from inbox_item where id = ${itemId}`;

      expect(held.map((row) => row.workspace)).toEqual([elsewhere, elsewhere]);
    }),
  );
});
