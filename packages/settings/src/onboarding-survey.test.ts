import { describe, expect, it } from "vitest";
import { onboardingSurveyFrom, SURVEY_OPTIONS, surveyInOfferedOrder } from "./index.js";

describe("onboardingSurveyFrom", () => {
  it("still reads answers kept before their options were retired from the survey", () => {
    const kept = JSON.stringify({
      referral: ["linkedin"],
      role: ["product_manager"],
      intent: ["agent_inbox"],
    });

    expect(onboardingSurveyFrom(kept)).toEqual({
      referral: ["linkedin"],
      role: ["product_manager"],
      intent: ["agent_inbox"],
    });
  });
});

describe("surveyInOfferedOrder", () => {
  it("keeps a kept answer no longer offered when a shown answer is picked beside it", () => {
    expect(
      surveyInOfferedOrder(SURVEY_OPTIONS.INTENT, ["agent_inbox", "exploring", "parallel_agents"]),
    ).toEqual(["parallel_agents", "exploring", "agent_inbox"]);
  });
});
