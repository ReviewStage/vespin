import path from "node:path";
import { fileURLToPath } from "node:url";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { githubThroughModuleRule } from "./github-through-module.ts";

const REPOSITORY_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
);
const SERVICE_FILE = path.join(REPOSITORY_ROOT, "packages/service/src/github/example.ts");
const MODULE_FILE = path.join(REPOSITORY_ROOT, "packages/github/src/example.ts");
const MEMBER_TOKENS_FILE = path.join(
  REPOSITORY_ROOT,
  "packages/service/src/github/github-token.ts",
);
const TEST_FILE = path.join(REPOSITORY_ROOT, "packages/service/src/github/example.test.ts");

const OPENER = 'import { openGitHubToken } from "@repo/database/models/provider-key-seal";';

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

tester.run("github-through-module", githubThroughModuleRule, {
  valid: [
    {
      code: 'import { Octokit } from "@octokit/core";\nconst url = "https://api.github.com";',
      filename: MODULE_FILE,
    },
    {
      code: 'import { githubTokenOpens, sealGitHubToken } from "@repo/database/models/provider-key-seal";\nconst url = "https://github.com/apps";',
      filename: SERVICE_FILE,
    },
    {
      code: 'import type { SealedGitHubToken } from "@repo/database/models/provider-key-seal";\nexport type { KeyRing } from "@repo/database/models/provider-key-seal";\nimport type { MemberTokens } from "@repo/service/github/github-token";\nexport type { MemberTokens } from "@repo/service/github/github-token";',
      filename: SERVICE_FILE,
    },
    { code: OPENER, filename: MEMBER_TOKENS_FILE },
    {
      code: `${OPENER}\nimport { memberGitHubToken } from "./github-token.js";\nconst url = "https://api.github.com/user";`,
      filename: TEST_FILE,
    },
  ],
  invalid: [
    {
      code: 'const api = "https://api.github.com";\nconst at = `https://API.github.com/repos`;\nconst headers = { "X-GitHub-Api-Version": "2022-11-28" };',
      filename: SERVICE_FILE,
      errors: [
        { messageId: "apiOutsideModule", data: { name: "api.github.com" } },
        { messageId: "apiOutsideModule", data: { name: "api.github.com" } },
        { messageId: "apiOutsideModule", data: { name: "x-github-api-version" } },
      ],
    },
    {
      code: 'import { request } from "@octokit/request";',
      filename: SERVICE_FILE,
      errors: [{ messageId: "octokitOutsideModule", data: { name: "@octokit/request" } }],
    },
    {
      code: 'import { openGitHubToken as open } from "@repo/database/models/provider-key-seal";\nimport { memberGitHubToken } from "./github-token.js";',
      filename: SERVICE_FILE,
      errors: [
        { messageId: "tokenOpenedOutsideModule", data: { name: "openGitHubToken" } },
        { messageId: "tokenOpenedOutsideModule", data: { name: "./github-token.js" } },
      ],
    },
    {
      code: 'export { openGitHubToken } from "@repo/database/models/provider-key-seal";\nexport * from "@repo/database/models/provider-key-seal";\nawait import("@repo/database/models/provider-key-seal");\nimport { memberGitHubToken } from "@repo/service/github/github-token";',
      filename: SERVICE_FILE,
      errors: [
        { messageId: "tokenOpenedOutsideModule", data: { name: "openGitHubToken" } },
        { messageId: "tokenOpenedOutsideModule", data: { name: "openGitHubToken" } },
        { messageId: "tokenOpenedOutsideModule", data: { name: "openGitHubToken" } },
        {
          messageId: "tokenOpenedOutsideModule",
          data: { name: "@repo/service/github/github-token" },
        },
      ],
    },
  ],
});
