import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import type { Client } from "@modelcontextprotocol/client";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import type { Agent } from "@repo/database/models/agent-store";
import {
  readManagerChatThread,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import {
  createTask,
  joinWorkspace,
  openChiefOfStaff,
  openInboxItem,
  openManagerAgent,
  openTaskAgent,
  openWorkspace,
} from "@repo/database/testing";
import { QUEUE_CHANGE } from "@repo/features/agent-wire";
import {
  INBOX_APPROVAL_OPTION,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
} from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { managerChatReadingAnswerSchema } from "@repo/features/manager-chat-reading-wire";
import { ACTION_RESULT_STATUS } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { MESSAGE_AGENT_REFUSAL } from "../agents/coder-host/agent-message.js";
import { STEER_OUTCOME } from "../agents/coder-host/steer.js";
import {
  connected,
  MCP_CLIENT,
  memberMcpStanding,
  mintedToken,
  RESOURCE,
  REVISION,
  signUp,
} from "../testing/member-mcp-auth.js";
import { CHANGE_QUEUE_REFUSAL, THREAD_REPLY_REFUSAL } from "./agents.js";
import { MEMBER_MCP_SCOPE } from "./resource.js";
import { MEMBER_MCP_TOOL } from "./tools.js";

type ToolArguments = NonNullable<Parameters<Client["callTool"]>[0]["arguments"]>;

const decodeAnswer = Schema.decodeUnknownSync(
  Schema.Struct({
    isError: Schema.optionalKey(Schema.Boolean),
    content: Schema.Tuple([Schema.Struct({ type: Schema.Literal("text"), text: Schema.String })]),
  }),
);

const decodeReading = Schema.decodeUnknownSync(managerChatReadingAnswerSchema);

const SECRET_WORDS = "The teammate's private plan";

const said = (
  manager: Agent,
  id: string,
  text: string,
  at: string,
  from: { readonly person: string } | undefined,
  inReplyTo: string | null = null,
) =>
  Effect.flatMap(memberDb(manager.userId), (db) =>
    writeManagerChatMessage(db, {
      agentId: manager.id,
      id,
      clientKey: randomUUID(),
      authorKind: from === undefined ? MANAGER_CHAT_AUTHOR.AGENT : MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: from?.person ?? null,
      authorName: from === undefined ? "Release" : "Ada Lovelace",
      text,
      attachments: [],
      inReplyTo,
      broadcast: false,
      turnId: null,
      lineId: null,
      now: new Date(at),
    }),
  );

it.effect(
  "a member reads their Manager's chat newest first with its threads and asks, and reads nothing of a teammate's private Chief of Staff",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* memberMcpStanding();
      const member = yield* Effect.promise(() => signUp(auth));
      const teammate = yield* Effect.promise(() => signUp(auth));

      const rows = yield* Effect.gen(function* () {
        const workspaceId = yield* openWorkspace(member.userId);
        yield* joinWorkspace(workspaceId, teammate.userId);
        const manager = yield* openManagerAgent(member.userId, workspaceId);
        const chief = yield* openChiefOfStaff(teammate.userId, workspaceId);

        yield* said(manager, "a1a1a1a1", "Which base?", "2026-12-15T09:00:00Z", undefined);

        yield* said(
          manager,
          "b2b2b2b2",
          "Main.",
          "2026-12-15T09:01:00Z",
          { person: member.userId },
          "a1a1a1a1",
        );

        yield* said(manager, "c3c3c3c3", "Rebased.", "2026-12-15T09:02:00Z", undefined);
        yield* said(chief, "d4d4d4d4", SECRET_WORDS, "2026-12-15T09:03:00Z", undefined);
        yield* said(manager, "e5e5e5e5", "Ship it?", "2026-12-15T09:04:00Z", undefined);

        yield* said(
          manager,
          "f6f6f6f6",
          "Rebasing now.",
          "2026-12-15T09:05:00Z",
          undefined,
          "a1a1a1a1",
        );

        const db = yield* Database;

        const keyed = (key: string, asker: string) =>
          Effect.gen(function* () {
            const id = yield* openInboxItem(asker, workspaceId, null, manager.id, true);
            yield* db.update(inboxItem).set({ key }).where(eq(inboxItem.id, id));

            return id;
          });

        const asking = yield* keyed("a1a1a1a1", member.userId);
        const teammates = yield* keyed("c3c3c3c3", teammate.userId);
        const settled = yield* keyed("e5e5e5e5", member.userId);

        const [question] = yield* db
          .select({ id: inboxMessage.id })
          .from(inboxMessage)
          .where(eq(inboxMessage.itemId, settled));

        yield* db.insert(inboxMessage).values({
          itemId: settled,
          author: INBOX_MESSAGE_AUTHOR.MEMBER,
          userId: member.userId,
          text: "",
          answers: {
            ask: question?.id ?? expect.unreachable("the ask was not written"),
            reply: INBOX_REPLY.CHOSE,
            choices: [INBOX_APPROVAL_OPTION.APPROVE],
          },
          createdAt: new Date("2026-12-15T09:06:00Z"),
        });

        yield* db
          .update(inboxItem)
          .set({ status: INBOX_STATUS.ANSWERED, openAskMessageId: null, answeredBy: member.userId })
          .where(eq(inboxItem.id, settled));

        return { manager: manager.id, chief: chief.id, asking, teammates, settled };
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const call = (name: string, args: ToolArguments) =>
        Effect.promise(async () => {
          const answer = decodeAnswer(await client.callTool({ name, arguments: args }));

          return { refused: answer.isError === true, text: answer.content[0].text };
        });

      const read = (args: ToolArguments) =>
        Effect.map(call(MEMBER_MCP_TOOL.READ_MANAGER_CHAT, args), ({ text }) =>
          decodeReading(JSON.parse(text)),
        );

      const unreadable = yield* Effect.forEach(
        [
          [MEMBER_MCP_TOOL.READ_MANAGER_CHAT, { agentId: rows.chief }],
          [MEMBER_MCP_TOOL.READ_MANAGER_CHAT, { agentId: rows.chief, threadRoot: "d4d4d4d4" }],
        ] as const,
        ([name, args]) => call(name, args),
      );

      const chat = yield* read({ agentId: rows.manager });
      const newest = yield* read({ agentId: rows.manager, limit: 2 });
      const older = yield* read({ agentId: rows.manager, limit: 2, cursor: newest.nextCursor });
      const thread = yield* read({ agentId: rows.manager, threadRoot: "b2b2b2b2", limit: 1 });

      const earlier = yield* read({
        agentId: rows.manager,
        threadRoot: "b2b2b2b2",
        limit: 1,
        cursor: thread.nextCursor,
      });

      yield* Effect.promise(() => client.close());

      for (const refused of unreadable) {
        expect(refused.refused, refused.text).toBe(true);
        expect(refused.text).not.toContain(SECRET_WORDS);
      }

      expect(
        chat.messages.map(({ id, fromManager, replyCount }) => ({ id, fromManager, replyCount })),
      ).toEqual([
        { id: "e5e5e5e5", fromManager: true, replyCount: 0 },
        { id: "c3c3c3c3", fromManager: true, replyCount: 0 },
        { id: "a1a1a1a1", fromManager: true, replyCount: 2 },
      ]);

      expect(chat.messages.map(({ ask }) => ask)).toMatchObject([
        {
          threadId: rows.settled,
          open: false,
          answer: `Chose "${INBOX_APPROVAL_OPTION.APPROVE}".`,
        },
        { threadId: rows.teammates, open: true, waitsOnYou: false },
        { threadId: rows.asking, open: true, waitsOnYou: true },
      ]);

      expect(chat.nextCursor).toBeUndefined();
      expect(newest.messages.map(({ id }) => id)).toEqual(["e5e5e5e5", "c3c3c3c3"]);
      expect(older.messages.map(({ id }) => id)).toEqual(["a1a1a1a1"]);
      expect(older.nextCursor).toBeUndefined();
      expect(thread.root?.id).toBe("a1a1a1a1");
      expect(thread.messages.map(({ id }) => id)).toEqual(["f6f6f6f6"]);

      expect(
        earlier.messages.map(({ id, from, threadRoot }) => ({ id, from, threadRoot })),
      ).toEqual([{ id: "b2b2b2b2", from: "you", threadRoot: "a1a1a1a1" }]);

      expect(earlier.nextCursor).toBeUndefined();
    }),
);

it.effect(
  "a member replies in their Manager's thread through an outside app as their own reply marked with that app, sent at once even with queue true, and no thread of another workspace's Manager and no coding agent takes one, nor does a Manager take a queue change",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* memberMcpStanding();
      const member = yield* Effect.promise(() => signUp(auth));
      const stranger = yield* Effect.promise(() => signUp(auth));

      const rows = yield* Effect.gen(function* () {
        const workspaceId = yield* openWorkspace(member.userId);
        const manager = yield* openManagerAgent(member.userId, workspaceId);

        const task = yield* createTask(member.userId, {
          organizationId: workspaceId,
          name: "Seats",
        });

        const coder = yield* openTaskAgent(member.userId, workspaceId, task.id);
        const foreign = yield* openManagerAgent(stranger.userId);

        yield* said(manager, "a1a1a1a1", "Which base?", "2026-12-15T09:00:00Z", undefined);

        yield* said(
          manager,
          "b2b2b2b2",
          "Still checking.",
          "2026-12-15T09:01:00Z",
          undefined,
          "a1a1a1a1",
        );

        yield* said(foreign, "f9f9f9f9", SECRET_WORDS, "2026-12-15T09:02:00Z", undefined);

        return { manager, coder, foreign };
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const send = (args: ToolArguments) =>
        Effect.promise(async () => {
          const answer = decodeAnswer(
            await client.callTool({ name: MEMBER_MCP_TOOL.MESSAGE_AGENT, arguments: args }),
          );

          return { refused: answer.isError === true, text: answer.content[0].text };
        });

      const refused = yield* Effect.forEach(
        [
          { agentId: rows.manager.id, text: "Planted.", threadRoot: "f9f9f9f9" },
          { agentId: rows.foreign.id, text: "Planted.", threadRoot: "f9f9f9f9" },
          { agentId: rows.coder, text: "Planted.", threadRoot: "a1a1a1a1" },
        ],
        send,
      );

      const replied = yield* send({
        agentId: rows.manager.id,
        text: "Main, please.",
        queue: true,
        threadRoot: "b2b2b2b2",
      });

      const queueChange = decodeAnswer(
        yield* Effect.promise(() =>
          client.callTool({
            name: MEMBER_MCP_TOOL.CHANGE_AGENT_QUEUE,
            arguments: { agentId: rows.manager.id, change: { change: QUEUE_CHANGE.RESUME } },
          }),
        ),
      );

      yield* Effect.promise(() => client.close());

      const threads = yield* Effect.all({
        own: Effect.flatMap(memberDb(member.userId), (db) =>
          readManagerChatThread(db, rows.manager.id, "a1a1a1a1"),
        ),
        foreign: Effect.flatMap(memberDb(stranger.userId), (db) =>
          readManagerChatThread(db, rows.foreign.id, "f9f9f9f9"),
        ),
      }).pipe(Effect.provide(services));

      expect(refused.map(({ text }) => JSON.parse(text))).toEqual([
        { status: ACTION_RESULT_STATUS.REJECTED, reason: THREAD_REPLY_REFUSAL.NO_THREAD },
        { status: ACTION_RESULT_STATUS.REJECTED, reason: MESSAGE_AGENT_REFUSAL.NO_AGENT },
        { status: ACTION_RESULT_STATUS.REJECTED, reason: THREAD_REPLY_REFUSAL.NOT_MANAGER },
      ]);

      expect(JSON.parse(queueChange.content[0].text)).toEqual({
        status: ACTION_RESULT_STATUS.REJECTED,
        reason: CHANGE_QUEUE_REFUSAL.MANAGER,
      });

      expect(replied.refused, replied.text).toBe(false);
      expect(JSON.parse(replied.text)).toMatchObject({
        delivery: STEER_OUTCOME.SENT,
        threadRoot: "a1a1a1a1",
        note: expect.stringMatching(
          /^Not queued: a Manager takes no queue, so this went to its chat now/u,
        ),
      });

      expect(
        threads.own.map(({ text, authorUserId, viaClientId, threadRoot }) => ({
          text,
          authorUserId,
          viaClientId,
          threadRoot,
        })),
      ).toEqual([
        { text: "Which base?", authorUserId: null, viaClientId: null, threadRoot: null },
        { text: "Still checking.", authorUserId: null, viaClientId: null, threadRoot: "a1a1a1a1" },
        {
          text: "Main, please.",
          authorUserId: member.userId,
          viaClientId: MCP_CLIENT.id,
          threadRoot: "a1a1a1a1",
        },
      ]);

      expect(threads.foreign.map(({ text }) => text)).toEqual([SECRET_WORDS]);
    }),
);
