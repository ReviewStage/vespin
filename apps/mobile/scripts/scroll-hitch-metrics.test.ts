import { describe, expect, it } from "vitest";
import { readScrollHitchRun } from "./scroll-hitch-metrics.js";

const duration = {
  identifier: "com.apple.dt.XCTMetric_OSSignpost-Scroll_DraggingAndDeceleration.duration",
  unitOfMeasurement: "s",
  measurements: [2.5],
};

const hitch = {
  identifier: "com.apple.dt.XCTMetric_OSSignpost-Scroll_DraggingAndDeceleration.hitchTimeRatio",
  unitOfMeasurement: "ms/s",
  measurements: [12.125],
};

function exported(...metrics: readonly (typeof duration)[]) {
  return [
    { testIdentifier: "ScrollHitchTests/testTasksScrollHitchRate()", testRuns: [{ metrics }] },
  ];
}

describe("XCTest scroll hitch metrics", () => {
  it("preserves the exact hitch ratio and uses the scroll duration", () => {
    expect(readScrollHitchRun(exported(duration, hitch))).toEqual({
      hitchRateMsPerSec: 12.125,
      scrollDurationSeconds: 2.5,
    });
  });

  it("accepts an explicitly measured ratio of zero", () => {
    expect(readScrollHitchRun(exported(duration, { ...hitch, measurements: [0] }))).toEqual({
      hitchRateMsPerSec: 0,
      scrollDurationSeconds: 2.5,
    });
  });

  it("does not treat a duration-only simulator export as zero hitches", () => {
    expect(() => readScrollHitchRun(exported(duration))).toThrow("no hitch time ratio");
  });

  it("rejects a missing scroll signpost", () => {
    expect(() => readScrollHitchRun([])).toThrow("positive scroll signpost duration");
  });

  it("rejects invalid hitch ratios", () => {
    expect(() => readScrollHitchRun(exported(duration, { ...hitch, measurements: [-1] }))).toThrow(
      "finite, nonnegative",
    );
  });
});
