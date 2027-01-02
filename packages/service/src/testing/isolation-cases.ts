import type { TestTenant } from "@repo/database/testing";
import { AUTOMATION_ACTION, AUTOMATION_TRIGGER } from "@repo/features/automation-wire";
import { INBOX_REPLY } from "@repo/features/inbox-wire";
import { LINK_ORIGIN } from "@repo/features/link-home";
import { THREAD_KEY } from "@repo/features/messages-live";
import { TASK_STATUS } from "@repo/features/task-wire";
import type { WireValue } from "@repo/wire";
import { Schema } from "effect";
import { START_AGENT_TOOL } from "../agents/agent-tools.js";
import { MEMBER_START_AGENT_TOOL } from "../member-mcp/agents.js";

const KEY = "0f0e0d0c-0b0a-4908-8706-050403020104";

const personLink = (userId: string) => `${LINK_ORIGIN}/words/person/${userId}`;

type StartFields = Schema.Struct.Fields &
  Pick<
    typeof START_AGENT_TOOL.inputSchema.fields,
    "repository" | "branch" | "model" | "effort" | "from"
  >;

function startSchemas(
  { repository, branch, model, effort, from, ...alone }: StartFields,
  every: Schema.Struct.Fields,
  unlessFrom: Schema.Struct.Fields,
): readonly Schema.Top[] {
  const fresh = { ...every, ...unlessFrom };

  return [
    ...Object.entries(alone).map(([name, field]) => Schema.Struct({ ...fresh, [name]: field })),
    Schema.Struct({
      ...fresh,
      repository: Schema.requiredKey(repository),
      branch: Schema.requiredKey(branch),
    }),
    Schema.Struct({
      ...fresh,
      model: Schema.requiredKey(model),
      effort: Schema.requiredKey(effort),
    }),
    Schema.Struct({ ...every, from: Schema.requiredKey(from) }),
  ];
}

const { taskId: agentTaskId, ...agentStart } = START_AGENT_TOOL.inputSchema.fields;
const { taskId, permissionMode, runsOn, ...memberStart } = MEMBER_START_AGENT_TOOL.input.fields;

export const SCHEMAS_OF_HANDLER = new Map<string, readonly Schema.Top[]>([
  ["agentTools.start_agent", startSchemas(agentStart, { taskId: agentTaskId }, {})],
  [
    "memberTools.start_agent",
    startSchemas(memberStart, { taskId, permissionMode }, { runsOn: Schema.requiredKey(runsOn) }),
  ],
]);

export const INPUTS_NO_SCHEMA_SAYS = new Map<
  string,
  (named: TestTenant, caller: TestTenant) => WireValue
>([
  [
    "agents.startFrom",
    ({ agentId }) => ({
      params: { id: agentId },
      body: { idempotencyKey: KEY, from: { agentId } },
    }),
  ],
  [
    "agents.remindThread",
    ({ managerId, chatId }) => ({
      params: { id: managerId, thread: chatId },
      body: { until: 1_798_000_000_000, messageId: chatId },
    }),
  ],
  [
    "agents.doneThread",
    ({ managerId, chatId }) => ({
      params: { id: managerId, thread: chatId },
      body: { done: true },
    }),
  ],
  [
    "automations.create",
    ({ workspaceId, repository }) => ({
      workspaceId,
      repositories: [repository],
      name: "words",
      trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 9 * * *", timezone: "UTC" },
      action: { kind: AUTOMATION_ACTION.AGENT, prompt: "words" },
    }),
  ],
  [
    "automations.change",
    ({ automationId }) => ({ params: { id: automationId }, body: { name: "words" } }),
  ],
  [
    "descriptionComments.start",
    ({ taskId, taskPageId }) => ({
      params: { id: taskId },
      body: { clientKey: KEY, page: { id: taskPageId, version: 1 }, words: "words" },
    }),
  ],
  [
    "messages.chatEdit",
    ({ managerId, chatId }) => ({
      params: { id: managerId, message: chatId },
      body: { text: "words", clientKey: KEY },
    }),
  ],
  ["messages.preview", ({ managerId, chatId }) => ({ id: managerId, message: chatId })],
  [
    "live.messages",
    ({ managerId, chatId }, { userId }) => ({
      userId,
      kind: THREAD_KEY.CHAT,
      id: managerId,
      root: chatId,
    }),
  ],
  [
    "live.inboxOlder",
    ({ workspaceId }, { userId }) => ({ userId, workspaceId, settledFrom: "1000" }),
  ],
  [
    "memberTools.create_task",
    ({ userId, managerId, taskId }, { workspaceId }) => ({
      workspace: workspaceId,
      name: "words",
      status: TASK_STATUS.TODO,
      assignee: personLink(userId),
      manager: managerId,
      blockedBy: [taskId],
    }),
  ],
  [
    "memberTools.update_task",
    ({ userId }, { taskId }) => ({ taskId, assignee: personLink(userId) }),
  ],
  ["memberTools.change_agent_queue", ({ agentId }) => ({ agentId, change: { change: "resume" } })],
  ["memberTools.update_agent", ({ agentId }) => ({ agentId, title: "words" })],
  [
    "memberTools.answer_ask",
    ({ itemId, askId }) => ({
      threadId: itemId,
      askId,
      answer: { reply: INBOX_REPLY.CHOSE, choices: ["Approve"] },
    }),
  ],
  ["memberTools.save_automation", ({ automationId }) => ({ automationId, name: "words" })],
  [
    "memberTools.save_message",
    ({ managerId, chatId }) => ({ agentId: managerId, messageId: chatId, saved: true }),
  ],
  [
    "memberTools.remind_message",
    ({ managerId, chatId }) => ({
      agentId: managerId,
      messageId: chatId,
      at: "2126-12-24T09:00:00.000Z",
    }),
  ],
  ["agentTools.update_agent", ({ agentId }) => ({ agentId, title: "words" })],
  ["agentTools.message_agent", ({ agentId }) => ({ agentId, text: "words", fromMessage: "none" })],
  [
    "agentTools.save_automation",
    ({ automationId }) => ({ automationId, name: "words", prompt: "words" }),
  ],
  [
    "agentTools.inbox_post",
    ({ userId }) => ({
      key: "words",
      title: "words",
      body: "words",
      to: `[@words](${personLink(userId)})`,
    }),
  ],
  [
    "agentTools.chat_send",
    ({ chatId }) => ({ text: "words", thread: chatId, intent: "quiet", fromMessage: "none" }),
  ],
  [
    "agentTools.look_at_picture",
    ({ closedTaskId, closedFileId }) => ({
      address: `${LINK_ORIGIN}/words/task/${closedTaskId}/files/${closedFileId}`,
    }),
  ],
  ["agentTools.draft_mcp_server", () => ({ name: "words", url: "https://words.test/mcp" })],
]);
