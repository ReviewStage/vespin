import path from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { REPOSITORY_ROOT } from "../shared/repository-path.ts";
import { providersFromOneListRule } from "./providers-from-one-list.ts";

const PANEL_FILE = path.join(REPOSITORY_ROOT, "packages/panel/src/tasks/example.tsx");

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

tester.run("providers-from-one-list", providersFromOneListRule, {
  valid: [
    {
      code: "const offered = MODEL_PROVIDERS.filter((provider) => provider !== MODEL_PROVIDER.CURSOR);",
      filename: PANEL_FILE,
    },
    { code: "const one = [MODEL_PROVIDER.ANTHROPIC];", filename: PANEL_FILE },
  ],
  invalid: [
    {
      code: "const offered = [MODEL_PROVIDER.ANTHROPIC, MODEL_PROVIDER.OPENAI];",
      filename: PANEL_FILE,
      errors: [{ messageId: "handListed" }],
    },
    {
      code: "const drawn = [...shown, MODEL_PROVIDER.CURSOR, MODEL_PROVIDER.GOOGLE];",
      filename: PANEL_FILE,
      errors: [{ messageId: "handListed" }],
    },
    {
      code: "const keys = [PROVIDER_KEY_PROVIDER.ANTHROPIC, PROVIDER_KEY_PROVIDER.GOOGLE];",
      filename: PANEL_FILE,
      errors: [{ messageId: "handListed" }],
    },
  ],
});
