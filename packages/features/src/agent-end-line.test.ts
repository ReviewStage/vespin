import { describe, expect, it } from "vitest";
import { END_LINE_PRESS, endLinePress } from "./agent-end-line.js";
import { AGENT_FAILURE, AGENT_STATUS } from "./agent-wire.js";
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
