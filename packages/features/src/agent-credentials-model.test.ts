import { describe, expect, it } from "vitest";
import {
  anyHarnessReady,
  CREDENTIAL_WORDS,
  type CredentialProvider,
  connectableOf,
  connectedPlans,
  connectionCopy,
  connectionOrigin,
  copyRefusalWords,
  credentialMoved,
  credentialRenamed,
  credentialsLine,
  credentialsOf,
  HARNESSES_DRAWN,
  iosKeyLineWords,
  iosKeyRejectionWords,
  keepsPlan,
  keyLineWords,
  PLAN_DISCONNECT_WORDS,
  planLineWords,
  providerSections,
  providersWithoutKey,
  workspaceKeyName,
  workspaceKeysCaption,
  workspaceKeysShown,
} from "./agent-credentials-model.js";
import {
  PLAN_NAME,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_REJECTION,
  PROVIDER_KEY_STATUS,
  type ProviderKeyStatus,
} from "./provider-key-wire.js";
import { dueText } from "./time-format.js";
import { WORKSPACE_ROLE } from "./workspace-wire.js";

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

  it("asks for a personal User API key once Grok Build rejects the key, and keeps to the rejection for the rest", () => {
    const rejected = (provider: CredentialProvider) =>
      keyLineWords(
        provider,
        { provider, hint: "…mnop", addedAt: 0, status: PROVIDER_KEY_STATUS.INVALID, statusAt: 0 },
        0,
      );

    expect(rejected(PROVIDER_KEY_PROVIDER.CURSOR)).toBe(
      "Grok Build rejected this key. Replace it with a personal User API key from Grok Build's dashboard.",
    );
    expect(rejected(PROVIDER_KEY_PROVIDER.OPENAI)).toBe("OpenAI rejected this key.");
  });
});

describe("a Google key's billing problems on iOS", () => {
  const google = PROVIDER_KEY_PROVIDER.GOOGLE;
  const sendsToBuy = /set up billing|add credits|AI Studio/iu;

  it("names the problem when a key is refused, and never where to pay", () => {
    for (const rejection of [
      PROVIDER_KEY_REJECTION.NEEDS_BILLING,
      PROVIDER_KEY_REJECTION.OUT_OF_CREDIT,
      PROVIDER_KEY_REJECTION.NEEDS_VERIFICATION,
    ]) {
      expect(iosKeyRejectionWords(google, rejection)).not.toMatch(sendsToBuy);
    }
  });

  it("names the problem on a saved key's line and its provider's row, and never where to pay", () => {
    const freeTier = {
      provider: google,
      hint: "…mnop",
      addedAt: 0,
      status: PROVIDER_KEY_STATUS.INELIGIBLE,
      statusAt: 0,
    };

    const words =
      "This key's Google Cloud project is on the free tier, which can't run this model.";

    const [connected] = providerSections({ keys: [freeTier] }, 0);

    expect(iosKeyLineWords(google, freeTier, 0)).toBe(words);
    expect(connected?.rows).toEqual([{ provider: google, line: words }]);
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

describe("connectedPlans", () => {
  it("lists every provider's working plans in their Settings order, and leaves out a rejected one", () => {
    const claude = {
      provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
      kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
      hint: "…7f2c",
      addedAt: 1,
      statusAt: 1,
      status: PROVIDER_KEY_STATUS.VERIFIED,
    };

    const chatGpt = {
      ...claude,
      provider: PROVIDER_KEY_PROVIDER.OPENAI,
      kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
    };

    const subscriptions = [
      { ...chatGpt, id: "limited", position: 0, status: PROVIDER_KEY_STATUS.LIMIT_REACHED },
      { ...claude, id: "second", position: 1 },
      { ...claude, id: "rejected", position: 2, status: PROVIDER_KEY_STATUS.INVALID },
      { ...claude, id: "first", position: 0 },
    ];

    expect(connectedPlans({ subscriptions }).map(({ id }) => id)).toEqual([
      "first",
      "second",
      "limited",
    ]);
    expect(connectedPlans({})).toEqual([]);
  });
});

describe("workspace API keys", () => {
  const provider = PROVIDER_KEY_PROVIDER.ANTHROPIC;
  const workspace = { id: "acme", name: "Acme", role: WORKSPACE_ROLE.ADMIN, github: null };

  const shared = {
    provider,
    id: "shared",
    hint: "…5c1e",
    addedAt: 1,
    status: PROVIDER_KEY_STATUS.VERIFIED,
    statusAt: 1,
  };

  it("tells a member who manages them, and hides them from a personal workspace without any", () => {
    expect(workspaceKeysCaption(workspace)).toContain("Fallback for coding agents");
    expect(workspaceKeysCaption({ ...workspace, role: WORKSPACE_ROLE.MEMBER })).toBe(
      "Shared with everyone in Acme. Managed by workspace admins.",
    );
    expect(workspaceKeysShown({ ...workspace, personal: true }, [])).toBe(false);
    expect(workspaceKeysShown({ ...workspace, personal: true }, [shared])).toBe(true);
  });

  it("names a key by its provider or its gateway, and offers the providers without one", () => {
    expect(workspaceKeyName(provider, shared)).toBe("Claude");
    expect(
      workspaceKeyName(provider, { ...shared, baseUrl: "https://gateway.example.com/v1" }),
    ).toBe("gateway.example.com");
    expect(providersWithoutKey([shared])).toEqual(
      HARNESSES_DRAWN.filter((one) => one !== provider),
    );
  });
});

describe("connections from other workspaces", () => {
  const shared = {
    provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
    addedAt: 0,
    sources: [
      { workspaceId: "acme", workspaceName: "Acme" },
      { workspaceId: "relay", workspaceName: "Relay" },
    ],
  } as const;

  const connection = {
    ...shared,
    ...endpoint,
    id: "endpoint",
    kind: PROVIDER_KEY_KIND.API_KEY,
  };

  const plan = {
    ...shared,
    id: "plan",
    kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
    hint: "…5e1b",
  };

  it("lists one provider's, each named as it would be once added", () => {
    const answer = { availableConnections: [connection, plan] };

    expect(
      connectableOf(answer, PROVIDER_KEY_PROVIDER.ANTHROPIC).map(({ name, detail }) => [
        name,
        detail,
      ]),
    ).toEqual([
      ["gateway.example.com", "https://gateway.example.com/v1"],
      ["Claude plan", undefined],
    ]);
    expect(connectableOf(answer, PROVIDER_KEY_PROVIDER.OPENAI)).toEqual([]);
    expect(connectionOrigin(connection)).toBe("Acme, Relay");
  });

  it("copies one connection from its first workspace, and says when it did not arrive", () => {
    const copied = connectionCopy(connection, "stage");

    expect(copied).toEqual({
      sourceWorkspaceId: "acme",
      sourceCredentialId: "endpoint",
      workspaceId: "stage",
      providers: [PROVIDER_KEY_PROVIDER.ANTHROPIC],
    });
    expect(
      copyRefusalWords(copied, {
        keys: [],
        connectedFromSource: [PROVIDER_KEY_PROVIDER.ANTHROPIC],
      }),
    ).toBeUndefined();
    expect(copyRefusalWords(copied, { keys: [], connectedFromSource: [] })).toBe(
      CREDENTIAL_WORDS.COPY_PARTIAL,
    );
  });
});
