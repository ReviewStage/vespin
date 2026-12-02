import { assert, it } from "@effect/vitest";
import { FAILURE_FACT, type FailureFacts } from "@repo/features/failure-facts";
import type { AppHostRead } from "./app-state.js";
import { HELD_STANDING, heldRead } from "./held-read.js";

const KEPT_ROWS = ["kept"];
const LIVE_ROWS = ["live"];
const OFFLINE: FailureFacts = { _tag: FAILURE_FACT.HOSTED_UNANSWERED };

it.each<{
  readonly read: AppHostRead<readonly string[]> | undefined;
  readonly standing: string;
  readonly value?: readonly string[];
  readonly cause?: FailureFacts;
}>([
  { read: undefined, standing: HELD_STANDING.NEVER },
  { read: {}, standing: HELD_STANDING.NEVER },
  { read: { failed: true }, standing: HELD_STANDING.NEVER_FAILED },
  {
    read: { failed: true, cause: OFFLINE },
    standing: HELD_STANDING.NEVER_FAILED,
    cause: OFFLINE,
  },
  { read: { rows: KEPT_ROWS, kept: true }, standing: HELD_STANDING.KEPT, value: KEPT_ROWS },
  { read: { rows: LIVE_ROWS }, standing: HELD_STANDING.LIVE, value: LIVE_ROWS },
  { read: { rows: LIVE_ROWS, failed: true }, standing: HELD_STANDING.LIVE, value: LIVE_ROWS },
  { read: { rows: [] }, standing: HELD_STANDING.LIVE, value: [] },
])(
  "a held read $read stands as $standing, and what it holds is never hidden behind a failure",
  ({ read, standing, value, cause }) => {
    const held = heldRead(read);

    assert.equal(held.standing, standing);
    assert.deepEqual("value" in held ? held.value : undefined, value);
    assert.deepEqual("cause" in held ? held.cause : undefined, cause);
  },
);
