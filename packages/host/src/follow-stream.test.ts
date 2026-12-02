import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { followStream } from "./follow-stream.js";

/**
 * A followed stream over a fake act port: each open hands the next stream
 * the test scripted, and what the follow took is read back. The clock is the
 * test's own.
 */

type Stream = AsyncIteratorObject<string, unknown, unknown>;

/** Lets the follow's promises settle between steps. */
const settle = Effect.repeat(Effect.yieldNow, { times: 20 });

/** A stream that hands each word, then throws as a port that went away does. */
async function* brokenAfter(...words: string[]): AsyncGenerator<string> {
  yield* words;
  throw new Error("port closed");
}

/** A stream that hands each word, then waits for one that never comes. */
async function* heldAfter(...words: string[]): AsyncGenerator<string> {
  yield* words;
  await Promise.withResolvers<never>().promise;
}

/** A port that opens each scripted stream in turn, a rejection where one is `undefined`, and counts its opens. */
function port(...streams: (Stream | undefined)[]) {
  const taken: string[] = [];
  let opens = 0;

  const open = () => {
    const stream = streams[opens];
    opens += 1;

    return stream === undefined
      ? Promise.reject(new Error("port refused"))
      : Promise.resolve(stream);
  };

  return {
    taken,
    opens: () => opens,
    follow: followStream(open, (word: string) => taken.push(word)),
  };
}

it.effect("a stream that breaks is opened again, and the words after it are taken", () =>
  Effect.gen(function* () {
    const fake = port(brokenAfter("a"), heldAfter("b", "c"));
    const fiber = yield* Effect.forkChild(fake.follow);
    yield* settle;
    assert.deepEqual(fake.taken, ["a"]);
    assert.equal(fake.opens(), 1);

    yield* TestClock.adjust("1 second");
    yield* settle;
    assert.deepEqual(fake.taken, ["a", "b", "c"]);
    assert.equal(fake.opens(), 2);
    yield* Fiber.interrupt(fiber);
  }),
);
