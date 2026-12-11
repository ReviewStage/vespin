import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { DUE_CHECK_KIND, type DueCheck, DueCheckListener } from "@repo/database/models/due-checks";
import { progressTurns, turnStatusOf } from "@repo/database/models/turn-state";
import { storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { RUN_EVENT, RUN_TURN_ORIGIN, TURN_TRIGGER } from "@repo/features/turn-run";
import { sessionKey } from "@repo/runtime/vocabulary";
import { memorySandbox } from "@repo/sandbox/testing";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Clock, Duration, Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { DUE_CHECK_ACTED, dueCheckMoved } from "../../due-checks/due-check-handler.js";
import { DUE_CHECK_HANDLERS } from "../../due-checks/due-check-handlers.js";
import { MAINTENANCE_RECONCILE } from "../../maintenance/maintenance-bounds.js";
import { CODER_TOOL_SET } from "./tool-set.js";
import { TURN_DELIVERY } from "./turn-delivery-bounds.js";

const MINUTE = Duration.toMillis(Duration.minutes(1));

const turnDeadlines = DUE_CHECK_HANDLERS[DUE_CHECK_KIND.TURN_DEADLINE];

const waitedTurns = DUE_CHECK_HANDLERS[DUE_CHECK_KIND.WAITED_TURN];

const agentTarget = Effect.gen(function* () {
  const userId = yield* openAccount;
  const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));

  const [agent] = yield* Effect.flatMap(Database, (db) =>
    db
      .select({ conversationId: agentTable.conversationId })
      .from(agentTable)
      .where(eq(agentTable.id, agentId)),
  );

  if (agent === undefined) return yield* Effect.die("the agent just written is gone");

  return { userId, conversationId: agent.conversationId };
});

const startedTurn = (target: { readonly userId: string; readonly conversationId: string }) =>
  Effect.gen(function* () {
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    const turnId = randomUUID();
    yield* writer.enqueueTurn(target, { turnId, origin: TURN_ORIGIN.TYPED, runtimeTurnId: "t0" });
    yield* writer.consume(target, {
      conversationId: sessionKey(target.conversationId),
      turnId,
      kind: RUN_EVENT.TURN_STARTED,
      sequence: 1,
      origin: RUN_TURN_ORIGIN.TYPED,
      trigger: TURN_TRIGGER.ASK,
      at: yield* Clock.currentTimeMillis,
    });

    return turnId;
  });

it.layer(Layer.mergeAll(getTestDB(), noNetwork, memorySandbox().layer))(
  "a turn's deadline timer",
  (it) => {
    it.effect("re-arms for a renewed turn and fails it once its runner goes silent", () =>
      Effect.gen(function* () {
        const armed: DueCheck[] = [];
        const target = yield* agentTarget;
        const start = yield* Clock.currentTimeMillis;

        const turnId = yield* startedTurn(target).pipe(
          Effect.provideService(DueCheckListener, {
            heard: (check) => Effect.sync(() => void armed.push(check)),
          }),
        );

        const startDeadline = start + 15 * MINUTE + 1;

        assert.deepEqual(armed.at(-1), {
          kind: DUE_CHECK_KIND.TURN_DEADLINE,
          id: turnId,
          dueAt: startDeadline,
        });

        yield* TestClock.adjust(Duration.minutes(14));
        yield* progressTurns(target.conversationId, 0, yield* Clock.currentTimeMillis);
        yield* TestClock.adjust(Duration.toMillis(Duration.minutes(1)) + 1);
        const renewedDeadline = start + 29 * MINUTE + 1;

        assert.deepEqual(
          yield* turnDeadlines.handle(turnId, startDeadline),
          dueCheckMoved(renewedDeadline),
        );

        yield* TestClock.adjust(Duration.minutes(14));

        assert.deepEqual(yield* turnDeadlines.handle(turnId, renewedDeadline), DUE_CHECK_ACTED);
        assert.deepEqual(
          yield* turnStatusOf(target.conversationId, turnId),
          Option.some(TURN_STATUS.FAILED),
        );
      }),
    );
    it.effect("keeps a waiting queued turn whose timer was lost until the reconcile finds it", () =>
      Effect.gen(function* () {
        const target = yield* agentTarget;
        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        const turnId = randomUUID();
        yield* writer.enqueueTurn(target, {
          turnId,
          origin: TURN_ORIGIN.TYPED,
          runtimeTurnId: "t0",
        });
        const resetAt = (yield* Clock.currentTimeMillis) + 30 * MINUTE;

        yield* writer.holdQueuedTurns(
          target,
          new Date(resetAt),
          Duration.toMillis(TURN_DELIVERY.WAITED_PICKUP_WITHIN),
        );

        yield* TestClock.adjust(30 * MINUTE + 12 * MINUTE);
        const graceMs = Duration.toMillis(MAINTENANCE_RECONCILE.TIMER_GRACE);

        const overdue = yield* waitedTurns.overdue(
          yield* Clock.currentTimeMillis,
          graceMs,
          MAINTENANCE_RECONCILE.OVERDUE_PER_KIND,
        );

        assert.deepEqual(
          overdue.map((item) => item.id),
          [turnId],
        );
        yield* turnDeadlines.handle(turnId, resetAt);
        assert.deepEqual(
          yield* turnStatusOf(target.conversationId, turnId),
          Option.some(TURN_STATUS.QUEUED),
        );
      }),
    );
  },
);
