import { describe, expect, it } from "vitest";
import { onboardingSurveyFrom, SURVEY_OPTIONS, surveyInOfferedOrder } from "./index.js";

describe("onboardingSurveyFrom", () => {
  it("still reads answers kept before their options were retired from the survey", () => {
    const kept = JSON.stringify({
      referral: ["hacker_news", "github"],
      role: ["product_manager"],
      intent: ["agent_inbox"],
    });

    expect(onboardingSurveyFrom(kept)).toEqual({
      referral: ["hacker_news", "github"],
      role: ["product_manager"],
      intent: ["agent_inbox"],
    });
  });
});

describe("SURVEY_OPTIONS", () => {
  it("offers at most five plain answers per question", () => {
    expect(SURVEY_OPTIONS.INTENT.map((option) => option.label)).toEqual([
      "Run agents in parallel",
      "Work from anywhere",
      "Collaborate with my team",
      "Just exploring",
      "Other",
    ]);
    expect(SURVEY_OPTIONS.REFERRAL.length).toBeLessThanOrEqual(5);
    expect(SURVEY_OPTIONS.ROLE.length).toBeLessThanOrEqual(5);
  });
});

describe("surveyInOfferedOrder", () => {
  it("keeps a kept answer no longer offered when a shown answer is picked beside it", () => {
    expect(
      surveyInOfferedOrder(SURVEY_OPTIONS.INTENT, ["agent_inbox", "exploring", "parallel_agents"]),
    ).toEqual(["parallel_agents", "exploring", "agent_inbox"]);
  });
});
