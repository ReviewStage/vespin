import { MESSAGE_ROLE } from "@repo/wire";
import { describe, expect, it } from "vitest";
import { applyMessagesPage } from "./agent-wire.js";
import {
  heldReplies,
  joinedWindowRows,
  keptWindowMessages,
  type TranscriptWindowPartRow,
  type TranscriptWindowRow,
} from "./transcript-window.js";

function rowOf(id: string, seq: number): TranscriptWindowRow {
  return {
    id,
    seq,
    clientId: id,
    role: MESSAGE_ROLE.ASSISTANT,
    partCount: 1,
    metadata: null,
    placedAt: seq,
    finishedAt: null,
    sender: null,
    senderName: null,
    senderModel: null,
    memberId: null,
    memberName: null,
    agentId: null,
    agentTaskId: null,
    journalId: null,
    afterStep: null,
    turnStartedAt: null,
    turnStatus: null,
    turnModel: null,
    turnEffort: null,
    turnUsage: null,
    turnFailure: null,
    turnFastRefused: null,
  };
}

function partOf(messageId: string, text: string, index = 0): TranscriptWindowPartRow {
  return {
    messageId,
    index,
    part: { type: "text", text },
    cutField: null,
    bytes: null,
    head: null,
    tail: null,
  };
}

describe("keptWindowMessages", () => {
  it("answers the message it built for rows a delta left alone, and builds anew the one whose part grew", () => {
    const windowMessagesOf = keptWindowMessages();

    const held = {
      window: [rowOf("streaming", 2), rowOf("settled", 1)],
      windowParts: [partOf("settled", "Done."), partOf("streaming", "Read")],
    };

    const delta = { window: [], windowParts: [partOf("streaming", "Reading the file")] };
    const [settledBefore, streamingBefore] = windowMessagesOf(held.window, held.windowParts);
    const joined = joinedWindowRows(held, delta);
    const [settledAfter, streamingAfter] = windowMessagesOf(joined.window, joined.windowParts);

    expect(settledAfter).toBe(settledBefore);
    expect(streamingAfter).not.toBe(streamingBefore);
    expect(streamingAfter?.parts).toEqual([{ type: "text", text: "Reading the file" }]);
  });
});

describe("windowMessagesOf's messages joined as a page", () => {
  it("move a reply the live window saw complete behind a later line to its new place", () => {
    const windowMessagesOf = keptWindowMessages();

    const held = windowMessagesOf(
      [rowOf("reply", 1), rowOf("line", 2)],
      [partOf("reply", "Working"), partOf("line", "A line")],
    );

    const completed = windowMessagesOf(
      [rowOf("line", 2), rowOf("reply", 3)],
      [partOf("reply", "Done"), partOf("line", "A line")],
    ).filter((message) => message.id === "reply");

    expect(applyMessagesPage(held, completed).map((message) => message.id)).toEqual([
      "line",
      "reply",
    ]);
  });
});

describe("heldReplies", () => {
  const reply = (partCount: number, places = partCount) => ({
    ...rowOf("reply", 2),
    partCount,
    places,
  });

  const parts = (...texts: readonly string[]) =>
    texts.map((text, index) => partOf("reply", text, index));

  const opened = () => {
    const replies = heldReplies();
    replies.completed(
      { window: [reply(2)], windowParts: parts("One.", "Two.") },
      { past: false, snapshot: "5:5:" },
    );

    return replies;
  };

  it("names a reply only while its parts number what its row counts, hidden ones included", () => {
    const answers = [
      { window: [reply(2)], windowParts: parts("One."), snapshot: "5:5:" },
      { window: [reply(2, 3)], windowParts: parts("One.", "Two."), snapshot: "5:5:" },
      { window: [{ ...rowOf("reply", 2) }], windowParts: parts("One."), snapshot: "5:5:" },
      { window: [reply(1)], windowParts: parts("One."), snapshot: undefined },
    ];

    expect(opened().name()).toBe("reply:5:5:");

    for (const { snapshot, ...rows } of answers) {
      const replies = heldReplies();
      expect(replies.name()).toBe("none");
      replies.completed(rows, { past: false, snapshot });
      expect(replies.name()).toBe("none");
    }
  });

  it("completes the reply it named before it follows a newer one", () => {
    const replies = opened();
    const newer = { ...rowOf("newer", 3), places: 1 };

    const { windowParts } = replies.completed(
      {
        window: [newer, reply(3)],
        windowParts: [partOf("newer", "Hi."), partOf("reply", "Three.", 2)],
      },
      { past: true, snapshot: "8:8:" },
    );

    expect(windowParts.filter(({ messageId }) => messageId === "reply")).toEqual(
      parts("One.", "Two.", "Three."),
    );
    expect(replies.name()).toBe("newer:8:8:");
  });

  it("names nothing after a part its row does not count yet, or an answer that starts over", () => {
    const ahead = opened();
    ahead.completed(
      { window: [], windowParts: [partOf("reply", "Three.", 2)] },
      { past: true, snapshot: "8:8:" },
    );
    expect(ahead.name()).toBe("none");

    const rewound = opened();
    rewound.completed({ window: [], windowParts: [] }, { past: false, snapshot: "8:8:" });
    expect(rewound.name()).toBe("none");
  });
});
