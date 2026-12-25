import { describe, expect, it } from "vitest";
import { END_LINE_PRESS, endLineParts, endLinePress } from "./agent-end-line.js";
import { AGENT_FAILURE, AGENT_RUNTIME, AGENT_STATUS } from "./agent-wire.js";
import { FAILURE_REASON } from "./failure-remedy.js";

describe("endLinePress", () => {
  it("offers a continue on another model where the turn's model cannot answer it", () => {
    for (const failure of [AGENT_FAILURE.REFUSAL, AGENT_FAILURE.MODEL_NOT_IN_PLAN]) {
      const press = endLinePress({
        status: AGENT_STATUS.FAILED,
        endReason: FAILURE_REASON.OTHER,
        failure,
        continued: false,
        boxClosed: false,
      });

      expect(press).toBe(END_LINE_PRESS.OTHER_MODEL);
    }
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
  it("says a Gemini agent's Google plan doesn't include its model", () => {
    const ended = endLineParts(
      AGENT_STATUS.FAILED,
      AGENT_FAILURE.MODEL_NOT_IN_PLAN,
      undefined,
      false,
      undefined,
      undefined,
      undefined,
      AGENT_RUNTIME.GEMINI,
    );

    expect(ended?.words).toBe(
      "Failed: the Google plan or key this agent runs on doesn't include its model; choose another model",
    );
  });
});
