import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import { entityPool, ephemeral, NOT_KEPT, ROW_GONE, syncedCollection } from "@repo/sync";
import { nodeKeptCollections } from "@repo/sync/testing";
import { createLiveQueryCollection } from "@tanstack/db";
import { Effect, Exit, Scope } from "effect";
import { expect } from "vitest";
import { INBOX_THREAD, type PlacedInboxRow, placedRow } from "./inbox-collections.js";
import {
  INBOX_REACH,
  type InboxReach,
  inboxItemsOfFeed,
  inboxRowsMerged,
  inboxRowsSource,
  inboxRowsWhere,
} from "./inbox-rows.js";
import { heardWords, keptWordsInMemory } from "./kept-words.js";
import { ITEM } from "./testing/agents-subject.js";

const NOW = 1_800_000_000_000;

const DAY = 24 * 60 * 60_000;

const folder = Effect.acquireRelease(
  Effect.sync(() => mkdtempSync(join(tmpdir(), "inbox-rows-"))),
  (path) => Effect.sync(() => rmSync(path, { recursive: true, force: true })),
);

function row(index: number, fields: Partial<InboxItem>): PlacedInboxRow {
  const id = `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;

  return placedRow(
    { ...ITEM, id, key: `thread-${index}`, status: INBOX_STATUS.CLOSED, ...fields },
    null,
  );
}

function kept(file: string) {
  return Effect.gen(function* () {
    const database = nodeKeptCollections(file);
    const scope = yield* Scope.make();
    yield* Scope.addFinalizer(
      scope,
      Effect.promise(() => database.close()),
    );

    const synced = yield* Scope.provide(scope)(
      syncedCollection(
        INBOX_THREAD.key,
        database.keep(INBOX_THREAD.stored ?? { name: "", version: 0 }),
      ),
    );

    return { synced, close: Scope.close(scope, Exit.void) };
  });
}

function keptOver(file: string, rows: readonly PlacedInboxRow[]) {
  return Effect.gen(function* () {
    const first = yield* kept(file);
    first.synced.replace(new Map(rows.map((each) => [each.id, each])));
    yield* first.close;

    return yield* kept(file);
  });
}

const ids = (rows: readonly PlacedInboxRow[]) => rows.map(({ id }) => id).sort();

it.effect("an Inbox kept in no table draws whole at once, and follows each thread that moves", () =>
  Effect.gen(function* () {
    const pool = yield* entityPool({ mintKey: () => "key", replayRefused: Effect.void });
    const [first, second] = [row(1, {}), row(2, {})];
    assert.ok(first !== undefined && second !== undefined);

    const held = yield* pool.stand(INBOX_THREAD, {
      redraw: () => Effect.void,
      confirmation: () => undefined,
      kept: ephemeral(NOT_KEPT.HOLDER),
    });

    yield* held.answer([first]);

    const source = inboxRowsSource(
      pool,
      heardWords(() => keptWordsInMemory()),
      () => undefined,
    );

    const whole = source.whole();
    assert.ok(whole !== undefined);
    whole.watch(() => undefined);
    assert.deepEqual(whole.read(), { rows: [first], whole: true });

    yield* held.answer([second], { gone: [first.id] });
    assert.deepEqual(whole.read(), { rows: [second], whole: true });
    assert.equal(source.whole(), whole);
  }),
);

it.effect(
  "the kept Inbox's attention reads exactly the open, unread, and reminded threads, a past or zero reminder included, and the opened thread beside them",
  () =>
    Effect.gen(function* () {
      const open = row(1, { status: INBOX_STATUS.OPEN });
      const unread = row(2, { unread: true });
      const remindedPast = row(3, { remindAt: NOW - DAY });
      const remindedZero = row(4, { remindAt: 0 });
      const settled = row(5, {});
      const read = row(6, { unread: false });

      const { synced, close } = yield* keptOver(join(yield* folder, "kept.sqlite"), [
        open,
        unread,
        remindedPast,
        remindedZero,
        settled,
        read,
      ]);

      const attended = (reach: Parameters<typeof inboxRowsWhere>[1]) =>
        Effect.promise(async () => {
          const query = createLiveQueryCollection({
            query: (q) =>
              q.from({ item: synced.collection }).where(({ item }) => inboxRowsWhere(item, reach)),
            startSync: true,
            gcTime: 0,
          });

          await query.preload();
          const found = ids(query.toArray);
          await query.cleanup();

          return found;
        });

      const attention = yield* attended({ kind: INBOX_REACH.ATTENTION });
      const opened = yield* attended({ kind: INBOX_REACH.ATTENTION, thread: settled.id });
      yield* close;

      assert.deepEqual(attention, ids([open, unread, remindedPast, remindedZero]));
      assert.deepEqual(opened, ids([open, unread, remindedPast, remindedZero, settled]));
    }),
);

it("reads a stored inbox's threads from its kept rows, since its feed holds none", () => {
  const TASK_ID = "7c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
  const onTask = placedRow({ ...ITEM, title: "Approve the deploy?" }, TASK_ID);
  const onAgent = row(1, { title: "Which name should the app use?" });
  const feed = { rows: { [INBOX_SCOPE_KIND.TASK]: {} }, stored: true as const };

  const items = inboxItemsOfFeed(feed, [onTask, onAgent]);

  expect(items?.[INBOX_SCOPE_KIND.TASK][TASK_ID]?.map((item) => item.title)).toEqual([
    "Approve the deploy?",
  ]);
  expect(items?.agents?.[onAgent.agentId]?.map((item) => item.title)).toEqual([
    "Which name should the app use?",
  ]);
  expect(inboxItemsOfFeed(feed, undefined)).toBeUndefined();
  expect(inboxItemsOfFeed({ rows: feed.rows }, [onTask])).toBe(feed.rows);
});

it("a write still on its way draws over the kept rows of the reach it stands in, and takes its thread out of one it left", () => {
  const kept = [row(1, { status: INBOX_STATUS.OPEN }), row(2, { unread: true })];
  const [answered, untouched] = kept;
  assert.ok(answered !== undefined && untouched !== undefined);

  const settled: PlacedInboxRow = { ...answered, status: INBOX_STATUS.CLOSED };
  const posted = row(3, { status: INBOX_STATUS.OPEN });

  const pending = new Map<string, PlacedInboxRow | typeof ROW_GONE>([
    [settled.id, settled],
    [posted.id, posted],
    [untouched.id, ROW_GONE],
  ]);

  const drawn = (reach: InboxReach) => inboxRowsMerged(kept, pending, reach);

  assert.equal(inboxRowsMerged(kept, new Map(), { kind: INBOX_REACH.WHOLE }), kept);
  assert.deepEqual(drawn({ kind: INBOX_REACH.WHOLE }), [settled, posted]);
  assert.deepEqual(drawn({ kind: INBOX_REACH.ATTENTION }), [posted]);
  assert.deepEqual(drawn({ kind: INBOX_REACH.ATTENTION, thread: settled.id }), [settled, posted]);
  assert.deepEqual(drawn({ kind: INBOX_REACH.THREAD, thread: posted.id }), [posted]);
  assert.deepEqual(drawn({ kind: INBOX_REACH.AGENT, agentId: "another" }), []);
});
