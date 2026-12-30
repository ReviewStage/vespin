import { expect, test } from "vitest";
import { iosAppRouteOfAddress } from "./ios-app-links.js";
import { LINK_DESTINATION, linkOf } from "./link-grammar.js";
import { messageCardLink, messageCardSource } from "./message-card-model.js";
import { MESSAGE_PREVIEW_SOURCE } from "./message-preview-wire.js";

const LINKED = { agentId: "agent-1", messageId: "message-1" };
const CHAT = { sourceKind: MESSAGE_PREVIEW_SOURCE.CHAT, sourceName: "Release" };
const THREAD = { sourceKind: MESSAGE_PREVIEW_SOURCE.THREAD, sourceName: "Merge it?" };

test("a card names where its message is, as a chip once the preview says enough", () => {
  expect(messageCardSource(LINKED, CHAT)).toEqual({ words: "Chat with Release", chip: undefined });
  expect(messageCardSource(LINKED, { ...CHAT, agentName: "Release" })).toEqual({
    words: "Chat with",
    chip: { place: { kind: LINK_DESTINATION.AGENT, agentId: "agent-1" }, label: "Release" },
  });
  expect(messageCardSource(LINKED, THREAD)).toEqual({
    words: "Thread: Merge it?",
    chip: undefined,
  });
  expect(messageCardSource(LINKED, { ...THREAD, agentName: "Release", itemId: "item-1" })).toEqual({
    words: "",
    chip: {
      place: { kind: LINK_DESTINATION.INBOX_ITEM, agentId: "agent-1", itemId: "item-1" },
      label: "Merge it?",
    },
  });
});

test("a card opens its thread at the message where an Inbox thread holds it, and its agent's page at the message elsewhere", () => {
  const said = "5d0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";

  const routeOf = (messageId: string, itemId: string | undefined, taskId?: string) => {
    const linked = { agentId: "agent-1", messageId };
    const task = taskId === undefined ? undefined : { taskId };
    const target = linkOf({ kind: LINK_DESTINATION.MESSAGE, ...task, ...linked }, "stage");
    const preview = itemId === undefined ? {} : { itemId };

    return iosAppRouteOfAddress(messageCardLink(target, linked, preview), undefined);
  };

  expect(routeOf(said, "item-1")).toBe(`/inbox/item-1?message=${said}`);
  expect(routeOf(said, undefined)).toBe(`/agents/agent-1?message=${said}`);
  expect(routeOf("d0c5a1b2", "item-1")).toBe("/agents/agent-1?message=d0c5a1b2");
  expect(routeOf("d0c5a1b2", undefined, "task-1")).toBe("/agents/agent-1?message=d0c5a1b2");
});
