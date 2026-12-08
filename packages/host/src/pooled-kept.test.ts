import assert from "node:assert/strict";
import { join } from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import {
  type CollectionsStore,
  entityPool,
  ephemeral,
  type FieldChange,
  fieldKind,
  NOT_KEPT,
  type RowCollection,
  type RowKind,
  rowOf,
} from "@repo/sync";
import { nodeKeptCollections } from "@repo/sync/testing";
import { createLiveQueryCollection, eq } from "@tanstack/db";
import { Effect, Exit, Order, Scope } from "effect";
import { NOT_STORED } from "./held-kept.js";
import { pooledSets, preloadedRows } from "./pooled-kept.js";

interface Note {
  readonly id: string;
  readonly owner: string;
  readonly text: string;
}

const OWNER = "task-a";

const NOTE: RowKind<Note, FieldChange<Note>> = {
  ...fieldKind<Note>((note) => note.id),
  stored: { name: "note", version: 1 },
  indexed: [{ field: (note) => note.owner }],
};

const BY_ID: Order.Order<Note> = Order.mapInput(Order.String, (note: Note) => note.id);

const folder = Effect.provide(temporaryDirectoryScoped("pooled-kept-"), NodeFileSystem.layer);

function note(id: string): Note {
  return { id, owner: OWNER, text: `note ${id}` };
}

function notesOnDisk(collection: RowCollection<Note, string>, owner: string) {
  return Effect.map(
    preloadedRows(() =>
      createLiveQueryCollection({
        query: (q) => q.from({ note: collection }).where(({ note }) => eq(note.owner, owner)),
        startSync: true,
        gcTime: 0,
      }),
    ),
    (found) => found.map((each) => rowOf<Note, object>(each)),
  );
}

function poolOn(file: string) {
  return Effect.gen(function* () {
    const database = nodeKeptCollections(file);
    const scope = yield* Scope.make();
    yield* Scope.addFinalizer(
      scope,
      Effect.promise(() => database.close()),
    );
    const collections: CollectionsStore = { keep: database.keep, scope, heldRows: undefined };

    const pool = yield* Scope.provide(scope)(
      entityPool({
        mintKey: () => "key",
        replayedForMs: Number.POSITIVE_INFINITY,
        replayRefused: Effect.void,
        store: { collections: () => collections },
      }),
    );

    return { pool, close: Scope.close(scope, Exit.void) };
  });
}

it.effect("a keep that a live answer overtook during its lookup keeps the live answer's rows", () =>
  Effect.gen(function* () {
    const directory = yield* folder;
    const { pool, close } = yield* poolOn(join(directory, "collections.sqlite"));
    let latest: readonly Note[] = [note("a")];
    let overtaken = false;

    const live = yield* pool.stand(NOTE, {
      kept: ephemeral(NOT_KEPT.HOLDER),
      redraw: () => Effect.void,
      confirmation: () => undefined,
    });

    const kept = yield* pooledSets<string, Note, FieldChange<Note>, Note>(
      pool,
      {
        kind: NOTE,
        unread: "host.notes.pooledUnread",
        onDisk: (collection, owner) =>
          Effect.andThen(
            overtaken
              ? Effect.void
              : Effect.gen(function* () {
                  overtaken = true;
                  latest = [note("a"), note("b")];
                  yield* live.answer(latest);
                }),
            notesOnDisk(collection, owner),
          ),
        stored: (_owner, line: Note) => line,
        line: (row) => row,
        order: BY_ID,
        latest: () => latest,
      },
      NOT_STORED,
    );

    yield* kept.keep(OWNER, [note("a")]);

    assert.deepEqual(
      (yield* kept.loaded(OWNER))?.map((each) => each.id),
      ["a", "b"],
    );
    yield* close;
  }),
);

it.effect(
  "a keeper between its keeps lets the pool relieve its kind, and loads the set from disk after",
  () =>
    Effect.gen(function* () {
      const directory = yield* folder;
      const { pool, close } = yield* poolOn(join(directory, "collections.sqlite"));

      const kept = yield* pooledSets<string, Note, FieldChange<Note>, Note>(
        pool,
        {
          kind: NOTE,
          unread: "host.notes.pooledUnread",
          onDisk: notesOnDisk,
          stored: (_owner, line: Note) => line,
          line: (row) => row,
          order: BY_ID,
        },
        NOT_STORED,
      );

      yield* kept.keep(OWNER, [note("a"), note("b")]);
      yield* pool.relieve;
      const relieved = pool.standing(NOTE) === undefined;
      const loaded = yield* kept.loaded(OWNER);

      assert.deepEqual([relieved, loaded?.map((each) => each.id)], [true, ["a", "b"]]);
      yield* close;
    }),
);
