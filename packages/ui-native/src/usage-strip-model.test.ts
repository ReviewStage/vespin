import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { USAGE_DISPLAY_MODE, type UsageDisplay } from "@repo/features/usage-display";
import { describe, expect, it } from "vitest";
import { usageStripColumns, usageStripHeard, usageStripMeters } from "./usage-strip-model.js";

const NOW = Date.parse("2026-12-21T12:00:00Z");

const window = {
  id: "anthropic:300",
  provider: MODEL_PROVIDER.ANTHROPIC,
  planId: "claude",
  windowMins: 300,
  pinned: true,
  shortLabel: "5-hour",
  row: { label: "5-hour", usedPercent: 38, resetsAt: NOW + 1 },
};

const DISPLAY: UsageDisplay = {
  inSidebar: true,
  mode: USAGE_DISPLAY_MODE.USED,
  providers: [MODEL_PROVIDER.ANTHROPIC],
  windows: [window, { ...window, id: "anthropic:10080", pinned: false }],
};

describe("usageStripMeters", () => {
  it("draws the pinned windows alone, and none where usage is turned off", () => {
    const meters = usageStripMeters(DISPLAY, NOW);

    expect(meters).toMatchObject([{ id: "anthropic:300", words: "38%", share: 0.38 }]);
    expect(usageStripHeard(meters)).toBe("Claude 5-hour 38%");
    expect(usageStripMeters({ ...DISPLAY, inSidebar: false }, NOW)).toEqual([]);
  });

  it("fills to what is left where the member reads what remains", () => {
    expect(usageStripMeters({ ...DISPLAY, mode: USAGE_DISPLAY_MODE.REMAINING }, NOW)).toMatchObject(
      [{ words: "62% left", share: 0.62 }],
    );
  });

  it("reads a window past its reset as unused", () => {
    expect(usageStripMeters(DISPLAY, NOW + 1)).toMatchObject([{ words: "0%", share: 0 }]);
  });
});

describe("usageStripColumns", () => {
  it("keeps up to three in a row, wraps four as two by two, and stacks large text", () => {
    expect([1, 2, 3, 4, 5, 6].map((count) => usageStripColumns(count, false))).toEqual([
      1, 2, 3, 2, 3, 3,
    ]);
    expect(usageStripColumns(3, true)).toBe(1);
  });
});
