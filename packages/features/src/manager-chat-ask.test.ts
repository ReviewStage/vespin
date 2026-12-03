import { describe, expect, it } from "vitest";
import { threadAboveGaps, threadSeededChat } from "./manager-chat-ask.js";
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

  // Note that a reader drawing no gaps would skip the replies between a newest page and those kept under it, with no cursor left to read them.
  it("draws a gapped thread's replies above its newest gap, read on from that gap", () => {
    const thread = {
      messages: [
        message("r-300", 300, "root"),
        message("r-201", 201, "root"),
        message("r-5", 5, "root"),
      ],
      gaps: [{ above: 201, below: 5 }],
    };

    const drawn = threadAboveGaps(thread);

    expect(drawn.messages.map((each) => each.id)).toEqual(["r-300", "r-201"]);
    expect(drawn.before).toBe(201);
  });
});
