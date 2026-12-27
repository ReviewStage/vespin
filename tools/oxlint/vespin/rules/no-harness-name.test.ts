import path from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { RUNNER_HARNESS } from "../../../../packages/wire/src/runner-harness.ts";
import { REPOSITORY_ROOT } from "../shared/repository-path.ts";
import { noHarnessNameRule } from "./no-harness-name.ts";

const at = (file: string): string => path.join(REPOSITORY_ROOT, file);

const SERVICE_FILE = at("packages/service/src/agents/coder-host/example.ts");
const BRANCH = "const shell = harness === RUNNER_HARNESS.CLAUDE_CODE;";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

tester.run("no-harness-name", noHarnessNameRule, {
  valid: [
    {
      code: "const { shell } = HARNESS_SPEC[harness];\nconst all = Object.values(RUNNER_HARNESS);\nconst old = runtime === AGENT_RUNTIME.RETIRED;",
      filename: SERVICE_FILE,
    },
    {
      code: 'const more = page.kind === "cursor";\nconst row = page["cursor"];',
      filename: SERVICE_FILE,
    },
    { code: BRANCH, filename: at("packages/agent-runner/src/harness/example.ts") },
    { code: BRANCH, filename: at("packages/features/src/harness-spec.ts") },
    { code: BRANCH, filename: at("packages/service/src/agents/coder-host/example.test.ts") },
    { code: BRANCH, filename: at("packages/service/src/testing/example.ts") },
  ],
  invalid: [
    ...Object.entries(RUNNER_HARNESS).map(([key, value]) => ({
      code: `const one = harness === RUNNER_HARNESS.${key};\nconst same = harness === "${value}";`,
      filename: SERVICE_FILE,
      errors: [
        { messageId: "harnessName", data: { name: `RUNNER_HARNESS.${key}` } },
        { messageId: "harnessName", data: { name: value } },
      ],
    })),
    {
      code: BRANCH,
      filename: SERVICE_FILE,
      errors: [{ messageId: "harnessName", data: { name: "RUNNER_HARNESS.CLAUDE_CODE" } }],
    },
    {
      code: 'const table = { [AGENT_RUNTIME.CODEX]: 1, [CONVERSATION_RUNTIME.CURSOR]: 2 };\nconst read = SENT_TURN_HARNESS["GEMINI"];',
      filename: SERVICE_FILE,
      errors: [
        { messageId: "harnessName", data: { name: "AGENT_RUNTIME.CODEX" } },
        { messageId: "harnessName", data: { name: "CONVERSATION_RUNTIME.CURSOR" } },
        { messageId: "harnessName", data: { name: "SENT_TURN_HARNESS.GEMINI" } },
      ],
    },
    {
      code: 'const one = agent?.runtime === "codex";\nswitch (config.harness) {\n  case "gemini":\n    break;\n}',
      filename: SERVICE_FILE,
      errors: [
        { messageId: "harnessName", data: { name: "codex" } },
        { messageId: "harnessName", data: { name: "gemini" } },
      ],
    },
  ],
});
