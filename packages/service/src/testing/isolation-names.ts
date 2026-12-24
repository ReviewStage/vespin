import { INBOX_APPROVAL_OPTION } from "@repo/features/inbox-wire";
import { WORKSPACE_EXPERIMENT_LIST } from "@repo/settings";
import type { WireValue } from "@repo/wire";

type Source = readonly [table: string, column: string];

const TASKS: Source = ["task", "id"];
const AGENTS: Source = ["agent", "id"];
const WORKSPACES: Source = ["organization", "id"];
const PEOPLE: Source = ["user", "id"];
const DEVICES: Source = ["device", "id"];
const THREADS: Source = ["description_comment_thread", "id"];
const COMMENTS: Source = ["description_comment", "id"];
const PAGES: Source = ["task_page_version", "page_id"];
const PICTURES: Source = ["attachment", "id"];
const ITEMS: Source = ["inbox_item", "id"];
const CHATS: Source = ["inbox_message", "chat_id"];
const MESSAGES: Source = ["inbox_message", "id"];
const COMMANDS: Source = ["machine_command", "id"];
const SOUNDS: Source = ["account_sound", "id"];
const MEMORIES: Source = ["memory", "id"];
const SECTIONS: Source = ["task_section", "id"];
const SUBSCRIPTIONS: Source = ["account_provider_key", "id"];
const RUN_ACTIONS: Source = ["workspace_repository_run_action", "id"];
const MCP_SERVERS: Source = ["custom_mcp_server", "id"];
const REPOSITORIES: Source = ["repository_pin", "repository"];

export const PATH_IDS = new Map<string, readonly Source[]>([
  ["tasks", [TASKS]],
  ["agents", [AGENTS]],
  ["inbox", [ITEMS]],
  ["automations", [["automation", "id"]]],
  ["installed-skills", [["installed_skill", "id"]]],
  ["later", [["later_item", "id"]]],
  ["pages", [PAGES]],
  ["media", [PICTURES]],
  ["comments", [THREADS]],
  ["entries", [COMMENTS]],
  ["chat-messages", [CHATS]],
  ["chat-threads", [CHATS]],
  ["browser-tabs", [["agent_browser_tab", "id"]]],
  ["followers", [PEOPLE]],
  ["members", [PEOPLE]],
  ["terminals", [["agent_sandbox_terminal", "terminal_id"]]],
  ["approvals", [["agent_approval", "id"]]],
  ["messages", [["messages", "id"]]],
  ["run-actions", [RUN_ACTIONS]],
  ["workspaces", [WORKSPACES]],
]);

export const INPUT_IDS = new Map<string, readonly Source[]>([
  ["workspaceId", [WORKSPACES]],
  ["sourceWorkspaceId", [WORKSPACES]],
  ["agentId", [AGENTS]],
  ["managerId", [AGENTS]],
  ["managerAgentId", [AGENTS]],
  ["holderAgent", [AGENTS]],
  ["taskId", [TASKS]],
  ["parentTaskId", [TASKS]],
  ["userId", [PEOPLE]],
  ["assigneeId", [PEOPLE]],
  ["startedBy", [PEOPLE]],
  ["privateTo", [PEOPLE]],
  ["deviceId", [DEVICES]],
  ["machineId", [DEVICES]],
  ["sectionId", [SECTIONS]],
  ["itemId", [ITEMS]],
  ["chatId", [CHATS]],
  ["threadRoot", [CHATS]],
  ["messageId", [CHATS, MESSAGES]],
  ["thread", [CHATS, THREADS]],
  ["entry", [COMMENTS]],
  ["media", [PICTURES]],
  ["page", [PAGES]],
  ["subscriptionId", [SUBSCRIPTIONS]],
  ["subscriptionIds", [SUBSCRIPTIONS]],
  ["actionId", [RUN_ACTIONS]],
  ["memberTools.workspace", [["organization", "slug"]]],
  ["memberTools.threadId", [ITEMS]],
  ["memberTools.manager", [AGENTS]],
  ["memberTools.askId", [MESSAGES]],
  ["memberTools.pageId", [PAGES]],
  ["memberTools.memoryId", [MEMORIES]],
  ["memberTools.automationId", [["automation", "id"]]],
  ["memberTools.skillId", [["installed_skill", "id"]]],
  ["memberTools.lineId", [["messages", "id"]]],
  ["memberTools.tabId", [["agent_browser_tab", "id"]]],
  ["memberTools.connection", [["integration_connection", "connection_name"]]],
  ["memberTools.otherTaskId", [TASKS]],
  ["memberTools.subTaskIds", [TASKS]],
  ["memberTools.blockedBy", [TASKS]],
  ["memberTools.blocks", [TASKS]],
  ["memberTools.update_task.add", [TASKS]],
  ["memberTools.update_task.remove", [TASKS]],
  ["memberTools.delete_environment_variable.name", [["workspace_environment_variable", "name"]]],
  ["invitationId", [["invitation", "id"]]],
  ["organizationId", [["integration_installation", "external_id"]]],
  ["installationId", [["integration_installation", "external_id"]]],
  ["repository", [REPOSITORIES]],
  ["repositories", [REPOSITORIES]],
  ["replaces", [MEMORIES]],
  ["server", [["custom_mcp_server", "name"]]],
  [
    "account.id",
    [SOUNDS, MEMORIES, ["account_allowed_command", "id"], ["account_view_choice", "id"]],
  ],
  ["admin.id", [PEOPLE, WORKSPACES]],
  ["hosts.id", [DEVICES, COMMANDS]],
  [
    "deviceAgents.id",
    [
      ["device_agent_line", "id"],
      ["device_agent_request", "id"],
      ["sandbox_request", "id"],
    ],
  ],
  [
    "loginId",
    [
      ["account_chatgpt_device_login", "login_id"],
      ["account_gemini_plan_login", "login_id"],
    ],
  ],
  ["replayRunId", [["automation_run", "id"]]],
  ["fileId", [PICTURES]],
  ["beforeId", [TASKS]],
  ["before", [["automation_run", "id"]]],
  ["token", [["push_device", "token"]]],
  ["deviceToken", [["push_device", "token"]]],
  ["agentEnvironment.delete.name", [["workspace_environment_variable", "name"]]],
  ["workspaceEnvironment.delete.name", [["workspace_environment_variable", "name"]]],
  ["machineCommands.id", [COMMANDS]],
  ["customMcpServers.id", [MCP_SERVERS]],
  ["mediaComments.ids", [PICTURES]],
  ["pageComments.ids", [PAGES]],
  ["pageComments.id", [PAGES]],
  ["mediaComments.id", [PICTURES]],
  ["composerDrafts.id", [["composer_draft", "id"]]],
  ["workspaceSandboxSetup.id", [RUN_ACTIONS]],
  ["taskSections.id", [SECTIONS]],
  ["later.id", [["later_item", "id"]]],
  ["tasks.id", [TASKS]],
  ["agents.id", [AGENTS]],
  ["live.id", [TASKS, AGENTS, ITEMS, PICTURES, PAGES, ["automation", "id"]]],
  ["live.personId", [PEOPLE]],
  ["live.root", [CHATS]],
  ["live.device", [DEVICES]],
  ["agents.rewind.messageId", [["messages", "id"]]],
  ["agents.turnChanges.messageId", [["messages", "id"]]],
]);

const ID_OF_NOTHING = "0f0e0d0c-0b0a-4908-8706-050403020103";

export const INPUT_VALUES = new Map<string, readonly WireValue[]>([
  ["version", [1, "1"]],
  ["seq", ["1", 1]],
  ["index", ["0"]],
  ["number", ["7", 7]],
  ["provider", ["linear", "anthropic"]],
  ["address", ["http://localhost:3000/words"]],
  ["model", ["anthropic/claude-opus-5.5"]],
  ["effort", ["high"]],
  ["month", ["2026-12"]],
  ["date", ["2026-12-24"]],
  ["from", ["2026-12-01"]],
  ["to", ["2026-12-24"]],
  ["scope", ["personal", "workspace", "all", "words"]],
  ["window", ["30"]],
  ["first", ["1"]],
  ["last", ["2"]],
  ["ref", ["main", "a".repeat(40)]],
  ["path", ["README.md"]],
  ["words", ["flimbrook"]],
  ["query", ["flimbrook"]],
  ["idempotencyKey", ["0f0e0d0c-0b0a-4908-8706-050403020101"]],
  ["clientKey", ["0f0e0d0c-0b0a-4908-8706-050403020102"]],
  ["automations.create.id", [ID_OF_NOTHING]],
  ["inbox.start.id", [ID_OF_NOTHING]],
  ["workspaceInvitations.offer.id", [ID_OF_NOTHING]],
  ["customMcpServers.add.id", [ID_OF_NOTHING]],
  ["threadId", ["PRRT_words"]],
  ["commentId", ["PRRC_words"]],
  ["delegationId", [ID_OF_NOTHING]],
  ["callId", [ID_OF_NOTHING]],
  ["call", ["toolu_words"]],
  ["bundleId", ["dev.app.test"]],
  ["channelId", ["C0123456789"]],
  ["clientId", ["words"]],
  ["linearIssueId", [ID_OF_NOTHING]],
  ["settledFrom", ["1000"]],
  ["account.writeViewChoice.value", ["name"]],
  ["cron", ["0 9 * * *"]],
  ["timezone", ["UTC"]],
  ["timeZone", ["UTC"]],
  ["experiment", WORKSPACE_EXPERIMENT_LIST],
  ["folder", ["~/words"]],
  ["installedSkills.importFolder.path", ["SKILL.md"]],
  [
    "installedSkills.importFolder.base64",
    [btoa("---\nname: words\ndescription: Writes words.\n---\n# Words\n")],
  ],
  ["pushDevices.register.token", ["ab".repeat(32)]],
  ["account.writeViewChoice.id", [ID_OF_NOTHING]],
  ["button", [ID_OF_NOTHING]],
  ["memberTools.answer_ask.choices", [INBOX_APPROVAL_OPTION.APPROVE]],
  ["memberTools.agent_pull_request_action.threadId", ["PRRT_words"]],
  ["live.before", []],
  ["tasks.find.number", ["1"]],
  ["account.addSound.clip", ["data:audio/wav;base64,UklGRgQAAABXQVZF"]],
  ["messages.chatReact.kind", ["+1"]],
  ["hosts.code", ["BCDF-GHJK"]],
  ["poll", []],
  ["after", []],
  ["sync", []],
  ["wait", []],
  ["cursor", []],

  ["live.page", []],
  ["live.query", ["flimbrook"]],
  ["bytes", ["d29yZHM="]],
  ["audio", ["d29yZHM="]],
]);
