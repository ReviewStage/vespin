import { describe, expect, it } from "vitest";
import { AGENT_PAYER } from "./agent-wire.js";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeySummary,
  type SubscriptionKeySummary,
} from "./provider-key-wire.js";
import { nextPayer, outOfRoomWords, providerOutOfRoomWords } from "./provider-room-model.js";
import { dueText } from "./time-format.js";

const NOW = Date.UTC(2026, 11, 1, 12);
const SOON = NOW + 3_600_000;
const LATER = NOW + 7_200_000;

const { ANTHROPIC, OPENAI } = PROVIDER_KEY_PROVIDER;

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

  it("names the soonest reset once every plan is out", () => {
    const back = `back at ${dueText(SOON, NOW)}`;

    expect(words([FULL_LATER, SIGNED_OUT])).toBe(`At its limit, back at ${dueText(LATER, NOW)}`);
    expect(words([FULL_LATER, FULL_SOON])).toBe(`All at their limits, ${back}`);
    expect(words([FULL_LATER, CAPPED])).toBe(`All at their limits or caps, ${back}`);
    expect(words([CAPPED, { ...CAPPED, id: "other" }])).toBe(`All stopped at their caps, ${back}`);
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
