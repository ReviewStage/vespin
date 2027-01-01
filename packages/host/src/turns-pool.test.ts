import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { AGENT_CURSOR_START, AGENT_STATUS } from "@repo/features/agent-wire";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { ROWS_IN_COLLECTION, rowOf } from "@repo/sync";
import { MESSAGE_ROLE, TURN_STATUS } from "@repo/wire";
import { createLiveQueryCollection } from "@tanstack/db";
import { Deferred, Effect, Exit, Fiber, Option, Queue, Scope } from "effect";
import { TestClock } from "effect/testing";
import { vi } from "vitest";
import { OWN_TRANSCRIPT } from "./app-state.js";
import { DEVICE_STORED } from "./device-stored.js";
import { brokenBy, ROW_UNDECODED } from "./live-follow.js";
import { OLDER_PAGE, type OlderPage, POOL_INDEX, POOL_KIND } from "./pool-rows.js";
import { heldPoolRows, heldPoolTurns } from "./pool-rows-read.js";
import { poolOn } from "./testing/pool-on-disk.js";
import { transcriptRead, windowRow } from "./testing/transcript-read.js";
import { TranscriptKey } from "./transcript-follow.js";
import {
  type PooledTurn,
  TRANSCRIPT_HEAD,
  type TranscriptHeadRow,
  TURN,
  turnsPool,
} from "./turns-pool.js";

const AGENT = "agent-a";

const OWN = { agentId: AGENT, callId: undefined };

type TurnsKey = typeof OWN | { readonly agentId: string; readonly callId: string };

const folder = Effect.provide(temporaryDirectoryScoped("turns-pool-"), NodeFileSystem.layer);

function seqs(from: number, to: number): readonly number[] {
  return Array.from({ length: to - from + 1 }, (_, at) => from + at);
}

function rowsOf(from: number, to: number) {
  return seqs(from, to).map((seq) => windowRow(AGENT, seq));
}

function ids(agentId: string, from: number, to: number): readonly string[] {
  return seqs(from, to)
    .map((seq) => `${agentId}-${seq}`)
    .toSorted();
}

function opened(file: string, read: ReturnType<typeof transcriptRead>) {
  return Effect.gen(function* () {
    const { pool, scope, close } = yield* poolOn(file);

    const kept = yield* Scope.provide(scope)(
      turnsPool({ pool, seal: read.seal, before: read.before }),
    );

    const held = Effect.gen(function* () {
      const collection = yield* pool.collection(TURN);

      const all = createLiveQueryCollection({
        query: (q) => q.from({ turn: collection }),
        startSync: true,
        gcTime: 0,
      });

      yield* Effect.promise(() => all.preload());
      const rows = all.toArray.map((row) => rowOf<PooledTurn, object>(row));
      yield* Effect.promise(() => all.cleanup());

      return rows.map(({ id }) => id).toSorted();
    });

    const drawing = (agentId: string, callId?: string) =>
      Effect.gen(function* () {
        const told = yield* Queue.unbounded<readonly string[]>();

        const fiber = yield* Effect.forkChild(
          kept.drawn(
            { agentId, callId },
            (rows) =>
              Queue.offerUnsafe(
                told,
                rows.map(({ id }) => id),
              ),
            200,
          ),
        );

        const until = (done: (rows: readonly string[]) => boolean) =>
          Effect.gen(function* () {
            let rows = yield* Queue.take(told);

            while (!done(rows)) rows = yield* Queue.take(told);

            return rows.toSorted();
          });

        return { until, stop: Fiber.interrupt(fiber) };
      });

    const drawnUntil = (
      agentId: string,
      done: (rows: readonly string[]) => boolean,
      callId?: string,
    ) =>
      Effect.gen(function* () {
        const open = yield* drawing(agentId, callId);
        const rows = yield* open.until(done);
        yield* open.stop;

        return rows;
      });

    return { pool, turns: kept, held, drawing, drawnUntil, close };
  });
}

const reaches =
  (id: string) =>
  (rows: readonly string[]): boolean =>
    rows.includes(id);

it.effect(
  "a transcript's turns are kept on the device, and its next open reads on from where they stand",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const read = transcriptRead();
      read.serve(AGENT, rowsOf(1, 3));
      const first = yield* opened(file, read);
      yield* first.drawnUntil(AGENT, reaches("agent-a-3"));
      yield* first.close;

      read.serve(AGENT, rowsOf(1, 4));
      const again = yield* opened(file, read);
      assert.deepEqual(yield* again.drawnUntil(AGENT, reaches("agent-a-4")), ids(AGENT, 1, 4));
      assert.deepEqual(read.asked, [AGENT_CURSOR_START, "3:3"]);
      yield* again.close;
    }),
);

it.effect(
  "a transcript the device never read draws nothing until its read answers, then what it answered, an empty one included",
  () =>
    Effect.gen(function* () {
      const read = transcriptRead();
      const answering = yield* Deferred.make<void>();

      const gated = {
        ...read,
        seal: (asked: Parameters<typeof read.seal>[0]) =>
          Effect.andThen(Deferred.await(answering), read.seal(asked)),
      };

      read.serve(AGENT, rowsOf(1, 3));
      const kept = yield* opened(join(yield* folder, "pool.sqlite"), gated);
      const served = yield* kept.drawing(AGENT);
      const empty = yield* kept.drawing("agent-empty");
      yield* TestClock.adjust("1 second");
      yield* Deferred.succeed(answering, undefined);

      assert.deepEqual(yield* served.until(() => true), ids(AGENT, 1, 3));
      assert.deepEqual(yield* empty.until(() => true), []);
    }),
);

it.effect("two draws of one transcript share one read of it", () =>
  Effect.gen(function* () {
    const read = transcriptRead();
    read.serve(AGENT, rowsOf(1, 3));
    const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
    const one = yield* kept.drawing(AGENT);
    const other = yield* kept.drawing(AGENT);
    yield* one.until(reaches("agent-a-3"));
    yield* other.until(reaches("agent-a-3"));
    yield* TestClock.adjust("1 second");
    assert.deepEqual(read.asked, [AGENT_CURSOR_START]);
    yield* one.stop;
    yield* other.stop;
    yield* kept.close;
  }),
);

it.effect(
  "turns that land past more than a window of the kept ones stand above a gap, drawn without the older run below it",
  () =>
    Effect.gen(function* () {
      const read = transcriptRead();
      read.serve(AGENT, rowsOf(1, 10));
      const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
      yield* kept.drawnUntil(AGENT, reaches("agent-a-10"));

      read.serve(AGENT, rowsOf(1, 300));

      assert.deepEqual(yield* kept.drawnUntil(AGENT, reaches("agent-a-300")), ids(AGENT, 201, 300));
      yield* kept.close;
    }),
);

it.effect(
  "a drawn transcript reads the page under its gap at once, and older pages read on down to its first turn, dropping a kept one the service no longer has",
  () =>
    Effect.gen(function* () {
      const read = transcriptRead();
      read.serve(AGENT, rowsOf(1, 10));
      const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
      yield* kept.drawnUntil(AGENT, reaches("agent-a-10"));
      read.serve(
        AGENT,
        rowsOf(1, 300).filter((row) => row.seq !== 5),
      );

      const drawn = yield* kept.drawing(AGENT);
      assert.deepEqual(yield* drawn.until(reaches("agent-a-151")), ids(AGENT, 151, 300));
      let page = yield* kept.turns.older(OWN);

      while (page === OLDER_PAGE.MORE) page = yield* kept.turns.older(OWN);

      assert.equal(page, OLDER_PAGE.DONE);
      const whole = ids(AGENT, 1, 300).filter((id) => id !== "agent-a-5");
      assert.deepEqual(yield* drawn.until((rows) => rows.length === whole.length), whole);
      yield* drawn.stop;
      yield* kept.close;
    }),
);

function olderUntilSettled(older: (key: TurnsKey) => Effect.Effect<OlderPage>) {
  return Effect.gen(function* () {
    let asks = 0;
    let page = yield* older(OWN);

    while (page === OLDER_PAGE.MORE && asks < 20) {
      asks += 1;
      page = yield* older(OWN);
    }

    return page;
  });
}

it.effect(
  "a drawn transcript reads the page under a gap it sees once, leaving the rest to the older act",
  () =>
    Effect.gen(function* () {
      const read = transcriptRead();
      read.serve(AGENT, rowsOf(1, 10));
      const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
      yield* kept.drawnUntil(AGENT, reaches("agent-a-10"));
      read.serve(AGENT, rowsOf(1, 400));

      const drawn = yield* kept.drawing(AGENT);
      yield* drawn.until(reaches("agent-a-251"));
      yield* TestClock.adjust("2 seconds");
      assert.deepEqual(read.pages, ["301"]);
      yield* drawn.stop;
      yield* kept.close;
    }),
);

it.effect("a page whose rows the service could not read changes nothing kept", () =>
  Effect.gen(function* () {
    const read = transcriptRead();
    read.serve(AGENT, rowsOf(1, 100));
    const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
    yield* kept.drawnUntil(AGENT, reaches("agent-a-100"));
    read.unreadable(AGENT);
    read.serve(AGENT, rowsOf(1, 200));
    yield* kept.drawnUntil(AGENT, reaches("agent-a-200"));

    assert.deepEqual(yield* kept.turns.older(OWN), { unread: brokenBy(ROW_UNDECODED) });
    assert.deepEqual(yield* kept.held, ids(AGENT, 1, 200));
    yield* kept.close;
  }),
);

it.effect("a page that lands after the transcript moved is read again", () =>
  Effect.gen(function* () {
    const read = transcriptRead();
    read.serve(AGENT, rowsOf(1, 100));
    const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
    const drawn = yield* kept.drawing(AGENT);
    yield* drawn.until(reaches("agent-a-100"));
    const release = read.holdPages();
    read.serve(AGENT, rowsOf(1, 200));
    yield* drawn.until(reaches("agent-a-200"));
    yield* TestClock.adjust("1 second");

    read.edit(AGENT, 150);
    yield* TestClock.adjust("1 second");
    yield* release;
    yield* drawn.until((rows) => rows.length === 150);
    assert.deepEqual(read.pages, ["101", "101"]);
    yield* drawn.stop;
    yield* kept.close;
  }),
);

it.effect("a page that closes a gap over turns the device already held draws them", () =>
  Effect.gen(function* () {
    const read = transcriptRead();
    read.serve(AGENT, rowsOf(1, 100));
    const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
    yield* kept.drawnUntil(AGENT, reaches("agent-a-100"));
    read.serve(AGENT, rowsOf(1, 200));

    assert.deepEqual(
      yield* kept.drawnUntil(AGENT, (rows) => rows.length === 150),
      ids(AGENT, 51, 200),
    );
    yield* kept.close;
  }),
);

it.effect("older turns paged into a draw stay drawn as newer ones land", () =>
  Effect.gen(function* () {
    const read = transcriptRead();
    read.serve(AGENT, rowsOf(1, 300));
    const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
    const drawn = yield* kept.drawing(AGENT);
    yield* drawn.until(reaches("agent-a-300"));
    assert.equal(yield* olderUntilSettled(kept.turns.older), OLDER_PAGE.DONE);
    yield* drawn.until((rows) => rows.length === 300);

    read.serve(AGENT, rowsOf(1, 301));
    yield* TestClock.adjust("1 second");
    const rows = yield* drawn.until(reaches("agent-a-301"));
    assert.ok(rows.includes("agent-a-1"));
    yield* drawn.stop;
    yield* kept.close;
  }),
);

it.effect(
  "an edit to a turn far above a drawn transcript's oldest is never paged from: older pages read every turn between, and say there is nothing older only once one brings no turn",
  () =>
    Effect.gen(function* () {
      const read = transcriptRead();
      read.serve(AGENT, rowsOf(1, 300));
      const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
      const drawn = yield* kept.drawing(AGENT);
      yield* drawn.until(reaches("agent-a-300"));

      read.edit(AGENT, 60);
      read.serve(AGENT, rowsOf(1, 301));
      yield* TestClock.adjust("1 second");
      assert.deepEqual(yield* drawn.until(reaches("agent-a-301")), ids(AGENT, 201, 301));

      const answers: OlderPage[] = [];

      while (answers.at(-1) !== OLDER_PAGE.DONE) answers.push(yield* kept.turns.older(OWN));

      assert.equal(read.pages[0], "201");
      assert.deepEqual(yield* drawn.until((rows) => rows.length === 301), ids(AGENT, 1, 301));
      assert.equal(read.pages.length, new Set(read.pages).size);
      assert.equal(read.pages.at(-1), "1");
      yield* drawn.stop;
      yield* kept.close;
    }),
);

it.effect("an undrawn transcript at its cap answers that no older page would be kept", () =>
  Effect.gen(function* () {
    const read = transcriptRead();
    read.serve(AGENT, rowsOf(1, 300));
    const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
    yield* kept.drawnUntil(AGENT, reaches("agent-a-300"));

    assert.equal(yield* olderUntilSettled(kept.turns.older), OLDER_PAGE.DONE);
    assert.deepEqual(yield* kept.held, ids(AGENT, 101, 300));
    yield* kept.close;
  }),
);

it.effect(
  "a transcript paged past its cap while drawn is cut back to its newest turns once let go",
  () =>
    Effect.gen(function* () {
      const read = transcriptRead();
      read.serve(AGENT, rowsOf(1, 300));
      const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
      const drawn = yield* kept.drawing(AGENT);
      yield* drawn.until(reaches("agent-a-300"));
      let page = yield* kept.turns.older(OWN);

      while (page === OLDER_PAGE.MORE) page = yield* kept.turns.older(OWN);

      assert.deepEqual(yield* drawn.until((rows) => rows.length === 300), ids(AGENT, 1, 300));
      yield* drawn.stop;
      assert.deepEqual(yield* kept.held, ids(AGENT, 101, 300));
      yield* kept.close;
    }),
);

it.effect(
  "turns kept below a full answer past the cursor are not drawn, since an edit to them could have been missed",
  () =>
    Effect.gen(function* () {
      const read = transcriptRead();
      read.serve(AGENT, rowsOf(1, 50));
      const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
      yield* kept.drawnUntil(AGENT, reaches("agent-a-50"));

      read.serve(AGENT, rowsOf(1, 150));

      assert.deepEqual(yield* kept.drawnUntil(AGENT, reaches("agent-a-150")), ids(AGENT, 51, 150));
      yield* kept.close;
    }),
);

it.effect(
  "a full answer past the cursor whose oldest turn is an edit leaves the gap above the kept older run standing",
  () =>
    Effect.gen(function* () {
      const read = transcriptRead();
      read.serve(AGENT, rowsOf(1, 10));
      const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
      yield* kept.drawnUntil(AGENT, reaches("agent-a-10"));
      read.serve(AGENT, rowsOf(1, 300));
      yield* kept.drawnUntil(AGENT, reaches("agent-a-300"));

      read.edit(AGENT, 5);
      read.serve(AGENT, rowsOf(1, 399));
      const drawn = new Set(yield* kept.drawnUntil(AGENT, reaches("agent-a-399")));

      assert.deepEqual(
        ids(AGENT, 1, 10).filter((id) => drawn.has(id)),
        [],
      );
      assert.ok(ids(AGENT, 201, 399).every((id) => drawn.has(id)));
      yield* kept.close;
    }),
);

it.effect("an edit to a turn older than the newest 200 kept is not kept past the cap", () =>
  Effect.gen(function* () {
    const read = transcriptRead();
    const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);

    for (const top of [100, 200, 300]) {
      read.serve(AGENT, rowsOf(1, top));
      yield* kept.drawnUntil(AGENT, reaches(`agent-a-${top}`));
    }

    read.edit(AGENT, 50);
    read.serve(AGENT, rowsOf(1, 301));
    yield* kept.drawnUntil(AGENT, reaches("agent-a-301"));
    assert.deepEqual(yield* kept.held, ids(AGENT, 102, 301));
    yield* kept.close;
  }),
);

it.effect(
  "a transcript forgotten while it is drawn is read whole again, not from the cursor it was forgotten at",
  () =>
    Effect.gen(function* () {
      const read = transcriptRead();
      read.serve(AGENT, rowsOf(1, 3));
      const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
      const open = yield* kept.drawing(AGENT);
      yield* open.until(reaches("agent-a-3"));
      yield* kept.turns.forgetAgent(AGENT);
      yield* open.until((rows) => rows.length === 0);

      read.serve(AGENT, rowsOf(1, 4));
      assert.deepEqual(yield* open.until(reaches("agent-a-4")), ids(AGENT, 1, 4));
      yield* open.stop;
      yield* kept.close;
    }),
);

it.effect(
  "a transcript drawn while 40 others land keeps its turns, and the cap lets it go once it is no longer drawn",
  () =>
    Effect.gen(function* () {
      const read = transcriptRead();
      read.serve(AGENT, rowsOf(1, 3));
      const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
      const open = yield* kept.drawing(AGENT);
      yield* open.until(reaches("agent-a-3"));

      for (const at of seqs(1, 40)) {
        read.serve(`other-${at}`, [windowRow(`other-${at}`, 1)]);
        yield* kept.drawnUntil(`other-${at}`, reaches(`other-${at}-1`));
      }

      assert.equal((yield* kept.turns.kept(OWN)).messages.length, 3);
      yield* open.stop;
      read.serve("other-41", [windowRow("other-41", 1)]);
      yield* kept.drawnUntil("other-41", reaches("other-41-1"));
      assert.equal((yield* kept.turns.kept(OWN)).landed, false);
      yield* kept.close;
    }),
);

it.effect(
  "a turn the device could not build holds the kept cursor back through every later move of that read",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const read = transcriptRead();
      read.serve(AGENT, [windowRow(AGENT, 1), windowRow(AGENT, 2, 2)]);
      const first = yield* opened(file, read);
      const open = yield* first.drawing(AGENT);
      yield* open.until(reaches("agent-a-1"));
      read.serve(AGENT, [windowRow(AGENT, 1), windowRow(AGENT, 2, 2), windowRow(AGENT, 3)]);
      yield* open.until(reaches("agent-a-3"));
      yield* open.stop;
      yield* first.close;

      read.serve(AGENT, rowsOf(1, 3));
      const again = yield* opened(file, read);
      assert.deepEqual(yield* again.drawnUntil(AGENT, reaches("agent-a-2")), ids(AGENT, 1, 3));
      yield* again.close;
    }),
);

it.effect(
  "a whole answer after a rewind keeps a turn it lists but the device could not build",
  () =>
    Effect.gen(function* () {
      const read = transcriptRead();
      read.serve(AGENT, rowsOf(1, 3));
      const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
      const open = yield* kept.drawing(AGENT);
      yield* open.until(reaches("agent-a-3"));

      read.rewind(AGENT);
      read.serve(AGENT, [windowRow(AGENT, 1), windowRow(AGENT, 2, 2), ...rowsOf(3, 4)]);
      assert.deepEqual(yield* open.until(reaches("agent-a-4")), ids(AGENT, 1, 4));
      yield* open.stop;
      yield* kept.close;
    }),
);

it.effect("a transcript keeps its newest 200 turns, and the device the 40 opened last", () =>
  Effect.gen(function* () {
    const read = transcriptRead();
    const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);

    for (const top of [100, 200, 300]) {
      read.serve(AGENT, rowsOf(1, top));
      yield* kept.drawnUntil(AGENT, reaches(`agent-a-${top}`));
    }

    assert.deepEqual(yield* kept.held, ids(AGENT, 101, 300));

    for (const at of seqs(1, 40)) {
      read.serve(`other-${at}`, [windowRow(`other-${at}`, 1)]);
      yield* kept.drawnUntil(`other-${at}`, reaches(`other-${at}-1`));
    }

    assert.deepEqual(
      yield* kept.held,
      seqs(1, 40)
        .map((at) => `other-${at}-1`)
        .toSorted(),
    );
    yield* kept.close;
  }),
);

it.effect("a turn the device could not build is read again on the transcript's next open", () =>
  Effect.gen(function* () {
    const file = join(yield* folder, "pool.sqlite");
    const read = transcriptRead();
    read.serve(AGENT, [windowRow(AGENT, 1), windowRow(AGENT, 2, 2)]);
    const first = yield* opened(file, read);
    yield* first.drawnUntil(AGENT, reaches("agent-a-1"));
    yield* first.close;

    read.serve(AGENT, [windowRow(AGENT, 1), windowRow(AGENT, 2)]);
    const again = yield* opened(file, read);
    assert.deepEqual(yield* again.drawnUntil(AGENT, reaches("agent-a-2")), ids(AGENT, 1, 2));
    assert.deepEqual(read.asked, [AGENT_CURSOR_START, AGENT_CURSOR_START]);
    yield* again.close;
  }),
);

it.effect(
  "an agent its read refuses, or the device forgets, takes every kept turn of it, its workers' included",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const read = transcriptRead();
      const first = yield* opened(file, read);

      const seeded = yield* first.pool.stand(TURN, {
        redraw: () => Effect.void,
        confirmation: () => undefined,
        kept: { name: "turns", kind: DEVICE_STORED.TURN.name, row: ROWS_IN_COLLECTION },
        owns: true,
      });

      const pooled = (agentId: string, call: string, seq: number): PooledTurn => ({
        id: `${agentId}-${call}-${seq}`,
        seq,
        role: MESSAGE_ROLE.ASSISTANT,
        parts: [],
        agentId,
        call,
      });

      yield* seeded.answer(
        [
          pooled(AGENT, OWN_TRANSCRIPT, 1),
          pooled(AGENT, "call-1", 1),
          pooled("agent-b", OWN_TRANSCRIPT, 1),
          pooled("agent-c", OWN_TRANSCRIPT, 1),
        ],
        { cursor: { opened: [] } },
      );
      yield* first.close;

      const again = yield* opened(file, read);
      read.refuse(AGENT);
      yield* again.drawnUntil(AGENT, (rows) => rows.length === 0);
      yield* again.turns.forgetAgent("agent-b");
      assert.deepEqual(yield* again.held, ["agent-c-own-1"]);
      yield* again.close;
    }),
);

it.effect(
  "turns kept beside an unreadable list of opened transcripts are forgotten, so none outlives the caps",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const read = transcriptRead();
      const first = yield* opened(file, read);

      const stray = yield* first.pool.stand(TURN, {
        redraw: () => Effect.void,
        confirmation: () => undefined,
        kept: { name: "turns", kind: DEVICE_STORED.TURN.name, row: ROWS_IN_COLLECTION },
        owns: true,
      });

      yield* stray.answer(
        [
          {
            id: "stray-1",
            seq: 1,
            role: MESSAGE_ROLE.ASSISTANT,
            parts: [],
            agentId: "stray",
            call: OWN_TRANSCRIPT,
          },
        ],
        { cursor: "unreadable" },
      );
      yield* first.close;

      read.serve(AGENT, [windowRow(AGENT, 1)]);
      const again = yield* opened(file, read);
      yield* again.drawnUntil(AGENT, reaches("agent-a-1"));
      assert.deepEqual(yield* again.held, ["agent-a-1"]);
      yield* again.close;
    }),
);

it.effect(
  "an agent's transcript draws its newest turns from the device, a screenful first and then the kept run",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const read = transcriptRead();
      read.serve(AGENT, rowsOf(1, 3));
      const seeded = yield* opened(file, read);
      yield* seeded.drawnUntil(AGENT, reaches("agent-a-3"));
      yield* seeded.close;

      const reopened = yield* opened(file, read);
      const told = yield* Queue.unbounded<readonly string[]>();

      const reads = yield* heldPoolTurns({
        turns: reopened.turns,
        gate: () => true,
        tell: (held) => {
          // SAFETY: what a transcript's place in the turns' slice draws is its turns.
          const rows = held[AGENT]?.[OWN_TRANSCRIPT]?.rows as readonly PooledTurn[] | undefined;

          if (rows !== undefined && rows.length > 0) {
            Queue.offerUnsafe(
              told,
              rows.map(({ id }) => id),
            );
          }
        },
      });

      const holding = yield* Scope.make();
      yield* Scope.provide(holding)(reads.hold({ agentId: AGENT, shows: 2 }));
      yield* reads.open;

      assert.deepEqual(yield* Queue.take(told), ["agent-a-3", "agent-a-2"]);
      assert.deepEqual(yield* Queue.take(told), ["agent-a-3", "agent-a-2", "agent-a-1"]);
      yield* Scope.close(holding, Exit.void);
      yield* reopened.close;
    }),
);

it.effect(
  "an agent's transcript read keeps its head on the device, drawn on the next open before any read answers, until the agent is forgotten",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const read = transcriptRead();
      const head = { status: AGENT_STATUS.RUNNING, title: "Fix the refresh" };
      read.serve(AGENT, rowsOf(1, 3));
      read.head(AGENT, head);
      const seeded = yield* opened(file, read);
      yield* seeded.drawnUntil(AGENT, reaches("agent-a-3"));
      yield* seeded.close;

      const silent = { ...read, seal: () => Effect.never };
      const reopened = yield* opened(file, silent);
      const told = yield* Queue.unbounded<readonly TranscriptHeadRow[]>();

      const reads = yield* heldPoolRows({
        accountId: () => undefined,
        pool: reopened.pool,
        turns: reopened.turns,
        gate: () => true,
        tell: (held) => {
          // SAFETY: what a transcript head index draws is that kind's rows.
          const rows = held[POOL_KIND.TRANSCRIPT_HEAD]?.[POOL_INDEX.AGENT]?.[AGENT]?.rows as
            | readonly TranscriptHeadRow[]
            | undefined;

          if (rows !== undefined) Queue.offerUnsafe(told, rows);
        },
      });

      const holding = yield* Scope.make();
      yield* Scope.provide(holding)(
        reads.hold({ kind: POOL_KIND.TRANSCRIPT_HEAD, index: POOL_INDEX.AGENT, value: AGENT }),
      );
      yield* reads.open;

      assert.deepEqual(yield* Queue.take(told), [{ id: AGENT, head }]);
      yield* reopened.turns.forgetAgent(AGENT);
      assert.deepEqual(yield* Queue.take(told), []);
      yield* Scope.close(holding, Exit.void);
      yield* reopened.close;
    }),
);

it.effect(
  "a worker's transcript is kept beside its agent's own with its head, which stays on disk and clears when a read answers none",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const read = transcriptRead();
      const head = { status: AGENT_STATUS.RUNNING, title: "Run the tests" };
      const worker: TurnsKey = { agentId: AGENT, callId: "call-8" };
      read.serve(AGENT, rowsOf(1, 3));
      read.head(AGENT, head);
      const seeded = yield* opened(file, read);
      yield* seeded.drawnUntil(AGENT, reaches("agent-a-3"), worker.callId);
      const kept = yield* seeded.turns.kept(worker);

      assert.deepEqual(
        { landed: kept.landed, messages: kept.messages.length, head: kept.head },
        { landed: true, messages: 3, head },
      );
      assert.equal((yield* seeded.turns.kept(OWN)).landed, false);
      yield* seeded.close;

      const cold = yield* opened(file, { ...read, seal: () => Effect.never });
      assert.deepEqual((yield* cold.turns.kept(worker)).head, head);
      yield* cold.close;

      read.head(AGENT, undefined);
      const live = yield* opened(file, read);
      const drawn = yield* live.drawing(AGENT, worker.callId);

      while ((yield* live.turns.kept(worker)).head !== undefined) {
        yield* TestClock.adjust("1 second");
      }

      yield* drawn.stop;
      yield* live.close;
    }),
);

it.effect(
  "a worker's transcript the service no longer finds is forgotten alone, its agent's own kept",
  () =>
    Effect.gen(function* () {
      const read = transcriptRead();
      read.serve(AGENT, rowsOf(1, 3));
      const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
      yield* kept.drawnUntil(AGENT, reaches("agent-a-3"));
      read.refuseCall("call-9");
      const refused = yield* kept.drawing(AGENT, "call-9");

      const worker = new TranscriptKey({ agentId: AGENT, callId: "call-9" });

      while (Option.isSome(kept.turns.borrowed(worker))) yield* TestClock.adjust("1 second");
      yield* kept.turns.forgetAgent("agent-z");
      yield* refused.stop;
      assert.deepEqual(yield* kept.held, ids(AGENT, 1, 3));
      assert.equal((yield* kept.turns.kept(OWN)).landed, true);
      assert.ok(Option.isSome(kept.turns.borrowed(new TranscriptKey(OWN))));
      yield* kept.close;
    }),
);

it.effect(
  "a device that forgets every transcript keeps no head, those only on its disk included",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const read = transcriptRead();
      read.serve(AGENT, rowsOf(1, 3));
      read.head(AGENT, { status: AGENT_STATUS.RUNNING, title: "Fix the refresh" });
      const seeded = yield* opened(file, read);
      yield* seeded.drawnUntil(AGENT, reaches("agent-a-3"));
      yield* seeded.close;

      const silent = { ...read, seal: () => Effect.never };
      const cold = yield* opened(file, silent);
      yield* cold.turns.forget;
      yield* cold.close;

      const again = yield* opened(file, silent);
      yield* again.turns.headsStood;
      const heads = yield* again.pool.collection(TRANSCRIPT_HEAD);

      const all = createLiveQueryCollection({
        query: (q) => q.from({ head: heads }),
        startSync: true,
        gcTime: 0,
      });

      yield* Effect.promise(() => all.preload());
      assert.deepEqual(all.toArray, []);
      yield* Effect.promise(() => all.cleanup());
      yield* again.close;
    }),
);

function grown(seq: number) {
  return { ...windowRow(AGENT, seq), turnStatus: TURN_STATUS.RUNNING, turnStartedAt: seq };
}

function settledAt(seq: number) {
  return { ...grown(seq), turnStatus: TURN_STATUS.SETTLED, finishedAt: seq };
}

it.effect.each([{ status: TURN_STATUS.RUNNING }, { status: TURN_STATUS.PAUSED }])(
  "a $status turn's row the service still rewrites is drawn from memory and kept once it settles",
  ({ status }) =>
    Effect.gen(function* () {
      const read = transcriptRead();
      read.turn(AGENT, status);
      read.serve(AGENT, [...rowsOf(1, 2), { ...grown(3), turnStatus: status }]);
      const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
      const open = yield* kept.drawing(AGENT);
      yield* open.until(reaches("agent-a-3"));
      assert.deepEqual(yield* kept.held, ids(AGENT, 1, 2));
      assert.deepEqual(
        (yield* kept.turns.kept(OWN)).messages.map(({ id }) => id),
        ids(AGENT, 1, 2),
      );

      read.serve(AGENT, [...rowsOf(1, 2), settledAt(3), windowRow(AGENT, 4)]);
      read.edit(AGENT, 3);
      read.turn(AGENT, TURN_STATUS.SETTLED);
      yield* open.until(reaches("agent-a-4"));
      assert.deepEqual(yield* kept.held, ids(AGENT, 1, 4));
      yield* open.stop;
      yield* kept.close;
    }),
);

it.effect(
  "a transcript closed while its turn writes reads the growing row again on its next open",
  () =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const read = transcriptRead();
      read.serve(AGENT, rowsOf(1, 2));
      const first = yield* opened(file, read);
      yield* first.drawnUntil(AGENT, reaches("agent-a-2"));
      read.turn(AGENT, TURN_STATUS.RUNNING);
      read.serve(AGENT, [...rowsOf(1, 2), grown(3)]);
      yield* first.drawnUntil(AGENT, reaches("agent-a-3"));
      yield* first.close;

      const again = yield* opened(file, read);
      assert.deepEqual(yield* again.drawnUntil(AGENT, reaches("agent-a-3")), ids(AGENT, 1, 3));
      assert.deepEqual(read.asked, [AGENT_CURSOR_START, "2:2", "2:2"]);
      yield* again.close;
    }),
);

it.effect.each([
  { ended: "alone", statuses: [TURN_STATUS.FAILED] },
  { ended: "with the next turn queued", statuses: [TURN_STATUS.FAILED, TURN_STATUS.QUEUED] },
])(
  "a turn that ends $ended without settling its row keeps the row as it last stood",
  ({ statuses }) =>
    Effect.gen(function* () {
      const read = transcriptRead();
      read.turn(AGENT, TURN_STATUS.RUNNING);
      read.serve(AGENT, [...rowsOf(1, 2), grown(3)]);
      const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
      const open = yield* kept.drawing(AGENT);
      yield* open.until(reaches("agent-a-3"));

      read.serve(AGENT, [...rowsOf(1, 2), grown(3), windowRow(AGENT, 4)]);
      read.turn(AGENT, ...statuses);
      yield* open.until(reaches("agent-a-4"));
      assert.deepEqual(yield* kept.held, ids(AGENT, 1, 4));
      yield* open.stop;
      yield* kept.close;
    }),
);

it.effect("a turn rewound away while its row grows leaves the row neither drawn nor kept", () =>
  Effect.gen(function* () {
    const read = transcriptRead();
    read.turn(AGENT, TURN_STATUS.RUNNING);
    read.serve(AGENT, [...rowsOf(1, 2), grown(3)]);
    const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
    const open = yield* kept.drawing(AGENT);
    yield* open.until(reaches("agent-a-3"));

    read.rewind(AGENT);
    read.serve(AGENT, [...rowsOf(1, 2), windowRow(AGENT, 4)]);
    read.turn(AGENT, TURN_STATUS.CANCELED);
    const drawn = yield* open.until(reaches("agent-a-4"));
    assert.deepEqual(drawn, ["agent-a-1", "agent-a-2", "agent-a-4"]);
    assert.deepEqual(yield* kept.held, drawn);
    yield* open.stop;
    yield* kept.close;
  }),
);

it.effect("a transcript the service no longer finds draws none of the rows it was growing", () =>
  Effect.gen(function* () {
    const read = transcriptRead();
    read.turn(AGENT, TURN_STATUS.RUNNING);
    read.serve(AGENT, [grown(1)]);
    const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
    const open = yield* kept.drawing(AGENT);
    yield* open.until(reaches("agent-a-1"));

    read.refuse(AGENT);
    assert.deepEqual(yield* open.until((rows) => rows.length === 0), []);
    yield* open.stop;
    yield* kept.close;
  }),
);

function draftOf(agentId: string, draft: number) {
  return {
    ...windowRow(agentId, 1),
    turnStatus: TURN_STATUS.RUNNING,
    turnStartedAt: 1,
    turnModel: `draft-${draft}`,
  };
}

it.effect("drafts of two transcripts landing in turn neither read nor write the device", () =>
  Effect.gen(function* () {
    const read = transcriptRead();
    const agents = [AGENT, "agent-b"];

    for (const agentId of agents) {
      read.turn(agentId, TURN_STATUS.RUNNING);
      read.serve(agentId, [draftOf(agentId, 0)]);
    }

    const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
    const told = new Map<string, Queue.Queue<string>>();

    for (const agentId of agents) told.set(agentId, yield* Queue.unbounded<string>());

    for (const agentId of agents) {
      yield* Effect.forkChild(
        kept.turns.drawn(
          { agentId, callId: undefined },
          (rows) => {
            const queue = told.get(agentId);

            if (queue !== undefined) Queue.offerUnsafe(queue, JSON.stringify(rows));
          },
          200,
        ),
      );
    }

    const drawn = (agentId: string, draft: number) =>
      Effect.gen(function* () {
        const queue = told.get(agentId);

        if (queue === undefined) return;
        let got = yield* Queue.poll(queue);

        while (Option.getOrUndefined(got)?.includes(`draft-${draft}`) !== true) {
          if (Option.isNone(got)) yield* TestClock.adjust("1 second");
          got = yield* Queue.poll(queue);
        }
      });

    for (const agentId of agents) yield* drawn(agentId, 0);
    const statements: string[] = [];
    const prepare = DatabaseSync.prototype.prepare;

    vi.spyOn(DatabaseSync.prototype, "prepare").mockImplementation(function (
      this: DatabaseSync,
      sql: string,
    ) {
      statements.push(sql);

      return prepare.call(this, sql);
    });

    for (const draft of [1, 2, 3]) {
      for (const agentId of agents) {
        read.serve(agentId, [draftOf(agentId, draft)]);
        read.edit(agentId, 1);
        yield* drawn(agentId, draft);
      }
    }

    vi.restoreAllMocks();
    assert.deepEqual(statements, []);
    yield* kept.close;
  }),
);

it.effect("older turns paged in while a reply streams stay drawn, and are kept as it settles", () =>
  Effect.gen(function* () {
    const read = transcriptRead();
    read.turn(AGENT, TURN_STATUS.RUNNING);
    read.serve(AGENT, [...rowsOf(1, 150), grown(151)]);
    const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
    const open = yield* kept.drawing(AGENT);
    yield* open.until((rows) => rows.length === 100);

    const release = read.holdPages();
    const paging = yield* Effect.forkChild(olderUntilSettled(kept.turns.older));
    yield* TestClock.adjust("1 second");
    read.edit(AGENT, 151);
    yield* TestClock.adjust("1 second");
    yield* release;
    assert.equal(yield* Fiber.join(paging), OLDER_PAGE.DONE);
    assert.deepEqual(read.pages, ["52", "52", "2", "1"]);
    yield* open.until((rows) => rows.length === 151);

    read.edit(AGENT, 151);
    yield* TestClock.adjust("1 second");
    assert.deepEqual(yield* kept.held, ids(AGENT, 1, 150));

    read.serve(AGENT, [...rowsOf(1, 150), settledAt(151), windowRow(AGENT, 152)]);
    read.edit(AGENT, 151);
    read.turn(AGENT, TURN_STATUS.SETTLED);
    yield* TestClock.adjust("1 second");
    assert.deepEqual(yield* open.until(reaches("agent-a-152")), ids(AGENT, 1, 152));
    assert.deepEqual(yield* kept.held, ids(AGENT, 1, 152));
    yield* open.stop;
    yield* kept.close;
  }),
);

it.effect.each([
  {
    lands: "a draft that lands within a frame of the last draws as the frame ends",
    settles: false,
  },
  { lands: "a turn that settles within a frame of its last draft draws at once", settles: true },
])("$lands", ({ settles }) =>
  Effect.gen(function* () {
    const read = transcriptRead();
    read.turn(AGENT, TURN_STATUS.RUNNING);
    read.serve(AGENT, [draftOf(AGENT, 0)]);
    const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
    let draws: readonly string[] = [];

    const drawing = yield* Effect.forkChild(
      kept.turns.drawn(
        OWN,
        (rows) => {
          draws = [...draws, JSON.stringify(rows)];
        },
        200,
      ),
    );

    const until = (done: Effect.Effect<boolean>) =>
      Effect.gen(function* () {
        while (!(yield* done)) yield* Effect.promise(() => new Promise(setImmediate));
      });

    const redrew = Effect.sync(() => draws.some((rows) => rows.includes("draft-1")));

    const freshlyDrawn = Effect.gen(function* () {
      const first = yield* Deferred.make<string>();

      return yield* Effect.raceFirst(
        Deferred.await(first),
        Effect.andThen(
          kept.turns.drawn(OWN, (rows) =>
            Deferred.doneUnsafe(first, Effect.succeed(JSON.stringify(rows))),
          ),
          Effect.never,
        ),
      );
    });

    yield* until(Effect.sync(() => draws.some((rows) => rows.includes("draft-0"))));

    if (settles) {
      const settled = { turnStatus: TURN_STATUS.SETTLED, finishedAt: 1 };
      read.serve(AGENT, [{ ...draftOf(AGENT, 1), ...settled }]);
      read.edit(AGENT, 1);
      read.turn(AGENT, TURN_STATUS.SETTLED);
      yield* until(redrew);
    } else {
      read.serve(AGENT, [draftOf(AGENT, 1)]);
      read.edit(AGENT, 1);
      yield* until(Effect.map(freshlyDrawn, (rows) => rows.includes("draft-1")));
      yield* TestClock.adjust("15 millis");
      assert.equal(yield* redrew, false);
      yield* TestClock.adjust("1 millis");
      assert.equal(yield* redrew, true);
    }

    yield* Fiber.interrupt(drawing);
    yield* kept.close;
  }),
);

it.effect("a turns part read back in another order keeps a growing row in memory", () =>
  Effect.gen(function* () {
    const read = transcriptRead();
    read.turn(AGENT, TURN_STATUS.SETTLED, TURN_STATUS.RUNNING);
    read.serve(AGENT, [...rowsOf(1, 2), grown(3)]);
    const kept = yield* opened(join(yield* folder, "pool.sqlite"), read);
    const open = yield* kept.drawing(AGENT);
    yield* open.until(reaches("agent-a-3"));

    read.serve(AGENT, [...rowsOf(1, 2), grown(3), grown(4)]);
    read.turn(AGENT, TURN_STATUS.RUNNING, TURN_STATUS.SETTLED);
    yield* TestClock.adjust("1 second");
    yield* open.until(reaches("agent-a-4"));
    assert.deepEqual(yield* kept.held, ids(AGENT, 1, 2));
    yield* open.stop;
    yield* kept.close;
  }),
);

const REPLY = "0d3ff2a5-4a4b-4c54-9f5e-2f6f4a1f9b11";

const said = (text: string, hidden = false) => ({ text, hidden });

const shownOf = (...texts: readonly string[]) => texts.map((text) => ({ type: "text", text }));

it.effect.each([
  { service: "one that reads the held reply", reads: true },
  { service: "one that ignores it", reads: false },
])(
  "a reply is kept whole as it grows, loses a part, and has a call hidden and shown again, over $service",
  ({ reads }) =>
    Effect.gen(function* () {
      const file = join(yield* folder, "pool.sqlite");
      const read = transcriptRead();

      if (!reads) read.ignoreHeld();
      read.serve(AGENT, [{ ...windowRow(AGENT, 1), id: REPLY }]);

      const device = Effect.gen(function* () {
        const { turns, close } = yield* opened(file, read);
        let shown: readonly PooledTurn[] = [];

        const drawing = yield* Effect.forkChild(
          turns.drawn(
            OWN,
            (rows) => {
              shown = rows;
            },
            200,
          ),
        );

        const parts = Effect.gen(function* () {
          yield* TestClock.adjust("2 seconds");

          while (shown.length === 0) yield* Effect.promise(() => new Promise(setImmediate));

          return shown.flatMap(({ parts }) => parts);
        });

        return { parts, close: Effect.andThen(Fiber.interrupt(drawing), close) };
      });

      const [a, b, c, d] = [said("One."), said("Two."), said("Three."), said("Four.")];
      read.say(AGENT, REPLY, [a, b, c]);
      const first = yield* device;
      assert.deepEqual(yield* first.parts, shownOf("One.", "Two.", "Three."));

      const steps = [
        { parts: [a, b, c, d], sent: ["Four."] },
        { parts: [a, said("Changed."), c, d], sent: ["Changed."] },
        { parts: [a, said("Gone.", true), c, d], sent: ["Three.", "Four."] },
        { parts: [a, b, c, d], sent: ["One.", "Two.", "Three.", "Four."] },
        { parts: [a, b, c], sent: [] },
        { parts: [a, b, c, said("Last.")], sent: ["Last."] },
      ];

      for (const { parts, sent } of steps) {
        const texts = parts.flatMap(({ text, hidden }) => (hidden ? [] : [text]));
        read.say(AGENT, REPLY, parts);
        assert.deepEqual(yield* first.parts, shownOf(...texts));
        assert.deepEqual(read.sent.at(-1), reads ? sent : texts);
      }

      yield* first.close;
      const missed = [a, b, said("While away."), said("Last.")];
      read.say(AGENT, REPLY, missed);
      const relaunched = yield* device;
      assert.deepEqual(yield* relaunched.parts, shownOf("One.", "Two.", "While away.", "Last."));
      assert.equal(read.sent.at(-1)?.length, 4);
      yield* relaunched.close;
    }),
);
