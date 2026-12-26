import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { INBOX_REPLY } from "../inbox/index.js";
import { strictReadSets } from "../lenient-read.js";
import { defineOperations } from "../operation/index.js";
import {
  MESSAGE_PART,
  messageSchema,
  THREAD_AUTHOR,
  THREAD_EXTERNAL_SOURCE,
  THREAD_KIND,
  threadOperations,
  threadSchema,
} from "./index.js";

const ID = "0b8f5c1e-4a39-4c57-9d0e-1f2a3b4c5d6e";

const MESSAGE = {
  id: ID,
  threadId: ID,
  parentMessageId: ID,
  seq: 1,
  role: "user",
  author: { kind: THREAD_AUTHOR.MEMBER, member: { userId: "user-1", name: "Ada" } },
  parts: [{ type: MESSAGE_PART.TEXT, text: "Ship it" }],
  createdAt: 1_000,
};

const readMessage = Schema.decodeUnknownSync(messageSchema);
const writeMessage = Schema.encodeSync(messageSchema);
const operations = defineOperations(threadOperations);

describe("messageSchema", () => {
  it.each([
    MESSAGE.author,
    { kind: THREAD_AUTHOR.MEMBER },
    { kind: THREAD_AUTHOR.AGENT, agentId: ID, model: "model-1" },
    { kind: THREAD_AUTHOR.EXTERNAL, source: THREAD_EXTERNAL_SOURCE.SLACK, name: "Grace" },
    { kind: THREAD_AUTHOR.EXTERNAL, source: THREAD_EXTERNAL_SOURCE.AUTOMATION, automationId: ID },
    { kind: THREAD_AUTHOR.EXTERNAL },
  ])("round-trips the author $kind", (author) => {
    const sent = { ...MESSAGE, author };
    const read = readMessage(sent);

    expect(read.author).toEqual(author);
    expect(writeMessage(read)).toEqual(sent);
  });

  it("reads an author kind a newer service added as an external one", () => {
    expect(readMessage({ ...MESSAGE, author: { kind: "robot" } }).author).toEqual({
      kind: THREAD_AUTHOR.EXTERNAL,
    });
  });

  it.each([
    { type: MESSAGE_PART.FILE, file: { attachmentId: ID, mediaType: "image/png" } },
    { type: MESSAGE_PART.EVENT, event: "resolved" },
    { type: MESSAGE_PART.STORED, part: { type: "step-start" } },
  ])("round-trips a $type part", (part) => {
    const sent = { ...MESSAGE, parts: [part] };

    expect(writeMessage(readMessage(sent))).toEqual(sent);
  });

  it("keeps a message whose only part is of a type a newer service added", () => {
    const read = Schema.decodeUnknownSync(operations["thread.messages"].output);
    const newer = { ...MESSAGE, parts: [{ type: "hologram", url: "x" }] };

    expect(read({ messages: [newer] }).messages.map(({ parts }) => parts)).toEqual([
      [{ type: MESSAGE_PART.UNKNOWN }],
    ]);
  });

  it("refuses a message with no part", () => {
    expect(() => readMessage({ ...MESSAGE, parts: [] })).toThrow();
  });
});

describe("threadSchema", () => {
  it.each([
    { kind: THREAD_KIND.TRANSCRIPT, conversationId: ID },
    { kind: THREAD_KIND.MANAGER_CHAT, agentId: ID },
    { kind: THREAD_KIND.INBOX, itemId: ID },
    {
      kind: THREAD_KIND.DESCRIPTION_COMMENT,
      taskId: ID,
      scope: "words",
      quote: "Ship it",
      anchor: { from: 0, to: 7 },
      section: "Scope",
      status: "open",
      revision: 1,
    },
  ])("round-trips a $kind subject", (subject) => {
    const sent = { id: ID, subject, createdAt: 1_000 };

    expect(Schema.encodeSync(threadSchema)(Schema.decodeUnknownSync(threadSchema)(sent))).toEqual(
      sent,
    );
  });
});

describe("threadOperations", () => {
  it("refuses a post or an edit that would leave a message with no part", () => {
    const post = Schema.decodeUnknownSync(operations["threads.post"].input);
    const edit = Schema.decodeUnknownSync(operations["threads.edit"].input);

    expect(() => post({ params: { id: ID }, body: { clientKey: "key-1", text: " " } })).toThrow();
    expect(() => edit({ params: { id: ID, message: ID }, body: { text: " " } })).toThrow();
    expect(
      post({ params: { id: ID }, body: { clientKey: "key-1", text: "Ship it" } }).body.text,
    ).toBe("Ship it");
  });

  it("refuses a post whose chosen id is not its retry key", () => {
    const post = Schema.decodeUnknownSync(operations["threads.post"].input);
    const body = { id: ID, text: "Ship it" };

    expect(() => post({ params: { id: ID }, body: { ...body, clientKey: "key-1" } })).toThrow();
    expect(post({ params: { id: ID }, body: { ...body, clientKey: ID } }).body.id).toBe(ID);
  });

  it("refuses a post or an edit whose answers reply with an unknown word", () => {
    const post = Schema.decodeUnknownSync(operations["threads.post"].input);
    const edit = Schema.decodeUnknownSync(operations["threads.edit"].input);
    const answering = (reply: string) => ({ text: "", answers: { ask: ID, reply } });

    const posting = (reply: string) =>
      post({ params: { id: ID }, body: { clientKey: "key-1", ...answering(reply) } });

    const editing = (reply: string) =>
      edit({ params: { id: ID, message: ID }, body: answering(reply) });

    expect(posting(INBOX_REPLY.ANSWERED).body.answers?.reply).toBe(INBOX_REPLY.ANSWERED);
    expect(editing(INBOX_REPLY.ANSWERED).body.answers?.reply).toBe(INBOX_REPLY.ANSWERED);
    expect(() => posting("shrugged")).toThrow();
    expect(() => editing("shrugged")).toThrow();
  });

  it("answers no closed set an older client would refuse", () => {
    expect(threadOperations.flatMap(({ output }) => strictReadSets(output))).toEqual([]);
  });
});
