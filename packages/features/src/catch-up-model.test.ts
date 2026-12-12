import { describe, expect, it } from "vitest";
import { catchUpNewFrom, catchUpTally } from "./catch-up-model.js";
import { INBOX_BOUNDS, INBOX_MESSAGE_AUTHOR, type InboxMessage } from "./inbox-wire.js";

const READER = "reader-1";

const said = (id: string, createdAt: number, userId?: string): InboxMessage =>
  userId === undefined
    ? { id, author: INBOX_MESSAGE_AUTHOR.AGENT, text: id, createdAt }
    : {
        id,
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        member: { userId, name: userId },
        text: id,
        createdAt,
      };

describe("catchUpNewFrom", () => {
  const thread = [said("asked", 10), said("mine", 30, READER), said("answered", 40)];

  it("marks the first message after the read mark that the reader did not write", () => {
    expect(catchUpNewFrom({ thread, unread: true, readThrough: 20 }, READER)).toBe("answered");
  });

  it("marks nothing on a thread already read", () => {
    expect(catchUpNewFrom({ thread, unread: false, readThrough: 20 }, READER)).toBeUndefined();
  });

  it("marks nothing where the first unread may lie in the messages left out before the newest", () => {
    const newest = Array.from({ length: INBOX_BOUNDS.MAX_MESSAGES_READ }, (_, at) =>
      said(`newest-${at}`, 100 + at),
    );

    const long = [said("opened", 0), ...newest];

    expect(catchUpNewFrom({ thread: long, unread: true, readThrough: 50 }, READER)).toBeUndefined();
  });
});

describe("catchUpTally", () => {
  it("counts what the member settled and passed over, in that order", () => {
    expect(catchUpTally({ done: 2, skipped: 8 })).toBe("2 done · 8 skipped.");
  });

  it("says nothing when the member neither settled nor skipped anything", () => {
    expect(catchUpTally({ done: 0, skipped: 0 })).toBeUndefined();
  });
});
