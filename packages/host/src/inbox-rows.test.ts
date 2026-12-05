import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import { syncedCollection } from "@repo/sync";
import { nodeKeptCollections } from "@repo/sync/testing";
import { createLiveQueryCollection } from "@tanstack/db";
import { Effect, Exit, Scope } from "effect";
import { INBOX_THREAD, type PlacedInboxRow, placedRow } from "./inbox-collections.js";
import { INBOX_REACH, inboxKeptSlices, inboxRowsWhere } from "./inbox-rows.js";
import { ITEM } from "./testing/agents-subject.js";

const NOW = 1_800_000_000_000;

const MINUTE = 60_000;

const DAY = 24 * 60 * MINUTE;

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

it.effect(
  "the kept Inbox is read newest first: its first screen lands before the rest, the list only grows, and it ends holding every kept thread once, one that moved mid-read included",
  () =>
    Effect.gen(function* () {
      const recent = Array.from({ length: 45 }, (_, index) =>
        row(index, { updatedAt: NOW - (index + 1) * MINUTE }),
      );

      const onEdge = row(100, { updatedAt: NOW - DAY });
      const ahead = row(101, { updatedAt: NOW + 5_000 });
      const moving = row(102, { updatedAt: NOW - 400 * DAY });

      const older = [
        row(103, { updatedAt: NOW - 2 * DAY }),
        row(104, { updatedAt: NOW - 30 * DAY }),
        row(105, { updatedAt: NOW - 5 * 365 * DAY }),
        row(106, { updatedAt: 1 }),
      ];

      const firstScreen = [...recent, onEdge, ahead];
      const all = [...firstScreen, moving, ...older];
      const { synced, close } = yield* keptOver(join(yield* folder, "kept.sqlite"), all);
      const slices = inboxKeptSlices(synced.collection, NOW);
      const published: (readonly PlacedInboxRow[])[] = [];

      yield* Effect.promise(
        () =>
          new Promise<void>((done) => {
            slices.watch(() => {
              const rows = slices.rows();

              if (rows === undefined) return;

              if (published.length === 0) {
                synced.patch(new Map([[moving.id, { ...moving, updatedAt: NOW + 10_000 }]]), []);
              }

              published.push(rows);

              if (slices.whole()) done();
            });
          }),
      );

      yield* close;

      assert.deepEqual(ids(published[0] ?? []), ids(firstScreen));

      for (const [at, rows] of published.entries()) {
        assert.ok(rows.length >= (published[at - 1]?.length ?? 0));
      }

      const last = published.at(-1) ?? [];
      assert.deepEqual(ids(last), ids(all));
      assert.equal(last.find(({ id }) => id === moving.id)?.updatedAt, NOW + 10_000);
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
