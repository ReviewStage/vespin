import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Agent } from "@repo/database/models/agent-store";
import { DUE_CHECK_KIND } from "@repo/database/models/due-checks";
import { storeWriter } from "@repo/database/models/writer";
import { INBOX_ASK, SETUP_CARD } from "@repo/features/inbox-wire";
import { Clock, Duration, Effect } from "effect";
import { AGENT_CALLER, type AgentCall } from "../agents/agent-tools.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import type { OverdueItem } from "../due-checks/due-check-handler.js";
import { DUE_CHECK_HANDLERS } from "../due-checks/due-check-handlers.js";
import { INBOX_UNDO_WINDOW } from "../inbox/undo-window.js";
import { fakeAgentSessions, type openTask } from "./agents-app-support.js";

export const closeNotices = DUE_CHECK_HANDLERS[DUE_CHECK_KIND.INBOX_CLOSE_NOTICE];

export const dueCloseNotice = (itemId: string) =>
  Effect.gen(function* () {
    const at = (yield* Clock.currentTimeMillis) + Duration.toMillis(INBOX_UNDO_WINDOW);

    const overdue: readonly OverdueItem[] = yield* closeNotices.overdue(at, 0, 1_000);

    return overdue.find(({ id }) => id === itemId);
  });

export const undoWindowPassed = (
  { run }: Pick<Effect.Success<ReturnType<typeof openTask>>, "run">,
  itemId: string,
) =>
  Effect.gen(function* () {
    const due = yield* run(dueCloseNotice(itemId));
    assert.ok(due, "the resolved item holds no notice for its agent");

    return yield* run(closeNotices.handle(due.id, due.dueAt));
  });

export const APP_ICON_ASK = {
  key: "a1b2c3d4",
  title: "App icon: sign off?",
  body: "Here's the icon for sign-off.",
  ask: {
    type: INBOX_ASK.DECIDE,
    options: [{ label: "Approve the icon" }, { label: "Request changes" }],
  },
} as const;

export const CONNECT_GMAIL = {
  key: "connect-gmail",
  title: "Connect Gmail",
  body: "Connect Gmail so I can watch your inbox.",
  ask: { type: INBOX_ASK.SETUP, card: SETUP_CARD.CONNECT, key: "gmail", title: "Connect Gmail" },
  needsReply: false,
} as const;

export function managerCall(manager: Agent): AgentCall {
  const agentSessions = fakeAgentSessions().agentSessions("deployment");

  return {
    caller: { kind: AGENT_CALLER.AGENT, agent: manager },
    agentSessions,
    agentSessionsAs: () => agentSessions,
    writer: storeWriter({ tools: CODER_TOOL_SET }),
    clientKey: randomUUID(),
  };
}
