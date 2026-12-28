import { describe, expect, it } from "vitest";
import { MODEL_PROVIDER } from "./models-wire.js";
import { fullestLimitWords, planUsageMeters, usageHeardSince } from "./plan-usage-model.js";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_STATUS,
  type SubscriptionKeySummary,
} from "./provider-key-wire.js";

const NOW = Date.parse("2026-12-21T12:00:00Z");

const PLAN: SubscriptionKeySummary = {
  provider: MODEL_PROVIDER.ANTHROPIC,
  kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
  hint: "…41d0",
  addedAt: NOW,
  statusAt: NOW,
  status: PROVIDER_KEY_STATUS.VERIFIED,
  forAgents: true,
  id: "plan",
  position: 0,
  stopAtPercent: 80,
  usageWindows: [
    { usedPercent: 38, windowMins: 5 * 60 },
    { usedPercent: 86, windowMins: 7 * 24 * 60 },
    { usedPercent: 90, windowMins: 7 * 24 * 60, model: "Opus" },
  ],
};

describe("planUsageMeters", () => {
  it("marks the cap on the windows it stops and says which window is past it", () => {
    const rows = planUsageMeters(PLAN, NOW)?.rows.map(({ label, stopAtPercent, full }) => ({
      label,
      stopAtPercent,
      full,
    }));

    expect(rows).toEqual([
      { label: "5-hour", stopAtPercent: 80, full: false },
      { label: "Weekly", stopAtPercent: 80, full: true },
      { label: "Weekly (Opus)", stopAtPercent: undefined, full: false },
    ]);
  });
});

describe("usageHeardSince", () => {
  it("takes only a reading newer than the plan's last as a refresh", () => {
    const heard = { ...PLAN, usageHeardAt: NOW };

    expect(usageHeardSince({ subscriptions: [heard] }, PLAN)).toBe(true);
    expect(usageHeardSince({ subscriptions: [heard] }, heard)).toBe(false);
    expect(usageHeardSince({ subscriptions: [{ ...heard, id: "other" }] }, PLAN)).toBe(false);
  });
});

describe("fullestLimitWords", () => {
  it("names the window nearest its limit, and says nothing of a plan not yet read", () => {
    expect(fullestLimitWords(PLAN)).toBe("90% of weekly Opus limit");
    expect(fullestLimitWords({ ...PLAN, usageWindows: [{ usedPercent: 12.4 }] })).toBe(
      "12% of limit",
    );
    expect(fullestLimitWords({ ...PLAN, usageWindows: [] })).toBeUndefined();
  });
});
