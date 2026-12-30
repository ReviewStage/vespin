import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { expect, test } from "vitest";
import { modelsSettled } from "./models-settled.js";

const CATALOG = { rows: { models: [] } };

const KEPT = { messages: [], pages: 0 };

test("an agent's models settle once the catalog and its transcript are both read", () => {
  const read = { rows: { ...KEPT, pages: 1 } };

  expect(modelsSettled(undefined, read)).toBe(false);
  expect(modelsSettled({}, read)).toBe(false);
  expect(modelsSettled(CATALOG, undefined)).toBe(false);
  expect(modelsSettled(CATALOG, { rows: KEPT, kept: true })).toBe(false);
  expect(modelsSettled(CATALOG, read)).toBe(true);
});

test("a failed read settles, so the picker never waits on it for good", () => {
  const failure = { failure: AGENT_CALL_FAILURE.UNANSWERED };

  expect(modelsSettled({ failed: true }, { failed: true })).toBe(true);
  expect(modelsSettled(CATALOG, { rows: { ...KEPT, failure } })).toBe(true);
});
