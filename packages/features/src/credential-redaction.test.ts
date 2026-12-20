import assert from "node:assert/strict";
import { expect, it } from "vitest";
import { redactCredentials, redactCredentialsKeepingPaths } from "./credential-redaction.js";

it("a failure message keeps its words and loses every run shaped like a credential", () => {
  assert.equal(
    redactCredentials("Rate limit reached for gpt-5 in organization org-fixture on tokens per min"),
    "Rate limit reached for gpt-5 in organization org-fixture on tokens per min",
  );
  assert.equal(redactCredentials("key sk-fixture0001 refused"), "key [redacted] refused");
  assert.equal(
    redactCredentials("Authorization: Bearer abc.def refused"),
    "Authorization: [redacted] refused",
  );
  assert.equal(
    redactCredentials(`token eyJ${"a".repeat(16)}.payload expired`),
    "token [redacted] expired",
  );
  assert.equal(
    redactCredentials(`digest ${"0f".repeat(16)} mismatched`),
    "digest [redacted] mismatched",
  );
  assert.equal(
    redactCredentials(`blob ${"Ab+/".repeat(8)}= mismatched`),
    "blob [redacted] mismatched",
  );
  assert.equal(
    redactCredentials("url ?api_key=fixture&token=fixture&error=model_not_found secret=fixture"),
    "url ?[redacted]&[redacted]&error=model_not_found [redacted]",
  );
  assert.equal(redactCredentials(`token=${"A".repeat(40)}-tail refused`), "[redacted] refused");
  assert.equal(
    redactCredentials(`{"api_key": "short-mixed_secret", "model": "gpt-5"}`),
    `{"[redacted]", "model": "gpt-5"}`,
  );
  assert.equal(
    redactCredentials(`id AKIA${"A".repeat(16)} and ${"a_b-".repeat(9)} refused`),
    "id [redacted] and [redacted] refused",
  );
  assert.equal(redactCredentials("Invalid API key provided"), "Invalid API key provided");
  assert.equal(
    redactCredentials(`{"accessToken": "fixture.value"} client_secret:fixture refused`),
    `{"[redacted]"} [redacted] refused`,
  );
});

it("a name however long its prefix still loses its whole value", () => {
  assert.equal(
    redactCredentials(`${"a".repeat(60)}api_key=fixture.value refused`),
    "[redacted] refused",
  );
  assert.equal(
    redactCredentials(`${"a".repeat(100)}_api_key=fixture.value refused`),
    "[redacted][redacted] refused",
  );
});

it("a one-line summary keeps its paths and loses every credential, a path's segment included", () => {
  const jwt = `eyJ${"a".repeat(20)}.${"b".repeat(20)}.${"c".repeat(20)}`;
  const github = `ghp_${"f".repeat(36)}`;

  expect(
    redactCredentialsKeepingPaths(
      `Ran: curl -H "Authorization: Bearer ${jwt}" -H "X-Api ${github}" https://api.test/user`,
    ),
  ).toBe('Ran: curl -H "Authorization: [redacted] -H "X-Api [redacted]" https://api.test/user');
  expect(
    redactCredentialsKeepingPaths(
      "Ran: pnpm exec vitest run packages/service/src/agents/agent-tools.test.ts",
    ),
  ).toBe("Ran: pnpm exec vitest run packages/service/src/agents/agent-tools.test.ts");
  expect(
    redactCredentialsKeepingPaths("Read: /Users/fixture/Projects/vespin/packages/service/index.ts"),
  ).toBe("Read: /Users/fixture/Projects/vespin/packages/service/index.ts");
  expect(redactCredentialsKeepingPaths(`Read: /tmp/${github}/notes.md`)).toBe(
    "Read: /tmp/[redacted]/notes.md",
  );
  expect(redactCredentialsKeepingPaths(`blob ${"AbCdEfGh12/".repeat(4)} and bearer abc/def`)).toBe(
    "blob [redacted] and [redacted]",
  );
  expect(redactCredentialsKeepingPaths(`blob /${"Ab+/".repeat(8)}= mismatched`)).toBe(
    "blob [redacted] mismatched",
  );
  expect(redactCredentialsKeepingPaths("token abcdefghijklmnop/qrstuvwxyz012345 refused")).toBe(
    "token [redacted] refused",
  );
  expect(redactCredentialsKeepingPaths(`token ${"a".repeat(20)}/${"b".repeat(24)} refused`)).toBe(
    "token [redacted] refused",
  );
  expect(
    redactCredentialsKeepingPaths("Read: /tmp/run-1002/workspace-repository/b1chiyjxr/output"),
  ).toBe("Read: /tmp/run-1002/workspace-repository/b1chiyjxr/output");
  expect(
    redactCredentialsKeepingPaths(
      "See [expiry.ts](https://github.com/ReviewStage/Relay/blob/main/packages/Invitations/expiry.ts).",
    ),
  ).toBe(
    "See [expiry.ts](https://github.com/ReviewStage/Relay/blob/main/packages/Invitations/expiry.ts).",
  );
  expect(
    redactCredentialsKeepingPaths(`https://hooks.test/services/T0/B0/${"Ab1".repeat(8)}`),
  ).toBe("https://hooks.[redacted]");
  expect(redactCredentialsKeepingPaths(`https://hooks.test/in/${github}/notes`)).toBe(
    "https://hooks.test/in/[redacted]/notes",
  );
  expect(
    redactCredentialsKeepingPaths(`https://example.test/${"AbCdEfGh12/".repeat(4)}notes`),
  ).toBe("https://example.[redacted]");
  expect(
    redactCredentialsKeepingPaths(`https://example.test/logs?sig=${"AbCdEfGhIj/".repeat(4)}`),
  ).toBe("https://example.test/logs?[redacted]");
  expect(redactCredentialsKeepingPaths(`no link ${"AbCdEfGh12/".repeat(4)}`)).toBe(
    "no link [redacted]",
  );
});

it("a link keeps its mixed-case owner and its UUID, and a path its mixed-case file", () => {
  expect(
    redactCredentialsKeepingPaths("Opened https://github.com/ReviewStage/vespin/pull/15287"),
  ).toBe("Opened https://github.com/ReviewStage/vespin/pull/15287");
  expect(
    redactCredentialsKeepingPaths(
      "See https://vespin.dev/stage/task/b7f7afc3-1d41-53a8-84f6-1c9fe9b766cd",
    ),
  ).toBe("See https://vespin.dev/stage/task/b7f7afc3-1d41-53a8-84f6-1c9fe9b766cd");
  expect(redactCredentialsKeepingPaths("agent 0D51153C-3DE7-4F16-9814-344E089E360D stopped")).toBe(
    "agent 0D51153C-3DE7-4F16-9814-344E089E360D stopped",
  );
  expect(redactCredentialsKeepingPaths("Read: packages/panel/src/tasks/TaskListRow.tsx")).toBe(
    "Read: packages/panel/src/tasks/TaskListRow.tsx",
  );
  expect(
    redactCredentialsKeepingPaths(
      `run ${"0f".repeat(20)} and zzzzzzzz-1d41-53a8-84f6-1c9fe9b766cd`,
    ),
  ).toBe("run [redacted] and [redacted]");
});
