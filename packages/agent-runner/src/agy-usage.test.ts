import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { describe } from "vitest";
import { readAgyUsage } from "./agy-usage.js";
import { fakeAgy } from "./testing/fake-agy.js";

const PRINTED = readFileSync(new URL("./testing/agy-usage.json", import.meta.url), "utf8");

const READ = [
  { usedPercent: 37.5, windowMins: 300, model: "Gemini", resetsAt: Date.UTC(2026, 11, 10, 2) },
  { usedPercent: 12.5, windowMins: 10_080, model: "Gemini", resetsAt: Date.UTC(2026, 11, 14, 8) },
  { usedPercent: 100, windowMins: 300, model: "Claude/GPT", resetsAt: Date.UTC(2026, 11, 10, 1) },
  { usedPercent: 50, windowMins: 10_080, model: "Claude/GPT", resetsAt: Date.UTC(2026, 11, 14, 8) },
];

const readOn = (usage: string | undefined) =>
  readAgyUsage("agy", { HOME: "/home/fixture" }).pipe(Effect.provide(fakeAgy([], { usage }).layer));

describe("readAgyUsage", () => {
  it.effect(
    "reads each bucket with a fraction and a window it knows, by its group, and skips the rest",
    () =>
      Effect.gen(function* () {
        assert.deepEqual(yield* readOn(PRINTED), READ);
      }),
  );

  it.effect.each([
    {
      said: "its answer after a line of its own",
      usage: `note\n${PRINTED}`,
      read: READ,
    },
    { said: "no group as none", usage: '{"command":{"data":{"groups":[]}}}', read: [] },
    {
      said: "a sign-in error as unreadable",
      usage: "Error: Please sign in to view account usage.",
      read: undefined,
    },
    {
      said: "JSON of another shape as unreadable",
      usage: '{"command":{"data":{"buckets":[]}}}',
      read: undefined,
    },
    { said: "a failed run as unreadable", usage: undefined, read: undefined },
  ])("reads $said", ({ usage, read }) =>
    Effect.gen(function* () {
      assert.deepEqual(yield* readOn(usage), read);
    }),
  );
});
