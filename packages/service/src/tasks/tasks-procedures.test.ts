import { HOSTED_API_ERROR } from "@repo/features";
import { describe, expect, it } from "vitest";
import { planLimitReached } from "../http/http-effect.js";
import { taskAgentRefusalOf } from "./tasks-procedures.js";

describe("a task start's agent refusal", () => {
  it("keeps a refusal whose every plan is at its member's cap named as the caps, with its reset", () => {
    const resetsAt = Date.UTC(2026, 11, 20, 19);

    expect([
      taskAgentRefusalOf(planLimitReached(resetsAt, true)),
      taskAgentRefusalOf(planLimitReached(resetsAt)),
    ]).toEqual([
      { error: HOSTED_API_ERROR.AGENT_PLAN_LIMIT_REACHED, resetsAt, capped: true },
      { error: HOSTED_API_ERROR.AGENT_PLAN_LIMIT_REACHED, resetsAt },
    ]);
  });
});
