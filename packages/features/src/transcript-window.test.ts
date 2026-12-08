import { MESSAGE_ROLE } from "@repo/wire";
import { describe, expect, it } from "vitest";
import { applyMessagesPage } from "./agent-wire.js";
import {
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

function partOf(messageId: string, text: string): TranscriptWindowPartRow {
  return {
    messageId,
    index: 0,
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
