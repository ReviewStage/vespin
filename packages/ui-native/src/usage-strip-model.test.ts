import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  USAGE_DISPLAY_MODE,
  type UsageDisplay,
  type UsageWindow,
} from "@repo/features/usage-display";
import { describe, expect, it } from "vitest";
import {
  usageStripHasBars,
  usageStripHeard,
  usageStripLines,
  usageStripMarkLeads,
} from "./usage-strip-model.js";

const CLAUDE_5H: UsageWindow = {
  id: "anthropic:300",
  provider: MODEL_PROVIDER.ANTHROPIC,
  planId: "claude",
  windowMins: 300,
  pinned: true,
  unit: "5h",
  row: { label: "5-hour", usedPercent: 38 },
};

const CLAUDE_WEEK: UsageWindow = {
  ...CLAUDE_5H,
  id: "anthropic:10080",
  unit: "wk",
  row: { label: "Weekly", usedPercent: 100, full: true },
};

const CODEX_5H: UsageWindow = { ...CLAUDE_5H, id: "openai:300", provider: MODEL_PROVIDER.OPENAI };

const CODEX_WEEK: UsageWindow = {
  ...CLAUDE_WEEK,
  id: "openai:10080",
  provider: MODEL_PROVIDER.OPENAI,
};

const display = (...windows: readonly UsageWindow[]): UsageDisplay => ({
  inSidebar: true,
  mode: USAGE_DISPLAY_MODE.USED,
  providers: [MODEL_PROVIDER.ANTHROPIC, MODEL_PROVIDER.OPENAI],
  windows,
});

const FOUR = usageStripLines(display(CLAUDE_5H, CLAUDE_WEEK, CODEX_5H, CODEX_WEEK));

describe("usageStripLines", () => {
  it("draws short units and speaks the full window names", () => {
    const lines = usageStripLines(display(CLAUDE_5H, CLAUDE_WEEK));

    expect(lines).toMatchObject([
      [
        { words: "38%", unit: "5h", share: 0.38, full: false },
        { words: "100%", unit: "wk", share: 1, full: true },
      ],
    ]);
    expect(usageStripHeard(lines)).toBe("Claude 5-hour 38%, Claude Weekly 100%");
  });

  it("fills to what is left, and says so aloud alone, where the member reads what remains", () => {
    const lines = usageStripLines({
      ...display(CLAUDE_5H),
      mode: USAGE_DISPLAY_MODE.REMAINING,
    });

    expect(lines).toMatchObject([[{ words: "62%", share: 0.62 }]]);
    expect(usageStripHeard(lines)).toBe("Claude 5-hour 62% left");
  });
});

describe("usageStripMarkLeads", () => {
  it("draws one mark a line where each line is one provider's", () => {
    expect(usageStripMarkLeads(FOUR)).toBe(true);
    expect(usageStripMarkLeads(usageStripLines(display(CLAUDE_5H, CODEX_5H)))).toBe(false);
  });
});

describe("usageStripHasBars", () => {
  it("drops the bars for larger text, a fourth pin on one line, and a limit named for a model", () => {
    const three = usageStripLines(display(CLAUDE_5H, CLAUDE_WEEK, CODEX_5H));
    const named = usageStripLines(display({ ...CLAUDE_5H, unit: "Other models 5h" }));

    expect(usageStripHasBars(three, 317, 1)).toBe(true);
    expect(usageStripHasBars(three, 317, 1.35)).toBe(false);
    expect(usageStripHasBars(FOUR, 317, 1.35)).toBe(true);
    expect(usageStripHasBars([FOUR.flat()], 317, 1)).toBe(false);
    expect(usageStripHasBars(named, 317, 1)).toBe(false);
  });
});
