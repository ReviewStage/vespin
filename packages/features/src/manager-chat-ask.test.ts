import { describe, expect, it } from "vitest";
import { threadSeededChat } from "./manager-chat-ask.js";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "./manager-chat-live.js";

function message(id: string, seq: number, threadRoot: string | null, text = id) {
  return {
    id,
    seq,
    clientKey: "",
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Release manager",
    text,
    attachments: [],
    threadRoot,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: seq,
    editedAt: null,
  } satisfies ManagerChatLiveMessage;
}

describe("threadSeededChat", () => {
  // Note that a thread whose root stands below the chat's newest page is drawn from its own read, so the chat must hold its root and replies once each, newest first, or the thread draws a reply twice or out of order.
  it("lays an old thread's root and replies into the chat once each, newest first", () => {
    const page = {
      messages: [message("newest", 90, null), message("reply-2", 80, "root", "edited")],
      before: 70,
    };

    const thread = {
      root: message("root", 3, null),
      messages: [message("reply-2", 80, "root"), message("reply-1", 4, "root")],
    };

    const seeded = threadSeededChat(page, thread);

    expect(seeded.messages.map((each) => each.id)).toEqual([
      "newest",
      "reply-2",
      "reply-1",
      "root",
    ]);

    expect(seeded.messages[1]?.text).toBe("edited");
    expect(seeded.before).toBe(70);
  });
});
