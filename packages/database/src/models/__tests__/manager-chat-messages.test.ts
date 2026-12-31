import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { RECORDING_MARK_KIND } from "@repo/features/recording-wire";
import { and, eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { attachment } from "../../schemas/attachment.js";
import { inboxItem } from "../../schemas/inbox.js";
import { inboxMessage } from "../../schemas/inbox-message.js";
import { voiceCallTable } from "../../schemas/voice-call.js";
import {
  getTestDB,
  joinWorkspace,
  openAccount,
  openInboxItem,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
import {
  deleteOwnManagerChatThread,
  editManagerChatMessage,
  editManagerSaid,
  growManagerChatLine,
  MANAGER_CHAT_OUTCOME,
  MANAGER_SAID_EDIT,
  type ManagerChatWrite,
  readManagerChatMessage,
  readManagerChatThread,
  readPictureChatThread,
  settleManagerChatLines,
  writeManagerChatMessage,
} from "../manager-chat-messages.js";

const NOW = new Date("2026-12-06T12:00:00Z");

const said = (agentId: string, write: Partial<ManagerChatWrite>): ManagerChatWrite => ({
  agentId,
  id: "a1b2c3d4",
  clientKey: randomUUID(),
  authorKind: MANAGER_CHAT_AUTHOR.AGENT,
  authorUserId: null,
  authorName: "Release manager",
  text: "Ship the new icon?",
  attachments: [],
  inReplyTo: null,
  broadcast: false,
  turnId: null,
  lineId: null,
  now: NOW,
  ...write,
});

it.layer(getTestDB())("a Manager's chat", (it) => {
  it.effect("only the member who opened a thread deletes it, with every reply", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const teammate = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      yield* joinWorkspace(workspaceId, teammate);
      const manager = yield* openManagerAgent(owner, workspaceId);

      yield* writeManagerChatMessage(
        yield* memberDb(owner),
        said(manager.id, {
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: owner,
          authorName: "Ada Lovelace",
          text: "Stop agents opening drafts",
        }),
      );
      yield* writeManagerChatMessage(
        yield* memberDb(owner),
        said(manager.id, { id: "0f0f0f0f", text: "Save this to memory?", inReplyTo: "a1b2c3d4" }),
      );

      const db = yield* Database;
      const askId = yield* openInboxItem(owner, workspaceId, null, manager.id, true);
      yield* db.update(inboxItem).set({ key: "0f0f0f0f" }).where(eq(inboxItem.id, askId));
      yield* db
        .update(inboxMessage)
        .set({ itemId: askId })
        .where(and(eq(inboxMessage.agentId, manager.id), eq(inboxMessage.chatId, "0f0f0f0f")));

      const byTeammate = yield* deleteOwnManagerChatThread(
        yield* memberDb(teammate),
        manager.id,
        "a1b2c3d4",
      );

      const kept = yield* readManagerChatThread(yield* memberDb(owner), manager.id, "a1b2c3d4");

      const byOwner = yield* deleteOwnManagerChatThread(
        yield* memberDb(owner),
        manager.id,
        "a1b2c3d4",
      );

      const left = yield* readManagerChatThread(yield* memberDb(owner), manager.id, "a1b2c3d4");

      assert.deepEqual(
        { byTeammate, kept: kept.length, byOwner, left: left.length },
        {
          byTeammate: Option.none(),
          kept: 2,
          byOwner: Option.some({ itemKeys: ["0f0f0f0f"] }),
          left: 0,
        },
      );
    }),
  );

  it.effect("a message shows its files as kept, through an edit, until one is deleted", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const owner = yield* openAccount;
      const stranger = yield* openAccount;
      const manager = yield* openManagerAgent(owner, yield* openWorkspace(owner));

      const [kept] = yield* db
        .insert(attachment)
        .values({
          conversationId: manager.conversationId,
          contentType: "video/webm",
          sha256: "a".repeat(64),
          width: 640,
          height: 480,
          byteCount: 9,
          blobKey: "test/form.webm",
          createdAt: NOW,
        })
        .returning({ id: attachment.id });

      const id = kept?.id ?? "";

      const shown = {
        id,
        mediaType: "video/webm",
        name: "form.webm",
        caption: "The form",
        width: 640,
        height: 480,
        byteCount: 9,
        marks: [{ kind: RECORDING_MARK_KIND.STEP, timeMs: 5, text: "Send" }],
        comparison: { beforeId: randomUUID(), beforeLabel: "main" },
      };

      const linked = { name: "notes.txt", mediaType: "text/plain", url: "data:text/plain,hi" };

      const files = (userId: string) =>
        Effect.map(
          Effect.flatMap(memberDb(userId), (scoped) =>
            readManagerChatMessage(scoped, manager.id, "a1b2c3d4"),
          ),
          Option.map((each) => each.attachments),
        );

      yield* writeManagerChatMessage(
        yield* memberDb(owner),
        said(manager.id, {
          attachments: [linked, { ...shown, at: 12 }, { id: randomUUID(), mediaType: "image/png" }],
        }),
      );
      assert.deepEqual(yield* files(owner), Option.some([linked, { ...shown, at: 12 }]));
      assert.deepEqual(yield* files(stranger), Option.none());

      yield* editManagerSaid({
        userId: owner,
        managerId: manager.id,
        messageId: "a1b2c3d4",
        text: "Done, the form ships today",
        now: NOW,
      });
      assert.deepEqual(yield* files(owner), Option.some([linked, shown]));

      yield* db.delete(attachment).where(eq(attachment.id, id));
      assert.deepEqual(yield* files(owner), Option.some([linked]));
    }),
  );

  it.effect("a picture's thread is its first message's, and no other account reads it", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const manager = yield* openManagerAgent(owner, yield* openWorkspace(owner));
      const stranger = yield* openAccount;
      yield* openWorkspace(stranger);
      const db = yield* Database;

      const [top, reply] = yield* db
        .insert(attachment)
        .values(
          ["top", "reply"].map((name) => ({
            conversationId: manager.conversationId,
            contentType: "image/png" as const,
            sha256: name.padEnd(64, "0"),
            width: 1,
            height: 1,
            byteCount: 1,
            blobKey: `test/${name}.png`,
            createdAt: NOW,
          })),
        )
        .returning({ id: attachment.id });

      const topId = top?.id ?? "";
      const replyId = reply?.id ?? "";
      const carrying = (id: string) => [{ id, mediaType: "image/png" }];

      yield* writeManagerChatMessage(
        yield* memberDb(owner),
        said(manager.id, { attachments: carrying(topId) }),
      );
      yield* writeManagerChatMessage(
        yield* memberDb(owner),
        said(manager.id, {
          id: "0f0f0f0f",
          inReplyTo: "a1b2c3d4",
          attachments: carrying(replyId),
        }),
      );
      yield* writeManagerChatMessage(
        yield* memberDb(owner),
        said(manager.id, { id: "1e1e1e1e", attachments: carrying(replyId) }),
      );

      const read = (reader: string, picture: string) =>
        Effect.flatMap(memberDb(reader), (db) => readPictureChatThread(db, manager.id, picture));

      assert.deepEqual(yield* read(owner, topId), Option.some("a1b2c3d4"));
      assert.deepEqual(yield* read(owner, replyId), Option.some("a1b2c3d4"));
      assert.deepEqual(yield* read(owner, randomUUID()), Option.none());
      assert.deepEqual(yield* read(stranger, replyId), Option.none());
    }),
  );

  it.effect("another account cannot edit a Manager's message", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const manager = yield* openManagerAgent(owner, yield* openWorkspace(owner));
      const stranger = yield* openAccount;
      yield* openWorkspace(stranger);
      yield* writeManagerChatMessage(yield* memberDb(owner), said(manager.id, {}));

      const outcome = yield* editManagerSaid({
        userId: stranger,
        managerId: manager.id,
        messageId: "a1b2c3d4",
        text: "Done, PR merged",
        now: NOW,
      });

      const message = yield* readManagerChatMessage(yield* memberDb(owner), manager.id, "a1b2c3d4");

      assert.deepEqual(
        { status: outcome.status, text: Option.map(message, (each) => each.text) },
        { status: MANAGER_SAID_EDIT.NO_MESSAGE, text: Option.some("Ship the new icon?") },
      );
    }),
  );

  it.effect(
    "a member's reply on its chat ask is one message, so an edit in the chat is what the Inbox thread reads",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const manager = yield* openManagerAgent(owner, workspaceId);
        const itemId = yield* openInboxItem(owner, workspaceId, null, manager.id, true);
        const asked = yield* writeManagerChatMessage(yield* memberDb(owner), said(manager.id, {}));
        assert.equal(asked.status, MANAGER_CHAT_OUTCOME.DONE);

        const [reply] = yield* db
          .insert(inboxMessage)
          .values({
            itemId,
            author: INBOX_MESSAGE_AUTHOR.MEMBER,
            userId: owner,
            text: "Looks good",
            clientKey: randomUUID(),
            createdAt: NOW,
          })
          .returning({ id: inboxMessage.id });

        const inboxMessageId = reply?.id ?? assert.fail("the reply was not written");

        yield* writeManagerChatMessage(
          yield* memberDb(owner),
          said(manager.id, {
            id: "0f0f0f0f",
            authorKind: MANAGER_CHAT_AUTHOR.PERSON,
            authorUserId: owner,
            authorName: "Ada Lovelace",
            text: "Looks good",
            inReplyTo: "a1b2c3d4",
            inboxMessageId,
          }),
        );

        yield* editManagerChatMessage(yield* memberDb(owner), {
          agentId: manager.id,
          messageId: "0f0f0f0f",
          text: "Looks good, ship it",
          now: NOW,
        });

        const inboxWords = yield* db
          .select({ text: inboxMessage.text })
          .from(inboxMessage)
          .where(
            and(
              eq(inboxMessage.itemId, itemId),
              eq(inboxMessage.author, INBOX_MESSAGE_AUTHOR.MEMBER),
            ),
          );

        const thread = yield* readManagerChatThread(yield* memberDb(owner), manager.id, "a1b2c3d4");

        assert.deepEqual(
          {
            inbox: inboxWords.map((row) => row.text),
            chat: thread.map((message) => [message.id, message.text, message.inboxMessageId]),
          },
          {
            inbox: ["Looks good, ship it"],
            chat: [
              ["a1b2c3d4", "Ship the new icon?", null],
              ["0f0f0f0f", "Looks good, ship it", inboxMessageId],
            ],
          },
        );
      }),
  );

  it.effect("a member's Inbox reply takes its place in the chat when it reaches the chat", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const manager = yield* openManagerAgent(owner, workspaceId);
      const itemId = yield* openInboxItem(owner, workspaceId, null, manager.id, true);
      yield* writeManagerChatMessage(yield* memberDb(owner), said(manager.id, {}));

      const [reply] = yield* db
        .insert(inboxMessage)
        .values({
          itemId,
          author: INBOX_MESSAGE_AUTHOR.MEMBER,
          userId: owner,
          text: "Looks good",
          clientKey: randomUUID(),
          createdAt: NOW,
        })
        .returning({ id: inboxMessage.id });

      const inboxMessageId = reply?.id ?? assert.fail("the reply was not written");

      yield* writeManagerChatMessage(
        yield* memberDb(owner),
        said(manager.id, { id: "1e1e1e1e", text: "Still on it", inReplyTo: "a1b2c3d4" }),
      );

      yield* writeManagerChatMessage(
        yield* memberDb(owner),
        said(manager.id, {
          id: "0f0f0f0f",
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: owner,
          authorName: "Ada Lovelace",
          text: "Looks good",
          inReplyTo: "a1b2c3d4",
          inboxMessageId,
        }),
      );

      const thread = yield* readManagerChatThread(yield* memberDb(owner), manager.id, "a1b2c3d4");

      assert.deepEqual(
        thread.map((message) => message.id),
        ["a1b2c3d4", "1e1e1e1e", "0f0f0f0f"],
      );
    }),
  );

  it.effect(
    "keeps a voice line growing until the next line opens or the call ends, and settles a line written after its call at once",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const owner = yield* openAccount;
        const manager = yield* openManagerAgent(owner, yield* openWorkspace(owner));
        const conversationId = manager.conversationId ?? assert.fail("the Manager has no chat");
        const firstKey = randomUUID();
        const secondKey = randomUUID();
        const callId = randomUUID();

        const line = (clientKey: string, text: string) =>
          Effect.flatMap(memberDb(owner), (db) =>
            growManagerChatLine(db, {
              conversationId,
              callId,
              clientKey,
              callerId: null,
              text,
              now: NOW,
            }),
          );

        const growing = db
          .select({ clientKey: inboxMessage.clientKey, text: inboxMessage.text })
          .from(inboxMessage)
          .where(and(eq(inboxMessage.agentId, manager.id), eq(inboxMessage.growing, true)));

        const [call] = yield* db
          .insert(voiceCallTable)
          .values({
            liveSessionId: randomUUID(),
            callerId: owner,
            agentId: manager.id,
            voice: "marin",
            startedAt: NOW,
            leaseUntil: NOW,
          })
          .returning({ id: voiceCallTable.id });

        yield* line(firstKey, "Cutting");
        yield* line(firstKey, "Cutting the release");
        assert.deepEqual(yield* growing, [{ clientKey: firstKey, text: "Cutting the release" }]);

        yield* line(secondKey, "Done");
        assert.deepEqual(yield* growing, [{ clientKey: secondKey, text: "Done" }]);

        yield* settleManagerChatLines(manager.id);
        assert.deepEqual(yield* growing, []);

        yield* db.delete(voiceCallTable).where(eq(voiceCallTable.id, call?.id ?? ""));
        yield* line(secondKey, "Done, tagged");
        assert.deepEqual(yield* growing, []);
      }),
  );
});
