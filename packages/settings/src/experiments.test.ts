import assert from "node:assert/strict";
import { unparsedWire } from "@repo/wire";
import { describe, test } from "vitest";
import {
  EXPERIMENT,
  experimentChoicesFrom,
  experimentOn,
  experimentsIn,
  workspaceExperimentChoicesFrom,
} from "./experiments.js";

/**
 * A choice of experiments as the account's store and the wire hand it over:
 * what an older or newer build's answer carries beyond this build's
 * experiments is passed over rather than refused, so no Mac loses the
 * choices it knows to one it does not.
 */
describe("a choice of experiments read from the store or the wire", () => {
  test("keeps a known experiment's on and off, and passes over a key or a value it does not know", () => {
    const read = experimentChoicesFrom(
      unparsedWire({ [EXPERIMENT.TURN_CHANGES]: true, graduated: true, newer: false }),
    );

    assert.deepEqual(read, { [EXPERIMENT.TURN_CHANGES]: true });
    assert.deepEqual(experimentChoicesFrom(unparsedWire({ [EXPERIMENT.TURN_CHANGES]: false })), {
      [EXPERIMENT.TURN_CHANGES]: false,
    });
    assert.deepEqual(experimentChoicesFrom(unparsedWire({ [EXPERIMENT.TURN_CHANGES]: "on" })), {});
  });

  test("refuses only what is not a record of choices at all", () => {
    for (const value of [null, "browser", 1, [EXPERIMENT.TURN_CHANGES]]) {
      assert.equal(experimentChoicesFrom(unparsedWire(value)), undefined, JSON.stringify(value));
    }
  });
});

describe("the experiments on where a member works in a workspace", () => {
  test("take the account's own from the account and a workspace experiment only from the workspace, whatever the account's store still holds", () => {
    const account = { [EXPERIMENT.TURN_CHANGES]: true, [EXPERIMENT.REPLY_BUTTONS]: true };

    const off = workspaceExperimentChoicesFrom([
      { experiment: EXPERIMENT.REPLY_BUTTONS, on: false },
      { experiment: EXPERIMENT.TURN_CHANGES, on: true },
    ]);

    const on = workspaceExperimentChoicesFrom([{ experiment: EXPERIMENT.REPLY_BUTTONS, on: true }]);

    const choices = experimentsIn(account, off);

    assert.equal(experimentOn(choices, EXPERIMENT.TURN_CHANGES), true);
    assert.equal(experimentOn(choices, EXPERIMENT.REPLY_BUTTONS), false);
    assert.equal(experimentOn(experimentsIn({}, on), EXPERIMENT.REPLY_BUTTONS), true);
    assert.equal(experimentOn(experimentsIn({}, off), EXPERIMENT.TURN_CHANGES), false);
  });
});
