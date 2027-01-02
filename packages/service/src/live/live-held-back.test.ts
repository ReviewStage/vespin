import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { member } from "@repo/database/schemas/auth";
import { taskSection } from "@repo/database/schemas/task-section";
import { SyncListener } from "@repo/database/sync/listener";
import { TOPIC } from "@repo/database/sync/notification";
import { taskSectionSync } from "@repo/database/sync/tables";
import {
  fakeWorkspaceSeams,
  getTestDB,
  openManagerAgent,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { INBOX_RECENT, LIVE_POLL } from "@repo/features/live-wire";
import { eq } from "drizzle-orm";
import {
  type Cause,
  Context,
  Deferred,
  Duration,
  Effect,
  Fiber,
  Layer,
  Option,
  Queue,
  Ref,
  Stream,
} from "effect";
import { SqlClient, Statement } from "effect/sql";
import { TestClock } from "effect/testing";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { syncHub } from "../sync/hub.js";
import { LookLane, type LookLaneService, lookLane } from "../sync/lane.js";
import { SyncTail, syncTail } from "../sync/tail.js";
import { Sync } from "../sync/watch.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { idsOf, openUser, readOf } from "../testing/live-asks.js";
import { sentMetrics } from "../testing/sent-metrics.js";
import { recordingSentry } from "../testing/sentry-transport.js";
import { answerMeasured, MEASURED_READ } from "./answer-span.js";
import { liveDeltaParts } from "./live-delta-parts.js";
import { liveProcedures } from "./live-procedures.js";
import { liveQueryParts } from "./live-query-parts.js";
import { WithheldHealedAt } from "./live-read-binding.js";
import { sidebarRead } from "./reads/sidebar.js";

const COALESCE = Duration.millis(100);
const HEARTBEAT = Duration.seconds(15);
const OPEN_FOR = 20;
const OWN_WRITE = "1";

const openReader = Effect.tap(openUser, openWorkspace);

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
  const failing = yield* Ref.make(false);
  const behind = yield* Ref.make(0);

  const counted = {
    ...tail,
    fresh: Effect.tap(
      Effect.flatMap(Ref.get(failing), (fails) => (fails ? Effect.succeedNone : tail.fresh)).pipe(
        Effect.flatMap((view) =>
          Effect.map(Ref.get(behind), (open) =>
            Option.map(view, (at) => ({ ...at, behind: open })),
          ),
        ),
      ),
      () => Queue.offer(asked, undefined),
    ),
  };

  const looks = yield* Ref.make<readonly (readonly string[])[]>([]);

  const lane: LookLaneService = {
    woken: (look, txids) =>
      Effect.andThen(
        Ref.update(looks, (taken) => [...taken, txids]),
        look,
      ),
    wrote: () => Effect.void,
  };

  const ask = (userId: string, past: string, read = sidebarRead, unheld = false) =>
    Effect.map(
      liveDeltaParts(read, { userId }, { sync: past, page: undefined, unheld }, "test"),
      ({ queries: { sections } }) => ({
        ids: idsOf(sections),
        next: sections.sync?.next ?? assert.fail("no sync id"),
        heldBack: sections.sync?.heldBack === true,
      }),
    ).pipe(
      Effect.provideService(Sync, sync),
      Effect.provideService(SyncTail, counted),
      Effect.provideService(LookLane, lane),
    );

  const wait = Effect.fnUntraced(function* (
    userId: string,
    past: string,
    read = sidebarRead,
    unheld = false,
  ) {
    yield* Queue.clear(asked);
    const waiting = yield* Effect.forkChild(ask(userId, past, read, unheld));
    yield* Queue.take(asked);

    return waiting;
  });

  const transactions = (count: number) =>
    Effect.repeat(sql`select pg_current_xact_id()`, { times: count - 1 });

  const heldBack = Effect.fnUntraced(function* (userId: string, openFor: number) {
    const db = yield* Database;
    const id = randomUUID();

    const [home] = yield* db
      .select({ organizationId: member.organizationId })
      .from(member)
      .where(eq(member.userId, userId));

    assert.ok(home !== undefined);
    yield* db
      .insert(taskSection)
      .values({ id, userId, ...home, title: "Launch", createdAt: new Date(0) });

    yield* sql`
      update sync_log set txid = pg_current_xact_id()::text::bigint + ${openFor}
      where key @> ${JSON.stringify([{ id }])}::jsonb`;

    return id;
  });

  const committed = (userId: string, txid = OWN_WRITE) =>
    Effect.suspend(() =>
      Queue.offer(payloads, JSON.stringify({ t: [[TOPIC.ACCOUNT, userId]], x: txid })),
    );

  const dropped = Effect.suspend(() => Queue.end(payloads));

  return { ask, asked, behind, committed, dropped, failing, heldBack, looks, transactions, wait };
});

type Instance = Effect.Success<typeof instance>;

const WAKES: readonly {
  readonly by: string;
  readonly wake: (on: Instance) => Effect.Effect<unknown>;
}[] = [
  { by: "a commit on another topic", wake: ({ committed }) => committed("someone-else", "2") },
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
              const { ask, asked, committed, heldBack, looks, transactions, wait } = on;
              const reader = yield* openReader;
              const { next: past } = yield* ask(reader, "");

              const woken = Effect.gen(function* () {
                yield* wake(on);
                yield* TestClock.adjust(COALESCE);
                yield* Queue.take(asked);
              });

              const change = yield* atFirstLook ? heldBack(reader, OPEN_FOR) : Effect.void;
              const waiting = yield* wait(reader, past);
              const id = change ?? (yield* heldBack(reader, OPEN_FOR));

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

              if (!atFirstLook) {
                const sent = (yield* Ref.get(looks)).at(-1);
                assert.ok(sent?.includes(OWN_WRITE), "the look that sends it names its write");
              }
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
          const reader = yield* openReader;
          const stranger = yield* openReader;
          const { next: past } = yield* ask(reader, "");
          const first = yield* heldBack(reader, OPEN_FOR);
          const second = yield* heldBack(reader, OPEN_FOR * 3);
          const idle = yield* wait(stranger, past);

          yield* TestClock.adjust(HEARTBEAT);
          yield* TestClock.adjust(COALESCE);

          yield* transactions(1);
          assert.equal(yield* Queue.size(asked), 0, "the idle read never looks again");
          const waiting = yield* wait(reader, past);

          yield* transactions(OPEN_FOR);
          yield* committed("someone-else", "2");
          yield* TestClock.adjust(COALESCE);
          const answered = yield* Fiber.join(waiting);
          assert.deepEqual(answered.ids, [first]);

          const rest = yield* wait(reader, answered.next);
          yield* transactions(OPEN_FOR * 3);
          yield* committed("someone-else", "2");
          yield* TestClock.adjust(COALESCE);
          assert.deepEqual((yield* Fiber.join(rest)).ids, [second]);
          assert.equal(idle.pollUnsafe(), undefined);
        }),
      ),
  );

  for (const { by, wake } of [
    { by: "its own wake", wake: ({ committed }: Instance, reader: string) => committed(reader) },
    { by: "only a reconnect, its own wake lost", wake: ({ dropped }: Instance) => dropped },
  ]) {
    it.effect(`never holds up an older one that can go out, on ${by}`, () =>
      Effect.scoped(
        Effect.gen(function* () {
          const on = yield* instance;
          const { ask, committed, heldBack, transactions, wait } = on;
          const reader = yield* openReader;
          const { next: past } = yield* ask(reader, "");
          const newer = yield* heldBack(reader, OPEN_FOR * 4);
          const waiting = yield* wait(reader, past);
          const older = yield* heldBack(reader, OPEN_FOR);

          yield* transactions(OPEN_FOR);
          yield* wake(on, reader);
          yield* TestClock.adjust(COALESCE);
          const answered = yield* Fiber.join(waiting);
          assert.deepEqual(answered.ids, [older]);

          const rest = yield* wait(reader, answered.next);
          yield* transactions(OPEN_FOR * 4);
          yield* committed("someone-else", "2");
          yield* TestClock.adjust(COALESCE);
          assert.deepEqual((yield* Fiber.join(rest)).ids, [newer]);
        }),
      ),
    );
  }

  it.effect("reports the lag from hearing its commit to answering it", () =>
    Effect.gen(function* () {
      const sentry = recordingSentry();

      yield* Effect.scoped(
        Effect.gen(function* () {
          const { ask, committed, heldBack, transactions, wait } = yield* instance;
          const reader = yield* openReader;
          const read = { ...sidebarRead, ...answerMeasured(MEASURED_READ.MESSAGES) };
          const { next: past } = yield* ask(reader, "", read);
          const waiting = yield* wait(reader, past, read);
          yield* heldBack(reader, OPEN_FOR);
          yield* transactions(OPEN_FOR);
          yield* committed(reader);
          yield* TestClock.adjust(COALESCE);
          yield* Fiber.join(waiting);
        }),
      ).pipe(Effect.provide(sentry.layer));

      assert.deepEqual(
        sentMetrics(sentry).flatMap(({ name, value }) =>
          name === "app.live.answer_ms" ? [value] : [],
        ),
        [Duration.toMillis(COALESCE)],
      );
    }),
  );

  it.effect("is not looked for as rows of a table read on any topic settle", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { ask, asked, committed, heldBack, looks, transactions, wait } = yield* instance;
        const reader = yield* openReader;
        const stranger = yield* openReader;
        const { delta } = sidebarRead;
        assert.ok(delta !== undefined);

        const read = {
          ...sidebarRead,
          delta: { ...delta, anyTopic: [taskSectionSync] },
        };

        const { next: past } = yield* ask(reader, "", read);
        yield* heldBack(stranger, OPEN_FOR);
        yield* heldBack(stranger, OPEN_FOR * 2);
        const own = yield* heldBack(reader, OPEN_FOR * 4);
        const waiting = yield* wait(reader, past, read);

        const settling = Effect.gen(function* () {
          yield* transactions(OPEN_FOR);
          yield* committed("someone-else", "2");
          yield* TestClock.adjust(COALESCE);
        });

        for (const _ of [1, 2]) {
          yield* settling;
          yield* Queue.take(asked);
          yield* transactions(1);
          assert.deepEqual(yield* Ref.get(looks), []);
        }

        yield* transactions(OPEN_FOR * 2);
        yield* settling;
        assert.deepEqual((yield* Fiber.join(waiting)).ids, [own]);
        assert.equal((yield* Ref.get(looks)).length, 1);
      }),
    ),
  );

  it.effect("still reaches its read when more changes are held than one tail read lists", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { ask, committed, heldBack, transactions, wait } = yield* instance;
        const sql = yield* SqlClient.SqlClient;
        const reader = yield* openReader;
        const { next: past } = yield* ask(reader, "");

        yield* sql`
          insert into sync_log (txid, table_name, key, topics)
          select pg_current_xact_id()::text::bigint + ${OPEN_FOR}, 'messages', '[{"id":"m-1"}]'::jsonb,
            '[["conversation","c-1"]]'::jsonb
          from generate_series(1, 5000)`;

        const id = yield* heldBack(reader, OPEN_FOR * 2);
        const waiting = yield* wait(reader, past);
        yield* transactions(OPEN_FOR * 2);
        yield* committed("someone-else", "2");
        yield* TestClock.adjust(COALESCE);
        assert.deepEqual((yield* Fiber.join(waiting)).ids, [id]);
      }),
    ),
  );

  for (const { by, wake } of [
    { by: "its own commit", wake: ({ committed }: Instance, reader: string) => committed(reader) },
    { by: "a reconnect", wake: ({ dropped }: Instance) => dropped },
  ]) {
    it.effect(`is looked for on ${by} alone while the tail cannot be read`, () =>
      Effect.scoped(
        Effect.gen(function* () {
          const on = yield* instance;
          const { ask, asked, committed, failing, heldBack, looks, transactions, wait } = on;
          const reader = yield* openReader;
          const { next: past } = yield* ask(reader, "");
          const id = yield* heldBack(reader, OPEN_FOR);
          const waiting = yield* wait(reader, past);
          yield* Ref.set(failing, true);
          yield* transactions(OPEN_FOR);

          for (const _ of [1, 2]) {
            yield* committed("someone-else", "2");
            yield* TestClock.adjust(COALESCE);
            yield* Queue.take(asked);
            yield* transactions(1);
            assert.deepEqual(yield* Ref.get(looks), []);
          }

          yield* wake(on, reader);
          yield* TestClock.adjust(COALESCE);
          assert.deepEqual((yield* Fiber.join(waiting)).ids, [id]);
          assert.equal((yield* Ref.get(looks)).length, 1);
        }),
      ),
    );
  }

  it.effect("lets its read's own wake send a settled row that alone would not wake it", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { ask, asked, committed, heldBack, looks, transactions, wait } = yield* instance;
        const sql = yield* SqlClient.SqlClient;
        const reader = yield* openReader;
        const { delta } = sidebarRead;
        assert.ok(delta !== undefined);

        const read = {
          ...sidebarRead,
          delta: { ...delta, anyTopic: [taskSectionSync] },
        };

        const { next: past } = yield* ask(reader, "", read);
        yield* heldBack(reader, OPEN_FOR * 4);
        const quiet = yield* heldBack(reader, OPEN_FOR);

        yield* sql`
          update sync_log set topics = ${JSON.stringify([[TOPIC.ACCOUNT, "someone-else"]])}::jsonb
          where key @> ${JSON.stringify([{ id: quiet }])}::jsonb`;

        const waiting = yield* wait(reader, past, read);
        yield* transactions(OPEN_FOR);
        yield* committed("someone-else", "2");
        yield* TestClock.adjust(COALESCE);
        yield* Queue.take(asked);
        yield* transactions(1);
        assert.deepEqual(yield* Ref.get(looks), []);

        yield* committed(reader);
        yield* TestClock.adjust(COALESCE);
        assert.deepEqual((yield* Fiber.join(waiting)).ids, [quiet]);
      }),
    ),
  );
});

const unrelated = Effect.fnUntraced(function* (userId: string) {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    insert into sync_log (txid, table_name, key, topics)
    values (pg_current_xact_id()::text::bigint, 'messages', '[{"id":"m-1"}]'::jsonb,
      ${JSON.stringify([[TOPIC.ACCOUNT, userId]])}::jsonb)`;
});

const STIRS: readonly {
  readonly on: string;
  readonly stir: (
    on: Instance,
    userId: string,
  ) => Effect.Effect<unknown, unknown, DatabaseServices>;
  readonly looks: number;
}[] = [
  {
    on: "a commit on its own topic that moved none of its tables",
    stir: (_, userId) => unrelated(userId),
    looks: 0,
  },
  {
    on: "a commit the tail cannot be read for",
    stir: ({ failing }) => Ref.set(failing, true),
    looks: 1,
  },
  {
    on: "a change of its own an older transaction still holds back",
    stir: ({ heldBack }, userId) => heldBack(userId, OPEN_FOR * 4),
    looks: 1,
  },
];

it.layer(getTestDB())("a waiting delta read", (it) => {
  for (const { on: what, stir, looks: taken } of STIRS) {
    it.effect(
      `takes ${taken === 0 ? "no turn" : "one turn"} in the look lane on ${what}, and still answers its next change`,
      () =>
        Effect.scoped(
          Effect.gen(function* () {
            const on = yield* instance;
            const { ask, asked, committed, failing, heldBack, looks, transactions, wait } = on;
            const reader = yield* openReader;
            const { next: past } = yield* ask(reader, "");
            const waiting = yield* wait(reader, past);

            yield* stir(on, reader);
            yield* committed(reader);
            yield* TestClock.adjust(COALESCE);
            yield* Effect.repeat(Queue.take(asked), { times: taken });
            yield* transactions(1);
            assert.equal((yield* Ref.get(looks)).length, taken);
            assert.equal(waiting.pollUnsafe(), undefined);

            yield* Ref.set(failing, false);
            const id = yield* heldBack(reader, 1);
            yield* transactions(2);
            yield* committed(reader);
            yield* TestClock.adjust(COALESCE);
            assert.deepEqual((yield* Fiber.join(waiting)).ids, [id]);
            assert.equal((yield* Ref.get(looks)).length, taken + 1);
          }),
        ),
    );
  }

  it.effect("looks again once the log passes where withheld rows healed, with no row moved", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { ask, committed, looks, transactions, wait } = yield* instance;
        const reader = yield* openReader;
        const { delta } = sidebarRead;
        assert.ok(delta !== undefined);
        const read = { ...sidebarRead, delta: { ...delta, withheld: () => ({}) } };
        const { next: past } = yield* ask(reader, "", read);

        const waiting = yield* wait(reader, past, read).pipe(
          Effect.provideService(WithheldHealedAt, Number(past) + OPEN_FOR),
        );

        yield* transactions(OPEN_FOR);
        yield* committed(reader);
        yield* TestClock.adjust(COALESCE);
        yield* Fiber.join(waiting);
        assert.equal((yield* Ref.get(looks)).length, 1);
      }),
    ),
  );
});

const UNHELD_WAIT = Duration.seconds(1);

it.layer(getTestDB())("a delta read asked not to hold while an older transaction is open", (it) => {
  const opened = Effect.gen(function* () {
    const on = yield* instance;
    const reader = yield* openReader;
    const { next: past } = yield* on.ask(reader, "");
    yield* Ref.set(on.behind, OPEN_FOR);

    return { ...on, reader, past };
  });

  it.effect("waits out its bound on one look, however many other commits it hears", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { asked, committed, heldBack, looks, past, reader, transactions, wait } =
          yield* opened;

        yield* heldBack(reader, OPEN_FOR * 4);
        const waiting = yield* wait(reader, past, sidebarRead, true);
        yield* Queue.take(asked);

        for (const _ of [1, 2, 3]) {
          yield* transactions(1);
          yield* committed("someone-else", "2");
          yield* TestClock.adjust(COALESCE);
          yield* Queue.take(asked);
        }

        yield* transactions(1);
        assert.equal(waiting.pollUnsafe(), undefined, "it does not answer to be asked again");

        yield* TestClock.adjust(UNHELD_WAIT);
        const { ids, heldBack: stillHeld } = yield* Fiber.join(waiting);
        assert.deepEqual([ids, stillHeld], [[], true]);
        assert.equal((yield* Ref.get(looks)).length, 1);
      }),
    ),
  );

  it.effect("answers its change at the commit that settles it", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { asked, behind, committed, heldBack, past, reader, transactions, wait } =
          yield* opened;

        const id = yield* heldBack(reader, OPEN_FOR);
        const waiting = yield* wait(reader, past, sidebarRead, true);
        yield* Queue.take(asked);
        yield* transactions(OPEN_FOR);
        yield* Ref.set(behind, 0);
        yield* committed("someone-else", "2");
        yield* TestClock.adjust(COALESCE);
        assert.deepEqual((yield* Fiber.join(waiting)).ids, [id]);
      }),
    ),
  );

  it.effect("answers at once when it has a change to send", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { ask, heldBack, past, reader, transactions } = yield* opened;
        const id = yield* heldBack(reader, 1);
        yield* transactions(2);
        const answered = yield* ask(reader, past, sidebarRead, true);
        assert.deepEqual([answered.ids, answered.heldBack], [[id], true]);
      }),
    ),
  );
});

const LANE_PERMITS = 6;

const askUnheld = Effect.fnUntraced(function* (
  userId: string,
  read: string,
  query: Readonly<Record<string, string>> = {},
) {
  const services = Layer.mergeAll(
    Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
    Layer.succeed(Database, yield* Database),
    Layer.succeed(SyncTail, yield* SyncTail),
    Layer.succeed(LookLane, yield* LookLane),
    Layer.succeed(Statement.CurrentTransformer, yield* Statement.CurrentTransformer),
  );

  const procedures = liveProcedures({
    resolveUserId: () => Effect.succeed(Option.some(userId)),
    workspaces: yield* fakeWorkspaceSeams,
  });

  const url = readOf(`/api/live/${read}`, userId);
  url.searchParams.set(LIVE_POLL.HOLD, LIVE_POLL.UNHELD);

  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);

  const response = yield* hostedAnswer({ live: procedures }, services, new Request(url));
  assert.equal(
    response.status,
    HOSTED_HTTP_STATUS.OK,
    yield* Effect.promise(() => response.text()),
  );
});

const BURSTS: readonly {
  readonly of: string;
  readonly pastLook?: true;
  readonly permitsEach?: number;
  readonly ask: (
    userId: string,
    past: string,
    on: { readonly taskId: string; readonly managerId: string },
  ) => Effect.Effect<unknown, unknown, DatabaseServices>;
}[] = [
  {
    of: "delta reads",
    ask: (userId, past) =>
      liveDeltaParts(
        sidebarRead,
        { userId },
        { sync: past, page: undefined, unheld: true },
        "test",
      ),
  },
  {
    of: "delta reads' whole answers",
    pastLook: true,
    ask: (userId) =>
      liveDeltaParts(sidebarRead, { userId }, { sync: "", page: undefined, unheld: true }, "test"),
  },
  {
    of: "snapshot reads",
    ask: (userId) =>
      liveQueryParts(
        sidebarRead,
        { userId },
        { [LIVE_POLL.AFTER]: "moved", [LIVE_POLL.HOLD]: LIVE_POLL.UNHELD },
      ),
  },
  {
    of: "first snapshot reads",
    ask: (userId) =>
      liveQueryParts(sidebarRead, { userId }, { [LIVE_POLL.HOLD]: LIVE_POLL.UNHELD }),
  },
  {
    of: "reads' served params",
    ask: (userId) => askUnheld(userId, "inbox-items"),
  },
  {
    of: "reads' admissions",
    ask: (userId, _past, { taskId }) => askUnheld(userId, "task-record", { id: taskId }),
  },
  {
    of: "reads' admissions that name their topics",
    ask: (userId, past, { managerId }) =>
      askUnheld(userId, "agent-suggestion", { id: managerId, [LIVE_POLL.SYNC]: past }),
  },
  {
    of: "reads' admissions beside their first answers",
    permitsEach: 2,
    ask: (userId, _past, { managerId }) => askUnheld(userId, "agent-suggestion", { id: managerId }),
  },
  {
    of: "reads' topics",
    ask: (userId, past) => askUnheld(userId, "later", { [LIVE_POLL.SYNC]: past }),
  },
  {
    of: "reads' reaches",
    ask: (userId, past) =>
      askUnheld(userId, "inbox-items", {
        [LIVE_POLL.SYNC]: past,
        [INBOX_RECENT.SETTLED_FROM]: "0",
      }),
  },
  {
    of: "first delta reads' standings",
    ask: (userId) => askUnheld(userId, "sidebar"),
  },
];

it.layer(getTestDB())("a burst of reads asked not to hold", (it) => {
  for (const { of, pastLook, permitsEach = 1, ask: asks } of BURSTS) {
    it.effect(`reads the store for no more ${of} at once than the look lane admits`, () =>
      Effect.scoped(
        Effect.gen(function* () {
          const { ask, transactions } = yield* instance;
          const reader = yield* openReader;
          const { id: taskId, workspaceId } = yield* startTask(reader, { name: "Launch" });
          const { id: managerId } = yield* openManagerAgent(reader, workspaceId);
          const { next: past } = yield* ask(reader, "");
          const sql = yield* SqlClient.SqlClient;
          const lane = Context.get(yield* Layer.build(lookLane), LookLane);
          const release = yield* Deferred.make<void>();
          const arrived = yield* Queue.unbounded<number>();
          const reading = new Set<number>();

          const gatedAs = (asker: number) =>
            Effect.suspend(() => {
              if (reading.has(asker)) return Deferred.await(release);
              reading.add(asker);

              return Effect.andThen(Queue.offer(arrived, asker), Deferred.await(release));
            });

          const burst = yield* Effect.forEach(
            Array.from({ length: LANE_PERMITS * 2 }, (_, asker) => asker),
            (asker) => {
              const gate = gatedAs(asker);

              const gated = new Proxy(sql, {
                get: (client, key: keyof SqlClient.SqlClient) =>
                  key === "reserve" ? Effect.andThen(gate, client.reserve) : client[key],
              });

              return asks(reader, past, { taskId, managerId }).pipe(
                Effect.provideService(Statement.CurrentTransformer, (statement) =>
                  Effect.as(gate, statement),
                ),
                Effect.provideService(SqlClient.SqlClient, gated),
                Effect.provideService(SyncTail, {
                  fresh: pastLook ? Effect.succeedNone : Effect.as(gate, Option.none()),
                  latest: Effect.succeedNone,
                }),
                Effect.provideService(LookLane, lane),
                Effect.forkChild,
              );
            },
          );

          yield* Effect.repeat(Queue.take(arrived), { times: LANE_PERMITS / permitsEach - 1 });
          yield* transactions(5);
          assert.ok(reading.size <= LANE_PERMITS, `${reading.size} read at once`);

          yield* Deferred.succeed(release, undefined);
          yield* Fiber.joinAll(burst);
          assert.equal(reading.size, LANE_PERMITS * 2);
        }),
      ),
    );
  }
});
