import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { createAgent, renameAgentCommitted } from "@repo/database/models/agent-store";
import {
  deleteDroppedManagerChat,
  deleteOwnManagerChatThread,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { pinManagerChat, pinMessage } from "@repo/database/models/manager-chat-pins";
import { reactManagerChat, reactMessage } from "@repo/database/models/manager-chat-reactions";
import { keepMessageQuotes } from "@repo/database/models/message-quotes";
import { markTargetUnread } from "@repo/database/models/read-state";
import {
  claimSlackThreadChatRoot,
  linkSlackInstallation,
  recordSlackAgentThread,
} from "@repo/database/models/slack-installation-store";
import { READ_STATE_TARGET } from "@repo/database/read-state-vocabulary";
import { agentTable } from "@repo/database/schemas/agent";
import { attachment } from "@repo/database/schemas/attachment";
import { member, user } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { managerChatPin } from "@repo/database/schemas/manager-chat-pin";
import { managerMember } from "@repo/database/schemas/manager-member";
import { messageQuote } from "@repo/database/schemas/message-quote";
import { messages } from "@repo/database/schemas/storage";
import { task as taskTable } from "@repo/database/schemas/task";
import {
  CONVERSATION_RUNTIME,
  INBOX_ATTACHMENT_KIND,
  MESSAGE_SENDER,
  SLACK_THREAD_ORIGIN,
} from "@repo/database/storage-vocabulary";
import {
  createTask,
  getTestDB,
  joinManager,
  joinWorkspace,
  leaveWorkspace,
  openChiefOfStaff,
  openInboxItem,
  openPrivateManager,
  openTaskAgent,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  INBOX_ASK,
  INBOX_BOUNDS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
} from "@repo/features/inbox-wire";
import { LIVE_FIRST_PAGE } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR, MANAGER_CHAT_REACTION } from "@repo/features/manager-chat-live";
import { MANAGER_CHAT_PINS_SHOWN } from "@repo/features/manager-threads-live";
import { type LinkedMessageKey, MESSAGE_PREVIEW_SOURCE } from "@repo/features/message-preview-wire";
import { MESSAGE_QUOTES_READ, messageQuoteOf } from "@repo/features/message-quotes-live";
import {
  MANAGER_CHAT_PIN_ROWS_READ,
  MANAGER_THREAD_ROWS_READ,
  MESSAGES_PAGE,
  MESSAGES_READ,
  MESSAGES_REPLIES,
  type MessageRow,
  THREAD_KEY,
} from "@repo/features/messages-live";
import { MESSAGE_CHANNEL, MESSAGE_ROLE } from "@repo/wire";
import { and, eq, inArray, sql } from "drizzle-orm";
import { Duration, Effect, Fiber, Option, Result, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { closeInboxItemAsMember, postInboxMessage, postInboxThread } from "../inbox/inbox-store.js";
import { ask, askHeld, askTask, idsOf, openItem, openUser, textsOf } from "../testing/live-asks.js";

const askMessages = (bearer: string, query: string, sync?: string, page?: string) =>
  Effect.map(
    askHeld(
      bearer,
      `/api/live/messages?${query}`,
      sync,
      undefined,
      page === undefined ? undefined : { page },
    ),
    (body) => Schema.decodeUnknownSync(MESSAGES_READ.answer)(body).queries,
  );

const askMovedMessages = (bearer: string, query: string, sync: string) =>
  Effect.gen(function* () {
    const asked = yield* Effect.forkChild(askMessages(bearer, query, sync));
    yield* TestClock.adjust(Duration.seconds(55));

    return yield* Fiber.join(asked);
  });

const askThreadRows = (bearer: string, sync?: string) =>
  Effect.map(
    askHeld(bearer, "/api/live/manager-thread-rows?", sync),
    (body) => Schema.decodeUnknownSync(MANAGER_THREAD_ROWS_READ.answer)(body).queries,
  );

const askMovedThreadRows = (bearer: string, sync: string) =>
  Effect.gen(function* () {
    const asked = yield* Effect.forkChild(askThreadRows(bearer, sync));
    yield* TestClock.adjust(Duration.seconds(55));

    return yield* Fiber.join(asked);
  });

const askPinRows = (bearer: string, agentId: string, sync?: string) =>
  Effect.map(
    askHeld(bearer, `/api/live/manager-chat-pin-rows?id=${agentId}`, sync),
    (body) => Schema.decodeUnknownSync(MANAGER_CHAT_PIN_ROWS_READ.answer)(body).queries,
  );

const askMovedPinRows = (bearer: string, agentId: string, sync: string) =>
  Effect.gen(function* () {
    const asked = yield* Effect.forkChild(askPinRows(bearer, agentId, sync));
    yield* TestClock.adjust(Duration.seconds(55));

    return yield* Fiber.join(asked);
  });

const pinRowsOf = (part: { readonly rows?: readonly unknown[] }) =>
  Schema.decodeUnknownSync(MANAGER_CHAT_PIN_ROWS_READ.rows.fields.threads)(part.rows ?? []);

const pinInChat = (
  userId: string,
  agentId: string,
  messageId: string,
  pinned: boolean,
  now = new Date("2026-11-24T12:30:00Z"),
) => pinManagerChat(userId, { agentId, messageId, by: MANAGER_CHAT_AUTHOR.PERSON, pinned, now });

const threadRowsOf = (part: { readonly rows?: readonly unknown[] }) =>
  Schema.decodeUnknownSync(MANAGER_THREAD_ROWS_READ.rows.fields.threads)(part.rows ?? []);

const messageRowsOf = (part: { readonly rows?: readonly unknown[] }): readonly MessageRow[] =>
  Schema.decodeUnknownSync(MESSAGES_READ.rows.fields.messages)(part.rows ?? []);

const shownChatIds = (
  rows: readonly { readonly rootId: string; readonly shownIds?: readonly string[] }[],
  messages: { readonly rows?: readonly unknown[] },
) => {
  const chatIds = new Map(messageRowsOf(messages).map((row) => [row.id, row.chatId]));

  return rows.map((row) => {
    assert.ok(row.shownIds !== undefined, "a thread row names its shown replies");

    return [row.rootId, row.shownIds.map((id) => chatIds.get(id))];
  });
};

const chatIdsOf = (part: { readonly rows?: readonly unknown[] }) =>
  messageRowsOf(part)
    .map((row) => row.chatId)
    .toSorted();

const chatRowOf = (part: { readonly rows?: readonly unknown[] }, chatId: string) =>
  messageRowsOf(part).find((row) => row.chatId === chatId) ?? assert.fail(`no row ${chatId}`);

const openChat = (userId: string) =>
  Effect.gen(function* () {
    const workspaceId = yield* openWorkspace(userId);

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

    return { workspaceId, agentId: Option.getOrThrow(started).agent.id };
  });

const sayInChat = (
  userId: string,
  agentId: string,
  text: string,
  inReplyTo: string | null,
  clientKey: string = randomUUID(),
) =>
  Effect.gen(function* () {
    const id = randomUUID().slice(0, 8);

    yield* writeManagerChatMessage(yield* memberDb(userId), {
      agentId,
      id,
      clientKey,
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: userId,
      authorName: "Test User",
      text,
      attachments: [],
      inReplyTo,
      broadcast: false,
      turnId: null,
      lineId: null,
      now: new Date("2026-11-24T12:00:00Z"),
    });

    return id;
  });

const askInChat = (userId: string, agentId: string) =>
  Effect.gen(function* () {
    const chatId = randomUUID().slice(0, 8);

    yield* writeManagerChatMessage(yield* memberDb(userId), {
      agentId,
      id: chatId,
      clientKey: randomUUID(),
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: null,
      authorName: "Chief of Staff",
      text: "Here's the icon for sign-off.",
      attachments: [],
      inReplyTo: null,
      broadcast: false,
      turnId: null,
      lineId: null,
      now: new Date("2026-11-24T12:00:00Z"),
    });

    const posted = yield* postInboxThread(
      { userId, taskId: null, agentId },
      {
        key: chatId,
        title: "App icon: sign off?",
        body: "Here's the icon for sign-off.",
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Approve the icon" }, { label: "Request changes" }],
        },
        onChatRow: true,
      },
    );

    return { chatId, item: Result.getOrThrow(posted) };
  });

const askRowsOf = (part: { readonly rows?: readonly unknown[] } | undefined) =>
  messageRowsOf(part ?? {}).filter((row) => row.ask !== null);

it.layer(getTestDB())("the messages read", (it) => {
  it.effect(
    "a member's typed answer on a chat ask says it settles the ask, so a thread preview can leave it out, while a plain reply does not",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const { chatId, item } = yield* askInChat(dana, agentId);
        const plain = yield* sayInChat(dana, agentId, "Looks good", chatId);
        const typed = yield* sayInChat(dana, agentId, "Approve it.", chatId);
        const db = yield* Database;

        const [answer] = yield* db
          .select({ clientKey: inboxMessage.clientKey })
          .from(inboxMessage)
          .where(and(eq(inboxMessage.agentId, agentId), eq(inboxMessage.chatId, typed)));

        yield* db
          .update(inboxItem)
          .set({ answerKey: answer?.clientKey ?? "" })
          .where(eq(inboxItem.id, item.id));
        yield* db
          .update(inboxMessage)
          .set({ itemId: item.id })
          .where(and(eq(inboxMessage.agentId, agentId), eq(inboxMessage.chatId, typed)));

        const thread = yield* askMessages(
          dana,
          `kind=${THREAD_KEY.CHAT}&id=${agentId}&root=${chatId}`,
          "",
        );

        assert.deepEqual(
          [
            chatRowOf(thread.messages, plain).settlesAsk,
            chatRowOf(thread.messages, typed).settlesAsk,
          ],
          [false, true],
        );
      }),
  );

  it.effect(
    "a Manager's chat carries the asks it raised, each with its item's standing on the ask's row, and a resolve moves that row to its reader live",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const { chatId, item } = yield* askInChat(dana, agentId);
        const query = `kind=${THREAD_KEY.CHAT}&id=${agentId}&root=${chatId}`;

        const whole = yield* askMessages(dana, query, "");
        const [asked] = askRowsOf(whole.asks);
        assert.deepEqual(
          [
            asked?.itemId,
            asked?.item?.agentId,
            asked?.item?.waitsOn?.userId,
            asked?.item?.title,
            asked?.item?.status,
            asked?.item?.closedBy,
          ],
          [item.id, agentId, dana, "App icon: sign off?", INBOX_STATUS.OPEN, null],
        );
        const past = whole.asks?.sync?.next;
        assert.ok(past !== undefined);

        const closed = yield* closeInboxItemAsMember(
          yield* memberDb(dana),
          item.id,
          item.revision,
          randomUUID(),
        );

        assert.ok(Option.isSome(closed));

        const moved = yield* askMovedMessages(dana, query, past);
        const [resolved] = askRowsOf(moved.asks);
        assert.deepEqual(
          [resolved?.id, resolved?.item?.status, resolved?.item?.closedBy?.userId],
          [asked?.id, INBOX_STATUS.CLOSED, dana],
        );
      }),
  );

  it.effect(
    "a Manager's chat reader is answered an ask it raised again when a member reacts to the ask by its own id",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const { chatId } = yield* askInChat(dana, agentId);
        const query = `kind=${THREAD_KEY.CHAT}&id=${agentId}&root=${chatId}`;

        const whole = yield* askMessages(dana, query, "");
        const [asked] = askRowsOf(whole.asks);
        assert.ok(asked !== undefined);
        const past = whole.asks?.sync?.next;
        assert.ok(past !== undefined);

        yield* reactMessage(dana, {
          agentId,
          messageId: asked.id,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          kind: MANAGER_CHAT_REACTION.THUMBS_UP,
          emoji: "👍",
          reacted: true,
          now: new Date("2026-11-24T12:01:00Z"),
        });

        const moved = yield* askMovedMessages(dana, query, past);
        assert.deepEqual(
          askRowsOf(moved.asks).map((row) => [row.id, row.reactionKinds]),
          [[asked.id, [MANAGER_CHAT_REACTION.THUMBS_UP]]],
        );
      }),
  );

  it.effect(
    "a replaced ask hands its item's standing to the ask that replaced it, the asks bring their files, and the item's own thread carries no standing",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const { chatId, item } = yield* askInChat(dana, agentId);

        const [first] = askRowsOf(
          (yield* askMessages(dana, `kind=${THREAD_KEY.ITEM}&id=${item.id}`, "")).messages,
        );

        assert.ok(first !== undefined);

        const replaced = yield* postInboxThread(
          { userId: dana, taskId: null, agentId },
          {
            key: chatId,
            title: "App icon: the round one?",
            body: "Here's a rounder icon.",
            ask: {
              type: INBOX_ASK.DECIDE,
              options: [{ label: "Approve the icon" }, { label: "Request changes" }],
            },
          },
        );

        assert.equal(Result.getOrThrow(replaced).id, item.id);

        const db = yield* Database;

        const [file] = yield* db
          .insert(attachment)
          .values({
            inboxItemId: item.id,
            inboxMessageId: first.id,
            kind: INBOX_ATTACHMENT_KIND.MESSAGE,
            name: "icon.png",
            position: 0,
            contentType: "image/png",
            blobKey: "attachments/live-procedures-test",
            byteCount: 3,
            createdAt: new Date(),
          })
          .returning({ id: attachment.id });

        const chat = yield* askMessages(
          dana,
          `kind=${THREAD_KEY.CHAT}&id=${agentId}&root=${chatId}`,
          "",
        );

        const standings = askRowsOf(chat.asks).map((row) => [row.id === first.id, row.item?.title]);
        assert.deepEqual(standings.toSorted(), [
          [false, "App icon: the round one?"],
          [true, undefined],
        ]);
        assert.deepEqual(
          Schema.decodeUnknownSync(MESSAGES_READ.rows.fields.files)(chat.files.rows ?? []).map(
            (row) => row.attachmentId,
          ),
          [file?.id],
        );

        const thread = yield* askMessages(dana, `kind=${THREAD_KEY.ITEM}&id=${item.id}`, "");
        assert.deepEqual(
          messageRowsOf(thread.messages).filter((row) => row.item != null),
          [],
        );
      }),
  );

  it.effect(
    "a member's Manager threads land as rows carrying the reader's own marks, with their messages as message rows, and none to an outsider",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const outsider = yield* openUser;
        const { workspaceId, agentId } = yield* openChat(dana);
        yield* joinWorkspace(workspaceId, eli);
        const root = yield* sayInChat(dana, agentId, "Cut the release?", null);
        const reply = yield* sayInChat(eli, agentId, "Tonight", root);

        yield* markTargetUnread(
          yield* memberDb(eli),
          { agentId, kind: READ_STATE_TARGET.MANAGER_CHAT_THREAD, threadId: root },
          new Date("2026-11-24T11:00:00Z"),
        );

        const marked = (reader: string) =>
          Effect.map(askThreadRows(reader), (answer) =>
            threadRowsOf(answer.threads).map((row) => [row.rootId, row.markedUnread]),
          );

        assert.deepEqual(yield* marked(dana), [[root, false]]);
        assert.deepEqual(yield* marked(eli), [[root, true]]);
        assert.deepEqual(
          chatIdsOf((yield* askThreadRows(dana)).messages),
          [root, reply].toSorted(),
        );
        assert.deepEqual(yield* marked(outsider), []);
      }),
  );

  it.effect("a reply or a mark moves only its own thread's row", () =>
    Effect.gen(function* () {
      const dana = yield* openUser;
      const { agentId } = yield* openChat(dana);
      const first = yield* sayInChat(dana, agentId, "Cut the release?", null);
      const tonight = yield* sayInChat(dana, agentId, "Tonight", first);
      const second = yield* sayInChat(dana, agentId, "Rename the app?", null);
      yield* sayInChat(dana, agentId, "Later", second);

      const past = (yield* askThreadRows(dana, "")).threads.sync?.next;
      assert.ok(past !== undefined);

      const reply = yield* sayInChat(dana, agentId, "After the last fix", first);
      const replied = yield* askMovedThreadRows(dana, past);

      assert.deepEqual(
        [
          threadRowsOf(replied.threads).map((row) => [row.rootId, row.replyCount]),
          chatIdsOf(replied.messages),
        ],
        [[[first, 2]], [first, tonight, reply].toSorted()],
      );
      assert.deepEqual(shownChatIds(threadRowsOf(replied.threads), replied.messages), [
        [first, [tonight, reply]],
      ]);

      const next = replied.threads.sync?.next;
      assert.ok(next !== undefined);

      yield* markTargetUnread(
        yield* memberDb(dana),
        { agentId, kind: READ_STATE_TARGET.MANAGER_CHAT_THREAD, threadId: second },
        new Date("2026-11-24T11:00:00Z"),
      );

      const marked = yield* askMovedThreadRows(dana, next);

      assert.deepEqual(
        [
          threadRowsOf(marked.threads).map((row) => [row.rootId, row.markedUnread]),
          chatIdsOf(marked.messages),
        ],
        [[[second, true]], []],
      );
    }),
  );

  it.effect(
    "a thread in another member's Chief of Staff reaches a teammate in no row, no gone, and no wake",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { workspaceId, agentId } = yield* openChat(dana);
        yield* joinWorkspace(workspaceId, eli);
        const elis = yield* openChiefOfStaff(eli, workspaceId);
        const root = yield* sayInChat(dana, agentId, "Cut the release?", null);
        yield* sayInChat(dana, agentId, "Tonight", root);

        const past = (yield* askThreadRows(dana, "")).threads.sync?.next;
        assert.ok(past !== undefined);

        const privateRoot = yield* sayInChat(eli, elis.id, "My review notes", null);
        const privateReply = yield* sayInChat(eli, elis.id, "Draft one", privateRoot);
        const db = yield* Database;

        const privateIds = yield* db
          .select({ id: inboxMessage.id })
          .from(inboxMessage)
          .where(eq(inboxMessage.agentId, elis.id));

        const moved = yield* askMovedThreadRows(dana, past);
        const named = JSON.stringify(moved);

        assert.deepEqual(
          [
            [privateRoot, privateReply, ...privateIds.map((row) => row.id)].filter((id) =>
              named.includes(id),
            ),
            Object.values(moved).map((part) => [part.rows?.length ?? 0, part.gone, part.txids]),
          ],
          [[], Object.values(moved).map(() => [0, undefined, undefined])],
        );
      }),
  );

  it.effect(
    "a Manager's pinned threads land as rows with the reader's marks and their pinned replies, and a reply moves only its thread",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const first = yield* sayInChat(dana, agentId, "Cut the release?", null);
        const pinnedReply = yield* sayInChat(dana, agentId, "Tonight", first);

        const latest: string[] = [];

        for (const text of ["One", "Two", "Three"])
          latest.push(yield* sayInChat(dana, agentId, text, first));
        const second = yield* sayInChat(dana, agentId, "Rename the app?", null);
        yield* sayInChat(dana, agentId, "Unpinned thread", null);
        yield* pinInChat(dana, agentId, pinnedReply, true);
        yield* pinInChat(dana, agentId, second, true);

        yield* markTargetUnread(
          yield* memberDb(dana),
          { agentId, kind: READ_STATE_TARGET.MANAGER_CHAT_THREAD, threadId: first },
          new Date("2026-11-24T11:00:00Z"),
        );

        const whole = yield* askPinRows(dana, agentId, "");

        assert.deepEqual(
          pinRowsOf(whole.threads)
            .map((row) => [row.rootId, row.markedUnread])
            .toSorted(),
          [
            [first, true],
            [second, false],
          ].toSorted(),
        );
        assert.ok(chatIdsOf(whole.messages).includes(pinnedReply));
        assert.deepEqual(
          shownChatIds(pinRowsOf(whole.threads), whole.messages).toSorted(),
          [
            [first, [pinnedReply, ...latest]],
            [second, []],
          ].toSorted(),
        );

        const past = whole.threads.sync?.next;
        assert.ok(past !== undefined);
        const reply = yield* sayInChat(dana, agentId, "After the last fix", second);
        const replied = yield* askMovedPinRows(dana, agentId, past);

        assert.deepEqual(
          [
            pinRowsOf(replied.threads).map((row) => [row.rootId, row.replyCount]),
            chatIdsOf(replied.messages),
          ],
          [[[second, 1]], [second, reply].toSorted()],
        );
      }),
  );

  it.effect(
    "a teammate following a Manager's pinned threads keeps a thread without the old reply whose pin is removed, and loses it live when its last pin is",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { workspaceId, agentId } = yield* openChat(dana);
        yield* joinWorkspace(workspaceId, eli);
        const first = yield* sayInChat(dana, agentId, "Cut the release?", null);
        const tonight = yield* sayInChat(dana, agentId, "Tonight", first);

        const latest: string[] = [];

        for (const text of ["One", "Two", "Three"])
          latest.push(yield* sayInChat(dana, agentId, text, first));
        const second = yield* sayInChat(dana, agentId, "Rename the app?", null);

        for (const pinned of [first, tonight, second])
          yield* pinInChat(dana, agentId, pinned, true);
        const past = (yield* askPinRows(eli, agentId, "")).threads.sync?.next;
        assert.ok(past !== undefined);

        yield* pinInChat(dana, agentId, tonight, false);
        const onePinLeft = yield* askMovedPinRows(eli, agentId, past);

        assert.deepEqual(
          [
            pinRowsOf(onePinLeft.threads)
              .map((row) => row.rootId)
              .toSorted(),
            chatIdsOf(onePinLeft.messages).includes(tonight),
          ],
          [[first, second].toSorted(), false],
        );

        const next = onePinLeft.threads.sync?.next;
        assert.ok(next !== undefined);
        yield* pinInChat(dana, agentId, second, false);
        const lastPinGone = yield* askMovedPinRows(eli, agentId, next);

        assert.deepEqual(
          [lastPinGone.threads.sync?.past, pinRowsOf(lastPinGone.threads).map((row) => row.rootId)],
          [undefined, [first]],
        );
      }),
  );

  it.effect(
    "a thread whose only pinned reply is rewound leaves a teammate's pinned threads live",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { workspaceId, agentId } = yield* openChat(dana);
        yield* joinWorkspace(workspaceId, eli);
        const first = yield* sayInChat(dana, agentId, "Cut the release?", null);
        const second = yield* sayInChat(dana, agentId, "Rename the app?", null);
        const rewoundKey = randomUUID();
        const pinned = yield* sayInChat(dana, agentId, "Tonight", first, rewoundKey);
        yield* pinInChat(dana, agentId, pinned, true);
        yield* pinInChat(dana, agentId, second, true);

        const past = (yield* askPinRows(eli, agentId, "")).threads.sync?.next;
        assert.ok(past !== undefined);

        yield* deleteDroppedManagerChat(yield* memberDb(dana), agentId, {
          turnIds: [],
          lineIds: [],
          lineKeys: [rewoundKey],
        });

        const rewound = yield* askMovedPinRows(eli, agentId, past);

        assert.deepEqual(
          [rewound.threads.sync?.past, pinRowsOf(rewound.threads).map((row) => row.rootId)],
          [undefined, [second]],
        );
      }),
  );

  it.effect(
    "at the 200 shown, a new pin reaches a teammate as its thread alone, while a removed pin answers the page whole",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { workspaceId, agentId } = yield* openChat(dana);
        yield* joinWorkspace(workspaceId, eli);
        const pinnedAt = (minute: number) => new Date(Date.UTC(2026, 10, 24, 0, minute));
        const oldest = yield* sayInChat(dana, agentId, "Thread 0", null);
        const db = yield* Database;

        const [written] = yield* db
          .select()
          .from(inboxMessage)
          .where(and(eq(inboxMessage.agentId, agentId), eq(inboxMessage.chatId, oldest)));

        assert.ok(written !== undefined);
        const { seq: _seq, ...template } = written;

        const roots = [
          oldest,
          ...Array.from({ length: MANAGER_CHAT_PINS_SHOWN - 1 }, () => randomUUID().slice(0, 8)),
        ];

        const twicePinned = "twice-pinned";

        yield* db.insert(inboxMessage).values([
          ...roots.slice(1).map((chatId) => ({
            ...template,
            id: randomUUID(),
            chatId,
            clientKey: randomUUID(),
          })),
          {
            ...template,
            id: randomUUID(),
            chatId: twicePinned,
            threadRoot: roots.at(-1) ?? null,
            clientKey: randomUUID(),
          },
        ]);

        yield* db.insert(managerChatPin).values(
          [...roots, twicePinned].map((messageId, at) => ({
            agentId,
            messageId,
            pinnedByKind: MANAGER_CHAT_AUTHOR.PERSON,
            pinnedByUserId: dana,
            pinnedAt: pinnedAt(at),
          })),
        );

        yield* (yield* SqlClient.SqlClient).unsafe("analyze");
        const past = (yield* askPinRows(eli, agentId, "")).threads.sync?.next;
        assert.ok(past !== undefined);
        const newest = yield* sayInChat(dana, agentId, "One more", null);
        yield* pinInChat(dana, agentId, newest, true, pinnedAt(MANAGER_CHAT_PINS_SHOWN + 1));
        const pinned = yield* askMovedPinRows(eli, agentId, past);

        assert.deepEqual(
          [pinned.threads.sync?.past, pinRowsOf(pinned.threads).map((row) => row.rootId)],
          [past, [newest]],
        );

        const next = pinned.threads.sync?.next;
        assert.ok(next !== undefined);
        yield* pinInChat(dana, agentId, twicePinned, false);
        const removed = yield* askMovedPinRows(eli, agentId, next);
        const held = new Set(pinRowsOf(removed.threads).map((row) => row.rootId));

        assert.deepEqual(
          [removed.threads.sync?.past, held.size, held.has(newest), held.has(oldest)],
          [undefined, MANAGER_CHAT_PINS_SHOWN, true, false],
        );
      }),
  );

  it.effect("a pinner's rename reaches a teammate following the Manager's pinned threads", () =>
    Effect.gen(function* () {
      const dana = yield* openUser;
      const eli = yield* openUser;
      const { workspaceId, agentId } = yield* openChat(dana);
      yield* joinWorkspace(workspaceId, eli);
      const root = yield* sayInChat(dana, agentId, "Cut the release?", null);
      yield* pinInChat(eli, agentId, root, true);
      const past = (yield* askPinRows(dana, agentId, "")).threads.sync?.next;
      assert.ok(past !== undefined);

      const db = yield* Database;
      yield* db.update(user).set({ name: "Eli Renamed" }).where(eq(user.id, eli));
      const renamed = yield* askMovedPinRows(dana, agentId, past);

      assert.equal(chatRowOf(renamed.messages, root).pinnedByName, "Eli Renamed");
    }),
  );

  it.effect(
    "a teammate's private Chief of Staff's pinned threads are not found for another member",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { workspaceId } = yield* openChat(dana);
        yield* joinWorkspace(workspaceId, eli);
        const elis = yield* openChiefOfStaff(eli, workspaceId);
        const root = yield* sayInChat(eli, elis.id, "My review notes", null);
        yield* pinInChat(eli, elis.id, root, true);

        const ask = (bearer: string) =>
          askTask({ bearer, taskId: elis.id, path: "/api/live/manager-chat-pin-rows" });

        assert.equal((yield* ask(eli)).status, HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(yield* ask(dana), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });
      }),
  );

  it.effect(
    "a resolve of a replacement ask that has aged out of its item's window still moves its standing in the chat that raised it",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const { chatId, item } = yield* askInChat(dana, agentId);

        yield* postInboxThread(
          { userId: dana, taskId: null, agentId },
          {
            key: chatId,
            title: "App icon: the round one?",
            body: "Here's a rounder icon.",
            ask: {
              type: INBOX_ASK.DECIDE,
              options: [{ label: "Approve the icon" }, { label: "Request changes" }],
            },
          },
        );

        for (let at = 0; at < INBOX_BOUNDS.MAX_MESSAGES_READ; at += 1) {
          yield* postInboxMessage(yield* memberDb(dana), item.id, {
            text: `Note ${at}`,
            clientKey: randomUUID(),
          });
        }

        const db = yield* Database;

        yield* db
          .update(inboxMessage)
          .set({ createdAt: sql`${inboxMessage.createdAt} + interval '1 hour'` })
          .where(and(eq(inboxMessage.itemId, item.id), sql`${inboxMessage.ask} is null`));

        const [held] = yield* db
          .select({ revision: inboxItem.revision })
          .from(inboxItem)
          .where(eq(inboxItem.id, item.id));

        assert.ok(held !== undefined);
        assert.ok(
          Option.isSome(
            yield* closeInboxItemAsMember(
              yield* memberDb(dana),
              item.id,
              held.revision,
              randomUUID(),
            ),
          ),
        );

        const chat = yield* askMessages(
          dana,
          `kind=${THREAD_KEY.CHAT}&id=${agentId}&root=${chatId}`,
          "",
        );

        assert.deepEqual(
          askRowsOf(chat.asks).flatMap((row) =>
            row.item == null ? [] : [[row.item.title, row.item.status]],
          ),
          [["App icon: the round one?", INBOX_STATUS.CLOSED]],
        );
      }),
  );

  it.effect("a thread whose last reply is deleted is answered gone, its reply's row with it", () =>
    Effect.gen(function* () {
      const dana = yield* openUser;
      const { agentId } = yield* openChat(dana);
      const root = yield* sayInChat(dana, agentId, "Cut the release?", null);
      const reply = yield* sayInChat(dana, agentId, "Tonight", root);

      const whole = yield* askThreadRows(dana, "");
      const past = whole.threads.sync?.next;
      assert.ok(past !== undefined);
      const rootMessageIds = threadRowsOf(whole.threads).map((row) => row.rootMessageId);
      const replyMessageId = messageRowsOf(whole.messages).find((row) => row.chatId === reply)?.id;
      assert.ok(replyMessageId !== undefined);

      const db = yield* Database;
      yield* db
        .delete(inboxMessage)
        .where(and(eq(inboxMessage.agentId, agentId), eq(inboxMessage.chatId, reply)));

      const moved = yield* askMovedThreadRows(dana, past);

      assert.deepEqual(
        [threadRowsOf(moved.threads), moved.threads.gone?.toSorted(), moved.messages.gone],
        [[], [...rootMessageIds, replyMessageId].toSorted(), [replyMessageId]],
      );
    }),
  );

  it.effect(
    "a hold no thread moved in ends with no rows, its sync id moved on and no statement run, and a removed reply and a lost workspace still answer after it",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const ben = yield* openUser;
        const eli = yield* openUser;
        const { agentId, workspaceId } = yield* openChat(dana);
        yield* joinWorkspace(workspaceId, ben);
        const root = yield* sayInChat(dana, agentId, "Cut the release?", null);
        const reply = yield* sayInChat(ben, agentId, "Tonight", root);
        yield* sayInChat(ben, agentId, "After the last fix", root);

        const whole = yield* askThreadRows(ben, "");
        const rootMessageIds = threadRowsOf(whole.threads).map((row) => row.rootMessageId);

        const replyMessageId = messageRowsOf(whole.messages).find(
          (row) => row.chatId === reply,
        )?.id;

        assert.ok(rootMessageIds.length === 1 && replyMessageId !== undefined);

        const nothingPast = (answer: typeof whole, past: string) => {
          assert.deepEqual(
            Object.values(answer).map(({ rows, gone, sync }) => [rows, gone, sync?.past]),
            Object.values(answer).map(() => [[], undefined, past]),
          );
          const next = answer.threads.sync?.next;
          assert.ok(next !== undefined && Number(next) > Number(past), "the sync id moved on");

          return next;
        };

        const sql = yield* SqlClient.SqlClient;
        const partsRead: string[] = [];

        const counted = new Proxy(sql, {
          get: (client, key: keyof SqlClient.SqlClient) =>
            key === "unsafe"
              ? (statement: string, params?: readonly unknown[]) => {
                  if (statement.includes("live_statement")) partsRead.push(statement);

                  return client.unsafe(statement, params);
                }
              : client[key],
        });

        const started = whole.threads.sync?.next ?? assert.fail("no sync id");
        yield* startTask(eli, { name: "Another workspace's task" });

        const quiet = nothingPast(
          yield* askMovedThreadRows(ben, started).pipe(
            Effect.provideService(SqlClient.SqlClient, counted),
          ),
          started,
        );

        assert.deepEqual(partsRead, []);

        yield* startTask(dana, { name: "Teammate invitations" });
        const tasked = nothingPast(yield* askMovedThreadRows(ben, quiet), quiet);

        const db = yield* Database;
        yield* db
          .delete(inboxMessage)
          .where(and(eq(inboxMessage.agentId, agentId), eq(inboxMessage.chatId, reply)));

        const removed = yield* askMovedThreadRows(ben, tasked);
        assert.deepEqual(removed.messages.gone, [replyMessageId]);

        yield* db
          .delete(member)
          .where(and(eq(member.organizationId, workspaceId), eq(member.userId, ben)));

        const left = yield* askMovedThreadRows(ben, removed.threads.sync?.next ?? "");
        assert.deepEqual(
          Object.values(left).map(({ rows, sync }) => [rows, sync?.past]),
          Object.values(left).map(() => [[], undefined]),
          "a read that lost its workspace is answered whole, with nothing",
        );
      }),
  );

  it.effect(
    "a Manager's chat carries none of another Manager's asks under the same message id",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const danas = yield* openChat(dana);
        const elis = yield* openChat(eli);
        const { chatId } = yield* askInChat(eli, elis.agentId);

        yield* writeManagerChatMessage(yield* memberDb(dana), {
          agentId: danas.agentId,
          id: chatId,
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.AGENT,
          authorUserId: null,
          authorName: "Chief of Staff",
          text: "Morning.",
          attachments: [],
          inReplyTo: null,
          broadcast: false,
          turnId: null,
          lineId: null,
          now: new Date("2026-11-24T12:00:00Z"),
        });

        const chat = yield* askMessages(dana, `kind=${THREAD_KEY.CHAT}&id=${danas.agentId}`, "");
        assert.deepEqual(chatIdsOf(chat.messages), [chatId]);
        assert.deepEqual(chat.asks?.rows ?? [], []);
      }),
  );

  it.effect(
    "a member of another workspace is refused a Manager's chat, its pins, and an Inbox item, and is answered none of their words",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        yield* openWorkspace(eli);
        const { agentId } = yield* openChat(dana);
        yield* sayInChat(dana, agentId, "Ship the invite table?", null);
        const itemId = yield* openItem(dana);

        const asked = [
          `kind=${THREAD_KEY.CHAT}&id=${agentId}`,
          `kind=${THREAD_KEY.PINNED}&id=${agentId}`,
          `kind=${THREAD_KEY.ITEM}&id=${itemId}`,
        ];

        for (const query of asked) {
          const own = yield* ask({ bearer: dana, path: `/api/live/messages?${query}` });
          assert.equal(own.status, HOSTED_HTTP_STATUS.OK, query);

          const outsider = yield* ask({ bearer: eli, path: `/api/live/messages?${query}` });
          assert.deepEqual(outsider, {
            status: HOSTED_HTTP_STATUS.NOT_FOUND,
            body: { error: HOSTED_API_ERROR.NOT_FOUND },
          });
        }

        const chat = yield* askMessages(dana, `kind=${THREAD_KEY.CHAT}&id=${agentId}`, "");
        assert.equal(chat.messages.rows?.length, 1);
        const item = yield* askMessages(dana, `kind=${THREAD_KEY.ITEM}&id=${itemId}`, "");
        assert.ok((item.messages.rows ?? []).length > 0);
      }),
  );

  it.effect(
    "a Manager's chat answers its threads' newest replies whole beside its top-level messages, and past its sync id a new reply once",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const query = `kind=${THREAD_KEY.CHAT}&id=${agentId}`;
        const root = yield* sayInChat(dana, agentId, "Ship the invite table?", null);
        const other = yield* sayInChat(dana, agentId, "And the billing page?", null);
        const db = yield* Database;

        yield* db.insert(inboxMessage).values(
          Array.from({ length: MESSAGES_REPLIES }, (_, at) => ({
            author: INBOX_MESSAGE_AUTHOR.MEMBER,
            userId: dana,
            authorName: "Test User",
            text: `Reply ${at}`,
            agentId,
            chatId: `reply-${at}`,
            threadRoot: root,
            clientKey: `reply-${at}`,
            createdAt: new Date("2026-11-24T12:00:00Z"),
          })),
        );

        const answer = yield* sayInChat(dana, agentId, "Next week.", other);
        const newest = yield* sayInChat(dana, agentId, "Yes, behind the flag.", root);

        const whole = yield* askMessages(dana, query, "");
        assert.deepEqual(chatIdsOf(whole.messages), [root, other].toSorted());
        const replies = messageRowsOf(whole.replies ?? {});
        assert.equal(replies.length, MESSAGES_REPLIES + 1);
        assert.equal(chatRowOf(whole.replies ?? {}, answer).threadRoot, other);
        assert.equal(chatRowOf(whole.replies ?? {}, newest).threadRoot, root);
        assert.ok(!replies.some((row) => row.chatId === "reply-0"));

        const thread = yield* askMessages(dana, `${query}&root=${root}`, "");
        assert.deepEqual(thread.replies?.rows, []);

        const past = whole.messages.sync?.next ?? assert.fail("no sync id");
        const later = yield* sayInChat(dana, agentId, "Moved to Monday.", other);
        const moved = yield* askMovedMessages(dana, query, past);
        assert.equal(chatRowOf(moved.messages, later).threadRoot, other);
        assert.deepEqual(moved.replies?.rows, []);
      }),
  );

  it.effect(
    "a private Manager's replies reach a teammate in no row and no gone id of any chat they follow, a member once invited, and no longer once taken off",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { workspaceId, agentId: shared } = yield* openChat(dana);
        yield* joinWorkspace(workspaceId, eli);
        const manager = yield* openPrivateManager(dana, workspaceId);
        const open = `kind=${THREAD_KEY.CHAT}&id=${shared}`;
        const hidden = `kind=${THREAD_KEY.CHAT}&id=${manager.id}`;
        const root = yield* sayInChat(dana, manager.id, "Raise at what price?", null);
        const reply = yield* sayInChat(dana, manager.id, "Forty.", root);
        const openRoot = yield* sayInChat(dana, shared, "Ship the invite table?", null);
        const openReply = yield* sayInChat(dana, shared, "Yes.", openRoot);

        const own = yield* askMessages(dana, hidden, "");
        assert.deepEqual(chatIdsOf(own.replies ?? {}), [reply]);
        const replyId = chatRowOf(own.replies ?? {}, reply).id;
        const past = own.messages.sync?.next ?? assert.fail("no sync id");

        const refused = {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        };

        const refusals = [
          hidden,
          `${hidden}&root=${root}`,
          `${hidden}&sync=`,
          `${hidden}&sync=${past}`,
        ];

        for (const query of refusals) {
          assert.deepEqual(
            yield* ask({ bearer: eli, path: `/api/live/messages?${query}` }),
            refused,
            query,
          );
        }

        const whole = yield* askMessages(eli, open, "");
        assert.deepEqual(chatIdsOf(whole.replies ?? {}), [openReply]);
        const db = yield* Database;
        const secret = yield* sayInChat(dana, manager.id, "Make it fifty.", root);
        yield* db.delete(inboxMessage).where(eq(inboxMessage.id, replyId));
        const openLater = yield* sayInChat(dana, shared, "Tonight.", openRoot);

        const moved = yield* askMovedMessages(
          eli,
          open,
          whole.messages.sync?.next ?? assert.fail("no sync id"),
        );

        assert.deepEqual(chatIdsOf(moved.messages), [openRoot, openLater].toSorted());

        for (const part of Object.values(moved)) {
          assert.deepEqual(part?.gone ?? [], []);
          assert.ok(!JSON.stringify(part).includes(secret));
        }

        yield* joinManager(manager.id, eli);
        const joined = yield* askMessages(eli, hidden, "");
        assert.deepEqual(chatIdsOf(joined.replies ?? {}), [secret]);

        yield* db.delete(managerMember).where(eq(managerMember.userId, eli));
        assert.deepEqual(
          yield* ask({ bearer: eli, path: `/api/live/messages?${hidden}&sync=` }),
          refused,
        );
      }),
  );

  it.effect(
    "a Manager's pinned read answers each pinned thread's root, pinned replies and latest replies, then past its sync id a newly pinned reply's whole thread, a new reply, and an unpin",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const query = `kind=${THREAD_KEY.PINNED}&id=${agentId}`;
        const root = yield* sayInChat(dana, agentId, "Ship the invite table?", null);
        const replies: string[] = [];

        for (const text of ["One", "Two", "Three", "Four", "Five"])
          replies.push(yield* sayInChat(dana, agentId, text, root));

        const [early = "", passed = "", ...latest] = replies;
        const other = yield* sayInChat(dana, agentId, "And the billing page?", null);
        const answer = yield* sayInChat(dana, agentId, "Next week.", other);
        yield* pinInChat(dana, agentId, early, true);

        const whole = yield* askMessages(dana, query, "");
        assert.deepEqual(chatIdsOf(whole.messages), [root, early, ...latest].toSorted());
        assert.ok(!chatIdsOf(whole.messages).includes(passed));

        yield* pinInChat(dana, agentId, answer, true);

        const pinned = yield* askMovedMessages(
          dana,
          query,
          whole.messages.sync?.next ?? assert.fail("no sync id"),
        );

        assert.deepEqual(chatIdsOf(pinned.messages), [other, answer].toSorted());
        assert.notEqual(chatRowOf(pinned.messages, answer).pinnedAt, null);

        const later = yield* sayInChat(dana, agentId, "Moved to Monday.", other);
        yield* pinInChat(dana, agentId, early, false);

        const moved = yield* askMovedMessages(
          dana,
          query,
          pinned.messages.sync?.next ?? assert.fail("no sync id"),
        );

        assert.equal(chatRowOf(moved.messages, later).threadRoot, other);
        assert.equal(chatRowOf(moved.messages, early).pinnedAt, null);
      }),
  );

  it.effect(
    "a thread's reader past its sync id is answered the files of an ask that moved, then a file that moved while its message stood still, and never one on another thread's ask",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const root = yield* sayInChat(dana, agentId, "Draw the icon.", null);
        const elsewhere = yield* sayInChat(dana, agentId, "And the banner.", null);
        const query = `kind=${THREAD_KEY.CHAT}&id=${agentId}&root=${root}`;
        const db = yield* Database;

        const askWithFile = (key: string) =>
          Effect.gen(function* () {
            const posted = yield* postInboxThread(
              { userId: dana, taskId: null, agentId },
              {
                key,
                title: "Sign off?",
                body: "Here it is.",
                ask: { type: INBOX_ASK.DECIDE, options: [{ label: "Yes" }, { label: "No" }] },
              },
            );

            const itemId = Result.getOrThrow(posted).id;

            const [message] = yield* db
              .select({ id: inboxMessage.id })
              .from(inboxMessage)
              .where(eq(inboxMessage.itemId, itemId));

            const messageId = message?.id ?? assert.fail("no ask");

            const [file] = yield* db
              .insert(attachment)
              .values({
                inboxItemId: itemId,
                inboxMessageId: messageId,
                kind: INBOX_ATTACHMENT_KIND.MESSAGE,
                name: "icon.png",
                position: 0,
                contentType: "image/png",
                blobKey: "attachments/live-messages-test",
                byteCount: 3,
                createdAt: new Date(),
              })
              .returning({ id: attachment.id });

            return { messageId, fileId: file?.id ?? assert.fail("no file") };
          });

        const filesOf = (part: { readonly rows?: readonly unknown[] }) =>
          Schema.decodeUnknownSync(MESSAGES_READ.rows.fields.files)(part.rows ?? []).map((row) => [
            row.attachmentId,
            row.width,
          ]);

        const { messageId, fileId } = yield* askWithFile(root);
        const other = yield* askWithFile(elsewhere);
        const whole = yield* askMessages(dana, query, "");
        assert.deepEqual(filesOf(whole.files), [[fileId, null]]);

        yield* db
          .update(inboxMessage)
          .set({ editedAt: new Date("2026-11-24T12:05:00Z") })
          .where(inArray(inboxMessage.id, [messageId, other.messageId]));

        const edited = yield* askMovedMessages(
          dana,
          query,
          whole.files.sync?.next ?? assert.fail("no sync id"),
        );

        assert.deepEqual(filesOf(edited.files), [[fileId, null]]);

        yield* db
          .update(attachment)
          .set({ width: 640 })
          .where(inArray(attachment.id, [fileId, other.fileId]));

        const measured = yield* askMovedMessages(
          dana,
          query,
          edited.files.sync?.next ?? assert.fail("no sync id"),
        );

        assert.deepEqual(askRowsOf(measured.asks), []);
        assert.deepEqual(filesOf(measured.files), [[fileId, 640]]);
      }),
  );

  it.effect(
    "a thread named by one of its replies is answered whole, as by its root, and an id its chat does not hold is answered nothing",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const { agentId: elsewhere } = yield* openChat(dana);
        const root = yield* sayInChat(dana, agentId, "Ship the invite table?", null);
        const first = yield* sayInChat(dana, agentId, "Yes, behind the flag.", root);
        const second = yield* sayInChat(dana, agentId, "Tonight.", root);
        yield* sayInChat(dana, agentId, "And the banner?", null);
        const foreignRoot = yield* sayInChat(dana, elsewhere, "Another chat.", null);
        const foreign = yield* sayInChat(dana, elsewhere, "Its reply.", foreignRoot);

        const threadBy = (named: string) =>
          Effect.map(
            askMessages(dana, `kind=${THREAD_KEY.CHAT}&id=${agentId}&root=${named}`, ""),
            ({ messages }) => chatIdsOf(messages),
          );

        const whole = [root, first, second].toSorted();
        assert.deepEqual(yield* threadBy(first), whole);
        assert.deepEqual(yield* threadBy(root), whole);
        assert.deepEqual(yield* threadBy(foreign), []);
        assert.deepEqual(yield* threadBy("unknown"), []);
      }),
  );

  it.effect(
    "a thread named by a reply older than its newest page is answered that reply and the root beside the page",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const root = yield* sayInChat(dana, agentId, "Ship the invite table?", null);
        const named = yield* sayInChat(dana, agentId, "Yes, behind the flag.", root);
        const skipped = yield* sayInChat(dana, agentId, "Tonight.", root);

        const newest = yield* Effect.forEach(
          Array.from({ length: MESSAGES_PAGE + 1 }, (_, at) => `Step ${at}`),
          (text) => sayInChat(dana, agentId, text, root),
        );

        const query = `kind=${THREAD_KEY.CHAT}&id=${agentId}&root=${named}`;
        const { messages } = yield* askMessages(dana, query, "");
        assert.deepEqual(chatIdsOf(messages), [root, named, ...newest].toSorted());

        const before = chatRowOf(messages, newest[0] ?? assert.fail("no reply")).seq;
        const older = yield* askMessages(dana, `${query}&before=${before}`);
        assert.deepEqual(chatIdsOf(older.messages), [root, named, skipped].toSorted());
      }),
  );

  it.effect(
    "a thread's reader past its sync id is answered a new reply and its root with the reply counted and a reaction on it, and a deleted reply gone",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const root = yield* sayInChat(dana, agentId, "Ship the invite table?", null);
        const query = `kind=${THREAD_KEY.CHAT}&id=${agentId}&root=${root}`;

        const whole = yield* askMessages(dana, query, "");
        assert.deepEqual(chatIdsOf(whole.messages), [root]);
        assert.equal(chatRowOf(whole.messages, root).thread, null);
        const past = whole.messages.sync?.next;
        assert.ok(past !== undefined);

        const reply = yield* sayInChat(dana, agentId, "Yes, behind the flag.", root);

        yield* reactManagerChat(dana, {
          agentId,
          messageId: root,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          kind: MANAGER_CHAT_REACTION.THUMBS_UP,
          emoji: "👍",
          reacted: true,
          now: new Date("2026-11-24T12:01:00Z"),
        });

        const moved = yield* askMovedMessages(dana, query, past);
        assert.equal(moved.messages.sync?.past, past);
        assert.deepEqual(chatIdsOf(moved.messages), [root, reply].toSorted());
        const answeredRoot = chatRowOf(moved.messages, root);
        assert.equal(answeredRoot.thread?.count, 1);
        assert.deepEqual(answeredRoot.reactionKinds, [MANAGER_CHAT_REACTION.THUMBS_UP]);
        assert.equal(chatRowOf(moved.messages, reply).threadRoot, root);

        const replyId = chatRowOf(moved.messages, reply).id;
        const next = moved.messages.sync?.next;
        assert.ok(next !== undefined);
        const db = yield* Database;
        yield* db.delete(inboxMessage).where(eq(inboxMessage.id, replyId));

        const deleted = yield* askMovedMessages(dana, query, next);
        assert.deepEqual(deleted.messages.gone, [replyId]);
        assert.equal(chatRowOf(deleted.messages, root).thread, null);
      }),
  );

  it.effect(
    "a thread's reader past its sync id, by its root or a reply, is answered its own new reply and none of another thread's, while the chat's reader is answered both",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const chat = `kind=${THREAD_KEY.CHAT}&id=${agentId}`;
        const root = yield* sayInChat(dana, agentId, "Ship the invite table?", null);
        const named = yield* sayInChat(dana, agentId, "Yes, behind the flag.", root);
        const other = yield* sayInChat(dana, agentId, "And the billing page?", null);
        const queries = [`${chat}&root=${root}`, `${chat}&root=${named}`, chat];

        const pasts = yield* Effect.forEach(queries, (query) =>
          Effect.map(
            askMessages(dana, query, ""),
            ({ messages }) => messages.sync?.next ?? assert.fail("no sync id"),
          ),
        );

        const movedPast = Effect.forEach(queries, (query, at) =>
          Effect.map(
            askMovedMessages(dana, query, pasts[at] ?? assert.fail("no sync id")),
            ({ messages }) => ({ chatIds: chatIdsOf(messages), gone: messages.gone ?? [] }),
          ),
        );

        const elsewhere = yield* sayInChat(dana, agentId, "Next week.", other);
        const top = yield* sayInChat(dana, agentId, "And the banner?", null);
        const outside = { chatIds: [other, elsewhere, top].toSorted(), gone: [] };
        const nothing = { chatIds: [], gone: [] };
        assert.deepEqual(yield* movedPast, [nothing, nothing, outside]);

        const reply = yield* sayInChat(dana, agentId, "Tonight.", root);
        const own = { chatIds: [root, reply].toSorted(), gone: [] };
        const both = { chatIds: [...own.chatIds, ...outside.chatIds].toSorted(), gone: [] };
        assert.deepEqual(yield* movedPast, [own, own, both]);
      }),
  );

  it.effect(
    "an Inbox item's reader is answered a reply on it, and nothing and none gone for a reply on another item of the same agent",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const agentId = yield* openTaskAgent(dana, started.workspaceId, started.id);

        const [shown, other] = yield* Effect.forEach(["review", "expiry"], (key) =>
          Effect.map(
            postInboxThread(
              { userId: dana, taskId: started.id, agentId },
              { key, title: `Thread ${key}`, body: "It is up." },
            ),
            (posted) => Result.getOrThrow(posted).id,
          ),
        );

        assert.ok(shown !== undefined && other !== undefined);
        const query = `kind=${THREAD_KEY.ITEM}&id=${shown}`;
        const whole = yield* askMessages(dana, query, "");
        const past = whole.messages.sync?.next;
        assert.ok(past !== undefined);

        yield* postInboxMessage(yield* memberDb(dana), other, {
          text: "Elsewhere",
          clientKey: randomUUID(),
        });
        const quiet = yield* askMovedMessages(dana, query, past);
        assert.deepEqual(idsOf(quiet.messages), []);
        assert.equal(quiet.messages.gone, undefined);

        yield* postInboxMessage(yield* memberDb(dana), shown, {
          text: "Looks right",
          clientKey: randomUUID(),
        });
        const moved = yield* askMovedMessages(dana, query, past);
        assert.deepEqual(textsOf(moved.messages), ["Looks right"]);
        assert.equal(moved.messages.gone, undefined);
      }),
  );

  it.effect(
    "a coding agent's Inbox thread carries a reaction and a pin given by its message's own id, and its reader is answered them live",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const started = yield* startTask(dana, { name: "Queue split" });
        const coder = yield* openTaskAgent(dana, started.workspaceId, started.id);

        const item = Result.getOrThrow(
          yield* postInboxThread(
            { userId: dana, taskId: started.id, agentId: coder },
            { key: "queue", title: "Which queue?", body: "Fast or slow?" },
          ),
        );

        const query = `kind=${THREAD_KEY.ITEM}&id=${item.id}`;
        const whole = yield* askMessages(dana, query, "");
        const [asked] = messageRowsOf(whole.messages);
        assert.ok(asked !== undefined);
        assert.deepEqual([asked.chatId, asked.reactionKinds], [null, []]);
        const past = whole.messages.sync?.next;
        assert.ok(past !== undefined);

        yield* reactMessage(dana, {
          agentId: coder,
          messageId: asked.id,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          kind: "thumbsup::skin-tone-4",
          emoji: "👍🏽",
          reacted: true,
          now: new Date("2026-11-24T12:01:00Z"),
        });
        yield* pinMessage(dana, {
          agentId: coder,
          messageId: asked.id,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          pinned: true,
          now: new Date("2026-11-24T12:02:00Z"),
        });

        const moved = yield* askMovedMessages(dana, query, past);
        const [marked] = messageRowsOf(moved.messages);
        assert.deepEqual(
          [marked?.id, marked?.reactionKinds, marked?.reactionEmoji, marked?.reactionsReacted],
          [asked.id, ["thumbsup::skin-tone-4"], ["👍🏽"], [true]],
        );
        assert.equal(marked?.pinnedById, dana);
      }),
  );

  it.effect(
    "a pin given to an Inbox reply by its own id stands among its Manager's pins once the reply joins the chat",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);

        const item = Result.getOrThrow(
          yield* postInboxThread(
            { userId: dana, taskId: null, agentId },
            { key: "rollout", title: "Roll it out?", body: "It is behind the flag." },
          ),
        );

        const replyId = randomUUID();
        yield* postInboxMessage(yield* memberDb(dana), item.id, {
          text: "Ship it",
          clientKey: randomUUID(),
          id: replyId,
        });
        yield* pinMessage(dana, {
          agentId,
          messageId: replyId,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          pinned: true,
          now: new Date("2026-11-24T12:01:00Z"),
        });

        const chatId = randomUUID().slice(0, 8);
        yield* writeManagerChatMessage(yield* memberDb(dana), {
          agentId,
          id: chatId,
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: dana,
          authorName: "Test User",
          text: "Ship it",
          attachments: [],
          inReplyTo: null,
          inboxMessageId: replyId,
          broadcast: false,
          turnId: null,
          lineId: null,
          now: new Date("2026-11-24T12:02:00Z"),
        });

        const pinned = yield* askPinRows(dana, agentId, "");
        assert.deepEqual(
          pinRowsOf(pinned.threads).map((row) => row.rootId),
          [chatId],
        );
      }),
  );

  it.effect(
    "an Inbox item's reader is answered a reaction on its reply that stands in its Manager's chat",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);

        const item = Result.getOrThrow(
          yield* postInboxThread(
            { userId: dana, taskId: null, agentId },
            { key: "rollout", title: "Roll it out?", body: "It is behind the flag." },
          ),
        );

        const replyId = randomUUID();
        yield* postInboxMessage(yield* memberDb(dana), item.id, {
          text: "Ship it",
          clientKey: randomUUID(),
          id: replyId,
        });

        const chatId = randomUUID().slice(0, 8);
        yield* writeManagerChatMessage(yield* memberDb(dana), {
          agentId,
          id: chatId,
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: dana,
          authorName: "Test User",
          text: "Ship it",
          attachments: [],
          inReplyTo: null,
          inboxMessageId: replyId,
          broadcast: false,
          turnId: null,
          lineId: null,
          now: new Date("2026-11-24T12:00:00Z"),
        });

        const query = `kind=${THREAD_KEY.ITEM}&id=${item.id}`;
        const whole = yield* askMessages(dana, query, "");
        assert.deepEqual(chatRowOf(whole.messages, chatId).reactionKinds, []);
        const past = whole.messages.sync?.next;
        assert.ok(past !== undefined);

        yield* reactManagerChat(dana, {
          agentId,
          messageId: chatId,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          kind: MANAGER_CHAT_REACTION.THUMBS_UP,
          emoji: "👍",
          reacted: true,
          now: new Date("2026-11-24T12:01:00Z"),
        });

        const moved = yield* askMovedMessages(dana, query, past);
        assert.deepEqual(chatRowOf(moved.messages, chatId).reactionKinds, [
          MANAGER_CHAT_REACTION.THUMBS_UP,
        ]);
      }),
  );

  it.effect(
    "a chat's reader is answered a root again when a Slack thread claims it, and when the Manager that reacted to it is renamed",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { workspaceId, agentId } = yield* openChat(dana);
        const root = yield* sayInChat(dana, agentId, "Cut the release?", null);

        yield* reactManagerChat(dana, {
          agentId,
          messageId: root,
          by: MANAGER_CHAT_AUTHOR.AGENT,
          kind: MANAGER_CHAT_REACTION.THUMBS_UP,
          emoji: "👍",
          reacted: true,
          now: new Date("2026-11-24T12:01:00Z"),
        });

        const slackThread = { organizationId: workspaceId, channelId: "C0001", threadTs: "1.1" };
        yield* linkSlackInstallation({
          organizationId: workspaceId,
          teamId: "T0001",
          teamName: "Team",
          teamUrl: "https://team.slack.com/",
          userId: dana,
        });
        yield* recordSlackAgentThread({
          ...slackThread,
          agentId,
          userId: dana,
          origin: SLACK_THREAD_ORIGIN.START,
        });

        const query = `kind=${THREAD_KEY.CHAT}&id=${agentId}`;
        const whole = yield* askMessages(dana, query, "");
        assert.equal(chatRowOf(whole.messages, root).slackMirrored, false);
        const past = whole.messages.sync?.next;
        assert.ok(past !== undefined);

        yield* claimSlackThreadChatRoot({ ...slackThread, agentId, root });
        const claimed = yield* askMovedMessages(dana, query, past);
        assert.equal(chatRowOf(claimed.messages, root).slackMirrored, true);
        const claimedPast = claimed.messages.sync?.next;
        assert.ok(claimedPast !== undefined);

        yield* renameAgentCommitted(yield* memberDb(dana), agentId, "Release Manager");
        const renamed = yield* askMovedMessages(dana, query, claimedPast);
        assert.deepEqual(chatRowOf(renamed.messages, root).reactorNames, ["Release Manager"]);
      }),
  );

  it.effect(
    "a chat's reader is answered the roots a teammate reacted to or replied under again when the teammate renames themselves",
    () =>
      Effect.gen(function* () {
        const [dana, eli] = [yield* openUser, yield* openUser];
        const { workspaceId, agentId } = yield* openChat(dana);
        yield* joinWorkspace(workspaceId, eli);
        const root = yield* sayInChat(dana, agentId, "Cut the release?", null);
        const asked = yield* sayInChat(dana, agentId, "Who takes the notes?", null);
        yield* sayInChat(eli, agentId, "I will", asked);

        yield* reactManagerChat(eli, {
          agentId,
          messageId: root,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          kind: MANAGER_CHAT_REACTION.THUMBS_UP,
          emoji: "👍",
          reacted: true,
          now: new Date("2026-11-24T12:01:00Z"),
        });

        const query = `kind=${THREAD_KEY.CHAT}&id=${agentId}`;
        const whole = yield* askMessages(dana, query, "");
        assert.equal(chatRowOf(whole.messages, root).reactorUserIds[0], eli);
        const past = whole.messages.sync?.next;
        assert.ok(past !== undefined);

        const db = yield* Database;
        yield* db.update(user).set({ name: "Eli Renamed" }).where(eq(user.id, eli));
        const renamed = yield* askMovedMessages(dana, query, past);
        assert.deepEqual(chatRowOf(renamed.messages, root).reactorNames, ["Eli Renamed"]);
        assert.deepEqual(
          chatRowOf(renamed.messages, asked).thread?.repliers.map((replier) => replier.name),
          ["Eli Renamed"],
        );
      }),
  );

  it.effect(
    "a chat pages newest first with a token to the older rest, a before page answers only older rows, and a held reader who leaves the workspace is answered whole and empty",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { workspaceId, agentId } = yield* openChat(dana);

        const said = yield* Effect.forEach(
          Array.from({ length: MESSAGES_PAGE + 2 }, (_, at) => `Step ${at}`),
          (text) => sayInChat(dana, agentId, text, null),
        );

        const query = `kind=${THREAD_KEY.CHAT}&id=${agentId}`;
        const first = yield* askMessages(dana, query, "", LIVE_FIRST_PAGE);
        assert.deepEqual(chatIdsOf(first.messages), said.slice(2).toSorted());
        const token = first.messages.sync?.page;
        assert.ok(token !== undefined);

        const rest = yield* askMessages(dana, query, "", token);
        assert.deepEqual(chatIdsOf(rest.messages), said.slice(0, 2).toSorted());
        assert.equal(rest.messages.sync?.page, undefined);

        const third = chatRowOf(first.messages, said[2] ?? "");
        const older = yield* askMessages(dana, `${query}&before=${third.seq}`, "");
        assert.deepEqual(chatIdsOf(older.messages), said.slice(0, 2).toSorted());

        const past = first.messages.sync?.next;
        assert.ok(past !== undefined);
        const held = yield* Effect.forkChild(askMessages(dana, query, past));
        yield* TestClock.adjust(Duration.seconds(1));
        yield* leaveWorkspace(workspaceId, dana);
        yield* TestClock.adjust(Duration.seconds(25));
        const left = yield* Fiber.join(held);
        assert.equal(left.messages.sync?.past, undefined);
        assert.deepEqual(idsOf(left.messages), []);
      }),
  );
});

const QUOTED = {
  authorKind: MANAGER_CHAT_AUTHOR.PERSON,
  authorName: "Dana",
  at: Date.parse("2026-12-20T10:00:00Z"),
  sourceKind: MESSAGE_PREVIEW_SOURCE.CHAT,
  sourceName: "Ops",
} as const;

const keepQuote = (holder: LinkedMessageKey, linked: LinkedMessageKey, text: string) =>
  keepMessageQuotes(
    [{ holder, linked, preview: { ...QUOTED, text } }],
    new Date("2026-12-20T10:00:00Z"),
  );

const quotesPath = ({ agentId, messageId }: LinkedMessageKey) =>
  `/api/live/message-quotes?id=${agentId}&message=${messageId}`;

const askQuotes = (bearer: string, holder: LinkedMessageKey, sync: string) =>
  Effect.gen(function* () {
    const asked = yield* Effect.forkChild(askHeld(bearer, quotesPath(holder), sync));
    yield* TestClock.adjust(Duration.seconds(55));
    const body = yield* Fiber.join(asked);

    return Schema.decodeUnknownSync(MESSAGE_QUOTES_READ.answer)(body).queries.holders;
  });

const syncOf = (part: { readonly sync?: { readonly next: string } }) =>
  part.sync?.next ?? assert.fail("no sync id");

const quotedIn = (part: { readonly rows?: readonly unknown[] }, linked: LinkedMessageKey) =>
  messageQuoteOf(
    Schema.decodeUnknownSync(MESSAGE_QUOTES_READ.rows.fields.holders)(part.rows ?? []),
    linked,
  )?.text;

const NOT_FOUND = {
  status: HOSTED_HTTP_STATUS.NOT_FOUND,
  body: { error: HOSTED_API_ERROR.NOT_FOUND },
};

it.layer(getTestDB())("the copies kept with a message", (it) => {
  it.effect(
    "land live as they are kept and leave as they are deleted, and another message's never show, not even as gone",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const { agentId } = yield* openChat(dana);
        const holder = { agentId, messageId: yield* sayInChat(dana, agentId, "See this", null) };
        const other = { agentId, messageId: yield* sayInChat(dana, agentId, "And this", null) };
        const linked = { agentId: randomUUID(), messageId: "e5f6a7b8" };

        const none = yield* askQuotes(dana, holder, "");
        assert.deepEqual(none.rows, []);

        yield* keepQuote(other, linked, "Kept elsewhere");
        const beside = yield* askQuotes(dana, holder, syncOf(none));
        assert.deepEqual([beside.rows, beside.gone ?? []], [[], []]);

        yield* keepQuote(holder, linked, "Can you make me an admin?");
        const kept = yield* askQuotes(dana, holder, syncOf(beside));
        assert.equal(kept.sync?.past, syncOf(beside));
        assert.equal(quotedIn(kept, linked), "Can you make me an admin?");

        const db = yield* Database;
        yield* db.delete(messageQuote).where(eq(messageQuote.holderAgentId, agentId));
        const gone = yield* askQuotes(dana, holder, syncOf(kept));
        assert.deepEqual([gone.rows, gone.gone], [[], [holder.messageId]]);
      }),
  );

  it.effect(
    "read to whoever reads the message that holds them, and are refused to a teammate outside its private Manager and to a stranger",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const stranger = yield* openUser;
        yield* openWorkspace(stranger);
        const { workspaceId, agentId: shared } = yield* openChat(dana);
        yield* joinWorkspace(workspaceId, eli);
        const secret = yield* openPrivateManager(dana, workspaceId);
        const chief = yield* openChiefOfStaff(dana, workspaceId);
        const linked = { agentId: randomUUID(), messageId: "e5f6a7b8" };

        const heldBy = (agentId: string) =>
          Effect.gen(function* () {
            const holder = { agentId, messageId: yield* sayInChat(dana, agentId, "See", null) };
            yield* keepQuote(holder, linked, "Raise at forty.");

            return holder;
          });

        const open = yield* heldBy(shared);
        const closed = [yield* heldBy(secret.id), yield* heldBy(chief.id)];

        for (const holder of [open, ...closed])
          assert.equal(quotedIn(yield* askQuotes(dana, holder, ""), linked), "Raise at forty.");
        assert.equal(quotedIn(yield* askQuotes(eli, open, ""), linked), "Raise at forty.");

        for (const [bearer, holders] of [
          [eli, closed],
          [stranger, [open, ...closed]],
        ] as const) {
          for (const holder of holders) {
            for (const sync of ["", "&sync=", "&sync=1"]) {
              assert.deepEqual(
                yield* ask({ bearer, path: `${quotesPath(holder)}${sync}` }),
                NOT_FOUND,
              );
            }
          }
        }

        const borrowed = { agentId: shared, messageId: closed[0]?.messageId ?? "" };
        assert.deepEqual((yield* askQuotes(eli, borrowed, "")).rows, []);
      }),
  );

  it.effect(
    "of an Inbox message read by its own id, whichever id they were kept under, and empty live only while its task is out of the reader's reach",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { workspaceId, agentId } = yield* openChat(dana);
        yield* joinWorkspace(workspaceId, eli);
        const task = yield* createTask(dana, { organizationId: workspaceId, name: "Hiring" });
        const itemId = yield* openInboxItem(dana, workspaceId, task.id, agentId, true);
        const db = yield* Database;
        const chatId = "c1c1c1c1";

        const [message] = yield* db
          .update(inboxMessage)
          .set({ chatId, agentId, authorName: "Ops" })
          .where(eq(inboxMessage.itemId, itemId))
          .returning({ id: inboxMessage.id });

        const holder = { agentId, messageId: message?.id ?? assert.fail("no message") };
        const byRow = { agentId: randomUUID(), messageId: "e5f6a7b8" };
        const byChat = { agentId: randomUUID(), messageId: "a9b8c7d6" };
        yield* keepQuote(holder, byRow, "By row");
        yield* keepQuote({ agentId, messageId: chatId }, byChat, "By chat");

        const whole = yield* askQuotes(eli, holder, "");
        assert.deepEqual([quotedIn(whole, byRow), quotedIn(whole, byChat)], ["By row", "By chat"]);

        yield* db
          .update(inboxMessage)
          .set({ chatId: null, agentId: null })
          .where(eq(inboxMessage.id, holder.messageId));
        const secret = yield* openPrivateManager(dana, workspaceId);
        const past = syncOf(yield* askQuotes(eli, holder, ""));
        yield* db
          .update(taskTable)
          .set({ managerAgentId: secret.id })
          .where(eq(taskTable.id, task.id));

        const lost = yield* askQuotes(eli, holder, past);
        assert.deepEqual([lost.rows, lost.sync?.past], [[], undefined]);
        assert.equal(quotedIn(yield* askQuotes(dana, holder, ""), byRow), "By row");

        yield* db
          .update(taskTable)
          .set({ managerAgentId: agentId })
          .where(eq(taskTable.id, task.id));
        const regained = yield* askQuotes(eli, holder, syncOf(lost));
        assert.equal(quotedIn(regained, byRow), "By row");
      }),
  );

  it.effect("of a kept Inbox message leave with the chat thread they were kept in", () =>
    Effect.gen(function* () {
      const dana = yield* openUser;
      const { workspaceId, agentId } = yield* openChat(dana);
      const itemId = yield* openInboxItem(dana, workspaceId, null, agentId, false);
      const db = yield* Database;
      const root = yield* sayInChat(dana, agentId, "The plan", null);
      const chatId = yield* sayInChat(dana, agentId, "See this", root);

      const [message] = yield* db
        .update(inboxMessage)
        .set({ itemId })
        .where(eq(inboxMessage.chatId, chatId))
        .returning({ id: inboxMessage.id });

      const holder = { agentId, messageId: message?.id ?? assert.fail("no message") };
      const linked = { agentId: randomUUID(), messageId: "e5f6a7b8" };
      yield* keepQuote({ agentId, messageId: chatId }, linked, "By chat");
      const kept = yield* askQuotes(dana, holder, "");
      assert.equal(quotedIn(kept, linked), "By chat");

      const deleted = yield* deleteOwnManagerChatThread(yield* memberDb(dana), agentId, root);
      assert.ok(Option.isSome(deleted));
      const left = yield* askQuotes(dana, holder, syncOf(kept));
      assert.deepEqual([left.rows, left.sync?.past], [[], undefined]);
    }),
  );

  it.effect("of an agent's line leave as the line is withdrawn", () =>
    Effect.gen(function* () {
      const dana = yield* openUser;
      const { agentId } = yield* openChat(dana);
      const db = yield* Database;

      const [chat] = yield* db
        .select({ conversationId: agentTable.conversationId })
        .from(agentTable)
        .where(eq(agentTable.id, agentId));

      const holder = { agentId, messageId: "line-1" };

      yield* db.insert(messages).values({
        conversationId: chat?.conversationId ?? assert.fail("no conversation"),
        seq: 1,
        clientId: holder.messageId,
        role: MESSAGE_ROLE.USER,
        parts: [{ type: "text", text: "See this" }],
        metadata: { channel: MESSAGE_CHANNEL.AGENT_MESSAGE },
        sender: MESSAGE_SENDER.AGENT,
        senderAgentId: randomUUID(),
        placedAt: new Date("2026-12-20T10:00:00Z"),
      });
      const linked = { agentId: randomUUID(), messageId: "e5f6a7b8" };
      yield* keepQuote(holder, linked, "From the line");
      const kept = yield* askQuotes(dana, holder, "");
      assert.equal(quotedIn(kept, linked), "From the line");

      yield* db
        .update(messages)
        .set({ withdrawnAt: new Date("2026-12-20T11:00:00Z") })
        .where(eq(messages.clientId, holder.messageId));
      const left = yield* askQuotes(dana, holder, syncOf(kept));
      assert.deepEqual([left.rows, left.sync?.past], [[], undefined]);
    }),
  );

  it.effect("answer a hidden message's id just as an id no message has", () =>
    Effect.gen(function* () {
      const dana = yield* openUser;
      const eli = yield* openUser;
      const { workspaceId, agentId } = yield* openChat(dana);
      yield* joinWorkspace(workspaceId, eli);
      const secret = yield* openPrivateManager(dana, workspaceId);
      const task = yield* createTask(dana, { organizationId: workspaceId, name: "Hiring" });
      const db = yield* Database;
      yield* db
        .update(taskTable)
        .set({ managerAgentId: secret.id })
        .where(eq(taskTable.id, task.id));
      const itemId = yield* openInboxItem(dana, workspaceId, task.id, agentId, false);

      const [message] = yield* db
        .select({ id: inboxMessage.id })
        .from(inboxMessage)
        .where(eq(inboxMessage.itemId, itemId));

      const linked = { agentId: randomUUID(), messageId: "e5f6a7b8" };
      const hidden = { agentId, messageId: message?.id ?? assert.fail("no message") };
      yield* keepQuote(hidden, linked, "Raise at forty.");
      const past = syncOf(yield* askQuotes(eli, hidden, ""));
      yield* keepQuote({ agentId, messageId: "d4d4d4d4" }, linked, "Elsewhere");

      const answers = yield* Effect.forEach(
        [hidden, { agentId, messageId: randomUUID() }],
        (holder) =>
          Effect.map(askQuotes(eli, holder, past), ({ rows, sync, gone }) => ({
            rows,
            sync,
            gone,
          })),
      );

      assert.deepEqual(answers[0], answers[1]);
      assert.deepEqual(answers[0]?.rows, []);
    }),
  );
});
