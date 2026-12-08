import assert from "node:assert/strict";
import { type AgentTranscriptMessage, applyMessagesPage } from "@repo/features/agent-wire";
import { MESSAGE_ROLE } from "@repo/wire";
import { it } from "vitest";
import { withNewestPage } from "./kept-log.js";

function message(id: number, seq = id): AgentTranscriptMessage {
  return { id: `message-${id}`, seq, role: MESSAGE_ROLE.ASSISTANT, parts: [] };
}

function messages(from: number, to: number): readonly AgentTranscriptMessage[] {
  return Array.from({ length: to - from + 1 }, (_, at) => message(from + at));
}

it("a held row the newest page carries at a later seq keeps every older held row below the page", () => {
  const held = { rows: messages(9, 60), before: "9" };
  const page = { rows: [...messages(13, 61), message(10, 62)], before: "13" };

  const laid = withNewestPage(held, page, {
    apply: applyMessagesPage,
    dropsNewer: true,
    drawsGaps: false,
  });

  assert.deepEqual(
    laid.rows.map((row) => row.id),
    ["message-9", "message-11", "message-12", ...page.rows.map((row) => row.id)],
  );
  assert.equal(laid.before, "9");
});
