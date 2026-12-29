import path from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { REPOSITORY_ROOT } from "../shared/repository-path.ts";
import { noWholeOnMoveRule } from "./no-whole-on-move.ts";

const at = (file: string) => path.join(REPOSITORY_ROOT, file);

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } });

const READ = at("packages/service/src/live/reads/example.ts");

tester.run("no-whole-on-move", noWholeOnMoveRule, {
  valid: [
    { code: "bindLiveRead(read, { delta: { own, statements } });", filename: READ },
    {
      code: "export const WHOLE_ON_MOVE = { wholeOnMove: true };",
      filename: at("packages/service/src/live/live-read-binding.ts"),
    },
  ],
  invalid: [
    {
      code: 'import { WHOLE_ON_MOVE as whole } from "../live-read-binding.js";\nbindLiveRead(read, { delta: whole });',
      filename: READ,
      errors: [{ messageId: "whole" }],
    },
    {
      code: "bindLiveRead(read, { delta: { wholeOnMove: true } });",
      filename: at("packages/host/src/example-follow.ts"),
      errors: [{ messageId: "whole" }],
    },
  ],
});
