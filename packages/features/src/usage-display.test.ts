import { describe, expect, it } from "vitest";
import { MODEL_PROVIDER } from "./models-wire.js";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_STATUS,
  type SubscriptionKeySummary,
} from "./provider-key-wire.js";
import {
  meterPercent,
  meterWords,
  type StoredUsagePreferences,
  USAGE_DISPLAY_MODE,
  usageDisplay,
  usageSidebarLines,
} from "./usage-display.js";

const NOW = Date.parse("2026-12-21T12:00:00Z");

const FIVE_HOURS = 5 * 60;

const WEEK = 7 * 24 * 60;

const CLAUDE: SubscriptionKeySummary = {
  provider: MODEL_PROVIDER.ANTHROPIC,
  kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
  hint: "…41d0",
  addedAt: NOW,
  statusAt: NOW,
  status: PROVIDER_KEY_STATUS.VERIFIED,
  id: "claude",
  position: 0,
  stopAtPercent: 80,
  usageWindows: [
    { usedPercent: 38, windowMins: FIVE_HOURS },
    { usedPercent: 61, windowMins: WEEK },
  ],
};

const FULL_CLAUDE: SubscriptionKeySummary = {
  ...CLAUDE,
  id: "claude-full",
  position: -1,
  usageWindows: [{ usedPercent: 86, windowMins: FIVE_HOURS }],
};

const CHATGPT: SubscriptionKeySummary = {
  ...CLAUDE,
  provider: MODEL_PROVIDER.OPENAI,
  kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
  id: "chatgpt",
};

const GEMINI: SubscriptionKeySummary = {
  ...CLAUDE,
  provider: MODEL_PROVIDER.GOOGLE,
  kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
  id: "gemini",
  usageWindows: [
    { usedPercent: 5, windowMins: FIVE_HOURS, model: "Other models" },
    { usedPercent: 12, windowMins: FIVE_HOURS, model: "Gemini models" },
  ],
};

const SUBSCRIPTIONS = [GEMINI, CHATGPT, CLAUDE, FULL_CLAUDE];

const shown = (stored: StoredUsagePreferences) =>
  usageDisplay({ subscriptions: SUBSCRIPTIONS }, stored, NOW);

const pinned = (stored: StoredUsagePreferences) =>
  shown(stored).windows.flatMap((window) => (window.pinned ? [window.id] : []));

describe("usageDisplay", () => {
  it("shows used percentages in the sidebar for an account that chose nothing", () => {
    expect(shown({})).toMatchObject({ inSidebar: true, mode: USAGE_DISPLAY_MODE.USED });
    expect(
      shown({ usageInSidebar: false, usageDisplayMode: USAGE_DISPLAY_MODE.REMAINING }),
    ).toMatchObject({ inSidebar: false, mode: USAGE_DISPLAY_MODE.REMAINING });
  });

  it("pins the 5-hour window of each provider's plan in use until the member pins their own", () => {
    expect(pinned({})).toEqual(["anthropic:300", "openai:300", "google:300:Gemini models"]);
    expect(pinned({ pinnedUsageWindows: "[]" })).toEqual([]);
    expect(
      pinned({ pinnedUsageWindows: JSON.stringify(["anthropic:10080", "cursor:300"]) }),
    ).toEqual(["anthropic:10080"]);
  });

  it("reads a window as unused from its reset on, until a new reading comes", () => {
    const rowAt = (now: number) =>
      usageDisplay(
        {
          subscriptions: [
            { ...CLAUDE, usageWindows: [{ usedPercent: 100, windowMins: WEEK, resetsAt: NOW }] },
          ],
        },
        {},
        now,
      ).windows[0]?.row;

    expect(rowAt(NOW - 1)).toMatchObject({ usedPercent: 100, full: true });
    expect(rowAt(NOW)).toMatchObject({ usedPercent: 0, full: false });
  });

  it("puts placed providers first, skips ones it does not know, and keeps the rest in order", () => {
    const { providers, windows } = shown({
      usageProviderOrder: JSON.stringify(["google", "unknown", "google"]),
    });

    expect(providers).toEqual([
      MODEL_PROVIDER.GOOGLE,
      MODEL_PROVIDER.ANTHROPIC,
      MODEL_PROVIDER.OPENAI,
      MODEL_PROVIDER.CURSOR,
    ]);
    expect([...new Set(windows.map((window) => window.planId))]).toEqual([
      "gemini",
      "claude",
      "chatgpt",
    ]);
  });
});

describe("usageSidebarLines", () => {
  const lines = (stored: StoredUsagePreferences) =>
    usageSidebarLines(shown(stored)).map((line) =>
      line.map(({ provider, unit }) => `${provider} ${unit}`),
    );

  const pinning = (...ids: readonly string[]) => ({ pinnedUsageWindows: JSON.stringify(ids) });

  it("stands the default 5-hour pins on one line, and nothing once hidden or unpinned", () => {
    expect(lines({})).toEqual([["anthropic 5h", "openai 5h", "google 5h"]]);
    expect(lines({ usageInSidebar: false })).toEqual([]);
    expect(lines(pinning())).toEqual([]);
  });

  it("gives each provider its own line from the fourth pin, in the member's order", () => {
    const four = pinning("anthropic:300", "anthropic:10080", "openai:300", "openai:10080");

    expect(lines({ ...four, usageProviderOrder: JSON.stringify(["openai"]) })).toEqual([
      ["openai 5h", "openai wk"],
      ["anthropic 5h", "anthropic wk"],
    ]);
  });

  it("names the model of a limit that does not count for the whole plan", () => {
    expect(lines(pinning("google:300:Other models"))).toEqual([["google Other models 5h"]]);
  });
});

describe("meterWords", () => {
  it("reads a percentage and a cap as what is used or what is left, adding up to 100", () => {
    expect(meterWords(38.5, USAGE_DISPLAY_MODE.USED)).toBe("39%");
    expect(meterWords(38.5, USAGE_DISPLAY_MODE.REMAINING)).toBe("61% left");
    expect(meterWords(80, USAGE_DISPLAY_MODE.REMAINING)).toBe("20% left");
    expect(meterPercent(104, USAGE_DISPLAY_MODE.REMAINING)).toBe(0);
  });
});
