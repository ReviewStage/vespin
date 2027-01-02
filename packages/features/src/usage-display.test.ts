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
  USAGE_MOVE,
  usageDisplay,
  usagePinToggled,
  usageProviderMoved,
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

describe("usagePinToggled", () => {
  it("keeps the other default pins on the first change, and pins of plans not shown after it", () => {
    expect(JSON.parse(usagePinToggled(shown({}), undefined, "anthropic:10080"))).toEqual([
      "anthropic:300",
      "openai:300",
      "google:300:Gemini models",
      "anthropic:10080",
    ]);
    expect(JSON.parse(usagePinToggled(shown({}), undefined, "openai:300"))).toEqual([
      "anthropic:300",
      "google:300:Gemini models",
    ]);
    const stored = JSON.stringify(["anthropic:300", "cursor:300"]);
    expect(
      JSON.parse(usagePinToggled(shown({ pinnedUsageWindows: stored }), stored, "anthropic:300")),
    ).toEqual(["cursor:300"]);
  });
});

describe("usageProviderMoved", () => {
  const { ANTHROPIC, CURSOR, GOOGLE, OPENAI } = MODEL_PROVIDER;
  const providers = [ANTHROPIC, OPENAI, CURSOR, GOOGLE];
  const drawn = [ANTHROPIC, OPENAI, GOOGLE];

  it("moves a provider past the next one shown, and nowhere past either end", () => {
    expect(
      JSON.parse(usageProviderMoved({ providers }, drawn, OPENAI, USAGE_MOVE.DOWN) ?? ""),
    ).toEqual([ANTHROPIC, CURSOR, GOOGLE, OPENAI]);
    expect(
      JSON.parse(usageProviderMoved({ providers }, drawn, GOOGLE, USAGE_MOVE.UP) ?? ""),
    ).toEqual([ANTHROPIC, GOOGLE, OPENAI, CURSOR]);
    expect(usageProviderMoved({ providers }, drawn, ANTHROPIC, USAGE_MOVE.UP)).toBeUndefined();
    expect(usageProviderMoved({ providers }, drawn, GOOGLE, USAGE_MOVE.DOWN)).toBeUndefined();
  });

  it("keeps going the same way when moved again from the order it left", () => {
    const once = usageProviderMoved({ providers }, drawn, ANTHROPIC, USAGE_MOVE.DOWN);
    const after = shown({ usageProviderOrder: once });

    expect(JSON.parse(usageProviderMoved(after, drawn, ANTHROPIC, USAGE_MOVE.DOWN) ?? "")).toEqual([
      OPENAI,
      CURSOR,
      GOOGLE,
      ANTHROPIC,
    ]);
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
