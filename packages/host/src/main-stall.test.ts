import { describe, expect, it } from "vitest";
import { MainSleeps } from "./main-stall.js";

// Note that these are the stall clock's milliseconds: main last ticks at 1_000, hears the Mac is
// going to sleep at 900, and hears it woke at 900_000.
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
