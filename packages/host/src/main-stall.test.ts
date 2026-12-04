import { describe, expect, it } from "vitest";
import { MainSleeps } from "./main-stall.js";

// Note that these are wall-clock milliseconds, as main's ticks and powerMonitor's events see
// them: main last ticks at 1_000, the Mac sleeps, and main hears it woke at 900_000.
const TICKED_BEFORE_SLEEP = 1_000;
const RESUMED_AT = 900_000;

describe("MainSleeps", () => {
  it.each([
    {
      name: "a stall the Mac slept through, its report handled before main hears it woke",
      startedAt: TICKED_BEFORE_SLEEP,
      events: ["suspend"],
      slept: true,
    },
    {
      name: "a stall the Mac slept through, its report handled after main hears it woke",
      startedAt: TICKED_BEFORE_SLEEP,
      events: ["suspend", "resume"],
      slept: true,
    },
    {
      name: "a stall that began after the Mac woke",
      startedAt: RESUMED_AT + 5_000,
      events: ["suspend", "resume"],
      slept: false,
    },
    {
      name: "a stall on a Mac that never slept",
      startedAt: TICKED_BEFORE_SLEEP,
      events: [],
      slept: false,
    },
  ])("says whether the Mac slept within $name", ({ startedAt, events, slept }) => {
    const sleeps = new MainSleeps();

    if (events.includes("suspend")) sleeps.suspended();

    if (events.includes("resume")) sleeps.resumed(RESUMED_AT);

    expect(sleeps.sleptSince(startedAt)).toBe(slept);
  });
});
