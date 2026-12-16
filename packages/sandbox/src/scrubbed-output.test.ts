import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { scrubbedOutput } from "./scrubbed-output.js";

describe("command output kept in a report or a failure", () => {
  it.each([
    [
      "a model key",
      "ANTHROPIC_API_KEY=sk-ant-api03-AbCdEfGhIjKlMnOpQrStUv",
      "sk-ant-api03-AbCdEfGhIjKlMnOpQrStUv",
    ],
    [
      "a GitHub token",
      "remote: ghs_0123456789abcdefghijABCD denied",
      "ghs_0123456789abcdefghijABCD",
    ],
    ["a bearer header", "Authorization: Bearer abc123def456ghi789", "abc123def456ghi789"],
    ["a named secret", 'runner_token="r9-plain-but-secret"', "r9-plain-but-secret"],
    ["a credential in a URL", "https://user:hunter22@example.com/x", "hunter22"],
    [
      "a random-looking value",
      "id 9fQ2kLm8Zt7Wx3Vb6Np1Rs4Hc5Jd0Ge2",
      "9fQ2kLm8Zt7Wx3Vb6Np1Rs4Hc5Jd0Ge2",
    ],
    ["an environment value", "the box answered deploy-only-value-42", "deploy-only-value-42"],
  ])("never carries %s", (_, line, secret) => {
    assert.equal(scrubbedOutput(line, ["deploy-only-value-42"]).includes(secret), false);
  });

  it("keeps package names, versions and commit hashes", () => {
    const line =
      "E: Unable to locate package docker-compose-plugin; v24.11.1; 7fd1a60b01f91b314f59955a4e4d4e80d8edf11d";

    assert.equal(scrubbedOutput(line), line);
  });
});
