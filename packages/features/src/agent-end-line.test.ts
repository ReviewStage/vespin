// agent-end-line.test.ts -- the press a failed agent's end line offers, as every client draws it.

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
});
