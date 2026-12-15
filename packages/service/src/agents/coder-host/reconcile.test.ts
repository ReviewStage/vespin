import { RUNNER_LOST_DETAIL } from "@repo/database/models/abandoned-turns";
import { describe, expect, it } from "vitest";
import { RUN_STATUS, TURN_FAILURE } from "../../core.js";
import { exitedRunnerEnd } from "./reconcile.js";
import { HOST_VM_AWAY_DETAIL } from "./status.js";

describe("a lapsed turn whose runner exited", () => {
  it("ends as the Mac being away when its host VM was stopped under it", () => {
    expect(exitedRunnerEnd(143, RUNNER_LOST_DETAIL, true)).toEqual({
      status: RUN_STATUS.FAILED,
      failure: TURN_FAILURE.MODEL,
      failureDetail: HOST_VM_AWAY_DETAIL,
    });
  });

  it("ends as a lost runner when a cloud sandbox's runner was stopped", () => {
    expect(exitedRunnerEnd(143, RUNNER_LOST_DETAIL, false)).toEqual({
      status: RUN_STATUS.FAILED,
      failure: TURN_FAILURE.RUNNER_LOST,
      failureDetail: RUNNER_LOST_DETAIL,
    });
  });
});
