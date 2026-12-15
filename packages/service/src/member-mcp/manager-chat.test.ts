import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import type { Client } from "@modelcontextprotocol/client";
import { Database } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import { writeManagerChatMessage } from "@repo/database/models/manager-chat-messages";
import { inboxItem } from "@repo/database/schemas/inbox";
import {
  joinWorkspace,
  openChiefOfStaff,
  openInboxItem,
  openManagerAgent,
  openWorkspace,
} from "@repo/database/testing";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { managerChatReadingAnswerSchema } from "@repo/features/manager-chat-reading-wire";
import { eq } from "drizzle-orm";
import { Effect, Schema } from "effect";
import {
  connected,
  MCP_CLIENT,
  memberMcpStanding,
  mintedToken,
  RESOURCE,
  REVISION,
  signUp,
} from "../testing/member-mcp-auth.js";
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
  writeManagerChatMessage(manager.userId, {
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
  });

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
        const asking = yield* openInboxItem(member.userId, workspaceId, null, manager.id, true);
        const db = yield* Database;
        yield* db.update(inboxItem).set({ key: "a1a1a1a1" }).where(eq(inboxItem.id, asking));

        return { manager: manager.id, chief: chief.id, asking };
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
      const newest = yield* read({ agentId: rows.manager, limit: 1 });
      const older = yield* read({ agentId: rows.manager, limit: 1, cursor: newest.nextCursor });
      const thread = yield* read({ agentId: rows.manager, threadRoot: "b2b2b2b2" });
      yield* Effect.promise(() => client.close());

      for (const refused of unreadable) {
        expect(refused.refused, refused.text).toBe(true);
        expect(refused.text).not.toContain(SECRET_WORDS);
      }

      expect(
        chat.messages.map(({ id, fromManager, replyCount }) => ({ id, fromManager, replyCount })),
      ).toEqual([
        { id: "c3c3c3c3", fromManager: true, replyCount: 0 },
        { id: "a1a1a1a1", fromManager: true, replyCount: 1 },
      ]);

      expect(chat.messages[1]?.ask).toMatchObject({ threadId: rows.asking, open: true });
      expect(chat.nextCursor).toBeUndefined();
      expect(newest.messages.map(({ id }) => id)).toEqual(["c3c3c3c3"]);
      expect(older.messages.map(({ id }) => id)).toEqual(["a1a1a1a1"]);
      expect(older.nextCursor).toBeUndefined();
      expect(thread.root?.id).toBe("a1a1a1a1");

      expect(thread.messages.map(({ id, from, threadRoot }) => ({ id, from, threadRoot }))).toEqual(
        [{ id: "b2b2b2b2", from: "you", threadRoot: "a1a1a1a1" }],
      );
    }),
);
