import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { Deferred, Effect, Fiber, FiberSet } from "effect";

export const SEARCH_REPLACED = { replaced: true } as const;

const SEARCH_UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

type SearchAnswer<Found> = Found | typeof SEARCH_REPLACED | typeof SEARCH_UNANSWERED;

interface Asked<Query, Found> {
  readonly query: Query;
  readonly turn: number;
  readonly answered: Deferred.Deferred<SearchAnswer<Found>>;
}

interface Asks<Query, Found> {
  waiting: Asked<Query, Found> | undefined;
  out: boolean;
  fiber: Fiber.Fiber<void> | undefined;
}

export interface LatestSearch<Query, Found> {
  readonly ask: (query: Query) => Effect.Effect<SearchAnswer<Found>>;
  readonly letGo: Effect.Effect<void>;
  readonly end: Effect.Effect<void>;
}

export function latestSearch<Query, Found>(
  fibers: FiberSet.FiberSet<void>,
  run: (query: Query, isLatest: () => boolean) => Effect.Effect<SearchAnswer<Found>>,
): LatestSearch<Query, Found> {
  const noAsks = (): Asks<Query, Found> => ({ waiting: undefined, out: false, fiber: undefined });
  let turns = 0;
  let asks = noAsks();

  const answerWaiting = (waiting: Asked<Query, Found> | undefined, answer: SearchAnswer<Found>) =>
    waiting === undefined ? Effect.void : Deferred.succeed(waiting.answered, answer);

  const replaceWaiting = (next: Omit<Asked<Query, Found>, "turn"> | undefined) =>
    Effect.suspend(() => {
      const replaced = asks.waiting;
      turns += 1;
      asks.waiting = next === undefined ? undefined : { ...next, turn: turns };

      return answerWaiting(replaced, SEARCH_REPLACED);
    });

  const answerInTurn = Effect.fnUntraced(function* (from: Asks<Query, Found>) {
    for (let next = from.waiting; next !== undefined; next = from.waiting) {
      from.waiting = undefined;
      const { query, turn, answered } = next;
      const isLatest = () => turns === turn;

      const answer = yield* Effect.onInterrupt(run(query, isLatest), () =>
        Deferred.succeed(answered, SEARCH_UNANSWERED),
      );

      yield* Deferred.succeed(answered, isLatest() ? answer : SEARCH_REPLACED);
    }

    from.out = false;
  });

  return {
    letGo: replaceWaiting(undefined),
    ask: Effect.fnUntraced(function* (query) {
      const answered = yield* Deferred.make<SearchAnswer<Found>>();
      yield* replaceWaiting({ query, answered });
      const current = asks;

      if (!current.out) {
        current.out = true;
        current.fiber = yield* FiberSet.run(fibers, answerInTurn(current));
      }

      return yield* Deferred.await(answered);
    }),
    end: Effect.suspend(() => {
      const ended = asks;
      turns += 1;
      asks = noAsks();

      return Effect.andThen(
        answerWaiting(ended.waiting, SEARCH_UNANSWERED),
        ended.fiber === undefined ? Effect.void : Fiber.interrupt(ended.fiber),
      );
    }),
  };
}
