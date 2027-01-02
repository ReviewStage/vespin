import { LATER_SUBJECT, type LaterRow } from "@repo/wire/later";
import { describe, expect, it } from "vitest";
import {
  agentMessageOfRoute,
  CHAT_ASK_FOCUS,
  chatAskPlaceOf,
  chatAskRoute,
  chatMessageThreadRoute,
  heldCatchUpRoute,
  heldRouteOnTab,
  inboxItemOfRoute,
  inboxThreadHref,
  replyThreadRootOf,
} from "./ios-chat-ask-route.js";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "./manager-chat-live.js";
import type { ManagerThreadView } from "./manager-threads-live.js";

const chat = { agentId: "manager-1", message: "ask-1", root: "root-1", placed: true };

describe("inboxThreadHref", () => {
  it("opens a placed Manager chat ask straight at its thread, naming the item it opened", () => {
    expect(inboxThreadHref("item-1", chat)).toEqual({
      pathname: "/agents/[id]/thread/[root]",
      params: { id: "manager-1", root: "root-1", message: "ask-1", opened: "item-1" },
    });
  });

  it("roots a Manager chat ask at its own message when no thread holds it", () => {
    expect(inboxThreadHref("item-1", { ...chat, root: undefined }).params).toEqual({
      id: "manager-1",
      root: "ask-1",
      message: "ask-1",
      opened: "item-1",
    });
  });

  it("opens the inbox thread page for an item that is not a Manager chat ask", () => {
    expect(inboxThreadHref("item/1", undefined)).toEqual({
      pathname: "/inbox/item%2F1",
      params: { stays: "page" },
    });
  });

  it("opens the inbox thread page while a Manager chat ask is still being placed", () => {
    expect(inboxThreadHref("item-1", { ...chat, placed: false }).pathname).toBe("/inbox/item-1");
  });
});

describe("chatAskRoute", () => {
  it("routes a placed Manager chat ask straight to its thread, focused and naming the item", () => {
    expect(chatAskRoute("item-1", chat, CHAT_ASK_FOCUS.ASK)).toBe(
      "/agents/manager-1/thread/root-1?ask=ask-1&opened=item-1",
    );
  });

  it("roots the thread at the ask itself when no thread holds it", () => {
    expect(chatAskRoute("item-1", { ...chat, root: undefined }, CHAT_ASK_FOCUS.MESSAGE)).toBe(
      "/agents/manager-1/thread/ask-1?message=ask-1&opened=item-1",
    );
  });

  it("leaves an ask still being placed, or no ask, to the inbox thread page", () => {
    expect(chatAskRoute("item-1", { ...chat, placed: false }, CHAT_ASK_FOCUS.ASK)).toBeUndefined();
    expect(chatAskRoute("item-1", undefined, CHAT_ASK_FOCUS.ASK)).toBeUndefined();
  });
});

describe("chatAskPlaceOf", () => {
  const unsought = { root: undefined, settled: false };

  it("places an ask whose thread is held", () => {
    expect(chatAskPlaceOf("manager-1", "ask-1", "root-1", unsought)).toEqual(chat);
  });

  it("waits on an ask whose thread is neither held nor read yet", () => {
    expect(chatAskPlaceOf("manager-1", "ask-1", undefined, unsought).placed).toBe(false);
  });

  it("places an ask once its thread was read, rooted where the read says", () => {
    expect(
      chatAskPlaceOf("manager-1", "ask-1", undefined, { root: "root-2", settled: true }),
    ).toEqual({ ...chat, root: "root-2" });
  });

  it("places an ask at itself once its read settled without a root", () => {
    expect(
      chatAskPlaceOf("manager-1", "ask-1", undefined, { root: undefined, settled: true }),
    ).toEqual({ ...chat, root: undefined });
  });
});

describe("inboxItemOfRoute", () => {
  it("names the item an inbox thread route opens", () => {
    expect(inboxItemOfRoute("/inbox/item%2F1")).toBe("item/1");
    expect(inboxItemOfRoute("/inbox/item-1?message=m-1")).toBe("item-1");
  });

  it("names no item for the Inbox, Catch Up, or another tab's route", () => {
    expect(inboxItemOfRoute("/inbox")).toBeUndefined();
    expect(inboxItemOfRoute("/inbox/catch-up?item=item-1")).toBeUndefined();
    expect(inboxItemOfRoute("/agents/manager-1")).toBeUndefined();
  });
});

describe("heldRouteOnTab", () => {
  it("keeps a resolved Manager thread on the tab the Inbox route was placed on", () => {
    expect(
      heldRouteOnTab("/(tasks)/inbox/item-1", "/agents/manager-1/thread/root-1?message=ask-1"),
    ).toBe("/(tasks)/agents/manager-1/thread/root-1?message=ask-1");
  });

  it("places a resolved Manager thread on its own tab when the Inbox route named none", () => {
    expect(heldRouteOnTab("/inbox/item-1", "/agents/manager-1/thread/root-1")).toBe(
      "/(agents)/agents/manager-1/thread/root-1",
    );
  });

  it("keeps a resolved message thread on the tab the agent message route was placed on", () => {
    expect(
      heldRouteOnTab(
        "/(tasks)/agents/manager-1?message=reply-1",
        "/agents/manager-1/thread/root-1?message=reply-1",
      ),
    ).toBe("/(tasks)/agents/manager-1/thread/root-1?message=reply-1");
  });
});

function chatMessage(
  id: string,
  seq: number,
  fields: Partial<ManagerChatLiveMessage> = {},
): ManagerChatLiveMessage {
  return {
    id,
    seq,
    clientKey: `key-${id}`,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Release manager",
    text: "",
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: 1_000 + seq,
    editedAt: null,
    ...fields,
  };
}

function threadView(
  agentId: string,
  root: ManagerChatLiveMessage,
  replies: readonly ManagerChatLiveMessage[],
): ManagerThreadView {
  return {
    agentId,
    rootId: root.id,
    rootSeq: root.seq,
    latestSeq: replies.at(-1)?.seq ?? root.seq,
    replyCount: replies.length,
    managerTitle: null,
    managerFace: null,
    lastActivityAt: replies.at(-1)?.createdAt ?? root.createdAt,
    unread: false,
    readThrough: null,
    markedUnread: false,
    remindAt: null,
    remindThrough: null,
    root: { ...root, agentId },
    replies: replies.map((reply) => ({ ...reply, agentId })),
    askedEarlier: [],
  };
}

function laterMessageRow(
  agentId: string,
  chatId: string,
  threadRoot: string | null,
): Pick<LaterRow, "subject"> {
  return {
    subject: {
      kind: LATER_SUBJECT.MESSAGE,
      messageId: chatId,
      agentId,
      chatId,
      threadRoot,
      itemId: null,
      taskId: null,
      title: null,
      authorUserId: null,
      authorName: null,
      preview: "",
      sentAt: 1_000,
    },
  };
}

describe("agentMessageOfRoute", () => {
  it("reads the agent and message from an agent message route", () => {
    expect(agentMessageOfRoute("/agents/manager-1?message=reply-1")).toEqual({
      agentId: "manager-1",
      messageId: "reply-1",
    });
    expect(agentMessageOfRoute("/agents/manager%2F1?foo=1&message=reply%2F1#top")).toEqual({
      agentId: "manager/1",
      messageId: "reply/1",
    });
  });

  it("ignores agent routes without a message, thread routes, and other tabs", () => {
    expect(agentMessageOfRoute("/agents/manager-1")).toBeUndefined();
    expect(agentMessageOfRoute("/agents/manager-1?message=")).toBeUndefined();
    expect(agentMessageOfRoute("/agents/manager-1/thread/root-1?message=reply-1")).toBeUndefined();
    expect(agentMessageOfRoute("/inbox/item-1?message=reply-1")).toBeUndefined();
    expect(agentMessageOfRoute("/agents/?message=reply-1")).toBeUndefined();
  });
});

describe("replyThreadRootOf", () => {
  const root = chatMessage("root-1", 1, {
    thread: { count: 2, lastAt: 2_000, repliers: [], asked: ["ask-reply-1"] },
  });

  const reply = chatMessage("reply-1", 2, { threadRoot: "root-1" });

  it("finds a reply's thread root from held chat messages and asked-in-thread summaries", () => {
    expect(replyThreadRootOf({ chat: [root, reply] }, "manager-1", "reply-1")).toBe("root-1");
    expect(replyThreadRootOf({ chat: [root] }, "manager-1", "ask-reply-1")).toBe("root-1");
  });

  it("returns undefined for a top-level chat message even when it starts a thread", () => {
    expect(
      replyThreadRootOf(
        {
          chat: [root, reply],
          threads: [threadView("manager-1", root, [reply])],
          soughtRoot: "root-1",
        },
        "manager-1",
        "root-1",
      ),
    ).toBeUndefined();
  });

  it("finds a reply's thread root from held manager threads, loaded thread reads, sought root, or Later rows", () => {
    expect(
      replyThreadRootOf(
        { threads: [threadView("manager-1", root, [reply])] },
        "manager-1",
        "reply-1",
      ),
    ).toBe("root-1");

    expect(
      replyThreadRootOf({ threadReads: [{ root, messages: [reply] }] }, "manager-1", "reply-1"),
    ).toBe("root-1");

    expect(replyThreadRootOf({ soughtRoot: "root-1" }, "manager-1", "reply-1")).toBe("root-1");
    expect(replyThreadRootOf({ soughtRoot: "root-1" }, "manager-1", "root-1")).toBeUndefined();

    expect(
      replyThreadRootOf(
        { later: [laterMessageRow("manager-1", "reply-1", "root-1")] },
        "manager-1",
        "reply-1",
      ),
    ).toBe("root-1");

    expect(
      replyThreadRootOf(
        { later: [laterMessageRow("manager-1", "root-1", null)] },
        "manager-1",
        "root-1",
      ),
    ).toBeUndefined();
  });

  it("returns undefined when the message is not held in any local cache", () => {
    expect(replyThreadRootOf({}, "manager-1", "uncached-reply")).toBeUndefined();
  });
});

describe("chatMessageThreadRoute", () => {
  it("routes a thread reply straight to its Manager thread with the message focused", () => {
    expect(chatMessageThreadRoute("manager-1", "reply-1", "root-1")).toBe(
      "/agents/manager-1/thread/root-1?message=reply-1",
    );
  });

  it("leaves a top-level or uncached message on its agent message route", () => {
    expect(chatMessageThreadRoute("manager-1", "root-1", "root-1")).toBeUndefined();
    expect(chatMessageThreadRoute("manager-1", "uncached-1", undefined)).toBeUndefined();
  });
});

describe("heldCatchUpRoute", () => {
  it("opens Catch up only for an ask the phone holds, else the ask's own thread", () => {
    const route = "/inbox/catch-up?item=item-1";

    expect(heldCatchUpRoute(route, () => true)).toBe(route);
    expect(heldCatchUpRoute(route, () => false)).toBe("/inbox/item-1");
    expect(heldCatchUpRoute("/inbox/catch-up", () => false)).toBeUndefined();
  });
});
