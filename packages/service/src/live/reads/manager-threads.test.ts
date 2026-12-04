import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import {
  MANAGER_CHAT_OUTCOME,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { user } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { TOPIC } from "@repo/database/sync/notification";
import { getTestDB, joinWorkspace, openWorkspace } from "@repo/database/testing";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { INBOX_STATUS, INBOX_WIRE_VERSION } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { MANAGER_THREADS_READ, managerThreadsPageOf } from "@repo/features/manager-threads-live";
import { Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { managerThreadsRead } from "./manager-threads.js";

const at = (minutes: number) => new Date(Date.UTC(2026, 10, 24, 12, minutes));

const openAccount = (name: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const id = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id, name, email: `${id}@app.test` });

    return id;
  });

const openManager = (userId: string, workspaceId: string) =>
  Effect.gen(function* () {
    const started = yield* createAgent(userId, {
      taskId: null,
      workspaceId,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: null,
      descriptionSnapshot: null,
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      kind: AGENT_KIND.MANAGER,
    });

    return Option.getOrThrow(started).agent.id;
  });

const say = (
  userId: string,
  agentId: string,
  text: string,
  minutes: number,
  inReplyTo: string | null = null,
) =>
  Effect.gen(function* () {
    const outcome = yield* writeManagerChatMessage(userId, {
      agentId,
      id: randomUUID().slice(0, 8),
      clientKey: randomUUID(),
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: userId,
      authorName: "Someone",
      text,
      attachments: [],
      inReplyTo,
      broadcast: false,
      turnId: null,
      lineId: null,
      now: at(minutes),
    });

    assert.equal(outcome.status, MANAGER_CHAT_OUTCOME.DONE);

    return outcome.message.id;
  });

const askKeyedBy = (
  starterId: string,
  workspaceId: string,
  agentId: string,
  messageId: string,
  addresseeId: string,
  answered?: { readonly by: string },
) =>
  Effect.gen(function* () {
    const db = yield* Database;

    yield* db.insert(inboxItem).values({
      userId: starterId,
      organizationId: workspaceId,
      agentId,
      addresseeId,
      key: messageId,
      revision: 1,
      version: INBOX_WIRE_VERSION,
      title: "Ship it?",
      needsReply: false,
      status: answered === undefined ? INBOX_STATUS.OPEN : INBOX_STATUS.ANSWERED,
      answeredBy: answered?.by ?? null,
      postedAt: at(30),
      updatedAt: at(30),
    });
  });

const runLive = (statement: LiveStatement) =>
  Effect.flatMap(SqlClient.SqlClient, (sql) => sql.unsafe(statement.sql, [...statement.params]));

const threadsOf = (reader: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(
      managerThreadsRead.statements({ userId: reader, before: "" }),
    );

    const rows = yield* Schema.decodeUnknownEffect(MANAGER_THREADS_READ.rows)({
      threads: yield* runLive(statements.threads),
      messages: yield* runLive(statements.messages),
    });

    return managerThreadsPageOf(rows).threads;
  });

it.layer(getTestDB())("the Manager chat threads a member is in", (it) => {
  it.effect(
    "lists the threads they wrote in, are mentioned in, or are asked in, across their Managers, the latest active first, and none of a Manager they can't open",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const reader = yield* openAccount("Charles Pan");
        const outsider = yield* openAccount("Someone Else");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, reader);
        const first = yield* openManager(owner, workspace);
        const second = yield* openManager(owner, workspace);
        const elsewhere = yield* openManager(outsider, yield* openWorkspace(outsider));
        const mention = `[@Charles Pan](https://vespin.dev/stage/person/${reader})`;

        const wrote = yield* say(owner, first, "Wrote in", 0);
        yield* say(reader, first, "Reply 1", 1, wrote);

        for (const minutes of [2, 3, 4])
          yield* say(owner, first, `Reply ${minutes}`, minutes, wrote);

        const mentioned = yield* say(owner, second, `Mentioned ${mention}`, 5);
        yield* say(owner, second, "Noted", 6, mentioned);
        const asked = yield* say(owner, second, "Asked", 7);
        const askedReply = yield* say(owner, second, "Can you approve?", 9, asked);
        yield* askKeyedBy(owner, workspace, second, askedReply, reader);
        const notIn = yield* say(owner, first, "Not in", 8);
        yield* say(owner, first, "Still not", 10, notIn);
        yield* say(reader, first, "No replies", 11);
        const hidden = yield* say(outsider, elsewhere, `Elsewhere ${mention}`, 12);
        yield* say(outsider, elsewhere, "Hidden", 13, hidden);

        const threads = yield* threadsOf(reader);

        assert.deepEqual(
          threads.map((thread) => [thread.agentId, thread.root.text, thread.replyCount]),
          [
            [second, "Asked", 1],
            [second, `Mentioned ${mention}`, 1],
            [first, "Wrote in", 4],
          ],
        );
        assert.deepEqual(
          threads.at(-1)?.replies.map((reply) => reply.text),
          ["Reply 2", "Reply 3", "Reply 4"],
        );

        const looked = managerThreadsRead.topics({ userId: reader, before: "" });
        const topics = Effect.isEffect(looked) ? yield* looked : looked;
        const agentTopics = topics.flatMap(([kind, id]) => (kind === TOPIC.AGENT ? [id] : []));

        assert.deepEqual(agentTopics.toSorted(), [first, second].toSorted());
      }),
  );
});
