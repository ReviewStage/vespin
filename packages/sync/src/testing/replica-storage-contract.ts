import { it } from "@effect/vitest";
import { Effect, type Scope } from "effect";
import { describe, expect } from "vitest";
import type { KeptAnswer, QueuedEntry } from "../entity-pool.js";
import type { OpenReplica, ReplicaStorage } from "../replica-storage.js";
import { syncedCollection } from "../synced-collection.js";

const TASK_LIST = { read: "taskList", kind: "task", workspace: "w1" } as const;

const PINNED = { read: "pinned", kind: "task", workspace: "w1" } as const;

const FIRST = { id: "t1", name: "First" };

const SECOND = { id: "t2", name: "Second" };

const THIRD = { id: "t3", name: "Third" };

const CURSOR = { syncId: "7" };

const KEPT_TURN = { name: "turn", version: 1 };

const TURN = { id: "turn-1", agentId: "agent-1", call: "call-1", seq: 1, text: "Ship it" };

const TURN_CURSOR = { name: "turns", value: { "": { syncId: "9" } } };

const RENAME_FIRST: QueuedEntry = {
  name: "tasks.rename",
  key: "k1",
  input: { taskId: "t1" },
  laidAt: 5,
};

const RENAME_SECOND: QueuedEntry = {
  name: "tasks.rename",
  key: "k2",
  input: { taskId: "t2" },
  laidAt: 6,
};

const KEPT = {
  tasks: { rows: [SECOND, FIRST], cursor: CURSOR },
  queued: [RENAME_FIRST, RENAME_SECOND],
  turns: [TURN],
  turnCursor: TURN_CURSOR,
};

const NOTHING_KEPT = { tasks: undefined, queued: [], turns: [], turnCursor: undefined };

export interface ReplicaStorageSubject {
  readonly storage: ReplicaStorage<unknown>;
  readonly leftByPreviousBuild: (accountId: string) => Effect.Effect<void>;
}

type TaskRow = typeof FIRST;

const answered = (change: Partial<KeptAnswer>): KeptAnswer => ({
  ...TASK_LIST,
  upserted: [],
  deleted: [],
  held: { every: [] },
  cursor: CURSOR,
  ...change,
});

const whole = (rows: readonly TaskRow[]): Partial<KeptAnswer> => ({
  upserted: rows.map((row) => ({ key: row.id, row })),
  held: { every: rows.map((row) => row.id) },
});

const outboxOf = ({ queues }: OpenReplica<unknown>) =>
  queues === undefined
    ? Effect.die("the replica keeps no queued writes")
    : Effect.succeed(queues.outbox);

const turnsOf = ({ collections }: OpenReplica<unknown>) =>
  Effect.gen(function* () {
    const keep = (yield* collections)?.keep(KEPT_TURN);

    if (keep === undefined) return yield* Effect.die("the replica keeps no turns");

    return yield* syncedCollection((turn: typeof TURN) => turn.id, keep);
  });

export function replicaStorageContract<SubjectFailure>(
  backend: string,
  subject: Effect.Effect<ReplicaStorageSubject, SubjectFailure, Scope.Scope>,
): void {
  const opened = <A, StepFailure>(
    { storage }: ReplicaStorageSubject,
    accountId: string,
    step: (replica: OpenReplica<unknown>) => Effect.Effect<A, StepFailure, Scope.Scope>,
  ) =>
    Effect.scoped(
      Effect.flatMap(
        storage.open(accountId, () => true),
        step,
      ),
    );

  const filled = (kept: ReplicaStorageSubject, accountId: string) =>
    opened(kept, accountId, (replica) =>
      Effect.gen(function* () {
        yield* replica.rows.answered(answered(whole([SECOND, FIRST])));
        const outbox = yield* outboxOf(replica);
        yield* outbox.added(RENAME_FIRST);
        yield* outbox.added(RENAME_SECOND);
        const turns = yield* turnsOf(replica);
        turns.take(new Map([[TURN.id, TURN]]), [TURN_CURSOR]);
        yield* turns.accepted();
      }),
    );

  const keptBy = (kept: ReplicaStorageSubject, accountId: string) =>
    opened(kept, accountId, (replica) =>
      Effect.gen(function* () {
        const turns = yield* turnsOf(replica);
        const turnRows = yield* turns.read({});

        return {
          tasks: yield* replica.rows.loaded(TASK_LIST),
          queued: yield* Effect.flatMap(outboxOf(replica), (outbox) => outbox.restored),
          turns: [...(turnRows?.values() ?? [])],
          turnCursor: turns.mark(TURN_CURSOR.name),
        };
      }),
    );

  describe(`replica storage: ${backend}`, () => {
    it.effect("opens what the last open kept: rows in order, cursors, and queued writes", () =>
      Effect.gen(function* () {
        const kept = yield* subject;
        const accountId = crypto.randomUUID();
        yield* filled(kept, accountId);

        expect(yield* keptBy(kept, accountId)).toEqual(KEPT);
      }).pipe(Effect.scoped),
    );

    it.effect("opens a store the previous build wrote with nothing lost", () =>
      Effect.gen(function* () {
        const kept = yield* subject;
        const accountId = crypto.randomUUID();
        yield* kept.leftByPreviousBuild(accountId);

        expect(yield* keptBy(kept, accountId)).toEqual(KEPT);
      }).pipe(Effect.scoped),
    );

    it.effect("applies a later batch over the rows held, and moves its read's cursor alone", () =>
      Effect.gen(function* () {
        const kept = yield* subject;
        const accountId = crypto.randomUUID();

        yield* opened(kept, accountId, ({ rows }) =>
          Effect.gen(function* () {
            yield* rows.answered(answered(whole([FIRST, SECOND])));
            yield* rows.answered(answered({ ...PINNED, ...whole([FIRST]) }));
            yield* rows.answered(
              answered({
                upserted: [{ key: THIRD.id, row: THIRD }],
                deleted: [SECOND.id],
                held: { appended: [], ahead: [THIRD.id] },
                cursor: { syncId: "8" },
              }),
            );
          }),
        );

        const loaded = yield* opened(kept, accountId, ({ rows }) =>
          Effect.all({
            tasks: rows.loaded(TASK_LIST),
            pinned: rows.loaded(PINNED),
            elsewhere: rows.loaded({ ...TASK_LIST, workspace: "w2" }),
          }),
        );

        expect(loaded).toEqual({
          tasks: { rows: [THIRD, FIRST], cursor: { syncId: "8" } },
          pinned: { rows: [FIRST], cursor: CURSOR },
          elsewhere: undefined,
        });
      }).pipe(Effect.scoped),
    );

    it.effect("keeps a row one read lets go while another still holds it", () =>
      Effect.gen(function* () {
        const kept = yield* subject;
        const accountId = crypto.randomUUID();

        const pinned = yield* opened(kept, accountId, ({ rows }) =>
          Effect.gen(function* () {
            yield* rows.answered(answered(whole([FIRST])));
            yield* rows.answered(answered({ ...PINNED, ...whole([FIRST]) }));
            yield* rows.answered(answered(whole([])));

            return yield* rows.loaded(PINNED);
          }),
        );

        expect(pinned).toEqual({ rows: [FIRST], cursor: CURSOR });
      }).pipe(Effect.scoped),
    );

    it.effect("queues a write once by its key, in order, and lets it go once sent", () =>
      Effect.gen(function* () {
        const kept = yield* subject;
        const accountId = crypto.randomUUID();
        const replaced = { ...RENAME_SECOND, input: { taskId: "t2", name: "Renamed" } };
        const last = { ...RENAME_FIRST, key: "k3" };

        yield* opened(kept, accountId, (replica) =>
          Effect.gen(function* () {
            const outbox = yield* outboxOf(replica);

            for (const entry of [RENAME_FIRST, RENAME_SECOND, last, last]) {
              yield* outbox.added(entry);
            }

            yield* outbox.replaced(replaced);
            yield* outbox.removed(RENAME_FIRST);
          }),
        );

        const queued = yield* opened(kept, accountId, (replica) =>
          Effect.flatMap(outboxOf(replica), (outbox) => outbox.restored),
        );

        expect(queued).toEqual([replaced, last]);
      }).pipe(Effect.scoped),
    );

    it.effect("opens another account on none of the first's rows, cursors, or queued writes", () =>
      Effect.gen(function* () {
        const kept = yield* subject;
        const accountId = crypto.randomUUID();
        yield* filled(kept, accountId);

        expect(yield* keptBy(kept, crypto.randomUUID())).toEqual(NOTHING_KEPT);
      }).pipe(Effect.scoped),
    );

    it.effect("forgets an account's rows, cursors, and queued writes", () =>
      Effect.gen(function* () {
        const kept = yield* subject;
        const accountId = crypto.randomUUID();
        yield* filled(kept, accountId);
        yield* kept.storage.forget(accountId);

        expect(yield* keptBy(kept, accountId)).toEqual(NOTHING_KEPT);
      }).pipe(Effect.scoped),
    );
  });
}
