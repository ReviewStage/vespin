import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { createAgent } from "@repo/database/models/agent-store";
import {
  MANAGER_CHAT_OUTCOME,
  readManagerChatMessage,
  readManagerChatPage,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import {
  claimSlackThreadChatRoot,
  recordSlackAgentThread,
  recordSlackChatMessage,
} from "@repo/database/models/slack-installation-store";
import { storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { slackInstallation } from "@repo/database/schemas/slack-installation";
import { messages } from "@repo/database/schemas/storage";
import {
  CONVERSATION_RUNTIME,
  MESSAGE_SENDER,
  SLACK_THREAD_ORIGIN,
} from "@repo/database/storage-vocabulary";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import { expectTopicsFire, getTestDB, joinWorkspace, openWorkspace } from "@repo/database/testing";
import { AGENT_KIND, VOICE_SPEAKER, type VoiceSpeaker } from "@repo/features/agent-wire";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
} from "@repo/features/inbox-wire";
import {
  CHAT_THREAD_LINE,
  chatAsksByMessage,
  chatThreadAsk,
  chatThreadLines,
} from "@repo/features/manager-chat-ask";
import {
  MANAGER_CHAT_AUTHOR,
  MANAGER_CHAT_PAGE,
  MANAGER_CHAT_PAGING,
  MANAGER_CHAT_READ,
  MANAGER_CHAT_THREAD_READ,
  MANAGER_CHAT_TOP_PAGE,
  type ManagerChatPaging,
  managerChatPageOf,
  managerChatThreadPageOf,
} from "@repo/features/manager-chat-live";
import { MESSAGE_CHANNEL, MESSAGE_ROLE } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Layer, Option, Result, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { expect } from "vitest";
import { CODER_TOOL_SET } from "../../agents/coder-host/tool-set.js";
import { inboxThreadPage, postInboxThread, readInboxItem } from "../../inbox/inbox-store.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import { managerChatRead, managerChatThreadRead } from "./manager-chat.js";

const SENT_AT = new Date("2026-11-24T12:00:00Z");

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

const SLACK_REPLY_LINK = "https://acme.slack.com/archives/C0001/p1764000000000300";

const slackLineOf = (userId: string, agentId: string, seq: number) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const [agent] = yield* db.select().from(agentTable).where(eq(agentTable.id, agentId));

    const [line] = yield* db
      .insert(messages)
      .values({
        userId,
        conversationId: agent?.conversationId ?? "",
        seq,
        clientId: randomUUID(),
        role: MESSAGE_ROLE.USER,
        parts: [],
        metadata: {
          channel: MESSAGE_CHANNEL.SLACK,
          words: "Seen it, thanks",
          url: SLACK_REPLY_LINK,
        },
        placedAt: SENT_AT,
      })
      .returning({ id: messages.id });

    return line?.id ?? "";
  });

const FUNNEL = [{ id: randomUUID(), mediaType: "image/png", caption: "The funnel" }];

const say = (
  userId: string,
  agentId: string,
  text: string,
  inReplyTo: string | null = null,
  attachments = FUNNEL,
  lineId: string | null = null,
) =>
  Effect.gen(function* () {
    const clientKey = randomUUID();

    const outcome = yield* writeManagerChatMessage(yield* memberDb(userId), {
      agentId,
      id: randomUUID().slice(0, 8),
      clientKey,
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: userId,
      authorName: "Dean Stratakos",
      text,
      attachments,
      inReplyTo,
      broadcast: false,
      turnId: null,
      lineId,
      now: SENT_AT,
    });

    assert.equal(outcome.status, MANAGER_CHAT_OUTCOME.DONE);

    return { id: outcome.message.id, clientKey };
  });

const askedInChat = (
  userId: string,
  agentId: string,
  inReplyTo: string | null,
  onChatRow: boolean,
) =>
  Effect.gen(function* () {
    const chatId = randomUUID().slice(0, 8);

    yield* writeManagerChatMessage(yield* memberDb(userId), {
      agentId,
      id: chatId,
      clientKey: randomUUID(),
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: null,
      authorName: "Release manager",
      text: "Ship the new icon?",
      attachments: [],
      inReplyTo,
      broadcast: false,
      turnId: null,
      lineId: null,
      now: SENT_AT,
    });

    const posted = yield* postInboxThread(
      { userId, taskId: null, agentId },
      {
        key: chatId,
        title: "Ship the new icon?",
        body: "Ship the new icon?",
        ask: { type: INBOX_ASK.DECIDE, options: [{ label: "Ship it" }, { label: "Hold it" }] },
        onChatRow,
      },
    );

    const asking = (Result.getOrThrow(posted).thread ?? []).find((message) => message.ask);

    return { chatId, rowId: asking?.id ?? "" };
  });

const runLive = (statement: LiveStatement) =>
  Effect.flatMap(SqlClient.SqlClient, (sql) => sql.unsafe(statement.sql, [...statement.params]));

const livePageOf = (reader: string, agentId: string, before?: number, paging?: ManagerChatPaging) =>
  Effect.gen(function* () {
    const asked = {
      userId: reader,
      id: agentId,
      before: before === undefined ? "" : String(before),
      paging: paging ?? "",
    };

    const statements = Option.getOrThrow(managerChatRead.statements(asked));

    const rows = yield* Schema.decodeUnknownEffect(MANAGER_CHAT_READ.rows)({
      messages: yield* runLive(statements.messages),
      askItems: yield* runLive(statements.askItems),
      askMessages: yield* runLive(statements.askMessages),
      askFiles: yield* runLive(statements.askFiles),
    });

    return managerChatPageOf(rows, paging);
  });

const liveThreadOf = (reader: string, agentId: string, root: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(
      managerChatThreadRead.statements({
        userId: reader,
        id: agentId,
        root,
        before: "",
      }),
    );

    const rows = yield* Schema.decodeUnknownEffect(MANAGER_CHAT_THREAD_READ.rows)({
      messages: yield* runLive(statements.messages),
      root: yield* runLive(statements.root),
      askItems: yield* runLive(statements.askItems),
      askMessages: yield* runLive(statements.askMessages),
      askFiles: yield* runLive(statements.askFiles),
    });

    return managerChatThreadPageOf(rows);
  });

it.layer(getTestDB())("a Manager's chat followed live", (it) => {
  it.effect(
    "answers the held read's page newest first, then the older page before it, to a teammate, and nothing to a member of another workspace",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const teammate = yield* openAccount("Charles Pan");
        const outsider = yield* openAccount("Someone Else");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, teammate);
        const agentId = yield* openManager(owner, workspace);
        yield* openManager(outsider, yield* openWorkspace(outsider));

        const chatTopic: SyncTopic = [TOPIC.AGENT, agentId];

        const first = yield* expectTopicsFire(say(owner, agentId, "Message 0"), [
          chatTopic,
          [TOPIC.WORKSPACE_MANAGER_CHATS, workspace],
        ]);

        assert.ok(
          (yield* managerChatRead.topics({
            userId: teammate,
            id: agentId,
            before: "",
            paging: "",
          })).some((topic) => topic[0] === chatTopic[0] && topic[1] === chatTopic[1]),
        );
        const written = [first.value];

        for (let index = 1; index < MANAGER_CHAT_PAGE + 2; index += 1) {
          written.push(yield* say(owner, agentId, `Message ${index}`));
        }

        const newestFirst = written.toReversed();
        const newest = yield* livePageOf(teammate, agentId);

        const held = yield* readManagerChatPage(yield* memberDb(owner), agentId, {
          limit: MANAGER_CHAT_PAGE,
        });

        assert.deepEqual(
          newest.messages.map((message) => message.clientKey),
          newestFirst.slice(0, MANAGER_CHAT_PAGE).map((message) => message.clientKey),
        );
        assert.deepEqual(
          newest.messages.map(({ clientKey: _key, ...message }) => message),
          held.map((message) => ({
            ...message,
            answers: null,
            attachments: [...message.attachments],
            createdAt: message.createdAt.getTime(),
            editedAt: message.editedAt?.getTime() ?? null,
            reactions: [],
            settlesAsk: false,
          })),
        );
        assert.deepEqual(
          newest.messages.map((message) => message.id),
          newestFirst.slice(0, MANAGER_CHAT_PAGE).map((message) => message.id),
        );

        assert.ok(newest.before !== undefined);
        const older = yield* livePageOf(teammate, agentId, newest.before);

        assert.deepEqual(
          older.messages.map((message) => message.id),
          newestFirst.slice(MANAGER_CHAT_PAGE).map((message) => message.id),
        );
        assert.equal(older.before, undefined);
        assert.deepEqual(
          (yield* livePageOf(outsider, agentId, undefined, MANAGER_CHAT_PAGING.TOP)).messages,
          [],
          "a member of another workspace reads no message and no thread's summary",
        );

        assert.deepEqual(yield* livePageOf(outsider, agentId), { messages: [], asks: [] });
      }),
  );

  it.effect(
    "answers a reader paging by the chat's own messages those alone, each with its thread's summary, and a thread whole on its own read, to no member of another workspace",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const teammate = yield* openAccount("Charles Pan");
        const outsider = yield* openAccount("Someone Else");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, teammate);
        yield* openManager(outsider, yield* openWorkspace(outsider));
        const agentId = yield* openManager(owner, workspace);

        const oldest = yield* say(owner, agentId, "Message 0");
        const second = yield* say(owner, agentId, "Message 1");

        const replies = [
          yield* say(owner, agentId, "Reply 0", second.id),
          yield* say(teammate, agentId, "Reply 1", second.id),
          yield* say(owner, agentId, "Reply 2", second.id),
        ];

        const newer = [];

        for (let index = 2; index < MANAGER_CHAT_TOP_PAGE + 2; index += 1) {
          newer.push(yield* say(owner, agentId, `Message ${String(index)}`));
        }

        yield* say(teammate, agentId, "Late reply", oldest.id);

        const db = yield* Database;

        yield* db.insert(inboxItem).values({
          userId: owner,
          organizationId: workspace,
          agentId,
          addresseeId: teammate,
          key: replies[1]?.id ?? "",
          revision: 1,
          version: INBOX_WIRE_VERSION,
          title: "Ship it?",
          needsReply: true,
          status: INBOX_STATUS.OPEN,
          answeredBy: null,
          postedAt: SENT_AT,
          updatedAt: SENT_AT,
        });

        const newest = yield* livePageOf(teammate, agentId, undefined, MANAGER_CHAT_PAGING.TOP);

        assert.deepEqual(
          newest.messages.map((message) => message.id),
          newer.toReversed().map((message) => message.id),
          "the newest page holds a page of the chat's own messages and none of the replies",
        );
        assert.ok(newest.before !== undefined);
        const older = yield* livePageOf(teammate, agentId, newest.before, MANAGER_CHAT_PAGING.TOP);
        const at = SENT_AT.getTime();

        assert.deepEqual(
          older.messages.map(({ id, thread }) => ({ id, thread })),
          [
            {
              id: second.id,
              thread: {
                count: 3,
                lastAt: at,
                repliers: [
                  {
                    kind: MANAGER_CHAT_AUTHOR.PERSON,
                    userId: owner,
                    name: "Dean Stratakos",
                    firstAt: at,
                  },
                  {
                    kind: MANAGER_CHAT_AUTHOR.PERSON,
                    userId: teammate,
                    name: "Charles Pan",
                    firstAt: at,
                  },
                ],
                asked: [replies[1]?.id],
              },
            },
            {
              id: oldest.id,
              thread: {
                count: 1,
                lastAt: at,
                repliers: [
                  {
                    kind: MANAGER_CHAT_AUTHOR.PERSON,
                    userId: teammate,
                    name: "Charles Pan",
                    firstAt: at,
                  },
                ],
                asked: [],
              },
            },
          ],
          "each of the chat's own messages carries its thread's summary, its repliers in the order they first replied",
        );
        assert.equal(older.before, undefined);
        assert.deepEqual(
          older.asks?.map((item) => item.key),
          [replies[1]?.id],
          "an ask on a reply rides on the page that summarizes its thread",
        );

        const thread = yield* liveThreadOf(teammate, agentId, second.id);

        assert.deepEqual(
          [...thread.messages.map((message) => message.id), thread.root?.id],
          [...replies.toReversed(), second].map((message) => message.id),
          "a thread's read holds its replies, newest first, and its root apart",
        );

        assert.equal(
          thread.root?.thread?.count,
          replies.length,
          "its root summarizes the whole thread",
        );

        const named = yield* liveThreadOf(teammate, agentId, replies[0]?.id ?? "");

        assert.deepEqual(
          [...named.messages.map((message) => message.id), named.root?.id],
          [...replies.toReversed(), second].map((message) => message.id),
          "a thread's read named by one of its replies, as a link to it names it, reads the thread it stands in",
        );

        const outside = yield* liveThreadOf(outsider, agentId, second.id);

        assert.deepEqual([outside.messages, outside.root], [[], undefined]);
      }),
  );

  it.effect(
    "summarizes a thread a Slack-only person replied in with their Slack picture beside their name",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const workspace = yield* openWorkspace(owner);
        const agentId = yield* openManager(owner, workspace);
        const root = yield* say(owner, agentId, "Hub fixes");
        const db = yield* Database;
        const [agent] = yield* db.select().from(agentTable).where(eq(agentTable.id, agentId));
        const picture = "https://avatars.slack-edge.com/hunter_72.png";

        const [line] = yield* db
          .insert(messages)
          .values({
            userId: owner,
            conversationId: agent?.conversationId ?? "",
            seq: 1,
            clientId: randomUUID(),
            role: MESSAGE_ROLE.USER,
            parts: [],
            metadata: {
              channel: MESSAGE_CHANNEL.SLACK,
              words: "One more thing",
              by: "Hunter",
              by_avatar: picture,
            },
            placedAt: SENT_AT,
          })
          .returning({ id: messages.id });

        const outcome = yield* writeManagerChatMessage(yield* memberDb(owner), {
          agentId,
          id: randomUUID().slice(0, 8),
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: null,
          authorName: "Hunter",
          text: "One more thing",
          attachments: [],
          inReplyTo: root.id,
          broadcast: false,
          turnId: null,
          lineId: line?.id ?? null,
          now: SENT_AT,
        });

        assert.equal(outcome.status, MANAGER_CHAT_OUTCOME.DONE);
        const page = yield* livePageOf(owner, agentId, undefined, MANAGER_CHAT_PAGING.TOP);

        expect(page.messages.find(({ id }) => id === root.id)?.thread?.repliers).toEqual([
          {
            kind: MANAGER_CHAT_AUTHOR.PERSON,
            userId: null,
            name: "Hunter",
            picture,
            firstAt: SENT_AT.getTime(),
          },
        ]);
      }),
  );

  it.effect(
    "names a member as their account does now, and a member whose account was deleted as a former member, with their old name in no thread summary",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const workspace = yield* openWorkspace(owner);
        const teammate = yield* openAccount("Ada Lovelace");
        yield* joinWorkspace(workspace, teammate);
        const agentId = yield* openManager(owner, workspace);
        const root = yield* say(owner, agentId, "Hub fixes");
        const reply = yield* say(teammate, agentId, "On it", root.id);
        const db = yield* Database;

        const named = Effect.gen(function* () {
          const page = yield* livePageOf(owner, agentId, undefined, MANAGER_CHAT_PAGING.TOP);

          const held = Option.getOrThrow(
            yield* readManagerChatMessage(yield* memberDb(owner), agentId, reply.id),
          );

          const [stored] = yield* db
            .select({ summary: inboxMessage.threadSummary })
            .from(inboxMessage)
            .where(eq(inboxMessage.chatId, root.id));

          return {
            author: { userId: held.authorUserId, name: held.authorName },
            repliers: page.messages.find(({ id }) => id === root.id)?.thread?.repliers,
            stored: stored?.summary?.repliers.map(({ name }) => name),
          };
        });

        yield* db.update(user).set({ name: "Ada King" }).where(eq(user.id, teammate));

        const replied = { kind: MANAGER_CHAT_AUTHOR.PERSON, firstAt: SENT_AT.getTime() };
        const renamed = { userId: teammate, name: "Ada King" };
        expect(yield* named).toEqual({
          author: renamed,
          repliers: [{ ...renamed, ...replied }],
          stored: [null],
        });

        yield* db.delete(user).where(eq(user.id, teammate));

        const former = { userId: null, name: "Former member" };
        expect(yield* named).toEqual({
          author: former,
          repliers: [{ ...former, ...replied }],
          stored: [null],
        });
      }),
  );

  it.effect(
    "marks a root a Slack thread kept for the Manager is mirrored by, on the chat's read and its thread's, and a reply written in Slack, and no other message, a top-level line from Slack included, and links each reply in Slack to that very message",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const workspace = yield* openWorkspace(owner);
        const agentId = yield* openManager(owner, workspace);
        const mirrored = yield* say(owner, agentId, "Posted in Slack");
        const reply = yield* say(owner, agentId, "Thanks", mirrored.id);
        const unposted = yield* say(owner, agentId, "Not posted", mirrored.id);
        const slackLine = yield* slackLineOf(owner, agentId, 1);
        const fromSlack = yield* say(owner, agentId, "Seen it", mirrored.id, FUNNEL, slackLine);
        const reactedLine = yield* slackLineOf(owner, agentId, 2);
        const plain = yield* say(owner, agentId, "Only here", null, FUNNEL, reactedLine);
        const db = yield* Database;

        yield* db.insert(slackInstallation).values({
          organizationId: workspace,
          teamId: "T0001",
          teamName: "Acme",
          teamUrl: "https://acme.slack.com/",
          createdAt: SENT_AT,
          updatedAt: SENT_AT,
        });

        const thread = {
          organizationId: workspace,
          channelId: "C0001",
          threadTs: "1764000000.000100",
          agentId,
        };

        yield* recordSlackAgentThread({
          ...thread,
          userId: owner,
          origin: SLACK_THREAD_ORIGIN.AGENT_POST,
        });

        yield* claimSlackThreadChatRoot({ ...thread, root: mirrored.id });

        yield* recordSlackChatMessage({
          agentId,
          chatId: reply.id,
          organizationId: workspace,
          channelId: "C0001",
          ts: "1764000000.000200",
          direct: false,
        });

        const page = yield* livePageOf(owner, agentId, undefined, MANAGER_CHAT_PAGING.TOP);

        assert.deepEqual(
          page.messages.map(({ id, slackMirrored, slackThreadUrl, slackWritten }) => ({
            id,
            slackMirrored,
            slackThreadUrl,
            slackWritten,
          })),
          [
            {
              id: plain.id,
              slackMirrored: undefined,
              slackThreadUrl: undefined,
              slackWritten: undefined,
            },
            {
              id: mirrored.id,
              slackMirrored: true,
              slackThreadUrl: "https://acme.slack.com/archives/C0001/p1764000000000100",
              slackWritten: undefined,
            },
          ],
        );

        const opened = yield* liveThreadOf(owner, agentId, mirrored.id);

        assert.deepEqual(
          [
            opened.root?.slackMirrored,
            opened.messages.map(({ id, slackMirrored, slackWritten, slackMessageUrl }) => ({
              id,
              slackMirrored,
              slackWritten,
              slackMessageUrl,
            })),
          ],
          [
            true,
            [
              {
                id: fromSlack.id,
                slackMirrored: undefined,
                slackWritten: true,
                slackMessageUrl: SLACK_REPLY_LINK,
              },
              {
                id: unposted.id,
                slackMirrored: undefined,
                slackWritten: undefined,
                slackMessageUrl: undefined,
              },
              {
                id: reply.id,
                slackMirrored: undefined,
                slackWritten: undefined,
                slackMessageUrl:
                  "https://acme.slack.com/archives/C0001/p1764000000000200?thread_ts=1764000000.000100&cid=C0001",
              },
            ],
          ],
        );
      }),
  );

  it.effect(
    "draws a member's answers and resolve notes on an ask in its thread as chat rows, and keeps them out of the thread's summary, a re-asked answer included",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const workspace = yield* openWorkspace(owner);
        const agentId = yield* openManager(owner, workspace);
        const asked = yield* say(owner, agentId, "App icon: sign off?");
        const said = yield* say(owner, agentId, "Looks good", asked.id);
        const answer = yield* say(owner, agentId, "Ship it.", asked.id);
        const note = yield* say(owner, agentId, "Shipped the old one after all.", asked.id);
        const db = yield* Database;

        const [item] = yield* db
          .insert(inboxItem)
          .values({
            userId: owner,
            organizationId: workspace,
            agentId,
            addresseeId: owner,
            key: asked.id,
            revision: 3,
            version: INBOX_WIRE_VERSION,
            title: "App icon: sign off?",
            needsReply: false,
            status: INBOX_STATUS.CLOSED,
            answeredBy: null,
            closedBy: owner,
            answerKey: note.clientKey,
            postedAt: SENT_AT,
            updatedAt: SENT_AT,
          })
          .returning({ id: inboxItem.id });

        yield* db
          .update(inboxMessage)
          .set({
            itemId: item?.id ?? "",
            answers: { ask: randomUUID(), reply: INBOX_REPLY.ANSWERED },
          })
          .where(eq(inboxMessage.clientKey, answer.clientKey));

        yield* db
          .update(inboxMessage)
          .set({ itemId: item?.id ?? "" })
          .where(eq(inboxMessage.clientKey, note.clientKey));

        const current = yield* liveThreadOf(owner, agentId, asked.id);

        assert.deepEqual(
          {
            current: current.messages.map((message) => message.id),
            count: current.root?.thread?.count,
          },
          { current: [note.id, answer.id, said.id], count: 1 },
        );
      }),
  );

  it.effect(
    "draws a member's resolve without a word on an ask as its own row, live, in a chat page, and read directly, and in none of them once the ask is asked again",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const workspace = yield* openWorkspace(owner);
        const agentId = yield* openManager(owner, workspace);
        const asked = yield* say(owner, agentId, "App icon: sign off?");
        const said = yield* say(owner, agentId, "Looks good", asked.id);
        const resolve = yield* say(owner, agentId, "", asked.id, []);
        const db = yield* Database;

        const [item] = yield* db
          .insert(inboxItem)
          .values({
            userId: owner,
            organizationId: workspace,
            agentId,
            addresseeId: owner,
            key: asked.id,
            revision: 2,
            version: INBOX_WIRE_VERSION,
            title: "App icon: sign off?",
            needsReply: false,
            status: INBOX_STATUS.CLOSED,
            answeredBy: null,
            closedBy: owner,
            answerKey: resolve.clientKey,
            postedAt: SENT_AT,
            updatedAt: SENT_AT,
          })
          .returning({ id: inboxItem.id });

        yield* db
          .update(inboxMessage)
          .set({ itemId: item?.id ?? "" })
          .where(eq(inboxMessage.clientKey, resolve.clientKey));

        const itemId = item?.id ?? "";

        const drawn = () =>
          Effect.gen(function* () {
            const thread = yield* liveThreadOf(owner, agentId, asked.id);
            const page = yield* livePageOf(owner, agentId);

            const direct = Option.getOrThrow(
              yield* inboxThreadPage(yield* memberDb(owner), itemId, undefined),
            );

            const read = Option.getOrThrow(yield* readInboxItem(yield* memberDb(owner), itemId));

            return {
              chat: thread.messages.map((message) => message.id),
              page: page.messages.map((message) => message.id),
              ask: (thread.asks?.[0]?.thread ?? []).map((message) => message.text),
              direct: direct.messages.map((message) => message.text),
              item: (read.item.thread ?? []).map((message) => message.text),
            };
          });

        assert.deepEqual(yield* drawn(), {
          chat: [resolve.id, said.id],
          page: [resolve.id, said.id, asked.id],
          ask: [""],
          direct: [""],
          item: [""],
        });

        yield* db
          .update(inboxItem)
          .set({ status: INBOX_STATUS.OPEN, answerKey: null, closedBy: null })
          .where(eq(inboxItem.id, item?.id ?? ""));

        assert.deepEqual(yield* drawn(), {
          chat: [said.id],
          page: [said.id, asked.id],
          ask: [],
          direct: [],
          item: [],
        });
      }),
  );

  it.effect("draws an agent's withdraw of its ask as the agent's own row", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount("Dean Stratakos");
      const workspace = yield* openWorkspace(owner);
      const agentId = yield* openManager(owner, workspace);
      const asked = yield* say(owner, agentId, "App icon: sign off?");
      const said = yield* say(owner, agentId, "Looks good", asked.id);
      const clientKey = randomUUID();

      const withdrew = yield* writeManagerChatMessage(yield* memberDb(owner), {
        agentId,
        id: randomUUID().slice(0, 8),
        clientKey,
        authorKind: MANAGER_CHAT_AUTHOR.AGENT,
        authorUserId: null,
        authorName: "Chief of Staff",
        text: "Went with the current icon.",
        attachments: [],
        inReplyTo: asked.id,
        broadcast: false,
        turnId: null,
        lineId: null,
        now: SENT_AT,
      });

      assert.equal(withdrew.status, MANAGER_CHAT_OUTCOME.DONE);
      const db = yield* Database;

      const [item] = yield* db
        .insert(inboxItem)
        .values({
          userId: owner,
          organizationId: workspace,
          agentId,
          addresseeId: owner,
          key: asked.id,
          revision: 2,
          version: INBOX_WIRE_VERSION,
          title: "App icon: sign off?",
          needsReply: false,
          status: INBOX_STATUS.CLOSED,
          answeredBy: null,
          closedBy: null,
          answerKey: null,
          postedAt: SENT_AT,
          updatedAt: SENT_AT,
        })
        .returning({ id: inboxItem.id });

      yield* db
        .update(inboxMessage)
        .set({ itemId: item?.id ?? "" })
        .where(eq(inboxMessage.clientKey, clientKey));

      const thread = yield* liveThreadOf(owner, agentId, asked.id);

      assert.deepEqual(
        thread.messages.map((message) => message.id),
        [withdrew.message.id, said.id],
      );
    }),
  );

  it.effect("draws a voice call as one thread under its first line, whichever side says it", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount("Dean Stratakos");
      const workspace = yield* openWorkspace(owner);
      const agentId = yield* openManager(owner, workspace);
      const db = yield* Database;
      const [agent] = yield* db.select().from(agentTable).where(eq(agentTable.id, agentId));
      const target = { userId: owner, conversationId: agent?.conversationId ?? "" };
      const write = yield* storeWriter({ tools: CODER_TOOL_SET });

      const called = (lines: readonly (readonly [VoiceSpeaker, string])[]) => {
        const callId = randomUUID();

        return Effect.forEach(lines, ([speaker, text]) =>
          write.recordVoiceLine(target, {
            key: randomUUID(),
            callId,
            speaker,
            text,
            sender: { kind: MESSAGE_SENDER.MEMBER, userId: owner },
          }),
        );
      };

      yield* called([
        [VOICE_SPEAKER.VOICE, "Hey Dean, what can I help you with?"],
        [VOICE_SPEAKER.CALLER, "Is the build green?"],
        [VOICE_SPEAKER.VOICE, "It is."],
      ]);

      yield* called([
        [VOICE_SPEAKER.CALLER, "Ship it."],
        [VOICE_SPEAKER.VOICE, "On it."],
        [VOICE_SPEAKER.CALLER, "Thanks."],
      ]);

      const page = yield* livePageOf(owner, agentId, undefined, MANAGER_CHAT_PAGING.TOP);

      const threads = yield* Effect.forEach(page.messages, (root) =>
        Effect.map(liveThreadOf(owner, agentId, root.id), (thread) => [
          root.text,
          thread.messages.map((message) => message.text),
        ]),
      );

      expect(threads).toEqual([
        ["Ship it.", ["Thanks.", "On it."]],
        ["Hey Dean, what can I help you with?", ["It is.", "Is the build green?"]],
      ]);
    }),
  );
});

const blobs = memoryBlobStore();

it.layer(Layer.merge(getTestDB(), blobs.layer))(
  "a Manager's chat ask kept on its chat row",
  (it) => {
    it.effect(
      "reads, beside an ask still kept on a second row, as one chat message whose ask joins by its key, on the chat's page and in its thread",
      () =>
        Effect.gen(function* () {
          const owner = yield* openAccount("Dean Stratakos");
          const workspace = yield* openWorkspace(owner);
          const agentId = yield* openManager(owner, workspace);
          const root = yield* say(owner, agentId, "Which icon should ship?");
          const twinned = yield* askedInChat(owner, agentId, null, false);
          const top = yield* askedInChat(owner, agentId, null, true);
          const twinnedInThread = yield* askedInChat(owner, agentId, root.id, false);
          const inThread = yield* askedInChat(owner, agentId, root.id, true);

          const page = yield* livePageOf(owner, agentId);
          const thread = yield* liveThreadOf(owner, agentId, root.id);
          const asks = chatAsksByMessage(page.asks ?? [], agentId);

          const threadAsks = (thread.asks ?? []).map((item) =>
            chatThreadAsk(item, item.thread ?? []),
          );

          assert.deepEqual(
            {
              shown: [twinned, top].map(
                ({ chatId }) => page.messages.filter((message) => message.id === chatId).length,
              ),
              asking: [twinned, top].map(({ chatId }) =>
                asks.get(chatId)?.thread?.map(({ id, ask }) => [id, ask?.status]),
              ),
              lines: chatThreadLines(thread.messages, threadAsks)
                .map((line) => (line.kind === CHAT_THREAD_LINE.CHAT ? line.message.id : line.kind))
                .sort(),
            },
            {
              shown: [1, 1],
              asking: [
                [[twinned.rowId, INBOX_ASK_STATUS.OPEN]],
                [[top.rowId, INBOX_ASK_STATUS.OPEN]],
              ],
              lines: [twinnedInThread.chatId, inThread.chatId].sort(),
            },
          );
        }),
    );
  },
);
