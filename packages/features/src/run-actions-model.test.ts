import assert from "node:assert/strict";
import { test } from "vitest";
import { AGENT_MACHINE } from "./agent-wire.js";
import { runActionsPlace } from "./run-actions-model.js";
import { RUN_ACTION_PLACE } from "./workspace-sandbox-setup-wire.js";

test("a host VM agent is offered no run actions, while a cloud agent runs them in its sandbox and a Mac agent on its Mac", () => {
  assert.deepEqual(
    [
      runActionsPlace({ machine: AGENT_MACHINE.DEVICE, interactiveUnavailable: true }),
      runActionsPlace({ machine: undefined }),
      runActionsPlace({ machine: AGENT_MACHINE.DEVICE }),
    ],
    [undefined, RUN_ACTION_PLACE.CLOUD, RUN_ACTION_PLACE.LOCAL],
  );
});
