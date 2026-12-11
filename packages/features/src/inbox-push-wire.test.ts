import { describe, expect, it } from "vitest";
import { inboxPushOfRequest, inboxPushResponseOf, PUSH_KIND } from "./inbox-push-wire.js";

const APS = { alert: { title: "Which queue?" }, "mutable-content": 1, badge: 2 };

const DECIDE = {
  aps: { ...APS, category: "inbox-decide" },
  kind: "ask",
  itemId: "item-1",
  messageId: "message-1",
  agentId: "agent-1",
  taskId: "task-1",
  revision: 3,
  ask: "decide",
  options: ["Postgres outbox", "Redis"],
  recommended: ["Postgres outbox"],
};

const POST = {
  aps: { ...APS, category: "inbox-reply" },
  kind: "post",
  itemId: "item-2",
  messageId: "message-2",
  agentId: "agent-2",
  revision: 1,
};

const RUN_FAILED = {
  aps: { ...APS, category: "agent-run-failed" },
  kind: "run-failed",
  agentId: "agent-3",
  taskId: "task-3",
  turnId: "turn-3",
};

function pushed<Payload>(payload: Payload) {
  return { content: { data: null }, trigger: { type: "push", payload } };
}

const TAP = { actionId: "expo.modules.notifications.actions.DEFAULT" };

describe("inboxPushResponseOf", () => {
  it.each([
    {
      name: "a tap on an ask opens its card in Catch up",
      request: pushed(DECIDE),
      action: TAP,
      response: { route: "/inbox/catch-up?item=item-1" },
    },
    {
      name: "a decide's button sends the option at its place",
      request: pushed(DECIDE),
      action: { actionId: "1" },
      response: {
        route: "/inbox/item-1",
        press: { kind: "choose", itemId: "item-1", messageId: "message-1", option: "Redis" },
      },
    },
    {
      name: "a button past the options only opens the card in Catch up",
      request: pushed(DECIDE),
      action: { actionId: "2" },
      response: { route: "/inbox/catch-up?item=item-1" },
    },
    {
      name: "a reply typed in place sends its words, trimmed",
      request: pushed(POST),
      action: { actionId: "reply", text: "  Ship it.\n" },
      response: {
        route: "/inbox/item-2",
        press: { kind: "reply", itemId: "item-2", text: "Ship it." },
      },
    },
    {
      name: "a reply of nothing only opens the thread",
      request: pushed(POST),
      action: { actionId: "reply", text: "   " },
      response: { route: "/inbox/item-2" },
    },
    {
      name: "a failed run opens its agent's page",
      request: pushed(RUN_FAILED),
      action: TAP,
      response: { route: "/agents/agent-3" },
    },
    {
      name: "a reminder on a thread's message opens its thread",
      request: pushed({
        aps: APS,
        kind: PUSH_KIND.REMINDER,
        laterItemId: "later-1",
        itemId: "item-4",
        messageId: "message-4",
      }),
      action: TAP,
      response: { route: "/inbox/item-4" },
    },
    {
      name: "a reminder on a Manager chat message opens that message in its chat",
      request: pushed({
        aps: APS,
        kind: PUSH_KIND.REMINDER,
        laterItemId: "later-2",
        agentId: "agent-5",
        chatId: "chat-5",
      }),
      action: TAP,
      response: { route: "/agents/agent-5?message=chat-5" },
    },
    {
      name: "a settled thread's background push opens nothing",
      request: pushed({
        aps: { "content-available": 1, badge: 0 },
        kind: "settled",
        itemId: "item-1",
      }),
      action: TAP,
      response: undefined,
    },
    {
      name: "a payload that is not the service's opens nothing",
      request: pushed({ aps: APS, kind: "ask", itemId: "item-1" }),
      action: TAP,
      response: undefined,
    },
  ])("$name", ({ request, action, response }) => {
    expect(inboxPushResponseOf(inboxPushOfRequest(request), action)).toEqual(response);
  });
});
