import path from "node:path";
import { fileURLToPath } from "node:url";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { noCommentsRule } from "./no-comments.ts";

const REPOSITORY_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
);
const SOURCE_FILE = path.join(REPOSITORY_ROOT, "packages/panel/src/example.ts");
const VENDORED_FILE = path.join(REPOSITORY_ROOT, "tools/oxlint/anti-slop/rules/example.ts");
const scriptFile = (extension: string) =>
  path.join(REPOSITORY_ROOT, `packages/panel/scripts/example.${extension}`);

const KEPT_KINDS = [
  ["@ts-expect-error", "// @ts-expect-error the value is checked below\nconst size = read();"],
  ["@ts-ignore", "// @ts-ignore\nconst size = read();"],
  ["an oxlint directive", "// oxlint-disable-next-line no-console\nconsole.log(1);"],
  ["an eslint directive", "/* eslint-disable no-console */\nconsole.log(1);"],
  ["a biome directive", "// biome-ignore lint/style: generated shape\nconst size = 1;"],
  ["@vitest-environment", "/** @vitest-environment jsdom */\nconst size = 1;"],
  ["@__PURE__", "export const made = /* @__PURE__ */ make();"],
  ["knip's @public", "/** @public */\nexport const size = 1;"],
  ["knip's @internal", "/** @internal */\nexport const size = 1;"],
  ["a shebang", "#!/usr/bin/env node\nconst size = 1;"],
  ["a triple-slash reference", '/// <reference types="vite/client" />\nconst size = 1;'],
  [
    "SAFETY above an as cast",
    "// SAFETY: the schema decoded it above\nconst named = size as Named;",
  ],
  ["a license notice", "// SPDX-License-Identifier: MIT\nconst size = 1;"],
] as const;

const JSDOC_TYPED_EXTENSIONS = ["js", "mjs", "cjs"] as const;

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

tester.run("no-comments", noCommentsRule, {
  valid: [
    ...KEPT_KINDS.map(([name, code]) => ({ name: `keeps ${name}`, code, filename: SOURCE_FILE })),
    ...JSDOC_TYPED_EXTENSIONS.map((extension) => ({
      name: `keeps a JSDoc type in a .${extension} file`,
      code: "/** @type {number} */\nconst size = 1;",
      filename: scriptFile(extension),
    })),
    {
      name: "skips the vendored anti-slop plugin",
      code: "// upstream's own words\nexport const rule = 1;",
      filename: VENDORED_FILE,
    },
  ],
  invalid: [
    {
      name: "reports a plain comment",
      code: "// why the size is one\nconst size = 1;",
      filename: SOURCE_FILE,
      errors: [{ messageId: "comment", line: 1 }],
    },
    {
      name: "reports prose beside a knip tag, which the strip reduces to the tag",
      code: "/** The size, as read. @public */\nexport const size = 1;",
      filename: SOURCE_FILE,
      errors: [{ messageId: "comment", line: 1 }],
    },
    {
      name: "reports a JSDoc type in a .ts file",
      code: "/** @type {number} */\nconst size = 1;",
      filename: SOURCE_FILE,
      errors: [{ messageId: "comment", line: 1 }],
    },
  ],
});
