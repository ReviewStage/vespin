import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { accountViewChoice } from "@repo/database/schemas";
import { SyncListener } from "@repo/database/sync/listener";
import { TOPIC } from "@repo/database/sync/notification";
import { getTestDB } from "@repo/database/testing";
import { VIEW_CHOICE_KEY, type ViewChoiceKey } from "@repo/features/view-choice-wire";
import { type Cause, Context, Duration, Effect, Fiber, Layer, Queue, Stream } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { syncHub } from "../sync/hub.js";
import { SyncTail, syncTail } from "../sync/tail.js";
import { Sync } from "../sync/watch.js";
import { idsOf, openUser } from "../testing/live-asks.js";
import { liveDeltaParts } from "./live-delta-parts.js";
import { viewChoicesRead } from "./reads/view-choices.js";

const COALESCE = Duration.millis(100);
const HEARTBEAT = Duration.seconds(15);
const OPEN_FOR = 20;

const instance = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  let payloads = yield* Queue.unbounded<string, Cause.Done>();

  const listener = Layer.succeed(SyncListener, {
    listen: Effect.map(Queue.unbounded<string, Cause.Done>(), (opened) => {
      payloads = opened;

      return {
        payloads: Stream.fromQueue(opened),
        notify: (payload: string) => Effect.as(Queue.offer(opened, payload), 0),
      };
    }),
  });

  const sync = Context.get(yield* Layer.build(Layer.provide(syncHub, listener)), Sync);
  const tail = Context.get(yield* Layer.build(syncTail), SyncTail);
  const asked = yield* Queue.unbounded<void>();

  const counted = {
    ...tail,
    fresh: Effect.tap(tail.fresh, () => Queue.offer(asked, undefined)),
  };

  const ask = (userId: string, past: string) =>
    Effect.map(
      liveDeltaParts(
        viewChoicesRead,
        { userId },
        { sync: past, page: undefined, unheld: false },
        "test",
      ),
      ({ queries: { choices } }) => ({
        ids: idsOf(choices),
        next: choices.sync?.next ?? assert.fail("no sync id"),
      }),
    ).pipe(Effect.provideService(Sync, sync), Effect.provideService(SyncTail, counted));

  const wait = Effect.fnUntraced(function* (userId: string, past: string) {
    yield* Queue.clear(asked);
    const waiting = yield* Effect.forkChild(ask(userId, past));
    yield* Queue.take(asked);

    return waiting;
  });

  const transactions = (count: number) =>
    Effect.repeat(sql`select pg_current_xact_id()`, { times: count - 1 });

  const heldBack = Effect.fnUntraced(function* (
    userId: string,
    key: ViewChoiceKey,
    openFor: number,
  ) {
    const db = yield* Database;
    const id = randomUUID();

    yield* db
      .insert(accountViewChoice)
      .values({ id, userId, key, value: "kept", updatedAt: new Date(0) });

    yield* sql`
      update sync_log set txid = pg_current_xact_id()::text::bigint + ${openFor}
      where key @> ${JSON.stringify([{ id }])}::jsonb`;

    return id;
  });

  const committed = (userId: string) =>
    Effect.suspend(() =>
      Queue.offer(payloads, JSON.stringify({ t: [[TOPIC.ACCOUNT, userId]], x: "1" })),
    );

  const dropped = Effect.suspend(() => Queue.end(payloads));

  return { ask, asked, committed, dropped, heldBack, transactions, wait };
});

type Instance = Effect.Success<typeof instance>;

const WAKES: readonly {
  readonly by: string;
  readonly wake: (on: Instance) => Effect.Effect<unknown>;
}[] = [
  { by: "a commit on another topic", wake: ({ committed }) => committed("someone-else") },
  { by: "the next heartbeat, with no other commit", wake: () => TestClock.adjust(HEARTBEAT) },
  { by: "the listener's return after its connection drops", wake: ({ dropped }) => dropped },
];

it.layer(getTestDB())("a change committed while an older transaction is open", (it) => {
  for (const { by, wake } of WAKES) {
    for (const atFirstLook of [true, false]) {
      it.effect(
        `reaches a read that ${atFirstLook ? "finds it at its first look" : "was already waiting"} once the older transaction ends, by ${by}`,
        () =>
          Effect.scoped(
            Effect.gen(function* () {
              const on = yield* instance;
              const { ask, asked, committed, heldBack, transactions, wait } = on;
              const reader = yield* openUser;
              const { next: past } = yield* ask(reader, "");
              const key = VIEW_CHOICE_KEY.SIDEBAR_TASK_VIEW;

              const woken = Effect.gen(function* () {
                yield* wake(on);
                yield* TestClock.adjust(COALESCE);
                yield* Queue.take(asked);
              });

              const change = yield* atFirstLook ? heldBack(reader, key, OPEN_FOR) : Effect.void;
              const waiting = yield* wait(reader, past);
              const id = change ?? (yield* heldBack(reader, key, OPEN_FOR));

              if (!atFirstLook) {
                yield* committed(reader);
                yield* TestClock.adjust(COALESCE);
                yield* Queue.take(asked);
              }

              yield* woken;
              assert.equal(waiting.pollUnsafe(), undefined, "nothing goes out unsettled");

              yield* transactions(OPEN_FOR);
              yield* woken;
              assert.deepEqual((yield* Fiber.join(waiting)).ids, [id]);
            }),
          ),
      );
    }
  }

  it.effect(
    "goes out once and in order when two are held, and wakes no read it does not reach",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const { ask, asked, committed, heldBack, transactions, wait } = yield* instance;
          const reader = yield* openUser;
          const stranger = yield* openUser;
          const { next: past } = yield* ask(reader, "");
          const first = yield* heldBack(reader, VIEW_CHOICE_KEY.SIDEBAR_TASK_VIEW, OPEN_FOR);
          const second = yield* heldBack(reader, VIEW_CHOICE_KEY.MANAGER_SORT, OPEN_FOR * 3);
          const idle = yield* wait(stranger, past);

          yield* TestClock.adjust(HEARTBEAT);
          yield* TestClock.adjust(COALESCE);

          yield* transactions(1);
          assert.equal(yield* Queue.size(asked), 0, "the idle read never looks again");
          const waiting = yield* wait(reader, past);

          yield* transactions(OPEN_FOR);
          yield* committed("someone-else");
          yield* TestClock.adjust(COALESCE);
          const answered = yield* Fiber.join(waiting);
          assert.deepEqual(answered.ids, [first]);

          const rest = yield* wait(reader, answered.next);
          yield* transactions(OPEN_FOR * 3);
          yield* committed("someone-else");
          yield* TestClock.adjust(COALESCE);
          assert.deepEqual((yield* Fiber.join(rest)).ids, [second]);
          assert.equal(idle.pollUnsafe(), undefined);
        }),
      ),
  );
});
