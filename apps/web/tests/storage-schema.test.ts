import assert from "node:assert/strict";
import { DRIZZLE_MIGRATIONS, EFFECT_MIGRATIONS_TABLE } from "@repo/database/core/migrator";
import { conversations, messages, turns } from "@repo/database/schemas/storage";
import { CONVERSATION_KIND } from "@repo/database/storage-vocabulary";
import {
  countRowsWhere,
  deleteUser,
  insertConversation,
  insertMessage,
  insertTurn,
  openHostedStoreTestDatabase,
} from "@repo/database/testing";
import { MESSAGE_CHANNEL, MESSAGE_ROLE, TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { getColumnTable, getTableName } from "drizzle-orm";
import { Effect, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import { afterAll, test } from "vitest";

const database = await openHostedStoreTestDatabase();

afterAll(() => database.close());

const DECLARED_TABLES = [
  "agents.agent",
  "agents.agent_environment_variable",
  "agents.agent_follower",
  "agents.agent_milestone",
  "agents.agent_pull_request",
  "agents.agent_recording_session",
  "agents.agent_repository",
  "agents.agent_viewer",
  "agents.allowed_command",
  "agents.approval",
  "agents.boot",
  "agents.browser_tab",
  "agents.chief_of_staff_round",
  "agents.claude_broken_session",
  "agents.claude_session_entry",
  "agents.conversation",
  "agents.conversation_usage",
  "agents.conversation_usage_models",
  "agents.delegation",
  "agents.desktop_driver",
  "agents.dispatch_waiter",
  "agents.manager_member",
  "agents.queue",
  "agents.queued_message",
  "agents.runner_lease",
  "agents.runner_line",
  "agents.runner_record",
  "agents.turn",
  "agents.wakeup",
  "comms.agent_message_reaction",
  "comms.agent_read",
  "comms.comment_thread_read",
  "comms.composer_draft_clear",
  "comms.description_comment",
  "comms.description_comment_thread",
  "comms.description_comment_version",
  "comms.draft",
  "comms.held_push",
  "comms.inbox_item",
  "comms.inbox_item_read",
  "comms.inbox_message",
  "comms.inbox_message_alias",
  "comms.inbox_message_version",
  "comms.inbox_rank",
  "comms.inbox_ranking",
  "comms.later_item",
  "comms.live_activity",
  "comms.manager_chat_pin",
  "comms.manager_chat_reaction",
  "comms.message_quote",
  "comms.messages",
  "comms.native_call_key",
  "comms.presence",
  "comms.push_device",
  "comms.red_pull_request_notice",
  "comms.reply_button",
  "comms.task_read",
  "comms.thread_read",
  "comms.voice_call",
  "iam.account",
  "iam.account_preference",
  "iam.billing",
  "iam.device_login_limit",
  "iam.experiment",
  "iam.former_slug",
  "iam.invitation",
  "iam.jwks",
  "iam.member",
  "iam.oauth_access_token",
  "iam.oauth_client",
  "iam.oauth_client_assertion",
  "iam.oauth_client_resource",
  "iam.oauth_consent",
  "iam.oauth_refresh_token",
  "iam.oauth_resource",
  "iam.organization",
  "iam.personal_workspace",
  "iam.rate_limit",
  "iam.session",
  "iam.sound_choice",
  "iam.user",
  "iam.verification",
  "iam.view_choice",
  "iam.workspace_member_preference",
  "iam.workspace_preference",
  "integrations.account_chatgpt_device_login",
  "integrations.account_gemini_plan_login",
  "integrations.custom_mcp_server",
  "integrations.github_approval_request",
  "integrations.github_connect_intent",
  "integrations.github_install_intent",
  "integrations.github_installation",
  "integrations.github_mention_agent",
  "integrations.github_personal_token",
  "integrations.github_pull_request_move",
  "integrations.github_rate_hold",
  "integrations.github_repository",
  "integrations.github_repository_read",
  "integrations.installed_skill",
  "integrations.installed_skill_file",
  "integrations.integration_connection",
  "integrations.integration_install_intent",
  "integrations.integration_installation",
  "integrations.provider_key",
  "integrations.pull_request_chapter",
  "integrations.slack_agent_thread",
  "integrations.slack_channel_repository",
  "integrations.slack_chat_message",
  "integrations.slack_config_token",
  "integrations.slack_heard_message",
  "integrations.slack_installation",
  "integrations.slack_manager_app",
  "integrations.slack_member",
  "media.attachment",
  "media.blob_tombstone",
  "media.claude_session_blob",
  "media.sound",
  "ops.admin_favorite",
  "ops.hosted_usage",
  "ops.preview_fork_scrub",
  "ops.production_database",
  "ops.sync_log",
  "ops.usage_charge",
  "ops.write_receipt",
  "public.account_chatgpt_host",
  "public.sandbox_firewall",
  "public.sandbox_firewall_clone",
  "runtime.agent_sandbox",
  "runtime.agent_sandbox_beat",
  "runtime.agent_sandbox_terminal",
  "runtime.agent_session_sandbox",
  "runtime.base_snapshot",
  "runtime.command_ask",
  "runtime.command_device_listener",
  "runtime.command_listener",
  "runtime.device",
  "runtime.device_agent_line",
  "runtime.device_agent_request",
  "runtime.host_pairing",
  "runtime.host_pairing_guess",
  "runtime.host_sandbox",
  "runtime.host_workspace_seed",
  "runtime.host_workspace_seed_failure",
  "runtime.mac_app_icon",
  "runtime.machine_command",
  "runtime.sandbox_namespace_record",
  "runtime.sandbox_owner",
  "runtime.sandbox_release_tombstone",
  "runtime.sandbox_request",
  "runtime.sandbox_script_run",
  "runtime.sandbox_terminal_lease",
  "runtime.session_claim",
  "runtime.workspace_seed",
  "work.agent_pin",
  "work.automation",
  "work.automation_run",
  "work.description_revision",
  "work.memory",
  "work.memory_recall",
  "work.origin",
  "work.origin_link",
  "work.page_version",
  "work.repository_pin",
  "work.run_action",
  "work.section",
  "work.section_agent",
  "work.section_task",
  "work.stall",
  "work.task",
  "work.task_block",
  "work.task_follower",
  "work.task_number_counter",
  "work.task_number_forward",
  "work.task_pin",
  "work.workspace_drive_repository",
  "work.workspace_environment_variable",
  "work.workspace_install_script",
  "work.workspace_repository_setup",
  "work.workspace_sandbox_provider",
  "work.workspace_sandbox_size",
  "work.workspace_token_repository",
  "work.workspace_unchecked_app_repository",
].sort();

const HISTORY_TABLES: ReadonlySet<string> = new Set([
  `${DRIZZLE_MIGRATIONS.SCHEMA}.${DRIZZLE_MIGRATIONS.TABLE}`,
  `${DRIZZLE_MIGRATIONS.SCHEMA}.${EFFECT_MIGRATIONS_TABLE}`,
]);

async function tableNames(): Promise<readonly string[]> {
  const rows = await database.run(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;

      return yield* sql`
        select table_schema || '.' || table_name as name from information_schema.tables
        where table_schema not in ('pg_catalog', 'information_schema') and table_type = 'BASE TABLE'
      `;
    }),
  );

  const NameRowSchema = Schema.Struct({ name: Schema.String });

  return rows
    .map((row) => Schema.decodeUnknownSync(NameRowSchema)(row).name)
    .filter((name) => !HISTORY_TABLES.has(name))
    .sort();
}

test("the migrations end at the declared schema: every declared table stands, and nothing undeclared, the v1 conversation tables and the briefing table included, remains", async () => {
  assert.deepEqual(await tableNames(), DECLARED_TABLES);
});

async function insertTestConversation(
  userId: string,
  row: Omit<Parameters<typeof insertConversation>[1], "userId"> = {},
): Promise<string> {
  return insertConversation(database.run, { ...row, userId });
}

async function insertTestTurn(userId: string, conversationId: string): Promise<string> {
  return insertTurn(database.run, {
    userId,
    conversationId,
    origin: TURN_ORIGIN.TYPED,
    status: TURN_STATUS.SETTLED,
    responseIds: ["resp_1"],
    usage: { inputTokens: 1, outputTokens: 2, cachedInputTokens: 0, reasoningTokens: 0 },
  });
}

async function insertTestMessage(
  userId: string,
  conversationId: string,
  row: Partial<Parameters<typeof insertMessage>[1]> = {},
): Promise<string> {
  return insertMessage(database.run, {
    userId,
    conversationId,
    seq: 1,
    clientId: "client-1",
    role: MESSAGE_ROLE.USER,
    parts: [{ type: "text", text: "hello" }],
    metadata: { channel: MESSAGE_CHANNEL.TYPED },
    ...row,
  });
}

async function populateAccount(userId: string): Promise<{ main: string; child: string }> {
  const main = await insertTestConversation(userId);
  const turnId = await insertTestTurn(userId, main);
  await insertTestMessage(userId, main, { turnId });

  const child = await insertTestConversation(userId, {
    kind: CONVERSATION_KIND.CHILD,
    parentConversationId: main,
  });

  await insertTestTurn(userId, child);
  await insertTestMessage(userId, child, { role: MESSAGE_ROLE.ASSISTANT, metadata: undefined });

  return { main, child };
}

test("every conversation row cascades with its account and no other account's", async () => {
  const userId = await database.createUser();
  const other = await database.createUser();
  await populateAccount(userId);
  await populateAccount(other);

  await deleteUser(database.run, userId);

  for (const column of [conversations.userId, messages.userId, turns.userId]) {
    const table = getTableName(getColumnTable(column));
    assert.equal(
      await countRowsWhere(database.run, column, userId),
      0,
      `${table} still holds rows for the deleted user`,
    );
    assert.ok(
      (await countRowsWhere(database.run, column, other)) > 0,
      `${table} lost the other user's rows`,
    );
  }
});
