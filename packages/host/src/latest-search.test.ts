import { it } from "@effect/vitest";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { Deferred, Effect, Fiber, FiberSet } from "effect";
import { expect } from "vitest";
import { latestSearch } from "./latest-search.js";

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED };

const heldSearch = Effect.gen(function* () {
  const released = yield* Deferred.make<void>();
  const fibers = yield* FiberSet.make<void>();

  const search = latestSearch(fibers, (query: string) =>
    query === "held" ? Effect.as(Deferred.await(released), { query }) : Effect.succeed({ query }),
  );

  const asked = (query: string) => Effect.forkChild(search.ask(query), { startImmediately: true });

  return { search, asked, released };
});

it.effect("a search let go answers the one out and the one waiting as replaced", () =>
  Effect.gen(function* () {
    const { search, asked, released } = yield* heldSearch;
    const out = yield* asked("held");
    const waiting = yield* asked("waiting");

    yield* search.letGo;
    expect(yield* Fiber.join(waiting)).toEqual({ replaced: true });
    yield* Deferred.succeed(released, undefined);
    expect(yield* Fiber.join(out)).toEqual({ replaced: true });
  }),
);

it.effect("a search ended answers the one out and the one waiting unanswered, and asks again", () =>
  Effect.gen(function* () {
    const { search, asked } = yield* heldSearch;
    const out = yield* asked("held");
    const waiting = yield* asked("waiting");

    yield* search.end;
    expect(yield* Fiber.join(out)).toEqual(UNANSWERED);
    expect(yield* Fiber.join(waiting)).toEqual(UNANSWERED);
    expect(yield* search.ask("next")).toEqual({ query: "next" });
  }),
);
