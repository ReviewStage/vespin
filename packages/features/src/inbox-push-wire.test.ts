import { describe, expect, it } from "vitest";
import {
  INBOX_PUSH_ACTION,
  INBOX_PUSH_PRESS,
  inboxPushOfRequest,
  inboxPushResponseOf,
  PUSH_CATEGORY,
  PUSH_KIND,
} from "./inbox-push-wire.js";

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
  aps: { ...APS, category: PUSH_CATEGORY.POST },
  kind: "post",
  itemId: "item-2",
  messageId: "message-2",
  agentId: "agent-2",
  revision: 1,
};

const THREAD_REMINDER = {
  aps: { ...APS, category: PUSH_CATEGORY.REMINDER },
  kind: PUSH_KIND.REMINDER,
  laterItemId: "later-1",
  itemId: "item-4",
  messageId: "message-4",
};

const CHAT_REMINDER = {
  aps: { ...APS, category: PUSH_CATEGORY.REMINDER },
  kind: PUSH_KIND.REMINDER,
  laterItemId: "later-2",
  agentId: "agent-5",
  chatId: "chat-5",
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
      name: "a tap on an ask in a Manager chat's thread opens that thread at the ask",
      request: pushed({ ...DECIDE, chatId: "chat-1", threadRoot: "root-1" }),
      action: TAP,
      response: { route: "/agents/agent-1/thread/root-1?message=chat-1&opened=item-1" },
    },
    {
      name: "a tap on an ask at a Manager chat's top opens the thread it starts",
      request: pushed({ ...DECIDE, chatId: "chat-1" }),
      action: TAP,
      response: { route: "/agents/agent-1/thread/chat-1?message=chat-1&opened=item-1" },
    },
    {
      name: "a Manager's reply in a thread opens that thread at the reply",
      request: pushed({ ...RUN_FAILED, chatId: "chat-3", threadRoot: "root-3" }),
      action: TAP,
      response: { route: "/agents/agent-3/thread/root-3?message=chat-3" },
    },
    {
      name: "a reminder on a chat thread's reply opens that thread at the reply",
      request: pushed({ ...CHAT_REMINDER, threadRoot: "root-5" }),
      action: TAP,
      response: { route: "/agents/agent-5/thread/root-5?message=chat-5" },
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
      name: "a button on a Manager chat's ask opens the item, which sends the option",
      request: pushed({ ...DECIDE, chatId: "chat-1", threadRoot: "root-1" }),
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
      name: "Mark done on a post closes the thread without opening it",
      request: pushed(POST),
      action: { actionId: INBOX_PUSH_ACTION.MARK_DONE },
      response: {
        press: { kind: INBOX_PUSH_PRESS.MARK_DONE, itemId: "item-2", revision: 1 },
      },
    },
    {
      name: "Mark done on an open ask is ignored and opens the card in Catch up",
      request: pushed(DECIDE),
      action: { actionId: INBOX_PUSH_ACTION.MARK_DONE },
      response: { route: "/inbox/catch-up?item=item-1" },
    },
    {
      name: "a failed run opens its agent's page",
      request: pushed(RUN_FAILED),
      action: TAP,
      response: { route: "/agents/agent-3" },
    },
    {
      name: "a Manager's message opens at that message in its chat",
      request: pushed({ ...RUN_FAILED, chatId: "chat-3" }),
      action: TAP,
      response: { route: "/agents/agent-3?message=chat-3" },
    },
    {
      name: "a reminder on a thread's message opens that message in its thread",
      request: pushed(THREAD_REMINDER),
      action: TAP,
      response: { route: "/inbox/item-4?message=message-4" },
    },
    {
      name: "a reminder on a Manager chat message opens that message in its chat",
      request: pushed(CHAT_REMINDER),
      action: TAP,
      response: { route: "/agents/agent-5?message=chat-5" },
    },
    {
      name: "Snooze 1h on a thread reminder snoozes it without opening the thread",
      request: pushed(THREAD_REMINDER),
      action: { actionId: INBOX_PUSH_ACTION.REMINDER_SNOOZE_1H },
      response: {
        press: { kind: INBOX_PUSH_PRESS.REMINDER_SNOOZE_1H, laterItemId: "later-1" },
      },
    },
    {
      name: "Done on a chat reminder completes it without opening the chat",
      request: pushed(CHAT_REMINDER),
      action: { actionId: INBOX_PUSH_ACTION.REMINDER_DONE },
      response: {
        press: { kind: INBOX_PUSH_PRESS.REMINDER_DONE, laterItemId: "later-2" },
      },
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
