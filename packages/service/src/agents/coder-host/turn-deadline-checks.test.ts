import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { DUE_CHECK_KIND, type DueCheck, DueCheckListener } from "@repo/database/models/due-checks";
import { progressTurns, stopTurn, turnStatusOf } from "@repo/database/models/turn-state";
import { type QueuedAgentTurn, storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { PERSISTENT_EFFORT } from "@repo/features/models-wire";
import { TURN_DEADLINE } from "@repo/features/turn-deadline";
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
import {
  republishQueuedTurns,
  TURN_PUBLISH,
  TURN_SENT,
  TurnQueue,
  type TurnQueueService,
  turnPublished,
} from "./turn-delivery.js";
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

const startedTurn = (
  target: { readonly userId: string; readonly conversationId: string },
  reasoningEffort?: string,
) =>
  Effect.gen(function* () {
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    const turnId = randomUUID();
    yield* writer.enqueueTurn(target, {
      turnId,
      origin: TURN_ORIGIN.TYPED,
      runtimeTurnId: "t0",
      ...(reasoningEffort === undefined ? undefined : { reasoningEffort }),
    });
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

    it.effect(
      "runs a persistent turn that keeps hearing from its model past the longest any other turn may run, and fails the other there",
      () =>
        Effect.gen(function* () {
          const persistentTarget = yield* agentTarget;
          const otherTarget = yield* agentTarget;
          const persistentTurn = yield* startedTurn(persistentTarget, PERSISTENT_EFFORT.EFFORT);
          const otherTurn = yield* startedTurn(otherTarget, "high");
          const end = (yield* Clock.currentTimeMillis) + TURN_DEADLINE.CAP_MS;

          while ((yield* Clock.currentTimeMillis) <= end) {
            yield* TestClock.adjust(Duration.minutes(14));
            const now = yield* Clock.currentTimeMillis;
            yield* progressTurns(persistentTarget.conversationId, 0, now, true);
            yield* progressTurns(otherTarget.conversationId, 0, now, true);
          }

          const now = yield* Clock.currentTimeMillis;

          assert.deepEqual(
            yield* turnDeadlines.handle(persistentTurn, now),
            dueCheckMoved(now + 15 * MINUTE + 1),
          );
          assert.deepEqual(yield* turnDeadlines.handle(otherTurn, now), DUE_CHECK_ACTED);
          assert.deepEqual(
            yield* turnStatusOf(persistentTarget.conversationId, persistentTurn),
            Option.some(TURN_STATUS.RUNNING),
          );
          assert.deepEqual(
            yield* turnStatusOf(otherTarget.conversationId, otherTurn),
            Option.some(TURN_STATUS.FAILED),
          );
        }),
    );

    it.effect(
      "keeps a persistent turn whose model wakes from the longest sleep just after a lease renewal, then fails it once its model stays quiet past that though its runner still reports work",
      () =>
        Effect.gen(function* () {
          const target = yield* agentTarget;
          const turnId = yield* startedTurn(target, PERSISTENT_EFFORT.EFFORT);

          const quietFor = (span: number) =>
            Effect.gen(function* () {
              const end = (yield* Clock.currentTimeMillis) + span;

              while ((yield* Clock.currentTimeMillis) < end) {
                yield* TestClock.adjust(Duration.minutes(14));
                yield* progressTurns(target.conversationId, 0, yield* Clock.currentTimeMillis);
              }

              return yield* Clock.currentTimeMillis;
            });

          yield* quietFor(Duration.toMillis(Duration.hours(12)));
          yield* TestClock.adjust(Duration.minutes(1));
          yield* progressTurns(target.conversationId, 0, yield* Clock.currentTimeMillis, true);

          const later = yield* quietFor(30 * MINUTE);

          assert.deepEqual(
            yield* turnDeadlines.handle(turnId, later),
            dueCheckMoved(later + 15 * MINUTE + 1),
          );

          const quiet = yield* quietFor(TURN_DEADLINE.PERSISTENT_QUIET_MS);

          assert.deepEqual(yield* turnDeadlines.handle(turnId, quiet), DUE_CHECK_ACTED);
          assert.deepEqual(
            yield* turnStatusOf(target.conversationId, turnId),
            Option.some(TURN_STATUS.FAILED),
          );
        }),
    );

    it.effect(
      "ends a persistent turn stopped mid-sleep at its stop deadline though its runner keeps reporting the sleep",
      () =>
        Effect.gen(function* () {
          const target = yield* agentTarget;
          const turnId = yield* startedTurn(target, PERSISTENT_EFFORT.EFFORT);
          yield* TestClock.adjust(Duration.hours(30));
          yield* progressTurns(target.conversationId, 0, yield* Clock.currentTimeMillis, true);
          const stoppedAt = yield* Clock.currentTimeMillis;

          yield* stopTurn(target, { turnId, at: new Date(stoppedAt), key: null, by: null });

          yield* Effect.repeat(
            Effect.andThen(TestClock.adjust(Duration.minutes(2)), () =>
              Effect.flatMap(Clock.currentTimeMillis, (now) =>
                progressTurns(target.conversationId, 0, now, true),
              ),
            ),
            { times: 2 },
          );

          yield* TestClock.adjust(TURN_DEADLINE.STOP_MS);
          const now = yield* Clock.currentTimeMillis;

          assert.deepEqual(yield* turnDeadlines.handle(turnId, now), DUE_CHECK_ACTED);
          assert.deepEqual(
            yield* turnStatusOf(target.conversationId, turnId),
            Option.some(TURN_STATUS.CANCELED),
          );
        }),
    );

    it.effect(
      "keeps a turn whose publish failed for one reconcile, then lets its deadline lapse",
      () =>
        Effect.gen(function* () {
          const target = yield* agentTarget;
          const queuedAt = yield* Clock.currentTimeMillis;
          const turnId = randomUUID();
          const published: QueuedAgentTurn[] = [];

          const queue: TurnQueueService = {
            publish: (turn) =>
              Effect.sync(() => {
                published.push(turn);

                return TURN_SENT.UNSENT;
              }),
          };

          const writer = yield* storeWriter({ tools: CODER_TOOL_SET });

          yield* writer.enqueueTurn(target, {
            turnId,
            origin: TURN_ORIGIN.TYPED,
            runtimeTurnId: "t0",
          });

          yield* turnPublished({ ...target, turnId }, TURN_PUBLISH.KEYED).pipe(
            Effect.provideService(TurnQueue, queue),
          );

          yield* TestClock.adjust(Duration.minutes(12));

          const republished = yield* republishQueuedTurns(
            yield* Clock.currentTimeMillis,
            MAINTENANCE_RECONCILE.TURN_QUEUED_FOR,
          ).pipe(Effect.provideService(TurnQueue, queue));

          assert.equal(republished, 1);
          assert.deepEqual(
            published.map((turn) => turn.turnId),
            [turnId, turnId],
          );
          assert.deepEqual(
            yield* turnDeadlines.handle(turnId, queuedAt + 10 * MINUTE + 1),
            dueCheckMoved(queuedAt + 20 * MINUTE + 1),
          );

          yield* TestClock.adjust(8 * MINUTE + 1);

          assert.deepEqual(
            yield* turnDeadlines.handle(turnId, queuedAt + 20 * MINUTE + 1),
            DUE_CHECK_ACTED,
          );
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
          Option.some(TURN_STATUS.PAUSED),
        );
      }),
    );
  },
);
