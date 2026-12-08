import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { FROM_MESSAGE_HOW } from "@repo/features/agent-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { Effect, Option } from "effect";
import {
  beginTurnSteps,
  getTestDB,
  openAccount,
  openManagerAgent,
  openRunningTurn,
  openWorkspace,
  takeChatLine,
} from "../../testing/index.js";
import { findFromMessage } from "../from-message.js";
import { writeManagerChatMessage } from "../manager-chat-messages.js";

const NOW = new Date("2026-12-07T12:00:00Z");

const callerOf = (manager: {
  readonly id: string;
  readonly userId: string;
  readonly conversationId: string;
}) => ({
  userId: manager.userId,
  agentId: manager.id,
  conversationId: manager.conversationId,
});

const targetOf = (manager: { readonly userId: string; readonly conversationId: string }) => ({
  userId: manager.userId,
  conversationId: manager.conversationId,
});

const chosen = (found: Option.Option<{ readonly chatId: string; readonly how: string }>) =>
  Option.match(found, {
    onNone: () => null,
    onSome: ({ chatId, how }) => [chatId, how],
  });

it.layer(getTestDB())("the message a Manager's call came from", (it) => {
  it.effect(
    "a name is taken only for a member's line in the caller's own chat that one of its turns took; any other, another account's included, falls through to the turn's lines",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const stranger = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const manager = yield* openManagerAgent(owner, workspaceId);
        const other = yield* openManagerAgent(owner, workspaceId);
        const strangers = yield* openManagerAgent(stranger, yield* openWorkspace(stranger));
        const earlier = yield* openRunningTurn(targetOf(manager), []);
        const turnId = yield* openRunningTurn(targetOf(manager), []);
        const otherTurn = yield* openRunningTurn(targetOf(other), []);
        const strangerTurn = yield* openRunningTurn(targetOf(strangers), []);

        yield* takeChatLine(manager, { member: owner, chatId: "0a0a0a0a", turnId: earlier });
        yield* takeChatLine(manager, { member: owner, chatId: "a1a1a1a1", turnId });
        yield* takeChatLine(manager, { member: owner, chatId: "b2b2b2b2", turnId });
        yield* takeChatLine(manager, { member: owner, chatId: "c3c3c3c3", turnId });
        yield* takeChatLine(manager, { member: owner, chatId: "d4d4d4d4", turnId: null });
        yield* takeChatLine(other, { member: owner, chatId: "e5e5e5e5", turnId: otherTurn });

        yield* takeChatLine(strangers, {
          member: stranger,
          chatId: "a7a7a7a7",
          turnId: strangerTurn,
        });

        yield* writeManagerChatMessage(owner, {
          agentId: manager.id,
          id: "f6f6f6f6",
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.AGENT,
          authorUserId: null,
          authorName: "Release manager",
          text: "On it.",
          attachments: [],
          inReplyTo: null,
          broadcast: false,
          turnId,
          lineId: null,
          now: NOW,
        });

        const named = (chatId: string) =>
          Effect.map(findFromMessage(callerOf(manager), { turnId, named: chatId }), chosen);

        assert.deepEqual(
          yield* Effect.all(
            [
              "a1a1a1a1",
              "b2b2b2b2",
              "0a0a0a0a",
              "d4d4d4d4",
              "e5e5e5e5",
              "f6f6f6f6",
              "a7a7a7a7",
              "9z9z9z9z",
            ].map(named),
          ),
          [
            ["a1a1a1a1", FROM_MESSAGE_HOW.NAMED],
            ["b2b2b2b2", FROM_MESSAGE_HOW.NAMED],
            ["0a0a0a0a", FROM_MESSAGE_HOW.NAMED],
            ["c3c3c3c3", FROM_MESSAGE_HOW.INFERRED],
            ["c3c3c3c3", FROM_MESSAGE_HOW.INFERRED],
            ["c3c3c3c3", FROM_MESSAGE_HOW.INFERRED],
            ["c3c3c3c3", FROM_MESSAGE_HOW.INFERRED],
            ["c3c3c3c3", FROM_MESSAGE_HOW.INFERRED],
          ],
        );
      }),
  );

  it.effect(
    "with no name, a turn's one member line is its only source, and of several the latest taken before the call is inferred",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const manager = yield* openManagerAgent(owner, yield* openWorkspace(owner));
        const caller = callerOf(manager);
        const alone = yield* openRunningTurn(targetOf(manager), []);
        yield* takeChatLine(manager, { member: owner, chatId: "a1a1a1a1", turnId: alone });

        const only = chosen(yield* findFromMessage(caller, { turnId: alone, named: undefined }));

        const several = yield* openRunningTurn(targetOf(manager), []);
        yield* takeChatLine(manager, { member: owner, chatId: "b2b2b2b2", turnId: several });

        yield* takeChatLine(manager, {
          member: teammate,
          chatId: "c3c3c3c3",
          turnId: several,
          afterStep: 1,
        });

        yield* takeChatLine(manager, {
          member: owner,
          chatId: "d4d4d4d4",
          turnId: several,
          afterStep: 2,
        });

        yield* beginTurnSteps(targetOf(manager), several, 2);

        const inferred = chosen(
          yield* findFromMessage(caller, { turnId: several, named: undefined }),
        );

        assert.deepEqual(
          { only, inferred },
          {
            only: ["a1a1a1a1", FROM_MESSAGE_HOW.ONLY],
            inferred: ["c3c3c3c3", FROM_MESSAGE_HOW.INFERRED],
          },
        );
      }),
  );

  it.effect(
    "a turn no member's line woke, another account's turn, or no running turn at all, comes from no message",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const stranger = yield* openAccount;
        const manager = yield* openManagerAgent(owner, yield* openWorkspace(owner));
        const strangers = yield* openManagerAgent(stranger, yield* openWorkspace(stranger));
        const woken = yield* openRunningTurn(targetOf(manager), [{ automation: "Nightly triage" }]);
        const strangerTurn = yield* openRunningTurn(targetOf(strangers), []);
        yield* takeChatLine(manager, { member: owner, chatId: "a1a1a1a1", turnId: null });

        yield* takeChatLine(strangers, {
          member: stranger,
          chatId: "b2b2b2b2",
          turnId: strangerTurn,
        });

        const found = yield* Effect.all([
          findFromMessage(callerOf(manager), { turnId: woken, named: undefined }),
          findFromMessage(callerOf(manager), { turnId: strangerTurn, named: undefined }),
          findFromMessage(callerOf(manager), { turnId: null, named: undefined }),
        ]);

        assert.deepEqual(found.map(chosen), [null, null, null]);
      }),
  );
});
