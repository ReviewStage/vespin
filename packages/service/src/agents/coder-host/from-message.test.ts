import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readAgent } from "@repo/database/models/agent-store";
import { createAutomation, recordAutomationRun } from "@repo/database/models/automation-store";
import { linkOrigins, recordOrigin } from "@repo/database/models/origins";
import { ORIGIN_KIND, ORIGIN_LINK_HOW, ORIGIN_SUBJECT } from "@repo/database/origin-vocabulary";
import { turns } from "@repo/database/schemas/storage";
import {
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openManagerAgent,
  openRunningTurn,
  openWorkspace,
  takeAutomationLine,
  takeChatLine,
  takeRelayedLine,
} from "@repo/database/testing";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { TURN_STATUS } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Option, Result } from "effect";
import { expect } from "vitest";
import { carriedChatIds, causeCarriedBy, causeOfCall, causeOfRelay } from "./from-message.js";

const BIRTH = "a1a1a1a1";
const FOLLOW_UP = "b2b2b2b2";

it.layer(getTestDB())("the message a steered worker's new work came from", (it) => {
  it.effect(
    "a worker's work is credited to the message its latest turn carried, even once that turn settled, and to its birth message when the turn carried none",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const manager = yield* openManagerAgent(owner, workspaceId);
        const workerId = yield* openAgentOnOwnTask(owner, workspaceId);

        const worker = Option.getOrThrow(yield* readAgent(owner, workerId));
        const target = { userId: worker.userId, conversationId: worker.conversationId };

        const originOf = (chatId: string) =>
          Effect.gen(function* () {
            yield* takeChatLine(manager, { member: owner, chatId, turnId: null });

            return yield* recordOrigin({
              source: { kind: ORIGIN_KIND.MEMBER_MESSAGE, managerId: manager.id, chatId },
              requesterUserId: owner,
            });
          });

        const birth = yield* originOf(BIRTH);
        const followUp = yield* originOf(FOLLOW_UP);

        yield* linkOrigins({ kind: ORIGIN_SUBJECT.AGENT, agentId: worker.id }, [
          { originId: birth, how: ORIGIN_LINK_HOW.INHERITED },
        ]);

        const credited = Effect.gen(function* () {
          const carried = carriedChatIds(yield* causeCarriedBy(worker));
          const called = Result.getOrThrow(yield* causeOfCall(worker, undefined));

          return [carried, carriedChatIds(called)];
        });

        yield* openRunningTurn(target, []);
        const born = yield* credited;

        const steered = yield* openRunningTurn(target, []);
        yield* takeRelayedLine(target, {
          sender: manager.id,
          turnId: steered,
          origins: [followUp],
        });
        const whileSteered = yield* credited;

        yield* Database.use((db) =>
          db.update(turns).set({ status: TURN_STATUS.SETTLED }).where(eq(turns.id, steered)),
        );
        const afterSteered = yield* credited;

        yield* openRunningTurn(target, []);
        const unsteered = yield* credited;

        expect([born, whileSteered, afterSteered, unsteered]).toEqual([
          [[BIRTH], [BIRTH]],
          [[FOLLOW_UP], [FOLLOW_UP]],
          [[FOLLOW_UP], [FOLLOW_UP]],
          [[BIRTH], [BIRTH]],
        ]);
      }),
  );

  it.effect(
    "a Manager turn with a member message and an automation run refuses unnamed calls with both candidates and none, accepts naming the run or none, and relays both via causeCarriedBy",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);

        const manager = Option.getOrThrow(
          yield* readAgent(owner, (yield* openManagerAgent(owner, workspaceId)).id),
        );

        const target = { userId: manager.userId, conversationId: manager.conversationId };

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

        const turnId = yield* openRunningTurn(target, []);
        yield* takeChatLine(manager, { member: owner, chatId: "a1a1a1a1", turnId });
        yield* takeAutomationLine(target, {
          automation: auto.name,
          automationId: auto.id,
          turnId,
          origins: [runOriginId],
        });

        const unnamed = yield* causeOfCall(manager, undefined);
        expect(Result.isFailure(unnamed)).toBe(true);

        if (Result.isFailure(unnamed)) {
          expect(unnamed.failure).toContain("Name fromMessage");
          expect(unnamed.failure).toContain("a1a1a1a1");
          expect(unnamed.failure).toContain(run.id);
          expect(unnamed.failure).toContain("none");
        }

        const namedRun = Result.getOrThrow(yield* causeOfCall(manager, run.id));
        expect(namedRun.origins.map((each) => each.originId)).toEqual([runOriginId]);

        yield* linkOrigins({ kind: ORIGIN_SUBJECT.AGENT, agentId: manager.id }, [
          { originId: runOriginId, how: ORIGIN_LINK_HOW.INHERITED },
        ]);

        const namedNone = Result.getOrThrow(yield* causeOfCall(manager, "none"));
        expect(namedNone.origins).toEqual([]);
        expect(namedNone.initiativeOf?.id).toBe(manager.id);

        const relayed = yield* causeCarriedBy(manager);
        expect(carriedChatIds(relayed)).toEqual(["a1a1a1a1"]);
        expect(relayed.origins.some((each) => each.originId === runOriginId)).toBe(true);
      }),
  );

  it.effect(
    "a Manager turn with two messages from the same member refuses unnamed calls and relays with both message ids, and a relay naming one credits the worker's new work to that one alone",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);

        const manager = Option.getOrThrow(
          yield* readAgent(owner, (yield* openManagerAgent(owner, workspaceId)).id),
        );

        const target = { userId: manager.userId, conversationId: manager.conversationId };

        const turnId = yield* openRunningTurn(target, []);
        yield* takeChatLine(manager, { member: owner, chatId: "a1a1a1a1", turnId });
        yield* takeChatLine(manager, { member: owner, chatId: "b2b2b2b2", turnId });

        const unnamed = yield* causeOfCall(manager, undefined);
        expect(Result.isFailure(unnamed)).toBe(true);

        if (Result.isFailure(unnamed)) {
          expect(unnamed.failure).toContain("a1a1a1a1");
          expect(unnamed.failure).toContain("b2b2b2b2");
          expect(unnamed.failure).toContain("none");
        }

        const unnamedRelay = yield* causeOfRelay(manager, undefined);
        expect(Result.isFailure(unnamedRelay)).toBe(true);

        if (Result.isFailure(unnamedRelay)) {
          expect(unnamedRelay.failure).toContain("a1a1a1a1");
          expect(unnamedRelay.failure).toContain("b2b2b2b2");
        }

        const relayed = Result.getOrThrow(yield* causeOfRelay(manager, "b2b2b2b2"));
        const workerId = yield* openAgentOnOwnTask(owner, workspaceId);
        const worker = Option.getOrThrow(yield* readAgent(owner, workerId));
        const workerTarget = { userId: worker.userId, conversationId: worker.conversationId };
        const steered = yield* openRunningTurn(workerTarget, []);

        yield* takeRelayedLine(workerTarget, {
          sender: manager.id,
          turnId: steered,
          origins: relayed.origins.map((each) => each.originId),
        });

        const credited = Result.getOrThrow(yield* causeOfCall(worker, undefined));
        expect([carriedChatIds(relayed), carriedChatIds(credited)]).toEqual([
          ["b2b2b2b2"],
          ["b2b2b2b2"],
        ]);
      }),
  );
});
