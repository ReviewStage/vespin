import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { expect, test } from "vitest";
import { harnessMarkInk } from "./mark-look.js";

test("a harness's mark keeps its brand colors where it has them, and takes the ink where it is one color", () => {
  const ink = "#ededed";

  expect(harnessMarkInk(MODEL_PROVIDER.ANTHROPIC, ink)).toBeUndefined();
  expect(harnessMarkInk(MODEL_PROVIDER.GOOGLE, ink)).toBeUndefined();
  expect(harnessMarkInk(MODEL_PROVIDER.OPENAI, ink)).toBe(ink);
  expect(harnessMarkInk(MODEL_PROVIDER.CURSOR, ink)).toBe(ink);
});
