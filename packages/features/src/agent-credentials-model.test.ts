import { describe, expect, it } from "vitest";
import { credentialsLine, keyLineWords, stopAtTyped } from "./agent-credentials-model.js";
import { PROVIDER_KEY_PROVIDER, PROVIDER_KEY_STATUS } from "./provider-key-wire.js";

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
  it("says a Cursor key on the free plan needs Cursor Pro, never that it is out of credit", () => {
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
    ).toBe("Cursor Pro is required to run agents. Upgrade your Cursor account.");
  });
});

describe("stopAtTyped", () => {
  it("takes a whole percent from 1 to 100, with or without its sign, and nothing else", () => {
    expect(
      ["75", " 42% ", "100", "1", "0", "101", "7.5", "-3", "", "abc", "50 %"].map(stopAtTyped),
    ).toEqual([
      75,
      42,
      100,
      1,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      50,
    ]);
  });
});
