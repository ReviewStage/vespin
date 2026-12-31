import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { MESSAGE_CHANNEL, MESSAGE_ROLE } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { expect } from "vitest";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { agentTable } from "../../schemas/agent.js";
import { inboxMessage } from "../../schemas/inbox-message.js";
import { messages } from "../../schemas/storage.js";
import { MESSAGE_SENDER } from "../../storage-vocabulary.js";
import {
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
import { writeManagerChatMessage } from "../manager-chat-messages.js";
import { type LinkedMessage, readLinkedAgentLine, readLinkedMessage } from "../message-previews.js";

const SENT = new Date("2026-12-10T12:00:00Z");

it.layer(getTestDB())("a linked message", (it) => {
  it.effect("reads to a member who reaches its chat, and to no one else", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const stranger = yield* openAccount;
      yield* openWorkspace(stranger);
      const manager = yield* openManagerAgent(owner, yield* openWorkspace(owner));
      yield* writeManagerChatMessage(yield* memberDb(owner), {
        agentId: manager.id,
        id: "a1b2c3d4",
        clientKey: randomUUID(),
        authorKind: MANAGER_CHAT_AUTHOR.PERSON,
        authorUserId: owner,
        authorName: "Dana",
        text: "Can you make me an admin?",
        attachments: [],
        inReplyTo: null,
        broadcast: false,
        turnId: null,
        lineId: null,
        now: SENT,
      });
      const read = { agentId: manager.id, messageId: "a1b2c3d4", rowId: null };

      expect({
        owner: yield* readLinkedMessage(owner, read),
        stranger: yield* readLinkedMessage(stranger, read),
      }).toEqual({
        owner: Option.some({
          author: "member",
          userId: owner,
          authorName: "Dana",
          authorPicture: null,
          text: "Can you make me an admin?",
          createdAt: SENT,
          threadTitle: null,
          itemId: null,
          chatId: "a1b2c3d4",
          attachments: [],
        }),
        stranger: Option.none(),
      });
    }),
  );

  it.effect("carries a Slack author's own name and picture, never the member who relayed it", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const manager = yield* openManagerAgent(owner, yield* openWorkspace(owner));
      yield* writeManagerChatMessage(yield* memberDb(owner), {
        agentId: manager.id,
        id: "e5f6a7b8",
        clientKey: randomUUID(),
        authorKind: MANAGER_CHAT_AUTHOR.PERSON,
        authorUserId: owner,
        authorName: "Dana",
        text: "Who is coming to dinner?",
        attachments: [],
        inReplyTo: null,
        broadcast: false,
        turnId: null,
        lineId: null,
        now: SENT,
      });
      yield* Database.use((db) =>
        db
          .update(inboxMessage)
          .set({
            slackAuthor: { name: "Hunter", picture: "https://avatars.slack-edge.com/hunter.png" },
          })
          .where(eq(inboxMessage.chatId, "e5f6a7b8")),
      );

      const read = yield* readLinkedMessage(owner, {
        agentId: manager.id,
        messageId: "e5f6a7b8",
        rowId: null,
      });

      expect(
        Option.map(read, ({ userId, authorName, authorPicture }) => ({
          userId,
          authorName,
          authorPicture,
        })),
      ).toEqual(
        Option.some({
          userId: null,
          authorName: "Hunter",
          authorPicture: "https://avatars.slack-edge.com/hunter.png",
        }),
      );
    }),
  );

  it.effect(
    "carries the Slack picture of a teammate with no account who wrote the line in Slack, to no one outside the chat",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const stranger = yield* openAccount;
        yield* openWorkspace(stranger);
        const manager = yield* openManagerAgent(owner, yield* openWorkspace(owner));
        const picture = "https://avatars.slack-edge.com/hunter_72.png";

        const [line] = yield* Database.use((db) =>
          db
            .insert(messages)
            .values({
              userId: owner,
              conversationId: manager.conversationId,
              seq: 1,
              clientId: randomUUID(),
              role: MESSAGE_ROLE.USER,
              parts: [],
              metadata: {
                channel: MESSAGE_CHANNEL.SLACK,
                words: "Can you make the changes from this thread?",
                by: "Hunter",
                by_avatar: picture,
              },
              placedAt: SENT,
            })
            .returning({ id: messages.id }),
        );

        yield* writeManagerChatMessage(yield* memberDb(owner), {
          agentId: manager.id,
          id: "c9d0e1f2",
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: null,
          authorName: "Hunter",
          text: "Can you make the changes from this thread?",
          attachments: [],
          inReplyTo: null,
          broadcast: false,
          turnId: null,
          lineId: line?.id ?? null,
          now: SENT,
        });

        const read = { agentId: manager.id, messageId: "c9d0e1f2", rowId: null };

        const author = ({ userId, authorName, authorPicture }: LinkedMessage) => ({
          userId,
          authorName,
          authorPicture,
        });

        expect({
          owner: Option.map(yield* readLinkedMessage(owner, read), author),
          stranger: Option.map(yield* readLinkedMessage(stranger, read), author),
        }).toEqual({
          owner: Option.some({ userId: null, authorName: "Hunter", authorPicture: picture }),
          stranger: Option.none(),
        });
      }),
  );

  it.effect(
    "reads an agent's message to a member who reaches its receiver, and to no one else",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const stranger = yield* openAccount;
        yield* openWorkspace(stranger);
        const workspaceId = yield* openWorkspace(owner);
        const receiver = yield* openManagerAgent(owner, workspaceId);
        const sender = yield* openAgentOnOwnTask(owner, workspaceId);

        const lineOn = (
          seq: number,
          channel: typeof MESSAGE_CHANNEL.AGENT_MESSAGE | typeof MESSAGE_CHANNEL.TYPED,
        ) =>
          Effect.gen(function* () {
            const clientId = randomUUID();

            yield* Database.use((db) =>
              db.insert(messages).values({
                userId: owner,
                conversationId: receiver.conversationId,
                seq,
                clientId,
                role: MESSAGE_ROLE.USER,
                parts: [{ type: "text", text: "Opened the pull request." }],
                metadata: { channel },
                placedAt: SENT,
                sender: MESSAGE_SENDER.AGENT,
                senderName: "Worker",
                senderAgentId: sender,
              }),
            );

            return { agentId: receiver.id, messageId: clientId };
          });

        const told = yield* lineOn(1, MESSAGE_CHANNEL.AGENT_MESSAGE);
        const typed = yield* lineOn(2, MESSAGE_CHANNEL.TYPED);

        expect({
          owner: yield* readLinkedAgentLine(owner, told),
          stranger: yield* readLinkedAgentLine(stranger, told),
          elsewhere: yield* readLinkedAgentLine(owner, { ...told, agentId: sender }),
          typed: yield* readLinkedAgentLine(owner, typed),
        }).toEqual({
          owner: Option.some({
            senderAgentId: sender,
            senderName: "Worker",
            text: "Opened the pull request.",
            placedAt: SENT,
          }),
          stranger: Option.none(),
          elsewhere: Option.none(),
          typed: Option.none(),
        });

        yield* Database.use((db) => db.delete(agentTable).where(eq(agentTable.id, sender)));

        expect(yield* readLinkedAgentLine(owner, told)).toEqual(
          Option.some({
            senderAgentId: null,
            senderName: "Worker",
            text: "Opened the pull request.",
            placedAt: SENT,
          }),
        );
      }),
  );
});
