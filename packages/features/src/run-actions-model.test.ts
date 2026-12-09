import assert from "node:assert/strict";
import { test } from "vitest";
import { AGENT_MACHINE } from "./agent-wire.js";
import { agentShellPlace } from "./run-actions-model.js";
import { RUN_ACTION_PLACE } from "./workspace-sandbox-setup-wire.js";

test("a host VM agent is offered no shell, so no run action or terminal, while a cloud agent's shells run in its sandbox and a Mac agent's on its Mac", () => {
  assert.deepEqual(
    [
      agentShellPlace({ machine: AGENT_MACHINE.DEVICE, interactiveUnavailable: true }),
      agentShellPlace({ machine: undefined }),
      agentShellPlace({ machine: AGENT_MACHINE.DEVICE }),
    ],
    [undefined, RUN_ACTION_PLACE.CLOUD, RUN_ACTION_PLACE.LOCAL],
  );
});
