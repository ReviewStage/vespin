import { describe, expect, it } from "vitest";
import { MainCollections, MainSleeps, STALL_HELD_BY, stallHeldBy } from "./main-stall.js";

const TICKED_BEFORE_SLEEP = 1_000;
const SUSPENDED_AT = 900;
const RESUMED_AT = 900_000;

describe("MainSleeps", () => {
  it.each([
    {
      name: "a stall the Mac slept through, its report handled before main hears it woke",
      stall: { startedAt: TICKED_BEFORE_SLEEP, endedAt: RESUMED_AT + 50 },
      events: ["suspend"],
      slept: true,
    },
    {
      name: "a stall the Mac slept through, its report handled after main hears it woke",
      stall: { startedAt: TICKED_BEFORE_SLEEP, endedAt: RESUMED_AT + 50 },
      events: ["suspend", "resume"],
      slept: true,
    },
    {
      name: "a stall that began after the Mac woke",
      stall: { startedAt: RESUMED_AT + 5_000, endedAt: RESUMED_AT + 7_000 },
      events: ["suspend", "resume"],
      slept: false,
    },
    {
      name: "a stall that ended before the Mac went to sleep, its report handled after it woke",
      stall: { startedAt: SUSPENDED_AT - 3_000, endedAt: SUSPENDED_AT - 1_000 },
      events: ["suspend", "resume"],
      slept: false,
    },
    {
      name: "a stall on a Mac that never slept",
      stall: { startedAt: TICKED_BEFORE_SLEEP, endedAt: TICKED_BEFORE_SLEEP + 2_000 },
      events: [],
      slept: false,
    },
  ])("says whether the Mac slept within $name", ({ stall, events, slept }) => {
    const sleeps = new MainSleeps();

    if (events.includes("suspend")) sleeps.suspended(SUSPENDED_AT);

    if (events.includes("resume")) sleeps.resumed(RESUMED_AT);

    expect(sleeps.sleptWithin(stall)).toBe(slept);
  });
});

describe("stallHeldBy", () => {
  const stall = { startedAt: 10_000, endedAt: 10_400, durationMs: 300 };

  it.each([
    {
      name: "a major collection that began before the stall and held most of it",
      collections: [{ startedAt: 9_900, durationMs: 450, major: true }],
      pauseWaitMs: 240,
      heldBy: STALL_HELD_BY.GC,
    },
    {
      name: "a pause that landed at once, the collections around it outside the stall",
      collections: [
        { startedAt: 9_000, durationMs: 900, major: true },
        { startedAt: 10_400, durationMs: 200, major: true },
      ],
      pauseWaitMs: 3,
      heldBy: STALL_HELD_BY.SCRIPT,
    },
    {
      name: "a collection in the tick before the stall was measured from",
      collections: [{ startedAt: 10_000, durationMs: 160, major: true }],
      pauseWaitMs: 3,
      heldBy: STALL_HELD_BY.SCRIPT,
    },
    {
      name: "a pause that waited for the loop to come back into script",
      collections: [{ startedAt: 10_100, durationMs: 20, major: false }],
      pauseWaitMs: 180,
      heldBy: STALL_HELD_BY.NATIVE,
    },
    {
      name: "a pause that never landed within the stall",
      collections: [],
      pauseWaitMs: undefined,
      heldBy: STALL_HELD_BY.UNKNOWN,
    },
  ])("names $name", ({ collections, pauseWaitMs, heldBy }) => {
    const kept = new MainCollections();

    for (const collection of collections) kept.collected(collection);

    expect(stallHeldBy({ ...stall, pauseWaitMs }, kept.within(stall))).toBe(heldBy);
  });
});
