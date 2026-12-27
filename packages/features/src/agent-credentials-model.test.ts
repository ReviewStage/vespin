import { describe, expect, it } from "vitest";
import { credentialsLine, keyLineWords, planLineWords } from "./agent-credentials-model.js";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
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
