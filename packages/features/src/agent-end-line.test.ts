import { describe, expect, it } from "vitest";
import { END_LINE_PRESS, endLineParts, endLinePress } from "./agent-end-line.js";
import { AGENT_FAILURE, AGENT_RUNTIME, AGENT_STATUS } from "./agent-wire.js";
import { FAILURE_REASON } from "./failure-remedy.js";

describe("endLinePress", () => {
  it("offers a continue on another model where the model refused the turn", () => {
    const press = endLinePress({
      status: AGENT_STATUS.FAILED,
      endReason: FAILURE_REASON.OTHER,
      failure: AGENT_FAILURE.REFUSAL,
      continued: false,
      boxClosed: false,
    });

    expect(press).toBe(END_LINE_PRESS.OTHER_MODEL);
  });

  it("offers nothing on an agent another already continued", () => {
    for (const endReason of [FAILURE_REASON.OTHER, FAILURE_REASON.API_KEY]) {
      const press = endLinePress({
        status: AGENT_STATUS.FAILED,
        endReason,
        failure: AGENT_FAILURE.LINE_UNTAKEN,
        continued: true,
        boxClosed: false,
      });

      expect(press).toBeUndefined();
    }
  });
});

describe("endLineParts", () => {
  it("says a Cursor agent on the free plan needs Cursor Pro or another model", () => {
    const ended = endLineParts(
      AGENT_STATUS.FAILED,
      AGENT_FAILURE.PLAN_INELIGIBLE,
      undefined,
      false,
      undefined,
      undefined,
      undefined,
      AGENT_RUNTIME.CURSOR,
    );

    expect(ended?.words).toBe(
      "Failed: Cursor Pro is required to run agents; upgrade the Cursor account, or choose another model",
    );
  });
});
