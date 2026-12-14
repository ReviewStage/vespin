import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { describe, expect, it } from "vitest";
import { CHOICE_MARK, saysUnder } from "./row-menu-model.js";

describe("saysUnder", () => {
  it("keeps detail under a sized harness mark", () => {
    expect(
      saysUnder({ mark: { kind: CHOICE_MARK.HARNESS, provider: MODEL_PROVIDER.ANTHROPIC } }),
    ).toBe(true);
    expect(
      saysUnder({ mark: { kind: CHOICE_MARK.HARNESS, provider: MODEL_PROVIDER.OPENAI } }),
    ).toBe(true);
    expect(
      saysUnder({ mark: { kind: CHOICE_MARK.HARNESS, provider: MODEL_PROVIDER.GOOGLE } }),
    ).toBe(true);
    expect(
      saysUnder({ mark: { kind: CHOICE_MARK.HARNESS, provider: MODEL_PROVIDER.CURSOR } }),
    ).toBe(true);
  });

  it("drops detail under unsized marks and emoji", () => {
    expect(
      saysUnder({ mark: { kind: CHOICE_MARK.INTEGRATION, provider: INTEGRATION_PROVIDER.GITHUB } }),
    ).toBe(false);
    expect(saysUnder({ mark: { kind: CHOICE_MARK.EMOJI, emoji: "🚀" } })).toBe(false);
  });
});
