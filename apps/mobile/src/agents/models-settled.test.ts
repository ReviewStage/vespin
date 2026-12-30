import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { HELD_STANDING } from "@repo/host/held-read";
import { expect, test } from "vitest";
import { modelsSettled } from "./models-settled.js";

const KEPT = { messages: [], pages: 0 };

test("an agent's models settle once the catalog and its transcript are both read", () => {
  const read = { rows: { ...KEPT, pages: 1 } };

  expect(modelsSettled(HELD_STANDING.NEVER, read)).toBe(false);
  expect(modelsSettled(HELD_STANDING.LIVE, undefined)).toBe(false);
  expect(modelsSettled(HELD_STANDING.LIVE, { rows: KEPT, kept: true })).toBe(false);
  expect(modelsSettled(HELD_STANDING.LIVE, read)).toBe(true);
});

test("a failed read settles, so the picker never waits on it for good", () => {
  const failure = { failure: AGENT_CALL_FAILURE.UNANSWERED };

  expect(modelsSettled(HELD_STANDING.NEVER_FAILED, { failed: true })).toBe(true);
  expect(modelsSettled(HELD_STANDING.LIVE, { rows: { ...KEPT, failure } })).toBe(true);
});
