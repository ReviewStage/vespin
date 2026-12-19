import assert from "node:assert/strict";
import { MESSAGE_ROLE, type WireRecord } from "@repo/wire";
import { Schema } from "effect";
import { test } from "vitest";
import { dockedTodos, newestTodos, taskTodos } from "./agent-todos.js";
import { CURSOR_TOOL } from "./agent-tools.js";
import {
  AGENT_CURSOR_START,
  AGENT_FAILURE,
  AGENT_STATUS,
  type AgentTranscriptMessage,
  agentAttachmentsSchema,
  agentMessagesAnswerSchema,
  applyMessagesPage,
  base64Bytes,
  DEVICE_STANDING,
  deviceStanding,
} from "./agent-wire.js";
import { TOOL_BLOCK } from "./tool-call-block.js";
import { todosListView } from "./tool-call-model.js";

function message(id: string, text: string): AgentTranscriptMessage {
  return { id, role: MESSAGE_ROLE.ASSISTANT, parts: [{ type: "text", text }] };
}

test("a page joins the messages held: one heard again is replaced in place, a new one joins at the end", () => {
  const held = [message("a", "first"), message("b", "second")];

  const joined = applyMessagesPage(held, [message("a", "first, amended"), message("c", "third")]);

  assert.deepEqual(
    joined.map((each) => [each.id, each.parts]),
    [
      ["a", [{ type: "text", text: "first, amended" }]],
      ["b", [{ type: "text", text: "second" }]],
      ["c", [{ type: "text", text: "third" }]],
    ],
  );
  assert.equal(applyMessagesPage(held, []), held);
});

test("a reply heard again at a later place, completed behind a line that came after it, leaves its old place for its new one", () => {
  const held = [
    { ...message("a", "working"), seq: 1 },
    { ...message("b", "a line"), seq: 2 },
  ];

  const joined = applyMessagesPage(held, [{ ...message("a", "done"), seq: 3 }]);

  assert.deepEqual(
    joined.map((each) => [each.id, each.parts]),
    [
      ["b", [{ type: "text", text: "a line" }]],
      ["a", [{ type: "text", text: "done" }]],
    ],
  );
});

test("a page saying again what is held keeps the messages held, so only one that changed is drawn again", () => {
  const held = [message("a", "first"), message("b", "second")];

  assert.equal(
    applyMessagesPage(held, [message("a", "first"), message("b", "second")]),
    held,
    "a transcript heard again whole, as it was, is the one held",
  );
  const amended = applyMessagesPage(held, [message("a", "first"), message("b", "second, amended")]);
  assert.equal(amended[0], held[0], "a message heard again as it was is the one held");
  assert.deepEqual(amended[1]?.parts, [{ type: "text", text: "second, amended" }]);
});

test("a page naming a failure this build does not know decodes, the failure read as one it has no words for", () => {
  const page = Schema.decodeUnknownSync(agentMessagesAnswerSchema)({
    messages: [],
    cursor: AGENT_CURSOR_START,
    status: AGENT_STATUS.FAILED,
    title: null,
    failureReason: "a_failure_from_a_later_service",
  });

  assert.equal(page.failureReason, AGENT_FAILURE.OTHER);
});

test("a transcript page keeps Cursor's latest checklist without counting a canceled item as done", () => {
  const cursorWrite = (toolCallId: string, todos: readonly WireRecord[]) => ({
    type: `tool-${CURSOR_TOOL.UPDATE_TODOS}`,
    toolCallId,
    state: "output-available",
    input: { todos },
    output: { todos, totalCount: todos.length },
  });

  const { messages } = Schema.decodeUnknownSync(agentMessagesAnswerSchema)({
    cursor: AGENT_CURSOR_START,
    status: AGENT_STATUS.COMPLETED,
    title: null,
    messages: [
      {
        id: "turn",
        role: MESSAGE_ROLE.ASSISTANT,
        parts: [
          cursorWrite("older", [
            { content: "Add tests", status: "inProgress" },
            { content: "Capture an optional screenshot", status: "pending" },
          ]),
          cursorWrite("final", [
            { content: "Add tests", status: "completed" },
            { content: "Capture an optional screenshot", status: "cancelled" },
          ]),
        ],
      },
    ],
  });

  const standing = newestTodos(messages, taskTodos(messages));
  assert.deepEqual(standing, {
    callId: "final",
    todos: [
      { content: "Add tests", status: "done" },
      { content: "Capture an optional screenshot", status: "canceled" },
    ],
  });
  assert.equal(dockedTodos(standing, true), undefined);
  const view = todosListView(standing.todos);
  assert.equal(view.subject, "1 of 2 done");
  assert.deepEqual(view.input, {
    kind: TOOL_BLOCK.TEXT,
    text: "- [x] Add tests\n- Capture an optional screenshot (canceled)",
  });
});

test("a device reads as there until it has missed four beats, as offline only once a read that landed lately found it so, and as unknown where the read failed or is late", () => {
  assert.deepEqual(
    [
      deviceStanding({ sinceBeatMs: 50_000, sinceReadMs: 5_000 }, false),
      deviceStanding({ sinceBeatMs: 66_000, sinceReadMs: 5_000 }, false),
      deviceStanding({ sinceBeatMs: 66_000, sinceReadMs: 5_000 }, true),
      deviceStanding({ sinceBeatMs: 50_000 + 31_000, sinceReadMs: 31_000 }, false),
      deviceStanding({ sinceBeatMs: 50_000 + 600_000, sinceReadMs: 600_000 }, false),
      deviceStanding({ sinceBeatMs: 66_000 + 40_000, sinceReadMs: 40_000 }, false),
    ],
    [
      DEVICE_STANDING.ONLINE,
      DEVICE_STANDING.OFFLINE,
      DEVICE_STANDING.UNKNOWN,
      DEVICE_STANDING.UNKNOWN,
      DEVICE_STANDING.UNKNOWN,
      DEVICE_STANDING.UNKNOWN,
    ],
  );
});

const GIF_HEAD = [
  0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00, 0x80, 0x00, 0x00, 0x00, 0x00, 0x00,
  0xff, 0xff, 0xff,
];

const GIF_FRAME = [
  0x21, 0xf9, 0x04, 0x01, 0x00, 0x00, 0x00, 0x00, 0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01,
  0x00, 0x00, 0x02, 0x01, 0x44, 0x00,
];

const GIF_TRAILER = [0x3b];

function gifAttachment(frames: number) {
  const bytes = [
    ...GIF_HEAD,
    ...Array.from({ length: frames }, () => GIF_FRAME).flat(),
    ...GIF_TRAILER,
  ];

  return { name: "loop.gif", mediaType: "image/gif", data: btoa(String.fromCharCode(...bytes)) };
}

test("a message carries a still GIF and refuses an animated one, which no model takes as an image", () => {
  const decode = Schema.decodeUnknownOption(agentAttachmentsSchema);

  assert.equal(decode([gifAttachment(1)])._tag, "Some");
  assert.equal(decode([gifAttachment(2)])._tag, "None");

  const cut = btoa(String.fromCharCode(...GIF_HEAD, 0x2c));
  assert.equal(decode([{ name: "cut.gif", mediaType: "image/gif", data: cut }])._tag, "None");
});

test("a message carries a binary file as a file of any other kind, never as a text file, which must spell UTF-8", () => {
  const decode = Schema.decodeUnknownOption(agentAttachmentsSchema);
  const zip = btoa(String.fromCharCode(0x50, 0x4b, 0x03, 0x04, 0x00, 0xff));

  assert.equal(
    decode([{ name: "notes.zip", mediaType: "application/octet-stream", data: zip }])._tag,
    "Some",
  );
  assert.equal(decode([{ name: "notes.zip", mediaType: "text/plain", data: zip }])._tag, "None");
});

test("a message carries a video only as whole base64 a player can decode", () => {
  const decode = Schema.decodeUnknownOption(agentAttachmentsSchema);
  const video = btoa(String.fromCharCode(0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02));

  assert.equal(decode([{ name: "demo.webm", mediaType: "video/webm", data: video }])._tag, "Some");
  assert.equal(
    decode([{ name: "demo.webm", mediaType: "video/webm", data: `${video}A` }])._tag,
    "None",
  );
});

test.each([
  ["AA==", 1],
  ["AAA=", 2],
  ["AAAA", 3],
  ["AAAAAA", 4],
])("base64Bytes counts the bytes %j spells, padded or not: %i", (base64, bytes) => {
  assert.equal(base64Bytes(base64), bytes);
});
