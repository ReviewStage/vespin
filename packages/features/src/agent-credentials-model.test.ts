import { describe, expect, it } from "vitest";
import {
  anyHarnessReady,
  type CredentialProvider,
  credentialsLine,
  HARNESSES_DRAWN,
  keepsPlan,
  keyLineWords,
  PLAN_DISCONNECT_WORDS,
  providerSections,
} from "./agent-credentials-model.js";
import {
  PLAN_NAME,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeyStatus,
} from "./provider-key-wire.js";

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
});
