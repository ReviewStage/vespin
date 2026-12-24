import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { TURN_DEADLINE } from "@repo/features/turn-deadline";
import { TURN_ORIGIN, TURN_STATUS, type TurnStatus } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { turns } from "../../schemas/storage.js";
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openAgentOnOwnTask,
  openWorkspace,
} from "../../testing/index.js";
import { readAgent } from "../agent-store.js";
import {
  carryTurn,
  hasOpenTurn,
  holdQueuedTurns,
  holdQueuedTurnsForDevice,
  holdTurn,
  releaseConversationWaitedTurns,
  releaseTurnFromDevice,
  releaseWaitedTurn,
  turnAwaitsPickup,
  turnsAwaitingRunner,
  waitedTurnOf,
} from "../turn-state.js";

const MIGRATION = "20261224022344_turns_held_paused";

const NOW = new Date("2026-12-23T12:00:00.000Z");

const RESET = new Date("2026-12-23T15:00:00.000Z");

const PICKUP_MS = 60_000;

const openTarget = Effect.gen(function* () {
  const userId = yield* openAccount;
  const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
  const agent = Option.getOrThrow(yield* readAgent(userId, agentId));

  return { userId, conversationId: agent.conversationId };
});

type Target = Effect.Success<typeof openTarget>;

const turnIn = (
  target: Target,
  status: TurnStatus,
  columns: Partial<typeof turns.$inferInsert> = {},
) =>
  Effect.gen(function* () {
    const id = randomUUID();
    yield* Database.use((db) =>
      db.insert(turns).values({
        id,
        ...target,
        origin: TURN_ORIGIN.TYPED,
        status,
        queuedAt: NOW,
        startedAt: status === TURN_STATUS.RUNNING ? NOW : null,
        leaseUntil: new Date(NOW.getTime() + PICKUP_MS),
        ...columns,
      }),
    );

    return id;
  });

const standingOf = (id: string) =>
  Effect.gen(function* () {
    const [row] = yield* Database.use((db) =>
      db
        .select({
          status: turns.status,
          waitsUntil: turns.waitsUntil,
          waitsOnDevice: turns.waitsOnDevice,
        })
        .from(turns)
        .where(eq(turns.id, id)),
    );

    return row;
  });

const going = (status: TurnStatus) => ({ status, waitsUntil: null, waitsOnDevice: false });

const paused = (waitsUntil: Date, waitsOnDevice = false) => ({
  status: TURN_STATUS.PAUSED,
  waitsUntil,
  waitsOnDevice,
});

const pausedIn = (target: Target, columns: Partial<typeof turns.$inferInsert> = {}) =>
  turnIn(target, TURN_STATUS.PAUSED, { waitsUntil: RESET, ...columns });

it.layer(getTestDB())("a paused turn", (it) => {
  it.effect("goes back to running at its reset where it had started, and only for a relaunch", () =>
    Effect.gen(function* () {
      const target = yield* openTarget;
      const turnId = yield* pausedIn(target, { startedAt: NOW });

      expect(yield* hasOpenTurn(target.conversationId)).toBe(true);

      expect(yield* releaseWaitedTurn(turnId, NOW, true)).toEqual(Option.none());
      expect(yield* releaseWaitedTurn(turnId, RESET, false)).toEqual(Option.none());
      expect(yield* standingOf(turnId)).toEqual(paused(RESET));

      expect(yield* releaseWaitedTurn(turnId, RESET, true)).toEqual(
        Option.some({ ...target, turnId, status: TURN_STATUS.RUNNING }),
      );
      expect(yield* standingOf(turnId)).toEqual(going(TURN_STATUS.RUNNING));
    }),
  );

  it.effect("goes back to queued when released before its reset, where it never started", () =>
    Effect.gen(function* () {
      const target = yield* openTarget;
      const turnId = yield* pausedIn(target);

      expect(yield* releaseConversationWaitedTurns(target, NOW)).toEqual([
        { ...target, turnId, status: TURN_STATUS.QUEUED },
      ]);
      expect(yield* standingOf(turnId)).toEqual(going(TURN_STATUS.QUEUED));
    }),
  );

  it.effect("runs once a newer launch carries it", () =>
    Effect.gen(function* () {
      const target = yield* openTarget;
      const turnId = yield* pausedIn(target, { startedAt: NOW });

      expect(yield* carryTurn(target, { turnId, attempt: 5, at: NOW })).toBe(true);
      expect(yield* standingOf(turnId)).toEqual(going(TURN_STATUS.RUNNING));
    }),
  );

  it.effect("held for an offline device waits for that device, not for a usage limit's reset", () =>
    Effect.gen(function* () {
      const target = yield* openTarget;
      const until = new Date(NOW.getTime() + TURN_DEADLINE.DEVICE_WAIT_MS);

      const turnId = yield* pausedIn(target, {
        waitsUntil: until,
        waitsOnDevice: true,
        leaseUntil: until,
      });

      expect(yield* waitedTurnOf(turnId)).toEqual(Option.none());
      expect(yield* releaseWaitedTurn(turnId, until, true)).toEqual(Option.none());
      expect(yield* releaseConversationWaitedTurns(target, NOW)).toEqual([]);

      expect(yield* releaseTurnFromDevice(target, turnId, NOW)).toBe(true);
      expect(yield* standingOf(turnId)).toEqual(going(TURN_STATUS.QUEUED));
    }),
  );

  it.effect("a hold the last release stored as queued is not swept to a runner early", () =>
    Effect.gen(function* () {
      const target = yield* openTarget;
      const limited = yield* turnIn(target, TURN_STATUS.QUEUED, { waitsUntil: RESET });
      const away = yield* turnIn(target, TURN_STATUS.QUEUED, { waitsOnDevice: true });
      const free = yield* turnIn(target, TURN_STATUS.QUEUED);

      const swept = (yield* turnsAwaitingRunner(new Date(NOW.getTime() + 1), NOW, 100)).map(
        (turn) => turn.turnId,
      );

      expect([limited, away, free].filter((id) => swept.includes(id))).toEqual([free]);
    }),
  );

  it.effect(
    "a hold the last release stored as running outlasts a newer launch that carries it",
    () =>
      Effect.gen(function* () {
        const target = yield* openTarget;
        const turnId = yield* turnIn(target, TURN_STATUS.RUNNING, { waitsUntil: RESET });

        expect(yield* carryTurn(target, { turnId, attempt: 5, at: NOW })).toBe(true);
        expect(yield* standingOf(turnId)).toEqual({
          ...going(TURN_STATUS.RUNNING),
          waitsUntil: RESET,
        });
      }),
  );

  it.effect(
    "a hold the last release stored as queued outlasts the return of the device it also waited for",
    () =>
      Effect.gen(function* () {
        const target = yield* openTarget;

        const turnId = yield* turnIn(target, TURN_STATUS.QUEUED, {
          waitsUntil: RESET,
          waitsOnDevice: true,
        });

        expect(yield* waitedTurnOf(turnId)).toEqual(Option.some({ waitsUntil: RESET }));
        expect(yield* releaseTurnFromDevice(target, turnId, NOW)).toBe(true);
        expect(yield* standingOf(turnId)).toEqual({
          ...going(TURN_STATUS.QUEUED),
          waitsUntil: RESET,
        });
      }),
  );

  it.effect("is what a usage limit makes of a started turn", () =>
    Effect.gen(function* () {
      const target = yield* openTarget;
      const turnId = yield* turnIn(target, TURN_STATUS.RUNNING);

      expect(yield* holdTurn(target, { turnId, until: RESET })).toBe(true);
      expect(yield* standingOf(turnId)).toEqual(paused(RESET));
    }),
  );

  it.effect(
    "waits for one thing at a time, the last to refuse it, and is queued once it ends",
    () =>
      Effect.gen(function* () {
        const target = yield* openTarget;
        const away = new Date(NOW.getTime() + TURN_DEADLINE.DEVICE_WAIT_MS);
        const turnId = yield* turnIn(target, TURN_STATUS.QUEUED);

        expect(yield* holdQueuedTurns(target, RESET, PICKUP_MS, true)).toEqual([turnId]);
        expect(yield* standingOf(turnId)).toEqual(paused(RESET));

        expect(yield* holdQueuedTurnsForDevice(target, NOW)).toEqual([turnId]);
        expect(yield* standingOf(turnId)).toEqual(paused(away, true));

        expect(yield* holdQueuedTurns(target, RESET, PICKUP_MS, true)).toEqual([turnId]);
        expect(yield* standingOf(turnId)).toEqual(paused(RESET));

        expect(yield* releaseWaitedTurn(turnId, RESET, false)).toEqual(
          Option.some({ ...target, turnId, status: TURN_STATUS.QUEUED }),
        );
        expect(yield* standingOf(turnId)).toEqual(going(TURN_STATUS.QUEUED));
      }),
  );

  it.effect("awaits pickup for its own account alone", () =>
    Effect.gen(function* () {
      const target = yield* openTarget;
      const other = yield* openTarget;
      const turnId = yield* turnIn(target, TURN_STATUS.QUEUED);

      expect(yield* turnAwaitsPickup({ ...target, turnId })).toBe(true);
      expect(yield* turnAwaitsPickup({ ...target, userId: other.userId, turnId })).toBe(false);
    }),
  );

  it.effect("a hold the last release stored as running is still released at its reset", () =>
    Effect.gen(function* () {
      const target = yield* openTarget;
      const turnId = yield* turnIn(target, TURN_STATUS.RUNNING, { waitsUntil: RESET });

      expect(yield* releaseWaitedTurn(turnId, RESET, true)).toEqual(
        Option.some({ ...target, turnId, status: TURN_STATUS.RUNNING }),
      );
      expect(yield* standingOf(turnId)).toEqual(going(TURN_STATUS.RUNNING));
    }),
  );

  it.effect("is what the migration makes of every turn already held, and of no other", () =>
    Effect.gen(function* () {
      const target = yield* openTarget;
      const lease = new Date(NOW.getTime() + TURN_DEADLINE.DEVICE_WAIT_MS);
      const { QUEUED, RUNNING, SETTLED } = TURN_STATUS;

      const ids = {
        limited: yield* turnIn(target, RUNNING, { waitsUntil: RESET }),
        unstarted: yield* turnIn(target, QUEUED, { waitsUntil: RESET }),
        away: yield* turnIn(target, QUEUED, { waitsOnDevice: true, leaseUntil: lease }),
        both: yield* turnIn(target, QUEUED, { waitsUntil: RESET, waitsOnDevice: true }),
        running: yield* turnIn(target, RUNNING),
        queued: yield* turnIn(target, QUEUED),
        settled: yield* turnIn(target, SETTLED, { waitsUntil: RESET }),
      };

      const client = yield* SqlClient.SqlClient;

      for (const statement of yield* migrationStatements(MIGRATION)) {
        yield* client.unsafe(statement);
      }

      expect(
        yield* Effect.all({
          limited: standingOf(ids.limited),
          unstarted: standingOf(ids.unstarted),
          away: standingOf(ids.away),
          both: standingOf(ids.both),
          running: standingOf(ids.running),
          queued: standingOf(ids.queued),
          settled: standingOf(ids.settled),
        }),
      ).toEqual({
        limited: paused(RESET),
        unstarted: paused(RESET),
        away: paused(lease, true),
        both: paused(RESET),
        running: going(RUNNING),
        queued: going(QUEUED),
        settled: { ...going(SETTLED), waitsUntil: RESET },
      });

      expect(yield* releaseWaitedTurn(ids.both, RESET, false)).toEqual(
        Option.some({ ...target, turnId: ids.both, status: QUEUED }),
      );
    }),
  );
});
