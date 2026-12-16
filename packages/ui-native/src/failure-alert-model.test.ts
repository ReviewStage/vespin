import { describe, expect, it } from "vitest";
import { createOfflineAlertGate, failureAlertWords } from "./failure-alert-model.js";

describe("failureAlertWords", () => {
  it("strips the trailing retry sentence when the alert has a Try again button", () => {
    expect(failureAlertWords("The task could not be unpinned. Try again.", true)).toBe(
      "The task could not be unpinned.",
    );
  });

  it("keeps the full sentence when no retry button is shown", () => {
    expect(failureAlertWords("The task could not be unpinned. Try again.", false)).toBe(
      "The task could not be unpinned. Try again.",
    );
  });
});

describe("createOfflineAlertGate", () => {
  it("alerts once per offline stretch until reset", () => {
    const gate = createOfflineAlertGate();

    expect(gate.shouldAlert()).toBe(true);
    expect(gate.shouldAlert()).toBe(false);

    gate.reset();

    expect(gate.shouldAlert()).toBe(true);
    expect(gate.shouldAlert()).toBe(false);
  });
});
