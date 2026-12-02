import assert from "node:assert/strict";
import { MESSAGE_CHANNEL, MESSAGE_ROLE } from "@repo/wire";
import { test } from "vitest";
import { editsInPlace } from "./agent-rewind-model.js";
import type { AgentTranscriptMessage } from "./agent-wire.js";

function line(
  words: string,
  metadata?: AgentTranscriptMessage["metadata"],
): AgentTranscriptMessage {
  return {
    id: words,
    role: MESSAGE_ROLE.USER,
    parts: [{ type: "text", text: words }],
    ...(metadata === undefined ? undefined : { metadata }),
  };
}

test("Edit is offered on a typed line, never on a comment's, a Slack message's, a spoken one, or files alone", () => {
  assert.equal(editsInPlace(line("Use the queue."), "Use the queue."), true);
  assert.equal(
    editsInPlace(
      line("comment", { channel: MESSAGE_CHANNEL.COMMENT, thread_id: "thread-1", words: "Why?" }),
      "Why?",
    ),
    false,
  );
  assert.equal(
    editsInPlace(line("slack", { channel: MESSAGE_CHANNEL.SLACK, words: "Ship it" }), "Ship it"),
    false,
  );
  assert.equal(
    editsInPlace(
      line("spoken", { channel: MESSAGE_CHANNEL.VOICE, voice_session_id: "call-1" }),
      "spoken",
    ),
    false,
  );
  assert.equal(editsInPlace(line("files"), ""), false);
});
