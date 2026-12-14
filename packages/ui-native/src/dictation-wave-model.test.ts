import { describe, expect, it } from "vitest";
import {
  combinedDictationWords,
  levelOfPower,
  pushedWave,
  QUIET_WAVE,
} from "./dictation-wave-model.js";

describe("combinedDictationWords", () => {
  it("returns the transcribed text when the draft is empty or whitespace", () => {
    expect(combinedDictationWords("", "Run the invite tests again.")).toBe(
      "Run the invite tests again.",
    );
    expect(combinedDictationWords("   \n ", "Run the invite tests again.")).toBe(
      "Run the invite tests again.",
    );
  });

  it("appends transcribed text to an existing draft with a single space", () => {
    expect(combinedDictationWords("Please check this:", "Run the invite tests again.")).toBe(
      "Please check this: Run the invite tests again.",
    );
    expect(combinedDictationWords("Please check this:   ", "Run the invite tests again.")).toBe(
      "Please check this: Run the invite tests again.",
    );
  });
});

describe("levelOfPower", () => {
  it("returns 0 for missing or non-finite readings", () => {
    expect(levelOfPower(undefined)).toBe(0);
    expect(levelOfPower(Number.NaN)).toBe(0);
    expect(levelOfPower(Number.NEGATIVE_INFINITY)).toBe(0);
  });

  it("clamps loud readings to 1", () => {
    expect(levelOfPower(0)).toBe(1);
    expect(levelOfPower(-40)).toBeGreaterThan(0);
    expect(levelOfPower(-40)).toBeLessThan(1);
  });
});

describe("pushedWave", () => {
  it("shifts in the newest level while preserving bar count", () => {
    const next = pushedWave(QUIET_WAVE, 0.75);

    expect(next.first).toBe(QUIET_WAVE.first + 1);
    expect(next.levels).toHaveLength(QUIET_WAVE.levels.length);
    expect(next.levels.at(-1)).toBe(0.75);
  });
});
