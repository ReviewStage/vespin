import { Schema as EffectSchema } from "effect";
import { expect, it } from "vitest";
import { pastedKeyRejectionWords } from "./agent-credentials-model.js";
import {
  apiKeyName,
  normalizePastedSecret,
  PASTED_KEY_REJECTION,
  PROVIDER_KEY_BOUNDS,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  pastedKeyFits,
  pastedKeyHint,
  providerKeySaveRequestSchema,
  validatePastedKey,
} from "./provider-key-wire.js";

const SYNTHETIC_CLAUDE_SETUP_TOKEN = "sk-ant-oat01-fixture-setup-token-0000000000000000wxyz";
const SYNTHETIC_ANTHROPIC_API_KEY = "sk-ant-api03-fixture-api-key-00000000000000000000wxyz";
const SYNTHETIC_OPENAI_API_KEY = "sk-proj-fixture-api-key-00000000000000000000abcd";
const SYNTHETIC_CURSOR_API_KEY = "grok_fixture-api-key-00000000000000000000000mnop";
const SYNTHETIC_LEGACY_CURSOR_API_KEY = "crsr_fixture-api-key-00000000000000000000000mnop";
const SYNTHETIC_GOOGLE_API_KEY = "AIzaFixtureKey00000000001";

const SYNTHETIC_XAI_API_KEY = "xai-fixture-api-key-000000000000000000000000qrst";

const ESC = String.fromCharCode(0x1b);
const BEL = String.fromCharCode(0x07);

it("extracts sk-ant-oat01 setup token from multi-line wrapped terminal output with banner text and ANSI codes", () => {
  const partA = SYNTHETIC_CLAUDE_SETUP_TOKEN.slice(0, 28);
  const partB = SYNTHETIC_CLAUDE_SETUP_TOKEN.slice(28, 44);
  const partC = SYNTHETIC_CLAUDE_SETUP_TOKEN.slice(44);

  const terminalOutput = [
    `${ESC}]0;claude setup-token${BEL}${ESC}[32m✓ Long-lived authentication token created successfully!${ESC}[0m`,
    "",
    "Your OAuth token (valid for 1 year):",
    "",
    `  ${ESC}[1;36m${partA}${ESC}[0m  `,
    `  ${ESC}[1;36m${partB}${ESC}[0m`,
    `${partC}`,
    "",
    "Store this token securely. You won't be able to see it again.",
    "",
    "Use this token by setting: export CLAUDE_CODE_OAUTH_TOKEN=<token>",
  ].join("\r\n");

  expect(normalizePastedSecret(terminalOutput)).toBe(SYNTHETIC_CLAUDE_SETUP_TOKEN);
  expect(pastedKeyFits(terminalOutput)).toBe(true);

  const decoded = EffectSchema.decodeUnknownSync(providerKeySaveRequestSchema)({
    provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
    kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
    key: terminalOutput,
  });

  expect(decoded.key).toBe(SYNTHETIC_CLAUDE_SETUP_TOKEN);
});

it("keeps validation strict for normal keys and truncated setup tokens", () => {
  expect(pastedKeyFits("short-key")).toBe(false);
  expect(pastedKeyFits("a".repeat(PROVIDER_KEY_BOUNDS.MAX_KEY_CHARS + 1))).toBe(false);
  expect(pastedKeyFits("sk-ant-oat01-short")).toBe(false);
  expect(pastedKeyFits("Your OAuth token:\n\nsk-ant-oat01-…\n\nStore this token securely.")).toBe(
    false,
  );
});

it("joins space-separated token-only setup-token pastes and leaves opaque gateway tokens untouched", () => {
  const spaced = `${SYNTHETIC_CLAUDE_SETUP_TOKEN.slice(0, 26)} ${SYNTHETIC_CLAUDE_SETUP_TOKEN.slice(26)}`;

  expect(normalizePastedSecret(spaced)).toBe(SYNTHETIC_CLAUDE_SETUP_TOKEN);

  const gatewayToken = "gw:prefix:sk-ant-oat01-fixture-segment-0000000000:suffix";

  expect(
    validatePastedKey(gatewayToken, {
      provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
      kind: PROVIDER_KEY_KIND.API_KEY,
      throughGateway: true,
    }),
  ).toEqual({ ok: true, key: gatewayToken });

  const decodedGateway = EffectSchema.decodeUnknownSync(providerKeySaveRequestSchema)({
    provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
    kind: PROVIDER_KEY_KIND.API_KEY,
    key: gatewayToken,
    baseUrl: "https://gateway.example.com",
  });

  expect(decodedGateway.key).toBe(gatewayToken);
});

it("classifies too_short, too_long, client_format_check, and wrong_kind mix-ups", () => {
  expect(
    validatePastedKey("short", {
      provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
      kind: PROVIDER_KEY_KIND.API_KEY,
    }),
  ).toEqual({ ok: false, reason: PASTED_KEY_REJECTION.TOO_SHORT });

  expect(
    validatePastedKey("a".repeat(PROVIDER_KEY_BOUNDS.MAX_KEY_CHARS + 1), {
      provider: PROVIDER_KEY_PROVIDER.OPENAI,
      kind: PROVIDER_KEY_KIND.API_KEY,
    }),
  ).toEqual({ ok: false, reason: PASTED_KEY_REJECTION.TOO_LONG });

  expect(
    validatePastedKey("not-a-setup-token-but-long-enough-to-pass-bounds", {
      provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
      kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
    }),
  ).toEqual({ ok: false, reason: PASTED_KEY_REJECTION.CLIENT_FORMAT_CHECK });

  const apiKeyInSetupToken = validatePastedKey(SYNTHETIC_ANTHROPIC_API_KEY, {
    provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
    kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
  });

  expect(apiKeyInSetupToken).toEqual({
    ok: false,
    reason: PASTED_KEY_REJECTION.WRONG_KIND,
    detected: {
      provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
      kind: PROVIDER_KEY_KIND.API_KEY,
    },
  });

  const setupTokenInApiKey = validatePastedKey(SYNTHETIC_CLAUDE_SETUP_TOKEN, {
    provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
    kind: PROVIDER_KEY_KIND.API_KEY,
  });

  expect(setupTokenInApiKey).toEqual({
    ok: false,
    reason: PASTED_KEY_REJECTION.WRONG_KIND,
    detected: {
      provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
      kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
    },
  });

  const openAiInAnthropic = validatePastedKey(SYNTHETIC_OPENAI_API_KEY, {
    provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
    kind: PROVIDER_KEY_KIND.API_KEY,
  });

  expect(openAiInAnthropic).toEqual({
    ok: false,
    reason: PASTED_KEY_REJECTION.WRONG_KIND,
    detected: {
      provider: PROVIDER_KEY_PROVIDER.OPENAI,
      kind: PROVIDER_KEY_KIND.API_KEY,
    },
  });

  const googleInOpenAi = validatePastedKey(SYNTHETIC_GOOGLE_API_KEY, {
    provider: PROVIDER_KEY_PROVIDER.OPENAI,
    kind: PROVIDER_KEY_KIND.API_KEY,
  });

  expect(googleInOpenAi).toEqual({
    ok: false,
    reason: PASTED_KEY_REJECTION.WRONG_KIND,
    detected: {
      provider: PROVIDER_KEY_PROVIDER.GOOGLE,
      kind: PROVIDER_KEY_KIND.API_KEY,
    },
  });

  for (const cursorKey of [SYNTHETIC_CURSOR_API_KEY, SYNTHETIC_LEGACY_CURSOR_API_KEY]) {
    const cursorInSetupToken = validatePastedKey(cursorKey, {
      provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
      kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
    });

    expect(cursorInSetupToken).toEqual({
      ok: false,
      reason: PASTED_KEY_REJECTION.WRONG_KIND,
      detected: {
        provider: PROVIDER_KEY_PROVIDER.CURSOR,
        kind: PROVIDER_KEY_KIND.API_KEY,
      },
    });
  }
});

it("detects an xAI key pasted elsewhere, and points no one at Grok Build", () => {
  const target = { provider: PROVIDER_KEY_PROVIDER.OPENAI, kind: PROVIDER_KEY_KIND.API_KEY };
  const checked = validatePastedKey(SYNTHETIC_XAI_API_KEY, target);

  expect(checked).toEqual({
    ok: false,
    reason: PASTED_KEY_REJECTION.WRONG_KIND,
    detected: { provider: PROVIDER_KEY_PROVIDER.XAI, kind: PROVIDER_KEY_KIND.API_KEY },
  });
  expect(!checked.ok && pastedKeyRejectionWords(target, checked)).toBe(
    "This isn't an OpenAI key. Paste it under the provider it's for.",
  );
  expect(pastedKeyHint(SYNTHETIC_XAI_API_KEY)).toBe("xai-…qrst");
});

it("hints a Cursor key by its prefix and last four characters", () => {
  expect(pastedKeyHint(SYNTHETIC_CURSOR_API_KEY)).toBe("grok_…mnop");
  expect(pastedKeyHint(SYNTHETIC_LEGACY_CURSOR_API_KEY)).toBe("crsr_…mnop");
});

it("gives actionable copy for credential mix-ups", () => {
  expect(
    pastedKeyRejectionWords(
      { provider: PROVIDER_KEY_PROVIDER.ANTHROPIC, kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN },
      {
        reason: PASTED_KEY_REJECTION.WRONG_KIND,
        detected: {
          provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
          kind: PROVIDER_KEY_KIND.API_KEY,
        },
      },
    ),
  ).toMatch(/Anthropic API key.*API key/i);

  expect(
    pastedKeyRejectionWords(
      { provider: PROVIDER_KEY_PROVIDER.ANTHROPIC, kind: PROVIDER_KEY_KIND.API_KEY },
      {
        reason: PASTED_KEY_REJECTION.WRONG_KIND,
        detected: {
          provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
          kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
        },
      },
    ),
  ).toMatch(/Claude setup-token.*Claude plan/i);

  expect(
    pastedKeyRejectionWords(
      { provider: PROVIDER_KEY_PROVIDER.ANTHROPIC, kind: PROVIDER_KEY_KIND.API_KEY },
      {
        reason: PASTED_KEY_REJECTION.WRONG_KIND,
        detected: {
          provider: PROVIDER_KEY_PROVIDER.OPENAI,
          kind: PROVIDER_KEY_KIND.API_KEY,
        },
      },
    ),
  ).toMatch(/OpenAI key.*Codex/i);

  expect(
    pastedKeyRejectionWords(
      { provider: PROVIDER_KEY_PROVIDER.OPENAI, kind: PROVIDER_KEY_KIND.API_KEY },
      {
        reason: PASTED_KEY_REJECTION.WRONG_KIND,
        detected: {
          provider: PROVIDER_KEY_PROVIDER.GOOGLE,
          kind: PROVIDER_KEY_KIND.API_KEY,
        },
      },
    ),
  ).toMatch(/Gemini key.*Gemini/i);
});

it("names an unnamed custom endpoint by its host, port kept, and falls back to the key's hint", () => {
  expect(apiKeyName({ hint: "…1234", baseUrl: "https://litellm.example.com/v1" })).toBe(
    "litellm.example.com",
  );
  expect(apiKeyName({ hint: "…1234", baseUrl: "http://127.0.0.1:8317" })).toBe("127.0.0.1:8317");
  expect(apiKeyName({ hint: "…1234", baseUrl: "https://gateway.example.com:443" })).toBe(
    "gateway.example.com",
  );
  expect(apiKeyName({ hint: "…1234", baseUrl: "not a url" })).toBe("API key · …1234");
  expect(apiKeyName({ hint: "…1234", baseUrl: null })).toBe("API key · …1234");
  expect(
    apiKeyName({ label: "Work proxy", hint: "…1234", baseUrl: "https://litellm.example.com" }),
  ).toBe("Work proxy");
});
