import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { expect, it } from "vitest";
import { STATUS_TONE } from "./tokens/status-tone.js";
import { usageRingShare, usageRingsHeard, usageRingTone } from "./usage-ring-model.js";

it("turns amber at 80% and red at 100% or a cap", () => {
  const tone = (usedPercent: number, full = false) => usageRingTone({ usedPercent, full });

  expect(tone(0)).toBe(STATUS_TONE.NEUTRAL);
  expect(tone(79)).toBe(STATUS_TONE.NEUTRAL);
  expect(tone(80)).toBe(STATUS_TONE.ATTENTION);
  expect(tone(99)).toBe(STATUS_TONE.ATTENTION);
  expect(tone(100)).toBe(STATUS_TONE.DANGER);
  expect(tone(60, true)).toBe(STATUS_TONE.DANGER);
});

it("fills no further than the whole ring", () => {
  expect(usageRingShare(61)).toBe(0.61);
  expect(usageRingShare(104)).toBe(1);
});

it("says each provider with its percentage", () => {
  expect(
    usageRingsHeard([
      { provider: MODEL_PROVIDER.ANTHROPIC, usedPercent: 61, full: false },
      { provider: MODEL_PROVIDER.OPENAI, usedPercent: 100, full: true },
    ]),
  ).toBe("Claude 61%, Codex 100%");
});
