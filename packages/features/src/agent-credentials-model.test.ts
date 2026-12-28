import { describe, expect, it } from "vitest";
import {
  anyHarnessReady,
  type CredentialProvider,
  credentialMoved,
  credentialRenamed,
  credentialsLine,
  credentialsOf,
  HARNESSES_DRAWN,
  keepsPlan,
  keyLineWords,
  PLAN_DISCONNECT_WORDS,
  planLineWords,
  providerSections,
} from "./agent-credentials-model.js";
import {
  PLAN_NAME,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeyStatus,
} from "./provider-key-wire.js";
import { dueText } from "./time-format.js";

const plan = (id: string, addedAt: number, email?: string) => ({
  id,
  addedAt,
  ...(email === undefined ? undefined : { email }),
});

const key = { hint: "…7f2c" };
const endpoint = { hint: "…91ab", baseUrl: "https://gateway.example.com/v1" };

describe("credentialsLine", () => {
  it("names a lone plan, key, or endpoint", () => {
    expect(credentialsLine(PROVIDER_KEY_PROVIDER.ANTHROPIC, [plan("a", 1)], [])).toBe(
      "Claude plan",
    );
    expect(
      credentialsLine(PROVIDER_KEY_PROVIDER.OPENAI, [plan("a", 1, "alex@example.com")], []),
    ).toBe("alex@example.com");
    expect(credentialsLine(PROVIDER_KEY_PROVIDER.ANTHROPIC, [], [key])).toBe("API key · …7f2c");
    expect(credentialsLine(PROVIDER_KEY_PROVIDER.ANTHROPIC, [], [endpoint])).toBe(
      "gateway.example.com",
    );
  });

  it("counts plans, keys, and custom endpoints apart once there are several", () => {
    expect(
      credentialsLine(
        PROVIDER_KEY_PROVIDER.ANTHROPIC,
        [plan("a", 1), plan("b", 2)],
        [key, endpoint, endpoint],
      ),
    ).toBe("2 Claude plans · API key · 2 custom endpoints");
  });
});

describe("keyLineWords", () => {
  it("says a Grok Build key on the free plan needs a paid Grok Build plan, never that it is out of credit", () => {
    expect(
      keyLineWords(
        PROVIDER_KEY_PROVIDER.CURSOR,
        {
          provider: PROVIDER_KEY_PROVIDER.CURSOR,
          hint: "…mnop",
          addedAt: 0,
          status: PROVIDER_KEY_STATUS.INELIGIBLE,
          statusAt: 0,
        },
        0,
      ),
    ).toBe("Paid Grok Build plan required");
  });
});

describe("PLAN_DISCONNECT_WORDS", () => {
  it("names the provider's own plan when its disconnect fails", () => {
    for (const provider of HARNESSES_DRAWN.filter(keepsPlan)) {
      expect(PLAN_DISCONNECT_WORDS[provider].failed).toContain(PLAN_NAME[provider]);
    }
  });
});

describe("anyHarnessReady", () => {
  const only = (provider: CredentialProvider) => ({
    keys: [
      { provider, hint: "…7f2c", addedAt: 0, status: PROVIDER_KEY_STATUS.VERIFIED, statusAt: 0 },
    ],
  });

  it("takes a key for any one provider, and nothing less", () => {
    expect(anyHarnessReady({ keys: [] })).toBe(false);

    for (const provider of Object.values(PROVIDER_KEY_PROVIDER)) {
      expect(anyHarnessReady(only(provider))).toBe(true);
    }
  });
});

describe("providerSections", () => {
  const held = (
    status: ProviderKeyStatus,
    hint: string,
    provider: CredentialProvider = PROVIDER_KEY_PROVIDER.GOOGLE,
  ) => ({
    id: hint,
    provider,
    hint,
    addedAt: 0,
    status,
    statusAt: 0,
  });

  const sections = (...keys: ReturnType<typeof held>[]) => providerSections({ keys }, 0);

  const line = (...keys: ReturnType<typeof held>[]) => sections(...keys)[0]?.rows[0]?.line;

  const works = held(PROVIDER_KEY_STATUS.VERIFIED, "…7f2c");
  const refused = held(PROVIDER_KEY_STATUS.INVALID, "…91ab");

  it("parts the connected providers from the rest, leaving out a section nothing is in", () => {
    const parted = (...keys: ReturnType<typeof held>[]) =>
      sections(...keys).map(({ heading, rows }) => [heading, rows.map((row) => row.provider)]);

    const others = HARNESSES_DRAWN.filter((one) => one !== PROVIDER_KEY_PROVIDER.GOOGLE);

    expect(parted()).toEqual([["Not connected", HARNESSES_DRAWN]]);
    expect(parted(works)).toEqual([
      ["Connected", [PROVIDER_KEY_PROVIDER.GOOGLE]],
      ["Not connected", others],
    ]);
    expect(
      parted(...HARNESSES_DRAWN.map((one) => held(PROVIDER_KEY_STATUS.VERIFIED, "…7f2c", one))),
    ).toEqual([["Connected", HARNESSES_DRAWN]]);
  });

  it("says what is connected, and what is wrong only once nothing works", () => {
    expect(line()).toBeUndefined();
    expect(line(works)).toBe("API key · …7f2c");
    expect(line(works, refused)).toBe("2 API keys");
    expect(line(refused)).toBe("Gemini rejected this key.");
  });

  const NOW = new Date(2026, 11, 27, 18).getTime();
  const EIGHT_FORTY = new Date(2026, 11, 27, 20, 40).getTime();
  const NINE_FIFTY = new Date(2026, 11, 27, 21, 50).getTime();
  const limited = { status: PROVIDER_KEY_STATUS.LIMIT_REACHED };
  const lateLimit = { ...limited, limitResetsAt: NINE_FIFTY };
  const earlyLimit = { ...limited, limitResetsAt: EIGHT_FORTY };
  const rejected = { status: PROVIDER_KEY_STATUS.INVALID };

  const cappedUntil = (stopAtPercent: number, resetsAt: number) => ({
    stopAtPercent,
    usageWindows: [{ usedPercent: 90, windowMins: 300, resetsAt }],
  });

  it.each([
    {
      said: "the earliest reset, though a later one is first",
      plans: [lateLimit, earlyLimit],
      words: `At its limit, back at ${dueText(EIGHT_FORTY, NOW)}`,
    },
    {
      said: "a known reset over an unknown one",
      plans: [limited, lateLimit],
      words: `At its limit, back at ${dueText(NINE_FIFTY, NOW)}`,
    },
    {
      said: "a reset over a rejected plan",
      plans: [rejected, earlyLimit],
      words: `At its limit, back at ${dueText(EIGHT_FORTY, NOW)}`,
    },
    {
      said: "a key's reset over a later plan's",
      plans: [lateLimit],
      keys: [earlyLimit],
      words: `At its limit, back at ${dueText(EIGHT_FORTY, NOW)}`,
    },
    {
      said: "a plan's reset over a key out of credit",
      plans: [lateLimit],
      keys: [limited],
      words: `At its limit, back at ${dueText(NINE_FIFTY, NOW)}`,
    },
    {
      said: "a capped plan back before a limited one",
      plans: [lateLimit, cappedUntil(80, EIGHT_FORTY)],
      words: `Stopped at 80%, back at ${dueText(EIGHT_FORTY, NOW)}`,
    },
    {
      said: "a limited plan's cap where it outlasts the limit",
      plans: [{ ...earlyLimit, ...cappedUntil(80, NINE_FIFTY) }],
      words: `At its limit, back at ${dueText(NINE_FIFTY, NOW)}`,
    },
    {
      said: "a limit with no reset over a rejected plan",
      plans: [rejected, limited],
      words: "At its limit",
    },
    {
      said: "the first problem where no account comes back",
      plans: [rejected, { status: PROVIDER_KEY_STATUS.INELIGIBLE }],
      words: "Token rejected",
    },
    { said: "the accounts while one works", plans: [lateLimit, {}], words: "2 Claude plans" },
    {
      said: "the accounts while one is under its cap",
      plans: [rejected, cappedUntil(95, EIGHT_FORTY)],
      words: "2 Claude plans",
    },
    {
      said: "the accounts once a limit has passed",
      plans: [lateLimit, { ...limited, limitResetsAt: NOW - 1 }],
      words: "2 Claude plans",
    },
    {
      said: "the accounts while a key works",
      plans: [lateLimit],
      keys: [{}],
      words: "Claude plan · API key",
    },
  ])("says $said", ({ plans, keys = [], words }) => {
    const provider = PROVIDER_KEY_PROVIDER.ANTHROPIC;

    const answer = {
      subscriptions: plans.map((plan, position) => ({
        ...held(PROVIDER_KEY_STATUS.VERIFIED, `plan-${String(position)}`),
        provider,
        kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
        position,
        ...plan,
      })),
      keys: keys.map((key, at) => ({
        ...held(PROVIDER_KEY_STATUS.VERIFIED, `key-${String(at)}`),
        provider,
        ...key,
      })),
    };

    expect(providerSections(answer, NOW)[0]?.rows[0]?.line).toBe(words);
  });
});

describe("planLineWords", () => {
  const NOW = Date.UTC(2026, 11, 1, 12);
  const LATER = NOW + 3_600_000;
  const limited = { status: PROVIDER_KEY_STATUS.LIMIT_REACHED };
  const full = [{ usedPercent: 100, windowMins: 300, resetsAt: LATER }];

  it.each([
    { said: "a plan with room", plan: {}, words: undefined },
    {
      said: "a limit with its reset",
      plan: { ...limited, limitResetsAt: LATER },
      words: `At its limit, back at ${dueText(LATER, NOW)}`,
    },
    {
      said: "a limit whose full window alone names the reset",
      plan: { ...limited, usageWindows: full },
      words: `At its limit, back at ${dueText(LATER, NOW)}`,
    },
    { said: "a limit with no reset", plan: limited, words: "At its limit" },
    {
      said: "a limit whose reset has passed",
      plan: { ...limited, limitResetsAt: NOW - 1 },
      words: undefined,
    },
    {
      said: "a plan stopped at its cap",
      plan: { stopAtPercent: 80, usageWindows: full },
      words: `Stopped at 80%, back at ${dueText(LATER, NOW)}`,
    },
    {
      said: "a plan to sign in to again",
      plan: { status: PROVIDER_KEY_STATUS.INVALID, stopAtPercent: 80, usageWindows: full },
      words: "Sign-in expired",
    },
  ])("says $said", ({ plan, words }) => {
    expect(
      planLineWords(
        PROVIDER_KEY_PROVIDER.OPENAI,
        {
          id: "plan",
          provider: PROVIDER_KEY_PROVIDER.OPENAI,
          kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
          hint: "",
          position: 0,
          addedAt: 0,
          status: PROVIDER_KEY_STATUS.VERIFIED,
          statusAt: 0,
          ...plan,
        },
        NOW,
      ),
    ).toBe(words);
  });
});

describe("credentialsOf", () => {
  const at = { status: PROVIDER_KEY_STATUS.VERIFIED, statusAt: 1, addedAt: 1, hint: "…7f2c" };
  const provider = PROVIDER_KEY_PROVIDER.ANTHROPIC;

  const claude = (id: string, position: number) => ({
    ...at,
    provider,
    kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
    id,
    position,
    forAgents: true,
  });

  const credentials = credentialsOf(
    [claude("first", 0), claude("last", 2)],
    [{ ...at, provider, id: "key", position: 1 }],
  );

  it("orders plans and keys together, by place", () => {
    expect(credentials.map(({ id }) => id)).toEqual(["first", "key", "last"]);
  });

  it("asks to move an account among all of them, and nothing where it stays", () => {
    expect(credentialMoved(provider, credentials, 2, 0)).toEqual({
      provider,
      kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
      subscriptionIds: ["last", "first", "key"],
    });
    expect(credentialMoved(provider, credentials, 1, 1)).toBeUndefined();
  });

  it("renames a plan as its plan and a key as a key", () => {
    expect(credentialRenamed(provider, credentials, "last", "Work").kind).toBe(
      PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
    );
    expect(credentialRenamed(provider, credentials, "key", "Work").kind).toBe(
      PROVIDER_KEY_KIND.API_KEY,
    );
  });
});
