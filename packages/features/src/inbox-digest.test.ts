/**
 * inbox-digest.test.ts -- a write drawn over a thread's row, which carries a digest of its thread rather than the thread: what the row then says it still asks, and its latest words; and the thread a row's screen draws from it and the messages kept.
 */

import { describe, expect, it } from "vitest";
import { inboxRowDrawn, inboxRowOf, inboxThreadOfRow } from "./inbox-digest.js";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
  type InboxMessage,
} from "./inbox-wire.js";
import { answeredNow } from "./inbox-writes.js";

const OLDER_ASK = "0b6e2f1a-3c4d-4e5f-8a9b-1c2d3e4f5a60";
const LATEST_ASK = "1c7f3a2b-4d5e-4f60-9b0c-2d3e4f5a6b71";

/** An agent's message at `at`, asking which way to go where `asks` names its id. */
function message(id: string, at: number, asks = false): InboxMessage {
  return {
    id,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text: `Said at ${at}`,
    ...(asks
      ? {
          ask: {
            type: INBOX_ASK.DECIDE,
            status: INBOX_ASK_STATUS.OPEN,
            options: [{ label: "Left" }, { label: "Right" }],
          },
        }
      : undefined),
    createdAt: at,
  };
}

describe("inboxRowDrawn", () => {
  it("keeps an older ask still open, from beyond the row's tail, once the reader answers the latest", () => {
    // Note that the older ask stands seven messages back, past the six the row's tail keeps.
    const thread = [
      message(OLDER_ASK, 1, true),
      ...[2, 3, 4, 5, 6, 7].map((at) => message(`said-${at}`, at)),
      message(LATEST_ASK, 8, true),
    ];

    const item: InboxItem = {
      id: "item-1",
      agentId: "agent-1",
      key: "route",
      revision: 1,
      version: INBOX_WIRE_VERSION,
      title: "Which way?",
      needsReply: true,
      status: INBOX_STATUS.OPEN,
      thread,
      postedAt: 1,
      updatedAt: 8,
    };

    const drawn = inboxRowDrawn(inboxRowOf(item), (whole) =>
      answeredNow(
        whole,
        {
          key: "reply-1",
          text: "Right",
          answers: { ask: LATEST_ASK, reply: INBOX_REPLY.ANSWERED, choices: ["Right"] },
        },
        { userId: "user-dana", name: "Dana" },
        9,
      ),
    );

    expect({
      openAsks: drawn?.digest.openAsks.map((each) => each.id),
      latest: drawn?.digest.tail.at(-1)?.id,
      allMember: drawn?.digest.allMember,
    }).toEqual({ openAsks: [OLDER_ASK], latest: "reply-1", allMember: false });
  });
});

describe("inboxRowDrawn over a row whose thread it does not carry whole", () => {
  /** A thread of `messages`, read and open, as its row is kept. */
  function rowOf(messages: readonly InboxMessage[]) {
    return inboxRowOf({
      id: "item-2",
      agentId: "agent-1",
      key: "route",
      revision: 1,
      version: INBOX_WIRE_VERSION,
      title: "Which way?",
      needsReply: false,
      status: INBOX_STATUS.OPEN,
      thread: messages,
      postedAt: 1,
      updatedAt: 9,
    });
  }

  it("keeps the ask its latest message answers, from beyond the tail, through a change that writes no message", () => {
    const answer: InboxMessage = {
      id: "reply-1",
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      text: "Right",
      answers: { ask: OLDER_ASK, reply: INBOX_REPLY.ANSWERED, choices: ["Right"] },
      createdAt: 9,
    };

    const asked: InboxMessage = {
      ...message(OLDER_ASK, 1),
      ask: {
        type: INBOX_ASK.DECIDE,
        status: INBOX_ASK_STATUS.ANSWERED,
        options: [{ label: "Left" }, { label: "Right" }],
      },
    };

    // Note that the answered ask stands eight messages back, past the six the row's tail keeps, and is no longer open.
    const thread = [asked, ...[2, 3, 4, 5, 6, 7, 8].map((at) => message(`said-${at}`, at)), answer];

    const drawn = inboxRowDrawn(rowOf(thread), (whole) => ({ ...whole, unread: true }));

    expect(drawn?.digest.answeredAsk?.type).toBe(INBOX_ASK.DECIDE);
  });

  it("keeps two messages written at one instant in the order of their ids, whichever of them asks", () => {
    const first = message("a-said", 5);
    const asking = message("b-asks", 5, true);

    const drawn = inboxRowDrawn(rowOf([first, asking]), (whole) => ({ ...whole, unread: true }));

    expect(drawn?.digest.tail.map((each) => each.id)).toEqual(["a-said", "b-asks"]);
  });
});

describe("inboxThreadOfRow", () => {
  it("lays in each message the row carries that the thread drawn so far lacks, once, the drawn one standing under its id", () => {
    const thread = [1, 2, 3, 4, 5, 6, 7, 8].map((at) => message(`said-${at}`, at));

    const { digest } = inboxRowOf({
      id: "item-1",
      agentId: "agent-1",
      key: "route",
      revision: 1,
      version: INBOX_WIRE_VERSION,
      title: "Which way?",
      needsReply: false,
      status: INBOX_STATUS.OPEN,
      thread,
      postedAt: 1,
      updatedAt: 8,
    });

    // Note that the thread drawn so far holds the seventh as a send draws it, with its photo's words, and lacks the eighth, which the row carries.
    const sent = { ...message("said-7", 7), text: "Sent with a photo" };
    const drawn = inboxThreadOfRow(digest, [sent]);

    expect(drawn.map((each) => [each.id, each.text])).toEqual([
      ["said-3", "Said at 3"],
      ["said-4", "Said at 4"],
      ["said-5", "Said at 5"],
      ["said-6", "Said at 6"],
      ["said-7", "Sent with a photo"],
      ["said-8", "Said at 8"],
    ]);
  });

  it("lays in no message the row still carries under the key it was sent with, once the thread drawn holds it saved under its own id", () => {
    const { digest } = inboxRowOf({
      id: "item-1",
      agentId: "agent-1",
      key: "route",
      revision: 1,
      version: INBOX_WIRE_VERSION,
      title: "Which way?",
      needsReply: false,
      status: INBOX_STATUS.OPEN,
      thread: [message("said-1", 1), { ...message("send-key", 2), text: "Left" }],
      postedAt: 1,
      updatedAt: 2,
    });

    const saved = { ...message("saved-id", 2), text: "Left", clientKey: "send-key" };

    expect(inboxThreadOfRow(digest, [message("said-1", 1), saved]).map(({ id }) => id)).toEqual([
      "said-1",
      "saved-id",
    ]);
  });
});
