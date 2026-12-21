import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_STATUS,
  type SubscriptionKeySummary,
} from "@repo/features/provider-key-wire";
import { PROGRESS_TONE } from "@repo/ui";
import { describe, expect, it } from "vitest";
import { planUsageMeters } from "./plan-usage.js";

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
  it("marks the cap on the windows it stops and turns a window past it to attention", () => {
    const rows = planUsageMeters(PLAN, NOW)?.rows.map(({ label, stopAtPercent, tone }) => ({
      label,
      stopAtPercent,
      tone,
    }));

    expect(rows).toEqual([
      { label: "5-hour", stopAtPercent: 80, tone: PROGRESS_TONE.WORKING },
      { label: "Weekly", stopAtPercent: 80, tone: PROGRESS_TONE.ATTENTION },
      { label: "Weekly (Opus)", stopAtPercent: undefined, tone: PROGRESS_TONE.WORKING },
    ]);
  });
});
