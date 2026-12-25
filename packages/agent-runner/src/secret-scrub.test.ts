import { describe, expect, it } from "vitest";
import { redactedJson, redactedText } from "./secret-scrub.js";

const run = (length: number) => "aB3dE5gH".repeat(Math.ceil(length / 8)).slice(0, length);

const openAiKey = (prefix: string, half: number) => `${prefix}${run(half)}T3BlbkFJ${run(half)}`;

const pem = (label: string, newline = "\n") =>
  [`-----BEGIN ${label}-----`, run(64), run(64), `-----END ${label}-----`].join(newline);

const GITHUB_TOKEN = `ghp_${run(36)}`;
const AWS_KEY_ID = `AKIA${"Q7".repeat(8)}`;

describe("credentials no launch named", () => {
  it.each([
    ["an Anthropic API key", `sk-ant-api03-${run(93)}AA`],
    ["an Anthropic admin key", `sk-ant-admin01-${run(93)}AA`],
    ["an OpenAI project key", openAiKey("sk-proj-", 74)],
    ["an OpenAI service account key", openAiKey("sk-svcacct-", 58)],
    ["an OpenAI admin key", openAiKey("sk-admin-", 58)],
    ["a legacy OpenAI key", openAiKey("sk-", 20)],
    ["a GitHub personal token", GITHUB_TOKEN],
    ["a GitHub OAuth token", `gho_${run(36)}`],
    ["a GitHub user token", `ghu_${run(36)}`],
    ["a GitHub installation token", `ghs_${run(36)}`],
    [
      "a stateless GitHub installation token",
      `ghs_12345_eyJ${run(40)}.eyJ${run(200)}.${run(40)}-_${run(40)}`,
    ],
    ["a GitHub refresh token", `ghr_${run(76)}`],
    ["a fine-grained GitHub token", `github_pat_${run(22)}_${run(59)}`],
    ["an AWS access key ID", AWS_KEY_ID],
    ["a temporary AWS access key ID", `ASIA${"Q7".repeat(8)}`],
    ["a Slack bot token", `xoxb-${"1".repeat(12)}-${"2".repeat(12)}-${run(24)}`],
    ["a Slack user token", `xoxp-${"1".repeat(12)}-${"2".repeat(12)}-${"3".repeat(12)}-${run(32)}`],
    ["a Slack session token", `xoxs-${"1".repeat(12)}-${"2".repeat(12)}-${run(24)}`],
    ["a Slack workspace token", `xoxa-${2}-${run(32)}`],
    ["a Slack app token", `xapp-1-A0${run(9)}-${"1".repeat(13)}-${run(64)}`],
    ["a Stripe live secret key", `sk_live_${run(24)}`],
    ["a Stripe live restricted key", `rk_live_${run(99)}`],
    ["a Google API key", `AIza${run(35)}`],
    ["a PKCS #8 private key", pem("PRIVATE KEY")],
    ["an RSA private key", pem("RSA PRIVATE KEY")],
    ["an OpenSSH private key", pem("OPENSSH PRIVATE KEY", "\r\n")],
    ["an encrypted private key", pem("ENCRYPTED PRIVATE KEY")],
    ["a private key on one escaped line", pem("EC PRIVATE KEY", "\\n")],
    ["a PGP private key", pem("PGP PRIVATE KEY BLOCK")],
  ])("redacts the whole of %s", (_, credential) => {
    expect(redactedText(credential, [])).toBe("[redacted]");
    expect(redactedText(`KEY="${credential}" # set`, [])).toBe('KEY="[redacted]" # set');
    expect(redactedText(`first\\n${credential}\\nlast`, [])).toBe("first\\n[redacted]\\nlast");
  });

  it("redacts every one in a text beside the named secrets, and keeps the words between", () => {
    expect(
      redactedText(
        `${GITHUB_TOKEN},${AWS_KEY_ID} named-value-1\n${pem("PRIVATE KEY")}\nkept\n${pem("PRIVATE KEY")}`,
        ["named-value-1"],
      ),
    ).toBe("[redacted],[redacted] [redacted]\n[redacted]\nkept\n[redacted]");
  });

  it("redacts the whole of a named secret that holds a credential", () => {
    const pair = `${AWS_KEY_ID}:named-secret-half`;

    expect(redactedText(`login ${pair} ok`, [pair])).toBe("login [redacted] ok");
  });

  it("reads past a private key that never ends, however long the text", () => {
    const text = `${pem("PRIVATE KEY").split("-----END")[0]}${"a\n".repeat(5_000_000)}`;

    expect(redactedText(text, []) === text).toBe(true);
  });

  it("redacts them through JSON's nested values and keys", () => {
    expect(
      redactedJson(
        {
          type: "tool_result",
          content: [{ text: `token ${GITHUB_TOKEN} works` }, 7, null, true],
          env: { [AWS_KEY_ID]: "named-value-1" },
        },
        ["named-value-1"],
      ),
    ).toEqual({
      type: "tool_result",
      content: [{ text: "token [redacted] works" }, 7, null, true],
      env: { "[redacted]": "[redacted]" },
    });
  });
});

it.each([
  "git checkout agent/task-proj-refactor-the-whole-settings-panel-and-every-row-within-it",
  "disk-usage risk-admin-review-of-the-longest-kebab-case-name-in-this-repository sk-learn",
  "https://example.test/task-ant-colony-optimization-results?sort=asc#sk-ant-api03",
  "set ANTHROPIC_API_KEY=sk-ant-... and OPENAI_API_KEY=sk-proj-your-key-here",
  "const ghp_ = github_pat_prefix; const highs_and_lows_of_the_temperature_series_by_day = 1",
  `AKIA ASIA ASIAPACIFIC ${"EURASIA"}NCONTINENTALSHELF AKIAEXAMPLE AWS_ACCESS_KEY_ID`,
  `sha256 ${"0f".repeat(32)} 7fd1a60b01f91b314f59955a4e4d4e80d8edf11d`,
  "b7f7afc3-1d41-53a8-84f6-1c9fe9b766cd",
  "xoxb-your-bot-token-goes-here-please xapp-your-app-token",
  `pk_live_${run(24)} sk_test_${run(24)} sk_live_ task_live_updates_for_every_open_task_row`,
  `AIza ${"AIza"}${run(60)}`,
  pem("PUBLIC KEY"),
  pem("CERTIFICATE"),
  `pem.replace("${"-----BEGIN"} PRIVATE KEY-----", "").replace("-----END PRIVATE KEY-----", "")`,
])("keeps a lookalike: %s", (text) => {
  expect(redactedText(text, [])).toBe(text);
});
