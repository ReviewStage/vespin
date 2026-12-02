import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { FAILURE_FACT } from "@repo/features/failure-facts";
import type { ViewChoiceLiveRow } from "@repo/features/view-choice-live";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { MANAGER_SORT } from "@repo/features/workspace-managers-model";
import { entityPool } from "@repo/sync";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import type { AppViewChoices } from "./app-state.js";
import type { HeldKeptStore } from "./held-kept.js";
import { LIVE_RESTART } from "./live-follow.js";
import { polledLive } from "./testing/polled-live.js";
import { heldViewChoices, viewChoiceWritten } from "./view-choices-follow.js";

/**
 * view-choices-follow.test.ts -- a view choice kept is drawn over the
 * account's held choices the moment it is asked, before the service
 * answers: over the choice standing in its place, and as a choice of its
 * own where none stood there; a read that keeps failing the same way
 * moves the slice once, not at each restart; and the choices an earlier
 * launch answered are drawn, kept, before the service answers. Synthetic
 * ids throughout.
 */

const ACCOUNT = "u-ada";
const STANDING = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const MADE = "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e";
const KEY = VIEW_CHOICE_KEY.MANAGER_SORT;

/** Every step the follow and the pool have to take, taken. */
const settled = Effect.repeat(
  Effect.andThen(
    Effect.yieldNow,
    Effect.promise(() => Promise.resolve()),
  ),
  { times: 40 },
);

/** The workspaces and values the account's choices hold, as the slice last told them. */
const valuesOf = (told: readonly AppViewChoices[]) =>
  (told.at(-1)?.[ACCOUNT]?.rows ?? []).map(({ workspaceId, value }) => ({ workspaceId, value }));

it.effect("a choice kept is drawn at once, over the one standing in its place or as its own", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const pool = yield* entityPool();
      const live = polledLive<"choices">(["choices"]);
      const told: AppViewChoices[] = [];

      const standing: ViewChoiceLiveRow = {
        id: STANDING,
        key: KEY,
        workspaceId: "w-one",
        value: MANAGER_SORT.NAME,
      };

      live.set({ choices: [standing] }, ["41"]);

      const choices = yield* heldViewChoices({
        seal: (_userId, poll, after) => (poll ? live.poll(after) : Effect.succeed(live.first())),
        accountId: () => ACCOUNT,
        gate: () => true,
        pool,
        tell: (held) => void told.push(held),
      });

      yield* Effect.forkChild(choices.hold(ACCOUNT));
      yield* settled;
      assert.deepEqual(valuesOf(told), [{ workspaceId: "w-one", value: MANAGER_SORT.NAME }]);

      // The service never answers, so what is drawn is the writes' alone.
      const written = viewChoiceWritten(() => Effect.never);

      const over = yield* Effect.forkChild(
        pool.write(written, {
          id: STANDING,
          key: KEY,
          workspaceId: "w-one",
          value: MANAGER_SORT.CREATED,
        }),
      );

      const made = yield* Effect.forkChild(
        pool.write(written, {
          id: MADE,
          key: KEY,
          workspaceId: "w-two",
          value: MANAGER_SORT.RECENT_ACTIVITY,
        }),
      );

      yield* settled;
      assert.deepEqual(valuesOf(told), [
        { workspaceId: "w-one", value: MANAGER_SORT.CREATED },
        { workspaceId: "w-two", value: MANAGER_SORT.RECENT_ACTIVITY },
      ]);
      yield* Fiber.interrupt(over);
      yield* Fiber.interrupt(made);
    }),
  ),
);

it.effect(
  "a read that fails again the same way under a trace of its own is told failed once, and anew where it fails otherwise",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const pool = yield* entityPool();
        const told: AppViewChoices[] = [];
        let attempts = 0;
        let status = 404;

        const choices = yield* heldViewChoices({
          // Each attempt fails under a trace of its own, as every call to the service does.
          seal: () =>
            Effect.sync(() => {
              attempts += 1;

              return {
                failure: "unanswered",
                cause: {
                  _tag: FAILURE_FACT.HOSTED_UNANSWERED,
                  status,
                  traceId: `trace-${attempts}`,
                },
              };
            }),
          accountId: () => ACCOUNT,
          gate: () => true,
          pool,
          tell: (held) => void told.push(held),
        });

        yield* Effect.forkChild(choices.hold(ACCOUNT));
        yield* settled;

        for (let restart = 0; restart < 3; restart += 1) {
          yield* TestClock.adjust(LIVE_RESTART);
          yield* settled;
        }

        assert.equal(attempts, 4);
        assert.deepEqual(told, [
          {
            [ACCOUNT]: {
              failed: true,
              cause: { _tag: FAILURE_FACT.HOSTED_UNANSWERED, status: 404, traceId: "trace-1" },
            },
          },
        ]);

        status = 503;
        yield* TestClock.adjust(LIVE_RESTART);
        yield* settled;
        assert.deepEqual(told.at(-1), {
          [ACCOUNT]: {
            failed: true,
            cause: { _tag: FAILURE_FACT.HOSTED_UNANSWERED, status: 503, traceId: "trace-5" },
          },
        });
      }),
    ),
);

it.effect(
  "the choices the service last answered an earlier launch are drawn, kept, before it answers, never a write still out",
  () =>
    Effect.gen(function* () {
      /** The account's local database over `disk`, as one launch leaves it for the next. */
      const storeOver = (disk: Map<string, string>): HeldKeptStore => ({
        loaded: ({ read, key }) => Effect.sync(() => disk.get(`${read}/${key}`)),
        kept: ({ read, key }, json) => Effect.sync(() => void disk.set(`${read}/${key}`, json)),
        forgotten: ({ read, key }) => Effect.sync(() => void disk.delete(`${read}/${key}`)),
      });

      const launch = (
        seal: Parameters<typeof heldViewChoices>[0]["seal"],
        disk: Map<string, string>,
      ) =>
        Effect.gen(function* () {
          const pool = yield* entityPool();
          const told: AppViewChoices[] = [];

          const choices = yield* heldViewChoices({
            seal,
            accountId: () => ACCOUNT,
            gate: () => true,
            pool,
            tell: (slice) => void told.push(slice),
            held: storeOver(disk),
          });

          const hold = yield* Effect.forkChild(
            Effect.scoped(Effect.andThen(choices.hold(ACCOUNT), Effect.never)),
          );

          yield* settled;

          return { told, hold, pool };
        });

      const sorted = (value: string) => ({
        choices: [{ id: STANDING, key: KEY, workspaceId: "w-one", value }],
      });

      const live = polledLive<"choices">(["choices"]);
      live.set(sorted(MANAGER_SORT.NAME), ["41"]);
      const disk = new Map<string, string>();

      // The sort changes on another device while the tabs still hold the choices, one made here stalls unanswered, and the system ends the launch with no release, so what the device kept is what it kept by then.
      const left = yield* Effect.scoped(
        Effect.gen(function* () {
          const first = yield* launch(
            (_userId, poll, after) => (poll ? live.poll(after) : Effect.succeed(live.first())),
            disk,
          );

          live.set(sorted(MANAGER_SORT.CREATED), ["42"]);
          yield* settled;

          const stalled = yield* Effect.forkChild(
            first.pool.write(
              viewChoiceWritten(() => Effect.never),
              { id: STANDING, key: KEY, workspaceId: "w-one", value: MANAGER_SORT.RECENT_ACTIVITY },
            ),
          );

          yield* settled;
          // The answer standing is kept as its stretch of keeping ends, ten seconds on (`heldSlice`).
          yield* TestClock.adjust("10 seconds");
          yield* settled;
          const kept = new Map(disk);
          yield* Fiber.interrupt(stalled);
          yield* Fiber.interrupt(first.hold);

          return kept;
        }),
      );

      // The next launch's service never answers, so what is drawn is what the device kept.
      const next = yield* Effect.scoped(
        Effect.gen(function* () {
          const { told, hold } = yield* launch(() => Effect.never, left);
          yield* Fiber.interrupt(hold);

          return told;
        }),
      );

      assert.deepEqual(valuesOf(next), [{ workspaceId: "w-one", value: MANAGER_SORT.CREATED }]);
      assert.equal(next.at(-1)?.[ACCOUNT]?.kept, true);
    }),
);
