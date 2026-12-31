import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { createAgent } from "@repo/database/models/agent-store";
import {
  MANAGER_CHAT_OUTCOME,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { user } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { INBOX_STATUS, INBOX_WIRE_VERSION } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatIntent } from "@repo/features/manager-chat-live";
import {
  MANAGER_CHAT_PINS_READ,
  MANAGER_THREADS_CLAIMS,
  MANAGER_THREADS_READ,
  managerChatPinsOf,
  managerThreadsPageOf,
} from "@repo/features/manager-threads-live";
import { and, eq } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { managerChatPinsRead, managerThreadsRead } from "../live/reads/manager-threads.js";
import { runLive } from "./live-statement.js";

export const at = (minutes: number) => new Date(Date.UTC(2026, 10, 24, 12, minutes));

export const openAccount = (name: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const id = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id, name, email: `${id}@app.test` });

    return id;
  });

export const openManager = (userId: string, workspaceId: string) =>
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

export const say = (
  userId: string,
  agentId: string,
  text: string,
  minutes: number,
  inReplyTo: string | null = null,
  intent: ManagerChatIntent | null = null,
) =>
  Effect.gen(function* () {
    const outcome = yield* writeManagerChatMessage(yield* memberDb(userId), {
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
      intent,
      turnId: null,
      lineId: null,
      now: at(minutes),
    });

    assert.equal(outcome.status, MANAGER_CHAT_OUTCOME.DONE);

    return outcome.message.id;
  });

export const messageRowOf = (agentId: string, chatId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .select({ id: inboxMessage.id })
      .from(inboxMessage)
      .where(and(eq(inboxMessage.agentId, agentId), eq(inboxMessage.chatId, chatId)));

    return row?.id ?? null;
  });

export const askKeyedBy = (
  starterId: string,
  workspaceId: string,
  agentId: string,
  messageId: string,
  addresseeId: string,
  answered?: { readonly by: string },
) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [item] = yield* db
      .insert(inboxItem)
      .values({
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
        openAskMessageId: answered === undefined ? yield* messageRowOf(agentId, messageId) : null,
        postedAt: at(30),
        updatedAt: at(30),
      })
      .returning({ id: inboxItem.id });

    return item?.id ?? "";
  });

export const threadsAsked = (reader: string, claims: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(
      managerThreadsRead.statements({ userId: reader, before: "", claims }),
    );

    const rows = yield* Schema.decodeUnknownEffect(MANAGER_THREADS_READ.rows)({
      threads: yield* runLive(statements.threads),
      messages: yield* runLive(statements.messages),
    });

    return managerThreadsPageOf(rows);
  });

export const threadsOf = (reader: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(
      managerThreadsRead.statements({
        userId: reader,
        before: "",
        claims: MANAGER_THREADS_CLAIMS.PINS,
      }),
    );

    const rows = yield* Schema.decodeUnknownEffect(MANAGER_THREADS_READ.rows)({
      threads: yield* runLive(statements.threads),
      messages: yield* runLive(statements.messages),
    });

    return managerThreadsPageOf(rows).threads;
  });

export const pinnedOf = (reader: string, agentId: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(
      managerChatPinsRead.statements({ userId: reader, id: agentId }),
    );

    const rows = yield* Schema.decodeUnknownEffect(MANAGER_CHAT_PINS_READ.rows)({
      threads: yield* runLive(statements.threads),
      messages: yield* runLive(statements.messages),
    });

    return managerChatPinsOf(rows).threads;
  });

export const topicsOf = (reader: string) =>
  Effect.gen(function* () {
    const looked = managerThreadsRead.topics({
      userId: reader,
      before: "",
      claims: MANAGER_THREADS_CLAIMS.PINS,
    });

    return Effect.isEffect(looked) ? yield* looked : looked;
  });
