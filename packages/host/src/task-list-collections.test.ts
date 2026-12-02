import assert from "node:assert/strict";
import { join } from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { type EntityPool, entityPool, type RowKind } from "@repo/sync";
import { nodeKeptCollections } from "@repo/sync/testing";
import { createLiveQueryCollection } from "@tanstack/db";
import { Deferred, Effect, Exit, Fiber, Scope } from "effect";
import {
  type LiveTaskList,
  TASK_LIST_KEEPING,
  type TaskListKinds,
  taskListCollections,
  taskListKinds,
} from "./task-list-collections.js";
import { agentListRow, planListRow } from "./testing/task-list-rows.js";

const INVITES = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";
const BILLING = "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21";

it.effect(
  "an earlier read of a task outside the list, answered last, draws back no agent a later read of it left out",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const drawings: LiveTaskList[] = [];

        const collections = yield* taskListCollections({
          pool: yield* entityPool(),
          draw: (read) => {
            drawings.push(read);
          },
          txWait: () => undefined,
          readAgain: () => Effect.succeed(undefined),
        });

        // The list holds the billing task alone, so the invites task is read outside it.
        yield* collections.answer({ tasks: [planListRow(BILLING, "Billing")], agents: [] });
        const invites = planListRow(INVITES, "Teammate invitations");
        const kept = { ...agentListRow(INVITES, 1_000), id: "agent-kept" };
        const deleted = { ...agentListRow(INVITES, 2_000), id: "agent-deleted" };

        // Two reads of the task are out at once: the earlier one asked while both agents stood, the later one after one was deleted.
        const earlier = yield* Deferred.make<void>();
        const later = yield* Deferred.make<void>();
        const earlierMark = collections.mark();
        const laterMark = collections.mark();

        const earlierRead = yield* Effect.forkChild(
          Effect.andThen(
            Deferred.await(earlier),
            collections.cold({ tasks: [invites], agents: [kept, deleted] }, earlierMark),
          ),
        );

        const laterRead = yield* Effect.forkChild(
          Effect.andThen(
            Deferred.await(later),
            collections.cold({ tasks: [invites], agents: [kept] }, laterMark),
          ),
        );

        // The later read answers first, then the earlier one.
        yield* Deferred.succeed(later, undefined);
        yield* Fiber.join(laterRead);
        yield* Deferred.succeed(earlier, undefined);
        yield* Fiber.join(earlierRead);

        const agentsDrawn = drawings.at(-1)?.taskAgents.map((agent) => agent.id);

        assert.deepEqual(agentsDrawn, [kept.id]);
      }),
    ),
);

/** Ids of every row `kind`'s collection keeps in `pool`'s database, loaded from it. */
function keptIds<Row extends { readonly id: string }, Change>(
  pool: EntityPool,
  kind: RowKind<Row, Change>,
) {
  return Effect.flatMap(pool.collection(kind), (collection) =>
    Effect.promise(async () => {
      const read = createLiveQueryCollection({
        query: (q) => q.from({ row: collection }).select(({ row }) => ({ id: row.id })),
        startSync: true,
        gcTime: 0,
      });

      try {
        await read.preload();

        return read.toArray.map(({ id }) => id).toSorted();
      } finally {
        await read.cleanup();
      }
    }),
  );
}

/**
 * One launch of the task list over the account's database of collections at
 * `file`, its plans and agents kept there (`TASK_LIST_KEEPING.STORED`), as
 * the iPhone keeps them: `run` handed the list and its pool, and the pool's
 * scope closed before the database is, since its collections' release waits
 * on their writes.
 */
function storedLaunch<Out>(
  file: string,
  run: (
    collections: Effect.Success<ReturnType<typeof taskListCollections>>,
    pool: EntityPool,
    kinds: TaskListKinds,
  ) => Effect.Effect<Out>,
) {
  return Effect.gen(function* () {
    const database = nodeKeptCollections(file);
    const scope = yield* Scope.make();
    const kinds = taskListKinds(TASK_LIST_KEEPING.STORED);

    const out = yield* Effect.scoped(
      Effect.gen(function* () {
        const pool = yield* entityPool({
          mintKey: () => "key",
          replayRefused: Effect.void,
          store: { collections: () => ({ keep: database.keep, scope }) },
        });

        const collections = yield* taskListCollections({
          pool,
          draw: () => undefined,
          txWait: () => undefined,
          readAgain: () => Effect.undefined,
          kinds,
        });

        return yield* run(collections, pool, kinds);
      }),
    );

    yield* Scope.close(scope, Exit.void);
    yield* Effect.promise(() => database.close());

    return out;
  });
}

it.effect(
  "where the account's database keeps the task list, its plans, agents, and sync id outlast the launch",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("task-list-stored-");
      const file = join(root, "collections.sqlite");
      const invites = planListRow(INVITES, "Invites");
      const agent = agentListRow(INVITES, 1_000);

      yield* storedLaunch(file, (collections) =>
        collections.answer(
          { tasks: [invites], agents: [agent] },
          { past: undefined, next: "5", gone: [] },
          undefined,
          { at: "5" },
        ),
      );

      const next = yield* storedLaunch(file, (collections, pool, kinds) =>
        Effect.gen(function* () {
          return {
            kept: collections.stored()?.kept?.at,
            plans: yield* keptIds(pool, kinds.plan),
            agents: yield* keptIds(pool, kinds.agent),
          };
        }),
      );

      assert.deepEqual(next, { kept: "5", plans: [INVITES], agents: [agent.id] });
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect(
  "an answer past the kept sync id that only lets rows go deletes them where the account's database keeps them, though the launch never loaded them",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped("task-list-stored-gone-");
      const file = join(root, "collections.sqlite");
      const invites = planListRow(INVITES, "Invites");
      const agent = agentListRow(INVITES, 1_000);
      const billing = planListRow(BILLING, "Billing");

      yield* storedLaunch(file, (collections) =>
        collections.answer(
          { tasks: [invites, billing], agents: [agent] },
          { past: undefined, next: "5", gone: [] },
          undefined,
          { at: "5" },
        ),
      );

      yield* storedLaunch(file, (collections) =>
        collections.answer(
          { tasks: [], agents: [] },
          { past: "5", next: "6", gone: [INVITES, agent.id] },
          undefined,
          { at: "6" },
        ),
      );

      const left = yield* storedLaunch(file, (_collections, pool, kinds) =>
        Effect.gen(function* () {
          return {
            plans: yield* keptIds(pool, kinds.plan),
            agents: yield* keptIds(pool, kinds.agent),
          };
        }),
      );

      assert.deepEqual(left, { plans: [BILLING], agents: [] });
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);
