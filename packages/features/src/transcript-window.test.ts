import { MESSAGE_ROLE } from "@repo/wire";
import { describe, expect, it } from "vitest";
import {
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
  it("answers the message it built for rows that did not move, and builds anew the one whose part grew", () => {
    const windowMessagesOf = keptWindowMessages();
    const settled = rowOf("settled", 1);
    const streaming = rowOf("streaming", 2);
    const settledPart = partOf("settled", "Done.");

    const [settledBefore, streamingBefore] = windowMessagesOf(
      [streaming, settled],
      [settledPart, partOf("streaming", "Read")],
    );

    const [settledAfter, streamingAfter] = windowMessagesOf(
      [streaming, settled],
      [settledPart, partOf("streaming", "Reading the file")],
    );

    expect(settledAfter).toBe(settledBefore);
    expect(streamingAfter).not.toBe(streamingBefore);
    expect(streamingAfter?.parts).toEqual([{ type: "text", text: "Reading the file" }]);
  });
});
