import path from "node:path";
import { fileURLToPath } from "node:url";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { nativeSizeOnScaleRule } from "./native-size-on-scale.ts";

const REPOSITORY_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
);
const STYLE_FILE = path.join(REPOSITORY_ROOT, "packages/ui-native/src/example.tsx");
const TOKENS_FILE = path.join(REPOSITORY_ROOT, "packages/ui-native/src/tokens/example.ts");
const TOKENS = 'import { PRESS_SIZE, SPACE } from "./tokens/space.js";\n';

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

tester.run("native-size-on-scale", nativeSizeOnScaleRule, {
  valid: [
    {
      name: "a step of the scale",
      code: `${TOKENS}export const row = { gap: SPACE.S2, padding: 0 };`,
      filename: STYLE_FILE,
    },
    {
      name: "layout math over a measured width",
      code: `${TOKENS}export const room = (width: number) => ({ width: width - SPACE.S4 - SPACE.S4 });`,
      filename: STYLE_FILE,
    },
    {
      name: "a count of a size it names",
      code: `${TOKENS}const SHOWN = 4;\nexport const list = { height: PRESS_SIZE * SHOWN };`,
      filename: STYLE_FILE,
    },
    {
      name: "a share of the type size",
      code: "const NESTED = 0.5;\nexport const nested = { gap: NESTED };",
      filename: STYLE_FILE,
    },
    {
      name: "a local name that shadows a constant",
      code: `${TOKENS}const GAP = 12;\nexport const rows = (GAP: number) => ({ gap: GAP });`,
      filename: STYLE_FILE,
    },
    {
      name: "the tokens themselves",
      code: "export const SPACE = { S1: 4, S2: 4 * 2 };",
      filename: TOKENS_FILE,
    },
  ],
  invalid: [
    {
      name: "a literal size",
      code: "export const row = { gap: 5 };",
      filename: STYLE_FILE,
      errors: [{ messageId: "literal" }],
    },
    {
      name: "a literal size behind a constant",
      code: "const BUTTON = 32;\nexport const Mark = () => <Glyph size={BUTTON} />;",
      filename: STYLE_FILE,
      errors: [{ messageId: "literal" }],
    },
    {
      name: "a literal size scaled by a literal",
      code: "const GAP = 12;\nexport const row = { padding: GAP * 2 };",
      filename: STYLE_FILE,
      errors: [{ messageId: "literal" }],
    },
    {
      name: "a literal size scaled by a named count",
      code: "const GAP = 5;\nconst TWICE = 2;\nexport const row = { gap: GAP * TWICE };",
      filename: STYLE_FILE,
      errors: [{ messageId: "literal" }, { messageId: "literal" }],
    },
    {
      name: "a literal size behind a leading factor",
      code: "const GAP = 5;\nexport const row = { gap: 0.5 * GAP };",
      filename: STYLE_FILE,
      errors: [{ messageId: "literal" }],
    },
    {
      name: "a token scaled by a named fraction",
      code: `${TOKENS}const HALF = 0.5;\nexport const row = { gap: SPACE.S1 * HALF };`,
      filename: STYLE_FILE,
      errors: [{ messageId: "arithmetic" }],
    },
    {
      name: "a product of two literals",
      code: "export const row = { gap: 5 * 2 };",
      filename: STYLE_FILE,
      errors: [{ messageId: "literal" }],
    },
    {
      name: "a token added to itself through one constant",
      code: `${TOKENS}const GAP = SPACE.S1;\nexport const row = { gap: GAP + GAP };`,
      filename: STYLE_FILE,
      errors: [{ messageId: "arithmetic" }],
    },
    {
      name: "arithmetic over a token",
      code: `${TOKENS}const GAP = SPACE.S1 + 2;\nexport const row = { gap: GAP };`,
      filename: STYLE_FILE,
      errors: [{ messageId: "arithmetic" }],
    },
  ],
});
