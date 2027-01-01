import { describe, expect, it } from "vitest";
import { AGENT_PAYER } from "./agent-wire.js";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeySummary,
  type SubscriptionKeySummary,
} from "./provider-key-wire.js";
import {
  keysBeside,
  nextPayer,
  outOfRoomWords,
  planRings,
  providerOutOfRoomWords,
  providerUsage,
} from "./provider-room-model.js";
import { dueText } from "./time-format.js";

const NOW = Date.UTC(2026, 11, 1, 12);
const SOON = NOW + 3_600_000;
const LATER = NOW + 7_200_000;

const { ANTHROPIC, GOOGLE, OPENAI } = PROVIDER_KEY_PROVIDER;

function plan(id: string, change: Partial<SubscriptionKeySummary> = {}): SubscriptionKeySummary {
  return {
    id,
    provider: ANTHROPIC,
    kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
    hint: "",
    position: 0,
    addedAt: 0,
    statusAt: 0,
    status: PROVIDER_KEY_STATUS.VERIFIED,
    ...change,
  };
}

function key(change: Partial<ProviderKeySummary> = {}): ProviderKeySummary {
  return {
    id: "key",
    provider: ANTHROPIC,
    hint: "",
    position: 9,
    addedAt: 0,
    statusAt: 0,
    status: PROVIDER_KEY_STATUS.VERIFIED,
    ...change,
  };
}

const used = (usedPercent: number, resetsAt: number) => ({
  usageWindows: [{ usedPercent, windowMins: 300, resetsAt }],
});

const FULL_LATER = plan("full-later", used(100, LATER));
const FULL_SOON = plan("full-soon", { ...used(100, SOON), position: 1 });
const CAPPED = plan("capped", { ...used(85, SOON), position: 2, stopAtPercent: 80 });
const ROOMY = plan("roomy", { ...used(40, SOON), position: 3, stopAtPercent: 80 });
const SIGNED_OUT = plan("signed-out", { status: PROVIDER_KEY_STATUS.INVALID });

describe("outOfRoomWords", () => {
  it("says a full plan is at its limit, a capped one stopped, and nothing of one with room", () => {
    expect(outOfRoomWords(FULL_SOON, NOW)).toBe(`At its limit, back at ${dueText(SOON, NOW)}`);
    expect(outOfRoomWords(CAPPED, NOW)).toBe(`Stopped at 80%, back at ${dueText(SOON, NOW)}`);
    expect(outOfRoomWords(ROOMY, NOW)).toBeUndefined();
    expect(outOfRoomWords(FULL_SOON, SOON + 1)).toBeUndefined();
  });
});

describe("providerOutOfRoomWords", () => {
  const words = (
    subscriptions: readonly SubscriptionKeySummary[],
    keys: readonly ProviderKeySummary[] = [],
    workspaceKeys: readonly ProviderKeySummary[] = [],
  ) => providerOutOfRoomWords({ keys, subscriptions, workspaceKeys }, ANTHROPIC, NOW);

  it("says a limit before a cap, on one line", () => {
    expect(words([FULL_LATER, SIGNED_OUT])).toBe("At its limit");
    expect(words([FULL_LATER, CAPPED])).toBe("At its limit");
    expect(words([CAPPED])).toBe("At its cap");
  });

  it("says nothing while a plan or a key has room, or where nothing is connected", () => {
    expect(words([FULL_LATER, ROOMY])).toBeUndefined();
    expect(words([FULL_LATER], [key()])).toBeUndefined();
    expect(words([FULL_LATER], [], [key()])).toBeUndefined();
    expect(words([SIGNED_OUT])).toBeUndefined();
    expect(words([])).toBeUndefined();
  });
});

describe("nextPayer", () => {
  it("takes the first with room in order, plans and keys alike", () => {
    const answer = { keys: [key()], subscriptions: [ROOMY, FULL_LATER] };

    expect(nextPayer(answer, ANTHROPIC, NOW)).toEqual({
      payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
      plan: ROOMY,
      workspace: false,
    });
    expect(nextPayer({ ...answer, keys: [key({ position: 0 })] }, ANTHROPIC, NOW)).toMatchObject({
      payer: AGENT_PAYER.API_KEY,
      plan: undefined,
    });
  });

  it("falls to a workspace key, and to the plan back soonest where none has room", () => {
    const subscriptions = [FULL_LATER, FULL_SOON];
    const shared = key({ id: "shared" });

    expect(
      nextPayer({ keys: [], subscriptions, workspaceKeys: [shared] }, ANTHROPIC, NOW),
    ).toMatchObject({ payer: AGENT_PAYER.API_KEY, workspace: true });
    expect(nextPayer({ keys: [], subscriptions }, ANTHROPIC, NOW)?.plan).toBe(FULL_SOON);
    expect(nextPayer({ keys: [], subscriptions }, OPENAI, NOW)).toBeUndefined();
  });

  it("falls to a key out of quota before a plan out of room, as cloud turns do", () => {
    const spent = key({ status: PROVIDER_KEY_STATUS.QUOTA_EXCEEDED });

    expect(nextPayer({ keys: [spent], subscriptions: [FULL_SOON] }, ANTHROPIC, NOW)?.payer).toBe(
      AGENT_PAYER.API_KEY,
    );
    expect(nextPayer({ keys: [spent], subscriptions: [ROOMY] }, ANTHROPIC, NOW)?.plan).toBe(ROOMY);
    expect(providerOutOfRoomWords({ keys: [spent] }, ANTHROPIC, NOW)).toBe("At its limit");
  });
});

describe("keysBeside", () => {
  it("shows no usage for a provider the machine's own sign-in pays, and keeps the rest", () => {
    const answer = keysBeside(
      {
        keys: [key({ provider: OPENAI })],
        subscriptions: [FULL_SOON],
        workspaceKeys: [key({ id: "shared" })],
      },
      [ANTHROPIC],
    );

    expect(providerUsage(answer, ANTHROPIC, NOW)).toBeUndefined();
    expect(providerOutOfRoomWords(answer, ANTHROPIC, NOW)).toBeUndefined();
    expect(providerUsage(answer, OPENAI, NOW)?.words).toBe("API key");
  });
});

describe("providerUsage", () => {
  const usage = (
    subscriptions: readonly SubscriptionKeySummary[],
    keys: readonly ProviderKeySummary[] = [],
  ) => providerUsage({ keys, subscriptions }, ANTHROPIC, NOW);

  it("shows the fullest window of the plan that pays next", () => {
    const usageWindows = [
      { usedPercent: 38, windowMins: 300, resetsAt: SOON },
      { usedPercent: 61, windowMins: 10_080, resetsAt: LATER },
      { usedPercent: 99, windowMins: 10_080, resetsAt: LATER, model: "Opus" },
    ];

    expect(usage([FULL_SOON, plan("weekly", { usageWindows, position: 2 })])).toEqual({
      words: "61%",
      usedPercent: 61,
      attention: false,
    });
  });

  it("warns close to a cap or a limit", () => {
    expect(usage([plan("near", used(90, SOON))])?.attention).toBe(true);
    expect(usage([plan("under", used(89, SOON))])?.attention).toBe(false);
    expect(usage([plan("cap", { ...used(70, SOON), stopAtPercent: 80 })])?.attention).toBe(true);
  });

  it("counts down to the soonest room once nothing has any", () => {
    expect(usage([FULL_LATER, FULL_SOON])).toEqual({
      words: "At limit · 1h",
      usedPercent: 100,
      attention: true,
    });
    expect(usage([CAPPED])).toEqual({ words: "At cap · 1h", usedPercent: 85, attention: true });
  });

  it("reads a window past its reset as empty", () => {
    expect(usage([plan("reset", used(100, NOW - 1))])).toEqual({
      words: "0%",
      usedPercent: 0,
      attention: false,
    });
  });

  it("says a plan with no reading yet is connected", () => {
    expect(usage([plan("new", { usageWindows: [] })])).toEqual({
      words: "Connected",
      usedPercent: undefined,
      attention: false,
    });
  });

  it("names a key without a percentage, and nothing where nothing pays", () => {
    expect(usage([FULL_SOON], [key()])).toEqual({
      words: "API key",
      usedPercent: undefined,
      attention: false,
    });
    expect(usage([SIGNED_OUT])).toBeUndefined();
  });
});

describe("planRings", () => {
  const rings = (...subscriptions: readonly SubscriptionKeySummary[]) =>
    planRings({ subscriptions }, NOW);

  it("draws one ring a provider, in the providers' order, at its fullest window", () => {
    const codex = plan("codex", {
      provider: OPENAI,
      kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
      usageWindows: [
        { usedPercent: 38, windowMins: 300, resetsAt: SOON },
        { usedPercent: 61, windowMins: 10_080, resetsAt: LATER },
      ],
    });

    const gemini = plan("gemini", {
      provider: GOOGLE,
      kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
      usageWindows: [
        { usedPercent: 12, windowMins: 300, resetsAt: SOON, model: "Gemini" },
        { usedPercent: 99, windowMins: 300, resetsAt: SOON, model: "Claude and GPT" },
      ],
    });

    expect(rings(gemini, codex, ROOMY)).toEqual([
      { provider: ANTHROPIC, usedPercent: 40, full: false },
      { provider: OPENAI, usedPercent: 61, full: false },
      { provider: GOOGLE, usedPercent: 12, full: false },
    ]);
  });

  it("shows the first plan with room, and a full one only where none has any", () => {
    expect(rings(FULL_LATER, CAPPED, ROOMY)).toEqual([
      { provider: ANTHROPIC, usedPercent: 40, full: false },
    ]);
    expect(rings(CAPPED)).toEqual([{ provider: ANTHROPIC, usedPercent: 85, full: true }]);
  });

  it("draws no full ring while a plan with no reading yet has room", () => {
    expect(rings(CAPPED, plan("new", { position: 3 }))).toEqual([]);
  });

  it("leaves out a plan signed out or with no reading yet", () => {
    expect(rings({ ...SIGNED_OUT, ...used(40, SOON) }, plan("new"))).toEqual([]);
  });
});
