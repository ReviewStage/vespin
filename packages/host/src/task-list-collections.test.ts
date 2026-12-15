import { it } from "@effect/vitest";
import { type EntityPool, entityPool } from "@repo/sync";
import { Effect, Exit } from "effect";
import { expect } from "vitest";
import { AGENT, taskListCollections } from "./task-list-collections.js";

const AGENT_KINDS: ReadonlySet<unknown> = new Set([AGENT]);

const redrawnAsStood = (pool: EntityPool): EntityPool => ({
  ...pool,
  stand: (kind, read) =>
    Effect.andThen(
      read.redraw(AGENT_KINDS.has(kind) ? ["agent-1"] : ["task-1"]),
      pool.stand(kind, read),
    ),
});

it.effect("a redraw that lands while the task list's reads stand draws without failing", () =>
  Effect.gen(function* () {
    const pool = yield* entityPool({
      mintKey: () => "key",
      replayRefused: Effect.void,
    });

    const stood = yield* Effect.exit(
      taskListCollections({
        pool: redrawnAsStood(pool),
        draw: () => undefined,
        txWait: () => undefined,
        readAgain: () => Effect.succeed(undefined),
      }),
    );

    expect(Exit.isSuccess(stood)).toBe(true);
  }).pipe(Effect.scoped),
);
