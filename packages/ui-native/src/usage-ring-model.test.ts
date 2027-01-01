import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { expect, it } from "vitest";
import { usageRingShare, usageRingsHeard } from "./usage-ring-model.js";

it("fills no further than the whole ring", () => {
  expect(usageRingShare(61)).toBe(0.61);
  expect(usageRingShare(104)).toBe(1);
});

it("says each provider with its percentage", () => {
  expect(
    usageRingsHeard([
      { provider: MODEL_PROVIDER.ANTHROPIC, usedPercent: 61 },
      { provider: MODEL_PROVIDER.OPENAI, usedPercent: 100 },
    ]),
  ).toBe("Claude 61%, Codex 100%");
});
