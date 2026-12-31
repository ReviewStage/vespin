import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { KEPT_IMAGE_PROVIDER_KEY } from "@repo/features/conversation-picture-wire";
import {
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxAnswers,
} from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatAttachment } from "@repo/features/manager-chat-live";
import { SENT_PLACE } from "@repo/features/sent-wire";
import { MESSAGE_CHANNEL, MESSAGE_ROLE } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { agentTable } from "../../schemas/agent.js";
import { attachment } from "../../schemas/attachment.js";
import { inboxItem } from "../../schemas/inbox.js";
import { inboxMessage } from "../../schemas/inbox-message.js";
import { messages } from "../../schemas/storage.js";
import { INBOX_ATTACHMENT_KIND, MESSAGE_SENDER } from "../../storage-vocabulary.js";
import {
  getTestDB,
  joinWorkspace,
  openAccount,
  openAgentConversation,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
import { MANAGER_CHAT_OUTCOME, writeManagerChatMessage } from "../manager-chat-messages.js";
import { listSentMessages } from "../sent-messages.js";

const FIRST = new Date("2026-12-11T09:00:00Z");
const SECOND = new Date("2026-12-11T10:00:00Z");
const THIRD = new Date("2026-12-11T11:00:00Z");

const LISTED = 50;

const sayToManager = (
  userId: string,
  agentId: string,
  text: string,
  now: Date,
  attachments: readonly ManagerChatAttachment[] = [],
) =>
  Effect.gen(function* () {
    const written = yield* writeManagerChatMessage(yield* memberDb(userId), {
      agentId,
      id: randomUUID(),
      clientKey: randomUUID(),
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: userId,
      authorName: "Ada",
      text,
      attachments,
      inReplyTo: null,
      broadcast: false,
      turnId: null,
      lineId: null,
      now,
    });

    assert.equal(written.status, MANAGER_CHAT_OUTCOME.DONE);
  });

const sayToAgent = (userId: string, conversationId: string, text: string, now: Date) =>
  Effect.gen(function* () {
    const db = yield* Database;
    yield* db.insert(messages).values({
      userId,
      conversationId,
      seq: 1,
      clientId: randomUUID(),
      role: MESSAGE_ROLE.USER,
      parts: text === "" ? [] : [{ type: "text", text }],
      metadata: { channel: MESSAGE_CHANNEL.TYPED },
      createdAt: now,
      placedAt: now,
      finishedAt: now,
      sender: MESSAGE_SENDER.MEMBER,
      senderUserId: userId,
    });
  });

const wordsOf = (userId: string, workspaceId: string) =>
  Effect.map(
    Effect.flatMap(memberDb(userId), (db) => listSentMessages(db, workspaceId, LISTED)),
    (sent) => sent.map((each) => [each.place, each.text]),
  );

it.layer(getTestDB())("a member's sent messages", (it) => {
  it.effect(
    "list their own chat lines and agent messages in the workspace asked, newest first, and none of a teammate's",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const elsewhere = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);

        const manager = yield* openManagerAgent(owner, workspaceId);
        const away = yield* openManagerAgent(owner, elsewhere);
        const conversationId = yield* openAgentConversation(owner, workspaceId);

        yield* sayToManager(owner, manager.id, "Ship it", FIRST);
        yield* sayToManager(teammate, manager.id, "Me too", SECOND);
        yield* sayToManager(owner, away.id, "Somewhere else", SECOND);
        yield* sayToAgent(owner, conversationId, "Fix the flake", THIRD);

        assert.deepEqual(yield* wordsOf(owner, workspaceId), [
          [SENT_PLACE.TRANSCRIPT, "Fix the flake"],
          [SENT_PLACE.CHAT, "Ship it"],
        ]);
        assert.deepEqual(yield* wordsOf(teammate, workspaceId), [[SENT_PLACE.CHAT, "Me too"]]);
      }),
  );

  it.effect("list a message sent with no text, such as files alone", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const conversationId = yield* openAgentConversation(owner, workspaceId);

      yield* sayToAgent(owner, conversationId, "", FIRST);

      assert.deepEqual(yield* wordsOf(owner, workspaceId), [[SENT_PLACE.TRANSCRIPT, ""]]);
    }),
  );

  it.effect("carry ask answers and attached files for chat, item, and transcript messages", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const manager = yield* openManagerAgent(owner, workspaceId);
      const conversationId = yield* openAgentConversation(owner, workspaceId);
      const db = yield* Database;

      const [chatPictureId, itemId, replyId, itemFileId, transcriptPictureId] = [
        randomUUID(),
        randomUUID(),
        randomUUID(),
        randomUUID(),
        randomUUID(),
      ];

      const answers: InboxAnswers = {
        ask: randomUUID(),
        reply: INBOX_REPLY.APPROVED,
        choices: [],
      };

      yield* db.insert(attachment).values({
        id: chatPictureId,
        conversationId: manager.conversationId,
        contentType: "image/png",
        sha256: "a".repeat(64),
        width: 1,
        height: 1,
        byteCount: 1,
        blobKey: "test/picture.png",
        createdAt: FIRST,
      });
      yield* sayToManager(owner, manager.id, "[Picture 1] check this", FIRST, [
        { id: chatPictureId, name: "Picture 1", mediaType: "image/png" },
      ]);

      yield* db.insert(inboxItem).values({
        id: itemId,
        userId: owner,
        organizationId: workspaceId,
        agentId: manager.id,
        key: "approve-1",
        revision: 1,
        version: 1,
        title: "Approve release",
        needsReply: false,
        status: INBOX_STATUS.CLOSED,
        postedAt: FIRST,
        updatedAt: SECOND,
      });

      yield* db.insert(inboxMessage).values({
        id: replyId,
        itemId,
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        userId: owner,
        text: "",
        answers,
        createdAt: SECOND,
      });

      yield* db.insert(attachment).values({
        id: itemFileId,
        organizationId: workspaceId,
        userId: owner,
        inboxItemId: itemId,
        inboxMessageId: replyId,
        kind: INBOX_ATTACHMENT_KIND.MESSAGE,
        name: "notes.pdf",
        position: 0,
        contentType: "application/pdf",
        byteCount: 128,
        blobKey: "test/notes.pdf",
        createdAt: SECOND,
      });

      yield* db.insert(messages).values({
        userId: owner,
        conversationId,
        seq: 1,
        clientId: randomUUID(),
        role: MESSAGE_ROLE.USER,
        parts: [
          { type: "text", text: "[Picture 1] edited on iOS" },
          {
            type: "file",
            mediaType: "image/png",
            filename: "Picture 1",
            url: "",
            providerMetadata: { [KEPT_IMAGE_PROVIDER_KEY]: { attachmentId: transcriptPictureId } },
          },
        ],
        metadata: { channel: MESSAGE_CHANNEL.TYPED },
        createdAt: THIRD,
        placedAt: THIRD,
        finishedAt: THIRD,
        sender: MESSAGE_SENDER.MEMBER,
        senderUserId: owner,
      });

      const listed = yield* listSentMessages(yield* memberDb(owner), workspaceId, LISTED);

      assert.deepEqual(
        listed.map(({ place, answers: gotAnswers, files }) => ({
          place,
          answers: gotAnswers,
          files,
        })),
        [
          {
            place: SENT_PLACE.TRANSCRIPT,
            answers: null,
            files: [{ name: "Picture 1", mediaType: "image/png", pictureId: transcriptPictureId }],
          },
          {
            place: SENT_PLACE.ITEM,
            answers,
            files: [{ name: "notes.pdf", mediaType: "application/pdf", pictureId: itemFileId }],
          },
          {
            place: SENT_PLACE.CHAT,
            answers: null,
            files: [{ name: "Picture 1", mediaType: "image/png", pictureId: chatPictureId }],
          },
        ],
      );
    }),
  );

  it.effect(
    "populates threadRoot from the Manager ask key for Manager item replies and leaves coding-agent item replies null",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const manager = yield* openManagerAgent(owner, workspaceId);
        const conversationId = yield* openAgentConversation(owner, workspaceId);
        const db = yield* Database;

        const [workerAgent] = yield* db
          .select({ id: agentTable.id })
          .from(agentTable)
          .where(eq(agentTable.conversationId, conversationId))
          .limit(1);

        assert.ok(workerAgent !== undefined);

        const managerItemId = randomUUID();
        const workerItemId = randomUUID();

        yield* db.insert(inboxItem).values([
          {
            id: managerItemId,
            userId: owner,
            organizationId: workspaceId,
            agentId: manager.id,
            key: "22222222",
            revision: 1,
            version: 1,
            title: "Ship release",
            needsReply: false,
            status: INBOX_STATUS.ANSWERED,
            postedAt: FIRST,
            updatedAt: SECOND,
          },
          {
            id: workerItemId,
            userId: owner,
            organizationId: workspaceId,
            agentId: workerAgent.id,
            key: "33333333",
            revision: 1,
            version: 1,
            title: "Worker ask",
            needsReply: false,
            status: INBOX_STATUS.ANSWERED,
            postedAt: FIRST,
            updatedAt: THIRD,
          },
        ]);

        yield* db.insert(inboxMessage).values([
          {
            id: randomUUID(),
            itemId: managerItemId,
            author: INBOX_MESSAGE_AUTHOR.MEMBER,
            userId: owner,
            text: "Go ahead",
            createdAt: SECOND,
          },
          {
            id: randomUUID(),
            itemId: workerItemId,
            author: INBOX_MESSAGE_AUTHOR.MEMBER,
            userId: owner,
            text: "Looks good",
            createdAt: THIRD,
          },
        ]);

        const listed = yield* listSentMessages(yield* memberDb(owner), workspaceId, LISTED);

        assert.deepEqual(
          listed.map(({ itemId, threadRoot }) => ({ itemId, threadRoot })),
          [
            { itemId: workerItemId, threadRoot: null },
            { itemId: managerItemId, threadRoot: "22222222" },
          ],
        );
      }),
  );
});
