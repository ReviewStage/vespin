import { describe, expect, it } from "vitest";
import { inboxThreadShort } from "./inbox-live.js";
import { INBOX_BOUNDS, INBOX_MESSAGE_AUTHOR, type InboxMessage } from "./inbox-wire.js";

function message(id: string): InboxMessage {
  return {
    id,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text: id,
    createdAt: 1,
  };
}

describe("inboxThreadShort", () => {
  it("flags a held thread with more messages than the server reports, such as after a withdrawn answer", () => {
    const held = { thread: [message("ask"), message("withdrawn-answer")] };

    expect(inboxThreadShort(held, 1)).toBe(true);
    expect(inboxThreadShort(held, 2)).toBe(false);
    expect(inboxThreadShort(held, 3)).toBe(true);
  });

  it("does not flag a thread that already holds older pages up to the server count", () => {
    const paged = Array.from({ length: INBOX_BOUNDS.MAX_MESSAGES_READ + 5 }, (_, at) =>
      message(`m-${at}`),
    );

    expect(inboxThreadShort({ thread: paged }, INBOX_BOUNDS.MAX_MESSAGES_READ + 10)).toBe(false);
  });
});
