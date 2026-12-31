import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readVisibleAgent } from "@repo/database/models/agent-store";
import { readMessageQuote } from "@repo/database/models/message-quotes";
import { coderOpenToWorkspace } from "@repo/database/models/workspace-store";
import { workspaceTokenRepository } from "@repo/database/schemas";
import { agentTable } from "@repo/database/schemas/agent";
import { messages } from "@repo/database/schemas/storage";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  joinWorkspace,
  openAccount,
  openAgentOnOwnTask,
  openChiefOfStaff,
  openManagerAgent,
  openPrivateManager,
  openPrivateTask,
  openTaskAgent,
  openWorkspace,
  setPrimaryRepository,
  takeChatLine,
} from "@repo/database/testing";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { MESSAGE_PREVIEW_SOURCE, QUOTE_PLACE } from "@repo/features/message-preview-wire";
import { MESSAGE_AUTHOR, MESSAGE_CHANNEL, MESSAGE_ROLE, Viewer } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { agentViewer } from "./answer-reach.js";
import { keepForwardedCopies, keepQuotesOfSend, readMessageAs } from "./message-quotes.js";

const LINKED = "b2b2b2b2";

it.layer(getTestDB())("a link to a message only some members open", (it) => {
  it.effect("keeps its words in its own chat and in no other", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspace = yield* openWorkspace(owner);
      const secret = yield* openPrivateManager(owner, workspace);
      const chief = yield* openChiefOfStaff(owner, workspace);
      const otherPrivate = yield* openPrivateManager(owner, workspace);
      const shared = yield* openManagerAgent(owner, workspace);

      yield* Effect.forEach([secret, chief], (source) =>
        takeChatLine(source, { member: owner, chatId: LINKED, turnId: null }),
      );

      const keptIn = (source: { readonly id: string }) => (place: typeof shared) =>
        Effect.gen(function* () {
          const messageId = randomUUID().slice(0, 8);
          yield* takeChatLine(place, { member: owner, chatId: messageId, turnId: null });
          const holder = { agentId: place.id, messageId };

          yield* keepQuotesOfSend({
            senderUserId: owner,
            holder,
            place: { kind: QUOTE_PLACE.CHAT, agentId: place.id },
            text: `See https://vespin.dev/acme/agent/${source.id}/message/${LINKED}`,
            showLinked: true,
          });

          const linked = { agentId: source.id, messageId: LINKED };

          return Option.isSome(yield* readMessageQuote(owner, { holder, linked }));
        });

      expect(yield* Effect.forEach([secret, otherPrivate, shared, chief], keptIn(secret))).toEqual([
        true,
        false,
        false,
        false,
      ]);

      expect(yield* Effect.forEach([chief, secret, shared], keptIn(chief))).toEqual([
        true,
        false,
        false,
      ]);
    }),
  );
});

const SENT = new Date("2026-12-20T10:00:00Z");

const REPLY = "The flaky test waits on a timer. I replaced it.";

const agentRow = (userId: string, agentId: string) =>
  Effect.map(readVisibleAgent(userId, agentId), Option.getOrThrow);

type Line = Partial<typeof messages.$inferInsert>;

let written = 0;

const lineOf = (
  agent: { readonly userId: string; readonly conversationId: string },
  line: Line = {},
) =>
  Effect.gen(function* () {
    const id = randomUUID();
    written += 1;

    yield* Database.use((db) =>
      db.insert(messages).values({
        id,
        userId: agent.userId,
        conversationId: agent.conversationId,
        seq: written,
        clientId: randomUUID(),
        role: MESSAGE_ROLE.ASSISTANT,
        parts: [{ type: "text", text: REPLY }],
        metadata: { author: MESSAGE_AUTHOR.MODEL },
        placedAt: SENT,
        finishedAt: SENT,
        ...line,
      }),
    );

    return id;
  });

const typedBy = (userId: string, words: string): Line => ({
  role: MESSAGE_ROLE.USER,
  parts: [{ type: "text", text: words }],
  metadata: { channel: MESSAGE_CHANNEL.TYPED },
  sender: MESSAGE_SENDER.MEMBER,
  senderUserId: userId,
});

it.layer(getTestDB())("a message of a coding agent's transcript", (it) => {
  it.effect(
    "reads as its author said it, and no line the app or a webhook wrote reads at all",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const coder = yield* agentRow(owner, yield* openAgentOnOwnTask(owner, workspaceId));
        const reader = { userId: owner, workspaceId, viewer: undefined };

        const read = (line: Line) =>
          Effect.gen(function* () {
            const messageId = yield* lineOf(coder, line);
            const found = yield* readMessageAs(reader, { agentId: coder.id, messageId });

            return Option.getOrUndefined(found)?.preview;
          });

        expect(yield* read({})).toMatchObject({
          authorKind: MANAGER_CHAT_AUTHOR.AGENT,
          at: SENT.getTime(),
          sourceKind: MESSAGE_PREVIEW_SOURCE.CHAT,
          text: REPLY,
        });

        expect(yield* read(typedBy(owner, "Fix the flaky test"))).toMatchObject({
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: owner,
          text: "Fix the flaky test",
        });

        const automated = {
          ...typedBy(owner, "A webhook's body"),
          metadata: { channel: MESSAGE_CHANNEL.START, brief: "prompt" },
          sender: MESSAGE_SENDER.AUTOMATION,
          senderUserId: null,
          senderName: "Nightly",
        } as const;

        const wakeup = {
          ...typedBy(owner, "Read the checks"),
          metadata: { channel: MESSAGE_CHANNEL.APP },
          sender: MESSAGE_SENDER.APP,
          senderUserId: null,
        } as const;

        expect([yield* read(automated), yield* read(wakeup)]).toEqual([undefined, undefined]);
      }),
  );

  it.effect("reads to whoever opens its agent, and to no one else", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const teammate = yield* openAccount;
      const stranger = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const elsewhere = yield* openWorkspace(stranger);
      yield* joinWorkspace(workspaceId, teammate);
      const secret = yield* openPrivateManager(owner, workspaceId);
      const shared = yield* openManagerAgent(owner, workspaceId);
      const { id: taskId } = yield* openPrivateTask(owner, workspaceId, secret.id, "Hiring");
      const open = yield* agentRow(owner, yield* openAgentOnOwnTask(owner, workspaceId));
      const closed = yield* agentRow(owner, yield* openTaskAgent(owner, workspaceId, taskId));

      const reads = (source: typeof open) =>
        Effect.gen(function* () {
          const key = { agentId: source.id, messageId: yield* lineOf(source) };

          const readers = [
            { userId: owner, workspaceId, viewer: undefined },
            { userId: teammate, workspaceId, viewer: undefined },
            { userId: stranger, workspaceId, viewer: undefined },
            { userId: stranger, workspaceId: elsewhere, viewer: undefined },
            { userId: owner, workspaceId, viewer: agentViewer(shared) },
            { userId: owner, workspaceId, viewer: agentViewer(secret) },
          ];

          return yield* Effect.forEach(readers, (reader) =>
            Effect.map(readMessageAs(reader, key), Option.isSome),
          );
        });

      expect(yield* reads(open)).toEqual([true, true, false, false, true, true]);
      expect(yield* reads(closed)).toEqual([true, false, false, false, false, true]);

      const besides = yield* readMessageAs(
        { userId: owner, workspaceId, viewer: undefined },
        { agentId: open.id, messageId: yield* lineOf(closed) },
      );

      expect(besides).toEqual(Option.none());
    }),
  );

  it.effect("is open to its workspace only as asked by who reaches the agent", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const teammate = yield* openAccount;
      yield* joinWorkspace(workspaceId, teammate);
      const stranger = yield* openAccount;
      yield* openWorkspace(stranger);
      const coder = yield* agentRow(owner, yield* openAgentOnOwnTask(owner, workspaceId));

      const openFor = (userId: string) =>
        Effect.flatMap(memberDb(userId), (db) => coderOpenToWorkspace(db, coder));

      expect(yield* openFor(owner)).toBe(true);
      expect(yield* openFor(teammate)).toBe(true);
      expect(yield* openFor(stranger)).toBe(false);
    }),
  );

  it.effect("is copied only from an agent every member of the holder's workspace opens", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const secret = yield* openPrivateManager(owner, workspaceId);
      const shared = yield* openManagerAgent(owner, workspaceId);
      const abroad = yield* openManagerAgent(owner, yield* openWorkspace(owner));
      const { id: taskId } = yield* openPrivateTask(owner, workspaceId, secret.id, "Hiring");
      const open = yield* agentRow(owner, yield* openAgentOnOwnTask(owner, workspaceId));
      const closed = yield* agentRow(owner, yield* openTaskAgent(owner, workspaceId, taskId));
      const scoped = yield* agentRow(owner, yield* openAgentOnOwnTask(owner, workspaceId));
      const homeless = yield* agentRow(owner, yield* openAgentOnOwnTask(owner, workspaceId));

      const patched = (agentId: string, patch: Partial<typeof agentTable.$inferInsert>) =>
        Database.use((db) => db.update(agentTable).set(patch).where(eq(agentTable.id, agentId)));

      yield* patched(scoped.id, { githubAccess: GITHUB_ACCESS.TOKEN });
      yield* setPrimaryRepository(homeless.id, null);

      const copied = (source: typeof open, holder: typeof shared) =>
        Effect.gen(function* () {
          const linked = { agentId: source.id, messageId: yield* lineOf(source) };

          const copyIn = (keep: (messageId: string) => ReturnType<typeof keepQuotesOfSend>) =>
            Effect.gen(function* () {
              const messageId = randomUUID().slice(0, 8);
              yield* takeChatLine(holder, { member: owner, chatId: messageId, turnId: null });
              yield* keep(messageId);

              const kept = yield* readMessageQuote(owner, {
                holder: { agentId: holder.id, messageId },
                linked,
              });

              return Option.getOrUndefined(kept)?.text;
            });

          const sentBy = (showLinked: boolean) => (messageId: string) =>
            keepQuotesOfSend({
              senderUserId: owner,
              holder: { agentId: holder.id, messageId },
              place: { kind: QUOTE_PLACE.CHAT, agentId: holder.id },
              text: `https://vespin.dev/acme/agent/${linked.agentId}/message/${linked.messageId}`,
              showLinked,
            });

          const read = yield* readMessageAs(
            { userId: owner, workspaceId, viewer: undefined },
            linked,
          );

          return {
            byAgent: yield* copyIn((messageId) =>
              keepForwardedCopies(
                Viewer.cases.Member.make({ userId: owner }),
                holder,
                messageId,
                Option.toArray(read),
              ),
            ),
            byPerson: yield* copyIn(sentBy(true)),
            linkOnly: yield* copyIn(sentBy(false)),
          };
        });

      const kept = { byAgent: REPLY, byPerson: REPLY, linkOnly: undefined };
      const none = { byAgent: undefined, byPerson: undefined, linkOnly: undefined };

      expect(yield* copied(open, shared)).toEqual(kept);
      expect(yield* copied(homeless, shared)).toEqual(kept);
      expect(yield* copied(closed, shared)).toEqual(none);
      expect(yield* copied(closed, secret)).toEqual(none);
      expect(yield* copied(scoped, shared)).toEqual(none);
      expect(yield* copied(open, abroad)).toEqual(none);

      yield* Database.use((db) =>
        db.insert(workspaceTokenRepository).values({
          organizationId: workspaceId,
          repository: "acme/secret",
          addedByUserId: owner,
          addedAt: SENT,
        }),
      );

      expect(yield* copied(homeless, shared)).toEqual(none);
      expect(yield* copied(open, shared)).toEqual(kept);
    }),
  );
});
