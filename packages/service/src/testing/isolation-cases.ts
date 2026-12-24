import type { TestTenant } from "@repo/database/testing";
import { AUTOMATION_ACTION, AUTOMATION_TRIGGER } from "@repo/features/automation-wire";
import { THREAD_KEY } from "@repo/features/messages-live";
import type { WireValue } from "@repo/wire";

const KEY = "0f0e0d0c-0b0a-4908-8706-050403020104";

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
]);
