import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { Effect, Option } from "effect";
import { expect } from "vitest";
import { memberDb } from "../../core/scoped-db.js";
import { ORIGIN_KIND, ORIGIN_LINK_HOW } from "../../origin-vocabulary.js";
import {
  beginTurnSteps,
  getTestDB,
  openAccount,
  openManagerAgent,
  openRunningTurn,
  openWorkspace,
  takeAutomationLine,
  takeChatLine,
  takeRelayedLine,
} from "../../testing/index.js";
import { createAutomation, recordAutomationRun } from "../automation-store.js";
import { findTurnCause, TURN_CAUSE, type TurnCause, turnTookMemberLine } from "../from-message.js";
import { writeManagerChatMessage } from "../manager-chat-messages.js";
import { recordOrigin } from "../origins.js";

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

const chosen = (found: TurnCause) => {
  switch (found.kind) {
    case TURN_CAUSE.LINE:
      return [found.chatId, found.how];
    case TURN_CAUSE.CARRIED:
      return [found.origins.map((each) => each.said?.chatId ?? null), found.how];
    case TURN_CAUSE.SEVERAL:
      return [TURN_CAUSE.SEVERAL, found.requesterNames.length];
    case TURN_CAUSE.NONE:
      return null;
  }
};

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

        yield* writeManagerChatMessage(yield* memberDb(owner), {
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
          Effect.map(findTurnCause(callerOf(manager), { turnId, named: chatId }), chosen);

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
            ["a1a1a1a1", ORIGIN_LINK_HOW.NAMED],
            ["b2b2b2b2", ORIGIN_LINK_HOW.NAMED],
            ["0a0a0a0a", ORIGIN_LINK_HOW.NAMED],
            [TURN_CAUSE.SEVERAL, 1],
            [TURN_CAUSE.SEVERAL, 1],
            [TURN_CAUSE.SEVERAL, 1],
            [TURN_CAUSE.SEVERAL, 1],
            [TURN_CAUSE.SEVERAL, 1],
          ],
        );
      }),
  );

  it.effect(
    "with no name, a turn's one member line is its only source, and multiple lines taken before the call — whether from one member or two — are refused as several",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const manager = yield* openManagerAgent(owner, yield* openWorkspace(owner));
        const caller = callerOf(manager);
        const alone = yield* openRunningTurn(targetOf(manager), []);
        yield* takeChatLine(manager, { member: owner, chatId: "a1a1a1a1", turnId: alone });

        const several = yield* openRunningTurn(targetOf(manager), []);
        yield* takeChatLine(manager, { member: owner, chatId: "b2b2b2b2", turnId: several });

        yield* takeChatLine(manager, {
          member: owner,
          chatId: "c3c3c3c3",
          turnId: several,
          afterStep: 1,
        });

        yield* takeChatLine(manager, {
          member: teammate,
          chatId: "d4d4d4d4",
          turnId: several,
          afterStep: 2,
        });

        yield* beginTurnSteps(targetOf(manager), several, 2);

        const mixed = yield* openRunningTurn(targetOf(manager), []);
        yield* takeChatLine(manager, { member: owner, chatId: "e5e5e5e5", turnId: mixed });
        yield* takeChatLine(manager, { member: teammate, chatId: "f6f6f6f6", turnId: mixed });

        const found = yield* Effect.all(
          [alone, several, mixed].map((turnId) =>
            Effect.map(findTurnCause(caller, { turnId, named: undefined }), chosen),
          ),
        );

        assert.deepEqual(found, [
          ["a1a1a1a1", ORIGIN_LINK_HOW.ONLY],
          [TURN_CAUSE.SEVERAL, 1],
          [TURN_CAUSE.SEVERAL, 2],
        ]);
      }),
  );

  it.effect(
    "a relayed line carries its origins into the turn that took it, the carried message may be named, and two members' Slack messages, which cannot be named, are not refused",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const chief = yield* openManagerAgent(owner, workspaceId);
        const manager = yield* openManagerAgent(owner, workspaceId);
        const chiefTurn = yield* openRunningTurn(targetOf(chief), []);
        yield* takeChatLine(chief, { member: owner, chatId: "a1a1a1a1", turnId: chiefTurn });

        const carried = yield* recordOrigin({
          source: { kind: ORIGIN_KIND.MEMBER_MESSAGE, managerId: chief.id, chatId: "a1a1a1a1" },
          requesterUserId: owner,
        });

        const relayed = yield* openRunningTurn(targetOf(manager), []);

        yield* takeRelayedLine(targetOf(manager), {
          sender: chief.id,
          turnId: relayed,
          origins: [carried],
        });

        const later = yield* openRunningTurn(targetOf(manager), []);

        const slack = yield* Effect.forEach([owner, teammate], (requesterUserId, index) =>
          recordOrigin({
            source: {
              kind: ORIGIN_KIND.SLACK_MESSAGE,
              workspaceId,
              channel: "C0123",
              ts: `1765230000.00000${index}`,
            },
            requesterUserId,
          }),
        );

        const fromSlack = yield* openRunningTurn(targetOf(manager), []);

        yield* takeRelayedLine(targetOf(manager), {
          sender: chief.id,
          turnId: fromSlack,
          origins: slack,
        });

        const found = yield* Effect.all([
          Effect.map(
            findTurnCause(callerOf(manager), { turnId: relayed, named: undefined }),
            chosen,
          ),
          Effect.map(
            findTurnCause(callerOf(manager), { turnId: later, named: "a1a1a1a1" }),
            chosen,
          ),
          Effect.map(findTurnCause(callerOf(manager), { turnId: later, named: undefined }), chosen),
          Effect.map(
            findTurnCause(callerOf(manager), { turnId: fromSlack, named: undefined }),
            chosen,
          ),
        ]);

        assert.deepEqual(found, [
          [["a1a1a1a1"], ORIGIN_LINK_HOW.INHERITED],
          [["a1a1a1a1"], ORIGIN_LINK_HOW.NAMED],
          null,
          [[null, null], ORIGIN_LINK_HOW.INHERITED],
        ]);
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
          findTurnCause(callerOf(manager), { turnId: woken, named: undefined }),
          findTurnCause(callerOf(manager), { turnId: strangerTurn, named: undefined }),
          findTurnCause(callerOf(manager), { turnId: null, named: undefined }),
        ]);

        expect(found.map(chosen)).toEqual([null, null, null]);
      }),
  );

  it.effect(
    "an automation-only turn carries its automation run, a mixed member + automation turn is several and accepts naming the run or none, and two lines from the same member are several",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const manager = yield* openManagerAgent(owner, workspaceId);
        const caller = callerOf(manager);

        const auto = Option.getOrThrow(
          yield* createAutomation(yield* memberDb(owner), {
            organizationId: workspaceId,
            name: "Nightly check",
            trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 9 * * *", timezone: "UTC" },
            action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Check status." },
            guards: AUTOMATION_DEFAULT_GUARDS,
            nextRunAt: null,
            webhookSecretHash: null,
          }),
        );

        const run = Option.getOrThrow(
          yield* recordAutomationRun(auto, {
            dedupeKey: randomUUID(),
            firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: 1_000 },
            firedAt: new Date(1_000),
          }),
        );

        const runOriginId = yield* recordOrigin({
          source: { kind: ORIGIN_KIND.AUTOMATION_RUN, runId: run.id },
          requesterUserId: null,
        });

        const autoOnly = yield* openRunningTurn(targetOf(manager), []);
        yield* takeAutomationLine(targetOf(manager), {
          automation: auto.name,
          automationId: auto.id,
          turnId: autoOnly,
          origins: [runOriginId],
        });

        const mixed = yield* openRunningTurn(targetOf(manager), []);
        yield* takeChatLine(manager, { member: owner, chatId: "a1a1a1a1", turnId: mixed });
        yield* takeAutomationLine(targetOf(manager), {
          automation: auto.name,
          automationId: auto.id,
          turnId: mixed,
          origins: [runOriginId],
        });

        const sameMemberTwo = yield* openRunningTurn(targetOf(manager), []);
        yield* takeChatLine(manager, { member: owner, chatId: "b2b2b2b2", turnId: sameMemberTwo });
        yield* takeChatLine(manager, { member: owner, chatId: "c3c3c3c3", turnId: sameMemberTwo });

        const sharedOrigin = yield* recordOrigin({
          source: { kind: ORIGIN_KIND.MEMBER_MESSAGE, managerId: manager.id, chatId: "a1a1a1a1" },
          requesterUserId: owner,
        });

        const duplicateRelay = yield* openRunningTurn(targetOf(manager), []);
        yield* takeRelayedLine(targetOf(manager), {
          sender: manager.id,
          turnId: duplicateRelay,
          origins: [sharedOrigin],
        });
        yield* takeRelayedLine(targetOf(manager), {
          sender: manager.id,
          turnId: duplicateRelay,
          origins: [sharedOrigin],
        });

        const autoOnlyCause = yield* findTurnCause(caller, { turnId: autoOnly, named: undefined });
        const mixedUnnamed = yield* findTurnCause(caller, { turnId: mixed, named: undefined });
        const mixedNamedRun = yield* findTurnCause(caller, { turnId: mixed, named: run.id });
        const mixedNamedNone = yield* findTurnCause(caller, { turnId: mixed, named: "none" });

        const sameMemberCause = yield* findTurnCause(caller, {
          turnId: sameMemberTwo,
          named: undefined,
        });

        const duplicateRelayCause = yield* findTurnCause(caller, {
          turnId: duplicateRelay,
          named: undefined,
        });

        expect(autoOnlyCause.kind).toBe(TURN_CAUSE.CARRIED);
        expect(
          autoOnlyCause.kind === TURN_CAUSE.CARRIED
            ? autoOnlyCause.origins.map((each) => each.originId)
            : [],
        ).toEqual([runOriginId]);
        expect(mixedUnnamed.kind).toBe(TURN_CAUSE.SEVERAL);
        expect(mixedNamedRun.kind).toBe(TURN_CAUSE.CARRIED);
        expect(
          mixedNamedRun.kind === TURN_CAUSE.CARRIED
            ? [mixedNamedRun.how, mixedNamedRun.origins.map((each) => each.originId)]
            : [],
        ).toEqual([ORIGIN_LINK_HOW.NAMED, [runOriginId]]);
        expect(mixedNamedNone).toEqual({ kind: TURN_CAUSE.NONE });
        expect(sameMemberCause.kind).toBe(TURN_CAUSE.SEVERAL);
        expect(duplicateRelayCause.kind).toBe(TURN_CAUSE.CARRIED);
        expect(
          duplicateRelayCause.kind === TURN_CAUSE.CARRIED
            ? duplicateRelayCause.origins.map((each) => each.originId)
            : [],
        ).toEqual([sharedOrigin]);
      }),
  );

  it.effect(
    "a turn took a member's line only where a member's own chat line went into it, never a relayed or automation line, and never as another account reads it",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const stranger = yield* openAccount;
        const manager = yield* openManagerAgent(owner, yield* openWorkspace(owner));
        const asked = yield* openRunningTurn(targetOf(manager), []);
        const relayed = yield* openRunningTurn(targetOf(manager), []);
        const automated = yield* openRunningTurn(targetOf(manager), []);

        yield* takeChatLine(manager, { member: owner, chatId: "e5e5e5e5", turnId: asked });
        yield* takeRelayedLine(targetOf(manager), {
          sender: manager.id,
          turnId: relayed,
          origins: [],
        });
        yield* takeAutomationLine(targetOf(manager), {
          automation: "Nightly triage",
          turnId: automated,
          origins: [],
        });

        const took = (userId: string, turnId: string) =>
          turnTookMemberLine({ ...callerOf(manager), userId }, turnId);

        expect([
          yield* took(owner, asked),
          yield* took(owner, relayed),
          yield* took(owner, automated),
          yield* took(stranger, asked),
        ]).toEqual([true, false, false, false]);
      }),
  );
});
